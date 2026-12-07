// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useInfiniteQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { PARA_WORKFLOW_LIBRARY } from '../../../../capabilities-service/src/para-layout';
import { api } from '../../lib/api';
import { formatApiError } from '../../lib/httpClient';
import { paraWorkspaceHref } from '../../lib/para-search';
import { canOpenView } from '../../lib/rbac';
import { useAuthStore } from '../../stores/authStore';
import { Button } from '../ui';
import { WorkflowArtifactList } from '../workflows/WorkflowArtifactList';
import type { WorkflowArtifactPage } from '../workflows/workflow-artifact-model';

export function ParaWorkflowLibrary({ product, identity }: { product: 'dx' | 'city' | 'sos'; identity: string }) {
  const navigate = useNavigate();
  const canManage = useAuthStore(state => canOpenView(state.context, 'workflows'));
  const workflows = useInfiniteQuery({
    queryKey: ['para-workflow-library', identity],
    enabled: canManage && product === 'dx',
    initialPageParam: 0,
    queryFn: ({ pageParam }) => api.get<WorkflowArtifactPage>(
      '/v1/capabilities/workflow-artifacts?' + new URLSearchParams({ scope: 'organization', limit: '50', offset: String(pageParam) }),
    ),
    getNextPageParam: (page, _pages, offset) => {
      const nextOffset = offset + page.items.length;
      return page.items.length && nextOffset < page.total ? nextOffset : undefined;
    },
    retry: false,
  });
  if (!canManage) {
    return <p className="text-sm text-dx-muted">Cần quyền quản trị workflow để mở thư viện.</p>;
  }
  if (product !== 'dx') {
    return <a className="inline-flex min-h-11 items-center font-semibold text-dx-accent underline"
      href={paraWorkspaceHref('dx', PARA_WORKFLOW_LIBRARY)}>Mở thư viện workflow của tổ chức</a>;
  }

  const pages = workflows.data?.pages ?? [];
  const items = [...new Map(pages.flatMap(page => page.items).map(item => [item.id, item])).values()];
  const total = pages.at(-1)?.total ?? 0;
  return <div className="space-y-3">
    <a className="inline-flex min-h-11 items-center text-sm font-semibold text-dx-accent underline" href="/admin/workflows">
      Quản trị workflow
    </a>
    <div className="overflow-hidden rounded-lg border border-dx-line">
      {(workflows.isPending || items.length > 0 || !workflows.isError) && <WorkflowArtifactList
        items={items} total={total} loading={workflows.isPending}
        onSelect={artifact => void navigate({ to: '/admin/workflows', search: { artifact } })}
        emptyMessage="Dùng Quản trị workflow để nhập quy trình vào thư viện." />}
      {workflows.isError && <div className="space-y-2 p-3 text-sm">
        <p role="alert">{formatApiError(workflows.error, 'Không tải được thư viện workflow.')}</p>
        {!workflows.isFetchNextPageError && <Button type="button" onClick={() => void workflows.refetch()}>Thử lại</Button>}
      </div>}
      {workflows.hasNextPage && <div className="flex justify-center border-t border-dx-line p-3">
        <Button type="button" disabled={workflows.isFetchingNextPage} onClick={() => void workflows.fetchNextPage()}>
          {workflows.isFetchingNextPage ? 'Đang tải…' : 'Tải thêm workflow'}
        </Button>
      </div>}
    </div>
  </div>;
}
