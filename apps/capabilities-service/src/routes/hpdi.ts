// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { createHash } from 'node:crypto';
import type { Express, Request } from 'express';
import { isTenantAdmin } from '../auth';
import type { ServiceConfig } from '../config';
import { apiError } from '../errors';
import {
  HPDI_AUTOMATIC_PATH, HPDI_DSS_PATH, HPDI_DSS_TARGETS, HPDI_METHOD_VERSION, HPDI_OPERATIONAL_VERSION,
  HPDI_RECORDS_PATH, HPDI_SHARE_PATH, hpdiScores, operationalHpdiScores, parseHpdiAssessment,
} from '../hpdi-method';
import type { HpdiAssessment, HpdiDssShare, HpdiDssTarget, HpdiOperationalAssessment } from '../hpdi-method';
import { collectHpdiIndicators, hpdiWindow } from '../hpdi-operational';
import { handler } from '../http';
import { parsePagination } from '../pagination';
import { COLLECTIONS, correlationIdOf, ensureCollection, getDocumentOrNull, isConflict, queryDocuments, recordAudit } from '../platform';
import { authenticatedReadContext } from './shared';

type Stored<T> = T & { tenant: string };
type StoredShare = Stored<{ target: HpdiDssTarget; value: HpdiDssShare | null }>;
type SavedOperational = HpdiOperationalAssessment & { target: HpdiDssTarget };
const fingerprint = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

async function adminContext(req: Request, config: ServiceConfig) {
  if (req.header('x-workspace-app')) throw apiError(400, 'invalid_request', 'HPDI administration uses the organization workspace');
  const ctx = await authenticatedReadContext(req, config);
  if (!isTenantAdmin(ctx.principal)) throw apiError(403, 'forbidden', 'HPDI administration requires an organization administrator');
  return ctx;
}

function publicAssessment<T>({ tenant: _tenant, ...assessment }: Stored<T>): T {
  return assessment as T;
}

function targetOf(value: unknown): HpdiDssTarget {
  if (value === 'org' || value === 'city' || value === 'sos') return value;
  throw apiError(400, 'invalid_request', 'target must be org, city or sos');
}

export function registerHpdiRoutes(app: Express, config: ServiceConfig): void {
  app.get(HPDI_RECORDS_PATH, handler(async (req, res) => {
    const { client, principal } = await adminContext(req, config);
    const result = await queryDocuments<Stored<HpdiAssessment>>(client, COLLECTIONS.hpdiAssessments, {
      ...parsePagination(req, 100), where: { tenant: principal.tenantKey },
      orderBy: { field: 'createdAt', direction: 'desc' },
    });
    const items = result.items.filter(item => item.data.tenant === principal.tenantKey).map(item => publicAssessment(item.data));
    res.setHeader('cache-control', 'no-store');
    res.json({ ...result, items, permissions: { canSave: true } });
  }));

  app.post(HPDI_RECORDS_PATH, handler(async (req, res) => {
    const { client, principal } = await adminContext(req, config);
    const input = parseHpdiAssessment(req.body);
    if (!input) throw apiError(400, 'invalid_request', 'HPDI requires a valid period, DTI source, scores and evidence for each axis');
    const tenant = principal.tenantKey;
    const createdBy = principal.subject;
    const id = fingerprint([HPDI_METHOD_VERSION, tenant, createdBy, input]);
    const record: Stored<HpdiAssessment> = {
      ...input, id, tenant, createdBy, createdAt: new Date().toISOString(),
      methodVersion: HPDI_METHOD_VERSION, scores: hpdiScores(input.axes),
    };
    await ensureCollection(client, COLLECTIONS.hpdiAssessments);
    try {
      await client.base.createDocument(COLLECTIONS.hpdiAssessments, { id, data: record });
    } catch (error) {
      if (!isConflict(error)) throw error;
      const existing = await getDocumentOrNull<Stored<HpdiAssessment>>(client, COLLECTIONS.hpdiAssessments, id);
      if (!existing || existing.data.tenant !== tenant || existing.data.createdBy !== createdBy) throw error;
      res.status(200).json(publicAssessment(existing.data));
      return;
    }
    res.status(201).json(publicAssessment(record));
  }));

  app.get(HPDI_AUTOMATIC_PATH, handler(async (req, res) => {
    const { client, principal } = await adminContext(req, config);
    const result = await queryDocuments<Stored<SavedOperational>>(client, COLLECTIONS.hpdiOperational, {
      ...parsePagination(req, 100), where: { tenant: principal.tenantKey }, orderBy: { field: 'createdAt', direction: 'desc' },
    });
    res.setHeader('cache-control', 'no-store');
    res.json({ ...result, items: result.items.filter(item => item.data.tenant === principal.tenantKey).map(item => publicAssessment(item.data)) });
  }));

  app.post(HPDI_AUTOMATIC_PATH, handler(async (req, res) => {
    const { client, principal } = await adminContext(req, config);
    const target = targetOf(req.body?.target);
    const now = new Date();
    const createdAt = now.toISOString();
    const from = hpdiWindow(now);
    const tenant = principal.tenantKey;
    const indicators = await collectHpdiIndicators(client, tenant, target, from, createdAt);
    const id = fingerprint([HPDI_OPERATIONAL_VERSION, tenant, target, createdAt.slice(0, 10), indicators]);
    const record: Stored<SavedOperational> = {
      id, tenant, target, from, createdAt, period: createdAt.slice(0, 7),
      scope: HPDI_DSS_TARGETS[target], methodVersion: HPDI_OPERATIONAL_VERSION, indicators, ...operationalHpdiScores(indicators),
    };
    await ensureCollection(client, COLLECTIONS.hpdiOperational);
    try {
      await client.base.createDocument(COLLECTIONS.hpdiOperational, { id, data: record });
    } catch (error) {
      if (!isConflict(error)) throw error;
      const existing = await getDocumentOrNull<Stored<SavedOperational>>(client, COLLECTIONS.hpdiOperational, id);
      if (!existing || existing.data.tenant !== tenant) throw error;
      res.json(publicAssessment(existing.data));
      return;
    }
    res.status(201).json(publicAssessment(record));
  }));

  app.get(HPDI_SHARE_PATH, handler(async (req, res) => {
    const { client, principal } = await adminContext(req, config);
    const tenant = principal.tenantKey;
    const targets = Object.keys(HPDI_DSS_TARGETS) as HpdiDssTarget[];
    const shares = await Promise.all(targets.map(async target => {
      const found = await getDocumentOrNull<StoredShare>(client, COLLECTIONS.hpdiShares, fingerprint([tenant, target]));
      return [target, { version: found?.version ?? 0, value: found?.data.tenant === tenant ? found.data.value : null }];
    }));
    res.setHeader('cache-control', 'no-store');
    res.json({ shares: Object.fromEntries(shares) });
  }));

  app.put(HPDI_SHARE_PATH, handler(async (req, res) => {
    const { client, principal } = await adminContext(req, config);
    const target = targetOf(req.body?.target);
    const { assessmentId, version } = req.body;
    if (!Number.isSafeInteger(version) || version < 0 ||
        (assessmentId !== null && (typeof assessmentId !== 'string' || !/^[a-f0-9]{64}$/.test(assessmentId)))) {
      throw apiError(400, 'invalid_request', 'invalid assessment id or version');
    }

    const tenant = principal.tenantKey;
    let value: HpdiDssShare | null = null;
    if (assessmentId) {
      const manual = await getDocumentOrNull<Stored<HpdiAssessment>>(client, COLLECTIONS.hpdiAssessments, assessmentId);
      const operational = manual ? null : await getDocumentOrNull<Stored<SavedOperational>>(client, COLLECTIONS.hpdiOperational, assessmentId);
      const assessment = manual?.data ?? operational?.data;
      if (!assessment || assessment.tenant !== tenant) throw apiError(404, 'not_found', 'HPDI assessment not found');
      if (operational && operational.data.target !== target) {
        throw apiError(409, 'version_conflict', 'Choose the DSS that matches the operational assessment target');
      }
      if (!assessment.scores) throw apiError(409, 'version_conflict', 'HPDI has insufficient evidence for a complete radar');
      const { period, scope, methodVersion, scores } = assessment;
      value = { assessmentId, period, scope, methodVersion, scores, sharedAt: new Date().toISOString() };
    }

    const id = fingerprint([tenant, target]);
    const data: StoredShare = { tenant, target, value };
    await ensureCollection(client, COLLECTIONS.hpdiShares);
    if (version === 0) {
      await client.base.createDocument(COLLECTIONS.hpdiShares, { id, data });
    } else {
      await client.base.updateDocument(COLLECTIONS.hpdiShares, id, { ifVersion: version, data });
    }
    await recordAudit(client, config, {
      actor: principal.subject, tenant, action: value ? 'hpdi.share_to_dss' : 'hpdi.revoke_from_dss',
      correlationId: correlationIdOf(req), details: { target, assessmentId },
    });
    res.json({ target, value });
  }));

  app.get(HPDI_DSS_PATH, handler(async (req, res) => {
    const { client, principal } = await authenticatedReadContext(req, config);
    const tenant = principal.sourceTenantKey || principal.tenantKey;
    const target = principal.workspaceApp ?? 'org';
    const found = await getDocumentOrNull<StoredShare>(client, COLLECTIONS.hpdiShares, fingerprint([tenant, target]));
    res.setHeader('cache-control', 'no-store');
    const share = found?.data.tenant === tenant && found.data.target === target ? found.data.value : null;
    const mismatched = share?.methodVersion === HPDI_OPERATIONAL_VERSION && share.scope !== HPDI_DSS_TARGETS[target];
    res.json({ assessment: mismatched ? null : share });
  }));
}
