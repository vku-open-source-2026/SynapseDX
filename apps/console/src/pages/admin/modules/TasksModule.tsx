// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, CheckCircle2, Circle, Loader2, Search, Eye, ArrowRight } from 'lucide-react';
import { api } from '../../../lib/api';
import { Button, EmptyState, inputClassName } from '../../../components/ui';
import { Modal } from '../../../components/Modal';
import {
  DecisionPreReviewCard,
  TicketStagePill,
  TicketWorkflowStepper,
} from '../../../components/workspaces/TicketWorkflowTracker';

interface Task {
  id: string;
  projectId: string;
  title: string;
  status: 'todo' | 'doing' | 'done';
  assignee?: string;
  startDate?: string;
  endDate?: string;
  estimateHours?: number;
  createdAt?: string;
  updatedAt?: string;
}

const STAGES = [
  { id: 'todo', label: 'To do', icon: Circle },
  { id: 'doing', label: 'In progress', icon: Loader2 },
  { id: 'done', label: 'Done', icon: CheckCircle2 },
] as const;

export function TasksModule() {
  const client = useQueryClient();
  const [search, setSearch] = useState('');
  const [title, setTitle] = useState('');
  const [project, setProject] = useState('');
  const [assignee, setAssignee] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [offset, setOffset] = useState(0);
  const [selectedTask, setSelectedTask] = useState<Task | null>(null);

  const tasks = useQuery({
    queryKey: ['shared-tasks', offset],
    queryFn: () =>
      api.get<{ items: Task[]; total: number }>(
        `/v1/capabilities/project-tasks?limit=200&offset=${offset}`,
      ),
    retry: false,
  });
  const projects = useQuery({
    queryKey: ['projects'],
    queryFn: () =>
      api.get<{ items: Array<{ id: string; name: string }> }>('/v1/capabilities/projects'),
    retry: false,
  });

  const mutate = async (run: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await run();
      await client.invalidateQueries({ queryKey: ['shared-tasks'] });
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const rows = (tasks.data?.items ?? []).filter((task) =>
    `${task.title} ${task.assignee ?? ''}`.toLowerCase().includes(search.toLowerCase()),
  );

  const projectName = (projectId: string) =>
    projects.data?.items.find((p) => p.id === projectId)?.name ?? 'Project';

  const updateTaskStatus = async (task: Task, status: Task['status']) => {
    await mutate(async () => {
      await api.patch(
        `/v1/capabilities/project-tasks/${encodeURIComponent(task.id)}`,
        { status },
      );
      setSelectedTask((current) =>
        current && current.id === task.id ? { ...current, status } : current,
      );
    });
  };

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-indigo-500">
            Common workspace
          </p>
          <h2 className="mt-1 text-2xl font-semibold text-dx-fg">Task board</h2>
          <p className="mt-1 text-sm text-dx-muted">
            Coordinate tasks across your app team’s projects. Click any task to inspect its flow & Decision Model pre-review.
          </p>
        </div>
        <label className="flex items-center gap-2 rounded-xl border border-dx-line bg-dx-surface px-3 py-2">
          <Search size={16} />
          <input
            aria-label="Search tasks"
            className="bg-transparent text-sm outline-none"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search this page…"
          />
        </label>
      </div>
      <form
        className="flex flex-wrap gap-2 rounded-2xl border border-dx-line bg-dx-surface p-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!project || !title.trim() || busy) return;
          void mutate(async () => {
            await api.post(`/v1/capabilities/projects/${encodeURIComponent(project)}/tasks`, {
              title,
              assignee,
            });
            setTitle('');
          });
        }}
      >
        <input
          aria-label="Task title"
          className={`${inputClassName} min-w-48 flex-1`}
          placeholder="What needs to get done?"
          required
          maxLength={240}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <select
          aria-label="Project"
          className={`${inputClassName} !w-auto`}
          required
          value={project}
          onChange={(e) => setProject(e.target.value)}
        >
          <option value="">Choose project</option>
          {projects.data?.items.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <input
          aria-label="Assignee"
          className={`${inputClassName} !w-40`}
          maxLength={128}
          placeholder="Assignee"
          value={assignee}
          onChange={(e) => setAssignee(e.target.value)}
        />
        <Button variant="primary" disabled={busy || !project}>
          <Plus size={15} /> Add task
        </Button>
      </form>
      {error || tasks.isError || projects.isError ? (
        <p role="alert" className="text-sm text-red-600">
          {error || (tasks.error ?? projects.error)?.message}
        </p>
      ) : null}
      {tasks.isLoading ? (
        <p role="status">Loading tasks…</p>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-dx-line bg-gradient-to-r from-amber-50/60 via-sky-50/50 to-emerald-50/60 px-4 py-2.5 dark:from-amber-950/25 dark:via-sky-950/20 dark:to-emerald-950/25">
            <span className="text-xs font-bold uppercase tracking-wider text-dx-fg">
              Luồng xử lý Task:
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
                            onClick={() => setSelectedTask(task)}
                            className="text-left text-sm font-semibold text-dx-fg hover:text-teal-600"
                          >
                            {task.title}
                          </button>
                          <button
                            type="button"
                            aria-label={`Inspect workflow of ${task.title}`}
                            onClick={() => setSelectedTask(task)}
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

                        <p className="mt-2.5 text-xs text-dx-muted">
                          {projectName(task.projectId)} · {task.assignee || 'Unassigned'}
                        </p>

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
                            onClick={() => setSelectedTask(task)}
                            className="inline-flex items-center gap-1 rounded-md border border-dx-line px-2 py-1 text-[11px] font-medium text-dx-fg hover:bg-dx-subtle"
                          >
                            Flow <ArrowRight size={11} />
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
          message="Create a task in an existing project to get started."
        />
      ) : null}
      <div className="flex items-center justify-end gap-3 text-xs text-dx-muted">
        <span>{tasks.data?.total ?? 0} tasks</span>
        <Button
          variant="ghost"
          disabled={offset === 0 || tasks.isFetching}
          onClick={() => setOffset(Math.max(0, offset - 200))}
        >
          Previous
        </Button>
        <Button
          variant="ghost"
          disabled={offset + 200 >= (tasks.data?.total ?? 0) || tasks.isFetching}
          onClick={() => setOffset(offset + 200)}
        >
          Next
        </Button>
      </div>

      <Modal
        open={Boolean(selectedTask)}
        onClose={() => setSelectedTask(null)}
        title={selectedTask?.title || 'Task workflow'}
        eyebrow={selectedTask ? projectName(selectedTask.projectId) : 'Task'}
        wide
        footer={
          selectedTask ? (
            <div className="flex flex-wrap gap-2">
              {STAGES.map((stage) => (
                <Button
                  key={stage.id}
                  variant={selectedTask.status === stage.id ? 'primary' : 'ghost'}
                  disabled={busy || selectedTask.status === stage.id}
                  onClick={() => void updateTaskStatus(selectedTask, stage.id)}
                >
                  {stage.label}
                </Button>
              ))}
            </div>
          ) : undefined
        }
      >
        {selectedTask ? (
          <div className="space-y-4">
            <TicketWorkflowStepper
              resource="commonTasks"
              record={selectedTask as unknown as Record<string, unknown>}
            />
            <DecisionPreReviewCard
              resource="commonTasks"
              record={{
                ...(selectedTask as unknown as Record<string, unknown>),
                projectName: projectName(selectedTask.projectId),
              }}
              autoEvaluate
            />
            <dl className="grid gap-4 rounded-xl border border-dx-line bg-dx-subtle/40 p-4 sm:grid-cols-2">
              <div>
                <dt className="text-[10px] font-semibold uppercase tracking-wider text-dx-muted">Project</dt>
                <dd className="mt-1 text-sm font-medium">{projectName(selectedTask.projectId)}</dd>
              </div>
              <div>
                <dt className="text-[10px] font-semibold uppercase tracking-wider text-dx-muted">Assignee</dt>
                <dd className="mt-1 text-sm font-medium">{selectedTask.assignee || 'Unassigned'}</dd>
              </div>
              <div>
                <dt className="text-[10px] font-semibold uppercase tracking-wider text-dx-muted">Start / Due</dt>
                <dd className="mt-1 font-mono text-xs">{selectedTask.startDate || '—'} → {selectedTask.endDate || '—'}</dd>
              </div>
              <div>
                <dt className="text-[10px] font-semibold uppercase tracking-wider text-dx-muted">Estimate</dt>
                <dd className="mt-1 font-mono text-xs">
                  {selectedTask.estimateHours !== undefined ? `${selectedTask.estimateHours}h` : '—'}
                </dd>
              </div>
            </dl>
          </div>
        ) : null}
      </Modal>
    </section>
  );
}
