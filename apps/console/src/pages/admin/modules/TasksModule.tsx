// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useWorkspaceText } from "../../../lib/workspace-copy";
import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, CheckCircle2, Circle, Loader2, Search, Eye, ArrowRight, UserCheck, Sparkles, CalendarDays, Users } from 'lucide-react';
import { api } from '../../../lib/api';
import { formatApiError } from '../../../lib/httpClient';
import { useAdminT } from '../../../lib/i18n-context';
import { Button, EmptyState, Skeleton, inputClassName, selectClassName } from '../../../components/ui';
import { Modal } from '../../../components/Modal';
import { CommonDashboard } from '../../../components/workspaces/CommonDashboard';
import { ScheduleTimeline } from '../../../components/ScheduleTimeline';
import {
  DecisionPreReviewCard,
  TicketStagePill,
  TicketWorkflowStepper,
} from '../../../components/workspaces/TicketWorkflowTracker';
import {
  assigneeLabel,
  buildOperatorOptions,
  groupTasksByAssignee,
  roleLabel,
  summarizeAssignees,
  type CityUserRecord,
  type DirectoryPerson,
} from '../../../lib/operatorDirectory';

interface TaskHistoryEntry {
  at: string;
  by: string;
  action: 'create' | 'status' | 'assignee' | 'update';
  from?: string;
  to?: string;
  note?: string;
}

interface Task {
  id: string;
  projectId: string;
  title: string;
  status: 'todo' | 'doing' | 'done';
  assignee?: string;
  incidentId?: string;
  source?: { app: string; datasetId: string; recordId: string };
  assetId?: string;
  assetName?: string;
  location?: string;
  latitude?: number;
  longitude?: number;
  createdBy?: string;
  startDate?: string;
  endDate?: string;
  estimateHours?: number;
  createdAt?: string;
  updatedAt?: string;
  history?: TaskHistoryEntry[];
}

interface SuggestResponse {
  suggestions: Array<{
    assignee: string;
    label: string;
    score: number;
    active: number;
    todo: number;
    doing: number;
    hours: number;
    overdue: number;
    reason: string;
  }>;
  totalCandidates: number;
  model: string;
  note: string;
}

const STAGES = [
  { id: 'todo', label: 'To do', icon: Circle },
  { id: 'doing', label: 'In progress', icon: Loader2 },
  { id: 'done', label: 'Done', icon: CheckCircle2 },
] as const;

function formatDate(value?: string): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' });
}

function taskContext(task: Task): string {
  const parts = [
    task.incidentId ? `Incident ${task.incidentId}` : '',
    task.source ? `${task.source.app} · ${task.source.datasetId}/${task.source.recordId}` : '',
    task.assetName || task.assetId ? `Tài sản: ${task.assetName || task.assetId}` : '',
    task.location || '',
  ].filter(Boolean);
  return parts.join(' · ');
}

function historyLabel(entry: TaskHistoryEntry): string {
  if (entry.action === 'create') return `Tạo task${entry.note ? ` · ${entry.note}` : ''}`;
  if (entry.action === 'assignee') return `Đổi assignee: ${entry.from || 'Unassigned'} → ${entry.to || 'Unassigned'}`;
  if (entry.action === 'status') return `Đổi trạng thái: ${entry.from} → ${entry.to}${entry.note ? ` · ${entry.note}` : ''}`;
  return `Cập nhật${entry.to ? `: ${entry.to}` : ''}`;
}

export function TasksModule() {
  const uiCopy = useWorkspaceText();
  const client = useQueryClient();
  const t = useAdminT();
  const [search, setSearch] = useState('');
  const [title, setTitle] = useState('');
  const [project, setProject] = useState('');
  const [assignee, setAssignee] = useState('');
  const [incidentId, setIncidentId] = useState('');
  const [sourceApp, setSourceApp] = useState('');
  const [assetId, setAssetId] = useState('');
  const [assetSearch, setAssetSearch] = useState('');
  const [location, setLocation] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [estimateHours, setEstimateHours] = useState('');
  const [scheduleStart, setScheduleStart] = useState('');
  const [scheduleEnd, setScheduleEnd] = useState('');
  const [scheduleEstimate, setScheduleEstimate] = useState('');
  const [mineOnly, setMineOnly] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'all' | 'todo' | 'doing' | 'done'>('all');
  const [memberFilter, setMemberFilter] = useState('all');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [offset, setOffset] = useState(0);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [memberView, setMemberView] = useState(false);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [suggestResult, setSuggestResult] = useState<SuggestResponse | null>(null);
  const [suggestBusy, setSuggestBusy] = useState(false);

  const tasks = useQuery({
    queryKey: ['shared-tasks', offset, mineOnly, statusFilter, memberFilter, search],
    queryFn: () => {
      const params = new URLSearchParams({
        limit: '200',
        offset: String(offset),
      });
      if (search.trim()) params.set('search', search.trim());
      if (mineOnly) params.set('mine', '1');
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (memberFilter !== 'all') params.set('assignee', memberFilter);
      return api.get<{ items: Task[]; total: number }>(
        `/v1/capabilities/project-tasks?${params.toString()}`,
      );
    },
    retry: false,
  });
  const overview = useQuery({
    queryKey: ['shared-tasks', 'overview'],
    queryFn: () => api.get<{ items: Task[] }>('/v1/capabilities/project-tasks/overview'),
    retry: false,
  });
  const projects = useQuery({
    queryKey: ['projects'],
    queryFn: () =>
      api.get<{ items: Array<{ id: string; name: string }> }>('/v1/capabilities/projects'),
    retry: false,
  });
  const sourceApps = useQuery({
    queryKey: ['workspace-apps'],
    queryFn: () =>
      api.get<{ items?: Array<{ slug: string; name: string; taskSource?: { datasetId: string } }> }>('/v1/capabilities/workspace-apps'),
    retry: false,
  });
  const taskSources = (sourceApps.data?.items ?? []).filter(app => app.taskSource);
  const people = useQuery({
    queryKey: ['people-options'],
    queryFn: () => api.get<{ items: DirectoryPerson[] }>('/v1/capabilities/people'),
    retry: false,
  });
  // Organization member directory & datasets (domain-agnostic Tier-2 capability APIs).
  const orgMembers = useQuery({
    queryKey: ['tasks-org-directory'],
    queryFn: () =>
      api.get<{ members?: Array<{ subject: string; email?: string; displayName?: string; roles?: string[] }> }>(
        '/v1/capabilities/chat/directory',
      ),
    retry: false,
    staleTime: 60_000,
  });
  // Asset picker: read the full tenant asset dataset in bounded pages so the
  // 1,600+ production catalog is searchable instead of silently capped at 200.
  const taskAssets = useQuery({
    queryKey: ['tasks-city-assets'],
    queryFn: async () => {
      const items: Array<{ id: string; data: Record<string, unknown> }> = [];
      let offset = 0;
      let total = Number.POSITIVE_INFINITY;
      while (offset < total && offset < 10_000) {
        const page = await api.get<{
          items: Array<{ id: string; data?: Record<string, unknown> }>;
          total: number;
        }>(`/v1/capabilities/datasets/city-assets/records?limit=500&offset=${offset}&orderBy=id:asc`);
        const rows = page.items ?? [];
        items.push(...rows.map((row) => ({ id: row.id, data: row.data ?? {} })));
        total = Number.isFinite(page.total) ? page.total : items.length;
        if (rows.length === 0) break;
        offset += rows.length;
      }
      return items;
    },
    retry: false,
    staleTime: 60_000,
  });
  const cityOperators = useMemo(
    () => ({
      data: {
        items: (orgMembers.data?.members ?? []).map((m) => ({
          id: m.subject,
          data: { id: m.subject, name: m.displayName || m.email || m.subject, email: m.email, role: m.roles?.[0] },
        })) as CityUserRecord[],
      },
    }),
    [orgMembers.data],
  );
  const assetOptions = useMemo(() => {
    const needle = assetSearch.trim().toLowerCase();
    return (taskAssets.data ?? [])
      .filter((asset) => {
        if (!needle) return true;
        return `${String(asset.data.name ?? '')} ${String(asset.data.asset_code ?? '')} ${asset.id}`
          .toLowerCase()
          .includes(needle);
      })
      .slice(0, 100);
  }, [taskAssets.data, assetSearch]);
  const selectedAsset = useMemo(
    () => (taskAssets.data ?? []).find((asset) => asset.id === assetId),
    [taskAssets.data, assetId],
  );

  const selectedTask = useQuery({
    queryKey: ['shared-task', selectedTaskId],
    enabled: Boolean(selectedTaskId),
    queryFn: () =>
      api.get<{ task: Task }>(`/v1/capabilities/project-tasks/${encodeURIComponent(selectedTaskId!)}`),
    retry: false,
  });

  const mutate = async (run: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await run();
      await client.invalidateQueries({ queryKey: ['shared-tasks'] });
      if (selectedTaskId) await client.invalidateQueries({ queryKey: ['shared-task', selectedTaskId] });
    } catch (failure) {
      setError(formatApiError(failure, t('Không thể cập nhật công việc.', 'Task action failed.')));
    } finally {
      setBusy(false);
    }
  };

  const rows = tasks.data?.items ?? [];

  const projectName = (projectId: string) =>
    projects.data?.items.find((p) => p.id === projectId)?.name ?? 'Project';

  const operatorOptions = useMemo(
    () => buildOperatorOptions(people.data?.items ?? [], cityOperators.data?.items ?? []),
    [people.data, cityOperators.data],
  );

  const memberStats = useMemo(
    () => summarizeAssignees(overview.data?.items ?? [], operatorOptions),
    [overview.data, operatorOptions],
  );
  const roleOf = (assignee?: string) =>
    memberStats.find((entry) => entry.aliases.some((alias) => alias === assignee))?.role || 'legacy';

  const scheduleGroups = useMemo(() => {
    const scheduled = (overview.data?.items ?? []).filter((task) => task.startDate || task.endDate);
    const groups = groupTasksByAssignee(scheduled, operatorOptions);
    return memberFilter === 'all' ? groups : groups.filter((group) =>
      group.value === memberFilter || group.value === `legacy:${memberFilter}` ||
      (group.value === 'unassigned' && memberFilter === 'Unassigned'));
  }, [overview.data, operatorOptions, memberFilter]);

  const updateTaskStatus = async (task: Task, status: Task['status']) => {
    await mutate(async () => {
      await api.patch(
        `/v1/capabilities/project-tasks/${encodeURIComponent(task.id)}`,
        { status },
      );
    });
  };

  const updateTaskAssignee = async (taskId: string, nextAssignee: string) => {
    await mutate(async () => {
      await api.patch(
        `/v1/capabilities/project-tasks/${encodeURIComponent(taskId)}`,
        { assignee: nextAssignee || null },
      );
    });
  };

  const updateTaskSchedule = async (taskId: string) => {
    await mutate(async () => {
      await api.patch(
        `/v1/capabilities/project-tasks/${encodeURIComponent(taskId)}`,
        {
          startDate: scheduleStart || undefined,
          endDate: scheduleEnd || undefined,
          estimateHours: scheduleEstimate === '' ? undefined : Number(scheduleEstimate),
        },
      );
    });
  };

  const runSuggest = async () => {
    setSuggestBusy(true);
    setSuggestResult(null);
    try {
      const result = await api.post<SuggestResponse>('/v1/capabilities/tasks/suggest-operator', {
        title: title || undefined,
        projectId: project || undefined,
        candidates: operatorOptions.map((option) => option.value).filter(Boolean),
      });
      setSuggestResult(result);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setSuggestBusy(false);
    }
  };

  const detail: Task | null = (selectedTask.data?.task ?? null) as Task | null;

  useEffect(() => {
    setScheduleStart(detail?.startDate?.slice(0, 10) || '');
    setScheduleEnd(detail?.endDate?.slice(0, 10) || '');
    setScheduleEstimate(detail?.estimateHours === undefined ? '' : String(detail.estimateHours));
  }, [detail?.id, detail?.startDate, detail?.endDate, detail?.estimateHours]);

  return (
    <section className="space-y-5">
      <CommonDashboard />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-indigo-500">
            {uiCopy("Common workspace")}
          </p>
          <h2 className="mt-1 text-2xl font-semibold text-dx-fg">{uiCopy("Task board")}</h2>
          <p className="mt-1 text-sm text-dx-muted">
            {uiCopy("Manager/admin quản lý từng thành viên: ai đang làm gì, lịch operator, AI gợi ý assignee. Trạng thái luôn kèm assignee, đổi assignee ghi lịch sử.")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={mineOnly}
            onClick={() => {
              setMineOnly((value) => !value);
              setOffset(0);
            }}
            className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-sm font-medium transition ${
              mineOnly
                ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300'
                : 'border-dx-line bg-dx-surface text-dx-muted hover:text-dx-fg'
            }`}
          >
            <UserCheck size={15} />
            {uiCopy("My tasks")}
          </button>
          <button
            type="button"
            aria-pressed={memberView}
            onClick={() => setMemberView((value) => !value)}
            className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-sm font-medium transition ${
              memberView
                ? 'border-teal-500 bg-teal-50 text-teal-700 dark:bg-teal-950 dark:text-teal-300'
                : 'border-dx-line bg-dx-surface text-dx-muted hover:text-dx-fg'
            }`}
          >
            <Users size={15} />
            {uiCopy("Theo thành viên")}
          </button>
          <select
            aria-label={uiCopy("Filter by status")}
            className="rounded-xl border border-dx-line bg-dx-surface px-3 py-2 text-sm"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as typeof statusFilter);
              setOffset(0);
            }}
          >
            <option value="all">{uiCopy("All statuses")}</option>
            <option value="todo">{uiCopy("To do")}</option>
            <option value="doing">{uiCopy("In progress")}</option>
            <option value="done">{uiCopy("Done")}</option>
          </select>
          <select
            aria-label={uiCopy("Filter by member")}
            className="rounded-xl border border-dx-line bg-dx-surface px-3 py-2 text-sm"
            value={memberFilter}
            onChange={(e) => {
              setMemberFilter(e.target.value);
              setOffset(0);
            }}
          >
            <option value="all">{uiCopy("All members")}</option>
            <option value="Unassigned">{uiCopy("Unassigned")}</option>
            {memberStats.map((entry) => (
              <option key={entry.value} value={entry.value}>
                {entry.label} · {roleLabel(entry.role)} ({entry.todo + entry.doing} {" "}{uiCopy("active)")}
              </option>
            ))}
          </select>
          <label className="flex items-center gap-2 rounded-xl border border-dx-line bg-dx-surface px-3 py-2">
            <Search size={16} />
            <input
              aria-label={uiCopy("Search tasks")}
              className="bg-transparent text-sm outline-none"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setOffset(0); }}
              placeholder={uiCopy("Search this page…")}
            />
          </label>
        </div>
      </div>
      <form
        className="flex flex-wrap gap-2 rounded-2xl border border-dx-line bg-dx-surface p-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!project || !title.trim() || busy) return;
          void mutate(async () => {
            await api.post(`/v1/capabilities/projects/${encodeURIComponent(project)}/tasks`, {
              title,
              assignee: assignee || undefined,
              ...(sourceApp
                ? { source: { app: sourceApp, recordId: incidentId.trim() } }
                : { incident_id: incidentId || undefined }),
              asset_id: assetId || undefined,
              asset_name: assetId
                ? String(selectedAsset?.data.name || selectedAsset?.data.asset_code || assetId)
                : undefined,
              location: location || undefined,
              startDate: startDate || undefined,
              endDate: endDate || undefined,
              estimateHours: estimateHours === '' ? undefined : Number(estimateHours),
            });
            setTitle('');
            setIncidentId('');
            setSourceApp('');
            setAssetId('');
            setLocation('');
            setStartDate('');
            setEndDate('');
            setEstimateHours('');
          });
        }}
      >
        <label className="flex min-w-48 flex-1 flex-col gap-1 text-xs font-medium text-dx-muted">
          <span>{t('Tên công việc', 'Task title')}</span>
          <input
            aria-label={uiCopy("Task title")}
            className={inputClassName}
            placeholder={uiCopy("What needs to get done?")}
            required
            maxLength={240}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-dx-muted">
          <span>{t('Dự án', 'Project')}</span>
          <select
            aria-label={uiCopy("Project")}
            className={`${inputClassName} !w-auto`}
            required
            value={project}
            onChange={(e) => setProject(e.target.value)}
          >
            <option value="">{uiCopy("Choose project")}</option>
            {projects.data?.items.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        {taskSources.length > 0 && (
          <label className="flex flex-col gap-1 text-xs font-medium text-dx-muted">
            <span>{t('Ứng dụng nguồn', 'Source application')}</span>
            <select className={selectClassName} value={sourceApp} onChange={(e) => {
              setSourceApp(e.target.value);
              setIncidentId('');
            }}>
              <option value="">{t('Sự cố mặc định', 'Default incident source')}</option>
              {taskSources.map(app => (
                <option key={app.slug} value={app.slug}>{app.name}</option>
              ))}
            </select>
          </label>
        )}
        <label className="flex flex-col gap-1 text-xs font-medium text-dx-muted">
          <span>{t('Mã hồ sơ nguồn', 'Source record ID')}</span>
          <input
            aria-label={uiCopy("Tham chiếu liên quan")}
            className={`${inputClassName} !w-48`}
            placeholder={sourceApp ? uiCopy("Mã hồ sơ") : uiCopy("Mã tham chiếu (tuỳ chọn)")}
            required={Boolean(sourceApp)}
            maxLength={128}
            value={incidentId}
            onChange={(e) => setIncidentId(e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-dx-muted">
          <span>{t('Bộ dữ liệu / Tài sản', 'Dataset / Target')}</span>
          <input
            aria-label={uiCopy("Search assets")}
            className={`${inputClassName} !w-52`}
            placeholder={t('Tìm tài sản theo tên/mã…', 'Search asset by name/code…')}
            value={assetSearch}
            onChange={(e) => setAssetSearch(e.target.value)}
          />
          <select
            aria-label={uiCopy("Tài sản")}
            className={`${inputClassName} !w-52`}
            value={assetId}
            onChange={(e) => setAssetId(e.target.value)}
          >
            <option value="">{uiCopy("Không gắn bộ dữ liệu")}</option>
            {assetOptions.map((asset) => (
              <option key={asset.id} value={asset.id}>
                {String(asset.data.asset_code ? `${asset.data.asset_code} · ` : '')}
                {String(asset.data.name || asset.id)}
              </option>
            ))}
          </select>
          {taskAssets.data && taskAssets.data.length > assetOptions.length ? (
            <span className="text-[11px] text-dx-muted">
              {t(
                `Hiển thị ${assetOptions.length}/${taskAssets.data.length} — nhập từ khóa để lọc`,
                `Showing ${assetOptions.length}/${taskAssets.data.length} — refine search`,
              )}
            </span>
          ) : null}
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-dx-muted">
          <span>{t('Vị trí', 'Location')}</span>
          <input
            aria-label={uiCopy("Location")}
            className={`${inputClassName} !w-52`}
            placeholder={uiCopy("Địa chỉ / location (tự động từ incident)")}
            maxLength={500}
            value={location}
            onChange={(e) => setLocation(e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-dx-muted">
          <span>{t('Ngày bắt đầu', 'Start date')}</span>
          <input
            aria-label={uiCopy("Start date")}
            type="date"
            className={`${inputClassName} !w-40`}
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-dx-muted">
          <span>{t('Hạn hoàn thành', 'Due date')}</span>
          <input
            aria-label={uiCopy("Due date")}
            type="date"
            className={`${inputClassName} !w-40`}
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-dx-muted">
          <span>{t('Ước tính (giờ)', 'Est. hours')}</span>
          <input
            aria-label={uiCopy("Estimate hours")}
            type="number"
            min={0}
            max={1000}
            className={`${inputClassName} !w-24`}
            placeholder={uiCopy("Hours")}
            value={estimateHours}
            onChange={(e) => setEstimateHours(e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-dx-muted">
          <span>{t('Người phụ trách', 'Assignee')}</span>
          <select
            aria-label={uiCopy("Assignee")}
            className={`${inputClassName} !w-48`}
            value={assignee}
            onChange={(e) => setAssignee(e.target.value)}
          >
            <option value="">{uiCopy("Unassigned")}</option>
            {operatorOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label} · {roleLabel(option.role)}
              </option>
            ))}
          </select>
        </label>
        <Button type="submit" variant="primary" disabled={busy || !project}>
          <Plus size={15} aria-hidden="true" /> {" "}{uiCopy("Add task")}
        </Button>
        <Button type="button" variant="ghost" disabled={suggestBusy} onClick={() => { setSuggestOpen(true); void runSuggest(); }}>
          <Sparkles size={15} /> {" "}{uiCopy("AI gợi ý")}
        </Button>
      </form>
      {memberView ? (
        <div className="rounded-2xl border border-dx-line bg-dx-surface p-4">
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            <Users size={15} /> {" "}{uiCopy("Quản lý theo thành viên (manager/admin)")}
          </h3>
          <p className="mt-1 text-xs text-dx-muted">{uiCopy("Ai đang làm gì, tải active, giờ ước tính và quá hạn.")}</p>
          <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {memberStats.map((entry) => (
              <div key={entry.value} className="rounded-xl border border-dx-line bg-dx-subtle/40 p-3">
                <div className="flex items-center gap-2">
                  <p className="truncate text-sm font-semibold">{entry.label}</p>
                  <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-teal-700 dark:bg-teal-950 dark:text-teal-300">
                    {roleLabel(entry.role)}
                  </span>
                </div>
                <p className="mt-1 font-mono text-xs text-dx-muted">
                  {entry.total} {" "}{uiCopy("tasks ·")}{" "} {entry.todo} {" "}{uiCopy("todo ·")}{" "} {entry.doing} {" "}{uiCopy("doing ·")}{" "} {entry.done} {" "}{uiCopy("done · ~")}{entry.hours}h{entry.overdue ? ` · ${entry.overdue} quá hạn` : ''}
                </p>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-dx-line/60">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-amber-500 via-sky-500 to-emerald-500"
                    style={{ width: `${entry.total ? Math.round((entry.done / entry.total) * 100) : 0}%` }}
                  />
                </div>
                <div className="mt-2 flex flex-wrap gap-1">
                  {entry.tasks.slice(0, 4).map((task) => (
                    <button
                      key={task.id}
                      type="button"
                      onClick={() => setSelectedTaskId(task.id)}
                      className="rounded-md border border-dx-line px-1.5 py-0.5 text-[11px] hover:bg-dx-subtle"
                    >
                      {task.title} · {task.status}
                    </button>
                  ))}
                </div>
                <Button variant="ghost" onClick={() => { setMemberFilter(entry.value); setMemberView(false); setOffset(0); }}>
                  {uiCopy("Lọc tasks")}{" "} <ArrowRight size={12} />
                </Button>
              </div>
            ))}
          </div>
          {memberStats.length === 0 ? <p className="mt-2 text-xs text-dx-muted">{uiCopy("Chưa có task nào.")}</p> : null}
        </div>
      ) : null}
      <div className="rounded-2xl border border-dx-line bg-dx-surface p-4">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <CalendarDays size={15} /> {" "}{uiCopy("Lịch operator")}{" "} {memberFilter !== 'all' ? `· ${assigneeLabel(memberFilter, operatorOptions)} · ${roleLabel(roleOf(memberFilter))}` : ''}
        </h3>
        <ScheduleTimeline
          groups={scheduleGroups}
          onSelect={setSelectedTaskId}
        />
      </div>
      {error || tasks.isError || overview.isError || projects.isError ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300">
          <span>{error || (tasks.error ?? overview.error ?? projects.error)?.message}</span>
          {tasks.isError || overview.isError || projects.isError ? (
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                if (tasks.isError) void tasks.refetch();
                if (overview.isError) void overview.refetch();
                if (projects.isError) void projects.refetch();
              }}
            >
              {uiCopy("Retry")}
            </Button>
          ) : null}
        </div>
      ) : null}
      {tasks.isLoading ? (
        <div role="status" aria-label={uiCopy("Loading tasks")} className="grid gap-4 lg:grid-cols-3">
          <Skeleton className="h-64 w-full rounded-2xl" />
          <Skeleton className="h-64 w-full rounded-2xl" />
          <Skeleton className="h-64 w-full rounded-2xl" />
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-dx-line bg-gradient-to-r from-amber-50/60 via-sky-50/50 to-emerald-50/60 px-4 py-2.5 dark:from-amber-950/25 dark:via-sky-950/20 dark:to-emerald-950/25">
            <span className="text-xs font-bold uppercase tracking-wider text-dx-fg">
              {uiCopy("Luồng xử lý Task:")}
            </span>
            {STAGES.map(({ id, label }, idx) => {
              const count = rows.filter((t) => t.status === id).length;
              const chipTone =
                id === 'done'
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200'
                  : id === 'doing'
                    ? 'border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-200'
                    : 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200';
              return (
                <div key={id} className="flex items-center gap-2">
                  <span className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-0.5 text-xs font-semibold ${chipTone}`}>
                    <span>{label}</span>
                    <span className="rounded-full bg-white/80 px-1.5 font-mono text-[10px] dark:bg-slate-900/70">
                      {count}
                    </span>
                  </span>
                  {idx < STAGES.length - 1 ? <ArrowRight size={13} className="text-dx-muted" /> : null}
                </div>
              );
            })}
          </div>
          <div className="grid gap-4 lg:grid-cols-3">
          {STAGES.map(({ id, label, icon: Icon }) => {
            const colAccent =
              id === 'done'
                ? { top: 'bg-emerald-500', icon: 'text-emerald-600', count: 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200', stripe: 'border-l-emerald-500' }
                : id === 'doing'
                  ? { top: 'bg-sky-500', icon: 'text-sky-600', count: 'border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-200', stripe: 'border-l-sky-500' }
                  : { top: 'bg-amber-500', icon: 'text-amber-600', count: 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200', stripe: 'border-l-amber-500' };
            return (
            <div key={id} className="min-h-64 overflow-hidden rounded-2xl border border-dx-line bg-dx-subtle">
              <div className={`h-1.5 w-full ${colAccent.top}`} />
              <div className="p-3">
              <h3 className="mb-3 flex items-center gap-2 px-1 text-sm font-semibold">
                <Icon
                  size={16}
                  className={colAccent.icon}
                />
                {label}
                <span className={`ml-auto rounded-full border px-2 py-0.5 font-mono text-xs font-semibold ${colAccent.count}`}>
                  {rows.filter((t) => t.status === id).length}
                </span>
              </h3>
              <div className="space-y-2">
                {rows
                  .filter((t) => t.status === id)
                  .map((task) => {
                    const pct = task.status === 'done' ? 100 : task.status === 'doing' ? 66 : 33;
                    return (
                      <article
                        key={task.id}
                        className={`rounded-xl border border-l-4 ${colAccent.stripe} border-dx-line bg-dx-surface p-4 shadow-sm transition hover:border-teal-400`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => setSelectedTaskId(task.id)}
                            className="text-left text-sm font-semibold text-dx-fg hover:text-teal-600"
                          >
                            {task.title}
                          </button>
                          <button
                            type="button"
                            aria-label={`Inspect workflow of ${task.title}`}
                            onClick={() => setSelectedTaskId(task.id)}
                            className="shrink-0 rounded-lg p-1.5 text-dx-muted hover:bg-dx-subtle hover:text-dx-fg"
                          >
                            <Eye size={14} />
                          </button>
                        </div>

                        <div className="mt-2">
                          <TicketStagePill resource="commonTasks" row={task as unknown as Record<string, unknown>} showProgress />
                        </div>

                        <div className="mt-2.5 h-1 w-full overflow-hidden rounded-full bg-dx-subtle">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-amber-500 via-sky-500 to-emerald-500"
                            style={{ width: `${pct}%` }}
                          />
                        </div>

                        <p className="mt-2.5 text-xs font-medium text-dx-fg">
                          {uiCopy("Trạng thái:")}{" "} {label} {" "}{uiCopy("· Assignee:")}{" "} {assigneeLabel(task.assignee, operatorOptions)} · {roleLabel(roleOf(task.assignee))}
                        </p>
                        <p className="mt-1 text-xs text-dx-muted">
                          {projectName(task.projectId)} · {formatDate(task.startDate)} → {formatDate(task.endDate)}
                        </p>
                        {taskContext(task) ? (
                          <p className="mt-1 truncate text-[11px] text-teal-700 dark:text-teal-300" title={taskContext(task)}>
                            {taskContext(task)}
                          </p>
                        ) : null}

                        <div className="mt-3 flex items-center gap-2">
                          <select
                            aria-label={`Status of ${task.title}`}
                            disabled={busy}
                            className="flex-1 rounded-md border border-dx-line bg-dx-subtle px-2 py-1 text-xs"
                            value={task.status}
                            onChange={(e) =>
                              void updateTaskStatus(task, e.target.value as Task['status'])
                            }
                          >
                            {STAGES.map((stage) => (
                              <option key={stage.id} value={stage.id}>
                                {stage.label}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => setSelectedTaskId(task.id)}
                            className="inline-flex items-center gap-1 rounded-md border border-dx-line px-2 py-1 text-[11px] font-medium text-dx-fg hover:bg-dx-subtle"
                          >
                            {uiCopy("Flow")}{" "} <ArrowRight size={11} />
                          </button>
                        </div>
                      </article>
                    );
                  })}
              </div>
              </div>
            </div>
            );
          })}
          </div>
        </div>
      )}
      {!tasks.isLoading && !tasks.isError && rows.length === 0 ? (
        <EmptyState
          title="A clear board"
          message={uiCopy("Create a task in an existing project to get started.")}
        />
      ) : null}
      <div className="flex items-center justify-end gap-3 text-xs text-dx-muted">
        <span>{tasks.data?.total ?? 0} {" "}{uiCopy("tasks")}</span>
        <Button
          variant="ghost"
          disabled={offset === 0 || tasks.isFetching}
          onClick={() => setOffset(Math.max(0, offset - 200))}
        >
          {uiCopy("Previous")}
        </Button>
        <Button
          variant="ghost"
          disabled={offset + 200 >= (tasks.data?.total ?? 0) || tasks.isFetching}
          onClick={() => setOffset(offset + 200)}
        >
          {uiCopy("Next")}
        </Button>
      </div>

      <Modal
        open={suggestOpen}
        onClose={() => setSuggestOpen(false)}
        title={uiCopy("AI gợi ý operator")}
        eyebrow={uiCopy("Workload heuristic")}
      >
        <div className="space-y-3">
          <p className="text-xs text-dx-muted">{uiCopy("Ưu tiên người ít việc active, ít giờ ước tính, không quá hạn.")}</p>
          {suggestBusy ? <p role="status" className="text-sm">{uiCopy("Đang phân tích…")}</p> : null}
          {suggestResult ? (
            <div className="space-y-2">
              {suggestResult.suggestions.map((suggestion, index) => (
                <div key={suggestion.assignee} className="rounded-xl border border-dx-line p-3">
                  <p className="text-sm font-semibold">#{index + 1} {suggestion.label} <span className="font-mono text-xs text-dx-muted">({suggestion.assignee})</span></p>
                  <p className="mt-1 text-xs text-dx-muted">{suggestion.reason} {" "}{uiCopy("· score")}{" "} {suggestion.score}</p>
                  <Button
                    variant={index === 0 ? 'primary' : 'ghost'}
                    disabled={busy}
                    onClick={() => { setAssignee(suggestion.assignee === 'Unassigned' ? '' : suggestion.assignee); setSuggestOpen(false); }}
                  >
                    {uiCopy("Chọn")}{" "} {suggestion.label}
                  </Button>
                </div>
              ))}
              <p className="text-[11px] text-dx-muted">{suggestResult.note} {" "}{uiCopy("· model")}{" "} {suggestResult.model}</p>
            </div>
          ) : null}
          {!suggestBusy && !suggestResult ? (
            <Button variant="primary" onClick={() => void runSuggest()}>
              <Sparkles size={14} /> {" "}{uiCopy("Phân tích lại")}
            </Button>
          ) : null}
        </div>
      </Modal>

      <Modal
        open={Boolean(selectedTaskId)}
        onClose={() => setSelectedTaskId(null)}
        title={detail?.title || selectedTask.data?.task.title || uiCopy("Task workflow")}
        eyebrow={detail ? projectName(detail.projectId) : uiCopy("Task")}
        wide
        footer={
          detail ? (
            <div className="flex flex-wrap gap-2">
              {STAGES.map((stage) => (
                <Button
                  key={stage.id}
                  variant={detail.status === stage.id ? 'primary' : 'ghost'}
                  disabled={busy || detail.status === stage.id}
                  onClick={() => void updateTaskStatus(detail, stage.id)}
                >
                  {stage.label}
                </Button>
              ))}
            </div>
          ) : undefined
        }
      >
        {selectedTask.isLoading ? <Skeleton className="h-24 w-full" /> : null}
        {selectedTask.isError ? <p role="alert" className="text-sm text-red-600 dark:text-red-300">{(selectedTask.error as Error).message}</p> : null}
        {error ? <p role="alert" className="mb-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300">{error}</p> : null}
        {detail ? (
          <div className="space-y-4">
            <TicketWorkflowStepper
              resource="commonTasks"
              record={detail as unknown as Record<string, unknown>}
            />
            <DecisionPreReviewCard
              resource="commonTasks"
              record={{
                ...(detail as unknown as Record<string, unknown>),
                projectName: projectName(detail.projectId),
              }}
              autoEvaluate
            />
            <dl className="grid gap-4 rounded-xl border border-dx-line bg-dx-subtle/40 p-4 sm:grid-cols-2">
              <div>
                <dt className="text-[10px] font-semibold uppercase tracking-wider text-dx-muted">{uiCopy("Project")}</dt>
                <dd className="mt-1 text-sm font-medium">{projectName(detail.projectId)}</dd>
              </div>
              <div>
                <dt className="text-[10px] font-semibold uppercase tracking-wider text-dx-muted">{uiCopy("Trạng thái · Assignee")}</dt>
                <dd className="mt-1 text-sm font-medium">{detail.status} · {assigneeLabel(detail.assignee, operatorOptions)} · {roleLabel(roleOf(detail.assignee))}</dd>
              </div>
              <div>
                <dt className="text-[10px] font-semibold uppercase tracking-wider text-dx-muted">{uiCopy("Start / Due")}</dt>
                <dd className="mt-1 font-mono text-xs">{detail.startDate || '—'} → {detail.endDate || '—'}</dd>
              </div>
              <div>
                <dt className="text-[10px] font-semibold uppercase tracking-wider text-dx-muted">{uiCopy("Estimate")}</dt>
                <dd className="mt-1 font-mono text-xs">
                  {detail.estimateHours !== undefined ? `${detail.estimateHours}h` : '—'}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-[10px] font-semibold uppercase tracking-wider text-dx-muted">{uiCopy("Incident · Tài sản · Location")}</dt>
                <dd className="mt-1 text-sm font-medium">{taskContext(detail) || 'Chưa gắn'}</dd>
                {detail.latitude !== undefined && detail.longitude !== undefined ? (
                  <dd className="mt-1 font-mono text-xs text-dx-muted">{detail.latitude}, {detail.longitude}</dd>
                ) : null}
              </div>
            </dl>
            <div>
              <label className="text-xs font-semibold">{uiCopy("Lịch task (start / due / estimate)")}</label>
              <div className="mt-1 flex flex-wrap items-end gap-2">
                <input
                  aria-label={uiCopy("Task start date")}
                  type="date"
                  className={`${inputClassName} !w-40`}
                  value={scheduleStart}
                  onChange={(e) => setScheduleStart(e.target.value)}
                />
                <input
                  aria-label={uiCopy("Task due date")}
                  type="date"
                  className={`${inputClassName} !w-40`}
                  value={scheduleEnd}
                  onChange={(e) => setScheduleEnd(e.target.value)}
                />
                <input
                  aria-label={uiCopy("Task estimate hours")}
                  type="number"
                  min={0}
                  max={1000}
                  className={`${inputClassName} !w-28`}
                  placeholder={uiCopy("Hours")}
                  value={scheduleEstimate}
                  onChange={(e) => setScheduleEstimate(e.target.value)}
                />
                <Button variant="primary" onClick={() => void updateTaskSchedule(detail.id)} disabled={busy}>
                  {uiCopy("Lưu lịch")}
                </Button>
              </div>
            </div>
            <div>
              <label className="text-xs font-semibold">{uiCopy("Đổi assignee (ghi lịch sử)")}</label>
              <div className="mt-1 flex gap-2">
                <select
                  aria-label={uiCopy("Change assignee")}
                  className={selectClassName}
                  value={detail.assignee || ''}
                  onChange={(e) => void updateTaskAssignee(detail.id, e.target.value)}
                  disabled={busy}
                >
                  {detail.assignee && !operatorOptions.some((option) => option.value === detail.assignee) ? (
                    <option value={detail.assignee}>{assigneeLabel(detail.assignee, operatorOptions)} · {roleLabel(roleOf(detail.assignee))}</option>
                  ) : null}
                  <option value="">{uiCopy("Unassigned")}</option>
                  {operatorOptions.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label} · {roleLabel(option.role)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-dx-muted">{uiCopy("Lịch sử (assignee + trạng thái)")}</h4>
              {(detail.history || []).length === 0 ? (
                <p className="mt-2 text-xs text-dx-muted">{uiCopy("Chưa có lịch sử.")}</p>
              ) : (
                <ol className="mt-2 space-y-2">
                  {[...(detail.history || [])].reverse().map((entry, index) => (
                    <li key={`${entry.at}-${index}`} className="rounded-xl border border-dx-line p-3 text-xs">
                      <p className="font-semibold">{historyLabel(entry)}</p>
                      <p className="mt-1 font-mono text-[11px] text-dx-muted">{entry.at} {" "}{uiCopy("· bởi")}{" "} {entry.by}</p>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        ) : null}
      </Modal>
    </section>
  );
}
