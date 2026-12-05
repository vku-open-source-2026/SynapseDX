// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** Records pipeline: pick a dataset, browse/create/bulk-import/edit/delete records. */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Upload, RefreshCw, Trash2, Eye, Edit3, MapPin, Table, List, ShieldCheck } from 'lucide-react';
import { api } from '../../lib/api';
import { formatApiError } from '../../lib/httpClient';
import { useAdminT } from '../../lib/i18n-context';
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
  Skeleton,
  SmallButton,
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

interface DatasetContractInfo {
  primaryKey?: string;
  protectedColumns?: string[];
  enforceOnWrite?: boolean;
  schema?: { properties?: Record<string, { title?: string; type?: string }> };
}

function extractPoint(data: Record<string, unknown>): { lat: number; lon: number } | null {
  const tryCoords = (coords: unknown) => {
    if (Array.isArray(coords) && coords.length >= 2) {
      const lon = Number(coords[0]);
      const lat = Number(coords[1]);
      if (Number.isFinite(lat) && Number.isFinite(lon)) return { lat, lon };
    }
    return null;
  };
  const loc = data.location as { coordinates?: unknown; value?: { coordinates?: unknown } } | undefined;
  const geom = data.geometry as { coordinates?: unknown } | undefined;
  const fromGeo = tryCoords(loc?.coordinates) || tryCoords(loc?.value?.coordinates) || tryCoords(geom?.coordinates);
  if (fromGeo) return fromGeo;
  const lat = Number(data.lat ?? data.latitude);
  const lon = Number(data.lon ?? data.longitude ?? data.lng);
  if (Number.isFinite(lat) && Number.isFinite(lon) && (lat !== 0 || lon !== 0)) {
    return { lat, lon };
  }
  return null;
}

function RecordFormModal({
  open,
  dataset,
  contract,
  initial,
  onClose,
  onSaved,
}: {
  open: boolean;
  dataset: DatasetDto | null;
  contract?: DatasetContractInfo | null;
  initial: RecordDto | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const push = useToastStore((state) => state.push);
  const t = useAdminT();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [payload, setPayload] = useState('{}');
  const [recordId, setRecordId] = useState('');
  const [publish, setPublish] = useState(true);
  const [tab, setTab] = useState<'structured' | 'json' | 'visual'>('structured');
  const [newFieldKey, setNewFieldKey] = useState('');

  useEffect(() => {
    if (!open) return;
    setError(null);
    setRecordId(initial?.id ?? '');
    setPayload(JSON.stringify(initial?.data ?? {}, null, 2));
    setPublish(initial?.published !== false);
    setTab('structured');
    setNewFieldKey('');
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

  const fieldKeys = useMemo(() => {
    const keys = new Set<string>(Object.keys(contract?.schema?.properties ?? {}));
    if (contract?.primaryKey) keys.add(contract.primaryKey);
    if (parsedPreview) {
      for (const k of Object.keys(parsedPreview)) keys.add(k);
    }
    if (keys.size === 0) {
      keys.add('title');
      keys.add('status');
    }
    return Array.from(keys);
  }, [contract, parsedPreview]);

  const updateFieldValue = (key: string, value: string) => {
    const base: Record<string, unknown> = parsedPreview ? { ...parsedPreview } : {};
    const propType = contract?.schema?.properties?.[key]?.type;
    if (propType === 'number' || propType === 'integer') {
      base[key] = value === '' ? '' : Number.isNaN(Number(value)) ? value : Number(value);
    } else if (propType === 'boolean') {
      base[key] = value === 'true';
    } else {
      base[key] = value;
    }
    setPayload(JSON.stringify(base, null, 2));
  };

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
        push(t('Đã cập nhật bản ghi.', 'Record updated.'));
      } else {
        const id = recordId.trim();
        await api.post(`/v1/capabilities/datasets/${encodeURIComponent(dataset.id)}/records`, {
          ...(id ? { id } : {}),
          data,
          ...(dataset.status === 'published' ? { publish } : {}),
        });
        push(t('Đã tạo bản ghi.', 'Record created.'));
      }
      onSaved();
      onClose();
    } catch (failure) {
      setError(formatApiError(failure, t('Không thể lưu bản ghi.', 'The record could not be saved.')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => { if (!busy) onClose(); }}
      dismissible={!busy}
      title={initial ? t(`Sửa bản ghi ${initial.id}`, `Edit record ${initial.id}`) : t('Bản ghi mới', 'New record')}
      wide
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>{t('Hủy', 'Cancel')}</Button>
          <Button
            variant="primary"
            form="record-form"
            type="submit"
            disabled={busy || !dataset}
            title={!dataset ? t('Chọn bộ dữ liệu trước', 'Select a dataset first') : undefined}
          >
            {busy ? t('Đang lưu…', 'Saving…') : initial ? t('Lưu bản ghi', 'Save record') : t('Tạo bản ghi', 'Create record')}
          </Button>
        </>
      }
    >
      <form id="record-form" onSubmit={submit} className="grid gap-4">
        {!initial ? (
          <Field label={t('Mã bản ghi (tùy chọn)', 'Record ID')} help={t('Tự động sinh khi bỏ trống.', 'Generated automatically when empty.')}>
            <input className={inputClassName} value={recordId} onChange={(event) => setRecordId(event.target.value)} placeholder="asset-001" />
          </Field>
        ) : null}
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('Chế độ xem bản ghi', 'Record editor view')}>
          <Button type="button" variant={tab === 'structured' ? 'primary' : 'ghost'} aria-pressed={tab === 'structured'} onClick={() => setTab('structured')}>
            {t('Biểu mẫu cấu trúc', 'Structured form')}
          </Button>
          <Button type="button" variant={tab === 'json' ? 'primary' : 'ghost'} aria-pressed={tab === 'json'} onClick={() => setTab('json')}>
            {t('Chỉnh sửa JSON', 'Edit JSON')}
          </Button>
          <Button type="button" variant={tab === 'visual' ? 'primary' : 'ghost'} aria-pressed={tab === 'visual'} onClick={() => setTab('visual')}>
            {t('Xem trực quan & Quy trình', 'Visual & Flow preview')}
          </Button>
        </div>
        {tab === 'structured' ? (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              {fieldKeys.map((k) => {
                const isPk = contract?.primaryKey === k;
                const isProtected = Boolean(initial && contract?.protectedColumns?.includes(k));
                const rawVal = parsedPreview?.[k];
                const strVal = rawVal === undefined || rawVal === null ? '' : typeof rawVal === 'object' ? JSON.stringify(rawVal) : String(rawVal);
                return (
                  <label key={k} className="block text-xs font-medium text-dx-fg">
                    <span className="flex items-center gap-1.5">
                      <span>{contract?.schema?.properties?.[k]?.title || k}</span>
                      {isPk ? <Pill tone="ok">PK</Pill> : null}
                      {isProtected ? <Pill tone="warn">Protected</Pill> : null}
                    </span>
                    <input
                      className={`${inputClassName} mt-1 text-xs`}
                      value={strVal}
                      disabled={isProtected}
                      onChange={(e) => updateFieldValue(k, e.target.value)}
                    />
                  </label>
                );
              })}
            </div>
            <div className="flex items-center gap-2 pt-1">
              <input
                className={`${inputClassName} max-w-xs text-xs`}
                placeholder="Tên cột mới (vd: location_name)"
                value={newFieldKey}
                onChange={(e) => setNewFieldKey(e.target.value)}
              />
              <SmallButton
                variant="ghost"
                type="button"
                onClick={() => {
                  const clean = newFieldKey.trim();
                  if (!clean) return;
                  updateFieldValue(clean, '');
                  setNewFieldKey('');
                }}
              >
                + Thêm trường
              </SmallButton>
            </div>
          </div>
        ) : tab === 'visual' ? (
          parsedPreview ? (
            <div className="space-y-4">
              <TicketWorkflowStepper resource={inferredResource} record={parsedPreview} />
              <StructuredRecordView record={parsedPreview} />
            </div>
          ) : (
            <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
              {t('JSON chưa hợp lệ. Hãy chuyển sang tab Chỉnh sửa JSON để hoàn chỉnh dữ liệu.', 'JSON is not valid yet. Switch to Edit JSON to fix it.')}
            </p>
          )
        ) : (
          <Field label={t('Dữ liệu (JSON object)', 'Data (JSON object)')} required help={t('Lưu trong thuộc tính data của bản ghi.', 'Stored under the record data envelope.')}>
            <textarea className={`${inputClassName} font-mono`} rows={12} value={payload} onChange={(event) => setPayload(event.target.value)} required />
          </Field>
        )}
        {dataset?.status === 'published' ? (
          <label className="flex items-center gap-2 text-sm text-dx-fg">
            <input type="checkbox" className="h-4 w-4 accent-blue-600" checked={publish} onChange={(event) => setPublish(event.target.checked)} />
            {t('Công khai bản ghi này cùng bộ dữ liệu', 'Publish this record to the public projection')}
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
  const t = useAdminT();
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
      setError(t('Dữ liệu nhập phải là JSON hợp lệ.', 'Records must be valid JSON.'));
      return;
    }
    if (!Array.isArray(entries) || entries.length === 0) {
      setError(t('Dữ liệu nhập phải là một mảng JSON khác rỗng.', 'Records must be a non-empty JSON array.'));
      return;
    }
    if (entries.length > 100) {
      setError(t('Mỗi lần chỉ nhập tối đa 100 bản ghi.', 'Enter at most 100 records per import.'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await api.post<{ total?: number; errors?: unknown[] }>(`/v1/capabilities/datasets/${encodeURIComponent(dataset.id)}/records/bulk`, { records: entries });
      push(
        t(
          `Đã nhập ${result?.total ?? 0} bản ghi${result?.errors?.length ? `; ${result.errors.length} lỗi` : ''}.`,
          `Imported ${result?.total ?? 0} record(s)${result?.errors?.length ? `; ${result.errors.length} failed` : ''}.`,
        ),
        result?.errors?.length ? 'warn' : 'ok',
      );
      onSaved();
      onClose();
    } catch (failure) {
      setError(formatApiError(failure, t('Không thể nhập hàng loạt bản ghi.', 'The bulk import failed.')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => { if (!busy) onClose(); }}
      dismissible={!busy}
      title={t('Nhập hàng loạt bản ghi', 'Bulk import records')}
      wide
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>{t('Hủy', 'Cancel')}</Button>
          <Button variant="primary" form="bulk-form" type="submit" disabled={busy || !dataset}>
            {busy ? t('Đang nhập…', 'Importing…') : t('Nhập bản ghi', 'Import records')}
          </Button>
        </>
      }
    >
      <form id="bulk-form" onSubmit={submit} className="grid gap-4">
        <Field label={t('Danh sách bản ghi (Mảng JSON, tối đa 100)', 'Records (JSON array, max 100)')} required help={t('Mỗi phần tử có thể gồm id, data và publish.', 'Each item may contain id, data and publish. Errors are reported per index.')}>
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
  const t = useAdminT();
  const search = useSearch({ from: '/admin/records' });
  const navigate = useNavigate();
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datasets]);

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
  const contractQuery = useQuery({
    queryKey: ['contract', selectedId],
    enabled: readable && Boolean(selectedId),
    queryFn: () =>
      api.get<{ contract: DatasetContractInfo | null }>(
        `/v1/capabilities/datasets/${encodeURIComponent(selectedId)}/contract`,
      ),
    retry: false,
  });
  const activeContract = contractQuery.data?.contract ?? null;
  const items = recordsQuery.data?.items ?? [];
  const recordsTotal = recordsQuery.data?.total ?? items.length;

  const [viewMode, setViewMode] = useState<'list' | 'grid' | 'map'>('list');
  const [spatialLat, setSpatialLat] = useState('15.9752');
  const [spatialLon, setSpatialLon] = useState('108.2528');
  const [spatialRadius, setSpatialRadius] = useState('5000');
  const [spatialBusy, setSpatialBusy] = useState(false);
  const [spatialResults, setSpatialResults] = useState<RecordDto[] | null>(null);
  const [selectedMapPinId, setSelectedMapPinId] = useState<string | null>(null);

  const [recordFormOpen, setRecordFormOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<RecordDto | null>(null);
  const [inspectRecord, setInspectRecord] = useState<RecordDto | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [deleteFor, setDeleteFor] = useState<RecordDto | null>(null);
  const [busy, setBusy] = useState(false);
  const inferredResource = inferResourceFromDatasetId(selectedId);

  const displayItems = spatialResults ?? items;

  const gridColumns = useMemo(() => {
    const colSet = new Set<string>(Object.keys(activeContract?.schema?.properties ?? {}));
    if (activeContract?.primaryKey) colSet.add(activeContract.primaryKey);
    for (const rec of displayItems.slice(0, 30)) {
      if (rec.data && typeof rec.data === 'object') {
        for (const key of Object.keys(rec.data)) colSet.add(key);
      }
    }
    return Array.from(colSet).slice(0, 8);
  }, [displayItems, activeContract]);

  const mapPins = useMemo(() => {
    return displayItems
      .map((rec) => {
        const pt = extractPoint((rec.data && typeof rec.data === 'object' ? rec.data : {}) as Record<string, unknown>);
        return pt ? { rec, ...pt } : null;
      })
      .filter((x): x is { rec: RecordDto; lat: number; lon: number } => Boolean(x));
  }, [displayItems]);

  const runSpatialQuery = async () => {
    if (!selectedId || spatialBusy) return;
    setSpatialBusy(true);
    try {
      const lat = Number(spatialLat);
      const lon = Number(spatialLon);
      const radiusMeters = Number(spatialRadius) || 5000;
      const res = await api.post<{ items?: RecordDto[] }>(
        `/v1/capabilities/datasets/${encodeURIComponent(selectedId)}/records/spatial`,
        { near: { lat, lon, radiusMeters } },
      );
      setSpatialResults(res.items ?? []);
      setViewMode('map');
      push(t(`Tìm thấy ${(res.items ?? []).length} bản ghi trong bán kính ${radiusMeters}m`, `Found ${(res.items ?? []).length} spatial matches`));
    } catch (failure) {
      push(formatApiError(failure, t('Không thể truy vấn không gian WebGIS.', 'Spatial query failed.')), 'bad');
    } finally {
      setSpatialBusy(false);
    }
  };

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['records', selectedId] });
    void queryClient.invalidateQueries({ queryKey: ['datasets'] });
    void queryClient.invalidateQueries({ queryKey: ['management/summary'] });
  };

  if (!readable) {
    return (
      <Card className="p-6">
        <p className="text-sm font-semibold text-red-700 dark:text-red-300">
          {t('Vai trò hiện tại không có quyền xem bản ghi.', 'Your role cannot read records.')}
        </p>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader
        eyebrow={t('LUỒNG BẢN GHI', 'RECORD PIPELINE')}
        title={selected?.name || t('Bản ghi và phép chiếu', 'Records and projections')}
        description={
          selected
            ? `${selected.entityType || 'Entity'} · ${recordsQuery.data?.total ?? items.length} ${t('bản ghi · mới nhất', 'record(s) · latest 100')}`
            : t('Chọn một bộ dữ liệu để duyệt bản ghi.', 'Pick a dataset to browse its records.')
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {selected ? <Pill tone={selected.status === 'published' ? 'ok' : selected.status === 'revoked' ? 'bad' : 'neutral'}>{selected.status || 'draft'}</Pill> : null}
            <Button
              variant="ghost"
              onClick={() => void recordsQuery.refetch()}
              disabled={recordsQuery.isFetching}
              aria-label={t('Làm mới bản ghi', 'Refresh records')}
              title={t('Tải lại bản ghi', 'Reload records')}
            >
              <RefreshCw size={15} className={recordsQuery.isFetching ? 'animate-spin' : undefined} aria-hidden="true" />
            </Button>
            {writable && selected ? (
              <>
                <Button variant="ghost" onClick={() => setBulkOpen(true)} title={t('Nhập tối đa 100 bản ghi từ JSON', 'Import up to 100 records from JSON')}>
                  <Upload size={15} aria-hidden="true" /> {t('Nhập hàng loạt', 'Bulk import')}
                </Button>
                <Button variant="primary" onClick={() => { setEditingRecord(null); setRecordFormOpen(true); }} title={t('Tạo bản ghi mới', 'Create a new record')}>
                  <Plus size={16} aria-hidden="true" /> {t('Bản ghi mới', 'New record')}
                </Button>
              </>
            ) : null}
          </div>
        }
      />
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dx-line px-5 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            id="record-dataset"
            aria-label={t('Chọn bộ dữ liệu', 'Choose dataset')}
            className={`${selectClassName} max-w-sm`}
            value={selectedId}
            onChange={(event) => { setSelectedId(event.target.value); setOffset(0); setSpatialResults(null); }}
          >
            {datasets.map((dataset) => (
              <option key={dataset.id} value={dataset.id}>
                {dataset.name || dataset.id} ({dataset.status || 'draft'})
              </option>
            ))}
          </select>
          {activeContract?.primaryKey ? (
            <Pill tone="ok">
              <ShieldCheck size={11} /> PK: {activeContract.primaryKey}
            </Pill>
          ) : null}
          {datasetsQuery.isLoading ? <span className="text-xs text-dx-muted">{t('Đang tải bộ dữ liệu…', 'Loading datasets…')}</span> : null}
          {datasetsQuery.isError ? <span className="text-xs font-medium text-red-600 dark:text-red-400">{t('Không tải được danh sách bộ dữ liệu.', 'Could not load datasets.')}</span> : null}
          {!datasets.length && !datasetsQuery.isLoading && !datasetsQuery.isError ? (
            <span className="text-xs text-dx-muted">{t('Chưa có bộ dữ liệu nào — hãy tạo trước.', 'No datasets yet — create one first.')}</span>
          ) : null}
        </div>
        <div className="flex items-center gap-1 rounded-xl border border-dx-line bg-dx-subtle/40 p-1">
          <SmallButton variant={viewMode === 'list' ? 'primary' : 'ghost'} onClick={() => setViewMode('list')}>
            <List size={13} /> Danh sách
          </SmallButton>
          <SmallButton variant={viewMode === 'grid' ? 'primary' : 'ghost'} onClick={() => setViewMode('grid')}>
            <Table size={13} /> Bảng tính
          </SmallButton>
          <SmallButton variant={viewMode === 'map' ? 'primary' : 'ghost'} onClick={() => setViewMode('map')}>
            <MapPin size={13} /> WebGIS Map
          </SmallButton>
        </div>
      </div>

      {datasetsQuery.isError ? (
        <div className="px-5 py-8">
          <EmptyState
            title={t('Không tải được danh sách bộ dữ liệu', 'Datasets could not be loaded')}
            message={formatApiError(datasetsQuery.error)}
            action={<Button variant="primary" onClick={() => void datasetsQuery.refetch()}>{t('Thử lại', 'Retry')}</Button>}
          />
        </div>
      ) : datasets.length === 0 && !datasetsQuery.isLoading ? (
        <div className="px-5 py-8">
          <EmptyState title={t('Chưa có bộ dữ liệu nào', 'No datasets yet')} message={t('Hãy tạo bộ dữ liệu trước khi thêm bản ghi.', 'Create a dataset before adding records.')} />
        </div>
      ) : recordsQuery.isLoading ? (
        <div className="grid gap-3 px-5 py-6">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-12 w-full rounded-xl" />
          ))}
        </div>
      ) : recordsQuery.isError ? (
        <div className="px-5 py-8">
          <EmptyState
            title={t('Không tải được danh sách bản ghi', 'Records could not be loaded')}
            message={formatApiError(recordsQuery.error)}
            action={<Button variant="primary" onClick={() => void recordsQuery.refetch()}>{t('Thử lại', 'Retry')}</Button>}
          />
        </div>
      ) : viewMode === 'grid' ? (
        <TableShell>
          <Thead>
            <Th>ID</Th>
            {gridColumns.map((col) => (
              <Th key={col}>
                {col}
                {activeContract?.primaryKey === col ? ' [PK]' : ''}
                {activeContract?.protectedColumns?.includes(col) ? ' [Lock]' : ''}
              </Th>
            ))}
            <Th>{t('Thao tác', 'Actions')}</Th>
          </Thead>
          <tbody>
            {displayItems.map((record) => {
              const dataObj = (record.data && typeof record.data === 'object' ? record.data : {}) as Record<string, unknown>;
              return (
                <Tr key={record.id}>
                  <Td className="font-mono text-xs">{record.id}</Td>
                  {gridColumns.map((col) => {
                    const val = dataObj[col];
                    return (
                      <Td key={col} className="max-w-44 truncate font-mono text-xs">
                        {val === undefined || val === null ? '—' : typeof val === 'object' ? JSON.stringify(val) : String(val)}
                      </Td>
                    );
                  })}
                  <Td>
                    <div className="flex items-center gap-1.5">
                      <SmallButton variant="ghost" onClick={() => setInspectRecord(record)}>
                        <Eye size={12} />
                      </SmallButton>
                      {writable ? (
                        <SmallButton variant="ghost" onClick={() => { setEditingRecord(record); setRecordFormOpen(true); }}>
                          <Edit3 size={12} />
                        </SmallButton>
                      ) : null}
                    </div>
                  </Td>
                </Tr>
              );
            })}
          </tbody>
        </TableShell>
      ) : viewMode === 'map' ? (
        <div className="space-y-4 p-5">
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-dx-line bg-dx-subtle/50 p-3 text-xs">
            <span className="font-semibold text-dx-fg">Truy vấn không gian WebGIS (near radius):</span>
            <input className={`${inputClassName} w-28 text-xs`} value={spatialLat} onChange={(e) => setSpatialLat(e.target.value)} placeholder="Lat" />
            <input className={`${inputClassName} w-28 text-xs`} value={spatialLon} onChange={(e) => setSpatialLon(e.target.value)} placeholder="Lon" />
            <input className={`${inputClassName} w-28 text-xs`} value={spatialRadius} onChange={(e) => setSpatialRadius(e.target.value)} placeholder="Mét" />
            <Button variant="primary" disabled={spatialBusy} onClick={() => void runSpatialQuery()}>
              {spatialBusy ? 'Đang tìm…' : 'Lọc không gian'}
            </Button>
            {spatialResults !== null ? (
              <Button variant="ghost" onClick={() => setSpatialResults(null)}>Hiển thị toàn bộ ({items.length})</Button>
            ) : null}
          </div>
          {mapPins.length === 0 ? (
            <EmptyState
              title="Chưa có bản ghi mang tọa độ địa lý"
              message="Các bản ghi chứa GeoJSON location/geometry hoặc trường lat/lon sẽ tự động hiển thị trên bản đồ WebGIS."
            />
          ) : (() => {
            const minLat = Math.min(...mapPins.map((p) => p.lat));
            const maxLat = Math.max(...mapPins.map((p) => p.lat));
            const minLon = Math.min(...mapPins.map((p) => p.lon));
            const maxLon = Math.max(...mapPins.map((p) => p.lon));
            const spanLat = Math.max(maxLat - minLat, 0.002);
            const spanLon = Math.max(maxLon - minLon, 0.002);
            const activePin = mapPins.find((p) => p.rec.id === selectedMapPinId) ?? mapPins[0];
            return (
              <div className="grid gap-4 lg:grid-cols-3">
                <div className="lg:col-span-2 overflow-hidden rounded-xl border border-dx-line bg-slate-950 p-3">
                  <svg viewBox="0 0 640 300" className="h-72 w-full">
                    <defs>
                      <pattern id="webgis-grid" width="40" height="40" patternUnits="userSpaceOnUse">
                        <path d="M 40 0 L 0 0 0 40" fill="none" stroke="rgba(148,163,184,0.14)" strokeWidth="1" />
                      </pattern>
                    </defs>
                    <rect width="640" height="300" fill="url(#webgis-grid)" rx="12" />
                    {mapPins.map((pin) => {
                      const cx = 40 + ((pin.lon - minLon) / spanLon) * 560;
                      const cy = 260 - ((pin.lat - minLat) / spanLat) * 220;
                      const active = activePin?.rec.id === pin.rec.id;
                      return (
                        <g
                          key={pin.rec.id}
                          transform={`translate(${cx}, ${cy})`}
                          className="cursor-pointer"
                          onClick={() => setSelectedMapPinId(pin.rec.id)}
                        >
                          <circle r={active ? 10 : 6} fill={active ? '#f97316' : '#38bdf8'} stroke="#fff" strokeWidth={2} />
                          <text y={-12} textAnchor="middle" fill="#e2e8f0" fontSize="10">
                            {String((pin.rec.data as Record<string, unknown>)?.name ?? (pin.rec.data as Record<string, unknown>)?.title ?? pin.rec.id).slice(0, 16)}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                </div>
                <div className="rounded-xl border border-dx-line bg-dx-subtle/40 p-4 text-xs space-y-2">
                  <p className="font-semibold text-dx-fg">
                    Điểm chọn: {String((activePin.rec.data as Record<string, unknown>)?.title ?? (activePin.rec.data as Record<string, unknown>)?.name ?? activePin.rec.id)}
                  </p>
                  <p className="font-mono text-dx-muted">
                    Lat: {activePin.lat.toFixed(5)} · Lon: {activePin.lon.toFixed(5)}
                  </p>
                  <pre className="max-h-44 overflow-auto rounded-lg bg-slate-950 p-2 font-mono text-[10px] text-slate-100">
                    {JSON.stringify(activePin.rec.data ?? {}, null, 2)}
                  </pre>
                  <SmallButton variant="primary" onClick={() => setInspectRecord(activePin.rec)}>
                    Mở chi tiết &amp; NGSI-LD
                  </SmallButton>
                </div>
              </div>
            );
          })()}
        </div>
      ) : (
        <TableShell>
          <Thead>
            <Th>{t('Bản ghi', 'Record')}</Th>
            <Th>{t('Tóm tắt & Quy trình', 'Summary & Flow')}</Th>
            <Th>{t('Phiên bản', 'Version')}</Th>
            <Th>{t('Công khai', 'Visibility')}</Th>
            <Th>{t('Cập nhật', 'Updated')}</Th>
            <Th>{t('Thao tác', 'Actions')}</Th>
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
                    <span className="block truncate text-sm font-semibold text-dx-fg group-hover:text-dx-accent">
                      {headline}
                    </span>
                    <span className="flex flex-wrap items-center gap-1.5">
                      {flow.supported ? (
                        <TicketStagePill resource={inferredResource} row={dataObj} showProgress />
                      ) : null}
                      {dataObj.severity ? <SemanticBadge fieldKey="severity" value={dataObj.severity} /> : null}
                      {dataObj.priority ? <SemanticBadge fieldKey="priority" value={dataObj.priority} /> : null}
                      {dataObj.category ? <SemanticBadge fieldKey="category" value={dataObj.category} /> : null}
                      {!flow.supported && !dataObj.severity && !dataObj.category ? (
                        <span className="truncate text-xs text-dx-muted">
                          {summarizeCompactValue('data', dataObj)}
                        </span>
                      ) : null}
                    </span>
                  </button>
                </Td>
                <Td className="font-mono text-xs">{record.version ?? '—'}</Td>
                <Td>
                  {record.published === false
                    ? <Pill tone="warn">{t('Ẩn công khai', 'Withheld')}</Pill>
                    : <Pill tone="ok">{t('Theo bộ dữ liệu', 'Inherited')}</Pill>}
                </Td>
                <Td className="font-mono text-xs text-dx-muted">{relativeTime(record.updatedAt)}</Td>
                <Td>
                  <div className="flex items-center gap-2">
                    <SmallButton
                      variant="ghost"
                      onClick={() => setInspectRecord(record)}
                      title={`Inspect record ${record.id}`}
                    >
                      <Eye size={12} aria-hidden="true" /> {t('Xem', 'Inspect')}
                    </SmallButton>
                    {writable ? (
                      <>
                        <SmallButton
                          variant="ghost"
                          title={`Edit record ${record.id}`}
                          onClick={() => { setEditingRecord(record); setRecordFormOpen(true); }}
                        >
                          {t('Sửa', 'Edit')}
                        </SmallButton>
                        <SmallButton
                          variant="danger"
                          aria-label={`Delete record ${record.id}`}
                          title={`Delete record ${record.id}`}
                          onClick={() => setDeleteFor(record)}
                        >
                          <Trash2 size={13} aria-hidden="true" />
                        </SmallButton>
                      </>
                    ) : (
                      <span className="text-xs text-dx-muted">{t('Chỉ xem', 'Read only')}</span>
                    )}
                  </div>
                </Td>
              </Tr>
              );
            })}
            {items.length === 0 ? (
              <Tr>
                <Td colSpan={6} className="px-5 py-6 text-center">
                  <p className="text-sm text-dx-muted">{t('Chưa có bản ghi nào trong bộ dữ liệu này.', 'No records in this dataset yet.')}</p>
                  {writable && selected ? (
                    <div className="mt-3 flex items-center justify-center gap-2">
                      <Button variant="primary" onClick={() => { setEditingRecord(null); setRecordFormOpen(true); }}><Plus size={16} aria-hidden="true" /> {t('Bản ghi mới', 'New record')}</Button>
                      <Button variant="ghost" onClick={() => setBulkOpen(true)}><Upload size={15} aria-hidden="true" /> {t('Nhập hàng loạt', 'Bulk import')}</Button>
                    </div>
                  ) : null}
                </Td>
              </Tr>
            ) : null}
          </tbody>
        </TableShell>
      )}
      {selected && recordsTotal > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-dx-line px-5 py-3 text-xs text-dx-muted">
          <span>
            {t('Hiển thị', 'Showing')} {offset + 1}–{Math.min(offset + 100, recordsTotal)} {t('trên', 'of')} {recordsTotal}
          </span>
          <div className="flex gap-2">
            <Button variant="ghost" disabled={offset === 0 || recordsQuery.isFetching} onClick={() => setOffset((current) => Math.max(0, current - 100))}>{t('Trước', 'Previous')}</Button>
            <Button variant="ghost" disabled={offset + 100 >= recordsTotal || recordsQuery.isFetching} onClick={() => setOffset((current) => current + 100)}>{t('Tiếp', 'Next')}</Button>
          </div>
        </div>
      ) : null}

      <RecordFormModal
        open={recordFormOpen}
        dataset={selected}
        contract={activeContract}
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
            : t('Chi tiết bản ghi', 'Record details')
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
              <Edit3 size={14} aria-hidden="true" /> {t('Chỉnh sửa bản ghi', 'Edit record')}
            </Button>
          ) : undefined
        }
      >
        {inspectRecord ? (
          <div className="space-y-4">
            {recordsQuery.isError ? (
              <div role="alert" className="flex flex-wrap items-center gap-2 text-xs text-rose-600 dark:text-rose-400">
                <span>
                  {t('Không làm mới được danh sách bản ghi.', 'The record list could not be refreshed.')} {formatApiError(recordsQuery.error)}
                </span>
                <SmallButton variant="ghost" onClick={() => void recordsQuery.refetch()}>
                  {t('Thử lại', 'Try again')}
                </SmallButton>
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
            <details className="rounded-xl border border-dx-line bg-dx-subtle/40 p-3 text-xs">
              <summary className="cursor-pointer font-semibold text-dx-fg">
                NGSI-LD @context Payload (Standard DaaS Projection)
              </summary>
              <pre className="mt-2 max-h-60 overflow-auto rounded-lg bg-slate-950 p-3 font-mono text-[11px] text-slate-100">
                {JSON.stringify(
                  {
                    id: `urn:ngsi-ld:${selected?.entityType || 'Entity'}:${inspectRecord.id}`,
                    type: selected?.entityType || 'Entity',
                    '@context': ['https://uri.etsi.org/ngsi-ld/v1/ngsi-ld-core-context.jsonld'],
                    ...((inspectRecord.data as Record<string, unknown>) || {}),
                  },
                  null,
                  2,
                )}
              </pre>
            </details>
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
        title={deleteFor ? t(`Xóa bản ghi ${deleteFor.id}?`, `Delete record ${deleteFor.id}?`) : ''}
        message={t(
          'Bản ghi và dữ liệu công khai đi kèm sẽ bị xóa vĩnh viễn. Hành động này không thể hoàn tác.',
          'The record and any public projection will be permanently removed. This cannot be undone.',
        )}
        label={t('Xóa bản ghi', 'Delete record')}
        busyLabel={t('Đang xóa…', 'Deleting…')}
        danger
        busy={busy}
        onCancel={() => { if (!busy) setDeleteFor(null); }}
        onConfirm={() => {
          if (!deleteFor || busy) return;
          setBusy(true);
          api.del(`/v1/capabilities/datasets/${encodeURIComponent(selectedId)}/records/${encodeURIComponent(deleteFor.id)}`)
            .then(() => {
              push(t('Đã xóa bản ghi.', 'Record deleted.'));
              invalidate();
              setDeleteFor(null);
            })
            .catch((failure: Error) => push(formatApiError(failure, t('Không thể xóa bản ghi.', 'The record could not be deleted.')), 'bad'))
            .finally(() => setBusy(false));
        }}
      />
    </Card>
  );
}
