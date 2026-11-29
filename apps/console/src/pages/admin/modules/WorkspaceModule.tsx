// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** Workspace lane: PARA folders, pages and backlinks. */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BookOpen, Eye, FileText, FolderOpen } from 'lucide-react';
import { api } from '../../../lib/api';
import { Card, Chip, EmptyState, Pill } from '../../../components/ui';
import { Modal } from '../../../components/Modal';
import { MarkdownView } from '../../../components/workspaces/CollectionViews';

interface WorkspaceItem {
  id: string;
  name: string;
  para?: string;
  visibility?: string;
  owner?: string;
}
interface PageItem {
  id: string;
  title: string;
  folder?: string;
  markdown?: string;
  tags?: string[];
  updatedAt?: string;
  versions?: unknown[];
  attachments?: unknown[];
}

export function WorkspaceModule() {
  const [selectedPage, setSelectedPage] = useState<{ page: PageItem; workspaceName: string } | null>(null);
  const workspaces = useQuery({
    queryKey: ['workspaces'],
    queryFn: () => api.get<{ items?: WorkspaceItem[] }>('/v1/capabilities/workspaces'),
    retry: false,
  });
  const items = (workspaces.data?.items ?? []).slice(0, 8);

  const pages = useQuery({
    queryKey: ['workspaces', 'pages', items.map((item) => item.id).join(',')],
    enabled: items.length > 0,
    queryFn: () =>
      Promise.all(
        items.map((item) =>
          api.get<{ items?: PageItem[] }>(`/v1/capabilities/workspaces/${encodeURIComponent(item.id)}/pages`),
        ),
      ),
    retry: false,
  });
  const pageSets = pages.data ?? [];

  return (
    <section className="space-y-4">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">CAPABILITY MODULE</p>
        <h2 className="text-lg font-semibold tracking-tight text-slate-900">Workspace and wiki</h2>
        <p className="text-sm text-slate-500">PARA folders, versioned pages, backlinks and attachments.</p>
      </div>

      {workspaces.isLoading ? (
        <div className="grid gap-3 md:grid-cols-2">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="h-28 animate-pulse rounded-2xl bg-slate-100" />
          ))}
        </div>
      ) : workspaces.isError ? (
        <EmptyState
          title="Workspaces could not be loaded"
          message={(workspaces.error as Error)?.message}
        />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<FolderOpen size={26} />}
          title="No workspace yet"
          message="Create one through POST /v1/capabilities/workspaces."
        />
      ) : (
        <div className="space-y-4">
          {pages.isError ? (
            <p role="alert" className="text-sm font-medium text-red-700">
              Workspace pages could not be loaded: {(pages.error as Error)?.message}{' '}
              <button type="button" className="font-semibold underline" onClick={() => void pages.refetch()}>Retry</button>
            </p>
          ) : null}
          <div className="grid gap-4 lg:grid-cols-2">
            {items.map((ws, index) => {
              const wsPages = (pageSets[index]?.items ?? []).slice(0, 6);
              return (
                <Card key={ws.id} className="p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
                        <BookOpen size={18} />
                      </div>
                      <div>
                        <p className="font-semibold text-slate-900">{ws.name}</p>
                        <p className="text-xs text-slate-500">{ws.para || 'para'} · {ws.visibility || 'private'} · {wsPages.length} page{wsPages.length === 1 ? '' : 's'}</p>
                      </div>
                    </div>
                    {ws.owner ? <Chip>{ws.owner}</Chip> : null}
                  </div>
                  {wsPages.length > 0 ? (
                    <ul className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-100">
                      {wsPages.map((page) => (
                        <li key={page.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm hover:bg-slate-50">
                          <button
                            type="button"
                            onClick={() => setSelectedPage({ page, workspaceName: ws.name })}
                            className="flex min-w-0 flex-1 items-center gap-2 text-left text-slate-700 hover:text-teal-700"
                          >
                            <FileText size={14} className="shrink-0 text-teal-600" />
                            <span className="min-w-0">
                              <span className="block truncate font-medium">{page.title}</span>
                              <span className="block truncate text-[11px] text-slate-400">
                                {page.folder || 'root'} · v{page.versions?.length || 0} history
                              </span>
                            </span>
                          </button>
                          <div className="flex shrink-0 items-center gap-2">
                            <Pill tone={page.attachments?.length ? 'ok' : 'neutral'}>{page.attachments?.length || 0} files</Pill>
                            <button
                              type="button"
                              onClick={() => setSelectedPage({ page, workspaceName: ws.name })}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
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
        onClose={() => setSelectedPage(null)}
        title={selectedPage?.page.title || 'Wiki page'}
        eyebrow={selectedPage?.workspaceName || 'WIKI'}
        wide
      >
        {selectedPage ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Pill tone="ok">{selectedPage.page.folder || 'root'}</Pill>
              {(selectedPage.page.tags || []).map((tag) => (
                <span
                  key={tag}
                  className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700"
                >
                  #{tag}
                </span>
              ))}
            </div>
            <MarkdownView text={selectedPage.page.markdown || ''} />
          </div>
        ) : null}
      </Modal>
    </section>
  );
}
