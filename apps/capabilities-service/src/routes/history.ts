// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** Read-only historical reconstruction from the protected audit journal. */
import { Express, Request } from 'express';
import { ServiceConfig } from '../config';
import { apiError } from '../errors';
import { handler } from '../http';
import { validateDatasetId } from '../ids';
import { COLLECTIONS } from '../platform';
import { authenticatedReadContext } from './shared';

function isoAt(value: unknown): string {
  const raw = String(value || '').trim();
  const parsed = Date.parse(raw);
  if (!raw || !Number.isFinite(parsed)) {
    throw apiError(400, 'invalid_request', 'at must be an ISO-8601 timestamp');
  }
  return new Date(parsed).toISOString();
}

export function registerHistoryRoutes(app: Express, _config: ServiceConfig): void {
  app.get('/v1/capabilities/history/reconstruct', handler(async (req: Request, res) => {
    const { principal, client } = await authenticatedReadContext(req, _config);
    const datasetId = validateDatasetId(String(req.query.dataset_id || ''));
    const at = isoAt(req.query.at);
    const limitRaw = Number(req.query.limit || 5000);
    const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(Math.floor(limitRaw), 1), 5000) : 5000;
    const organization = principal.sourceTenantKey || principal.org || principal.tenantKey;
    const path = `/v1/base/collections/${encodeURIComponent(COLLECTIONS.records)}/protected-audit?before=${encodeURIComponent(at)}&limit=${limit}`;
    let response: any;
    try {
      response = await client.http.call('GET', path);
    } catch (error) {
      throw apiError(502, 'history_unavailable', 'The authoritative protected audit journal is unavailable.');
    }
    const entries: any[] = Array.isArray(response?.items) ? response.items : [];
    const latest = new Map<string, any>();
    for (const entry of entries) {
      const metadata = entry?.envelope?.product_metadata;
      if (metadata?.dataset_id !== datasetId) continue;
      const stateOrg = entry?.envelope?.organization_id || entry?.after_state?.data?.organization_id;
      if (organization && stateOrg && stateOrg !== organization) continue;
      const documentId = String(entry.document_id || entry.after_state?.id || '');
      if (!documentId) continue;
      latest.set(documentId, {
        id: documentId,
        version: entry.after_state?.version ?? entry.record_version ?? null,
        at: entry.occurred_at,
        operation_id: entry.operation_id,
        audit_id: entry.audit_id,
        entry_hash: entry.entry_hash,
        data: entry.after_state?.data ?? entry.after_state ?? null,
      });
    }
    const items = [...latest.values()].sort((a, b) => String(a.id).localeCompare(String(b.id)));
    res.setHeader('cache-control', 'no-store');
    res.json({
      dataset_id: datasetId,
      at,
      organization,
      scanned_entries: entries.length,
      items,
      total: items.length,
      read_only: true,
    });
  }));
}
