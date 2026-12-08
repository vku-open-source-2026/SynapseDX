// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** Forms & process lane: JSON-schema validation, process launch, running instances & transitions. */
import { useWorkspaceText } from "../../../lib/workspace-copy";
import { useState, type FormEvent } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, Network, Play, Plus, ArrowRight, XCircle, CheckCircle2, AlertTriangle, Loader2, Send, Copy, ExternalLink, ShieldAlert } from 'lucide-react';
import { api } from '../../../lib/api';
import { formatApiError } from '../../../lib/httpClient';
import { relativeTime, statusLabel } from '../../../lib/format';
import { useAdminT } from '../../../lib/i18n-context';
import { useToastStore } from '../../../stores/toastStore';
import {
  Button,
  SmallButton,
  Card,
  CardHeader,
  ConfirmDialog,
  EmptyState,
  Field,
  Pill,
  Skeleton,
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
  format?: string;
  pokaYokeRule?: string;
  min?: number;
  max?: number;
  pattern?: string;
}

interface FormItem {
  id: string;
  name: string;
  description?: string;
  version?: number;
  published?: boolean;
  public?: boolean;
  targetDatasetId?: string;
  requireApproval?: boolean;
  schema?: { properties?: Record<string, FormProperty>; required?: string[] };
}

interface FormSubmission {
  id: string;
  formId: string;
  status?: string;
  approvalId?: string;
  datasetRecordId?: string;
  values?: Record<string, unknown>;
  submittedBy?: string;
  createdAt?: string;
}

interface DatasetChoice {
  id: string;
  name: string;
  title?: string;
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
  overdue?: boolean;
  slaDeadline?: string;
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
  const uiCopy = useWorkspaceText();
  const queryClient = useQueryClient();
  const push = useToastStore((state) => state.push);
  const t = useAdminT();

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
  const [previewTab, setPreviewTab] = useState<'runner' | 'submissions'>('runner');
  const [previewValues, setPreviewValues] = useState<Record<string, unknown>>({});
  const [validateBusy, setValidateBusy] = useState(false);
  const [submitBusy, setSubmitBusy] = useState(false);
  const [validateResult, setValidateResult] = useState<{
    valid: boolean;
    errors: Array<{ field?: string; message?: string } | string>;
  } | null>(null);
  const [submitResult, setSubmitResult] = useState<{
    submissionId?: string;
    status?: string;
    approvalId?: string;
    datasetRecordId?: string;
  } | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [newFormName, setNewFormName] = useState('');
  const [newFormDesc, setNewFormDesc] = useState('');
  const [newFormFieldsText, setNewFormFieldsText] = useState(
    'title:Tiêu đề đề xuất:string:required:non_empty\nphone:Số điện thoại:string:required:vn_phone\namount:Giá trị (VNĐ):number:required:positive_number',
  );
  const [newFormTargetDatasetId, setNewFormTargetDatasetId] = useState('');
  const [newFormRequireApproval, setNewFormRequireApproval] = useState(true);
  const [newFormPublic, setNewFormPublic] = useState(true);
  const [createBusy, setCreateBusy] = useState(false);

  const [inspectProcessId, setInspectProcessId] = useState<string | null>(null);
  const [startTarget, setStartTarget] = useState<ProcessItem | null>(null);
  const [startNote, setStartNote] = useState('');
  const [startBusy, setStartBusy] = useState(false);
  const [transitionBusyId, setTransitionBusyId] = useState<string | null>(null);
  const [cancelInstanceTarget, setCancelInstanceTarget] = useState<ProcessInstance | null>(null);

  const datasetsQuery = useQuery({
    queryKey: ['forms-module', 'datasets'],
    queryFn: () => api.get<DatasetChoice[]>('/v1/capabilities/datasets?limit=100'),
    retry: false,
  });
  const submissionsQuery = useQuery({
    queryKey: ['forms', previewFormId, 'submissions'],
    enabled: Boolean(previewFormId) && previewTab === 'submissions',
    queryFn: () =>
      api.get<{ items?: FormSubmission[] }>(
        `/v1/capabilities/forms/${encodeURIComponent(previewFormId!)}/submissions`,
      ),
    retry: false,
  });
  const previewQuery = useQuery({
    queryKey: ['forms', previewFormId],
    enabled: Boolean(previewFormId),
    queryFn: () => api.get<{ form: FormItem }>(`/v1/capabilities/forms/${encodeURIComponent(previewFormId!)}`),
    retry: false,
  });
  const preview = previewQuery.data?.form;
  const requiredKeys = new Set(preview?.schema?.required ?? []);

  const inspected = (processes.data?.items ?? []).find((item) => item.id === inspectProcessId) ?? null;

  const buildCleanedValues = (form: FormItem) => {
    const cleaned: Record<string, unknown> = {};
    for (const [k, prop] of Object.entries(form.schema?.properties ?? {})) {
      const raw = previewValues[k];
      if (raw === undefined || raw === '') continue;
      cleaned[k] = prop?.type === 'number' || prop?.type === 'integer' ? Number(raw) : raw;
    }
    return cleaned;
  };

  const handleValidatePreview = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!preview || validateBusy) return;
    setValidateBusy(true);
    setValidateResult(null);
    try {
      const cleaned = buildCleanedValues(preview);
      const res = await api.post<{
        valid: boolean;
        errors: Array<{ field?: string; message?: string } | string>;
      }>(`/v1/capabilities/forms/${encodeURIComponent(preview.id)}/validate`, { values: cleaned });
      setValidateResult(res);
    } catch (failure) {
      push(formatApiError(failure, t('Không thể kiểm thử biểu mẫu.', 'The form could not be validated.')), 'bad');
    } finally {
      setValidateBusy(false);
    }
  };

  const handleSubmitFormValues = async () => {
    if (!preview || submitBusy) return;
    setSubmitBusy(true);
    setValidateResult(null);
    setSubmitResult(null);
    try {
      const cleaned = buildCleanedValues(preview);
      const res = await api.post<{
        submission?: FormSubmission;
        approvalId?: string;
        datasetRecordId?: string;
      }>(`/v1/capabilities/forms/${encodeURIComponent(preview.id)}/submit`, { values: cleaned });
      setSubmitResult({
        submissionId: res.submission?.id,
        status: res.submission?.status,
        approvalId: res.approvalId ?? res.submission?.approvalId,
        datasetRecordId: res.datasetRecordId ?? res.submission?.datasetRecordId,
      });
      void queryClient.invalidateQueries({ queryKey: ['forms', preview.id, 'submissions'] });
      push(t('Đã tiếp nhận hồ sơ biểu mẫu!', 'Form submission recorded!'));
    } catch (failure) {
      push(formatApiError(failure, t('Dữ liệu bị chặn bởi rào chắn Poka-Yoke.', 'Submission rejected by validation rules.')), 'bad');
    } finally {
      setSubmitBusy(false);
    }
  };

  const handleCreateForm = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!newFormName.trim() || createBusy) return;
    setCreateBusy(true);
    try {
      const properties: Record<string, FormProperty> = {};
      const required: string[] = [];
      for (const line of newFormFieldsText.split(/\r?\n/)) {
        const parts = line.split(':').map((s) => s.trim());
        if (!parts[0]) continue;
        const key = parts[0];
        const title = parts[1] || key;
        const type = ['number', 'integer', 'boolean'].includes(parts[2] || '') ? parts[2] : 'string';
        const prop: FormProperty = { type, title };
        const rule = parts[4];
        if (rule === 'vn_phone') prop.pokaYokeRule = 'vn_phone';
        else if (rule === 'email') {
          prop.format = 'email';
          prop.pokaYokeRule = 'email';
        } else if (rule === 'non_empty') prop.pokaYokeRule = 'non_empty';
        else if (rule === 'positive_number') {
          prop.pokaYokeRule = 'positive_number';
          prop.min = 1;
        }
        properties[key] = prop;
        if (parts[3] === 'required') required.push(key);
      }
      await api.post('/v1/capabilities/forms', {
        name: newFormName.trim(),
        description: newFormDesc.trim() || undefined,
        published: true,
        public: newFormPublic,
        requireApproval: newFormRequireApproval,
        ...(newFormTargetDatasetId ? { targetDatasetId: newFormTargetDatasetId } : {}),
        schema: { type: 'object', properties, required },
      });
      void queryClient.invalidateQueries({ queryKey: ['forms'] });
      push(t(`Đã tạo và phát hành biểu mẫu "${newFormName.trim()}".`, `Created and published "${newFormName.trim()}".`));
      setCreateOpen(false);
      setNewFormName('');
      setNewFormDesc('');
    } catch (failure) {
      push(formatApiError(failure, t('Không thể tạo biểu mẫu mới.', 'The form could not be created.')), 'bad');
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
      push(t(`Đã khởi chạy phiên quy trình "${startTarget.name}".`, `Started process "${startTarget.name}".`));
      setStartTarget(null);
      setStartNote('');
    } catch (failure) {
      push(formatApiError(failure, t('Không thể khởi chạy quy trình.', 'The process could not be started.')), 'bad');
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
      push(
        action === 'cancel'
          ? t('Đã hủy phiên quy trình.', 'Process instance cancelled.')
          : t('Đã chuyển bước quy trình.', 'Process transitioned.'),
      );
    } catch (failure) {
      push(formatApiError(failure, t('Không thể chuyển bước.', 'The transition failed.')), 'bad');
    } finally {
      setTransitionBusyId(null);
    }
  };

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-dx-muted">{uiCopy("CAPABILITY MODULE")}</p>
          <h2 className="text-lg font-semibold tracking-tight text-dx-fg">
            {uiCopy("Forms and process orchestration")}
          </h2>
          <p className="text-sm text-dx-muted">
            {t(
              'Biểu mẫu JSON-schema có kiểm thử validate trực tiếp, khởi chạy và điều hướng từng bước phiên quy trình có HITL.',
              'JSON-schema forms with live validation, launchable processes, and step-by-step HITL transitions.',
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/admin/approvals"
            className="rounded-lg border border-dx-line bg-dx-surface px-3 py-1.5 text-xs font-semibold text-dx-fg hover:bg-dx-subtle"
          >
            {t('Cổng duyệt HITL ↗', 'HITL Approvals ↗')}
          </Link>
          <Link
            to="/admin/workflows"
            className="rounded-lg border border-dx-line bg-dx-surface px-3 py-1.5 text-xs font-semibold text-dx-fg hover:bg-dx-subtle"
          >
            {uiCopy("Workflow DAGs ↗")}
          </Link>
          <Button type="button" variant="primary" onClick={() => setCreateOpen(true)}>
            <Plus size={14} aria-hidden="true" /> {t('Tạo biểu mẫu mới', 'New form')}
          </Button>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card className="overflow-hidden">
          <CardHeader eyebrow="FORMS" title={uiCopy("Form builder & validator")} />
          {forms.isLoading ? (
            <div className="grid gap-3 px-5 py-6">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : forms.isError ? (
            <div className="px-5 py-6">
              <EmptyState
                title={t('Không thể tải biểu mẫu', 'Forms could not be loaded')}
                message={formatApiError(forms.error, t('Kiểm tra kết nối và thử lại.', 'Check your connection and retry.'))}
                action={<Button type="button" variant="primary" onClick={() => void forms.refetch()}>{uiCopy("Retry")}</Button>}
              />
            </div>
          ) : formRows.length === 0 ? (
            <div className="px-5 pb-6">
              <EmptyState
                title={uiCopy("No forms yet")}
                message={uiCopy("Define the first form schema to get started.")}
                action={
                  <Button type="button" variant="primary" onClick={() => setCreateOpen(true)}>
                    <Plus size={14} aria-hidden="true" /> {t('Tạo biểu mẫu', 'New form')}
                  </Button>
                }
              />
            </div>
          ) : (
            <TableShell>
              <Thead>
                <Th>{uiCopy("Form")}</Th>
                <Th>{uiCopy("Status")}</Th>
                <Th>Actions</Th>
              </Thead>
              <tbody>
                {formRows.map((form) => (
                  <Tr key={form.id}>
                    <Td>
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-dx-fg">{form.name}</p>
                        <p className="text-xs text-dx-muted">
                          v{form.version ?? 1} · {(form.schema?.required ?? []).length} {" "}{uiCopy("required")}
                        </p>
                      </div>
                    </Td>
                    <Td>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Pill tone={form.published ? 'ok' : 'neutral'}>
                          {form.published ? uiCopy("Published") : uiCopy("Draft")}
                        </Pill>
                        {form.public ? <Pill tone="ok">{uiCopy("Public link")}</Pill> : null}
                        {form.requireApproval ? <Pill tone="warn">HITL</Pill> : null}
                      </div>
                    </Td>
                    <Td>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <SmallButton
                          data-action="form-preview"
                          onClick={() => {
                            setPreviewValues({});
                            setValidateResult(null);
                            setSubmitResult(null);
                            setPreviewTab('runner');
                            setPreviewFormId(form.id);
                          }}
                        >
                          <Eye size={12} aria-hidden="true" /> {" "}{uiCopy("Preview & Submit")}
                        </SmallButton>
                        <Link
                          to="/forms/$formId"
                          params={{ formId: form.id }}
                          className="inline-flex items-center gap-1 rounded-lg border border-dx-line px-2 py-1 text-[11px] font-semibold text-dx-muted hover:text-indigo-600"
                        >
                          <ExternalLink size={11} /> {" "}{uiCopy("Public")}
                        </Link>
                      </div>
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </TableShell>
          )}
        </Card>

        <Card className="overflow-hidden">
          <CardHeader eyebrow="PROCESSES" title={uiCopy("Process definitions")} />
          {processes.isLoading ? (
            <div className="grid gap-3 px-5 py-6">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : processes.isError ? (
            <div className="px-5 py-6">
              <EmptyState
                title={t('Không thể tải định nghĩa quy trình', 'Processes could not be loaded')}
                message={formatApiError(processes.error, t('Kiểm tra kết nối và thử lại.', 'Check your connection and retry.'))}
                action={<Button type="button" variant="primary" onClick={() => void processes.refetch()}>{uiCopy("Retry")}</Button>}
              />
            </div>
          ) : processRows.length === 0 ? (
            <div className="px-5 pb-6">
              <EmptyState title={uiCopy("No process definitions yet")} message={uiCopy("Processes orchestrate HITL gates across lanes.")} />
            </div>
          ) : (
            <TableShell>
              <Thead>
                <Th>{uiCopy("Process")}</Th>
                <Th>{uiCopy("Status")}</Th>
                <Th>Actions</Th>
              </Thead>
              <tbody>
                {processRows.map((process) => (
                  <Tr key={process.id}>
                    <Td>
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-dx-fg">{process.name}</p>
                        <p className="text-xs text-dx-muted">
                          v{process.version ?? 1} · {process.nodes?.length ?? 0} {" "}{uiCopy("nodes")}
                        </p>
                      </div>
                    </Td>
                    <Td>
                      <Pill tone={process.published ? 'ok' : 'neutral'}>
                        {process.published ? uiCopy("Published") : uiCopy("Draft")}
                      </Pill>
                    </Td>
                    <Td>
                      <div className="flex items-center gap-1.5">
                        <SmallButton
                          data-action="process-inspect"
                          onClick={() => setInspectProcessId(process.id)}
                        >
                          <Network size={12} aria-hidden="true" /> {" "}{uiCopy("Inspect")}
                        </SmallButton>
                        {process.published ? (
                          <SmallButton
                            className="border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:border-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-200"
                            onClick={() => setStartTarget(process)}
                          >
                            <Play size={12} aria-hidden="true" /> {t('Khởi chạy', 'Start')}
                          </SmallButton>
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
          title={t(`Phiên quy trình đang theo dõi (${running} running · ${instanceRows.length} total)`, `Active process instances (${running} running · ${instanceRows.length} total)`)}
          description={t('Điều hướng các phiên đang chạy theo đồ thị kết nối của quy trình đã phát hành.', 'Advance running process instances along the published process graph.')}
        />
        {instances.isLoading ? (
          <div className="grid gap-3 px-5 pb-6">
            <Skeleton className="h-12 w-full" />
          </div>
        ) : instances.isError ? (
          <div className="px-5 pb-5">
            <p role="alert" className="text-xs text-red-700">
              {uiCopy("Running instances could not be loaded:")}{" "} {(instances.error as Error)?.message}{' '}
              <button type="button" className="font-semibold underline" onClick={() => void instances.refetch()}>
                {uiCopy("Retry")}
              </button>
            </p>
          </div>
        ) : instanceRows.length === 0 ? (
          <div className="px-5 pb-5 text-sm text-slate-500">
            {uiCopy("Chưa có phiên quy trình nào. Bấm “Khởi chạy” trên một process đã Publish ở trên.")}
          </div>
        ) : (
          <TableShell>
            <Thead>
              <Th>{uiCopy("Phiên / Quy trình")}</Th>
              <Th>{uiCopy("Bước hiện tại")}</Th>
              <Th>{uiCopy("Trạng thái")}</Th>
              <Th>{uiCopy("Cập nhật")}</Th>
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
                        #{inst.id.slice(0, 8)} {" "}{uiCopy("· v")}{inst.processVersion}
                      </p>
                    </Td>
                    <Td className="font-mono text-xs">{inst.currentNode}</Td>
                    <Td>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Pill
                          tone={
                            inst.status === 'completed' ? 'ok' : inst.status === 'cancelled' ? 'bad' : 'warn'
                          }
                        >
                          {statusLabel(inst.status)}
                        </Pill>
                        {inst.overdue ? (
                          <Pill tone="bad">
                            <ShieldAlert size={11} /> {" "}{uiCopy("Quá hạn SLA")}
                          </Pill>
                        ) : null}
                      </div>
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
                                <ArrowRight size={11} /> {" "}{uiCopy("Sang")}{" "} {nextNode}
                              </button>
                            ))
                          ) : (
                            <button
                              type="button"
                              disabled={transitionBusyId === inst.id}
                              onClick={() => void handleTransition(inst.id, undefined, 'complete')}
                              className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100"
                            >
                              <ArrowRight size={11} /> {" "}{uiCopy("Bước tiếp")}
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={transitionBusyId === inst.id}
                            onClick={() => setCancelInstanceTarget(inst)}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-300 dark:hover:bg-rose-950/60"
                          >
                            <XCircle size={11} aria-hidden="true" /> {t('Hủy', 'Cancel')}
                          </button>
                        </div>
                      ) : (
                        <span className="text-xs text-dx-muted">
                          {inst.history?.length ?? 0} {" "}{uiCopy("bước lịch sử")}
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

      {/* Form Preview, Poka-Yoke Submit & Submissions Modal */}
      <Modal
        open={Boolean(previewFormId)}
        onClose={() => setPreviewFormId(null)}
        dismissible={!validateBusy && !submitBusy}
        title={preview ? `Form · ${preview.name}` : uiCopy("Form preview")}
        eyebrow={uiCopy("POKA-YOKE FORM RUNNER")}
        wide
      >
        {previewQuery.isLoading ? (
          <Skeleton className="h-24 w-full" />
        ) : preview ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dx-line bg-dx-subtle/50 px-3 py-2 text-xs">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPreviewTab('runner')}
                  className={`rounded-lg px-2.5 py-1 font-semibold ${
                    previewTab === 'runner'
                      ? 'bg-indigo-600 text-white'
                      : 'text-dx-muted hover:text-dx-fg'
                  }`}
                >
                  {uiCopy("Điền & Gửi (Runner)")}
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewTab('submissions')}
                  className={`rounded-lg px-2.5 py-1 font-semibold ${
                    previewTab === 'submissions'
                      ? 'bg-indigo-600 text-white'
                      : 'text-dx-muted hover:text-dx-fg'
                  }`}
                >
                  {uiCopy("Hồ sơ đã nộp")}
                </button>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const url = `${window.location.origin}/forms/${encodeURIComponent(preview.id)}`;
                    void navigator.clipboard?.writeText(url);
                    push('Đã sao chép liên kết biểu mẫu công khai');
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-dx-line bg-dx-surface px-2.5 py-1 font-semibold text-dx-fg hover:bg-dx-subtle"
                >
                  <Copy size={12} /> {" "}{uiCopy("Copy link")}
                </button>
                <Link
                  to="/forms/$formId"
                  params={{ formId: preview.id }}
                  className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1 font-semibold text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950 dark:text-indigo-300"
                >
                  <ExternalLink size={12} /> {" "}{uiCopy("Mở trang công khai")}
                </Link>
              </div>
            </div>

            {previewTab === 'runner' ? (
              <form className="grid gap-3" onSubmit={handleValidatePreview}>
                {Object.entries(preview.schema?.properties ?? {}).map(([key, config]) => (
                  <label key={key} className="block text-sm font-medium text-dx-fg">
                    <span className="flex items-center justify-between gap-2">
                      <span>
                        {config?.title || key}
                        {requiredKeys.has(key) ? (
                          <span className="text-red-500" aria-hidden="true"> *</span>
                        ) : null}
                      </span>
                      {config?.pokaYokeRule ? (
                        <span className="rounded bg-amber-50 px-1.5 py-0.5 font-mono text-[10px] text-amber-800 dark:bg-amber-950/60 dark:text-amber-200">
                          {uiCopy("Poka-Yoke:")}{" "} {config.pokaYokeRule}
                        </span>
                      ) : null}
                    </span>
                    <input
                      type={config?.type === 'number' || config?.type === 'integer' ? 'number' : 'text'}
                      className="mt-1.5 w-full rounded-xl border border-dx-line bg-dx-surface px-3 py-2 text-sm text-dx-fg placeholder:text-dx-muted shadow-sm"
                      placeholder={config?.pokaYokeRule === 'vn_phone' ? '09xxxxxxxx' : config?.type || uiCopy("string")}
                      readOnly={Boolean(config?.readOnly)}
                      value={String(previewValues[key] ?? '')}
                      onChange={(e) => setPreviewValues((prev) => ({ ...prev, [key]: e.target.value }))}
                    />
                  </label>
                ))}
                {Object.keys(preview.schema?.properties ?? {}).length === 0 ? (
                  <p className="text-sm text-dx-muted">{uiCopy("This schema has no fields.")}</p>
                ) : (
                  <div className="space-y-2 pt-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Button variant="ghost" type="submit" disabled={validateBusy || submitBusy}>
                        {validateBusy ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                        {uiCopy("Kiểm thử Poka-Yoke")}
                      </Button>
                      <Button
                        variant="primary"
                        type="button"
                        disabled={validateBusy || submitBusy}
                        onClick={() => void handleSubmitFormValues()}
                      >
                        {submitBusy ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                        {uiCopy("Gửi biểu mẫu (Submit)")}
                      </Button>
                    </div>
                    {validateResult ? (
                      validateResult.valid ? (
                        <p className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                          <CheckCircle2 size={14} /> {" "}{uiCopy("Dữ liệu đạt toàn bộ rào chắn Poka-Yoke & JSON-Schema!")}
                        </p>
                      ) : (
                        <p className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700">
                          <AlertTriangle size={14} />{' '}
                          {validateResult.errors
                            .map((e) => (typeof e === 'string' ? e : `${e.field || ''}: ${e.message || ''}`))
                            .join('; ')}
                        </p>
                      )
                    ) : null}
                    {submitResult ? (
                      <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
                        <p className="font-semibold">
                          {uiCopy("Đã ghi nhận Submission #")}{submitResult.submissionId?.slice(0, 8)} {" "}{uiCopy("· Trạng thái:")}{" "} {submitResult.status || 'submitted'}
                        </p>
                        {submitResult.approvalId ? (
                          <p className="mt-1">{uiCopy("Đã tạo phiếu duyệt HITL:")}{" "} {submitResult.approvalId}</p>
                        ) : null}
                        {submitResult.datasetRecordId ? (
                          <p className="mt-1">{uiCopy("Đã nạp vào Dataset Record:")}{" "} {submitResult.datasetRecordId}</p>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                )}
              </form>
            ) : submissionsQuery.isLoading ? (
              <Skeleton className="h-24 w-full" />
            ) : (submissionsQuery.data?.items ?? []).length === 0 ? (
              <p className="text-sm text-dx-muted">{uiCopy("Chưa có lượt gửi nào cho biểu mẫu này.")}</p>
            ) : (
              <div className="max-h-72 space-y-2 overflow-y-auto">
                {(submissionsQuery.data?.items ?? []).map((sub) => (
                  <div
                    key={sub.id}
                    className="rounded-xl border border-dx-line bg-dx-subtle/40 p-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-dx-fg">#{sub.id.slice(0, 8)}</span>
                      <div className="flex items-center gap-1.5">
                        <Pill tone={sub.status === 'ingested' || sub.status === 'approved' ? 'ok' : 'warn'}>
                          {sub.status || 'submitted'}
                        </Pill>
                        <span className="text-dx-muted">{relativeTime(sub.createdAt)}</span>
                      </div>
                    </div>
                    <pre className="mt-2 overflow-x-auto text-[11px] text-dx-muted">
                      {JSON.stringify(sub.values ?? {}, null, 2)}
                    </pre>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <p className="text-sm text-slate-500">{uiCopy("The form could not be loaded.")}</p>
        )}
      </Modal>

      {/* Create Form Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        dismissible={!createBusy}
        title={t('Tạo biểu mẫu JSON-Schema mới', 'New JSON-Schema form')}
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
                {uiCopy("Mẫu:")}{" "} {preset.name}
              </button>
            ))}
          </div>
          <form onSubmit={handleCreateForm} className="grid gap-3">
            <Field label={uiCopy("Tên biểu mẫu")} required>
              <input
                className={inputClassName}
                value={newFormName}
                onChange={(e) => setNewFormName(e.target.value)}
                required
              />
            </Field>
            <Field label={uiCopy("Mô tả nghiệp vụ")}>
              <input
                className={inputClassName}
                value={newFormDesc}
                onChange={(e) => setNewFormDesc(e.target.value)}
              />
            </Field>
            <Field label={uiCopy("Danh sách trường & Poka-Yoke (key:Nhãn:string|number:required|optional:rule)")}>
              <div className="mb-1.5 flex flex-wrap gap-1.5">
                {[
                  { label: '+ SĐT VN', line: 'phone:Số điện thoại:string:required:vn_phone' },
                  { label: '+ Email', line: 'email:Email liên hệ:string:required:email' },
                  { label: '+ Số dương', line: 'quantity:Số lượng:number:required:positive_number' },
                ].map((chip) => (
                  <button
                    key={chip.label}
                    type="button"
                    onClick={() =>
                      setNewFormFieldsText((prev) => (prev.trim() ? `${prev.trim()}\n${chip.line}` : chip.line))
                    }
                    className="rounded border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
              <textarea
                rows={4}
                className={`${inputClassName} font-mono text-xs`}
                value={newFormFieldsText}
                onChange={(e) => setNewFormFieldsText(e.target.value)}
              />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={uiCopy("Đích lưu Dataset (tùy chọn)")}>
                <select
                  className={inputClassName}
                  value={newFormTargetDatasetId}
                  onChange={(e) => setNewFormTargetDatasetId(e.target.value)}
                >
                  <option value="">{uiCopy("Không nạp Dataset tự động")}</option>
                  {(datasetsQuery.data ?? []).map((ds) => (
                    <option key={ds.id} value={ds.id}>
                      {ds.title || ds.name}
                    </option>
                  ))}
                </select>
              </Field>
              <div className="flex flex-col justify-center gap-2 pt-2 text-xs text-dx-fg">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={newFormRequireApproval}
                    onChange={(e) => setNewFormRequireApproval(e.target.checked)}
                  />
                  {uiCopy("Yêu cầu duyệt HITL trước khi ghi nhận")}
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={newFormPublic}
                    onChange={(e) => setNewFormPublic(e.target.checked)}
                  />
                  {uiCopy("Cho phép mở biểu mẫu công khai (/forms/<id>)")}
                </label>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" disabled={createBusy} onClick={() => setCreateOpen(false)}>
                {t('Hủy', 'Cancel')}
              </Button>
              <Button variant="primary" type="submit" disabled={createBusy || !newFormName.trim()}>
                {createBusy ? t('Đang lưu…', 'Saving…') : t('Tạo & Phát hành', 'Create & Publish')}
              </Button>
            </div>
          </form>
        </div>
      </Modal>

      {/* Start Process Modal */}
      <Modal
        open={Boolean(startTarget)}
        onClose={() => setStartTarget(null)}
        dismissible={!startBusy}
        title={startTarget ? `${t('Khởi chạy', 'Start')} · ${startTarget.name}` : t('Khởi chạy quy trình', 'Start process')}
        eyebrow={uiCopy("START PROCESS INSTANCE")}
      >
        <form onSubmit={handleStartProcess} className="grid gap-3">
          <Field label={t('Ghi chú / Dữ liệu khởi tạo (tùy chọn)', 'Initial note / payload (optional)')}>
            <input
              className={inputClassName}
              value={startNote}
              onChange={(e) => setStartNote(e.target.value)}
              placeholder={t('vd: Yêu cầu xử lý từ phòng điều hành', 'e.g. Ops dispatch request')}
              autoFocus
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" disabled={startBusy} onClick={() => setStartTarget(null)}>
              {t('Hủy', 'Cancel')}
            </Button>
            <Button variant="primary" type="submit" disabled={startBusy}>
              {startBusy ? t('Đang khởi chạy…', 'Starting…') : t('Bắt đầu phiên mới', 'Start instance')}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(cancelInstanceTarget)}
        title={t('Hủy phiên quy trình đang chạy?', 'Cancel running process instance?')}
        message={
          cancelInstanceTarget
            ? t(
                `Phiên #${cancelInstanceTarget.id.slice(0, 8)} ở bước "${cancelInstanceTarget.currentNode}" sẽ dừng vĩnh viễn và không thể chuyển tiếp.`,
                `Instance #${cancelInstanceTarget.id.slice(0, 8)} at step "${cancelInstanceTarget.currentNode}" will stop permanently.`,
              )
            : ''
        }
        label={t('Hủy phiên', 'Cancel instance')}
        danger
        busy={Boolean(cancelInstanceTarget && transitionBusyId === cancelInstanceTarget.id)}
        onCancel={() => setCancelInstanceTarget(null)}
        onConfirm={() => {
          if (!cancelInstanceTarget) return;
          const target = cancelInstanceTarget;
          setCancelInstanceTarget(null);
          void handleTransition(target.id, undefined, 'cancel');
        }}
      />

      {/* Process Graph Modal */}
      <Modal
        open={Boolean(inspectProcessId)}
        onClose={() => setInspectProcessId(null)}
        title={inspected ? `Process inspector · ${inspected.name}` : uiCopy("Process inspector")}
        eyebrow="PROCESS"
        wide
      >
        {inspected ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Pill tone={inspected.published ? 'ok' : 'neutral'}>
                {inspected.published ? uiCopy("Published") : uiCopy("Draft")}
              </Pill>
              <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 font-mono text-xs font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-200">
                v{inspected.version ?? 1}
              </span>
              <span className="rounded-full bg-amber-50 px-2.5 py-0.5 font-mono text-xs font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-200">
                {uiCopy("SLA:")}{" "} {inspected.slaMinutes ?? 'Không giới hạn'} {" "}{uiCopy("phút")}
              </span>
            </div>
            <ProcessFlowVisualizer nodes={inspected.nodes ?? []} />
          </div>
        ) : (
          <p className="text-sm text-slate-500">{uiCopy("The process could not be found.")}</p>
        )}
      </Modal>
    </section>
  );
}
