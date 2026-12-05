// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** Capability event feed (stream-backed, at-least-once) with filters, cursor paging and payload inspection. */
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { RefreshCw, Radio, Eye } from 'lucide-react';
import { api } from '../../lib/api';
import { formatApiError } from '../../lib/httpClient';
import { useAdminT } from '../../lib/i18n-context';
import { can } from '../../lib/rbac';
import { relativeTime } from '../../lib/format';
import { useAuthStore } from '../../stores/authStore';
import {
  Button,
  Card,
  CardHeader,
  EmptyState,
  Pill,
  Skeleton,
  SmallButton,
  TableShell,
  Thead,
  Th,
  Td,
  Tr,
  inputClassName,
} from '../../components/ui';
import { Modal } from '../../components/Modal';

interface FeedEvent {
  id?: string;
  event?: {
    type?: string;
    datasetId?: string;
    recordId?: string;
    correlationId?: string;
    at?: string;
    [key: string]: unknown;
  };
}

export function EventsPage() {
  const context = useAuthStore((state) => state.context);
  const t = useAdminT();
  const readable = can(context, 'events:read');

  const [datasetFilter, setDatasetFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [correlationFilter, setCorrelationFilter] = useState('');
  const [since, setSince] = useState<string | undefined>(undefined);
  const [extraItems, setExtraItems] = useState<FeedEvent[]>([]);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [inspecting, setInspecting] = useState<FeedEvent | null>(null);

  const buildParams = (cursor?: string) => {
    const params = new URLSearchParams({ limit: '100' });
    if (datasetFilter.trim()) params.set('datasetId', datasetFilter.trim());
    if (typeFilter.trim()) params.set('type', typeFilter.trim());
    if (cursor) params.set('since', cursor);
    return params.toString();
  };

  const feed = useQuery({
    queryKey: ['events', datasetFilter.trim(), typeFilter.trim()],
    enabled: readable,
    queryFn: async () => {
      setExtraItems([]);
      setLoadMoreError(null);
      const res = await api.get<{ items?: FeedEvent[]; nextCursor?: string | null }>(
        `/v1/capabilities/events?${buildParams()}`,
      );
      setSince(res.nextCursor || undefined);
      return res;
    },
    retry: false,
  });

  const baseItems = feed.data?.items ?? [];
  const combinedItems = useMemo(() => {
    const merged = [...baseItems, ...extraItems];
    const corr = correlationFilter.trim().toLowerCase();
    if (!corr) return merged;
    return merged.filter((item) =>
      String(item.event?.correlationId || '').toLowerCase().includes(corr),
    );
  }, [baseItems, extraItems, correlationFilter]);

  const loadMore = async () => {
    if (!since || loadingMore) return;
    setLoadingMore(true);
    setLoadMoreError(null);
    try {
      const next = await api.get<{ items?: FeedEvent[]; nextCursor?: string | null }>(
        `/v1/capabilities/events?${buildParams(since)}`,
      );
      const nextList = next.items ?? [];
      setExtraItems((prev) => [
        ...prev,
        ...nextList.filter((candidate) => !prev.some((existing) => existing.id && existing.id === candidate.id)),
      ]);
      setSince(next.nextCursor && nextList.length > 0 ? next.nextCursor : undefined);
    } catch (failure) {
      setLoadMoreError(formatApiError(failure, t('Không tải thêm được sự kiện.', 'Could not load more events.')));
    } finally {
      setLoadingMore(false);
    }
  };

  if (!readable) {
    return (
      <Card className="p-6">
        <p className="text-sm font-semibold text-red-700 dark:text-red-300">
          {t('Vai trò hiện tại không có quyền xem nhật ký sự kiện.', 'Your role cannot read the event feed.')}
        </p>
      </Card>
    );
  }

  const hasFilters = Boolean(datasetFilter.trim() || typeFilter.trim() || correlationFilter.trim());

  return (
    <Card className="overflow-hidden">
      <CardHeader
        eyebrow={t('LUỒNG SỰ KIỆN', 'EVENT FEED')}
        title={t('Sự kiện hệ thống', 'Capability events')}
        description={t(
          `Theo dõi sự kiện phát hành từ outbox. Cursor hiện tại: ${since || feed.data?.nextCursor || '—'}.`,
          `Stream-backed, at-least-once delivery log. Current cursor: ${since || feed.data?.nextCursor || '—'}.`,
        )}
        actions={
          <Button
            variant="ghost"
            onClick={() => void feed.refetch()}
            disabled={feed.isFetching}
            aria-label={t('Làm mới sự kiện', 'Refresh events')}
          >
            <RefreshCw size={15} className={feed.isFetching ? 'animate-spin' : undefined} aria-hidden="true" /> {t('Làm mới', 'Refresh')}
          </Button>
        }
      />

      <div className="flex flex-wrap items-center gap-2 border-b border-dx-line px-5 py-3">
        <input
          className={`${inputClassName} max-w-48`}
          value={typeFilter}
          onChange={(event) => setTypeFilter(event.target.value)}
          placeholder={t('Loại (vd: dataset.published)', 'Type (e.g. dataset.published)')}
          aria-label={t('Lọc theo loại sự kiện', 'Filter by event type')}
        />
        <input
          className={`${inputClassName} max-w-48`}
          value={datasetFilter}
          onChange={(event) => setDatasetFilter(event.target.value)}
          placeholder={t('Mã bộ dữ liệu (datasetId)', 'Dataset ID')}
          aria-label={t('Lọc theo mã bộ dữ liệu', 'Filter by dataset id')}
        />
        <input
          className={`${inputClassName} max-w-48`}
          value={correlationFilter}
          onChange={(event) => setCorrelationFilter(event.target.value)}
          placeholder={t('Mã theo dõi (correlation)', 'Correlation ID')}
          aria-label={t('Lọc theo mã theo dõi', 'Filter by correlation id')}
        />
        {hasFilters ? (
          <Button
            variant="ghost"
            onClick={() => {
              setDatasetFilter('');
              setTypeFilter('');
              setCorrelationFilter('');
            }}
          >
            {t('Xóa lọc', 'Clear filters')}
          </Button>
        ) : null}
        <span className="ml-auto text-xs text-dx-muted">
          {combinedItems.length} {t('sự kiện', 'event(s)')}
        </span>
      </div>

      {feed.isLoading ? (
        <div className="grid gap-3 px-5 py-6">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-12 w-full rounded-xl" />
          ))}
        </div>
      ) : feed.isError ? (
        <div className="px-5 py-8">
          <EmptyState
            title={t('Không tải được luồng sự kiện', 'The event feed could not be loaded')}
            message={formatApiError(feed.error)}
            action={<Button variant="primary" onClick={() => void feed.refetch()}>{t('Thử lại', 'Retry')}</Button>}
          />
        </div>
      ) : combinedItems.length === 0 ? (
        <div className="px-5 py-8">
          <EmptyState
            icon={<Radio size={26} aria-hidden="true" />}
            title={hasFilters ? t('Không có sự kiện khớp bộ lọc', 'No matching events') : t('Chưa có sự kiện nào được phát hành', 'No events have been emitted yet')}
            message={
              hasFilters
                ? t('Thử thay đổi từ khóa hoặc xóa bộ lọc.', 'Try adjusting or clearing your filters.')
                : t('Các thay đổi dữ liệu khi xuất bản sẽ xuất hiện tại đây.', 'Mutations published to the capability layer appear here.')
            }
            action={
              hasFilters ? (
                <Button variant="ghost" onClick={() => { setDatasetFilter(''); setTypeFilter(''); setCorrelationFilter(''); }}>
                  {t('Xóa lọc', 'Clear filters')}
                </Button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <>
          <TableShell>
            <Thead>
              <Th>{t('Thời gian', 'When')}</Th>
              <Th>{t('Loại', 'Type')}</Th>
              <Th>{t('Bộ dữ liệu', 'Dataset')}</Th>
              <Th>{t('Bản ghi', 'Record')}</Th>
              <Th>{t('Mã theo dõi', 'Correlation')}</Th>
              <Th>{t('Chi tiết', 'Details')}</Th>
            </Thead>
            <tbody>
              {combinedItems.map((item, index) => {
                const event = item.event ?? {};
                return (
                  <Tr key={item.id ?? index}>
                    <Td className="font-mono text-xs text-dx-muted">{relativeTime(event.at)}</Td>
                    <Td><Pill tone="neutral">{event.type || '—'}</Pill></Td>
                    <Td className="font-mono text-xs">{event.datasetId || '—'}</Td>
                    <Td className="font-mono text-xs">{event.recordId || '—'}</Td>
                    <Td className="font-mono text-xs text-dx-muted">{event.correlationId || '—'}</Td>
                    <Td>
                      <SmallButton variant="ghost" onClick={() => setInspecting(item)}>
                        <Eye size={12} aria-hidden="true" /> {t('Payload', 'Inspect')}
                      </SmallButton>
                    </Td>
                  </Tr>
                );
              })}
            </tbody>
          </TableShell>
          {since || loadMoreError ? (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-dx-line px-5 py-3">
              {loadMoreError ? <span role="alert" className="text-xs text-red-600 dark:text-red-400">{loadMoreError}</span> : <span className="text-xs text-dx-muted">{t('Cursor tiếp theo:', 'Next cursor:')} {since}</span>}
              {since ? (
                <Button variant="ghost" onClick={() => void loadMore()} disabled={loadingMore}>
                  {loadingMore ? t('Đang tải thêm…', 'Loading…') : t('Tải thêm sự kiện', 'Load more')}
                </Button>
              ) : null}
            </div>
          ) : null}
        </>
      )}

      <Modal
        open={Boolean(inspecting)}
        onClose={() => setInspecting(null)}
        title={inspecting?.event?.type || t('Chi tiết sự kiện', 'Event payload')}
        eyebrow={inspecting?.id ? `Event ${inspecting.id}` : undefined}
        wide
        footer={<Button variant="ghost" onClick={() => setInspecting(null)}>{t('Đóng', 'Close')}</Button>}
      >
        <pre className="max-h-[60vh] overflow-auto rounded-xl border border-dx-line bg-slate-950 p-4 font-mono text-xs text-slate-100">
          {JSON.stringify(inspecting, null, 2)}
        </pre>
      </Modal>
    </Card>
  );
}
