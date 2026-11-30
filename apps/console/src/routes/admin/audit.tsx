// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { createFileRoute } from '@tanstack/react-router';
import { AuditPage } from '../../pages/admin/AuditPage';

// Server-side audit filters: short safe strings only (no quotes/brackets).
const SAFE_FILTER = /^[A-Za-z0-9._\-:@/ ]{1,64}$/;

function safeParam(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (!SAFE_FILTER.test(trimmed)) return undefined;
  return trimmed;
}

export const Route = createFileRoute('/admin/audit')({
  validateSearch: (search: Record<string, unknown>): {
    action?: string;
    actor?: string;
    datasetId?: string;
    pluginId?: string;
    offset?: number;
  } => ({
    ...(safeParam(search.action) ? { action: safeParam(search.action) } : {}),
    ...(safeParam(search.actor) ? { actor: safeParam(search.actor) } : {}),
    ...(safeParam(search.datasetId) ? { datasetId: safeParam(search.datasetId) } : {}),
    ...(safeParam(search.pluginId) ? { pluginId: safeParam(search.pluginId) } : {}),
    ...(typeof search.offset === 'string' && /^\d+$/.test(search.offset)
      ? { offset: Number(search.offset) }
      : typeof search.offset === 'number' &&
          Number.isInteger(search.offset) &&
          search.offset >= 0
        ? { offset: search.offset }
        : {}),
  }),
  component: AuditPage,
});
