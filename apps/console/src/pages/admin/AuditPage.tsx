// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** Audit trail + usage accounting with server-side filters. */
import { useEffect, useState } from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { Activity, AlertTriangle, CheckCircle2, Copy, Download, Filter, Lock, ScrollText, ShieldCheck } from 'lucide-react';
import { api } from '../../lib/api';
import { formatApiError } from '../../lib/httpClient';
import { useAdminLang, useAdminT } from '../../lib/i18n-context';
import { can } from '../../lib/rbac';
import { formatNumber, relativeTime } from '../../lib/format';
import { useAuthStore } from '../../stores/authStore';
import { useToastStore } from '../../stores/toastStore';
import {
  Button, Card, CardHeader, EmptyState, KpiCard, Pill, Skeleton,
  TableShell, Thead, Th, Td, Tr, inputClassName, selectClassName,
} from '../../components/ui';
import type { AuditEntryDto, DatasetDto } from '../../types';

interface AuditResponse {
  items?: AuditEntryDto[];
  total?: number;
}
interface UsageResponse {
  totals?: { requests?: number; errors?: number };
  window?: string;
}

interface AuditSearch {
  action?: string;
  actor?: string;
  datasetId?: string;
  pluginId?: string;
  offset?: number;
}

function useAuditSearch(): AuditSearch {
  try {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    return useSearch({ from: '/admin/audit' }) as AuditSearch;
  } catch {
    return {};
  }
}

function useAuditNavigate(): ReturnType<typeof useNavigate> {
  let raw: ReturnType<typeof useNavigate> | null = null;
  try {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    raw = useNavigate();
  } catch {
    raw = null;
  }
  if (!raw) return (() => {}) as unknown as ReturnType<typeof useNavigate>;
  return ((opts: Parameters<ReturnType<typeof useNavigate>>[0]) => {
    try {
      return (raw as ReturnType<typeof useNavigate>)(opts);
    } catch {
      /* no router outside the shell (tests) — ignore URL sync */
    }
  }) as unknown as ReturnType<typeof useNavigate>;
}

export function AuditPage() {
  const context = useAuthStore((state) => state.context);
  const push = useToastStore((state) => state.push);
  const lang = useAdminLang();
  const t = useAdminT();
  const readable = can(context, 'audit:read');
  const search = useAuditSearch();
  const navigate = useAuditNavigate();

  // Draft filter inputs are committed via "Apply filters" so typing never floods the API.
  const [draftAction, setDraftAction] = useState(search.action ?? '');
  const [draftActor, setDraftActor] = useState(search.actor ?? '');
  const [draftDatasetId, setDraftDatasetId] = useState(search.datasetId ?? '');
  const [draftPluginId, setDraftPluginId] = useState(search.pluginId ?? '');

  const [appliedAction, setAppliedAction] = useState((search.action ?? '').trim());
  const [appliedActor, setAppliedActor] = useState((search.actor ?? '').trim());
  const [appliedDatasetId, setAppliedDatasetId] = useState((search.datasetId ?? '').trim());
  const [appliedPluginId, setAppliedPluginId] = useState((search.pluginId ?? '').trim());
  const [offset, setOffset] = useState<number>(search.offset ?? 0);
  const [digestInfo, setDigestInfo] = useState<{ hash: string; count: number; computedAt: string } | null>(null);
  const [digestError, setDigestError] = useState<string | null>(null);
  const [chainVerify, setChainVerify] = useState<{ valid: boolean; checked: number; headHash?: string; brokenIndex?: number } | null>(null);
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [snapshotDatasetId, setSnapshotDatasetId] = useState('');
  const [snapshotReason, setSnapshotReason] = useState('');
  const [snapshotBusy, setSnapshotBusy] = useState(false);

  useEffect(() => {
    if (
      (search.action ?? '') === appliedAction &&
      (search.actor ?? '') === appliedActor &&
      (search.datasetId ?? '') === appliedDatasetId &&
      (search.pluginId ?? '') === appliedPluginId &&
      (search.offset ?? 0) === offset
    ) {
      return;
    }
    void navigate({
      to: '/admin/audit',
      search: (prev) => ({
        ...prev,
        action: appliedAction || undefined,
        actor: appliedActor || undefined,
        datasetId: appliedDatasetId || undefined,
        pluginId: appliedPluginId || undefined,
        offset: offset || undefined,
      }),
      replace: true,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appliedAction, appliedActor, appliedDatasetId, appliedPluginId, offset]);

  useEffect(() => {
    setDigestInfo(null);
    setDigestError(null);
  }, [appliedAction, appliedActor, appliedDatasetId, appliedPluginId, offset]);

  const query = new URLSearchParams({ limit: '100', offset: String(offset) });
  if (appliedAction) query.set('action', appliedAction);
  if (appliedActor) query.set('actor', appliedActor);
  if (appliedDatasetId) query.set('datasetId', appliedDatasetId);
  if (appliedPluginId) query.set('pluginId', appliedPluginId);

  const audit = useQuery({
    queryKey: ['audit', appliedAction, appliedActor, appliedDatasetId, appliedPluginId, offset],
    enabled: readable,
    queryFn: () => api.get<AuditResponse>(`/v1/capabilities/audit?${query.toString()}`),
    retry: false,
  });
  const usage = useQuery({
    queryKey: ['usage'],
    enabled: readable,
    queryFn: () => api.get<UsageResponse>('/v1/capabilities/usage'),
    retry: false,
  });
  const datasets = useQuery({
    queryKey: ['audit', 'datasets'],
    enabled: readable,
    queryFn: () => api.get<DatasetDto[]>('/v1/capabilities/datasets?limit=100'),
    retry: false,
  });
  const datasetList = datasets.data ?? [];
  const activeSnapshotDataset = snapshotDatasetId || datasetList[0]?.id || '';
  const snapshots = useQuery({
    queryKey: ['audit', 'snapshots', activeSnapshotDataset],
    enabled: readable && Boolean(activeSnapshotDataset),
    queryFn: () =>
      api.get<{ items?: Array<{ id: string; datasetId: string; version?: number; rowCount?: number; recordCount?: number; archiveComplete?: boolean; truncated?: boolean; snapshotHash?: string; sha256?: string; para?: string; reason?: string; createdAt?: string; createdBy?: string }> }>(
        `/v1/capabilities/datasets/${encodeURIComponent(activeSnapshotDataset)}/snapshots`,
      ),
    retry: false,
  });

  const verifyServerHashChain = async () => {
    if (verifyBusy) return;
    setVerifyBusy(true);
    try {
      const res = await api.get<{ valid: boolean; checked: number; headHash?: string; brokenIndex?: number }>(
        '/v1/capabilities/audit/verify',
      );
      setChainVerify(res);
      push(
        res.valid
          ? t(`Chuỗi SHA-256 hợp lệ (${res.checked} bản ghi).`, `Audit hash-chain valid (${res.checked} entries).`)
          : t(`Phát hiện đứt gãy chuỗi băm tại vị trí ${res.brokenIndex ?? 0}!`, 'Audit hash-chain broken!'),
        res.valid ? 'ok' : 'bad',
      );
    } catch (failure) {
      push(formatApiError(failure, t('Không thể xác minh chuỗi băm trên server.', 'Server chain verification failed.')), 'bad');
    } finally {
      setVerifyBusy(false);
    }
  };

  const downloadSnapshot = async (id: string) => {
    try {
      const path = `/v1/capabilities/datasets/${encodeURIComponent(activeSnapshotDataset)}/snapshots/${encodeURIComponent(id)}/content`;
      const blob = await api.get<Blob>(path, { responseType: 'blob' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `snapshot-${id}.json`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      push(formatApiError(error, t('Không thể tải bản chụp đầy đủ.', 'Full snapshot download failed.')), 'bad');
    }
  };

  const exportSignedAudit = async (format: 'json' | 'csv') => {
    try {
      const content = await api.get<unknown>(`/v1/capabilities/audit/export?format=${format}`);
      const text = typeof content === 'string' ? content : JSON.stringify(content, null, 2);
      const blob = new Blob([text], { type: format === 'csv' ? 'text/csv' : 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `synapsedx-audit.${format}`;
      link.click();
      URL.revokeObjectURL(url);
      push(t(`Đã tải xuống nhật ký kiểm toán (${format.toUpperCase()}).`, `Exported audit log (${format.toUpperCase()}).`));
    } catch (failure) {
      push(formatApiError(failure, t('Không thể xuất nhật ký kiểm toán.', 'Audit export failed.')), 'bad');
    }
  };

  const createSnapshot = async () => {
    if (!activeSnapshotDataset || snapshotBusy) return;
    setSnapshotBusy(true);
    try {
      await api.post(`/v1/capabilities/datasets/${encodeURIComponent(activeSnapshotDataset)}/snapshot`, {
        ...(snapshotReason.trim() ? { reason: snapshotReason.trim() } : {}),
      });
      setSnapshotReason('');
      void snapshots.refetch();
      push(t('Đã đóng băng Legal Snapshot bất biến kèm SHA-256!', 'Immutable Legal Snapshot sealed with SHA-256!'));
    } catch (failure) {
      push(formatApiError(failure, t('Không thể tạo Legal Snapshot.', 'Snapshot failed.')), 'bad');
    } finally {
      setSnapshotBusy(false);
    }
  };

  if (!readable) {
    return (
      <Card className="p-6">
        <p className="text-sm font-semibold text-red-700 dark:text-red-300">
          {t('Vai trò hiện tại không có quyền xem nhật ký kiểm toán.', 'Your role cannot read the audit trail.')}
        </p>
      </Card>
    );
  }

  const items = audit.data?.items ?? [];
  const usageFailed = usage.isError;
  const totals = usage.data?.totals ?? {};
  const usageWindow = usageFailed ? '—' : usage.data?.window || 'current';
  const hasFilters = Boolean(appliedAction || appliedActor || appliedDatasetId || appliedPluginId || draftAction || draftActor || draftDatasetId || draftPluginId);

  const computeFingerprint = async () => {
    setDigestError(null);
    if (typeof window === 'undefined' || !window.crypto?.subtle) {
      setDigestError(
        t(
          'Trình duyệt chỉ hỗ trợ tính mã băm SHA-256 trên kết nối HTTPS hoặc localhost.',
          'SHA-256 hashing requires a secure HTTPS or localhost origin.',
        ),
      );
      return;
    }
    try {
      const payload = JSON.stringify(
        items.map((item) => ({
          id: item.id,
          at: item.at,
          actor: item.actor,
          action: item.action,
          datasetId: item.datasetId,
          recordId: item.recordId,
        })),
      );
      const bytes = new TextEncoder().encode(payload);
      const buf = await window.crypto.subtle.digest('SHA-256', bytes);
      const hex = Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
      setDigestInfo({
        hash: hex,
        count: items.length,
        computedAt: new Date().toLocaleTimeString(lang === 'vi' ? 'vi-VN' : 'en-GB'),
      });
    } catch {
      setDigestError(t('Không thể tính mã băm SHA-256.', 'Could not compute the SHA-256 fingerprint.'));
    }
  };

  return (
    <div className="space-y-6">
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label={t('Số liệu kiểm toán', 'Audit metrics')}>
        <KpiCard label={t('Bản ghi kiểm toán', 'Audit entries')} value={formatNumber(audit.data?.total || items.length)} icon={<ScrollText size={18} aria-hidden="true" />} />
        <KpiCard label={t('Yêu cầu API', 'API requests')} value={usageFailed ? '—' : formatNumber(totals.requests || 0)} icon={<Activity size={18} aria-hidden="true" />} />
        <KpiCard label={t('Lỗi sử dụng', 'Usage errors')} value={usageFailed ? '—' : formatNumber(totals.errors || 0)} icon={<AlertTriangle size={18} aria-hidden="true" />} />
        <KpiCard label={t('Chu kỳ thống kê', 'Usage window')} value={usageWindow} icon={<Filter size={18} aria-hidden="true" />} />
      </section>

      {usageFailed ? (
        <p role="alert" className="text-sm font-medium text-red-700 dark:text-red-300">
          {t('Không tải được thống kê sử dụng:', 'Usage could not be loaded:')} {formatApiError(usage.error)}{' '}
          <button type="button" className="font-semibold underline" onClick={() => void usage.refetch()}>{t('Thử lại', 'Retry')}</button>
        </p>
      ) : null}

      <Card className="overflow-hidden">
        <CardHeader
          eyebrow={t('QUẢN TRỊ · SỔ CÁI KIỂM TOÁN', 'GOVERNANCE · AUDIT LEDGER')}
          title={t('Nhật ký kiểm toán thay đổi', 'Mutation audit log')}
          description={t(
            'Nhật ký các thay đổi hệ thống. Có thể tạo mã băm SHA-256 cho lô bản ghi đang hiển thị.',
            'Recorded mutation ledger. Compute a batch SHA-256 fingerprint over the visible entries.',
          )}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="primary"
                disabled={verifyBusy}
                onClick={() => void verifyServerHashChain()}
              >
                <ShieldCheck size={14} aria-hidden="true" /> {verifyBusy ? t('Đang xác minh…', 'Verifying…') : t('Xác minh chuỗi SHA-256 Server', 'Verify Hash-Chain')}
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => void exportSignedAudit('csv')}
              >
                <Download size={14} aria-hidden="true" /> Export CSV
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={!items.length}
                onClick={() => void computeFingerprint()}
              >
                <ShieldCheck size={14} aria-hidden="true" /> {t('Hash lô này', 'Batch SHA-256')}
              </Button>
            </div>
          }
        />
        {chainVerify ? (
          <div
            className={`mx-5 mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-xs ${
              chainVerify.valid
                ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200'
                : 'border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200'
            }`}
          >
            <span className="font-semibold">
              {chainVerify.valid
                ? `Hash-Chain Toàn vẹn (${chainVerify.checked} bản ghi liên kết SHA-256 hợp lệ)`
                : `CẢNH BÁO: Đứt gãy chuỗi băm tại entry #${chainVerify.brokenIndex ?? 0}`}
            </span>
            {chainVerify.headHash ? (
              <span className="font-mono text-[11px]">Head: {chainVerify.headHash.slice(0, 18)}…</span>
            ) : null}
          </div>
        ) : null}
        {digestError ? (
          <p role="alert" className="mx-5 mt-3 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300">
            {digestError}
          </p>
        ) : null}
        {digestInfo ? (
          <div className="mx-5 mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2 text-xs text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <CheckCircle2 size={14} aria-hidden="true" />
              {t(
                `Đã tạo mã băm SHA-256 cho ${digestInfo.count} bản ghi lúc ${digestInfo.computedAt}`,
                `Batch SHA-256 fingerprint for ${digestInfo.count} entries at ${digestInfo.computedAt}`,
              )}
            </span>
            <div className="flex items-center gap-2">
              <span className="font-mono text-[11px]" title={digestInfo.hash}>
                SHA-256: {digestInfo.hash.slice(0, 16)}…{digestInfo.hash.slice(-12)}
              </span>
              <button
                type="button"
                aria-label={t('Sao chép mã SHA-256', 'Copy SHA-256 fingerprint')}
                className="inline-flex h-6 w-6 items-center justify-center rounded hover:bg-emerald-200/60 dark:hover:bg-emerald-900/50"
                onClick={() => {
                  void navigator.clipboard?.writeText(digestInfo.hash).then(
                    () => push(t('Đã sao chép mã SHA-256.', 'SHA-256 fingerprint copied.')),
                    () => push(t('Không thể truy cập clipboard.', 'Clipboard unavailable.'), 'warn'),
                  );
                }}
              >
                <Copy size={12} aria-hidden="true" />
              </button>
            </div>
          </div>
        ) : null}
        <form
          className="flex flex-wrap items-center gap-2 border-b border-dx-line px-5 py-3"
          onSubmit={(event) => {
            event.preventDefault();
            setAppliedAction(draftAction.trim());
            setAppliedActor(draftActor.trim());
            setAppliedDatasetId(draftDatasetId.trim());
            setAppliedPluginId(draftPluginId.trim());
            setOffset(0);
          }}
        >
          <input className={`${inputClassName} max-w-44`} name="action" placeholder={t('Hành động (vd: dataset.review)', 'Action (e.g. dataset.review)')} aria-label="Filter by action" value={draftAction} onChange={(event) => setDraftAction(event.target.value)} />
          <input className={`${inputClassName} max-w-40`} name="actor" placeholder={t('Người thực hiện', 'Actor')} aria-label="Filter by actor" value={draftActor} onChange={(event) => setDraftActor(event.target.value)} />
          <input className={`${inputClassName} max-w-40`} name="datasetId" placeholder="Dataset id" aria-label="Filter by dataset id" value={draftDatasetId} onChange={(event) => setDraftDatasetId(event.target.value)} />
          <input className={`${inputClassName} max-w-40`} name="pluginId" placeholder="Plugin id" aria-label="Filter by plugin id" value={draftPluginId} onChange={(event) => setDraftPluginId(event.target.value)} />
          <Button type="submit" variant="ghost">{t('Áp dụng bộ lọc', 'Apply filters')}</Button>
          {hasFilters ? (
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setDraftAction('');
                setDraftActor('');
                setDraftDatasetId('');
                setDraftPluginId('');
                setAppliedAction('');
                setAppliedActor('');
                setAppliedDatasetId('');
                setAppliedPluginId('');
                setOffset(0);
              }}
            >
              {t('Xóa lọc', 'Clear filters')}
            </Button>
          ) : null}
        </form>

        {audit.isLoading ? (
          <div className="grid gap-3 px-5 py-6">
            {Array.from({ length: 4 }).map((_, index) => (
              <Skeleton key={index} className="h-12 w-full rounded-xl" />
            ))}
          </div>
        ) : audit.isError ? (
          <div className="px-5 py-8">
            <EmptyState
              title={t('Không tải được nhật ký kiểm toán', 'The audit trail could not be loaded')}
              message={formatApiError(audit.error)}
              action={<Button variant="primary" onClick={() => void audit.refetch()}>{t('Thử lại', 'Retry')}</Button>}
            />
          </div>
        ) : items.length === 0 ? (
          <div className="px-5 py-8">
            <EmptyState
              title={t('Không có bản ghi kiểm toán nào khớp bộ lọc', 'No audit entries match these filters')}
              message={t('Mọi thao tác ghi đều được lưu kèm người thực hiện, hành động và mã theo dõi.', 'Every mutation is recorded with actor, action and correlation id.')}
            />
          </div>
        ) : (
          <TableShell>
            <Thead>
              <Th>{t('Thời gian', 'When')}</Th>
              <Th>{t('Người thực hiện', 'Actor')}</Th>
              <Th>{t('Hành động', 'Action')}</Th>
              <Th>{t('Bộ dữ liệu', 'Dataset')}</Th>
              <Th>{t('Bản ghi', 'Record')}</Th>
              <Th>{t('Mã theo dõi', 'Correlation')}</Th>
            </Thead>
            <tbody>
              {items.map((item) => (
                <Tr key={item.id}>
                  <Td className="font-mono text-xs text-dx-muted">{relativeTime(item.at)}</Td>
                  <Td>{item.actor || '—'}</Td>
                  <Td><span className="rounded-md bg-dx-subtle px-2 py-0.5 font-mono text-xs text-dx-fg">{item.action || '—'}</span></Td>
                  <Td className="font-mono text-xs">{item.datasetId || '—'}</Td>
                  <Td className="font-mono text-xs">{item.recordId || '—'}</Td>
                  <Td className="font-mono text-xs text-dx-muted">{item.correlationId || '—'}</Td>
                </Tr>
              ))}
            </tbody>
          </TableShell>
        )}
        {!audit.isLoading && !audit.isError && (audit.data?.total ?? items.length) > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-dx-line px-5 py-3 text-xs text-dx-muted">
            <span>
              {t('Hiển thị', 'Showing')} {offset + 1}–{Math.min(offset + 100, audit.data?.total ?? items.length)} {t('trên', 'of')} {audit.data?.total ?? items.length}
            </span>
            <div className="flex gap-2">
              <Button variant="ghost" disabled={offset === 0 || audit.isFetching} onClick={() => setOffset((current) => Math.max(0, current - 100))}>{t('Trước', 'Previous')}</Button>
              <Button variant="ghost" disabled={offset + 100 >= (audit.data?.total ?? items.length) || audit.isFetching} onClick={() => setOffset((current) => current + 100)}>{t('Tiếp', 'Next')}</Button>
            </div>
          </div>
        ) : null}
      </Card>

      {/* Immutable Dataset Legal Snapshots (Cold Data Governance) */}
      <Card className="overflow-hidden">
        <CardHeader
          eyebrow="COLD DATA GOVERNANCE · LEGAL SNAPSHOTS"
          title={t('Ảnh chụp pháp lý dữ liệu bất biến (Immutable Snapshots)', 'Immutable Dataset Legal Snapshots')}
          description={t(
            'Đóng băng toàn bộ bản ghi và băm SHA-256 phục vụ đối soát pháp lý và kiểm toán dữ liệu nguội.',
            'Freeze all dataset records with cryptographic SHA-256 digests for cold-data legal compliance.',
          )}
        />
        <div className="flex flex-wrap items-center gap-2 border-b border-dx-line px-5 py-3">
          <select
            aria-label="Dataset cho Snapshot"
            className={`${selectClassName} max-w-xs`}
            value={activeSnapshotDataset}
            onChange={(e) => setSnapshotDatasetId(e.target.value)}
          >
            {datasetList.map((ds) => (
              <option key={ds.id} value={ds.id}>
                {ds.name || ds.id}
              </option>
            ))}
          </select>
          <input
            className={`${inputClassName} max-w-sm`}
            value={snapshotReason}
            onChange={(e) => setSnapshotReason(e.target.value)}
            placeholder="Lý do niêm phong (vd: Chốt sổ kiểm toán Q4/2026)"
          />
          <Button variant="primary" disabled={!activeSnapshotDataset || snapshotBusy} onClick={() => void createSnapshot()}>
            <Lock size={14} aria-hidden="true" /> {snapshotBusy ? 'Đang niêm phong…' : 'Niêm phong Snapshot mới'}
          </Button>
        </div>
        {(snapshots.data?.items ?? []).length === 0 ? (
          <div className="px-5 py-6 text-xs text-dx-muted">
            Chưa có Legal Snapshot nào cho bộ dữ liệu đang chọn.
          </div>
        ) : (
          <TableShell>
            <Thead>
              <Th>ID</Th>
              <Th>Version</Th>
              <Th>Bản ghi</Th>
              <Th>SHA-256 Digest</Th>
              <Th>Lý do</Th>
              <Th>Thời điểm</Th>
            </Thead>
            <tbody>
              {(snapshots.data?.items ?? []).map((snap) => {
                const count = snap.rowCount ?? snap.recordCount ?? 0;
                const digest = snap.snapshotHash ?? snap.sha256 ?? '';
                return (
                <Tr key={snap.id}>
                  <Td className="font-mono text-xs">{snap.id.slice(0, 12)}</Td>
                  <Td className="font-mono text-xs">v{snap.version ?? 1} · [{(snap.para || 'archive').toUpperCase()}]</Td>
                  <Td className="font-mono text-xs">{count}</Td>
                  <Td className="font-mono text-xs text-emerald-700 dark:text-emerald-300">
                    {digest ? `${digest.slice(0, 16)}…` : '—'}
                  </Td>
                  <Td className="text-xs">{snap.reason || '—'}</Td>
                  <Td className="text-xs text-dx-muted">
                    <div className="flex items-center gap-1.5">
                      {snap.truncated && !snap.archiveComplete
                        ? <Pill tone="warn">{t('Bản cũ lưu một phần', 'Partial legacy snapshot')}</Pill>
                        : <Button variant="ghost" onClick={() => void downloadSnapshot(snap.id)}>
                            <Download size={14} /> {t('Tải bản chụp', 'Download snapshot')}
                          </Button>}
                      <span>{relativeTime(snap.createdAt)}</span>
                    </div>
                  </Td>
                </Tr>
                );
              })}
            </tbody>
          </TableShell>
        )}
      </Card>
    </div>
  );
}
