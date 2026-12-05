// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { useLocation, useNavigate } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Archive, BookOpen, ChevronDown, ChevronRight, Database, Download, File as FileIcon, FileText, Folder,
  FolderInput, FolderOpen, FolderPlus, Link as LinkIcon, Lock, Search, Upload,
} from 'lucide-react';
import { Modal } from '../../../components/Modal';
import { Button, EmptyState, Field, Skeleton, inputClassName, selectClassName } from '../../../components/ui';
import { downloadParaItem, ParaItemPreview, type ParaSourceItem } from '../../../components/workspaces/ParaItemPreview';
import { api } from '../../../lib/api';
import { formatApiError, httpClient } from '../../../lib/httpClient';
import { paraWorkspaceHref } from '../../../lib/para-search';
import { downloadParaFolder } from '../../../lib/para-folder-download';
import { useAuthStore } from '../../../stores/authStore';
import { useToastStore } from '../../../stores/toastStore';

export type ParaBucket = 'projects' | 'areas' | 'resources' | 'archive';
export type ParaAssetKind = 'project' | 'file' | 'dataset' | 'wiki' | 'form' | 'report' | 'dashboard' | 'warehouse' | 'rag' | 'snapshot';

export interface ParaTreeNode {
  id: string;
  parentId?: string;
  para: ParaBucket;
  name: string;
  description?: string;
  source: 'system' | 'project' | 'org_unit' | 'app' | 'custom' | 'legacy';
  count: number;
  directCount?: number;
  projectId?: string;
  aclRoles?: string[];
  canManage?: boolean;
  canDeposit?: boolean;
  canRename?: boolean;
  canDelete?: boolean;
}

interface ParaItem extends ParaSourceItem {
  kind: ParaAssetKind;
  para: ParaBucket;
  paraNodeId: string;
  canMove?: boolean;
  immutable?: boolean;
  subtitle?: string;
  updatedAt?: string;
}

interface ParaResult {
  nodes: ParaTreeNode[];
  items: ParaItem[];
  total?: number;
  permissions?: { manageFolders?: boolean; upload?: boolean };
}

const PAGE_SIZE = 25;
const KIND_META = {
  project: { label: 'Dự án', icon: Folder },
  file: { label: 'Tệp', icon: FileIcon },
  dataset: { label: 'Bảng dữ liệu', icon: Database },
  wiki: { label: 'Wiki', icon: BookOpen },
  form: { label: 'Biểu mẫu', icon: FileText },
  report: { label: 'Báo cáo', icon: FileText },
  dashboard: { label: 'Bảng điều hành', icon: Database },
  warehouse: { label: 'Kho phân tích', icon: Database },
  rag: { label: 'Tài liệu tri thức', icon: BookOpen },
  snapshot: { label: 'Bản chụp dữ liệu', icon: Archive },
} satisfies Record<ParaAssetKind, { label: string; icon: typeof FileIcon }>;

const roots: Record<ParaBucket, { label: string; description: string }> = {
  projects: { label: 'Dự án', description: 'Hồ sơ và dữ liệu của các dự án đang thực hiện.' },
  areas: { label: 'Vận hành', description: 'Dữ liệu nghiệp vụ và báo cáo theo dõi thường xuyên.' },
  resources: { label: 'Tài nguyên', description: 'Wiki, hướng dẫn, biểu mẫu và tài liệu dùng chung.' },
  archive: { label: 'Lưu trữ', description: 'Hồ sơ đã kết thúc và bản chụp đã niêm phong.' },
};

const itemKey = (item: Pick<ParaItem, 'kind' | 'id'>) => item.kind + ':' + item.id;
const itemEndpoint = (item: ParaItem) => '/v1/capabilities/para/items/' + encodeURIComponent(item.kind) + '/' + encodeURIComponent(item.id);
const folderEndpoint = (node: ParaTreeNode) => '/v1/capabilities/para/nodes/' + encodeURIComponent(node.id);
const fileEndpoint = (item: ParaItem) => '/v1/capabilities/files/' + encodeURIComponent(item.id);

function folderName(node: ParaTreeNode) {
  return node.id === 'root:' + node.para ? roots[node.para].label : node.name;
}

export function paraFolderPath(nodes: ParaTreeNode[], id?: string) {
  const byId = new Map(nodes.map(node => [node.id, node]));
  const path: ParaTreeNode[] = [];
  const seen = new Set<string>();
  for (let node = id ? byId.get(id) : undefined; node && !seen.has(node.id); node = node.parentId ? byId.get(node.parentId) : undefined) {
    seen.add(node.id);
    path.unshift(node);
  }
  return path;
}

function folderChildren(nodes: ParaTreeNode[]) {
  const byId = new Map(nodes.map(node => [node.id, node]));
  const children = new Map<string | undefined, ParaTreeNode[]>();
  for (const node of nodes) {
    const parent = node.parentId && byId.has(node.parentId) ? node.parentId : undefined;
    const siblings = children.get(parent) ?? [];
    siblings.push(node);
    children.set(parent, siblings);
  }
  return children;
}

function FolderTree({ nodes, active, onSelect, canSelect, renderLink }: {
  nodes: ParaTreeNode[];
  active?: string;
  onSelect: (node: ParaTreeNode) => void;
  canSelect: (node: ParaTreeNode) => boolean;
  renderLink?: (node: ParaTreeNode, title: ReactNode, className: string) => ReactNode;
}) {
  const children = useMemo(() => folderChildren(nodes), [nodes]);
  const path = useMemo(() => paraFolderPath(nodes, active), [nodes, active]);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const openParents = useMemo(() => new Set(path.slice(0, -1).map(node => node.id)), [path]);
  useEffect(() => {
    setExpanded(previous => ({ ...previous, ...Object.fromEntries(path.slice(0, -1).map(node => [node.id, true])) }));
  }, [path]);

  function render(parent?: string, ancestors = new Set<string>()): ReactNode {
    const branch = (children.get(parent) ?? []).filter(node => !ancestors.has(node.id));
    if (!branch.length) return null;
    return <ul className={parent && ancestors.size < 6 ? 'ml-2.5 border-l border-dx-line pl-2' : 'space-y-0.5'}>
      {branch.map(node => {
        const open = expanded[node.id] ?? openParents.has(node.id);
        const hasChildren = Boolean(children.get(node.id)?.length);
        const selected = active === node.id;
        const Icon = open || selected ? FolderOpen : Folder;
        const label = folderName(node);
        const className = 'flex min-h-10 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-1 text-left text-sm ' +
          (selected ? 'bg-dx-accent-soft font-semibold text-dx-fg' : 'text-dx-muted hover:bg-dx-subtle hover:text-dx-fg') +
          (canSelect(node) ? '' : ' opacity-65');
        const title = <><Icon size={15} aria-hidden="true" className="shrink-0" /><span className="min-w-0 flex-1 break-words">{label}</span>
          <span className="shrink-0 text-xs tabular-nums text-dx-muted" aria-label={`${node.count} mục`}>{node.count}</span></>;
        return <li key={node.id}>
          <div className="flex items-center gap-0.5">
            {hasChildren ? <button type="button" onClick={() => setExpanded(previous => ({ ...previous, [node.id]: !open }))}
              className="grid size-8 shrink-0 place-items-center rounded-md text-dx-muted hover:bg-dx-subtle"
              aria-expanded={open} aria-label={`${open ? 'Thu gọn' : 'Mở rộng'} ${label}`}>
              {open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
            </button> : <span className="w-8 shrink-0" aria-hidden="true" />}
            {renderLink ? renderLink(node, title, className) :
              <button type="button" className={className} disabled={!canSelect(node)} aria-pressed={selected} onClick={() => onSelect(node)}>{title}</button>}
          </div>
          {open && hasChildren ? render(node.id, new Set([...ancestors, node.id])) : null}
        </li>;
      })}
    </ul>;
  }
  return <>{render()}</>;
}

export function ParaFolderPicker({ nodes, selectedId, onSelect, canSelect = () => true }: {
  nodes: ParaTreeNode[];
  selectedId?: string;
  onSelect: (node: ParaTreeNode) => void;
  canSelect?: (node: ParaTreeNode) => boolean;
}) {
  return <div aria-label="Chọn thư mục" className="max-h-72 overflow-y-auto rounded-lg border border-dx-line bg-dx-surface p-2">
    {nodes.length ? <FolderTree nodes={nodes} active={selectedId} onSelect={onSelect} canSelect={canSelect} /> :
      <p className="p-3 text-sm text-dx-muted">Chưa có thư mục để chọn.</p>}
  </div>;
}

type EditAction =
  | { type: 'new' | 'upload' }
  | { type: 'rename' | 'moveFolder' | 'deleteFolder'; folder: ParaTreeNode }
  | { type: 'moveItem' | 'archiveFile' | 'deleteFile'; item: ParaItem };

function saveBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function DriveModule({
  product = 'dx',
  mode = 'admin',
  folder,
  asset,
  navigateTo,
  onOpenDataset,
}: {
  product?: string;
  mode?: 'admin' | 'member';
  folder?: string;
  asset?: string;
  navigateTo?: (folder?: string, asset?: string) => void;
  onOpenDataset?: (datasetId: string) => void;
} = {}) {
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const storageScope = useAuthStore(state => JSON.stringify([state.context?.tenant, state.context?.user?.id, state.session?.obtainedAt]));
  const notify = useToastStore(state => state.push);
  const urlParams = new URLSearchParams(location.searchStr);
  const folderId = navigateTo ? folder : urlParams.get('folder') || undefined;
  const assetKey = navigateTo ? asset : urlParams.get('asset') || undefined;
  const separator = assetKey?.indexOf(':') ?? -1;
  const assetKind = separator > 0 ? assetKey!.slice(0, separator) : '';
  const assetId = separator > 0 ? assetKey!.slice(separator + 1) : '';
  const hasAssetKey = Boolean(Object.hasOwn(KIND_META, assetKind) && assetId);
  const [offset, setOffset] = useState(0);
  const [filterKind, setFilterKind] = useState('');
  const [searchText, setSearchText] = useState('');
  const [search, setSearch] = useState('');
  const [showTree, setShowTree] = useState(false);
  const [action, setAction] = useState<EditAction>();
  const [destination, setDestination] = useState<string>();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [upload, setUpload] = useState<File>();
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const panelRef = useRef<HTMLDivElement>(null);
  const focusPanel = useRef(false);
  const [folderDownload, setFolderDownload] = useState<{ done: number; total: number }>();

  const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset) });
  if (hasAssetKey) {
    params.set('assetKind', assetKind);
    params.set('assetId', assetId);
    params.set('limit', '1');
    params.delete('offset');
  } else if (assetKey) params.set('treeOnly', 'true');
  else {
    if (search) params.set('q', search);
    if (filterKind) params.set('kind', filterKind);
    if (folderId && !search) {
      params.set('nodeId', folderId);
      params.set('scope', 'direct');
    }
  }
  const directory = useQuery({
    queryKey: ['para-hub', storageScope, product, params.toString()],
    queryFn: () => api.get<ParaResult>('/v1/capabilities/para/tree?' + params.toString()),
    placeholderData: (previous, query) => query?.queryKey[1] === storageScope && query?.queryKey[2] === product ? previous : undefined,
    retry: false,
  });
  const nodes = directory.data?.nodes ?? [];
  const currentFolder = nodes.find(node => node.id === folderId);
  const activeItem = directory.data?.items?.find(item => itemKey(item) === assetKey);
  const path = paraFolderPath(nodes, activeItem?.paraNodeId ?? folderId);
  const canManageFolders = directory.data?.permissions?.manageFolders === true;
  const canUpload = directory.data?.permissions?.upload === true;
  const activeDestination = nodes.find(node => node.id === destination);
  const childFolders = (folderChildren(nodes).get(currentFolder?.id) ?? []);
  const items = directory.isPlaceholderData ? [] : directory.data?.items ?? [];
  const total = directory.isPlaceholderData ? 0 : directory.data?.total ?? items.length;
  const productScope = product === 'city' || product === 'sos' ? product : 'dx';

  useEffect(() => { setOffset(0); }, [folderId, search, filterKind]);
  useEffect(() => {
    if (!focusPanel.current || directory.isPending || directory.isPlaceholderData) return;
    focusPanel.current = false;
    panelRef.current?.focus();
  }, [folderId, assetKey, directory.isPending, directory.isPlaceholderData]);

  function linkHref(toFolder?: string, toAsset?: string) {
    const params = new URLSearchParams(location.searchStr);
    if (location.pathname === '/workspace') {
      params.set('section', 'drive');
      for (const key of ['page', 'module', 'record', 'resource', 'widget', 'room', 'wiki', 'workspaceId', 'wikiPage']) params.delete(key);
    }
    for (const [key, value] of [['folder', toFolder], ['asset', toAsset]] as const) {
      if (value) params.set(key, value);
      else params.delete(key);
    }
    const hash = location.pathname === '/admin/modules' ? '#drive' : '';
    return location.pathname + (params.size ? '?' + params.toString() : '') + hash;
  }

  function go(toFolder?: string, toAsset?: string) {
    if (folderId !== toFolder || assetKey !== toAsset) focusPanel.current = true;
    if (!toAsset) {
      setSearch('');
      setSearchText('');
      setOffset(0);
    }
    setShowTree(false);
    if (navigateTo) navigateTo(toFolder, toAsset);
    else void navigate({ href: linkHref(toFolder, toAsset) });
  }

  function follow(event: MouseEvent<HTMLAnchorElement>, toFolder?: string, toAsset?: string) {
    if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    go(toFolder, toAsset);
  }

  async function copyLink(toFolder?: string, toAsset?: string) {
    try {
      await navigator.clipboard.writeText(new URL(paraWorkspaceHref(productScope, toFolder, toAsset), window.location.origin).href);
      notify('Đã sao chép liên kết', 'ok');
    } catch (error) {
      notify(formatApiError(error, 'Không thể sao chép liên kết. Bạn có thể sao chép địa chỉ trên trình duyệt.'), 'bad');
    }
  }

  function chooseAction(next: EditAction) {
    setAction(next);
    setActionError('');
    setName(next.type === 'rename' ? next.folder.name : '');
    setDescription('');
    setUpload(undefined);
    setDestination(next.type === 'moveFolder' ? next.folder.parentId : activeItem?.paraNodeId ?? currentFolder?.id);
  }

  function validDestination(node: ParaTreeNode) {
    if (node.canDeposit === false) return false;
    if (action?.type === 'moveItem') return node.id !== action.item.paraNodeId;
    if (action?.type === 'moveFolder') {
      return node.para === action.folder.para && node.id !== action.folder.parentId &&
        !paraFolderPath(nodes, node.id).some(ancestor => ancestor.id === action.folder.id);
    }
    return true;
  }

  async function refresh() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['para-hub'] }),
      queryClient.invalidateQueries({ queryKey: ['drive-files'] }),
      queryClient.invalidateQueries({ queryKey: ['drive-quota'] }),
    ]);
  }

  async function applyAction() {
    if (!action || busy) return;
    setBusy(true);
    setActionError('');
    try {
      let nextFolder = currentFolder?.id;
      let nextAsset = assetKey;
      if (action.type === 'new' && activeDestination) {
        const { node } = await api.post<{ node: ParaTreeNode }>('/v1/capabilities/para/nodes', {
          name: name.trim(), description: description.trim() || undefined, para: activeDestination.para, parentId: activeDestination.id,
        });
        nextFolder = node.id;
        nextAsset = undefined;
      } else if (action.type === 'upload' && activeDestination && upload) {
        const mime = upload.type || 'application/octet-stream';
        const created = await api.post<{ id: string; upload: { url: string; contentType: string } }>('/v1/capabilities/files', {
          filename: upload.name, contentType: mime, size: upload.size, para: activeDestination.para, paraNodeId: activeDestination.id,
        });
        try {
          await httpClient.put(created.upload.url, upload, { headers: { 'Content-Type': created.upload.contentType } });
        } catch (error) {
          await api.del('/v1/capabilities/files/' + encodeURIComponent(created.id)).catch(() => undefined);
          throw error;
        }
        nextFolder = activeDestination.id;
        nextAsset = 'file:' + created.id;
      } else if (action.type === 'rename') {
        await api.patch(folderEndpoint(action.folder), { name: name.trim() });
      } else if (action.type === 'moveFolder' && activeDestination) {
        await api.patch(folderEndpoint(action.folder), { parentId: activeDestination.id, para: activeDestination.para });
        nextFolder = action.folder.id;
      } else if (action.type === 'deleteFolder') {
        await api.del(folderEndpoint(action.folder));
        nextFolder = action.folder.parentId;
        nextAsset = undefined;
      } else if (action.type === 'moveItem' && activeDestination) {
        await api.patch(itemEndpoint(action.item), { para: activeDestination.para, paraNodeId: activeDestination.id });
        nextFolder = activeDestination.id;
        nextAsset = itemKey(action.item);
      } else if (action.type === 'archiveFile') {
        await api.post(fileEndpoint(action.item) + '/lock', { reason: name.trim() });
        nextFolder = 'arch:worm';
        nextAsset = itemKey(action.item);
      } else if (action.type === 'deleteFile') {
        await api.del(fileEndpoint(action.item));
        nextFolder = action.item.paraNodeId;
        nextAsset = undefined;
      }
      await refresh();
      setAction(undefined);
      go(nextFolder, nextAsset);
      notify('Đã cập nhật kho P.A.R.A', 'ok');
    } catch (error) {
      setActionError(formatApiError(error, 'Không thể cập nhật kho P.A.R.A.'));
    } finally {
      setBusy(false);
    }
  }

  async function exportFolder(node: ParaTreeNode) {
    if (folderDownload) return;
    setFolderDownload({ done: 0, total: 0 });
    try {
      await downloadParaFolder(node.id, productScope, (done, total) => setFolderDownload({ done, total }));
    } catch (error) {
      notify(formatApiError(error, 'Không thể tải thư mục.'), 'bad');
    } finally {
      setFolderDownload(undefined);
    }
  }

  async function exportManifest() {
    try {
      const manifest = await api.get<unknown>('/v1/capabilities/para/sovereign-manifest');
      saveBlob(new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' }), 'para-manifest.json');
    } catch (error) {
      notify(formatApiError(error, 'Không thể tải danh mục.'), 'bad');
    }
  }

  const actionLabels = {
    new: 'Tạo thư mục', upload: 'Tải tệp lên', rename: 'Đổi tên thư mục', moveFolder: 'Di chuyển thư mục',
    deleteFolder: 'Xóa thư mục', moveItem: 'Di chuyển tài liệu', archiveFile: 'Niêm phong tệp', deleteFile: 'Xóa tệp',
  };
  const picking = action?.type === 'new' || action?.type === 'upload' || action?.type === 'moveFolder' || action?.type === 'moveItem';
  const naming = action?.type === 'new' || action?.type === 'rename' || action?.type === 'archiveFile';
  const deleting = action?.type === 'deleteFile' || action?.type === 'deleteFolder';

  return <section className="min-w-0 space-y-4" aria-label="Kho tài liệu P.A.R.A">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 className="text-xl font-semibold tracking-tight text-dx-fg">Kho tài liệu P.A.R.A</h2>
        <p className="mt-1 text-sm text-dx-muted">Tìm và mở tệp, trang Wiki, bảng dữ liệu và hồ sơ lưu trữ theo thư mục.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {canManageFolders && currentFolder && currentFolder.canDeposit !== false && <Button type="button" onClick={() => chooseAction({ type: 'new' })}><FolderPlus size={16} /> Tạo thư mục</Button>}
        {canUpload && <Button type="button" variant="primary" onClick={() => chooseAction({ type: 'upload' })}><Upload size={16} /> Tải tệp lên</Button>}
      </div>
    </header>
    {directory.isPending ? <Skeleton /> : directory.isError ? <div role="alert" className="rounded-xl border border-dx-line p-4">
      <p>{formatApiError(directory.error, 'Không tải được cây thư mục.')}</p>
      <Button type="button" onClick={() => void directory.refetch()}>Thử lại</Button>
    </div> : <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(220px,260px)_minmax(0,1fr)]">
      <aside className="rounded-xl border border-dx-line bg-dx-surface p-2">
        <button type="button" aria-expanded={showTree} onClick={() => setShowTree(previous => !previous)}
          className="flex min-h-11 w-full items-center justify-between px-2 text-left text-sm font-semibold xl:hidden">
          Thư mục {showTree ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
        </button>
        <nav aria-label="Cây thư mục P.A.R.A" className={`${showTree ? 'block' : 'hidden'} max-h-[70vh] overflow-auto xl:block`}>
          <a href={linkHref()} onClick={event => follow(event)} aria-current={!folderId && !assetKey ? 'page' : undefined}
            className="flex min-h-11 items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold text-dx-fg hover:bg-dx-subtle">
            <FolderOpen size={16} aria-hidden="true" /> Tất cả tài liệu
          </a>
          <FolderTree nodes={nodes} active={activeItem?.paraNodeId ?? folderId} onSelect={node => go(node.id)} canSelect={() => true}
            renderLink={(node, title, className) => <a href={linkHref(node.id)} className={className}
              aria-current={(activeItem?.paraNodeId ?? folderId) === node.id ? 'location' : undefined} onClick={event => follow(event, node.id)}>{title}</a>} />
        </nav>
      </aside>
      <div ref={panelRef} tabIndex={-1} aria-label="Nội dung kho P.A.R.A"
        className="min-w-0 rounded-xl border border-dx-line bg-dx-surface outline-none">
        <div className="space-y-3 border-b border-dx-line p-4">
          <nav aria-label="Đường dẫn thư mục" className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
            <a href={linkHref()} onClick={event => follow(event)} className="font-semibold text-dx-accent hover:underline">Tất cả tài liệu</a>
            {path.map(node => <span key={node.id} className="flex min-w-0 flex-wrap items-center gap-2">
              <ChevronRight size={14} aria-hidden="true" className="shrink-0 text-dx-muted" />
              <a href={linkHref(node.id)} onClick={event => follow(event, node.id)} className="break-words text-dx-accent hover:underline">{folderName(node)}</a>
            </span>)}
          </nav>
          {!assetKey && <>
            {currentFolder && !search && <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="break-words font-semibold text-dx-fg">{folderName(currentFolder)}</h3>
                {currentFolder.description && <p className="text-sm text-dx-muted">{currentFolder.description}</p>}
              </div>
              <div className="flex flex-wrap items-center gap-1">
                <Button type="button" variant="ghost" disabled={Boolean(folderDownload)} onClick={() => void exportFolder(currentFolder)}>
                  <Download size={15} /> {folderDownload ? (folderDownload.total ? `Đang tải ${folderDownload.done}/${folderDownload.total}…` : 'Đang chuẩn bị…') : 'Tải thư mục (.zip)'}
                </Button>
                <Button type="button" variant="ghost" onClick={() => void copyLink(currentFolder.id)}><LinkIcon size={14} /> Sao chép liên kết</Button>
                {currentFolder.canRename && <Button type="button" variant="ghost" onClick={() => chooseAction({ type: 'rename', folder: currentFolder })}>Đổi tên</Button>}
                {currentFolder.canManage && currentFolder.source === 'custom' &&
                  <Button type="button" variant="ghost" onClick={() => chooseAction({ type: 'moveFolder', folder: currentFolder })}>Di chuyển</Button>}
                {currentFolder.canDelete && <Button type="button" variant="ghost" onClick={() => chooseAction({ type: 'deleteFolder', folder: currentFolder })}>Xóa</Button>}
              </div>
            </div>}
            <form className="flex flex-wrap items-center gap-2" onSubmit={event => {
              event.preventDefault();
              setSearch(searchText.trim());
              setOffset(0);
            }}>
              <input type="search" className={`${inputClassName} min-w-32 flex-1`} value={searchText}
                onChange={event => { setSearchText(event.target.value); if (!event.target.value) setSearch(''); }}
                aria-label="Tìm trong kho P.A.R.A" placeholder="Tìm tệp, Wiki, bảng dữ liệu…" />
              <Button type="submit"><Search size={15} /> Tìm</Button>
              <div className="w-full sm:w-auto">
                <select aria-label="Loại tài liệu" className={selectClassName} value={filterKind}
                  onChange={event => { setFilterKind(event.target.value); setOffset(0); }}>
                  <option value="">Mọi loại tài liệu</option>
                  {Object.entries(KIND_META).map(([kind, meta]) => <option value={kind} key={kind}>{meta.label}</option>)}
                </select>
              </div>
              {search && <Button variant="ghost" type="button" onClick={() => { setSearch(''); setSearchText(''); }}>Xóa tìm kiếm</Button>}
            </form>
          </>}
        </div>
        <div className="min-w-0 p-4">
          {assetKey ? (
            directory.isPlaceholderData ? <Skeleton /> : activeItem ? <>
              <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-xs text-dx-muted">
                    {KIND_META[activeItem.kind].label}
                    {activeItem.immutable && <><Lock size={13} aria-hidden="true" /> Đã niêm phong</>}
                  </p>
                  <h3 className="mt-1 break-words text-lg font-semibold text-dx-fg">{activeItem.title}</h3>
                </div>
                <div className="flex flex-wrap gap-1">
                  <Button type="button" variant="ghost" onClick={() => void copyLink(activeItem.paraNodeId, itemKey(activeItem))}><LinkIcon size={14} /> Sao chép liên kết</Button>
                  {activeItem.canMove && <Button type="button" variant="ghost" onClick={() => chooseAction({ type: 'moveItem', item: activeItem })}><FolderInput size={15} /> Di chuyển</Button>}
                </div>
              </header>
              <ParaItemPreview key={itemKey(activeItem)} item={activeItem} product={productScope} admin={mode === 'admin'} />
              {activeItem.kind === 'dataset' && onOpenDataset &&
                <Button type="button" className="mt-3" onClick={() => onOpenDataset(activeItem.id)}>Mở bảng công việc</Button>}
              {activeItem.kind === 'file' && activeItem.canMove && !activeItem.immutable && <details className="mt-4 border-t border-dx-line pt-3 text-sm">
                <summary className="cursor-pointer text-dx-muted">Quản lý tệp</summary>
                <div className="mt-2 flex flex-wrap gap-2">
                  {(activeItem.contentType ?? '').startsWith('image/') &&
                    <Button type="button" onClick={async () => {
                      try {
                        await api.post('/v1/capabilities/ocr/jobs', { fileId: activeItem.id });
                        notify('Đã chuyển tệp đến hàng đợi OCR', 'ok');
                      } catch (error) {
                        notify(formatApiError(error, 'Không thể chuyển tệp đến OCR.'), 'bad');
                      }
                    }}>Chuyển đến OCR</Button>}
                  <Button type="button" onClick={() => chooseAction({ type: 'archiveFile', item: activeItem })}>Niêm phong tệp</Button>
                  <Button type="button" onClick={() => chooseAction({ type: 'deleteFile', item: activeItem })}>Xóa tệp</Button>
                </div>
              </details>}
            </> : <EmptyState title="Tài liệu không còn khả dụng"
              message="Liên kết có thể đã cũ hoặc bạn chưa có quyền mở tài liệu."
              action={<Button type="button" onClick={() => go(folderId)}>Về thư mục</Button>} />
          ) : folderId && !currentFolder && !search && !directory.isPlaceholderData ? <EmptyState title="Không tìm thấy thư mục"
            message="Thư mục có thể đã bị xóa hoặc bạn chưa có quyền xem."
            action={<Button type="button" onClick={() => go()}>Về kho tài liệu</Button>} />
          : <>
            {!search && childFolders.length > 0 && <ul aria-label="Thư mục con" className="mb-4 grid gap-2 sm:grid-cols-2">
              {childFolders.map(node => <li key={node.id} className="min-w-0">
                <a href={linkHref(node.id)} onClick={event => follow(event, node.id)}
                  className="flex h-full min-h-14 items-center gap-3 rounded-lg border border-dx-line p-3 hover:border-dx-accent">
                  <Folder size={20} className="shrink-0 text-dx-accent" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block break-words text-sm font-semibold text-dx-fg">{folderName(node)}</span>
                    {node.id === 'root:' + node.para && <span className="mt-1 block text-xs text-dx-muted">{roots[node.para].description}</span>}
                  </span>
                  <span className="shrink-0 text-xs tabular-nums text-dx-muted">{node.count} mục</span>
                </a>
              </li>)}
            </ul>}
            <h3 className="mb-2 text-sm font-semibold text-dx-fg">{search ? `Kết quả cho “${search}”` : currentFolder ? 'Tài liệu trong thư mục' : 'Tài liệu gần đây'}</h3>
            {directory.isPlaceholderData ? <Skeleton /> : !items.length ? <EmptyState title={search || filterKind ? 'Không tìm thấy tài liệu phù hợp' : 'Chưa có tài liệu trong thư mục này'}
              message={search || filterKind ? 'Thử từ khóa hoặc loại tài liệu khác.' : undefined} /> :
              <ul aria-label="Tài liệu" className="divide-y divide-dx-line rounded-lg border border-dx-line">
                {items.map(item => {
                  const meta = KIND_META[item.kind];
                  const Icon = meta?.icon ?? FileIcon;
                  return <li className="flex min-w-0 items-center gap-2 px-3" key={itemKey(item)}>
                    <a href={linkHref(item.paraNodeId, itemKey(item))} onClick={event => follow(event, item.paraNodeId, itemKey(item))}
                      className="flex min-h-14 min-w-0 flex-1 items-center gap-3 py-2 text-left hover:underline">
                      <Icon size={18} aria-hidden="true" className="shrink-0 text-dx-accent" />
                      <span className="min-w-0 flex-1">
                        <span className="block break-words text-sm font-semibold text-dx-fg">{item.title}</span>
                        <span className="mt-0.5 block break-words text-xs text-dx-muted">
                          {meta?.label ?? 'Tài liệu'}
                          {item.immutable ? ' · Đã niêm phong' : ''}
                          {(!currentFolder || search) && (() => {
                            const trail = paraFolderPath(nodes, item.paraNodeId).map(folderName).join(' / ');
                            return trail ? ' · ' + trail : '';
                          })()}
                        </span>
                      </span>
                    </a>
                    {item.downloadable !== false && ['file', 'wiki', 'snapshot'].includes(item.kind) &&
                      <button type="button" className="grid size-10 shrink-0 place-items-center rounded-md text-dx-muted hover:bg-dx-subtle"
                        aria-label={'Tải xuống ' + item.title} onClick={() => void downloadParaItem(item).catch(error => {
                          notify(formatApiError(error, 'Không tải được tài liệu.'), 'bad');
                        })}><Download size={17} /></button>}
                    {item.canMove && <button type="button" className="grid size-10 shrink-0 place-items-center rounded-md text-dx-muted hover:bg-dx-subtle"
                      aria-label={'Di chuyển ' + item.title} onClick={() => chooseAction({ type: 'moveItem', item })}><FolderInput size={17} /></button>}
                  </li>;
                })}
              </ul>}
            {total > PAGE_SIZE && <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-dx-muted">
              <span>{offset + 1}–{Math.min(offset + PAGE_SIZE, total)} / {total} mục</span>
              <div className="flex gap-2">
                <Button type="button" disabled={offset === 0} onClick={() => setOffset(previous => Math.max(0, previous - PAGE_SIZE))}>Trang trước</Button>
                <Button type="button" disabled={offset + PAGE_SIZE >= total} onClick={() => setOffset(previous => previous + PAGE_SIZE)}>Trang sau</Button>
              </div>
            </div>}
          </>}
        </div>
      </div>
    </div>}
    {mode === 'admin' && directory.isSuccess && <Button type="button" variant="ghost" onClick={() => void exportManifest()}><Download size={15} /> Tải danh mục JSON</Button>}
    <Modal open={Boolean(action)} title={action ? actionLabels[action.type] : ''} onClose={() => setAction(undefined)} dismissible={!busy}>
      {action && <form className="space-y-4" onSubmit={event => { event.preventDefault(); void applyAction(); }}>
        {picking && <div className="space-y-2">
          <p className="text-sm font-medium text-dx-fg">Thư mục đích</p>
          <ParaFolderPicker nodes={nodes} selectedId={destination} onSelect={node => setDestination(node.id)} canSelect={validDestination} />
          {activeDestination && <p className="break-words text-sm text-dx-muted">{paraFolderPath(nodes, activeDestination.id).map(folderName).join(' / ')}</p>}
        </div>}
        {naming && <Field label={action.type === 'archiveFile' ? 'Lý do niêm phong' : 'Tên thư mục'} required>
          <input className={inputClassName} value={name} onChange={event => setName(event.target.value)} maxLength={action.type === 'archiveFile' ? 400 : 160} required />
        </Field>}
        {action.type === 'new' && <Field label="Mô tả">
          <input className={inputClassName} value={description} onChange={event => setDescription(event.target.value)} maxLength={400} />
        </Field>}
        {action.type === 'upload' && <Field label="Tệp cần tải lên" required>
          <input type="file" className={inputClassName} onChange={event => setUpload(event.target.files?.[0])} required />
        </Field>}
        {action.type === 'archiveFile' && <p className="text-sm text-dx-muted">Tệp đã niêm phong sẽ chuyển vào Lưu trữ và chỉ có thể đọc hoặc tải xuống.</p>}
        {deleting && <p className="break-words text-sm text-dx-muted">Bạn muốn xóa “{'folder' in action ? folderName(action.folder) : 'item' in action ? action.item.title : ''}”?</p>}
        {actionError && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{actionError}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" disabled={busy} onClick={() => setAction(undefined)}>Hủy</Button>
          <Button type="submit" variant={deleting ? 'danger' : 'primary'}
            disabled={busy || (picking && (!activeDestination || !validDestination(activeDestination))) || (naming && !name.trim()) || (action.type === 'upload' && !upload)}>
            {busy ? 'Đang lưu…' : actionLabels[action.type]}
          </Button>
        </div>
      </form>}
    </Modal>
  </section>;
}
