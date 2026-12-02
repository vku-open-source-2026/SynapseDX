// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** Reports lane: saved queries, creation, visual tables/KPI cards, CSV export and dashboards. */
import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Play, FileDown, LayoutDashboard, Plus, Code2 } from 'lucide-react';
import { api } from '../../../lib/api';
import { relativeTime, previewJson } from '../../../lib/format';
import { useToastStore } from '../../../stores/toastStore';
import {
  Card,
  CardHeader,
  EmptyState,
  Button,
  Field,
  TableShell,
  Thead,
  Th,
  Td,
  Tr,
  inputClassName,
  selectClassName,
} from '../../../components/ui';
import { Modal } from '../../../components/Modal';
import type { DatasetDto } from '../../../types';

interface ReportItem {
  id: string;
  name: string;
  kind?: string;
  datasetId?: string;
  schedule?: { cron?: string } | null;
}
interface DashboardItem {
  id: string;
  name: string;
  widgets?: unknown[];
}
interface Widget {
  title?: string;
  reportId?: string;
  report?: { kind?: string; name?: string };
  error?: string;
  rows?: unknown;
}
interface ReportRunResult {
  report?: { name?: string; kind?: string };
  total?: number;
  generatedAt?: string;
  rows?: unknown;
}

function StructuredReportRows({ rows, kind }: { rows: unknown; kind?: string }) {
  const [showRaw, setShowRaw] = useState(false);
  const arr = Array.isArray(rows) ? rows : [];
  const first = arr[0] && typeof arr[0] === 'object' ? (arr[0] as Record<string, unknown>) : null;
  const cols = first ? Object.keys(first).slice(0, 7) : [];

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => setShowRaw((prev) => !prev)}
          className="inline-flex items-center gap-1 rounded-lg border border-dx-line px-2 py-1 text-[11px] font-semibold text-dx-muted hover:text-dx-fg"
        >
          <Code2 size={12} /> {showRaw ? 'Xem bảng trực quan' : 'Xem JSON thô'}
        </button>
      </div>
      {showRaw || !arr.length || !cols.length ? (
        <pre className="max-h-96 overflow-auto rounded-xl bg-slate-950 p-4 font-mono text-[11px] leading-5 text-slate-100">
          {previewJson(rows, 4000)}
        </pre>
      ) : kind === 'metric' && first && 'value' in first ? (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-5 text-center dark:border-indigo-900/50 dark:bg-indigo-950/40">
          <p className="text-xs font-semibold uppercase tracking-wider text-indigo-600">
            {String(first.aggregate || 'count')} {first.field ? `· ${String(first.field)}` : ''}
          </p>
          <p className="mt-1 font-mono text-3xl font-bold text-dx-fg">{String(first.value ?? 0)}</p>
        </div>
      ) : (
        <TableShell>
          <Thead>
            {cols.map((col) => (
              <Th key={col}>{col}</Th>
            ))}
          </Thead>
          <tbody>
            {arr.slice(0, 30).map((row, idx) => {
              const rec = (row ?? {}) as Record<string, unknown>;
              return (
                <Tr key={idx}>
                  {cols.map((col) => {
                    const val = rec[col];
                    const txt =
                      val === null || val === undefined
                        ? '—'
                        : typeof val === 'object'
                          ? JSON.stringify(val)
                          : String(val);
                    return (
                      <Td key={col} className="max-w-48 truncate font-mono text-xs">
                        {txt}
                      </Td>
                    );
                  })}
                </Tr>
              );
            })}
          </tbody>
        </TableShell>
      )}
    </div>
  );
}

export function ReportsModule() {
  const queryClient = useQueryClient();
  const push = useToastStore((state) => state.push);
  const reports = useQuery({
    queryKey: ['reports'],
    queryFn: () => api.get<{ items?: ReportItem[] }>('/v1/capabilities/reports'),
    retry: false,
  });
  const dashboards = useQuery({
    queryKey: ['dashboards'],
    queryFn: () => api.get<{ items?: DashboardItem[] }>('/v1/capabilities/dashboards'),
    retry: false,
  });
  const datasets = useQuery({
    queryKey: ['datasets', 'reports'],
    queryFn: () => api.get<DatasetDto[]>('/v1/capabilities/datasets?limit=200'),
    retry: false,
  });

  const reportRows = (reports.data?.items ?? []).slice(0, 50);
  const dashboardRows = (dashboards.data?.items ?? []).slice(0, 50);
  const datasetList = datasets.data ?? [];

  const [runResult, setRunResult] = useState<ReportRunResult | null>(null);
  const [runBusy, setRunBusy] = useState<string | null>(null);
  const [openDashboard, setOpenDashboard] = useState<string | null>(null);
  const [dashboardData, setDashboardData] = useState<{ dashboard?: { name?: string }; widgets?: Widget[] } | null>(null);
  const [dashboardBusy, setDashboardBusy] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newKind, setNewKind] = useState<'table' | 'metric' | 'bar' | 'trend'>('bar');
  const [newDatasetId, setNewDatasetId] = useState('');
  const [newGroupBy, setNewGroupBy] = useState('status');
  const [createBusy, setCreateBusy] = useState(false);

  const runReport = async (report: ReportItem) => {
    setRunBusy(report.id);
    try {
      const result = await api.post<ReportRunResult>(`/v1/capabilities/reports/${encodeURIComponent(report.id)}/run`, {});
      setRunResult(result);
    } catch (failure) {
      push((failure as Error)?.message || 'The report could not be run.', 'bad');
    } finally {
      setRunBusy(null);
    }
  };

  const exportReport = async (report: ReportItem) => {
    setRunBusy(report.id);
    try {
      const result = await api.post<{ content?: string }>(`/v1/capabilities/reports/${encodeURIComponent(report.id)}/export`, {
        format: 'csv',
        idempotencyKey: `console-${Date.now()}`,
      });
      const blob = new Blob([result?.content || ''], { type: 'text/csv' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `report-${report.id}.csv`;
      link.click();
      URL.revokeObjectURL(link.href);
      push('CSV export generated.');
    } catch (failure) {
      push((failure as Error)?.message || 'The export could not be generated.', 'bad');
    } finally {
      setRunBusy(null);
    }
  };

  const openDashboardData = async (dashboard: DashboardItem) => {
    setOpenDashboard(dashboard.id);
    setDashboardBusy(true);
    setDashboardData(null);
    try {
      const result = await api.get<{ dashboard?: { name?: string }; widgets?: Widget[] }>(
        `/v1/capabilities/dashboards/${encodeURIComponent(dashboard.id)}/data`,
      );
      setDashboardData(result);
    } catch (failure) {
      push((failure as Error)?.message || 'The dashboard could not be loaded.', 'bad');
      setDashboardData({ dashboard: { name: dashboard.name }, widgets: [] });
    } finally {
      setDashboardBusy(false);
    }
  };

  const createReport = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!newName.trim() || createBusy) return;
    const ds = newDatasetId || datasetList[0]?.slug || datasetList[0]?.id;
    setCreateBusy(true);
    try {
      await api.post('/v1/capabilities/reports', {
        name: newName.trim(),
        kind: newKind,
        ...(ds ? { datasetId: ds } : {}),
        query:
          newKind === 'metric'
            ? { aggregate: 'count' }
            : newKind === 'bar' || newKind === 'trend'
              ? { groupBy: newGroupBy.trim() || 'status' }
              : { limit: 100 },
      });
      void queryClient.invalidateQueries({ queryKey: ['reports'] });
      push(`Đã tạo báo cáo "${newName.trim()}".`);
      setNewName('');
      setCreateOpen(false);
    } catch (failure) {
      push((failure as Error)?.message || 'Không thể tạo báo cáo.', 'bad');
    } finally {
      setCreateBusy(false);
    }
  };

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">CAPABILITY MODULE</p>
          <h2 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-dx-fg">
            Reports and dashboards
          </h2>
          <p className="text-sm text-slate-500 dark:text-dx-muted">
            Saved queries are permission-checked on every run; exports are idempotent and audited.
          </p>
        </div>
        <Button variant="primary" onClick={() => setCreateOpen(true)}>
          <Plus size={14} /> Tạo báo cáo đã lưu
        </Button>
      </div>

      <Card className="overflow-hidden">
        {reports.isLoading ? (
          <div className="grid gap-3 px-5 py-6">
            <div className="h-12 animate-pulse rounded-xl bg-slate-100" />
          </div>
        ) : reports.isError ? (
          <div className="px-5 py-6">
            <EmptyState
              title="Reports could not be loaded"
              message={(reports.error as Error)?.message}
              action={
                <Button variant="primary" onClick={() => void reports.refetch()}>
                  Retry
                </Button>
              }
            />
          </div>
        ) : reportRows.length === 0 ? (
          <div className="px-5 py-6">
            <EmptyState
              title="No reports yet"
              message="Tạo truy vấn báo cáo đầu tiên trên dataset của tổ chức."
              action={
                <Button variant="primary" onClick={() => setCreateOpen(true)}>
                  <Plus size={14} /> Tạo báo cáo
                </Button>
              }
            />
          </div>
        ) : (
          <TableShell>
            <Thead>
              <Th>Report</Th>
              <Th>Schedule</Th>
              <Th />
            </Thead>
            <tbody>
              {reportRows.map((report) => (
                <Tr key={report.id}>
                  <Td>
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-900 dark:text-dx-fg">{report.name}</p>
                      <p className="text-xs text-slate-400">
                        {report.kind} · {report.datasetId || 'no dataset'}
                      </p>
                    </div>
                  </Td>
                  <Td className="font-mono text-xs">{report.schedule?.cron || 'manual'}</Td>
                  <Td>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        data-action="report-run"
                        disabled={runBusy === report.id}
                        onClick={() => void runReport(report)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                      >
                        <Play size={12} /> Run
                      </button>
                      <button
                        type="button"
                        data-action="report-export"
                        disabled={runBusy === report.id}
                        onClick={() => void exportReport(report)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                      >
                        <FileDown size={12} /> Export CSV
                      </button>
                    </div>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </TableShell>
        )}
      </Card>

      <Card className="overflow-hidden">
        <CardHeader eyebrow="DASHBOARDS" title="Decision views" />
        {dashboards.isLoading ? (
          <div className="grid gap-3 px-5 py-6">
            <div className="h-12 animate-pulse rounded-xl bg-slate-100" />
          </div>
        ) : dashboards.isError ? (
          <div className="px-5 py-6">
            <EmptyState
              title="Dashboards could not be loaded"
              message={(dashboards.error as Error)?.message}
              action={
                <Button variant="primary" onClick={() => void dashboards.refetch()}>
                  Retry
                </Button>
              }
            />
          </div>
        ) : dashboardRows.length === 0 ? (
          <div className="px-5 pb-6 text-sm text-slate-500">No dashboards yet.</div>
        ) : (
          <TableShell>
            <Thead>
              <Th>Dashboard</Th>
              <Th>Widgets</Th>
              <Th />
            </Thead>
            <tbody>
              {dashboardRows.map((dashboard) => (
                <Tr key={dashboard.id}>
                  <Td className="font-medium text-slate-800 dark:text-dx-fg">{dashboard.name}</Td>
                  <Td className="font-mono text-xs">{dashboard.widgets?.length ?? 0}</Td>
                  <Td>
                    <button
                      type="button"
                      data-action="dashboard-open"
                      onClick={() => void openDashboardData(dashboard)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <LayoutDashboard size={12} /> Open
                    </button>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </TableShell>
        )}
      </Card>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Tạo báo cáo phân tích" eyebrow="REPORTS">
        <form onSubmit={createReport} className="grid gap-3">
          <Field label="Tên báo cáo" required>
            <input
              className={inputClassName}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="vd: Thống kê sự cố theo trạng thái xử lý"
              required
              autoFocus
            />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Dataset nguồn">
              <select
                className={selectClassName}
                value={newDatasetId || datasetList[0]?.slug || datasetList[0]?.id || ''}
                onChange={(e) => setNewDatasetId(e.target.value)}
              >
                {datasetList.map((ds) => {
                  const key = ds.slug || ds.id;
                  return (
                    <option key={ds.id} value={key}>
                      {ds.name || key}
                    </option>
                  );
                })}
              </select>
            </Field>
            <Field label="Kiểu báo cáo">
              <select
                className={selectClassName}
                value={newKind}
                onChange={(e) => setNewKind(e.target.value as 'table' | 'metric' | 'bar' | 'trend')}
              >
                <option value="bar">Bar (Nhóm theo cột)</option>
                <option value="trend">Trend (Theo chuỗi ngày)</option>
                <option value="metric">Metric (Chỉ số tổng)</option>
                <option value="table">Table (Bảng bản ghi)</option>
              </select>
            </Field>
          </div>
          {newKind === 'bar' || newKind === 'trend' ? (
            <Field label="Trường phân nhóm (groupBy)">
              <input
                className={inputClassName}
                value={newGroupBy}
                onChange={(e) => setNewGroupBy(e.target.value)}
                placeholder="status, severity, category..."
              />
            </Field>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setCreateOpen(false)}>
              Hủy
            </Button>
            <Button variant="primary" type="submit" disabled={createBusy || !newName.trim()}>
              {createBusy ? 'Đang tạo…' : 'Lưu báo cáo'}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(runResult)}
        onClose={() => setRunResult(null)}
        title={runResult?.report?.name || 'Report result'}
        eyebrow="REPORT"
        wide
      >
        <p className="mb-3 text-sm text-slate-500">
          {runResult?.total ?? 0} matching row{runResult?.total === 1 ? '' : 's'} · generated{' '}
          {relativeTime(runResult?.generatedAt)}
        </p>
        <StructuredReportRows rows={runResult?.rows} kind={runResult?.report?.kind} />
      </Modal>

      <Modal
        open={Boolean(openDashboard)}
        onClose={() => setOpenDashboard(null)}
        title={dashboardData?.dashboard?.name || 'Dashboard'}
        eyebrow="DASHBOARD"
        wide
      >
        {dashboardBusy ? (
          <div className="h-32 animate-pulse rounded-xl bg-slate-100" />
        ) : (dashboardData?.widgets ?? []).length === 0 ? (
          <p className="text-sm text-slate-500">No widgets.</p>
        ) : (
          <div className="space-y-3">
            {(dashboardData?.widgets ?? []).map((widget, index) => (
              <div key={index} className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-dx-line dark:bg-dx-surface">
                <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-400">
                  {widget.report?.kind || 'widget'}
                </p>
                <h3 className="mt-0.5 text-base font-semibold text-slate-900 dark:text-dx-fg">
                  {widget.title || widget.report?.name || widget.reportId}
                </h3>
                {widget.error ? (
                  <p className="mt-1 text-sm text-red-700">{widget.error}</p>
                ) : (
                  <div className="mt-2">
                    <StructuredReportRows rows={widget.rows} kind={widget.report?.kind} />
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </Modal>
    </section>
  );
}
