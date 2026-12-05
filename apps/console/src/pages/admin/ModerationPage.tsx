// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** Publication moderation: review queue with single and bulk decisions. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, X, Scale } from 'lucide-react';
import { api } from '../../lib/api';
import { formatApiError } from '../../lib/httpClient';
import { useAdminT } from '../../lib/i18n-context';
import { can } from '../../lib/rbac';
import { relativeTime, statusLabel, statusTone } from '../../lib/format';
import { useAuthStore } from '../../stores/authStore';
import { useToastStore } from '../../stores/toastStore';
import {
  Button,
  Card,
  CardHeader,
  EmptyState,
  Field,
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
import { Modal, ModalError } from '../../components/Modal';
import type { DatasetDto } from '../../types';
import { cn } from '../../lib/utils';

const STATUS_TABS = ['pending', 'approved', 'rejected', 'all'] as const;
type ReviewStatus = (typeof STATUS_TABS)[number];

interface ReviewQueue {
  items?: DatasetDto[];
  total?: number;
}

function ReviewDecisionModal({
  dataset,
  decision,
  onClose,
  onDone,
}: {
  dataset: DatasetDto | null;
  decision: 'approve' | 'reject' | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const push = useToastStore((state) => state.push);
  const t = useAdminT();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rejecting = decision === 'reject';

  useEffect(() => {
    setNote('');
    setError(null);
  }, [dataset, decision]);

  if (!dataset || !decision) return null;

  const submit = async () => {
    if (busy) return;
    const trimmed = note.trim();
    if (rejecting && trimmed.length < 3) {
      setError(t('Vui lòng nhập lý do từ chối tối thiểu 3 ký tự.', 'Enter a rejection reason of at least 3 characters.'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.post(
        `/v1/capabilities/management/datasets/${encodeURIComponent(dataset.id)}/${decision}`,
        trimmed ? { note: trimmed } : {},
      );
      push(
        rejecting
          ? t('Đã từ chối bộ dữ liệu kèm ghi chú.', 'Dataset rejected with a review note.')
          : t('Đã phê duyệt bộ dữ liệu.', 'Dataset approved.'),
      );
      onDone();
      onClose();
    } catch (failure) {
      setError(formatApiError(failure, t('Không thể ghi nhận quyết định kiểm duyệt.', 'The review decision could not be recorded.')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={Boolean(dataset)}
      onClose={() => { if (!busy) onClose(); }}
      dismissible={!busy}
      title={
        rejecting
          ? t(`Từ chối ${dataset.name || dataset.id}`, `Reject ${dataset.name || dataset.id}`)
          : t(`Phê duyệt ${dataset.name || dataset.id}`, `Approve ${dataset.name || dataset.id}`)
      }
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>{t('Hủy', 'Cancel')}</Button>
          <Button variant={rejecting ? 'danger' : 'primary'} onClick={() => void submit()} disabled={busy}>
            {busy
              ? rejecting ? t('Đang từ chối…', 'Rejecting…') : t('Đang duyệt…', 'Approving…')
              : rejecting ? t('Từ chối bộ dữ liệu', 'Reject dataset') : t('Phê duyệt bộ dữ liệu', 'Approve dataset')}
          </Button>
        </>
      }
    >
      <p className="text-sm leading-6 text-dx-muted">
        {rejecting
          ? t('Người vận hành sẽ thấy ghi chú này và có thể chỉnh sửa trước khi gửi lại.', 'The operator will see this note and can revise the dataset before resubmitting it.')
          : t('Phê duyệt sẽ ghi nhận quyết định kiểm duyệt. Người vận hành vẫn chịu trách nhiệm xuất bản.', 'Approval records the review decision. An operator still owns the publish action.')}
      </p>
      <div className="mt-3">
        <Field label={rejecting ? t('Lý do (tối thiểu 3 ký tự)', 'Reason (minimum 3 characters)') : t('Ghi chú kiểm duyệt', 'Review note')} required={rejecting}>
          <textarea className={inputClassName} rows={4} value={note} onChange={(event) => setNote(event.target.value)} />
        </Field>
      </div>
      <div className="mt-3"><ModalError message={error} /></div>
    </Modal>
  );
}

export function ModerationPage() {
  const context = useAuthStore((state) => state.context);
  const queryClient = useQueryClient();
  const push = useToastStore((state) => state.push);
  const t = useAdminT();
  const search = useSearch({ from: '/admin/moderation' });
  const navigate = useNavigate();
  const initialSearchRef = useRef(search);
  const initialStatus: ReviewStatus = (STATUS_TABS as readonly string[]).includes(
    initialSearchRef.current.status ?? '',
  )
    ? (initialSearchRef.current.status as ReviewStatus)
    : 'pending';
  const [status, setStatus] = useState<ReviewStatus>(initialStatus);
  const [offset, setOffset] = useState<number>(initialSearchRef.current.offset ?? 0);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [decisionFor, setDecisionFor] = useState<DatasetDto | null>(null);
  const [decision, setDecision] = useState<'approve' | 'reject' | null>(null);
  const [bulkDecision, setBulkDecision] = useState<'approve' | 'reject' | null>(null);
  const [bulkNote, setBulkNote] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkError, setBulkError] = useState<string | null>(null);

  const readable = can(context, 'moderation:read');
  const canDecide = status === 'pending' && can(context, 'moderation:write');

  const queue = useQuery({
    queryKey: ['review-queue', status, offset],
    enabled: readable,
    queryFn: () => api.get<ReviewQueue>(`/v1/capabilities/management/review-queue?status=${encodeURIComponent(status)}&limit=100&offset=${offset}`),
    retry: false,
  });
  const items = queue.data?.items ?? [];

  const itemKey = items.map((item) => item.id).join(',');
  useEffect(() => {
    setSelected(new Set());
  }, [status, itemKey]);

  useEffect(() => {
    if (search.status === status && (search.offset ?? 0) === offset) return;
    void navigate({
      to: '/admin/moderation',
      search: { status, offset: offset || undefined },
      replace: true,
    });
  }, [navigate, search.status, search.offset, status, offset]);

  const selectedInView = useMemo(
    () => items.filter((item) => selected.has(item.id)),
    [items, selected],
  );

  if (!readable) {
    return (
      <Card className="p-6">
        <p className="text-sm font-semibold text-red-700 dark:text-red-300">
          {t('Vai trò hiện tại không có quyền mở hàng đợi kiểm duyệt.', 'Your role cannot open the review queue.')}
        </p>
      </Card>
    );
  }

  const done = () => {
    setSelected(new Set());
    void queryClient.invalidateQueries({ queryKey: ['review-queue'] });
    void queryClient.invalidateQueries({ queryKey: ['datasets'] });
    void queryClient.invalidateQueries({ queryKey: ['management/summary'] });
  };

  const toggleAll = (checked: boolean) => {
    setSelected(checked ? new Set(items.map((item) => item.id)) : new Set());
  };
  const toggleOne = (id: string, checked: boolean) => {
    setSelected((current) => {
      const next = new Set(current);
      if (checked) next.add(id); else next.delete(id);
      return next;
    });
  };

  const runBulk = async () => {
    if (bulkBusy) return;
    const ids = selectedInView.map((item) => item.id);
    if (!bulkDecision || ids.length === 0) return;
    const note = bulkNote.trim();
    if (bulkDecision === 'reject' && note.length < 3) {
      setBulkError(t('Vui lòng nhập lý do từ chối tối thiểu 3 ký tự.', 'Enter a rejection reason of at least 3 characters.'));
      return;
    }
    setBulkBusy(true);
    setBulkError(null);
    let ok = 0;
    const errors: string[] = [];
    for (const id of ids) {
      try {
        await api.post(`/v1/capabilities/management/datasets/${encodeURIComponent(id)}/${bulkDecision}`, note ? { note } : {});
        ok += 1;
      } catch (failure) {
        errors.push(`${id}: ${formatApiError(failure, t('thất bại', 'failed'))}`);
      }
    }
    setBulkBusy(false);
    push(
      `${ok} dataset(s) ${bulkDecision === 'reject' ? 'rejected' : 'approved'}${errors.length ? `; ${errors.length} failed` : ''}.`,
      errors.length ? 'warn' : 'ok',
    );
    if (errors.length > 0) {
      setBulkError(errors.join(' · '));
      void queryClient.invalidateQueries({ queryKey: ['review-queue'] });
      void queryClient.invalidateQueries({ queryKey: ['datasets'] });
      void queryClient.invalidateQueries({ queryKey: ['management/summary'] });
      return;
    }
    setBulkDecision(null);
    setBulkNote('');
    done();
  };

  return (
    <Card>
      <CardHeader
        eyebrow={t('KIỂM DUYỆT CHÉO', 'PEER REVIEW')}
        title={t('Kiểm duyệt xuất bản', 'Publication moderation')}
        description={t(
          'Người vận hành gửi bản nháp công khai; kiểm duyệt viên phê duyệt hoặc từ chối metadata trước khi xuất bản.',
          'Operators submit public drafts; moderators approve or reject the metadata. Publication remains an operator action.',
        )}
      />
      <div className="flex flex-wrap items-center gap-2 border-b border-dx-line px-5 py-3">
        <div className="flex items-center gap-1 rounded-xl bg-dx-subtle p-1" role="group" aria-label={t('Bộ lọc trạng thái kiểm duyệt', 'Review lanes')}>
          {STATUS_TABS.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={status === value}
              data-action="review-tab"
              data-id={value}
              onClick={() => { setStatus(value); setOffset(0); }}
              className={cn(
                'rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors',
                status === value ? 'bg-dx-surface text-dx-fg shadow-sm' : 'text-dx-muted hover:text-dx-fg',
              )}
            >
              {value === 'all' ? t('Tất cả', 'All') : statusLabel(value).replace(' review', '')}
            </button>
          ))}
        </div>
        {canDecide ? (
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-dx-fg">
              <input
                type="checkbox"
                aria-label={t('Chọn tất cả', 'Select all')}
                data-review-all
                className="h-4 w-4 accent-blue-600"
                checked={items.length > 0 && selectedInView.length === items.length}
                onChange={(event) => toggleAll(event.target.checked)}
              />
              {t('Chọn tất cả', 'Select all')}
            </label>
            <span className="text-xs text-dx-muted">
              {selectedInView.length} {t('đã chọn', 'selected')}
            </span>
            <SmallButton
              variant="primary"
              data-action="bulk-review"
              data-id="approve"
              disabled={!selectedInView.length}
              onClick={() => { setBulkDecision('approve'); setBulkNote(''); setBulkError(null); }}
            >
              <Check size={14} aria-hidden="true" /> {t('Duyệt mục đã chọn', 'Approve selected')}
            </SmallButton>
            <SmallButton
              variant="danger"
              data-action="bulk-review"
              data-id="reject"
              disabled={!selectedInView.length}
              onClick={() => { setBulkDecision('reject'); setBulkNote(''); setBulkError(null); }}
            >
              <X size={14} aria-hidden="true" /> {t('Từ chối mục đã chọn', 'Reject selected')}
            </SmallButton>
          </div>
        ) : null}
      </div>

      {queue.isLoading ? (
        <div className="grid gap-3 px-5 py-6">
          {Array.from({ length: 3 }).map((_, index) => (
            <Skeleton key={index} className="h-12 w-full rounded-xl" />
          ))}
        </div>
      ) : queue.isError ? (
        <div className="px-5 py-8">
          <EmptyState
            title={t('Không tải được hàng đợi kiểm duyệt', 'The review queue could not be loaded')}
            message={formatApiError(queue.error)}
            action={<Button variant="primary" onClick={() => void queue.refetch()}>{t('Thử lại', 'Retry')}</Button>}
          />
        </div>
      ) : items.length === 0 ? (
        <div className="px-5 py-8">
          <EmptyState
            icon={<Scale size={26} aria-hidden="true" />}
            title={t('Không có bộ dữ liệu nào trong mục này', 'No datasets in this review lane')}
            message={t('Các bộ dữ liệu được gửi duyệt sẽ hiển thị tại đây.', 'Submissions appear here as soon as operators request review.')}
          />
        </div>
      ) : (
        <TableShell>
          <Thead>
            {canDecide ? <Th><span className="sr-only">{t('Chọn', 'Select')}</span></Th> : null}
            <Th>{t('Bộ dữ liệu', 'Dataset')}</Th>
            <Th>{t('Trạng thái', 'Status')}</Th>
            <Th>{t('Kiểm duyệt', 'Review')}</Th>
            <Th>{t('Gửi lúc', 'Submitted')}</Th>
            <Th>{t('Ghi chú', 'Note')}</Th>
            <Th>{t('Thao tác', 'Actions')}</Th>
          </Thead>
          <tbody>
            {items.map((dataset) => (
              <Tr key={dataset.id}>
                {canDecide ? (
                  <Td>
                    <input
                      type="checkbox"
                      data-review-select={dataset.id}
                      aria-label={`Select ${dataset.name || dataset.id}`}
                      className="h-4 w-4 accent-blue-600"
                      checked={selected.has(dataset.id)}
                      onChange={(event) => toggleOne(dataset.id, event.target.checked)}
                    />
                  </Td>
                ) : null}
                <Td>
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-dx-fg">{dataset.name || dataset.id}</p>
                    <p className="font-mono text-[11px] text-dx-muted">{dataset.id}</p>
                  </div>
                </Td>
                <Td><Pill tone={statusTone(dataset.status)}>{statusLabel(dataset.status)}</Pill></Td>
                <Td><Pill tone={statusTone(dataset.reviewStatus)}>{statusLabel(dataset.reviewStatus)}</Pill></Td>
                <Td className="font-mono text-xs text-dx-muted">{relativeTime(dataset.reviewSubmittedAt)}</Td>
                <Td className="max-w-48 truncate text-xs text-dx-muted">{dataset.reviewNote || '—'}</Td>
                <Td>
                  <div className="flex items-center gap-2">
                    {canDecide ? (
                      <>
                        <SmallButton
                          variant="ok"
                          data-action="approve-review"
                          onClick={() => { setDecisionFor(dataset); setDecision('approve'); }}
                        >
                          <Check size={12} aria-hidden="true" /> {t('Duyệt', 'Approve')}
                        </SmallButton>
                        <SmallButton
                          variant="danger"
                          data-action="reject-review"
                          onClick={() => { setDecisionFor(dataset); setDecision('reject'); }}
                        >
                          <X size={12} aria-hidden="true" /> {t('Từ chối', 'Reject')}
                        </SmallButton>
                      </>
                    ) : null}
                    {can(context, 'records:read') ? (
                      <Link
                        to="/admin/records"
                        search={{ dataset: dataset.id } as never}
                        className="inline-flex min-h-7 items-center px-2 py-1 text-xs font-semibold text-dx-accent hover:underline"
                      >
                        {t('Bản ghi', 'Records')}
                      </Link>
                    ) : null}
                  </div>
                </Td>
              </Tr>
            ))}
          </tbody>
        </TableShell>
      )}
      {!queue.isLoading && !queue.isError && (queue.data?.total ?? items.length) > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-dx-line px-5 py-3 text-xs text-dx-muted">
          <span>
            {t('Hiển thị', 'Showing')} {offset + 1}–{Math.min(offset + 100, queue.data?.total ?? items.length)} {t('trên', 'of')} {queue.data?.total ?? items.length}
          </span>
          <div className="flex gap-2">
            <Button variant="ghost" disabled={offset === 0 || queue.isFetching} onClick={() => setOffset((current) => Math.max(0, current - 100))}>{t('Trước', 'Previous')}</Button>
            <Button variant="ghost" disabled={offset + 100 >= (queue.data?.total ?? items.length) || queue.isFetching} onClick={() => setOffset((current) => current + 100)}>{t('Tiếp', 'Next')}</Button>
          </div>
        </div>
      ) : null}

      <ReviewDecisionModal
        dataset={decisionFor}
        decision={decision}
        onClose={() => { setDecisionFor(null); setDecision(null); }}
        onDone={done}
      />
      <Modal
        open={Boolean(bulkDecision)}
        onClose={() => { if (!bulkBusy) setBulkDecision(null); }}
        dismissible={!bulkBusy}
        title={`${bulkDecision === 'reject' ? t('Từ chối', 'Reject') : t('Phê duyệt', 'Approve')} ${selectedInView.length} ${t('bộ dữ liệu', 'dataset(s)')}`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setBulkDecision(null)} disabled={bulkBusy}>{t('Hủy', 'Cancel')}</Button>
            <Button variant={bulkDecision === 'reject' ? 'danger' : 'primary'} onClick={() => void runBulk()} disabled={bulkBusy}>
              {bulkBusy
                ? t('Đang xử lý…', 'Working…')
                : bulkDecision === 'reject'
                  ? t('Từ chối mục đã chọn', 'Reject selected')
                  : t('Duyệt mục đã chọn', 'Approve selected')}
            </Button>
          </>
        }
      >
        <p className="text-sm leading-6 text-dx-muted">
          {bulkDecision === 'reject'
            ? t('Cùng một lý do sẽ được ghi cho tất cả bộ dữ liệu đã chọn. Mục không còn ở trạng thái chờ sẽ được báo lỗi chi tiết.', 'The same reason is recorded for every selected dataset. Items that fail or are no longer pending will be reported below.')
            : t('Phê duyệt sẽ ghi nhận quyết định cho từng bộ dữ liệu trong nhật ký kiểm toán.', 'Approval records one decision per dataset and keeps the individual audit trail.')}
        </p>
        <div className="mt-3">
          <Field label={bulkDecision === 'reject' ? t('Lý do (tối thiểu 3 ký tự)', 'Reason (minimum 3 characters)') : t('Ghi chú kiểm duyệt', 'Review note')} required={bulkDecision === 'reject'}>
            <textarea className={inputClassName} rows={4} value={bulkNote} onChange={(event) => setBulkNote(event.target.value)} />
          </Field>
        </div>
        <div className="mt-3"><ModalError message={bulkError} /></div>
      </Modal>
    </Card>
  );
}
