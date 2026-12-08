// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import type { Snapshot } from './public-data';

export const product = {
  name: 'SynapseDX',
  accent: '#075985',
  description: 'Không gian làm việc và dữ liệu mở',
  overview: 'Không gian làm việc Synapse',
  body: 'Mở workspace của bạn hoặc tra cứu các bộ dữ liệu đã công bố.',
  section: 'Danh mục dữ liệu',
  route: 'datasets',
  url: 'https://synapsedx.sbs/v1/capabilities/datasets',
  primaryLink: { label: 'Mở workspace', url: 'https://synapsedx.sbs/workspace' },
  links: [{ label: 'Bảng điều khiển quản lý', url: 'https://synapsedx.sbs/admin' }],
  parse(value: unknown): Omit<Snapshot, 'updatedAt'> {
    if (!Array.isArray(value)) throw new Error('Danh mục công khai không hợp lệ');
    const entries = value.filter((row) => row?.public === true && typeof row.id === 'string')
      .slice(0, 150).map((row) => ({
        id: String(row.id).slice(0, 128),
        title: (typeof row.name === 'string' ? row.name : row.id).slice(0, 200),
        detail: [row.license, row.description].filter((field) => typeof field === 'string').join(' · ').slice(0, 450),
      }));
    return { summary: `${entries.length} bộ dữ liệu công khai`, entries };
  },
};
