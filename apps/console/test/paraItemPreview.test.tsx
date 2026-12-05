// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
// @vitest-environment jsdom
import * as React from "react";
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ParaItemPreview, readParaDownload, type ParaSourceItem } from '../src/components/workspaces/ParaItemPreview';
import { api } from '../src/lib/api';

function show(item: ParaSourceItem, product?: string) {
  const client = new QueryClient();
  render(<QueryClientProvider client={client}><ParaItemPreview item={item} product={product} /></QueryClientProvider>);
}

function textOf(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener('load', () => resolve(String(reader.result)));
    reader.addEventListener('error', () => reject(reader.error));
    reader.readAsText(blob);
  });
}

const wiki: ParaSourceItem = { kind: 'wiki', id: 'sop-actual', title: 'Quy trình bảo trì' };
const dataset: ParaSourceItem = { kind: 'dataset', id: 'maintenance', title: 'Bảo trì' };

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('reads Wiki Markdown from the authorized source and links to the exact product Wiki page', async () => {
  const markdown = '# Hướng dẫn\n\nKiểm tra van nước.';
  const get = vi.spyOn(api, 'get').mockResolvedValue({ page: { markdown, title: wiki.title }, workspace: { name: 'Bảo trì' } });
  show(wiki, 'city');
  await screen.findByText('Kiểm tra van nước.');
  const link = screen.getByRole('link', { name: /Mở trang Wiki/ });
  expect(link.getAttribute('href')).toBe('/workspace?product=city&page=city-common-workspace&section=workspace&wikiPage=sop-actual');
  expect(get).toHaveBeenCalledWith('/v1/capabilities/pages/sop-actual');
  const download = await readParaDownload(wiki);
  expect(download.filename).toBe('Quy trình bảo trì.md');
  expect(await textOf(download.blob)).toBe(markdown);
});

it('shows dataset records with real pagination and preserves row totals', async () => {
  const get = vi.spyOn(api, 'get').mockImplementation(async path => path.includes('offset=0')
    ? { total: 26, items: Array.from({length: 25}, (_, i) => ({ id: 'job-' + i, data: { status: 'Đang làm' } })) } as never
    : { total: 26, items: [{ id: 'job-25', data: { status: 'Đã xong', hours: 0 } }] } as never);
  show(dataset);
  expect(await screen.findByText('1–25 / 26 bản ghi')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Trang sau' }));
  expect(await screen.findByText('26–26 / 26 bản ghi')).toBeTruthy();
  expect(screen.getByText('Đã xong')).toBeTruthy();
  expect(screen.getByText('0')).toBeTruthy();
  expect(get).toHaveBeenLastCalledWith('/v1/capabilities/datasets/maintenance/records?limit=25&offset=25');
});

it('exports every dataset page without interpreting cells as spreadsheet formulas', async () => {
  const get = vi.spyOn(api, 'get').mockResolvedValueOnce({
    total: 2, nextCursor: 'page-two', items: [{ id: 'job-1', data: { text: '=1+1', hours: -2 } }],
  }).mockResolvedValueOnce({
    total: 2, nextCursor: null, items: [{ id: 'job-2', data: { text: 'quoted "value"', hours: 0 } }],
  });
  const { blob, filename } = await readParaDownload(dataset);
  expect(filename).toBe('Bảo trì.csv');
  const body = await textOf(blob);
  expect(body).toContain('"job-1","\'=1+1","-2"');
  expect(body).toContain('"job-2","quoted ""value""","0"');
  expect(get.mock.lastCall?.[0]).toContain('cursor=page-two');
});

it('does not silently export duplicate rows if the dataset changes during download', async () => {
  const page = { total: 2, items: [{ id: 'job-1', data: { text: 'ok' } }] };
  vi.spyOn(api, 'get').mockResolvedValue(page);
  await expect(readParaDownload(dataset)).rejects.toThrow('Dữ liệu thay đổi khi tải.');
});

it('downloads original and shared P.A.R.A files through their separate content routes', async () => {
  const { httpClient } = await import('../src/lib/httpClient');
  const blob = new Blob(['Checklist'], { type: 'text/plain' });
  const get = vi.spyOn(httpClient, 'get').mockResolvedValue({ data: blob });
  const own = { kind: 'file', id: 'own', title: 'Checklist.txt', storageKind: 'personal' } as const;
  const shared = { ...own, id: 'alias', storageKind: 'shared' } as const;
  expect(await readParaDownload(own)).toEqual({ blob, filename: 'Checklist.txt' });
  expect(await readParaDownload(shared)).toEqual({ blob, filename: 'Checklist.txt' });
  expect(get.mock.calls.map(([url]) => url)).toEqual([
    '/v1/capabilities/para/personal/files/own/content', '/v1/capabilities/para/shares/alias/content',
  ]);
});
