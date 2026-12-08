// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** Projects lane: portfolio, stage gates (HITL) and timesheet-derived capacity. */
import { useWorkspaceText } from "../../../lib/workspace-copy";
import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Plus, ShieldCheck } from 'lucide-react';
import {
  Button,
  Card,
  CardHeader,
  EmptyState,
  Field,
  Pill,
  TableShell,
  Thead,
  Th,
  Td,
  Tr,
  inputClassName,
} from '../../../components/ui';
import { Modal } from '../../../components/Modal';
import { api } from '../../../lib/api';
import { useToastStore } from '../../../stores/toastStore';

interface ProjectGate {
  id: string;
  name?: string;
  order?: number;
  status: string;
}

interface ProjectItem {
  id: string;
  name: string;
  program?: string;
  status?: 'active' | 'completed' | 'archived';
  startDate?: string;
  endDate?: string;
  stage?: number;
  gates?: ProjectGate[];
}
interface CapacityRow {
  name: string;
  hours?: number;
  overAllocated?: boolean;
}

export function ProjectsModule() {
  const uiCopy = useWorkspaceText();
  const queryClient = useQueryClient();
  const push = useToastStore((state) => state.push);

  const projects = useQuery({
    queryKey: ['projects'],
    queryFn: () => api.get<{ items?: ProjectItem[] }>('/v1/capabilities/projects'),
    retry: false,
  });
  const capacity = useQuery({
    queryKey: ['project-capacity'],
    queryFn: () => api.get<{ items?: CapacityRow[] }>('/v1/capabilities/project-capacity'),
    retry: false,
  });

  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [program, setProgram] = useState('');
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(() => new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10));
  const [createBusy, setCreateBusy] = useState(false);
  const [gateBusyId, setGateBusyId] = useState<string | null>(null);
  const [archiveBusyId, setArchiveBusyId] = useState<string | null>(null);

  const archiveProject = async (project: ProjectItem) => {
    if (archiveBusyId) return;
    setArchiveBusyId(project.id);
    try {
      const res = await api.post<{ archivedAssets?: number }>(
        `/v1/capabilities/projects/${encodeURIComponent(project.id)}/archive`,
        { lockFiles: true },
      );
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
      void queryClient.invalidateQueries({ queryKey: ['para-hub'] });
      push(`Đã đóng & lưu trữ "${project.name}" sang [A] Archive (${res.archivedAssets ?? 0} tài sản đi kèm).`);
    } catch (failure) {
      push((failure as Error)?.message || 'Không thể lưu trữ dự án.', 'bad');
    } finally {
      setArchiveBusyId(null);
    }
  };

  const rows = (projects.data?.items ?? []).slice(0, 50);
  const capacityRows = (capacity.data?.items ?? []).slice(0, 50);

  const createProject = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!name.trim() || createBusy) return;
    setCreateBusy(true);
    try {
      await api.post('/v1/capabilities/projects', {
        name: name.trim(),
        program: program.trim() || undefined,
        startDate,
        endDate,
      });
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
      push(`Đã tạo dự án "${name.trim()}".`);
      setName('');
      setProgram('');
      setCreateOpen(false);
    } catch (failure) {
      push((failure as Error)?.message || 'Không thể tạo dự án.', 'bad');
    } finally {
      setCreateBusy(false);
    }
  };

  const addDefaultGate = async (project: ProjectItem) => {
    setGateBusyId(project.id);
    try {
      const nextOrder = (project.gates?.length ?? 0) + 1;
      await api.post(`/v1/capabilities/projects/${encodeURIComponent(project.id)}/gates`, {
        name: `Stage Gate ${nextOrder} · Nghiệm thu`,
        order: nextOrder,
        approverRoles: ['admin', 'moderator'],
      });
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
      push(`Đã thêm Stage Gate ${nextOrder} cho dự án "${project.name}".`);
    } catch (failure) {
      push((failure as Error)?.message || 'Không thể thêm cổng duyệt.', 'bad');
    } finally {
      setGateBusyId(null);
    }
  };

  const submitGateForHitl = async (projectId: string, gateId: string) => {
    setGateBusyId(gateId);
    try {
      await api.post(
        `/v1/capabilities/projects/${encodeURIComponent(projectId)}/gates/${encodeURIComponent(gateId)}/submit`,
        {},
      );
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
      void queryClient.invalidateQueries({ queryKey: ['approvals'] });
      push('Đã gửi Stage Gate sang cổng phê duyệt HITL.');
    } catch (failure) {
      push((failure as Error)?.message || 'Không thể gửi duyệt cổng dự án.', 'bad');
    } finally {
      setGateBusyId(null);
    }
  };

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">{uiCopy("CAPABILITY MODULE")}</p>
          <h2 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-dx-fg">
            {uiCopy("Projects and portfolio")}
          </h2>
          <p className="text-sm text-slate-500 dark:text-dx-muted">
            {uiCopy("Dependencies reject cycles, stage gates use HITL and capacity is derived from approved timesheets.")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={
              typeof window !== 'undefined' && window.location.pathname.startsWith('/workspace')
                ? '?section=tasks'
                : '#tasks'
            }
            className="rounded-lg border border-dx-line bg-dx-surface px-3 py-1.5 text-xs font-semibold text-dx-fg hover:bg-dx-subtle"
          >
            {uiCopy("Bảng Công việc ↗")}
          </a>
          <a
            href={
              typeof window !== 'undefined' && window.location.pathname.startsWith('/workspace')
                ? '?section=forms'
                : '/admin/approvals'
            }
            className="rounded-lg border border-dx-line bg-dx-surface px-3 py-1.5 text-xs font-semibold text-dx-fg hover:bg-dx-subtle"
          >
            {uiCopy("Cổng duyệt HITL ↗")}
          </a>
          <Button variant="primary" onClick={() => setCreateOpen(true)}>
            <Plus size={14} /> {" "}{uiCopy("Tạo dự án mới")}
          </Button>
        </div>
      </div>

      <Card className="overflow-hidden">
        {projects.isLoading ? (
          <div className="grid gap-3 px-5 py-6">
            <div className="h-12 animate-pulse rounded-xl bg-slate-100" />
          </div>
        ) : projects.isError ? (
          <div className="px-5 py-6">
            <EmptyState
              title={uiCopy("Projects could not be loaded")}
              message={(projects.error as Error)?.message || uiCopy("The capability service did not respond.")}
              action={<Button variant="primary" onClick={() => void projects.refetch()}>{uiCopy("Retry")}</Button>}
            />
          </div>
        ) : rows.length === 0 ? (
          <div className="px-5 py-6">
            <EmptyState
              title={uiCopy("No projects yet")}
              message={uiCopy("Create a program to start tracking the portfolio.")}
              action={
                <Button variant="primary" onClick={() => setCreateOpen(true)}>
                  <Plus size={14} /> {" "}{uiCopy("Tạo dự án đầu tiên")}
                </Button>
              }
            />
          </div>
        ) : (
          <TableShell>
            <Thead>
              <Th>{uiCopy("Project")}</Th>
              <Th>{uiCopy("Dates")}</Th>
              <Th>{uiCopy("Stage Gates (HITL)")}</Th>
              <Th>{uiCopy("Stage")}</Th>
            </Thead>
            <tbody>
              {rows.map((project) => {
                const gates = project.gates ?? [];
                const gatePending = gates.some((gate) => gate.status !== 'approved');
                const gateLabel = gates.length === 0 ? 'No gates' : gatePending ? 'HITL pending' : 'Approved';
                return (
                  <Tr key={project.id}>
                    <Td>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="truncate font-semibold text-slate-900 dark:text-dx-fg">{project.name}</p>
                          <Pill tone={project.status === 'archived' || project.status === 'completed' ? 'ok' : 'neutral'}>
                            {project.status === 'archived' ? 'Archive WORM' : project.status || 'active'}
                          </Pill>
                        </div>
                        <p className="text-xs text-slate-400">{project.program || 'portfolio'}</p>
                      </div>
                    </Td>
                    <Td className="font-mono text-xs">
                      {project.startDate?.slice(0, 10) || '—'} → {project.endDate?.slice(0, 10) || '—'}
                    </Td>
                    <Td>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Pill tone={gates.length === 0 ? 'neutral' : gatePending ? 'warn' : 'ok'}>{gateLabel}</Pill>
                        {gates
                          .filter((g) => g.status === 'pending' || g.status === 'rejected')
                          .map((g) => (
                            <button
                              key={g.id}
                              type="button"
                              disabled={gateBusyId === g.id}
                              onClick={() => void submitGateForHitl(project.id, g.id)}
                              className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"
                            >
                              <ShieldCheck size={11} /> {" "}{uiCopy("Gửi duyệt")}{" "} {g.name || 'Gate'}
                            </button>
                          ))}
                        <button
                          type="button"
                          disabled={gateBusyId === project.id}
                          onClick={() => void addDefaultGate(project)}
                          className="inline-flex items-center gap-1 rounded-lg border border-dx-line px-2 py-0.5 text-[11px] font-medium text-dx-muted hover:text-dx-fg"
                        >
                          <Plus size={11} /> {" "}{uiCopy("Thêm Gate")}
                        </button>
                      </div>
                    </Td>
                    <Td className="font-mono text-xs">
                      <div className="flex items-center gap-2">
                        <span>{project.stage || 1}</span>
                        {project.status !== 'archived' ? (
                          <button
                            type="button"
                            disabled={archiveBusyId === project.id}
                            onClick={() => void archiveProject(project)}
                            className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
                            title={uiCopy("Đóng dự án & chuyển toàn bộ tài sản sang [A] Archive WORM")}
                          >
                            <Archive size={11} /> {" "}{uiCopy("Archive")}
                          </button>
                        ) : null}
                      </div>
                    </Td>
                  </Tr>
                );
              })}
            </tbody>
          </TableShell>
        )}
      </Card>

      <Card className="overflow-hidden">
        <CardHeader eyebrow="CAPACITY" title={uiCopy("Allocation")} description={uiCopy("Approved timesheet hours per person.")} />
        {capacity.isLoading ? (
          <div className="grid gap-3 px-5 py-6">
            <div className="h-12 animate-pulse rounded-xl bg-slate-100" />
          </div>
        ) : capacity.isError ? (
          <div className="px-5 py-6">
            <EmptyState
              title={uiCopy("Capacity could not be loaded")}
              message={(capacity.error as Error)?.message}
              action={
                <Button variant="primary" onClick={() => void capacity.refetch()}>
                  {uiCopy("Retry")}
                </Button>
              }
            />
          </div>
        ) : capacityRows.length === 0 ? (
          <div className="px-5 pb-6 text-sm text-slate-500">{uiCopy("No approved timesheets yet.")}</div>
        ) : (
          <TableShell>
            <Thead>
              <Th>{uiCopy("Person")}</Th>
              <Th>{uiCopy("Approved hours")}</Th>
              <Th>{uiCopy("Signal")}</Th>
            </Thead>
            <tbody>
              {capacityRows.map((row, index) => (
                <Tr key={index}>
                  <Td className="font-medium text-slate-800 dark:text-dx-fg">{row.name}</Td>
                  <Td className="font-mono text-xs">{row.hours ?? 0}h</Td>
                  <Td>
                    <Pill tone={row.overAllocated ? 'bad' : 'ok'}>
                      {row.overAllocated ? 'Over-allocated' : 'Within capacity'}
                    </Pill>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </TableShell>
        )}
      </Card>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title={uiCopy("Tạo dự án mới")} eyebrow="PROJECTS">
        <form onSubmit={createProject} className="grid gap-3">
          <Field label={uiCopy("Tên dự án")} required>
            <input
              className={inputClassName}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={uiCopy("vd: Nâng cấp trạm bơm tiêu úng An Cựu")}
              required
              autoFocus
            />
          </Field>
          <Field label={uiCopy("Chương trình / Mảng")}>
            <input
              className={inputClassName}
              value={program}
              onChange={(e) => setProgram(e.target.value)}
              placeholder={uiCopy("vd: Hạ tầng đô thị Huế 2026")}
            />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={uiCopy("Ngày bắt đầu")} required>
              <input type="date" className={inputClassName} value={startDate} onChange={(e) => setStartDate(e.target.value)} required />
            </Field>
            <Field label={uiCopy("Ngày kết thúc")} required>
              <input type="date" className={inputClassName} value={endDate} onChange={(e) => setEndDate(e.target.value)} required />
            </Field>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setCreateOpen(false)}>
              {uiCopy("Hủy")}
            </Button>
            <Button variant="primary" type="submit" disabled={createBusy || !name.trim()}>
              {createBusy ? 'Đang tạo…' : 'Tạo dự án'}
            </Button>
          </div>
        </form>
      </Modal>
    </section>
  );
}
