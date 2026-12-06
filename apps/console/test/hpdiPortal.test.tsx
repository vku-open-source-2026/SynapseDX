// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
// @vitest-environment jsdom
import * as React from "react";
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '../src/lib/api';
import { DxPortalView } from '../src/components/workspaces/DxPortalView';
import { HpdiDashboard } from '../src/components/workspaces/HpdiDashboard';

function show(view: 'home' | 'hpdi' | 'multitask', draftScope?: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>
    {view === 'hpdi' ? <HpdiDashboard draftScope={draftScope} /> :
      <DxPortalView view={view} grantedApps={[]} cacheScope="test" onOpenWiki={vi.fn()} onOpenInbox={vi.fn()}
        onSelectApp={vi.fn()} onOpenDrive={vi.fn()} />}
  </QueryClientProvider>);
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); localStorage.clear(); });

it('keeps unavailable DSS rates distinct from zero and leaves DTI scores unfilled', async () => {
  const get = vi.spyOn(api, 'get').mockResolvedValue({
    activeSource: { label: 'Tasks' },
    lagging: { totalReceived: 0, completionRatePct: null },
    leading: { pendingApprovals: 3 },
  });
  show('hpdi');
  expect(await screen.findByText(/Đã tiếp nhận 0 · Tỷ lệ hoàn thành —/)).toBeTruthy();
  expect(screen.getByText(/Yêu cầu chờ duyệt 3/)).toBeTruthy();
  expect(screen.queryByRole('img')).toBeNull();
  expect(get.mock.calls.map(([path]) => path)).toEqual(['/v1/capabilities/dss/executive']);
});

it('shows successful portal sources beside a failed source', async () => {
  vi.spyOn(api, 'get').mockImplementation(async path => {
    if (path.endsWith('/inbox')) return { items: [{ id: 'i1', title: 'Inbox item', status: 'read' }] };
    if (path.includes('/approvals')) throw new Error('Approvals unavailable');
    if (path.includes('/para/tree?')) return { items: [{ id: 'f1', kind: 'file', title: 'SOP.pdf', paraNodeId: 'res:documents' }] };
    return { items: [] };
  });
  show('home');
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


it('restores a radar draft for the same member and tenant and retains legacy input', async () => {
  vi.spyOn(api, 'get').mockImplementation(async path => path.includes('/hpdi/assessments') ? {
    items: [], total: 0, permissions: { canSave: false },
  } : {
    activeSource: { label: 'Tasks' }, lagging: { totalReceived: 0, completionRatePct: null },
    leading: { pendingApprovals: 0 },
  });
  const legacy = { earned: '8', max: '10', supp: '1' };
  localStorage.setItem('synapsedx.hpdi.v1:org-a:member', JSON.stringify([legacy, legacy, legacy]));
  const first = show('hpdi', 'org-a:member');
  expect(screen.getByText('Điểm từ bản nháp trước đây')).toBeTruthy();
  const earned = () => screen.getAllByLabelText('Điểm đạt', { exact: true }) as HTMLInputElement[];
  fireEvent.change(earned()[0], { target: { value: '6' } });
  first.unmount();
  const second = show('hpdi', 'org-b:member');
  expect(earned()[0].value).toBe('');
  expect(screen.queryByText('Điểm từ bản nháp trước đây')).toBeNull();
  second.unmount();
  show('hpdi', 'org-a:member');
  expect(earned()[0].value).toBe('6');
  expect(await screen.findByText(/Tài khoản này có quyền xem hồ sơ/)).toBeTruthy();
});
