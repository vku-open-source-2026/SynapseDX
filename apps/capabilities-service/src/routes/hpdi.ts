// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { createHash } from 'node:crypto';
import type { Express, Request } from 'express';
import { hasWriteScope } from '../auth';
import type { ServiceConfig } from '../config';
import { apiError } from '../errors';
import { HPDI_METHOD_VERSION, HPDI_RECORDS_PATH, hpdiScores, parseHpdiAssessment } from '../hpdi-method';
import type { HpdiAssessment } from '../hpdi-method';
import { handler } from '../http';
import { parsePagination } from '../pagination';
import { COLLECTIONS, ensureCollection, getDocumentOrNull, isConflict, queryDocuments } from '../platform';
import { authenticatedReadContext, writeContext } from './shared';

const collection = COLLECTIONS.hpdiAssessments;
type StoredAssessment = HpdiAssessment & { tenant: string };

function assertOrganizationView(req: Request) {
  if (req.header('x-workspace-app')) {
    throw apiError(400, 'invalid_request', 'HPDI assessments use the organization workspace');
  }
}

function publicAssessment({ tenant: _tenant, ...assessment }: StoredAssessment): HpdiAssessment {
  return assessment;
}

export function registerHpdiRoutes(app: Express, config: ServiceConfig): void {
  app.get(HPDI_RECORDS_PATH, handler(async (req, res) => {
    assertOrganizationView(req);
    const { client, principal } = await authenticatedReadContext(req, config);
    const result = await queryDocuments<StoredAssessment>(client, collection, {
      ...parsePagination(req, 100),
      where: { tenant: principal.tenantKey },
      orderBy: { field: 'createdAt', direction: 'desc' },
    });
    const items = result.items.filter(item => item.data.tenant === principal.tenantKey)
      .map(item => publicAssessment(item.data));
    res.setHeader('cache-control', 'no-store');
    res.json({ ...result, items, permissions: { canSave: hasWriteScope(principal) } });
  }));

  app.post(HPDI_RECORDS_PATH, handler(async (req, res) => {
    assertOrganizationView(req);
    const { client, principal } = await writeContext(req, config);
    const input = parseHpdiAssessment(req.body);
    if (!input) throw apiError(400, 'invalid_request', 'HPDI requires a valid period, DTI source, scores and evidence for each axis');

    const tenant = principal.tenantKey;
    const createdBy = principal.subject;
    const id = createHash('sha256').update(JSON.stringify([HPDI_METHOD_VERSION, tenant, createdBy, input])).digest('hex');
    const record: StoredAssessment = {
      ...input, id, tenant, createdBy, createdAt: new Date().toISOString(),
      methodVersion: HPDI_METHOD_VERSION, scores: hpdiScores(input.axes),
    };
    await ensureCollection(client, collection);
    try {
      await client.base.createDocument(collection, { id, data: record });
    } catch (error) {
      if (!isConflict(error)) throw error;
      const existing = await getDocumentOrNull<StoredAssessment>(client, collection, id);
      if (!existing || existing.data.tenant !== tenant || existing.data.createdBy !== createdBy) throw error;
      res.status(200).json(publicAssessment(existing.data));
      return;
    }
    res.status(201).json(publicAssessment(record));
  }));
}
