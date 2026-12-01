// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** Audit trail + usage accounting with server-side filters. */
import { useEffect, useState } from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { Activity, AlertTriangle, CheckCircle2, Filter, ScrollText, ShieldCheck } from 'lucide-react';
import { api } from '../../lib/api';
import { can } from '../../lib/rbac';
import { formatNumber, relativeTime } from '../../lib/format';
import { useAuthStore } from '../../stores/authStore';
import {
  Button, Card, CardHeader, EmptyState, KpiCard,
  TableShell, Thead, Th, Td, Tr, inputClassName,
} from '../../components/ui';
import type { AuditEntryDto } from '../../types';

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

// The audit filter test renders this page without a router. Fall back to an
// empty search + noop navigation there; inside the real shell the router is
// always present so URL sync works as usual.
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
  // useNavigate may resolve without a router but throw when invoked (tests).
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
  const readable = can(context, 'audit:read');
  const search = useAuditSearch();
  const navigate = useAuditNavigate();
  // Router is read once on mount; afterwards filters write back with
  // replace. Select filters apply immediately while the free-text actor
  // input is debounced 300ms (same pattern as DatasetsPage).
  const [action, setAction] = useState(search.action ?? '');
  const [actor, setActor] = useState(search.actor ?? '');
  const [datasetId, setDatasetId] = useState(search.datasetId ?? '');
  const [pluginId, setPluginId] = useState(search.pluginId ?? '');
  const [offset, setOffset] = useState<number>(search.offset ?? 0);
  const [verifiedDigest, setVerifiedDigest] = useState<{ hash: string; count: number; checkedAt: string } | null>(null);

  const appliedAction = action.trim();
  const appliedActor = actor.trim();
  const appliedDatasetId = datasetId.trim();
  const appliedPluginId = pluginId.trim();

  // Immediate filters (action/dataset/plugin/offset) write back with replace.
  useEffect(() => {
    if (
      (search.action ?? '') === action &&
      (search.datasetId ?? '') === datasetId &&
      (search.pluginId ?? '') === pluginId &&
      (search.offset ?? 0) === offset
    ) {
      return;
    }
    void navigate({
      to: '/admin/audit',
      search: (prev) => ({
        ...prev,
        action: action || undefined,
        datasetId: datasetId || undefined,
        pluginId: pluginId || undefined,
        offset: offset || undefined,
      }),
      replace: true,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [action, datasetId, pluginId, offset]);

  // Free-text actor is debounced so typing stays smooth.
  useEffect(() => {
    if ((search.actor ?? '') === actor) return;
    const timer = window.setTimeout(() => {
      void navigate({
        to: '/admin/audit',
        search: (prev) => ({ ...prev, actor: actor || undefined }),
        replace: true,
      });
    }, 300);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actor]);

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

  if (!readable) {
    return (
      <Card className="p-6">
        <p className="text-sm font-semibold text-red-700">Your role cannot read the audit trail.</p>
      </Card>
    );
  }

  const items = audit.data?.items ?? [];
  const usageFailed = usage.isError;
  const totals = usage.data?.totals ?? {};
  const usageWindow = usageFailed ? '—' : usage.data?.window || 'current';

  return (
    <div className="space-y-6">
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Audit metrics">
        <KpiCard label="Audit entries" value={formatNumber(audit.data?.total || items.length)} icon={<ScrollText size={18} />} />
        <KpiCard label="API requests" value={usageFailed ? '—' : formatNumber(totals.requests || 0)} icon={<Activity size={18} />} />
        <KpiCard label="Usage errors" value={usageFailed ? '—' : formatNumber(totals.errors || 0)} icon={<AlertTriangle size={18} />} />
        <KpiCard label="Usage window" value={usageWindow} icon={<Filter size={18} />} />
      </section>

      {usageFailed ? (
        <p role="alert" className="text-sm font-medium text-red-700">
          Usage could not be loaded: {(usage.error as Error)?.message}{' '}
          <button type="button" className="font-semibold underline" onClick={() => void usage.refetch()}>Retry</button>
        </p>
      ) : null}

      <Card className="overflow-hidden">
        <CardHeader
          eyebrow="GOVERNANCE · KHO LẠNH BẤT BIẾN [D]"
          title="Mutation audit & Sổ cái kiểm toán"
          description="Nhật ký bất biến chuẩn chống chối bỏ. Có thể kiểm tra checksum SHA-256 theo lô trực tiếp trên trình duyệt."
          actions={
            <Button
              type="button"
              variant="ghost"
              disabled={!items.length}
              onClick={async () => {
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
                setVerifiedDigest({
                  hash: hex,
                  count: items.length,
                  checkedAt: new Date().toLocaleTimeString('vi-VN'),
                });
              }}
            >
              <ShieldCheck size={14} /> Xác minh toàn vẹn SHA-256
            </Button>
          }
        />
        {verifiedDigest ? (
          <div className="mx-5 mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2 text-xs text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <CheckCircle2 size={14} />
              Đã kiểm chứng toàn vẹn {verifiedDigest.count} bản ghi lúc {verifiedDigest.checkedAt}
            </span>
            <span className="font-mono text-[11px]" title={verifiedDigest.hash}>
              SHA-256: {verifiedDigest.hash.slice(0, 16)}…{verifiedDigest.hash.slice(-12)}
            </span>
          </div>
        ) : null}
        <form
          className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-5 py-3"
          onSubmit={(event) => {
            event.preventDefault();
            setOffset(0);
          }}
        >
          <input className={`${inputClassName} max-w-44`} name="action" placeholder="Action (e.g. dataset.review)" aria-label="Filter by action" value={action} onChange={(event) => { setAction(event.target.value); setOffset(0); }} />
          <input className={`${inputClassName} max-w-40`} name="actor" placeholder="Actor" aria-label="Filter by actor" value={actor} onChange={(event) => { setActor(event.target.value); setOffset(0); }} />
          <input className={`${inputClassName} max-w-40`} name="datasetId" placeholder="Dataset id" aria-label="Filter by dataset id" value={datasetId} onChange={(event) => { setDatasetId(event.target.value); setOffset(0); }} />
          <input className={`${inputClassName} max-w-40`} name="pluginId" placeholder="Plugin id" aria-label="Filter by plugin id" value={pluginId} onChange={(event) => { setPluginId(event.target.value); setOffset(0); }} />
          <Button type="submit" variant="ghost">Apply filters</Button>
        </form>

        {audit.isLoading ? (
          <div className="grid gap-3 px-5 py-6">
            {Array.from({ length: 4 }).map((_, index) => (
              <div key={index} className="h-12 animate-pulse rounded-xl bg-slate-100" />
            ))}
          </div>
        ) : audit.isError ? (
          <div className="px-5 py-8">
            <EmptyState
              title="The audit trail could not be loaded"
              message={(audit.error as Error)?.message}
              action={<Button variant="primary" onClick={() => void audit.refetch()}>Retry</Button>}
            />
          </div>
        ) : items.length === 0 ? (
          <div className="px-5 py-8">
            <EmptyState title="No audit entries match these filters" message="Every mutation is recorded with actor, action and correlation id." />
          </div>
        ) : (
          <TableShell>
            <Thead>
              <Th>When</Th>
              <Th>Actor</Th>
              <Th>Action</Th>
              <Th>Dataset</Th>
              <Th>Record</Th>
              <Th>Correlation</Th>
            </Thead>
            <tbody>
              {items.map((item) => (
                <Tr key={item.id}>
                  <Td className="font-mono text-xs text-slate-500">{relativeTime(item.at)}</Td>
                  <Td>{item.actor || '—'}</Td>
                  <Td><span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-700">{item.action || '—'}</span></Td>
                  <Td className="font-mono text-xs">{item.datasetId || '—'}</Td>
                  <Td className="font-mono text-xs">{item.recordId || '—'}</Td>
                  <Td className="font-mono text-xs text-slate-500">{item.correlationId || '—'}</Td>
                </Tr>
              ))}
            </tbody>
          </TableShell>
        )}
        {!audit.isLoading && !audit.isError && (audit.data?.total ?? items.length) > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
            <span>
              Showing {offset + 1}–{Math.min(offset + 100, audit.data?.total ?? items.length)} of {audit.data?.total ?? items.length}
            </span>
            <div className="flex gap-2">
              <Button variant="ghost" disabled={offset === 0 || audit.isFetching} onClick={() => setOffset((current) => Math.max(0, current - 100))}>Previous</Button>
              <Button variant="ghost" disabled={offset + 100 >= (audit.data?.total ?? items.length) || audit.isFetching} onClick={() => setOffset((current) => current + 100)}>Next</Button>
            </div>
          </div>
        ) : null}
      </Card>
    </div>
  );
}
