// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/**
 * Org-internal Common Workspace Chat & Inbox backed by Tier-1 SynapseBase + SynapseStream.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowUpRight,
  AtSign,
  Download,
  ExternalLink,
  FileText,
  Hash,
  Inbox as InboxIcon,
  Link2,
  MessageSquare,
  PanelRightClose,
  PanelRightOpen,
  Paperclip,
  Pin,
  Plus,
  RefreshCw,
  Reply,
  Search,
  Send,
  Siren,
  Table2,
  UserPlus,
  Users,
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
  type UnfurlResult,
} from '../../lib/chatApi';
import { relativeTime } from '../../lib/format';
import { useToastStore } from '../../stores/toastStore';
import { Button, EmptyState, Pill } from '../ui';
import { Modal } from '../Modal';
import { cn } from '../../lib/utils';

const REACTION_CHOICES = ['👍', '✅', '🚨', '👀', '🙏', '❤️'] as const;

const LINK_PRESETS = [
  {
    label: 'SOS · Bảng tài nguyên phân bổ',
    kind: 'sos_resources',
    url: '/workspace?product=sos&page=sos-resource-registry',
  },
  {
    label: 'SOS · Bảng công việc & nhiệm vụ (EOP / Dispatch / SITREP)',
    kind: 'sos_tasks',
    url: '/workspace?product=sos&page=sos-eop-console',
  },
  {
    label: 'SOS · Trung tâm điều phối 4 mắt (Dispatch)',
    kind: 'synapse_link',
    url: '/workspace?product=sos&page=sos-dispatch-board',
  },
  {
    label: 'City · Hàng đợi sự cố (Incident Desk)',
    kind: 'synapse_link',
    url: '/workspace?product=city&page=city-incident-desk',
  },
  {
    label: 'City · Xưởng bảo trì (Work Orders)',
    kind: 'synapse_link',
    url: '/workspace?product=city&page=city-maintenance-workshop',
  },
];

function LiveResourceTableCard({
  item,
  compact = false,
}: {
  item: ChatAttachment;
  compact?: boolean;
}) {
  const isLiveType =
    item.kind === 'sos_resources' ||
    item.kind === 'sos_tasks' ||
    item.kind === 'dataset_table' ||
    item.kind === 'synapse_link';

  const hasInlineTable = Array.isArray(item.columns) && Array.isArray(item.rows);

  const unfurl = useQuery({
    queryKey: ['chat-unfurl', item.kind, item.url || '', item.datasetSlug || '', item.emergencyEventId || ''],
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

  if (item.kind === 'file') {
    return (
      <div className="mt-2 flex items-center justify-between gap-3 rounded-xl border border-dx-line bg-dx-subtle/50 px-3 py-2 text-xs">
        <div className="flex min-w-0 items-center gap-2">
          <FileText size={16} className="shrink-0 text-teal-600" />
          <div className="min-w-0">
            <p className="truncate font-semibold text-dx-fg">{item.filename || item.title}</p>
            <p className="text-[10px] text-dx-muted">
              {item.contentType || 'file'} · {item.size ? `${Math.max(1, Math.round(item.size / 1024))} KB` : '—'}
            </p>
          </div>
        </div>
        {item.fileId ? (
          <button
            type="button"
            onClick={() => void downloadChatAttachmentFile(item.fileId!, item.filename || item.title)}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-dx-line bg-dx-surface px-2.5 py-1 text-[11px] font-semibold text-dx-fg hover:bg-dx-subtle"
          >
            <Download size={12} /> Tải về
          </button>
        ) : null}
      </div>
    );
  }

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

  if (item.kind === 'link' || (data && (!data.columns || !data.rows))) {
    const href = data?.href || data?.url || item.href || item.url || '#';
    const isInternal = href.startsWith('/');
    return (
      <a
        href={href}
        target={isInternal ? undefined : '_blank'}
        rel={isInternal ? undefined : 'noreferrer'}
        className="mt-2 flex items-center justify-between gap-3 rounded-xl border border-dx-line bg-dx-subtle/40 px-3 py-2 text-xs hover:bg-dx-subtle"
      >
        <div className="flex min-w-0 items-center gap-2">
          <Link2 size={14} className="shrink-0 text-sky-600" />
          <div className="min-w-0">
            <p className="truncate font-semibold text-dx-fg">{data?.title || item.title}</p>
            <p className="truncate text-[10px] text-dx-muted">{data?.subtitle || href}</p>
          </div>
        </div>
        <ExternalLink size={13} className="shrink-0 text-dx-muted" />
      </a>
    );
  }

  const cols = data?.columns || [];
  const rows = (data?.rows || []).slice(0, compact ? 5 : 10);
  const href = data?.href || item.href || item.url;

  return (
    <div className="mt-2 overflow-hidden rounded-xl border border-dx-line bg-dx-surface shadow-2xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dx-line bg-dx-subtle/50 px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <Table2 size={14} className="shrink-0 text-teal-600" />
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-dx-fg">{data?.title || item.title}</p>
            {data?.subtitle ? <p className="truncate text-[10px] text-dx-muted">{data.subtitle}</p> : null}
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {!hasInlineTable ? (
            <button
              type="button"
              onClick={() => void unfurl.refetch()}
              title="Làm mới dữ liệu trực tiếp"
              className="inline-flex items-center gap-1 rounded-md border border-dx-line bg-dx-surface px-2 py-0.5 text-[10px] font-medium text-dx-muted hover:text-dx-fg"
            >
              <RefreshCw size={11} className={unfurl.isFetching ? 'animate-spin' : ''} /> Làm mới
            </button>
          ) : null}
          {href ? (
            <a
              href={href}
              className="inline-flex items-center gap-1 rounded-md bg-teal-600/10 px-2 py-0.5 text-[10px] font-semibold text-teal-700 hover:bg-teal-600/20 dark:text-teal-300"
            >
              Mở <ArrowUpRight size={11} />
            </a>
          ) : null}
        </div>
      </div>

      {unfurl.isLoading && !hasInlineTable ? (
        <div className="p-3 text-[11px] text-dx-muted">Đang tải dữ liệu trực tiếp từ SynapseDX…</div>
      ) : rows.length === 0 ? (
        <div className="p-3 text-[11px] text-dx-muted">Chưa có bản ghi nào trong bảng này.</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-[11px]">
            <thead>
              <tr className="border-b border-dx-line bg-dx-subtle/30 text-[10px] uppercase tracking-wider text-dx-muted">
                {cols.map((col) => (
                  <th key={col} className="whitespace-nowrap px-2.5 py-1.5 font-semibold">
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, idx) => (
                <tr key={String(row.id || idx)} className="border-b border-dx-line/60 last:border-0 hover:bg-dx-subtle/20">
                  {cols.map((col) => (
                    <td key={col} className="max-w-[190px] truncate px-2.5 py-1.5 text-dx-fg">
                      {String(row[col] ?? '—')}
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

function renderBodyWithMentions(body: string) {
  const parts = body.split(/(@[A-Za-z0-9._%+-]+(?:@[A-Za-z0-9.-]+\.[A-Za-z]{2,})?)/g);
  return parts.map((part, i) =>
    part.startsWith('@') && part.length > 1 ? (
      <span
        key={i}
        className="mx-0.5 inline-block rounded bg-sky-500/15 px-1.5 py-0.2 font-semibold text-sky-700 dark:text-sky-300"
      >
        {part}
      </span>
    ) : (
      <span key={i}>{part}</span>
    ),
  );
}

export function ChatWorkspace({
  product = 'city',
  initialRoomId,
}: {
  product?: 'city' | 'sos';
  initialRoomId?: string;
}) {
  const queryClient = useQueryClient();
  const pushToast = useToastStore((s) => s.push);

  const [filterKind, setFilterKind] = useState<'all' | 'dm' | 'group' | 'sos_campaign'>('all');
  const [searchText, setSearchText] = useState('');
  const [activeRoomId, setActiveRoomId] = useState<string>(initialRoomId || '');
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [drawerTab, setDrawerTab] = useState<'tables' | 'files' | 'links' | 'members'>('tables');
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
  const messagesEndRef = useRef<HTMLDivElement>(null);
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
    }
  }, [initialRoomId]);

  useEffect(() => {
    if (!activeRoomId && rooms.length > 0) {
      const preferred =
        product === 'sos' ? rooms.find((r) => r.kind === 'sos_campaign') || rooms[0] : rooms[0];
      setActiveRoomId(preferred.id);
    }
  }, [activeRoomId, product, rooms]);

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
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeRoomId, messages.length]);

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
    const match = draftBody.match(/(?:https?:\/\/[^\s]+|\/workspace\?[^\s]+|\/admin\/[^\s]+)/i);
    if (!match) {
      setLinkPreview(null);
      return;
    }
    const url = match[0];
    const timer = window.setTimeout(() => {
      void unfurlChatResource({ url })
        .then((res) => setLinkPreview(res))
        .catch(() => setLinkPreview(null));
    }, 350);
    return () => window.clearTimeout(timer);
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
      setNewGroupName('');
      setNewGroupDesc('');
      setSelectedSubs([]);
      setActiveRoomId(room.id);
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
      if (q && !r.name.toLowerCase().includes(q) && !(r.lastMessagePreview || '').toLowerCase().includes(q)) {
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
    const handle = member.email || member.displayName || member.subject;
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
        pushToast('Đã ghim liên kết vào mục Chia sẻ của nhóm');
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

  const sharedTables = (activeRoom?.sharedResources || []).filter((s) =>
    ['sos_resources', 'sos_tasks', 'dataset_table', 'table', 'synapse_link'].includes(s.kind),
  );
  const sharedFiles = (activeRoom?.sharedResources || []).filter((s) => s.kind === 'file');
  const sharedLinks = (activeRoom?.sharedResources || []).filter((s) =>
    ['link', 'synapse_link'].includes(s.kind),
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-teal-600">
            SynapseDX Common Workspace · H-Layer Communications
          </p>
          <h1 className="mt-0.5 text-2xl font-semibold tracking-tight text-dx-fg">
            Chat nhóm &amp; Hộp thư nội bộ tổ chức
          </h1>
          <p className="text-xs text-dx-muted">
            Nhắn tin nội bộ trong cùng tổ chức, @tag thành viên đồng bộ Inbox, chia sẻ file, bảng biểu &amp; tài nguyên trực tiếp qua SynapseStream.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-dx-line bg-dx-surface px-3 py-1 text-[11px] font-medium text-dx-fg">
            <span
              className={cn(
                'h-2 w-2 rounded-full',
                streamConnected ? 'animate-pulse bg-emerald-500' : 'bg-amber-400',
              )}
            />
            {streamConnected ? 'SynapseStream · Live' : 'Đang đồng bộ stream…'}
          </span>
        </div>
      </div>

      <div className="grid min-h-[680px] grid-cols-1 overflow-hidden rounded-2xl border border-dx-line bg-dx-surface shadow-sm lg:grid-cols-[290px_minmax(0,1fr)] xl:grid-cols-[290px_minmax(0,1fr)_auto]">
        {/* LEFT RAIL: Inbox & Group Chat list */}
        <aside className="flex flex-col border-b border-dx-line bg-dx-subtle/30 lg:border-b-0 lg:border-r">
          <div className="space-y-2.5 border-b border-dx-line p-3">
            <div className="flex items-center gap-1.5">
              <Button
                variant="ghost"
                className="flex-1 justify-center text-xs"
                onClick={() => setDmModalOpen(true)}
              >
                <InboxIcon size={13} /> Nhắn riêng
              </Button>
              <Button
                variant="primary"
                className="flex-1 justify-center text-xs"
                onClick={() => {
                  setSelectedSubs([]);
                  setGroupModalOpen(true);
                }}
              >
                <Plus size={13} /> Tạo nhóm
              </Button>
            </div>
            <div className="relative">
              <Search size={13} className="absolute left-2.5 top-2.5 text-dx-muted" />
              <input
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Tìm nhóm hoặc thành viên…"
                className="w-full rounded-xl border border-dx-line bg-dx-surface py-1.5 pl-8 pr-3 text-xs text-dx-fg placeholder:text-dx-muted focus:border-teal-500 focus:outline-none"
              />
            </div>
            <div className="flex gap-1">
              {(
                [
                  { id: 'all', label: 'Tất cả' },
                  { id: 'dm', label: 'Hộp thư' },
                  { id: 'group', label: 'Nhóm' },
                  { id: 'sos_campaign', label: 'SOS' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterKind(tab.id)}
                  className={cn(
                    'flex-1 rounded-lg px-2 py-1 text-[11px] font-semibold transition',
                    filterKind === tab.id
                      ? 'bg-teal-600 text-white'
                      : 'text-dx-muted hover:bg-dx-subtle hover:text-dx-fg',
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 space-y-1 overflow-y-auto p-2">
            {roomsQuery.isLoading ? (
              <div className="space-y-2 p-2">
                <div className="h-12 animate-pulse rounded-xl bg-dx-subtle" />
                <div className="h-12 animate-pulse rounded-xl bg-dx-subtle" />
              </div>
            ) : filteredRooms.length === 0 ? (
              <div className="p-4 text-center text-xs text-dx-muted">
                Chưa có cuộc hội thoại nào. Tạo tin nhắn DM hoặc nhóm mới ở trên!
              </div>
            ) : (
              filteredRooms.map((r) => {
                const isActive = r.id === activeRoomId;
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setActiveRoomId(r.id)}
                    className={cn(
                      'flex w-full items-start gap-2.5 rounded-xl p-2.5 text-left transition',
                      isActive
                        ? 'bg-teal-600/10 ring-1 ring-teal-500/40'
                        : 'hover:bg-dx-subtle/80',
                    )}
                  >
                    <span
                      className={cn(
                        'mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-white',
                        r.kind === 'sos_campaign'
                          ? 'bg-orange-600'
                          : r.kind === 'dm'
                            ? 'bg-sky-600'
                            : 'bg-teal-600',
                      )}
                    >
                      {r.kind === 'sos_campaign' ? (
                        <Siren size={14} />
                      ) : r.kind === 'dm' ? (
                        <InboxIcon size={14} />
                      ) : (
                        <Hash size={14} />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <p className="truncate text-xs font-semibold text-dx-fg">{r.name}</p>
                        {(r.unreadCount || 0) > 0 ? (
                          <span className="rounded-full bg-orange-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                            {r.unreadCount}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-0.5 truncate text-[11px] text-dx-muted">
                        {r.lastMessagePreview || `${r.memberSubjects.length} thành viên`}
                      </p>
                      <p className="mt-0.5 text-[10px] text-dx-muted/80">
                        {relativeTime(r.lastMessageAt || r.updatedAt)}
                      </p>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* CENTER PANE: Message Stream + Rich Composer */}
        <section className="flex min-h-[600px] min-w-0 flex-col bg-dx-surface">
          {!activeRoom ? (
            <div className="flex flex-1 items-center justify-center p-8">
              <EmptyState
                icon={<MessageSquare size={28} />}
                title="Chọn hoặc tạo một phòng chat"
                message="Nhắn tin 1-1 trong tổ chức hoặc mở phòng điều phối SOS kèm bảng tài nguyên & công việc."
                action={
                  <Button variant="primary" onClick={() => setGroupModalOpen(true)}>
                    <Plus size={14} /> Tạo nhóm chat mới
                  </Button>
                }
              />
            </div>
          ) : (
            <>
              {/* Header */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-dx-line px-4 py-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="truncate text-sm font-semibold text-dx-fg">{activeRoom.name}</h2>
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
                        ? 'Chiến dịch SOS'
                        : activeRoom.kind === 'dm'
                          ? 'Hộp thư DM'
                          : 'Nhóm chat'}
                    </Pill>
                  </div>
                  <p className="mt-0.5 truncate text-[11px] text-dx-muted">
                    {activeRoom.memberSubjects.length} thành viên · {activeRoom.sharedResources.length} mục đã chia sẻ
                    {activeRoom.description ? ` · ${activeRoom.description}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  {activeRoom.kind !== 'dm' ? (
                    <Button
                      variant="ghost"
                      className="text-xs"
                      onClick={() => {
                        setSelectedSubs([]);
                        setAddMemberOpen(true);
                      }}
                    >
                      <UserPlus size={14} /> Thêm người
                    </Button>
                  ) : null}
                  <Button
                    variant="ghost"
                    className="text-xs"
                    onClick={() => setDrawerOpen((v) => !v)}
                  >
                    {drawerOpen ? <PanelRightClose size={14} /> : <PanelRightOpen size={14} />}
                    Chia sẻ ({activeRoom.sharedResources.length})
                  </Button>
                </div>
              </div>

              {/* Timeline */}
              <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
                {messagesQuery.isLoading ? (
                  <p className="text-xs text-dx-muted">Đang tải lịch sử tin nhắn…</p>
                ) : messages.length === 0 ? (
                  <p className="py-8 text-center text-xs text-dx-muted">
                    Chưa có tin nhắn nào. Hãy gõ @ để tag thành viên hoặc chia sẻ liên kết / bảng biểu!
                  </p>
                ) : (
                  messages.map((msg) => (
                    <div
                      key={msg.id}
                      className={cn(
                        'group rounded-2xl border p-3 transition',
                        msg.senderSubject === selfSubject
                          ? 'border-teal-500/25 bg-teal-500/[0.04]'
                          : 'border-dx-line bg-dx-subtle/20',
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-800 text-[10px] font-bold text-white">
                            {msg.senderName.slice(0, 2).toUpperCase()}
                          </span>
                          <span className="truncate text-xs font-semibold text-dx-fg">{msg.senderName}</span>
                          {msg.senderEmail ? (
                            <span className="hidden truncate text-[10px] text-dx-muted sm:inline">
                              {msg.senderEmail}
                            </span>
                          ) : null}
                        </div>
                        <div className="flex items-center gap-1.5 text-[10px] text-dx-muted">
                          {msg.streamEventId ? (
                            <span title={`SynapseStream event ${msg.streamEventId}`} className="font-mono text-emerald-600">
                              ⚡ stream
                            </span>
                          ) : null}
                          <span>{relativeTime(msg.createdAt)}</span>
                          <button
                            type="button"
                            onClick={() => setReplyTo(msg)}
                            className="rounded p-1 text-dx-muted hover:bg-dx-subtle hover:text-dx-fg"
                            title="Trả lời"
                          >
                            <Reply size={12} />
                          </button>
                        </div>
                      </div>

                      {msg.replyPreview ? (
                        <div className="mt-1.5 rounded-lg border-l-2 border-teal-500 bg-dx-subtle/60 px-2.5 py-1 text-[11px] text-dx-muted">
                          <span className="font-semibold">{msg.replyPreview.senderName}:</span>{' '}
                          {msg.replyPreview.body}
                        </div>
                      ) : null}

                      <div className="mt-1.5 whitespace-pre-wrap text-[13px] leading-relaxed text-dx-fg">
                        {renderBodyWithMentions(msg.body)}
                      </div>

                      {msg.attachments?.map((att) => (
                        <LiveResourceTableCard key={att.id} item={att} />
                      ))}

                      <div className="mt-2 flex flex-wrap items-center gap-1">
                        {Object.entries(msg.reactions || {}).map(([emoji, users]) => (
                          <button
                            key={emoji}
                            type="button"
                            onClick={() => reactMut.mutate({ messageId: msg.id, emoji })}
                            className={cn(
                              'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]',
                              users.includes(selfSubject)
                                ? 'border-teal-500 bg-teal-500/10 text-teal-700 dark:text-teal-300'
                                : 'border-dx-line bg-dx-surface text-dx-muted hover:text-dx-fg',
                            )}
                          >
                            <span>{emoji}</span>
                            <span className="font-semibold">{users.length}</span>
                          </button>
                        ))}
                        <div className="ml-1 flex items-center gap-0.5 opacity-60 transition group-hover:opacity-100">
                          {REACTION_CHOICES.map((emoji) => (
                            <button
                              key={emoji}
                              type="button"
                              onClick={() => reactMut.mutate({ messageId: msg.id, emoji })}
                              className="rounded px-1 py-0.5 text-[11px] hover:bg-dx-subtle"
                            >
                              {emoji}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  ))
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Composer */}
              <div className="relative border-t border-dx-line bg-dx-subtle/20 p-3">
                {mentionCandidates.length > 0 ? (
                  <div
                    role="listbox"
                    aria-label="Chọn thành viên để tag"
                    className="absolute bottom-full left-3 z-20 mb-2 w-72 overflow-hidden rounded-xl border border-dx-line bg-dx-surface shadow-lg"
                  >
                    <p className="border-b border-dx-line px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-dx-muted">
                      Tag thành viên cùng tổ chức
                    </p>
                    {mentionCandidates.map((m) => (
                      <button
                        key={m.subject}
                        type="button"
                        onClick={() => insertMention(m)}
                        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-dx-subtle"
                      >
                        <span className="font-semibold text-dx-fg">{m.displayName || m.subject}</span>
                        <span className="truncate text-[10px] text-dx-muted">{m.email || m.roles?.[0]}</span>
                      </button>
                    ))}
                  </div>
                ) : null}

                {replyTo ? (
                  <div className="mb-2 flex items-center justify-between rounded-lg bg-dx-subtle px-3 py-1.5 text-xs">
                    <span className="truncate text-dx-muted">
                      Đang trả lời <strong>{replyTo.senderName}</strong>: {replyTo.body.slice(0, 70)}
                    </span>
                    <button type="button" onClick={() => setReplyTo(null)} className="text-[11px] font-semibold text-dx-muted hover:text-dx-fg">
                      Hủy
                    </button>
                  </div>
                ) : null}

                {stagedAttachments.length > 0 ? (
                  <div className="mb-2 flex flex-wrap items-center gap-1.5">
                    {stagedAttachments.map((att) => (
                      <span
                        key={att.id}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-teal-300 bg-teal-50 px-2.5 py-1 text-[11px] font-medium text-teal-800 dark:border-teal-800 dark:bg-teal-950/40 dark:text-teal-200"
                      >
                        {att.title}
                        <button
                          type="button"
                          onClick={() => setStagedAttachments((p) => p.filter((x) => x.id !== att.id))}
                          className="font-bold hover:text-red-600"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                    <label className="ml-1 inline-flex items-center gap-1 text-[11px] text-dx-muted">
                      <input
                        type="checkbox"
                        checked={pinStaged}
                        onChange={(e) => setPinStaged(e.target.checked)}
                      />
                      Ghim vào mục Chia sẻ
                    </label>
                  </div>
                ) : null}

                {linkPreview ? (
                  <div className="mb-2 rounded-xl border border-sky-300/60 bg-sky-50/50 p-2 text-xs dark:border-sky-800 dark:bg-sky-950/20">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-sky-800 dark:text-sky-200">
                        Link Preview: {linkPreview.title} ({linkPreview.total ?? 0} bản ghi live)
                      </span>
                      <button
                        type="button"
                        onClick={() => setLinkPreview(null)}
                        className="text-[10px] text-dx-muted hover:text-dx-fg"
                      >
                        Ẩn
                      </button>
                    </div>
                  </div>
                ) : null}

                <div className="flex items-end gap-2">
                  <textarea
                    rows={2}
                    value={draftBody}
                    onChange={(e) => handleDraftChange(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        if ((draftBody.trim() || stagedAttachments.length > 0) && !sendMut.isPending) {
                          sendMut.mutate();
                        }
                      }
                    }}
                    placeholder="Nhập tin nhắn… Gõ @ để tag đồng đội hoặc dán link /workspace để tải bảng live"
                    className="flex-1 resize-none rounded-xl border border-dx-line bg-dx-surface px-3 py-2 text-xs text-dx-fg placeholder:text-dx-muted focus:border-teal-500 focus:outline-none"
                  />
                  <Button
                    variant="primary"
                    disabled={sendMut.isPending || (!draftBody.trim() && stagedAttachments.length === 0)}
                    onClick={() => sendMut.mutate()}
                    className="h-[58px] px-4"
                  >
                    <Send size={14} /> Gửi
                  </Button>
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-1.5">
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
                    className="inline-flex items-center gap-1 rounded-lg border border-dx-line bg-dx-surface px-2.5 py-1 text-[11px] font-medium text-dx-fg hover:bg-dx-subtle"
                  >
                    <Paperclip size={12} /> File
                  </button>
                  <button
                    type="button"
                    onClick={() => setLinkModalOpen(true)}
                    className="inline-flex items-center gap-1 rounded-lg border border-dx-line bg-dx-surface px-2.5 py-1 text-[11px] font-medium text-dx-fg hover:bg-dx-subtle"
                  >
                    <Link2 size={12} /> Chia sẻ Link / Tài nguyên DX
                  </button>
                  <button
                    type="button"
                    onClick={() => setTableModalOpen(true)}
                    className="inline-flex items-center gap-1 rounded-lg border border-dx-line bg-dx-surface px-2.5 py-1 text-[11px] font-medium text-dx-fg hover:bg-dx-subtle"
                  >
                    <Table2 size={12} /> Bảng biểu
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDraftBody((b) => (b ? `${b} @` : '@'));
                      setMentionQuery('');
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-dx-line bg-dx-surface px-2.5 py-1 text-[11px] font-medium text-dx-fg hover:bg-dx-subtle"
                  >
                    <AtSign size={12} /> Tag
                  </button>
                </div>
              </div>
            </>
          )}
        </section>

        {/* RIGHT DRAWER: Shared Resources, Allocated Tables & Members */}
        {activeRoom && drawerOpen ? (
          <aside className="flex w-full flex-col border-t border-dx-line bg-dx-subtle/20 xl:w-[400px] xl:border-l xl:border-t-0">
            <div className="flex items-center justify-between border-b border-dx-line px-3.5 py-2.5">
              <div className="flex items-center gap-1.5">
                <Pin size={14} className="text-orange-600" />
                <span className="text-xs font-semibold text-dx-fg">Tài nguyên &amp; Bảng chia sẻ</span>
              </div>
              <button
                type="button"
                onClick={() => setLinkModalOpen(true)}
                className="inline-flex items-center gap-1 rounded-lg bg-teal-600/10 px-2 py-1 text-[11px] font-semibold text-teal-700 hover:bg-teal-600/20 dark:text-teal-300"
              >
                <Plus size={12} /> Ghim thêm
              </button>
            </div>

            <div className="flex gap-1 border-b border-dx-line px-3 py-2">
              {(
                [
                  { id: 'tables', label: `Bảng (${sharedTables.length})` },
                  { id: 'files', label: `File (${sharedFiles.length})` },
                  { id: 'links', label: `Link (${sharedLinks.length})` },
                  { id: 'members', label: `Thành viên (${activeRoom.memberSubjects.length})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setDrawerTab(tab.id)}
                  className={cn(
                    'rounded-lg px-2 py-1 text-[11px] font-semibold',
                    drawerTab === tab.id ? 'bg-dx-surface text-dx-fg shadow-2xs ring-1 ring-dx-line' : 'text-dx-muted hover:text-dx-fg',
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto p-3">
              {drawerTab === 'tables' ? (
                sharedTables.length === 0 ? (
                  <p className="py-6 text-center text-xs text-dx-muted">
                    Chưa có bảng biểu được ghim. Bấm &ldquo;Chia sẻ Link / Tài nguyên DX&rdquo; hoặc tạo phòng từ SOS để tự tải bảng tài nguyên &amp; công việc!
                  </p>
                ) : (
                  sharedTables.map((item) => (
                    <LiveResourceTableCard key={item.id} item={item} compact />
                  ))
                )
              ) : drawerTab === 'files' ? (
                sharedFiles.length === 0 ? (
                  <p className="py-6 text-center text-xs text-dx-muted">Chưa có tệp nào được chia sẻ.</p>
                ) : (
                  sharedFiles.map((item) => <LiveResourceTableCard key={item.id} item={item} compact />)
                )
              ) : drawerTab === 'links' ? (
                sharedLinks.length === 0 ? (
                  <p className="py-6 text-center text-xs text-dx-muted">Chưa có liên kết nào được ghim.</p>
                ) : (
                  sharedLinks.map((item) => <LiveResourceTableCard key={item.id} item={item} compact />)
                )
              ) : (
                <div className="space-y-1.5">
                  {activeRoom.memberSubjects.map((sub) => {
                    const prof = activeRoom.memberProfiles?.[sub] || members.find((m) => m.subject === sub);
                    return (
                      <div key={sub} className="flex items-center justify-between rounded-xl border border-dx-line bg-dx-surface px-3 py-2 text-xs">
                        <div className="flex min-w-0 items-center gap-2">
                          <Users size={13} className="shrink-0 text-teal-600" />
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-dx-fg">{prof?.displayName || sub}</p>
                            {prof?.email ? <p className="truncate text-[10px] text-dx-muted">{prof.email}</p> : null}
                          </div>
                        </div>
                        {prof?.roles?.[0] ? <Pill tone="neutral">{prof.roles[0]}</Pill> : null}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </aside>
        ) : null}
      </div>

      {/* Modal: New 1-1 DM */}
      <Modal open={dmModalOpen} onClose={() => setDmModalOpen(false)} title="Bắt đầu trò chuyện nội bộ (1-1)">
        <div className="space-y-2">
          <p className="text-xs text-dx-muted">Chọn thành viên trong cùng tổ chức để nhắn tin qua Hộp thư:</p>
          <div className="max-h-72 space-y-1.5 overflow-y-auto">
            {members.map((m) => (
              <button
                key={m.subject}
                type="button"
                onClick={() => createRoomMut.mutate({ kind: 'dm', memberSubjects: [m.subject] })}
                className="flex w-full items-center justify-between rounded-xl border border-dx-line px-3 py-2 text-left text-xs hover:bg-dx-subtle"
              >
                <div>
                  <p className="font-semibold text-dx-fg">
                    {m.displayName || m.email || m.subject} {m.subject === selfSubject ? '(Tôi)' : ''}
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
      <Modal open={groupModalOpen} onClose={() => setGroupModalOpen(false)} title="Tạo nhóm chat mới">
        <div className="space-y-3">
          <div>
            <label className="text-xs font-semibold text-dx-fg">Tên nhóm chat *</label>
            <input
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
              placeholder="Ví dụ: Tổ trực chiến hạ tầng Hải Châu"
              className="mt-1 w-full rounded-xl border border-dx-line bg-dx-surface px-3 py-2 text-xs text-dx-fg"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-dx-fg">Mô tả ngắn</label>
            <input
              value={newGroupDesc}
              onChange={(e) => setNewGroupDesc(e.target.value)}
              placeholder="Điều phối hiện trường & chia sẻ dữ liệu trực tiếp"
              className="mt-1 w-full rounded-xl border border-dx-line bg-dx-surface px-3 py-2 text-xs text-dx-fg"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-dx-fg">Thành viên tham gia</label>
            <div className="mt-1 max-h-48 space-y-1 overflow-y-auto rounded-xl border border-dx-line p-2">
              {members.map((m) => (
                <label key={m.subject} className="flex items-center gap-2 rounded-lg px-2 py-1 text-xs hover:bg-dx-subtle">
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
                  <span className="font-medium text-dx-fg">{m.displayName || m.email || m.subject}</span>
                </label>
              ))}
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setGroupModalOpen(false)}>Hủy</Button>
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
              Tạo nhóm
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal: Add Members */}
      <Modal open={addMemberOpen} onClose={() => setAddMemberOpen(false)} title="Thêm thành viên vào nhóm">
        <div className="space-y-3">
          <div className="max-h-56 space-y-1 overflow-y-auto rounded-xl border border-dx-line p-2">
            {members.map((m) => {
              const already = activeRoom?.memberSubjects.includes(m.subject);
              return (
                <label key={m.subject} className="flex items-center gap-2 rounded-lg px-2 py-1 text-xs hover:bg-dx-subtle">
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
                  <span>{m.displayName || m.email || m.subject}</span>
                  {already ? <span className="text-[10px] text-dx-muted">(Đã trong nhóm)</span> : null}
                </label>
              );
            })}
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setAddMemberOpen(false)}>Đóng</Button>
            <Button
              variant="primary"
              disabled={selectedSubs.length === 0 || addMembersMut.isPending}
              onClick={() => addMembersMut.mutate()}
            >
              Thêm thành viên
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal: Share Link / SynapseDX Live Resource */}
      <Modal open={linkModalOpen} onClose={() => setLinkModalOpen(false)} title="Chia sẻ Link hoặc Tài nguyên SynapseDX">
        <div className="space-y-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-dx-muted">Chọn nhanh bảng tài nguyên sống</p>
            <div className="mt-1.5 grid gap-1.5">
              {LINK_PRESETS.map((p) => (
                <button
                  key={p.url + p.kind}
                  type="button"
                  onClick={() => void handleConfirmPresetShare(p)}
                  className="flex items-center justify-between rounded-xl border border-dx-line px-3 py-2 text-left text-xs font-medium text-dx-fg hover:bg-dx-subtle"
                >
                  <span>{p.label}</span>
                  <span className="text-[10px] text-teal-600">+ Đính kèm &amp; Tải live</span>
                </button>
              ))}
            </div>
          </div>
          <div className="border-t border-dx-line pt-3">
            <label className="text-xs font-semibold text-dx-fg">Hoặc dán link SynapseDX / link ngoài</label>
            <input
              value={linkUrlInput}
              onChange={(e) => setLinkUrlInput(e.target.value)}
              placeholder="/workspace?product=sos&page=sos-eop-console hoặc https://..."
              className="mt-1 w-full rounded-xl border border-dx-line bg-dx-surface px-3 py-2 text-xs text-dx-fg"
            />
            <input
              value={linkTitleInput}
              onChange={(e) => setLinkTitleInput(e.target.value)}
              placeholder="Tiêu đề hiển thị (tùy chọn)"
              className="mt-2 w-full rounded-xl border border-dx-line bg-dx-surface px-3 py-2 text-xs text-dx-fg"
            />
            <div className="mt-3 flex justify-end gap-2">
              <Button variant="ghost" onClick={() => void handleConfirmLinkShare(true)}>
                Ghim vào mục Chia sẻ
              </Button>
              <Button variant="primary" onClick={() => void handleConfirmLinkShare(false)}>
                Đính kèm vào tin nhắn
              </Button>
            </div>
          </div>
        </div>
      </Modal>

      {/* Modal: Share Custom Table */}
      <Modal open={tableModalOpen} onClose={() => setTableModalOpen(false)} title="Chèn & chia sẻ Bảng biểu">
        <div className="space-y-3">
          <div>
            <label className="text-xs font-semibold text-dx-fg">Tiêu đề bảng</label>
            <input
              value={tableTitleInput}
              onChange={(e) => setTableTitleInput(e.target.value)}
              className="mt-1 w-full rounded-xl border border-dx-line bg-dx-surface px-3 py-2 text-xs text-dx-fg"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-dx-fg">Dữ liệu CSV (dòng đầu là tên cột)</label>
            <textarea
              rows={5}
              value={tableCsvInput}
              onChange={(e) => setTableCsvInput(e.target.value)}
              className="mt-1 w-full rounded-xl border border-dx-line bg-dx-surface px-3 py-2 font-mono text-xs text-dx-fg"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setTableModalOpen(false)}>Hủy</Button>
            <Button variant="primary" onClick={handleConfirmTableShare}>Chèn bảng &amp; Ghim</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
