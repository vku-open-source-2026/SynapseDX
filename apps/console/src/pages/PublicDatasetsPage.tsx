// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Database, ExternalLink, Search } from 'lucide-react';
import { PublicHeader } from '../components/PublicHeader';
import { PublicFooter } from '../components/PublicFooter';
import { Modal } from '../components/Modal';
import { Button, EmptyState, Skeleton } from '../components/ui';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n-context';
import type { DatasetDto } from '../types';

export function PublicDatasetsPage() {
  const { lang } = useI18n();
  const copy = lang === 'vi'
    ? {
        kicker: 'Danh mục công khai',
        title: 'Bộ dữ liệu công khai',
        lead: 'Các bộ dữ liệu đã được duyệt và xuất bản trên cổng dữ liệu mở NGSI-LD. Chọn một bộ để xem metadata và cách truy cập.',
        search: 'Tìm theo tên, loại thực thể hoặc mô tả…',
        noMatch: 'Không tìm thấy bộ dữ liệu phù hợp.',
        clear: 'Xóa tìm kiếm',
        empty: 'Chưa có bộ dữ liệu công khai nào được xuất bản.',
        error: 'Không tải được danh mục dữ liệu.',
        retry: 'Thử lại',
        back: 'Về trang chủ',
        license: 'Giấy phép',
        entity: 'Loại thực thể',
        updated: 'Cập nhật',
        api: 'Xem tài liệu API',
      }
    : {
        kicker: 'Public catalog',
        title: 'Public datasets',
        lead: 'Datasets approved and published on the NGSI-LD open-data portal. Open one to inspect its metadata and access path.',
        search: 'Search by name, entity type or description…',
        noMatch: 'No datasets match your search.',
        clear: 'Clear search',
        empty: 'No public datasets have been published yet.',
        error: 'The public catalog could not be loaded.',
        retry: 'Retry',
        back: 'Back to home',
        license: 'License',
        entity: 'Entity type',
        updated: 'Updated',
        api: 'View API docs',
      };
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<DatasetDto | null>(null);
  const routeSearch = useSearch({ from: '/datasets' });
  const navigate = useNavigate();
  const query = useQuery({
    queryKey: ['public-datasets-all'],
    queryFn: () => api.get<{ items?: DatasetDto[] } | DatasetDto[]>('/v1/capabilities/datasets?limit=500'),
    retry: false,
  });
  const datasets = useMemo(() => {
    const raw = Array.isArray(query.data) ? query.data : query.data?.items ?? [];
    const needle = search.trim().toLowerCase();
    return raw
      .filter((dataset) => dataset.public && dataset.status === 'published')
      .filter((dataset) => !needle || `${dataset.name || ''} ${dataset.id} ${dataset.entityType || ''} ${dataset.description || ''}`.toLowerCase().includes(needle))
      .sort((a, b) => String(a.name || a.id).localeCompare(String(b.name || b.id)));
  }, [query.data, search]);

  // Modal deep-link: ?dataset=<slug> opens the matching public dataset on
  // load (slug format is validated in the route; unknown values open nothing).
  const openDataset = (dataset: DatasetDto) => {
    setSelected(dataset);
    const slug = dataset.slug || dataset.id;
    if (routeSearch.dataset !== slug) {
      void navigate({ to: '/datasets', search: { dataset: slug }, replace: true });
    }
  };
  const closeDataset = () => {
    setSelected(null);
    if (routeSearch.dataset) {
      void navigate({ to: '/datasets', search: {}, replace: true });
    }
  };
  useEffect(() => {
    if (selected || !routeSearch.dataset || query.isLoading || query.isError) return;
    const match = datasets.find(
      (dataset) => dataset.id === routeSearch.dataset || dataset.slug === routeSearch.dataset,
    );
    if (match) setSelected(match);
    // Open-once from the URL; later selections are user-driven.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datasets, routeSearch.dataset]);

  return (
    <div className="flex min-h-full flex-col bg-dx-bg text-dx-fg">
      <PublicHeader />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-20 pt-28 sm:px-6">
        <Link to="/" className="inline-flex items-center gap-2 text-sm font-semibold text-dx-accent hover:underline">
          <ArrowLeft size={15} /> {copy.back}
        </Link>
        <p className="mt-8 text-xs font-semibold uppercase tracking-[0.2em] text-dx-accent">{copy.kicker}</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">{copy.title}</h1>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-dx-muted">{copy.lead}</p>

        <label className="mt-8 flex max-w-xl items-center gap-3 rounded-xl border border-dx-line bg-dx-surface px-4 py-3">
          <Search size={16} className="text-dx-muted" />
          <input
            aria-label={copy.search}
            className="w-full bg-transparent text-sm outline-none"
            placeholder={copy.search}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>

        {query.isLoading ? (
          <div className="mt-6 grid gap-4 md:grid-cols-2">
            {Array.from({ length: 4 }).map((_, index) => <Skeleton key={index} className="h-40 w-full" />)}
          </div>
        ) : query.isError ? (
          <div className="mt-6 rounded-2xl border border-red-200 bg-red-50 p-6 dark:border-red-900 dark:bg-red-950/40">
            <p role="alert" className="text-sm font-semibold text-red-700 dark:text-red-300">{copy.error}</p>
            <p className="mt-1 text-xs text-red-600 dark:text-red-300">{(query.error as Error)?.message}</p>
            <Button variant="primary" className="mt-4" onClick={() => void query.refetch()}>{copy.retry}</Button>
          </div>
        ) : datasets.length === 0 ? (
          <div className="mt-6">
            <EmptyState title={search.trim() ? copy.noMatch : copy.empty} />
            {search.trim() && <div className="mt-3 text-center">
              <Button variant="ghost" onClick={() => setSearch('')}>{copy.clear}</Button>
            </div>}
          </div>
        ) : (
          <div className="mt-6 grid gap-4 md:grid-cols-2">
            {datasets.map((dataset) => (
              <button
                key={dataset.id}
                type="button"
                onClick={() => openDataset(dataset)}
                title={`View ${dataset.name || dataset.id}`}
                className="rounded-2xl border border-dx-line bg-dx-surface p-5 text-left shadow-sm transition hover:border-dx-accent"
              >
                <div className="flex items-start justify-between gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-dx-subtle text-dx-accent">
                    <Database size={18} />
                  </span>
                  <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                    {dataset.status || 'published'}
                  </span>
                </div>
                <h2 className="mt-4 text-base font-semibold">{dataset.name || dataset.id}</h2>
                <p className="mt-1 font-mono text-[11px] text-dx-muted">{dataset.id}</p>
                <p className="mt-2 line-clamp-2 text-sm text-dx-muted">{dataset.description || dataset.entityType || '—'}</p>
              </button>
            ))}
          </div>
        )}
      </main>
      <PublicFooter />
      <Modal
        open={Boolean(selected)}
        onClose={closeDataset}
        title={selected?.name || selected?.id || 'Dataset'}
        eyebrow="Public dataset"
        footer={<Button variant="ghost" onClick={closeDataset}>Close</Button>}
      >
        {selected ? (
          <div className="space-y-3 text-sm">
            <p className="text-dx-muted">{selected.description || '—'}</p>
            <dl className="grid gap-3 rounded-xl border border-dx-line bg-dx-subtle/40 p-4 sm:grid-cols-2">
              <div><dt className="text-[10px] uppercase tracking-wider text-dx-muted">{copy.entity}</dt><dd className="mt-1 font-medium">{selected.entityType || '—'}</dd></div>
              <div><dt className="text-[10px] uppercase tracking-wider text-dx-muted">{copy.license}</dt><dd className="mt-1 font-medium">{selected.license || '—'}</dd></div>
              <div><dt className="text-[10px] uppercase tracking-wider text-dx-muted">ID</dt><dd className="mt-1 font-mono text-xs">{selected.id}</dd></div>
              <div><dt className="text-[10px] uppercase tracking-wider text-dx-muted">{copy.updated}</dt><dd className="mt-1 text-xs">{selected.updatedAt ? new Date(selected.updatedAt).toLocaleString() : '—'}</dd></div>
            </dl>
            <a href="/docs" className="inline-flex items-center gap-1.5 text-sm font-semibold text-dx-accent hover:underline">
              {copy.api} <ExternalLink size={13} />
            </a>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
