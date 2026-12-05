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
  Gauge,
  Layers,
  LayoutGrid,
  Plus,
  ShieldCheck,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import { api } from '../../lib/api';
import { formatApiError } from '../../lib/httpClient';
import { useToastStore } from '../../stores/toastStore';
import { Card, EmptyState, Pill, Skeleton, SmallButton, inputClassName } from '../ui';
import { HpdiDashboard } from './HpdiDashboard';
import { ExecutiveDssDashboard } from './ExecutiveDssDashboard';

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

const HPDI_STATIONS = [
  {
    key: 'H',
    title: 'Human · Con người số',
    summary: 'DX-Portal, Chat nhóm, Wiki & Kho lưu trữ P.A.R.A Drive.',
    links: [
      { label: 'P.A.R.A Drive', hash: 'drive' },
      { label: 'Workspace & Wiki', hash: 'workspace' },
      { label: 'Tasks', hash: 'tasks' },
    ],
  },
  {
    key: 'P',
    title: 'Process · Quy trình & HITL',
    summary: 'Biểu mẫu Poka-Yoke, quy trình phê duyệt 4 mắt & dự án.',
    links: [
      { label: 'Forms & Poka-Yoke', hash: 'forms' },
      { label: 'Projects', hash: 'projects' },
      { label: 'People & KPIs', hash: 'people' },
    ],
  },
  {
    key: 'D',
    title: 'Data · Dữ liệu lõi',
    summary: 'Dataset PK/FK, Table Contract, WebGIS, Báo cáo DSS & Quality Gate.',
    links: [
      { label: 'Reports & DSS', hash: 'reports' },
      { label: 'Data Quality', hash: 'quality' },
    ],
  },
  {
    key: 'I',
    title: 'Intelligence · Trí tuệ số',
    summary: 'OCR trích xuất tự động, Trợ lý RAG có trích dẫn & Agent HITL.',
    links: [
      { label: 'Assistant RAG', hash: 'assistant' },
      { label: 'Agents HITL', hash: 'agents' },
      { label: 'OCR Queue', hash: 'ocr' },
    ],
  },
] as const;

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
  isAdmin = false,
  initialTab = 'portal',
  initialDatasetId = '',
  onSelectApp,
  onOpenChat,
  onOpenDrive,
  onOpenSection,
}: {
  grantedApps: Array<'city' | 'sos'>;
  isAdmin?: boolean;
  initialTab?: 'portal' | 'multitask' | 'dss' | 'hpdi';
  initialDatasetId?: string;
  onSelectApp: (app: 'city' | 'sos') => void;
  onOpenChat: () => void;
  onOpenDrive: () => void;
  onOpenSection: (section: string) => void;
}) {
  const queryClient = useQueryClient();
  const pushToast = useToastStore((s) => s.push);
  const [tab, setTab] = useState<'portal' | 'multitask' | 'dss' | 'hpdi'>(initialTab);
  const [selectedDatasetId, setSelectedDatasetId] = useState<string>(initialDatasetId);
  const [searchTerm, setSearchTerm] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newAssignee, setNewAssignee] = useState('');
  const [newPriority, setNewPriority] = useState<'normal' | 'high' | 'urgent'>('normal');

  const inbox = useQuery({
    queryKey: ['dx-portal', 'inbox'],
    enabled: tab === 'portal',
    queryFn: () => getItems<InboxItem>('/v1/capabilities/inbox'),
  });
  const approvals = useQuery({
    queryKey: ['dx-portal', 'approvals'],
    enabled: tab === 'portal',
    queryFn: () => getItems<ApprovalItem>('/v1/capabilities/approvals?status=pending'),
  });
  const workspaces = useQuery({
    queryKey: ['dx-portal', 'workspaces'],
    enabled: tab === 'portal',
    queryFn: () => getItems<WorkspaceWikiItem>('/v1/capabilities/workspaces'),
  });
  const resources = useQuery({
    queryKey: ['dx-portal', 'para-resources'],
    enabled: tab === 'portal',
    queryFn: () => getItems<ParaFileItem>('/v1/capabilities/files?para=resources'),
  });
  const registeredApps = useQuery({
    queryKey: ['dx-portal', 'workspace-apps'],
    enabled: tab === 'portal',
    queryFn: () => getItems<WorkspaceAppItem>('/v1/capabilities/workspace-apps'),
  });
  const datasets = useQuery({
    queryKey: ['dx-portal', 'datasets'],
    enabled: tab === 'multitask',
    queryFn: () => api.get<PortalDataset[]>('/v1/capabilities/datasets?limit=100'),
  });
  const paraHub = useQuery({
    queryKey: ['para-hub', 'dx-portal'],
    enabled: tab === 'portal',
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
    queryKey: ['dx-portal', 'dataset-records', activeDatasetId],
    enabled: Boolean(activeDatasetId) && tab === 'multitask',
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
        queryKey: ['dx-portal', 'dataset-records', activeDatasetId],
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
        queryKey: ['dx-portal', 'dataset-records', activeDatasetId],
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
    <div className="space-y-6 pb-16 md:pb-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-indigo-500">
            DX-OS Open-Core · Single Source of Truth
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-dx-fg sm:text-3xl">
            {tab === 'portal'
              ? 'DX-Portal — Cổng điều hành H → P → D → I'
              : tab === 'hpdi' ? 'Phân tích HPDI' : tab === 'dss'
                ? 'Radar Điều hành DSS — Chuẩn Chương 7 DX-OS'
                : 'Ứng dụng Quản lý Đa nhiệm (Mobile Multitask App)'}
          </h1>
          <p className="mt-1 text-sm text-dx-muted">
            {tab === 'portal'
              ? 'Tập trung bảng tin thông báo, SOP chuẩn P.A.R.A, phê duyệt HITL và điều hướng ứng dụng Tầng 3.'
              : tab === 'hpdi' ? 'Đánh giá tỷ trọng điều hành theo điểm DTI và hệ số thực chứng.' : tab === 'dss'
                ? 'Theo dõi Leading & Lagging Indicators, truy vấn chéo thời gian thực và chốt kỳ CSV bất biến vào P.A.R.A.'
                : 'Biên dịch trực tiếp từ Cơ sở dữ liệu lõi Dataset sang giao diện thẻ & Kanban chuyển trạng thái Poka-Yoke.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-dx-line bg-dx-surface p-1">
          <button
            type="button"
            onClick={() => setTab('portal')}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
              tab === 'portal'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-dx-muted hover:text-dx-fg'
            }`}
          >
            <Layers size={14} /> DX-Portal (SSOT)
          </button>
          <button
            type="button"
            onClick={onOpenDrive}
            className="inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold text-dx-muted transition hover:text-dx-fg"
          >
            <FolderOpen size={14} /> P.A.R.A Data Hub
          </button>
          <button
            type="button"
            onClick={() => setTab('multitask')}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
              tab === 'multitask'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-dx-muted hover:text-dx-fg'
            }`}
          >
            <Smartphone size={14} /> Multitask App
          </button>
          <button
            type="button"
            onClick={() => setTab('dss')}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
              tab === 'dss'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-dx-muted hover:text-dx-fg'
            }`}
          >
            <Gauge size={14} /> Radar DSS (Chương 7)
          </button>
          <button type="button" aria-pressed={tab === 'hpdi'} onClick={() => setTab('hpdi')}
            className={`rounded-lg px-3.5 py-2 text-xs font-semibold ${tab === 'hpdi' ? 'bg-indigo-600 text-white' : 'text-dx-muted'}`}>
            Radar HPDI
          </button>
        </div>
      </div>

      {tab === 'hpdi' ? <HpdiDashboard /> : tab === 'dss' ? (
        <ExecutiveDssDashboard compact />
      ) : tab === 'portal' ? (
        <>
          <section className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            {HPDI_STATIONS.map((station) => (
              <Card key={station.key} className="flex flex-col justify-between p-4">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-100 text-xs font-bold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                      {station.key}
                    </span>
                    <Sparkles size={14} className="text-indigo-400" />
                  </div>
                  <h2 className="mt-2.5 text-sm font-semibold text-dx-fg">{station.title}</h2>
                  <p className="mt-1 text-xs leading-5 text-dx-muted">{station.summary}</p>
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5 border-t border-dx-line pt-3">
                  {station.links.map((item) => (
                    <button
                      key={item.hash}
                      type="button"
                      onClick={() =>
                        item.hash === 'drive' ? onOpenDrive() : onOpenSection(item.hash)
                      }
                      className="inline-flex items-center gap-1 rounded-md bg-dx-subtle px-2 py-1 text-[11px] font-medium text-dx-fg hover:bg-indigo-50 hover:text-indigo-700 dark:hover:bg-indigo-950/60"
                    >
                      {item.label} <ArrowRight size={10} />
                    </button>
                  ))}
                </div>
              </Card>
            ))}
          </section>

          <div className="grid gap-5 lg:grid-cols-2">
            <Card className="p-5">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-dx-fg">
                  <Bell size={16} className="text-indigo-500" /> Bảng tin &amp; Phê duyệt HITL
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
                    onClick={() => onOpenSection('inbox')}
                    className="text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                  >
                    Hộp thư &amp; Duyệt →
                  </button>
                )}
              </div>
              <div className="mt-4 space-y-2.5">
                <SourceStatus label="Hộp thư" query={inbox} />
                <SourceStatus label="Phê duyệt" query={approvals} />
                {inbox.isSuccess && approvals.isSuccess && approvalItems.length === 0 && inboxItems.length === 0 ? (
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
            </Card>

            <Card className="p-5">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-dx-fg">
                  <BookOpen size={16} className="text-emerald-500" /> P.A.R.A Data Hub &amp; Tài nguyên chuẩn
                </h2>
                <button
                  type="button"
                  onClick={onOpenDrive}
                  className="text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                >
                  Mở P.A.R.A Data Hub →
                </button>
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
                <SourceStatus label="Wiki" query={workspaces} />
                <SourceStatus label="Tài nguyên" query={resources} />
                <SourceStatus label="P.A.R.A" query={paraHub} />
                {workspaces.isSuccess && resources.isSuccess && paraHub.isSuccess && wikiItems.length === 0 && resourceItems.length === 0 && paraTopItems.length === 0 ? (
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
            </Card>
          </div>

          <Card className="p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-semibold text-dx-fg">
                  <LayoutGrid size={16} className="text-sky-500" /> Hệ sinh thái Ứng dụng Tầng 3 đã kết nối
                </h2>
                <p className="mt-1 text-xs text-dx-muted">
                  Các ứng dụng nghiệp vụ chuyên biệt (Tier 3) tiêu thụ lõi H-P-D-I của SynapseDX.
                </p>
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
                  onChange={(e) => setSelectedDatasetId(e.target.value)}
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

      {/* Mobile-first sticky bottom navigation bar */}
      <nav
        aria-label="Mobile workspace switch"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 border-t border-dx-line bg-dx-surface/95 backdrop-blur md:hidden"
      >
        <button
          type="button"
          onClick={() => setTab('portal')}
          className={`flex flex-col items-center gap-0.5 py-2.5 text-[11px] font-medium ${
            tab === 'portal' ? 'text-indigo-600 dark:text-indigo-400' : 'text-dx-muted'
          }`}
        >
          <Layers size={16} /> Portal
        </button>
        <button
          type="button"
          onClick={onOpenDrive}
          className="flex flex-col items-center gap-0.5 py-2.5 text-[11px] font-medium text-dx-muted"
        >
          <FolderOpen size={16} /> P.A.R.A
        </button>
        <button
          type="button"
          onClick={() => setTab('multitask')}
          className={`flex flex-col items-center gap-0.5 py-2.5 text-[11px] font-medium ${
            tab === 'multitask' ? 'text-indigo-600 dark:text-indigo-400' : 'text-dx-muted'
          }`}
        >
          <Smartphone size={16} /> Multitask
        </button>
        <button
          type="button"
          onClick={onOpenChat}
          className="flex flex-col items-center gap-0.5 py-2.5 text-[11px] font-medium text-dx-muted"
        >
          <BookOpen size={16} /> Chat
        </button>
      </nav>
    </div>
  );
}
