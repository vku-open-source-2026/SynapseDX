// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
// @vitest-environment jsdom
import * as React from "react";
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ExecutiveDssDashboard, type DssExecutiveResponse } from '../src/components/workspaces/ExecutiveDssDashboard';
import { api } from '../src/lib/api';

function show(rows = 16) {
  const fixture: DssExecutiveResponse = {
    generatedAt: '2026-12-05T12:00:00Z', days: 30, slaHours: 48,
    permissions: { canClosePeriod: true },
    activeSource: { id: 'tasks', label: 'Công việc' }, previewFingerprint: 'a'.repeat(64),
    lagging: { totalReceived: rows, completedCount: 1, completionRatePct: 10, avgCycleHours: 48, slaMetPct: 100, trustScorePct: null },
    leading: { backlogCount: 8, backlogRatePct: 80, overdueCount: 3, pendingApprovals: 2, runningProcesses: 0, avgOpenLagHours: 24 },
    maturity: { level: 3, nextPeriodForecast: null, trendDeltaPct: null },
    timeSeries: [{ date: '2026-12-01', total: rows, open: 0, closed: 0 }, { date: '2026-12-03', total: 0, open: 0, closed: 1 }],
    byPriority: [], byCategory: [], workloadByAssignee: [],
    sovereignty: { structuredCount: 0, unstructuredCount: 0, openFormatResourcesPct: null, nonOpenFormatResourcesCount: 0,
      wormLockedCount: 0, legalSnapshotsCount: 0, qualityRunsTotal: 0, qualityRunsPassed: 0, trustScorePct: null },
    facets: { assignees: [], priorities: [], categories: [], statuses: [] },
    items: Array.from({ length: rows }, (_, i) => ({ id: String(i + 1), title: `Hồ sơ ${i + 1}`,
      assignee: 'Điều phối viên', priority: 'high', category: 'Bảo trì', status: 'todo',
      createdAt: '2026-12-01T00:00:00Z', updatedAt: '', currentLagHours: 20, slaBreached: false })),
  };
  const get = vi.spyOn(api, 'get').mockResolvedValue(fixture);
  const client = new QueryClient();
  render(<QueryClientProvider client={client}><ExecutiveDssDashboard compact /></QueryClientProvider>);
  return get;
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('requires confirmation with source, UTC month, and explicit zero-row acknowledgment before sealing', async () => {
  const post = vi.spyOn(api, 'post').mockRejectedValue(new Error('fixture'));
  show(0);
  fireEvent.click(await screen.findByRole('button', { name: 'Chuẩn bị chốt kỳ' }));
  const dialog = within(screen.getByRole('dialog', { name: 'Xác nhận chốt kỳ DSS' }));
  expect(dialog.getByText('Công việc')).toBeTruthy();
  expect(dialog.getByText('Kỳ (UTC)')).toBeTruthy();
  expect(dialog.getByText(/Không có bản ghi khớp bộ lọc/)).toBeTruthy();
  expect(post).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByRole('button', { name: 'Xác nhận chốt 0 bản ghi' }));
  expect(post).toHaveBeenCalledWith('/v1/capabilities/dss/period-close', expect.objectContaining({
    datasetId: 'tasks', previewFingerprint: 'a'.repeat(64), period: expect.stringMatching(/^\d{4}-\d{2}$/),
  }));
});

it('shows a truthful range and preserves all rows through pagination', async () => {
  show();
  expect(await screen.findByText('Hiển thị 1–12 / 16 bản ghi')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Trang sau' }));
  expect(screen.getByText('Hiển thị 13–16 / 16 bản ghi')).toBeTruthy();
  expect(within(screen.getByRole('list', { name: 'Hồ sơ đối soát' })).getAllByRole('listitem')).toHaveLength(4);
});

it('shows completion by close day and only applies an explicitly labeled arrival-date filter', async () => {
  const get = show();
  const closedDay = await screen.findByText('2026-12-03', { selector: 'td' });
  expect(closedDay.closest('tr')?.textContent).toBe('2026-12-0301');
  fireEvent.click(screen.getByRole('button', { name: /Quá hạn SLA/ }));
  expect(screen.getByRole('button', { name: /Quá hạn SLA/ }).getAttribute('aria-pressed')).toBe('true');
  const date = await screen.findByLabelText('Lọc theo ngày tiếp nhận (UTC)');
  const firstDay = new Date().toISOString().slice(0, 7) + '-01';
  fireEvent.change(date, { target: { value: firstDay } });
  expect(get.mock.lastCall?.[0]).toContain(`crossDim=date&crossValue=${firstDay}`);
});
