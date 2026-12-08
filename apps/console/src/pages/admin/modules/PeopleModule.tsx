// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** People lane: directory linked to verified IAM subjects and KPI progress. */
import { useWorkspaceText } from "../../../lib/workspace-copy";
import { useMemo, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, CheckCircle2, Clock, Plus, Search, Send, Sparkles, Users } from 'lucide-react';
import { Card, EmptyState, Field, Pill, SmallButton, TableShell, Thead, Th, Td, Tr, CardHeader, Button, inputClassName, selectClassName } from '../../../components/ui';
import { formatApiError } from '../../../lib/httpClient';
import { Modal } from '../../../components/Modal';
import { ScheduleTimeline } from '../../../components/ScheduleTimeline';
import { api } from '../../../lib/api';
import { useToastStore } from '../../../stores/toastStore';
import {
  assigneeLabel,
  buildOperatorOptions,
  groupTasksByAssignee,
  matchesAssignee,
  roleLabel,
  summarizeAssignees,
  type CityUserRecord,
  type DirectoryPerson,
} from '../../../lib/operatorDirectory';

interface Kpi {
  id?: string;
  name: string;
  period?: string;
  progress?: number;
  latestValue?: number | null;
  target?: number;
}
interface TimesheetItem {
  id: string;
  personId: string;
  period: string;
  status: string;
  entries?: Array<{ date: string; hours: number; note?: string }>;
  approvalId?: string;
}
interface TaskHistoryEntry {
  at: string;
  by: string;
  action: string;
  from?: string;
  to?: string;
  note?: string;
}
interface Task {
  id: string;
  projectId?: string;
  title: string;
  status: string;
  assignee?: string;
  incidentId?: string;
  assetId?: string;
  assetName?: string;
  location?: string;
  latitude?: number;
  longitude?: number;
  startDate?: string;
  endDate?: string;
  estimateHours?: number;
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

function taskContext(task: Task): string {
  return [
    task.incidentId ? `Incident ${task.incidentId}` : '',
    task.assetName || task.assetId ? `Tài sản: ${task.assetName || task.assetId}` : '',
    task.location || '',
  ].filter(Boolean).join(' · ');
}

export function PeopleModule() {
  const uiCopy = useWorkspaceText();
  const queryClient = useQueryClient();
  const push = useToastStore((state) => state.push);
  const people = useQuery({
    queryKey: ['people'],
    queryFn: () => api.get<{ items?: DirectoryPerson[] }>('/v1/capabilities/people'),
    retry: false,
  });
  const kpis = useQuery({
    queryKey: ['kpis'],
    queryFn: () => api.get<{ items?: Kpi[] }>('/v1/capabilities/kpis'),
    retry: false,
  });
  const [query, setQuery] = useState('');
  const [checkinKpi, setCheckinKpi] = useState<Kpi | null>(null);
  const [checkinValue, setCheckinValue] = useState('');
  const [checkinNote, setCheckinNote] = useState('');
  const [checkinBusy, setCheckinBusy] = useState(false);

  const [createKpiOpen, setCreateKpiOpen] = useState(false);
  const [kpiName, setKpiName] = useState('');
  const [kpiPeriod, setKpiPeriod] = useState('2026-Q4');
  const [kpiStart, setKpiStart] = useState('0');
  const [kpiTarget, setKpiTarget] = useState('100');
  const [kpiUnit, setKpiUnit] = useState('%');
  const [kpiCreateBusy, setKpiCreateBusy] = useState(false);

  const [createPersonOpen, setCreatePersonOpen] = useState(false);
  const [personSubject, setPersonSubject] = useState('');
  const [personName, setPersonName] = useState('');
  const [personEmail, setPersonEmail] = useState('');
  const [personTitle, setPersonTitle] = useState('');
  const [personManager, setPersonManager] = useState('');
  const [personBusy, setPersonBusy] = useState(false);

  const [createTsOpen, setCreateTsOpen] = useState(false);
  const [tsPersonId, setTsPersonId] = useState('');
  const [tsPeriod, setTsPeriod] = useState('2026-12');
  const [tsDate, setTsDate] = useState('2026-12-05');
  const [tsHours, setTsHours] = useState('8');
  const [tsNote, setTsNote] = useState('');
  const [tsBusy, setTsBusy] = useState(false);
  const [tsActionBusyId, setTsActionBusyId] = useState<string | null>(null);

  const timesheets = useQuery({
    queryKey: ['timesheets'],
    queryFn: () => api.get<{ items?: TimesheetItem[] }>('/v1/capabilities/timesheets'),
    retry: false,
  });

  const personRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (people.data?.items ?? [])
      .filter((person) => !person.role || !['citizen', 'viewer'].includes(person.role.toLowerCase()))
      .filter((person) =>
        q ? `${person.name || ''} ${person.email || ''} ${person.subject || ''} ${person.title || ''} ${person.role || ''} ${person.manager || ''}`.toLowerCase().includes(q) : true,
      )
      .slice(0, 50);
  }, [people.data, query]);
  const kpiRows = (kpis.data?.items ?? []).slice(0, 50);

  const tasks = useQuery({
    queryKey: ['people-member-tasks'],
    queryFn: () =>
      api.get<{ items: Task[]; total: number }>('/v1/capabilities/project-tasks?limit=200&offset=0'),
    retry: false,
    staleTime: 30_000,
  });
  // Organization member directory (domain-agnostic Tier-2 directory).
  const orgMembersQuery = useQuery({
    queryKey: ['people-org-directory'],
    queryFn: () =>
      api.get<{ members?: Array<{ subject: string; email?: string; displayName?: string; roles?: string[] }> }>(
        '/v1/capabilities/chat/directory',
      ),
    retry: false,
    staleTime: 60_000,
  });
  const cityOperators = useMemo(
    () => ({
      data: {
        items: (orgMembersQuery.data?.members ?? []).map((m) => ({
          id: m.subject,
          data: { id: m.subject, name: m.displayName || m.email || m.subject, email: m.email, role: m.roles?.[0] },
        })) as CityUserRecord[],
      },
    }),
    [orgMembersQuery.data],
  );
  const [scheduleMember, setScheduleMember] = useState('all');
  const [expandedTask, setExpandedTask] = useState<string | null>(null);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [suggestResult, setSuggestResult] = useState<SuggestResponse | null>(null);
  const [suggestError, setSuggestError] = useState<string | null>(null);
  const [suggestBusy, setSuggestBusy] = useState(false);

  const operatorOptions = useMemo(
    () => buildOperatorOptions(people.data?.items ?? [], cityOperators.data?.items ?? []),
    [people.data, cityOperators.data],
  );
  const memberStats = useMemo(
    () => summarizeAssignees(tasks.data?.items ?? [], operatorOptions),
    [tasks.data, operatorOptions],
  );

  const scheduleTasks = useMemo(() => {
    const items = (scheduleMember === 'all' ? (tasks.data?.items ?? []) : (tasks.data?.items ?? []).filter((t) => matchesAssignee(t.assignee || '', memberStats.find((entry) => entry.value === scheduleMember)?.aliases || [scheduleMember]))).filter((t) => t.startDate || t.endDate);
    const times = items.flatMap((t) => [t.startDate, t.endDate].filter(Boolean).map((v) => Date.parse(v as string))).filter(Number.isFinite);
    if (!times.length) return { items: [], min: 0, max: 0 };
    const min = Math.min(...times);
    return { items: [...items].sort((a, b) => String(a.endDate || '').localeCompare(String(b.endDate || ''))), min, max: Math.max(...times, min + 86400000) };
  }, [tasks.data, scheduleMember, memberStats]);

  const scheduleGroups = useMemo(
    () => groupTasksByAssignee(scheduleTasks.items, operatorOptions),
    [scheduleTasks, operatorOptions],
  );

  const runSuggest = async () => {
    setSuggestBusy(true);
    setSuggestResult(null);
    setSuggestError(null);
    try {
      const result = await api.post<SuggestResponse>('/v1/capabilities/tasks/suggest-operator', {});
      setSuggestResult(result);
    } catch (failure) {
      setSuggestError(formatApiError(failure, 'Không thể phân tích tải operator.'));
    } finally {
      setSuggestBusy(false);
    }
  };

  const handleCreatePerson = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!personSubject.trim() || !personName.trim() || personBusy) return;
    setPersonBusy(true);
    try {
      await api.post('/v1/capabilities/people', {
        subject: personSubject.trim(),
        name: personName.trim(),
        ...(personEmail.trim() ? { email: personEmail.trim() } : {}),
        ...(personTitle.trim() ? { title: personTitle.trim() } : {}),
        ...(personManager.trim() ? { manager: personManager.trim() } : {}),
      });
      void queryClient.invalidateQueries({ queryKey: ['people'] });
      push(`Đã thêm nhân sự "${personName.trim()}".`);
      setPersonSubject('');
      setPersonName('');
      setPersonEmail('');
      setPersonTitle('');
      setCreatePersonOpen(false);
    } catch (failure) {
      push(formatApiError(failure, 'Không thể tạo hồ sơ nhân sự.'), 'bad');
    } finally {
      setPersonBusy(false);
    }
  };

  const handleCreateTimesheet = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const targetPersonId = tsPersonId || personRows[0]?.id || '';
    if (!targetPersonId || !tsPeriod.trim() || tsBusy) return;
    setTsBusy(true);
    try {
      await api.post('/v1/capabilities/timesheets', {
        personId: targetPersonId,
        period: tsPeriod.trim(),
        entries: [{ date: tsDate, hours: Number(tsHours) || 8, ...(tsNote.trim() ? { note: tsNote.trim() } : {}) }],
      });
      void queryClient.invalidateQueries({ queryKey: ['timesheets'] });
      push(`Đã tạo bảng chấm công kỳ ${tsPeriod.trim()}.`);
      setCreateTsOpen(false);
      setTsNote('');
    } catch (failure) {
      push(formatApiError(failure, 'Không thể tạo bảng chấm công.'), 'bad');
    } finally {
      setTsBusy(false);
    }
  };

  const handleSubmitTimesheet = async (id: string) => {
    setTsActionBusyId(id);
    try {
      await api.post(`/v1/capabilities/timesheets/${encodeURIComponent(id)}/submit`, {});
      void queryClient.invalidateQueries({ queryKey: ['timesheets'] });
      push('Đã gửi bảng chấm công qua cổng duyệt HITL.');
    } catch (failure) {
      push(formatApiError(failure, 'Không thể gửi duyệt timesheet.'), 'bad');
    } finally {
      setTsActionBusyId(null);
    }
  };

  const handleDecideTimesheet = async (id: string, decision: 'approve' | 'reject') => {
    setTsActionBusyId(id);
    try {
      await api.post(`/v1/capabilities/timesheets/${encodeURIComponent(id)}/decide`, { decision });
      void queryClient.invalidateQueries({ queryKey: ['timesheets'] });
      push(decision === 'approve' ? 'Đã phê duyệt timesheet.' : 'Đã từ chối timesheet.');
    } catch (failure) {
      push(formatApiError(failure, 'Không thể quyết định timesheet.'), 'bad');
    } finally {
      setTsActionBusyId(null);
    }
  };

  return (
    <section className="space-y-4">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">{uiCopy("CAPABILITY MODULE")}</p>
        <h2 className="text-lg font-semibold tracking-tight text-slate-900">{uiCopy("People, goals and timesheets")}</h2>
        <p className="text-sm text-slate-500">{uiCopy("Directory entries link to verified IAM subjects; KPI progress comes only from check-ins.")}</p>
        <label className="mt-3 flex max-w-md items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2">
          <Search size={15} className="text-slate-400" />
          <input
            aria-label={uiCopy("Search people")}
            className="w-full bg-transparent text-sm outline-none"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={uiCopy("Search name, email, title, manager…")}
          />
        </label>
      </div>

      {(people.isError || kpis.isError) ? (
        <Card className="p-5">
          <p role="alert" className="text-sm text-red-600">
            {(people.error as Error)?.message || (kpis.error as Error)?.message || 'Không tải được dữ liệu people/KPI.'}
          </p>
          <div className="mt-2 flex gap-2">
            <Button variant="primary" onClick={() => { void people.refetch(); void kpis.refetch(); }}>{uiCopy("Retry")}</Button>
          </div>
        </Card>
      ) : null}
      <div className="grid gap-4 xl:grid-cols-2">
        <Card className="overflow-hidden">
          <CardHeader
            eyebrow="DIRECTORY"
            title={uiCopy("People")}
            actions={
              <Button variant="ghost" onClick={() => setCreatePersonOpen(true)}>
                <Plus size={13} /> {" "}{uiCopy("Thêm nhân sự")}
              </Button>
            }
          />
          {people.isLoading ? (
            <div className="grid gap-3 px-5 py-6"><div className="h-12 animate-pulse rounded-xl bg-slate-100" /></div>
          ) : personRows.length === 0 ? (
            <div className="px-5 pb-6"><EmptyState title={query ? uiCopy("No people match this filter") : uiCopy("No people linked yet")} message={query ? uiCopy("Try a different search.") : uiCopy("Link directory entries to verified Tier-1 IAM subjects.")} action={query ? <Button variant="ghost" onClick={() => setQuery('')}>{uiCopy("Clear search")}</Button> : undefined} /></div>
          ) : (
            <TableShell>
              <Thead>
                <Th>{uiCopy("Person")}</Th>
                <Th>{uiCopy("Manager")}</Th>
                <Th>{uiCopy("Title")}</Th>
                <Th>{uiCopy("Role")}</Th>
              </Thead>
              <tbody>
                {personRows.map((person, index) => (
                  <Tr key={person.id ?? index}>
                    <Td>
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-slate-900">{person.name}</p>
                        <p className="truncate text-xs text-slate-400">{person.email || person.subject}</p>
                      </div>
                    </Td>
                    <Td className="font-mono text-xs">{person.manager || '—'}</Td>
                    <Td>{person.title || '—'}</Td>
                    <Td>{roleLabel(person.role || person.title)}</Td>
                  </Tr>
                ))}
              </tbody>
            </TableShell>
          )}
        </Card>

        <Card className="overflow-hidden">
          <CardHeader
            eyebrow="KPIS"
            title={uiCopy("Goal progress")}
            actions={
              <Button variant="ghost" onClick={() => setCreateKpiOpen(true)}>
                <Plus size={13} /> {" "}{uiCopy("Tạo KPI")}
              </Button>
            }
          />
          {kpis.isLoading ? (
            <div className="grid gap-3 px-5 py-6"><div className="h-12 animate-pulse rounded-xl bg-slate-100" /></div>
          ) : kpiRows.length === 0 ? (
            <div className="px-5 pb-6"><EmptyState title={uiCopy("No KPI check-ins yet")} message={uiCopy("Check-ins close the progress loop for each goal.")} /></div>
          ) : (
            <TableShell>
              <Thead>
                <Th>KPI</Th>
                <Th>{uiCopy("Value")}</Th>
                <Th>{uiCopy("Progress")}</Th>
                <Th />
              </Thead>
              <tbody>
                {kpiRows.map((kpi, index) => {
                  const pct = Math.max(0, Math.min(100, Math.round((kpi.progress || 0) * 100)));
                  const tone = pct >= 100 ? 'ok' : pct >= 50 ? 'warn' : 'neutral';
                  return (
                    <Tr key={kpi.id ?? index}>
                      <Td>
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-slate-900 dark:text-dx-fg">{kpi.name}</p>
                          <p className="text-xs text-slate-400">{kpi.period || ''}</p>
                        </div>
                      </Td>
                      <Td className="font-mono text-xs">{kpi.latestValue ?? '—'} / {kpi.target ?? '—'}</Td>
                      <Td>
                        <div className="flex items-center gap-2">
                          <div className="h-2 w-24 overflow-hidden rounded-full bg-slate-100">
                            <div className="h-full rounded-full bg-blue-600" style={{ width: `${pct}%` }} />
                          </div>
                          <Pill tone={tone}>{pct}%</Pill>
                        </div>
                      </Td>
                      <Td>
                        {kpi.id ? (
                          <button
                            type="button"
                            onClick={() => {
                              setCheckinKpi(kpi);
                              setCheckinValue(kpi.latestValue != null ? String(kpi.latestValue) : '');
                              setCheckinNote('');
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"
                          >
                            <CheckCircle2 size={11} /> {" "}{uiCopy("Check-in")}
                          </button>
                        ) : null}
                      </Td>
                    </Tr>
                  );
                })}
              </tbody>
            </TableShell>
          )}
        </Card>
      </div>

      <Card className="p-5">
        <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-teal-600">
          <Users size={12} /> {" "}{uiCopy("Quản lý thành viên · Manager/Admin")}
        </p>
        <h3 className="mt-1 text-base font-semibold">{uiCopy("Ai đang làm gì")}</h3>
        <p className="mt-1 text-sm text-slate-500">{uiCopy("Trạng thái mỗi task luôn kèm assignee; đổi assignee được ghi lịch sử trong chi tiết task.")}</p>
        {tasks.isLoading ? (
          <div className="mt-3 h-12 animate-pulse rounded-xl bg-slate-100" />
        ) : tasks.isError ? (
          <p role="alert" className="mt-3 text-sm text-red-600">
            {(tasks.error as Error).message}
            <Button variant="ghost" onClick={() => void tasks.refetch()}>{uiCopy("Retry")}</Button>
          </p>
        ) : memberStats.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">{uiCopy("Chưa có task nào.")}</p>
        ) : (
          <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {memberStats.map((entry) => (
              <div key={entry.value} className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                <div className="flex items-center gap-2">
                  <p className="truncate text-sm font-semibold text-slate-900">{entry.label}</p>
                  <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-teal-700 dark:bg-teal-950 dark:text-teal-300">
                    {roleLabel(entry.role)}
                  </span>
                </div>
                <p className="mt-1 font-mono text-xs text-slate-500">
                  {entry.total} {" "}{uiCopy("tasks ·")}{" "} {entry.todo} {" "}{uiCopy("todo ·")}{" "} {entry.doing} {" "}{uiCopy("doing ·")}{" "} {entry.done} {" "}{uiCopy("done · ~")}{entry.hours}h{entry.overdue ? ` · ${entry.overdue} quá hạn` : ''}
                </p>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200">
                  <div className="h-full rounded-full bg-gradient-to-r from-amber-500 via-sky-500 to-emerald-500" style={{ width: `${entry.total ? Math.round((entry.done / entry.total) * 100) : 0}%` }} />
                </div>
                <div className="mt-2 space-y-1">
                  {entry.tasks.slice(0, 5).map((task) => (
                    <div key={task.id}>
                      <button
                        type="button"
                        onClick={() => setExpandedTask(expandedTask === task.id ? null : task.id)}
                        className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-left text-xs hover:bg-white"
                      >
                        <span className="truncate font-medium">{task.title}</span>
                        <span className="shrink-0 font-mono text-[11px] text-slate-500">{task.status} · {assigneeLabel(task.assignee, operatorOptions)}</span>
                      </button>
                      {expandedTask === task.id ? (
                        <div className="ml-2 rounded-lg border-l-2 border-teal-300 bg-white p-2 text-[11px]">
                          {taskContext(task) ? <p className="mb-1 text-teal-700">{taskContext(task)}</p> : null}
                          {(task.history || []).length === 0 ? (
                            <p className="text-slate-500">{uiCopy("Chưa có lịch sử.")}</p>
                          ) : (
                            <ol className="space-y-1">
                              {[...(task.history || [])].reverse().map((h, i) => (
                                <li key={`${h.at}-${i}`} className="text-slate-600">
                                  <span className="font-semibold">{h.action === 'assignee' ? `Đổi assignee: ${assigneeLabel(h.from, operatorOptions)} → ${assigneeLabel(h.to, operatorOptions)}` : h.action === 'status' ? `Đổi trạng thái: ${h.from} → ${h.to}` : h.action === 'create' ? `Tạo task${h.note ? ` · ${h.note}` : ''}` : uiCopy("Cập nhật")}</span>
                                  <span className="block font-mono text-[10px] text-slate-400">{h.at} · {h.by}</span>
                                </li>
                              ))}
                            </ol>
                          )}
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card className="p-5">
        <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-teal-600">
          <CalendarDays size={12} /> {" "}{uiCopy("Lịch operator")}
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <select
            aria-label={uiCopy("Chọn thành viên xem lịch")}
            className={`${selectClassName} w-56`}
            value={scheduleMember}
            onChange={(e) => setScheduleMember(e.target.value)}
          >
            <option value="all">{uiCopy("Tất cả thành viên")}</option>
            {memberStats.map((entry) => (
              <option key={entry.value} value={entry.value}>{entry.label} · {roleLabel(entry.role)}</option>
            ))}
          </select>
          <span className="text-xs text-slate-500">{uiCopy("Mỗi hàng một operator, cột là ngày; task trùng thời gian xếp thành nhiều làn.")}</span>
        </div>
        <ScheduleTimeline groups={scheduleGroups} />
      </Card>

      <Card className="p-5">
        <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-teal-600">
          <Sparkles size={12} /> {" "}{uiCopy("AI gợi ý operator")}
        </p>
        <h3 className="mt-1 text-base font-semibold">{uiCopy("Phân tích tải và đề xuất người nhận task")}</h3>
        <p className="mt-1 text-sm text-slate-500">{uiCopy("Ưu tiên người ít việc active, ít giờ ước tính, không quá hạn. Manager/admin quyết định cuối.")}</p>
        <div className="mt-3">
          {!suggestOpen ? (
            <Button variant="primary" onClick={() => { setSuggestOpen(true); void runSuggest(); }}>
              <Sparkles size={14} /> {" "}{uiCopy("Phân tích & gợi ý")}
            </Button>
          ) : suggestBusy ? (
            <p role="status" className="text-sm">{uiCopy("Đang phân tích…")}</p>
          ) : suggestError ? (
            <div role="alert" className="space-y-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
              <p>{suggestError}</p>
              <Button variant="ghost" onClick={() => void runSuggest()}>{uiCopy("Thử lại")}</Button>
            </div>
          ) : suggestResult ? (
            <div className="space-y-2">
              {suggestResult.suggestions.map((suggestion, index) => (
                <div key={suggestion.assignee} className="rounded-xl border border-slate-200 p-3">
                  <p className="text-sm font-semibold">#{index + 1} {suggestion.label} <span className="font-mono text-xs text-slate-400">({suggestion.assignee})</span></p>
                  <p className="mt-1 text-xs text-slate-500">{suggestion.reason} {" "}{uiCopy("· score")}{" "} {suggestion.score}</p>
                </div>
              ))}
              <p className="text-[11px] text-slate-400">{suggestResult.note} {" "}{uiCopy("· model")}{" "} {suggestResult.model}</p>
              <Button variant="ghost" onClick={() => { setSuggestOpen(false); setSuggestResult(null); }}>{uiCopy("Đóng")}</Button>
            </div>
          ) : (
            <div className="flex gap-2">
              <Button variant="primary" onClick={() => void runSuggest()}>{uiCopy("Phân tích lại")}</Button>
              <Button variant="ghost" onClick={() => setSuggestOpen(false)}>{uiCopy("Đóng")}</Button>
            </div>
          )}
        </div>
      </Card>

      <Modal
        open={Boolean(checkinKpi)}
        onClose={() => setCheckinKpi(null)}
        title={checkinKpi ? `Check-in KPI · ${checkinKpi.name}` : uiCopy("Check-in KPI")}
        eyebrow={uiCopy("KPI CHECK-IN")}
      >
        <form
          onSubmit={async (event: FormEvent<HTMLFormElement>) => {
            event.preventDefault();
            if (!checkinKpi?.id || checkinBusy) return;
            setCheckinBusy(true);
            try {
              await api.post(`/v1/capabilities/kpis/${encodeURIComponent(checkinKpi.id)}/checkins`, {
                value: Number(checkinValue),
                note: checkinNote.trim() || undefined,
              });
              void queryClient.invalidateQueries({ queryKey: ['kpis'] });
              push(`Đã ghi nhận check-in KPI "${checkinKpi.name}".`);
              setCheckinKpi(null);
            } catch (failure) {
              push((failure as Error)?.message || 'Không thể lưu check-in KPI.', 'bad');
            } finally {
              setCheckinBusy(false);
            }
          }}
          className="grid gap-3"
        >
          <Field label={`Giá trị mới (Mục tiêu: ${checkinKpi?.target ?? '—'})`} required>
            <input
              type="number"
              step="any"
              className={inputClassName}
              value={checkinValue}
              onChange={(e) => setCheckinValue(e.target.value)}
              required
              autoFocus
            />
          </Field>
          <Field label={uiCopy("Ghi chú tiến độ")}>
            <input
              className={inputClassName}
              value={checkinNote}
              onChange={(e) => setCheckinNote(e.target.value)}
              placeholder={uiCopy("vd: Đã hoàn tất 3/4 hạng mục")}
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setCheckinKpi(null)}>{uiCopy("Hủy")}</Button>
            <Button variant="primary" type="submit" disabled={checkinBusy || !checkinValue.trim()}>
              {checkinBusy ? 'Đang lưu…' : 'Lưu Check-in'}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal open={createKpiOpen} onClose={() => setCreateKpiOpen(false)} title={uiCopy("Tạo KPI mục tiêu mới")} eyebrow="KPIS">
        <form
          onSubmit={async (event: FormEvent<HTMLFormElement>) => {
            event.preventDefault();
            if (!kpiName.trim() || kpiCreateBusy) return;
            setKpiCreateBusy(true);
            try {
              await api.post('/v1/capabilities/kpis', {
                name: kpiName.trim(),
                period: kpiPeriod.trim() || '2026-Q4',
                start: Number(kpiStart),
                target: Number(kpiTarget),
                unit: kpiUnit.trim() || undefined,
              });
              void queryClient.invalidateQueries({ queryKey: ['kpis'] });
              push(`Đã tạo KPI "${kpiName.trim()}".`);
              setKpiName('');
              setCreateKpiOpen(false);
            } catch (failure) {
              push((failure as Error)?.message || 'Không thể tạo KPI.', 'bad');
            } finally {
              setKpiCreateBusy(false);
            }
          }}
          className="grid gap-3"
        >
          <Field label={uiCopy("Tên KPI")} required>
            <input
              className={inputClassName}
              value={kpiName}
              onChange={(e) => setKpiName(e.target.value)}
              placeholder={uiCopy("vd: Tỷ lệ xử lý sự cố hạ tầng đúng SLA")}
              required
              autoFocus
            />
          </Field>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={uiCopy("Kỳ đánh giá")} required>
              <input className={inputClassName} value={kpiPeriod} onChange={(e) => setKpiPeriod(e.target.value)} required />
            </Field>
            <Field label={uiCopy("Bắt đầu")} required>
              <input type="number" step="any" className={inputClassName} value={kpiStart} onChange={(e) => setKpiStart(e.target.value)} required />
            </Field>
            <Field label={uiCopy("Mục tiêu")} required>
              <input type="number" step="any" className={inputClassName} value={kpiTarget} onChange={(e) => setKpiTarget(e.target.value)} required />
            </Field>
          </div>
          <Field label={uiCopy("Đơn vị")}>
            <input className={inputClassName} value={kpiUnit} onChange={(e) => setKpiUnit(e.target.value)} placeholder={uiCopy("%, giờ, hồ sơ...")} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setCreateKpiOpen(false)}>{uiCopy("Hủy")}</Button>
            <Button variant="primary" type="submit" disabled={kpiCreateBusy || !kpiName.trim()}>
              {kpiCreateBusy ? 'Đang tạo…' : uiCopy("Tạo KPI")}
            </Button>
          </div>
        </form>
      </Modal>
      <Card className="overflow-hidden">
        <CardHeader
          eyebrow={uiCopy("TIMESHEETS · HITL APPROVAL")}
          title={uiCopy("Chấm công & Phê duyệt giờ công")}
          description={uiCopy("Nhân sự khai báo chấm công hàng tháng và gửi duyệt HITL (tách bạch người nộp và người duyệt).")}
          actions={
            <Button variant="primary" disabled={personRows.length === 0} onClick={() => setCreateTsOpen(true)}>
              <Plus size={13} /> {" "}{uiCopy("Khai báo chấm công")}
            </Button>
          }
        />
        {timesheets.isLoading ? (
          <div className="px-5 py-6"><div className="h-12 animate-pulse rounded-xl bg-slate-100" /></div>
        ) : (timesheets.data?.items ?? []).length === 0 ? (
          <div className="px-5 py-6 text-xs text-slate-500">
            {uiCopy("Chưa có bảng chấm công nào. Bấm &ldquo;Khai báo chấm công&rdquo; để bắt đầu.")}
          </div>
        ) : (
          <TableShell>
            <Thead>
              <Th>{uiCopy("Nhân sự")}</Th>
              <Th>{uiCopy("Kỳ (Period)")}</Th>
              <Th>{uiCopy("Tổng giờ")}</Th>
              <Th>{uiCopy("Trạng thái")}</Th>
              <Th>{uiCopy("Thao tác")}</Th>
            </Thead>
            <tbody>
              {(timesheets.data?.items ?? []).slice(0, 20).map((ts) => {
                const person = (people.data?.items ?? []).find((p) => p.id === ts.personId);
                const totalHours = (ts.entries ?? []).reduce((s, e) => s + (Number(e.hours) || 0), 0);
                return (
                  <Tr key={ts.id}>
                    <Td className="font-medium text-xs">{person?.name || ts.personId}</Td>
                    <Td className="font-mono text-xs">{ts.period}</Td>
                    <Td className="font-mono text-xs"><Clock size={11} className="mr-1 inline" />{totalHours}{uiCopy("h (")}{ts.entries?.length ?? 0} {" "}{uiCopy("dòng)")}</Td>
                    <Td>
                      <Pill tone={ts.status === 'approved' ? 'ok' : ts.status === 'submitted' ? 'warn' : ts.status === 'rejected' ? 'bad' : 'neutral'}>
                        {ts.status}
                      </Pill>
                    </Td>
                    <Td>
                      <div className="flex flex-wrap gap-1.5">
                        {ts.status === 'draft' || ts.status === 'rejected' ? (
                          <SmallButton variant="primary" disabled={tsActionBusyId === ts.id} onClick={() => void handleSubmitTimesheet(ts.id)}>
                            <Send size={11} /> {" "}{uiCopy("Gửi duyệt HITL")}
                          </SmallButton>
                        ) : null}
                        {ts.status === 'submitted' ? (
                          <>
                            <SmallButton variant="ok" disabled={tsActionBusyId === ts.id} onClick={() => void handleDecideTimesheet(ts.id, 'approve')}>
                              {uiCopy("Phê duyệt")}
                            </SmallButton>
                            <SmallButton variant="danger" disabled={tsActionBusyId === ts.id} onClick={() => void handleDecideTimesheet(ts.id, 'reject')}>
                              {uiCopy("Từ chối")}
                            </SmallButton>
                          </>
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

      <Modal open={createPersonOpen} onClose={() => setCreatePersonOpen(false)} dismissible={!personBusy} title={uiCopy("Thêm nhân sự vào danh bạ")} eyebrow={uiCopy("PEOPLE DIRECTORY")}>
        <form onSubmit={handleCreatePerson} className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={uiCopy("IAM Subject / ID")} required>
              <input className={inputClassName} value={personSubject} onChange={(e) => setPersonSubject(e.target.value)} placeholder={uiCopy("user-123")} required autoFocus />
            </Field>
            <Field label={uiCopy("Họ và tên")} required>
              <input className={inputClassName} value={personName} onChange={(e) => setPersonName(e.target.value)} placeholder={uiCopy("Nguyễn Văn A")} required />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={uiCopy("Email")}>
              <input className={inputClassName} value={personEmail} onChange={(e) => setPersonEmail(e.target.value)} placeholder={uiCopy("a@vku.udn.vn")} />
            </Field>
            <Field label={uiCopy("Chức danh")}>
              <input className={inputClassName} value={personTitle} onChange={(e) => setPersonTitle(e.target.value)} placeholder={uiCopy("Kỹ sư vận hành")} />
            </Field>
            <Field label={uiCopy("Quản lý trực tiếp (Subject)")}>
              <input className={inputClassName} value={personManager} onChange={(e) => setPersonManager(e.target.value)} placeholder={uiCopy("manager-subject")} />
            </Field>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" disabled={personBusy} onClick={() => setCreatePersonOpen(false)}>{uiCopy("Hủy")}</Button>
            <Button type="submit" variant="primary" disabled={personBusy || !personSubject.trim() || !personName.trim()}>{uiCopy("Lưu nhân sự")}</Button>
          </div>
        </form>
      </Modal>

      <Modal open={createTsOpen} onClose={() => setCreateTsOpen(false)} dismissible={!tsBusy} title={uiCopy("Khai báo bảng chấm công")} eyebrow="TIMESHEET">
        <form onSubmit={handleCreateTimesheet} className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={uiCopy("Nhân sự")} required>
              <select className={selectClassName} value={tsPersonId || personRows[0]?.id || ''} onChange={(e) => setTsPersonId(e.target.value)}>
                {personRows.map((p) => (
                  <option key={p.id} value={p.id}>{p.name} ({p.subject})</option>
                ))}
              </select>
            </Field>
            <Field label={uiCopy("Kỳ chấm công (YYYY-MM)")} required>
              <input className={inputClassName} value={tsPeriod} onChange={(e) => setTsPeriod(e.target.value)} placeholder="2026-12" required />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={uiCopy("Ngày công")} required>
              <input type="date" className={inputClassName} value={tsDate} onChange={(e) => setTsDate(e.target.value)} required />
            </Field>
            <Field label={uiCopy("Số giờ (0–24)")} required>
              <input type="number" min="1" max="24" step="0.5" className={inputClassName} value={tsHours} onChange={(e) => setTsHours(e.target.value)} required />
            </Field>
            <Field label={uiCopy("Ghi chú công việc")}>
              <input className={inputClassName} value={tsNote} onChange={(e) => setTsNote(e.target.value)} placeholder={uiCopy("Trực vận hành")} />
            </Field>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" disabled={tsBusy} onClick={() => setCreateTsOpen(false)}>{uiCopy("Hủy")}</Button>
            <Button type="submit" variant="primary" disabled={tsBusy}>{uiCopy("Lưu nháp Timesheet")}</Button>
          </div>
        </form>
      </Modal>
    </section>
  );
}
