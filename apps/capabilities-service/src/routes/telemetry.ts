// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/**
 * Tier-2 telemetry ingest: MQTT/HTTP edge posts sensor readings here,
 * Tier-2 persists them as dataset records and fans out to Tier-1 Stream.
 *
 * Device -> (MQTT bridge) -> POST /v1/capabilities/telemetry/ingest
 *   -> Tier-1 Base (records) + Tier-1 Stream (live fan-out)
 *   -> Tier-3 reads via records/query or GET /v1/capabilities/events
 *
 * No domain rules here: sensor_type thresholds, asset binding stay in Tier-3.
 * This route only validates shape, writes records, and publishes the stream.
 */
import { Express } from 'express';
import { randomUUID } from 'node:crypto';
import { SynapseOneError } from '@synapseone/sdk';
import { ServiceConfig } from '../config';
import { apiError } from '../errors';
import { handler } from '../http';
import { validateDatasetId, validateRecordId } from '../ids';
import {
  COLLECTIONS, CapabilityRecord, buildEvent, claimIdempotency,
  correlationIdOf, emitEvent, idempotencyKeyOf, recordAudit,
  requestFingerprint,
} from '../platform';
import { accessibleDataset } from './shared';

interface TelemetryReading {
  sensor_id?: string;
  sensorId?: string;
  id?: string;
  value: unknown;
  timestamp?: string;
  metadata?: Record<string, unknown>;
}

export function normalizeReading(entry: unknown, index: number): { record: Omit<CapabilityRecord, 'createdAt' | 'updatedAt'> & { createdAt?: string; updatedAt?: string }; sensorId: string; value: number; timestamp: string } {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
    throw apiError(400, 'invalid_request', `readings[${index}] must be an object`);
  }
  const row = entry as Record<string, unknown>;
  const sensorId = String(row.sensor_id ?? row.sensorId ?? row.id ?? '').trim();
  if (!sensorId || sensorId.length > 128) {
    throw apiError(400, 'invalid_request', `readings[${index}].sensor_id is required (1..128 chars)`);
  }
  const rawValue = row.value;
  if (typeof rawValue !== 'number' && (typeof rawValue !== 'string' || !rawValue.trim())) {
    throw apiError(400, 'invalid_request', `readings[${index}].value must be a number`);
  }
  const value = Number(rawValue);
  if (!Number.isFinite(value)) {
    throw apiError(400, 'invalid_request', `readings[${index}].value must be a number`);
  }
  let timestamp = String(row.timestamp ?? new Date().toISOString());
  const parsed = Date.parse(timestamp);
  if (!Number.isFinite(parsed)) {
    throw apiError(400, 'invalid_request', `readings[${index}].timestamp must be ISO-8601`);
  }
  timestamp = new Date(parsed).toISOString();
  const metadata = row.metadata !== undefined
    ? (row.metadata && typeof row.metadata === 'object' ? row.metadata as Record<string, unknown> : (() => { throw apiError(400, 'invalid_request', `readings[${index}].metadata must be an object`); })())
    : undefined;
  const id = row.record_id !== undefined ? validateRecordId(String(row.record_id))
    : row.recordId !== undefined ? validateRecordId(String(row.recordId))
      : randomUUID();
  const data: Record<string, unknown> = {
    sensor_id: sensorId,
    value,
    timestamp,
    ...(metadata ? { metadata } : {}),
  };
  // Keep caller-supplied extra fields (asset_id, unit, ...) — domain stays opaque.
  for (const [key, val] of Object.entries(row)) {
    if (['sensor_id', 'sensorId', 'id', 'record_id', 'recordId', 'value', 'timestamp', 'metadata', 'publish'].includes(key)) continue;
    if (typeof key !== 'string' || key.length > 128) continue;
    data[key] = val;
  }
  return {
    record: { id, datasetId: '', data, createdAt: timestamp, updatedAt: new Date().toISOString() },
    sensorId,
    value,
    timestamp,
  };
}

async function ensureTelemetryTopic(client: import('@synapseone/sdk').SynapseOneClient, topic: string): Promise<void> {
  try {
    await client.stream.createTopic(topic, { maxLen: 100000, retentionMs: 7 * 24 * 3600 * 1000 });
  } catch (error) {
    if (error instanceof SynapseOneError && (error.status === 400 || error.status === 409)) return;
    throw error;
  }
}

export function registerTelemetryRoutes(app: Express, config: ServiceConfig): void {
  /**
   * Ingest sensor readings from MQTT bridge / HTTP devices.
   * Body: { datasetId, readings: [{sensor_id, value, timestamp?, metadata?}], source?: "mqtt"|"http"|"mock" }
   */
  app.post('/v1/capabilities/telemetry/ingest', handler(async (req, res) => {
    const { caller, principal, client } = await (await import('./shared')).writeContext(req, config);
    const body = (req.body || {}) as Record<string, unknown>;
    const datasetId = validateDatasetId(String(body.datasetId || 'city-iot-readings'));
    const { data: dataset, document } = await accessibleDataset(client, datasetId, caller, 'write');
    const raw = body.readings;
    if (!Array.isArray(raw) || !raw.length || raw.length > 100) {
      throw apiError(400, 'invalid_request', 'readings must be an array of 1..100 entries');
    }
    const source = String(body.source || 'http').toLowerCase();
    if (!['http', 'mqtt', 'mock', 'csv'].includes(source)) {
      throw apiError(400, 'invalid_request', 'source must be one of http|mqtt|mock|csv');
    }
    const topic = String(body.streamTopic || `${config.eventsStream}-telemetry`).trim();
    if (!/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(topic)) {
      throw apiError(400, 'invalid_request', 'streamTopic must match [A-Za-z][A-Za-z0-9_-]{0,63}');
    }
    const idempotencyKey = idempotencyKeyOf(req);
    const claim = await claimIdempotency(
      client, config, principal.tenantKey, idempotencyKey,
      requestFingerprint('POST', req.path, body),
    );
    if (claim?.replay) {
      res.status(claim.replay.status).json(claim.replay.body);
      return;
    }
    try {
      const now = new Date().toISOString();
      const prepared = raw.map((entry, index) => {
        const n = normalizeReading(entry, index);
        n.record.datasetId = datasetId;
        return n;
      });
      // One Base batch write (same pattern as records/bulk).
      const batch = await client.base.batch(
        COLLECTIONS.records,
        prepared.map((entry) => ({
          op: 'create',
          id: entry.record.id,
          data: {
            id: entry.record.id,
            datasetId,
            data: entry.record.data,
            createdAt: entry.record.createdAt || now,
            updatedAt: now,
          } as unknown as Record<string, unknown>,
        })),
      );
      const created: Array<{ id: string; sensor_id: string; value: number; timestamp: string }> = [];
      const errors: Array<{ index: number; code: string; message: string }> = [];
      (batch.results || []).forEach((result: any, batchIndex: number) => {
        if (result?.ok) {
          const p = prepared[batchIndex];
          created.push({ id: p.record.id, sensor_id: p.sensorId, value: p.value, timestamp: p.timestamp });
        } else {
          const message = String(result?.message || 'write failed');
          errors.push({ index: batchIndex, code: 'record_write_failed', message });
        }
      });
      // Fan-out to Tier-1 Stream (best-effort, at-least-once; consumers dedupe by record id).
      let streamPublished = 0;
      let streamTopic = topic;
      if (created.length) {
        try {
          await client.stream.publish(topic, { type: 'telemetry.ingested', datasetId, count: created.length, source, at: now, readings: created }, { key: datasetId });
          streamPublished = 1;
        } catch (error) {
          if (error instanceof SynapseOneError && error.status === 404) {
            await ensureTelemetryTopic(client, topic);
            await client.stream.publish(topic, { type: 'telemetry.ingested', datasetId, count: created.length, source, at: now, readings: created }, { key: datasetId });
            streamPublished = 1;
          } else {
            throw error;
          }
        }
        // Also emit one capability event so GET /v1/capabilities/events sees the ingest.
        const event = buildEvent('record.created', {
          datasetId, at: now, correlationId: correlationIdOf(req),
          payload: { source, count: created.length, streamTopic },
        }, idempotencyKey ? `${idempotencyKey}:telemetry` : undefined);
        await emitEvent(client, config, { ...dataset, version: String(document.version) } as any, event).catch(() => undefined);
      }
      const response = {
        datasetId,
        source,
        created,
        errors,
        total: created.length,
        stream: { topic: streamTopic, published: streamPublished === 1 },
      };
      await recordAudit(client, config, {
        actor: principal.subject, tenant: principal.tenantKey, action: 'telemetry.ingest',
        datasetId, correlationId: correlationIdOf(req),
        details: { source, requested: raw.length, created: created.length, failed: errors.length, streamTopic },
      });
      const status = errors.length && !created.length ? 400 : 201;
      res.status(status).json(response);
      await claim?.complete(status, response);
    } catch (error) {
      await claim?.release();
      throw error;
    }
  }));

  /** Read back live telemetry from the Tier-1 Stream topic (cursor-based, non-destructive). */
  app.get('/v1/capabilities/telemetry/stream', handler(async (req, res) => {
    const { caller, client } = await (await import('./shared')).authenticatedReadContext(req, config);
    if (!caller.authenticated) throw apiError(401, 'unauthorized', 'a verified credential is required');
    const topic = String(req.query.topic || `${config.eventsStream}-telemetry`);
    if (!/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(topic)) throw apiError(400, 'invalid_request', 'topic is invalid');
    const since = typeof req.query.since === 'string' ? req.query.since : undefined;
    const count = Math.min(Math.max(Number(req.query.count || 100), 1), 500);
    try {
      const page: any = since
        ? await client.stream.read(topic, { fromId: since, count })
        : await client.stream.range(topic, { start: '-', count });
      res.setHeader('cache-control', 'no-store');
      res.json({ topic, events: page.events || [], count: (page.events || []).length, nextCursor: (page.events || []).length ? (page.events[page.events.length - 1] as any).id || null : (since || null) });
    } catch (error) {
      if (error instanceof SynapseOneError && error.status === 404) {
        res.json({ topic, events: [], count: 0, nextCursor: null });
        return;
      }
      throw error;
    }
  }));
}
