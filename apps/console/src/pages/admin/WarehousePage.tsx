// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/**
 * Analytical warehouse studio: tables, SQL query editor, saved reports, ETL jobs
 * and published dashboards.
 */
import { useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BarChart3, Database, GitBranch, Play, Plus, RefreshCw, Send, Table2, Pause, RotateCcw, Trash2 } from 'lucide-react';
import { api } from '../../lib/api';
import { formatApiError } from '../../lib/httpClient';
import { useAdminT } from '../../lib/i18n-context';
import { can, canOpenView, hasRole } from '../../lib/rbac';
import { trackAdminEvent } from '../../lib/telemetry';
import { useAuthStore } from '../../stores/authStore';
import { useToastStore } from '../../stores/toastStore';
import { Modal, ModalError } from '../../components/Modal';
import {
  Button,
  Card,
  CardHeader,
  ConfirmDialog,
  EmptyState,
  Field,
  KpiCard,
  Pill,
  Skeleton,
  TableShell,
  Td,
  Th,
  Thead,
  Tr,
  inputClassName,
  selectClassName,
} from '../../components/ui';
import { DssChart } from '../../components/ui/DssChart';

interface Column { name: string; type: string }
interface Dataset {
  id: string;
  name: string;
  description?: string;
  mode: 'batch' | 'stream';
  streamTopic?: string | null;
  rowCount: number;
  columns: Column[];
}
interface Template {
  id: string;
  name: string;
  mode: 'batch' | 'stream';
  description: string;
  sqlTemplate?: string;
}
interface QueryResult {
  columns: string[];
  rows: Array<Record<string, unknown>>;
  rowCount: number;
  durationMs: number;
}
interface Report {
  id: string;
  name: string;
  description?: string;
  sql: string;
  visibility: 'private' | 'published';
  shareId?: string;
}
interface Dashboard {
  id: string;
  name: string;
  description?: string;
  visibility: 'private' | 'published';
  shareId?: string;
  widgets: Array<{ id: string; reportId: string; title?: string }>;
}
interface UseCase {
  id: string;
  name: string;
  description: string;
  datasets: string[];
  queries: Array<{ name: string; sql: string }>;
}
interface DashboardRun {
  dashboard: Dashboard;
  widgets: Array<{
    widget: { id: string; title?: string };
    report: { id: string; name: string };
    result: QueryResult;
  }>;
}
interface Job {
  id: string;
  name: string;
  mode: 'batch' | 'stream';
  status: string;
  targetDatasetId: string;
  streamTopic?: string | null;
  lastError?: string | null;
}

const DEFAULT_SQL = 'SELECT city, count(*) AS incidents, avg(severity) AS avg_severity\nFROM city_incidents\nGROUP BY city\nORDER BY incidents DESC';

function ResultTable({ result }: { result: QueryResult }) {
  const t = useAdminT();
  const [chartMode, setChartMode] = useState<'table' | 'bar' | 'line'>('table');
  if (!result?.columns?.length) {
    return <EmptyState title={t('Không có dòng dữ liệu', 'No rows')} message={t('Truy vấn không trả về cột nào.', 'The query returned no columns.')} />;
  }
  const shown = result.rows.slice(0, 50);
  const clipped = result.rowCount > shown.length || result.rows.length > shown.length;
  return (
    <div className="space-y-2">
      <div className="flex justify-end gap-1.5">
        {(['table', 'bar', 'line'] as const).map((mode) => (
          <button
            key={mode}
            type="button"
            onClick={() => setChartMode(mode)}
            className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
              chartMode === mode
                ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-200'
                : 'border-dx-line text-dx-muted'
            }`}
          >
            {mode === 'table' ? 'Bảng SQL' : mode === 'bar' ? 'Biểu đồ Bar' : 'Biểu đồ Trend'}
          </button>
        ))}
      </div>
      {chartMode !== 'table' ? (
        <div className="rounded-xl border border-dx-line bg-dx-surface p-4">
          <DssChart kind={chartMode} rows={shown} />
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-dx-line">
          <TableShell>
            <Thead>
              {result.columns.map((column) => (
                <Th key={column} className="px-3 py-2 text-xs">{column}</Th>
              ))}
            </Thead>
            <tbody>
              {shown.map((row, index) => (
                <Tr key={index}>
                  {result.columns.map((column) => (
                    <Td key={column} className="max-w-[18rem] truncate px-3 py-2 font-mono text-xs">
                      {typeof row[column] === 'object' ? JSON.stringify(row[column]) : String(row[column] ?? '')}
                    </Td>
                  ))}
                </Tr>
              ))}
            </tbody>
          </TableShell>
          <p className="border-t border-dx-line px-3 py-2 text-[11px] text-dx-muted">
            {clipped
              ? t(`Hiển thị ${shown.length} trên ${result.rowCount} dòng · ${result.durationMs} ms`, `Showing first ${shown.length} of ${result.rowCount} rows · ${result.durationMs} ms`)
              : t(`${result.rowCount} dòng · ${result.durationMs} ms`, `${result.rowCount} row(s) · ${result.durationMs} ms`)}
          </p>
        </div>
      )}
    </div>
  );
}

export function WarehousePage() {
  const context = useAuthStore((state) => state.context);
  const queryClient = useQueryClient();
  const push = useToastStore((state) => state.push);
  const t = useAdminT();
  const resultRef = useRef<HTMLDivElement>(null);

  const canOpen = canOpenView(context, 'warehouse');
  const canWrite =
    hasRole(context, 'admin') ||
    hasRole(context, 'operator') ||
    can(context, 'datasets:write') ||
    can(context, 'settings:write');

  const [sql, setSql] = useState(DEFAULT_SQL);
  const [templateId, setTemplateId] = useState('');
  const [result, setResult] = useState<QueryResult | null>(null);
  const [reportName, setReportName] = useState('');
  const [dashboardRun, setDashboardRun] = useState<DashboardRun | null>(null);
  const [dashboardEditor, setDashboardEditor] = useState<{ id?: string; name: string; reportIds: string[] } | null>(null);
  const [dashboardError, setDashboardError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [showDatasetForm, setShowDatasetForm] = useState(false);
  const [expandedCols, setExpandedCols] = useState<Record<string, boolean>>({});
  const [lineageType, setLineageType] = useState('dataset');
  const [lineageId, setLineageId] = useState('');
  const [lineageDir, setLineageDir] = useState<'downstream' | 'upstream'>('downstream');
  const [lineageGraph, setLineageGraph] = useState<{
    nodes?: Array<{ type: string; id: string }>;
    edges?: Array<{ sourceType: string; sourceId: string; targetType: string; targetId: string; relation: string; at?: string }>;
  } | null>(null);
  const [lineageBusy, setLineageBusy] = useState(false);

  const inspectLineage = async () => {
    const cleanId = lineageId.trim() || datasets.data?.items?.[0]?.id || '';
    if (!cleanId || lineageBusy) return;
    setLineageBusy(true);
    try {
      const res = await api.get<{
        nodes?: Array<{ type: string; id: string }>;
        edges?: Array<{ sourceType: string; sourceId: string; targetType: string; targetId: string; relation: string; at?: string }>;
      }>(
        `/v1/capabilities/lineage/${encodeURIComponent(lineageType)}/${encodeURIComponent(cleanId)}?direction=${lineageDir}`,
      );
      setLineageGraph(res);
    } catch (failure) {
      push(formatApiError(failure, t('Không thể truy vấn đồ thị nguồn gốc dữ liệu.', 'Lineage lookup failed.')), 'bad');
    } finally {
      setLineageBusy(false);
    }
  };
  const [confirmState, setConfirmState] = useState<{
    title: string;
    message: string;
    label: string;
    busyLabel: string;
    run: () => Promise<void>;
  } | null>(null);
  const [datasetForm, setDatasetForm] = useState({
    id: '',
    name: '',
    description: '',
    mode: 'batch' as 'batch' | 'stream',
    streamTopic: '',
    columns: '[\n  {"name":"value","type":"number"}\n]',
  });

  const status = useQuery({ queryKey: ['warehouse', 'status'], enabled: canOpen, queryFn: () => api.get<any>('/v1/capabilities/warehouse/status'), retry: false });
  const datasets = useQuery({ queryKey: ['warehouse', 'datasets'], enabled: canOpen, queryFn: () => api.get<{ items: Dataset[] }>('/v1/capabilities/warehouse/datasets'), retry: false });
  const templates = useQuery({ queryKey: ['warehouse', 'templates'], enabled: canOpen, queryFn: () => api.get<{ items: Template[] }>('/v1/capabilities/warehouse/templates'), retry: false });
  const workflowTemplates = useQuery({ queryKey: ['warehouse', 'workflow-templates'], enabled: canOpen, queryFn: () => api.get<{ items: Array<{ name: string; description: string }> }>('/v1/capabilities/warehouse/workflow-templates'), retry: false });
  const useCases = useQuery({ queryKey: ['warehouse', 'use-cases'], enabled: canOpen, queryFn: () => api.get<{ items: UseCase[] }>('/v1/capabilities/warehouse/use-cases'), retry: false });
  const reports = useQuery({ queryKey: ['warehouse', 'reports'], enabled: canOpen, queryFn: () => api.get<{ items: Report[] }>('/v1/capabilities/warehouse/reports'), retry: false });
  const dashboards = useQuery({ queryKey: ['warehouse', 'dashboards'], enabled: canOpen, queryFn: () => api.get<{ items: Dashboard[] }>('/v1/capabilities/warehouse/dashboards'), retry: false });
  const jobs = useQuery({ queryKey: ['warehouse', 'jobs'], enabled: canOpen, queryFn: () => api.get<{ items: Job[] }>('/v1/capabilities/warehouse/jobs'), retry: false });

  const template = useMemo(
    () => templates.data?.items.find((item) => item.id === templateId),
    [templates.data, templateId],
  );

  if (!canOpen) {
    return (
      <Card className="p-6">
        <p className="text-sm font-semibold text-red-700 dark:text-red-300">
          {t('Vai trò hiện tại không có quyền mở kho dữ liệu phân tích.', 'Your role cannot open the analytical warehouse.')}
        </p>
      </Card>
    );
  }

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['warehouse'] });
  };

  const runSql = async (queryText: string) => {
    if (busy) return;
    if (!queryText.trim()) {
      push(t('Hãy nhập câu lệnh SQL trước khi chạy.', 'Enter a SQL query before running.'), 'warn');
      return;
    }
    setBusy('query');
    try {
      const next = await api.post<QueryResult>('/v1/capabilities/warehouse/query', { sql: queryText, limit: 200 });
      setResult(next);
      trackAdminEvent('warehouse_query_run', { rowCount: next.rowCount });
      push(t(`Truy vấn trả về ${next.rowCount} dòng.`, `Query returned ${next.rowCount} row(s).`));
      window.requestAnimationFrame(() => resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
    } catch (error) {
      push(formatApiError(error, t('Truy vấn thất bại.', 'Query failed.')), 'bad');
    } finally {
      setBusy(null);
    }
  };

  const previewTable = (tableId: string) => {
    const previewSql = `SELECT * FROM ${tableId} LIMIT 50`;
    setSql(previewSql);
    void runSql(previewSql);
  };

  const seed = async (id: string) => {
    if (busy || !canWrite) return;
    setBusy(`seed:${id}`);
    try {
      await api.post(`/v1/capabilities/warehouse/use-cases/${encodeURIComponent(id)}/seed`);
      push(t('Dữ liệu mẫu đã sẵn sàng.', 'Use case data is ready.'));
      await refresh();
    } catch (error) {
      push(formatApiError(error, t('Không tạo được dữ liệu mẫu.', 'Could not seed the use case.')), 'bad');
    } finally {
      setBusy(null);
    }
  };

  const saveReport = async () => {
    if (busy || !canWrite) return;
    if (!sql.trim()) {
      push(t('Hãy nhập câu lệnh SQL trước khi lưu báo cáo.', 'Enter a SQL query before saving a report.'), 'warn');
      return;
    }
    setBusy('save');
    try {
      await api.post('/v1/capabilities/warehouse/reports', {
        name: reportName.trim() || `Saved query ${new Date().toLocaleString()}`,
        sql,
        limit: 200,
      });
      setReportName('');
      push(t('Đã lưu báo cáo.', 'Report saved.'));
      await refresh();
    } catch (error) {
      push(formatApiError(error, t('Không lưu được báo cáo.', 'Could not save the report.')), 'bad');
    } finally {
      setBusy(null);
    }
  };

  const runReport = async (id: string) => {
    if (busy) return;
    setBusy(`report:${id}`);
    try {
      const response = await api.post<{ result: QueryResult }>(`/v1/capabilities/warehouse/reports/${encodeURIComponent(id)}/run`);
      setResult(response.result);
      push(t('Đã chạy báo cáo.', 'Report executed.'));
      window.requestAnimationFrame(() => resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
    } catch (error) {
      push(formatApiError(error, t('Không chạy được báo cáo.', 'Could not run the report.')), 'bad');
    } finally {
      setBusy(null);
    }
  };

  const publishReport = async (id: string) => {
    if (busy || !canWrite) return;
    setBusy(`publish:${id}`);
    try {
      const published = await api.post<Report>(`/v1/capabilities/warehouse/reports/${encodeURIComponent(id)}/publish`);
      push(published.shareId ? t(`Đã xuất bản bản chụp: ${published.shareId.slice(0, 8)}…`, `Published snapshot: ${published.shareId.slice(0, 8)}…`) : t('Đã xuất bản.', 'Published.'));
      await refresh();
    } catch (error) {
      push(formatApiError(error, t('Không xuất bản được báo cáo.', 'Could not publish the report.')), 'bad');
    } finally {
      setBusy(null);
    }
  };

  const instantiateWorkflow = async (templateName: string) => {
    if (busy || !canWrite) return;
    setBusy(`workflow:${templateName}`);
    try {
      const created = await api.post<any>(`/v1/capabilities/warehouse/workflow-templates/${encodeURIComponent(templateName)}/instantiate`, {});
      push(created?.id ? t(`Đã tạo quy trình ${created.id.slice(0, 8)}…`, `Workflow ${created.id.slice(0, 8)}… created.`) : t('Đã tạo quy trình.', 'Workflow created.'));
    } catch (error) {
      push(formatApiError(error, t('Không tạo được quy trình.', 'Could not create the workflow.')), 'bad');
    } finally {
      setBusy(null);
    }
  };

  const createDataset = async () => {
    if (busy || !canWrite) return;
    let columns: Column[];
    try {
      columns = JSON.parse(datasetForm.columns) as Column[];
      if (!Array.isArray(columns) || !columns.length) throw new Error(t('Danh sách cột không được rỗng', 'columns must be a non-empty array'));
    } catch (error) {
      push(t(`JSON cột chưa hợp lệ: ${(error as Error).message}`, `Invalid columns JSON: ${(error as Error).message}`), 'warn');
      return;
    }
    setBusy('dataset:create');
    try {
      await api.post('/v1/capabilities/warehouse/datasets', {
        ...(datasetForm.id.trim() ? { id: datasetForm.id.trim() } : {}),
        name: datasetForm.name.trim(),
        ...(datasetForm.description.trim() ? { description: datasetForm.description.trim() } : {}),
        mode: datasetForm.mode,
        ...(datasetForm.mode === 'stream' && datasetForm.streamTopic.trim()
          ? { streamTopic: datasetForm.streamTopic.trim() }
          : {}),
        columns,
      });
      push(t('Đã tạo bảng dữ liệu.', 'Table created.'));
      setShowDatasetForm(false);
      setDatasetForm({ id: '', name: '', description: '', mode: 'batch', streamTopic: '', columns: '[\n  {"name":"value","type":"number"}\n]' });
      await refresh();
    } catch (error) {
      push(formatApiError(error, t('Không tạo được bảng.', 'Could not create the table.')), 'bad');
    } finally {
      setBusy(null);
    }
  };

  const requestDeleteDataset = (dataset: Dataset) => {
    setConfirmState({
      title: t(`Xóa bảng "${dataset.name || dataset.id}"?`, `Delete table "${dataset.name || dataset.id}"?`),
      message: t(
        `Bảng "${dataset.id}" cùng các tác vụ ETL gắn với nó sẽ bị xóa vĩnh viễn. Hành động này không thể hoàn tác.`,
        `Table "${dataset.id}" and all associated ETL jobs will be permanently deleted. This cannot be undone.`,
      ),
      label: t('Xóa bảng', 'Delete table'),
      busyLabel: t('Đang xóa…', 'Deleting…'),
      run: async () => {
        setBusy(`dataset:delete:${dataset.id}`);
        try {
          await api.del(`/v1/capabilities/warehouse/datasets/${encodeURIComponent(dataset.id)}`);
          push(t('Đã xóa bảng.', 'Table deleted.'));
          await refresh();
        } catch (error) {
          push(formatApiError(error, t('Không xóa được bảng.', 'Could not delete the table.')), 'bad');
        } finally {
          setBusy(null);
        }
      },
    });
  };

  const runJobAction = async (job: Job, action: 'run' | 'pause' | 'resume' | 'delete') => {
    if (busy || !canWrite) return;
    if (action === 'delete') {
      setConfirmState({
        title: t(`Xóa tác vụ "${job.name}"?`, `Delete job "${job.name}"?`),
        message: t(
          `Tác vụ ETL "${job.name}" (${job.id}) sẽ bị xóa vĩnh viễn và ngừng đồng bộ dữ liệu.`,
          `ETL job "${job.name}" (${job.id}) will be permanently removed and stop syncing.`,
        ),
        label: t('Xóa tác vụ', 'Delete job'),
        busyLabel: t('Đang xóa…', 'Deleting…'),
        run: async () => {
          setBusy(`job:delete:${job.id}`);
          try {
            await api.del(`/v1/capabilities/warehouse/jobs/${encodeURIComponent(job.id)}`);
            push(t('Đã xóa tác vụ.', 'Job deleted.'));
            await refresh();
          } catch (error) {
            push(formatApiError(error, t('Không xóa được tác vụ.', 'Could not delete the job.')), 'bad');
          } finally {
            setBusy(null);
          }
        },
      });
      return;
    }
    setBusy(`job:${action}:${job.id}`);
    try {
      await api.post(`/v1/capabilities/warehouse/jobs/${encodeURIComponent(job.id)}/${action}`);
      push(
        action === 'pause'
          ? t('Đã tạm dừng tác vụ.', 'Job paused.')
          : action === 'resume'
            ? t('Đã tiếp tục tác vụ.', 'Job resumed.')
            : t('Đã chạy tác vụ.', 'Job started.'),
      );
      await refresh();
    } catch (error) {
      push(formatApiError(error, t(`Không thực hiện được thao tác ${action}.`, `Could not ${action} the job.`)), 'bad');
    } finally {
      setBusy(null);
    }
  };

  const requestDeleteReport = (report: Report) => {
    setConfirmState({
      title: t(`Xóa báo cáo "${report.name}"?`, `Delete report "${report.name}"?`),
      message: t(
        `Báo cáo "${report.name}" và các snapshot đã xuất bản của nó sẽ bị gỡ bỏ khỏi các bảng điều khiển liên quan. Hành động này không thể hoàn tác.`,
        `Report "${report.name}" and any published snapshot will be permanently deleted, removing it from dependent dashboards. This cannot be undone.`,
      ),
      label: t('Xóa báo cáo', 'Delete report'),
      busyLabel: t('Đang xóa…', 'Deleting…'),
      run: async () => {
        setBusy(`report:delete:${report.id}`);
        try {
          await api.del(`/v1/capabilities/warehouse/reports/${encodeURIComponent(report.id)}`);
          push(t('Đã xóa báo cáo.', 'Report deleted.'));
          await refresh();
        } catch (error) {
          push(formatApiError(error, t('Không xóa được báo cáo.', 'Could not delete the report.')), 'bad');
        } finally {
          setBusy(null);
        }
      },
    });
  };

  const createDashboard = () => {
    if (!canWrite) return;
    const available = reports.data?.items || [];
    if (!available.length) {
      push(t('Hãy lưu ít nhất một báo cáo trước khi tạo dashboard.', 'Save at least one report before creating a dashboard.'), 'warn');
      return;
    }
    setDashboardError(null);
    setDashboardEditor({ name: '', reportIds: available.slice(0, 6).map((report) => report.id) });
  };

  const saveDashboard = async () => {
    if (busy || !canWrite || !dashboardEditor || !dashboardEditor.name.trim()) return;
    const available = reports.data?.items || [];
    const selected = available.filter((report) => dashboardEditor.reportIds.includes(report.id));
    if (!selected.length) {
      setDashboardError(t('Chọn ít nhất một báo cáo.', 'Select at least one report.'));
      return;
    }
    setBusy('dashboard:save');
    setDashboardError(null);
    try {
      const body = {
        name: dashboardEditor.name.trim(),
        widgets: selected.map((report, index) => ({
          reportId: report.id,
          title: report.name,
          x: 0,
          y: index * 4,
          w: 12,
          h: 4,
        })),
      };
      if (dashboardEditor.id) {
        await api.patch(`/v1/capabilities/warehouse/dashboards/${encodeURIComponent(dashboardEditor.id)}`, body);
        push(t('Đã cập nhật dashboard.', 'Dashboard updated.'));
      } else {
        await api.post('/v1/capabilities/warehouse/dashboards', body);
        push(t('Đã tạo dashboard.', 'Dashboard created.'));
      }
      await refresh();
      setDashboardEditor(null);
    } catch (error) {
      setDashboardError(formatApiError(error, t('Không lưu được dashboard.', 'Could not save the dashboard.')));
    } finally {
      setBusy(null);
    }
  };

  const requestDeleteDashboard = (dashboard: Dashboard) => {
    setConfirmState({
      title: t(`Xóa dashboard "${dashboard.name}"?`, `Delete dashboard "${dashboard.name}"?`),
      message: t(
        `Dashboard "${dashboard.name}" và liên kết chia sẻ đã xuất bản của nó sẽ bị xóa vĩnh viễn.`,
        `Dashboard "${dashboard.name}" and its published snapshot link will be permanently deleted. This cannot be undone.`,
      ),
      label: t('Xóa dashboard', 'Delete dashboard'),
      busyLabel: t('Đang xóa…', 'Deleting…'),
      run: async () => {
        setBusy(`dashboard:delete:${dashboard.id}`);
        try {
          await api.del(`/v1/capabilities/warehouse/dashboards/${encodeURIComponent(dashboard.id)}`);
          push(t('Đã xóa dashboard.', 'Dashboard deleted.'));
          await refresh();
        } catch (error) {
          push(formatApiError(error, t('Không xóa được dashboard.', 'Could not delete the dashboard.')), 'bad');
        } finally {
          setBusy(null);
        }
      },
    });
  };

  const runDashboard = async (id: string) => {
    if (busy) return;
    setBusy(`dashboard:${id}`);
    try {
      setDashboardRun(await api.post<DashboardRun>(`/v1/capabilities/warehouse/dashboards/${encodeURIComponent(id)}/run`));
      push(t('Đã làm mới dashboard.', 'Dashboard refreshed.'));
    } catch (error) {
      push(formatApiError(error, t('Không chạy được dashboard.', 'Could not run the dashboard.')), 'bad');
    } finally {
      setBusy(null);
    }
  };

  const publishDashboard = async (id: string) => {
    if (busy || !canWrite) return;
    setBusy(`publish-dashboard:${id}`);
    try {
      const published = await api.post<Dashboard>(`/v1/capabilities/warehouse/dashboards/${encodeURIComponent(id)}/publish`);
      push(published.shareId ? t(`Đã xuất bản dashboard: ${published.shareId.slice(0, 8)}…`, `Dashboard published: ${published.shareId.slice(0, 8)}…`) : t('Đã xuất bản dashboard.', 'Dashboard published.'));
      await refresh();
    } catch (error) {
      push(formatApiError(error, t('Không xuất bản được dashboard.', 'Could not publish the dashboard.')), 'bad');
    } finally {
      setBusy(null);
    }
  };

  const statusTone = status.isLoading ? 'neutral' : status.isError ? 'bad' : status.data?.status === 'ok' ? 'ok' : 'warn';
  const statusText = status.isLoading
    ? t('Đang kiểm tra', 'Checking')
    : status.isError
      ? t('Không kết nối được', 'Unavailable')
      : status.data?.status || 'unknown';

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader
          eyebrow={t('STUDIO DỮ LIỆU PHÂN TÍCH', 'DATA STUDIO')}
          title="Synapse Warehouse"
          description={t(
            'Chạy truy vấn SQL chỉ-đọc trên các bảng phân tích, lưu báo cáo và xuất bản snapshot cho ứng dụng.',
            'Run governed read-only SQL over analytical tables, save manager reports and publish immutable snapshots.',
          )}
          actions={
            <>
              <Pill tone={statusTone}>{statusText}</Pill>
              <Button variant="ghost" onClick={() => void refresh()} disabled={Boolean(busy)}>
                <RefreshCw size={14} aria-hidden="true" /> {t('Làm mới', 'Refresh')}
              </Button>
            </>
          }
        />
        <div className="grid gap-3 px-5 py-4 md:grid-cols-3">
          {datasets.isLoading || reports.isLoading || dashboards.isLoading ? (
            Array.from({ length: 3 }).map((_, idx) => <Skeleton key={idx} className="h-20 w-full" />)
          ) : (
            <>
              <KpiCard label={t('Bảng phân tích', 'Warehouse tables')} value={datasets.data?.items.length ?? 0} icon={<Database size={18} aria-hidden="true" />} />
              <KpiCard label={t('Báo cáo đã lưu', 'Saved reports')} value={reports.data?.items.length ?? 0} icon={<Table2 size={18} aria-hidden="true" />} />
              <KpiCard label={t('Dashboards', 'Dashboards')} value={dashboards.data?.items.length ?? 0} icon={<BarChart3 size={18} aria-hidden="true" />} />
            </>
          )}
        </div>
        <div className="border-t border-dx-line px-5 py-4">
          <p className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold text-dx-fg">
            <GitBranch size={14} className="text-teal-600" aria-hidden="true" />
            {t('Phả hệ dữ liệu liên tầng (IT/OT → Lakehouse → BI & AI)', 'Cross-Tier Data Lineage (IT/OT → Lakehouse → BI & AI)')}
          </p>
          <div className="grid gap-2.5 sm:grid-cols-4">
            {[
              {
                step: t('1. Thu thập IT / OT', '1. IT / OT Ingestion'),
                detail: t('Cảm biến IoT · Báo cáo QR · Luồng sự kiện', 'IoT sensors · QR reports · Event streams'),
                tone: 'border-amber-200 bg-amber-50/70 dark:border-amber-900 dark:bg-amber-950/30',
              },
              {
                step: t('2. OLTP & Ngữ cảnh', '2. OLTP & Context'),
                detail: 'PostGIS · NGSI-LD · Linked Data',
                tone: 'border-sky-200 bg-sky-50/70 dark:border-sky-900 dark:bg-sky-950/30',
              },
              {
                step: t('3. Kho phân tích (Lakehouse)', '3. Analytical Warehouse'),
                detail: `${datasets.data?.items.length ?? 0} ${t('bảng', 'tables')} · ${(jobs.data?.items || []).length} ${t('tác vụ ETL', 'ETL jobs')}`,
                tone: 'border-teal-200 bg-teal-50/70 dark:border-teal-900 dark:bg-teal-950/30',
              },
              {
                step: t('4. BI / RAG & Kiểm toán', '4. BI / RAG & Audit'),
                detail: `${reports.data?.items.length ?? 0} ${t('báo cáo', 'reports')} · SHA-256`,
                tone: 'border-emerald-200 bg-emerald-50/70 dark:border-emerald-900 dark:bg-emerald-950/30',
              },
            ].map((node, i) => (
              <div key={node.step} className={`rounded-xl border px-3 py-2.5 ${node.tone}`}>
                <p className="text-xs font-bold text-dx-fg">
                  {node.step} {i < 3 ? '→' : ''}
                </p>
                <p className="mt-1 text-[11px] text-dx-muted">{node.detail}</p>
              </div>
            ))}
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader
          eyebrow={t('BỘ MẪU KHỞI TẠO', 'Use cases')}
          title={t('Khởi tạo nhanh ETL & Dashboard mẫu', 'Start from a working ETL + dashboard')}
          description={t('Tạo sẵn dữ liệu mẫu, luồng ETL, báo cáo và dashboard cho tổ chức.', 'Seed a tenant-scoped demo: datasets, batch/stream ETL, reports and a manager dashboard.')}
        />
        <div className="px-5 py-4">
          {useCases.isLoading ? (
            <div className="grid gap-3 lg:grid-cols-3">
              {Array.from({ length: 3 }).map((_, idx) => <Skeleton key={idx} className="h-28 w-full" />)}
            </div>
          ) : useCases.isError ? (
            <EmptyState title={t('Không tải được danh sách mẫu', 'Use cases unavailable')} message={formatApiError(useCases.error)} action={<Button variant="primary" onClick={() => void useCases.refetch()}>{t('Thử lại', 'Retry')}</Button>} />
          ) : (
            <div className="grid gap-3 lg:grid-cols-3">
              {(useCases.data?.items || []).map((useCase) => (
                <div key={useCase.id} className="flex flex-col gap-2 rounded-xl border border-dx-line p-4">
                  <p className="text-sm font-semibold text-dx-fg">{useCase.name}</p>
                  <p className="flex-1 text-xs leading-5 text-dx-muted">{useCase.description}</p>
                  <div className="flex flex-wrap gap-1">
                    {useCase.datasets.map((dataset) => <Pill key={dataset} tone="neutral">{dataset}</Pill>)}
                  </div>
                  {canWrite ? (
                    <Button variant="primary" onClick={() => void seed(useCase.id)} disabled={Boolean(busy)}>
                      <Plus size={14} aria-hidden="true" /> {busy === `seed:${useCase.id}` ? t('Đang khởi tạo…', 'Seeding…') : t('Khởi tạo mẫu', 'Seed use case')}
                    </Button>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </div>
      </Card>

      <Card>
        <CardHeader
          eyebrow={t('Quy trình tự động hóa', 'Workflow Automation')}
          title={t('Mẫu quy trình ETL', 'ETL workflow templates')}
          description={t('Khởi tạo nhanh mẫu điều phối batch/stream rồi chỉnh sửa đồ thị quy trình.', 'Instantiate a batch/stream orchestration template, then customize it in Workflows.')}
        />
        <div className="px-5 py-4">
          {workflowTemplates.isLoading ? (
            <div className="grid gap-3 lg:grid-cols-3">
              {Array.from({ length: 3 }).map((_, idx) => <Skeleton key={idx} className="h-24 w-full" />)}
            </div>
          ) : workflowTemplates.isError ? (
            <EmptyState title={t('Không tải được mẫu quy trình ETL', 'ETL templates unavailable')} message={formatApiError(workflowTemplates.error)} action={<Button variant="primary" onClick={() => void workflowTemplates.refetch()}>{t('Thử lại', 'Retry')}</Button>} />
          ) : !(workflowTemplates.data?.items || []).length ? (
            <p className="text-sm text-dx-muted">{t('Chưa có mẫu quy trình ETL nào.', 'No ETL workflow templates available.')}</p>
          ) : (
            <div className="grid gap-3 lg:grid-cols-3">
              {(workflowTemplates.data?.items || []).map((tpl) => (
                <div key={tpl.name} className="flex flex-col gap-2 rounded-xl border border-dx-line p-4">
                  <p className="font-mono text-xs font-semibold text-dx-fg">{tpl.name}</p>
                  <p className="flex-1 text-xs leading-5 text-dx-muted">{tpl.description}</p>
                  {canWrite ? (
                    <Button variant="ghost" onClick={() => void instantiateWorkflow(tpl.name)} disabled={Boolean(busy)}>
                      <Plus size={14} aria-hidden="true" /> {busy === `workflow:${tpl.name}` ? t('Đang tạo…', 'Creating…') : t('Tạo quy trình', 'Create workflow')}
                    </Button>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </div>
      </Card>

      <div className="grid gap-5 xl:grid-cols-2">
        <Card>
          <CardHeader
            eyebrow="SQL"
            title={t('Trình truy vấn SQL', 'Query studio')}
            description={t('Chỉ hỗ trợ câu lệnh SELECT/WITH chỉ-đọc. Mọi thao tác ghi tệp hoặc DDL đều bị chặn.', 'Only read-only SELECT/WITH statements are accepted. File access and DDL are blocked.')}
            actions={
              <Button variant="primary" onClick={() => void runSql(sql)} disabled={Boolean(busy)}>
                <Play size={14} aria-hidden="true" /> {busy === 'query' ? t('Đang chạy…', 'Running…') : t('Chạy truy vấn', 'Run query')}
              </Button>
            }
          />
          <div className="space-y-3 px-5 py-4">
            <Field label={t('Mẫu truy vấn', 'Query template')}>
              <select
                className={selectClassName}
                value={templateId}
                onChange={(event) => {
                  const next = event.target.value;
                  setTemplateId(next);
                  const found = templates.data?.items.find((item) => item.id === next);
                  if (found?.sqlTemplate) setSql(found.sqlTemplate);
                }}
              >
                <option value="">{t('Truy vấn trống / chọn mẫu', 'Blank query / choose a template')}</option>
                {(templates.data?.items || []).map((item) => (
                  <option key={item.id} value={item.id}>{item.name} ({item.mode})</option>
                ))}
              </select>
            </Field>
            {template ? <p className="text-xs text-dx-muted">{template.description}</p> : null}
            <Field label={t('Câu lệnh SQL', 'SQL statement')}>
              <textarea
                className={`${inputClassName} min-h-[220px] font-mono text-xs leading-5`}
                value={sql}
                onChange={(event) => setSql(event.target.value)}
                spellCheck={false}
              />
            </Field>
            {canWrite ? (
              <div className="flex flex-wrap items-end gap-2">
                <div className="min-w-[200px] flex-1">
                  <Field label={t('Tên báo cáo', 'Report name')}>
                    <input
                      className={inputClassName}
                      placeholder={t('Báo cáo tổng hợp…', 'Summary report…')}
                      value={reportName}
                      onChange={(event) => setReportName(event.target.value)}
                    />
                  </Field>
                </div>
                <Button variant="ghost" onClick={() => void saveReport()} disabled={Boolean(busy)}>
                  <Send size={14} aria-hidden="true" /> {busy === 'save' ? t('Đang lưu…', 'Saving…') : t('Lưu thành báo cáo', 'Save as report')}
                </Button>
              </div>
            ) : null}
          </div>
        </Card>

        <Card>
          <CardHeader
            eyebrow={t('BẢNG DỮ LIỆU', 'Tables')}
            title={t('Bảng kho dữ liệu', 'Warehouse tables')}
            description={t('Các bảng DuckDB thuộc phạm vi tổ chức hiện tại.', 'Analytical tables in this tenant.')}
            actions={
              canWrite ? (
                <Button variant="ghost" onClick={() => setShowDatasetForm((value) => !value)} disabled={Boolean(busy)} aria-expanded={showDatasetForm} aria-controls="warehouse-dataset-form">
                  <Plus size={14} aria-hidden="true" /> {t('Tạo bảng mới', 'New table')}
                </Button>
              ) : null
            }
          />
          {showDatasetForm && canWrite ? (
            <div id="warehouse-dataset-form" className="space-y-3 border-b border-dx-line px-5 py-4">
              <div className="grid gap-3 md:grid-cols-2">
                <Field label={t('Mã bảng (slug, tùy chọn)', 'Table ID (optional slug)')}>
                  <input className={inputClassName} placeholder="city_incidents" value={datasetForm.id} onChange={(event) => setDatasetForm((value) => ({ ...value, id: event.target.value }))} />
                </Field>
                <Field label={t('Tên bảng', 'Name')} required>
                  <input className={inputClassName} placeholder={t('Sự cố đô thị', 'City incidents')} value={datasetForm.name} onChange={(event) => setDatasetForm((value) => ({ ...value, name: event.target.value }))} />
                </Field>
                <Field label={t('Mô tả (tùy chọn)', 'Description (optional)')}>
                  <input className={inputClassName} value={datasetForm.description} onChange={(event) => setDatasetForm((value) => ({ ...value, description: event.target.value }))} />
                </Field>
                <Field label={t('Chế độ', 'Mode')}>
                  <select className={selectClassName} value={datasetForm.mode} onChange={(event) => setDatasetForm((value) => ({ ...value, mode: event.target.value as 'batch' | 'stream' }))}>
                    <option value="batch">batch</option>
                    <option value="stream">stream</option>
                  </select>
                </Field>
                {datasetForm.mode === 'stream' ? (
                  <Field label={t('Chủ đề stream (topic)', 'Stream topic')}>
                    <input className={inputClassName} placeholder="incidents.created" value={datasetForm.streamTopic} onChange={(event) => setDatasetForm((value) => ({ ...value, streamTopic: event.target.value }))} />
                  </Field>
                ) : null}
              </div>
              <Field label={t('Định nghĩa cột (JSON)', 'Columns JSON')} required>
                <textarea
                  className={`${inputClassName} min-h-[90px] font-mono text-xs`}
                  value={datasetForm.columns}
                  onChange={(event) => setDatasetForm((value) => ({ ...value, columns: event.target.value }))}
                  spellCheck={false}
                />
              </Field>
              <div className="flex gap-2">
                <Button variant="primary" onClick={() => void createDataset()} disabled={Boolean(busy) || !datasetForm.name.trim()}>
                  <Plus size={14} aria-hidden="true" /> {busy === 'dataset:create' ? t('Đang tạo…', 'Creating…') : t('Tạo bảng', 'Create table')}
                </Button>
                <Button variant="ghost" onClick={() => setShowDatasetForm(false)} disabled={Boolean(busy)}>{t('Hủy', 'Cancel')}</Button>
              </div>
            </div>
          ) : null}
          <div className="space-y-2 px-5 py-4">
            {datasets.isLoading ? (
              Array.from({ length: 3 }).map((_, idx) => <Skeleton key={idx} className="h-20 w-full" />)
            ) : datasets.isError ? (
              <EmptyState title={t('Không tải được bảng dữ liệu', 'Tables could not be loaded')} message={formatApiError(datasets.error)} action={<Button variant="primary" onClick={() => void datasets.refetch()}>{t('Thử lại', 'Retry')}</Button>} />
            ) : !(datasets.data?.items || []).length ? (
              <EmptyState
                icon={<Database size={18} aria-hidden="true" />}
                title={t('Chưa có bảng phân tích nào', 'No tables yet')}
                message={t('Hãy khởi tạo một bộ mẫu ở trên hoặc bấm "Tạo bảng mới".', 'Seed a use case above or click "New table" to create one.')}
              />
            ) : (
              (datasets.data?.items || []).map((dataset) => {
                const showAll = Boolean(expandedCols[dataset.id]);
                const colsToShow = showAll ? dataset.columns : dataset.columns.slice(0, 8);
                const hiddenCols = dataset.columns.length - colsToShow.length;
                return (
                  <div key={dataset.id} className="rounded-xl border border-dx-line p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Database size={14} className="text-cyan-600" aria-hidden="true" />
                        <span className="font-mono text-xs font-semibold text-dx-fg">{dataset.id}</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Pill tone={dataset.mode === 'stream' ? 'warn' : 'neutral'}>{dataset.mode}</Pill>
                        <Pill tone="ok">{dataset.rowCount} {t('dòng', 'rows')}</Pill>
                        <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => previewTable(dataset.id)} disabled={Boolean(busy)}>
                          <Play size={12} aria-hidden="true" /> {t('Xem trước', 'Preview')}
                        </Button>
                        {canWrite ? (
                          <Button
                            variant="ghost"
                            className="px-2 py-1"
                            aria-label={`Delete table ${dataset.name || dataset.id}`}
                            onClick={() => requestDeleteDataset(dataset)}
                            disabled={Boolean(busy)}
                          >
                            <Trash2 size={13} className="text-red-500" aria-hidden="true" />
                          </Button>
                        ) : null}
                      </div>
                    </div>
                    <p className="mt-1 text-xs text-dx-muted">
                      {dataset.name}{dataset.streamTopic ? ` · topic ${dataset.streamTopic}` : ''}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1">
                      {colsToShow.map((column) => (
                        <span key={column.name} className="rounded bg-dx-subtle px-1.5 py-0.5 font-mono text-[10px] text-dx-muted">
                          {column.name}:{column.type}
                        </span>
                      ))}
                      {hiddenCols > 0 ? (
                        <button
                          type="button"
                          onClick={() => setExpandedCols((curr) => ({ ...curr, [dataset.id]: true }))}
                          className="rounded bg-dx-subtle px-1.5 py-0.5 text-[10px] font-semibold text-dx-accent hover:underline"
                        >
                          +{hiddenCols} {t('cột nữa', 'more')}
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </Card>
      </div>

      {result ? (
        <div ref={resultRef}>
          <Card>
            <CardHeader eyebrow={t('KẾT QUẢ', 'Result')} title={t('Kết quả truy vấn SQL', 'Query output')} actions={<Pill tone="neutral">{result.rowCount} {t('dòng', 'rows')}</Pill>} />
            <div className="px-5 py-4"><ResultTable result={result} /></div>
          </Card>
        </div>
      ) : null}

      <Card>
        <CardHeader
          eyebrow={t('TÁC VỤ ETL', 'ETL jobs')}
          title={t('Tác vụ nạp dữ liệu Batch & Stream', 'Batch and stream jobs')}
          description={t('Chạy, tạm dừng, tiếp tục hoặc xóa các tác vụ đồng bộ dữ liệu.', 'Run, pause, resume or delete materialization jobs.')}
          actions={<Button variant="ghost" onClick={() => void refresh()} disabled={Boolean(busy)}><RefreshCw size={14} aria-hidden="true" /> {t('Làm mới', 'Refresh')}</Button>}
        />
        <div className="space-y-2 px-5 py-4">
          {jobs.isLoading ? (
            Array.from({ length: 2 }).map((_, idx) => <Skeleton key={idx} className="h-16 w-full" />)
          ) : jobs.isError ? (
            <EmptyState title={t('Không tải được tác vụ ETL', 'Jobs could not be loaded')} message={formatApiError(jobs.error)} action={<Button variant="primary" onClick={() => void jobs.refetch()}>{t('Thử lại', 'Retry')}</Button>} />
          ) : !(jobs.data?.items || []).length ? (
            <EmptyState icon={<Play size={18} aria-hidden="true" />} title={t('Chưa có tác vụ nào', 'No jobs')} message={t('Khởi tạo tác vụ từ bộ mẫu hoặc mẫu quy trình ETL ở trên.', 'Create an ETL job from a use case or stream template.')} />
          ) : (
            (jobs.data?.items || []).map((job) => (
              <div key={job.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dx-line p-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-dx-fg">{job.name}</p>
                  <p className="text-xs text-dx-muted">
                    {job.id} · {job.mode} → {job.targetDatasetId}
                    {job.streamTopic ? ` · ${job.streamTopic}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Pill tone={job.status === 'running' ? 'ok' : job.status === 'paused' ? 'warn' : 'neutral'}>{job.status}</Pill>
                  {canWrite ? (
                    <>
                      {job.mode === 'batch' ? (
                        <Button variant="ghost" onClick={() => void runJobAction(job, 'run')} disabled={Boolean(busy)}>
                          <Play size={13} aria-hidden="true" /> {busy === `job:run:${job.id}` ? t('Đang chạy…', 'Running…') : t('Chạy tác vụ', 'Run job')}
                        </Button>
                      ) : job.status === 'paused' ? (
                        <Button variant="ghost" onClick={() => void runJobAction(job, 'resume')} disabled={Boolean(busy)}>
                          <RotateCcw size={13} aria-hidden="true" /> {t('Tiếp tục', 'Resume')}
                        </Button>
                      ) : (
                        <Button variant="ghost" onClick={() => void runJobAction(job, 'pause')} disabled={Boolean(busy)}>
                          <Pause size={13} aria-hidden="true" /> {t('Tạm dừng', 'Pause')}
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        aria-label={`Delete job ${job.name}`}
                        onClick={() => void runJobAction(job, 'delete')}
                        disabled={Boolean(busy)}
                      >
                        <Trash2 size={13} className="text-red-500" aria-hidden="true" />
                      </Button>
                    </>
                  ) : null}
                </div>
              </div>
            ))
          )}
        </div>
      </Card>

      <div className="grid gap-5 xl:grid-cols-2">
        <Card>
          <CardHeader eyebrow={t('BÁO CÁO', 'Reports')} title={t('Báo cáo đã lưu', 'Saved manager reports')} description={t('Chạy lại báo cáo hoặc xuất bản snapshot cố định.', 'Run now or publish an immutable snapshot.')} />
          <div className="space-y-2 px-5 py-4">
            {reports.isLoading ? (
              Array.from({ length: 2 }).map((_, idx) => <Skeleton key={idx} className="h-16 w-full" />)
            ) : reports.isError ? (
              <EmptyState title={t('Không tải được báo cáo', 'Reports could not be loaded')} message={formatApiError(reports.error)} action={<Button variant="primary" onClick={() => void reports.refetch()}>{t('Thử lại', 'Retry')}</Button>} />
            ) : !(reports.data?.items || []).length ? (
              <EmptyState icon={<Table2 size={18} aria-hidden="true" />} title={t('Chưa có báo cáo nào', 'No reports')} message={t('Chạy một câu truy vấn SQL và lưu lại thành báo cáo.', 'Run a query and save it as a report.')} />
            ) : (
              (reports.data?.items || []).map((report) => (
                <div key={report.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dx-line p-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-dx-fg">{report.name}</p>
                    <p className="truncate font-mono text-[11px] text-dx-muted">{report.sql.slice(0, 110)}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Pill tone={report.visibility === 'published' ? 'ok' : 'neutral'}>{report.visibility}</Pill>
                    <Button variant="ghost" onClick={() => void runReport(report.id)} disabled={Boolean(busy)}>
                      <Play size={13} aria-hidden="true" /> {busy === `report:${report.id}` ? t('Đang chạy…', 'Running…') : t('Chạy báo cáo', 'Run report')}
                    </Button>
                    {canWrite ? (
                      <>
                        <Button variant="ok" onClick={() => void publishReport(report.id)} disabled={Boolean(busy)}>
                          {busy === `publish:${report.id}` ? t('Đang xuất bản…', 'Publishing…') : t('Xuất bản snapshot', 'Publish snapshot')}
                        </Button>
                        <Button
                          variant="ghost"
                          aria-label={`Delete report ${report.name}`}
                          onClick={() => requestDeleteReport(report)}
                          disabled={Boolean(busy)}
                        >
                          <Trash2 size={13} className="text-red-500" aria-hidden="true" />
                        </Button>
                      </>
                    ) : null}
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>

        <Card>
          <CardHeader
            eyebrow="Dashboards"
            title={t('Bảng tổng hợp quản trị', 'Manager dashboards')}
            description={t('Gom nhóm nhiều báo cáo và xuất bản snapshot.', 'A dashboard groups saved reports; publishing stores their snapshots.')}
            actions={canWrite ? <Button variant="ghost" onClick={() => createDashboard()} disabled={Boolean(busy)}><Plus size={14} aria-hidden="true" /> {t('Tạo dashboard', 'New dashboard')}</Button> : null}
          />
          <div className="space-y-2 px-5 py-4">
            {dashboards.isLoading ? (
              Array.from({ length: 2 }).map((_, idx) => <Skeleton key={idx} className="h-16 w-full" />)
            ) : dashboards.isError ? (
              <EmptyState title={t('Không tải được dashboard', 'Dashboards could not be loaded')} message={formatApiError(dashboards.error)} action={<Button variant="primary" onClick={() => void dashboards.refetch()}>{t('Thử lại', 'Retry')}</Button>} />
            ) : !(dashboards.data?.items || []).length ? (
              <EmptyState
                icon={<BarChart3 size={18} aria-hidden="true" />}
                title={t('Chưa có dashboard nào', 'No dashboards')}
                message={t('Bấm "Tạo dashboard" sau khi lưu báo cáo, hoặc khởi tạo bộ mẫu ở trên.', 'Click "New dashboard" after saving a report, or seed a use case above.')}
              />
            ) : (
              (dashboards.data?.items || []).map((dashboard) => (
                <div key={dashboard.id} className="rounded-xl border border-dx-line p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-dx-fg">{dashboard.name}</p>
                      <p className="text-xs text-dx-muted">{dashboard.widgets.length} widget(s)</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Pill tone={dashboard.visibility === 'published' ? 'ok' : 'neutral'}>{dashboard.visibility}</Pill>
                      <Button variant="ghost" onClick={() => void runDashboard(dashboard.id)} disabled={Boolean(busy)}>
                        <BarChart3 size={13} aria-hidden="true" /> {busy === `dashboard:${dashboard.id}` ? t('Đang chạy…', 'Running…') : t('Chạy dashboard', 'Run dashboard')}
                      </Button>
                      {canWrite ? (
                        <>
                          <Button variant="ok" onClick={() => void publishDashboard(dashboard.id)} disabled={Boolean(busy)}>
                            {busy === `publish-dashboard:${dashboard.id}` ? t('Đang xuất bản…', 'Publishing…') : t('Xuất bản', 'Publish')}
                          </Button>
                          <Button variant="ghost" onClick={() => { setDashboardError(null); setDashboardEditor({ id: dashboard.id, name: dashboard.name, reportIds: dashboard.widgets.map((widget) => widget.reportId) }); }} disabled={Boolean(busy)}>
                            {t('Sửa', 'Edit')}
                          </Button>
                          <Button
                            variant="ghost"
                            aria-label={`Delete dashboard ${dashboard.name}`}
                            onClick={() => requestDeleteDashboard(dashboard)}
                            disabled={Boolean(busy)}
                          >
                            <Trash2 size={13} className="text-red-500" aria-hidden="true" />
                          </Button>
                        </>
                      ) : null}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>
      </div>

      <Modal
        open={Boolean(dashboardEditor)}
        onClose={() => !busy && setDashboardEditor(null)}
        dismissible={!busy}
        title={dashboardEditor?.id ? t('Chỉnh sửa dashboard', 'Edit dashboard') : t('Tạo dashboard mới', 'New dashboard')}
        eyebrow="Warehouse"
        describedBy="warehouse-dashboard-desc"
        footer={
          <>
            <Button variant="ghost" onClick={() => setDashboardEditor(null)} disabled={Boolean(busy)}>{t('Hủy', 'Cancel')}</Button>
            <Button variant="primary" onClick={() => void saveDashboard()} disabled={Boolean(busy)}>
              {busy === 'dashboard:save' ? t('Đang lưu…', 'Saving…') : t('Lưu dashboard', 'Save dashboard')}
            </Button>
          </>
        }
      >
        {dashboardEditor ? (
          <div className="space-y-4">
            <p id="warehouse-dashboard-desc" className="sr-only">Choose a name and the reports to include in this dashboard.</p>
            <Field label={t('Tên dashboard', 'Name')} required>
              <input
                className={inputClassName}
                value={dashboardEditor.name}
                onChange={(event) => setDashboardEditor((current) => current ? { ...current, name: event.target.value } : current)}
                placeholder={t('Dashboard vận hành đô thị', 'City operations dashboard')}
              />
            </Field>
            <fieldset>
              <legend className="text-xs font-medium text-dx-fg">{t('Báo cáo đính kèm', 'Reports')}</legend>
              <div className="mt-2 max-h-64 space-y-2 overflow-auto rounded-xl border border-dx-line p-3">
                {(reports.data?.items || []).map((report) => (
                  <label key={report.id} className="flex items-center gap-2 text-xs text-dx-fg">
                    <input
                      type="checkbox"
                      checked={dashboardEditor.reportIds.includes(report.id)}
                      onChange={(event) => setDashboardEditor((current) => current ? {
                        ...current,
                        reportIds: event.target.checked
                          ? [...current.reportIds, report.id]
                          : current.reportIds.filter((id) => id !== report.id),
                      } : current)}
                    />
                    {report.name}
                  </label>
                ))}
              </div>
            </fieldset>
            <ModalError message={dashboardError} />
          </div>
        ) : null}
      </Modal>

      {dashboardRun ? (
        <Card>
          <CardHeader eyebrow="Dashboard" title={dashboardRun.dashboard.name} description={t('Kết quả mới nhất từ các báo cáo trong dashboard này.', 'Latest snapshots from the reports in this dashboard.')} />
          <div className="grid gap-4 px-5 py-4 lg:grid-cols-2">
            {dashboardRun.widgets.map((widget) => (
              <div key={widget.widget.id} className="rounded-xl border border-dx-line p-3">
                <p className="mb-2 text-sm font-semibold text-dx-fg">{widget.widget.title || widget.report.name}</p>
                <ResultTable result={widget.result} />
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      <Card>
        <CardHeader
          eyebrow="AUTO-LINEAGE GRAPH · DATA GOVERNANCE"
          title={t('Theo vết nguồn gốc dữ liệu (Lineage Explorer)', 'Data Lineage Explorer')}
          description={t(
            'Truy vết tự động luồng biến đổi từ Form / OCR / CSV → Dataset lõi → Báo cáo / Dashboard / Snapshot.',
            'Trace automatic data transformations across Forms, OCR, Datasets, Reports, Dashboards and Snapshots.',
          )}
        />
        <div className="flex flex-wrap items-center gap-2 border-b border-dx-line px-5 py-3">
          <select
            aria-label="Loại thực thể Lineage"
            className={`${selectClassName} max-w-40`}
            value={lineageType}
            onChange={(e) => setLineageType(e.target.value)}
          >
            <option value="dataset">Dataset</option>
            <option value="form">Form</option>
            <option value="report">Report</option>
            <option value="dashboard">Dashboard</option>
            <option value="snapshot">Snapshot</option>
          </select>
          <input
            className={`${inputClassName} max-w-xs`}
            value={lineageId}
            onChange={(e) => setLineageId(e.target.value)}
            placeholder={datasets.data?.items?.[0]?.id ? `ID (vd: ${datasets.data.items[0].id})` : 'Nhập ID thực thể'}
          />
          <select
            aria-label="Hướng truy vết"
            className={`${selectClassName} max-w-44`}
            value={lineageDir}
            onChange={(e) => setLineageDir(e.target.value as 'downstream' | 'upstream')}
          >
            <option value="downstream">Downstream (Đầu ra ↓)</option>
            <option value="upstream">Upstream (Nguồn gốc ↑)</option>
          </select>
          <Button variant="primary" disabled={lineageBusy} onClick={() => void inspectLineage()}>
            <GitBranch size={14} aria-hidden="true" /> {lineageBusy ? 'Đang dựng đồ thị…' : 'Truy vết Lineage'}
          </Button>
        </div>
        {lineageGraph ? (
          <div className="space-y-2 p-5 text-xs">
            {(lineageGraph.edges ?? []).length === 0 ? (
              <p className="text-dx-muted">Chưa có cạnh liên kết lineage nào theo hướng đã chọn.</p>
            ) : (
              <div className="space-y-2">
                {(lineageGraph.edges ?? []).map((edge, idx) => (
                  <div
                    key={`${edge.sourceId}-${edge.targetId}-${idx}`}
                    className="flex flex-wrap items-center gap-2 rounded-xl border border-dx-line bg-dx-subtle/40 px-3 py-2 font-mono"
                  >
                    <Pill tone="neutral">{edge.sourceType}: {edge.sourceId}</Pill>
                    <span className="font-semibold text-indigo-600">—[{edge.relation}]→</span>
                    <Pill tone="ok">{edge.targetType}: {edge.targetId}</Pill>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : null}
      </Card>

      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title ?? ''}
        message={confirmState?.message}
        label={confirmState?.label}
        busyLabel={confirmState?.busyLabel}
        danger
        busy={Boolean(busy)}
        onCancel={() => !busy && setConfirmState(null)}
        onConfirm={() => {
          if (confirmState && !busy) {
            void confirmState.run().finally(() => setConfirmState(null));
          }
        }}
      />
    </div>
  );
}
