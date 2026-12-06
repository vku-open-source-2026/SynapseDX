// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { Link } from '@tanstack/react-router';
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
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
const field = inputClassName + ' mt-1 w-full';
const errorCl = 'text-sm text-red-700 dark:text-red-300';
const priorityOptions = [
  { value: 1, label: '1 · Thấp' }, { value: 2, label: '2' }, { value: 3, label: '3 · Bình thường' },
  { value: 4, label: '4' }, { value: 5, label: '5 · Khẩn cấp' },
];
const initialResource: ResourceSettings = { capacity: '', skills: [] };
const identity = (value?: string) => value?.trim().toLowerCase() || '';
const isSameAssignee = (task: Task, resource: Resource) =>
  Boolean(task.assignee && identity(resource.id) === identity(task.assignee));
const overdue = (task: Task) => Boolean(task.endDate && Date.parse(task.endDate) < Date.now());

function readContext(projectId?: string, offset = 0, limit = PAGE_SIZE) {
  const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  if (projectId) params.set('projectId', projectId);
  return api.get<Context>(TASKS + '/decision-context?' + params);
}

function WorkspacesWithTasks({ sessionKey }: { sessionKey: string }) {
  const access = useQuery({ queryKey: ['workspace-access', sessionKey], queryFn: fetchWorkspaceAccess, retry: false });
  const apps = (access.data?.products ?? []).filter((app): app is Exclude<Scope, null> => app === 'city' || app === 'sos');
  const installed = useQuery({
    queryKey: ['workspace-installed', sessionKey], queryFn: fetchInstalled, enabled: apps.length > 0, retry: false,
  });
  if (!apps.length) return null;
  if (installed.isPending) return <p className="mt-2 text-sm text-dx-muted">Đang tìm bảng công việc của ứng dụng…</p>;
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
            className="inline-flex min-h-10 items-center rounded-xl border border-dx-line px-3 text-sm font-semibold text-dx-accent"
          >
            Công việc {product === 'city' ? 'SynapseCity' : 'SynapseCity SOS'}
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
  const [source, setSource] = useState('');
  const [rows, setRows] = useState<IntakeRow[]>([]);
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

  return (
    <details className="rounded-xl border border-dx-line p-3">
      <summary className="cursor-pointer text-sm font-semibold">Tiếp nhận việc từ biên bản</summary>
      <p className="mt-3 text-sm text-dx-muted">Rà từng gợi ý trước khi tạo trong dự án {project.name}.</p>
      <label className="mt-2 block text-sm font-medium">
        Biên bản, yêu cầu hoặc nhật ký
        <textarea
          value={source}
          rows={4}
          maxLength={8000}
          disabled={extract.isPending || create.isPending}
          onChange={event => setSource(event.target.value)}
          className={field}
        />
      </label>
      <Button
        type="button"
        className="mt-2"
        disabled={!source.trim() || extract.isPending || create.isPending || busy || rows.some(row => row.attempt && !row.taskId)}
        onClick={() => extract.mutate(source.trim())}
      >
        {extract.isPending ? 'Đang trích xuất…' : 'Trích việc từ biên bản'}
      </Button>
      {extract.isError && <p role="alert" className={errorCl}>{formatApiError(extract.error, 'Không thể trích công việc.')}</p>}
      {extract.isSuccess && rows.length === 0 && <p className="mt-2 text-sm">Chưa tìm thấy công việc có trích dẫn.</p>}
      {rows.length > 0 && (
        <ul className="mt-3 grid gap-2">
          {rows.map(row => (
            <li key={row.key} className="space-y-2 rounded-xl border border-dx-line bg-dx-subtle/40 p-3">
              <blockquote className="break-words whitespace-pre-wrap text-sm text-dx-muted">{row.quote}</blockquote>
              {row.taskId ? (
                <div className="flex flex-wrap items-center gap-2">
                  <p role="status" className="break-words text-sm font-semibold">Đã tạo công việc {row.title}</p>
                  {row.saved && <Button type="button" disabled={busy} onClick={() => row.saved && onSelect(row.saved)}>
                    Chọn việc vừa tạo
                  </Button>}
                </div>
              ) : (
                <>
                  <div className="grid gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                    <label className="min-w-0 text-sm font-medium">
                      Tiêu đề công việc
                      <input
                        value={row.title}
                        maxLength={240}
                        disabled={!canWrite || Boolean(row.attempt) || create.isPending}
                        onChange={event => updateRow(row.key, { title: event.target.value })}
                        className={field}
                      />
                    </label>
                    <label className="text-sm font-medium">
                      Ưu tiên
                      <select
                        value={row.priority}
                        disabled={!canWrite || Boolean(row.attempt) || create.isPending}
                        onChange={event => updateRow(row.key, { priority: Number(event.target.value) })}
                        className={selectClassName + ' mt-1 w-full'}
                      >
                        {priorityOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                      </select>
                    </label>
                  </div>
                  {canWrite && (
                    <>
                      <label className="flex items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={row.includeQuote}
                          disabled={Boolean(row.attempt) || create.isPending}
                          onChange={event => updateRow(row.key, { includeQuote: event.target.checked })}
                        />
                        Lưu trích dẫn trong lịch sử công việc
                      </label>
                      <Button
                        type="button"
                        variant="primary"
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
    </details>
  );
}

function ProjectDecisionDesk({ project, scopeKey, seedIds, onChanged }: {
  project: Project; scopeKey: ScopeKey; seedIds: string[]; onChanged?: () => void;
}) {
  const queryClient = useQueryClient();
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<Record<string, Task | null>>({});
  const [roster, setRoster] = useState<Record<string, ResourceSettings>>({});
  const [confirm, setConfirm] = useState<string | null>(null);
  const [outcomes, setOutcomes] = useState<Record<string, ApplyStatus>>({});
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
  const canPlan = candidates.length > 0 && candidates.length <= LIMIT && availableResources.length > 0 &&
    availableResources.length <= LIMIT && availableResources.every(resource => /^\d+$/.test(roster[resource.id].capacity) &&
      Number(roster[resource.id].capacity) >= 1 && Number(roster[resource.id].capacity) <= 20);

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
    },
  });
  const locked = suggest.isPending || apply.isPending || reloadSelection.isPending;

  return (
    <div className="space-y-3">
      {observe.isError && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className={errorCl}>{formatApiError(observe.error, 'Không tải được công việc dự án.')}</p>
          <Button variant="ghost" type="button" onClick={() => void observe.refetch()}>Tải lại</Button>
        </div>
      )}
      {observe.isPending && <p role="status" className="text-sm text-dx-muted">Đang tải công việc và nguồn lực…</p>}
      {ready && !canWrite && <p className="text-sm text-dx-muted">Quyền hiện tại cho phép xem công việc và lập phương án.</p>}
      {ready && (
        <TaskIntake
          project={project} scopeKey={scopeKey} canWrite={canWrite} busy={locked}
          onChanged={refreshSources} onSelect={task => toggleTask(task, true)}
        />
      )}
      {ready && (
        <>
          <details open className="rounded-xl border border-dx-line p-3">
            <summary className="cursor-pointer text-sm font-semibold">Chọn việc đang mở</summary>
            {visibleTasks.length > 0 ? (
              <ul className="mt-2 max-h-72 divide-y divide-dx-line overflow-auto">
                {visibleTasks.map(task => (
                  <li key={task.id} className="py-2 text-sm">
                    <label className="flex items-start gap-2">
                      <input
                        type="checkbox"
                        checked={checkedTasks.has(task.id)}
                        disabled={locked}
                        onChange={event => toggleTask(task, event.target.checked)}
                        className="mt-1"
                        aria-label={task.title}
                      />
                      <span className="min-w-0 break-words">
                        <span className="font-medium">{task.title}</span>
                        <span className="block text-xs text-dx-muted">
                          {task.assignee || 'Chưa phân công'} · Ưu tiên {decisionPriority(task.priority)}
                          {overdue(task) ? ' · Quá hạn' : ''}
                          {task.requiredSkills?.length ? ' · ' + task.requiredSkills.join(', ') : ''}
                        </span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            ) : <p className="mt-2 text-sm text-dx-muted">Dự án chưa có công việc mở trên trang này.</p>}
            <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-dx-muted">
              <span>{candidates.length} việc đã chọn · {observe.data.total} việc đang mở</span>
              {offset > 0 && <Button type="button" variant="ghost" disabled={locked} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}>Trang trước</Button>}
              {offset + PAGE_SIZE < observe.data.total && <Button type="button" variant="ghost" disabled={locked} onClick={() => setOffset(offset + PAGE_SIZE)}>Trang sau</Button>}
              {candidates.length > LIMIT && <p role="status">Chọn tối đa {LIMIT} việc cho mỗi phương án.</p>}
            </div>
          </details>
          <details open className="rounded-xl border border-dx-line p-3">
            <summary className="cursor-pointer text-sm font-semibold">Chọn người và số suất phân bổ</summary>
            {resources.length === 0 ? (
              <div className="mt-2 space-y-1 text-sm text-dx-muted">
                <p>Phân công cần một thành viên đang hoạt động có quyền nhận việc trong phạm vi này.</p>
                {orgAdmin && scopeKey[2] && (
                  <Link
                    to="/admin/workspaces"
                    search={{ product: scopeKey[2], tab: 'members', plugin: undefined }}
                    className="font-semibold text-dx-accent underline"
                  >
                    Mở quản lý thành viên workspace
                  </Link>
                )}
              </div>
            ) : (
              <>
                <p className="mt-2 text-sm text-dx-muted">Nhập số việc mỗi người có thể nhận trong phương án này.</p>
                <ul className="mt-2 max-h-72 divide-y divide-dx-line overflow-auto">
                  {resources.map(resource => {
                    const settings = roster[resource.id];
                    return (
                      <li key={resource.id} className="space-y-2 py-2 text-sm">
                        <div className="flex flex-wrap items-center gap-3">
                          <label className="flex min-w-0 items-start gap-2">
                            <input
                              type="checkbox"
                              checked={Boolean(settings)}
                              disabled={locked}
                              onChange={event => updateResource(resource.id, event.target.checked ? initialResource : null)}
                              className="mt-1"
                              aria-label={resource.name}
                            />
                            <span className="break-words">{resource.name} · {resource.activeCount} việc đang mở</span>
                          </label>
                          {settings && (
                            <label className="flex items-center gap-2">
                              Số suất
                              <input
                                type="number"
                                min={1}
                                max={20}
                                value={settings.capacity}
                                disabled={locked}
                                className={inputClassName + ' w-20'}
                                aria-label={'Số suất ' + resource.name}
                                onChange={event => updateResource(resource.id, { ...settings, capacity: event.target.value })}
                              />
                            </label>
                          )}
                        </div>
                        {settings && requestedSkills.length > 0 && (
                          <fieldset className="flex flex-wrap gap-2">
                            <legend className="text-xs text-dx-muted">Kỹ năng đã xác nhận cho {resource.name}</legend>
                            {requestedSkills.map(skill => (
                              <label key={skill} className="flex items-center gap-1 text-xs">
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
                {availableResources.length > LIMIT && <p role="status">Chọn tối đa {LIMIT} người cho mỗi phương án.</p>}
                <Button className="mt-3" type="button" disabled={!canPlan || locked} onClick={() => { setConfirm(null); suggest.mutate(); }}>
                  {suggest.isPending ? 'Đang lập phương án…' : 'Xem phương án phân công'}
                </Button>
              </>
            )}
            {suggest.isError && <p role="alert" className={errorCl}>{formatApiError(suggest.error, 'Không thể lập phương án.')}</p>}
          </details>
        </>
      )}
      {currentPlan && (
        <section aria-label="Phương án phân công" className="space-y-2 rounded-xl border border-dx-line p-3">
          <h3 className="font-semibold">Phương án phân công</h3>
          <p role="status" className="text-sm text-dx-muted">
            GRASP tìm được {currentPlan.result.assignedCount}/{currentPlan.result.demandCount} việc · {
              Object.values(outcomes).filter(outcome => outcome.kind === 'applied').length
            } thay đổi đã lưu
          </p>
          <ul className="divide-y divide-dx-line">
            {currentPlan.changes.map(change => {
              const { task, resource } = change;
              const outcome = outcomes[task.id];
              const observed = visibleTasks.find(item => item.id === task.id);
              const stale = outcome?.kind === 'stale' || Boolean(
                !outcome && observed && observed.version !== task.version,
              );
              const unchanged = isSameAssignee(task, resource);
              const confirming = confirm === task.id;
              return (
                <li key={task.id} className="space-y-1 py-2 text-sm">
                  <p className="break-words font-medium">{task.title}</p>
                  <p className="break-words text-dx-muted">Từ {task.assignee || 'chưa phân công'} sang {resource.name}</p>
                  {outcome?.kind === 'applied' ? <p role="status" className="font-medium">Đã lưu phân công</p> :
                    unchanged ? <p>Giữ người phụ trách hiện tại</p> :
                    stale ? <p role="alert" className={errorCl}>Công việc đã thay đổi. Tải lại để lập phương án mới.</p> :
                    canWrite && <Button
                      variant="ghost" type="button" disabled={locked} aria-expanded={confirming}
                      onClick={() => setConfirm(confirming ? null : task.id)}
                    >
                      {outcome?.kind === 'retry' ? 'Thử lại phân công' : 'Rà soát phân công'}
                    </Button>}
                  {confirming && canWrite && !stale && (
                    <section aria-label="Xác nhận phân công" className="space-y-2 rounded-xl border border-dx-line bg-dx-subtle p-3">
                      <h4 className="font-semibold">Xác nhận phân công</h4>
                      <p>Áp dụng thay đổi này trong dự án {project.name}.</p>
                      <div className="flex flex-wrap gap-2">
                        <Button type="button" disabled={apply.isPending} onClick={() => setConfirm(null)}>Quay lại</Button>
                        <Button variant="primary" type="button" disabled={apply.isPending} onClick={() => apply.mutate(change)}>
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
              <li key={row.demandId} className="py-2 text-sm text-dx-muted">
                {currentPlan.tasks.find(task => task.id === row.demandId)?.title ?? row.demandId} · {reasons[row.reason]}
              </li>
            ))}
          </ul>
          <Button
            variant="ghost"
            type="button"
            disabled={locked || observe.isFetching}
            onClick={() => reloadSelection.mutate()}
          >
            {reloadSelection.isPending ? 'Đang tải việc mới nhất…' : 'Tải việc mới nhất để lập lại phương án'}
          </Button>
          {reloadSelection.isError && <p role="alert" className={errorCl}>{formatApiError(reloadSelection.error, 'Không thể tải lại các công việc đã chọn.')}</p>}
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
    <Card className="space-y-3 p-4 print:hidden">
      <section aria-labelledby={heading} className="space-y-3">
        <div>
          <h2 id={heading} className="font-semibold">Điều phối công việc dự án</h2>
          <p className="mt-1 text-sm text-dx-muted">Chọn dự án để tiếp nhận việc, lập phương án và xác nhận phân công.</p>
        </div>
        {context.isError && (
          <div className="flex flex-wrap items-center gap-2">
            <p role="alert" className={errorCl}>{formatApiError(context.error, 'Không tải được dự án.')}</p>
            <Button variant="ghost" type="button" onClick={() => void context.refetch()}>Tải lại</Button>
          </div>
        )}
        {context.isPending && <p role="status" className="text-sm text-dx-muted">Đang tải các dự án đang hoạt động…</p>}
        {context.isSuccess && projects.length === 0 && (
          <div>
            <p className="text-sm text-dx-muted">Phạm vi này chưa có dự án đang hoạt động.</p>
            {!scope && <WorkspacesWithTasks sessionKey={sessionKey} />}
          </div>
        )}
        {projects.length > 0 && (
          <label className="block max-w-md text-sm font-medium">
            Dự án điều phối
            <select
              value={chosen?.id ?? ''}
              disabled={writing}
              onChange={event => setProjectId(event.target.value)}
              className={selectClassName + ' mt-1 block w-full'}
            >
              <option value="">Chọn dự án</option>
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
