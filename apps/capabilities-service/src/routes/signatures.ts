// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/**
 * Tier-2 evidence signatures.
 *
 * The business layer decides *what* must be signed (a file, a period-close
 * artifact, a legal dataset snapshot, a report, an approval decision). The
 * cryptographic primitive and the private key stay in Tier-1. Tier-2 stores the
 * public envelope beside the artifact, verifies the current bytes/digest and
 * exposes a revocation trail without ever accepting a client-supplied hash.
 */
import express, { Express } from 'express';
import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { isAdmin, isTenantAdmin } from '../auth';
import { ServiceConfig } from '../config';
import { apiError } from '../errors';
import { handler } from '../http';
import {
  COLLECTIONS, correlationIdOf, ensureCollection, getDocumentOrNull, recordAudit,
} from '../platform';
import { digestFile, principalLabel, SignatureEnvelope, SignatureRecord, tier1Sign, tier1Verify } from '../signing';
import { loadFile, readFileBytes } from './files';
import { authenticatedReadContext, WriteContext, writeContext } from './shared';
import { createScoped, getScoped, listScoped, updateScoped } from './module-helpers';

type SignatureKind = SignatureRecord['kind'];
const KINDS: SignatureKind[] = ['file', 'dataset-snapshot', 'report', 'approval', 'payload'];
const SNAPSHOT_MAX_BYTES = 512 * 1024;

function kindValue(raw: unknown): SignatureKind {
  const kind = String(raw || 'file') as SignatureKind;
  if (!KINDS.includes(kind)) throw apiError(400, 'invalid_request', 'kind must be file, dataset-snapshot, report, approval or payload');
  return kind;
}

function snapshotJson(payload: unknown): string {
  const serialized = JSON.stringify(payload);
  if (Buffer.byteLength(serialized, 'utf8') > SNAPSHOT_MAX_BYTES) {
    throw apiError(413, 'payload_too_large', 'the signed payload exceeds the Tier-2 evidence limit');
  }
  return serialized;
}

function normalizeHash(raw: unknown): string {
  const value = String(raw || '').trim().toLowerCase();
  const hex = value.startsWith('sha256:') ? value.slice(7) : value;
  if (!/^[a-f0-9]{64}$/.test(hex)) throw apiError(409, 'artifact_checksum_missing', 'the artifact has no verifiable SHA-256 digest');
  return `sha256:${hex}`;
}

interface Target {
  payload?: unknown;
  payloadHash?: string;
  payloadSnapshot?: string;
  resourceId?: string;
  label: string;
}

async function loadCurrentPayload(
  ctx: WriteContext | Awaited<ReturnType<typeof authenticatedReadContext>>,
  config: ServiceConfig,
  kind: SignatureKind,
  resourceId: string,
): Promise<Target> {
  if (kind === 'file') {
    const found = await loadFile(ctx.client, resourceId, ctx);
    if ((found.data as any).deletedAt) throw apiError(404, 'file_not_found', 'file not found');
    const bytes = await readFileBytes(ctx.client, config, found);
    const actual = digestFile(bytes);
    const stored = found.data.checksumSha256 ? `sha256:${String(found.data.checksumSha256).toLowerCase()}` : undefined;
    if (stored && stored !== actual) {
      throw apiError(409, 'file_checksum_mismatch', 'stored file bytes do not match their recorded checksum');
    }
    return { payloadHash: actual, resourceId, label: found.data.filename };
  }
  if (kind === 'dataset-snapshot') {
    const found = await getDocumentOrNull<any>(ctx.client, COLLECTIONS.datasetSnapshots, resourceId);
    if (!found || found.data.tenant !== ctx.principal.tenantKey) {
      throw apiError(404, 'snapshot_not_found', 'dataset snapshot not found');
    }
    const hash = found.data.snapshotHash || found.data.hash;
    return { payloadHash: normalizeHash(hash), resourceId, label: `snapshot ${resourceId}` };
  }
  const collection = kind === 'report' ? COLLECTIONS.reports : COLLECTIONS.approvals;
  if (kind === 'approval' || kind === 'report') {
    const found = await getDocumentOrNull<any>(ctx.client, collection, resourceId);
    if (!found || found.data.tenant !== ctx.principal.tenantKey) {
      throw apiError(404, 'resource_not_found', `${kind} not found`);
    }
    return {
      payload: found.data,
      payloadSnapshot: snapshotJson(found.data),
      resourceId,
      label: String(found.data.title || found.data.name || resourceId),
    };
  }
  throw apiError(400, 'invalid_request', 'a resource is required for this signature kind');
}

async function targetFromBody(
  ctx: WriteContext,
  config: ServiceConfig,
  kind: SignatureKind,
  resourceId: string | undefined,
  payload: unknown,
): Promise<Target> {
  if (kind === 'payload') {
    if (payload === undefined) throw apiError(400, 'field_required', 'payload is required');
    return { payload, payloadSnapshot: snapshotJson(payload), label: 'inline payload' };
  }
  if (!resourceId) throw apiError(400, 'field_required', 'resourceId is required');
  return loadCurrentPayload(ctx, config, kind, resourceId);
}

function signatureView(record: SignatureRecord, includeSnapshot = false) {
  return {
    id: record.id,
    kind: record.kind,
    ...(record.resourceId ? { resourceId: record.resourceId } : {}),
    status: record.status,
    payloadHash: record.payloadHash,
    payloadType: record.payloadType,
    ...(record.purpose ? { purpose: record.purpose } : {}),
    signedAt: record.signedAt,
    signedBy: record.signedBy,
    signerKind: record.signerKind,
    timestampStatus: record.envelope.timestamp?.status || 'none',
    ...(record.envelope.timestamp?.genTime ? { timestampGenTime: record.envelope.timestamp.genTime } : {}),
    ...(record.envelope.timestamp?.tsa ? { timestampTsa: record.envelope.timestamp.tsa } : {}),
    ...(record.revokedAt ? { revokedAt: record.revokedAt } : {}),
    ...(record.revokedBy ? { revokedBy: record.revokedBy } : {}),
    ...(record.revokeReason ? { revokeReason: record.revokeReason } : {}),
    envelope: record.envelope,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    ...(includeSnapshot && record.payloadSnapshot ? { payloadSnapshot: record.payloadSnapshot } : {}),
  };
}

export async function createSignatureRecord(
  ctx: WriteContext,
  config: ServiceConfig,
  input: {
    kind: SignatureKind;
    target: Target;
    purpose?: string;
    keyId?: string;
    keyName?: string;
    idempotencyKey?: string;
  },
): Promise<{ record: SignatureRecord; replayed: boolean }> {
  const tenant = ctx.principal.tenantKey;
  await ensureCollection(ctx.client, COLLECTIONS.signatures);
  const requestedKey = input.keyId || input.keyName || '';
  const deterministic = input.idempotencyKey
    ? 'sig_' + createHash('sha256').update(JSON.stringify([
      tenant, input.kind, input.target.resourceId || '', input.purpose || '', requestedKey, input.idempotencyKey,
    ])).digest('hex').slice(0, 32)
    : undefined;
  if (deterministic) {
    const existing = await getDocumentOrNull<SignatureRecord>(ctx.client, COLLECTIONS.signatures, deterministic);
    if (existing && existing.data.tenant === tenant) return { record: existing.data, replayed: true };
  }
  const envelope: SignatureEnvelope = await tier1Sign(config, {
    ...(input.keyId ? { keyId: input.keyId } : {}),
    ...(input.keyName ? { keyName: input.keyName } : {}),
    ...(input.target.payload !== undefined ? { payload: input.target.payload } : {}),
    ...(input.target.payloadHash !== undefined ? { payloadHash: input.target.payloadHash, payloadType: 'hash' } : {}),
    ...(input.purpose ? { purpose: input.purpose } : {}),
    caller: ctx.caller,
  });
  const id = deterministic || `sig_${randomUUID()}`;
  const now = new Date().toISOString();
  const record = await createScoped<SignatureRecord>(ctx.client, COLLECTIONS.signatures, ctx.principal, {
    id,
    kind: input.kind,
    ...(input.target.resourceId ? { resourceId: input.target.resourceId } : {}),
    payloadHash: envelope.payloadHash,
    payloadType: envelope.payloadType,
    ...(input.purpose ? { purpose: input.purpose } : {}),
    envelope,
    ...(input.target.payloadSnapshot ? { payloadSnapshot: input.target.payloadSnapshot } : {}),
    signedAt: envelope.signedAt,
    signedBy: principalLabel(ctx.principal),
    signerKind: envelope.signer.kind,
    status: 'active',
  } as any);
  await recordAudit(ctx.client, config, {
    tenant,
    actor: ctx.principal.subject,
    action: 'signature.create',
    correlationId: randomUUID(),
    details: {
      signatureId: record.id, kind: record.kind, resourceId: record.resourceId,
      keyId: envelope.keyId, payloadHash: record.payloadHash, purpose: record.purpose,
    },
  });
  return { record, replayed: false };
}

export function registerSignatureRoutes(app: Express, config: ServiceConfig): void {
  const ready = async (client: any) => ensureCollection(client, COLLECTIONS.signatures);

  app.post('/v1/capabilities/signatures', handler(async (req, res) => {
    if (!config.signingEnabled) throw apiError(503, 'signing_disabled', 'digital signatures are not enabled on this deployment');
    const ctx = await writeContext(req, config);
    await ready(ctx.client);
    const body = (req.body || {}) as Record<string, unknown>;
    const kind = kindValue(body.kind);
    const resourceId = body.resourceId === undefined ? undefined : String(body.resourceId).trim().slice(0, 200);
    const purpose = body.purpose === undefined ? undefined : String(body.purpose).trim().slice(0, 300);
    const keyId = body.keyId === undefined ? undefined : String(body.keyId);
    const keyName = body.keyName === undefined ? undefined : String(body.keyName).trim();
    if (keyId && keyName) throw apiError(400, 'invalid_request', 'provide keyId or keyName, not both');
    const target = await targetFromBody(ctx, config, kind, resourceId, body.payload);
    const idempotencyKey = String(req.header('idempotency-key') || req.header('x-idempotency-key') || '').trim().slice(0, 200) || undefined;
    const result = await createSignatureRecord(ctx, config, {
      kind, target, ...(purpose ? { purpose } : {}),
      ...(keyId ? { keyId } : {}), ...(keyName ? { keyName } : {}),
      ...(idempotencyKey ? { idempotencyKey } : {}),
    });
    res.status(result.replayed ? 200 : 201).json({ ...signatureView(result.record, true), replayed: result.replayed });
  }));

  app.get('/v1/capabilities/signatures', handler(async (req, res) => {
    const ctx = await authenticatedReadContext(req, config);
    const kind = req.query.kind === undefined ? undefined : kindValue(req.query.kind);
    const status = req.query.status === undefined ? undefined : String(req.query.status);
    if (status && !['active', 'revoked', 'superseded'].includes(status)) throw apiError(400, 'invalid_request', 'invalid status');
    const resourceId = req.query.resourceId === undefined ? undefined : String(req.query.resourceId);
    const limit = Math.min(Math.max(Number(req.query.limit || 50), 1), 200);
    const offset = Math.max(Number(req.query.offset || 0), 0);
    const where: Record<string, unknown> = {};
    if (kind) where.kind = kind;
    if (status) where.status = status;
    if (resourceId) where.resourceId = resourceId;
    const result = await listScoped<SignatureRecord>(ctx.client, COLLECTIONS.signatures, ctx.principal, {
      where, orderBy: { field: 'createdAt', direction: 'desc' }, limit, offset,
    });
    res.json({ items: result.items.map((item) => signatureView(item)), total: result.total, limit, offset });
  }));

  app.get('/v1/capabilities/signatures/:id', handler(async (req, res) => {
    const ctx = await authenticatedReadContext(req, config);
    const { record } = await getScoped<SignatureRecord>(ctx.client, COLLECTIONS.signatures, String(req.params.id), ctx.principal, 'signature_not_found');
    res.json(signatureView(record, true));
  }));

  app.post('/v1/capabilities/signatures/:id/verify', handler(async (req, res) => {
    const ctx = await authenticatedReadContext(req, config);
    const { record } = await getScoped<SignatureRecord>(ctx.client, COLLECTIONS.signatures, String(req.params.id), ctx.principal, 'signature_not_found');
    let currentHash: string | undefined;
    let resourceMatch: boolean | null = record.kind === 'payload' ? null : false;
    if (record.kind === 'file' && record.resourceId) {
      try {
        const found = await loadFile(ctx.client, record.resourceId, ctx);
        if (!(found.data as any).deletedAt) {
          const bytes = await readFileBytes(ctx.client, config, found);
          currentHash = digestFile(bytes);
          resourceMatch = currentHash === record.payloadHash;
        }
      } catch (error: any) {
        if (error?.status !== 404) throw error;
      }
    } else if (record.kind === 'dataset-snapshot' && record.resourceId) {
      const found = await getDocumentOrNull<any>(ctx.client, COLLECTIONS.datasetSnapshots, record.resourceId);
      if (found && found.data.tenant === ctx.principal.tenantKey) {
        const raw = found.data.snapshotHash || found.data.hash;
        if (raw) {
          currentHash = normalizeHash(raw);
          resourceMatch = currentHash === record.payloadHash;
        }
      }
    } else if (record.payloadSnapshot) {
      const current = await (record.kind === 'report'
        ? getDocumentOrNull<any>(ctx.client, COLLECTIONS.reports, record.resourceId || '')
        : record.kind === 'approval'
          ? getDocumentOrNull<any>(ctx.client, COLLECTIONS.approvals, record.resourceId || '')
          : Promise.resolve(null));
      if (current && current.data.tenant === ctx.principal.tenantKey) {
        currentHash = digestFile(Buffer.from(JSON.stringify(current.data), 'utf8'));
        resourceMatch = isDeepStrictEqual(current.data, JSON.parse(record.payloadSnapshot));
      }
    }
    const verification = await tier1Verify(
      config,
      record.envelope,
      record.payloadSnapshot ? { payload: JSON.parse(record.payloadSnapshot) } : { payloadHash: record.payloadHash },
      ctx.caller,
    );
    const revoked = record.status === 'revoked';
    const trusted = verification.valid === true && verification.trusted === true && !revoked
      && (resourceMatch !== false);
    const reason = revoked ? 'signature_revoked'
      : resourceMatch === false ? (currentHash ? 'resource_changed' : 'resource_unavailable')
        : verification.trusted === false ? (verification.reason || 'signature_untrusted')
          : verification.valid === false ? (verification.reason || 'signature_invalid')
            : undefined;
    await recordAudit(ctx.client, config, {
      tenant: ctx.principal.tenantKey,
      actor: ctx.principal.subject,
      action: 'signature.verify',
      correlationId: correlationIdOf(req),
      details: { signatureId: record.id, valid: verification.valid === true, trusted, reason, resourceMatch },
    });
    res.json({
      valid: verification.valid === true,
      trusted,
      ...(reason ? { reason } : {}),
      keyId: verification.keyId,
      keyStatus: verification.keyStatus,
      payloadHash: record.payloadHash,
      ...(currentHash ? { currentHash } : {}),
      resourceMatch,
      signedAt: record.signedAt,
      timestampStatus: verification.timestampStatus || record.envelope.timestamp?.status || 'none',
      ...(verification.timestampGenTime ? { timestampGenTime: verification.timestampGenTime } : {}),
      ...(verification.timestampTsa ? { timestampTsa: verification.timestampTsa } : {}),
      ...(verification.timestampError ? { timestampError: verification.timestampError } : {}),
      signature: signatureView(record),
    });
  }));

  app.post('/v1/capabilities/signatures/:id/revoke', handler(async (req, res) => {
    const ctx = await writeContext(req, config);
    const { record } = await getScoped<SignatureRecord>(ctx.client, COLLECTIONS.signatures, String(req.params.id), ctx.principal, 'signature_not_found');
    if (record.status === 'revoked') throw apiError(409, 'already_revoked', 'this signature is already revoked');
    if (!isTenantAdmin(ctx.principal) && !isAdmin(ctx.principal) && record.signedBy !== principalLabel(ctx.principal)) {
      throw apiError(403, 'forbidden', 'only the signer or an organization administrator may revoke this signature');
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const reason = String(body.reason || '').trim().slice(0, 500);
    if (!reason) throw apiError(400, 'field_required', 'a revocation reason is required');
    const updated = await updateScoped<SignatureRecord>(ctx.client, COLLECTIONS.signatures, record.id, ctx.principal, {
      status: 'revoked',
      revokedAt: new Date().toISOString(),
      revokedBy: principalLabel(ctx.principal),
      revokeReason: reason,
    });
    await recordAudit(ctx.client, config, {
      tenant: ctx.principal.tenantKey,
      actor: ctx.principal.subject,
      action: 'signature.revoke',
      correlationId: correlationIdOf(req),
      details: { signatureId: record.id, reason },
    });
    res.json(signatureView(updated, true));
  }));
}
