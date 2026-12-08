// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useWorkspaceText } from "../../lib/workspace-copy";
import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, ExternalLink } from 'lucide-react';
import { api } from '../../lib/api';
import { parseCsv } from '../../lib/csv';
import { formatApiError, httpClient } from '../../lib/httpClient';
import { useAuthStore } from '../../stores/authStore';
import { useToastStore } from '../../stores/toastStore';
import { SmallButton as Button } from '../ui';
import { MarkdownView } from './CollectionViews';

export interface ParaSourceItem {
  kind: 'project' | 'file' | 'dataset' | 'wiki' | 'form' | 'report' | 'dashboard' | 'warehouse' | 'rag' | 'snapshot' | 'thread';
  id: string;
  title: string;
  workspaceId?: string;
  datasetId?: string;
  contentType?: string;
  size?: number;
  warehouseType?: 'report' | 'dashboard';
  downloadable?: boolean;
  storageKind?: 'personal' | 'shared';
  subtitle?: string;
  sourceType?: string;
  sourceId?: string;
  href?: string;
  canUnlink?: boolean;
}

interface WikiContent {
  page: { title: string; markdown?: string; attachments?: { fileId: string; fileName?: string; title?: string; name?: string }[] };
  workspace: { id: string; name: string };
}

type TableRow = Record<string, unknown>;
type DatasetPage = { items: { id: string; data: TableRow }[]; total: number; nextCursor?: string | null };

const API = '/v1/capabilities';
const PAGE_SIZE = 25;
const PREVIEW_LIMIT = 2 * 1024 * 1024;
const RASTER = /^image\/(png|jpeg|gif|webp|avif|bmp)$/i;
const PDF = /^application\/pdf$/i;
const TEXT = /^(text\/|application\/(json|xml|csv|x-ndjson))/i;

function localLink(path: string, params: Record<string, string>, hash = '') {
  return path + '?' + new URLSearchParams(params) + hash;
}

function assetName(title: string, extension: string) {
  return title.replace(/[\x00-\x1f/\\]/g, '-').trim() + '.' + extension;
}

function saveBlob(body: Blob, name: string) {
  const url = URL.createObjectURL(body);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

async function getBlob(path: string) {
  return (await httpClient.get<Blob>(path, { responseType: 'blob' })).data;
}

function fileContentPath(item: ParaSourceItem) {
  const id = encodeURIComponent(item.id);
  if (item.storageKind === 'personal') return API + '/para/personal/files/' + id + '/content';
  if (item.storageKind === 'shared') return API + '/para/shares/' + id + '/content';
  return API + '/files/' + id + '/content';
}

export async function readParaDownload(item: ParaSourceItem): Promise<{ filename: string; blob: Blob }> {
  const id = encodeURIComponent(item.id);
  if (item.kind === 'wiki') {
    const { page } = await api.get<WikiContent>(API + '/pages/' + id);
    return { filename: assetName(page.title, 'md'), blob: new Blob([page.markdown ?? ''], { type: 'text/markdown;charset=utf-8' }) };
  }
  if (item.kind === 'file' && item.downloadable !== false) {
    return { filename: item.title, blob: await getBlob(fileContentPath(item)) };
  }
  if (item.kind === 'snapshot' && item.datasetId && item.downloadable !== false) {
    const path = API + '/datasets/' + encodeURIComponent(item.datasetId) + '/snapshots/' + id + '/content';
    return { filename: assetName(item.title, 'json'), blob: await getBlob(path) };
  }
  if (item.kind === 'dataset') {
    return { filename: assetName(item.title, 'csv'), blob: await datasetCsv(id) };
  }
  throw new Error('Tài liệu này chưa có bản tải xuống.');
}

export async function downloadParaItem(item: ParaSourceItem) {
  const download = await readParaDownload(item);
  saveBlob(download.blob, download.filename);
}

async function datasetCsv(id: string) {
  const records: DatasetPage['items'] = [];
  const ids = new Set<string>();
  const cursors = new Set<string>();
  let total: number | undefined;
  let cursor: string | null | undefined;
  do {
    const pagination = new URLSearchParams({ limit: '200', orderBy: 'id:asc' });
    if (cursor) pagination.set('cursor', cursor);
    else pagination.set('offset', String(records.length));
    const page = await api.get<DatasetPage>(API + '/datasets/' + id + '/records?' + pagination);
    total ??= page.total;
    if (page.total !== total || (!page.items.length && records.length < total)) {
      throw new Error('Dữ liệu thay đổi khi tải. Hãy thử lại.');
    }
    for (const record of page.items) {
      if (ids.has(record.id)) throw new Error('Dữ liệu thay đổi khi tải. Hãy thử lại.');
      ids.add(record.id);
      records.push(record);
    }
    cursor = page.nextCursor;
    if (cursor) {
      if (cursors.has(cursor)) throw new Error('Không thể đọc hết bộ dữ liệu. Hãy thử lại.');
      cursors.add(cursor);
    }
  } while (records.length < total);
  if (records.length !== total || cursor) throw new Error('Dữ liệu thay đổi khi tải. Hãy thử lại.');
  return csvBlob(datasetRows(records));
}

function datasetRows(records: DatasetPage['items']) {
  const columns = new Set(columnNames(records.map(record => record.data)));
  let idLabel = 'Mã bản ghi';
  while (columns.has(idLabel)) idLabel += ' (hệ thống)';
  return records.map(record => ({ [idLabel]: record.id, ...record.data }));
}

function csvBlob(rows: TableRow[]) {
  const columns = columnNames(rows);
  const lines = [columns.map(csvField).join(','), ...rows.map(row => columns.map(column => csvField(row[column])).join(','))];
  return new Blob(['\ufeff', lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
}

function cellText(value: unknown) {
  if (value === undefined || value === null) return '';
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

function csvField(value: unknown) {
  let text = cellText(value);
  if (typeof value === 'string' && /^[\s\x00-\x1f]*[=+@-]/.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}

function columnNames(rows: TableRow[]) {
  return [...new Set(rows.flatMap(row => Object.keys(row)))];
}

function PreviewTable({ rows, label }: { rows: TableRow[]; label: string }) {
  const uiCopy = useWorkspaceText();
  if (!rows.length) return <p className="rounded-lg border border-dx-line p-3 text-sm text-dx-muted">{uiCopy("Chưa có bản ghi để hiển thị.")}</p>;
  const columns = columnNames(rows);
  if (!columns.length) return <p className="text-sm text-dx-muted">{uiCopy("Các bản ghi chưa có trường dữ liệu.")}</p>;
  return (
    <div className="max-h-96 max-w-full overflow-auto rounded-lg border border-dx-line" role="region" aria-label={label} tabIndex={0}>
      <table className="w-full border-collapse text-left text-sm">
        <thead className="sticky top-0 bg-dx-subtle">
          <tr>{columns.map(column => <th scope="col" key={column} className="whitespace-nowrap border-b border-dx-line px-3 py-2">{column}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-dx-line">
          {rows.map((row, index) => <tr key={index}>
            {columns.map(column => <td key={column} className="max-w-72 break-words px-3 py-2 align-top">{cellText(row[column]) || '—'}</td>)}
          </tr>)}
        </tbody>
      </table>
    </div>
  );
}

function PreviewState({ pending, error, retry }: { pending: boolean; error: unknown; retry: () => void }) {
  const uiCopy = useWorkspaceText();
  if (pending) return <p role="status" className="text-sm text-dx-muted">{uiCopy("Đang tải nội dung…")}</p>;
  if (!error) return null;
  return <div role="alert" className="rounded-lg border border-dx-line p-3 text-sm">
    <p>{formatApiError(error, 'Không thể mở nội dung từ nguồn.')}</p>
    <Button variant="ghost" onClick={retry}>{uiCopy("Thử lại")}</Button>
  </div>;
}

function DatasetPreview({ item, scope }: { item: ParaSourceItem; scope?: string }) {
  const uiCopy = useWorkspaceText();
  const [offset, setOffset] = useState(0);
  const id = encodeURIComponent(item.id);
  const query = useQuery({
    queryKey: ['para-preview', 'dataset', item.id, scope, offset],
    queryFn: () => api.get<DatasetPage>(API + '/datasets/' + id + '/records?limit=' + PAGE_SIZE + '&offset=' + offset),
    retry: false,
  });
  const records = query.data?.items ?? [];
  const total = query.data?.total ?? 0;
  const rows = datasetRows(records);
  function download() {
    saveBlob(csvBlob(rows), assetName(item.title, 'csv'));
  }
  return <div className="space-y-3">
    <PreviewState pending={query.isPending} error={query.error} retry={() => void query.refetch()} />
    {query.data && <>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <p aria-live="polite" className="text-dx-muted">
          {records.length ? `${offset + 1}–${offset + records.length} / ${total} bản ghi` : `0 / ${total} bản ghi`}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" disabled={!records.length} onClick={download}><Download size={15} /> {" "}{uiCopy("Tải trang này (.csv)")}</Button>
          {total > records.length && <DownloadAction item={item} label={uiCopy("Tải toàn bộ (.csv)")} />}
        </div>
      </div>
      <PreviewTable rows={rows} label={uiCopy("Bản ghi của bộ dữ liệu")} />
      {(offset > 0 || offset + records.length < total) && (
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" disabled={!offset} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}>{uiCopy("Trang trước")}</Button>
          <Button variant="ghost" disabled={!records.length || offset + records.length >= total} onClick={() => setOffset(offset + records.length)}>{uiCopy("Trang sau")}</Button>
        </div>
      )}
    </>}
  </div>;
}

function WikiPreview({ item, product, admin, scope }: { item: ParaSourceItem; product?: string; admin?: boolean; scope: string }) {
  const uiCopy = useWorkspaceText();
  const query = useQuery({
    queryKey: ['para-preview', 'wiki', product, item.id, scope],
    queryFn: () => api.get<WikiContent>(API + '/pages/' + encodeURIComponent(item.id)),
    retry: false,
  });
  if (!query.data) return <PreviewState pending={query.isPending} error={query.error} retry={() => void query.refetch()} />;
  const { page, workspace } = query.data;
  const app = product === 'city' || product === 'sos' ? product : undefined;
  const href = admin
    ? localLink('/admin/modules', { wikiPage: item.id, ...(app ? { product: app } : {}) }, '#workspace')
    : localLink('/workspace', app
      ? { product: app, page: app + '-common-workspace', section: 'workspace', wikiPage: item.id }
      : { module: 'workspace', wikiPage: item.id });
  return <div className="min-w-0 space-y-3">
    <a href={href} className="inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-dx-accent underline underline-offset-4">
      <ExternalLink size={14} /> {" "}{uiCopy("Mở trang Wiki")}{" "} <span className="font-normal text-dx-muted">· {workspace.name}</span>
    </a>
    {page.markdown ? <MarkdownView text={page.markdown} /> : <p className="text-sm text-dx-muted">{uiCopy("Trang Wiki chưa có nội dung.")}</p>}
    {!!page.attachments?.length && <div className="space-y-2 border-t border-dx-line pt-3">
      <p className="text-sm font-semibold">{uiCopy("Tệp đính kèm")}</p>
      <ul className="space-y-1">
        {page.attachments.map(file => <li key={file.fileId}>
          <Attachment file={file} />
        </li>)}
      </ul>
    </div>}
  </div>;
}

function Attachment({ file }: { file: NonNullable<WikiContent['page']['attachments']>[number] }) {
  const title = file.fileName || file.title || file.name || file.fileId;
  return <DownloadAction item={{ kind: 'file', id: file.fileId, title }} label={title} />;
}

function DownloadAction({ item, label = 'Tải xuống' }: { item: ParaSourceItem; label?: string }) {
  const [busy, setBusy] = useState(false);
  const toast = useToastStore(store => store.push);
  const run = async () => {
    setBusy(true);
    try {
      await downloadParaItem(item);
    } catch (error) {
      toast(formatApiError(error, 'Không thể tải tài liệu.'), 'bad');
    } finally {
      setBusy(false);
    }
  };
  return <Button variant="ghost" disabled={busy} onClick={() => void run()}>
    <Download size={15} /> {busy ? 'Đang tải…' : label}
  </Button>;
}

function FilePreview({ item, scope }: { item: ParaSourceItem; scope?: string }) {
  const uiCopy = useWorkspaceText();
  const query = useQuery({
    queryKey: ['para-preview', 'file', item.id, scope, item.storageKind, item.contentType],
    ...(item.storageKind ? { gcTime: 0, refetchOnWindowFocus: 'always' as const } : {}),
    enabled: item.downloadable !== false && !!item.contentType && !!item.size && item.size <= PREVIEW_LIMIT
      && (RASTER.test(item.contentType) || PDF.test(item.contentType) || TEXT.test(item.contentType)),
    queryFn: async () => {
      const blob = await getBlob(fileContentPath(item));
      if (blob.size > PREVIEW_LIMIT) return null;
      if (RASTER.test(blob.type) || PDF.test(blob.type)) return { blob };
      if (!TEXT.test(blob.type)) return null;
      const text = await blob.text();
      if (/\.csv$/i.test(item.title) || /\bcsv\b/i.test(blob.type)) {
        try {
          const { headers, rows } = parseCsv(text);
          return { table: rows.slice(0, PAGE_SIZE).map(values => Object.fromEntries(headers.map((header, index) => [header, values[index]]))), total: rows.length };
        } catch {
          return { text: text.slice(0, 16_000), truncated: text.length > 16_000 };
        }
      }
      return { text: text.slice(0, 16_000), truncated: text.length > 16_000 };

    },
    retry: false,
  });
  const verifying = Boolean(item.storageKind) && query.isFetching;
  const visible = query.isError || verifying ? undefined : query.data;
  const binary = visible?.blob;
  const [src, setSrc] = useState<string>();
  React.useEffect(() => {
    if (!binary) { setSrc(undefined); return; }
    const url = URL.createObjectURL(binary);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [binary]);

  if (query.fetchStatus === 'idle' && query.isPending) {
    return <p className="text-sm text-dx-muted">{item.downloadable === false
      ? 'Tệp chưa có nội dung để tải.'
      : 'Tải xuống để đọc định dạng này hoặc mở tệp lớn hơn 2 MB.'}</p>;
  }
  return <div className="space-y-3">
    <PreviewState pending={query.isPending || verifying} error={query.error} retry={() => void query.refetch()} />
    {src && binary && (PDF.test(binary.type)
      ? <a href={src} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-dx-accent underline">
        <ExternalLink size={14} /> {" "}{uiCopy("Mở PDF trong thẻ mới")}
      </a>
      : <img src={src} alt={item.title} className="max-h-96 max-w-full rounded-lg object-contain" />)}
    {visible?.table && <div className="space-y-1">
      <p className="text-xs text-dx-muted">{visible.table.length} / {visible.total} {" "}{uiCopy("dòng trong tệp CSV")}</p>
      <PreviewTable rows={visible.table} label={uiCopy("Dữ liệu tệp CSV")} />
    </div>}
    {visible?.text !== undefined && <div className="space-y-1">
      {/\.md$/i.test(item.title) ? <MarkdownView text={visible.text} />
        : <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-dx-line p-3 text-sm">{visible.text || 'Tệp văn bản trống.'}</pre>}
      {visible.truncated && <p className="text-xs text-dx-muted">{uiCopy("Bản xem trước có tối đa 16.000 ký tự.")}</p>}
    </div>}
    {visible === null && <p className="text-sm text-dx-muted">{uiCopy("Tải xuống để đọc tệp này.")}</p>}
  </div>;
}

function DashboardPreview({ item, scope }: { item: ParaSourceItem; scope?: string }) {
  const uiCopy = useWorkspaceText();
  const query = useQuery({
    queryKey: ['para-preview', 'dashboard', item.id, scope],
    queryFn: () => api.get<{ widgets: { id: string; title?: string; rows?: TableRow[]; error?: string }[] }>(
      API + '/dashboards/' + encodeURIComponent(item.id) + '/data',
    ),
    retry: false,
  });
  return <div className="space-y-4">
    <PreviewState pending={query.isPending} error={query.error} retry={() => void query.refetch()} />
    {query.data?.widgets.map(widget => <section key={widget.id} className="space-y-2">
      <h3 className="text-sm font-semibold">{widget.title ?? uiCopy("Bảng số liệu")}</h3>
      {widget.error ? <p className="text-sm text-dx-muted">{uiCopy("Không thể đọc dữ liệu của bảng này.")}</p>
        : <PreviewTable rows={widget.rows ?? []} label={widget.title ?? uiCopy("Bảng số liệu")} />}
    </section>)}
    {query.data && !query.data.widgets.length && <p className="text-sm text-dx-muted">{uiCopy("Bảng điều khiển chưa có dữ liệu.")}</p>}
  </div>;
}

function ReportPreview({ item, scope }: { item: ParaSourceItem; scope?: string }) {
  const uiCopy = useWorkspaceText();
  const query = useQuery({
    queryKey: ['para-preview', 'report', item.id, scope],
    queryFn: () => api.post<{ rows: TableRow[]; total: number }>(API + '/reports/' + encodeURIComponent(item.id) + '/run', {}),
    retry: false,
  });
  return <div className="space-y-2">
    <PreviewState pending={query.isPending} error={query.error} retry={() => void query.refetch()} />
    {query.data && <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-dx-muted">{query.data.rows.length} / {query.data.total} {" "}{uiCopy("dòng trong báo cáo")}</p>
        <Button variant="ghost" disabled={!query.data.rows.length} onClick={() => {
          saveBlob(csvBlob(query.data!.rows), assetName(item.title, 'csv'));
        }}><Download size={15} /> {" "}{uiCopy("Tải kết quả (.csv)")}</Button>
      </div>
      <PreviewTable rows={query.data.rows} label={uiCopy("Kết quả báo cáo")} />
    </>}
  </div>;
}

function WarehousePreview({ item, scope }: { item: ParaSourceItem; scope?: string }) {
  const uiCopy = useWorkspaceText();
  type Snapshot = { rows: TableRow[]; generatedAt: string };
  const kind = item.warehouseType === 'dashboard' ? 'dashboards' : 'reports';
  const query = useQuery({
    queryKey: ['para-preview', 'warehouse', kind, item.id, scope],
    queryFn: () => api.get<{ snapshot?: Snapshot; snapshots?: Record<string, Snapshot>; widgets?: { reportId: string; title?: string }[] }>(
      API + '/warehouse/' + kind + '/' + encodeURIComponent(item.id),
    ),
    retry: false,
  });
  const report = query.data?.snapshot;
  const widgets = query.data?.widgets?.filter(widget => !!query.data?.snapshots?.[widget.reportId]) ?? [];
  return <div className="space-y-3">
    <PreviewState pending={query.isPending} error={query.error} retry={() => void query.refetch()} />
    {report && <>
      <p className="text-sm text-dx-muted">{uiCopy("Bản công bố lúc")}{" "} {new Date(report.generatedAt).toLocaleString('vi-VN')}</p>
      <Button variant="ghost" disabled={!report.rows.length} onClick={() => {
        saveBlob(csvBlob(report.rows), assetName(item.title, 'csv'));
      }}><Download size={15} /> {" "}{uiCopy("Tải bản công bố (.csv)")}</Button>
      <PreviewTable rows={report.rows} label={uiCopy("Bản công bố báo cáo Warehouse")} />
    </>}
    {widgets.map(widget => <section className="space-y-2" key={widget.reportId}>
      <h3 className="text-sm font-semibold">{widget.title || uiCopy("Bảng số liệu")}</h3>
      <PreviewTable rows={query.data!.snapshots![widget.reportId].rows} label={widget.title || uiCopy("Bảng số liệu")} />
    </section>)}
    {query.data && !report && !widgets.length &&
      <p className="text-sm text-dx-muted">{uiCopy("Warehouse chưa có bản số liệu công bố cho mục này.")}</p>}
  </div>;
}

function ProjectPreview({ item, scope }: { item: ParaSourceItem; scope?: string }) {
  const uiCopy = useWorkspaceText();
  const query = useQuery({
    queryKey: ['para-preview', 'project', item.id, scope],
    queryFn: () => api.get<{
      project: { description?: string; status?: string };
      tasks?: { title?: string; status?: string; dueAt?: string }[];
    }>(API + '/projects/' + encodeURIComponent(item.id)),
    retry: false,
  });
  const rows = (query.data?.tasks ?? []).map(task => ({ 'Công việc': task.title, 'Trạng thái': task.status, 'Hạn xử lý': task.dueAt }));
  return <div className="space-y-3">
    <PreviewState pending={query.isPending} error={query.error} retry={() => void query.refetch()} />
    {query.data && <>
      {query.data.project.description && <p className="text-sm">{query.data.project.description}</p>}
      <h3 className="text-sm font-semibold">{uiCopy("Công việc dự án")}</h3>
      <PreviewTable rows={rows} label={uiCopy("Công việc của dự án")} />
    </>}
  </div>;
}

function FormPreview({ item, scope }: { item: ParaSourceItem; scope?: string }) {
  const uiCopy = useWorkspaceText();
  const query = useQuery({
    queryKey: ['para-preview', 'form', item.id, scope],
    queryFn: () => api.get<{ form: { description?: string; public?: boolean; published?: boolean; schema?: { properties?: Record<string, { title?: string; type?: string }> } } }>(
      API + '/forms/' + encodeURIComponent(item.id),
    ),
    retry: false,
  });
  const form = query.data?.form;
  const rows = Object.entries(form?.schema?.properties ?? {}).map(([name, field]) => ({
    'Tên trường': field.title || name, 'Kiểu dữ liệu': field.type,
  }));
  return <div className="space-y-3">
    <PreviewState pending={query.isPending} error={query.error} retry={() => void query.refetch()} />
    {form && <>
      {form.description && <p className="text-sm">{form.description}</p>}
      {form.published && form.public && <a href={'/forms/' + encodeURIComponent(item.id)} className="inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-dx-accent underline">
        <ExternalLink size={14} /> {" "}{uiCopy("Mở biểu mẫu")}
      </a>}
      {!!rows.length && <PreviewTable rows={rows} label={uiCopy("Các trường của biểu mẫu")} />}
    </>}
  </div>;
}

export function ParaItemPreview({ item, product, admin }: { item: ParaSourceItem; product?: string; admin?: boolean }) {
  const uiCopy = useWorkspaceText();
  const session = useAuthStore(state => state.session?.obtainedAt);
  const scope = JSON.stringify([session, product]);
  const canDownload = item.downloadable !== false &&
    (item.kind === 'file' || item.kind === 'wiki' || (item.kind === 'snapshot' && item.datasetId));
  return <div className="min-w-0 space-y-4" key={item.kind + ':' + item.id}>
    {canDownload && <DownloadAction item={item} label={item.kind === 'wiki' ? uiCopy("Tải Markdown (.md)") : item.kind === 'snapshot' ? uiCopy("Tải bản lưu (.json)") : uiCopy("Tải tệp")} />}
    {item.kind === 'file' ? <FilePreview item={item} scope={scope} />
      : item.kind === 'wiki' ? <WikiPreview item={item} scope={scope} product={product} admin={admin} />
      : item.kind === 'dataset' ? <DatasetPreview item={item} scope={scope} />
      : item.kind === 'dashboard' ? <DashboardPreview item={item} scope={scope} />
      : item.kind === 'report' ? <ReportPreview item={item} scope={scope} />
      : item.kind === 'warehouse' ? <WarehousePreview item={item} scope={scope} />
      : item.kind === 'project' ? <ProjectPreview item={item} scope={scope} />
      : item.kind === 'form' ? <FormPreview item={item} scope={scope} />
      : item.kind === 'rag' && item.sourceType === 'wiki' && item.sourceId
        ? <WikiPreview item={{ ...item, id: item.sourceId }} scope={scope} product={product} admin={admin} />
      : item.kind === 'rag' && item.sourceType === 'file' && item.sourceId
        ? <DownloadAction item={{ kind: 'file', id: item.sourceId, title: item.title }} label={uiCopy("Tải tệp nguồn")} />
      : item.kind === 'thread' && item.href?.startsWith('/workspace?')
        ? <a className="inline-flex min-h-10 items-center rounded-lg border border-dx-line px-3 text-sm font-semibold text-dx-accent hover:underline"
            href={item.href}>{uiCopy("Mở thảo luận")}</a>
      : item.kind === 'snapshot' ? (
        <p className="text-sm text-dx-muted">{canDownload ? 'Bản lưu bất biến của bộ dữ liệu tại thời điểm chốt.' : 'Bản lưu này chưa có nội dung có thể tải.'}</p>
      ) : <p className="text-sm text-dx-muted">{item.subtitle || 'Đối tượng nghiệp vụ được liên kết trong thư mục.'}</p>}
  </div>;
}
