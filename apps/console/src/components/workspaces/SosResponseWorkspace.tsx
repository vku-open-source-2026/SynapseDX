// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useWorkspaceText } from "../../lib/workspace-copy";
import { useState, type ComponentProps } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LoaderCircle } from 'lucide-react';
import { api } from '../../lib/api';
import { formatApiError, httpClient } from '../../lib/httpClient';
import type { ChatMemberInfo } from '../../lib/chatApi';
import { useI18n } from '../../lib/i18n-context';
import { cn } from '../../lib/utils';
import { Button, Card, EmptyState, Skeleton, inputClassName, selectClassName } from '../ui';

const ROOT = '/v1/capabilities/workspaces/sos-response';
const CAPABILITIES = {
  personnel: 'Nhân lực', vehicle: 'Phương tiện', medical_supply: 'Vật tư y tế', rescue_equipment: 'Thiết bị cứu hộ',
  shelter: 'Điểm trú ẩn', communications: 'Thông tin liên lạc', food_supply: 'Thực phẩm và nước uống',
};
const PRIORITIES = { low: 'Thấp', medium: 'Trung bình', high: 'Cao', critical: 'Khẩn cấp' };
const METRICS: Record<string, string> = {
  casualties: 'Thương vong', deaths: 'Tử vong', injuries: 'Bị thương', missing: 'Mất tích',
  affected_people: 'Người bị ảnh hưởng', evacuated_people: 'Người đã sơ tán', damaged_structures: 'Công trình hư hỏng',
  destroyed_structures: 'Công trình bị phá hủy', rescued_people: 'Người được cứu', resources_deployed: 'Nguồn lực đã triển khai',
};
const STATUS = { draft: 'Bản nháp', review: 'Chờ duyệt', approved: 'Đã duyệt · chờ hoàn tất', complete: 'Đã hoàn tất', awaiting_ai: 'Chờ AI phân tích' };
const REPORT_LOADING_LABEL = 'Đang phân tích thiệt hại…';

type Task = { id: string; title: string; description: string; capability: keyof typeof CAPABILITIES;
  priority: keyof typeof PRIORITIES; resourceId: string | null; ownerRole: string; assigneeId: string | null };
type Phase = keyof typeof STATUS;
type Review = { phase: Phase; author: string; reviewNote?: string; reviewer?: string };
type Plan = Review & { title: string; summary: string; tasks: Task[]; participantIds: string[]; model: string; roomId?: string };
type Evidence = { id: string; version: number };
type Metric = { value: number | null; correction?: string; source?: Evidence };
type Damage = Record<string, Metric>;
type Report = Review & { summary: string; recommendations: string[]; damage: Damage; sources: Evidence[];
  dispatch: { total: number; complete: number }; model?: string };
type EventItem = { id: string; title: string; code?: string; status?: string; training: boolean };
type SourceWarning = { id: string; title: string; sourceUrl: string; sent: string; expires?: string };
type Resource = { id: string; name: string; kind: string; quantity?: number; unit?: string; district?: string };
type Response = { version: number; event: EventItem & { version: number; warning?: SourceWarning }; actor: string;
  plan?: Plan; report?: Report; planHref?: string; reportHref?: string; resources: Resource[]; people: ChatMemberInfo[] };
type Act = (work: 'plan' | 'report', command: string, body?: Record<string, unknown>) => void;

export function sosResponseHref(id?: string) {
  const query = new URLSearchParams({ product: 'sos', section: 'response-ai' });
  if (id) query.set('record', id);
  return '/workspace?' + query;
}

const end = new Set(['resolved', 'closed', 'archived', 'canceled', 'cancelled']);
const phases = ['Trước thiên tai', 'Trong thiên tai', 'Sau thiên tai'] as const;
const phaseOf = (status?: string) => end.has(status || '') ? 2 : status === 'monitoring' ? 0 : 1;
const display = (member: ChatMemberInfo) =>
  [member.displayName, member.username && '@' + member.username].filter(Boolean).join(' · ') || member.email || member.subject;
const sitrepHref = (id: string) => '/workspace?product=sos&page=sos-sitrep-desk&resource=sitrep&widget=sitrep-table&record=' + encodeURIComponent(id);

export function SosDamageBreakdown({ damage }: { damage: Damage }) {
  const uiCopy = useWorkspaceText();
  return <dl className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
    {Object.entries(METRICS).map(([key, label]) => {
      const metric = damage[key];
      return <div key={key} className="rounded-lg border border-dx-line p-3 text-sm">
        <dt className="text-dx-muted">{uiCopy(label)}</dt>
        <dd className="mt-1 font-semibold">{metric?.value ?? uiCopy("Chưa xác minh")}</dd>
        {metric?.correction && <dd className="break-words text-xs text-dx-muted">{uiCopy("Hiệu chỉnh ·")}{" "} {metric.correction}</dd>}
        {metric?.source && <dd><a className="break-all text-xs text-dx-accent underline" href={sitrepHref(metric.source.id)}>
          SITREP {metric.source.id} {" "}{uiCopy("· bản")}{" "} {metric.source.version}
        </a></dd>}
      </div>;
    })}
  </dl>;
}

function ReviewButtons({ review, actor, busy, action, archive }: {
  review: Review; actor: string; busy: boolean; action: (command: string, body?: Record<string, unknown>) => void; archive?: boolean;
}) {
  const uiCopy = useWorkspaceText();
  const [note, setNote] = useState('');
  if (review.phase === 'approved') return <Button disabled={busy} onClick={() => action('finish')}>{uiCopy(
    archive ? "Thử hoàn tất lưu trữ" : "Thử hoàn tất kế hoạch và nhóm chat",
  )}</Button>;
  if (review.phase !== 'review') return null;
  if (actor === review.author) return <p role="status" className="text-sm text-dx-muted">{uiCopy("Đang chờ một quản trị viên khác duyệt.")}</p>;
  return <div className="space-y-2 border-t border-dx-line pt-3">
    <label className="block text-sm font-medium">{uiCopy("Ghi chú thẩm định")}
      <textarea className={inputClassName + ' mt-1 w-full'} value={note} onChange={event => setNote(event.target.value)} maxLength={2000} />
    </label>
    <div className="flex flex-wrap gap-2">
      <Button variant="primary" disabled={busy} onClick={() => action('approve', { note })}>{uiCopy(
        archive ? "Duyệt và lưu trữ PARA" : "Duyệt và tạo kế hoạch cùng nhóm chat",
      )}</Button>
      <Button disabled={busy || !note.trim()} onClick={() => action('reject', { note })}>{uiCopy("Trả lại bản nháp")}</Button>
    </div>
  </div>;
}

function PlanEditor({ state, plan, act, busy }: { state: Response; plan: Plan; act: Act; busy: boolean }) {
  const uiCopy = useWorkspaceText();
  const [draft, edit] = useState(plan);
  const editable = plan.phase === 'draft' && !end.has(state.event.status || '');
  const resourceNames = new Map(state.resources.map(resource => [resource.id, resource.name]));
  const peopleNames = new Map(state.people.map(person => [person.subject, display(person)]));
  const nameOfResource = (id: string | null) => id ? resourceNames.get(id) || id : uiCopy("Chưa phân bổ");
  const nameOfPerson = (id: string) => peopleNames.get(id) || id;
  const coordinators = new Set(draft.tasks.flatMap(task => task.assigneeId ? [task.assigneeId] : []));
  if (!editable) return <div className="min-w-0 space-y-4">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="text-sm font-medium text-dx-muted">{uiCopy(STATUS[plan.phase])}</p>
        <h3 className="break-words text-base font-semibold">{plan.title}</h3>
      </div>
      {plan.roomId && <a href={'/workspace?product=sos&section=chat&room=' + encodeURIComponent(plan.roomId)}
        className="inline-flex min-h-10 items-center rounded-xl bg-sky-700 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-800 focus-visible:outline focus-visible:outline-offset-2 dark:bg-sky-400 dark:text-slate-950">
        {uiCopy("Mở nhóm chat SOS")}
      </a>}
    </div>
    <p className="whitespace-pre-wrap break-words text-sm">{plan.summary}</p>
    {plan.reviewNote && <p className="break-words text-sm">{uiCopy("Ghi chú thẩm định ·")}{" "} {plan.reviewNote}</p>}
    <section className="space-y-2">
      <h4 className="font-semibold">{uiCopy("Nhiệm vụ và nguồn lực trong kế hoạch")}</h4>
      <ul className="grid gap-2 lg:grid-cols-2">
        {plan.tasks.map(task => <li key={task.id} className="min-w-0 space-y-2 rounded-lg border border-dx-line p-3 text-sm">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <p className="break-words font-medium">{task.title}</p>
            <span className="rounded bg-dx-subtle px-2 py-0.5 text-xs font-medium">{uiCopy(PRIORITIES[task.priority])}</span>
          </div>
          <p className="whitespace-pre-wrap break-words text-dx-muted">{task.description}</p>
          <dl className="grid gap-x-3 gap-y-1 sm:grid-cols-2">
            <div className="min-w-0"><dt className="text-dx-muted">{uiCopy("Nguồn lực")}</dt>
              <dd className="break-words font-medium">{nameOfResource(task.resourceId)}</dd></div>
            <div className="min-w-0"><dt className="text-dx-muted">{uiCopy("Đầu mối")}</dt>
              <dd className="break-words font-medium">{task.assigneeId ? nameOfPerson(task.assigneeId) : task.ownerRole || uiCopy("Chưa chọn đầu mối")}</dd></div>
          </dl>
        </li>)}
      </ul>
    </section>
    {plan.participantIds.length > 0 && <div className="text-sm">
      <h4 className="font-semibold">{uiCopy("Thành viên nhóm chat")}</h4>
      <ul className="mt-1 flex flex-wrap gap-2">{plan.participantIds.map(id => <li key={id} className="break-all rounded bg-dx-subtle px-2 py-1">{nameOfPerson(id)}</li>)}</ul>
    </div>}
    {!end.has(state.event.status || '') && <ReviewButtons review={plan} actor={state.actor} busy={busy} action={(command, body) => act('plan', command, body)} />}
    {state.planHref && <a href={state.planHref} className="inline-flex min-h-9 items-center text-sm font-medium text-dx-accent underline">{uiCopy("Mở kế hoạch EOP")}</a>}
  </div>;
  const toggle = (id: string, enabled: boolean) => edit({ ...draft, participantIds: enabled ?
    [...draft.participantIds, id] : draft.participantIds.filter(person => person !== id) });
  const updateTask = (index: number, patch: Partial<Task>) =>
    edit({ ...draft, tasks: draft.tasks.map((item, position) => position === index ? { ...item, ...patch } : item) });
  const edited = () => ({ plan: { title: draft.title, summary: draft.summary, tasks: draft.tasks, participantIds: draft.participantIds } });
  const previousResources = new Map(plan.tasks.map(task => [task.id, task.resourceId]));
  const valid = Boolean(draft.title.trim() && draft.summary.trim() && draft.tasks.every(task => task.title.trim() && task.description.trim()));
  return <div className="space-y-4">
    <p className="text-sm text-dx-muted">{uiCopy(STATUS[plan.phase])} · {plan.model}</p>
    {plan.reviewNote && <p className="text-sm">{uiCopy("Ghi chú thẩm định ·")}{" "} {plan.reviewNote}</p>}
    <label className="block text-sm font-medium">{uiCopy("Tên kế hoạch")}
      <input className={inputClassName + ' mt-1 w-full'} value={draft.title} maxLength={180}
        onChange={event => edit({ ...draft, title: event.target.value })} />
    </label>
    <label className="block text-sm font-medium">{uiCopy("Nội dung kế hoạch")}
      <textarea rows={5} className={inputClassName + ' mt-1 w-full'} value={draft.summary} maxLength={6000}
        onChange={event => edit({ ...draft, summary: event.target.value })} />
    </label>
    <fieldset className="space-y-3">
      <legend className="mb-2 font-semibold">{uiCopy("Nhiệm vụ và nguồn lực đề xuất")}</legend>
      <p className="text-sm text-dx-muted">{uiCopy("GRASP gợi ý nguồn lực theo loại, tình trạng sẵn sàng và khu vực. Rà lại từng dòng, đổi nguồn lực hoặc chọn đầu mối trước khi gửi duyệt.")}</p>
      {draft.tasks.map((task, index) => <div key={task.id} className="grid gap-2 rounded-lg border border-dx-line p-3 sm:grid-cols-3">
        <label className="text-sm sm:col-span-3">{uiCopy("Tên nhiệm vụ")}
          <input className={inputClassName + ' mt-1 w-full'} value={task.title} maxLength={160}
            onChange={event => updateTask(index, { title: event.target.value })} />
        </label>
        <label className="text-sm sm:col-span-3">{uiCopy("Mô tả")}
          <textarea className={inputClassName + ' mt-1 w-full'} value={task.description} maxLength={1000}
            onChange={event => updateTask(index, { description: event.target.value })} />
        </label>
        <label className="text-sm">{uiCopy("Ưu tiên")}
          <select className={selectClassName + ' mt-1 w-full'} value={task.priority}
            onChange={event => updateTask(index, { priority: event.target.value as Task['priority'] })}>
            {Object.entries(PRIORITIES).map(([key, label]) => <option value={key} key={key}>{uiCopy(label)}</option>)}
          </select>
        </label>
        <label className="text-sm">{uiCopy("Loại nguồn lực")}
          <select className={selectClassName + ' mt-1 w-full'} value={task.capability}
            onChange={event => updateTask(index, { capability: event.target.value as Task['capability'], resourceId: null })}>
            {Object.entries(CAPABILITIES).map(([key, label]) => <option value={key} key={key}>{uiCopy(label)}</option>)}
          </select>
        </label>
        <div className="min-w-0">
          <label className="block text-sm">{uiCopy("Nguồn lực trong kế hoạch")}
            <select className={selectClassName + ' mt-1 w-full'} value={task.resourceId ?? ''}
              onChange={event => updateTask(index, { resourceId: event.target.value || null })}>
              <option value="">{uiCopy("Chưa phân bổ")}</option>
              {task.resourceId && !state.resources.some(item => item.id === task.resourceId) && <option value={task.resourceId}>{task.resourceId}</option>}
              {state.resources.filter(resource => resource.kind === task.capability).map(item => <option key={item.id} value={item.id}
                disabled={draft.tasks.some(other => other.id !== task.id && other.resourceId === item.id)}>
                {item.name}{item.quantity !== undefined ? ' · ' + item.quantity + (item.unit ? ' ' + item.unit : '') : ''}
              </option>)}
            </select>
          </label>
          {previousResources.has(task.id) && previousResources.get(task.id) !== task.resourceId && <p className="mt-1 break-words text-xs text-dx-muted" role="status">
            {uiCopy("Nguồn lực trước khi chỉnh sửa")}{' · '}{nameOfResource(previousResources.get(task.id) ?? null)}
          </p>}
        </div>
        <label className="text-sm">{uiCopy("Vai trò chịu trách nhiệm")}
          <input className={inputClassName + ' mt-1 w-full'} value={task.ownerRole || ''} maxLength={120}
            onChange={event => updateTask(index, { ownerRole: event.target.value })} />
        </label>
        <label className="text-sm sm:col-span-2">{uiCopy("Đầu mối theo username")}
          <select className={selectClassName + ' mt-1 w-full'} value={task.assigneeId ?? ''}
            onChange={event => updateTask(index, { assigneeId: event.target.value || null })}>
            <option value="">{uiCopy("Chưa chọn đầu mối")}</option>
            {task.assigneeId && !state.people.some(person => person.subject === task.assigneeId) && <option value={task.assigneeId}>{task.assigneeId}</option>}
            {state.people.map(person => <option key={person.subject} value={person.subject}>{display(person)}</option>)}
          </select>
        </label>
        {draft.tasks.length > 1 && <Button type="button" onClick={() =>
          edit({ ...draft, tasks: draft.tasks.filter(item => item.id !== task.id) })}>{uiCopy("Bỏ nhiệm vụ")}</Button>}
      </div>)}
      {draft.tasks.length < 12 && <Button onClick={() => edit({ ...draft, tasks: [...draft.tasks, {
        id: crypto.randomUUID(), title: '', description: '', capability: 'personnel', priority: 'medium', resourceId: null, ownerRole: '', assigneeId: null,
      }] })}>{uiCopy("Thêm nhiệm vụ")}</Button>}
    </fieldset>
    <fieldset>
      <legend className="mb-2 font-semibold">{uiCopy("Thành viên nhóm chat")}</legend>
      {coordinators.size > 0 && <p className="mb-2 text-xs text-dx-muted">{uiCopy("Các đầu mối nhiệm vụ cũng sẽ được thêm vào nhóm.")}</p>}
      <div className="grid max-h-44 gap-2 overflow-auto sm:grid-cols-2">
        {state.people.map(person => <label key={person.subject}
          className="flex min-h-9 items-center gap-2 break-all text-sm">
          <input type="checkbox" disabled={coordinators.has(person.subject)} checked={coordinators.has(person.subject) || draft.participantIds.includes(person.subject)}
            onChange={event => toggle(person.subject, event.target.checked)} />{display(person)}
        </label>)}
      </div>
    </fieldset>
    <div className="flex flex-wrap gap-2">
      <Button disabled={busy || !valid} onClick={() => act('plan', 'save', edited())}>{uiCopy("Lưu bản nháp")}</Button>
      <Button variant="primary" disabled={busy || !valid} onClick={() => act('plan', 'submit', edited())}>{uiCopy("Gửi duyệt kế hoạch")}</Button>
    </div>
  </div>;
}

function AiActionButton({ loading, label, loadingLabel, disabled, className, ...props }: ComponentProps<typeof Button> & {
  loading: boolean; label: string; loadingLabel: string;
}) {
  return <Button {...props} disabled={disabled || loading} aria-busy={loading || undefined}
    className={cn(className, loading && 'disabled:cursor-wait! disabled:opacity-100!')}>
    {loading && <LoaderCircle size={16} className="motion-safe:animate-spin" aria-hidden="true" />}
    {loading ? loadingLabel : label}
  </Button>;
}

function ReportEditor({ state, report, act, busy, analyzing }: {
  state: Response; report: Report; act: Act; busy: boolean; analyzing: boolean;
}) {
  const uiCopy = useWorkspaceText();
  const [summary, setSummary] = useState(report.summary);
  const [recommendations, setRecommendations] = useState(report.recommendations.join('\n'));
  const [changes, setChanges] = useState<Record<string, { value: string; reason: string }>>({});
  const editable = report.phase === 'draft';
  const edit = (key: string, value: Partial<{ value: string; reason: string }>) => setChanges(previous => ({
    ...previous, [key]: { value: previous[key]?.value ?? String(report.damage[key]?.value ?? ''),
      reason: previous[key]?.reason ?? '', ...value },
  }));
  const save = (command: string) => act('report', command, { summary, recommendations: recommendations.split('\n').map(line => line.trim()).filter(Boolean),
    corrections: Object.fromEntries(Object.entries(changes).map(([key, { value, reason }]) => [key, { value: value === '' ? null : Number(value), reason }])) });
  return <div className="space-y-4">
    <p className="text-sm text-dx-muted">{uiCopy(STATUS[report.phase])}{report.model && ' · ' + report.model} · {report.sources.length} {" "}{uiCopy("SITREP xác nhận ·")}{" "} {report.dispatch.complete}/{report.dispatch.total} {" "}{uiCopy("nhiệm vụ hoàn thành")}</p>
    {report.reviewNote && <p className="text-sm">{uiCopy("Ghi chú thẩm định ·")}{" "} {report.reviewNote}</p>}
    <SosDamageBreakdown damage={report.damage} />
    {report.phase === 'awaiting_ai' ? <AiActionButton disabled={busy} loading={analyzing}
      label={uiCopy("Phân tích lại")} loadingLabel={uiCopy(REPORT_LOADING_LABEL)} onClick={() => act('report', 'generate')} /> : <>
      <label className="block text-sm font-medium">{uiCopy("Phân tích thiệt hại")}
        <textarea rows={5} className={inputClassName + ' mt-1 w-full'} readOnly={!editable} value={summary}
          maxLength={4000} onChange={event => setSummary(event.target.value)} />
      </label>
      <label className="block text-sm font-medium">{uiCopy("Khuyến nghị · mỗi dòng một mục")}
        <textarea rows={3} className={inputClassName + ' mt-1 w-full'} readOnly={!editable} value={recommendations}
          maxLength={3000} onChange={event => setRecommendations(event.target.value)} />
      </label>
      {editable && <details className="space-y-2">
        <summary className="cursor-pointer text-sm font-semibold">{uiCopy("Hiệu chỉnh số liệu đã xác minh")}</summary>
        {Object.entries(METRICS).map(([key, label]) => <div className="grid gap-2 sm:grid-cols-2" key={key}>
          <label className="text-sm">{uiCopy(label)}
            <input className={inputClassName + ' mt-1 w-full'} type="number" min={0} step={1}
              value={changes[key]?.value ?? report.damage[key]?.value ?? ''}
              onChange={event => edit(key, { value: event.target.value })} />
          </label>
          {changes[key] && <label className="text-sm">{uiCopy("Nguồn hoặc lý do hiệu chỉnh")}
            <input className={inputClassName + ' mt-1 w-full'} value={changes[key].reason} maxLength={500}
              onChange={event => edit(key, { reason: event.target.value })} />
          </label>}
        </div>)}
      </details>}
      {editable && <div className="flex flex-wrap gap-2">
        <Button disabled={busy || !summary.trim() || Object.values(changes).some(item => !item.reason.trim())} onClick={() => save('save')}>{uiCopy("Lưu bản nháp báo cáo")}</Button>
        <Button variant="primary" disabled={busy || !summary.trim() || Object.values(changes).some(item => !item.reason.trim())} onClick={() => save('submit')}>{uiCopy("Gửi duyệt thống kê")}</Button>
      </div>}
      <ReviewButtons review={report} actor={state.actor} busy={busy} archive action={(command, body) => act('report', command, body)} />
      {state.reportHref && <a href={state.reportHref} className="text-sm font-medium text-dx-accent underline">{uiCopy("Mở báo cáo trong PARA")}</a>}
    </>}
  </div>;
}

function ResponseCase({ id, scope }: { id: string; scope: string }) {
  const uiCopy = useWorkspaceText();
  const { lang } = useI18n();
  const [brief, setBrief] = useState('');
  const [resourceKind, setResourceKind] = useState('');
  const [closing, setClosing] = useState(false);
  const [resolution, setResolution] = useState('');
  const client = useQueryClient();
  const key = ['sos-response', scope, id];
  const read = useQuery({ queryKey: key, queryFn: () => api.get<Response>(ROOT + '/' + encodeURIComponent(id)), retry: false });
  const action = useMutation({
    mutationFn: ({ work, command, body }: { work: string; command: string; body: Record<string, unknown> }) =>
      command === 'activate'
        ? httpClient.post(ROOT + '/' + encodeURIComponent(id) + '/activate', { version: read.data?.event.version })
        : httpClient.post(ROOT + '/' + encodeURIComponent(id) + '/' + work + '/' + command, { ...body, version: read.data?.version }, { timeout: 34_000 }),
    onSettled: async () => {
      await Promise.all([client.invalidateQueries({ queryKey: key }), client.invalidateQueries({ queryKey: ['sos-response-events', scope] }),
        client.invalidateQueries({ queryKey: ['chat-rooms'] }), client.invalidateQueries({ queryKey: ['para-hub'] })]);
    },
  });
  if (read.isPending) return <Skeleton className="h-36" />;
  if (read.isError) return <div className="space-y-2">
    <p role="alert">{formatApiError(read.error, 'Không mở được sự kiện SOS.')}</p>
    <Button onClick={() => void read.refetch()} disabled={read.isFetching}>{uiCopy("Thử tải lại sự kiện")}</Button>
  </div>;
  const state = read.data;
  const act: Act = (work, command, body = {}) => action.mutate({ work, command, body });
  const pending = action.isPending ? action.variables : undefined;
  const draftingPlan = pending?.work === 'plan' && pending.command === 'generate';
  const analyzingReport = pending?.work === 'report' && (pending.command === 'close' || pending.command === 'generate');
  const reportLoadingLabel = uiCopy(REPORT_LOADING_LABEL);
  const closed = end.has(state.event.status || '');
  const phase = phaseOf(state.event.status);
  const warning = state.event.warning;
  const awaitingActivation = Boolean(warning && phase === 0);
  const bulletinTime = new Intl.DateTimeFormat(lang === 'vi' ? 'vi-VN' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' });
  const availableKinds = new Set(state.resources.map(resource => resource.kind));
  const filterKind = availableKinds.has(resourceKind) ? resourceKind : '';
  const visibleResources = state.resources.filter(resource => !filterKind || resource.kind === filterKind);
  return <div className="space-y-4">
    <ol aria-label={uiCopy("Giai đoạn ứng phó")} className="grid grid-cols-3 gap-1 sm:gap-2">
      {phases.map((label, index) => <li key={label} aria-current={phase === index ? 'step' : undefined}
        className={'flex items-center justify-center rounded-lg border p-2 text-center text-xs sm:text-sm ' + (phase === index
          ? 'border-dx-accent bg-dx-subtle font-semibold' : 'border-dx-line text-dx-muted')}>
        {uiCopy(label)}
      </li>)}
    </ol>
    {state.event.training && <p role="status" className="rounded-lg border border-amber-400 px-3 py-2 text-sm">{uiCopy("Sự kiện diễn tập. Kế hoạch và báo cáo được gắn nhãn mẫu.")}</p>}
    {action.isError && <p role="alert" className="rounded-lg border border-red-400 p-3 text-sm">{formatApiError(action.error, 'Thao tác chưa hoàn tất. Kiểm tra trạng thái và thử lại.')}</p>}
    <p role="status" className={pending && !draftingPlan && !analyzingReport ? "text-sm text-dx-muted" : "sr-only"}>
      {draftingPlan ? uiCopy("DeepSeek đang soạn kế hoạch…") : analyzingReport ? reportLoadingLabel : pending ? uiCopy("Đang xử lý yêu cầu…") : ''}
    </p>
    {warning && <Card className="space-y-2 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{uiCopy("Bản tin gốc dùng để diễn tập")}</h2>
        {warning.expires && Date.parse(warning.expires) <= Date.now() && <span className="rounded bg-dx-subtle px-2 py-1 text-xs font-medium text-dx-muted">
          {uiCopy("Đã hết hiệu lực")}
        </span>}
      </div>
      <a href={warning.sourceUrl} target="_blank" rel="noreferrer" className="break-words text-dx-accent underline">{warning.title}</a>
      <dl className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
        <div><dt className="text-dx-muted">{uiCopy("Giờ phát bản tin (UTC)")}</dt><dd><time dateTime={warning.sent}>{bulletinTime.format(new Date(warning.sent))}</time></dd></div>
        {warning.expires && <div><dt className="text-dx-muted">{uiCopy("Hiệu lực đến (UTC)")}</dt><dd><time dateTime={warning.expires}>{bulletinTime.format(new Date(warning.expires))}</time></dd></div>}
      </dl>
    </Card>}
    {!closed && <Card className="space-y-3 p-4">
      <details open={awaitingActivation ? true : undefined}>
        <summary className="cursor-pointer text-lg font-semibold">{uiCopy("Kiểm tra nguồn lực sẵn sàng")} ({state.resources.length})</summary>
        {state.resources.length ? <>
          <div className="my-2 flex flex-wrap items-center gap-2 text-sm">
            <label className="flex flex-wrap items-center gap-2">{uiCopy("Lọc theo loại nguồn lực")}
              <select value={filterKind} onChange={event => setResourceKind(event.target.value)} className={selectClassName + ' max-w-full'}>
                <option value="">{uiCopy("Tất cả")}</option>
                {Object.entries(CAPABILITIES).filter(([kind]) => availableKinds.has(kind)).map(([kind, label]) =>
                  <option key={kind} value={kind}>{uiCopy(label)}</option>)}
              </select>
            </label>
            {filterKind && <span role="status" className="text-dx-muted">{visibleResources.length}/{state.resources.length} {uiCopy("nguồn lực sẵn sàng")}</span>}
          </div>
          <div className="max-h-48 overflow-auto" tabIndex={0} role="region" aria-label={uiCopy("Nguồn lực sẵn sàng")}>
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 bg-dx-surface"><tr className="border-b border-dx-line">
              <th scope="col" className="p-2">{uiCopy("Nguồn lực")}</th>
              <th scope="col" className="p-2">{uiCopy("Khu vực")}</th>
              <th scope="col" className="p-2">{uiCopy("Số lượng sẵn sàng")}</th>
            </tr></thead>
            <tbody>{visibleResources.map(resource => <tr key={resource.id} className="border-b border-dx-line">
              <td className="p-2">{resource.name}</td><td className="p-2">{resource.district || '—'}</td>
              <td className="p-2">{resource.quantity ?? '—'} {resource.unit}</td>
            </tr>)}</tbody>
          </table>
          </div>
        </> : <p className="mt-2 text-sm text-dx-muted">{uiCopy("Không có nguồn lực sẵn sàng cho sự kiện này.")}</p>}
      </details>
      {awaitingActivation && <Button variant="primary" disabled={action.isPending}
        onClick={() => act('plan', 'activate')}>{uiCopy("Kích hoạt chiến dịch diễn tập")}</Button>}
    </Card>}
    <Card className="space-y-3 p-4">
      <h2 className="text-lg font-semibold">{uiCopy("Kế hoạch ứng phó")}</h2>
      {state.plan ? <PlanEditor key={state.version} state={state} plan={state.plan} busy={action.isPending} act={act} />
        : closed ? <p className="text-sm text-dx-muted">{uiCopy("Sự kiện đã kết thúc.")}</p>
        : awaitingActivation ? <p className="text-sm text-dx-muted">{uiCopy("Kích hoạt chiến dịch diễn tập để soạn kế hoạch ứng phó.")}</p> : <>
          <label className="block text-sm font-medium">{uiCopy("Thông tin bổ sung cho bản nháp")}
            <textarea rows={3} className={inputClassName + ' mt-1 w-full'} maxLength={2500} value={brief} onChange={event => setBrief(event.target.value)} />
          </label>
          <p className="text-sm text-dx-muted">{uiCopy("DeepSeek soạn kế hoạch và tách nhiệm vụ. GRASP đề xuất nguồn lực để quản trị viên rà soát và điều chỉnh.")}</p>
          <AiActionButton variant="primary" disabled={action.isPending} loading={draftingPlan}
            label={uiCopy("Soạn kế hoạch ứng phó")} loadingLabel={uiCopy("Đang soạn kế hoạch…")} onClick={() => act('plan', 'generate', { brief })} />
        </>}
    </Card>
    <Card className="space-y-3 p-4">
      <h2 className="text-lg font-semibold">{uiCopy("Kết thúc và thống kê thiệt hại")}</h2>
      {state.report ? <ReportEditor key={state.version} state={state} report={state.report} busy={action.isPending} analyzing={analyzingReport} act={act} />
        : closed ? <AiActionButton disabled={action.isPending || ['canceled', 'cancelled', 'archived'].includes(state.event.status || '')}
          loading={analyzingReport} label={uiCopy("Lập báo cáo từ sự kiện đã kết thúc")} loadingLabel={reportLoadingLabel}
          onClick={() => act('report', 'close')} />
        : closing ? <>
          <label className="block text-sm font-medium">{uiCopy("Ghi chú kết thúc tình trạng khẩn cấp")}
            <textarea rows={3} className={inputClassName + ' mt-1 w-full'} maxLength={2000} value={resolution} onChange={event => setResolution(event.target.value)} />
          </label>
          <div className="flex flex-wrap gap-2">
            <AiActionButton variant="primary" disabled={action.isPending || !resolution.trim()} loading={analyzingReport}
              label={uiCopy("Xác nhận kết thúc và phân tích thiệt hại")} loadingLabel={reportLoadingLabel}
              onClick={() => act('report', 'close', { note: resolution })} />
            <Button disabled={action.isPending} onClick={() => setClosing(false)}>{uiCopy("Hủy")}</Button>
          </div>
        </> : awaitingActivation ? <p className="text-sm text-dx-muted">{uiCopy("Báo cáo thiệt hại mở sau khi kết thúc ứng phó.")}</p>
        : <Button onClick={() => setClosing(true)}>{uiCopy("Kết thúc tình trạng khẩn cấp")}</Button>}
    </Card>
  </div>;
}

export function SosResponseWorkspace({ eventId, scope, onChange }: { eventId?: string; scope: string; onChange: (id?: string) => void }) {
  const uiCopy = useWorkspaceText();
  const events = useInfiniteQuery({
    queryKey: ['sos-response-events', scope], initialPageParam: 0,
    queryFn: ({ pageParam }) => api.get<{ events: EventItem[]; nextOffset: number | null }>(ROOT + '?offset=' + pageParam),
    getNextPageParam: page => page.nextOffset ?? undefined, retry: false,
  });
  const loaded = events.data?.pages.flatMap(page => page.events) ?? [];
  return <div className="space-y-4">
    <h1 className="text-2xl font-semibold">{uiCopy("Quy trình ứng phó SOS")}</h1>
    <div className="flex flex-wrap items-end gap-2">
      <label className="min-w-0 max-w-full text-sm font-medium">{uiCopy("Sự kiện khẩn cấp")}
        <select className={selectClassName + ' mt-1 block max-w-full'} value={eventId ?? ''} onChange={event => onChange(event.target.value || undefined)}>
          <option value="">{uiCopy("Chọn sự kiện")}</option>
          {eventId && !loaded.some(event => event.id === eventId) && <option value={eventId}>{eventId}</option>}
          {loaded.map(event => <option key={event.id} value={event.id}>{event.training ? uiCopy('Diễn tập') + ' · ' : ''}{uiCopy(phases[phaseOf(event.status)])} · {event.title}</option>)}
        </select>
      </label>
      {events.hasNextPage && <Button disabled={events.isFetchingNextPage} onClick={() => void events.fetchNextPage()}>{uiCopy("Tải thêm sự kiện")}</Button>}
    </div>
    {events.isError && <div className="space-y-2">
      <p role="alert">{formatApiError(events.error, 'Không tải được danh sách sự kiện.')}</p>
      <Button onClick={() => void events.refetch()} disabled={events.isFetching}>{uiCopy("Thử tải lại danh sách")}</Button>
    </div>}
    {eventId ? <ResponseCase key={eventId} id={eventId} scope={scope} />
      : events.isPending ? <Skeleton className="h-28" /> : <EmptyState title={uiCopy("Chọn một sự kiện")} message={uiCopy("Soạn kế hoạch hoặc xem báo cáo thiệt hại của sự kiện.")} />}
  </div>;
}
