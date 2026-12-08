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
import { useWorkspaceText } from "../../lib/workspace-copy";
import { useEffect, useMemo, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Archive,
  Check,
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
import { DSS_DATASET_SOURCES, DSS_DEMO_OPTION, DSS_TASK_SOURCE } from '../../../../capabilities-service/src/dss-source-catalog';
import type { HpdiScores } from '../../../../capabilities-service/src/hpdi-method';
import { downloadChatAttachmentFile } from '../../lib/chatApi';
import { api } from '../../lib/api';
import { useAuthStore } from '../../stores/authStore';
import { formatApiError, getWorkspaceAppScope } from '../../lib/httpClient';
import { useToastStore } from '../../stores/toastStore';
import { Modal } from '../Modal';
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
import { DssChart, DssDailyTrend, DssIndicatorBadge } from '../ui/DssChart';
import { cn } from '../../lib/utils';
import { DssHpdiSummary } from './DssHpdiSummary';
import { DssDecisionPanel, decisionPriority, decisionSkills } from './DssDecisionPanel';
import { TaskDecisionDesk } from './TaskDecisionDesk';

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
  requiredSkills?: string[];
}

export interface DssExecutiveResponse {
  generatedAt: string;
  slaHours: number;
  days: number;
  demoInputs?: NonNullable<Parameters<typeof DssDecisionPanel>[0]['demoInputs']> & {
    hpdiScores: HpdiScores;
  };
  suggestions?: Record<string, NonNullable<Parameters<typeof DssDecisionPanel>[0]['tasks'][number]['suggestion']>>;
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
  permissions?: { canClosePeriod: boolean };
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

const crossFilterLabels = {
  priority: 'Mức độ ưu tiên',
  category: 'Nhóm nghiệp vụ',
  assignee: 'Nhân sự',
  date: 'Ngày tiếp nhận (UTC)',
};
function rememberedDssSource(key: string) {
  try { return sessionStorage.getItem(key) ?? DSS_TASK_SOURCE.id; }
  catch { return DSS_TASK_SOURCE.id; }
}

function rememberDssSource(key: string, source: string) {
  try { sessionStorage.setItem(key, source); }
  catch { /* The URL still retains explicit workspace selections. */ }
}

function useExecutiveDss(queryParams: string, enabled = true) {
  const identity = useAuthStore(state => JSON.stringify([state.context?.tenant, state.context?.user?.id, state.session?.obtainedAt]));
  return useQuery({
    enabled,
    queryKey: ['dss-executive', identity, getWorkspaceAppScope(), queryParams],
    queryFn: () => api.get<DssExecutiveResponse>(`/v1/capabilities/dss/executive?${queryParams}`),
    retry: false,
    staleTime: 20_000,
  });
}

export function WorkspaceDssSummary({ product }: { product?: 'city' | 'sos' }) {
  const uiCopy = useWorkspaceText();
  const period = new Date().toISOString().slice(0, 7);
  const query = useExecutiveDss(new URLSearchParams({ period, slaHours: '48', datasetId: DSS_TASK_SOURCE.id }).toString());
  const data = query.data;
  return <section aria-label={uiCopy("Tổng quan điều hành")} className="rounded-xl border border-dx-line bg-dx-surface p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="flex items-center gap-2 text-sm font-semibold"><Gauge size={16} /> {" "}{uiCopy("Điều hành tháng")}{" "} {period.slice(5)}/{period.slice(0, 4)}</h2>
      <Link to="/workspace" search={{ product, section: 'dss', module: undefined, page: undefined, record: undefined, resource: undefined, widget: undefined }}
        className="inline-flex min-h-10 items-center text-sm font-semibold text-dx-accent underline underline-offset-4">{uiCopy("Mở bảng điều hành DSS")}</Link>
    </div>
    {query.isPending ? <Skeleton className="mt-2 h-12" /> : query.isError ?
      <button type="button" className="min-h-10 text-sm text-dx-accent" onClick={() => void query.refetch()}>{uiCopy("Chưa tải được số liệu · Thử lại")}</button>
      : data?.lagging && data.leading ? <>
        {data.activeSource && <p className="text-xs text-dx-muted">{data.activeSource.label}</p>}
        <dl className="mt-3 grid grid-cols-3 gap-3">
          {([['Đã tiếp nhận', data.lagging.totalReceived], ['Tồn đọng', data.leading.backlogCount], ['Quá SLA', data.leading.overdueCount]] as const)
            .map(([label, value]) => <div key={label}><dt className="text-xs text-dx-muted">{label}</dt><dd className="mt-1 text-lg font-semibold tabular-nums">{value ?? '—'}</dd></div>)}
        </dl>
      </> : null}
  </section>;
}

export function ExecutiveDssDashboard({
  compact = false,
  isDemo: controlledDemo,
  datasetId,
  onSourceChange,
}: { compact?: boolean; isDemo?: boolean; datasetId?: string; onSourceChange?: (source: { demo: boolean; datasetId?: string }) => void }) {
  const uiCopy = useWorkspaceText();
  const queryClient = useQueryClient();
  const pushToast = useToastStore((s) => s.push);

  const identity = useAuthStore(state => JSON.stringify([state.context?.tenant, state.context?.user?.id, state.session?.obtainedAt]));
  const workspace = getWorkspaceAppScope();
  const storageKey = JSON.stringify(['synapsedx.dss.source.v2', identity, workspace]);
  const [localSource, setLocalSource] = useState<{ key: string; id: string }>();
  const explicitSource = controlledDemo === true ? DSS_DEMO_OPTION.id
    : datasetId || (controlledDemo === false ? DSS_TASK_SOURCE.id : undefined);
  const requestedSource = explicitSource ?? (localSource?.key === storageKey ? localSource.id : rememberedDssSource(storageKey));
  const sources = useQuery({
    queryKey: ['dss-sources', identity, workspace],
    queryFn: () => api.get<{ datasets: NonNullable<DssExecutiveResponse['availableDatasets']> }>('/v1/capabilities/dss/sources'),
    retry: false,
    staleTime: 60_000,
    gcTime: 30 * 60_000,
  });
  const offered = new Set((sources.data?.datasets ?? []).map(dataset => dataset.id));
  const sourceOptions = [
    { value: DSS_TASK_SOURCE.id, label: DSS_TASK_SOURCE.label },
    ...DSS_DATASET_SOURCES.filter(source => offered.has(source.id)).map(source => ({ value: source.id, label: source.name })),
    { value: DSS_DEMO_OPTION.id, label: DSS_DEMO_OPTION.label },
  ];
  const selectedSource = sourceOptions.find(source => source.value === requestedSource) ?? sourceOptions[0];
  const sourceUnavailable = sources.isSuccess && requestedSource !== selectedSource.value;
  const isDemo = selectedSource.value === DSS_DEMO_OPTION.id;
  const waitingForSource = sources.isPending && DSS_DATASET_SOURCES.some(source => source.id === requestedSource);
  useEffect(() => {
    if (explicitSource && explicitSource === selectedSource.value) rememberDssSource(storageKey, explicitSource);
  }, [explicitSource, selectedSource.value, storageKey]);
  const [days, setDays] = useState<number>(-1);
  const [period, setPeriod] = useState(() => new Date().toISOString().slice(0, 7));
  const [slaHours, setSlaHours] = useState<number>(48);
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
  const [closePreview, setClosePreview] = useState<{ fingerprint: string; rowCount: number; correcting: boolean } | null>(null);
  const [detailPage, setDetailPage] = useState({ query: '', page: 0 });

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
    if (isDemo) q.set('demo', 'true');
    else q.set('datasetId', selectedSource.value);
    if (statusFilter) q.set('status', statusFilter);
    if (priorityFilter) q.set('priority', priorityFilter);
    if (assigneeFilter) q.set('assignee', assigneeFilter);
    return q.toString();
  }, [days, period, onlyOverdue, crossFilter, slaHours, isDemo, selectedSource.value, statusFilter, priorityFilter, assigneeFilter]);

  const dssQuery = useExecutiveDss(queryParams, !waitingForSource);
  const data = waitingForSource ? undefined : dssQuery.data;
  const selectSource = (source: string) => {
    const nextDemo = source === DSS_DEMO_OPTION.id;
    rememberDssSource(storageKey, source);
    setPriorityFilter('');
    setStatusFilter('');
    setAssigneeFilter('');
    setCrossFilter(null);
    setOnlyOverdue(false);
    setClosePreview(null);
    if (onSourceChange) onSourceChange({ demo: nextDemo, datasetId: nextDemo ? undefined : source });
    else setLocalSource({ key: storageKey, id: source });
  };

  const visibleItems = data?.items ?? [];
  const pageSize = compact ? 12 : 50;
  const pageCount = Math.max(1, Math.ceil(visibleItems.length / pageSize));
  const page = Math.min(detailPage.query === queryParams ? detailPage.page : 0, pageCount - 1);
  const firstRow = page * pageSize;
  const pageItems = visibleItems.slice(firstRow, firstRow + pageSize);

  const toggleCrossFilter = (dim: NonNullable<CrossFilterState>['dim'], value: string) => {
    setCrossFilter((prev) => (prev && prev.dim === dim && prev.value === value ? null : { dim, value }));
  };

  const chartBreakdown = breakdownDim === 'priority' ? data?.byPriority ?? [] : data?.byCategory ?? [];
  const chartWorkload = (data?.workloadByAssignee ?? []).map(w => ({ label: w.label, count: w.openCount }));

  const previewFingerprint = data?.previewFingerprint;
  const canClose = !isDemo && data?.permissions?.canClosePeriod === true && !closeBusy && days === -1 && Boolean(period && previewFingerprint && data?.activeSource) &&
    !dssQuery.isFetching && !dssQuery.isError;
  const previewChanged = Boolean(closePreview && closePreview.fingerprint !== previewFingerprint);
  const openClosePreview = (correcting = false) => {
    if (canClose && previewFingerprint) setClosePreview({ fingerprint: previewFingerprint, rowCount: visibleItems.length, correcting });
  };
  const handlePeriodClose = async () => {
    if (!canClose || !data?.activeSource || !closePreview || previewChanged) return;
    setClosePreview(null);
    setCloseBusy(true);
    try {
      const res = await api.post<PeriodCloseResult>('/v1/capabilities/dss/period-close', {
        ...Object.fromEntries(new URLSearchParams(queryParams)),
        datasetId: data.activeSource.id,
        previewFingerprint: closePreview.fingerprint,
        note: `Chốt kỳ DSS từ Console (${closePreview.rowCount} bản ghi theo bộ lọc)`,
        ...(closePreview.correcting && { supersedesFileId: supersedesFileId.trim(), correctionReason: correctionReason.trim() }),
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
      aria-label={uiCopy("Bảng điều khiển Quản trị DSS Chuẩn Chương 7")}
    >
      {/* Header & Governance Action Strip */}
      <div className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-dx-line bg-dx-surface p-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
              <Gauge size={12} /> {" "}{uiCopy("[D] Executive DSS · Chương 7 DX-OS")}
            </span>
            <span className={cn(
              'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-semibold',
              isDemo ? 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200'
                : 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
            )}>
              <Lock size={11} /> {isDemo ? 'Dữ liệu demo · Mô phỏng' : 'Dữ liệu vận hành'}
            </span>
          </div>
          <h3 className={cn('mt-1.5 font-bold tracking-tight text-dx-fg', compact ? 'text-lg' : 'text-xl')}>
            {uiCopy("Bảng điều khiển Trợ giúp Ra Quyết định (DSS) & Chủ quyền Dữ liệu")}
          </h3>
          <p className="mt-0.5 max-w-3xl text-xs text-dx-muted">
            {isDemo
              ? 'Hồ sơ, ghi chú và nguồn lực mô phỏng để thử lọc và lập phương án.'
              : 'Tách bạch Chỉ số Kết quả (Lagging) và Chỉ số Dẫn dắt (Leading), lọc chéo thời gian thực thay cho slide tĩnh khi giao ban, và chốt kỳ định dạng kép CSV/PDF vào P.A.R.A.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <Button
            type="button"
            variant={briefingMode ? 'primary' : 'ghost'}
            onClick={() => setBriefingMode((v) => !v)}
          >
            <MonitorPlay size={14} /> {briefingMode ? (isDemo ? 'Đang Giao ban demo' : 'Đang Giao ban (Live)') : 'Chế độ Giao ban'}
          </Button>
          <Button type="button" variant="ghost" disabled={dssQuery.isFetching} onClick={() => void Promise.all([dssQuery.refetch(), sources.refetch(), queryClient.invalidateQueries({ queryKey: ['hpdi-dss'] })])}>
            <RefreshCw size={14} className={dssQuery.isFetching ? 'animate-spin' : ''} /> {" "}{uiCopy("Làm mới")}
          </Button>
          <Button type="button" variant="ghost" onClick={() => window.print()}>
            <Printer size={14} /> {" "}{uiCopy("In bảng điều hành")}
          </Button>
          {!isDemo && <Button type="button" variant="ghost" disabled={manifestBusy} onClick={() => void handleExportManifest321()}>
            <HardDriveDownload size={14} /> {" "}{uiCopy("Manifest 3-2-1")}
          </Button>}
        </div>
      </div>

      <DssHpdiSummary workspace={workspace} demo={isDemo} />

      {/* Period Close Legal Attestation Banner */}
      {!isDemo && lastAttestation ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-300 bg-emerald-50/80 px-4 py-2.5 text-xs text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100">
          <span className="flex items-center gap-2">
            <ShieldCheck size={15} className="shrink-0 text-emerald-600" />
            <span>
              {uiCopy("Đã niêm phong")}{" "} <strong>{lastAttestation.filename}</strong> ({lastAttestation.rowCount} {" "}{uiCopy("dòng) vào")}{' '}
              <code className="font-mono">{uiCopy("[R] 41. Structured_Data")}</code> {" "}{uiCopy("· SHA-256:")}{' '}
              <code className="font-mono">{lastAttestation.sha256.slice(0, 16)}…</code> {" "}{uiCopy("· Xác thực bởi")}{' '}
              <strong>{lastAttestation.attestedBy}</strong> · {lastAttestation.attestedAt} · {lastAttestation.pdfFilename}
              {lastAttestation.supersedesFileId && <span className="block break-all">{uiCopy("Đính chính cho")}{" "} {lastAttestation.supersedesFileId}</span>}
            </span>
          </span>
          <div className="flex gap-2">
            <Button type="button" variant="ghost" onClick={() => void navigator.clipboard.writeText(lastAttestation.fileId)
              .then(() => pushToast('Đã sao chép mã tệp CSV', 'ok'))
              .catch(err => pushToast(formatApiError(err, 'Không thể sao chép mã tệp'), 'bad'))}>
              {uiCopy("Sao chép mã CSV")}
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
          <span className="font-semibold text-dx-muted">{uiCopy("Nguồn:")}</span>
          <select
            aria-label={uiCopy("Nguồn dữ liệu DSS")}
            value={sources.isPending ? '' : selectedSource.value}
            disabled={sources.isPending}
            onChange={event => selectSource(event.target.value)}
            className={`${selectClassName} max-w-[240px] py-1 text-xs`}
          >
            {sources.isPending ? <option value="">Đang tải nguồn…</option> : sourceOptions.map(source =>
              <option key={source.value} value={source.value}>{source.label}</option>
            )}
          </select>
        </label>
        {data?.activeSource && <span aria-live="polite" className="text-dx-muted"><span>Đang xem </span>{data.activeSource.label}</span>}
        {sourceUnavailable && <span role="status" className="text-dx-muted">Nguồn đã lưu không còn trong danh sách. Đang xem Công việc và dự án.</span>}
        {sources.isError && <button className="text-dx-accent underline" type="button" onClick={() => void sources.refetch()}>
          Thử tải lại danh sách nguồn
        </button>}
        <label className="flex items-center gap-1.5">
          <span className="font-semibold text-dx-muted">{uiCopy("Phạm vi:")}</span>
          <select
            aria-label={uiCopy("Phạm vi ngày")}
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
            className={`${selectClassName} py-1 text-xs`}
          >
            <option value={-1}>{uiCopy("Tháng dương lịch (UTC)")}</option>
            <option value={7}>{uiCopy("7 ngày qua")}</option>
            <option value={30}>{uiCopy("30 ngày qua")}</option>
            <option value={90}>{uiCopy("90 ngày qua")}</option>
            <option value={0}>{uiCopy("Toàn bộ thời gian")}</option>
          </select>
        </label>
        {days === -1 && <input type="month" aria-label={uiCopy("Tháng chốt kỳ (UTC)")} value={period}
          onChange={(e) => { setPeriod(e.target.value); setCrossFilter(null); }} />}
        <label className="flex items-center gap-1.5">
          <span className="font-semibold text-dx-muted">{uiCopy("Trạng thái:")}</span>
          <select
            aria-label={uiCopy("Lọc trạng thái")}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className={`${selectClassName} py-1 text-xs`}
          >
            <option value="">{uiCopy("Tất cả trạng thái")}</option>
            {(data?.facets.statuses ?? ['todo', 'doing', 'done']).map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5">
          <span className="font-semibold text-dx-muted">{uiCopy("Ưu tiên:")}</span>
          <select
            aria-label={uiCopy("Lọc mức độ ưu tiên")}
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            className={`${selectClassName} py-1 text-xs`}
          >
            <option value="">{uiCopy("Tất cả mức độ")}</option>
            {(data?.facets.priorities ?? []).map((pr) => (
              <option key={pr} value={pr}>
                {pr}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5">
          <span className="font-semibold text-dx-muted">{uiCopy("Nhân sự:")}</span>
          <select
            aria-label={uiCopy("Lọc nhân sự phụ trách")}
            value={assigneeFilter}
            onChange={(e) => setAssigneeFilter(e.target.value)}
            className={`${selectClassName} py-1 text-xs`}
          >
            <option value="">{uiCopy("Tất cả nhân sự")}</option>
            {(data?.facets.assignees ?? []).map((asg) => (
              <option key={asg} value={asg}>
                {asg}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5">
          <span className="font-semibold text-dx-muted">{uiCopy("Ngưỡng SLA:")}</span>
          <select
            aria-label={uiCopy("Ngưỡng SLA giờ")}
            value={slaHours}
            onChange={(e) => setSlaHours(Number(e.target.value))}
            className={`${selectClassName} py-1 text-xs`}
          >
            <option value={24}>{uiCopy("24 giờ")}</option>
            <option value={48}>{uiCopy("48 giờ")}</option>
            <option value={72}>{uiCopy("72 giờ")}</option>
          </select>
        </label>
        <button
          type="button"
          aria-pressed={onlyOverdue}
          onClick={() => setOnlyOverdue((v) => !v)}
          className={cn(
            'ml-auto inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition',
            onlyOverdue
              ? 'border-rose-500 bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-200'
              : 'border-dx-line bg-dx-surface text-dx-muted hover:text-dx-fg',
          )}
        >
          {onlyOverdue ? <Check size={12} aria-hidden="true" /> : <AlertTriangle size={12} aria-hidden="true" />}
          {uiCopy("Quá hạn SLA")}{data ? ` (${data.leading.overdueCount})` : ''}
        </button>
      </div>

      {/* Active Cross-filter Chip */}
      {crossFilter ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-300 bg-blue-50/80 px-3.5 py-2 text-xs text-blue-900 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-200">
          <span>
            {uiCopy("Đang lọc theo")}{" "} <strong>{crossFilterLabels[crossFilter.dim]}</strong> ={' '}
            <code className="font-mono font-bold">{crossFilter.value}</code> {" "}{uiCopy("· Còn")}{" "} {visibleItems.length} {" "}{uiCopy("bản ghi khớp")}
          </span>
          <button
            type="button"
            onClick={() => setCrossFilter(null)}
            className="inline-flex items-center gap-1 font-semibold underline"
          >
            <FilterX size={12} /> {" "}{uiCopy("Xóa bộ lọc chéo")}
          </button>
        </div>
      ) : null}

      {!isDemo && data?.permissions?.canClosePeriod && days === -1 && data.activeSource && previewFingerprint && (
        <Card className="space-y-3 p-4 print:hidden">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h4 className="text-sm font-semibold">{uiCopy("Bản xem trước chốt kỳ")}</h4>
              <p className="mt-1 text-sm text-dx-muted">
                {data.activeSource.label} · {period} {" "}{uiCopy("(UTC) ·")}{" "} {visibleItems.length} {" "}{uiCopy("bản ghi theo bộ lọc")}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="ghost" aria-expanded={correctionOpen} disabled={closeBusy} onClick={() => {
                if (!correctionOpen) setSupersedesFileId(lastAttestation?.fileId || '');
                setCorrectionOpen(open => !open);
              }}>
                {correctionOpen ? 'Hủy đính chính' : 'Đính chính bản chốt'}
              </Button>
              <Button type="button" variant="primary" disabled={!canClose || correctionOpen} onClick={() => openClosePreview()}>
                <FileSpreadsheet size={14} /> {closeBusy ? 'Đang chốt kỳ…' : 'Chuẩn bị chốt kỳ'}
              </Button>
            </div>
          </div>
          {correctionOpen && (
            <form className="grid gap-3 border-t border-dx-line pt-3 text-sm" onSubmit={event => {
              event.preventDefault();
              openClosePreview(true);
            }}>
              <label className="grid gap-1">{uiCopy("Mã tệp CSV của bản cần đính chính")}
                <input required maxLength={72} pattern="dss-[a-f0-9]{64}-csv" value={supersedesFileId}
                  onChange={event => setSupersedesFileId(event.target.value)} className="rounded border border-dx-line bg-dx-surface p-2" />
              </label>
              <label className="grid gap-1">{uiCopy("Lý do đính chính")}
                <input required maxLength={300} value={correctionReason} onChange={event => setCorrectionReason(event.target.value)}
                  className="rounded border border-dx-line bg-dx-surface p-2" />
              </label>
              <Button type="submit" variant="primary" disabled={!canClose || !correctionReason.trim()}>{uiCopy("Xem trước bản đính chính")}</Button>
            </form>
          )}
        </Card>
      )}

      {data && (
        <div className="space-y-2">
          {!isDemo && data.activeSource?.id !== 'tasks' && <Button type="button" variant="ghost" onClick={() => selectSource('tasks')}>{uiCopy("Điều phối công việc dự án")}</Button>}
          <DssDecisionPanel key={queryParams} sourceLabel={data.activeSource?.label ?? 'Dataset'} demo={isDemo} demoInputs={data.demoInputs}
            resourceDatasets={data.availableDatasets} tasks={visibleItems.filter(item => item.status !== 'done').map(item => ({
              id: item.id, title: item.title, priority: decisionPriority(item.priority), overdue: item.slaBreached,
              assignee: item.assignee, skills: decisionSkills(item.requiredSkills), suggestion: data.suggestions?.[item.id],
            }))} />
          {!isDemo && data.activeSource?.id === 'tasks' && <TaskDecisionDesk />}
        </div>
      )}

      {!isDemo && closePreview && <Modal
        open
        title={closePreview.correcting ? uiCopy("Xác nhận đính chính bản chốt") : uiCopy("Xác nhận chốt kỳ DSS")}
        onClose={() => setClosePreview(null)}
        footer={<>
          <Button type="button" variant="ghost" onClick={() => setClosePreview(null)}>{uiCopy("Quay lại")}</Button>
          <Button type="button" variant="primary" disabled={!canClose || previewChanged} onClick={() => void handlePeriodClose()}>
            {closePreview.rowCount === 0 ? 'Xác nhận chốt 0 bản ghi' : 'Xác nhận và lưu CSV + PDF'}
          </Button>
        </>}
      >
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm [&>dt]:text-dx-muted [&>dd]:break-words">
          <dt>{uiCopy("Nguồn")}</dt><dd>{data?.activeSource?.label}</dd>
          <dt>{uiCopy("Kỳ (UTC)")}</dt><dd>{period}</dd>
          <dt>{uiCopy("Số bản ghi")}</dt><dd>{closePreview.rowCount}</dd>
          <dt>{uiCopy("Ngưỡng SLA")}</dt><dd>{slaHours} {" "}{uiCopy("giờ")}</dd>
          <dt>{uiCopy("Trạng thái")}</dt><dd>{statusFilter || uiCopy("Tất cả")}</dd>
          <dt>{uiCopy("Ưu tiên")}</dt><dd>{priorityFilter || uiCopy("Tất cả")}</dd>
          <dt>{uiCopy("Nhân sự")}</dt><dd>{assigneeFilter || uiCopy("Tất cả")}</dd>
          {onlyOverdue && <><dt>{uiCopy("Quá hạn SLA")}</dt><dd>{uiCopy("Chỉ hồ sơ quá hạn")}</dd></>}
          {crossFilter && <><dt>{crossFilterLabels[crossFilter.dim]}</dt><dd>{crossFilter.value}</dd></>}
          {closePreview.correcting && <><dt>{uiCopy("Lý do")}</dt><dd>{correctionReason.trim()}</dd></>}
        </dl>
        <p className="mt-4 text-sm text-dx-muted">{uiCopy("CSV và PDF sẽ được niêm phong và lưu vào Drive.")}</p>
        {closePreview.rowCount === 0 && <p className="mt-2 text-sm font-semibold">{uiCopy("Không có bản ghi khớp bộ lọc. Hãy xác nhận nếu bạn muốn lưu bản chốt 0 dòng.")}</p>}
        {previewChanged && <p role="alert" className="mt-2 text-sm font-semibold">{uiCopy("Dữ liệu xem trước đã thay đổi. Quay lại để kiểm tra trước khi chốt.")}</p>}
      </Modal>}

      {dssQuery.isLoading ? (
        <div className="grid gap-3 md:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-28 w-full rounded-2xl" />
          ))}
        </div>
      ) : dssQuery.isError ? (
        <EmptyState
          title={uiCopy("Không tải được dữ liệu DSS Chương 7")}
          message={formatApiError(dssQuery.error, 'Kiểm tra kết nối tới capabilities-service và thử lại.')}
          action={
            <Button type="button" variant="primary" onClick={() => void Promise.all([dssQuery.refetch(), sources.refetch(), queryClient.invalidateQueries({ queryKey: ['hpdi-dss'] })])}>
              {uiCopy("Thử lại")}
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
                  {uiCopy("1. Nhóm Chỉ số Kết quả (Lagging · Đã hoàn tất)")}
                </span>
                <DssIndicatorBadge role="lagging" />
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-dx-line bg-dx-subtle/30 p-3">
                  <p className="text-[11px] font-medium text-dx-muted">{uiCopy("Tổng tiếp nhận")}</p>
                  <p className="mt-1 font-mono text-2xl font-bold text-dx-fg">{data.lagging.totalReceived}</p>
                  <p className="mt-0.5 text-[11px] text-dx-muted">
                    {data.lagging.completedCount} {" "}{uiCopy("hoàn thành (")}{data.lagging.completionRatePct == null ? '—' : `${data.lagging.completionRatePct}%`})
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
                  <p className="text-[11px] font-medium text-dx-muted">{uiCopy("Thời gian xử lý TB")}</p>
                  <p className="mt-1 font-mono text-2xl font-bold">{data.lagging.avgCycleHours == null ? '—' : `${data.lagging.avgCycleHours}h`}</p>
                  <p className="mt-0.5 text-[11px]">
                    {lagAlert ? `⚠ Vượt ngưỡng ${slaHours}h` : data.lagging.slaMetPct == null ? 'Chưa có dữ liệu SLA' : `Đạt SLA ${data.lagging.slaMetPct}%`}
                  </p>
                </div>
                <div className="rounded-xl border border-dx-line bg-dx-subtle/30 p-3">
                  <p className="text-[11px] font-medium text-dx-muted">{uiCopy("Hệ số Niềm tin (Trust)")}</p>
                  <p className="mt-1 font-mono text-2xl font-bold text-emerald-600 dark:text-emerald-400">
                    {data.lagging.trustScorePct == null ? '—' : `${data.lagging.trustScorePct}%`}
                  </p>
                  <p className="mt-0.5 text-[11px] text-dx-muted">
                    {data.sovereignty.qualityRunsPassed}/{data.sovereignty.qualityRunsTotal} {" "}{uiCopy("Quality Gates")}
                  </p>
                </div>
              </div>
            </Card>

            {/* Leading Indicators */}
            <Card className="space-y-3 p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-cyan-700 dark:text-cyan-300">
                  {uiCopy("2. Nhóm Chỉ số Dẫn dắt (Leading · Cảnh báo sớm)")}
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
                  <p className="text-[11px] font-medium text-dx-muted">{uiCopy("Tỷ lệ tồn đọng")}</p>
                  <p className="mt-1 font-mono text-2xl font-bold">{data.leading.backlogRatePct == null ? '—' : `${data.leading.backlogRatePct}%`}</p>
                  <p className="mt-0.5 text-[11px]">{data.leading.backlogCount} {" "}{uiCopy("ca chưa đóng")}</p>
                </div>
                <div
                  className={cn(
                    'rounded-xl border p-3',
                    overdueAlert
                      ? 'border-rose-500 bg-rose-50/90 text-rose-950 ring-1 ring-rose-300 dark:border-rose-700 dark:bg-rose-950/50 dark:text-rose-100'
                      : 'border-emerald-300 bg-emerald-50/50 dark:border-emerald-900 dark:bg-emerald-950/30',
                  )}
                >
                  <p className="text-[11px] font-medium">{isDemo ? 'Quá hạn SLA (demo)' : 'Quá hạn SLA thực tế'}</p>
                  <p className="mt-1 font-mono text-2xl font-bold">{data.leading.overdueCount}</p>
                  <p className="mt-0.5 text-[11px]">
                    {uiCopy("Độ trễ mở TB:")}{" "} {data.leading.avgOpenLagHours == null ? '—' : `${data.leading.avgOpenLagHours}h`}
                  </p>
                </div>
                <div className="rounded-xl border border-dx-line bg-dx-subtle/30 p-3">
                  <p className="text-[11px] font-medium text-dx-muted">{uiCopy("Dự báo & HITL")}</p>
                  <p className="mt-1 inline-flex items-center gap-1 font-mono text-2xl font-bold text-indigo-600 dark:text-indigo-300">
                    <TrendingUp size={18} /> {data.maturity.nextPeriodForecast ?? '—'}
                  </p>
                  <p className="mt-0.5 text-[11px] text-dx-muted">
                    {data.leading.pendingApprovals} {" "}{uiCopy("chờ duyệt ·")}{" "} {data.maturity.trendDeltaPct == null ? '—' : `${data.maturity.trendDeltaPct >= 0 ? '+' : ''}${data.maturity.trendDeltaPct}%`} {" "}{uiCopy("xu hướng")}
                  </p>
                </div>
              </div>
            </Card>
          </div>

          {/* Zone 2: Analytical Charts (Cross-filtering enabled) + Data Sovereignty Card */}
          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="space-y-3 p-4">
              <h4 className="text-sm font-semibold text-dx-fg">{uiCopy("Tiếp nhận và hoàn tất theo ngày UTC")}</h4>
              <p className="text-xs text-dx-muted">{uiCopy("Số hoàn tất tính theo ngày đóng trong tập hồ sơ đang lọc.")}</p>
              <DssDailyTrend rows={data.timeSeries} />
              <label className="flex flex-wrap items-center gap-2 text-xs text-dx-muted">
                {uiCopy("Lọc theo ngày tiếp nhận (UTC)")}
                <input type="date" className={selectClassName}
                  min={days === -1 && period ? `${period}-01` : undefined}
                  max={days === -1 && period
                    ? `${period}-${new Date(Date.UTC(Number(period.slice(0, 4)), Number(period.slice(5)), 0)).getUTCDate()}` : undefined}
                  value={crossFilter?.dim === 'date' ? crossFilter.value : ''}
                  onChange={event => setCrossFilter(event.target.value ? { dim: 'date', value: event.target.value } : null)} />
              </label>
            </Card>

            {/* Donut Priority / Category */}
            <Card className="p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-dx-muted">
                    {uiCopy("Phân tích Chẩn đoán (Cross-Filter)")}
                  </p>
                  <h4 className="text-sm font-semibold text-dx-fg">
                    {uiCopy("Tỷ trọng theo")}{" "} {breakdownDim === 'priority' ? 'Mức độ ưu tiên' : 'Nhóm nghiệp vụ'}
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
                    {uiCopy("Ưu tiên")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setBreakdownDim('category')}
                    className={cn(
                      'rounded-md px-2 py-0.5 transition',
                      breakdownDim === 'category' ? 'bg-indigo-600 text-white' : 'text-dx-muted',
                    )}
                  >
                    {uiCopy("Loại hình")}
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
                    {uiCopy("Quản trị Nguồn lực (7.6.1)")}
                  </p>
                  <h4 className="text-sm font-semibold text-dx-fg">
                    {uiCopy("Mật độ công việc theo Nhân sự phụ trách")}
                  </h4>
                </div>
                <span className="text-[11px] text-dx-muted">{uiCopy("Nhấp thanh ngang để lọc chéo")}</span>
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
                    {uiCopy("Mỏ vàng kép & Chủ quyền Tài sản số (7.1.1 · 7.3)")}
                  </p>
                  <Database size={15} className="text-teal-600" />
                </div>
                <h4 className="mt-0.5 text-sm font-semibold text-dx-fg">
                  {uiCopy("Sức khỏe Không gian [D] & Kỷ luật Định dạng Mở")}
                </h4>
                <div className="mt-3">
                  <div className="flex justify-between text-xs font-medium">
                    <span>{uiCopy("Có cấu trúc (Datasets / CSV / Snapshots):")}{" "} {data.sovereignty.structuredCount}</span>
                    <span>{uiCopy("Phi cấu trúc (Wiki / RAG / Media):")}{" "} {data.sovereignty.unstructuredCount}</span>
                  </div>
                  <div className="mt-1.5 flex h-3 overflow-hidden rounded-full bg-dx-subtle">
                    <div className="bg-blue-600" style={{ width: `${structuredPct}%` }} />
                    <div className="bg-teal-500" style={{ width: `${totalAssets ? 100 - structuredPct : 0}%` }} />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 text-xs">
                <div className="rounded-xl border border-dx-line bg-dx-subtle/30 p-2.5">
                  <p className="text-[11px] text-dx-muted">{uiCopy("Định dạng mở [R]")}</p>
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
                  <p className="text-[11px] text-dx-muted">{uiCopy("Niêm phong WORM")}</p>
                  <p className="mt-0.5 font-mono text-lg font-bold text-indigo-600 dark:text-indigo-300">
                    {data.sovereignty.wormLockedCount}
                  </p>
                </div>
                <div className="rounded-xl border border-dx-line bg-dx-subtle/30 p-2.5">
                  <p className="text-[11px] text-dx-muted">{uiCopy("Legal Snapshots")}</p>
                  <p className="mt-0.5 font-mono text-lg font-bold text-dx-fg">
                    {data.sovereignty.legalSnapshotsCount}
                  </p>
                </div>
              </div>

              {!isDemo && <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-dx-line px-3 py-2 text-[11px] text-dx-muted">
                <span>
                  {uiCopy("Chuẩn sao lưu 3-2-1: Cloud + P.A.R.A Archive + NAS Pull một chiều.")}
                </span>
                <button
                  type="button"
                  disabled={manifestBusy}
                  onClick={() => void handleExportManifest321()}
                  className="inline-flex items-center gap-1 font-semibold text-indigo-600 hover:underline dark:text-indigo-300"
                >
                  <Download size={12} /> {" "}{uiCopy("Tải Manifest")}
                </button>
              </div>}
            </Card>
          </div>

          {/* Zone 3: Detailed SLA Drill-down Table (7.2.2 & 7.6.1 Bước 4) */}
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dx-line px-4 py-3">
              <div>
                <h4 className="text-sm font-semibold text-dx-fg">
                  {uiCopy("Bảng Đối soát Chi tiết & Theo dõi Độ trễ Vận hành (7.6.1)")}
                </h4>
                <p className="text-[11px] text-dx-muted">
                  {uiCopy("Ưu tiên các hồ sơ quá hạn hoặc có độ trễ cao.")}
                </p>
              </div>
              <span className="inline-flex items-center gap-1 rounded-lg bg-dx-subtle px-2.5 py-1 font-mono text-[11px] text-dx-muted">
                <CheckCircle2 size={12} className="text-emerald-600" /> {" "}{uiCopy("Cập nhật:")}{" "} {new Date(data.generatedAt).toLocaleTimeString('vi-VN')}
              </span>
            </div>
            {visibleItems.length === 0 ? (
              <div className="p-6 text-center text-sm text-dx-muted">
                {uiCopy("Không có bản ghi vận hành nào khớp điều kiện lọc hiện tại.")}
              </div>
            ) : (
              <>
                <ul aria-label={uiCopy("Hồ sơ đối soát")} className="divide-y divide-dx-line md:hidden">
                  {pageItems.map(row => <li key={row.id}>
                    <details className="px-4 py-3">
                      <summary className="cursor-pointer text-sm font-semibold text-dx-fg [overflow-wrap:anywhere]">
                        {row.title}
                        {row.slaBreached && <span className="ml-2 text-xs text-red-700 dark:text-red-300">{uiCopy("Quá hạn SLA")}</span>}
                      </summary>
                      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs [&>dt]:text-dx-muted [&>dd]:[overflow-wrap:anywhere]">
                        <dt>{uiCopy("Mã hồ sơ")}</dt><dd>{row.id}</dd>
                        <dt>{uiCopy("Nhân sự")}</dt><dd>{row.assignee}</dd>
                        <dt>{uiCopy("Ưu tiên")}</dt><dd>{row.priority} · {row.category}</dd>
                        <dt>{uiCopy("Trạng thái")}</dt><dd>{row.status}</dd>
                        {row.closedAt && <><dt>{uiCopy("Ngày đóng (UTC)")}</dt><dd>{row.closedAt.slice(0, 10)}</dd></>}
                        <dt>{uiCopy("Độ trễ")}</dt><dd>{row.currentLagHours == null ? '—' : `${row.currentLagHours} giờ`}</dd>
                        {row.handlingNote && <><dt>{uiCopy("Hướng xử lý")}</dt><dd>{row.handlingNote}</dd></>}
                      </dl>
                    </details>
                  </li>)}
                </ul>
                <div className="hidden md:block">
                  <TableShell>
                    <Thead>
                      <Th>{uiCopy("ID & Sự vụ / Hướng xử lý")}</Th>
                      <Th>{uiCopy("Nhân sự phụ trách")}</Th>
                      <Th>{uiCopy("Ưu tiên / Phân loại")}</Th>
                      <Th>{uiCopy("Trạng thái")}</Th>
                      <Th>{uiCopy("Độ trễ hiện tại")}</Th>
                    </Thead>
                    <tbody>
                      {pageItems.map((row) => (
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
                            {row.status === 'done' && <div className="text-xs">{uiCopy("Ngày đóng:")}{" "} {row.closedAt?.slice(0, 10) ?? '—'}</div>}
                          </Td>
                          <Td>
                            {row.slaBreached ? (
                              <Pill tone="bad">
                                <AlertTriangle size={11} className="mr-1 inline" /> {row.currentLagHours == null ? '—' : `${row.currentLagHours}h`} {" "}{uiCopy("(Quá hạn)")}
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
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-dx-line px-4 py-3 text-sm">
                  <span role="status">{uiCopy("Hiển thị")}{" "} {firstRow + 1}–{firstRow + pageItems.length} / {visibleItems.length} {" "}{uiCopy("bản ghi")}</span>
                  {pageCount > 1 && <nav aria-label={uiCopy("Phân trang bảng đối soát")} className="flex flex-wrap items-center gap-2">
                    <Button type="button" disabled={page === 0}
                      onClick={() => setDetailPage({ query: queryParams, page: page - 1 })}>{uiCopy("Trang trước")}</Button>
                    <span>{uiCopy("Trang")}{" "} {page + 1}/{pageCount}</span>
                    <Button type="button" disabled={page + 1 >= pageCount}
                      onClick={() => setDetailPage({ query: queryParams, page: page + 1 })}>{uiCopy("Trang sau")}</Button>
                  </nav>}
                </div>
              </>
            )}
          </Card>
        </>
      )}
    </section>
  );
}
