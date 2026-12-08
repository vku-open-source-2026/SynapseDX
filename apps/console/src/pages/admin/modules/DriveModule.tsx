// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useWorkspaceText } from "../../../lib/workspace-copy";
import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { useLocation, useNavigate } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Archive, BookOpen, ChevronDown, ChevronRight, Database, Download, File as FileIcon, FileText, Folder,
  FolderInput, FolderOpen, FolderPlus, Link as LinkIcon, Lock, MessageSquare, Pin, Search, Share2, Upload,
} from 'lucide-react';
import { PARA_WORKFLOW_LIBRARY, SOS_PARA_FEEDS } from '../../../../../capabilities-service/src/para-layout';
import { ParaWorkflowDetail, ParaWorkflowLibrary } from '../../../components/workspaces/ParaWorkflowLibrary';
import { Modal } from '../../../components/Modal';
import { Button, EmptyState, Field, Skeleton, inputClassName, selectClassName } from '../../../components/ui';
import { downloadParaItem, ParaItemPreview, type ParaSourceItem } from '../../../components/workspaces/ParaItemPreview';
import { ParaAssistant } from '../../../components/workspaces/ParaAssistant';
import { FileSignaturePanel } from '../../../components/workspaces/FileSignaturePanel';
import { api } from '../../../lib/api';
import { formatApiError, httpClient } from '../../../lib/httpClient';
import { threadsApi } from '../../../lib/threadsApi';
import { paraWorkspaceHref } from '../../../lib/para-search';
import { downloadParaFolder } from '../../../lib/para-folder-download';
import { useAuthStore } from '../../../stores/authStore';
import { useToastStore } from '../../../stores/toastStore';

export type ParaBucket = 'projects' | 'areas' | 'resources' | 'archive';
export type ParaAssetKind = 'project' | 'file' | 'dataset' | 'wiki' | 'form' | 'report' | 'dashboard' | 'warehouse' | 'rag' | 'snapshot' | 'thread' | 'feed' | 'aar';

export interface ParaTreeNode {
  id: string;
  parentId?: string;
  para: ParaBucket;
  name: string;
  description?: string;
  source: 'system' | 'project' | 'org_unit' | 'app' | 'custom' | 'legacy' | 'personal';
  count: number;
  directCount?: number;
  projectId?: string;
  aclRoles?: string[];
  canManage?: boolean;
  canDeposit?: boolean;
  canReceiveShare?: boolean;
  canRename?: boolean;
  canDelete?: boolean;
}

interface ParaItem extends ParaSourceItem {
  kind: ParaAssetKind;
  para: ParaBucket;
  paraNodeId: string;
  canMove?: boolean;
  canShare?: boolean;
  canPin?: boolean;
  pinned?: boolean;
  immutable?: boolean;
  subtitle?: string;
  updatedAt?: string;
}

interface ParaResult {
  nodes: ParaTreeNode[];
  items: ParaItem[];
  total?: number;
  permissions?: { manageFolders?: boolean; upload?: boolean; personalUpload?: boolean; linkThread?: boolean };
}

interface FolderShare {
  id: string;
  nodeId: string;
  product?: 'city' | 'sos';
}

const MINE = 'personal:mine';
const PINS = 'personal:pins';
const PAGE_SIZE = 25;
const KIND_META = {
  project: { label: 'Dự án', icon: Folder },
  file: { label: 'Tệp', icon: FileIcon },
  dataset: { label: 'Bảng dữ liệu', icon: Database },
  feed: { label: 'Dataset crawler · Tham chiếu trực tiếp', icon: Database },
  aar: { label: 'Báo cáo thiệt hại đã duyệt', icon: Archive },
  wiki: { label: 'Wiki', icon: BookOpen },
  form: { label: 'Biểu mẫu', icon: FileText },
  report: { label: 'Báo cáo', icon: FileText },
  dashboard: { label: 'Bảng điều hành', icon: Database },
  warehouse: { label: 'Kho phân tích', icon: Database },
  rag: { label: 'Tài liệu tri thức', icon: BookOpen },
  thread: { label: 'Thảo luận', icon: MessageSquare },
  snapshot: { label: 'Bản chụp dữ liệu', icon: Archive },
} satisfies Record<ParaAssetKind, { label: string; icon: typeof FileIcon }>;

const roots: Record<ParaBucket, { label: string; description: string }> = {
  projects: { label: 'Dự án', description: 'Hồ sơ và dữ liệu của các dự án đang thực hiện.' },
  areas: { label: 'Vận hành', description: 'Workflow, dữ liệu nghiệp vụ và báo cáo theo dõi thường xuyên.' },
  resources: { label: 'Tài nguyên', description: 'Wiki, hướng dẫn, biểu mẫu và tài liệu dùng chung.' },
  archive: { label: 'Lưu trữ', description: 'Hồ sơ đã kết thúc và bản chụp đã niêm phong.' },
};

const itemKey = (item: Pick<ParaItem, 'kind' | 'id'>) => item.kind + ':' + item.id;
const itemEndpoint = (item: ParaItem) => '/v1/capabilities/para/items/' + encodeURIComponent(item.kind) + '/' + encodeURIComponent(item.id);
const folderEndpoint = (node: ParaTreeNode) => '/v1/capabilities/para/nodes/' + encodeURIComponent(node.id);
const fileEndpoint = (item: ParaItem) =>
  '/v1/capabilities/' + (item.storageKind === 'personal' ? 'para/personal/files/' : 'files/') + encodeURIComponent(item.id);

function folderName(node: ParaTreeNode) {
  if (node.id === MINE) return 'Tệp của tôi';
  if (node.id === PINS) return 'Đã ghim';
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
          {node.id !== PARA_WORKFLOW_LIBRARY &&
            <span className="shrink-0 text-xs tabular-nums text-dx-muted" aria-label={`${node.count} mục`}>{node.count}</span>}</>;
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
  const uiCopy = useWorkspaceText();
  return <div aria-label={uiCopy("Chọn thư mục")} className="max-h-72 overflow-y-auto rounded-lg border border-dx-line bg-dx-surface p-2">
    {nodes.length ? <FolderTree nodes={nodes} active={selectedId} onSelect={onSelect} canSelect={canSelect} /> :
      <p className="p-3 text-sm text-dx-muted">{uiCopy("Chưa có thư mục để chọn.")}</p>}
  </div>;
}

type EditAction =
  | { type: 'new' | 'upload' | 'uploadPersonal' | 'linkThread' }
  | { type: 'rename' | 'moveFolder' | 'deleteFolder'; folder: ParaTreeNode }
  | { type: 'moveItem' | 'archiveFile' | 'deleteFile' | 'shareFile' | 'unlinkThread'; item: ParaItem };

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
  const uiCopy = useWorkspaceText();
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
  const isWorkflowDetail = location.pathname === '/workspace' && product === 'dx' &&
    folderId === PARA_WORKFLOW_LIBRARY && assetKind === 'workflow' && /^[A-Za-z0-9_-]{8,120}$/.test(assetId);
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
  const [pinPending, setPinPending] = useState<string>();
  const [revokePending, setRevokePending] = useState<string>();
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
    if (folderId && (!search || folderId === MINE || folderId === PINS)) {
      params.set('nodeId', folderId);
      params.set('scope', 'direct');
    }
  }
  const directory = useQuery({
    queryKey: ['para-hub', storageScope, product, params.toString()],
    queryFn: () => api.get<ParaResult>('/v1/capabilities/para/tree?' + params.toString()),
    ...(hasAssetKey ? { gcTime: 0, refetchOnWindowFocus: 'always' as const } : {}),
    placeholderData: (previous, query) => query?.queryKey[1] === storageScope && query?.queryKey[2] === product ? previous : undefined,
    retry: false,
    refetchOnWindowFocus: 'always',
  });
  const nodes = directory.data?.nodes ?? [];
  const currentFolder = nodes.find(node => node.id === folderId);
  const isWorkflowLibrary = !assetKey && currentFolder?.id === PARA_WORKFLOW_LIBRARY;
  const activeItem = directory.data?.items?.find(item => itemKey(item) === assetKey);
  const personalNodes = nodes.filter(node => node.source === 'personal');
  const commonNodes = nodes.filter(node => node.source !== 'personal');
  const path = paraFolderPath(nodes, folderId === PINS ? PINS : activeItem?.paraNodeId ?? folderId);
  const canManageFolders = directory.data?.permissions?.manageFolders === true;
  const canUpload = directory.data?.permissions?.upload === true;
  const canUploadPersonal = directory.data?.permissions?.personalUpload === true;
  const sharingId = action?.type === 'shareFile' ? action.item.id : undefined;
  const shares = useQuery({
    queryKey: ['para-hub', storageScope, product, 'shares', sharingId],
    queryFn: () => api.get<{ items: FolderShare[] }>('/v1/capabilities/para/personal/files/' + encodeURIComponent(sharingId!) + '/shares'),
    enabled: !!sharingId,
    retry: false,
  });
  const activeDestination = nodes.find(node => node.id === destination);
  const childFolders = (folderChildren(commonNodes).get(currentFolder?.id) ?? []);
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

  async function copyLink(toFolder?: string, toAsset?: string, scope = productScope) {
    try {
      await navigator.clipboard.writeText(new URL(paraWorkspaceHref(scope, toFolder, toAsset), window.location.origin).href);
      notify('Đã sao chép liên kết', 'ok');
    } catch (error) {
      notify(formatApiError(error, 'Không thể sao chép liên kết. Bạn có thể sao chép địa chỉ trên trình duyệt.'), 'bad');
    }
  }

  function chooseAction(next: EditAction) {
    setAction(next);
    setActionError('');
    setRevokePending(undefined);
    setName(next.type === 'rename' ? next.folder.name : '');
    setDescription('');
    setUpload(undefined);
    if (next.type === 'shareFile') {
      setDestination(nodes.find(node => node.id === 'res:member-shares' && node.canReceiveShare)?.id);
    } else {
      setDestination(next.type === 'moveFolder' ? next.folder.parentId : activeItem?.paraNodeId ?? currentFolder?.id);
    }
  }

  function validDestination(node: ParaTreeNode) {
    if (node.source === 'personal') return false;
    if (action?.type === 'shareFile') return node.canReceiveShare === true &&
      !shares.data?.items.some(share => share.nodeId === node.id && (share.product ?? 'dx') === productScope);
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

  async function togglePin(item: ParaItem) {
    if (pinPending || !item.canPin) return;
    setPinPending(item.id);
    try {
      const endpoint = '/v1/capabilities/para/pins/file/' + encodeURIComponent(item.id);
      if (item.pinned) await api.del(endpoint);
      else await api.put(endpoint, {});
      await queryClient.invalidateQueries({ queryKey: ['para-hub'] });
      notify(item.pinned ? 'Đã bỏ ghim tệp' : 'Đã ghim tệp vào kho cá nhân', 'ok');
    } catch (error) {
      notify(formatApiError(error, 'Không thể cập nhật mục đã ghim.'), 'bad');
    } finally {
      setPinPending(undefined);
    }
  }

  async function revokeShare(id: string) {
    if (busy) return;
    setBusy(true);
    setActionError('');
    try {
      await api.del('/v1/capabilities/para/shares/' + encodeURIComponent(id));
      setRevokePending(undefined);
      await refresh();
      notify('Đã thu hồi chia sẻ', 'ok');
    } catch (error) {
      setActionError(formatApiError(error, 'Không thể thu hồi chia sẻ.'));
    } finally {
      setBusy(false);
    }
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
      } else if ((action.type === 'uploadPersonal' || (action.type === 'upload' && activeDestination)) && upload) {
        const personal = action.type === 'uploadPersonal';
        const endpoint = personal ? '/v1/capabilities/para/personal/files' : '/v1/capabilities/files';
        const created = await api.post<{ id: string; upload: { url: string; contentType: string } }>(endpoint, {
          filename: upload.name, contentType: upload.type || 'application/octet-stream', size: upload.size,
          ...(!personal && activeDestination ? { para: activeDestination.para, paraNodeId: activeDestination.id } : {}),
        });
        try {
          await httpClient.put(created.upload.url, upload, { headers: { 'Content-Type': created.upload.contentType } });
        } catch (error) {
          await api.del(endpoint + '/' + encodeURIComponent(created.id)).catch(() => undefined);
          throw error;
        }
        nextFolder = personal ? MINE : activeDestination?.id;
        nextAsset = 'file:' + created.id;
      } else if (action.type === 'shareFile' && activeDestination) {
        await api.post('/v1/capabilities/para/shares', { fileId: action.item.id, nodeId: activeDestination.id });
        setDestination(undefined);
        await refresh();
        notify('Tệp đã xuất hiện trong thư mục chung', 'ok');
        return;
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
        const moved = await api.patch<{ id?: string }>(itemEndpoint(action.item), { para: activeDestination.para, paraNodeId: activeDestination.id });
        nextFolder = activeDestination.id;
        nextAsset = itemKey({ kind: action.item.kind, id: moved.id ?? action.item.id });
      } else if (action.type === 'linkThread' && currentFolder && productScope !== 'dx') {
        const url = new URL(name.trim(), window.location.origin);
        const id = url.searchParams.get('thread');
        if (url.origin !== window.location.origin || url.pathname !== '/workspace' ||
            url.searchParams.get('product') !== productScope || url.searchParams.get('section') !== 'threads' ||
            !id || !/^[a-zA-Z0-9_-]{1,96}$/.test(id)) {
          throw new Error('Hãy dán liên kết thảo luận thuộc workspace này.');
        }
        await threadsApi.linkPara(currentFolder.id, id, productScope);
        nextAsset = undefined;
      } else if (action.type === 'unlinkThread' && action.item.sourceId && productScope !== 'dx') {
        await threadsApi.unlinkPara(action.item.paraNodeId, action.item.sourceId, productScope);
        nextFolder = action.item.paraNodeId;
        nextAsset = undefined;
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
    new: 'Tạo thư mục', upload: 'Tải tệp lên', uploadPersonal: 'Tải tệp riêng lên', shareFile: 'Chia sẻ vào thư mục', rename: 'Đổi tên thư mục', moveFolder: 'Di chuyển thư mục',
    linkThread: 'Dán liên kết thảo luận', unlinkThread: 'Gỡ tham chiếu',
    deleteFolder: 'Xóa thư mục', moveItem: 'Di chuyển tài liệu', archiveFile: 'Niêm phong tệp', deleteFile: 'Xóa tệp',
  };
  const picking = action?.type === 'new' || action?.type === 'upload' || action?.type === 'moveFolder' || action?.type === 'moveItem' || action?.type === 'shareFile';
  const naming = action?.type === 'new' || action?.type === 'rename' || action?.type === 'archiveFile';
  const deleting = action?.type === 'deleteFile' || action?.type === 'deleteFolder';
  const uploading = action?.type === 'upload' || action?.type === 'uploadPersonal';
  const activeFolder = folderId === PINS ? PINS : activeItem?.paraNodeId ?? folderId;

  return <section className="min-w-0 space-y-4" aria-label={uiCopy("Kho tài liệu P.A.R.A")}>
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 className="text-xl font-semibold tracking-tight text-dx-fg">{uiCopy("Kho tài liệu P.A.R.A")}</h2>
        <p className="mt-1 text-sm text-dx-muted">{uiCopy("Tìm và mở tệp, trang Wiki, bảng dữ liệu và hồ sơ lưu trữ theo thư mục.")}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {canManageFolders && currentFolder && currentFolder.source !== 'personal' && currentFolder.canDeposit !== false &&
          <Button type="button" onClick={() => chooseAction({ type: 'new' })}><FolderPlus size={16} /> {" "}{uiCopy("Tạo thư mục")}</Button>}
        {directory.data?.permissions?.linkThread && currentFolder?.canDeposit && currentFolder.source !== 'personal' &&
          <Button type="button" onClick={() => chooseAction({ type: 'linkThread' })}><LinkIcon size={16} /> {" "}{uiCopy("Dán liên kết thảo luận")}</Button>}
        {folderId === MINE && canUploadPersonal ?
          <Button type="button" variant="primary" onClick={() => chooseAction({ type: 'uploadPersonal' })}><Upload size={16} /> {" "}{uiCopy("Tải tệp riêng lên")}</Button> :
          canUpload && !isWorkflowLibrary && folderId !== PINS && folderId !== MINE && <Button type="button" variant="primary" onClick={() => chooseAction({ type: 'upload' })}><Upload size={16} /> {" "}{uiCopy("Tải tệp lên")}</Button>}
      </div>
    </header>
    {directory.isPending ? <Skeleton /> : directory.isError ? <div role="alert" className="rounded-xl border border-dx-line p-4">
      <p>{formatApiError(directory.error, 'Không tải được cây thư mục.')}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button type="button" onClick={() => void directory.refetch()}>{uiCopy("Thử lại")}</Button>
        {(folderId || assetKey) && <Button type="button" variant="ghost" onClick={() => go()}>{uiCopy("Về kho tài liệu")}</Button>}
      </div>
    </div> : <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(220px,260px)_minmax(0,1fr)]">
      <aside className="flex flex-col rounded-xl border border-dx-line bg-dx-surface p-2">
        <button type="button" aria-expanded={showTree} onClick={() => setShowTree(previous => !previous)}
          className="flex min-h-11 w-full items-center justify-between px-2 text-left text-sm font-semibold xl:hidden">
          {uiCopy("Thư mục")}{" "} {showTree ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
        </button>
        <nav aria-label={uiCopy("Cây thư mục P.A.R.A")} className={`${showTree ? 'block' : 'hidden'} order-3 max-h-[70vh] overflow-auto xl:order-2 xl:block`}>
          <a href={linkHref()} onClick={event => follow(event)} aria-current={!folderId && !assetKey ? 'page' : undefined}
            className="flex min-h-11 items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold text-dx-fg hover:bg-dx-subtle">
            <FolderOpen size={16} aria-hidden="true" /> {" "}{uiCopy("Tất cả tài liệu")}
          </a>
          <FolderTree nodes={commonNodes} active={activeFolder} onSelect={node => go(node.id)} canSelect={() => true}
            renderLink={(node, title, className) => <a href={linkHref(node.id)} className={className}
              aria-current={activeFolder === node.id ? 'location' : undefined} onClick={event => follow(event, node.id)}>{title}</a>} />
        </nav>
        {personalNodes.length > 0 && <nav aria-label={uiCopy("Kho cá nhân")} className="order-2 grid grid-cols-2 gap-1 border-t border-dx-line pt-1 xl:order-3 xl:mt-2 xl:block xl:pt-2">
          <p className="hidden px-3 pb-1 text-xs font-semibold text-dx-muted xl:block">{uiCopy("Kho cá nhân")}</p>
          {personalNodes.map(node => {
            const Icon = node.id === PINS ? Pin : Lock;
            return <a key={node.id} href={linkHref(node.id)} onClick={event => follow(event, node.id)}
              aria-current={activeFolder === node.id ? 'location' : undefined}
              className={`flex min-h-11 min-w-0 items-center gap-2 rounded-lg px-2 py-1 text-sm xl:min-h-10 xl:px-3 ${activeFolder === node.id ? 'bg-dx-accent-soft font-semibold' : 'text-dx-muted hover:bg-dx-subtle'}`}>
              <Icon size={15} aria-hidden="true" className="shrink-0" /> <span className="flex-1">{folderName(node)}</span>
              <span className="hidden text-xs tabular-nums xl:inline">{node.count}</span>
            </a>;
          })}
        </nav>}
      </aside>
      <div ref={panelRef} tabIndex={-1} aria-label={uiCopy("Nội dung kho P.A.R.A")}
        className="min-w-0 rounded-xl border border-dx-line bg-dx-surface outline-none">
        <div className="space-y-3 border-b border-dx-line p-4">
          <nav aria-label={uiCopy("Đường dẫn thư mục")} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
            <a href={linkHref()} onClick={event => follow(event)} className="font-semibold text-dx-accent hover:underline">{uiCopy("Tất cả tài liệu")}</a>
            {path.map(node => <span key={node.id} className="flex min-w-0 flex-wrap items-center gap-2">
              <ChevronRight size={14} aria-hidden="true" className="shrink-0 text-dx-muted" />
              <a href={linkHref(node.id)} onClick={event => follow(event, node.id)} className="break-words text-dx-accent hover:underline">{folderName(node)}</a>
            </span>)}
          </nav>
          {!assetKey && <>
            {currentFolder && !search && <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="break-words font-semibold text-dx-fg">{folderName(currentFolder)}</h3>
                {currentFolder.id === MINE ? <p className="text-sm text-dx-muted">{uiCopy("Chỉ bạn xem tệp gốc. Bạn có thể chia sẻ từng tệp vào thư mục chung.")}</p>
                  : currentFolder.id === PINS ? <p className="text-sm text-dx-muted">{uiCopy("Lối tắt của bạn đến các tệp vẫn còn quyền mở.")}</p>
                  : currentFolder.description && <p className="text-sm text-dx-muted">{currentFolder.description}</p>}
              </div>
              <div className="flex flex-wrap items-center gap-1">
                {!isWorkflowLibrary && <Button type="button" variant="ghost" disabled={Boolean(folderDownload)} onClick={() => void exportFolder(currentFolder)}>
                  <Download size={15} /> {folderDownload ? (folderDownload.total ? `Đang tải ${folderDownload.done}/${folderDownload.total}…` : 'Đang chuẩn bị…') : 'Tải thư mục (.zip)'}
                </Button>}
                {currentFolder.source !== 'personal' &&
                  <Button type="button" variant="ghost" onClick={() => void copyLink(currentFolder.id)}><LinkIcon size={14} /> {" "}{uiCopy("Sao chép liên kết")}</Button>}
                {currentFolder.canRename && <Button type="button" variant="ghost" onClick={() => chooseAction({ type: 'rename', folder: currentFolder })}>{uiCopy("Đổi tên")}</Button>}
                {currentFolder.canManage && currentFolder.source === 'custom' &&
                  <Button type="button" variant="ghost" onClick={() => chooseAction({ type: 'moveFolder', folder: currentFolder })}>{uiCopy("Di chuyển")}</Button>}
                {currentFolder.canDelete && <Button type="button" variant="ghost" onClick={() => chooseAction({ type: 'deleteFolder', folder: currentFolder })}>{uiCopy("Xóa")}</Button>}
              </div>
            </div>}
            {!isWorkflowLibrary && <form className="flex flex-wrap items-center gap-2" onSubmit={event => {
              event.preventDefault();
              setSearch(searchText.trim());
              setOffset(0);
            }}>
              <input type="search" className={`${inputClassName} min-w-32 flex-1`} value={searchText}
                onChange={event => { setSearchText(event.target.value); if (!event.target.value) setSearch(''); }}
                aria-label={uiCopy("Tìm trong kho P.A.R.A")} placeholder={uiCopy("Tìm tệp, Wiki, bảng dữ liệu…")} />
              <Button type="submit"><Search size={15} /> {" "}{uiCopy("Tìm")}</Button>
              <div className="w-full sm:w-auto">
                <select aria-label={uiCopy("Loại tài liệu")} className={selectClassName} value={filterKind}
                  onChange={event => { setFilterKind(event.target.value); setOffset(0); }}>
                  <option value="">{uiCopy("Mọi loại tài liệu")}</option>
                  {Object.entries(KIND_META).map(([kind, meta]) => <option value={kind} key={kind}>{meta.label}</option>)}
                </select>
              </div>
              {search && <Button variant="ghost" type="button" onClick={() => { setSearch(''); setSearchText(''); }}>{uiCopy("Xóa tìm kiếm")}</Button>}
            </form>}
          </>}
        </div>
        <div className="min-w-0 p-4">
          {!assetKey && !isWorkflowLibrary && currentFolder && currentFolder.source !== 'personal' && !directory.isPlaceholderData &&
            <div className="mb-4"><ParaAssistant key={storageScope + currentFolder.id} scope={{ folderId: currentFolder.id }}
              href={linkHref} onOpen={go} /></div>}
          {isWorkflowLibrary && !directory.isPlaceholderData ? (
            <ParaWorkflowLibrary product={productScope} identity={storageScope}
              onOpen={location.pathname === '/workspace' ? id => go(PARA_WORKFLOW_LIBRARY, 'workflow:' + id) : undefined} />
          ) : isWorkflowDetail ? (
            <ParaWorkflowDetail id={assetId} identity={storageScope} />
          ) : assetKey ? (
            directory.isPlaceholderData ? <Skeleton /> : activeItem ? <>
              <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-xs text-dx-muted">
                    {KIND_META[activeItem.kind].label}
                    {activeItem.storageKind === 'personal' && <span className="inline-flex items-center gap-1"><Lock size={13} aria-hidden="true" /> {" "}{uiCopy("Chỉ mình tôi")}</span>}
                    {activeItem.storageKind === 'shared' && <span>{uiCopy("Tệp được chia sẻ")}</span>}
                    {activeItem.immutable && <><Lock size={13} aria-hidden="true" /> {" "}{uiCopy("Đã niêm phong")}</>}
                  </p>
                  <h3 className="mt-1 break-words text-lg font-semibold text-dx-fg">{activeItem.title}</h3>
                </div>
                <div className="flex flex-wrap gap-1">
                  {activeItem.storageKind !== 'personal' &&
                    <Button type="button" variant="ghost" onClick={() => void copyLink(activeItem.paraNodeId, itemKey(activeItem))}><LinkIcon size={14} /> {" "}{uiCopy("Sao chép liên kết")}</Button>}
                  {activeItem.canShare && <Button type="button" variant="primary" onClick={() => chooseAction({ type: 'shareFile', item: activeItem })}>
                    <Share2 size={15} /> {" "}{uiCopy("Chia sẻ vào thư mục")}
                  </Button>}
                  {activeItem.canPin && <Button type="button" variant="ghost" disabled={!!pinPending} aria-pressed={!!activeItem.pinned}
                    onClick={() => void togglePin(activeItem)}><Pin size={15} className={activeItem.pinned ? 'fill-current' : undefined} />
                    {activeItem.pinned ? 'Bỏ ghim' : 'Ghim tệp'}
                  </Button>}
                  {activeItem.canUnlink && <Button type="button" variant="ghost" onClick={() => chooseAction({ type: 'unlinkThread', item: activeItem })}>{uiCopy("Gỡ tham chiếu")}</Button>}
                  {activeItem.canMove && <Button type="button" variant="ghost" onClick={() => chooseAction({ type: 'moveItem', item: activeItem })}><FolderInput size={15} /> {" "}{uiCopy("Di chuyển")}</Button>}
                </div>
              </header>
              {activeItem.kind === 'file' && !activeItem.storageKind && <FileSignaturePanel fileId={activeItem.id} />}
              <ParaItemPreview key={itemKey(activeItem)} item={activeItem} product={productScope} admin={mode === 'admin'} />
              {activeItem.storageKind !== 'personal' && (activeItem.kind === 'wiki' || activeItem.kind === 'rag' ||
                (activeItem.kind === 'file' && activeItem.downloadable && (activeItem.size ?? 0) <= 65_536 &&
                  (/^text\/(plain|markdown)(?:;|$)/i.test(activeItem.contentType ?? '') || /\.(txt|md)$/i.test(activeItem.title)))) &&
                <div className="mt-3"><ParaAssistant key={storageScope + assetKey} scope={{ kind: activeItem.kind, assetId: activeItem.id }}
                  href={linkHref} onOpen={go} /></div>}
              {activeItem.kind === 'dataset' && activeItem.paraNodeId !== SOS_PARA_FEEDS && onOpenDataset &&
                <Button type="button" className="mt-3" onClick={() => onOpenDataset(activeItem.id)}>{uiCopy("Mở bảng công việc")}</Button>}
              {activeItem.storageKind === 'personal' && <Button type="button" variant="ghost" className="mt-2" onClick={() => chooseAction({ type: 'deleteFile', item: activeItem })}>{uiCopy("Xóa tệp riêng")}</Button>}
              {activeItem.kind === 'file' && !activeItem.storageKind && activeItem.canMove && !activeItem.immutable && <details className="mt-4 border-t border-dx-line pt-3 text-sm">
                <summary className="cursor-pointer text-dx-muted">{uiCopy("Quản lý tệp")}</summary>
                <div className="mt-2 flex flex-wrap gap-2">
                  {(activeItem.contentType ?? '').startsWith('image/') &&
                    <Button type="button" onClick={async () => {
                      try {
                        await api.post('/v1/capabilities/ocr/jobs', { fileId: activeItem.id });
                        notify('Đã chuyển tệp đến hàng đợi OCR', 'ok');
                      } catch (error) {
                        notify(formatApiError(error, 'Không thể chuyển tệp đến OCR.'), 'bad');
                      }
                    }}>{uiCopy("Chuyển đến OCR")}</Button>}
                  <Button type="button" onClick={() => chooseAction({ type: 'archiveFile', item: activeItem })}>{uiCopy("Niêm phong tệp")}</Button>
                  <Button type="button" onClick={() => chooseAction({ type: 'deleteFile', item: activeItem })}>{uiCopy("Xóa tệp")}</Button>
                </div>
              </details>}
            </> : <EmptyState title={uiCopy("Tài liệu không còn khả dụng")}
              message={uiCopy("Liên kết có thể đã cũ hoặc bạn chưa có quyền mở tài liệu.")}
              action={<Button type="button" onClick={() => go(folderId)}>{uiCopy("Về thư mục")}</Button>} />
          ) : folderId && !currentFolder && !search && !directory.isPlaceholderData ? <EmptyState title={uiCopy("Không tìm thấy thư mục")}
            message={uiCopy("Thư mục có thể đã bị xóa hoặc bạn chưa có quyền xem.")}
            action={<Button type="button" onClick={() => go()}>{uiCopy("Về kho tài liệu")}</Button>} />
          : <>
            {!search && childFolders.length > 0 && <ul aria-label={uiCopy("Thư mục con")} className="mb-4 grid gap-2 sm:grid-cols-2">
              {childFolders.map(node => <li key={node.id} className="min-w-0">
                <a href={linkHref(node.id)} onClick={event => follow(event, node.id)}
                  className="flex h-full min-h-14 items-center gap-3 rounded-lg border border-dx-line p-3 hover:border-dx-accent">
                  <Folder size={20} className="shrink-0 text-dx-accent" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block break-words text-sm font-semibold text-dx-fg">{folderName(node)}</span>
                    {node.id === 'root:' + node.para && <span className="mt-1 block text-xs text-dx-muted">{roots[node.para].description}</span>}
                  </span>
                  {node.id !== PARA_WORKFLOW_LIBRARY && <span className="shrink-0 text-xs tabular-nums text-dx-muted">{node.count} {" "}{uiCopy("mục")}</span>}
                </a>
              </li>)}
            </ul>}
            <h3 className="mb-2 text-sm font-semibold text-dx-fg">{search ? `Kết quả cho “${search}”` : currentFolder ? 'Tài liệu trong thư mục' : 'Tài liệu gần đây'}</h3>
            {directory.isPlaceholderData ? <Skeleton /> : !items.length ? <EmptyState title={search || filterKind ? uiCopy("Không tìm thấy tài liệu phù hợp") : uiCopy("Chưa có tài liệu trong thư mục này")}
              message={search || filterKind ? uiCopy("Thử từ khóa hoặc loại tài liệu khác.") : undefined} /> :
              <ul aria-label={uiCopy("Tài liệu")} className="divide-y divide-dx-line rounded-lg border border-dx-line">
                {items.map(item => {
                  const meta = KIND_META[item.kind];
                  const Icon = meta?.icon ?? FileIcon;
                  return <li className="flex min-w-0 items-center gap-2 px-3" key={itemKey(item)}>
                    <a href={linkHref(folderId === PINS ? PINS : item.paraNodeId, itemKey(item))}
                      onClick={event => follow(event, folderId === PINS ? PINS : item.paraNodeId, itemKey(item))}
                      className="flex min-h-14 min-w-0 flex-1 items-center gap-3 py-2 text-left hover:underline">
                      <Icon size={18} aria-hidden="true" className="shrink-0 text-dx-accent" />
                      <span className="min-w-0 flex-1">
                        <span className="block break-words text-sm font-semibold text-dx-fg">{item.title}</span>
                        <span className="mt-0.5 block break-words text-xs text-dx-muted">
                          {meta?.label ?? uiCopy("Tài liệu")}
                          {item.storageKind === 'personal' ? ' · Chỉ mình tôi' : item.storageKind === 'shared' ? ' · Được chia sẻ' : ''}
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
                    {item.canPin && <button type="button" className="grid size-10 shrink-0 place-items-center rounded-md text-dx-muted hover:bg-dx-subtle disabled:opacity-60"
                      disabled={!!pinPending} aria-pressed={!!item.pinned}
                      aria-label={(item.pinned ? 'Bỏ ghim ' : 'Ghim ') + item.title} onClick={() => void togglePin(item)}>
                      <Pin size={17} className={item.pinned ? 'fill-current text-dx-accent' : undefined} /></button>}
                    {item.canMove && <button type="button" className="grid size-10 shrink-0 place-items-center rounded-md text-dx-muted hover:bg-dx-subtle"
                      aria-label={'Di chuyển ' + item.title} onClick={() => chooseAction({ type: 'moveItem', item })}><FolderInput size={17} /></button>}
                  </li>;
                })}
              </ul>}
            {total > PAGE_SIZE && <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-dx-muted">
              <span>{offset + 1}–{Math.min(offset + PAGE_SIZE, total)} / {total} {" "}{uiCopy("mục")}</span>
              <div className="flex gap-2">
                <Button type="button" disabled={offset === 0} onClick={() => setOffset(previous => Math.max(0, previous - PAGE_SIZE))}>{uiCopy("Trang trước")}</Button>
                <Button type="button" disabled={offset + PAGE_SIZE >= total} onClick={() => setOffset(previous => previous + PAGE_SIZE)}>{uiCopy("Trang sau")}</Button>
              </div>
            </div>}
          </>}
        </div>
      </div>
    </div>}
    {mode === 'admin' && directory.isSuccess && <Button type="button" variant="ghost" onClick={() => void exportManifest()}><Download size={15} /> {" "}{uiCopy("Tải danh mục JSON")}</Button>}
    <Modal open={Boolean(action)} title={action ? actionLabels[action.type] : ''} onClose={() => setAction(undefined)} dismissible={!busy}>
      {action && <form className="space-y-4" onSubmit={event => { event.preventDefault(); void applyAction(); }}>
        {picking && <div className="space-y-2">
          <p className="text-sm font-medium text-dx-fg">{uiCopy("Thư mục đích")}</p>
          <ParaFolderPicker nodes={commonNodes} selectedId={destination} onSelect={node => setDestination(node.id)} canSelect={validDestination} />
          {activeDestination && <p className="break-words text-sm text-dx-muted">{paraFolderPath(nodes, activeDestination.id).map(folderName).join(' / ')}</p>}
        </div>}
        {action.type === 'linkThread' && <Field label={uiCopy("Liên kết thảo luận")} required>
          <input className={inputClassName} value={name} onChange={event => setName(event.target.value)} maxLength={2048} required />
        </Field>}
        {action.type === 'unlinkThread' && <p className="text-sm text-dx-muted">{uiCopy("Gỡ tham chiếu đến “")}{action.item.title}{uiCopy("” khỏi thư mục này?")}</p>}
        {naming && <Field label={action.type === 'archiveFile' ? uiCopy("Lý do niêm phong") : uiCopy("Tên thư mục")} required>
          <input className={inputClassName} value={name} onChange={event => setName(event.target.value)} maxLength={action.type === 'archiveFile' ? 400 : 160} required />
        </Field>}
        {action.type === 'new' && <Field label={uiCopy("Mô tả")}>
          <input className={inputClassName} value={description} onChange={event => setDescription(event.target.value)} maxLength={400} />
        </Field>}
        {uploading && <Field label={uiCopy("Tệp cần tải lên")} required>
          <input type="file" className={inputClassName} onChange={event => setUpload(event.target.files?.[0])} required />
        </Field>}
        {action.type === 'archiveFile' && <p className="text-sm text-dx-muted">{uiCopy("Tệp đã niêm phong sẽ chuyển vào Lưu trữ và chỉ có thể đọc hoặc tải xuống.")}</p>}
        {deleting && <p className="break-words text-sm text-dx-muted">{uiCopy("Bạn muốn xóa “")}{'folder' in action ? folderName(action.folder) : 'item' in action ? action.item.title : ''}”?
          {action.type === 'deleteFile' && action.item.storageKind === 'personal' && ' Các liên kết đã chia sẻ của tệp cũng sẽ mất quyền truy cập.'}
        </p>}
        {action.type === 'shareFile' && <section aria-label={uiCopy("Chia sẻ hiện có")} className="space-y-2 border-t border-dx-line pt-3">
          <p className="text-sm text-dx-muted">{uiCopy("Người có quyền mở thư mục đích sẽ xem được tệp. Tệp gốc vẫn ở Tệp của tôi.")}</p>
          <h3 className="text-sm font-semibold">{uiCopy("Đã chia sẻ vào")}</h3>
          {shares.isPending && <Skeleton />}
          {shares.isError && <div className="space-y-1 text-sm">
            <p role="alert">{formatApiError(shares.error, 'Không đọc được danh sách chia sẻ.')}</p>
            <Button type="button" variant="ghost" onClick={() => void shares.refetch()}>{uiCopy("Thử lại")}</Button>
          </div>}
          {shares.data && shares.data.items.length === 0 && <p className="text-sm text-dx-muted">{uiCopy("Chưa chia sẻ tệp này.")}</p>}
          {shares.data && shares.data.items.length > 0 && <ul className="divide-y divide-dx-line">
            {shares.data.items.map(share => {
              const sameProduct = (share.product ?? 'dx') === productScope;
              const trail = sameProduct ? paraFolderPath(nodes, share.nodeId).map(folderName).join(' / ') : undefined;
              return <li key={share.id} className="space-y-2 py-2">
                <p className="break-words text-sm font-medium">{share.product ? (share.product === 'city' ? 'SynapseCity · ' : 'SynapseCity SOS · ') : ''}{trail || 'Thư mục đã chia sẻ'}</p>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="ghost" disabled={busy} onClick={() => void copyLink(share.nodeId, 'file:' + share.id, share.product ?? 'dx')}><LinkIcon size={14} /> {" "}{uiCopy("Sao chép liên kết chia sẻ")}</Button>
                  {revokePending === share.id ? <>
                    <Button type="button" variant="danger" disabled={busy} onClick={() => void revokeShare(share.id)}>{uiCopy("Xác nhận thu hồi")}</Button>
                    <Button type="button" variant="ghost" disabled={busy} onClick={() => setRevokePending(undefined)}>{uiCopy("Giữ chia sẻ")}</Button>
                  </> : <Button type="button" variant="ghost" disabled={busy} onClick={() => setRevokePending(share.id)}>{uiCopy("Thu hồi chia sẻ")}</Button>}
                </div>
              </li>;
            })}
          </ul>}
        </section>}
        {actionError && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{actionError}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" disabled={busy} onClick={() => setAction(undefined)}>{action.type === 'shareFile' ? uiCopy("Đóng") : uiCopy("Hủy")}</Button>
          <Button type="submit" variant={deleting ? 'danger' : 'primary'}
            disabled={busy || (picking && (!activeDestination || !validDestination(activeDestination))) || ((naming || action.type === 'linkThread') && !name.trim()) || (uploading && !upload) || (action.type === 'shareFile' && shares.isPending)}>
            {busy ? 'Đang lưu…' : actionLabels[action.type]}
          </Button>
        </div>
      </form>}
    </Modal>
  </section>;
}
