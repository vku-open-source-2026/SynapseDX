// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/**
 * Executive DSS Governance Dashboard built strictly to DX-OS Chapter 7:
 * - 7.1 Dual Goldmine (Structured vs. Unstructured) & 3-stage Analytical Maturity
 * - 7.2.1 Strict Leading vs. Lagging indicator separation
 * - 7.2.2 / 7.6.1 Interactive Cross-Filtering, conditional SLA alerts, Assignee workload & Detail table
 * - 7.2.3 Live Briefing Mode (Single Source of Truth, read-only view)
 * - 7.2.4 / 7.6.3 Dual-Format Period Close (Immutable CSV -> 41. Structured_Data + Audit + PDF Print)
 * - 7.3.4 / 7.3.5 3-2-1 Sovereign Pull Manifest export
 */
import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Database,
  Download,
  FileSpreadsheet,
  FilterX,
  Gauge,
  HardDriveDownload,
  Lock,
  MonitorPlay,
  Printer,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import { downloadChatAttachmentFile } from '../../lib/chatApi';
import { api } from '../../lib/api';
import { formatApiError } from '../../lib/httpClient';
import { useToastStore } from '../../stores/toastStore';
import {
  Button,
  Card,
  EmptyState,
  Pill,
  Skeleton,
  TableShell,
  Td,
  Th,
  Thead,
  Tr,
  selectClassName,
} from '../ui';
import { DssChart, DssIndicatorBadge } from '../ui/DssChart';
import { cn } from '../../lib/utils';

export interface DssTaskItem {
  id: string;
  title: string;
  assignee: string;
  priority: string;
  category: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  closedAt?: string;
  handlingNote?: string;
  currentLagHours: number | null;
  slaBreached: boolean;
}

export interface DssExecutiveResponse {
  generatedAt: string;
  slaHours: number;
  days: number;
  activeSource?: { id: string; label: string };
  availableDatasets?: Array<{ id: string; name: string }>;
  lagging: {
    totalReceived: number;
    completedCount: number;
    completionRatePct: number | null;
    avgCycleHours: number | null;
    slaMetPct: number | null;
    trustScorePct: number | null;
  };
  leading: {
    backlogCount: number;
    backlogRatePct: number | null;
    overdueCount: number;
    pendingApprovals: number;
    runningProcesses: number;
    avgOpenLagHours: number | null;
  };
  maturity: {
    level: number;
    nextPeriodForecast: number | null;
    trendDeltaPct: number | null;
  };
  timeSeries: Array<{ date: string; total: number; open: number; closed: number }>;
  byPriority: Array<{ label: string; count: number }>;
  byCategory: Array<{ label: string; count: number }>;
  workloadByAssignee: Array<{ label: string; openCount: number; totalCount: number; overdueCount: number }>;
  sovereignty: {
    structuredCount: number;
    unstructuredCount: number;
    openFormatResourcesPct: number | null;
    nonOpenFormatResourcesCount: number;
    wormLockedCount: number;
    legalSnapshotsCount: number;
    qualityRunsTotal: number;
    qualityRunsPassed: number;
    trustScorePct: number | null;
  };
  facets: {
    assignees: string[];
    priorities: string[];
    categories: string[];
    statuses: string[];
  };
  items: DssTaskItem[];
  previewFingerprint?: string;
}

interface PeriodCloseResult {
  pdfFileId: string;
  pdfFilename: string;
  fileId: string;
  filename: string;
  period: string;
  sha256: string;
  rowCount: number;
  paraNodeId: string;
  attestedBy: string;
  attestedAt: string;
  csvContent: string;
  supersedesFileId?: string;
}

type CrossFilterState = {
  dim: 'priority' | 'category' | 'assignee' | 'date';
  value: string;
} | null;

export function ExecutiveDssDashboard({ compact = false }: { compact?: boolean }) {
  const queryClient = useQueryClient();
  const pushToast = useToastStore((s) => s.push);

  const [days, setDays] = useState<number>(-1);
  const [period, setPeriod] = useState(() => new Date().toISOString().slice(0, 7));
  const [slaHours, setSlaHours] = useState<number>(48);
  const [datasetSource, setDatasetSource] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [priorityFilter, setPriorityFilter] = useState<string>('');
  const [assigneeFilter, setAssigneeFilter] = useState<string>('');
  const [onlyOverdue, setOnlyOverdue] = useState<boolean>(false);
  const [briefingMode, setBriefingMode] = useState<boolean>(false);
  const [breakdownDim, setBreakdownDim] = useState<'priority' | 'category'>('priority');
  const [crossFilter, setCrossFilter] = useState<CrossFilterState>(null);

  const [closeBusy, setCloseBusy] = useState(false);
  const [manifestBusy, setManifestBusy] = useState(false);
  const [lastAttestation, setLastAttestation] = useState<PeriodCloseResult | null>(null);
  const [correctionOpen, setCorrectionOpen] = useState(false);
  const [supersedesFileId, setSupersedesFileId] = useState('');
  const [correctionReason, setCorrectionReason] = useState('');

  const queryParams = useMemo(() => {
    const q = new URLSearchParams();
    if (days === -1) q.set('period', period);
    else q.set('days', String(days));
    if (onlyOverdue) q.set('onlyOverdue', 'true');
    if (crossFilter) {
      q.set('crossDim', crossFilter.dim);
      q.set('crossValue', crossFilter.value);
    }
    q.set('slaHours', String(slaHours));
    if (datasetSource) q.set('datasetId', datasetSource);
    if (statusFilter) q.set('status', statusFilter);
    if (priorityFilter) q.set('priority', priorityFilter);
    if (assigneeFilter) q.set('assignee', assigneeFilter);
    return q.toString();
  }, [days, period, onlyOverdue, crossFilter, slaHours, datasetSource, statusFilter, priorityFilter, assigneeFilter]);

  const dssQuery = useQuery({
    queryKey: ['dss-executive', queryParams],
    queryFn: () => api.get<DssExecutiveResponse>(`/v1/capabilities/dss/executive?${queryParams}`),
    retry: false,
    staleTime: 20_000,
  });

  const data = dssQuery.data;

  const visibleItems = data?.items ?? [];

  const toggleCrossFilter = (dim: NonNullable<CrossFilterState>['dim'], value: string) => {
    setCrossFilter((prev) => (prev && prev.dim === dim && prev.value === value ? null : { dim, value }));
  };

  const chartTimeSeries = (data?.timeSeries ?? []).map(pt => ({ label: pt.date, count: pt.total }));
  const chartBreakdown = breakdownDim === 'priority' ? data?.byPriority ?? [] : data?.byCategory ?? [];
  const chartWorkload = (data?.workloadByAssignee ?? []).map(w => ({ label: w.label, count: w.openCount }));

  const canClose = !closeBusy && days === -1 && Boolean(period && data?.previewFingerprint) && !dssQuery.isFetching;
  const handlePeriodClose = async (correcting = false) => {
    if (!canClose || !data?.activeSource) return;
    setCloseBusy(true);
    try {
      const res = await api.post<PeriodCloseResult>('/v1/capabilities/dss/period-close', {
        ...Object.fromEntries(new URLSearchParams(queryParams)),
        datasetId: data.activeSource.id,
        previewFingerprint: data.previewFingerprint,
        note: `Chốt kỳ DSS chuẩn Chương 7 từ Console (${visibleItems.length} bản ghi đang hiển thị)`,
        ...(correcting && { supersedesFileId: supersedesFileId.trim(), correctionReason: correctionReason.trim() }),
      });
      setLastAttestation(res);
      setCorrectionOpen(false);
      setCorrectionReason('');
      const blob = new Blob([res.csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = res.filename;
      a.click();
      URL.revokeObjectURL(url);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['para-hub'] }),
        queryClient.invalidateQueries({ queryKey: ['drive-files'] }),
        queryClient.invalidateQueries({ queryKey: ['dss-executive'] }),
      ]);
      pushToast(`Đã chốt kỳ ${res.filename} vào [R] 41. Structured_Data & ghi Audit SHA-256`, 'ok');
    } catch (err) {
      pushToast(formatApiError(err, 'Không thể chốt kỳ báo cáo'), 'bad');
    } finally {
      setCloseBusy(false);
    }
  };

  const handleExportManifest321 = async () => {
    setManifestBusy(true);
    try {
      const manifest = await api.get<Record<string, unknown>>('/v1/capabilities/para/sovereign-manifest');
      const blob = new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `synapsedx-para-sovereign-321-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      pushToast('Đã xuất Manifest Chủ quyền Số 3-2-1 (One-way Pull)', 'ok');
    } catch (err) {
      pushToast(formatApiError(err, 'Không thể xuất Manifest 3-2-1'), 'bad');
    } finally {
      setManifestBusy(false);
    }
  };

  const lagAlert = Boolean(data && data.lagging.avgCycleHours !== null && data.lagging.avgCycleHours > slaHours);
  const backlogAlert = Boolean(data && data.leading.backlogRatePct !== null && data.leading.backlogRatePct > 40);
  const overdueAlert = Boolean(data && data.leading.overdueCount > 0);
  const totalAssets = (data?.sovereignty.structuredCount ?? 0) + (data?.sovereignty.unstructuredCount ?? 0);
  const structuredPct = totalAssets > 0
    ? Math.round(((data?.sovereignty.structuredCount ?? 0) / totalAssets) * 100)
    : 0;

  return (
    <section
      className={cn(
        'space-y-4',
        briefingMode && 'rounded-3xl border-2 border-indigo-500/40 bg-dx-surface p-5 shadow-xl',
      )}
      aria-label="Bảng điều khiển Quản trị DSS Chuẩn Chương 7"
    >
      {/* Header & Governance Action Strip */}
      <div className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-dx-line bg-dx-surface p-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
              <Gauge size={12} /> [D] Executive DSS · Chương 7 DX-OS
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
              <Lock size={11} /> Single Source of Truth · Chỉ xem
            </span>
          </div>
          <h3 className={cn('mt-1.5 font-bold tracking-tight text-dx-fg', compact ? 'text-lg' : 'text-xl')}>
            Bảng điều khiển Trợ giúp Ra Quyết định (DSS) &amp; Chủ quyền Dữ liệu
          </h3>
          <p className="mt-0.5 max-w-3xl text-xs text-dx-muted">
            Tách bạch Chỉ số Kết quả (Lagging) và Chỉ số Dẫn dắt (Leading), lọc chéo thời gian thực thay cho slide tĩnh khi giao ban, và chốt kỳ định dạng kép CSV/PDF vào P.A.R.A.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <Button
            type="button"
            variant={briefingMode ? 'primary' : 'ghost'}
            onClick={() => setBriefingMode((v) => !v)}
          >
            <MonitorPlay size={14} /> {briefingMode ? 'Đang Giao ban (Live)' : 'Chế độ Giao ban'}
          </Button>
          <Button type="button" variant="ghost" disabled={dssQuery.isFetching} onClick={() => void dssQuery.refetch()}>
            <RefreshCw size={14} className={dssQuery.isFetching ? 'animate-spin' : ''} /> Làm mới
          </Button>
          <Button type="button" variant="ghost" onClick={() => window.print()}>
            <Printer size={14} /> In bảng điều hành
          </Button>
          <Button type="button" variant="ghost" disabled={manifestBusy} onClick={() => void handleExportManifest321()}>
            <HardDriveDownload size={14} /> Manifest 3-2-1
          </Button>
          <Button type="button" variant="primary" disabled={!canClose || correctionOpen} onClick={() => void handlePeriodClose()}>
            <FileSpreadsheet size={14} /> {closeBusy ? 'Đang chốt kỳ…' : 'Chốt kỳ CSV + PDF → [R] 41'}
          </Button>
          <Button type="button" variant="ghost" disabled={closeBusy || days !== -1} onClick={() => {
            if (!correctionOpen) setSupersedesFileId(lastAttestation?.fileId || '');
            setCorrectionOpen(open => !open);
          }}>
            {correctionOpen ? 'Hủy đính chính' : 'Đính chính bản chốt'}
          </Button>
        </div>
      </div>

      {days === -1 && data?.previewFingerprint && data.activeSource && (
        <p className="text-sm text-dx-muted">
          Xem trước kỳ {period} (UTC) · {data.activeSource.label} · {visibleItems.length} dòng theo các bộ lọc đang áp dụng.
        </p>
      )}
      {correctionOpen && days === -1 && (
        <form className="grid gap-3 rounded-xl border border-dx-line bg-dx-surface p-4 text-sm" onSubmit={event => {
          event.preventDefault();
          void handlePeriodClose(true);
        }}>
          <label className="grid gap-1">Mã tệp CSV của bản cần đính chính
            <input required maxLength={72} pattern="dss-[a-f0-9]{64}-csv" value={supersedesFileId}
              onChange={event => setSupersedesFileId(event.target.value)} className="rounded border border-dx-line bg-dx-surface p-2" />
          </label>
          <label className="grid gap-1">Lý do đính chính
            <input required maxLength={300} value={correctionReason} onChange={event => setCorrectionReason(event.target.value)}
              className="rounded border border-dx-line bg-dx-surface p-2" />
          </label>
          <Button type="submit" variant="primary" disabled={!canClose || !correctionReason.trim()}>Xác nhận chốt bản đính chính</Button>
        </form>
      )}

      {/* Period Close Legal Attestation Banner */}
      {lastAttestation ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-300 bg-emerald-50/80 px-4 py-2.5 text-xs text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100">
          <span className="flex items-center gap-2">
            <ShieldCheck size={15} className="shrink-0 text-emerald-600" />
            <span>
              Đã niêm phong <strong>{lastAttestation.filename}</strong> ({lastAttestation.rowCount} dòng) vào{' '}
              <code className="font-mono">[R] 41. Structured_Data</code> · SHA-256:{' '}
              <code className="font-mono">{lastAttestation.sha256.slice(0, 16)}…</code> · Xác thực bởi{' '}
              <strong>{lastAttestation.attestedBy}</strong> · {lastAttestation.attestedAt} · {lastAttestation.pdfFilename}
              {lastAttestation.supersedesFileId && <span className="block break-all">Đính chính cho {lastAttestation.supersedesFileId}</span>}
            </span>
          </span>
          <div className="flex gap-2">
            <Button type="button" variant="ghost" onClick={() => void navigator.clipboard.writeText(lastAttestation.fileId)
              .then(() => pushToast('Đã sao chép mã tệp CSV', 'ok'))
              .catch(err => pushToast(formatApiError(err, 'Không thể sao chép mã tệp'), 'bad'))}>
              Sao chép mã CSV
            </Button>
            {[[lastAttestation.fileId, lastAttestation.filename, 'Tải CSV'],
              [lastAttestation.pdfFileId, lastAttestation.pdfFilename, 'Tải PDF']].map(([id, name, label]) => id && (
              <Button type="button" key={id} variant="ghost" onClick={() => void downloadChatAttachmentFile(id, name)
                .catch(err => pushToast(formatApiError(err, 'Không thể tải tệp'), 'bad'))}>
                <Download size={14} /> {label}
              </Button>
            ))}
          </div>
        </div>
      ) : null}

      {/* Interactive Controls Bar (7.2.2 Bước 4 & 7.6.1 Bước 5) */}
      <div className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-dx-line bg-dx-surface px-4 py-3 text-xs print:hidden">
        <label className="flex items-center gap-1.5">
          <span className="font-semibold text-dx-muted">Nguồn:</span>
          <select
            aria-label="Nguồn dữ liệu DSS"
            value={datasetSource}
            onChange={(e) => {
              setDatasetSource(e.target.value);
              setPriorityFilter(''); setStatusFilter(''); setAssigneeFilter('');
              setCrossFilter(null);
            }}
            className={`${selectClassName} max-w-[200px] py-1 text-xs`}
          >
            <option value="">Tự động ({data?.activeSource?.label || 'Tasks / Datasets'})</option>
            <option value="tasks">Công việc &amp; Dự án (Tasks)</option>
            {(data?.availableDatasets ?? []).map((ds) => (
              <option key={ds.id} value={ds.id}>
                Dataset: {ds.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5">
          <span className="font-semibold text-dx-muted">Phạm vi:</span>
          <select
            aria-label="Phạm vi ngày"
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
            className={`${selectClassName} py-1 text-xs`}
          >
            <option value={-1}>Tháng dương lịch (UTC)</option>
            <option value={7}>7 ngày qua</option>
            <option value={30}>30 ngày qua</option>
            <option value={90}>90 ngày qua</option>
            <option value={0}>Toàn bộ thời gian</option>
          </select>
        </label>
        {days === -1 && <input type="month" aria-label="Tháng chốt kỳ (UTC)" value={period}
          onChange={(e) => { setPeriod(e.target.value); setCrossFilter(null); }} />}
        <label className="flex items-center gap-1.5">
          <span className="font-semibold text-dx-muted">Trạng thái:</span>
          <select
            aria-label="Lọc trạng thái"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className={`${selectClassName} py-1 text-xs`}
          >
            <option value="">Tất cả trạng thái</option>
            {(data?.facets.statuses ?? ['todo', 'doing', 'done']).map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5">
          <span className="font-semibold text-dx-muted">Ưu tiên:</span>
          <select
            aria-label="Lọc mức độ ưu tiên"
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            className={`${selectClassName} py-1 text-xs`}
          >
            <option value="">Tất cả mức độ</option>
            {(data?.facets.priorities ?? []).map((pr) => (
              <option key={pr} value={pr}>
                {pr}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5">
          <span className="font-semibold text-dx-muted">Nhân sự:</span>
          <select
            aria-label="Lọc nhân sự phụ trách"
            value={assigneeFilter}
            onChange={(e) => setAssigneeFilter(e.target.value)}
            className={`${selectClassName} py-1 text-xs`}
          >
            <option value="">Tất cả nhân sự</option>
            {(data?.facets.assignees ?? []).map((asg) => (
              <option key={asg} value={asg}>
                {asg}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5">
          <span className="font-semibold text-dx-muted">Ngưỡng SLA:</span>
          <select
            aria-label="Ngưỡng SLA giờ"
            value={slaHours}
            onChange={(e) => setSlaHours(Number(e.target.value))}
            className={`${selectClassName} py-1 text-xs`}
          >
            <option value={24}>24 giờ</option>
            <option value={48}>48 giờ</option>
            <option value={72}>72 giờ</option>
          </select>
        </label>
        <button
          type="button"
          onClick={() => setOnlyOverdue((v) => !v)}
          className={cn(
            'ml-auto inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition',
            onlyOverdue
              ? 'border-rose-500 bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-200'
              : 'border-dx-line bg-dx-surface text-dx-muted hover:text-dx-fg',
          )}
        >
          <AlertTriangle size={12} /> Quá hạn SLA ({data?.leading.overdueCount ?? 0})
        </button>
      </div>

      {/* Active Cross-filter Chip */}
      {crossFilter ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-300 bg-blue-50/80 px-3.5 py-2 text-xs text-blue-900 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-200">
          <span>
            Đang truy vấn chéo (Cross-Filtering): <strong>{crossFilter.dim}</strong> ={' '}
            <code className="font-mono font-bold">{crossFilter.value}</code> · Còn {visibleItems.length} bản ghi khớp
          </span>
          <button
            type="button"
            onClick={() => setCrossFilter(null)}
            className="inline-flex items-center gap-1 font-semibold underline"
          >
            <FilterX size={12} /> Xóa bộ lọc chéo
          </button>
        </div>
      ) : null}

      {dssQuery.isLoading ? (
        <div className="grid gap-3 md:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-28 w-full rounded-2xl" />
          ))}
        </div>
      ) : dssQuery.isError ? (
        <EmptyState
          title="Không tải được dữ liệu DSS Chương 7"
          message={formatApiError(dssQuery.error, 'Kiểm tra kết nối tới capabilities-service và thử lại.')}
          action={
            <Button type="button" variant="primary" onClick={() => void dssQuery.refetch()}>
              Thử lại
            </Button>
          }
        />
      ) : !data ? null : (
        <>
          {/* Zone 1: LAGGING vs LEADING INDICATORS (Chapter 7.2.1 & 7.2.2 Bước 3) */}
          <div className="grid gap-4 lg:grid-cols-2">
            {/* Lagging Indicators */}
            <Card className="space-y-3 p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
                  1. Nhóm Chỉ số Kết quả (Lagging · Đã hoàn tất)
                </span>
                <DssIndicatorBadge role="lagging" />
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-dx-line bg-dx-subtle/30 p-3">
                  <p className="text-[11px] font-medium text-dx-muted">Tổng tiếp nhận</p>
                  <p className="mt-1 font-mono text-2xl font-bold text-dx-fg">{data.lagging.totalReceived}</p>
                  <p className="mt-0.5 text-[11px] text-dx-muted">
                    {data.lagging.completedCount} hoàn thành ({data.lagging.completionRatePct == null ? '—' : `${data.lagging.completionRatePct}%`})
                  </p>
                </div>
                <div
                  className={cn(
                    'rounded-xl border p-3',
                    lagAlert
                      ? 'border-rose-400 bg-rose-50/85 text-rose-950 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-100'
                      : 'border-dx-line bg-dx-subtle/30',
                  )}
                >
                  <p className="text-[11px] font-medium text-dx-muted">Thời gian xử lý TB</p>
                  <p className="mt-1 font-mono text-2xl font-bold">{data.lagging.avgCycleHours == null ? '—' : `${data.lagging.avgCycleHours}h`}</p>
                  <p className="mt-0.5 text-[11px]">
                    {lagAlert ? `⚠ Vượt ngưỡng ${slaHours}h` : data.lagging.slaMetPct == null ? 'Chưa có dữ liệu SLA' : `Đạt SLA ${data.lagging.slaMetPct}%`}
                  </p>
                </div>
                <div className="rounded-xl border border-dx-line bg-dx-subtle/30 p-3">
                  <p className="text-[11px] font-medium text-dx-muted">Hệ số Niềm tin (Trust)</p>
                  <p className="mt-1 font-mono text-2xl font-bold text-emerald-600 dark:text-emerald-400">
                    {data.lagging.trustScorePct == null ? '—' : `${data.lagging.trustScorePct}%`}
                  </p>
                  <p className="mt-0.5 text-[11px] text-dx-muted">
                    {data.sovereignty.qualityRunsPassed}/{data.sovereignty.qualityRunsTotal} Quality Gates
                  </p>
                </div>
              </div>
            </Card>

            {/* Leading Indicators */}
            <Card className="space-y-3 p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-cyan-700 dark:text-cyan-300">
                  2. Nhóm Chỉ số Dẫn dắt (Leading · Cảnh báo sớm)
                </span>
                <DssIndicatorBadge role="leading" />
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <div
                  className={cn(
                    'rounded-xl border p-3',
                    backlogAlert
                      ? 'border-amber-400 bg-amber-50/85 text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100'
                      : 'border-dx-line bg-dx-subtle/30',
                  )}
                >
                  <p className="text-[11px] font-medium text-dx-muted">Tỷ lệ tồn đọng</p>
                  <p className="mt-1 font-mono text-2xl font-bold">{data.leading.backlogRatePct == null ? '—' : `${data.leading.backlogRatePct}%`}</p>
                  <p className="mt-0.5 text-[11px]">{data.leading.backlogCount} ca chưa đóng</p>
                </div>
                <div
                  className={cn(
                    'rounded-xl border p-3',
                    overdueAlert
                      ? 'border-rose-500 bg-rose-50/90 text-rose-950 ring-1 ring-rose-300 dark:border-rose-700 dark:bg-rose-950/50 dark:text-rose-100'
                      : 'border-emerald-300 bg-emerald-50/50 dark:border-emerald-900 dark:bg-emerald-950/30',
                  )}
                >
                  <p className="text-[11px] font-medium">Quá hạn SLA thực tế</p>
                  <p className="mt-1 font-mono text-2xl font-bold">{data.leading.overdueCount}</p>
                  <p className="mt-0.5 text-[11px]">
                    Độ trễ mở TB: {data.leading.avgOpenLagHours == null ? '—' : `${data.leading.avgOpenLagHours}h`}
                  </p>
                </div>
                <div className="rounded-xl border border-dx-line bg-dx-subtle/30 p-3">
                  <p className="text-[11px] font-medium text-dx-muted">Dự báo &amp; HITL</p>
                  <p className="mt-1 inline-flex items-center gap-1 font-mono text-2xl font-bold text-indigo-600 dark:text-indigo-300">
                    <TrendingUp size={18} /> {data.maturity.nextPeriodForecast ?? '—'}
                  </p>
                  <p className="mt-0.5 text-[11px] text-dx-muted">
                    {data.leading.pendingApprovals} chờ duyệt · {data.maturity.trendDeltaPct == null ? '—' : `${data.maturity.trendDeltaPct >= 0 ? '+' : ''}${data.maturity.trendDeltaPct}%`} xu hướng
                  </p>
                </div>
              </div>
            </Card>
          </div>

          {/* Zone 2: Analytical Charts (Cross-filtering enabled) + Data Sovereignty Card */}
          <div className="grid gap-4 lg:grid-cols-2">
            {/* Trend Line (Descriptive -> Predictive) */}
            <Card className="p-4">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-dx-muted">
                    Phân tích Mô tả &amp; Dự báo (7.1.2)
                  </p>
                  <h4 className="text-sm font-semibold text-dx-fg">
                    Dao động khối lượng tiếp nhận theo ngày
                  </h4>
                </div>
                <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                  Cấp độ 3 · Trendline
                </span>
              </div>
              <DssChart
                kind="line"
                rows={chartTimeSeries}
                activeLabel={crossFilter?.dim === 'date' ? crossFilter.value : undefined}
                onSelectLabel={(lbl) => toggleCrossFilter('date', lbl)}
              />
            </Card>

            {/* Donut Priority / Category */}
            <Card className="p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-dx-muted">
                    Phân tích Chẩn đoán (Cross-Filter)
                  </p>
                  <h4 className="text-sm font-semibold text-dx-fg">
                    Tỷ trọng theo {breakdownDim === 'priority' ? 'Mức độ ưu tiên' : 'Nhóm nghiệp vụ'}
                  </h4>
                </div>
                <div className="flex rounded-lg border border-dx-line p-0.5 text-[11px] font-semibold">
                  <button
                    type="button"
                    onClick={() => setBreakdownDim('priority')}
                    className={cn(
                      'rounded-md px-2 py-0.5 transition',
                      breakdownDim === 'priority' ? 'bg-indigo-600 text-white' : 'text-dx-muted',
                    )}
                  >
                    Ưu tiên
                  </button>
                  <button
                    type="button"
                    onClick={() => setBreakdownDim('category')}
                    className={cn(
                      'rounded-md px-2 py-0.5 transition',
                      breakdownDim === 'category' ? 'bg-indigo-600 text-white' : 'text-dx-muted',
                    )}
                  >
                    Loại hình
                  </button>
                </div>
              </div>
              <DssChart
                kind="donut"
                rows={chartBreakdown}
                activeLabel={crossFilter?.dim === breakdownDim ? crossFilter.value : undefined}
                onSelectLabel={(lbl) => toggleCrossFilter(breakdownDim, lbl)}
              />
            </Card>

            {/* Assignee Workload Bar Chart (7.6.1) */}
            <Card className="p-4">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-dx-muted">
                    Quản trị Nguồn lực (7.6.1)
                  </p>
                  <h4 className="text-sm font-semibold text-dx-fg">
                    Mật độ công việc theo Nhân sự phụ trách
                  </h4>
                </div>
                <span className="text-[11px] text-dx-muted">Nhấp thanh ngang để lọc chéo</span>
              </div>
              <DssChart
                kind="bar"
                rows={chartWorkload}
                activeLabel={crossFilter?.dim === 'assignee' ? crossFilter.value : undefined}
                onSelectLabel={(lbl) => toggleCrossFilter('assignee', lbl)}
              />
            </Card>

            {/* Dual Goldmine & Digital Sovereignty Health (7.1.1 + 7.3) */}
            <Card className="flex flex-col justify-between space-y-3 p-4">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold uppercase tracking-wider text-teal-700 dark:text-teal-300">
                    Mỏ vàng kép &amp; Chủ quyền Tài sản số (7.1.1 · 7.3)
                  </p>
                  <Database size={15} className="text-teal-600" />
                </div>
                <h4 className="mt-0.5 text-sm font-semibold text-dx-fg">
                  Sức khỏe Không gian [D] &amp; Kỷ luật Định dạng Mở
                </h4>
                <div className="mt-3">
                  <div className="flex justify-between text-xs font-medium">
                    <span>Có cấu trúc (Datasets / CSV / Snapshots): {data.sovereignty.structuredCount}</span>
                    <span>Phi cấu trúc (Wiki / RAG / Media): {data.sovereignty.unstructuredCount}</span>
                  </div>
                  <div className="mt-1.5 flex h-3 overflow-hidden rounded-full bg-dx-subtle">
                    <div className="bg-blue-600" style={{ width: `${structuredPct}%` }} />
                    <div className="bg-teal-500" style={{ width: `${totalAssets ? 100 - structuredPct : 0}%` }} />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 text-xs">
                <div className="rounded-xl border border-dx-line bg-dx-subtle/30 p-2.5">
                  <p className="text-[11px] text-dx-muted">Định dạng mở [R]</p>
                  <p
                    className={cn(
                      'mt-0.5 font-mono text-lg font-bold',
                      data.sovereignty.nonOpenFormatResourcesCount > 0 ? 'text-amber-600' : 'text-emerald-600',
                    )}
                  >
                    {data.sovereignty.openFormatResourcesPct == null ? '—' : `${data.sovereignty.openFormatResourcesPct}%`}
                  </p>
                </div>
                <div className="rounded-xl border border-dx-line bg-dx-subtle/30 p-2.5">
                  <p className="text-[11px] text-dx-muted">Niêm phong WORM</p>
                  <p className="mt-0.5 font-mono text-lg font-bold text-indigo-600 dark:text-indigo-300">
                    {data.sovereignty.wormLockedCount}
                  </p>
                </div>
                <div className="rounded-xl border border-dx-line bg-dx-subtle/30 p-2.5">
                  <p className="text-[11px] text-dx-muted">Legal Snapshots</p>
                  <p className="mt-0.5 font-mono text-lg font-bold text-dx-fg">
                    {data.sovereignty.legalSnapshotsCount}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-dx-line px-3 py-2 text-[11px] text-dx-muted">
                <span>
                  Chuẩn sao lưu 3-2-1: Cloud + P.A.R.A Archive + NAS Pull một chiều.
                </span>
                <button
                  type="button"
                  disabled={manifestBusy}
                  onClick={() => void handleExportManifest321()}
                  className="inline-flex items-center gap-1 font-semibold text-indigo-600 hover:underline dark:text-indigo-300"
                >
                  <Download size={12} /> Tải Manifest
                </button>
              </div>
            </Card>
          </div>

          {/* Zone 3: Detailed SLA Drill-down Table (7.2.2 & 7.6.1 Bước 4) */}
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dx-line px-4 py-3">
              <div>
                <h4 className="text-sm font-semibold text-dx-fg">
                  Bảng Đối soát Chi tiết &amp; Theo dõi Độ trễ Vận hành (7.6.1)
                </h4>
                <p className="text-[11px] text-dx-muted">
                  Hiển thị {visibleItems.length} bản ghi ưu tiên các ca quá hạn hoặc độ trễ cao lên đầu · Hướng xử lý chỉ đọc ngữ cảnh, không dùng phân cụm biểu đồ.
                </p>
              </div>
              <span className="inline-flex items-center gap-1 rounded-lg bg-dx-subtle px-2.5 py-1 font-mono text-[11px] text-dx-muted">
                <CheckCircle2 size={12} className="text-emerald-600" /> Cập nhật: {new Date(data.generatedAt).toLocaleTimeString('vi-VN')}
              </span>
            </div>
            {visibleItems.length === 0 ? (
              <div className="p-6 text-center text-sm text-dx-muted">
                Không có bản ghi vận hành nào khớp điều kiện lọc hiện tại.
              </div>
            ) : (
              <TableShell>
                <Thead>
                  <Th>ID &amp; Sự vụ / Hướng xử lý</Th>
                  <Th>Nhân sự phụ trách</Th>
                  <Th>Ưu tiên / Phân loại</Th>
                  <Th>Trạng thái</Th>
                  <Th>Độ trễ hiện tại</Th>
                </Thead>
                <tbody>
                  {visibleItems.slice(0, compact ? 12 : 50).map((row) => (
                    <Tr key={row.id}>
                      <Td>
                        <div className="min-w-0 max-w-md">
                          <p className="truncate font-semibold text-dx-fg">{row.title}</p>
                          <p className="truncate text-[11px] text-dx-muted">
                            <span className="font-mono">{row.id}</span>
                            {row.handlingNote ? ` · ${row.handlingNote}` : ''}
                          </p>
                        </div>
                      </Td>
                      <Td className="text-xs font-medium text-dx-fg">{row.assignee}</Td>
                      <Td>
                        <div className="flex flex-wrap items-center gap-1">
                          <Pill tone={row.priority === 'high' || row.priority === 'urgent' ? 'warn' : 'neutral'}>
                            {row.priority}
                          </Pill>
                          <span className="text-[11px] text-dx-muted">{row.category}</span>
                        </div>
                      </Td>
                      <Td>
                        <Pill tone={row.status === 'done' ? 'ok' : row.status === 'doing' ? 'warn' : 'neutral'}>
                          {row.status}
                        </Pill>
                        {row.status === 'done' && <div className="text-xs">Ngày đóng: {row.closedAt?.slice(0, 10) ?? '—'}</div>}
                      </Td>
                      <Td>
                        {row.slaBreached ? (
                          <Pill tone="bad">
                            <AlertTriangle size={11} className="mr-1 inline" /> {row.currentLagHours == null ? '—' : `${row.currentLagHours}h`} (Quá hạn)
                          </Pill>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-mono text-xs text-dx-muted">
                            <Archive size={11} className="opacity-60" /> {row.currentLagHours == null ? '—' : `${row.currentLagHours}h`}
                          </span>
                        )}
                      </Td>
                    </Tr>
                  ))}
                </tbody>
              </TableShell>
            )}
          </Card>
        </>
      )}
    </section>
  );
}
