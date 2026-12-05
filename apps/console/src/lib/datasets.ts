// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { api } from './api';
import type { DatasetDto } from '../types';

/**
 * Read the whole tenant-visible catalog in bounded pages. The API returns at
 * most SYNAPSEDX_MAX_PAGE_SIZE rows per request, so a single limit=200 query
 * silently hid every older dataset from list and filter views.
 */
export async function fetchAllDatasets(pageSize = 200): Promise<DatasetDto[]> {
  const items: DatasetDto[] = [];
  let offset = 0;
  while (offset < 10_000) {
    const page = await api.get<DatasetDto[]>(
      `/v1/capabilities/datasets?limit=${pageSize}&offset=${offset}`,
    );
    const rows = page ?? [];
    items.push(...rows);
    if (rows.length < pageSize) break;
    offset += rows.length;
  }
  return items;
}
