// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/**
 * Pillar 1 (H): Standardized P.A.R.A Drive & WORM Virtual Data Room.
 * Strictly classifies files into Projects [P], Areas [A], Resources [R], Archive [A],
 * enforces immutable WORM legal locks, and connects directly to OCR & RAG.
 */
import { useMemo, useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Archive,
  BookMarked,
  Brain,
  Database,
  Download,
  ExternalLink,
  Eye,
  FileCheck2,
  FileText,
  FolderGit2,
  FolderKanban,
  Layers,
  Lock,
  ScanText,
  ShieldAlert,
  Trash2,
  Upload,
} from 'lucide-react';
import { api } from '../../../lib/api';
import { formatApiError, httpClient } from '../../../lib/httpClient';
import { useAdminT } from '../../../lib/i18n-context';
import {
  Button,
  Card,
  EmptyState,
  Pill,
  Skeleton,
  TableShell,
  Td,
  Th,
  Thead,
  Tr,
  inputClassName,
  selectClassName,
} from '../../../components/ui';
import { Modal } from '../../../components/Modal';
import { useToastStore } from '../../../stores/toastStore';
import { useAuthStore } from '../../../stores/authStore';

export type ParaBucket = 'projects' | 'areas' | 'resources' | 'archive';
export type ParaAssetKind = 'file' | 'dataset' | 'wiki' | 'form' | 'report' | 'dashboard' | 'snapshot';

interface ParaHubItem {
  kind: ParaAssetKind;
  id: string;
  title: string;
  para: ParaBucket;
  owner?: string;
  immutable: boolean;
  subtitle?: string;
  status?: string;
  folderPath?: string;
  updatedAt?: string;
}

interface ParaHubResponse {
  para: ParaBucket | 'all';
  counts: { all: number; projects: number; areas: number; resources: number; archive: number };
  byKind: Record<ParaAssetKind, number>;
  items: ParaHubItem[];
}

const KIND_META: Record<ParaAssetKind, { label: string; tone: 'ok' | 'warn' | 'bad' | 'neutral' }> = {
  dataset: { label: 'Dataset [D]', tone: 'ok' },
  file: { label: 'Tệp tin', tone: 'neutral' },
  wiki: { label: 'Wiki SOP', tone: 'neutral' },
  form: { label: 'Biểu mẫu [P]', tone: 'warn' },
  report: { label: 'Báo cáo [D]', tone: 'ok' },
  dashboard: { label: 'Dashboard DSS', tone: 'ok' },
  snapshot: { label: 'Snapshot WORM', tone: 'bad' },
};

const RECLASSIFIABLE_KINDS = new Set<ParaAssetKind>(['file', 'dataset', 'form', 'report', 'dashboard']);

interface DriveFile {
  id: string;
  filename: string;
  contentType: string;
  size: number;
  checksumSha256?: string;
  owner: string;
  para?: ParaBucket;
  folderPath?: string;
  tags?: string[];
  immutable?: boolean;
  legalHoldReason?: string;
  lockedAt?: string;
  lockedBy?: string;
  downloadUrl: string;
  createdAt: string;
  updatedAt: string;
}

const PARA_META: Array<{
  id: ParaBucket | 'all';
  code: string;
  label: string;
  desc: string;
  icon: typeof FolderKanban;
}> = [
  { id: 'all', code: 'ALL', label: 'Toàn bộ dữ liệu', desc: 'Files, Datasets, Wiki, Forms, Reports & Archive', icon: Layers },
  { id: 'projects', code: 'P', label: '[P] Dự án', desc: 'Tài sản & dữ liệu dự án có hạn hoàn thành', icon: FolderKanban },
  { id: 'areas', code: 'A', label: '[A] Vùng trách nhiệm', desc: 'Dataset lõi, báo cáo & vận hành liên tục', icon: FolderGit2 },
  { id: 'resources', code: 'R', label: '[R] Tài nguyên', desc: 'Wiki SOP, biểu mẫu, tài liệu tham khảo', icon: BookMarked },
  { id: 'archive', code: 'A', label: '[A] Lưu trữ tĩnh & WORM', desc: 'Snapshots pháp lý & hồ sơ đóng băng WORM', icon: Archive },
];

function formatBytes(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function DriveModule({
  product: _product = 'dx',
  mode = 'admin',
  onOpenDataset,
}: {
  product?: string;
  mode?: 'admin' | 'member';
  onOpenDataset?: (datasetId: string) => void;
} = {}) {
  const client = useQueryClient();
  const pushToast = useToastStore((s) => s.push);
  const userSubject = useAuthStore((s) => s.context?.user?.email || s.context?.user?.id || 'operator');
  const t = useAdminT();
  const fileRef = useRef<HTMLInputElement>(null);

  const [viewMode, setViewMode] = useState<'hub' | 'files'>('hub');
  const [kindFilter, setKindFilter] = useState<ParaAssetKind | 'all'>('all');
  const [bucket, setBucket] = useState<ParaBucket | 'all'>('all');
  const [folderFilter, setFolderFilter] = useState('');
  const [search, setSearch] = useState('');
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadPara, setUploadPara] = useState<ParaBucket>('projects');
  const [uploadFolder, setUploadFolder] = useState('2026/van-ban');
  const [uploadTags, setUploadTags] = useState('dx-os, internal');
  const [uploadLock, setUploadLock] = useState(false);
  const [busy, setBusy] = useState(false);

  const [vdrFile, setVdrFile] = useState<DriveFile | null>(null);
  const [vdrPreviewText, setVdrPreviewText] = useState<string>('');
  const [vdrImageUrl, setVdrImageUrl] = useState<string>('');
  const [lockModalFile, setLockModalFile] = useState<DriveFile | null>(null);
  const [lockReason, setLockReason] = useState('Lưu trữ pháp lý WORM chống sửa xóa');

  const hubQuery = useQuery({
    queryKey: ['para-hub'],
    queryFn: () => api.get<ParaHubResponse>('/v1/capabilities/para/hub'),
    retry: false,
  });

  const filesQuery = useQuery({
    queryKey: ['drive-files'],
    queryFn: () => api.get<{ items?: DriveFile[]; total?: number }>('/v1/capabilities/files?limit=200'),
    retry: false,
  });

  const quotaQuery = useQuery({
    queryKey: ['drive-quota'],
    queryFn: () => api.get<{ usedBytes: number; quotaBytes: number; files: number }>('/v1/capabilities/files/quota'),
    retry: false,
  });

  const allFiles = filesQuery.data?.items || [];
  const hubItems = hubQuery.data?.items || [];

  const fileCounts = useMemo(() => {
    const c: Record<string, number> = { all: allFiles.length, projects: 0, areas: 0, resources: 0, archive: 0 };
    for (const f of allFiles) {
      const p = f.para || 'resources';
      c[p] = (c[p] || 0) + 1;
    }
    return c;
  }, [allFiles]);

  const counts: Record<string, number> =
    viewMode === 'hub' && hubQuery.data?.counts ? hubQuery.data.counts : fileCounts;

  const filteredHubItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return hubItems.filter((item) => {
      if (bucket !== 'all' && item.para !== bucket) return false;
      if (kindFilter !== 'all' && item.kind !== kindFilter) return false;
      if (!q) return true;
      return `${item.title} ${item.subtitle || ''} ${item.kind} ${item.id} ${item.folderPath || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [hubItems, bucket, kindFilter, search]);

  const folders = useMemo(() => {
    const set = new Set<string>();
    for (const f of allFiles) {
      if ((bucket === 'all' || (f.para || 'resources') === bucket) && f.folderPath) {
        set.add(f.folderPath);
      }
    }
    return [...set].sort();
  }, [allFiles, bucket]);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allFiles.filter((f) => {
      const p = f.para || 'resources';
      if (bucket !== 'all' && p !== bucket) return false;
      if (folderFilter && f.folderPath !== folderFilter) return false;
      if (!q) return true;
      return `${f.filename} ${f.folderPath || ''} ${(f.tags || []).join(' ')}`.toLowerCase().includes(q);
    });
  }, [allFiles, bucket, folderFilter, search]);

  const refresh = async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: ['para-hub'] }),
      client.invalidateQueries({ queryKey: ['drive-files'] }),
      client.invalidateQueries({ queryKey: ['drive-quota'] }),
      client.invalidateQueries({ queryKey: ['datasets'] }),
    ]);
  };

  const reclassifyItem = async (item: ParaHubItem, nextPara: ParaBucket) => {
    try {
      await api.patch(
        `/v1/capabilities/para/items/${encodeURIComponent(item.kind)}/${encodeURIComponent(item.id)}`,
        { para: nextPara },
      );
      await refresh();
      pushToast(`Đã chuyển "${item.title}" sang [${nextPara.toUpperCase()}]`, 'ok');
    } catch (err) {
      pushToast(formatApiError(err, 'Không thể đổi phân mục P.A.R.A'), 'bad');
    }
  };

  const handleUpload = async (file: File) => {
    setBusy(true);
    try {
      const tags = uploadTags
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const created = await api.post<DriveFile>('/v1/capabilities/files', {
        filename: file.name,
        contentType: file.type || 'application/octet-stream',
        size: file.size,
        para: uploadLock ? 'archive' : uploadPara,
        folderPath: uploadFolder.trim() || undefined,
        tags,
        immutable: uploadLock,
        ...(uploadLock ? { legalHoldReason: lockReason } : {}),
      });
      await httpClient.put(created.downloadUrl, file, {
        headers: { 'Content-Type': created.contentType || 'application/octet-stream' },
      });
      await refresh();
      setUploadOpen(false);
      pushToast(`Đã tải lên ${file.name} vào [${(created.para || uploadPara).toUpperCase()}]`, 'ok');
    } catch (err) {
      pushToast(formatApiError(err, 'Không thể tải tệp lên'), 'bad');
    } finally {
      setBusy(false);
    }
  };

  const movePara = async (file: DriveFile, nextPara: ParaBucket) => {
    try {
      await api.patch(`/v1/capabilities/files/${encodeURIComponent(file.id)}`, { para: nextPara });
      await refresh();
      pushToast(`Đã chuyển "${file.filename}" sang [${nextPara.toUpperCase()}]`, 'ok');
    } catch (err) {
      pushToast(formatApiError(err, 'Không thể di chuyển phân mục P.A.R.A'), 'bad');
    }
  };

  const confirmWormLock = async () => {
    if (!lockModalFile) return;
    setBusy(true);
    try {
      await api.post(`/v1/capabilities/files/${encodeURIComponent(lockModalFile.id)}/lock`, {
        reason: lockReason.trim() || 'WORM Archive',
      });
      await refresh();
      setLockModalFile(null);
      pushToast('Đã khóa WORM bất biến & chuyển vào Lưu trữ tĩnh [A]', 'ok');
    } catch (err) {
      pushToast(formatApiError(err, 'Không thể khóa tệp'), 'bad');
    } finally {
      setBusy(false);
    }
  };

  const deleteFile = async (file: DriveFile) => {
    try {
      await api.del(`/v1/capabilities/files/${encodeURIComponent(file.id)}`);
      await refresh();
      pushToast(`Đã xóa "${file.filename}"`, 'ok');
    } catch (err) {
      pushToast(formatApiError(err, 'Tệp đang bị khóa WORM hoặc không thể xóa'), 'bad');
    }
  };

  const downloadFile = async (file: DriveFile) => {
    try {
      const resp = await httpClient.get(file.downloadUrl, { responseType: 'blob' });
      const url = URL.createObjectURL(resp.data as Blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = file.filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      pushToast(formatApiError(err, 'Không tải được tệp'), 'bad');
    }
  };

  const openVirtualDataRoom = async (file: DriveFile) => {
    setVdrFile(file);
    setVdrPreviewText('');
    if (vdrImageUrl) {
      URL.revokeObjectURL(vdrImageUrl);
      setVdrImageUrl('');
    }
    try {
      const resp = await httpClient.get(file.downloadUrl, { responseType: 'blob' });
      const blob = resp.data as Blob;
      if (file.contentType.startsWith('image/')) {
        setVdrImageUrl(URL.createObjectURL(blob));
      } else if (
        file.contentType.startsWith('text/') ||
        file.contentType.includes('json') ||
        file.contentType.includes('csv') ||
        /\.(txt|md|csv|json|xml|log)$/i.test(file.filename)
      ) {
        const text = await blob.text();
        setVdrPreviewText(text.slice(0, 12000));
      } else {
        setVdrPreviewText(`Tệp nhị phân (${file.contentType}) · SHA-256: ${file.checksumSha256 || 'Chưa tính'}`);
      }
    } catch (err) {
      setVdrPreviewText(formatApiError(err, 'Không đọc được nội dung tệp trong Phòng đọc ảo.'));
    }
  };

  const indexIntoRag = async (file: DriveFile) => {
    setBusy(true);
    try {
      let contentText = `Tài liệu P.A.R.A [${file.para || 'resources'}]: ${file.filename} (Thư mục: ${file.folderPath || '/'})`;
      if (file.contentType.startsWith('text/') || file.contentType.includes('json') || /\.(txt|md|csv|json)$/i.test(file.filename)) {
        const resp = await httpClient.get(file.downloadUrl, { responseType: 'blob' });
        contentText = await (resp.data as Blob).text();
      }
      await api.post('/v1/capabilities/rag/documents', {
        title: `[P.A.R.A/${(file.para || 'resources').toUpperCase()}] ${file.filename}`,
        sourceType: 'para-drive',
        sourceId: file.id,
        acl: ['*'],
        text: contentText.slice(0, 200_000),
      });
      pushToast(`Đã nạp "${file.filename}" vào Trợ lý tri thức RAG [I]`, 'ok');
    } catch (err) {
      pushToast(formatApiError(err, 'Không nạp được vào RAG'), 'bad');
    } finally {
      setBusy(false);
    }
  };

  const sendToOcr = async (file: DriveFile) => {
    try {
      await api.post('/v1/capabilities/ocr/jobs', { fileId: file.id });
      pushToast(`Đã đẩy "${file.filename}" sang Hàng đợi OCR [I]`, 'ok');
    } catch (err) {
      pushToast(formatApiError(err, 'OCR chỉ hỗ trợ ảnh PNG/JPEG/TIFF/WEBP'), 'bad');
    }
  };

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-indigo-500">
            [H] + [D] Unified Governance · Không gian dữ liệu hợp nhất P.A.R.A
          </p>
          <h2 className="text-xl font-bold tracking-tight text-dx-fg">
            P.A.R.A Data Hub &amp; Phòng đọc ảo WORM
          </h2>
          <p className="mt-1 max-w-2xl text-sm text-dx-muted">
            Quy hoạch toàn bộ tài sản dữ liệu (Tệp tin, Core Datasets, Wiki SOP, Biểu mẫu, Báo cáo DSS &amp; Legal Snapshots) theo 4 ngăn Projects [P] – Areas [A] – Resources [R] – Archive [A] cho cả Quản trị &amp; Thành viên.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-xl border border-dx-line bg-dx-surface p-1">
            <button
              type="button"
              onClick={() => setViewMode('hub')}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                viewMode === 'hub' ? 'bg-indigo-600 text-white' : 'text-dx-muted hover:text-dx-fg'
              }`}
            >
              Data Hub (All P.A.R.A)
            </button>
            <button
              type="button"
              onClick={() => setViewMode('files')}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                viewMode === 'files' ? 'bg-indigo-600 text-white' : 'text-dx-muted hover:text-dx-fg'
              }`}
            >
              Kho tệp &amp; WORM
            </button>
          </div>
          {quotaQuery.data ? (
            <span className="rounded-xl border border-dx-line bg-dx-subtle/60 px-3 py-1.5 font-mono text-xs text-dx-muted">
              {quotaQuery.data.files} tệp · {formatBytes(quotaQuery.data.usedBytes)} / {formatBytes(quotaQuery.data.quotaBytes)}
            </span>
          ) : null}
          <Button variant="primary" onClick={() => setUploadOpen(true)}>
            <Upload size={14} /> {t('Tải tài liệu lên P.A.R.A', 'Upload to P.A.R.A')}
          </Button>
        </div>
      </div>

      {/* P.A.R.A 4-bucket discipline cards */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {PARA_META.map((item) => {
          const Icon = item.icon;
          const active = bucket === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setBucket(item.id);
                setFolderFilter('');
              }}
              className={`flex flex-col justify-between rounded-2xl border p-3.5 text-left transition ${
                active
                  ? 'border-blue-500 bg-blue-50/70 ring-1 ring-blue-300 dark:border-blue-400 dark:bg-blue-950/40'
                  : 'border-dx-line bg-dx-surface hover:border-blue-300'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-50 text-xs font-bold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                  {item.code}
                </span>
                <Icon size={15} className="text-dx-muted" />
              </div>
              <div className="mt-2.5">
                <p className="text-sm font-semibold text-dx-fg">{item.label}</p>
                <p className="mt-0.5 line-clamp-2 text-[11px] text-dx-muted">{item.desc}</p>
              </div>
              <p className="mt-2 font-mono text-xs font-semibold text-blue-700 dark:text-blue-300">
                {counts[item.id] ?? 0} {viewMode === 'hub' ? 'mục dữ liệu' : 'tài liệu'}
              </p>
            </button>
          );
        })}
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={viewMode === 'hub' ? 'Tìm kiếm tệp, dataset, wiki, biểu mẫu, báo cáo…' : 'Tìm theo tên tệp, thư mục hoặc thẻ…'}
          className={`${inputClassName} min-w-[220px] flex-1`}
        />
        {viewMode === 'hub' ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: 'Tất cả loại' },
                { id: 'dataset', label: 'Datasets' },
                { id: 'file', label: 'Tệp tin' },
                { id: 'wiki', label: 'Wiki SOP' },
                { id: 'form', label: 'Biểu mẫu' },
                { id: 'report', label: 'Báo cáo' },
                { id: 'snapshot', label: 'Snapshots' },
              ] as const
            ).map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => setKindFilter(chip.id)}
                className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                  kindFilter === chip.id
                    ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-200'
                    : 'border-dx-line bg-dx-surface text-dx-muted hover:text-dx-fg'
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>
        ) : (
          <select
            aria-label="Lọc theo thư mục"
            value={folderFilter}
            onChange={(e) => setFolderFilter(e.target.value)}
            className={`${selectClassName} w-56`}
          >
            <option value="">Tất cả thư mục</option>
            {folders.map((folder) => (
              <option key={folder} value={folder}>
                /{folder}
              </option>
            ))}
          </select>
        )}
      </div>

      {viewMode === 'hub' ? (
        <Card className="overflow-hidden">
          {hubQuery.isLoading ? (
            <div className="space-y-3 p-5">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : filteredHubItems.length === 0 ? (
            <div className="p-6">
              <EmptyState
                title="Chưa có tài sản dữ liệu nào trong phân mục P.A.R.A này"
                message="Mọi Dataset, Tệp tin, Wiki SOP, Biểu mẫu, Báo cáo và Snapshot đều sẽ hội tụ tại đây theo chuẩn P.A.R.A."
                action={
                  <Button variant="primary" onClick={() => setUploadOpen(true)}>
                    <Upload size={14} /> Tải tệp lên P.A.R.A
                  </Button>
                }
              />
            </div>
          ) : (
            <TableShell>
              <Thead>
                <Th>Tài sản dữ liệu</Th>
                <Th>Loại</Th>
                <Th>Phân mục P.A.R.A</Th>
                <Th>Bảo toàn</Th>
                <Th>Thao tác</Th>
              </Thead>
              <tbody>
                {filteredHubItems.map((item) => {
                  const meta = KIND_META[item.kind] ?? { label: item.kind, tone: 'neutral' as const };
                  const linkedFile = item.kind === 'file' ? allFiles.find((f) => f.id === item.id) : undefined;
                  const canReclassify = !item.immutable && RECLASSIFIABLE_KINDS.has(item.kind);
                  return (
                    <Tr key={`${item.kind}:${item.id}`}>
                      <Td>
                        <div className="flex items-center gap-2">
                          {item.kind === 'dataset' ? (
                            <Database size={14} className="shrink-0 text-indigo-500" />
                          ) : item.kind === 'form' ? (
                            <FileCheck2 size={14} className="shrink-0 text-amber-500" />
                          ) : (
                            <FileText size={14} className="shrink-0 text-dx-muted" />
                          )}
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-dx-fg">{item.title}</p>
                            <p className="truncate text-[11px] text-dx-muted">
                              {item.subtitle || item.id}
                              {item.folderPath ? ` · /${item.folderPath}` : ''}
                            </p>
                          </div>
                        </div>
                      </Td>
                      <Td>
                        <Pill tone={meta.tone}>{meta.label}</Pill>
                      </Td>
                      <Td>
                        {canReclassify ? (
                          <select
                            aria-label={`Đổi phân mục P.A.R.A cho ${item.title}`}
                            value={item.para}
                            onChange={(e) => void reclassifyItem(item, e.target.value as ParaBucket)}
                            className="rounded-lg border border-dx-line bg-dx-surface px-2 py-1 text-xs font-semibold text-dx-fg"
                          >
                            <option value="projects">[P] Projects</option>
                            <option value="areas">[A] Areas</option>
                            <option value="resources">[R] Resources</option>
                            <option value="archive">[A] Archive</option>
                          </select>
                        ) : (
                          <Pill tone="neutral">{item.para.toUpperCase()}</Pill>
                        )}
                      </Td>
                      <Td>
                        {item.immutable ? (
                          <Pill tone="ok">
                            <Lock size={11} className="mr-1 inline" /> WORM Bất biến
                          </Pill>
                        ) : (
                          <Pill tone="neutral">Có thể cập nhật</Pill>
                        )}
                      </Td>
                      <Td>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {item.kind === 'file' && linkedFile ? (
                            <button
                              type="button"
                              onClick={() => void openVirtualDataRoom(linkedFile)}
                              className="inline-flex items-center gap-1 rounded-lg border border-dx-line px-2 py-1 text-[11px] font-semibold text-dx-fg hover:bg-dx-subtle"
                            >
                              <Eye size={12} /> Phòng đọc ảo
                            </button>
                          ) : item.kind === 'dataset' ? (
                            mode === 'member' && onOpenDataset ? (
                              <button
                                type="button"
                                onClick={() => onOpenDataset(item.id)}
                                className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-200"
                              >
                                <ExternalLink size={11} /> Mở Multitask
                              </button>
                            ) : (
                              <Link
                                to="/admin/records"
                                search={{ dataset: item.id } as never}
                                className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-200"
                              >
                                <ExternalLink size={11} /> Bản ghi
                              </Link>
                            )
                          ) : item.kind === 'form' ? (
                            <Link
                              to="/forms/$formId"
                              params={{ formId: item.id }}
                              className="inline-flex items-center gap-1 rounded-lg border border-dx-line px-2 py-1 text-[11px] font-semibold text-dx-fg hover:bg-dx-subtle"
                            >
                              <ExternalLink size={11} /> Mở biểu mẫu
                            </Link>
                          ) : mode === 'admin' ? (
                            <Link
                              to={item.kind === 'snapshot' ? '/admin/audit' : '/admin/modules'}
                              search={{} as never}
                              hash={item.kind === 'wiki' ? 'workspace' : item.kind === 'snapshot' ? undefined : 'reports'}
                              className="inline-flex items-center gap-1 rounded-lg border border-dx-line px-2 py-1 text-[11px] font-semibold text-dx-fg hover:bg-dx-subtle"
                            >
                              <ExternalLink size={11} /> Mở trong Console
                            </Link>
                          ) : (
                            <span className="text-[11px] text-dx-muted">Thuộc [{item.para.toUpperCase()}]</span>
                          )}
                        </div>
                      </Td>
                    </Tr>
                  );
                })}
              </tbody>
            </TableShell>
          )}
        </Card>
      ) : (
        /* File Table */
      <Card className="overflow-hidden">
        {filesQuery.isLoading ? (
          <div className="space-y-3 p-5">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : rows.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title="Chưa có tài liệu nào trong phân mục này"
              message="Tải tài liệu lên và phân loại đúng theo cấu trúc P.A.R.A để kích hoạt kiểm soát phiên bản, RAG và lưu trữ WORM."
              action={
                <Button variant="primary" onClick={() => setUploadOpen(true)}>
                  <Upload size={14} /> Tải tệp đầu tiên
                </Button>
              }
            />
          </div>
        ) : (
          <TableShell>
            <Thead>
              <Th>Tài liệu &amp; Thư mục</Th>
              <Th>Phân mục P.A.R.A</Th>
              <Th>Dung lượng</Th>
              <Th>Trạng thái WORM</Th>
              <Th>Thao tác</Th>
            </Thead>
            <tbody>
              {rows.map((file) => (
                <Tr key={file.id}>
                  <Td>
                    <p className="font-medium text-dx-fg">{file.filename}</p>
                    <p className="mt-0.5 text-[11px] text-dx-muted">
                      /{file.folderPath || 'root'} · {file.contentType}
                    </p>
                  </Td>
                  <Td>
                    {file.immutable ? (
                      <Pill tone="neutral">{(file.para || 'archive').toUpperCase()}</Pill>
                    ) : (
                      <select
                        aria-label={`Đổi phân mục P.A.R.A cho ${file.filename}`}
                        value={file.para || 'resources'}
                        onChange={(e) => void movePara(file, e.target.value as ParaBucket)}
                        className="rounded-lg border border-dx-line bg-dx-surface px-2 py-1 text-xs font-semibold text-dx-fg"
                      >
                        <option value="projects">[P] Dự án</option>
                        <option value="areas">[A] Vùng trách nhiệm</option>
                        <option value="resources">[R] Tài nguyên</option>
                        <option value="archive">[A] Lưu trữ tĩnh</option>
                      </select>
                    )}
                  </Td>
                  <Td className="font-mono text-xs">{formatBytes(file.size)}</Td>
                  <Td>
                    {file.immutable ? (
                      <Pill tone="ok">
                        <Lock size={11} className="mr-1 inline" /> WORM Đã niêm phong
                      </Pill>
                    ) : (
                      <Pill tone="warn">Đang mở (Warm)</Pill>
                    )}
                  </Td>
                  <Td>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void openVirtualDataRoom(file)}
                        className="inline-flex items-center gap-1 rounded-lg border border-dx-line px-2 py-1 text-[11px] font-semibold text-dx-fg hover:bg-dx-subtle"
                        title="Mở Phòng đọc ảo bảo mật"
                      >
                        <Eye size={12} /> Phòng đọc ảo
                      </button>
                      <button
                        type="button"
                        onClick={() => void downloadFile(file)}
                        className="inline-flex items-center gap-1 rounded-lg border border-dx-line px-2 py-1 text-[11px] text-dx-muted hover:text-dx-fg"
                      >
                        <Download size={12} />
                      </button>
                      <button
                        type="button"
                        onClick={() => void indexIntoRag(file)}
                        disabled={busy}
                        className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"
                        title="Nạp vào Kho tri thức RAG [I]"
                      >
                        <Brain size={12} /> RAG
                      </button>
                      {file.contentType.startsWith('image/') ? (
                        <button
                          type="button"
                          onClick={() => void sendToOcr(file)}
                          className="inline-flex items-center gap-1 rounded-lg border border-teal-200 bg-teal-50 px-2 py-1 text-[11px] font-semibold text-teal-700 hover:bg-teal-100"
                        >
                          <ScanText size={12} /> OCR
                        </button>
                      ) : null}
                      {!file.immutable ? (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setLockModalFile(file);
                              setLockReason('Niêm phong pháp lý WORM · Chống sửa xóa');
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
                            title="Khóa WORM bất biến (Cold Vault)"
                          >
                            <Lock size={12} /> Khóa WORM
                          </button>
                          <button
                            type="button"
                            onClick={() => void deleteFile(file)}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2 py-1 text-[11px] text-rose-700 hover:bg-rose-50"
                            title="Xóa tệp"
                          >
                            <Trash2 size={12} />
                          </button>
                        </>
                      ) : null}
                    </div>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </TableShell>
        )}
      </Card>
      )}

      {/* Upload Modal */}
      <Modal open={uploadOpen} onClose={() => setUploadOpen(false)} title="Tải tài liệu vào Kho P.A.R.A">
        <div className="space-y-3 text-sm">
          <label className="block">
            <span className="text-xs font-semibold text-dx-muted">Phân mục P.A.R.A</span>
            <select
              value={uploadPara}
              onChange={(e) => setUploadPara(e.target.value as ParaBucket)}
              className={`${selectClassName} mt-1 w-full`}
            >
              <option value="projects">[P] Dự án (Projects)</option>
              <option value="areas">[A] Vùng trách nhiệm (Areas)</option>
              <option value="resources">[R] Tài nguyên tri thức (Resources)</option>
              <option value="archive">[A] Lưu trữ tĩnh (Archive)</option>
            </select>
          </label>
          <label className="block">
            <span className="text-xs font-semibold text-dx-muted">Đường dẫn thư mục con</span>
            <input
              value={uploadFolder}
              onChange={(e) => setUploadFolder(e.target.value)}
              placeholder="vd: 2026/ke-hoach-so"
              className={`${inputClassName} mt-1 w-full`}
            />
          </label>
          <label className="block">
            <span className="text-xs font-semibold text-dx-muted">Thẻ phân loại (phân cách dấu phẩy)</span>
            <input
              value={uploadTags}
              onChange={(e) => setUploadTags(e.target.value)}
              className={`${inputClassName} mt-1 w-full`}
            />
          </label>
          <label className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/60 p-3 text-xs font-medium text-amber-900">
            <input type="checkbox" checked={uploadLock} onChange={(e) => setUploadLock(e.target.checked)} />
            Niêm phong WORM ngay lập tức (Kho lưu trữ lạnh bất biến chống sửa/xóa)
          </label>
          <input
            ref={fileRef}
            type="file"
            className="hidden"
            onChange={(e) => {
              const picked = e.target.files?.[0];
              if (picked) void handleUpload(picked);
            }}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setUploadOpen(false)}>Đóng</Button>
            <Button variant="primary" disabled={busy} onClick={() => fileRef.current?.click()}>
              <Upload size={14} /> {busy ? 'Đang tải…' : 'Chọn tệp & Tải lên'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* WORM Lock Confirmation Modal */}
      <Modal open={Boolean(lockModalFile)} onClose={() => setLockModalFile(null)} title="Niêm phong Kho lạnh (WORM Lock)">
        <div className="space-y-3 text-sm">
          <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
            <ShieldAlert size={16} className="mt-0.5 shrink-0" />
            <p>
              Sau khi khóa WORM, tài liệu <strong>{lockModalFile?.filename}</strong> sẽ tự động chuyển về <strong>[A] Lưu trữ tĩnh</strong>, không thể ghi đè hay xóa từ bất kỳ API nào.
            </p>
          </div>
          <label className="block">
            <span className="text-xs font-semibold text-dx-muted">Căn cứ niêm phong / Lưu trữ pháp lý</span>
            <input
              value={lockReason}
              onChange={(e) => setLockReason(e.target.value)}
              className={`${inputClassName} mt-1 w-full`}
            />
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setLockModalFile(null)}>Hủy</Button>
            <Button variant="primary" disabled={busy} onClick={() => void confirmWormLock()}>
              <Lock size={14} /> Xác nhận niêm phong WORM
            </Button>
          </div>
        </div>
      </Modal>

      {/* Virtual Data Room Modal */}
      <Modal
        open={Boolean(vdrFile)}
        onClose={() => {
          setVdrFile(null);
          if (vdrImageUrl) {
            URL.revokeObjectURL(vdrImageUrl);
            setVdrImageUrl('');
          }
        }}
        title={`Phòng đọc ảo bảo mật · ${vdrFile?.filename || ''}`}
      >
        {vdrFile ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50/70 px-3 py-2 text-xs text-indigo-900 dark:border-indigo-900 dark:bg-indigo-950/40 dark:text-indigo-200">
              <span>
                Chế độ chỉ đọc · Watermark: <strong>{userSubject}</strong>
              </span>
              {vdrFile.checksumSha256 ? (
                <span className="font-mono text-[10px]">SHA-256: {vdrFile.checksumSha256.slice(0, 16)}…</span>
              ) : null}
            </div>
            <div className="relative max-h-[60vh] overflow-auto rounded-xl border border-dx-line bg-white p-4 select-none dark:bg-slate-950">
              <div className="pointer-events-none sticky top-0 z-10 text-right font-mono text-[10px] font-bold uppercase tracking-widest text-rose-500/40">
                CONFIDENTIAL · READ-ONLY · {userSubject}
              </div>
              {vdrImageUrl ? (
                <img src={vdrImageUrl} alt={vdrFile.filename} className="mx-auto max-h-[50vh] rounded-lg object-contain" />
              ) : (
                <pre className="whitespace-pre-wrap font-mono text-xs leading-relaxed text-slate-800 dark:text-slate-200">
                  {vdrPreviewText || 'Đang giải mã & tải luồng xem trước…'}
                </pre>
              )}
            </div>
          </div>
        ) : null}
      </Modal>
    </section>
  );
}
