// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** Workspace lane: PARA folders, pages, new page creation and RAG knowledge sync. */
import { useMemo, useState, type FormEvent } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, Database, Edit3, Eye, FileText, FolderOpen, Plus, Trash2 } from 'lucide-react';
import { api } from '../../../lib/api';
import { formatApiError } from '../../../lib/httpClient';
import { useAdminT } from '../../../lib/i18n-context';
import { Button, Card, Chip, EmptyState, Field, Pill, Skeleton, inputClassName, selectClassName } from '../../../components/ui';
import { Modal } from '../../../components/Modal';
import { MarkdownView } from '../../../components/workspaces/CollectionViews';
import { useToastStore } from '../../../stores/toastStore';
import type { ParaBucket, ParaTreeNode } from './DriveModule';

interface WorkspaceItem {
  id: string;
  name: string;
  para?: string;
  visibility?: string;
  owner?: string;
}
interface AttachmentItem {
  fileId?: string;
  fileName?: string;
  title?: string;
  name?: string;
}

interface PageItem {
  id: string;
  title: string;
  folder?: string;
  paraNodeId?: string;
  projectId?: string;
  markdown?: string;
  tags?: string[];
  updatedAt?: string;
  versions?: unknown[];
  attachments?: AttachmentItem[];
}

export function WorkspaceModule({
  product: _product,
  embedded = false,
}: {
  product?: string;
  embedded?: boolean;
} = {}) {
  const queryClient = useQueryClient();
  const push = useToastStore((state) => state.push);
  const t = useAdminT();
  const [selectedPage, setSelectedPage] = useState<{ page: PageItem; workspaceName: string } | null>(null);
  const [editingPage, setEditingPage] = useState(false);
  const [editPageTitle, setEditPageTitle] = useState('');
  const [editPageFolder, setEditPageFolder] = useState<ParaBucket>('resources');
  const [editPageNodeId, setEditPageNodeId] = useState('');
  const [editPageMarkdown, setEditPageMarkdown] = useState('');
  const [pageMutateBusy, setPageMutateBusy] = useState(false);
  const [ragBusy, setRagBusy] = useState(false);

  const [paraFilter, setParaFilter] = useState<ParaBucket | 'all'>('all');
  const [search, setSearch] = useState('');

  const [createWsOpen, setCreateWsOpen] = useState(false);
  const [wsName, setWsName] = useState('');
  const [wsPara, setWsPara] = useState<ParaBucket>('projects');
  const [wsVisibility, setWsVisibility] = useState<'team' | 'private'>('team');
  const [createWsBusy, setCreateWsBusy] = useState(false);

  const [editWs, setEditWs] = useState<WorkspaceItem | null>(null);
  const [editWsName, setEditWsName] = useState('');
  const [editWsPara, setEditWsPara] = useState<ParaBucket>('projects');
  const [editWsVisibility, setEditWsVisibility] = useState<'team' | 'private'>('team');
  const [wsMutateBusy, setWsMutateBusy] = useState(false);

  const [createForWs, setCreateForWs] = useState<WorkspaceItem | null>(null);
  const [pageTitle, setPageTitle] = useState('');
  const [pageFolder, setPageFolder] = useState<ParaBucket>('resources');
  const [pageNodeId, setPageNodeId] = useState('');
  const [pageMarkdown, setPageMarkdown] = useState('');
  const [createBusy, setCreateBusy] = useState(false);

  const paraHub = useQuery({
    queryKey: ['para-hub'],
    queryFn: () => api.get<{ nodes?: ParaTreeNode[] }>('/v1/capabilities/para/hub'),
    retry: false,
  });

  const treeNodes = paraHub.data?.nodes ?? [];
  const nodesByBucket = useMemo(() => {
    const map: Record<ParaBucket, ParaTreeNode[]> = {
      projects: [],
      areas: [],
      resources: [],
      archive: [],
    };
    for (const node of treeNodes) {
      map[node.para].push(node);
    }
    return map;
  }, [treeNodes]);
  const nodeNameMap = useMemo(() => new Map(treeNodes.map((n) => [n.id, n.name])), [treeNodes]);

  const workspaces = useQuery({
    queryKey: ['workspaces'],
    queryFn: () => api.get<{ items?: WorkspaceItem[] }>('/v1/capabilities/workspaces'),
    retry: false,
  });
  const allWorkspaces = workspaces.data?.items ?? [];

  const pages = useQuery({
    queryKey: ['workspaces', 'pages', allWorkspaces.map((item) => item.id).join(',')],
    enabled: allWorkspaces.length > 0,
    queryFn: () =>
      Promise.all(
        allWorkspaces.map((item) =>
          api.get<{ items?: PageItem[] }>(`/v1/capabilities/workspaces/${encodeURIComponent(item.id)}/pages`),
        ),
      ),
    retry: false,
  });
  const pageSets = pages.data ?? [];

  const visibleEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allWorkspaces
      .map((ws, index) => {
        const wsPages = pageSets[index]?.items ?? [];
        const matchedPages = wsPages.filter((page) => {
          const pFolder = (['projects', 'areas', 'resources', 'archive'].includes(page.folder || '')
            ? page.folder
            : ws.para || 'resources') as ParaBucket;
          if (paraFilter !== 'all' && pFolder !== paraFilter) return false;
          if (!q) return true;
          return `${page.title} ${page.markdown || ''} ${(page.tags || []).join(' ')}`
            .toLowerCase()
            .includes(q);
        });
        const wsMatchesBucket = paraFilter === 'all' || ws.para === paraFilter;
        const wsMatchesQuery = !q || ws.name.toLowerCase().includes(q);
        const include = (wsMatchesBucket && wsMatchesQuery && (wsPages.length === 0 || !q)) || matchedPages.length > 0;
        return { ws, wsPages: q || paraFilter !== 'all' ? matchedPages : wsPages, include };
      })
      .filter((entry) => entry.include);
  }, [allWorkspaces, pageSets, paraFilter, search]);

  const indexWikiToRag = async (page: PageItem) => {
    if (!page.markdown?.trim() || ragBusy) return;
    setRagBusy(true);
    try {
      const paraBucket: ParaBucket = ['projects', 'areas', 'resources', 'archive'].includes(page.folder || '')
        ? (page.folder as ParaBucket)
        : 'resources';
      const res = await api.post<{ chunks?: number }>('/v1/capabilities/rag/documents', {
        title: `[Wiki SOP] ${page.title}`.slice(0, 230),
        sourceType: 'wiki',
        sourceId: page.id,
        para: paraBucket,
        ...(page.paraNodeId ? { paraNodeId: page.paraNodeId } : {}),
        text: page.markdown,
      });
      void queryClient.invalidateQueries({ queryKey: ['rag-documents'] });
      void queryClient.invalidateQueries({ queryKey: ['para-hub'] });
      push(`Đã đồng bộ trang Wiki vào Kho tri thức AI RAG (${res.chunks ?? 1} đoạn).`);
    } catch (failure) {
      push(formatApiError(failure, t('Không thể nạp trang Wiki vào RAG.', 'The wiki page could not be indexed.')), 'bad');
    } finally {
      setRagBusy(false);
    }
  };

  const handleCreateWorkspace = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!wsName.trim() || createWsBusy) return;
    setCreateWsBusy(true);
    try {
      await api.post('/v1/capabilities/workspaces', {
        name: wsName.trim(),
        para: wsPara,
        visibility: wsVisibility,
      });
      void queryClient.invalidateQueries({ queryKey: ['workspaces'] });
      void queryClient.invalidateQueries({ queryKey: ['para-hub'] });
      push(`Đã tạo không gian "${wsName.trim()}" (${wsPara}).`);
      setWsName('');
      setCreateWsOpen(false);
    } catch (failure) {
      push(formatApiError(failure, t('Không thể tạo workspace.', 'Workspace creation failed.')), 'bad');
    } finally {
      setCreateWsBusy(false);
    }
  };

  const handleUpdateWorkspace = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editWs || !editWsName.trim() || wsMutateBusy) return;
    setWsMutateBusy(true);
    try {
      await api.patch(`/v1/capabilities/workspaces/${encodeURIComponent(editWs.id)}`, {
        name: editWsName.trim(),
        para: editWsPara,
        visibility: editWsVisibility,
      });
      void queryClient.invalidateQueries({ queryKey: ['workspaces'] });
      void queryClient.invalidateQueries({ queryKey: ['para-hub'] });
      setEditWs(null);
      push('Đã cập nhật không gian Wiki.');
    } catch (failure) {
      push(formatApiError(failure, 'Không thể cập nhật workspace.'), 'bad');
    } finally {
      setWsMutateBusy(false);
    }
  };

  const handleDeleteWorkspace = async (ws: WorkspaceItem) => {
    if (wsMutateBusy) return;
    setWsMutateBusy(true);
    try {
      await api.del(`/v1/capabilities/workspaces/${encodeURIComponent(ws.id)}`);
      void queryClient.invalidateQueries({ queryKey: ['workspaces'] });
      void queryClient.invalidateQueries({ queryKey: ['para-hub'] });
      if (editWs?.id === ws.id) setEditWs(null);
      push(`Đã xóa không gian "${ws.name}".`);
    } catch (failure) {
      push(formatApiError(failure, 'Không thể xóa workspace.'), 'bad');
    } finally {
      setWsMutateBusy(false);
    }
  };

  const handleUpdatePage = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedPage || !editPageTitle.trim() || pageMutateBusy) return;
    setPageMutateBusy(true);
    try {
      const res = await api.put<{ page: PageItem }>(
        `/v1/capabilities/pages/${encodeURIComponent(selectedPage.page.id)}`,
        {
          title: editPageTitle.trim(),
          folder: editPageFolder,
          paraNodeId: editPageNodeId || '',
          markdown: editPageMarkdown,
        },
      );
      void queryClient.invalidateQueries({ queryKey: ['workspaces', 'pages'] });
      void queryClient.invalidateQueries({ queryKey: ['para-hub'] });
      setSelectedPage({
        page: res.page ?? {
          ...selectedPage.page,
          title: editPageTitle.trim(),
          folder: editPageFolder,
          paraNodeId: editPageNodeId || undefined,
          markdown: editPageMarkdown,
        },
        workspaceName: selectedPage.workspaceName,
      });
      setEditingPage(false);
      push('Đã cập nhật trang Wiki.');
    } catch (failure) {
      push(formatApiError(failure, 'Không thể cập nhật trang Wiki.'), 'bad');
    } finally {
      setPageMutateBusy(false);
    }
  };

  const handleDeletePage = async (pageId: string) => {
    if (pageMutateBusy) return;
    setPageMutateBusy(true);
    try {
      await api.del(`/v1/capabilities/pages/${encodeURIComponent(pageId)}`);
      void queryClient.invalidateQueries({ queryKey: ['workspaces', 'pages'] });
      void queryClient.invalidateQueries({ queryKey: ['para-hub'] });
      setSelectedPage(null);
      setEditingPage(false);
      push('Đã xóa trang Wiki.');
    } catch (failure) {
      push(formatApiError(failure, 'Không thể xóa trang Wiki.'), 'bad');
    } finally {
      setPageMutateBusy(false);
    }
  };

  const handleCreatePage = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!createForWs || !pageTitle.trim() || createBusy) return;
    setCreateBusy(true);
    try {
      await api.post(`/v1/capabilities/workspaces/${encodeURIComponent(createForWs.id)}/pages`, {
        title: pageTitle.trim(),
        folder: pageFolder,
        ...(pageNodeId ? { paraNodeId: pageNodeId } : {}),
        tags: ['sop', pageFolder],
        markdown: pageMarkdown,
      });
      void queryClient.invalidateQueries({ queryKey: ['workspaces', 'pages'] });
      void queryClient.invalidateQueries({ queryKey: ['para-hub'] });
      push(t(`Đã tạo trang Wiki "${pageTitle.trim()}".`, `Created wiki page "${pageTitle.trim()}".`));
      setCreateForWs(null);
      setPageTitle('');
      setPageNodeId('');
      setPageMarkdown('');
    } catch (failure) {
      push(formatApiError(failure, t('Không thể tạo trang Wiki.', 'The wiki page could not be created.')), 'bad');
    } finally {
      setCreateBusy(false);
    }
  };

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-dx-muted">CAPABILITY MODULE</p>
          <h2 className="text-lg font-semibold tracking-tight text-dx-fg">Workspace and wiki</h2>
          <p className="text-sm text-dx-muted">
            {t(
              'Thư mục PARA, tài liệu SOP có lịch sử phiên bản và đồng bộ trực tiếp sang Kho tri thức Trợ lý AI (RAG).',
              'PARA folders, versioned SOP pages, and direct sync to the Grounded Assistant knowledge base.',
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!embedded ? (
            <Link
              to="/admin/modules"
              search={{ module: undefined } as never}
              hash="drive"
              className="rounded-lg border border-dx-line bg-dx-surface px-3 py-1.5 text-xs font-semibold text-dx-fg hover:bg-dx-subtle"
            >
              P.A.R.A Drive ↗
            </Link>
          ) : null}
          <Button variant="primary" onClick={() => setCreateWsOpen(true)}>
            <Plus size={14} aria-hidden="true" /> Tạo Workspace P.A.R.A
          </Button>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-wrap items-center gap-2">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Tìm theo tên Workspace, tiêu đề Wiki, nội dung hoặc thẻ…"
          className={`${inputClassName} min-w-[220px] flex-1`}
        />
        <div className="flex flex-wrap items-center gap-1">
          {(
            [
              { id: 'all', label: 'Tất cả' },
              { id: 'projects', label: '[P] Projects' },
              { id: 'areas', label: '[A] Areas' },
              { id: 'resources', label: '[R] Resources' },
              { id: 'archive', label: '[A] Archive' },
            ] as const
          ).map((chip) => (
            <button
              key={chip.id}
              type="button"
              onClick={() => setParaFilter(chip.id)}
              className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                paraFilter === chip.id
                  ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-200'
                  : 'border-dx-line bg-dx-surface text-dx-muted hover:text-dx-fg'
              }`}
            >
              {chip.label}
            </button>
          ))}
        </div>
      </div>

      {workspaces.isLoading ? (
        <div className="grid gap-3 md:grid-cols-2">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-28 w-full rounded-2xl" />
          ))}
        </div>
      ) : workspaces.isError ? (
        <EmptyState
          title="Workspaces could not be loaded"
          message={formatApiError(workspaces.error, 'Check your connection and retry.')}
          action={
            <Button type="button" variant="primary" onClick={() => void workspaces.refetch()}>
              Retry
            </Button>
          }
        />
      ) : visibleEntries.length === 0 ? (
        <EmptyState
          icon={<FolderOpen size={26} aria-hidden="true" />}
          title="No workspace yet"
          message={t('Chưa có không gian làm việc nào phù hợp bộ lọc.', 'Create a workspace to organize PARA folders and wiki pages.')}
        />
      ) : (
        <div className="space-y-4">
          {pages.isError ? (
            <p role="alert" className="text-sm font-medium text-red-700 dark:text-red-300">
              Workspace pages could not be loaded: {(pages.error as Error)?.message}{' '}
              <button type="button" className="font-semibold underline" onClick={() => void pages.refetch()}>
                Retry
              </button>
            </p>
          ) : null}
          <div className="grid gap-4 lg:grid-cols-2">
            {visibleEntries.map(({ ws, wsPages }) => {
              return (
                <Card key={ws.id} className="p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-300">
                        <BookOpen size={18} aria-hidden="true" />
                      </div>
                      <div>
                        <p className="font-semibold text-dx-fg">{ws.name}</p>
                        <p className="text-xs text-dx-muted">
                          {ws.para || 'para'} · {ws.visibility || 'private'} · {wsPages.length} page
                          {wsPages.length === 1 ? '' : 's'}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {ws.owner ? <Chip>{ws.owner}</Chip> : null}
                      <button
                        type="button"
                        title="Sửa Workspace"
                        onClick={() => {
                          setEditWs(ws);
                          setEditWsName(ws.name);
                          setEditWsPara(
                            (['projects', 'areas', 'resources', 'archive'].includes(ws.para || '')
                              ? ws.para
                              : 'projects') as ParaBucket,
                          );
                          setEditWsVisibility(ws.visibility === 'private' ? 'private' : 'team');
                        }}
                        className="rounded-lg p-1.5 text-dx-muted hover:bg-dx-subtle hover:text-dx-fg"
                      >
                        <Edit3 size={13} />
                      </button>
                      <button
                        type="button"
                        title="Xóa Workspace"
                        disabled={wsMutateBusy}
                        onClick={() => void handleDeleteWorkspace(ws)}
                        className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                      >
                        <Trash2 size={13} />
                      </button>
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={() => {
                          setCreateForWs(ws);
                          setPageFolder(
                            (['projects', 'areas', 'resources', 'archive'].includes(ws.para || '')
                              ? ws.para
                              : 'resources') as ParaBucket,
                          );
                          setPageNodeId('');
                        }}
                      >
                        <Plus size={13} aria-hidden="true" /> {t('Tạo trang', 'New page')}
                      </Button>
                    </div>
                  </div>
                  {wsPages.length > 0 ? (
                    <ul className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-100 dark:divide-dx-line dark:border-dx-line">
                      {wsPages.map((page) => (
                        <li
                          key={page.id}
                          className="flex items-center justify-between gap-3 px-3 py-2 text-sm hover:bg-slate-50 dark:hover:bg-dx-subtle"
                        >
                          <button
                            type="button"
                            onClick={() => setSelectedPage({ page, workspaceName: ws.name })}
                            className="flex min-w-0 flex-1 items-center gap-2 text-left text-slate-700 hover:text-teal-700 dark:text-dx-fg"
                          >
                            <FileText size={14} className="shrink-0 text-teal-600" />
                            <span className="min-w-0">
                              <span className="block truncate font-medium">{page.title}</span>
                              <span className="block truncate text-[11px] text-slate-400">
                                {page.folder || 'root'}
                                {page.paraNodeId ? ` · ${nodeNameMap.get(page.paraNodeId) || page.paraNodeId}` : ''} · v{page.versions?.length || 0} history
                              </span>
                            </span>
                          </button>
                          <div className="flex shrink-0 items-center gap-2">
                            <Pill tone={page.attachments?.length ? 'ok' : 'neutral'}>
                              {page.attachments?.length || 0} files
                            </Pill>
                            <button
                              type="button"
                              onClick={() => setSelectedPage({ page, workspaceName: ws.name })}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-dx-line dark:bg-dx-surface dark:text-dx-fg"
                            >
                              <Eye size={12} /> Xem
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </Card>
              );
            })}
          </div>
        </div>
      )}

      <Modal
        open={Boolean(selectedPage)}
        onClose={() => { setSelectedPage(null); setEditingPage(false); }}
        title={selectedPage?.page.title || 'Wiki page'}
        eyebrow={selectedPage?.workspaceName || 'WIKI'}
        wide
      >
        {selectedPage ? (
          editingPage ? (
            <form onSubmit={handleUpdatePage} className="grid gap-3">
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Tiêu đề trang" required>
                  <input className={inputClassName} value={editPageTitle} onChange={(e) => setEditPageTitle(e.target.value)} required />
                </Field>
                <Field label="Thư mục P.A.R.A">
                  <select
                    className={selectClassName}
                    value={editPageFolder}
                    onChange={(e) => {
                      setEditPageFolder(e.target.value as ParaBucket);
                      setEditPageNodeId('');
                    }}
                  >
                    <option value="projects">projects</option>
                    <option value="areas">areas</option>
                    <option value="resources">resources</option>
                    <option value="archive">archive</option>
                  </select>
                </Field>
                <Field label="Nhánh con P.A.R.A">
                  <select className={selectClassName} value={editPageNodeId} onChange={(e) => setEditPageNodeId(e.target.value)}>
                    <option value="">Mặc định theo [{editPageFolder.toUpperCase()}]</option>
                    {(nodesByBucket[editPageFolder] || []).map((n) => (
                      <option key={n.id} value={n.id}>
                        {n.name}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              <Field label="Nội dung Markdown">
                <textarea rows={8} className={`${inputClassName} font-mono text-xs`} value={editPageMarkdown} onChange={(e) => setEditPageMarkdown(e.target.value)} />
              </Field>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="ghost" disabled={pageMutateBusy} onClick={() => setEditingPage(false)}>Hủy</Button>
                <Button type="submit" variant="primary" disabled={pageMutateBusy || !editPageTitle.trim()}>Lưu thay đổi</Button>
              </div>
            </form>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Pill tone="ok">{selectedPage.page.folder || 'root'}</Pill>
                  {selectedPage.page.paraNodeId ? (
                    <Chip>{nodeNameMap.get(selectedPage.page.paraNodeId) || selectedPage.page.paraNodeId}</Chip>
                  ) : null}
                  {(selectedPage.page.tags || []).map((tag) => (
                    <span
                      key={tag}
                      className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700"
                    >
                      #{tag}
                    </span>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setEditPageTitle(selectedPage.page.title);
                      setEditPageFolder(
                        (['projects', 'areas', 'resources', 'archive'].includes(selectedPage.page.folder || '')
                          ? selectedPage.page.folder
                          : 'resources') as ParaBucket,
                      );
                      setEditPageNodeId(selectedPage.page.paraNodeId || '');
                      setEditPageMarkdown(selectedPage.page.markdown || '');
                      setEditingPage(true);
                    }}
                  >
                    <Edit3 size={13} /> Sửa
                  </Button>
                  <Button
                    variant="ghost"
                    disabled={pageMutateBusy}
                    onClick={() => void handleDeletePage(selectedPage.page.id)}
                  >
                    <Trash2 size={13} /> Xóa
                  </Button>
                  <Button
                    variant="primary"
                    disabled={ragBusy || !selectedPage.page.markdown?.trim()}
                    onClick={() => void indexWikiToRag(selectedPage.page)}
                  >
                    <Database size={14} /> {ragBusy ? 'Đang nạp…' : 'Nạp vào RAG'}
                  </Button>
                </div>
              </div>
              <MarkdownView text={selectedPage.page.markdown || ''} />
              {(selectedPage.page.attachments ?? []).length > 0 ? (
                <div className="rounded-xl border border-dx-line bg-dx-subtle/40 p-3 text-xs">
                  <p className="font-semibold text-dx-fg">Tệp đính kèm ({selectedPage.page.attachments?.length}):</p>
                  <ul className="mt-1 space-y-1 text-dx-muted">
                    {(selectedPage.page.attachments ?? []).map((att, i) => (
                      <li key={att.fileId || i} className="font-mono">
                        • {att.title || att.fileName || att.name || att.fileId || `file-${i + 1}`}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          )
        ) : null}
      </Modal>

      <Modal open={createWsOpen} onClose={() => setCreateWsOpen(false)} dismissible={!createWsBusy} title="Tạo không gian làm việc P.A.R.A" eyebrow="NEW WORKSPACE">
        <form onSubmit={handleCreateWorkspace} className="grid gap-3">
          <Field label="Tên Workspace" required>
            <input className={inputClassName} value={wsName} onChange={(e) => setWsName(e.target.value)} placeholder="vd: Dự án Số hóa Hạ tầng Q4" required autoFocus />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Phân loại P.A.R.A">
              <select className={selectClassName} value={wsPara} onChange={(e) => setWsPara(e.target.value as ParaBucket)}>
                <option value="projects">Projects (Dự án có thời hạn)</option>
                <option value="areas">Areas (Vùng trách nhiệm liên tục)</option>
                <option value="resources">Resources (Tài nguyên / SOP)</option>
                <option value="archive">Archive (Lưu trữ tĩnh)</option>
              </select>
            </Field>
            <Field label="Phạm vi truy cập">
              <select className={selectClassName} value={wsVisibility} onChange={(e) => setWsVisibility(e.target.value as 'team' | 'private')}>
                <option value="team">Team (Theo nhóm tổ chức)</option>
                <option value="private">Private (Cá nhân)</option>
              </select>
            </Field>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" disabled={createWsBusy} onClick={() => setCreateWsOpen(false)}>Hủy</Button>
            <Button type="submit" variant="primary" disabled={createWsBusy || !wsName.trim()}>Tạo Workspace</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(editWs)} onClose={() => setEditWs(null)} dismissible={!wsMutateBusy} title="Cập nhật không gian Wiki" eyebrow="EDIT WORKSPACE">
        <form onSubmit={handleUpdateWorkspace} className="grid gap-3">
          <Field label="Tên Workspace" required>
            <input className={inputClassName} value={editWsName} onChange={(e) => setEditWsName(e.target.value)} required autoFocus />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Phân loại P.A.R.A">
              <select className={selectClassName} value={editWsPara} onChange={(e) => setEditWsPara(e.target.value as ParaBucket)}>
                <option value="projects">Projects</option>
                <option value="areas">Areas</option>
                <option value="resources">Resources</option>
                <option value="archive">Archive</option>
              </select>
            </Field>
            <Field label="Phạm vi truy cập">
              <select className={selectClassName} value={editWsVisibility} onChange={(e) => setEditWsVisibility(e.target.value as 'team' | 'private')}>
                <option value="team">Team</option>
                <option value="private">Private</option>
              </select>
            </Field>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" disabled={wsMutateBusy} onClick={() => setEditWs(null)}>Hủy</Button>
            <Button type="submit" variant="primary" disabled={wsMutateBusy || !editWsName.trim()}>Lưu Workspace</Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(createForWs)}
        onClose={() => setCreateForWs(null)}
        title={createForWs ? `Tạo trang Wiki · ${createForWs.name}` : 'Tạo trang Wiki'}
        eyebrow="WIKI PAGE"
        wide
      >
        <form onSubmit={handleCreatePage} className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Tiêu đề trang" required>
              <input
                className={inputClassName}
                value={pageTitle}
                onChange={(e) => setPageTitle(e.target.value)}
                placeholder="vd: SOP Ứng phó ngập úng đô thị"
                required
                autoFocus
              />
            </Field>
            <Field label="Thư mục PARA">
              <select
                className={selectClassName}
                value={pageFolder}
                onChange={(e) => {
                  setPageFolder(e.target.value as ParaBucket);
                  setPageNodeId('');
                }}
              >
                <option value="projects">projects</option>
                <option value="areas">areas</option>
                <option value="resources">resources</option>
                <option value="archive">archive</option>
              </select>
            </Field>
            <Field label="Nhánh con P.A.R.A">
              <select className={selectClassName} value={pageNodeId} onChange={(e) => setPageNodeId(e.target.value)}>
                <option value="">Mặc định theo [{pageFolder.toUpperCase()}]</option>
                {(nodesByBucket[pageFolder] || []).map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="Nội dung Markdown (hỗ trợ cả ```workflow sơ đồ quy trình)">
            <textarea
              rows={6}
              className={`${inputClassName} font-mono text-xs`}
              value={pageMarkdown}
              onChange={(e) => setPageMarkdown(e.target.value)}
              placeholder="# Tiêu đề SOP..."
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" disabled={createBusy} onClick={() => setCreateForWs(null)}>
              {t('Hủy', 'Cancel')}
            </Button>
            <Button variant="primary" type="submit" disabled={createBusy || !pageTitle.trim()}>
              {createBusy ? t('Đang lưu…', 'Saving…') : t('Tạo trang Wiki', 'Create wiki page')}
            </Button>
          </div>
        </form>
      </Modal>
    </section>
  );
}
