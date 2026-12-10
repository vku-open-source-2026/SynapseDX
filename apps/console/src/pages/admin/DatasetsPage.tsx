// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** Datasets catalog: list, filter, create/edit, publication and outbox recovery. */
import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Search, Database, RefreshCw } from 'lucide-react';
import { api } from '../../lib/api';
import { fetchAllDatasets } from '../../lib/datasets';
import { formatApiError } from '../../lib/httpClient';
import { useAdminT } from '../../lib/i18n-context';
import { trackAdminEvent } from '../../lib/telemetry';
import { can } from '../../lib/rbac';
import { statusLabel, statusTone } from '../../lib/format';
import { useAuthStore } from '../../stores/authStore';
import { useToastStore } from '../../stores/toastStore';
import {
  ActionMenu,
  Button,
  Card,
  CardHeader,
  ConfirmDialog,
  EmptyState,
  Field,
  MenuButton,
  Pill,
  Skeleton,
  TableShell,
  Thead,
  Th,
  Td,
  Tr,
  inputClassName,
  selectClassName,
} from '../../components/ui';
import { Modal, ModalError } from '../../components/Modal';
import type { DatasetDto } from '../../types';

function invalidateCatalog(queryClient: ReturnType<typeof useQueryClient>) {
  void queryClient.invalidateQueries({ queryKey: ['datasets'] });
  void queryClient.invalidateQueries({ queryKey: ['management/summary'] });
}

function DatasetFormModal({
  open,
  initial,
  onClose,
}: {
  open: boolean;
  initial: DatasetDto | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const push = useToastStore((state) => state.push);
  const t = useAdminT();
  const editing = Boolean(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) setError(null);
  }, [open]);

  const onSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const str = (name: string) => String(form.get(name) || '');
    const payload: Record<string, unknown> = {
      name: str('name').trim(),
      entityType: str('entityType').trim(),
      para: str('para') || 'areas',
      license: str('license').trim(),
      description: str('description').trim(),
      schemaVersion: str('schemaVersion').trim() || '1.0.0',
      ...(!editing || (form.get('public') === 'on') !== (initial?.public === true)
        ? { public: form.get('public') === 'on' }
        : {}),
      ...(editing && initial?.version !== undefined ? { ifVersion: initial.version } : {}),
    };
    const licenseUrl = str('licenseUrl').trim();
    if (licenseUrl) payload.licenseUrl = licenseUrl;
    const retention = str('retentionDays').trim();
    if (retention) payload.retentionDays = Number(retention);
    if (!payload.name || !payload.entityType || !payload.license) {
      setError(t('Tên, kiểu thực thể và giấy phép là bắt buộc.', 'Name, entity type and license are required.'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (editing) {
        await api.patch(`/v1/capabilities/datasets/${encodeURIComponent(initial!.id)}`, payload);
        push(t('Đã cập nhật bộ dữ liệu.', 'Dataset updated.'));
      } else {
        const slug = str('slug').trim();
        if (slug) payload.slug = slug;
        await api.post('/v1/capabilities/datasets', payload);
        push(t('Đã tạo bộ dữ liệu ở trạng thái nháp.', 'Dataset created as a draft.'));
      }
      trackAdminEvent('dataset_saved', { editing });
      invalidateCatalog(queryClient);
      onClose();
    } catch (failure) {
      setError(formatApiError(failure, t('Không thể lưu bộ dữ liệu.', 'The dataset could not be saved.')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => { if (!busy) onClose(); }}
      dismissible={!busy}
      title={editing ? t(`Sửa ${initial?.name || initial?.id}`, `Edit ${initial?.name || initial?.id}`) : t('Bộ dữ liệu mới', 'New dataset')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>{t('Hủy', 'Cancel')}</Button>
          <Button variant="primary" form="dataset-form" type="submit" disabled={busy}>
            {busy ? t('Đang lưu…', 'Saving…') : editing ? t('Lưu thay đổi', 'Save changes') : t('Tạo bộ dữ liệu', 'Create dataset')}
          </Button>
        </>
      }
    >
      <form id="dataset-form" onSubmit={onSubmit} className="grid gap-4">
        {!editing ? (
          <Field label="Slug" help={t('Định danh chữ thường dùng trong URL. Bỏ trống để tự sinh.', 'Lower-case id used in URLs and entity ids. Leave empty to generate one.')}>
            <input name="slug" className={inputClassName} placeholder="city-incidents" />
          </Field>
        ) : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('Tên bộ dữ liệu', 'Name')} required>
            <input name="name" className={inputClassName} defaultValue={initial?.name ?? ''} required />
          </Field>
          <Field label={t('Kiểu thực thể', 'Entity type')} required help={t('Tên thực thể dữ liệu liên kết khi công khai.', 'Entity type exposed on the public projection.')}>
            <input name="entityType" className={inputClassName} defaultValue={initial?.entityType ?? 'Incident'} required />
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('Giấy phép', 'License')} required help={t('Mã SPDX hoặc LicenseRef.', 'SPDX or LicenseRef identifier.')}>
            <input name="license" className={inputClassName} defaultValue={initial?.license ?? 'CC-BY-4.0'} required />
          </Field>
          <Field label={t('URL giấy phép', 'License URL')}>
            <input name="licenseUrl" type="url" className={inputClassName} defaultValue={initial?.licenseUrl ?? ''} placeholder="https://…" />
          </Field>
        </div>
        <Field label={t('Mô tả', 'Description')}>
          <textarea name="description" rows={3} className={inputClassName} defaultValue={initial?.description ?? ''} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('Phân mục P.A.R.A', 'P.A.R.A bucket')} help={t('Quy hoạch vị trí tài sản dữ liệu trong DX-OS.', 'Unified P.A.R.A data space.')}>
            <select name="para" className={selectClassName} defaultValue={initial?.para ?? 'areas'}>
              <option value="projects">[P] Projects — Dự án có thời hạn</option>
              <option value="areas">[A] Areas — Vùng trách nhiệm vận hành</option>
              <option value="resources">[R] Resources — Tài nguyên &amp; Danh mục chuẩn</option>
              <option value="archive">[A] Archive — Lưu trữ lịch sử</option>
            </select>
          </Field>
          <Field label={t('Số ngày lưu trữ', 'Retention days')}>
            <input name="retentionDays" type="number" min={0} className={inputClassName} defaultValue={initial?.retentionDays ?? ''} placeholder={t('tùy chọn', 'optional')} />
          </Field>
        </div>
        <Field label={t('Phiên bản schema', 'Schema version')}>
          <input name="schemaVersion" className={inputClassName} defaultValue={initial?.schemaVersion ?? '1.0.0'} placeholder="1.0.0" />
        </Field>
        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-dx-line bg-dx-subtle/70 p-3">
          <input type="checkbox" name="public" className="mt-0.5 h-4 w-4 accent-blue-600" defaultChecked={initial?.public === true} />
          <span className="text-sm text-dx-fg">
            <span className="font-semibold">{t('Bộ dữ liệu công khai', 'Public dataset')}</span>
            <span className="mt-0.5 block text-xs text-dx-muted">
              {t('Bộ dữ liệu công khai có thể xuất bản sau khi được kiểm duyệt viên phê duyệt.', 'Public datasets can be published after a moderator approves the review lane.')}
            </span>
          </span>
        </label>
        <ModalError message={error} />
      </form>
    </Modal>
  );
}

function SubmitReviewModal({
  dataset,
  onClose,
}: {
  dataset: DatasetDto | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const push = useToastStore((state) => state.push);
  const t = useAdminT();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (dataset) {
      setNote('');
      setError(null);
    }
  }, [dataset]);

  if (!dataset) return null;
  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.post(`/v1/capabilities/management/datasets/${encodeURIComponent(dataset.id)}/submit-review`, note.trim() ? { note: note.trim() } : {});
      push(t('Đã gửi bộ dữ liệu để kiểm duyệt.', 'Dataset submitted for peer review.'));
      invalidateCatalog(queryClient);
      onClose();
    } catch (failure) {
      setError(formatApiError(failure, t('Không gửi được yêu cầu kiểm duyệt.', 'The dataset could not be submitted.')));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open={Boolean(dataset)}
      onClose={() => { if (!busy) onClose(); }}
      dismissible={!busy}
      title={t(`Gửi duyệt ${dataset.name || dataset.id}`, `Submit ${dataset.name || dataset.id} for review`)}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>{t('Hủy', 'Cancel')}</Button>
          <Button variant="primary" onClick={() => void submit()} disabled={busy}>
            {busy ? t('Đang gửi…', 'Submitting…') : t('Gửi để kiểm duyệt', 'Submit for review')}
          </Button>
        </>
      }
    >
      <p className="text-sm leading-6 text-dx-muted">
        {t(
          'Kiểm duyệt viên sẽ rà soát giấy phép, cấu trúc và phạm vi công khai trước khi bộ dữ liệu đủ điều kiện xuất bản.',
          'A moderator will review the license, schema and public projection before the dataset is eligible for publication.',
        )}
      </p>
      <div className="mt-3">
        <Field label={t('Ghi chú cho kiểm duyệt viên', 'Note for the moderator')}>
          <textarea className={inputClassName} rows={4} value={note} onChange={(event) => setNote(event.target.value)} placeholder={t('ngữ cảnh bổ sung (tùy chọn)', 'optional context')} />
        </Field>
      </div>
      <div className="mt-3"><ModalError message={error} /></div>
    </Modal>
  );
}

export function DatasetsPage() {
  const context = useAuthStore((state) => state.context);
  const queryClient = useQueryClient();
  const push = useToastStore((state) => state.push);
  const t = useAdminT();
  const navigate = useNavigate();
  const search = useSearch({ from: '/admin/datasets' });
  const [query, setQuery] = useState(search.q ?? '');
  const [statusFilter, setStatusFilter] = useState(search.status ?? '');
  const [paraFilter, setParaFilter] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<DatasetDto | null>(null);
  const [reviewFor, setReviewFor] = useState<DatasetDto | null>(null);
  const [confirm, setConfirm] = useState<{ title: string; message: string; label?: string; busyLabel?: string; danger?: boolean; run: () => Promise<void> } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const canWrite = can(context, 'datasets:write');
  const canReadRecords = can(context, 'records:read');
  const canDelete = can(context, 'datasets:delete');
  const canFlush = can(context, 'events:flush');

  const datasetsQuery = useQuery({
    queryKey: ['datasets'],
    queryFn: () => fetchAllDatasets(),
    retry: false,
  });
  const datasets = datasetsQuery.data ?? [];

  useEffect(() => {
    if (search.new === '1') {
      if (canWrite) setFormOpen(true);
      void navigate({
        to: '/admin/datasets',
        search: (prev) => ({ ...prev, new: undefined }),
        replace: true,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search.new, canWrite]);

  useEffect(() => {
    if ((search.status ?? '') === statusFilter) return;
    void navigate({
      to: '/admin/datasets',
      search: (prev) => ({ ...prev, status: statusFilter || undefined }),
      replace: true,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter]);

  useEffect(() => {
    if ((search.q ?? '') === query) return;
    const timer = window.setTimeout(() => {
      void navigate({
        to: '/admin/datasets',
        search: (prev) => ({ ...prev, q: query || undefined }),
        replace: true,
      });
    }, 300);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return datasets.filter((dataset) => {
      const haystack = `${dataset.name || ''} ${dataset.id || ''} ${dataset.slug || ''} ${dataset.entityType || ''}`.toLowerCase();
      const matchesQuery = !q || haystack.includes(q);
      const matchesStatus = !statusFilter || dataset.status === statusFilter;
      const matchesPara = !paraFilter || (dataset.para || 'areas') === paraFilter;
      return matchesQuery && matchesStatus && matchesPara;
    });
  }, [datasets, query, statusFilter, paraFilter]);

  const view = datasetsQuery.isLoading ? 'loading' : datasetsQuery.isError ? 'error' : 'ready';

  const doAction = (
    title: string,
    message: string,
    label: string,
    busyLabel: string,
    danger: boolean,
    run: () => Promise<void>,
  ) => setConfirm({ title, message, label, busyLabel, danger, run });

  const publishDataset = (dataset: DatasetDto) =>
    doAction(
      t(`Xuất bản ${dataset.name || dataset.id}?`, `Publish ${dataset.name || dataset.id}?`),
      t('Bản công khai của bộ dữ liệu sẽ được tạo hoặc làm mới. Các bản ghi riêng tư vẫn giữ kín.', 'The public projection will be created or refreshed. Private records stay private.'),
      t('Xuất bản', 'Publish'),
      t('Đang xuất bản…', 'Publishing…'),
      false,
      async () => {
        await api.post(`/v1/capabilities/datasets/${encodeURIComponent(dataset.id)}/publish`);
        trackAdminEvent('dataset_published', { datasetId: dataset.id });
        push(t('Đã xuất bản bộ dữ liệu.', 'Dataset published.'));
        invalidateCatalog(queryClient);
      },
    );

  const revokeDataset = (dataset: DatasetDto) =>
    doAction(
      t(`Thu hồi xuất bản ${dataset.name || dataset.id}?`, `Revoke ${dataset.name || dataset.id}?`),
      t('Bản công khai và các thực thể đã công bố sẽ bị gỡ bỏ. Dữ liệu gốc vẫn được giữ trong kho riêng.', 'The public datasource and entities will be removed. Records remain in the private store.'),
      t('Thu hồi', 'Revoke'),
      t('Đang thu hồi…', 'Revoking…'),
      true,
      async () => {
        await api.post(`/v1/capabilities/datasets/${encodeURIComponent(dataset.id)}/revoke`);
        push(t('Đã thu hồi xuất bản.', 'Dataset revoked.'));
        invalidateCatalog(queryClient);
      },
    );

  const deleteDataset = (dataset: DatasetDto) =>
    doAction(
      t(`Xóa vĩnh viễn ${dataset.name || dataset.id}?`, `Delete ${dataset.name || dataset.id}?`),
      t('Bộ dữ liệu và toàn bộ bản ghi bên trong sẽ bị xóa vĩnh viễn. Hành động này không thể hoàn tác.', 'The dataset and all of its records will be permanently deleted. This cannot be undone.'),
      t('Xóa vĩnh viễn', 'Delete forever'),
      t('Đang xóa…', 'Deleting…'),
      true,
      async () => {
        await api.del(`/v1/capabilities/datasets/${encodeURIComponent(dataset.id)}?purgeRecords=true`);
        push(t('Đã xóa bộ dữ liệu.', 'Dataset deleted.'));
        invalidateCatalog(queryClient);
      },
    );

  const flushDataset = (dataset: DatasetDto) =>
    doAction(
      t(`Đẩy sự kiện chờ cho ${dataset.name || dataset.id}?`, `Flush outbox for ${dataset.name || dataset.id}?`),
      t('Các sự kiện đang xếp hàng của bộ dữ liệu này sẽ được gửi đi ngay.', 'Queued events for this dataset will be delivered immediately.'),
      t('Đẩy sự kiện', 'Flush events'),
      t('Đang đẩy…', 'Flushing…'),
      false,
      async () => {
        const result = await api.post<{ pending?: number }>(`/v1/capabilities/events/outbox/flush?datasetId=${encodeURIComponent(dataset.id)}`);
        push(
          result?.pending
            ? t(`Vẫn còn ${result.pending} sự kiện chờ.`, `${result.pending} event(s) still pending.`)
            : t('Đã đẩy hết hàng đợi outbox.', 'Outbox flushed.'),
          result?.pending ? 'warn' : 'ok',
        );
        invalidateCatalog(queryClient);
      },
    );

  const confirmRun = async () => {
    if (!confirm || confirmBusy) return;
    setConfirmBusy(true);
    try {
      await confirm.run();
      setConfirm(null);
    } catch (failure) {
      push(formatApiError(failure, t('Thao tác thất bại. Vui lòng thử lại.', 'The action failed. Please try again.')), 'bad');
    } finally {
      setConfirmBusy(false);
    }
  };

  return (
    <Card className="overflow-hidden">
      <CardHeader
        eyebrow={t('DANH MỤC NĂNG LỰC', 'CAPABILITY CATALOG')}
        title={t('Bộ dữ liệu', 'Datasets')}
        description={t(
          'Đăng ký, gửi duyệt, xuất bản và thu hồi các bộ dữ liệu dùng chung.',
          'Register, review, publish and revoke the datasets exposed by the capability layer.',
        )}
        actions={
          <>
            <Button
              variant="ghost"
              onClick={() => void datasetsQuery.refetch()}
              disabled={datasetsQuery.isFetching}
              aria-label={t('Làm mới danh sách bộ dữ liệu', 'Refresh datasets')}
            >
              <RefreshCw size={15} className={datasetsQuery.isFetching ? 'animate-spin' : undefined} aria-hidden="true" />
            </Button>
            {canWrite ? (
              <Button variant="primary" data-action="new-dataset" onClick={() => setFormOpen(true)}>
                <Plus size={16} aria-hidden="true" /> {t('Bộ dữ liệu mới', 'New dataset')}
              </Button>
            ) : null}
          </>
        }
      />
      <div className="flex flex-wrap items-center gap-2 border-b border-dx-line px-5 py-3">
        <div className="relative min-w-[220px] flex-1">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-dx-muted" aria-hidden="true" />
          <input
            id="dataset-search"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('Tìm tên, slug, kiểu thực thể…', 'Search name, slug, entity type…')}
            aria-label={t('Tìm bộ dữ liệu', 'Search datasets')}
            className={`${inputClassName} pl-9`}
          />
        </div>
        <select
          id="dataset-para"
          aria-label="Lọc theo P.A.R.A"
          className={`${selectClassName} w-44`}
          value={paraFilter}
          onChange={(event) => setParaFilter(event.target.value)}
        >
          <option value="">Mọi P.A.R.A</option>
          <option value="projects">[P] Projects</option>
          <option value="areas">[A] Areas</option>
          <option value="resources">[R] Resources</option>
          <option value="archive">[A] Archive</option>
        </select>
        <select
          id="dataset-status"
          aria-label={t('Lọc theo trạng thái', 'Filter by status')}
          className={`${selectClassName} w-40`}
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value)}
        >
          <option value="">{t('Mọi trạng thái', 'All statuses')}</option>
          <option value="draft">{t('Bản nháp', 'Draft')}</option>
          <option value="published">{t('Đã xuất bản', 'Published')}</option>
          <option value="revoked">{t('Đã thu hồi', 'Revoked')}</option>
        </select>
        <span className="text-xs font-medium text-dx-muted">{filtered.length} {t('hiển thị', 'visible')}</span>
      </div>

      {view === 'loading' ? (
        <div className="grid gap-3 px-5 py-6">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-12 w-full rounded-xl" />
          ))}
        </div>
      ) : view === 'error' ? (
        <div className="px-5 py-8">
          <EmptyState
            title={t('Không tải được danh sách bộ dữ liệu', 'Datasets could not be loaded')}
            message={formatApiError(datasetsQuery.error, t('Máy chủ không phản hồi.', 'The service did not respond.'))}
            action={<Button variant="primary" onClick={() => void datasetsQuery.refetch()}>{t('Thử lại', 'Retry')}</Button>}
          />
        </div>
      ) : datasets.length === 0 ? (
        <div className="px-5 py-8">
          <EmptyState
            icon={<Database size={28} aria-hidden="true" />}
            title={t('Chưa có bộ dữ liệu nào', 'No datasets visible')}
            message={
              context
                ? t('Hãy tạo bộ dữ liệu đầu tiên cho tổ chức hoặc yêu cầu quản trị viên cấp quyền.', 'Create the first dataset for this tenant, or ask an operator to grant access.')
                : t('Chưa có bộ dữ liệu công khai nào.', 'No public datasets have been published yet.')
            }
            action={canWrite ? <Button variant="primary" onClick={() => setFormOpen(true)}><Plus size={16} aria-hidden="true" /> {t('Bộ dữ liệu mới', 'New dataset')}</Button> : undefined}
          />
        </div>
      ) : filtered.length === 0 ? (
        <div className="px-5 py-8">
          <EmptyState
            icon={<Database size={24} aria-hidden="true" />}
            title={t('Không có bộ dữ liệu nào khớp bộ lọc', 'No matching datasets')}
            message={t('Thử từ khóa khác hoặc xóa bộ lọc trạng thái.', 'Try a different search term or clear the status filter.')}
            action={
              <Button variant="ghost" onClick={() => { setQuery(''); setStatusFilter(''); }}>
                {t('Xóa bộ lọc', 'Clear filters')}
              </Button>
            }
          />
        </div>
      ) : (
        <TableShell>
          <Thead>
            <Th>{t('Bộ dữ liệu', 'Dataset')}</Th>
            <Th>P.A.R.A</Th>
            <Th>{t('Kiểu thực thể', 'Entity type')}</Th>
            <Th>{t('Giấy phép', 'License')}</Th>
            <Th>{t('Trạng thái', 'Status')}</Th>
            <Th>{t('Kiểm duyệt', 'Review')}</Th>
            <Th>{t('Thao tác', 'Actions')}</Th>
          </Thead>
          <tbody>
            {filtered.map((dataset) => {
              const review = dataset.reviewStatus && dataset.reviewStatus !== 'none' ? dataset.reviewStatus : 'none';
              const pendingCount = dataset.pendingEvents?.length ?? 0;
              const needsModeratorApproval = Boolean(dataset.public && review !== 'approved');
              return (
                <Tr key={dataset.id}>
                  <Td>
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-dx-fg">{dataset.name || dataset.id}</p>
                      <p className="font-mono text-[11px] text-dx-muted">{dataset.id}</p>
                      {dataset.description ? <p className="mt-0.5 line-clamp-2 text-xs text-dx-muted">{dataset.description}</p> : null}
                    </div>
                  </Td>
                  <Td>
                    <Pill tone={(dataset.para || 'areas') === 'archive' ? 'ok' : (dataset.para || 'areas') === 'projects' ? 'warn' : 'neutral'}>
                      {(dataset.para || 'areas').toUpperCase()}
                    </Pill>
                  </Td>
                  <Td className="font-mono text-xs">{dataset.entityType || '—'}</Td>
                  <Td className="font-mono text-xs">{dataset.license || '—'}</Td>
                  <Td><Pill tone={statusTone(dataset.status)}>{statusLabel(dataset.status)}</Pill></Td>
                  <Td><Pill tone={statusTone(review === 'none' ? undefined : review)}>{statusLabel(review)}</Pill></Td>
                  <Td>
                    <div className="flex flex-wrap items-center gap-2">
                      {canReadRecords ? (
                        <Link
                          to="/admin/records"
                          search={{ dataset: dataset.id } as never}
                          data-action="view-records"
                          className="inline-flex min-h-7 items-center px-2 py-1 text-xs font-semibold text-dx-accent hover:underline"
                        >
                          {t('Bản ghi', 'Records')}
                        </Link>
                      ) : null}
                      <Link
                        to="/admin/modules"
                        search={{ module: undefined, dataset: dataset.slug || dataset.id }}
                        hash="quality"
                        className="inline-flex min-h-7 items-center px-2 py-1 text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                      >
                        Schema
                      </Link>
                      <Link
                        to="/admin/audit"
                        className="inline-flex min-h-7 items-center px-2 py-1 text-xs font-medium text-emerald-700 hover:underline dark:text-emerald-400"
                      >
                        Snapshots
                      </Link>
                      {canWrite || (canFlush && pendingCount > 0) || canDelete ? (
                        <ActionMenu label={`Actions for ${dataset.name || dataset.id}`}>
                          {canWrite ? (
                            <>
                              <MenuButton data-action="edit-dataset" onClick={() => { setEditing(dataset); setFormOpen(true); }}>{t('Chỉnh sửa', 'Edit')}</MenuButton>
                              {dataset.status !== 'published' ? (
                                <MenuButton
                                  variant="ok"
                                  data-action="publish-dataset"
                                  title={needsModeratorApproval ? t('Lưu ý: bộ dữ liệu công khai có thể yêu cầu kiểm duyệt trước khi xuất bản', 'Public dataset may require moderator approval first') : undefined}
                                  onClick={() => publishDataset(dataset)}
                                >
                                  {t('Xuất bản', 'Publish')}
                                </MenuButton>
                              ) : (
                                <MenuButton variant="warn" data-action="revoke-dataset" onClick={() => revokeDataset(dataset)}>{t('Thu hồi', 'Revoke')}</MenuButton>
                              )}
                              {dataset.public && dataset.status !== 'published' && review !== 'pending' ? (
                                <MenuButton data-action="submit-review" onClick={() => setReviewFor(dataset)}>{t('Gửi kiểm duyệt', 'Submit for review')}</MenuButton>
                              ) : null}
                            </>
                          ) : null}
                          {canFlush && pendingCount > 0 ? (
                            <MenuButton data-action="flush-events" onClick={() => flushDataset(dataset)}>
                              {t(`Đẩy ${pendingCount} sự kiện`, `Flush ${pendingCount} event${pendingCount === 1 ? '' : 's'}`)}
                            </MenuButton>
                          ) : null}
                          {canDelete ? <MenuButton variant="danger" data-action="delete-dataset" onClick={() => deleteDataset(dataset)}>{t('Xóa', 'Delete')}</MenuButton> : null}
                        </ActionMenu>
                      ) : (
                        <span className="text-xs text-dx-muted">{t('Chỉ xem', 'Read only')}</span>
                      )}
                    </div>
                  </Td>
                </Tr>
              );
            })}
          </tbody>
        </TableShell>
      )}

      <DatasetFormModal open={formOpen} initial={editing} onClose={() => { setFormOpen(false); setEditing(null); }} />
      <SubmitReviewModal dataset={reviewFor} onClose={() => setReviewFor(null)} />
      <ConfirmDialog
        open={Boolean(confirm)}
        title={confirm?.title ?? ''}
        message={confirm?.message}
        label={confirm?.label}
        busyLabel={confirm?.busyLabel}
        danger={confirm?.danger}
        busy={confirmBusy}
        onCancel={() => !confirmBusy && setConfirm(null)}
        onConfirm={() => void confirmRun()}
      />
    </Card>
  );
}
