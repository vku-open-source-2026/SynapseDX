// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
// @vitest-environment jsdom
import * as React from "react";
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '../src/lib/api';
import { DxPortalView } from '../src/components/workspaces/DxPortalView';
import { hpdiScores } from '../src/components/workspaces/HpdiDashboard';

function show(initialTab: 'portal' | 'hpdi' | 'multitask') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}>
    <DxPortalView initialTab={initialTab} grantedApps={[]} onOpenChat={vi.fn()}
      onSelectApp={vi.fn()} onOpenDrive={vi.fn()} onOpenSection={vi.fn()} />
  </QueryClientProvider>);
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('keeps unavailable DSS rates distinct from zero and leaves DTI scores unfilled', async () => {
  const get = vi.spyOn(api, 'get').mockResolvedValue({
    activeSource: { label: 'Tasks' },
    lagging: { totalReceived: 0, completionRatePct: null },
    leading: { pendingApprovals: 3 },
  });
  show('hpdi');
  expect(await screen.findByText(/Đã tiếp nhận: 0 · Tỷ lệ hoàn thành: —/)).toBeTruthy();
  expect(screen.getByText(/Yêu cầu chờ duyệt: 3/)).toBeTruthy();
  expect(screen.queryByRole('img')).toBeNull();
  expect(get.mock.calls.map(([path]) => path)).toEqual(['/v1/capabilities/dss/executive']);
  const zero = { earned: '0', max: '10', supp: '1' };
  expect(hpdiScores([zero, zero, zero])).toEqual([100, 0, 0, 0]);
  expect(hpdiScores([zero, zero, { ...zero, earned: '' }])).toBeNull();
});

it('shows successful portal sources beside a failed source', async () => {
  vi.spyOn(api, 'get').mockImplementation(async path => {
    if (path.endsWith('/inbox')) return { items: [{ id: 'i1', title: 'Inbox item', status: 'read' }] };
    if (path.includes('/approvals')) throw new Error('Approvals unavailable');
    if (path.includes('/files?')) return { items: [{ id: 'f1', filename: 'SOP.pdf' }] };
    return { items: [] };
  });
  show('portal');
  expect(await screen.findByText('SOP.pdf')).toBeTruthy();
  expect(await screen.findByText('Đã đọc')).toBeTruthy();
  expect(screen.getByRole('alert').textContent).toContain('Approvals unavailable');
  expect(screen.queryByText('Không có thông báo mới')).toBeNull();
});

it('never renders empty board counts while records load or fail', async () => {
  let rejectRecords!: (error: Error) => void;
  vi.spyOn(api, 'get').mockImplementation(async path => {
    if (path.includes('/records?')) return new Promise((_, reject) => { rejectRecords = reject; });
    return [{ id: 'tasks', name: 'Tasks' }];
  });
  show('multitask');
  await screen.findByRole('option', { name: 'Tasks' });
  expect(screen.queryByText('Trống')).toBeNull();
  rejectRecords(new Error('Records unavailable'));
  expect((await screen.findByRole('alert')).textContent).toContain('Records unavailable');
  expect(screen.queryByText('Trống')).toBeNull();
});
