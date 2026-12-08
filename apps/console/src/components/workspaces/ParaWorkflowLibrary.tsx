// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { PARA_WORKFLOW_LIBRARY } from '../../../../capabilities-service/src/para-layout';
import { api } from '../../lib/api';
import { formatApiError } from '../../lib/httpClient';
import { useAdminT } from '../../lib/i18n-context';
import { paraWorkspaceHref } from '../../lib/para-search';
import { Button, Pill, Skeleton } from '../ui';
import { WorkflowArtifactList, workflowStateLabel, workflowStateTone } from '../workflows/WorkflowArtifactList';
import { WorkflowGraphVisualizer, type VisualWorkflowNode } from '../workflows/WorkflowGraphVisualizer';
import type { WorkflowLibraryEntry } from '../workflows/workflow-artifact-model';

const LIBRARY = '/v1/capabilities/para/workflows';

export function ParaWorkflowLibrary({ product, identity, onOpen }: {
  product: 'dx' | 'city' | 'sos';
  identity: string;
  onOpen?: (id: string) => void;
}) {
  const t = useAdminT();
  const workflows = useInfiniteQuery({
    queryKey: ['para-workflow-library', identity],
    enabled: product === 'dx',
    initialPageParam: 0,
    queryFn: ({ pageParam }) => api.get<{ items: WorkflowLibraryEntry[]; total: number }>(
      LIBRARY + '?' + new URLSearchParams({ limit: '50', offset: String(pageParam) }),
    ),
    getNextPageParam: (page, _pages, offset) => {
      const nextOffset = offset + page.items.length;
      return page.items.length && nextOffset < page.total ? nextOffset : undefined;
    },
    retry: false,
  });
  if (product !== 'dx') {
    return <a className="inline-flex min-h-11 items-center font-semibold text-dx-accent underline"
      href={paraWorkspaceHref('dx', PARA_WORKFLOW_LIBRARY)}>{t('Mở thư viện workflow của tổ chức', 'Open the organization workflow library')}</a>;
  }

  const pages = workflows.data?.pages ?? [];
  const items = [...new Map(pages.flatMap(page => page.items).map(item => [item.id, item])).values()];
  const total = pages.at(-1)?.total ?? 0;
  return <div className="overflow-hidden rounded-lg border border-dx-line">
    {(workflows.isPending || items.length > 0 || !workflows.isError) && <WorkflowArtifactList
      items={items} total={total} loading={workflows.isPending}
      detailHref={id => paraWorkspaceHref('dx', PARA_WORKFLOW_LIBRARY, 'workflow:' + id)}
      onSelect={onOpen}
      emptyMessage={t('Workflow của tổ chức sẽ xuất hiện tại đây.', 'Organization workflows will appear here.')} />}
    {workflows.isError && <div className="space-y-2 p-3 text-sm">
      <p role="alert">{formatApiError(workflows.error, t('Không tải được thư viện workflow.', 'Could not load the workflow library.'))}</p>
      {!workflows.isFetchNextPageError && <Button type="button" onClick={() => void workflows.refetch()}>{t('Thử lại', 'Retry')}</Button>}
    </div>}
    {workflows.hasNextPage && <div className="flex justify-center border-t border-dx-line p-3">
      <Button type="button" disabled={workflows.isFetchingNextPage} onClick={() => void workflows.fetchNextPage()}>
        {workflows.isFetchingNextPage ? t('Đang tải…', 'Loading…') : t('Tải thêm workflow', 'Load more workflows')}
      </Button>
    </div>}
  </div>;
}

export function ParaWorkflowDetail({ id, identity }: { id: string; identity: string }) {
  const t = useAdminT();
  const detail = useQuery({
    queryKey: ['para-workflow-detail', identity, id],
    queryFn: () => api.get<WorkflowLibraryEntry & { nodes: VisualWorkflowNode[]; connections: Record<string, unknown> }>(
      LIBRARY + '/' + encodeURIComponent(id),
    ),
    retry: false,
  });
  if (detail.isPending) return <Skeleton className="h-24" />;
  if (detail.isError) return <div className="space-y-2 text-sm">
    <p role="alert">{formatApiError(detail.error, t('Không mở được workflow.', 'Could not open the workflow.'))}</p>
    <Button type="button" onClick={() => void detail.refetch()}>{t('Thử lại', 'Retry')}</Button>
  </div>;

  const workflow = detail.data;
  return <article className="min-w-0 space-y-4">
    <header className="space-y-2">
      <h3 className="break-words text-lg font-semibold text-dx-fg">{workflow.name}</h3>
      {workflow.description && <p className="whitespace-pre-wrap break-words text-sm text-dx-muted">{workflow.description}</p>}
      <div className="flex flex-wrap items-center gap-2 text-xs text-dx-muted">
        <Pill tone={workflowStateTone(workflow.syncState, workflow.active)}>
          {workflowStateLabel(workflow.syncState, workflow.active, t)}
        </Pill>
        <span>v{workflow.revision}</span>
      </div>
    </header>
    <WorkflowGraphVisualizer key={id} nodes={workflow.nodes} connections={workflow.connections} />
  </article>;
}
