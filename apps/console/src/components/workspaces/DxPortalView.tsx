// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import {
  ArrowRight,
  Bell,
  BookOpen,
  CheckCircle2,
  Database,
  ExternalLink,
  FolderOpen,
  LayoutGrid,
  Plus,
  ShieldCheck,
} from 'lucide-react';
import { api } from '../../lib/api';
import { formatApiError } from '../../lib/httpClient';
import { useToastStore } from '../../stores/toastStore';
import { Card, EmptyState, Pill, Skeleton, SmallButton, inputClassName } from '../ui';

interface InboxItem {
  id: string;
  title?: string;
  body?: string;
  kind?: string;
  status: 'unread' | 'read' | 'archived';
  createdAt?: string;
}

interface ApprovalItem {
  id: string;
  kind?: string;
  entityId?: string;
  title?: string;
  action: string;
  status: string;
  createdAt?: string;
}

interface WorkspaceWikiItem {
  id: string;
  name: string;
  slug?: string;
  para?: string;
  description?: string;
}

interface ParaFileItem {
  id: string;
  title?: string;
  filename: string;
  para?: string;
  folderPath?: string;
  immutable?: boolean;
  createdAt?: string;
}

interface WorkspaceAppItem {
  id: string;
  slug: string;
  name: string;
  baseUrl?: string;
  description?: string;
  builtin: boolean;
  status?: string;
}

interface PortalDataset {
  id: string;
  name: string;
  title?: string;
  slug?: string;
  description?: string;
}

interface PortalRecord {
  id: string;
  data?: Record<string, unknown>;
  payload?: Record<string, unknown>;
  updatedAt?: string;
  createdAt?: string;
}

type MultitaskStatus = 'open' | 'in_progress' | 'review' | 'done';

const STATUS_COLUMNS: Array<{
  id: MultitaskStatus;
  label: string;
  tone: 'neutral' | 'ok' | 'warn';
  next: Array<{ to: MultitaskStatus; label: string }>;
}> = [
  {
    id: 'open',
    label: 'Mới tiếp nhận',
    tone: 'neutral',
    next: [{ to: 'in_progress', label: 'Bắt đầu xử lý' }],
  },
  {
    id: 'in_progress',
    label: 'Đang thực hiện',
    tone: 'ok',
    next: [
      { to: 'review', label: 'Gửi duyệt' },
      { to: 'open', label: 'Trả lại' },
    ],
  },
  {
    id: 'review',
    label: 'Chờ kiểm tra',
    tone: 'warn',
    next: [
      { to: 'done', label: 'Hoàn thành' },
      { to: 'in_progress', label: 'Sửa lại' },
    ],
  },
  {
    id: 'done',
    label: 'Hoàn tất',
    tone: 'ok',
    next: [{ to: 'review', label: 'Mở lại kiểm tra' }],
  },
];

async function getItems<T>(path: string): Promise<T[]> {
  const result = await api.get<{ items: T[] }>(path);
  if (!Array.isArray(result?.items)) throw new Error('Phản hồi thiếu danh sách dữ liệu.');
  return result.items;
}

function SourceStatus({ label, query }: {
  label: string;
  query: { isPending: boolean; isError: boolean; error: unknown };
}) {
  if (query.isError) return <p role="alert">{label} · {formatApiError(query.error)}</p>;
  if (query.isPending) return <p role="status">{label} · Đang tải…</p>;
  return null;
}

function normalizeStatus(rec: PortalRecord): MultitaskStatus {
  const payload = rec.data ?? rec.payload ?? {};
  const raw = String(payload.status ?? 'open').toLowerCase();
  if (raw === 'in_progress' || raw === 'review' || raw === 'done' || raw === 'open') {
    return raw;
  }
  return 'open';
}

function recordPayload(rec: PortalRecord): Record<string, unknown> {
  return rec.data ?? rec.payload ?? {};
}

export function DxPortalView({
  grantedApps,
  cacheScope,
  isAdmin = false,
  view,
  selectedDatasetId,
  onSelectDataset,
  onSelectApp,
  onOpenDrive,
  onOpenInbox,
  canReadWiki = false,
}: {
  grantedApps: Array<'city' | 'sos'>;
  cacheScope: string;
  isAdmin?: boolean;
  view: 'home' | 'multitask';
  selectedDatasetId?: string;
  onSelectDataset?: (id: string) => void;
  onSelectApp: (app: 'city' | 'sos') => void;
  onOpenDrive?: () => void;
  onOpenInbox?: () => void;
  canReadWiki?: boolean;
}) {
  const queryClient = useQueryClient();
  const pushToast = useToastStore((s) => s.push);
  const isHome = view === 'home';
  const [searchTerm, setSearchTerm] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newAssignee, setNewAssignee] = useState('');
  const [newPriority, setNewPriority] = useState<'normal' | 'high' | 'urgent'>('normal');

  const inbox = useQuery({
    queryKey: ['dx-portal', cacheScope, 'inbox'],
    enabled: isHome && Boolean(onOpenInbox),
    queryFn: () => getItems<InboxItem>('/v1/capabilities/inbox'),
  });
  const approvals = useQuery({
    queryKey: ['dx-portal', cacheScope, 'approvals'],
    enabled: isHome && (Boolean(onOpenInbox) || isAdmin),
    queryFn: () => getItems<ApprovalItem>('/v1/capabilities/approvals?status=pending'),
  });
  const workspaces = useQuery({
    queryKey: ['dx-portal', cacheScope, 'workspaces'],
    enabled: isHome && canReadWiki,
    queryFn: () => getItems<WorkspaceWikiItem>('/v1/capabilities/workspaces'),
  });
  const resources = useQuery({
    queryKey: ['dx-portal', cacheScope, 'para-resources'],
    enabled: isHome && Boolean(onOpenDrive),
    queryFn: () => getItems<ParaFileItem>('/v1/capabilities/files?para=resources'),
  });
  const registeredApps = useQuery({
    queryKey: ['dx-portal', cacheScope, 'workspace-apps'],
    enabled: isHome,
    queryFn: () => getItems<WorkspaceAppItem>('/v1/capabilities/workspace-apps'),
  });
  const datasets = useQuery({
    queryKey: ['dx-portal', cacheScope, 'datasets'],
    enabled: !isHome,
    queryFn: () => api.get<PortalDataset[]>('/v1/capabilities/datasets?limit=100'),
  });
  const paraHub = useQuery({
    queryKey: ['para-hub', 'dx-portal', cacheScope],
    enabled: isHome && Boolean(onOpenDrive),
    queryFn: () =>
      api.get<{
        counts?: { all: number; projects: number; areas: number; resources: number; archive: number };
        items?: Array<{ kind: string; id: string; title: string; para: string; immutable?: boolean }>;
      }>('/v1/capabilities/para/hub'),
    retry: false,
  });

  const datasetList = datasets.data ?? [];
  const activeDatasetId = selectedDatasetId || datasetList[0]?.id || '';

  const records = useQuery({
    queryKey: ['dx-portal', cacheScope, 'dataset-records', activeDatasetId],
    enabled: Boolean(activeDatasetId) && !isHome,
    queryFn: () =>
      getItems<PortalRecord>(
        `/v1/capabilities/datasets/${encodeURIComponent(activeDatasetId)}/records?limit=100&orderBy=updatedAt:desc`,
      ),
  });

  const transitionMutation = useMutation({
    mutationFn: async ({
      record,
      nextStatus,
    }: {
      record: PortalRecord;
      nextStatus: MultitaskStatus;
    }) => {
      const currentPayload = recordPayload(record);
      return api.patch(
        `/v1/capabilities/datasets/${encodeURIComponent(activeDatasetId)}/records/${encodeURIComponent(record.id)}`,
        {
          data: {
            ...currentPayload,
            status: nextStatus,
          },
        },
      );
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ['dx-portal', cacheScope, 'dataset-records', activeDatasetId],
      });
      pushToast('Đã chuyển trạng thái Poka-Yoke', 'ok');
    },
    onError: (err) => {
      pushToast(formatApiError(err), 'bad');
    },
  });

  const createMutation = useMutation({
    mutationFn: async () => {
      if (!activeDatasetId) throw new Error('Chưa chọn Dataset');
      return api.post(
        `/v1/capabilities/datasets/${encodeURIComponent(activeDatasetId)}/records`,
        {
          data: {
            title: newTitle.trim(),
            assignee: newAssignee.trim() || 'Chưa phân công',
            priority: newPriority,
            status: 'open',
          },
        },
      );
    },
    onSuccess: () => {
      setNewTitle('');
      setNewAssignee('');
      setCreateOpen(false);
      void queryClient.invalidateQueries({
        queryKey: ['dx-portal', cacheScope, 'dataset-records', activeDatasetId],
      });
      pushToast('Đã thêm bản ghi mới', 'ok');
    },
    onError: (err) => {
      pushToast(formatApiError(err), 'bad');
    },
  });

  const inboxItems = (inbox.data ?? []).slice(0, 5);
  const approvalItems = (approvals.data ?? []).slice(0, 5);
  const wikiItems = (workspaces.data ?? []).slice(0, 6);
  const resourceItems = (resources.data ?? []).slice(0, 6);
  const customApps = (registeredApps.data ?? []).filter(app => !app.builtin);
  const paraTopItems = (paraHub.data?.items ?? []).slice(0, 5);

  const groupedRecords = useMemo(() => {
    const items = records.data ?? [];
    const needle = searchTerm.trim().toLowerCase();
    const filtered = needle
      ? items.filter((item) =>
          JSON.stringify(recordPayload(item)).toLowerCase().includes(needle),
        )
      : items;
    const map: Record<MultitaskStatus, PortalRecord[]> = {
      open: [],
      in_progress: [],
      review: [],
      done: [],
    };
    for (const item of filtered) {
      map[normalizeStatus(item)].push(item);
    }
    return map;
  }, [records.data, searchTerm]);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight text-dx-fg sm:text-3xl">
        {isHome ? 'Trang chủ' : 'Bảng công việc theo dataset'}
      </h1>
      {isHome ? (
        <>
          <div className="grid gap-5 lg:grid-cols-2">
            {(onOpenInbox || isAdmin) && <Card className="p-5">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-dx-fg">
                  <Bell size={16} className="text-indigo-500" /> Hộp thư và yêu cầu phê duyệt
                </h2>
                {isAdmin ? (
                  <Link
                    to="/admin/approvals"
                    className="text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                  >
                    Hàng chờ duyệt →
                  </Link>
                ) : (
                  <button
                    type="button"
                    onClick={onOpenInbox}
                    className="text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                  >
                    Mở hộp thư
                  </button>
                )}
              </div>
              <div className="mt-4 space-y-2.5">
                {onOpenInbox && <SourceStatus label="Hộp thư" query={inbox} />}
                <SourceStatus label="Phê duyệt" query={approvals} />
                {(!onOpenInbox || inbox.isSuccess) && approvals.isSuccess && approvalItems.length === 0 && inboxItems.length === 0 ? (
                  <EmptyState
                    title="Không có thông báo mới"
                    message="Tất cả yêu cầu HITL và thông báo nội bộ đã được xử lý."
                  />
                ) : (
                  <>
                    {approvalItems.map((ap) => (
                      <div
                        key={ap.id}
                        className="flex items-center justify-between gap-3 rounded-xl border border-amber-200/70 bg-amber-50/60 px-3 py-2.5 text-xs dark:border-amber-900/50 dark:bg-amber-950/20"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-dx-fg">
                            {ap.title || ap.action}
                          </p>
                          <p className="truncate text-[11px] text-dx-muted">
                            {[ap.action, ap.entityId].filter(Boolean).join(' · ')}
                          </p>
                        </div>
                        <Pill tone="warn">Chờ HITL</Pill>
                      </div>
                    ))}
                    {inboxItems.map((msg) => (
                      <div
                        key={msg.id}
                        className="flex items-center justify-between gap-3 rounded-xl border border-dx-line bg-dx-subtle/50 px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-medium text-dx-fg">
                            {msg.title || 'Thông báo hệ thống'}
                          </p>
                          {msg.body ? (
                            <p className="truncate text-[11px] text-dx-muted">{msg.body}</p>
                          ) : null}
                        </div>
                        <Pill tone={msg.status === 'unread' ? 'ok' : 'neutral'}>
                          {{ unread: 'Mới', read: 'Đã đọc', archived: 'Đã lưu trữ' }[msg.status]}
                        </Pill>
                      </div>
                    ))}
                  </>
                )}
              </div>
            </Card>}

            {(onOpenDrive || canReadWiki) && <Card className="p-5">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-dx-fg">
                  <BookOpen size={16} className="text-emerald-500" /> Tài liệu và Wiki
                </h2>
                {onOpenDrive && <button
                  type="button"
                  onClick={onOpenDrive}
                  className="text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                >
                  Mở kho tài liệu
                </button>}
              </div>
              {paraHub.data?.counts ? (
                <div className="mt-3 grid grid-cols-4 gap-2 text-center">
                  {(
                    [
                      { k: 'projects', lbl: '[P] Projects' },
                      { k: 'areas', lbl: '[A] Areas' },
                      { k: 'resources', lbl: '[R] Resources' },
                      { k: 'archive', lbl: '[A] Archive' },
                    ] as const
                  ).map((b) => (
                    <button
                      key={b.k}
                      type="button"
                      onClick={onOpenDrive}
                      className="rounded-xl border border-dx-line bg-dx-subtle/50 p-2 hover:border-indigo-400"
                    >
                      <p className="font-mono text-sm font-bold text-indigo-600 dark:text-indigo-300">
                        {paraHub.data?.counts?.[b.k] ?? '—'}
                      </p>
                      <p className="text-[10px] text-dx-muted">{b.lbl}</p>
                    </button>
                  ))}
                </div>
              ) : null}
              <div className="mt-4 space-y-2.5">
                {canReadWiki && <SourceStatus label="Wiki" query={workspaces} />}
                {onOpenDrive && <SourceStatus label="Tài nguyên" query={resources} />}
                {onOpenDrive && <SourceStatus label="P.A.R.A" query={paraHub} />}
                {(!canReadWiki || workspaces.isSuccess) && (!onOpenDrive || (resources.isSuccess && paraHub.isSuccess)) && wikiItems.length === 0 && resourceItems.length === 0 && paraTopItems.length === 0 ? (
                  <EmptyState
                    title="Chưa có tài liệu P.A.R.A"
                    message="Tạo không gian Wiki hoặc tải tài liệu SOP vào thư mục Resources trong P.A.R.A Drive."
                  />
                ) : (
                  <>
                    {wikiItems.map((ws) => (
                      <div
                        key={ws.id}
                        className="flex items-center justify-between gap-3 rounded-xl border border-dx-line px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-dx-fg">{ws.name}</p>
                          {ws.description ? (
                            <p className="truncate text-[11px] text-dx-muted">{ws.description}</p>
                          ) : null}
                        </div>
                        <Pill tone="ok">{ws.para?.toUpperCase() || '—'}</Pill>
                      </div>
                    ))}
                    {resourceItems.map((file) => (
                      <div
                        key={file.id}
                        className="flex items-center justify-between gap-3 rounded-xl border border-dx-line bg-dx-subtle/40 px-3 py-2 text-xs"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <FolderOpen size={14} className="shrink-0 text-amber-500" />
                          <span className="truncate font-medium text-dx-fg">
                            {file.filename || file.id}
                          </span>
                        </div>
                        {file.immutable ? (
                          <Pill tone="ok">
                            <ShieldCheck size={11} /> WORM
                          </Pill>
                        ) : (
                          <Pill tone="neutral">{file.folderPath || file.para}</Pill>
                        )}
                      </div>
                    ))}
                    {wikiItems.length === 0 && resourceItems.length === 0
                      ? paraTopItems.map((item) => (
                          <button
                            key={`${item.kind}:${item.id}`}
                            type="button"
                            onClick={onOpenDrive}
                            className="flex w-full items-center justify-between gap-3 rounded-xl border border-dx-line bg-dx-subtle/40 px-3 py-2 text-left text-xs transition hover:border-indigo-400"
                          >
                            <div className="min-w-0">
                              <p className="truncate font-semibold text-dx-fg">{item.title}</p>
                              <p className="truncate text-[10px] uppercase text-dx-muted">
                                {item.kind} · {item.id}
                              </p>
                            </div>
                            <Pill tone={item.immutable ? 'ok' : 'neutral'}>
                              {item.para.toUpperCase()}
                            </Pill>
                          </button>
                        ))
                      : null}
                  </>
                )}
              </div>
            </Card>}
          </div>

          <Card className="p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-semibold text-dx-fg">
                  <LayoutGrid size={16} className="text-sky-500" /> Ứng dụng nghiệp vụ
                </h2>
              </div>
              {isAdmin ? (
                <Link
                  to="/admin/workspaces"
                  search={{ product: 'dx', plugin: undefined, tab: undefined }}
                  className="text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                >
                  Đăng ký ứng dụng mới →
                </Link>
              ) : null}
            </div>
            <SourceStatus label="Ứng dụng" query={registeredApps} />
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {grantedApps.map((id) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => onSelectApp(id)}
                    className="flex items-center justify-between rounded-xl border border-dx-line bg-dx-subtle/50 p-4 text-left transition hover:border-indigo-400 hover:bg-dx-surface"
                  >
                    <div>
                      <p className="text-sm font-semibold text-dx-fg">
                        {id === 'city' ? 'SynapseCity' : 'SynapseCity SOS'}
                      </p>
                      <p className="mt-0.5 text-xs text-dx-muted">
                        {id === 'city'
                          ? 'Vận hành đô thị & hạ tầng tài sản công'
                          : 'Điều phối ứng cứu khẩn cấp & EOP'}
                      </p>
                    </div>
                    <ArrowRight size={16} className="text-indigo-500" />
                  </button>
                ))}
              {customApps.map((appItem) => (
                <div
                  key={appItem.id}
                  className="flex items-center justify-between rounded-xl border border-dx-line bg-dx-surface p-4"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-dx-fg">{appItem.name}</p>
                    <p className="mt-0.5 truncate text-xs text-dx-muted">
                      {appItem.description || appItem.slug}
                    </p>
                  </div>
                  {appItem.baseUrl ? (
                    <a
                      href={appItem.baseUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950 dark:text-indigo-300"
                    >
                      Mở <ExternalLink size={12} />
                    </a>
                  ) : (
                    null
                  )}
                </div>
              ))}
            </div>
          </Card>
        </>
      ) : (
        <div className="space-y-4">
          <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-xs font-semibold text-dx-fg">
                <Database size={15} className="text-indigo-500" />
                Dataset nguồn:
                <select
                  value={activeDatasetId}
                  onChange={(e) => onSelectDataset?.(e.target.value)}
                  className="rounded-lg border border-dx-line bg-dx-surface px-3 py-1.5 text-xs text-dx-fg"
                >
                  {datasetList.length === 0 ? (
                    <option value="">{datasets.isPending ? 'Đang tải…' : datasets.isError ? 'Không tải được Dataset' : '-- Chưa có Dataset --'}</option>
                  ) : (
                    datasetList.map((ds) => (
                      <option key={ds.id} value={ds.id}>
                        {ds.title || ds.name}
                      </option>
                    ))
                  )}
                </select>
              </label>
              <input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Lọc nhanh bản ghi..."
                className="rounded-lg border border-dx-line bg-dx-surface px-3 py-1.5 text-xs text-dx-fg"
              />
            </div>
            <SmallButton
              variant="primary"
              disabled={!activeDatasetId}
              onClick={() => setCreateOpen((prev) => !prev)}
            >
              <Plus size={14} /> Thêm bản ghi
            </SmallButton>
          </Card>

          {createOpen && activeDatasetId ? (
            <Card className="border-indigo-300 p-4 dark:border-indigo-800">
              <h3 className="text-sm font-semibold text-dx-fg">
                Tạo nhanh bản ghi (Poka-Yoke mặc định trạng thái Mới tiếp nhận)
              </h3>
              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                <input
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Tiêu đề / nội dung công việc *"
                  className={inputClassName}
                />
                <input
                  value={newAssignee}
                  onChange={(e) => setNewAssignee(e.target.value)}
                  placeholder="Người phụ trách"
                  className={inputClassName}
                />
                <select
                  value={newPriority}
                  onChange={(e) =>
                    setNewPriority(e.target.value as 'normal' | 'high' | 'urgent')
                  }
                  className={inputClassName}
                >
                  <option value="normal">Ưu tiên: Bình thường</option>
                  <option value="high">Ưu tiên: Cao</option>
                  <option value="urgent">Ưu tiên: Khẩn cấp</option>
                </select>
              </div>
              <div className="mt-3 flex justify-end gap-2">
                <SmallButton variant="ghost" onClick={() => setCreateOpen(false)}>
                  Hủy
                </SmallButton>
                <SmallButton
                  variant="primary"
                  disabled={!newTitle.trim() || createMutation.isPending}
                  onClick={() => createMutation.mutate()}
                >
                  Lưu bản ghi
                </SmallButton>
              </div>
            </Card>
          ) : null}

          {datasets.isPending || datasets.isError ? (
            <SourceStatus label="Dataset" query={datasets} />
          ) : !activeDatasetId ? (
            <EmptyState
              title="Chưa có Dataset nào"
              message="Hãy tạo một Dataset trong mục Datasets trước khi sử dụng trình biên dịch Multitask App."
            />
          ) : records.isError ? (
            <SourceStatus label="Bản ghi" query={records} />
          ) : records.isPending ? (
            <Skeleton className="h-64 w-full" />
          ) : (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              {STATUS_COLUMNS.map((col) => {
                const list = groupedRecords[col.id];
                return (
                  <div
                    key={col.id}
                    className="flex flex-col rounded-2xl border border-dx-line bg-dx-subtle/40 p-3"
                  >
                    <div className="mb-3 flex items-center justify-between px-1">
                      <span className="text-xs font-semibold text-dx-fg">{col.label}</span>
                      <Pill tone={col.tone}>{list.length}</Pill>
                    </div>
                    <div className="space-y-2.5">
                      {list.length === 0 ? (
                        <p className="rounded-xl border border-dashed border-dx-line p-4 text-center text-[11px] text-dx-muted">
                          Trống
                        </p>
                      ) : (
                        list.map((rec) => {
                          const data = recordPayload(rec);
                          const heading = String(
                            data.title ?? data.name ?? data.code ?? rec.id,
                          );
                          const subtitle = Object.entries(data)
                            .filter(
                              ([k]) =>
                                !['title', 'name', 'status'].includes(k) &&
                                typeof data[k] !== 'object',
                            )
                            .slice(0, 3)
                            .map(([k, v]) => `${k}: ${String(v)}`)
                            .join(' · ');
                          return (
                            <Card key={rec.id} className="p-3 shadow-xs">
                              <p className="text-xs font-semibold text-dx-fg">{heading}</p>
                              {subtitle ? (
                                <p className="mt-1 line-clamp-2 text-[11px] text-dx-muted">
                                  {subtitle}
                                </p>
                              ) : null}
                              <div className="mt-3 flex flex-wrap gap-1.5 border-t border-dx-line pt-2.5">
                                {col.next.map((step) => (
                                  <button
                                    key={step.to}
                                    type="button"
                                    disabled={transitionMutation.isPending}
                                    onClick={() =>
                                      transitionMutation.mutate({
                                        record: rec,
                                        nextStatus: step.to,
                                      })
                                    }
                                    className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50 dark:bg-indigo-950/70 dark:text-indigo-300"
                                  >
                                    <CheckCircle2 size={11} /> {step.label}
                                  </button>
                                ))}
                              </div>
                            </Card>
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

    </div>
  );
}
