// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useEffect, useState } from "react";
import {
  Archive,
  CheckCircle2,
  Clock,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Wrench,
  XCircle,
} from "lucide-react";
import { api } from "../../lib/api";
import type { RuntimeWidget } from "../../lib/workspaces";
import { cn } from "../../lib/utils";

export interface FlowStep {
  key: string;
  label: string;
  description: string;
  timestamp?: string;
}

export interface AiTriageSummary {
  status: string;
  suggestedAction?: "approve" | "reject";
  confidence?: number;
  reason?: string;
  model?: string;
  triagedAt?: string;
}

export interface TicketFlowState {
  supported: boolean;
  domainLabel: string;
  steps: FlowStep[];
  currentIndex: number;
  currentStep: FlowStep | null;
  totalSteps: number;
  progressPct: number;
  isTerminal: boolean;
  isRejected: boolean;
  isUnverified: boolean;
  terminalLabel?: string;
  aiTriage: AiTriageSummary | null;
  recommendedFormKeywords: string[];
}

export interface DecisionRouteResult {
  bestChoice: "approve" | "reject";
  confidence: number;
  probabilities: Record<string, number>;
  model: string;
  durationMs?: number;
}

export interface StageFilterTab {
  key: string;
  label: string;
  tone?: "neutral" | "amber" | "emerald" | "rose" | "sky";
}

function str(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function num(value: unknown): number | undefined {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function formatTs(value: unknown): string | undefined {
  const raw = str(value);
  if (!raw) return undefined;
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return raw;
  return date.toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function extractAiTriage(record: Record<string, unknown>): AiTriageSummary | null {
  const status = str(record.ai_verification_status).toLowerCase();
  const action = str(record.ai_suggested_action).toLowerCase();
  const confidence = num(record.ai_confidence_score);
  const reason = str(record.ai_verification_reason);
  const model = str(record.ai_decision_model);
  const triagedAt = str(record.ai_triaged_at || record.ai_verified_at);
  if (!status && !action && !reason) return null;
  return {
    status: status || "pending",
    suggestedAction:
      action === "reject" || status === "suggested_reject" || status === "rejected"
        ? "reject"
        : action === "approve" || status === "suggested_approve" || status === "verified"
          ? "approve"
          : undefined,
    confidence,
    reason: reason || undefined,
    model: model || undefined,
    triagedAt: triagedAt || undefined,
  };
}

export function resolveTicketFlow(
  resource: string | undefined,
  record: Record<string, unknown> | undefined | null,
): TicketFlowState {
  const row = record || {};
  const res = str(resource);
  const aiTriage = extractAiTriage(row);

  if (res === "incidents") {
    const status = str(row.status || "reported").toLowerCase();
    const aiStatus = str(row.ai_verification_status).toLowerCase();
    const resType = str(row.resolution_type).toLowerCase();
    const isRejected =
      status === "rejected" ||
      aiStatus === "rejected" ||
      resType === "not_an_issue";

    const steps: FlowStep[] = [
      {
        key: "unverified",
        label: "Chưa kiểm tra",
        description: "Chờ SynapseFlow AI sàng lọc spam & cán bộ xác nhận",
        timestamp: formatTs(row.reported_at || row.created_at),
      },
      {
        key: "acknowledged",
        label: "Đã tiếp nhận",
        description: "Đã xác nhận hợp lệ, chờ phân công kỹ thuật viên",
        timestamp: formatTs(row.acknowledged_at || row.ai_verified_at),
      },
      {
        key: "assigned",
        label: "Đã phân công",
        description: "Đã giao cho cán bộ/kỹ thuật viên phụ trách",
        timestamp: formatTs(row.assigned_at),
      },
      {
        key: "investigating",
        label: "Đang xử lý",
        description: "Đang kiểm tra hiện trường và khắc phục sự cố",
      },
      {
        key: "resolved",
        label: "Đã khắc phục",
        description: "Đã sửa chữa xong, chờ kiểm tra nghiệm thu",
        timestamp: formatTs(row.resolved_at),
      },
      {
        key: "closed",
        label: "Đã đóng",
        description: "Hoàn tất vòng đời ticket và lưu hồ sơ",
        timestamp: formatTs(row.closed_at),
      },
    ];

    let currentIndex = 0;
    let recommendedFormKeywords = ["verify", "acknowledge", "reject"];
    if (isRejected) {
      currentIndex = 0;
      recommendedFormKeywords = [];
    } else if (status === "closed") {
      currentIndex = 5;
      recommendedFormKeywords = [];
    } else if (status === "resolved") {
      currentIndex = 4;
      recommendedFormKeywords = ["close", "verify"];
    } else if (["investigating", "in_progress", "waiting_approval"].includes(status)) {
      currentIndex = 3;
      recommendedFormKeywords = ["resolve", "comment"];
    } else if (status === "assigned") {
      currentIndex = 2;
      recommendedFormKeywords = ["resolve", "comment"];
    } else if (status === "acknowledged" || aiStatus === "verified") {
      currentIndex = 1;
      recommendedFormKeywords = ["assign", "reject"];
    } else {
      currentIndex = 0;
      recommendedFormKeywords =
        aiTriage?.suggestedAction === "reject"
          ? ["reject", "verify", "acknowledge"]
          : ["verify", "acknowledge", "reject"];
    }

    const isTerminal = isRejected || status === "closed";
    const progressPct = isRejected
      ? 100
      : Math.round(((currentIndex + 1) / steps.length) * 100);

    return {
      supported: true,
      domainLabel: "Quy trình Ticket Sự cố",
      steps,
      currentIndex,
      currentStep: steps[currentIndex] || null,
      totalSteps: steps.length,
      progressPct,
      isTerminal,
      isRejected,
      isUnverified: !isRejected && currentIndex === 0,
      terminalLabel: isRejected ? "Đã từ chối (Spam / Không hợp lệ)" : undefined,
      aiTriage,
      recommendedFormKeywords,
    };
  }

  if (res === "maintenance") {
    const status = str(row.status || "scheduled").toLowerCase();
    const approval = str(row.approval_status).toLowerCase();
    const isRejected = status === "cancelled" || approval === "rejected";
    const steps: FlowStep[] = [
      {
        key: "scheduled",
        label: "Kế hoạch / Chờ duyệt",
        description: "Lệnh bảo trì mới tạo, chờ duyệt & giao kỹ thuật viên",
        timestamp: formatTs(row.scheduled_date || row.created_at),
      },
      {
        key: "assigned",
        label: "Đã giao việc",
        description: "Đã phân công kỹ thuật viên thực hiện",
        timestamp: formatTs(row.assigned_at),
      },
      {
        key: "in_progress",
        label: "Đang thực hiện",
        description: "Kỹ thuật viên đang triển khai tại hiện trường",
        timestamp: formatTs(row.actual_start_time),
      },
      {
        key: "completed",
        label: "Hoàn thành",
        description: "Đã nghiệm thu và đóng lệnh bảo trì",
        timestamp: formatTs(row.actual_end_time),
      },
    ];
    let currentIndex = 0;
    let recommendedFormKeywords = ["assign", "decision", "review", "start"];
    if (isRejected) {
      currentIndex = 0;
      recommendedFormKeywords = [];
    } else if (status === "completed") {
      currentIndex = 3;
      recommendedFormKeywords = [];
    } else if (status === "in_progress") {
      currentIndex = 2;
      recommendedFormKeywords = ["complete", "note"];
    } else if (str(row.assigned_to || row.technician)) {
      currentIndex = 1;
      recommendedFormKeywords = ["start", "decision", "review"];
    }
    return {
      supported: true,
      domainLabel: "Quy trình Lệnh bảo trì",
      steps,
      currentIndex,
      currentStep: steps[currentIndex] || null,
      totalSteps: steps.length,
      progressPct: isRejected ? 100 : Math.round(((currentIndex + 1) / steps.length) * 100),
      isTerminal: isRejected || status === "completed",
      isRejected,
      isUnverified: !isRejected && currentIndex === 0,
      terminalLabel: isRejected ? "Đã hủy / Từ chối" : undefined,
      aiTriage,
      recommendedFormKeywords,
    };
  }

  if (res === "commonTasks" || res === "tasks") {
    const status = str(row.status || "todo").toLowerCase();
    const steps: FlowStep[] = [
      {
        key: "todo",
        label: "Cần làm (To do)",
        description: "Task mới khởi tạo, sẵn sàng đánh giá & nhận việc",
        timestamp: formatTs(row.startDate || row.createdAt),
      },
      {
        key: "doing",
        label: "Đang xử lý (Doing)",
        description: "Đang thực hiện công việc theo kế hoạch",
      },
      {
        key: "done",
        label: "Hoàn thành (Done)",
        description: "Task đã hoàn tất và qua bước kiểm tra",
        timestamp: formatTs(row.endDate || row.updatedAt),
      },
    ];
    const currentIndex = status === "done" ? 2 : status === "doing" ? 1 : 0;
    return {
      supported: true,
      domainLabel: "Quy trình Task Công việc",
      steps,
      currentIndex,
      currentStep: steps[currentIndex] || null,
      totalSteps: steps.length,
      progressPct: Math.round(((currentIndex + 1) / steps.length) * 100),
      isTerminal: currentIndex === 2,
      isRejected: false,
      isUnverified: currentIndex === 0,
      aiTriage,
      recommendedFormKeywords: currentIndex === 2 ? [] : ["status", "edit"],
    };
  }

  if (res === "commonApprovals" || res === "approvals") {
    const status = str(row.status || "pending").toLowerCase();
    const isRejected = status === "rejected" || status === "cancelled";
    const steps: FlowStep[] = [
      {
        key: "submitted",
        label: "Đã gửi yêu cầu",
        description: "Yêu cầu phê duyệt đã được khởi tạo",
        timestamp: formatTs(row.createdAt),
      },
      {
        key: "ai_screened",
        label: "Decision Model duyệt trước",
        description: "Synapse Decision Engine đánh giá rủi ro & gợi ý quyết định",
      },
      {
        key: "pending",
        label: "Chờ người duyệt",
        description: "Cán bộ thẩm quyền xem xét và ký duyệt",
        timestamp: formatTs(row.dueAt),
      },
      {
        key: "decided",
        label: isRejected ? "Đã từ chối" : "Đã phê duyệt",
        description: isRejected
          ? "Yêu cầu bị từ chối hoặc hủy bỏ"
          : "Yêu cầu đã được phê duyệt chính thức",
      },
    ];
    const currentIndex = status === "pending" ? 2 : 3;
    return {
      supported: true,
      domainLabel: "Quy trình Phê duyệt HITL",
      steps,
      currentIndex,
      currentStep: steps[currentIndex] || null,
      totalSteps: steps.length,
      progressPct: Math.round(((currentIndex + 1) / steps.length) * 100),
      isTerminal: status !== "pending",
      isRejected,
      isUnverified: status === "pending",
      terminalLabel: isRejected ? "Đã từ chối / Hủy" : undefined,
      aiTriage,
      recommendedFormKeywords: status === "pending" ? ["decide", "decision", "approve"] : [],
    };
  }

  if (res === "budgets") {
    const status = str(row.status || "pending").toLowerCase();
    const isRejected = status === "rejected";
    const steps: FlowStep[] = [
      { key: "pending", label: "Chờ thẩm định", description: "Đề xuất ngân sách mới lập" },
      { key: "review", label: "Decision Model kiểm tra", description: "Đánh giá định mức & rủi ro" },
      {
        key: "approved",
        label: isRejected ? "Từ chối" : "Đã phê duyệt",
        description: isRejected ? "Không đạt duyệt" : "Ngân sách được cấp phép",
      },
    ];
    const currentIndex = status === "approved" || isRejected ? 2 : 0;
    return {
      supported: true,
      domainLabel: "Quy trình Phê duyệt Ngân sách",
      steps,
      currentIndex,
      currentStep: steps[currentIndex] || null,
      totalSteps: steps.length,
      progressPct: Math.round(((currentIndex + 1) / steps.length) * 100),
      isTerminal: currentIndex === 2,
      isRejected,
      isUnverified: currentIndex === 0,
      terminalLabel: isRejected ? "Đã từ chối" : undefined,
      aiTriage,
      recommendedFormKeywords: currentIndex === 2 ? [] : ["decision"],
    };
  }

  return {
    supported: false,
    domainLabel: "",
    steps: [],
    currentIndex: 0,
    currentStep: null,
    totalSteps: 0,
    progressPct: 0,
    isTerminal: false,
    isRejected: false,
    isUnverified: false,
    aiTriage,
    recommendedFormKeywords: [],
  };
}

export function isReviewFormWidget(widget: Pick<RuntimeWidget, "id" | "title" | "workflowRef"> | null | undefined): boolean {
  if (!widget) return false;
  const hay = `${widget.id} ${widget.title} ${widget.workflowRef?.name || ""}`.toLowerCase();
  return /verify|reject|review|decision|decide|approve|acknowledge/.test(hay);
}

export function getFilterTabsForResource(resource: string | undefined): StageFilterTab[] {
  if (resource === "incidents") {
    return [
      { key: "all", label: "Tất cả", tone: "neutral" },
      { key: "unverified", label: "Chưa kiểm tra", tone: "amber" },
      { key: "ai_approve", label: "AI gợi ý Duyệt", tone: "emerald" },
      { key: "ai_reject", label: "AI gợi ý Spam", tone: "rose" },
      { key: "acknowledged", label: "Đã tiếp nhận", tone: "sky" },
      { key: "in_progress", label: "Đang xử lý", tone: "sky" },
      { key: "resolved", label: "Đã khắc phục", tone: "emerald" },
      { key: "closed", label: "Đã đóng / Từ chối", tone: "neutral" },
    ];
  }
  if (resource === "maintenance") {
    return [
      { key: "all", label: "Tất cả", tone: "neutral" },
      { key: "scheduled", label: "Kế hoạch", tone: "amber" },
      { key: "assigned", label: "Đã giao", tone: "sky" },
      { key: "in_progress", label: "Đang thực hiện", tone: "sky" },
      { key: "completed", label: "Hoàn thành", tone: "emerald" },
      { key: "cancelled", label: "Đã hủy", tone: "rose" },
    ];
  }
  if (resource === "commonTasks" || resource === "tasks") {
    return [
      { key: "all", label: "Tất cả", tone: "neutral" },
      { key: "todo", label: "Cần làm", tone: "amber" },
      { key: "doing", label: "Đang làm", tone: "sky" },
      { key: "done", label: "Hoàn thành", tone: "emerald" },
    ];
  }
  if (resource === "commonApprovals" || resource === "approvals") {
    return [
      { key: "all", label: "Tất cả", tone: "neutral" },
      { key: "pending", label: "Chờ duyệt", tone: "amber" },
      { key: "approved", label: "Đã duyệt", tone: "emerald" },
      { key: "rejected", label: "Từ chối", tone: "rose" },
    ];
  }
  return [];
}

export function matchesFilterTab(
  resource: string | undefined,
  row: Record<string, unknown>,
  tabKey: string,
): boolean {
  if (!tabKey || tabKey === "all") return true;
  const flow = resolveTicketFlow(resource, row);
  if (resource === "incidents") {
    const aiStatus = str(row.ai_verification_status).toLowerCase();
    const aiAction = str(row.ai_suggested_action).toLowerCase();
    if (tabKey === "unverified") return flow.isUnverified;
    if (tabKey === "ai_approve") {
      return flow.isUnverified && (aiStatus === "suggested_approve" || aiAction === "approve");
    }
    if (tabKey === "ai_reject") {
      return flow.isUnverified && (aiStatus === "suggested_reject" || aiAction === "reject");
    }
    if (tabKey === "acknowledged") return flow.currentStep?.key === "acknowledged";
    if (tabKey === "in_progress") {
      return flow.currentStep?.key === "assigned" || flow.currentStep?.key === "investigating";
    }
    if (tabKey === "resolved") return flow.currentStep?.key === "resolved";
    if (tabKey === "closed") return flow.isRejected || flow.currentStep?.key === "closed";
  }
  if (resource === "maintenance") {
    if (tabKey === "cancelled") return flow.isRejected;
    if (tabKey === "scheduled") return flow.currentStep?.key === "scheduled" && !flow.isRejected;
    if (tabKey === "assigned") return flow.currentStep?.key === "assigned";
    if (tabKey === "in_progress") return flow.currentStep?.key === "in_progress";
    if (tabKey === "completed") return flow.currentStep?.key === "completed";
  }
  if (resource === "commonTasks" || resource === "tasks") {
    return str(row.status || "todo").toLowerCase() === tabKey;
  }
  if (resource === "commonApprovals" || resource === "approvals") {
    return str(row.status || "pending").toLowerCase() === tabKey;
  }
  return true;
}

export async function evaluateWithDecisionModel(
  resource: string | undefined,
  record: Record<string, unknown>,
): Promise<DecisionRouteResult> {
  const res = str(resource) || "ticket";
  const summaryLines = [
    `Resource: ${res}`,
    `Title: ${str(record.title || record.name || record.budget_code || record.work_order_number || record.id)}`,
    record.category ? `Category: ${str(record.category)}` : "",
    record.severity ? `Severity: ${str(record.severity)}` : "",
    record.priority ? `Priority: ${str(record.priority)}` : "",
    record.status ? `Current status: ${str(record.status)}` : "",
    record.module ? `Module: ${str(record.module)} / Action: ${str(record.action)}` : "",
    record.requester ? `Requester: ${str(record.requester)}` : "",
    record.assignee || record.assigned_to
      ? `Assignee: ${str(record.assignee || record.assigned_to)}`
      : "",
    record.description ? `Description: ${str(record.description).slice(0, 1200)}` : "",
    record.payload ? `Payload: ${JSON.stringify(record.payload).slice(0, 1000)}` : "",
    record.estimated_cost !== undefined ? `Estimated cost: ${String(record.estimated_cost)}` : "",
    record.total_amount !== undefined ? `Total amount: ${String(record.total_amount)}` : "",
  ].filter(Boolean);

  const choices =
    res === "incidents"
      ? {
          approve:
            "Genuine urban infrastructure incident with coherent details that should be approved and dispatched.",
          reject:
            "Spam, prank, gibberish, test message, duplicate noise, or non-infrastructure report that should be rejected.",
        }
      : {
          approve:
            "Valid, well-scoped operational task, work order, or approval request ready to be approved and progressed.",
          reject:
            "Incomplete, invalid, spam, risky, or unsubstantiated request that should be rejected or returned for revision.",
        };

  const response = await api.post<{
    best_choice?: string;
    confidence?: number;
    probabilities?: Record<string, number>;
    model?: string;
    duration_ms?: number;
  }>("/v1/capabilities/ai/route", {
    input: summaryLines.join("\n"),
    choices,
    instruction:
      "Pre-review this operational ticket/task/approval request using Synapse Decision Engine and decide whether to recommend approve or reject.",
  });

  const bestChoice = response.best_choice === "reject" ? "reject" : "approve";
  const confidence =
    typeof response.confidence === "number" && Number.isFinite(response.confidence)
      ? Math.max(0, Math.min(1, response.confidence))
      : 0.75;

  return {
    bestChoice,
    confidence,
    probabilities: response.probabilities || {
      approve: bestChoice === "approve" ? confidence : 1 - confidence,
      reject: bestChoice === "reject" ? confidence : 1 - confidence,
    },
    model: response.model || "synapse-decision-engine",
    durationMs: response.duration_ms,
  };
}

export function TicketStagePill({
  resource,
  row,
}: {
  resource?: string;
  row: Record<string, unknown>;
}) {
  const flow = resolveTicketFlow(resource, row);
  if (!flow.supported) {
    return (
      <span className="rounded-md bg-slate-100 px-2 py-1 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
        {str(row.status) || "—"}
      </span>
    );
  }

  const stageTone = flow.isRejected
    ? "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-900"
    : flow.isUnverified
      ? "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-900"
      : flow.isTerminal
        ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-900"
        : "bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-900";

  const pct =
    flow.aiTriage?.confidence !== undefined
      ? ` ${Math.round(flow.aiTriage.confidence * 100)}%`
      : "";

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span
        className={cn(
          "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap",
          stageTone,
        )}
      >
        <span className="font-mono opacity-75">
          {flow.isRejected ? "×" : `${flow.currentIndex + 1}/${flow.totalSteps}`}
        </span>
        <span>
          {flow.isRejected ? "Từ chối" : flow.currentStep?.label}
        </span>
      </span>

      {resource === "incidents" && !flow.isRejected && flow.isUnverified ? (
        flow.aiTriage?.status === "suggested_reject" ? (
          <span className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300">
            <ShieldAlert size={10} />
            AI: Spam{pct}
          </span>
        ) : flow.aiTriage?.status === "suggested_approve" ? (
          <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300">
            <Sparkles size={10} />
            AI: Duyệt{pct}
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
            <Clock size={10} />
            Chờ AI
          </span>
        )
      ) : null}
    </div>
  );
}

export function TicketWorkflowStepper({
  resource,
  record,
  compact = false,
}: {
  resource?: string;
  record: Record<string, unknown> | undefined | null;
  compact?: boolean;
}) {
  const flow = resolveTicketFlow(resource, record);
  if (!flow.supported) return null;

  const stepIcon = (key: string) => {
    if (key === "unverified" || key === "ai_screened") return Sparkles;
    if (key === "acknowledged" || key === "submitted") return ShieldCheck;
    if (key === "assigned") return UserCheck;
    if (key === "investigating" || key === "in_progress" || key === "doing") return Wrench;
    if (key === "closed") return Archive;
    return CheckCircle2;
  };

  return (
    <section className="rounded-2xl border border-dx-line bg-dx-subtle/50 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-teal-600">
            {flow.domainLabel}
          </p>
          <h3 className="mt-0.5 flex items-center gap-2 text-sm font-semibold text-dx-fg">
            {flow.isRejected ? (
              <>
                <XCircle size={15} className="text-rose-600" />
                <span>{flow.terminalLabel}</span>
              </>
            ) : (
              <>
                <span>
                  Giai đoạn {flow.currentIndex + 1}/{flow.totalSteps}:{" "}
                  {flow.currentStep?.label}
                </span>
              </>
            )}
          </h3>
        </div>
        <span className="rounded-full border border-dx-line bg-dx-surface px-2.5 py-1 font-mono text-[11px] font-semibold text-dx-fg">
          {flow.progressPct}%
        </span>
      </div>

      <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-dx-line">
        <div
          className={cn(
            "h-full rounded-full transition-all duration-300",
            flow.isRejected
              ? "bg-rose-500"
              : "bg-gradient-to-r from-amber-500 via-teal-500 to-emerald-500",
          )}
          style={{ width: `${flow.progressPct}%` }}
        />
      </div>

      {flow.isRejected ? (
        <p className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300">
          {str(record?.resolution_notes) ||
            str(record?.ai_verification_reason) ||
            "Ticket đã được đóng ở trạng thái từ chối."}
        </p>
      ) : (
        <ol
          className={cn(
            "mt-4 grid gap-2",
            flow.steps.length <= 3
              ? "sm:grid-cols-3"
              : flow.steps.length === 4
                ? "sm:grid-cols-4"
                : "sm:grid-cols-3 lg:grid-cols-6",
          )}
        >
          {flow.steps.map((step, index) => {
            const Icon = stepIcon(step.key);
            const done = index < flow.currentIndex;
            const current = index === flow.currentIndex;
            return (
              <li
                key={step.key}
                className={cn(
                  "rounded-xl border p-2.5 transition",
                  current
                    ? "border-teal-500 bg-dx-surface shadow-xs ring-2 ring-teal-500/20"
                    : done
                      ? "border-emerald-200 bg-emerald-50/60 dark:border-emerald-900 dark:bg-emerald-950/30"
                      : "border-dx-line bg-dx-surface/60 opacity-60",
                )}
              >
                <div className="flex items-center gap-2">
                  <span
                    className={cn(
                      "flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold",
                      current
                        ? "bg-teal-600 text-white"
                        : done
                          ? "bg-emerald-600 text-white"
                          : "bg-dx-subtle text-dx-muted",
                    )}
                  >
                    {done ? <CheckCircle2 size={13} /> : <Icon size={13} />}
                  </span>
                  <span className="truncate text-xs font-semibold text-dx-fg">
                    {step.label}
                  </span>
                </div>
                {!compact ? (
                  <p className="mt-1.5 text-[11px] leading-4 text-dx-muted">
                    {step.description}
                  </p>
                ) : null}
                {step.timestamp ? (
                  <p className="mt-1 font-mono text-[10px] text-dx-muted">
                    {step.timestamp}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

export function DecisionPreReviewCard({
  resource,
  record,
  autoEvaluate = false,
  onApplySuggestion,
}: {
  resource?: string;
  record: Record<string, unknown> | undefined | null;
  autoEvaluate?: boolean;
  onApplySuggestion?: (suggestion: "approve" | "reject", result: DecisionRouteResult) => void;
}) {
  const row = record || {};
  const savedTriage = extractAiTriage(row);
  const [live, setLive] = useState<DecisionRouteResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const recordKey = String(row.id || row.title || "");

  const runDecision = async () => {
    if (loading) return;
    setLoading(true);
    setError(null);
    try {
      const result = await evaluateWithDecisionModel(resource, row);
      setLive(result);
    } catch (failure) {
      setError((failure as Error)?.message || "Không thể gọi Synapse Decision Engine");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setLive(null);
    setError(null);
    if (autoEvaluate && recordKey) {
      void runDecision();
    }
  }, [autoEvaluate, recordKey, resource]);

  const effectiveChoice: "approve" | "reject" | undefined =
    live?.bestChoice ?? savedTriage?.suggestedAction;
  const effectiveConfidence = live?.confidence ?? savedTriage?.confidence;
  const approveProb =
    live?.probabilities?.approve ??
    (effectiveChoice === "approve"
      ? effectiveConfidence
      : effectiveConfidence !== undefined
        ? Math.max(0, 1 - effectiveConfidence)
        : undefined);
  const rejectProb =
    live?.probabilities?.reject ??
    (effectiveChoice === "reject"
      ? effectiveConfidence
      : effectiveConfidence !== undefined
        ? Math.max(0, 1 - effectiveConfidence)
        : undefined);
  const effectiveModel =
    live?.model || savedTriage?.model || "Synapse Decision Engine";

  return (
    <section
      className={cn(
        "rounded-2xl border p-4",
        effectiveChoice === "reject"
          ? "border-rose-200 bg-rose-50/70 dark:border-rose-900 dark:bg-rose-950/30"
          : effectiveChoice === "approve"
            ? "border-emerald-200 bg-emerald-50/70 dark:border-emerald-900 dark:bg-emerald-950/30"
            : "border-amber-200 bg-amber-50/70 dark:border-amber-900 dark:bg-amber-950/30",
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/90 text-teal-600 shadow-xs dark:bg-slate-900">
            {loading ? (
              <Loader2 size={16} className="animate-spin" />
            ) : effectiveChoice === "reject" ? (
              <ShieldAlert size={16} className="text-rose-600" />
            ) : (
              <Sparkles size={16} className="text-emerald-600" />
            )}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-dx-fg">
                Synapse Decision Model · Duyệt trước
              </h4>
              <span className="rounded-md bg-white/80 px-2 py-0.5 font-mono text-[10px] text-dx-muted dark:bg-slate-900">
                {effectiveModel}
              </span>
            </div>
            <p className="mt-1 text-xs font-medium text-dx-fg">
              {loading
                ? "Đang chạy Synapse Decision Engine để đánh giá nội dung & rủi ro…"
                : effectiveChoice === "reject"
                  ? "Đề xuất: TỪ CHỐI / SPAM — cần kiểm tra kỹ trước khi chấp thuận."
                  : effectiveChoice === "approve"
                    ? "Đề xuất: PHÊ DUYỆT — nội dung hợp lệ, phù hợp quy trình."
                    : "Chưa có kết quả duyệt trước từ Synapse Decision Engine."}
            </p>
            {savedTriage?.reason && !live ? (
              <p className="mt-1 text-[11px] text-dx-muted">
                {savedTriage.reason}
              </p>
            ) : null}
          </div>
        </div>

        <button
          type="button"
          onClick={() => void runDecision()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-dx-line bg-dx-surface px-3 py-1.5 text-[11px] font-semibold text-dx-fg hover:bg-dx-subtle disabled:opacity-60"
        >
          {loading ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
          {live || savedTriage ? "Đánh giá lại" : "Chạy Decision Model"}
        </button>
      </div>

      {error ? (
        <p role="alert" className="mt-2 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </p>
      ) : null}

      {effectiveConfidence !== undefined && !loading ? (
        <div className="mt-3 space-y-2">
          <div className="flex items-center justify-between text-[11px] font-medium text-dx-muted">
            <span>
              Độ tin cậy:{" "}
              <strong className="text-dx-fg">
                {Math.round(effectiveConfidence * 100)}%
              </strong>
            </span>
            <span>
              Approve {approveProb !== undefined ? `${Math.round(approveProb * 100)}%` : "—"} ·
              Reject {rejectProb !== undefined ? `${Math.round(rejectProb * 100)}%` : "—"}
            </span>
          </div>
          <div className="flex h-2 w-full overflow-hidden rounded-full bg-white/70 dark:bg-slate-900">
            <div
              className="bg-emerald-500 transition-all"
              style={{ width: `${Math.round((approveProb ?? 0.5) * 100)}%` }}
            />
            <div
              className="bg-rose-500 transition-all"
              style={{ width: `${Math.round((rejectProb ?? 0.5) * 100)}%` }}
            />
          </div>
          {onApplySuggestion && effectiveChoice ? (
            <div className="pt-1">
              <button
                type="button"
                onClick={() =>
                  onApplySuggestion(effectiveChoice, {
                    bestChoice: effectiveChoice,
                    confidence: effectiveConfidence,
                    probabilities: live?.probabilities || {
                      approve: approveProb ?? 0.5,
                      reject: rejectProb ?? 0.5,
                    },
                    model: effectiveModel,
                    durationMs: live?.durationMs,
                  })
                }
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-semibold text-white transition",
                  effectiveChoice === "reject"
                    ? "bg-rose-600 hover:bg-rose-700"
                    : "bg-emerald-600 hover:bg-emerald-700",
                )}
              >
                <Sparkles size={12} />
                Áp dụng gợi ý AI ({effectiveChoice === "reject" ? "Từ chối" : "Phê duyệt"})
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
