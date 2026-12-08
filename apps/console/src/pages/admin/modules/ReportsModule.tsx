// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** Reports lane: saved queries, creation, visual tables/KPI cards, CSV export and dashboards. */
import { useWorkspaceText } from "../../../lib/workspace-copy";
import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Play, FileDown, LayoutDashboard, Plus, Code2, BarChart3, FilterX, Gauge } from 'lucide-react';
import { DssChart, DssIndicatorBadge } from '../../../components/ui/DssChart';
import { ExecutiveDssDashboard } from '../../../components/workspaces/ExecutiveDssDashboard';
import { api } from '../../../lib/api';
import { formatApiError } from '../../../lib/httpClient';
import { relativeTime, previewJson } from '../../../lib/format';
import { useAdminT } from '../../../lib/i18n-context';
import { useToastStore } from '../../../stores/toastStore';
import {
  Card,
  CardHeader,
  EmptyState,
  Button,
  SmallButton,
  Field,
  Skeleton,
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
  indicatorRole?: 'leading' | 'lagging' | 'operational';
  schedule?: { cron?: string } | null;
}
interface DashboardItem {
  id: string;
  name: string;
  shareId?: string;
  widgets?: unknown[];
}
interface Widget {
  title?: string;
  reportId?: string;
  report?: { kind?: string; name?: string; indicatorRole?: 'leading' | 'lagging' | 'operational' };
  error?: string;
  rows?: unknown;
}
interface ReportRunResult {
  report?: { name?: string; kind?: string; indicatorRole?: 'leading' | 'lagging' | 'operational' };
  total?: number;
  generatedAt?: string;
  rows?: unknown;
}

function StructuredReportRows({
  rows,
  kind,
  activeLabel,
  onSelectLabel,
}: {
  rows: unknown;
  kind?: string;
  activeLabel?: string;
  onSelectLabel?: (label: string) => void;
}) {
  const uiCopy = useWorkspaceText();
  const [view, setView] = useState<'chart' | 'table' | 'raw'>(
    kind === 'bar' || kind === 'trend' || kind === 'metric' ? 'chart' : 'table',
  );
  const arr = (Array.isArray(rows) ? rows : []) as Array<Record<string, unknown>>;
  const filteredArr = activeLabel
    ? arr.filter((r) =>
        Object.values(r).some((v) => String(v ?? '').toLowerCase() === activeLabel.toLowerCase()),
      )
    : arr;
  const first = filteredArr[0] && typeof filteredArr[0] === 'object' ? filteredArr[0] : null;
  const cols = first ? Object.keys(first).slice(0, 7) : [];

  return (
    <div className="space-y-3">
      <div className="flex justify-end gap-1.5">
        <button
          type="button"
          onClick={() => setView('chart')}
          className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold ${view === 'chart' ? 'border-indigo-500 bg-indigo-50 text-indigo-700' : 'border-dx-line text-dx-muted'}`}
        >
          <BarChart3 size={12} /> {" "}{uiCopy("Biểu đồ DSS")}
        </button>
        <button
          type="button"
          onClick={() => setView('table')}
          className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold ${view === 'table' ? 'border-indigo-500 bg-indigo-50 text-indigo-700' : 'border-dx-line text-dx-muted'}`}
        >
          {uiCopy("Bảng")}
        </button>
        <button
          type="button"
          onClick={() => setView('raw')}
          className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold ${view === 'raw' ? 'border-indigo-500 bg-indigo-50 text-indigo-700' : 'border-dx-line text-dx-muted'}`}
        >
          <Code2 size={12} /> JSON
        </button>
      </div>
      {view === 'chart' && filteredArr.length > 0 ? (
        <DssChart
          kind={kind === 'trend' ? 'line' : kind || 'bar'}
          rows={filteredArr}
          activeLabel={activeLabel}
          onSelectLabel={onSelectLabel}
        />
      ) : view === 'raw' || !filteredArr.length || !cols.length ? (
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
            {filteredArr.slice(0, 30).map((row, idx) => {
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

export function ReportsModule({ product }: { product?: string } = {}) {
  const uiCopy = useWorkspaceText();
  const hasExecutiveTab = product !== 'dx';
  const queryClient = useQueryClient();
  const push = useToastStore((state) => state.push);
  const t = useAdminT();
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

  const [viewTab, setViewTab] = useState<'dss' | 'saved'>(hasExecutiveTab ? 'dss' : 'saved');
  const [runResult, setRunResult] = useState<ReportRunResult | null>(null);
  const [runBusy, setRunBusy] = useState<string | null>(null);
  const [openDashboard, setOpenDashboard] = useState<string | null>(null);
  const [dashboardData, setDashboardData] = useState<{ dashboard?: { name?: string }; widgets?: Widget[] } | null>(null);
  const [dashboardBusy, setDashboardBusy] = useState(false);
  const [crossFilter, setCrossFilter] = useState<string | undefined>(undefined);

  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newKind, setNewKind] = useState<'table' | 'metric' | 'bar' | 'trend'>('bar');
  const [newIndicatorRole, setNewIndicatorRole] = useState<'leading' | 'lagging' | 'operational'>('leading');
  const [newDatasetId, setNewDatasetId] = useState('');
  const [newGroupBy, setNewGroupBy] = useState('status');
  const [createBusy, setCreateBusy] = useState(false);

  const [createDashOpen, setCreateDashOpen] = useState(false);
  const [dashName, setDashName] = useState('');
  const [selectedReportIds, setSelectedReportIds] = useState<string[]>([]);
  const [dashCreateBusy, setDashCreateBusy] = useState(false);

  const runReport = async (report: ReportItem) => {
    setRunBusy(report.id);
    try {
      const result = await api.post<ReportRunResult>(`/v1/capabilities/reports/${encodeURIComponent(report.id)}/run`, {});
      setRunResult(result);
    } catch (failure) {
      push(formatApiError(failure, t('Không thể chạy báo cáo.', 'The report could not be run.')), 'bad');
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
      push(t('Đã xuất tệp CSV.', 'CSV export generated.'));
    } catch (failure) {
      push(formatApiError(failure, t('Không thể xuất báo cáo.', 'The export could not be generated.')), 'bad');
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
      push(formatApiError(failure, t('Không thể tải dashboard.', 'The dashboard could not be loaded.')), 'bad');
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
        indicatorRole: newIndicatorRole,
        ...(ds ? { datasetId: ds } : {}),
        query:
          newKind === 'metric'
            ? { aggregate: 'count' }
            : newKind === 'bar' || newKind === 'trend'
              ? { groupBy: newGroupBy.trim() || 'status' }
              : { limit: 100 },
      });
      void queryClient.invalidateQueries({ queryKey: ['reports'] });
      push(t(`Đã tạo báo cáo "${newName.trim()}".`, `Created report "${newName.trim()}".`));
      setNewName('');
      setCreateOpen(false);
    } catch (failure) {
      push(formatApiError(failure, t('Không thể tạo báo cáo.', 'The report could not be created.')), 'bad');
    } finally {
      setCreateBusy(false);
    }
  };

  const createDashboard = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!dashName.trim() || dashCreateBusy) return;
    setDashCreateBusy(true);
    try {
      const widgets = selectedReportIds.map((rid) => {
        const rep = reportRows.find((r) => r.id === rid);
        return {
          reportId: rid,
          title: rep?.name || rid,
        };
      });
      await api.post('/v1/capabilities/dashboards', {
        name: dashName.trim(),
        widgets,
      });
      void queryClient.invalidateQueries({ queryKey: ['dashboards'] });
      setDashName('');
      setSelectedReportIds([]);
      setCreateDashOpen(false);
      push(t('Đã tạo Bảng điều khiển DSS mới.', 'Executive DSS Dashboard created.'));
    } catch (failure) {
      push(formatApiError(failure, t('Không thể tạo Dashboard.', 'Failed to create dashboard.')), 'bad');
    } finally {
      setDashCreateBusy(false);
    }
  };

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-dx-muted">{uiCopy("CAPABILITY MODULE")}</p>
          <h2 className="text-lg font-semibold tracking-tight text-dx-fg">
            {uiCopy("Reports and dashboards")}
          </h2>
          <p className="text-sm text-dx-muted">
            {t(
              'Truy vấn đã lưu được kiểm tra quyền ở mỗi lần chạy; xuất CSV đảm bảo idempotent và ghi audit log.',
              'Saved queries are permission-checked on every run; exports are idempotent and audited.',
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {hasExecutiveTab && <div className="flex items-center gap-1 rounded-xl border border-dx-line bg-dx-surface p-1">
            <button
              type="button"
              onClick={() => setViewTab('dss')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                viewTab === 'dss' ? 'bg-indigo-600 text-white' : 'text-dx-muted hover:text-dx-fg'
              }`}
            >
              <Gauge size={13} /> {" "}{uiCopy("Bảng điều khiển DSS (Chương 7)")}
            </button>
            <button
              type="button"
              onClick={() => setViewTab('saved')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                viewTab === 'saved' ? 'bg-indigo-600 text-white' : 'text-dx-muted hover:text-dx-fg'
              }`}
            >
              <BarChart3 size={13} /> {" "}{uiCopy("Báo cáo & Dashboard tùy chỉnh")}
            </button>
          </div>}
          {viewTab === 'saved' ? (
            <>
              <Button type="button" variant="ghost" onClick={() => setCreateDashOpen(true)}>
                <LayoutDashboard size={14} aria-hidden="true" /> {t('Tạo Dashboard DSS', 'New DSS Dashboard')}
              </Button>
              <Button type="button" variant="primary" onClick={() => setCreateOpen(true)}>
                <Plus size={14} aria-hidden="true" /> {t('Tạo báo cáo đã lưu', 'Create saved report')}
              </Button>
            </>
          ) : null}
        </div>
      </div>

      {viewTab === 'dss' ? (
        <ExecutiveDssDashboard />
      ) : (
      <>
      <Card className="overflow-hidden">
        {reports.isLoading ? (
          <div className="grid gap-3 px-5 py-6">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : reports.isError ? (
          <div className="px-5 py-6">
            <EmptyState
              title={uiCopy("Reports could not be loaded")}
              message={(reports.error as Error)?.message}
              action={
                <Button type="button" variant="primary" onClick={() => void reports.refetch()}>
                  {uiCopy("Retry")}
                </Button>
              }
            />
          </div>
        ) : reportRows.length === 0 ? (
          <div className="px-5 py-6">
            <EmptyState
              title={uiCopy("No reports yet")}
              message={t('Tạo truy vấn báo cáo đầu tiên trên dataset của tổ chức.', 'Create the first saved query on an organization dataset.')}
              action={
                <Button type="button" variant="primary" onClick={() => setCreateOpen(true)}>
                  <Plus size={14} aria-hidden="true" /> {t('Tạo báo cáo', 'Create report')}
                </Button>
              }
            />
          </div>
        ) : (
          <TableShell>
            <Thead>
              <Th>{uiCopy("Report")}</Th>
              <Th>{uiCopy("Schedule")}</Th>
              <Th>Actions</Th>
            </Thead>
            <tbody>
              {reportRows.map((report) => (
                <Tr key={report.id}>
                  <Td>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate font-semibold text-dx-fg">{report.name}</p>
                        <DssIndicatorBadge role={report.indicatorRole} />
                      </div>
                      <p className="text-xs text-dx-muted">
                        {report.kind} · {report.datasetId || 'no dataset'}
                      </p>
                    </div>
                  </Td>
                  <Td className="font-mono text-xs">{report.schedule?.cron || 'manual'}</Td>
                  <Td>
                    <div className="flex items-center gap-2">
                      <SmallButton
                        data-action="report-run"
                        disabled={runBusy === report.id}
                        onClick={() => void runReport(report)}
                      >
                        <Play size={12} aria-hidden="true" /> {" "}{uiCopy("Run")}
                      </SmallButton>
                      <SmallButton
                        data-action="report-export"
                        disabled={runBusy === report.id}
                        onClick={() => void exportReport(report)}
                      >
                        <FileDown size={12} aria-hidden="true" /> {" "}{uiCopy("Export CSV")}
                      </SmallButton>
                    </div>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </TableShell>
        )}
      </Card>

      <Card className="overflow-hidden">
        <CardHeader eyebrow="DASHBOARDS" title={uiCopy("Decision views")} />
        {dashboards.isLoading ? (
          <div className="grid gap-3 px-5 py-6">
            <Skeleton className="h-12 w-full" />
          </div>
        ) : dashboards.isError ? (
          <div className="px-5 py-6">
            <EmptyState
              title={uiCopy("Dashboards could not be loaded")}
              message={(dashboards.error as Error)?.message}
              action={
                <Button type="button" variant="primary" onClick={() => void dashboards.refetch()}>
                  {uiCopy("Retry")}
                </Button>
              }
            />
          </div>
        ) : dashboardRows.length === 0 ? (
          <div className="px-5 pb-6 text-sm text-dx-muted">{uiCopy("No dashboards yet.")}</div>
        ) : (
          <TableShell>
            <Thead>
              <Th>{uiCopy("Dashboard")}</Th>
              <Th>{uiCopy("Widgets")}</Th>
              <Th>Actions</Th>
            </Thead>
            <tbody>
              {dashboardRows.map((dashboard) => (
                <Tr key={dashboard.id}>
                  <Td className="font-medium text-dx-fg">{dashboard.name}</Td>
                  <Td className="font-mono text-xs">{dashboard.widgets?.length ?? 0}</Td>
                  <Td>
                    <SmallButton
                      data-action="dashboard-open"
                      onClick={() => void openDashboardData(dashboard)}
                    >
                      <LayoutDashboard size={12} aria-hidden="true" /> {" "}{uiCopy("Open")}
                    </SmallButton>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </TableShell>
        )}
      </Card>
      </>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} dismissible={!createBusy} title={t('Tạo báo cáo phân tích', 'Create saved report')} eyebrow="REPORTS">
        <form onSubmit={createReport} className="grid gap-3">
          <Field label={t('Tên báo cáo', 'Report name')} required>
            <input
              className={inputClassName}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder={t('vd: Thống kê sự cố theo trạng thái xử lý', 'e.g. Incidents by status')}
              required
              autoFocus
            />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('Dataset nguồn', 'Source dataset')}>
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
            <Field label={t('Kiểu báo cáo', 'Report kind')}>
              <select
                className={selectClassName}
                value={newKind}
                onChange={(e) => setNewKind(e.target.value as 'table' | 'metric' | 'bar' | 'trend')}
              >
                <option value="bar">{uiCopy("Bar (Nhóm theo cột)")}</option>
                <option value="trend">{uiCopy("Trend (Theo chuỗi ngày)")}</option>
                <option value="metric">{uiCopy("Metric (Chỉ số tổng)")}</option>
                <option value="table">{uiCopy("Table (Bảng bản ghi)")}</option>
              </select>
            </Field>
          </div>
          {newKind === 'bar' || newKind === 'trend' ? (
            <Field label={t('Trường phân nhóm (groupBy)', 'Group by field')}>
              <input
                className={inputClassName}
                value={newGroupBy}
                onChange={(e) => setNewGroupBy(e.target.value)}
                placeholder={uiCopy("status, severity, category...")}
              />
            </Field>
          ) : null}
          <Field label={uiCopy("Phân loại chỉ số (Leading / Lagging DSS)")}>
            <select
              className={selectClassName}
              value={newIndicatorRole}
              onChange={(e) => setNewIndicatorRole(e.target.value as 'leading' | 'lagging' | 'operational')}
            >
              <option value="leading">{uiCopy("Leading (Chỉ số dẫn dắt / dự báo sớm)")}</option>
              <option value="lagging">{uiCopy("Lagging (Chỉ số kết quả / KPI đầu ra)")}</option>
              <option value="operational">{uiCopy("Operational (Vận hành chi tiết)")}</option>
            </select>
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" disabled={createBusy} onClick={() => setCreateOpen(false)}>
              {t('Hủy', 'Cancel')}
            </Button>
            <Button variant="primary" type="submit" disabled={createBusy || !newName.trim()}>
              {createBusy ? t('Đang tạo…', 'Creating…') : t('Lưu báo cáo', 'Save report')}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(runResult)}
        onClose={() => setRunResult(null)}
        title={runResult?.report?.name || uiCopy("Report result")}
        eyebrow="REPORT"
        wide
      >
        <p className="mb-3 text-sm text-dx-muted">
          {runResult?.total ?? 0} {" "}{uiCopy("matching row")}{runResult?.total === 1 ? '' : 's'} {" "}{uiCopy("· generated")}{' '}
          {relativeTime(runResult?.generatedAt)}
        </p>
        <StructuredReportRows rows={runResult?.rows} kind={runResult?.report?.kind} />
      </Modal>

      <Modal open={createDashOpen} onClose={() => setCreateDashOpen(false)} dismissible={!dashCreateBusy} title={uiCopy("Tạo Bảng điều khiển DSS (Looker Replacement)")} eyebrow={uiCopy("EXECUTIVE DSS")}>
        <form onSubmit={createDashboard} className="grid gap-3">
          <Field label={uiCopy("Tên Bảng điều khiển")} required>
            <input
              className={inputClassName}
              value={dashName}
              onChange={(e) => setDashName(e.target.value)}
              placeholder={uiCopy("vd: Dashboard Điều hành Lãnh đạo Q4")}
              required
            />
          </Field>
          <Field label={uiCopy("Chọn các báo cáo (Leading & Lagging) đưa lên Dashboard")}>
            <div className="max-h-48 space-y-1.5 overflow-y-auto rounded-xl border border-dx-line p-2.5 text-xs">
              {reportRows.length === 0 ? (
                <p className="text-dx-muted">{uiCopy("Chưa có báo cáo nào. Hãy tạo báo cáo trước.")}</p>
              ) : (
                reportRows.map((rep) => {
                  const checked = selectedReportIds.includes(rep.id);
                  return (
                    <label key={rep.id} className="flex items-center justify-between gap-2 rounded px-2 py-1 hover:bg-dx-subtle">
                      <span className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setSelectedReportIds((prev) =>
                              e.target.checked ? [...prev, rep.id] : prev.filter((id) => id !== rep.id),
                            )
                          }
                        />
                        <span className="font-medium text-dx-fg">{rep.name}</span>
                      </span>
                      <DssIndicatorBadge role={rep.indicatorRole} />
                    </label>
                  );
                })
              )}
            </div>
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" disabled={dashCreateBusy} onClick={() => setCreateDashOpen(false)}>{uiCopy("Hủy")}</Button>
            <Button type="submit" variant="primary" disabled={dashCreateBusy || !dashName.trim()}>{uiCopy("Tạo Dashboard")}</Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(openDashboard)}
        onClose={() => { setOpenDashboard(null); setCrossFilter(undefined); }}
        title={dashboardData?.dashboard?.name || uiCopy("Dashboard")}
        eyebrow={uiCopy("EXECUTIVE DSS · CROSS-FILTERING")}
        wide
      >
        {dashboardBusy ? (
          <div className="h-32 animate-pulse rounded-xl bg-slate-100" />
        ) : (dashboardData?.widgets ?? []).length === 0 ? (
          <p className="text-sm text-slate-500">{uiCopy("No widgets.")}</p>
        ) : (
          <div className="space-y-3">
            {crossFilter ? (
              <div className="flex items-center justify-between rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-800 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-200">
                <span>{uiCopy("Đang truy vấn chéo (Cross-Filter):")}{" "} <strong>{crossFilter}</strong></span>
                <button type="button" onClick={() => setCrossFilter(undefined)} className="inline-flex items-center gap-1 font-semibold underline">
                  <FilterX size={12} /> {" "}{uiCopy("Xóa lọc")}
                </button>
              </div>
            ) : null}
            {(dashboardData?.widgets ?? []).map((widget, index) => (
              <div key={index} className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-dx-line dark:bg-dx-surface">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-400">
                    {widget.report?.kind || 'widget'}
                  </p>
                  <DssIndicatorBadge role={widget.report?.indicatorRole} />
                </div>
                <h3 className="mt-0.5 text-base font-semibold text-slate-900 dark:text-dx-fg">
                  {widget.title || widget.report?.name || widget.reportId}
                </h3>
                {widget.error ? (
                  <p className="mt-1 text-sm text-red-700">{widget.error}</p>
                ) : (
                  <div className="mt-2">
                    <StructuredReportRows
                      rows={widget.rows}
                      kind={widget.report?.kind}
                      activeLabel={crossFilter}
                      onSelectLabel={(lbl) => setCrossFilter((prev) => (prev === lbl ? undefined : lbl))}
                    />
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
