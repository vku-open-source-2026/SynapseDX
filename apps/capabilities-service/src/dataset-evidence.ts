// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { createHash } from 'node:crypto';
import type { SynapseOneClient } from '@synapseone/sdk';
import { apiError } from './errors';
import { COLLECTIONS, CapabilityRecord, queryDocuments } from './platform';

export async function* datasetPages(client: SynapseOneClient, datasetId: string) {
  let cursor: string | undefined;
  let expected: number | undefined;
  let count = 0;
  const seen = new Set<string>();
  do {
    const page = await queryDocuments<CapabilityRecord>(client, COLLECTIONS.records, {
      where: { datasetId }, orderBy: { field: 'id', direction: 'asc' }, limit: 250, cursor,
    });
    expected ??= page.total;
    if (expected !== page.total) {
      throw apiError(409, 'version_conflict', 'dataset changed during the scan; retry');
    }
    for (const row of page.items) {
      if (seen.has(row.id)) throw apiError(409, 'version_conflict', 'duplicate row during dataset scan; retry');
      seen.add(row.id);
    }
    count += page.items.length;
    if (page.nextCursor && (!page.items.length || page.nextCursor === cursor)) {
      throw apiError(503, 'dependency_unavailable', 'incomplete dataset page');
    }
    yield page.items;
    cursor = page.nextCursor || undefined;
  } while (cursor);
  if (count !== expected) throw apiError(409, 'version_conflict', 'incomplete dataset scan; retry');
}

export async function datasetFingerprint(
  client: SynapseOneClient, datasetId: string, visit?: (row: CapabilityRecord) => void,
) {
  const hash = createHash('sha256');
  for await (const page of datasetPages(client, datasetId)) {
    for (const row of page) {
      hash.update(JSON.stringify([row.id, row.version, row.data])).update('\n');
      visit?.(row.data);
    }
  }
  return hash.digest('hex');
}
