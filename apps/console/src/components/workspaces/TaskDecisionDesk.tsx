// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useWorkspaceText } from "../../lib/workspace-copy";
import { Link } from '@tanstack/react-router';
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, ChevronDown, CircleCheck, ClipboardList, FileText, Users } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { api } from '../../lib/api';
import { ApiError, formatApiError, getWorkspaceAppScope } from '../../lib/httpClient';
import { isTaskDecisionBoard } from '../../lib/workspaces';
import { fetchInstalled, fetchWorkspaceAccess } from '../../lib/workspacesApi';
import { useAuthStore } from '../../stores/authStore';
import { Button, Card, inputClassName, selectClassName } from '../ui';
import { decisionPriority, decisionSkills } from './DssDecisionPanel';

type Project = { id: string; name: string };
type Task = {
  id: string; title: string; projectId: string; status: string; version: number;
  assignee?: string; priority?: string | number; endDate?: string; requiredSkills?: string[];
};
type Resource = { id: string; name: string; activeCount: number };
type Context = {
  projects: Project[]; items: Task[]; resources: Resource[];
  permissions: { canWrite: boolean }; total: number;
};
type Scope = 'city' | 'sos' | null;
type ScopeKey = ['project-task-decision', string, Scope];
type Candidate = { title: string; priority: number; quote: string };
type IntakeAttempt = { intentId: string; title: string; priority: number; quote?: string };
type IntakeRow = Candidate & { key: string; includeQuote: boolean; attempt?: IntakeAttempt; taskId?: string; saved?: Task; error?: string };
type ResourceSettings = { capacity: string; skills: string[] };
const reasons = {
  capacity: 'Chưa tìm được suất phù hợp', no_resource: 'Chưa có nguồn lực khả dụng',
  skills: 'Thiếu kỹ năng đã xác nhận', distance: 'Vượt giới hạn khoảng cách',
};
type Suggestions = {
  assignedCount: number; demandCount: number;
  assignments: Array<{ demandId: string; resourceId: string }>;
  unassigned: Array<{ demandId: string; reason: keyof typeof reasons }>;
};
type Change = { task: Task; resource: Resource; planId: string };
type Plan = { result: Suggestions; changes: Change[]; tasks: Task[] };
type ApplyStatus = { kind: 'applied' | 'stale' } | { kind: 'retry'; error: string };

const DSS = '/v1/capabilities/dss';
const TASKS = '/v1/capabilities/project-tasks';
const PAGE_SIZE = 50;
const LIMIT = 200;
const field = inputClassName + ' mt-1 min-h-11';
const errorCl = 'text-sm text-red-700 dark:text-red-300';
const focusTarget = 'scroll-mt-20 rounded-sm';
const touchButton = 'min-h-11 max-w-full whitespace-normal text-left';
const panel = 'min-w-0 rounded-xl border border-dx-line bg-dx-surface';
const priorityOptions = [
  { value: 1, label: '1 · Thấp' }, { value: 2, label: '2' }, { value: 3, label: '3 · Bình thường' },
  { value: 4, label: '4' }, { value: 5, label: '5 · Khẩn cấp' },
];
const initialResource: ResourceSettings = { capacity: '', skills: [] };
const identity = (value?: string) => value?.trim().toLowerCase() || '';
const isSameAssignee = (task: Task, resource: Resource) =>
  Boolean(task.assignee && identity(resource.id) === identity(task.assignee));
const overdue = (task: Task) => Boolean(task.endDate && Date.parse(task.endDate) < Date.now());

function focusSection(element: HTMLElement | null) {
  if (!element || !element.getClientRects().length) return;
  element.focus({ preventScroll: true });
  element.scrollIntoView({ block: 'nearest' });
}

function readContext(projectId?: string, offset = 0, limit = PAGE_SIZE) {
  const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  if (projectId) params.set('projectId', projectId);
  return api.get<Context>(TASKS + '/decision-context?' + params);
}

function WorkspacesWithTasks({ sessionKey }: { sessionKey: string }) {
  const uiCopy = useWorkspaceText();
  const access = useQuery({ queryKey: ['workspace-access', sessionKey], queryFn: fetchWorkspaceAccess, retry: false });
  const apps = (access.data?.products ?? []).filter((app): app is Exclude<Scope, null> => app === 'city' || app === 'sos');
  const installed = useQuery({
    queryKey: ['workspace-installed', sessionKey], queryFn: fetchInstalled, enabled: apps.length > 0, retry: false,
  });
  if (!apps.length) return null;
  if (installed.isPending) return <p className="mt-2 text-sm text-dx-muted">{uiCopy("Đang tìm bảng công việc của ứng dụng…")}</p>;
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {apps.map(product => {
        const common = installed.data?.find(plugin => plugin.product === product && plugin.slug === product + '-common-workspace');
        const board = common?.widgets.find(isTaskDecisionBoard);
        return (
          <Link
            key={product}
            to="/workspace"
            search={{
              product, page: board ? common?.slug : undefined, section: board ? board.section : 'dss',
              module: undefined, record: undefined, resource: undefined, widget: undefined,
              ...(board ? {} : { dssSource: 'live' as const }),
            }}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-dx-line bg-dx-surface px-3 text-sm font-semibold hover:bg-dx-subtle"
          >
            {uiCopy("Công việc")}{" "} {product === 'city' ? 'SynapseCity' : 'SynapseCity SOS'}
            <ArrowRight size={15} aria-hidden="true" />
          </Link>
        );
      })}
    </div>
  );
}

function TaskIntake({ project, scopeKey, canWrite, busy, onChanged, onSelect }: {
  project: Project; scopeKey: ScopeKey; canWrite: boolean; busy: boolean; onChanged: () => Promise<void>;
  onSelect: (task: Task) => void;
}) {
  const uiCopy = useWorkspaceText();
  const [source, setSource] = useState('');
  const [rows, setRows] = useState<IntakeRow[]>([]);
  const results = useRef<HTMLHeadingElement>(null);
  const updateRow = (id: string, update: Partial<IntakeRow>) =>
    setRows(current => current.map(row => row.key === id ? { ...row, ...update } : row));

  const extract = useMutation({
    mutationFn: (text: string) => api.post<{ model?: string; tasks: Candidate[] }>(DSS + '/extract-tasks', { text }),
    onSuccess: data => setRows(data.tasks.map(candidate => ({
      ...candidate, key: crypto.randomUUID(), includeQuote: true, priority: decisionPriority(candidate.priority),
    }))),
  });
  const create = useMutation({
    mutationKey: [...scopeKey, 'create'],
    mutationFn: ({ attempt }: { attempt: IntakeAttempt; key: string }) => api.post<TaskReceipt>(
      '/v1/capabilities/projects/' + encodeURIComponent(project.id) + '/tasks',
      { title: attempt.title, decision: { kind: 'llm-intake', intentId: attempt.intentId, priority: attempt.priority, quote: attempt.quote } },
    ),
    onSuccess: async ({ task, version }, { key }) => {
      updateRow(key, {
        taskId: task.id, error: undefined,
        ...(typeof version === 'number' ? { saved: { ...task, version } } : {}),
      });
      await onChanged();
    },
    onError: (error, { key }) => {
      const rejected = error instanceof ApiError && [400, 401, 403, 404, 422].includes(error.status);
      updateRow(key, {
        error: formatApiError(error, 'Không thể tạo công việc.'),
        ...(rejected ? { attempt: undefined } : {}),
      });
    },
  });

  const createTask = (row: IntakeRow) => {
    if (!canWrite || create.isPending || row.taskId || !row.title.trim()) return;
    const attempt = row.attempt ?? {
      intentId: row.key, title: row.title.trim(), priority: row.priority,
      ...(row.includeQuote && row.quote ? { quote: row.quote } : {}),
    };
    updateRow(row.key, { attempt, error: undefined });
    create.mutate({ attempt, key: row.key });
  };

  useEffect(() => {
    if (extract.isSuccess) focusSection(results.current);
  }, [extract.data, extract.isSuccess]);

  const savedCount = rows.filter(row => row.taskId).length;

  return (
    <details className={panel + ' group/intake'}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold hover:bg-dx-subtle [&::-webkit-details-marker]:hidden">
        <FileText size={17} className="shrink-0 text-dx-muted" aria-hidden="true" />
        <span className="min-w-0 flex-1">{uiCopy("Tiếp nhận việc từ biên bản")}</span>
        {savedCount > 0 && <span className="text-xs font-medium text-dx-muted">{uiCopy("Đã tạo")}{" "} {savedCount} {" "}{uiCopy("việc")}</span>}
        <ChevronDown size={16} className="shrink-0 text-dx-muted group-open/intake:rotate-180" aria-hidden="true" />
      </summary>
      <div className="space-y-3 border-t border-dx-line p-3 sm:p-4">
        <label className="block max-w-3xl text-sm font-medium">
          {uiCopy("Biên bản, yêu cầu hoặc nhật ký")}
          <textarea
            value={source}
            rows={4}
            maxLength={8000}
            disabled={extract.isPending || create.isPending}
            onChange={event => setSource(event.target.value)}
            className={field + ' block resize-y'}
          />
        </label>
        <Button
          type="button"
          className={touchButton}
          disabled={!source.trim() || extract.isPending || create.isPending || busy || rows.some(row => row.attempt && !row.taskId)}
          onClick={() => extract.mutate(source.trim())}
        >
          {extract.isPending ? 'Đang trích xuất…' : rows.length > 0 ? 'Trích lại công việc' : 'Trích việc từ biên bản'}
        </Button>
        {rows.length > savedCount && <p className="text-sm text-dx-muted">{uiCopy("Trích lại sẽ thay danh sách gợi ý đang hiển thị.")}</p>}
        {extract.isError && <p role="alert" className={errorCl}>{formatApiError(extract.error, 'Không thể trích công việc.')}</p>}
        {extract.isSuccess && <h3 ref={results} tabIndex={-1} className={focusTarget + ' text-sm font-semibold'}>
          {rows.length > 0 ? `${rows.length} việc đề xuất` : 'Chưa tìm thấy công việc có trích dẫn.'}
        </h3>}
        {rows.length > 0 && (
          <ul className="grid max-w-3xl gap-2">
            {rows.map(row => (
              <li key={row.key} className="space-y-2 rounded-xl border border-dx-line bg-dx-subtle/40 p-3">
                {row.taskId ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <p role="status" className="flex min-w-0 items-start gap-2 text-sm font-semibold">
                      <CircleCheck size={17} className="shrink-0 text-teal-700 dark:text-teal-300" aria-hidden="true" />
                      <span className="[overflow-wrap:anywhere]">{uiCopy("Đã tạo công việc")}{" "} {row.title}</span>
                    </p>
                    {row.saved && <Button type="button" className={touchButton} disabled={busy} onClick={() => row.saved && onSelect(row.saved)}>
                      {uiCopy("Chọn việc vừa tạo")}{" "} <ArrowRight size={15} aria-hidden="true" />
                    </Button>}
                  </div>
                ) : (
                  <>
                    <blockquote className="whitespace-pre-wrap border-l-2 border-dx-line pl-3 text-sm text-dx-muted [overflow-wrap:anywhere]">{row.quote}</blockquote>
                    <div className="grid gap-2 @lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                      <label className="min-w-0 text-sm font-medium">
                        {uiCopy("Tiêu đề công việc")}
                        <input
                          value={row.title}
                          maxLength={240}
                          disabled={!canWrite || Boolean(row.attempt) || create.isPending}
                          onChange={event => updateRow(row.key, { title: event.target.value })}
                          className={field}
                        />
                      </label>
                      <label className="text-sm font-medium">
                        {uiCopy("Ưu tiên")}
                        <select
                          value={row.priority}
                          disabled={!canWrite || Boolean(row.attempt) || create.isPending}
                          onChange={event => updateRow(row.key, { priority: Number(event.target.value) })}
                          className={selectClassName + ' mt-1 min-h-11'}
                        >
                          {priorityOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                        </select>
                      </label>
                    </div>
                    {canWrite && (
                      <>
                        <label className="flex min-h-11 items-center gap-2 text-sm">
                          <input
                            type="checkbox"
                            checked={row.includeQuote}
                            disabled={Boolean(row.attempt) || create.isPending}
                            onChange={event => updateRow(row.key, { includeQuote: event.target.checked })}
                          />
                          {uiCopy("Lưu trích dẫn trong lịch sử công việc")}
                        </label>
                        <Button
                          type="button"
                          variant="primary"
                          className={touchButton}
                          disabled={busy || extract.isPending || create.isPending || !row.title.trim()}
                          onClick={() => createTask(row)}
                        >
                          {create.isPending && create.variables?.key === row.key
                            ? 'Đang tạo…'
                            : row.error ? 'Thử lại yêu cầu tạo' : 'Tạo công việc'}
                        </Button>
                      </>
                    )}
                    {row.error && <p role="alert" className={errorCl}>{row.error}</p>}
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  );
}

function ProjectDecisionDesk({ project, scopeKey, seedIds, onChanged }: {
  project: Project; scopeKey: ScopeKey; seedIds: string[]; onChanged?: () => void;
}) {
  const uiCopy = useWorkspaceText();
  const queryClient = useQueryClient();
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<Record<string, Task | null>>({});
  const [roster, setRoster] = useState<Record<string, ResourceSettings>>({});
  const [confirm, setConfirm] = useState<string | null>(null);
  const [outcomes, setOutcomes] = useState<Record<string, ApplyStatus>>({});
  const peopleHeading = useRef<HTMLHeadingElement>(null);
  const planHeading = useRef<HTMLHeadingElement>(null);
  const confirmHeading = useRef<HTMLHeadingElement>(null);
  const reviewTrigger = useRef<HTMLButtonElement | null>(null);
  const appliedRowHeading = useRef<HTMLElement | null>(null);
  const readinessId = useId();
  const orgAdmin = useAuthStore(store => store.context?.isOrganizationAdmin === true);
  const observe = useQuery({
    queryKey: [...scopeKey, project.id, offset],
    queryFn: () => readContext(project.id, offset),
    retry: false,
  });
  const canWrite = observe.data?.permissions?.canWrite ?? false;
  const visibleTasks = observe.data?.items ?? [];
  const resources = observe.data?.resources ?? [];
  const checkedTasks = new Map(Object.values(selected).filter((item): item is Task => item !== null).map(item => [item.id, item]));
  for (const item of visibleTasks) {
    if (checkedTasks.has(item.id) || (selected[item.id] === undefined && seedIds.includes(item.id))) checkedTasks.set(item.id, item);
  }
  const candidates = [...checkedTasks.values()];
  const requestedSkills = [...new Set(candidates.flatMap(task => decisionSkills(task.requiredSkills)))];
  const availableResources = resources.filter(resource => roster[resource.id]);
  const validCapacity = (value: string) => /^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= 20;
  const planBlocked = (() => {
    if (candidates.length > LIMIT || availableResources.length > LIMIT) return `Chọn tối đa ${LIMIT} việc và ${LIMIT} người.`;
    if (!candidates.length) return 'Chọn ít nhất một việc đang mở để lập phương án.';
    if (!availableResources.length) return 'Chọn ít nhất một người để phân bổ công việc.';
    if (availableResources.some(resource => !validCapacity(roster[resource.id].capacity))) return 'Nhập từ 1 đến 20 suất cho mỗi người đã chọn.';
    return null;
  })();
  const assigneeName = (value?: string) => value && resources.find(resource => identity(resource.id) === identity(value))?.name || value;

  const refreshSources = async () => {
    onChanged?.();
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: scopeKey }),
      queryClient.invalidateQueries({ queryKey: ['dss-executive'] }),
      queryClient.invalidateQueries({ queryKey: ['shared-tasks'] }),
      queryClient.invalidateQueries({ queryKey: ['shared-task'] }),
      queryClient.invalidateQueries({ queryKey: ['project-capacity'] }),
      ...(!onChanged ? [queryClient.invalidateQueries({ queryKey: ['workspace-widget'] })] : []),
    ]);
  };

  const suggest = useMutation({
    mutationFn: async (): Promise<Plan> => {
      const tasks = candidates;
      const planId = crypto.randomUUID();
      const result = await api.post<Suggestions>(DSS + '/resource-suggestions', {
        resources: availableResources.map(resource => ({
          id: resource.id, capacity: Number(roster[resource.id].capacity), skills: roster[resource.id].skills,
        })),
        demands: tasks.map(task => ({
          id: task.id, priority: Math.min(5, decisionPriority(task.priority) + Number(overdue(task))),
          requiredSkills: decisionSkills(task.requiredSkills),
        })),
        options: { costMatrix: tasks.map(task => availableResources.map(resource =>
          resource.activeCount + (task.assignee && !isSameAssignee(task, resource) ? 2 : 0))) },
        seed: 42, planId,
      });
      const taskById = new Map(tasks.map(task => [task.id, task]));
      const resourceById = new Map(availableResources.map(resource => [resource.id, resource]));
      const changes = result.assignments.flatMap(({ demandId, resourceId }) => {
        const task = taskById.get(demandId);
        const resource = resourceById.get(resourceId);
        return task && resource ? [{ task, resource, planId }] : [];
      });
      return { result, changes, tasks };
    },
    onSuccess: () => setOutcomes({}),
  });

  const apply = useMutation({
    mutationKey: [...scopeKey, 'apply'],
    mutationFn: ({ task, resource, planId }: Change) => api.patch<TaskReceipt>(
      TASKS + '/' + encodeURIComponent(task.id),
      { assignee: resource.id, ifVersion: task.version, decision: { kind: 'grasp-assignment', planId } },
    ),
    onSuccess: async (_, { task }) => {
      setConfirm(null);
      setOutcomes(current => ({ ...current, [task.id]: { kind: 'applied' } }));
      await refreshSources();
    },
    onError: async (error, { task }) => {
      setConfirm(null);
      const stale = error instanceof ApiError && error.status === 409;
      setOutcomes(current => ({
        ...current, [task.id]: stale ? { kind: 'stale' } : { kind: 'retry', error: formatApiError(error, 'Không thể phân công công việc.') },
      }));
      if (stale) await queryClient.invalidateQueries({ queryKey: scopeKey });
    },
  });
  const ready = observe.isSuccess;
  const currentPlan = suggest.data;

  function toggleTask(task: Task, checked: boolean) {
    setSelected(previous => ({ ...previous, [task.id]: checked ? task : null }));
    setConfirm(null);
    suggest.reset();
  }

  function updateResource(id: string, value: ResourceSettings | null) {
    setRoster(previous => {
      const next = { ...previous };
      if (value) next[id] = value;
      else delete next[id];
      return next;
    });
    setConfirm(null);
    suggest.reset();
  }

  const reloadSelection = useMutation({
    mutationFn: async () => {
      const latest = await observe.refetch({ throwOnError: true });
      const refreshed = await Promise.all(candidates.map(async task => {
        const match = latest.data?.items.find(item => item.id === task.id);
        if (match) return [task.id, match] as const;
        try {
          const result = await api.get<{ task: Omit<Task, 'version'>; version: number }>(TASKS + '/' + encodeURIComponent(task.id));
          if (result.task.status !== 'done' && result.task.projectId === project.id && typeof result.version === 'number') {
            return [task.id, { ...result.task, version: result.version }] as const;
          }
        } catch (error) {
          if (!(error instanceof ApiError) || error.status !== 404) throw error;
        }
        return [task.id, null] as const;
      }));
      return Object.fromEntries(refreshed);
    },
    onSuccess: selection => {
      setSelected(selection);
      setConfirm(null);
      suggest.reset();
      focusSection(peopleHeading.current);
    },
  });
  const locked = suggest.isPending || apply.isPending || reloadSelection.isPending;
  useEffect(() => {
    if (currentPlan) focusSection(planHeading.current);
  }, [currentPlan]);
  useEffect(() => {
    if (confirm) focusSection(confirmHeading.current);
  }, [confirm]);
  useEffect(() => {
    focusSection(appliedRowHeading.current);
    appliedRowHeading.current = null;
  }, [outcomes]);

  return (
    <div className="space-y-3">
      {observe.isError && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className={errorCl}>{formatApiError(observe.error, 'Không tải được công việc dự án.')}</p>
          <Button variant="ghost" type="button" onClick={() => void observe.refetch()}>{uiCopy("Tải lại")}</Button>
        </div>
      )}
      {observe.isPending && <p role="status" className="text-sm text-dx-muted">{uiCopy("Đang tải công việc và nguồn lực…")}</p>}
      {ready && !canWrite && <p className="text-sm text-dx-muted">{uiCopy("Quyền hiện tại cho phép xem công việc và lập phương án.")}</p>}
      {ready && (
        <TaskIntake
          project={project} scopeKey={scopeKey} canWrite={canWrite} busy={locked}
          onChanged={refreshSources} onSelect={task => {
            toggleTask(task, true);
            focusSection(peopleHeading.current);
          }}
        />
      )}
      {ready && (
        <section className={panel} aria-label={uiCopy("Công việc và nguồn lực")}>
          <div className="grid @2xl:grid-cols-2">
            <div className="min-w-0 space-y-2 p-3 sm:p-4">
              <h3 className="flex items-center gap-2 text-sm font-semibold">
                <ClipboardList size={17} className="text-dx-muted" aria-hidden="true" /> {" "}{uiCopy("Chọn việc đang mở")}
              </h3>
              <p className="text-sm text-dx-muted"><strong className="text-dx-fg">{candidates.length} {" "}{uiCopy("đã chọn")}</strong> / {observe.data.total} {" "}{uiCopy("việc đang mở")}</p>
              {visibleTasks.length > 0 ? (
                <ul className="max-h-72 divide-y divide-dx-line overflow-y-auto overscroll-contain rounded-lg border border-dx-line">
                  {visibleTasks.map(task => (
                    <li key={task.id} className="text-sm">
                      <label className="flex min-h-11 cursor-pointer items-start gap-3 px-3 py-2 hover:bg-dx-subtle has-checked:bg-dx-accent-soft">
                        <input
                          type="checkbox"
                          checked={checkedTasks.has(task.id)}
                          disabled={locked}
                          onChange={event => toggleTask(task, event.target.checked)}
                          className="mt-1 size-4 shrink-0 accent-dx-accent"
                          aria-label={task.title}
                        />
                        <span className="min-w-0 [overflow-wrap:anywhere]">
                          <span className="font-medium">{task.title}</span>
                          <span className="block text-xs text-dx-muted">
                            {assigneeName(task.assignee) || 'Chưa phân công'} {" "}{uiCopy("· Ưu tiên")}{" "} {decisionPriority(task.priority)}
                            {overdue(task) ? ' · Quá hạn' : ''}
                            {task.requiredSkills?.length ? ' · ' + task.requiredSkills.join(', ') : ''}
                          </span>
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              ) : <p className="rounded-lg bg-dx-subtle p-3 text-sm text-dx-muted">{uiCopy("Dự án chưa có việc đang mở trên trang này.")}</p>}
              <div className="flex flex-wrap items-center gap-2">
                {offset > 0 && <Button className={touchButton} type="button" disabled={locked} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}>{uiCopy("Trang trước")}</Button>}
                {offset + PAGE_SIZE < observe.data.total && <Button className={touchButton} type="button" disabled={locked} onClick={() => setOffset(offset + PAGE_SIZE)}>{uiCopy("Trang sau")}</Button>}
              </div>
            </div>
            <div className="min-w-0 space-y-2 border-t border-dx-line p-3 sm:p-4 @2xl:border-t-0 @2xl:border-l">
              <h3 ref={peopleHeading} tabIndex={-1} className={focusTarget + ' flex items-center gap-2 text-sm font-semibold'}>
                <Users size={17} className="text-dx-muted" aria-hidden="true" /> {" "}{uiCopy("Chọn người và số suất")}
              </h3>
              {resources.length === 0 ? (
                <div className="rounded-lg bg-dx-subtle p-3 text-sm text-dx-muted">
                  <p>{uiCopy("Chưa có người có quyền nhận việc trong workspace này.")}</p>
                  {orgAdmin && scopeKey[2] && (
                    <Link
                      to="/admin/workspaces"
                      search={{ product: scopeKey[2], tab: 'members', plugin: undefined }}
                      className="inline-flex min-h-11 items-center font-semibold text-dx-accent underline"
                    >
                      {uiCopy("Mở quản lý thành viên workspace")}
                    </Link>
                  )}
                </div>
              ) : (
                <>
                  <p className="text-sm text-dx-muted">{uiCopy("Một suất tương ứng một việc trong phương án này.")}</p>
                  <ul className="max-h-72 divide-y divide-dx-line overflow-y-auto overscroll-contain rounded-lg border border-dx-line">
                    {resources.map(resource => {
                      const settings = roster[resource.id];
                      return (
                        <li key={resource.id} className={'text-sm ' + (settings ? 'bg-dx-accent-soft' : 'hover:bg-dx-subtle')}>
                          <div className="flex flex-wrap items-center justify-between gap-x-3 px-3">
                            <label className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-start gap-3 py-2">
                              <input
                                type="checkbox"
                                checked={Boolean(settings)}
                                disabled={locked}
                                onChange={event => updateResource(resource.id, event.target.checked ? initialResource : null)}
                                className="mt-1 size-4 shrink-0 accent-dx-accent"
                                aria-label={resource.name}
                              />
                              <span className="min-w-0 [overflow-wrap:anywhere]">
                                <span className="font-medium">{resource.name}</span>
                                <span className="block text-xs text-dx-muted">{resource.activeCount} {" "}{uiCopy("việc đang mở")}</span>
                              </span>
                            </label>
                            {settings && (
                              <label className="ml-auto flex items-center gap-2 py-2">
                                {uiCopy("Số suất")}
                                <input
                                  type="number"
                                  min={1}
                                  max={20}
                                  value={settings.capacity}
                                  disabled={locked}
                                  className={inputClassName + ' min-h-11 w-20'}
                                  aria-label={'Số suất ' + resource.name}
                                  aria-invalid={Boolean(settings.capacity && !validCapacity(settings.capacity))}
                                  onChange={event => updateResource(resource.id, { ...settings, capacity: event.target.value })}
                                />
                              </label>
                            )}
                          </div>
                          {settings && requestedSkills.length > 0 && (
                            <fieldset className="mx-3 mb-2 flex min-w-0 flex-wrap gap-x-3">
                              <legend className="text-xs text-dx-muted">{uiCopy("Kỹ năng đã xác nhận cho")}{" "} {resource.name}</legend>
                              {requestedSkills.map(skill => (
                                <label key={skill} className="flex min-h-11 items-center gap-2 text-sm">
                                  <input
                                    type="checkbox"
                                    checked={settings.skills.includes(skill)}
                                    disabled={locked}
                                    onChange={event => updateResource(resource.id, {
                                      ...settings, skills: event.target.checked ? [...settings.skills, skill] : settings.skills.filter(item => item !== skill),
                                    })}
                                  />
                                  {skill}
                                </label>
                              ))}
                            </fieldset>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </div>
          </div>
          {resources.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-b-xl border-t border-dx-line bg-dx-subtle/55 p-3 sm:px-4">
              <p id={readinessId} role="status" className="text-sm text-dx-muted">
                {planBlocked ?? `${candidates.length} việc · ${availableResources.length} người · ${availableResources.reduce((sum, item) => sum + Number(roster[item.id].capacity), 0)} suất`}
              </p>
              <Button
                className={touchButton} variant="primary" type="button" aria-describedby={readinessId}
                disabled={Boolean(planBlocked) || locked} onClick={() => { setConfirm(null); suggest.mutate(); }}
              >
                {suggest.isPending ? 'Đang lập phương án…' : 'Xem phương án phân công'}
                {!suggest.isPending && <ArrowRight size={16} className="shrink-0" aria-hidden="true" />}
              </Button>
              {suggest.isError && <p role="alert" className={errorCl + ' basis-full'}>{formatApiError(suggest.error, 'Không thể lập phương án.')}</p>}
            </div>
          )}
        </section>
      )}
      {currentPlan && (
        <section aria-label={uiCopy("Phương án phân công")} className={panel}>
          <header className="space-y-1 rounded-t-xl border-b border-dx-line bg-dx-accent-soft p-3 sm:px-4">
            <h3 ref={planHeading} tabIndex={-1} className={focusTarget + ' text-base font-semibold'}>{uiCopy("Phương án phân công")}</h3>
            <p role="status" className="text-sm text-dx-muted">
              {currentPlan.result.assignedCount}/{currentPlan.result.demandCount} {" "}{uiCopy("việc có đề xuất ·")}{" "} {
                Object.values(outcomes).filter(outcome => outcome.kind === 'applied').length
              } {" "}{uiCopy("phân công đã lưu")}
            </p>
          </header>
          <ul className="divide-y divide-dx-line px-3 sm:px-4">
            {currentPlan.changes.map(change => {
              const { task, resource } = change;
              const outcome = outcomes[task.id];
              const observed = visibleTasks.find(item => item.id === task.id);
              const stale = outcome?.kind === 'stale' || Boolean(
                !outcome && observed && observed.version !== task.version,
              );
              const unchanged = isSameAssignee(task, resource);
              const confirming = confirm === task.id;
              const rowId = `${readinessId}-${task.id}`;
              return (
                <li key={task.id} className="space-y-2 py-3 text-sm">
                  <h4 id={rowId} tabIndex={-1} className={focusTarget + ' font-semibold [overflow-wrap:anywhere]'}>{task.title}</h4>
                  <p className="text-dx-muted [overflow-wrap:anywhere]">
                    {uiCopy("Từ")}{" "} {assigneeName(task.assignee) || 'chưa phân công'} {" "}{uiCopy("sang")}{" "} <strong className="text-dx-fg">{resource.name}</strong>
                  </p>
                  {outcome?.kind === 'applied' ? (
                    <p role="status" className="flex items-center gap-2 font-medium text-teal-800 dark:text-teal-300">
                      <CircleCheck size={16} aria-hidden="true" /> {" "}{uiCopy("Đã lưu phân công")}
                    </p>
                  ) :
                    stale ? <p role="alert" className={errorCl}>{uiCopy("Công việc đã thay đổi. Tải lại để lập phương án mới.")}</p> :
                    unchanged ? <p className="text-dx-muted">{uiCopy("Giữ người phụ trách hiện tại")}</p> :
                    canWrite && <Button
                      className={touchButton} type="button" disabled={locked} aria-expanded={confirming}
                      aria-controls={confirming ? `${rowId}-confirm` : undefined} aria-describedby={rowId}
                      onClick={event => {
                        reviewTrigger.current = event.currentTarget;
                        setConfirm(confirming ? null : task.id);
                      }}
                    >
                      {outcome?.kind === 'retry' ? 'Thử lại phân công' : 'Rà soát phân công'}
                    </Button>}
                  {confirming && canWrite && !stale && (
                    <section id={`${rowId}-confirm`} aria-label={uiCopy("Xác nhận phân công")} className="max-w-2xl space-y-2 rounded-xl border border-dx-line bg-dx-subtle p-3">
                      <h5 ref={confirmHeading} tabIndex={-1} aria-describedby={`${rowId}-summary`} className={focusTarget + ' font-semibold'}>{uiCopy("Xác nhận phân công")}</h5>
                      <p id={`${rowId}-summary`} className="[overflow-wrap:anywhere]">{uiCopy("Giao")}{" "} <strong>{task.title}</strong> {" "}{uiCopy("cho")}{" "} <strong>{resource.name}</strong>.</p>
                      <p className="text-dx-muted [overflow-wrap:anywhere]">{uiCopy("Áp dụng thay đổi này trong dự án")}{" "} {project.name}.</p>
                      <div className="flex flex-wrap gap-2">
                        <Button className={touchButton} type="button" disabled={apply.isPending} onClick={() => {
                          setConfirm(null);
                          focusSection(reviewTrigger.current);
                        }}>{uiCopy("Quay lại")}</Button>
                        <Button className={touchButton} variant="primary" type="button" disabled={apply.isPending} onClick={event => {
                          appliedRowHeading.current = event.currentTarget.closest('li')?.querySelector('h4') ?? null;
                          apply.mutate(change);
                        }}>
                          {apply.isPending ? 'Đang lưu…' : 'Lưu phân công'}
                        </Button>
                      </div>
                    </section>
                  )}
                  {outcome?.kind === 'retry' && <p role="alert" className={errorCl}>{outcome.error}</p>}
                </li>
              );
            })}
            {currentPlan.result.unassigned.map(row => (
              <li key={row.demandId} className="space-y-1 py-3 text-sm [overflow-wrap:anywhere]">
                <h4 className="font-medium">{currentPlan.tasks.find(task => task.id === row.demandId)?.title ?? row.demandId}</h4>
                <p className="text-amber-900 dark:text-amber-300">{uiCopy("Chưa phân công ·")}{" "} {reasons[row.reason]}</p>
              </li>
            ))}
          </ul>
          <div className="space-y-2 border-t border-dx-line p-3 sm:px-4">
            <Button
              className={touchButton} type="button" disabled={locked || observe.isFetching}
              onClick={() => reloadSelection.mutate()}
            >
              {reloadSelection.isPending ? 'Đang tải việc mới nhất…' : 'Tải việc mới nhất để lập lại phương án'}
            </Button>
            {reloadSelection.isError && <p role="alert" className={errorCl}>{formatApiError(reloadSelection.error, 'Không thể tải lại các công việc đã chọn.')}</p>}
          </div>
        </section>
      )}
    </div>
  );
}

type TaskReceipt = { task: Omit<Task, 'version'>; version?: number };

export function TaskDecisionDesk({ initialTaskIds = [], onChanged }: { initialTaskIds?: string[]; onChanged?: () => void }) {
  const sessionKey = useAuthStore(store => store.session?.obtainedAt ?? 'anonymous');
  const scope = getWorkspaceAppScope();
  return (
    <TaskDeskScope
      key={JSON.stringify([sessionKey, scope])}
      sessionKey={sessionKey}
      scope={scope}
      initialTaskIds={initialTaskIds}
      onChanged={onChanged}
    />
  );
}

function TaskDeskScope({ sessionKey, scope, initialTaskIds, onChanged }: {
  sessionKey: string; scope: Scope; initialTaskIds: string[]; onChanged?: () => void;
}) {
  const uiCopy = useWorkspaceText();
  const heading = useId();
  const [projectId, setProjectId] = useState<string>();
  const scopeKey: ScopeKey = ['project-task-decision', sessionKey, scope];
  const writing = useIsMutating({ mutationKey: scopeKey }) > 0;
  const seedLimit = initialTaskIds.length ? LIMIT : 1;
  const context = useQuery({
    queryKey: [...scopeKey, 'projects', seedLimit],
    queryFn: () => readContext(undefined, 0, seedLimit),
    retry: false,
  });
  const initialTasks = (context.data?.items ?? []).filter(task => initialTaskIds.includes(task.id));
  const suggestedProject = initialTasks[0]?.projectId;
  const seededProject = suggestedProject && initialTasks.every(task => task.projectId === suggestedProject)
    ? suggestedProject : undefined;
  const projects = context.data?.projects ?? [];
  const chosen = projects.find(project => project.id === (projectId ?? seededProject));

  return (
    <Card className="@container min-w-0 p-3 print:hidden sm:p-4">
      <section aria-labelledby={heading} className="space-y-3">
        <div>
          <h2 id={heading} className="text-lg font-semibold tracking-tight">{uiCopy("Điều phối công việc dự án")}</h2>
        </div>
        {context.isError && (
          <div className="flex flex-wrap items-center gap-2">
            <p role="alert" className={errorCl}>{formatApiError(context.error, 'Không tải được dự án.')}</p>
            <Button variant="ghost" type="button" onClick={() => void context.refetch()}>{uiCopy("Tải lại")}</Button>
          </div>
        )}
        {context.isPending && <p role="status" className="text-sm text-dx-muted">{uiCopy("Đang tải các dự án đang hoạt động…")}</p>}
        {context.isSuccess && projects.length === 0 && (
          <div className="rounded-xl bg-dx-subtle p-3">
            <p className="text-sm text-dx-muted">{uiCopy("Phạm vi này chưa có dự án đang hoạt động.")}</p>
            {!scope && <WorkspacesWithTasks sessionKey={sessionKey} />}
          </div>
        )}
        {projects.length > 0 && (
          <label className="block max-w-md text-sm font-medium">
            {uiCopy("Dự án điều phối")}
            <select
              value={chosen?.id ?? ''}
              disabled={writing}
              onChange={event => setProjectId(event.target.value)}
              className={selectClassName + ' mt-1 block min-h-11'}
            >
              <option value="">{uiCopy("Chọn dự án")}</option>
              {projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
            </select>
          </label>
        )}
        {chosen && (
          <ProjectDecisionDesk
            key={chosen.id}
            project={chosen}
            scopeKey={scopeKey}
            seedIds={initialTaskIds}
            onChanged={onChanged}
          />
        )}
      </section>
    </Card>
  );
}
