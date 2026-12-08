// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/**
 * OCR Business Intelligence Pipeline:
 * 1) Ingest (1-click Vietnamese operational presets, structured text paste, or image scan).
 * 2) Human-in-the-loop (HITL) field review + PII redaction.
 * 3) Auto-classify & execute downstream flows:
 *    - Công điện / Chỉ đạo -> Parse & batch-create Project Tasks
 *    - Hóa đơn / Phiếu chi -> Reconcile line-items & submit 4-eyes HITL Budget Approval
 *    - Bảng kê mua sắm -> Register City Infrastructure Assets (prefill asset-create)
 *    - Biên bản sự cố -> Redact PII, open City Incident/Maintenance & index into RAG
 */
import { useWorkspaceText } from "../../../lib/workspace-copy";
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ShieldCheck,
  ScanText,
  Check,
  X,
  Upload,
  Loader2,
  ClipboardList,
  Receipt,
  PackagePlus,
  Siren,
  Sparkles,
  FileText,
  AlertTriangle,
  ArrowUpRight,
  Wrench,
  CheckCheck,
  Database,
} from 'lucide-react';
import { api } from '../../../lib/api';
import { formatApiError, httpClient } from '../../../lib/httpClient';
import { statusLabel, statusTone } from '../../../lib/format';
import {
  OCR_DEMO_PRESETS,
  analyzeOcrJob,
  formatVnd,
  type OcrDocumentKind,
  type OcrJobLike,
  type OcrBusinessAnalysis,
} from '../../../lib/ocrBusiness';
import { useToastStore } from '../../../stores/toastStore';
import {
  Button,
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
  selectClassName,
} from '../../../components/ui';
import { Modal } from '../../../components/Modal';

interface OcrField {
  name: string;
  value: string | number;
  confidence?: number;
  status: string;
  page?: number;
}

interface OcrJob extends OcrJobLike {
  fields?: OcrField[];
  createdAt?: string;
}

interface FileMeta {
  id: string;
  filename: string;
}

interface ProjectOption {
  id: string;
  name: string;
}

const OCR_ACCEPT = 'image/png,image/jpeg,image/tiff,image/bmp,image/webp,image/gif';

type IngestTab = 'presets' | 'text' | 'image';
type FilterKind = 'all' | 'pending' | OcrDocumentKind;

function openWorkspaceWithPrefill(
  targetProduct: string,
  pageSlug: string,
  formId: string,
  prefill: Record<string, unknown>,
) {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(`synapsedx.prefill.${formId}`, JSON.stringify(prefill));
    window.sessionStorage.setItem('synapsedx.openForm', formId);
  } catch {
    // Ignore storage quota issues
  }
  window.location.assign(
    `/workspace?product=${encodeURIComponent(targetProduct)}&page=${encodeURIComponent(pageSlug)}`,
  );
}

export function OcrModule({ product = 'city', embedded = false }: { product?: string; embedded?: boolean }) {
  const uiCopy = useWorkspaceText();
  const queryClient = useQueryClient();
  const push = useToastStore((state) => state.push);

  const jobs = useQuery({
    queryKey: ['ocr-jobs'],
    queryFn: () => api.get<{ items?: OcrJob[] }>('/v1/capabilities/ocr/jobs'),
    retry: false,
  });
  const filesQuery = useQuery({
    queryKey: ['ocr-files-index'],
    queryFn: () => api.get<{ items?: FileMeta[] }>('/v1/capabilities/files?limit=200'),
    retry: false,
  });
  const projectsQuery = useQuery({
    queryKey: ['projects'],
    queryFn: () => api.get<{ items?: ProjectOption[] }>('/v1/capabilities/projects'),
    retry: false,
  });

  const fileNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const f of filesQuery.data?.items ?? []) {
      if (f.id && f.filename) map.set(f.id, f.filename);
    }
    return map;
  }, [filesQuery.data]);

  const items = useMemo(() => {
    const raw = (jobs.data?.items ?? []).slice(0, 50);
    return [...raw].sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  }, [jobs.data]);

  const projects = projectsQuery.data?.items ?? [];

  const [ingestTab, setIngestTab] = useState<IngestTab>('presets');
  const [filterKind, setFilterKind] = useState<FilterKind>('all');
  const [scan, setScan] = useState<File | null>(null);
  const textRetries = useRef(new Map<string, string>());
  const uploadedScan = useRef<{ file: File; id: string } | null>(null);
  const [scanBusy, setScanBusy] = useState(false);
  const [fileInputKey, setFileInputKey] = useState(0);

  const [textDocName, setTextDocName] = useState('tai-lieu-nghiep-vu.txt');
  const [textDocBody, setTextDocBody] = useState('');
  const [presetBusyId, setPresetBusyId] = useState<string | null>(null);

  const [approve, setApprove] = useState<{ jobId: string; fieldName: string; current?: string } | null>(null);
  const [approveValue, setApproveValue] = useState('');
  const [approveBusy, setApproveBusy] = useState(false);
  const [reject, setReject] = useState<{ jobId: string; fieldName: string } | null>(null);
  const [rejectBusy, setRejectBusy] = useState(false);
  const [batchApproveJobId, setBatchApproveJobId] = useState<string | null>(null);

  const [targetProjectByJob, setTargetProjectByJob] = useState<Record<string, string>>({});
  const [selectedTasksByJob, setSelectedTasksByJob] = useState<Record<string, Record<string, boolean>>>({});
  const [actionBusyKey, setActionBusyKey] = useState<string | null>(null);
  const [executedBadges, setExecutedBadges] = useState<Record<string, string[]>>({});
  const [pendingRedactJob, setPendingRedactJob] = useState<OcrJob | null>(null);
  const [pendingRagConfirm, setPendingRagConfirm] = useState<{ job: OcrJob; analysis: OcrBusinessAnalysis } | null>(null);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['ocr-jobs'] });
  };

  const addBadge = (jobId: string, label: string) => {
    setExecutedBadges((prev) => {
      const current = prev[jobId] ?? [];
      if (current.includes(label)) return prev;
      return { ...prev, [jobId]: [...current, label] };
    });
  };

  /** Submit pre-extracted / pasted text directly to Tier-2 OCR analyzer. */
  const submitTextOcr = async (filename: string, text: string, busyKey?: string) => {
    const cleanName = filename.trim() || `doc-${Date.now()}.txt`;
    const cleanText = text.trim();
    if (!cleanText) return;
    if (busyKey) setPresetBusyId(busyKey);
    else setScanBusy(true);
    const request = JSON.stringify([filename.trim(), cleanText]);
    const idempotencyKey = textRetries.current.get(request) || crypto.randomUUID();
    textRetries.current.set(request, idempotencyKey);
    try {
      const result = await api.post<{ job: OcrJob }>('/v1/capabilities/ocr/jobs', {
        fileId: filename.trim() || `doc-${idempotencyKey}.txt`,
        idempotencyKey,
        text: cleanText,
      });
      textRetries.current.delete(request);
      const pending = (result.job.fields ?? []).filter((f) => f.status === 'pending').length;
      push(`Đã bóc tách ${result.job.fields?.length ?? 0} trường từ "${cleanName}" (${pending} trường cần duyệt).`);
      invalidate();
    } catch (failure) {
      push((failure as Error)?.message || 'Không thể phân tích tài liệu OCR.', 'bad');
    } finally {
      if (busyKey) setPresetBusyId(null);
      else setScanBusy(false);
    }
  };

  /** Store the image as a Tier-2 file, then let the service OCR it. */
  const submitScan = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!scan || scanBusy) return;
    setScanBusy(true);
    try {
      if (uploadedScan.current?.file !== scan) {
        const created = await api.post<{ id: string; upload: { url: string } }>('/v1/capabilities/files', {
          filename: scan.name, contentType: scan.type, size: scan.size,
        });
        await httpClient.put(created.upload.url, scan, { headers: { 'content-type': scan.type } });
        uploadedScan.current = { file: scan, id: created.id };
      }
      const fileId = uploadedScan.current.id;
      const result = await api.post<{ job: OcrJob }>('/v1/capabilities/ocr/jobs', { fileId, idempotencyKey: fileId });
      uploadedScan.current = null;
      const pending = (result.job.fields ?? []).filter((field) => field.status === 'pending').length;
      push(`OCR read ${result.job.fields?.length ?? 0} fields; ${pending} need review.`);
      setScan(null);
      setFileInputKey((key) => key + 1);
      void queryClient.invalidateQueries({ queryKey: ['ocr-files-index'] });
      invalidate();
    } catch (failure) {
      push((failure as Error)?.message || 'The image could not be read.', 'bad');
    } finally {
      setScanBusy(false);
    }
  };

  const redact = useMutation({
    mutationFn: (jobId: string) => api.post(`/v1/capabilities/ocr/jobs/${encodeURIComponent(jobId)}/redact`, {}),
    onSuccess: (_data, jobId) => {
      addBadge(jobId, 'Đã ẩn PII');
      invalidate();
      push('Đã ẩn thông tin nhạy cảm (SĐT, CCCD, Email) trên toàn bộ trang & trường.');
    },
    onError: (failure: Error) => push(failure?.message || 'Không thể ẩn PII.', 'bad'),
  });

  useEffect(() => {
    if (approve) setApproveValue(approve.current ?? '');
  }, [approve]);

  const submitApprove = async () => {
    if (!approve || !approveValue.trim()) return;
    setApproveBusy(true);
    try {
      await api.post(
        `/v1/capabilities/ocr/jobs/${encodeURIComponent(approve.jobId)}/fields/${encodeURIComponent(approve.fieldName)}/correct`,
        { value: approveValue.trim(), decision: 'approve' },
      );
      push('Đã duyệt trường OCR.');
      setApprove(null);
      invalidate();
    } catch (failure) {
      push((failure as Error)?.message || 'Không thể duyệt trường này.', 'bad');
    } finally {
      setApproveBusy(false);
    }
  };

  const approveAllPending = async (job: OcrJob) => {
    const pendingFields = (job.fields ?? []).filter((f) => f.status === 'pending');
    if (!pendingFields.length) return;
    setBatchApproveJobId(job.id);
    try {
      for (const field of pendingFields) {
        const cleanVal = String(field.value ?? '').replace(/\?\?+/g, '').trim() || String(field.value ?? '');
        await api.post(
          `/v1/capabilities/ocr/jobs/${encodeURIComponent(job.id)}/fields/${encodeURIComponent(field.name)}/correct`,
          { value: cleanVal, decision: 'approve' },
        );
      }
      push(`Đã duyệt nhanh ${pendingFields.length} trường đang chờ.`);
      invalidate();
    } catch (failure) {
      push((failure as Error)?.message || 'Không thể duyệt hàng loạt.', 'bad');
    } finally {
      setBatchApproveJobId(null);
    }
  };

  const submitReject = async () => {
    if (!reject) return;
    setRejectBusy(true);
    try {
      await api.post(
        `/v1/capabilities/ocr/jobs/${encodeURIComponent(reject.jobId)}/fields/${encodeURIComponent(reject.fieldName)}/correct`,
        { decision: 'reject' },
      );
      push('Field rejected.');
      setReject(null);
      invalidate();
    } catch (failure) {
      push((failure as Error)?.message || 'The field could not be rejected.', 'bad');
    } finally {
      setRejectBusy(false);
    }
  };

  const ensureProjectId = async (jobId: string): Promise<string> => {
    const explicit = targetProjectByJob[jobId];
    if (explicit) return explicit;
    if (projects[0]?.id) return projects[0].id;
    const today = new Date().toISOString().slice(0, 10);
    const twoWeeks = new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10);
    const created = await api.post<{ project: ProjectOption }>('/v1/capabilities/projects', {
      name: 'Điều hành từ Văn bản OCR',
      program: 'OCR Pipeline',
      startDate: today,
      endDate: twoWeeks,
    });
    void queryClient.invalidateQueries({ queryKey: ['projects'] });
    return created.project.id;
  };

  /** Execute downstream Tasks creation from parsed Công điện / Chỉ đạo. */
  const handleCreateTasksFromOcr = async (job: OcrJob, analysis: OcrBusinessAnalysis) => {
    const selection = selectedTasksByJob[job.id] ?? {};
    const chosen = analysis.parsedTasks.filter((t) => selection[t.id] !== false);
    const toCreate = chosen.length
      ? chosen
      : [{ id: 'fallback', title: `[Từ OCR] Xử lý: ${analysis.documentTitle}`, dueDate: undefined, estimateHours: 2, location: undefined, assigneeHint: undefined }];
    const key = `tasks:${job.id}`;
    setActionBusyKey(key);
    try {
      const projectId = await ensureProjectId(job.id);
      const todayIso = new Date().toISOString().slice(0, 10);
      for (const t of toCreate) {
        const prefix = t.assigneeHint ? `[${t.assigneeHint}] ` : '';
        await api.post(`/v1/capabilities/projects/${encodeURIComponent(projectId)}/tasks`, {
          title: `${prefix}${t.title}`.slice(0, 235),
          status: 'todo',
          ...(t.location ? { location: t.location } : {}),
          ...(t.estimateHours ? { estimateHours: t.estimateHours } : {}),
          ...(t.dueDate && /^\d{4}-\d{2}-\d{2}$/.test(t.dueDate)
            ? { startDate: todayIso, endDate: t.dueDate }
            : {}),
        });
      }
      void queryClient.invalidateQueries({ queryKey: ['shared-tasks'] });
      void queryClient.invalidateQueries({ queryKey: ['shared-tasks-all'] });
      addBadge(job.id, `Đã tạo ${toCreate.length} Task`);
      push(`Đã tạo ${toCreate.length} công việc thực tế từ tài liệu "${analysis.documentTitle}".`);
    } catch (failure) {
      push((failure as Error)?.message || 'Không thể tạo công việc từ OCR.', 'bad');
    } finally {
      setActionBusyKey(null);
    }
  };

  /** Submit Invoice / Procurement request into the 4-eyes HITL Approvals gate. */
  const handleSendHitlApproval = async (job: OcrJob, analysis: OcrBusinessAnalysis) => {
    const key = `approval:${job.id}`;
    setActionBusyKey(key);
    const isProcurement = analysis.kind === 'procurement_assets';
    const totalAmount = analysis.invoiceSummary.grandTotal;
    const titlePrefix = isProcurement ? 'Duyệt mua sắm tài sản (OCR)' : 'Duyệt thanh toán hóa đơn (OCR)';
    const title = `${titlePrefix}: ${analysis.documentTitle}${totalAmount ? ` · ${formatVnd(totalAmount)}` : ''}`.slice(0, 195);
    try {
      await api.post('/v1/capabilities/approvals', {
        title,
        module: isProcurement ? 'ocr.procurement' : 'ocr.invoice',
        action: isProcurement ? 'asset.register_batch' : 'budget.disbursement',
        approverRoles: ['admin', 'moderator'],
        requiredApprovals: 1,
        entityType: 'ocr_job',
        entityId: job.id,
        payload: {
          ocrJobId: job.id,
          documentTitle: analysis.documentTitle,
          kind: analysis.kind,
          vendor: analysis.invoiceSummary.vendor,
          invoiceNumber: analysis.invoiceSummary.invoiceNumber,
          totalVnd: totalAmount,
          reconciled: analysis.invoiceSummary.reconciled,
          lineItems: analysis.lineItems.slice(0, 20),
        },
      });
      void queryClient.invalidateQueries({ queryKey: ['approvals'] });
      addBadge(job.id, 'Đã gửi duyệt HITL');
      push('Đã gửi yêu cầu phê duyệt 4 mắt sang cổng HITL Approvals.');
    } catch (failure) {
      push((failure as Error)?.message || 'Không thể gửi yêu cầu phê duyệt HITL.', 'bad');
    } finally {
      setActionBusyKey(null);
    }
  };

  const executeIndexRag = async (job: OcrJob, analysis: OcrBusinessAnalysis) => {
    const key = `rag:${job.id}`;
    setActionBusyKey(key);
    try {
      const res = await api.post<{ chunks?: number }>('/v1/capabilities/rag/documents', {
        title: `[OCR] ${analysis.documentTitle}`.slice(0, 230),
        sourceType: 'ocr',
        sourceId: job.id,
        text: analysis.rawText,
      });
      void queryClient.invalidateQueries({ queryKey: ['rag-documents'] });
      addBadge(job.id, `Đã nạp RAG (${res.chunks ?? 1} chunks)`);
      push(`Đã lập chỉ mục vào Kho tri thức AI (${res.chunks ?? 1} đoạn). Có thể hỏi Trợ lý AI ngay.`);
    } catch (failure) {
      push(formatApiError(failure, 'Không thể nạp vào kho tri thức RAG.'), 'bad');
    } finally {
      setActionBusyKey(null);
    }
  };

  /** Index document content into RAG Knowledge Base for AI Assistant Q&A. */
  const handleIndexRag = async (job: OcrJob, analysis: OcrBusinessAnalysis) => {
    if (analysis.piiFindings.length > 0 && !job.redacted) {
      setPendingRagConfirm({ job, analysis });
      return;
    }
    await executeIndexRag(job, analysis);
  };

  const analyzedItems = useMemo(
    () =>
      items.map((job) => {
        const resolvedName = fileNameById.get(job.fileId) || job.fileId;
        const analysis = analyzeOcrJob(job, resolvedName);
        return { job, resolvedName, analysis };
      }),
    [items, fileNameById],
  );

  const visibleItems = useMemo(() => {
    if (filterKind === 'all') return analyzedItems;
    if (filterKind === 'pending') {
      return analyzedItems.filter(({ job }) => (job.fields ?? []).some((f) => f.status === 'pending'));
    }
    return analyzedItems.filter(({ analysis }) => analysis.kind === filterKind);
  }, [analyzedItems, filterKind]);

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">
            {uiCopy("I-LAYER · OCR BUSINESS PIPELINE")}
          </p>
          <h2 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-dx-fg">
            {uiCopy("OCR thông minh: Phân loại & Điều phối nghiệp vụ")}
          </h2>
          <p className="text-sm text-slate-500 dark:text-dx-muted">
            {uiCopy("Bóc tách văn bản tiếng Việt/Anh, duyệt trường mờ (HITL), ẩn PII và chuyển thẳng thành Công việc, Đề nghị duyệt Ngân sách, Tài sản hạ tầng hoặc Tri thức RAG.")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-full bg-indigo-50 px-2.5 py-1 font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-200">
            {items.length} {" "}{uiCopy("hồ sơ OCR")}
          </span>
          <span className="rounded-full bg-amber-50 px-2.5 py-1 font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-200">
            {items.filter((j) => (j.fields ?? []).some((f) => f.status === 'pending')).length} {" "}{uiCopy("cần duyệt tay")}
          </span>
        </div>
      </div>

      {/* Multi-mode Ingestion Panel */}
      <Card className="p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dx-line pb-3">
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label={uiCopy("Nguồn tiếp nhận tài liệu OCR")}>
            {(
              [
                { id: 'presets', label: '1. Kịch bản mẫu nghiệp vụ (1-click)' },
                { id: 'text', label: '2. Dán văn bản / Bảng kê' },
                { id: 'image', label: '3. Tải ảnh quét (Tesseract)' },
              ] as const
            ).map((tab, idx, allTabs) => (
              <button
                key={tab.id}
                id={`ocr-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={ingestTab === tab.id}
                aria-controls="ocr-ingest-panel"
                tabIndex={ingestTab === tab.id ? 0 : -1}
                onClick={() => setIngestTab(tab.id)}
                onKeyDown={(event) => {
                  if (event.key === 'ArrowRight') {
                    event.preventDefault();
                    setIngestTab(allTabs[(idx + 1) % allTabs.length].id);
                  } else if (event.key === 'ArrowLeft') {
                    event.preventDefault();
                    setIngestTab(allTabs[(idx - 1 + allTabs.length) % allTabs.length].id);
                  }
                }}
                className={
                  ingestTab === tab.id
                    ? 'rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white'
                    : 'rounded-lg border border-dx-line px-3 py-1.5 text-xs font-medium text-dx-muted hover:bg-dx-subtle'
                }
              >
                {tab.label}
              </button>
            ))}
          </div>
          <span className="text-[11px] text-dx-muted">
            {uiCopy("Hỗ trợ khóa")}{" "} <code className="font-mono">{uiCopy("Nhãn: Giá trị")}</code> {" "}{uiCopy("& bảng Markdown")}{" "} <code className="font-mono">{uiCopy("| Hạng mục | SL | Đơn giá |")}</code>
          </span>
        </div>

        <div id="ocr-ingest-panel" role="tabpanel" aria-labelledby={`ocr-tab-${ingestTab}`}>
        {ingestTab === 'presets' ? (
          <div className="grid gap-3 md:grid-cols-2">
            {OCR_DEMO_PRESETS.map((preset) => (
              <div
                key={preset.id}
                className="flex flex-col justify-between rounded-xl border border-dx-line bg-dx-subtle/40 p-3.5"
              >
                <div>
                  <span className="inline-flex rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-200">
                    {preset.badge}
                  </span>
                  <h3 className="mt-1.5 text-sm font-semibold text-dx-fg">{preset.title}</h3>
                  <p className="mt-1 text-xs text-dx-muted">{preset.subtitle}</p>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <Button
                    variant="primary"
                    disabled={presetBusyId === preset.id}
                    onClick={() => void submitTextOcr(preset.filename, preset.text, preset.id)}
                  >
                    {presetBusyId === preset.id ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <ScanText size={14} />
                    )}
                    {uiCopy("Nạp & phân tích ngay")}
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setTextDocName(preset.filename);
                      setTextDocBody(preset.text);
                      setIngestTab('text');
                    }}
                  >
                    {uiCopy("Chỉnh sửa trước")}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        ) : ingestTab === 'text' ? (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={uiCopy("Tên hồ sơ / Mã văn bản")}>
                <input
                  className={inputClassName}
                  value={textDocName}
                  onChange={(e) => setTextDocName(e.target.value)}
                  placeholder={uiCopy("vd: hoa-don-vat-tu-01.txt")}
                />
              </Field>
            </div>
            <Field label={uiCopy("Nội dung văn bản / Bảng kê (Label: value và bảng | Cột | ... |)")}>
              <textarea
                rows={7}
                className={`${inputClassName} font-mono text-xs`}
                value={textDocBody}
                onChange={(e) => setTextDocBody(e.target.value)}
                placeholder={uiCopy("Loại văn bản: Hóa đơn sửa chữa Tiêu đề: Sửa chữa bơm thoát nước Nhà cung cấp: Công ty ABC | STT | Hạng mục | SL | Đơn giá | Thành tiền | | 1 | Bơm chìm | 2 | 12.000.000 | 24.000.000 | Tổng cộng: 24.000.000 VNĐ")}
              />
            </Field>
            <div className="flex justify-end">
              <Button
                variant="primary"
                disabled={scanBusy || !textDocBody.trim()}
                onClick={() => void submitTextOcr(textDocName, textDocBody)}
              >
                {scanBusy ? <Loader2 size={15} className="animate-spin" /> : <ScanText size={15} />}
                {uiCopy("Phân tích & bóc tách OCR")}
              </Button>
            </div>
          </div>
        ) : null}

        {/* Keep image upload form accessible in image tab AND present cleanly */}
        <form
          onSubmit={submitScan}
          className={ingestTab === 'image' ? 'space-y-2' : 'hidden'}
          id="ocr-upload-form"
        >
          <div className="flex flex-wrap items-center gap-2">
            <input
              key={fileInputKey}
              id="ocr-file"
              type="file"
              accept={OCR_ACCEPT}
              aria-label={uiCopy("Scanned image")}
              className={`${inputClassName} min-w-0 flex-1 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-1 file:text-xs file:font-semibold`}
              onChange={(event) => setScan(event.target.files?.[0] ?? null)}
            />
            <Button variant="primary" type="submit" disabled={!scan || scanBusy}>
              {scanBusy ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />} {" "}{uiCopy("Read image")}
            </Button>
          </div>
          <p className="text-xs text-dx-muted">
            {uiCopy("PNG, JPEG, TIFF, BMP, WebP or GIF. Lines shaped like “Label: value” become fields (Vietnamese and English).")}
          </p>
        </form>
        </div>
      </Card>

      {/* Filter Bar */}
      <div role="group" aria-label={uiCopy("Lọc hồ sơ OCR")} className="flex flex-wrap items-center gap-1.5">
        {(
          [
            { id: 'all', label: `Tất cả (${analyzedItems.length})` },
            { id: 'directive_tasks', label: 'Công điện → Tasks' },
            { id: 'invoice_budget', label: 'Hóa đơn → Ngân sách' },
            { id: 'procurement_assets', label: 'Mua sắm → Tài sản' },
            { id: 'incident_maintenance', label: 'Biên bản → Sự cố' },
            { id: 'pending', label: 'Cần duyệt tay' },
          ] as const
        ).map((pill) => (
          <button
            key={pill.id}
            type="button"
            aria-pressed={filterKind === pill.id}
            onClick={() => setFilterKind(pill.id)}
            className={
              filterKind === pill.id
                ? 'rounded-full bg-slate-900 px-3 py-1 text-xs font-semibold text-white dark:bg-indigo-600'
                : 'rounded-full border border-dx-line bg-dx-surface px-3 py-1 text-xs font-medium text-dx-muted hover:text-dx-fg'
            }
          >
            {pill.label}
          </button>
        ))}
      </div>

      {jobs.isLoading ? (
        <Skeleton className="h-32 w-full rounded-2xl" />
      ) : jobs.isError ? (
        <EmptyState
          title={uiCopy("OCR jobs could not be loaded")}
          message={(jobs.error as Error)?.message}
          action={<Button variant="primary" onClick={() => void jobs.refetch()}>{uiCopy("Retry")}</Button>}
        />
      ) : visibleItems.length === 0 ? (
        <EmptyState
          icon={<ScanText size={26} />}
          title={uiCopy("Chưa có hồ sơ OCR phù hợp")}
          message={uiCopy("Chọn một kịch bản mẫu ở trên, dán văn bản hoặc tải ảnh quét để bắt đầu quy trình.")}
        />
      ) : (
        visibleItems.map(({ job, resolvedName, analysis }) => {
          const pendingCount = (job.fields ?? []).filter((f) => f.status === 'pending').length;
          const totalFields = job.fields?.length ?? 0;
          const approvedCount = (job.fields ?? []).filter((f) => f.status === 'approved' || f.status === 'auto').length;
          const badges = executedBadges[job.id] ?? [];

          return (
            <Card key={job.id} className="overflow-hidden border-dx-line">
              <CardHeader
                eyebrow={analysis.kindLabel}
                title={analysis.documentTitle}
                description={`Tệp: ${resolvedName} · Trạng thái: ${statusLabel(job.status)} (${approvedCount}/${totalFields} trường đạt)${
                  job.redacted ? ' · Đã ẩn PII' : ''
                }${job.engine ? ` · ${job.engine.name} ${job.engine.languages} · ${job.engine.durationMs} ms` : ''}`}
                actions={
                  <div className="flex flex-wrap items-center gap-2">
                    <Pill tone={analysis.kindBadgeTone}>{analysis.kind}</Pill>
                    {pendingCount > 0 ? (
                      <Button
                        variant="ghost"
                        disabled={batchApproveJobId === job.id}
                        onClick={() => void approveAllPending(job)}
                      >
                        <CheckCheck size={14} /> {" "}{uiCopy("Duyệt nhanh (")}{pendingCount})
                      </Button>
                    ) : null}
                    <Button
                      variant="ghost"
                      disabled={redact.isPending || job.redacted}
                      onClick={() => {
                        if (job.redacted) return;
                        setPendingRedactJob(job);
                      }}
                    >
                      <ShieldCheck size={15} aria-hidden="true" /> {job.redacted ? 'PII redacted' : uiCopy("Redact PII")}
                    </Button>
                  </div>
                }
              />

              {/* PII Alert & Executed Pipeline Badges */}
              {(analysis.piiFindings.length > 0 || badges.length > 0) ? (
                <div className="flex flex-wrap items-center gap-2 border-y border-dx-line bg-dx-subtle/50 px-5 py-2.5 text-xs">
                  {analysis.piiFindings.length > 0 && !job.redacted ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 px-2.5 py-1 font-semibold text-rose-700 dark:bg-rose-950/60 dark:text-rose-200">
                      <AlertTriangle size={13} />
                      {uiCopy("Phát hiện")}{" "} {analysis.piiFindings.length} {" "}{uiCopy("thông tin PII (")}{analysis.piiFindings.map((p) => p.kind).filter((v, i, a) => a.indexOf(v) === i).join(', ')}{uiCopy(") — Nên bấm Redact PII trước khi chia sẻ")}
                    </span>
                  ) : null}
                  {badges.map((b) => (
                    <span
                      key={b}
                      className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-200"
                    >
                      <Check size={12} /> {b}
                    </span>
                  ))}
                </div>
              ) : null}

              {/* Step 2: Key/Value Fields Review Table */}
              <TableShell>
                <Thead>
                  <Th>{uiCopy("Trường dữ liệu")}</Th>
                  <Th>{uiCopy("Giá trị bóc tách")}</Th>
                  <Th>{uiCopy("Độ tin cậy")}</Th>
                  <Th>{uiCopy("Trạng thái")}</Th>
                  <Th />
                </Thead>
                <tbody>
                  {(job.fields ?? []).map((field) => (
                    <Tr key={field.name}>
                      <Td className="font-medium text-slate-800 dark:text-dx-fg">{field.name}</Td>
                      <Td className="max-w-xs truncate font-mono text-xs">{String(field.value ?? '')}</Td>
                      <Td className="font-mono text-xs">{Math.round((field.confidence || 0) * 100)}%</Td>
                      <Td>
                        <Pill tone={statusTone(field.status)}>{statusLabel(field.status)}</Pill>
                      </Td>
                      <Td>
                        {field.status === 'pending' ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              data-action="ocr-approve"
                              className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100"
                              onClick={() =>
                                setApprove({
                                  jobId: job.id,
                                  fieldName: field.name,
                                  current: String(field.value ?? ''),
                                })
                              }
                            >
                              <Check size={12} /> {" "}{uiCopy("Approve")}
                            </button>
                            <button
                              type="button"
                              data-action="ocr-reject"
                              className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                              onClick={() => setReject({ jobId: job.id, fieldName: field.name })}
                            >
                              <X size={12} /> {" "}{uiCopy("Reject")}
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">{uiCopy("Decided")}</span>
                        )}
                      </Td>
                    </Tr>
                  ))}
                </tbody>
              </TableShell>

              {/* Step 3: Domain-Specific Downstream Execution Panel */}
              <div className="space-y-3 border-t border-dx-line bg-slate-50/70 p-4 dark:bg-dx-subtle/30">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
                    {uiCopy("Đầu ra nghiệp vụ từ OCR (")}{analysis.summary})
                  </p>
                </div>

                {/* Case A: Công điện / Chỉ đạo -> Parsed Tasks */}
                {analysis.kind === 'directive_tasks' ? (
                  <div className="space-y-3 rounded-xl border border-amber-200/80 bg-white p-3.5 dark:border-amber-900/50 dark:bg-dx-surface">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-xs font-semibold text-dx-fg">
                        <ClipboardList size={14} className="text-amber-600" />
                        {uiCopy("Bóc tách được")}{" "} {analysis.parsedTasks.length} {" "}{uiCopy("đầu việc thực thi")}
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="flex items-center gap-1.5 text-xs text-dx-muted">
                          {uiCopy("Dự án đích:")}
                          <select
                            className={`${selectClassName} py-1 text-xs`}
                            value={targetProjectByJob[job.id] ?? projects[0]?.id ?? ''}
                            onChange={(e) =>
                              setTargetProjectByJob((prev) => ({ ...prev, [job.id]: e.target.value }))
                            }
                          >
                            {projects.length ? (
                              projects.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.name}
                                </option>
                              ))
                            ) : (
                              <option value="">{uiCopy("Tự tạo dự án “Điều hành từ Văn bản OCR”")}</option>
                            )}
                          </select>
                        </label>
                      </div>
                    </div>

                    {analysis.parsedTasks.length > 0 ? (
                      <ul className="divide-y divide-dx-line rounded-lg border border-dx-line">
                        {analysis.parsedTasks.map((t) => {
                          const checked = selectedTasksByJob[job.id]?.[t.id] !== false;
                          return (
                            <li key={t.id} className="flex items-start gap-2.5 px-3 py-2 text-xs">
                              <input
                                type="checkbox"
                                aria-label={t.title}
                                className="mt-0.5 rounded border-dx-line"
                                checked={checked}
                                onChange={(e) =>
                                  setSelectedTasksByJob((prev) => ({
                                    ...prev,
                                    [job.id]: { ...(prev[job.id] ?? {}), [t.id]: e.target.checked },
                                  }))
                                }
                              />
                              <div className="min-w-0 flex-1">
                                <p className="font-medium text-dx-fg">{t.title}</p>
                                <p className="text-[11px] text-dx-muted">
                                  {[
                                    t.assigneeHint ? `Đề xuất: ${t.assigneeHint}` : '',
                                    t.dueDate ? `Hạn: ${t.dueDate}` : '',
                                    t.estimateHours ? `${t.estimateHours}h` : '',
                                    t.location || '',
                                  ]
                                    .filter(Boolean)
                                    .join(' · ') || 'Việc phát sinh từ văn bản chỉ đạo'}
                                </p>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    ) : null}

                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        variant="primary"
                        disabled={actionBusyKey === `tasks:${job.id}`}
                        onClick={() => void handleCreateTasksFromOcr(job, analysis)}
                      >
                        {actionBusyKey === `tasks:${job.id}` ? (
                          <Loader2 size={14} className="animate-spin" />
                        ) : (
                          <ClipboardList size={14} />
                        )}
                        {uiCopy("Tạo")}{' '}
                        {analysis.parsedTasks.filter((t) => selectedTasksByJob[job.id]?.[t.id] !== false).length || 1}{' '}
                        {uiCopy("Công việc vào Dự án")}
                      </Button>
                      <a
                        href={
                          embedded
                            ? `/workspace?product=${encodeURIComponent(product)}&page=${encodeURIComponent(product)}-common-workspace&section=tasks`
                            : '#tasks'
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-dx-line bg-dx-surface px-2.5 py-1.5 text-xs font-semibold text-indigo-600 hover:bg-dx-subtle"
                      >
                        {uiCopy("Mở bảng Công việc (Kanban)")}{" "} <ArrowUpRight size={13} />
                      </a>
                    </div>
                  </div>
                ) : null}

                {/* Case B: Hóa đơn / Phiếu chi -> Reconcile table + HITL Approval + City Budget */}
                {analysis.kind === 'invoice_budget' ? (
                  <div className="space-y-3 rounded-xl border border-emerald-200/80 bg-white p-3.5 dark:border-emerald-900/50 dark:bg-dx-surface">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-xs font-semibold text-dx-fg">
                        <Receipt size={14} className="text-emerald-600" />
                        {uiCopy("Chi tiết Hóa đơn")}{" "} {analysis.invoiceSummary.invoiceNumber || ''} {" "}{uiCopy("· NCC:")}{' '}
                        {analysis.invoiceSummary.vendor || 'Chưa rõ'}
                      </span>
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono font-semibold text-dx-fg">
                          {uiCopy("Tính từ dòng:")}{" "} {formatVnd(analysis.invoiceSummary.computedTotal)}
                        </span>
                        {analysis.invoiceSummary.reconciled === true ? (
                          <Pill tone="ok">{uiCopy("Khớp tổng hóa đơn ✓")}</Pill>
                        ) : analysis.invoiceSummary.reconciled === false ? (
                          <Pill tone="warn">{uiCopy("Lệch")}{" "} {formatVnd(Math.abs(analysis.invoiceSummary.delta))} ⚠</Pill>
                        ) : null}
                      </div>
                    </div>

                    {analysis.lineItems.length > 0 ? (
                      <TableShell>
                        <Thead>
                          <Th>{uiCopy("Hạng mục")}</Th>
                          <Th>{uiCopy("ĐVT")}</Th>
                          <Th>SL</Th>
                          <Th>{uiCopy("Đơn giá")}</Th>
                          <Th>{uiCopy("Thành tiền")}</Th>
                        </Thead>
                        <tbody>
                          {analysis.lineItems.map((item, idx) => (
                            <Tr key={idx}>
                              <Td className="font-medium text-dx-fg">{item.name}</Td>
                              <Td className="text-xs text-dx-muted">{item.unit || '—'}</Td>
                              <Td className="font-mono text-xs">{item.quantity}</Td>
                              <Td className="font-mono text-xs">{formatVnd(item.unitPrice)}</Td>
                              <Td className="font-mono text-xs font-semibold">{formatVnd(item.lineTotal)}</Td>
                            </Tr>
                          ))}
                        </tbody>
                      </TableShell>
                    ) : null}

                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        variant="primary"
                        disabled={actionBusyKey === `approval:${job.id}`}
                        onClick={() => void handleSendHitlApproval(job, analysis)}
                      >
                        {actionBusyKey === `approval:${job.id}` ? (
                          <Loader2 size={14} className="animate-spin" />
                        ) : (
                          <ShieldCheck size={14} />
                        )}
                        {uiCopy("Gửi Phê duyệt Chi phí (HITL 4 mắt)")}
                      </Button>
                      <Button
                        variant="ghost"
                        onClick={() =>
                          openWorkspaceWithPrefill(
                            'city',
                            'city-budget-office',
                            'transaction-create',
                            analysis.budgetTransactionPrefill,
                          )
                        }
                      >
                        {uiCopy("Mở Sổ Ngân sách City ↗")}
                      </Button>
                      <Link
                        to="/workspace"
                        search={{ product, page: `${product}-common-workspace`, section: 'forms' } as never}
                        className="inline-flex items-center gap-1 rounded-lg border border-dx-line bg-dx-surface px-2.5 py-1.5 text-xs font-semibold text-indigo-600 hover:bg-dx-subtle dark:text-indigo-400"
                      >
                        {uiCopy("Xem Cổng duyệt HITL")}{" "} <ArrowUpRight size={13} aria-hidden="true" />
                      </Link>
                    </div>
                  </div>
                ) : null}

                {/* Case C: Bảng kê mua sắm -> Register Assets / Core Dataset */}
                {analysis.kind === 'procurement_assets' ? (
                  <div className="space-y-3 rounded-xl border border-teal-200/80 bg-white p-3.5 dark:border-teal-900/50 dark:bg-dx-surface">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-xs font-semibold text-dx-fg">
                        <PackagePlus size={14} className="text-teal-600" />
                        {uiCopy("Danh sách")}{" "} {analysis.parsedAssets.length} {" "}{uiCopy("thiết bị bóc tách sẵn sàng duyệt nhập kho")}
                      </span>
                      {analysis.invoiceSummary.grandTotal > 0 ? (
                        <span className="font-mono text-xs font-semibold text-dx-fg">
                          {uiCopy("Tổng giá trị:")}{" "} {formatVnd(analysis.invoiceSummary.grandTotal)}
                        </span>
                      ) : null}
                    </div>

                    {analysis.parsedAssets.length > 0 ? (
                      <TableShell>
                        <Thead>
                          <Th>{uiCopy("Mã TS")}</Th>
                          <Th>{uiCopy("Tên thiết bị / Tài sản")}</Th>
                          <Th>{uiCopy("Loại")}</Th>
                          <Th>SL</Th>
                          <Th>{uiCopy("Vị trí lắp đặt")}</Th>
                          <Th />
                        </Thead>
                        <tbody>
                          {analysis.parsedAssets.map((asset, idx) => (
                            <Tr key={idx}>
                              <Td className="font-mono text-xs">{asset.asset_code}</Td>
                              <Td className="font-medium text-dx-fg">{asset.name}</Td>
                              <Td className="font-mono text-xs">{asset.feature_type}</Td>
                              <Td className="font-mono text-xs">{asset.quantity}</Td>
                              <Td className="text-xs text-dx-muted">{asset.address || '—'}</Td>
                              <Td>
                                <button
                                  type="button"
                                  onClick={() =>
                                    openWorkspaceWithPrefill('city', 'city-asset-registry', 'asset-create', {
                                      name: asset.name,
                                      asset_code: asset.asset_code,
                                      feature_type: asset.feature_type,
                                      category: asset.category,
                                      status: asset.status,
                                      address: asset.address,
                                      district: asset.district,
                                      city: asset.city,
                                      owner: asset.owner,
                                      managing_unit: asset.managing_unit,
                                      description: asset.description,
                                      properties_json: JSON.stringify(asset.properties_json, null, 2),
                                    })
                                  }
                                  className="inline-flex items-center gap-1 rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1 text-[11px] font-semibold text-teal-800 hover:bg-teal-100"
                                >
                                  <PackagePlus size={12} /> {" "}{uiCopy("Đăng ký Tài sản ↗")}
                                </button>
                              </Td>
                            </Tr>
                          ))}
                        </tbody>
                      </TableShell>
                    ) : null}

                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        variant="primary"
                        disabled={actionBusyKey === `approval:${job.id}`}
                        onClick={() => void handleSendHitlApproval(job, analysis)}
                      >
                        <ShieldCheck size={14} /> {" "}{uiCopy("Gửi Duyệt Nhập Tài sản (HITL)")}
                      </Button>
                      <Button
                        variant="ghost"
                        onClick={() =>
                          openWorkspaceWithPrefill(
                            'city',
                            'city-budget-office',
                            'transaction-create',
                            analysis.budgetTransactionPrefill,
                          )
                        }
                      >
                        {uiCopy("Ghi nhận Chi phí Ngân sách ↗")}
                      </Button>
                    </div>
                  </div>
                ) : null}

                {/* Case D: Biên bản hiện trường / Sự cố -> Incident / Maintenance */}
                {analysis.kind === 'incident_maintenance' ? (
                  <div className="flex flex-wrap items-center gap-2 rounded-xl border border-rose-200/80 bg-white p-3.5 dark:border-rose-900/50 dark:bg-dx-surface">
                    <Button
                      variant="primary"
                      onClick={() =>
                        openWorkspaceWithPrefill(
                          'city',
                          'city-incident-desk',
                          'incident-create',
                          analysis.incidentPrefill,
                        )
                      }
                    >
                      <Siren size={14} /> {" "}{uiCopy("Mở Sự cố Hạ tầng City ↗")}
                    </Button>
                    <Button
                      variant="ghost"
                      onClick={() =>
                        openWorkspaceWithPrefill(
                          'city',
                          'city-maintenance-workshop',
                          'maintenance-create',
                          analysis.maintenancePrefill,
                        )
                      }
                    >
                      <Wrench size={14} /> {" "}{uiCopy("Mở Lệnh Bảo trì ↗")}
                    </Button>
                  </div>
                ) : null}

                {/* Universal Pipeline Footer: RAG Indexing + Quick Approval/Task + Raw OCR Text */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant={analysis.kind === 'general_knowledge' ? 'primary' : 'ghost'}
                      disabled={actionBusyKey === `rag:${job.id}`}
                      onClick={() => void handleIndexRag(job, analysis)}
                    >
                      {actionBusyKey === `rag:${job.id}` ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : (
                        <Database size={14} />
                      )}
                      {uiCopy("Nạp Kho tri thức AI (RAG)")}
                    </Button>
                    {analysis.kind !== 'directive_tasks' ? (
                      <Button
                        variant="ghost"
                        disabled={actionBusyKey === `tasks:${job.id}`}
                        onClick={() => void handleCreateTasksFromOcr(job, analysis)}
                      >
                        <ClipboardList size={14} /> {" "}{uiCopy("Tạo Task xử lý")}
                      </Button>
                    ) : null}
                    {embedded ? (
                      <Link
                        to="/workspace"
                        search={{ product, page: `${product}-common-workspace`, section: 'assistant' } as never}
                        className="inline-flex items-center gap-1 rounded-lg border border-dx-line bg-dx-surface px-2.5 py-1.5 text-xs font-semibold text-dx-fg hover:bg-dx-subtle"
                      >
                        <Sparkles size={13} className="text-indigo-500" aria-hidden="true" /> {" "}{uiCopy("Hỏi Trợ lý AI")}
                      </Link>
                    ) : (
                      <Link
                        to="/admin/modules"
                        search={{} as never}
                        hash="assistant"
                        className="inline-flex items-center gap-1 rounded-lg border border-dx-line bg-dx-surface px-2.5 py-1.5 text-xs font-semibold text-dx-fg hover:bg-dx-subtle"
                      >
                        <Sparkles size={13} className="text-indigo-500" aria-hidden="true" /> {" "}{uiCopy("Hỏi Trợ lý AI")}
                      </Link>
                    )}
                  </div>

                  <details className="text-xs text-dx-muted">
                    <summary className="cursor-pointer inline-flex items-center gap-1 font-medium hover:text-dx-fg">
                      <FileText size={13} /> {" "}{uiCopy("Xem văn bản OCR gốc")}
                    </summary>
                    <pre className="mt-2 max-h-56 w-full max-w-2xl overflow-auto whitespace-pre-wrap rounded-lg border border-dx-line bg-dx-surface p-3 font-mono text-[11px] text-dx-fg">
                      {analysis.rawText || '(trống)'}
                    </pre>
                  </details>
                </div>
              </div>
            </Card>
          );
        })
      )}

      <Modal
        open={Boolean(approve)}
        onClose={() => setApprove(null)}
        dismissible={!approveBusy}
        title={approve ? `Approve ${approve.fieldName}` : uiCopy("Approve field")}
        eyebrow="OCR"
        footer={
          <>
            <Button type="button" variant="ghost" onClick={() => setApprove(null)} disabled={approveBusy}>
              {uiCopy("Cancel")}
            </Button>
            <Button
              type="button"
              variant="primary"
              onClick={() => void submitApprove()}
              disabled={approveBusy || !approveValue.trim()}
            >
              {approveBusy ? 'Saving…' : uiCopy("Approve field")}
            </Button>
          </>
        }
      >
        <Field label={uiCopy("Corrected value")} required>
          <input
            className={inputClassName}
            value={approveValue}
            onChange={(event) => setApproveValue(event.target.value)}
            required
            autoFocus
          />
        </Field>
      </Modal>

      <ConfirmDialog
        open={Boolean(pendingRedactJob)}
        title={uiCopy("Ẩn toàn bộ dữ liệu PII trong hồ sơ OCR?")}
        message={uiCopy("Thao tác này thay thế vĩnh viễn SĐT, CCCD và Email trên mọi trang và trường dữ liệu đã bóc tách, không thể hoàn tác.")}
        label={uiCopy("Redact PII")}
        danger
        busy={redact.isPending}
        onCancel={() => setPendingRedactJob(null)}
        onConfirm={() => {
          if (!pendingRedactJob) return;
          const job = pendingRedactJob;
          setPendingRedactJob(null);
          redact.mutate(job.id);
        }}
      />

      <ConfirmDialog
        open={Boolean(pendingRagConfirm)}
        title={uiCopy("Phát hiện thông tin nhạy cảm (PII) chưa ẩn")}
        message={
          pendingRagConfirm
            ? `Tài liệu "${pendingRagConfirm.analysis.documentTitle}" chứa ${pendingRagConfirm.analysis.piiFindings.length} trường PII (SĐT/CCCD/Email). Nên bấm "Redact PII" trước, hoặc xác nhận để nạp trực tiếp vào kho tri thức RAG.`
            : ''
        }
        label={uiCopy("Vẫn nạp vào RAG")}
        danger
        busy={Boolean(pendingRagConfirm && actionBusyKey === `rag:${pendingRagConfirm.job.id}`)}
        onCancel={() => setPendingRagConfirm(null)}
        onConfirm={() => {
          if (!pendingRagConfirm) return;
          const target = pendingRagConfirm;
          setPendingRagConfirm(null);
          void executeIndexRag(target.job, target.analysis);
        }}
      />

      <ConfirmDialog
        open={Boolean(reject)}
        title={reject ? `Reject ${reject.fieldName}?` : uiCopy("Reject field")}
        message={uiCopy("The field stays out of the generated record and remains in the audit trail.")}
        label={uiCopy("Reject field")}
        danger
        busy={rejectBusy}
        onCancel={() => setReject(null)}
        onConfirm={() => void submitReject()}
      />
    </section>
  );
}
