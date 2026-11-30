// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** Records pipeline: pick a dataset, browse/create/bulk-import/edit/delete records. */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Upload, RefreshCw, Trash2, Eye, Edit3 } from 'lucide-react';
import { api } from '../../lib/api';
import { can } from '../../lib/rbac';
import { relativeTime, parseJsonObject } from '../../lib/format';
import { useAuthStore } from '../../stores/authStore';
import { useToastStore } from '../../stores/toastStore';
import {
  Button,
  Card,
  CardHeader,
  ConfirmDialog,
  EmptyState,
  Field,
  Pill,
  TableShell,
  Thead,
  Th,
  Td,
  Tr,
  inputClassName,
  selectClassName,
} from '../../components/ui';
import { Modal, ModalError } from '../../components/Modal';
import {
  SemanticBadge,
  StructuredRecordView,
  summarizeCompactValue,
} from '../../components/workspaces/StructuredFieldView';
import {
  DecisionPreReviewCard,
  TicketStagePill,
  TicketWorkflowStepper,
  inferResourceFromDatasetId,
  resolveTicketFlow,
} from '../../components/workspaces/TicketWorkflowTracker';
import type { DatasetDto, RecordDto } from '../../types';

function RecordFormModal({
  open,
  dataset,
  initial,
  onClose,
  onSaved,
}: {
  open: boolean;
  dataset: DatasetDto | null;
  initial: RecordDto | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const push = useToastStore((state) => state.push);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [payload, setPayload] = useState('{}');
  const [recordId, setRecordId] = useState('');
  const [publish, setPublish] = useState(true);
  const [tab, setTab] = useState<'visual' | 'json'>(initial ? 'visual' : 'json');

  useEffect(() => {
    if (!open) return;
    setError(null);
    setRecordId(initial?.id ?? '');
    setPayload(JSON.stringify(initial?.data ?? {}, null, 2));
    setPublish(initial?.published !== false);
    setTab(initial ? 'visual' : 'json');
  }, [open, initial]);

  const parsedPreview = useMemo(() => {
    try {
      const obj = JSON.parse(payload);
      return obj && typeof obj === 'object' && !Array.isArray(obj)
        ? (obj as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  }, [payload]);
  const inferredResource = inferResourceFromDatasetId(dataset?.id);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || !dataset) return;
    let data: Record<string, unknown>;
    try {
      data = parseJsonObject(payload, 'data');
    } catch (failure) {
      setError((failure as Error).message);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (initial) {
        await api.patch(`/v1/capabilities/datasets/${encodeURIComponent(dataset.id)}/records/${encodeURIComponent(initial.id)}`, {
          data,
          ifVersion: initial.version,
          ...(dataset.status === 'published' ? { publish } : {}),
        });
        push('Record updated.');
      } else {
        const id = recordId.trim();
        await api.post(`/v1/capabilities/datasets/${encodeURIComponent(dataset.id)}/records`, {
          ...(id ? { id } : {}),
          data,
          ...(dataset.status === 'published' ? { publish } : {}),
        });
        push('Record created.');
      }
      onSaved();
      onClose();
    } catch (failure) {
      setError((failure as Error)?.message || 'The record could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={initial ? `Edit record ${initial.id}` : 'New record'}
      wide
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button variant="primary" form="record-form" type="submit" disabled={busy || !dataset} title={!dataset ? "Select a dataset first" : busy ? "Saving…" : initial ? "Save record" : "Create record"}>
            {busy ? 'Saving…' : initial ? 'Save record' : 'Create record'}
          </Button>
        </>
      }
    >
      <form id="record-form" onSubmit={submit} className="grid gap-4">
        {!initial ? (
          <Field label="Record id" help="Generated when empty.">
            <input className={inputClassName} value={recordId} onChange={(event) => setRecordId(event.target.value)} placeholder="asset-001" />
          </Field>
        ) : null}
        <div className="flex items-center gap-2" role="group" aria-label="Record editor view">
          <Button type="button" variant={tab === 'visual' ? 'primary' : 'ghost'} aria-pressed={tab === 'visual'} onClick={() => setTab('visual')}>
            Trực quan &amp; Flow
          </Button>
          <Button type="button" variant={tab === 'json' ? 'primary' : 'ghost'} aria-pressed={tab === 'json'} onClick={() => setTab('json')}>
            Chỉnh sửa JSON
          </Button>
        </div>
        {tab === 'visual' ? (
          parsedPreview ? (
            <div className="space-y-4">
              <TicketWorkflowStepper resource={inferredResource} record={parsedPreview} />
              <StructuredRecordView record={parsedPreview} />
            </div>
          ) : (
            <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
              JSON chưa hợp lệ. Hãy chuyển sang tab Chỉnh sửa JSON để hoàn chỉnh dữ liệu.
            </p>
          )
        ) : (
          <Field label="Data (JSON object)" required help="Stored under the record data envelope. Publication follows the dataset unless overridden.">
            <textarea className={`${inputClassName} font-mono`} rows={12} value={payload} onChange={(event) => setPayload(event.target.value)} required />
          </Field>
        )}
        {dataset?.status === 'published' ? (
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" className="h-4 w-4 accent-blue-600" checked={publish} onChange={(event) => setPublish(event.target.checked)} />
            Publish this record to the public projection
          </label>
        ) : null}
        <ModalError message={error} />
      </form>
    </Modal>
  );
}

function BulkImportModal({
  open,
  dataset,
  onClose,
  onSaved,
}: {
  open: boolean;
  dataset: DatasetDto | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const push = useToastStore((state) => state.push);
  const [raw, setRaw] = useState('[\n  { "data": { "name": "Example" } }\n]');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) setError(null);
  }, [open]);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || !dataset) return;
    let entries: unknown;
    try {
      entries = JSON.parse(raw);
    } catch {
      setError('records must be valid JSON');
      return;
    }
    if (!Array.isArray(entries) || entries.length === 0) {
      setError('records must be a non-empty JSON array');
      return;
    }
    if (entries.length > 100) {
      setError('at most 100 records per import');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await api.post<{ total?: number; errors?: unknown[] }>(`/v1/capabilities/datasets/${encodeURIComponent(dataset.id)}/records/bulk`, { records: entries });
      push(`Imported ${result?.total ?? 0} record(s)${result?.errors?.length ? `; ${result.errors.length} failed` : ''}.`, result?.errors?.length ? 'warn' : 'ok');
      onSaved();
      onClose();
    } catch (failure) {
      setError((failure as Error)?.message || 'The bulk import failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Bulk import records"
      wide
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button variant="primary" form="bulk-form" type="submit" disabled={busy || !dataset} title={!dataset ? "Select a dataset first" : busy ? "Importing…" : "Import records"}>
            {busy ? 'Importing…' : 'Import records'}
          </Button>
        </>
      }
    >
      <form id="bulk-form" onSubmit={submit} className="grid gap-4">
        <Field label="Records (JSON array, max 100)" required help="Each item may contain id, data and publish. Errors are reported per index.">
          <textarea className={`${inputClassName} font-mono`} rows={14} value={raw} onChange={(event) => setRaw(event.target.value)} required />
        </Field>
        <ModalError message={error} />
      </form>
    </Modal>
  );
}

export function RecordsPage() {
  const context = useAuthStore((state) => state.context);
  const queryClient = useQueryClient();
  const push = useToastStore((state) => state.push);
  const search = useSearch({ from: '/admin/records' });
  const navigate = useNavigate();
  // Router is read once on mount (dataset + offset); afterwards state writes
  // back with replace so the URL stays shareable without growing history.
  const initialSearchRef = useRef(search);
  const initializedRef = useRef(false);

  const readable = can(context, 'records:read');
  const writable = can(context, 'records:write');

  const datasetsQuery = useQuery({
    queryKey: ['datasets'],
    queryFn: () => api.get<DatasetDto[]>('/v1/capabilities/datasets?limit=200'),
    retry: false,
    enabled: readable,
  });
  const datasets = datasetsQuery.data ?? [];
  const [selectedId, setSelectedId] = useState<string>(initialSearchRef.current.dataset ?? '');
  const [offset, setOffset] = useState<number>(initialSearchRef.current.offset ?? 0);

  useEffect(() => {
    if (!datasets.length || initializedRef.current) return;
    initializedRef.current = true;
    const initial = initialSearchRef.current;
    const fromQuery = initial.dataset && datasets.some((dataset) => dataset.id === initial.dataset)
      ? initial.dataset
      : undefined;
    if (fromQuery) {
      setSelectedId(fromQuery);
      setOffset(initial.offset ?? 0);
    } else {
      setSelectedId((current) => (current && datasets.some((dataset) => dataset.id === current) ? current : datasets[0].id));
      setOffset(0);
    }
    // Read-once: datasets arriving is the only trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datasets]);

  // Write dataset + offset back to the router with replace.
  useEffect(() => {
    if (!initializedRef.current || !selectedId) return;
    if (search.dataset === selectedId && (search.offset ?? 0) === offset) return;
    void navigate({
      to: '/admin/records',
      search: { dataset: selectedId || undefined, offset: offset || undefined },
      replace: true,
    });
  }, [navigate, search.dataset, search.offset, selectedId, offset]);

  const selected = useMemo(
    () => datasets.find((dataset) => dataset.id === selectedId) ?? null,
    [datasets, selectedId],
  );

  const recordsQuery = useQuery({
    queryKey: ['records', selectedId, offset],
    enabled: readable && Boolean(selectedId),
    queryFn: () =>
      api.get<{ items?: RecordDto[]; total?: number }>(
        `/v1/capabilities/datasets/${encodeURIComponent(selectedId)}/records?limit=100&offset=${offset}&orderBy=updatedAt:desc`,
      ),
    retry: false,
  });
  const items = recordsQuery.data?.items ?? [];
  const recordsTotal = recordsQuery.data?.total ?? items.length;

  const [recordFormOpen, setRecordFormOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<RecordDto | null>(null);
  const [inspectRecord, setInspectRecord] = useState<RecordDto | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [deleteFor, setDeleteFor] = useState<RecordDto | null>(null);
  const [busy, setBusy] = useState(false);
  const inferredResource = inferResourceFromDatasetId(selectedId);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['records', selectedId] });
    void queryClient.invalidateQueries({ queryKey: ['datasets'] });
    void queryClient.invalidateQueries({ queryKey: ['management/summary'] });
  };

  if (!readable) {
    return (
      <Card className="p-6">
        <p className="text-sm font-semibold text-red-700">Your role cannot read records.</p>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader
        eyebrow="RECORD PIPELINE"
        title={selected?.name || 'Records and projections'}
        description={selected ? `${selected.entityType || 'Entity'} · ${recordsQuery.data?.total ?? items.length} record(s) · latest 100` : 'Pick a dataset to browse its records.'}
        actions={
          <div className="flex items-center gap-2">
            {selected ? <Pill tone={selected.status === 'published' ? 'ok' : selected.status === 'revoked' ? 'bad' : 'neutral'}>{selected.status || 'draft'}</Pill> : null}
            <Button variant="ghost" onClick={() => void recordsQuery.refetch()} aria-label="Refresh records" title="Reload records"><RefreshCw size={15} /></Button>
            {writable && selected ? (
              <>
                <Button variant="ghost" onClick={() => setBulkOpen(true)} title="Import up to 100 records from JSON"><Upload size={15} /> Bulk import</Button>
                <Button variant="primary" onClick={() => { setEditingRecord(null); setRecordFormOpen(true); }} title="Create a new record"><Plus size={16} /> New record</Button>
              </>
            ) : null}
          </div>
        }
      />
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-5 py-3">
        <select
          id="record-dataset"
          aria-label="Choose dataset"
          className={`${selectClassName} max-w-sm`}
          value={selectedId}
          onChange={(event) => { setSelectedId(event.target.value); setOffset(0); }}
        >
          {datasets.map((dataset) => (
            <option key={dataset.id} value={dataset.id}>
              {dataset.name || dataset.id} ({dataset.status || 'draft'})
            </option>
          ))}
        </select>
        {datasetsQuery.isLoading ? <span className="text-xs text-slate-400">Loading datasets…</span> : null}
        {!datasets.length && !datasetsQuery.isLoading ? (
          <span className="text-xs text-slate-400">No datasets yet — create one first.</span>
        ) : null}
      </div>

      {datasets.length === 0 && !datasetsQuery.isLoading ? (
        <div className="px-5 py-8">
          <EmptyState title="No datasets yet" message="Create a dataset before adding records." />
        </div>
      ) : recordsQuery.isLoading ? (
        <div className="grid gap-3 px-5 py-6">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="h-12 animate-pulse rounded-xl bg-slate-100" />
          ))}
        </div>
      ) : recordsQuery.isError ? (
        <div className="px-5 py-8">
          <EmptyState
            title="Records could not be loaded"
            message={(recordsQuery.error as Error)?.message}
            action={<Button variant="primary" onClick={() => void recordsQuery.refetch()}>Retry</Button>}
          />
        </div>
      ) : (
        <TableShell>
          <Thead>
            <Th>Record</Th>
            <Th>Tóm tắt &amp; Flow</Th>
            <Th>Version</Th>
            <Th>Published</Th>
            <Th>Updated</Th>
            <Th>Actions</Th>
          </Thead>
          <tbody>
            {items.map((record) => {
              const dataObj = (record.data && typeof record.data === 'object' ? record.data : {}) as Record<string, unknown>;
              const headline = String(
                dataObj.title ||
                  dataObj.name ||
                  dataObj.incident_number ||
                  dataObj.work_order_number ||
                  dataObj.budget_code ||
                  dataObj.message ||
                  record.id,
              );
              const flow = resolveTicketFlow(inferredResource, dataObj);
              return (
              <Tr key={record.id}>
                <Td className="font-mono text-xs">{record.id}</Td>
                <Td>
                  <button
                    type="button"
                    onClick={() => setInspectRecord(record)}
                    className="group max-w-md space-y-1.5 text-left"
                  >
                    <p className="truncate text-sm font-semibold text-slate-900 group-hover:text-teal-600">
                      {headline}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {flow.supported ? (
                        <TicketStagePill resource={inferredResource} row={dataObj} showProgress />
                      ) : null}
                      {dataObj.severity ? <SemanticBadge fieldKey="severity" value={dataObj.severity} /> : null}
                      {dataObj.priority ? <SemanticBadge fieldKey="priority" value={dataObj.priority} /> : null}
                      {dataObj.category ? <SemanticBadge fieldKey="category" value={dataObj.category} /> : null}
                      {!flow.supported && !dataObj.severity && !dataObj.category ? (
                        <span className="truncate text-xs text-slate-500">
                          {summarizeCompactValue('data', dataObj)}
                        </span>
                      ) : null}
                    </div>
                  </button>
                </Td>
                <Td className="font-mono text-xs">{record.version ?? '—'}</Td>
                <Td>
                  {record.published === false
                    ? <Pill tone="warn">Withheld</Pill>
                    : <Pill tone="ok">Inherited</Pill>}
                </Td>
                <Td className="font-mono text-xs text-slate-500">{relativeTime(record.updatedAt)}</Td>
                <Td>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setInspectRecord(record)}
                      title={`Inspect record ${record.id}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Eye size={12} /> Flow
                    </button>
                    {writable ? (
                      <>
                        <button
                          type="button"
                          className="text-xs font-semibold text-blue-700 hover:underline"
                          title={`Edit record ${record.id}`}
                          onClick={() => { setEditingRecord(record); setRecordFormOpen(true); }}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete record ${record.id}`}
                          title={`Delete record ${record.id}`}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                          onClick={() => setDeleteFor(record)}
                        >
                          <Trash2 size={14} />
                        </button>
                      </>
                    ) : (
                      <span className="text-xs text-slate-400">Read only</span>
                    )}
                  </div>
                </Td>
              </Tr>
              );
            })}
            {items.length === 0 ? (
              <Tr>
                <Td colSpan={6} className="px-5 py-6 text-center">
                  <p className="text-sm text-slate-500">No records in this dataset yet.</p>
                  {writable && selected ? (
                    <div className="mt-3 flex items-center justify-center gap-2">
                      <Button variant="primary" onClick={() => { setEditingRecord(null); setRecordFormOpen(true); }}><Plus size={16} /> New record</Button>
                      <Button variant="ghost" onClick={() => setBulkOpen(true)}><Upload size={15} /> Bulk import</Button>
                    </div>
                  ) : null}
                </Td>
              </Tr>
            ) : null}
          </tbody>
        </TableShell>
      )}
      {selected && recordsTotal > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
          <span>Showing {offset + 1}–{Math.min(offset + 100, recordsTotal)} of {recordsTotal}</span>
          <div className="flex gap-2">
            <Button variant="ghost" disabled={offset === 0 || recordsQuery.isFetching} title={offset === 0 ? "Already at the first page" : "Previous page"} onClick={() => setOffset((current) => Math.max(0, current - 100))}>Previous</Button>
            <Button variant="ghost" disabled={offset + 100 >= recordsTotal || recordsQuery.isFetching} title={offset + 100 >= recordsTotal ? "Already at the last page" : "Next page"} onClick={() => setOffset((current) => current + 100)}>Next</Button>
          </div>
        </div>
      ) : null}

      <RecordFormModal
        open={recordFormOpen}
        dataset={selected}
        initial={editingRecord}
        onClose={() => setRecordFormOpen(false)}
        onSaved={invalidate}
      />
      <Modal
        open={Boolean(inspectRecord)}
        onClose={() => setInspectRecord(null)}
        title={
          inspectRecord
            ? String(
                (inspectRecord.data as Record<string, unknown>)?.title ||
                  (inspectRecord.data as Record<string, unknown>)?.name ||
                  inspectRecord.id,
              )
            : 'Chi tiết bản ghi'
        }
        eyebrow={selected?.name || selectedId}
        wide
        footer={
          inspectRecord && writable ? (
            <Button
              variant="primary"
              onClick={() => {
                const target = inspectRecord;
                setInspectRecord(null);
                setEditingRecord(target);
                setRecordFormOpen(true);
              }}
            >
              <Edit3 size={14} /> Chỉnh sửa bản ghi
            </Button>
          ) : undefined
        }
      >
        {inspectRecord ? (
          <div className="space-y-4">
            {recordsQuery.isError ? (
              <div role="alert" className="flex flex-wrap items-center gap-2 text-xs text-rose-600">
                <span>
                  The record list could not be refreshed. {(recordsQuery.error as Error)?.message}
                </span>
                <button
                  type="button"
                  onClick={() => void recordsQuery.refetch()}
                  className="rounded-lg border border-rose-300 px-2.5 py-1 font-semibold hover:bg-rose-50"
                >
                  Try again
                </button>
              </div>
            ) : null}
            <TicketWorkflowStepper
              resource={inferredResource}
              record={(inspectRecord.data as Record<string, unknown>) || {}}
            />
            {['incidents', 'maintenance', 'commonTasks', 'commonApprovals', 'alerts', 'budgets', 'dispatch'].includes(
              inferredResource,
            ) ? (
              <DecisionPreReviewCard
                resource={inferredResource}
                record={(inspectRecord.data as Record<string, unknown>) || {}}
              />
            ) : null}
            <StructuredRecordView
              record={(inspectRecord.data as Record<string, unknown>) || {}}
            />
          </div>
        ) : null}
      </Modal>
      <BulkImportModal
        open={bulkOpen}
        dataset={selected}
        onClose={() => setBulkOpen(false)}
        onSaved={invalidate}
      />
      <ConfirmDialog
        open={Boolean(deleteFor)}
        title={`Delete record ${deleteFor?.id}?`}
        message="The record and its public entity will be removed."
        label="Delete record"
        danger
        busy={busy}
        onCancel={() => setDeleteFor(null)}
        onConfirm={() => {
          if (!deleteFor) return;
          setBusy(true);
          api.del(`/v1/capabilities/datasets/${encodeURIComponent(selectedId)}/records/${encodeURIComponent(deleteFor.id)}`)
            .then(() => {
              push('Record deleted.');
              invalidate();
              setDeleteFor(null);
            })
            .catch((failure: Error) => push(failure?.message || 'The record could not be deleted.', 'bad'))
            .finally(() => setBusy(false));
        }}
      />
    </Card>
  );
}
