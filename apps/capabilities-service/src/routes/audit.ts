// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/**
 * Audit and usage projection.
 *
 * Tier-2 records mutation audit entries in a Tier-1 Base collection; API usage
 * and IAM audit are projected from Tier-1 IAM (the credential-scoped source of
 * truth). Tier-3 never calls Tier-1 directly.
 */
import { Express } from 'express';
import { isAdmin, isMachineCredential } from '../auth';
import { ServiceConfig } from '../config';
import { apiError } from '../errors';
import { handler } from '../http';
import { parsePagination, setPageHeaders, stringParam } from '../pagination';
import { AuditRecord, COLLECTIONS, getDocumentOrNull, queryDocuments } from '../platform';
import { readContext } from './shared';

function usageFilter(req: import('express').Request): Record<string, unknown> {
  const filter: Record<string, unknown> = {};
  for (const key of ['from', 'to', 'feature', 'accountId', 'actor', 'method', 'q'] as const) {
    const value = stringParam(req.query[key], 200);
    if (value !== undefined) filter[key] = value;
  }
  const status = stringParam(req.query.status, 8);
  if (status !== undefined) {
    const parsed = Number(status);
    if (!Number.isInteger(parsed)) throw apiError(400, 'invalid_request', 'status must be an integer');
    filter.status = parsed;
  }
  return filter;
}

function auditText(value: unknown, name: string, max: number, required = true): string | undefined {
  if (value === undefined || value === null) {
    if (required) throw apiError(400, 'invalid_request', `${name} is required`);
    return undefined;
  }
  if (typeof value !== 'string') throw apiError(400, 'invalid_request', `${name} must be a string`);
  const trimmed = value.trim();
  if (!trimmed) {
    if (required) throw apiError(400, 'invalid_request', `${name} is required`);
    return undefined;
  }
  if (trimmed.length > max) throw apiError(400, 'invalid_request', `${name} exceeds ${max} characters`);
  return trimmed;
}

function auditObject(value: unknown, name: string): Record<string, unknown> | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw apiError(400, 'invalid_request', `${name} must be an object`);
  }
  return value as Record<string, unknown>;
}

export function registerAuditRoutes(app: Express, config: ServiceConfig): void {
  /**
   * Append-only business audit intake for a trusted product service. The
   * endpoint only creates; it exposes no update or delete lane. The actor is
   * asserted by the product service after its own verified authorization.
   */
  app.post('/v1/capabilities/audit/events', handler(async (req, res) => {
    const { principal, client } = await readContext(req, config);
    if (!principal || !isMachineCredential(principal)) {
      throw apiError(403, 'machine_credential_required', 'business audit append requires a product service credential');
    }
    const body = (req.body || {}) as Record<string, unknown>;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw apiError(400, 'invalid_request', 'the audit event must be a JSON object');
    }
    const allowed = new Set(['eventId','organizationId','product','entityType','entityId','action','actor','actorType','actorAuthority','datasetId','recordId','recordVersion','previousVersion','before','after','reason','evidence','approvalRef','policyVersion','correlationId','at','outcome']);
    const unknown = Object.keys(body).filter((key) => !allowed.has(key));
    if (unknown.length) {
      throw apiError(400, 'invalid_request', 'the audit event contains undeclared fields', { fields: unknown.slice(0, 10) });
    }
    const eventId = auditText(body.eventId, 'eventId', 160)!;
    if (!/^[A-Za-z0-9._:-]{8,160}$/.test(eventId)) {
      throw apiError(400, 'invalid_request', 'eventId has an unsupported format');
    }
    const organizationId = auditText(body.organizationId, 'organizationId', 128)!;
    if (principal.org && principal.org !== organizationId) {
      throw apiError(403, 'organization_mismatch', 'the audit event organization does not match the service credential');
    }
    const product = auditText(body.product, 'product', 40)!;
    const entityType = auditText(body.entityType, 'entityType', 80)!;
    const entityId = auditText(body.entityId, 'entityId', 200)!;
    const action = auditText(body.action, 'action', 120)!;
    const actor = auditText(body.actor, 'actor', 200)!;
    const actorType = auditText(body.actorType, 'actorType', 40, false) || 'human';
    const actorAuthority = auditText(body.actorAuthority, 'actorAuthority', 80, false);
    const datasetId = auditText(body.datasetId, 'datasetId', 100, false);
    const recordId = auditText(body.recordId, 'recordId', 200, false);
    const correlationId = auditText(body.correlationId, 'correlationId', 200, false) || `audit:${eventId}`;
    const reason = auditText(body.reason, 'reason', 4000, false);
    const approvalRef = auditText(body.approvalRef, 'approvalRef', 200, false);
    const policyVersion = auditText(body.policyVersion, 'policyVersion', 80, false);
    const outcome = auditText(body.outcome, 'outcome', 40, false);
    const at = auditText(body.at, 'at', 80, false) || new Date().toISOString();
    if (Number.isNaN(Date.parse(at))) throw apiError(400, 'invalid_request', 'at must be an ISO timestamp');
    const before = auditObject(body.before, 'before');
    const after = auditObject(body.after, 'after');
    if (body.evidence !== undefined && !Array.isArray(body.evidence)) {
      throw apiError(400, 'invalid_request', 'evidence must be an array');
    }
    const record = {
      id: eventId,
      at,
      actor,
      tenant: organizationId,
      action,
      ...(datasetId ? { datasetId } : {}),
      ...(recordId ? { recordId } : {}),
      correlationId,
      details: {
        product,
        entityType,
        entityId,
        actorType,
        ...(actorAuthority ? { actorAuthority } : {}),
        ...(recordId ? { recordId } : {}),
        ...(datasetId ? { datasetId } : {}),
        ...(body.recordVersion !== undefined ? { recordVersion: body.recordVersion } : {}),
        ...(body.previousVersion !== undefined ? { previousVersion: body.previousVersion } : {}),
        ...(before ? { before } : {}),
        ...(after ? { after } : {}),
        ...(reason ? { reason } : {}),
        ...(Array.isArray(body.evidence) ? { evidence: body.evidence.slice(0, 50) } : {}),
        ...(approvalRef ? { approvalRef } : {}),
        ...(policyVersion ? { policyVersion } : {}),
        ...(outcome ? { outcome } : {}),
      },
    };
    try {
      await client.base.createDocument(COLLECTIONS.audit, { id: eventId, data: record as unknown as Record<string, unknown> });
      res.status(201).json({ id: eventId, idempotent: false });
    } catch (error) {
      const existing = await getDocumentOrNull<AuditRecord>(client, COLLECTIONS.audit, eventId);
      if (existing) {
        res.json({ id: eventId, idempotent: true });
        return;
      }
      throw error;
    }
  }));


  app.get('/v1/capabilities/audit', handler(async (req, res) => {
    const { caller, principal, client } = await readContext(req, config);
    if (!caller.authenticated || !principal) throw apiError(401, 'unauthorized', 'audit queries require a verified credential');
    const pagination = parsePagination(req, config.maxPageSize);
    const action = stringParam(req.query.action, 64);
    const datasetId = stringParam(req.query.datasetId, 80);
    const recordId = stringParam(req.query.recordId, 256);
    const actor = stringParam(req.query.actor, 256);
    // Per-plugin audit lane: plugin lifecycle writes carry details.pluginId.
    const pluginId = stringParam(req.query.pluginId, 80);
    const conditions: Record<string, unknown>[] = [];
    if (!isAdmin(principal)) conditions.push({ tenant: principal.tenantKey });
    if (action) conditions.push({ action });
    if (datasetId) conditions.push({ datasetId });
    if (recordId) conditions.push({ recordId });
    if (actor) conditions.push({ actor });
    if (pluginId) conditions.push({ 'details.pluginId': pluginId });
    const where = conditions.length === 0 ? undefined : conditions.length === 1 ? conditions[0] : { and: conditions };
    const result = await queryDocuments<AuditRecord>(client, COLLECTIONS.audit, {
      ...(where ? { where } : {}),
      orderBy: { field: 'at', direction: 'desc' },
      limit: pagination.limit,
      offset: pagination.offset,
    });
    setPageHeaders(res, { total: result.total, limit: pagination.limit, offset: pagination.offset, nextCursor: result.nextCursor });
    res.json({
      items: result.items.map((item) => item.data),
      total: result.total,
      limit: pagination.limit,
      offset: pagination.offset,
      nextCursor: result.nextCursor,
    });
  }));

  app.get('/v1/capabilities/usage', handler(async (req, res) => {
    const { caller, client } = await readContext(req, config);
    if (!caller.authenticated) throw apiError(401, 'unauthorized', 'usage queries require a verified credential');
    const summary = await client.iam.usageSummary(usageFilter(req) as any);
    res.setHeader('cache-control', 'no-store');
    res.json(summary);
  }));

  app.get('/v1/capabilities/usage/events', handler(async (req, res) => {
    const { caller, client } = await readContext(req, config);
    if (!caller.authenticated) throw apiError(401, 'unauthorized', 'usage queries require a verified credential');
    const pagination = parsePagination(req, config.maxPageSize);
    const events = await client.iam.usageEvents({
      ...usageFilter(req),
      limit: pagination.limit,
      offset: pagination.offset,
    } as any);
    res.setHeader('cache-control', 'no-store');
    res.json(events);
  }));
}
