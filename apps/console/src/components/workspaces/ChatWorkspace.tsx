// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/**
 * Org-internal Common Workspace Chat & Inbox (Microsoft Teams layout) backed by Tier-1 SynapseBase + SynapseStream.
 */
import { useWorkspaceText } from "../../lib/workspace-copy";
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowUpRight,
  AtSign,
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  FileText,
  Hash,
  Link2,
  Maximize2,
  MessageSquare,
  Paperclip,
  Pin,
  Plus,
  RefreshCw,
  Reply,
  Search,
  Send,
  Siren,
  SquarePen,
  Table2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  addChatRoomMembers,
  createChatRoom,
  downloadChatAttachmentFile,
  fetchChatDirectory,
  fetchChatMessages,
  fetchChatRooms,
  markChatRoomRead,
  pinSharedResource,
  pullChatStreamEvents,
  sendChatMessage,
  toggleChatReaction,
  unfurlChatResource,
  uploadChatAttachmentFile,
  type ChatAttachment,
  type ChatMemberInfo,
  type ChatMessage,
  type ChatRoom,
  type UnfurlResult,
} from '../../lib/chatApi';
import { useToastStore } from '../../stores/toastStore';
import { Button, EmptyState, Pill } from '../ui';
import { Modal } from '../Modal';
import { cn } from '../../lib/utils';

const REACTION_CHOICES = ['👍', '✅', '🚨', '👀', '🙏', '❤️'] as const;

type TeamsTab = 'chat' | 'resources' | 'tasks' | 'shared';

const LINK_PRESETS = [
  {
    label: 'DX-Portal · Hộp thư & Nhiệm vụ dùng chung',
    kind: 'synapse_link',
    url: '/workspace?product=dx',
  },
  {
    label: 'DX · Kho tài liệu P.A.R.A Drive',
    kind: 'synapse_link',
    url: '/workspace?product=dx&section=drive',
  },
  {
    label: 'DX · Biểu mẫu thu thập & Phê duyệt HITL',
    kind: 'synapse_link',
    url: '/workspace?product=dx&section=forms',
  },
  {
    label: 'DX · Bảng điều khiển Executive DSS & Báo cáo',
    kind: 'synapse_link',
    url: '/workspace?product=dx&section=reports',
  },
  {
    label: 'Chiến dịch · Bảng tài nguyên phân bổ',
    kind: 'sos_resources',
    url: '/workspace?product=sos&page=sos-resource-registry',
  },
  {
    label: 'Chiến dịch · Bảng công việc & nhiệm vụ (EOP / Dispatch)',
    kind: 'sos_tasks',
    url: '/workspace?product=sos&page=sos-eop-console',
  },
];

function isUuidLike(value?: string): boolean {
  return Boolean(
    value && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.trim()),
  );
}

function friendlyDisplayName(
  prof?: Partial<ChatMemberInfo> | null,
  fallbackSubject?: string,
): string {
  if (prof?.displayName && !isUuidLike(prof.displayName)) return prof.displayName;
  if (prof?.email) return prof.email.split('@')[0] || prof.email;
  if (fallbackSubject && !isUuidLike(fallbackSubject)) {
    return fallbackSubject.includes('@') ? fallbackSubject.split('@')[0] : fallbackSubject;
  }
  return 'Thành viên tổ chức';
}

function friendlyMentionHandle(member: ChatMemberInfo, allMembers: ChatMemberInfo[]): string {
  const emailPrefix = member.email ? member.email.split('@')[0] : '';
  const cleanDisplay =
    member.displayName && !isUuidLike(member.displayName) ? member.displayName.trim() : '';
  if (cleanDisplay && /^[A-Za-z0-9._-]+$/.test(cleanDisplay)) {
    return cleanDisplay;
  }
  if (emailPrefix && /^[A-Za-z0-9._%+-]+$/.test(emailPrefix)) {
    const conflicts = allMembers.filter(
      (m) => (m.email?.split('@')[0] || '').toLowerCase() === emailPrefix.toLowerCase(),
    );
    if (conflicts.length <= 1) return emailPrefix;
  }
  return member.email || emailPrefix || member.subject;
}

function stripMarkdownPreview(text?: string): string {
  if (!text) return '';
  return text.replace(/\*\*(.*?)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1');
}

function initialsOf(name: string): string {
  const cleaned = name.replace(/[^\p{L}\p{N}\s]/gu, ' ').trim();
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  return (cleaned || name || 'DX').slice(0, 2).toUpperCase();
}

function dayKeyOf(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function formatTimeHm(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
}

function formatRailTime(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  if (dayKeyOf(iso) === dayKeyOf(now.toISOString())) {
    return formatTimeHm(iso);
  }
  const yest = new Date(now);
  yest.setDate(now.getDate() - 1);
  if (dayKeyOf(iso) === dayKeyOf(yest.toISOString())) return 'Hôm qua';
  return d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' });
}

function formatDateDivider(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  if (dayKeyOf(iso) === dayKeyOf(now.toISOString())) return 'Hôm nay';
  const yest = new Date(now);
  yest.setDate(now.getDate() - 1);
  if (dayKeyOf(iso) === dayKeyOf(yest.toISOString())) return 'Hôm qua';
  return d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function renderInlineTokens(text: string): ReactNode[] {
  const tokenRegex =
    /(\*\*[^*]+\*\*|`[^`]+`|@[A-Za-z0-9._%+-]+(?:@[A-Za-z0-9.-]+\.[A-Za-z]{2,})?|(?:https?:\/\/[^\s]+|\/workspace\?[^\s]+|\/admin\/[^\s]+))/g;
  const out: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      out.push(<Fragment key={`t-${keyIdx++}`}>{text.slice(lastIndex, match.index)}</Fragment>);
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
      out.push(
        <strong key={`b-${keyIdx++}`} className="font-semibold">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
      out.push(
        <code
          key={`c-${keyIdx++}`}
          className="rounded bg-black/[0.06] px-1 py-0.5 font-mono text-[12px] dark:bg-white/10"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith('@')) {
      out.push(
        <span
          key={`m-${keyIdx++}`}
          className="mx-0.5 inline-block rounded bg-[#5B5FC7]/15 px-1.5 py-0.2 font-semibold text-[#4b4fb8] dark:text-[#a8acf5]"
        >
          {token}
        </span>,
      );
    } else {
      const isInternal = token.startsWith('/');
      out.push(
        <a
          key={`u-${keyIdx++}`}
          href={token}
          target={isInternal ? undefined : '_blank'}
          rel={isInternal ? undefined : 'noreferrer'}
          className="underline decoration-[#5B5FC7]/50 underline-offset-2 text-[#5B5FC7] hover:text-[#4b4fb8] dark:text-[#9ea2f5]"
        >
          {token}
        </a>,
      );
    }
    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    out.push(<Fragment key={`e-${keyIdx++}`}>{text.slice(lastIndex)}</Fragment>);
  }
  return out;
}

function useResolvedAttachmentData(item: ChatAttachment) {
  const isLiveType =
    item.kind === 'sos_resources' ||
    item.kind === 'sos_tasks' ||
    item.kind === 'dataset_table' ||
    item.kind === 'synapse_link';
  const hasInlineTable = Array.isArray(item.columns) && Array.isArray(item.rows);

  const unfurl = useQuery({
    queryKey: [
      'chat-unfurl',
      item.kind,
      item.url || '',
      item.datasetSlug || '',
      item.emergencyEventId || '',
    ],
    enabled: isLiveType && !hasInlineTable,
    queryFn: () =>
      unfurlChatResource({
        kind: item.kind === 'synapse_link' ? undefined : item.kind,
        url: item.url || item.href,
        datasetSlug: item.datasetSlug,
        emergencyEventId: item.emergencyEventId,
      }),
    staleTime: 25_000,
    retry: false,
  });

  const data: Partial<UnfurlResult> | null = hasInlineTable
    ? {
        kind: item.kind,
        title: item.title,
        columns: item.columns,
        rows: item.rows,
        total: item.rows?.length || 0,
        href: item.href || item.url,
      }
    : (unfurl.data ?? null);

  return { hasInlineTable, unfurl, data };
}

function ChatAttachmentCard({
  item,
  onExpandTable,
  onSwitchTab,
}: {
  item: ChatAttachment;
  onExpandTable: (item: ChatAttachment, data: Partial<UnfurlResult>) => void;
  onSwitchTab?: (tab: TeamsTab) => void;
}) {
  const uiCopy = useWorkspaceText();
  const { hasInlineTable, unfurl, data } = useResolvedAttachmentData(item);

  if (item.kind === 'file') {
    return (
      <div className="mt-2 flex items-center justify-between gap-3 rounded-lg border border-dx-line bg-dx-surface px-3 py-2 text-xs shadow-2xs">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#5B5FC7]/10 text-[#5B5FC7]">
            <FileText size={16} />
          </span>
          <div className="min-w-0">
            <p className="truncate font-semibold text-dx-fg">{item.filename || item.title}</p>
            <p className="text-[11px] text-dx-muted">
              {item.contentType || 'file'} · {item.size ? `${Math.max(1, Math.round(item.size / 1024))} KB` : '—'}
            </p>
          </div>
        </div>
        {item.fileId ? (
          <button
            type="button"
            onClick={() => void downloadChatAttachmentFile(item.fileId!, item.filename || item.title)}
            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-dx-line bg-dx-surface px-2.5 py-1 text-[11px] font-semibold text-dx-fg hover:bg-dx-subtle"
          >
            <Download size={12} /> {" "}{uiCopy("Tải về")}
          </button>
        ) : null}
      </div>
    );
  }

  if (item.kind === 'link' || (data && (!data.columns || !data.rows))) {
    const href = data?.href || data?.url || item.href || item.url || '#';
    const isInternal = href.startsWith('/');
    return (
      <a
        href={href}
        target={isInternal ? undefined : '_blank'}
        rel={isInternal ? undefined : 'noreferrer'}
        className="mt-2 flex items-center justify-between gap-3 rounded-lg border border-dx-line bg-dx-surface px-3 py-2 text-xs hover:bg-dx-subtle"
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-sky-500/10 text-sky-600">
            <Link2 size={15} />
          </span>
          <div className="min-w-0">
            <p className="truncate font-semibold text-dx-fg">{data?.title || item.title}</p>
            <p className="truncate text-[11px] text-dx-muted">{data?.subtitle || href}</p>
          </div>
        </div>
        <ExternalLink size={13} className="shrink-0 text-dx-muted" />
      </a>
    );
  }

  const allCols = data?.columns || [];
  const previewCols = allCols.slice(0, 4);
  const allRows = data?.rows || [];
  const previewRows = allRows.slice(0, 3);
  const href = data?.href || item.href || item.url;
  const totalCount = data?.total ?? allRows.length;

  const handleOpenFull = () => {
    if (onSwitchTab && item.kind === 'sos_resources') {
      onSwitchTab('resources');
      return;
    }
    if (
      onSwitchTab &&
      (item.kind === 'sos_tasks' || (item.url || '').includes('sos-eop-console'))
    ) {
      onSwitchTab('tasks');
      return;
    }
    if (data) onExpandTable(item, data);
  };

  return (
    <div className="mt-2 overflow-hidden rounded-lg border border-dx-line bg-dx-surface shadow-2xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dx-line bg-dx-subtle/40 px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <Table2 size={14} className="shrink-0 text-[#5B5FC7]" />
          <p className="truncate text-xs font-semibold text-dx-fg">{data?.title || item.title}</p>
          <span className="shrink-0 rounded-full bg-[#5B5FC7]/10 px-2 py-0.5 text-[10px] font-semibold text-[#5B5FC7] dark:text-[#a8acf5]">
            {totalCount} {" "}{uiCopy("bản ghi")}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {data?.columns?.length ? (
            <button
              type="button"
              onClick={handleOpenFull}
              className="inline-flex items-center gap-1 rounded-md border border-dx-line bg-dx-surface px-2 py-0.5 text-[11px] font-semibold text-[#5B5FC7] hover:bg-[#5B5FC7]/10 dark:text-[#a8acf5]"
            >
              <Maximize2 size={11} /> {" "}{uiCopy("Xem đầy đủ")}
            </button>
          ) : null}
          {href ? (
            <a
              href={href}
              className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium text-dx-muted hover:bg-dx-subtle hover:text-dx-fg"
            >
              {uiCopy("Mở")}{" "} <ArrowUpRight size={11} />
            </a>
          ) : null}
        </div>
      </div>

      {unfurl.isLoading && !hasInlineTable ? (
        <div className="px-3 py-2.5 text-[11px] text-dx-muted">{uiCopy("Đang tải bản xem trước…")}</div>
      ) : previewRows.length === 0 ? (
        <div className="px-3 py-2.5 text-[11px] text-dx-muted">{uiCopy("Chưa có bản ghi nào.")}</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-[11px]">
            <thead>
              <tr className="border-b border-dx-line bg-dx-subtle/20 text-[10px] uppercase tracking-wider text-dx-muted">
                {previewCols.map((col) => (
                  <th key={col} className="whitespace-nowrap px-3 py-1.5 font-semibold">
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {previewRows.map((row, idx) => (
                <tr key={String(row.id || idx)} className="border-b border-dx-line/50 last:border-0">
                  {previewCols.map((col) => (
                    <td key={col} className="max-w-[180px] truncate px-3 py-1.5 text-dx-fg">
                      {String(row[col] ?? '—')}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {allRows.length > 3 || allCols.length > 4 ? (
            <button
              type="button"
              onClick={handleOpenFull}
              className="w-full border-t border-dx-line/60 bg-dx-subtle/20 px-3 py-1.5 text-left text-[11px] font-medium text-[#5B5FC7] hover:bg-dx-subtle/50 dark:text-[#a8acf5]"
            >
              {totalCount > previewRows.length
                ? `+ Xem thêm ${totalCount - previewRows.length} bản ghi & đầy đủ cột…`
                : 'Xem đầy đủ tất cả các cột…'}
            </button>
          ) : null}
        </div>
      )}
    </div>
  );
}

function FullWidthResourceTable({ item }: { item: ChatAttachment }) {
  const uiCopy = useWorkspaceText();
  const { hasInlineTable, unfurl, data } = useResolvedAttachmentData(item);
  const [tableFilter, setTableFilter] = useState('');

  const cols = data?.columns || [];
  const rawRows = data?.rows || [];
  const filteredRows = useMemo(() => {
    const q = tableFilter.trim().toLowerCase();
    if (!q) return rawRows;
    return rawRows.filter((row) =>
      cols.some((col) => String(row[col] ?? '').toLowerCase().includes(q)),
    );
  }, [rawRows, cols, tableFilter]);

  const href = data?.href || item.href || item.url;

  return (
    <div className="overflow-hidden rounded-xl border border-dx-line bg-dx-surface shadow-2xs">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-dx-line bg-dx-subtle/30 px-4 py-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <Table2 size={16} className="shrink-0 text-[#5B5FC7]" />
            <h3 className="truncate text-sm font-semibold text-dx-fg">{data?.title || item.title}</h3>
            <span className="rounded-full bg-[#5B5FC7]/10 px-2 py-0.5 text-[11px] font-semibold text-[#5B5FC7] dark:text-[#a8acf5]">
              {data?.total ?? rawRows.length} {" "}{uiCopy("bản ghi")}
            </span>
          </div>
          {data?.subtitle ? (
            <p className="mt-0.5 truncate text-xs text-dx-muted">{data.subtitle}</p>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search size={13} className="absolute left-2.5 top-2 text-dx-muted" />
            <input
              value={tableFilter}
              onChange={(e) => setTableFilter(e.target.value)}
              placeholder={uiCopy("Lọc trong bảng…")}
              className="h-7 w-44 rounded-md border border-dx-line bg-dx-surface pl-8 pr-2.5 text-xs text-dx-fg placeholder:text-dx-muted focus:border-[#5B5FC7] focus:outline-none"
            />
          </div>
          {!hasInlineTable ? (
            <button
              type="button"
              onClick={() => void unfurl.refetch()}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-dx-line bg-dx-surface px-2.5 text-xs font-medium text-dx-fg hover:bg-dx-subtle"
            >
              <RefreshCw size={12} className={unfurl.isFetching ? 'animate-spin' : ''} /> {" "}{uiCopy("Làm mới")}
            </button>
          ) : null}
          {href ? (
            <a
              href={href}
              className="inline-flex h-7 items-center gap-1 rounded-md bg-[#5B5FC7] px-2.5 text-xs font-semibold text-white hover:bg-[#4F52B2]"
            >
              {uiCopy("Mở trang nguồn")}{" "} <ArrowUpRight size={12} />
            </a>
          ) : null}
        </div>
      </div>

      {unfurl.isLoading && !hasInlineTable ? (
        <div className="p-6 text-xs text-dx-muted">{uiCopy("Đang tải dữ liệu trực tiếp từ SynapseDX…")}</div>
      ) : filteredRows.length === 0 ? (
        <div className="p-6 text-center text-xs text-dx-muted">
          {rawRows.length === 0 ? 'Chưa có bản ghi nào trong bảng này.' : 'Không có dòng nào khớp bộ lọc.'}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-dx-line bg-dx-subtle/30 text-[11px] uppercase tracking-wider text-dx-muted">
                {cols.map((col) => (
                  <th key={col} className="whitespace-nowrap px-4 py-2.5 font-semibold">
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filteredRows.map((row, idx) => (
                <tr
                  key={String(row.id || idx)}
                  className="border-b border-dx-line/60 last:border-0 hover:bg-dx-subtle/30"
                >
                  {cols.map((col) => (
                    <td key={col} className="max-w-[320px] px-4 py-2.5 align-top text-dx-fg">
                      <span className="line-clamp-2">{String(row[col] ?? '—')}</span>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function ChatWorkspace({
  product = 'city',
  initialRoomId,
}: {
  product?: 'dx' | 'city' | 'sos';
  initialRoomId?: string;
}) {
  const uiCopy = useWorkspaceText();
  const queryClient = useQueryClient();
  const pushToast = useToastStore((s) => s.push);

  const [filterKind, setFilterKind] = useState<'all' | 'dm' | 'group' | 'topic' | 'campaign' | 'sos_campaign'>('all');
  const [searchText, setSearchText] = useState('');
  const [activeRoomId, setActiveRoomId] = useState<string>(initialRoomId || '');
  const [activeTab, setActiveTab] = useState<TeamsTab>('chat');
  const [membersPanelOpen, setMembersPanelOpen] = useState(false);
  const [inboxUsername, setInboxUsername] = useState('');
  const [mobileShowRoom, setMobileShowRoom] = useState(Boolean(initialRoomId));
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({});
  const [streamConnected, setStreamConnected] = useState(false);

  const [draftBody, setDraftBody] = useState('');
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [stagedAttachments, setStagedAttachments] = useState<ChatAttachment[]>([]);
  const [pinStaged, setPinStaged] = useState(false);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);

  const [dmModalOpen, setDmModalOpen] = useState(false);
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [addMemberOpen, setAddMemberOpen] = useState(false);
  const [linkModalOpen, setLinkModalOpen] = useState(false);
  const [tableModalOpen, setTableModalOpen] = useState(false);
  const [expandedTable, setExpandedTable] = useState<{
    title: string;
    columns: string[];
    rows: Record<string, unknown>[];
    href?: string;
  } | null>(null);

  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupDesc, setNewGroupDesc] = useState('');
  const [selectedSubs, setSelectedSubs] = useState<string[]>([]);
  const [linkUrlInput, setLinkUrlInput] = useState('');
  const [linkTitleInput, setLinkTitleInput] = useState('');
  const [tableTitleInput, setTableTitleInput] = useState('Bảng tổng hợp điều phối');
  const [tableCsvInput, setTableCsvInput] = useState(
    'Đơn vị,Khu vực,Số lượng,Trạng thái\nĐội CNCH Sông Hàn,Hải Châu,12 người,Sẵn sàng\nCung Thể thao Tiên Sơn,Hải Châu,500 chỗ,Mở cửa',
  );

  const [linkPreview, setLinkPreview] = useState<UnfurlResult | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const timelineRef = useRef<HTMLDivElement>(null);
  const streamCursorRef = useRef<string | null>(null);

  const directoryQuery = useQuery({
    queryKey: ['chat-directory'],
    queryFn: fetchChatDirectory,
    staleTime: 60_000,
    retry: false,
  });

  const roomsQuery = useQuery({
    queryKey: ['chat-rooms'],
    queryFn: fetchChatRooms,
    retry: false,
  });

  const rooms = roomsQuery.data?.rooms || [];
  const members = directoryQuery.data?.members || [];
  const selfSubject = directoryQuery.data?.selfSubject || '';

  useEffect(() => {
    if (roomsQuery.data?.streamCursor && !streamCursorRef.current) {
      streamCursorRef.current = roomsQuery.data.streamCursor;
    }
  }, [roomsQuery.data?.streamCursor]);

  useEffect(() => {
    if (initialRoomId) {
      setActiveRoomId(initialRoomId);
      setMobileShowRoom(true);
    }
  }, [initialRoomId]);

  useEffect(() => {
    if (!activeRoomId && rooms.length > 0) {
      const preferred =
        product === 'sos' ? rooms.find((r) => r.kind === 'sos_campaign') || rooms[0] : rooms[0];
      setActiveRoomId(preferred.id);
    }
  }, [activeRoomId, product, rooms]);

  useEffect(() => {
    setActiveTab('chat');
  }, [activeRoomId]);

  const activeRoom = useMemo(
    () => rooms.find((r) => r.id === activeRoomId) || null,
    [rooms, activeRoomId],
  );

  const messagesQuery = useQuery({
    queryKey: ['chat-messages', activeRoomId],
    enabled: Boolean(activeRoomId),
    queryFn: () => fetchChatMessages(activeRoomId, 150),
    retry: false,
  });

  const messages = messagesQuery.data?.messages || [];

  useEffect(() => {
    if (!activeRoomId) return;
    if ((activeRoom?.unreadCount || 0) > 0) {
      void markChatRoomRead(activeRoomId).then(() => {
        void queryClient.invalidateQueries({ queryKey: ['chat-rooms'] });
      });
    }
    if (activeTab === 'chat' && timelineRef.current) {
      timelineRef.current.scrollTo({
        top: timelineRef.current.scrollHeight,
        behavior: 'smooth',
      });
    }
  }, [activeRoomId, activeRoom?.unreadCount, messages.length, activeTab, queryClient]);

  // SynapseStream live incremental consumer loop
  useEffect(() => {
    let cancelled = false;
    async function pump() {
      while (!cancelled) {
        try {
          const res = await pullChatStreamEvents(streamCursorRef.current, 2500);
          if (cancelled) break;
          setStreamConnected(true);
          if (res.cursor) streamCursorRef.current = res.cursor;
          if (res.events.length > 0) {
            void queryClient.invalidateQueries({ queryKey: ['chat-rooms'] });
            if (activeRoomId && res.events.some((e) => e.payload?.roomId === activeRoomId)) {
              void queryClient.invalidateQueries({ queryKey: ['chat-messages', activeRoomId] });
            }
          }
        } catch {
          setStreamConnected(false);
          await new Promise((r) => setTimeout(r, 2000));
        }
      }
    }
    void pump();
    return () => {
      cancelled = true;
    };
  }, [activeRoomId, queryClient]);

  // Auto-detect SynapseDX link pasted in message input for live preview
  useEffect(() => {
    setLinkPreview(null);
    const match = draftBody.match(/(?:https?:\/\/[^\s]+|\/workspace\?[^\s]+|\/admin\/[^\s]+)/i);
    if (!match) return;
    const url = match[0];
    let active = true;
    const timer = window.setTimeout(() => {
      void unfurlChatResource({ url })
        .then((res) => { if (active) setLinkPreview(res); })
        .catch(() => { if (active) setLinkPreview(null); });
    }, 350);
    return () => { active = false; window.clearTimeout(timer); };
  }, [draftBody]);

  const sendMut = useMutation({
    mutationFn: () => {
      const autoAtts = [...stagedAttachments];
      if (linkPreview && !autoAtts.some((a) => a.url === linkPreview.url || a.href === linkPreview.href)) {
        autoAtts.push({
          id: `unfurl-${Date.now()}`,
          kind: linkPreview.kind,
          title: linkPreview.title,
          url: linkPreview.url || linkPreview.href,
          href: linkPreview.href,
          datasetSlug: linkPreview.datasetSlug,
        });
      }
      return sendChatMessage(activeRoomId, {
        body: draftBody.trim(),
        ...(replyTo ? { replyToId: replyTo.id } : {}),
        ...(autoAtts.length ? { attachments: autoAtts } : {}),
        pinToShared: pinStaged,
      });
    },
    onSuccess: () => {
      setDraftBody('');
      setReplyTo(null);
      setStagedAttachments([]);
      setPinStaged(false);
      setLinkPreview(null);
      setMentionQuery(null);
      void queryClient.invalidateQueries({ queryKey: ['chat-messages', activeRoomId] });
      void queryClient.invalidateQueries({ queryKey: ['chat-rooms'] });
    },
    onError: (e: Error) => pushToast(e.message || 'Không gửi được tin nhắn', 'bad'),
  });

  const reactMut = useMutation({
    mutationFn: ({ messageId, emoji }: { messageId: string; emoji: string }) =>
      toggleChatReaction(activeRoomId, messageId, emoji),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['chat-messages', activeRoomId] });
    },
  });

  const createRoomMut = useMutation({
    mutationFn: (payload: Parameters<typeof createChatRoom>[0]) => createChatRoom(payload),
    onSuccess: ({ room }) => {
      setDmModalOpen(false);
      setGroupModalOpen(false);
      setMembersPanelOpen(false);
      setInboxUsername('');
      setNewGroupName('');
      setNewGroupDesc('');
      setSelectedSubs([]);
      setActiveRoomId(room.id);
      setMobileShowRoom(true);
      void queryClient.invalidateQueries({ queryKey: ['chat-rooms'] });
      pushToast(`Đã mở phòng: ${room.name}`);
    },
    onError: (e: Error) => pushToast(e.message || 'Không tạo được phòng chat', 'bad'),
  });

  const addMembersMut = useMutation({
    mutationFn: () => addChatRoomMembers(activeRoomId, selectedSubs),
    onSuccess: () => {
      setAddMemberOpen(false);
      setSelectedSubs([]);
      void queryClient.invalidateQueries({ queryKey: ['chat-rooms'] });
      pushToast('Đã thêm thành viên vào nhóm');
    },
    onError: (e: Error) => pushToast(e.message || 'Không thêm được thành viên', 'bad'),
  });

  const filteredRooms = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return rooms.filter((r) => {
      if (filterKind !== 'all' && r.kind !== filterKind) return false;
      if (
        q &&
        !r.name.toLowerCase().includes(q) &&
        !(r.lastMessagePreview || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [rooms, filterKind, searchText]);

  const mentionCandidates = useMemo(() => {
    if (mentionQuery === null) return [];
    const q = mentionQuery.toLowerCase();
    return members
      .filter(
        (m) =>
          (m.displayName || '').toLowerCase().includes(q) ||
          (m.email || '').toLowerCase().includes(q) ||
          m.subject.toLowerCase().includes(q),
      )
      .slice(0, 6);
  }, [mentionQuery, members]);

  const handleDraftChange = (val: string) => {
    setDraftBody(val);
    const m = val.match(/(?:^|\s)@([^\s@]*)$/);
    setMentionQuery(m ? m[1] : null);
  };

  const insertMention = (member: ChatMemberInfo) => {
    const handle = friendlyMentionHandle(member, members);
    setDraftBody((prev) => prev.replace(/@[^\s@]*$/, `@${handle} `));
    setMentionQuery(null);
  };

  const handleFilePick = async (file: File) => {
    try {
      const att = await uploadChatAttachmentFile(file, product);
      setStagedAttachments((prev) => [...prev, att]);
      setPinStaged(true);
      pushToast(`Đã tải lên ${att.filename}`);
    } catch (e) {
      pushToast((e as Error).message || 'Lỗi tải tệp lên', 'bad');
    }
  };

  const handleConfirmLinkShare = async (pinNow = false) => {
    const url = linkUrlInput.trim();
    if (!url) return;
    try {
      const preview = await unfurlChatResource({ url });
      const att: ChatAttachment = {
        id: `share-${Date.now()}`,
        kind: preview.kind,
        title: linkTitleInput.trim() || preview.title,
        url: preview.url || url,
        href: preview.href || url,
        datasetSlug: preview.datasetSlug,
      };
      if (pinNow && activeRoomId) {
        await pinSharedResource(activeRoomId, att);
        void queryClient.invalidateQueries({ queryKey: ['chat-rooms'] });
        pushToast('Đã ghim liên kết vào Tệp & Chia sẻ');
      } else {
        setStagedAttachments((prev) => [...prev, att]);
      }
      setLinkModalOpen(false);
      setLinkUrlInput('');
      setLinkTitleInput('');
    } catch (e) {
      pushToast((e as Error).message || 'URL không hợp lệ', 'bad');
    }
  };

  const handleConfirmPresetShare = async (preset: (typeof LINK_PRESETS)[number]) => {
    if (!activeRoomId) return;
    const att: ChatAttachment = {
      id: `preset-${preset.kind}-${Date.now()}`,
      kind: preset.kind as ChatAttachment['kind'],
      title: preset.label,
      url: preset.url,
      href: preset.url,
      ...(activeRoom?.emergencyEventId ? { emergencyEventId: activeRoom.emergencyEventId } : {}),
    };
    setStagedAttachments((prev) => [...prev, att]);
    setPinStaged(true);
    setLinkModalOpen(false);
  };

  const handleConfirmTableShare = () => {
    const lines = tableCsvInput
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2) {
      pushToast('Nhập ít nhất 1 dòng tiêu đề và 1 dòng dữ liệu', 'bad');
      return;
    }
    const cols = lines[0].split(',').map((s) => s.trim());
    const rows = lines.slice(1).map((line, i) => {
      const vals = line.split(',').map((s) => s.trim());
      const obj: Record<string, unknown> = { id: `row-${i}` };
      cols.forEach((c, idx) => {
        obj[c] = vals[idx] ?? '';
      });
      return obj;
    });
    const att: ChatAttachment = {
      id: `tbl-${Date.now()}`,
      kind: 'table',
      title: tableTitleInput.trim() || 'Bảng biểu chia sẻ',
      columns: cols,
      rows,
    };
    setStagedAttachments((prev) => [...prev, att]);
    setPinStaged(true);
    setTableModalOpen(false);
  };

  // Partition shared resources for clean Teams tabs
  const sharedResources = activeRoom?.sharedResources || [];
  const sosResourceItems = useMemo(() => {
    const items = sharedResources.filter((s) => s.kind === 'sos_resources');
    if (items.length === 0 && activeRoom?.emergencyEventId) {
      return [
        {
          id: `auto-sos-res-${activeRoom.emergencyEventId}`,
          kind: 'sos_resources' as const,
          title: 'Bảng tài nguyên được phân bổ',
          emergencyEventId: activeRoom.emergencyEventId,
          href: '/workspace?product=sos&page=sos-resource-registry',
        },
      ];
    }
    return items;
  }, [sharedResources, activeRoom?.emergencyEventId]);

  const sosTaskItems = useMemo(() => {
    const items = sharedResources.filter(
      (s) =>
        s.kind === 'sos_tasks' ||
        (s.kind === 'synapse_link' && (s.url || '').includes('sos-eop-console')),
    );
    if (items.length === 0 && activeRoom?.emergencyEventId) {
      return [
        {
          id: `auto-sos-tasks-${activeRoom.emergencyEventId}`,
          kind: 'sos_tasks' as const,
          title: 'Bảng công việc & nhiệm vụ liên quan',
          emergencyEventId: activeRoom.emergencyEventId,
          href: '/workspace?product=sos&page=sos-eop-console',
        },
      ];
    }
    return items;
  }, [sharedResources, activeRoom?.emergencyEventId]);

  const showSosTabs =
    activeRoom?.kind === 'sos_campaign' || sosResourceItems.length > 0 || sosTaskItems.length > 0;

  const sharedFiles = sharedResources.filter((s) => s.kind === 'file');
  const sharedTables = sharedResources.filter((s) =>
    ['sos_resources', 'sos_tasks', 'dataset_table', 'table', 'synapse_link'].includes(s.kind),
  );
  const sharedLinks = sharedResources.filter((s) => ['link', 'synapse_link'].includes(s.kind));

  const renderRoomItem = (r: ChatRoom) => {
    const isActive = r.id === activeRoomId;
    return (
      <button
        key={r.id}
        type="button"
        onClick={() => {
          setActiveRoomId(r.id);
          setMobileShowRoom(true);
        }}
        className={cn(
          'relative flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left transition',
          isActive
            ? 'bg-dx-surface shadow-2xs ring-1 ring-black/5 dark:ring-white/10'
            : 'hover:bg-black/[0.04] dark:hover:bg-white/[0.05]',
        )}
      >
        {isActive ? (
          <span className="absolute bottom-1.5 left-0 top-1.5 w-[3px] rounded-r bg-[#5B5FC7]" />
        ) : null}

        <div className="relative shrink-0">
          <span
            className={cn(
              'flex h-9 w-9 items-center justify-center rounded-full text-xs font-bold text-white',
              r.kind === 'sos_campaign'
                ? 'bg-orange-600'
                : r.kind === 'dm'
                  ? 'bg-sky-600'
                  : 'bg-[#5B5FC7]',
            )}
          >
            {r.kind === 'sos_campaign' ? (
              <Siren size={16} />
            ) : r.kind === 'dm' ? (
              initialsOf(r.name)
            ) : (
              <Hash size={15} />
            )}
          </span>
          {r.kind === 'dm' ? (
            <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-[#F5F5F7] bg-emerald-500 dark:border-dx-surface" />
          ) : null}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-1.5">
            <p
              className={cn(
                'truncate text-[13px]',
                isActive || (r.unreadCount || 0) > 0
                  ? 'font-semibold text-dx-fg'
                  : 'font-medium text-dx-fg',
              )}
            >
              {r.name}
            </p>
            <span className="shrink-0 text-[10px] text-dx-muted">
              {formatRailTime(r.lastMessageAt || r.updatedAt)}
            </span>
          </div>
          <div className="mt-0.5 flex items-center justify-between gap-1.5">
            <p className="truncate text-[11px] text-dx-muted">
              {stripMarkdownPreview(r.lastMessagePreview) || `${r.memberSubjects.length} thành viên`}
            </p>
            {(r.unreadCount || 0) > 0 ? (
              <span className="shrink-0 rounded-full bg-[#5B5FC7] px-1.5 py-0.2 text-[10px] font-bold text-white">
                {r.unreadCount}
              </span>
            ) : null}
          </div>
        </div>
      </button>
    );
  };

  const renderGroupedRail = () => {
    const useGroups = filterKind === 'all' && !searchText.trim();
    if (!useGroups) {
      return filteredRooms.map(renderRoomItem);
    }
    const sections: Array<{ key: string; title: string; list: ChatRoom[] }> = [
      {
        key: 'sos',
        title: 'Chiến dịch & Chủ đề',
        list: filteredRooms.filter((r) => r.kind === 'sos_campaign' || r.kind === 'campaign' || r.kind === 'topic'),
      },
      {
        key: 'group',
        title: 'Nhóm chat',
        list: filteredRooms.filter((r) => r.kind === 'group'),
      },
      {
        key: 'dm',
        title: 'Trò chuyện gần đây',
        list: filteredRooms.filter((r) => r.kind === 'dm'),
      },
    ];
    return sections
      .filter((s) => s.list.length > 0)
      .map((sec) => {
        const collapsed = Boolean(collapsedSections[sec.key]);
        return (
          <div key={sec.key} className="pt-1">
            <button
              type="button"
              onClick={() =>
                setCollapsedSections((prev) => ({ ...prev, [sec.key]: !prev[sec.key] }))
              }
              className="flex w-full items-center gap-1 px-2 py-1 text-[11px] font-semibold text-dx-muted hover:text-dx-fg"
            >
              {collapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
              <span>{sec.title}</span>
              <span className="ml-auto text-[10px] font-normal">{sec.list.length}</span>
            </button>
            {!collapsed ? <div className="space-y-0.5">{sec.list.map(renderRoomItem)}</div> : null}
          </div>
        );
      });
  };

  return (
    <div className="flex h-full min-h-[480px] w-full overflow-hidden bg-dx-surface">
      {/* LEFT RAIL: Microsoft Teams Chat List */}
      <aside
        className={cn(
          'w-full shrink-0 flex-col border-r border-dx-line bg-[#F5F5F7] md:flex md:w-[290px] xl:w-[320px] dark:bg-dx-subtle/30',
          mobileShowRoom ? 'hidden' : 'flex',
        )}
      >
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-dx-line px-4">
          <div className="flex items-center gap-2">
            <h1 className="text-[17px] font-bold tracking-tight text-dx-fg">{uiCopy("Chat")}</h1>
            <span
              title={streamConnected ? uiCopy("Kênh thời gian thực · Đang kết nối") : uiCopy("Đang đồng bộ kênh thời gian thực…")}
              className={cn(
                'h-2 w-2 rounded-full',
                streamConnected ? 'animate-pulse bg-emerald-500' : 'bg-amber-400',
              )}
            />
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label={uiCopy("Nhắn riêng")}
              title={uiCopy("Tin nhắn mới (1-1)")}
              onClick={() => setDmModalOpen(true)}
              className="flex h-8 w-8 items-center justify-center rounded-md text-dx-muted transition hover:bg-black/5 hover:text-dx-fg dark:hover:bg-white/10"
            >
              <SquarePen size={16} />
            </button>
            <button
              type="button"
              aria-label={uiCopy("Tạo nhóm")}
              title={uiCopy("Tạo nhóm chat mới")}
              onClick={() => {
                setSelectedSubs([]);
                setGroupModalOpen(true);
              }}
              className="flex h-8 w-8 items-center justify-center rounded-md text-dx-muted transition hover:bg-black/5 hover:text-dx-fg dark:hover:bg-white/10"
            >
              <UserPlus size={16} />
            </button>
          </div>
        </div>

        <div className="shrink-0 space-y-2 border-b border-dx-line px-3 py-2.5">
          <div className="relative">
            <Search size={13} className="absolute left-2.5 top-2.5 text-dx-muted" />
            <input
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder={uiCopy("Tìm kiếm nhóm hoặc thành viên…")}
              className="h-8 w-full rounded-md border border-dx-line bg-dx-surface pl-8 pr-3 text-xs text-dx-fg placeholder:text-dx-muted focus:border-[#5B5FC7] focus:outline-none"
            />
          </div>
          <div className="grid grid-cols-4 gap-0.5 rounded-md bg-black/[0.04] p-0.5 dark:bg-white/[0.05]">
            {(
              [
                { id: 'all', label: 'Tất cả' },
                { id: 'topic', label: 'Chủ đề' },
                { id: 'group', label: 'Nhóm' },
                { id: 'dm', label: '1-1' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterKind(tab.id)}
                className={cn(
                  'rounded py-1 text-[11px] font-semibold transition',
                  filterKind === tab.id
                    ? 'bg-dx-surface text-[#5B5FC7] shadow-2xs dark:text-[#a8acf5]'
                    : 'text-dx-muted hover:text-dx-fg',
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 space-y-0.5 overflow-y-auto px-2 py-2">
          {roomsQuery.isLoading ? (
            <div className="space-y-2 p-2">
              <div className="h-12 animate-pulse rounded-md bg-black/5 dark:bg-white/5" />
              <div className="h-12 animate-pulse rounded-md bg-black/5 dark:bg-white/5" />
              <div className="h-12 animate-pulse rounded-md bg-black/5 dark:bg-white/5" />
            </div>
          ) : filteredRooms.length === 0 ? (
            <div className="p-4 text-center text-xs text-dx-muted">
              {uiCopy("Chưa có cuộc hội thoại nào. Bấm biểu tượng góc trên để bắt đầu!")}
            </div>
          ) : (
            renderGroupedRail()
          )}
        </div>
      </aside>

      {/* CENTER CONVERSATION STAGE */}
      <section
        className={cn(
          'min-w-0 flex-1 flex-col overflow-hidden bg-dx-surface md:flex',
          mobileShowRoom ? 'flex' : 'hidden',
        )}
      >
        {!activeRoom ? (
          <div className="flex flex-1 items-center justify-center p-8">
            <EmptyState
              icon={<MessageSquare size={28} />}
              title={uiCopy("Chọn hoặc tạo một cuộc trò chuyện")}
              message={uiCopy("Nhắn tin 1-1 trong tổ chức hoặc mở phòng điều phối SOS kèm bảng tài nguyên & công việc.")}
              action={
                <Button variant="primary" onClick={() => setGroupModalOpen(true)}>
                  <Plus size={14} /> {" "}{uiCopy("Tạo nhóm chat mới")}
                </Button>
              }
            />
          </div>
        ) : (
          <>
            {/* Teams Top Header & Navigation Tabs */}
            <header className="shrink-0 border-b border-dx-line bg-dx-surface px-5 pt-2.5">
              <div className="flex items-center justify-between gap-3 pb-2">
                <div className="flex min-w-0 items-center gap-2.5">
                  <button
                    type="button"
                    aria-label={uiCopy("Quay lại danh sách")}
                    onClick={() => setMobileShowRoom(false)}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-dx-muted hover:bg-dx-subtle md:hidden"
                  >
                    <ArrowLeft size={16} />
                  </button>
                  <span
                    className={cn(
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white',
                      activeRoom.kind === 'sos_campaign'
                        ? 'bg-orange-600'
                        : activeRoom.kind === 'dm'
                          ? 'bg-sky-600'
                          : 'bg-[#5B5FC7]',
                    )}
                  >
                    {activeRoom.kind === 'sos_campaign' ? (
                      <Siren size={15} />
                    ) : activeRoom.kind === 'dm' ? (
                      initialsOf(activeRoom.name)
                    ) : (
                      <Hash size={14} />
                    )}
                  </span>
                  <div className="min-w-0 flex items-center gap-2">
                    <h2 className="truncate text-[15px] font-bold text-dx-fg">{activeRoom.name}</h2>
                    <Pill
                      tone={
                        activeRoom.kind === 'sos_campaign'
                          ? 'warn'
                          : activeRoom.kind === 'dm'
                            ? 'neutral'
                            : 'ok'
                      }
                    >
                      {activeRoom.kind === 'sos_campaign'
                        ? 'SOS'
                        : activeRoom.kind === 'dm'
                          ? '1-1'
                          : 'Nhóm'}
                    </Pill>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <span
                    title={streamConnected ? uiCopy("SynapseStream · Live") : uiCopy("Đang đồng bộ SynapseStream…")}
                    className="hidden items-center gap-1.5 rounded-full border border-dx-line px-2.5 py-1 text-[11px] font-medium text-dx-muted sm:inline-flex"
                  >
                    <span
                      className={cn(
                        'h-2 w-2 rounded-full',
                        streamConnected ? 'animate-pulse bg-emerald-500' : 'bg-amber-400',
                      )}
                    />
                    {streamConnected ? 'Live' : 'Đồng bộ…'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setLinkModalOpen(true)}
                    title={uiCopy("Ghim liên kết hoặc tài nguyên SynapseDX")}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md border border-dx-line bg-dx-surface px-2.5 text-xs font-medium text-dx-fg hover:bg-dx-subtle"
                  >
                    <Pin size={13} />
                    <span className="hidden sm:inline">{uiCopy("Ghim")}</span>
                  </button>
                  <button
                    type="button"
                    aria-pressed={membersPanelOpen}
                    onClick={() => setMembersPanelOpen((v) => !v)}
                    className={cn(
                      'inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition',
                      membersPanelOpen
                        ? 'border-[#5B5FC7]/40 bg-[#5B5FC7]/10 text-[#5B5FC7] dark:text-[#a8acf5]'
                        : 'border-dx-line bg-dx-surface text-dx-fg hover:bg-dx-subtle',
                    )}
                  >
                    <Users size={13} />
                    <span>{uiCopy("Thành viên (")}{activeRoom.memberSubjects.length})</span>
                  </button>
                </div>
              </div>

              {/* MS Teams Top Tabs */}
              <nav aria-label={uiCopy("Chat room tabs")} className="-mb-px flex items-center gap-6 overflow-x-auto">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'chat'}
                  onClick={() => setActiveTab('chat')}
                  className={cn(
                    'whitespace-nowrap border-b-2 pb-2.5 pt-1 text-[13px] font-semibold transition',
                    activeTab === 'chat'
                      ? 'border-[#5B5FC7] text-[#5B5FC7] dark:text-[#a8acf5]'
                      : 'border-transparent text-dx-muted hover:text-dx-fg',
                  )}
                >
                  {uiCopy("Trò chuyện")}
                </button>
                {showSosTabs ? (
                  <>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeTab === 'resources'}
                      onClick={() => setActiveTab('resources')}
                      className={cn(
                        'whitespace-nowrap border-b-2 pb-2.5 pt-1 text-[13px] font-semibold transition',
                        activeTab === 'resources'
                          ? 'border-[#5B5FC7] text-[#5B5FC7] dark:text-[#a8acf5]'
                          : 'border-transparent text-dx-muted hover:text-dx-fg',
                      )}
                    >
                      {uiCopy("Tài nguyên phân bổ")}
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeTab === 'tasks'}
                      onClick={() => setActiveTab('tasks')}
                      className={cn(
                        'whitespace-nowrap border-b-2 pb-2.5 pt-1 text-[13px] font-semibold transition',
                        activeTab === 'tasks'
                          ? 'border-[#5B5FC7] text-[#5B5FC7] dark:text-[#a8acf5]'
                          : 'border-transparent text-dx-muted hover:text-dx-fg',
                      )}
                    >
                      {uiCopy("Công việc & EOP")}
                    </button>
                  </>
                ) : null}
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'shared'}
                  onClick={() => setActiveTab('shared')}
                  className={cn(
                    'whitespace-nowrap border-b-2 pb-2.5 pt-1 text-[13px] font-semibold transition',
                    activeTab === 'shared'
                      ? 'border-[#5B5FC7] text-[#5B5FC7] dark:text-[#a8acf5]'
                      : 'border-transparent text-dx-muted hover:text-dx-fg',
                  )}
                >
                  {uiCopy("Tệp & Chia sẻ (")}{sharedResources.length})
                </button>
              </nav>
            </header>

            {/* TAB 1: CHAT TIMELINE + ANCHORED COMPOSER */}
            {activeTab === 'chat' ? (
              <>
                <div ref={timelineRef} className="flex-1 overflow-y-auto px-6 py-4">
                  {messagesQuery.isLoading ? (
                    <p className="py-8 text-center text-xs text-dx-muted">
                      {uiCopy("Đang tải lịch sử tin nhắn…")}
                    </p>
                  ) : messages.length === 0 ? (
                    <div className="flex h-full items-center justify-center">
                      <p className="text-center text-xs text-dx-muted">
                        {uiCopy("Chưa có tin nhắn nào. Gõ")}{" "} <span className="font-semibold">@</span> {" "}{uiCopy("để tag đồng đội hoặc dán link SynapseDX!")}
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-1">
                      {messages.map((msg, idx) => {
                        const prev = idx > 0 ? messages[idx - 1] : null;
                        const showDateDivider =
                          !prev || dayKeyOf(prev.createdAt) !== dayKeyOf(msg.createdAt);
                        const withinFiveMin =
                          prev &&
                          prev.senderSubject === msg.senderSubject &&
                          !showDateDivider &&
                          new Date(msg.createdAt).getTime() - new Date(prev.createdAt).getTime() <
                            5 * 60_000;
                        const isGrouped = Boolean(withinFiveMin);
                        const isOwn = Boolean(selfSubject && msg.senderSubject === selfSubject);
                        const senderDisplay = friendlyDisplayName(
                          { displayName: msg.senderName, email: msg.senderEmail },
                          msg.senderSubject,
                        );
                        const reactionEntries = Object.entries(msg.reactions || {}).filter(
                          ([, users]) => users.length > 0,
                        );

                        return (
                          <Fragment key={msg.id}>
                            {showDateDivider ? (
                              <div className="my-4 flex items-center gap-3">
                                <div className="h-px flex-1 bg-dx-line" />
                                <span className="text-[11px] font-medium text-dx-muted">
                                  {formatDateDivider(msg.createdAt)}
                                </span>
                                <div className="h-px flex-1 bg-dx-line" />
                              </div>
                            ) : null}

                            <div
                              className={cn(
                                'group relative flex flex-col',
                                isOwn ? 'items-end' : 'items-start',
                                isGrouped ? 'mt-0.5' : 'mt-3.5',
                              )}
                            >
                              {/* Floating Hover Reaction & Reply Toolbar */}
                              <div
                                className={cn(
                                  'pointer-events-none absolute -top-4 z-10 flex items-center gap-0.5 rounded-full border border-dx-line bg-dx-surface px-1.5 py-0.5 opacity-0 shadow-sm transition group-hover:pointer-events-auto group-hover:opacity-100',
                                  isOwn ? 'right-2' : 'left-10',
                                )}
                              >
                                {REACTION_CHOICES.map((emoji) => (
                                  <button
                                    key={emoji}
                                    type="button"
                                    onClick={() =>
                                      reactMut.mutate({ messageId: msg.id, emoji })
                                    }
                                    className="rounded-full px-1 py-0.5 text-xs hover:bg-dx-subtle"
                                  >
                                    {emoji}
                                  </button>
                                ))}
                                <span className="mx-0.5 h-3.5 w-px bg-dx-line" />
                                <button
                                  type="button"
                                  onClick={() => setReplyTo(msg)}
                                  title={uiCopy("Trả lời")}
                                  className="rounded-full p-1 text-dx-muted hover:bg-dx-subtle hover:text-dx-fg"
                                >
                                  <Reply size={12} />
                                </button>
                              </div>

                              <div
                                className={cn(
                                  'flex max-w-[82%] gap-2.5',
                                  isOwn ? 'flex-row-reverse' : 'flex-row',
                                )}
                              >
                                {!isOwn ? (
                                  isGrouped ? (
                                    <div className="w-8 shrink-0" />
                                  ) : (
                                    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-700 text-[11px] font-bold text-white">
                                      {initialsOf(senderDisplay)}
                                    </span>
                                  )
                                ) : null}

                                <div
                                  className={cn(
                                    'flex min-w-0 flex-col',
                                    isOwn ? 'items-end' : 'items-start',
                                  )}
                                >
                                  {!isGrouped ? (
                                    <div className="mb-1 flex items-center gap-2 px-1 text-[11px] text-dx-muted">
                                      {!isOwn ? (
                                        <span className="font-semibold text-dx-fg">
                                          {senderDisplay}
                                        </span>
                                      ) : null}
                                      <span>{formatTimeHm(msg.createdAt)}</span>
                                      {msg.streamEventId ? (
                                        <span
                                          title={`SynapseStream ${msg.streamEventId}`}
                                          className="font-mono text-[10px] text-[#5B5FC7] dark:text-[#a8acf5]"
                                        >
                                          {uiCopy("⚡ stream")}
                                        </span>
                                      ) : null}
                                    </div>
                                  ) : null}

                                  <div
                                    className={cn(
                                      'w-full rounded-xl px-3.5 py-2.5 text-[13px] leading-relaxed',
                                      isOwn
                                        ? 'bg-[#E8EBFA] text-dx-fg dark:bg-[#2E3362]'
                                        : 'bg-[#F3F4F6] text-dx-fg dark:bg-dx-subtle/70',
                                    )}
                                  >
                                    {msg.replyPreview ? (
                                      <div className="mb-2 rounded border-l-2 border-[#5B5FC7] bg-black/[0.04] px-2.5 py-1 text-[11px] text-dx-muted dark:bg-white/[0.06]">
                                        <span className="font-semibold text-dx-fg">
                                          {msg.replyPreview.senderName}
                                        </span>
                                        <p className="truncate">{stripMarkdownPreview(msg.replyPreview.body)}</p>
                                      </div>
                                    ) : null}

                                    <div className="whitespace-pre-wrap break-words">
                                      {renderInlineTokens(msg.body)}
                                    </div>

                                    {msg.attachments?.map((att) => (
                                      <ChatAttachmentCard
                                        key={att.id}
                                        item={att}
                                        onSwitchTab={showSosTabs ? setActiveTab : undefined}
                                        onExpandTable={(item, data) =>
                                          setExpandedTable({
                                            title: data.title || item.title,
                                            columns: data.columns || [],
                                            rows: data.rows || [],
                                            href: data.href || item.href || item.url,
                                          })
                                        }
                                      />
                                    ))}
                                  </div>

                                  {reactionEntries.length > 0 ? (
                                    <div className="mt-1 flex flex-wrap gap-1 px-1">
                                      {reactionEntries.map(([emoji, users]) => (
                                        <button
                                          key={emoji}
                                          type="button"
                                          onClick={() =>
                                            reactMut.mutate({ messageId: msg.id, emoji })
                                          }
                                          className={cn(
                                            'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]',
                                            users.includes(selfSubject)
                                              ? 'border-[#5B5FC7]/50 bg-[#5B5FC7]/10 text-[#5B5FC7] dark:text-[#a8acf5]'
                                              : 'border-dx-line bg-dx-surface text-dx-muted hover:text-dx-fg',
                                          )}
                                        >
                                          <span>{emoji}</span>
                                          <span className="font-semibold">{users.length}</span>
                                        </button>
                                      ))}
                                    </div>
                                  ) : null}
                                </div>
                              </div>
                            </div>
                          </Fragment>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Anchored Bottom Teams Composer */}
                <div className="relative shrink-0 border-t border-dx-line bg-dx-surface px-6 py-3">
                  {mentionCandidates.length > 0 ? (
                    <div
                      role="listbox"
                      aria-label={uiCopy("Chọn thành viên để tag")}
                      className="absolute bottom-full left-6 z-20 mb-2 w-72 overflow-hidden rounded-lg border border-dx-line bg-dx-surface shadow-lg"
                    >
                      <p className="border-b border-dx-line bg-dx-subtle/40 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-dx-muted">
                        {uiCopy("Tag thành viên cùng tổ chức")}
                      </p>
                      {mentionCandidates.map((m) => (
                        <button
                          key={m.subject}
                          type="button"
                          onClick={() => insertMention(m)}
                          className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-dx-subtle"
                        >
                          <span className="font-semibold text-dx-fg">
                            {friendlyDisplayName(m, m.subject)}
                          </span>
                          <span className="truncate text-[11px] text-dx-muted">
                            {m.email || m.roles?.[0]}
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : null}

                  {replyTo ? (
                    <div className="mb-2 flex items-center justify-between rounded-md border-l-2 border-[#5B5FC7] bg-dx-subtle/60 px-3 py-1.5 text-xs">
                      <span className="truncate text-dx-muted">
                        {uiCopy("Đang trả lời")}{" "} <strong>{replyTo.senderName}</strong>:{' '}
                        {stripMarkdownPreview(replyTo.body).slice(0, 80)}
                      </span>
                      <button
                        type="button"
                        onClick={() => setReplyTo(null)}
                        className="ml-2 text-dx-muted hover:text-dx-fg"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  ) : null}

                  {stagedAttachments.length > 0 ? (
                    <div className="mb-2 flex flex-wrap items-center gap-1.5">
                      {stagedAttachments.map((att) => (
                        <span
                          key={att.id}
                          className="inline-flex items-center gap-1.5 rounded-md border border-[#5B5FC7]/30 bg-[#5B5FC7]/10 px-2.5 py-1 text-[11px] font-medium text-[#5B5FC7] dark:text-[#a8acf5]"
                        >
                          {att.title}
                          <button
                            type="button"
                            onClick={() =>
                              setStagedAttachments((p) => p.filter((x) => x.id !== att.id))
                            }
                            className="font-bold hover:text-red-600"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                      <label className="ml-1 inline-flex items-center gap-1.5 text-[11px] text-dx-muted">
                        <input
                          type="checkbox"
                          checked={pinStaged}
                          onChange={(e) => setPinStaged(e.target.checked)}
                        />
                        {uiCopy("Ghim vào Tệp & Chia sẻ")}
                      </label>
                    </div>
                  ) : null}

                  {linkPreview ? (
                    <div className="mb-2 flex items-center justify-between rounded-md border border-[#5B5FC7]/30 bg-[#5B5FC7]/5 px-3 py-1.5 text-xs">
                      <span className="font-medium text-[#5B5FC7] dark:text-[#a8acf5]">
                        {uiCopy("Link Preview:")}{" "} {linkPreview.title} ({linkPreview.total ?? 0} {" "}{uiCopy("bản ghi live)")}
                      </span>
                      <button
                        type="button"
                        onClick={() => setLinkPreview(null)}
                        className="text-[11px] text-dx-muted hover:text-dx-fg"
                      >
                        {uiCopy("Ẩn")}
                      </button>
                    </div>
                  ) : null}

                  <div className="rounded-lg border border-dx-line bg-dx-surface transition focus-within:border-[#5B5FC7] focus-within:ring-1 focus-within:ring-[#5B5FC7]/30">
                    <textarea
                      rows={2}
                      value={draftBody}
                      onChange={(e) => handleDraftChange(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          if (
                            (draftBody.trim() || stagedAttachments.length > 0) &&
                            !sendMut.isPending
                          ) {
                            sendMut.mutate();
                          }
                        }
                      }}
                      placeholder={uiCopy("Nhập tin nhắn… Gõ @ để tag đồng đội hoặc dán link SynapseDX để tải bảng live")}
                      className="block w-full resize-none bg-transparent px-3.5 pt-2.5 pb-1.5 text-[13px] text-dx-fg placeholder:text-dx-muted focus:outline-none"
                    />

                    <div className="flex items-center justify-between border-t border-dx-line/50 px-2.5 py-1.5">
                      <div className="flex flex-wrap items-center gap-1">
                        <input
                          ref={fileInputRef}
                          type="file"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) void handleFilePick(f);
                            e.target.value = '';
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-dx-muted hover:bg-dx-subtle hover:text-dx-fg"
                        >
                          <Paperclip size={13} /> {" "}{uiCopy("Tệp")}
                        </button>
                        <button
                          type="button"
                          onClick={() => setLinkModalOpen(true)}
                          className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-dx-muted hover:bg-dx-subtle hover:text-dx-fg"
                        >
                          <Link2 size={13} /> {" "}{uiCopy("Link / DX")}
                        </button>
                        <button
                          type="button"
                          onClick={() => setTableModalOpen(true)}
                          className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-dx-muted hover:bg-dx-subtle hover:text-dx-fg"
                        >
                          <Table2 size={13} /> {" "}{uiCopy("Bảng biểu")}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDraftBody((b) => (b ? `${b} @` : '@'));
                            setMentionQuery('');
                          }}
                          className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-dx-muted hover:bg-dx-subtle hover:text-dx-fg"
                        >
                          <AtSign size={13} /> {" "}{uiCopy("Tag")}
                        </button>
                      </div>

                      <button
                        type="button"
                        disabled={
                          sendMut.isPending || (!draftBody.trim() && stagedAttachments.length === 0)
                        }
                        onClick={() => sendMut.mutate()}
                        aria-label={uiCopy("Gửi tin nhắn")}
                        className="inline-flex items-center gap-1.5 rounded-md bg-[#5B5FC7] px-3 py-1 text-xs font-semibold text-white transition hover:bg-[#4F52B2] disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <Send size={13} /> {" "}{uiCopy("Gửi")}
                      </button>
                    </div>
                  </div>
                </div>
              </>
            ) : null}

            {/* TAB 2: ALLOCATED SOS RESOURCES (Full-Width Teams Tab) */}
            {activeTab === 'resources' ? (
              <div className="flex-1 space-y-4 overflow-y-auto bg-dx-subtle/15 p-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-base font-semibold text-dx-fg">
                      {uiCopy("Bảng tài nguyên được phân bổ")}
                    </h3>
                    <p className="text-xs text-dx-muted">
                      {uiCopy("Nguồn lực, đội cơ động và điểm trú ẩn gắn trực tiếp với chiến dịch.")}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('chat')}
                    className="rounded-md border border-dx-line bg-dx-surface px-3 py-1.5 text-xs font-medium text-dx-fg hover:bg-dx-subtle"
                  >
                    {uiCopy("Quay lại Trò chuyện")}
                  </button>
                </div>
                {sosResourceItems.map((item) => (
                  <FullWidthResourceTable key={item.id} item={item} />
                ))}
              </div>
            ) : null}

            {/* TAB 3: SOS TASKS & EOP (Full-Width Teams Tab) */}
            {activeTab === 'tasks' ? (
              <div className="flex-1 space-y-4 overflow-y-auto bg-dx-subtle/15 p-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-base font-semibold text-dx-fg">
                      {uiCopy("Bảng công việc, EOP & Điều phối liên quan")}
                    </h3>
                    <p className="text-xs text-dx-muted">
                      {uiCopy("Kế hoạch EOP, lệnh điều phối 4 mắt (HITL), SITREP và công việc hiện trường.")}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('chat')}
                    className="rounded-md border border-dx-line bg-dx-surface px-3 py-1.5 text-xs font-medium text-dx-fg hover:bg-dx-subtle"
                  >
                    {uiCopy("Quay lại Trò chuyện")}
                  </button>
                </div>
                {sosTaskItems.map((item) => item.kind === 'synapse_link' && item.id === 'plan' ? (
                  <article key={item.id} className="space-y-2 rounded-xl border border-dx-line bg-dx-surface p-4">
                    <p className="text-xs font-medium text-dx-muted">{uiCopy("Kế hoạch ứng phó đã duyệt")}</p>
                    {item.description && <>
                      <h4 className="break-words font-semibold text-dx-fg">{item.title}</h4>
                      <p className="whitespace-pre-wrap break-words text-sm text-dx-fg">{item.description}</p>
                    </>}
                    <a href={item.href || item.url} className="inline-flex min-h-9 items-center gap-1 text-sm font-medium text-dx-accent underline">
                      {uiCopy("Mở kế hoạch EOP")} <ArrowUpRight size={14} aria-hidden="true" />
                    </a>
                  </article>
                ) : <FullWidthResourceTable key={item.id} item={item} />)}
              </div>
            ) : null}

            {/* TAB 4: SHARED FILES, LINKS & TABLES */}
            {activeTab === 'shared' ? (
              <div className="flex-1 space-y-6 overflow-y-auto bg-dx-subtle/15 p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-semibold text-dx-fg">
                      {uiCopy("Tệp, Liên kết & Bảng biểu đã chia sẻ")}
                    </h3>
                    <p className="text-xs text-dx-muted">
                      {uiCopy("Mọi tài liệu được ghim trong cuộc trò chuyện này được đồng bộ trực tiếp qua SynapseDX.")}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-md border border-dx-line bg-dx-surface px-3 py-1.5 text-xs font-medium text-dx-fg hover:bg-dx-subtle"
                    >
                      <Paperclip size={13} /> {" "}{uiCopy("Tải tệp lên")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setLinkModalOpen(true)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-dx-line bg-dx-surface px-3 py-1.5 text-xs font-medium text-dx-fg hover:bg-dx-subtle"
                    >
                      <Link2 size={13} /> {" "}{uiCopy("Chia sẻ Link / DX")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setTableModalOpen(true)}
                      className="inline-flex items-center gap-1.5 rounded-md bg-[#5B5FC7] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#4F52B2]"
                    >
                      <Table2 size={13} /> {" "}{uiCopy("Tạo bảng biểu")}
                    </button>
                  </div>
                </div>

                {sharedResources.length === 0 ? (
                  <div className="rounded-xl border border-dx-line bg-dx-surface p-8 text-center text-xs text-dx-muted">
                    {uiCopy("Chưa có tài nguyên nào được ghim trong nhóm. Bấm các nút ở trên để ghim tệp, link SynapseDX hoặc bảng biểu.")}
                  </div>
                ) : (
                  <>
                    {sharedFiles.length > 0 ? (
                      <div className="space-y-2">
                        <h4 className="text-xs font-semibold uppercase tracking-wider text-dx-muted">
                          {uiCopy("Tệp đính kèm (")}{sharedFiles.length})
                        </h4>
                        <div className="grid gap-2 md:grid-cols-2">
                          {sharedFiles.map((f) => (
                            <ChatAttachmentCard
                              key={f.id}
                              item={f}
                              onExpandTable={() => {}}
                            />
                          ))}
                        </div>
                      </div>
                    ) : null}

                    {sharedLinks.length > 0 ? (
                      <div className="space-y-2">
                        <h4 className="text-xs font-semibold uppercase tracking-wider text-dx-muted">
                          {uiCopy("Liên kết nhanh (")}{sharedLinks.length})
                        </h4>
                        <div className="grid gap-2 md:grid-cols-2">
                          {sharedLinks.map((l) => (
                            <a
                              key={l.id}
                              href={l.href || l.url || '#'}
                              className="flex items-center justify-between gap-3 rounded-lg border border-dx-line bg-dx-surface px-3.5 py-2.5 text-xs hover:bg-dx-subtle"
                            >
                              <div className="flex min-w-0 items-center gap-2.5">
                                <Link2 size={15} className="shrink-0 text-[#5B5FC7]" />
                                <div className="min-w-0">
                                  <p className="truncate font-semibold text-dx-fg">{l.title}</p>
                                  <p className="truncate text-[11px] text-dx-muted">
                                    {l.href || l.url}
                                  </p>
                                </div>
                              </div>
                              <ArrowUpRight size={14} className="shrink-0 text-dx-muted" />
                            </a>
                          ))}
                        </div>
                      </div>
                    ) : null}

                    {sharedTables.length > 0 ? (
                      <div className="space-y-4">
                        <h4 className="text-xs font-semibold uppercase tracking-wider text-dx-muted">
                          {uiCopy("Bảng dữ liệu chia sẻ (")}{sharedTables.length})
                        </h4>
                        {sharedTables.map((t) => (
                          <FullWidthResourceTable key={t.id} item={t} />
                        ))}
                      </div>
                    ) : null}
                  </>
                )}
              </div>
            ) : null}
          </>
        )}
      </section>

      {/* OPTIONAL RIGHT SLIDE-OVER PANEL: Room Members (collapsed by default) */}
      {activeRoom && membersPanelOpen ? (
        <aside className="fixed inset-y-0 right-0 z-40 flex w-full max-w-[300px] shrink-0 flex-col border-l border-dx-line bg-dx-surface xl:static xl:z-auto xl:w-[300px]">
          <div className="flex h-14 shrink-0 items-center justify-between border-b border-dx-line px-4">
            <span className="text-xs font-bold text-dx-fg">
              {uiCopy("Thành viên (")}{activeRoom.memberSubjects.length})
            </span>
            <button
              type="button"
              aria-label={uiCopy("Đóng danh sách thành viên")}
              onClick={() => setMembersPanelOpen(false)}
              className="rounded p-1 text-dx-muted hover:bg-dx-subtle hover:text-dx-fg"
            >
              <X size={15} />
            </button>
          </div>

          {activeRoom.kind !== 'dm' ? (
            <div className="shrink-0 border-b border-dx-line p-3">
              <button
                type="button"
                onClick={() => {
                  setSelectedSubs([]);
                  setAddMemberOpen(true);
                }}
                className="flex w-full items-center justify-center gap-1.5 rounded-md bg-[#5B5FC7] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#4F52B2]"
              >
                <UserPlus size={13} /> {" "}{uiCopy("Thêm thành viên")}
              </button>
            </div>
          ) : null}

          {activeRoom.kind !== 'dm' && (
            <form className="space-y-2 border-b border-dx-line p-3" onSubmit={(event) => {
              event.preventDefault();
              if (inboxUsername.trim() && !createRoomMut.isPending) createRoomMut.mutate({
                kind: 'dm', username: inboxUsername.trim(), sourceRoomId: activeRoom.id,
              });
            }}>
              <label className="block text-xs font-medium" htmlFor="group-inbox-username">Inbox theo username</label>
              <input id="group-inbox-username" value={inboxUsername} onChange={event => setInboxUsername(event.target.value)}
                placeholder="@username" maxLength={250} autoComplete="off"
                className="w-full rounded-md border border-dx-line bg-dx-surface p-2 text-sm" />
              <button type="submit" disabled={!inboxUsername.trim() || createRoomMut.isPending}
                className="min-h-9 rounded-md bg-dx-accent-soft px-3 text-xs font-semibold text-dx-fg disabled:opacity-50">Mở tin nhắn riêng</button>
            </form>
          )}
          <div className="flex-1 space-y-1.5 overflow-y-auto p-3">
            {activeRoom.memberSubjects.map((sub) => {
              const prof =
                activeRoom.memberProfiles?.[sub] || members.find((m) => m.subject === sub);
              const name = friendlyDisplayName(prof, sub);
              return (
                <div
                  key={sub}
                  className="flex items-center justify-between gap-2 rounded-lg border border-dx-line/70 bg-dx-subtle/20 px-3 py-2 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#5B5FC7]/15 text-[10px] font-bold text-[#5B5FC7] dark:text-[#a8acf5]">
                      {initialsOf(name)}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-dx-fg">
                        {name} {sub === selfSubject ? '(Bạn)' : ''}
                      </p>
                      {prof?.username || prof?.email ? (
                        <p className="truncate text-[10px] text-dx-muted">{prof.username ? '@' + prof.username : prof.email}</p>
                      ) : null}
                    </div>
                  </div>
                  {prof?.roles?.[0] ? <Pill tone="neutral">{prof.roles[0]}</Pill> : null}
                </div>
              );
            })}
          </div>
        </aside>
      ) : null}

      {/* Modal: Full Table Preview */}
      <Modal
        open={Boolean(expandedTable)}
        onClose={() => setExpandedTable(null)}
        title={expandedTable?.title || uiCopy("Bảng dữ liệu")}
        wide
      >
        {expandedTable ? (
          <div className="space-y-3">
            <div className="max-h-[65vh] overflow-auto rounded-lg border border-dx-line">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="sticky top-0 bg-dx-subtle">
                  <tr className="border-b border-dx-line text-[11px] uppercase tracking-wider text-dx-muted">
                    {expandedTable.columns.map((col) => (
                      <th key={col} className="whitespace-nowrap px-3.5 py-2.5 font-semibold">
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {expandedTable.rows.map((row, idx) => (
                    <tr
                      key={String(row.id || idx)}
                      className="border-b border-dx-line/60 last:border-0 hover:bg-dx-subtle/30"
                    >
                      {expandedTable.columns.map((col) => (
                        <td key={col} className="px-3.5 py-2 text-dx-fg">
                          {String(row[col] ?? '—')}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {expandedTable.href ? (
              <div className="flex justify-end">
                <a
                  href={expandedTable.href}
                  className="inline-flex items-center gap-1 rounded-md bg-[#5B5FC7] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#4F52B2]"
                >
                  {uiCopy("Mở trang nguồn")}{" "} <ArrowUpRight size={13} />
                </a>
              </div>
            ) : null}
          </div>
        ) : null}
      </Modal>

      {/* Modal: New 1-1 DM */}
      <Modal
        open={dmModalOpen}
        onClose={() => setDmModalOpen(false)}
        title={uiCopy("Bắt đầu trò chuyện nội bộ (1-1)")}
      >
        <div className="space-y-2">
          <p className="text-xs text-dx-muted">
            {uiCopy("Chọn đồng nghiệp trong cùng tổ chức để mở cuộc trò chuyện:")}
          </p>
          <div className="max-h-72 space-y-1.5 overflow-y-auto">
            {members.map((m) => (
              <button
                key={m.subject}
                type="button"
                onClick={() => createRoomMut.mutate({ kind: 'dm', memberSubjects: [m.subject] })}
                className="flex w-full items-center justify-between rounded-lg border border-dx-line px-3 py-2 text-left text-xs hover:bg-dx-subtle"
              >
                <div>
                  <p className="font-semibold text-dx-fg">
                    {friendlyDisplayName(m, m.subject)} {m.subject === selfSubject ? '(Tôi)' : ''}
                  </p>
                  {m.email ? <p className="text-[10px] text-dx-muted">{m.email}</p> : null}
                </div>
                {m.roles?.length ? <Pill tone="neutral">{m.roles.join(', ')}</Pill> : null}
              </button>
            ))}
          </div>
        </div>
      </Modal>

      {/* Modal: New Group Chat */}
      <Modal open={groupModalOpen} onClose={() => setGroupModalOpen(false)} title={uiCopy("Tạo nhóm chat mới")}>
        <div className="space-y-3">
          <div>
            <label className="text-xs font-semibold text-dx-fg">{uiCopy("Tên nhóm chat *")}</label>
            <input
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
              placeholder={uiCopy("Ví dụ: Tổ trực chiến hạ tầng Hải Châu")}
              className="mt-1 w-full rounded-lg border border-dx-line bg-dx-surface px-3 py-2 text-xs text-dx-fg"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-dx-fg">{uiCopy("Mô tả ngắn")}</label>
            <input
              value={newGroupDesc}
              onChange={(e) => setNewGroupDesc(e.target.value)}
              placeholder={uiCopy("Điều phối hiện trường & chia sẻ dữ liệu trực tiếp")}
              className="mt-1 w-full rounded-lg border border-dx-line bg-dx-surface px-3 py-2 text-xs text-dx-fg"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-dx-fg">{uiCopy("Thành viên tham gia")}</label>
            <div className="mt-1 max-h-48 space-y-1 overflow-y-auto rounded-lg border border-dx-line p-2">
              {members.map((m) => (
                <label
                  key={m.subject}
                  className="flex items-center gap-2 rounded-md px-2 py-1 text-xs hover:bg-dx-subtle"
                >
                  <input
                    type="checkbox"
                    checked={selectedSubs.includes(m.subject) || m.subject === selfSubject}
                    disabled={m.subject === selfSubject}
                    onChange={(e) =>
                      setSelectedSubs((prev) =>
                        e.target.checked ? [...prev, m.subject] : prev.filter((x) => x !== m.subject),
                      )
                    }
                  />
                  <span className="font-medium text-dx-fg">{friendlyDisplayName(m, m.subject)}</span>
                  {m.email ? <span className="text-[10px] text-dx-muted">({m.email})</span> : null}
                </label>
              ))}
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setGroupModalOpen(false)}>
              {uiCopy("Hủy")}
            </Button>
            <Button
              variant="primary"
              disabled={!newGroupName.trim() || createRoomMut.isPending}
              onClick={() =>
                createRoomMut.mutate({
                  kind: 'group',
                  name: newGroupName.trim(),
                  description: newGroupDesc.trim() || undefined,
                  memberSubjects: selectedSubs,
                })
              }
            >
              {uiCopy("Tạo nhóm")}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal: Add Members */}
      <Modal
        open={addMemberOpen}
        onClose={() => setAddMemberOpen(false)}
        title={uiCopy("Thêm thành viên vào nhóm")}
      >
        <div className="space-y-3">
          <div className="max-h-56 space-y-1 overflow-y-auto rounded-lg border border-dx-line p-2">
            {members.map((m) => {
              const already = activeRoom?.memberSubjects.includes(m.subject);
              return (
                <label
                  key={m.subject}
                  className="flex items-center gap-2 rounded-md px-2 py-1 text-xs hover:bg-dx-subtle"
                >
                  <input
                    type="checkbox"
                    disabled={already}
                    checked={already || selectedSubs.includes(m.subject)}
                    onChange={(e) =>
                      setSelectedSubs((prev) =>
                        e.target.checked ? [...prev, m.subject] : prev.filter((x) => x !== m.subject),
                      )
                    }
                  />
                  <span>{friendlyDisplayName(m, m.subject)}</span>
                  {m.email ? <span className="text-[10px] text-dx-muted">({m.email})</span> : null}
                  {already ? <span className="text-[10px] text-dx-muted">{uiCopy("(Đã trong nhóm)")}</span> : null}
                </label>
              );
            })}
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setAddMemberOpen(false)}>
              {uiCopy("Đóng")}
            </Button>
            <Button
              variant="primary"
              disabled={selectedSubs.length === 0 || addMembersMut.isPending}
              onClick={() => addMembersMut.mutate()}
            >
              {uiCopy("Thêm thành viên")}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal: Share Link / SynapseDX Live Resource */}
      <Modal
        open={linkModalOpen}
        onClose={() => setLinkModalOpen(false)}
        title={uiCopy("Chia sẻ Link hoặc Tài nguyên SynapseDX")}
      >
        <div className="space-y-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-dx-muted">
              {uiCopy("Chọn nhanh bảng tài nguyên sống")}
            </p>
            <div className="mt-1.5 grid gap-1.5">
              {LINK_PRESETS.map((p) => (
                <button
                  key={p.url + p.kind}
                  type="button"
                  onClick={() => void handleConfirmPresetShare(p)}
                  className="flex items-center justify-between rounded-lg border border-dx-line px-3 py-2 text-left text-xs font-medium text-dx-fg hover:bg-dx-subtle"
                >
                  <span>{p.label}</span>
                  <span className="text-[10px] text-[#5B5FC7]">{uiCopy("+ Đính kèm & Tải live")}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="border-t border-dx-line pt-3">
            <label className="text-xs font-semibold text-dx-fg">
              {uiCopy("Hoặc dán link SynapseDX / link ngoài")}
            </label>
            <input
              value={linkUrlInput}
              onChange={(e) => setLinkUrlInput(e.target.value)}
              placeholder="/workspace?product=sos&page=sos-eop-console hoặc https://..."
              className="mt-1 w-full rounded-lg border border-dx-line bg-dx-surface px-3 py-2 text-xs text-dx-fg"
            />
            <input
              value={linkTitleInput}
              onChange={(e) => setLinkTitleInput(e.target.value)}
              placeholder={uiCopy("Tiêu đề hiển thị (tùy chọn)")}
              className="mt-2 w-full rounded-lg border border-dx-line bg-dx-surface px-3 py-2 text-xs text-dx-fg"
            />
            <div className="mt-3 flex justify-end gap-2">
              <Button variant="ghost" onClick={() => void handleConfirmLinkShare(true)}>
                {uiCopy("Ghim vào Tệp & Chia sẻ")}
              </Button>
              <Button variant="primary" onClick={() => void handleConfirmLinkShare(false)}>
                {uiCopy("Đính kèm vào tin nhắn")}
              </Button>
            </div>
          </div>
        </div>
      </Modal>

      {/* Modal: Share Custom Table */}
      <Modal open={tableModalOpen} onClose={() => setTableModalOpen(false)} title={uiCopy("Chèn & chia sẻ Bảng biểu")}>
        <div className="space-y-3">
          <div>
            <label className="text-xs font-semibold text-dx-fg">{uiCopy("Tiêu đề bảng")}</label>
            <input
              value={tableTitleInput}
              onChange={(e) => setTableTitleInput(e.target.value)}
              className="mt-1 w-full rounded-lg border border-dx-line bg-dx-surface px-3 py-2 text-xs text-dx-fg"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-dx-fg">
              {uiCopy("Dữ liệu CSV (dòng đầu là tên cột)")}
            </label>
            <textarea
              rows={5}
              value={tableCsvInput}
              onChange={(e) => setTableCsvInput(e.target.value)}
              className="mt-1 w-full rounded-lg border border-dx-line bg-dx-surface px-3 py-2 font-mono text-xs text-dx-fg"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setTableModalOpen(false)}>
              {uiCopy("Hủy")}
            </Button>
            <Button variant="primary" onClick={handleConfirmTableShare}>
              {uiCopy("Chèn bảng & Ghim")}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
