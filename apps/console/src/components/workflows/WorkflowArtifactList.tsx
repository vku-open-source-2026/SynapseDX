// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** Saved workflow artifact list (metadata only; graphs load on selection). */
import { useMemo, useState, type MouseEvent } from 'react';
import { Search, Workflow } from 'lucide-react';
import { relativeTime } from '../../lib/format';
import { useAdminT } from '../../lib/i18n-context';
import { Button, EmptyState, Pill, Skeleton, TableShell, Td, Th, Thead, Tr, inputClassName } from '../ui';
import type { WorkflowArtifactSummary, WorkflowLibraryEntry } from './workflow-artifact-model';

export function workflowStateTone(syncState: string | undefined, active: boolean): 'ok' | 'warn' | 'bad' | 'neutral' {
  if (syncState === 'failed') return 'bad';
  if (syncState === 'pending') return 'warn';
  return active ? 'ok' : 'neutral';
}

export function workflowStateLabel(
  syncState: string | undefined,
  active: boolean,
  t: (vi: string, en: string) => string,
): string {
  if (syncState === 'failed') return t('cần đồng bộ lại', 'needs reconcile');
  if (syncState === 'pending') return t('đang cập nhật', 'updating');
  return active ? t('đang bật', 'active') : t('đã tắt', 'inactive');
}

export function WorkflowArtifactList({
  items,
  total,
  loading,
  disabled,
  selectedId,
  onSelect,
  detailHref,
  emptyMessage,
}: {
  items: (WorkflowLibraryEntry & Partial<Pick<WorkflowArtifactSummary, 'workflowId' | 'credentialRedactions'>>)[];
  total: number;
  loading: boolean;
  disabled?: boolean;
  selectedId?: string;
  onSelect?: (id: string) => void;
  detailHref?: (id: string) => string;
  emptyMessage?: string;
}) {
  const t = useAdminT();
  const [query, setQuery] = useState('');
  const [activeOnly, setActiveOnly] = useState(false);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (activeOnly && !item.active) return false;
      if (!q) return true;
      return `${item.name} ${item.workflowId ?? ''}`.toLowerCase().includes(q);
    });
  }, [items, query, activeOnly]);

  if (loading) {
    return (
      <div className="space-y-2 p-4">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
      </div>
    );
  }
  if (!items.length) {
    return (
      <div className="p-5">
        <EmptyState
          icon={<Workflow size={28} aria-hidden="true" />}
          title={t('Chưa có quy trình nào được lưu', 'No saved workflow artifacts')}
          message={emptyMessage ?? t('Hãy nhập gói JSON hoặc chụp bản sao một quy trình ở phía trên.', 'Import an exported workflow bundle or snapshot a workflow above.')}
        />
      </div>
    );
  }
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dx-line px-4 py-2.5 text-xs text-dx-muted">
        <div className="relative min-w-[180px] flex-1">
          <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-dx-muted" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('Lọc quy trình…', 'Filter workflows…')}
            aria-label={t('Lọc quy trình', 'Filter workflows')}
            className={`${inputClassName} py-1.5 pl-8 text-xs`}
          />
        </div>
        <label className="flex items-center gap-1.5 text-xs font-medium text-dx-fg">
          <input
            type="checkbox"
            checked={activeOnly}
            onChange={(e) => setActiveOnly(e.target.checked)}
          />
          {t('Chỉ bản đang bật', 'Active only')}
        </label>
        <span className="tabular-nums">{filtered.length}/{total} {t('quy trình', 'artifacts')}</span>
      </div>
      {filtered.length === 0 ? (
        <div className="p-5">
          <EmptyState
            icon={<Workflow size={24} aria-hidden="true" />}
            title={t('Không tìm thấy quy trình phù hợp', 'No matching workflows')}
            message={t('Thử đổi từ khóa lọc hoặc bỏ chọn "Chỉ bản đang bật".', 'Try changing your search query or disabling "Active only".')}
            action={
              <Button variant="ghost" onClick={() => { setQuery(''); setActiveOnly(false); }}>
                {t('Xóa bộ lọc', 'Clear filters')}
              </Button>
            }
          />
        </div>
      ) : (
        <TableShell>
          <Thead>
            <Th className="px-2.5 py-2">{t('Quy trình', 'Workflow')}</Th>
            <Th className="px-2.5 py-2">{t('Trạng thái', 'State')}</Th>
            <Th className="px-2.5 py-2">Rev</Th>
            <Th className="px-2.5 py-2">Nodes</Th>
            {!detailHref && <Th className="px-2.5 py-2">Secrets</Th>}
            <Th className="px-2.5 py-2">{t('Cập nhật', 'Updated')}</Th>
          </Thead>
          <tbody>
            {filtered.map((artifact) => {
              const selected = selectedId === artifact.id;
              const cls = 'group block max-w-full text-left disabled:opacity-50';
              const label = <>
                <span className="block truncate text-sm font-semibold text-dx-fg group-hover:text-dx-accent">{artifact.name}</span>
                {artifact.workflowId && <span className="block truncate font-mono text-[11px] text-dx-muted">{artifact.workflowId}</span>}
              </>;
              function follow(event: MouseEvent<HTMLAnchorElement>) {
                if (!onSelect || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                onSelect(artifact.id);
              }
              return (
                <Tr
                  key={artifact.id}
                  className={selected ? 'bg-sky-50/70 dark:bg-sky-950/30' : undefined}
                >
                  <Td className="max-w-[155px] px-2.5 py-2">
                    {detailHref ? (
                      <a href={detailHref(artifact.id)} className={cls} onClick={follow}>{label}</a>
                    ) : (
                      <button type="button" disabled={disabled} aria-current={selected ? 'true' : undefined}
                        className={cls} onClick={() => onSelect?.(artifact.id)}>{label}</button>
                    )}
                  </Td>
                  <Td className="whitespace-nowrap px-2.5 py-2">
                    <Pill tone={workflowStateTone(artifact.syncState, artifact.active)}>
                      {workflowStateLabel(artifact.syncState, artifact.active, t)}
                    </Pill>
                  </Td>
                  <Td className="whitespace-nowrap px-2.5 py-2">
                    <span className="rounded-full bg-blue-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-blue-700 dark:bg-sky-950/60 dark:text-sky-300">
                      v{artifact.revision}
                    </span>
                  </Td>
                  <Td className="whitespace-nowrap px-2.5 py-2">
                    <span className="rounded-full bg-sky-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-sky-700 dark:bg-sky-950/60 dark:text-sky-300">
                      {artifact.nodeCount}
                    </span>
                  </Td>
                  {!detailHref && <Td className="whitespace-nowrap px-2.5 py-2 font-mono text-xs">{artifact.credentialRedactions?.length ?? 0}</Td>}
                  <Td className="whitespace-nowrap px-2.5 py-2 text-xs text-dx-muted">{relativeTime(artifact.updatedAt)}</Td>
                </Tr>
              );
            })}
          </tbody>
        </TableShell>
      )}
    </div>
  );
}
