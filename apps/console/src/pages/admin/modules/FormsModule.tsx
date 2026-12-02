// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** Forms & process lane: JSON-schema validation, process launch, running instances & transitions. */
import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, Network, Play, Plus, ArrowRight, XCircle, CheckCircle2, AlertTriangle, Loader2 } from 'lucide-react';
import { api } from '../../../lib/api';
import { relativeTime, statusLabel } from '../../../lib/format';
import { useToastStore } from '../../../stores/toastStore';
import {
  Button,
  Card,
  CardHeader,
  EmptyState,
  Field,
  Pill,
  TableShell,
  Thead,
  Th,
  Td,
  Tr,
  inputClassName,
} from '../../../components/ui';
import { Modal } from '../../../components/Modal';
import { ProcessFlowVisualizer } from '../../../components/workflows/WorkflowGraphVisualizer';

interface FormProperty {
  title?: string;
  type?: string;
  readOnly?: boolean;
  enum?: string[];
}

interface FormItem {
  id: string;
  name: string;
  description?: string;
  version?: number;
  published?: boolean;
  schema?: { properties?: Record<string, FormProperty>; required?: string[] };
}

interface ProcessNode {
  id: string;
  type: string;
  config?: unknown;
}

interface ProcessItem {
  id: string;
  name: string;
  version?: number;
  published?: boolean;
  nodes?: ProcessNode[];
  connections?: Record<string, { main?: Array<Array<{ node: string }>> }>;
  slaMinutes?: number;
}

interface ProcessInstance {
  id: string;
  processId: string;
  processVersion: number;
  status: 'running' | 'completed' | 'cancelled';
  currentNode: string;
  assignee?: string;
  createdAt?: string;
  updatedAt?: string;
  history?: Array<{ node: string; at: string; by?: string; action?: string }>;
}

const FORM_PRESETS = [
  {
    name: 'Phiếu đề xuất mua sắm thiết bị hạ tầng',
    description: 'Biểu mẫu chuẩn tiếp nhận đề xuất trang bị vật tư, cảm biến & bơm chống ngập.',
    schema: {
      type: 'object',
      required: ['item_name', 'quantity', 'estimated_budget'],
      properties: {
        item_name: { type: 'string', title: 'Tên thiết bị / Vật tư' },
        quantity: { type: 'number', title: 'Số lượng' },
        estimated_budget: { type: 'number', title: 'Dự toán (VNĐ)' },
        urgency: { type: 'string', title: 'Mức độ khẩn (low/high/critical)' },
      },
    },
  },
  {
    name: 'Biên bản nghiệm thu bảo trì hiện trường',
    description: 'Xác nhận hoàn thành sửa chữa, chi phí thực tế và an toàn trước khi đóng lệnh.',
    schema: {
      type: 'object',
      required: ['work_order_id', 'technician_name', 'result'],
      properties: {
        work_order_id: { type: 'string', title: 'Mã lệnh bảo trì' },
        technician_name: { type: 'string', title: 'Kỹ thuật viên nghiệm thu' },
        result: { type: 'string', title: 'Kết quả kiểm tra' },
        actual_cost: { type: 'number', title: 'Chi phí thực tế (VNĐ)' },
      },
    },
  },
];

export function FormsModule() {
  const queryClient = useQueryClient();
  const push = useToastStore((state) => state.push);

  const forms = useQuery({
    queryKey: ['forms'],
    queryFn: () => api.get<{ items?: FormItem[] }>('/v1/capabilities/forms'),
    retry: false,
  });
  const processes = useQuery({
    queryKey: ['processes'],
    queryFn: () => api.get<{ items?: ProcessItem[] }>('/v1/capabilities/processes'),
    retry: false,
  });
  const instances = useQuery({
    queryKey: ['process-instances'],
    queryFn: () => api.get<{ items?: ProcessInstance[] }>('/v1/capabilities/process-instances'),
    retry: false,
  });

  const formRows = (forms.data?.items ?? []).slice(0, 50);
  const processRows = (processes.data?.items ?? []).slice(0, 50);
  const instanceRows = (instances.data?.items ?? []).slice(0, 30);
  const running = instanceRows.filter((instance) => instance.status === 'running').length;

  const [previewFormId, setPreviewFormId] = useState<string | null>(null);
  const [previewValues, setPreviewValues] = useState<Record<string, unknown>>({});
  const [validateBusy, setValidateBusy] = useState(false);
  const [validateResult, setValidateResult] = useState<{
    valid: boolean;
    errors: Array<{ field?: string; message?: string } | string>;
  } | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [newFormName, setNewFormName] = useState('');
  const [newFormDesc, setNewFormDesc] = useState('');
  const [newFormFieldsText, setNewFormFieldsText] = useState('title:Tiêu đề đề xuất:string:required\namount:Giá trị (VNĐ):number:required');
  const [createBusy, setCreateBusy] = useState(false);

  const [inspectProcessId, setInspectProcessId] = useState<string | null>(null);
  const [startTarget, setStartTarget] = useState<ProcessItem | null>(null);
  const [startNote, setStartNote] = useState('');
  const [startBusy, setStartBusy] = useState(false);
  const [transitionBusyId, setTransitionBusyId] = useState<string | null>(null);

  const previewQuery = useQuery({
    queryKey: ['forms', previewFormId],
    enabled: Boolean(previewFormId),
    queryFn: () => api.get<{ form: FormItem }>(`/v1/capabilities/forms/${encodeURIComponent(previewFormId!)}`),
    retry: false,
  });
  const preview = previewQuery.data?.form;
  const requiredKeys = new Set(preview?.schema?.required ?? []);

  const inspected = (processes.data?.items ?? []).find((item) => item.id === inspectProcessId) ?? null;

  const handleValidatePreview = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!preview || validateBusy) return;
    setValidateBusy(true);
    setValidateResult(null);
    try {
      const cleaned: Record<string, unknown> = {};
      for (const [k, prop] of Object.entries(preview.schema?.properties ?? {})) {
        const raw = previewValues[k];
        if (raw === undefined || raw === '') continue;
        cleaned[k] = prop?.type === 'number' || prop?.type === 'integer' ? Number(raw) : raw;
      }
      const res = await api.post<{
        valid: boolean;
        errors: Array<{ field?: string; message?: string } | string>;
      }>(`/v1/capabilities/forms/${encodeURIComponent(preview.id)}/validate`, { values: cleaned });
      setValidateResult(res);
    } catch (failure) {
      push((failure as Error)?.message || 'Không thể kiểm thử biểu mẫu.', 'bad');
    } finally {
      setValidateBusy(false);
    }
  };

  const handleCreateForm = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!newFormName.trim() || createBusy) return;
    setCreateBusy(true);
    try {
      const properties: Record<string, { type: string; title: string }> = {};
      const required: string[] = [];
      for (const line of newFormFieldsText.split(/\r?\n/)) {
        const parts = line.split(':').map((s) => s.trim());
        if (!parts[0]) continue;
        const key = parts[0];
        const title = parts[1] || key;
        const type = ['number', 'integer', 'boolean'].includes(parts[2] || '') ? parts[2] : 'string';
        properties[key] = { type, title };
        if (parts[3] === 'required') required.push(key);
      }
      await api.post('/v1/capabilities/forms', {
        name: newFormName.trim(),
        description: newFormDesc.trim() || undefined,
        published: true,
        schema: { type: 'object', properties, required },
      });
      void queryClient.invalidateQueries({ queryKey: ['forms'] });
      push(`Đã tạo và phát hành biểu mẫu "${newFormName.trim()}".`);
      setCreateOpen(false);
      setNewFormName('');
      setNewFormDesc('');
    } catch (failure) {
      push((failure as Error)?.message || 'Không thể tạo biểu mẫu mới.', 'bad');
    } finally {
      setCreateBusy(false);
    }
  };

  const handleStartProcess = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!startTarget || startBusy) return;
    setStartBusy(true);
    try {
      await api.post(`/v1/capabilities/processes/${encodeURIComponent(startTarget.id)}/start`, {
        input: startNote.trim() ? { note: startNote.trim() } : {},
      });
      void queryClient.invalidateQueries({ queryKey: ['process-instances'] });
      push(`Đã khởi chạy phiên quy trình "${startTarget.name}".`);
      setStartTarget(null);
      setStartNote('');
    } catch (failure) {
      push((failure as Error)?.message || 'Không thể khởi chạy quy trình.', 'bad');
    } finally {
      setStartBusy(false);
    }
  };

  const handleTransition = async (instanceId: string, node?: string, action = 'complete') => {
    setTransitionBusyId(instanceId);
    try {
      await api.post(`/v1/capabilities/process-instances/${encodeURIComponent(instanceId)}/transition`, {
        action,
        ...(node ? { node } : {}),
      });
      void queryClient.invalidateQueries({ queryKey: ['process-instances'] });
      push(action === 'cancel' ? 'Đã hủy phiên quy trình.' : 'Đã chuyển bước quy trình.');
    } catch (failure) {
      push((failure as Error)?.message || 'Không thể chuyển bước.', 'bad');
    } finally {
      setTransitionBusyId(null);
    }
  };

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">CAPABILITY MODULE</p>
          <h2 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-dx-fg">
            Forms and process orchestration
          </h2>
          <p className="text-sm text-slate-500 dark:text-dx-muted">
            Biểu mẫu JSON-schema có kiểm thử validate trực tiếp, khởi chạy và điều hướng từng bước phiên quy trình có HITL.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/admin/approvals"
            className="rounded-lg border border-dx-line bg-dx-surface px-3 py-1.5 text-xs font-semibold text-dx-fg hover:bg-dx-subtle"
          >
            Cổng duyệt HITL ↗
          </a>
          <a
            href="/admin/workflows"
            className="rounded-lg border border-dx-line bg-dx-surface px-3 py-1.5 text-xs font-semibold text-dx-fg hover:bg-dx-subtle"
          >
            Workflow DAGs ↗
          </a>
          <Button variant="primary" onClick={() => setCreateOpen(true)}>
            <Plus size={14} /> Tạo biểu mẫu mới
          </Button>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card className="overflow-hidden">
          <CardHeader eyebrow="FORMS" title="Form builder & validator" />
          {forms.isLoading ? (
            <div className="grid gap-3 px-5 py-6">
              <div className="h-12 animate-pulse rounded-xl bg-slate-100" />
            </div>
          ) : formRows.length === 0 ? (
            <div className="px-5 pb-6">
              <EmptyState
                title="No forms yet"
                message="Define the first form schema to get started."
                action={
                  <Button variant="primary" onClick={() => setCreateOpen(true)}>
                    <Plus size={14} /> Tạo biểu mẫu
                  </Button>
                }
              />
            </div>
          ) : (
            <TableShell>
              <Thead>
                <Th>Form</Th>
                <Th>Status</Th>
                <Th />
              </Thead>
              <tbody>
                {formRows.map((form) => (
                  <Tr key={form.id}>
                    <Td>
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-slate-900 dark:text-dx-fg">{form.name}</p>
                        <p className="text-xs text-slate-400">
                          v{form.version ?? 1} · {(form.schema?.required ?? []).length} required
                        </p>
                      </div>
                    </Td>
                    <Td>
                      <Pill tone={form.published ? 'ok' : 'neutral'}>
                        {form.published ? 'Published' : 'Draft'}
                      </Pill>
                    </Td>
                    <Td>
                      <button
                        type="button"
                        data-action="form-preview"
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        onClick={() => {
                          setPreviewValues({});
                          setValidateResult(null);
                          setPreviewFormId(form.id);
                        }}
                      >
                        <Eye size={12} /> Preview &amp; Test
                      </button>
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </TableShell>
          )}
        </Card>

        <Card className="overflow-hidden">
          <CardHeader eyebrow="PROCESSES" title="Process definitions" />
          {processes.isLoading ? (
            <div className="grid gap-3 px-5 py-6">
              <div className="h-12 animate-pulse rounded-xl bg-slate-100" />
            </div>
          ) : processRows.length === 0 ? (
            <div className="px-5 pb-6">
              <EmptyState title="No process definitions yet" message="Processes orchestrate HITL gates across lanes." />
            </div>
          ) : (
            <TableShell>
              <Thead>
                <Th>Process</Th>
                <Th>Status</Th>
                <Th />
              </Thead>
              <tbody>
                {processRows.map((process) => (
                  <Tr key={process.id}>
                    <Td>
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-slate-900 dark:text-dx-fg">{process.name}</p>
                        <p className="text-xs text-slate-400">
                          v{process.version ?? 1} · {process.nodes?.length ?? 0} nodes
                        </p>
                      </div>
                    </Td>
                    <Td>
                      <Pill tone={process.published ? 'ok' : 'neutral'}>
                        {process.published ? 'Published' : 'Draft'}
                      </Pill>
                    </Td>
                    <Td>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          data-action="process-inspect"
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          onClick={() => setInspectProcessId(process.id)}
                        >
                          <Network size={12} /> Inspect
                        </button>
                        {process.published ? (
                          <button
                            type="button"
                            className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                            onClick={() => setStartTarget(process)}
                          >
                            <Play size={12} /> Khởi chạy
                          </button>
                        ) : null}
                      </div>
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </TableShell>
          )}
        </Card>
      </div>

      {/* Live Process Instances table */}
      <Card className="overflow-hidden">
        <CardHeader
          eyebrow="EXECUTION"
          title={`Phiên quy trình đang theo dõi (${running} running · ${instanceRows.length} total)`}
          description="Điều hướng các phiên đang chạy theo đồ thị kết nối của quy trình đã phát hành."
        />
        {instances.isError ? (
          <div className="px-5 pb-5">
            <p role="alert" className="text-xs text-red-700">
              Running instances could not be loaded: {(instances.error as Error)?.message}{' '}
              <button type="button" className="font-semibold underline" onClick={() => void instances.refetch()}>
                Retry
              </button>
            </p>
          </div>
        ) : instanceRows.length === 0 ? (
          <div className="px-5 pb-5 text-sm text-slate-500">
            Chưa có phiên quy trình nào. Bấm “Khởi chạy” trên một process đã Publish ở trên.
          </div>
        ) : (
          <TableShell>
            <Thead>
              <Th>Phiên / Quy trình</Th>
              <Th>Bước hiện tại</Th>
              <Th>Trạng thái</Th>
              <Th>Cập nhật</Th>
              <Th />
            </Thead>
            <tbody>
              {instanceRows.map((inst) => {
                const proc = processRows.find((p) => p.id === inst.processId);
                const outgoing =
                  (proc?.connections?.[inst.currentNode]?.main ?? []).flat().map((e) => e.node) ?? [];
                return (
                  <Tr key={inst.id}>
                    <Td>
                      <p className="font-medium text-dx-fg">{proc?.name || inst.processId}</p>
                      <p className="font-mono text-[11px] text-dx-muted">
                        #{inst.id.slice(0, 8)} · v{inst.processVersion}
                      </p>
                    </Td>
                    <Td className="font-mono text-xs">{inst.currentNode}</Td>
                    <Td>
                      <Pill
                        tone={
                          inst.status === 'completed' ? 'ok' : inst.status === 'cancelled' ? 'bad' : 'warn'
                        }
                      >
                        {statusLabel(inst.status)}
                      </Pill>
                    </Td>
                    <Td className="text-xs text-dx-muted">{relativeTime(inst.updatedAt || inst.createdAt)}</Td>
                    <Td>
                      {inst.status === 'running' ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {outgoing.length > 0 ? (
                            outgoing.map((nextNode) => (
                              <button
                                key={nextNode}
                                type="button"
                                disabled={transitionBusyId === inst.id}
                                onClick={() => void handleTransition(inst.id, nextNode, 'complete')}
                                className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100"
                              >
                                <ArrowRight size={11} /> Sang {nextNode}
                              </button>
                            ))
                          ) : (
                            <button
                              type="button"
                              disabled={transitionBusyId === inst.id}
                              onClick={() => void handleTransition(inst.id, undefined, 'complete')}
                              className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100"
                            >
                              <ArrowRight size={11} /> Bước tiếp
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={transitionBusyId === inst.id}
                            onClick={() => void handleTransition(inst.id, undefined, 'cancel')}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
                          >
                            <XCircle size={11} /> Hủy
                          </button>
                        </div>
                      ) : (
                        <span className="text-xs text-dx-muted">
                          {inst.history?.length ?? 0} bước lịch sử
                        </span>
                      )}
                    </Td>
                  </Tr>
                );
              })}
            </tbody>
          </TableShell>
        )}
      </Card>

      {/* Form Preview & Live Validate Modal */}
      <Modal
        open={Boolean(previewFormId)}
        onClose={() => setPreviewFormId(null)}
        title={preview ? `Form preview · ${preview.name}` : 'Form preview'}
        eyebrow="FORM PREVIEW & VALIDATION"
      >
        {previewQuery.isLoading ? (
          <div className="h-24 animate-pulse rounded-xl bg-slate-100" />
        ) : preview ? (
          <form className="grid gap-3" onSubmit={handleValidatePreview}>
            {Object.entries(preview.schema?.properties ?? {}).map(([key, config]) => (
              <label key={key} className="block text-sm font-medium text-slate-700 dark:text-dx-fg">
                {config?.title || key}
                {requiredKeys.has(key) ? <span className="text-red-500"> *</span> : null}
                <input
                  type={config?.type === 'number' || config?.type === 'integer' ? 'number' : 'text'}
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 placeholder-slate-400 shadow-sm"
                  placeholder={config?.type || 'string'}
                  readOnly={Boolean(config?.readOnly)}
                  value={String(previewValues[key] ?? '')}
                  onChange={(e) => setPreviewValues((prev) => ({ ...prev, [key]: e.target.value }))}
                />
              </label>
            ))}
            {Object.keys(preview.schema?.properties ?? {}).length === 0 ? (
              <p className="text-sm text-slate-500">This schema has no fields.</p>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <Button variant="primary" type="submit" disabled={validateBusy}>
                  {validateBusy ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                  Kiểm thử hợp lệ (Validate)
                </Button>
                {validateResult ? (
                  validateResult.valid ? (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                      <CheckCircle2 size={14} /> Dữ liệu hợp lệ theo JSON-Schema!
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700">
                      <AlertTriangle size={14} />{' '}
                      {validateResult.errors
                        .map((e) => (typeof e === 'string' ? e : `${e.field || ''}: ${e.message || ''}`))
                        .join('; ')}
                    </span>
                  )
                ) : null}
              </div>
            )}
          </form>
        ) : (
          <p className="text-sm text-slate-500">The form could not be loaded.</p>
        )}
      </Modal>

      {/* Create Form Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Tạo biểu mẫu JSON-Schema mới"
        eyebrow="FORMS"
        wide
      >
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {FORM_PRESETS.map((preset) => (
              <button
                key={preset.name}
                type="button"
                onClick={() => {
                  setNewFormName(preset.name);
                  setNewFormDesc(preset.description);
                  setNewFormFieldsText(
                    Object.entries(preset.schema.properties)
                      .map(([k, p]) => `${k}:${p.title}:${p.type}:${preset.schema.required.includes(k) ? 'required' : 'optional'}`)
                      .join('\n'),
                  );
                }}
                className="rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
              >
                Mẫu: {preset.name}
              </button>
            ))}
          </div>
          <form onSubmit={handleCreateForm} className="grid gap-3">
            <Field label="Tên biểu mẫu" required>
              <input
                className={inputClassName}
                value={newFormName}
                onChange={(e) => setNewFormName(e.target.value)}
                required
              />
            </Field>
            <Field label="Mô tả nghiệp vụ">
              <input
                className={inputClassName}
                value={newFormDesc}
                onChange={(e) => setNewFormDesc(e.target.value)}
              />
            </Field>
            <Field label="Danh sách trường (mỗi dòng: key:Nhãn hiển thị:string|number:required|optional)">
              <textarea
                rows={4}
                className={`${inputClassName} font-mono text-xs`}
                value={newFormFieldsText}
                onChange={(e) => setNewFormFieldsText(e.target.value)}
              />
            </Field>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setCreateOpen(false)}>
                Hủy
              </Button>
              <Button variant="primary" type="submit" disabled={createBusy || !newFormName.trim()}>
                {createBusy ? 'Đang lưu…' : 'Tạo & Phát hành'}
              </Button>
            </div>
          </form>
        </div>
      </Modal>

      {/* Start Process Modal */}
      <Modal
        open={Boolean(startTarget)}
        onClose={() => setStartTarget(null)}
        title={startTarget ? `Khởi chạy · ${startTarget.name}` : 'Khởi chạy quy trình'}
        eyebrow="START PROCESS INSTANCE"
      >
        <form onSubmit={handleStartProcess} className="grid gap-3">
          <Field label="Ghi chú / Dữ liệu khởi tạo (tùy chọn)">
            <input
              className={inputClassName}
              value={startNote}
              onChange={(e) => setStartNote(e.target.value)}
              placeholder="vd: Yêu cầu xử lý từ phòng điều hành"
              autoFocus
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setStartTarget(null)}>
              Hủy
            </Button>
            <Button variant="primary" type="submit" disabled={startBusy}>
              {startBusy ? 'Đang khởi chạy…' : 'Bắt đầu phiên mới'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Process Graph Modal */}
      <Modal
        open={Boolean(inspectProcessId)}
        onClose={() => setInspectProcessId(null)}
        title={inspected ? `Process inspector · ${inspected.name}` : 'Process inspector'}
        eyebrow="PROCESS"
        wide
      >
        {inspected ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Pill tone={inspected.published ? 'ok' : 'neutral'}>
                {inspected.published ? 'Published' : 'Draft'}
              </Pill>
              <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 font-mono text-xs font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-200">
                v{inspected.version ?? 1}
              </span>
              <span className="rounded-full bg-amber-50 px-2.5 py-0.5 font-mono text-xs font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-200">
                SLA: {inspected.slaMinutes ?? 'Không giới hạn'} phút
              </span>
            </div>
            <ProcessFlowVisualizer nodes={inspected.nodes ?? []} />
          </div>
        ) : (
          <p className="text-sm text-slate-500">The process could not be found.</p>
        )}
      </Modal>
    </section>
  );
}
