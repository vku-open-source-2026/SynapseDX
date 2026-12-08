// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useWorkspaceText } from "../../lib/workspace-copy";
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
import { useI18n } from "../../lib/i18n-context";
import { cn } from "../../lib/utils";
import { getProcessTopology, WorkflowProcessGraph } from "./WorkflowProcessGraph";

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
        label: "Báo cáo · Chờ AI",
        description: "Chờ SynapseFlow AI sàng lọc spam & cán bộ tiếp nhận",
        timestamp: formatTs(row.reported_at || row.created_at),
      },
      {
        key: "acknowledged",
        label: "AI duyệt · Tiếp nhận",
        description: "Đã xác nhận hợp lệ, chờ phân công kỹ thuật viên",
        timestamp: formatTs(row.acknowledged_at || row.ai_verified_at),
      },
      {
        key: "assigned",
        label: "Phân công",
        description: "Đã giao cho cán bộ/kỹ thuật viên phụ trách (có thể chuyển giao)",
        timestamp: formatTs(row.assigned_at),
      },
      {
        key: "investigating",
        label: "Xử lý",
        description: "Đang kiểm tra hiện trường và khắc phục sự cố",
      },
      {
        key: "resolved",
        label: "Nghiệm thu",
        description: "Đã khắc phục xong, chờ kiểm tra nghiệm thu hoặc trả lại",
        timestamp: formatTs(row.resolved_at),
      },
      {
        key: "closed",
        label: "Đóng",
        description: "Hoàn tất vòng đời ticket và lưu hồ sơ",
        timestamp: formatTs(row.closed_at),
      },
    ];

    let currentIndex = 0;
    let recommendedFormKeywords = ["acknowledge", "assign", "edit", "reject"];
    if (isRejected) {
      currentIndex = 0;
      recommendedFormKeywords = ["edit"];
    } else if (status === "closed") {
      currentIndex = 5;
      recommendedFormKeywords = ["edit"];
    } else if (status === "resolved") {
      currentIndex = 4;
      recommendedFormKeywords = ["verify", "close", "assign", "edit"];
    } else if (["investigating", "in_progress", "waiting_approval"].includes(status)) {
      currentIndex = 3;
      recommendedFormKeywords = ["resolve", "assign", "edit", "comment"];
    } else if (status === "assigned") {
      currentIndex = 2;
      recommendedFormKeywords = ["resolve", "assign", "edit", "comment"];
    } else if (status === "acknowledged" || aiStatus === "verified") {
      currentIndex = 1;
      recommendedFormKeywords = ["assign", "edit", "resolve", "reject"];
    } else {
      currentIndex = 0;
      recommendedFormKeywords =
        aiTriage?.suggestedAction === "reject"
          ? ["reject", "acknowledge", "assign", "edit"]
          : ["acknowledge", "assign", "edit", "reject"];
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
    let recommendedFormKeywords = ["assign", "decision", "review", "start", "edit"];
    if (isRejected) {
      currentIndex = 0;
      recommendedFormKeywords = ["edit"];
    } else if (status === "completed") {
      currentIndex = 3;
      recommendedFormKeywords = ["edit"];
    } else if (status === "in_progress") {
      currentIndex = 2;
      recommendedFormKeywords = ["complete", "assign", "edit", "note"];
    } else if (str(row.assigned_to || row.technician)) {
      currentIndex = 1;
      recommendedFormKeywords = ["start", "assign", "complete", "edit", "note"];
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

  if (res === "alerts") {
    const status = str(row.status || "active").toLowerCase();
    const isRejected = status === "dismissed" || status === "false_positive";
    const steps: FlowStep[] = [
      { key: "active", label: "Mới phát sinh", description: "Cảnh báo vừa kích hoạt từ cảm biến / sự cố" },
      { key: "acknowledged", label: "Đã tiếp nhận", description: "Trực ban đã xác nhận và theo dõi" },
      { key: "investigating", label: "Đang kiểm tra", description: "Kỹ thuật viên đang xác minh tại hiện trường" },
      {
        key: "resolved",
        label: isRejected ? "Bỏ qua / Không hợp lệ" : "Đã xử lý",
        description: isRejected ? "Cảnh báo đã được đóng do báo giả" : "Cảnh báo đã được khắc phục an toàn",
      },
    ];
    let currentIndex = 0;
    if (isRejected || status === "resolved" || status === "closed") currentIndex = 3;
    else if (status === "investigating" || status === "in_progress") currentIndex = 2;
    else if (status === "acknowledged") currentIndex = 1;
    return {
      supported: true,
      domainLabel: "Quy trình Cảnh báo Vận hành",
      steps,
      currentIndex,
      currentStep: steps[currentIndex] || null,
      totalSteps: steps.length,
      progressPct: isRejected ? 100 : Math.round(((currentIndex + 1) / steps.length) * 100),
      isTerminal: isRejected || currentIndex === 3,
      isRejected,
      isUnverified: !isRejected && currentIndex === 0,
      terminalLabel: isRejected ? "Đã bỏ qua cảnh báo" : undefined,
      aiTriage,
      recommendedFormKeywords: currentIndex === 3 ? [] : currentIndex === 0 ? ["acknowledge", "verify"] : ["resolve", "close"],
    };
  }

  if (res === "budgets") {
    const status = str(row.status || "pending").toLowerCase();
    const isRejected = status === "rejected" || status === "cancelled";
    const steps: FlowStep[] = [
      { key: "draft", label: "Đề xuất", description: "Hồ sơ dự toán / chi tiêu được khởi tạo" },
      { key: "pending", label: "Chờ thẩm định", description: "Decision Model kiểm tra định mức & chờ duyệt" },
      {
        key: "approved",
        label: isRejected ? "Từ chối" : "Đã phê duyệt",
        description: isRejected ? "Đề xuất bị từ chối" : "Đã ký duyệt cấp ngân sách",
      },
      {
        key: "disbursed",
        label: "Đã giải ngân",
        description: "Hoàn tất thanh toán & quyết toán",
      },
    ];
    let currentIndex = 1;
    if (isRejected) currentIndex = 2;
    else if (status === "disbursed" || status === "completed") currentIndex = 3;
    else if (status === "approved") currentIndex = 2;
    else if (status === "draft") currentIndex = 0;
    return {
      supported: true,
      domainLabel: "Quy trình Phê duyệt Ngân sách",
      steps,
      currentIndex,
      currentStep: steps[currentIndex] || null,
      totalSteps: steps.length,
      progressPct: isRejected ? 100 : Math.round(((currentIndex + 1) / steps.length) * 100),
      isTerminal: isRejected || currentIndex === 3,
      isRejected,
      isUnverified: currentIndex <= 1 && !isRejected,
      terminalLabel: isRejected ? "Đã từ chối ngân sách" : undefined,
      aiTriage,
      recommendedFormKeywords: isRejected || currentIndex === 3 ? [] : ["decision", "approve", "disburse"],
    };
  }

  if (res === "dispatch") {
    const status = str(row.status || "pending").toLowerCase();
    const isRejected = status === "rejected" || status === "cancelled";
    const steps: FlowStep[] = [
      { key: "pending", label: "Chờ điều phối", description: "Lệnh điều phối chờ duyệt HITL & phân công" },
      { key: "assigned", label: "Đã phân công", description: "Đã gắn đơn vị / phương tiện thực hiện" },
      { key: "en_route", label: "Đang di chuyển", description: "Đội phản ứng đang tiếp cận hiện trường" },
      { key: "on_scene", label: "Tại hiện trường", description: "Đang triển khai tác nghiệp trực tiếp" },
      { key: "completed", label: "Hoàn thành", description: "Hoàn tất nhiệm vụ điều phối" },
    ];
    let currentIndex = 0;
    if (isRejected) currentIndex = 0;
    else if (status === "completed" || status === "done") currentIndex = 4;
    else if (status === "on_scene" || status === "in_progress") currentIndex = 3;
    else if (status === "en_route" || status === "dispatched") currentIndex = 2;
    else if (status === "assigned" || status === "approved") currentIndex = 1;
    return {
      supported: true,
      domainLabel: "Quy trình Lệnh Điều phối",
      steps,
      currentIndex,
      currentStep: steps[currentIndex] || null,
      totalSteps: steps.length,
      progressPct: isRejected ? 100 : Math.round(((currentIndex + 1) / steps.length) * 100),
      isTerminal: isRejected || currentIndex === 4,
      isRejected,
      isUnverified: !isRejected && currentIndex === 0,
      terminalLabel: isRejected ? "Đã hủy / Từ chối điều phối" : undefined,
      aiTriage,
      recommendedFormKeywords: isRejected || currentIndex === 4 ? [] : ["assign", "approve", "progress", "complete"],
    };
  }

  if (res === "events") {
    const status = str(row.status || "monitoring").toLowerCase();
    const isRejected = status === "cancelled";
    const steps: FlowStep[] = [
      { key: "monitoring", label: "Theo dõi", description: "Đang giám sát tín hiệu cảnh báo" },
      { key: "active", label: "Đang ứng phó", description: "Đã kích hoạt phương án xử lý" },
      { key: "contained", label: "Đã kiểm soát", description: "Tình hình cơ bản đã được khống chế" },
      { key: "closed", label: "Đã đóng", description: "Kết thúc sự kiện và rút kinh nghiệm" },
    ];
    let currentIndex = 0;
    if (isRejected || status === "closed") currentIndex = 3;
    else if (status === "contained" || status === "resolved") currentIndex = 2;
    else if (status === "active" || status === "escalated" || status === "in_progress") currentIndex = 1;
    return {
      supported: true,
      domainLabel: "Quy trình Sự kiện Khẩn cấp",
      steps,
      currentIndex,
      currentStep: steps[currentIndex] || null,
      totalSteps: steps.length,
      progressPct: Math.round(((currentIndex + 1) / steps.length) * 100),
      isTerminal: isRejected || currentIndex === 3,
      isRejected,
      isUnverified: currentIndex === 0,
      terminalLabel: isRejected ? "Đã hủy sự kiện" : undefined,
      aiTriage,
      recommendedFormKeywords: currentIndex === 3 ? [] : ["advance", "progress", "update"],
    };
  }

  if (res === "eop" || res === "sitrep") {
    const status = str(row.status || "draft").toLowerCase();
    const isRejected = status === "rejected";
    const steps: FlowStep[] = [
      { key: "draft", label: "Bản nháp", description: "Đang tổng hợp nội dung & số liệu" },
      { key: "submitted", label: "Chờ phê duyệt", description: "Trình chỉ huy / Decision Model rà soát" },
      { key: "published", label: "Đã ban hành", description: "Đã công bố chính thức" },
    ];
    let currentIndex = 0;
    if (status === "published" || status === "approved") currentIndex = 2;
    else if (status === "submitted" || status === "pending") currentIndex = 1;
    return {
      supported: true,
      domainLabel: res === "eop" ? "Quy trình Kế hoạch Ứng phó (EOP)" : "Quy trình Báo cáo Tình hình (SitRep)",
      steps,
      currentIndex,
      currentStep: steps[currentIndex] || null,
      totalSteps: steps.length,
      progressPct: isRejected ? 100 : Math.round(((currentIndex + 1) / steps.length) * 100),
      isTerminal: isRejected || currentIndex === 2,
      isRejected,
      isUnverified: currentIndex === 0,
      terminalLabel: isRejected ? "Bị trả lại / Từ chối" : undefined,
      aiTriage,
      recommendedFormKeywords: currentIndex === 2 ? [] : ["submit", "review", "approve", "publish"],
    };
  }

  if (res === "mutualAid") {
    const status = str(row.status || "requested").toLowerCase();
    const isRejected = status === "declined" || status === "rejected";
    const steps: FlowStep[] = [
      { key: "requested", label: "Yêu cầu chi viện", description: "Đề nghị hỗ trợ liên đơn vị" },
      { key: "accepted", label: "Đã tiếp nhận", description: "Đơn vị bạn đã đồng ý điều lực lượng" },
      { key: "completed", label: "Hoàn tất hỗ trợ", description: "Đã bàn giao và kết thúc chi viện" },
    ];
    const currentIndex = isRejected ? 0 : status === "completed" || status === "done" ? 2 : status === "accepted" || status === "approved" ? 1 : 0;
    return {
      supported: true,
      domainLabel: "Quy trình Chi viện Liên đơn vị",
      steps,
      currentIndex,
      currentStep: steps[currentIndex] || null,
      totalSteps: steps.length,
      progressPct: isRejected ? 100 : Math.round(((currentIndex + 1) / steps.length) * 100),
      isTerminal: isRejected || currentIndex === 2,
      isRejected,
      isUnverified: currentIndex === 0 && !isRejected,
      terminalLabel: isRejected ? "Đã từ chối chi viện" : undefined,
      aiTriage,
      recommendedFormKeywords: isRejected || currentIndex === 2 ? [] : ["accept", "handoff"],
    };
  }

  if (res === "commonProjects" || res === "projects") {
    const stageNum = Number(row.stage || 1);
    const status = str(row.status).toLowerCase();
    const steps: FlowStep[] = [
      { key: "planning", label: "Khởi tạo", description: "Xác định mục tiêu, tiến độ & nhân sự" },
      { key: "execution", label: "Triển khai", description: "Đang thực hiện các task dự án" },
      { key: "gate", label: "Kiểm tra Gate HITL", description: "Nghiệm thu giai đoạn & phê duyệt" },
      { key: "completed", label: "Hoàn tất", description: "Dự án đã hoàn thành toàn bộ" },
    ];
    let currentIndex = 0;
    if (status === "done" || status === "completed" || stageNum >= 4) currentIndex = 3;
    else if (stageNum === 3) currentIndex = 2;
    else if (stageNum === 2 || status === "active" || status === "doing") currentIndex = 1;
    return {
      supported: true,
      domainLabel: "Quy trình Dự án",
      steps,
      currentIndex,
      currentStep: steps[currentIndex] || null,
      totalSteps: steps.length,
      progressPct: Math.round(((currentIndex + 1) / steps.length) * 100),
      isTerminal: currentIndex === 3,
      isRejected: false,
      isUnverified: currentIndex === 0,
      aiTriage,
      recommendedFormKeywords: [],
    };
  }

  if (res === "commonOcr" || res === "commonInbox") {
    const status = str(row.status || (res === "commonInbox" ? "unread" : "queued")).toLowerCase();
    const isRejected = status === "failed" || status === "error";
    const steps: FlowStep[] =
      res === "commonOcr"
        ? [
            { key: "queued", label: "Chờ trích xuất", description: "Tệp đã đưa vào hàng đợi OCR" },
            { key: "processing", label: "Đang OCR", description: "Đang nhận diện văn bản tự động" },
            { key: "completed", label: isRejected ? "Lỗi OCR" : "Hoàn tất", description: isRejected ? "Không trích xuất được" : "Trích xuất xong dữ liệu" },
          ]
        : [
            { key: "unread", label: "Chưa đọc", description: "Thông báo / tác vụ mới gửi tới" },
            { key: "processing", label: "Đang xử lý", description: "Đã mở và đang xem xét" },
            { key: "done", label: "Đã xử lý", description: "Đã hoàn tất xử lý mục này" },
          ];
    const currentIndex =
      isRejected || ["done", "completed", "resolved", "read"].includes(status)
        ? 2
        : ["processing", "running", "in_progress"].includes(status)
          ? 1
          : 0;
    return {
      supported: true,
      domainLabel: res === "commonOcr" ? "Quy trình Trích xuất OCR" : "Quy trình Xử lý Hộp thư",
      steps,
      currentIndex,
      currentStep: steps[currentIndex] || null,
      totalSteps: steps.length,
      progressPct: Math.round(((currentIndex + 1) / steps.length) * 100),
      isTerminal: currentIndex === 2,
      isRejected,
      isUnverified: currentIndex === 0,
      terminalLabel: isRejected ? "Lỗi xử lý OCR" : undefined,
      aiTriage,
      recommendedFormKeywords: [],
    };
  }

  if (res === "commonPages" || res === "wiki") {
    const rawStatus = str(row.status).toLowerCase();
    const folder = str(row.folder).toLowerCase();
    const tags = Array.isArray(row.tags)
      ? row.tags.map((t) => String(t).toLowerCase())
      : [];
    const versions = Array.isArray(row.versions) ? row.versions.length : 0;
    const isRejected =
      rawStatus === "needs_revision" ||
      rawStatus === "rejected" ||
      tags.some((t) => t.includes("sua-lai") || t.includes("revision"));
    const isArchived =
      rawStatus === "archived" ||
      folder === "archive" ||
      tags.some((t) => t.includes("archive") || t.includes("luu-tru"));
    const isPublished =
      rawStatus === "published" ||
      rawStatus === "approved" ||
      tags.some((t) => t.includes("published") || t.includes("ban-hanh") || t.includes("sop")) ||
      versions >= 2;
    const isInReview =
      rawStatus === "in_review" ||
      rawStatus === "review" ||
      rawStatus === "pending" ||
      tags.some((t) => t.includes("review") || t.includes("cho-duyet")) ||
      versions === 1;

    const steps: FlowStep[] = [
      {
        key: "draft",
        label: "Bản nháp",
        description: "Soạn thảo nội dung Markdown & sơ đồ quy trình",
        timestamp: formatTs(row.createdAt),
      },
      {
        key: "in_review",
        label: isRejected ? "Yêu cầu sửa lại" : "Thẩm định SOP",
        description: isRejected
          ? "Tài liệu chưa đạt chuẩn, cần chỉnh sửa lại trước khi ban hành"
          : "Rà soát nội dung chuyên môn và phê duyệt ban hành",
      },
      {
        key: "published",
        label: "Đã ban hành & RAG",
        description: "Áp dụng vận hành & đồng bộ vào tri thức AI / Assistant",
        timestamp: formatTs(row.updatedAt),
      },
      {
        key: "archived",
        label: "Lưu trữ (Archive)",
        description: "Tài liệu hết hiệu lực được lưu vết phiên bản",
      },
    ];
    let currentIndex = 0;
    if (isArchived) currentIndex = 3;
    else if (isPublished) currentIndex = 2;
    else if (isInReview || isRejected) currentIndex = 1;

    return {
      supported: true,
      domainLabel: "Quy trình Vòng đời Wiki & Tri thức",
      steps,
      currentIndex,
      currentStep: steps[currentIndex] || null,
      totalSteps: steps.length,
      progressPct: isRejected ? 50 : Math.round(((currentIndex + 1) / steps.length) * 100),
      isTerminal: isArchived,
      isRejected,
      isUnverified: currentIndex === 0 && !isRejected,
      terminalLabel: isRejected ? "Yêu cầu chỉnh sửa" : isArchived ? "Đã lưu trữ" : undefined,
      aiTriage,
      recommendedFormKeywords: isArchived ? [] : ["edit", "update"],
    };
  }

  // Generic status fallback for any dataset/ticket that carries a status/state/stage field
  const genericStatus = str(row.status || row.state || row.stage).toLowerCase();
  if (genericStatus) {
    const isRejected = /reject|cancel|failed|error|revoked|dismissed|declined/.test(genericStatus);
    const isDone = /done|complete|closed|resolved|approved|published|success|available|operational|active/.test(genericStatus);
    const isInProgress = /doing|in_progress|processing|running|assigned|acknowledged|investigating|en_route|dispatched|on_scene|monitoring/.test(genericStatus);
    const steps: FlowStep[] = [
      { key: "open", label: "Khởi tạo / Chờ xử lý", description: "Bản ghi vừa được tiếp nhận" },
      { key: "in_progress", label: "Đang xử lý", description: "Đang được kiểm tra và thực thi" },
      {
        key: "completed",
        label: isRejected ? "Từ chối / Lỗi" : "Hoàn tất",
        description: isRejected ? "Quy trình kết thúc ở trạng thái từ chối/lỗi" : "Hoàn thành và lưu trữ",
      },
    ];
    const currentIndex = isRejected || isDone ? 2 : isInProgress ? 1 : 0;
    return {
      supported: true,
      domainLabel: res ? `Quy trình ${res}` : "Luồng Trạng thái Bản ghi",
      steps,
      currentIndex,
      currentStep: steps[currentIndex] || null,
      totalSteps: steps.length,
      progressPct: Math.round(((currentIndex + 1) / steps.length) * 100),
      isTerminal: currentIndex === 2,
      isRejected,
      isUnverified: currentIndex === 0 && !isRejected,
      terminalLabel: isRejected ? `Trạng thái: ${genericStatus}` : undefined,
      aiTriage,
      recommendedFormKeywords: [],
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

export function inferResourceFromDatasetId(datasetId: string | undefined): string {
  const id = str(datasetId).toLowerCase();
  if (!id) return "";
  if (id.includes("incident")) return "incidents";
  if (id.includes("maintenance")) return "maintenance";
  if (id.includes("alert")) return "alerts";
  if (id.includes("budget")) return "budgets";
  if (id.includes("dispatch")) return "dispatch";
  if (id.includes("emergency-event") || id.includes("events")) return "events";
  if (id.includes("sitrep")) return "sitrep";
  if (id.includes("eop")) return "eop";
  if (id.includes("mutual-aid")) return "mutualAid";
  if (id.includes("task")) return "commonTasks";
  if (id.includes("approval")) return "commonApprovals";
  if (id.includes("project")) return "commonProjects";
  if (id.includes("wiki") || id.includes("page")) return "commonPages";
  return id;
}

export interface StageColorClasses {
  pill: string;
  dot: string;
  cardCurrent: string;
  cardDone: string;
  cardPending: string;
  iconBgCurrent: string;
  arrowBg: string;
  textAccent: string;
}

export function getStageColorClasses(
  stepKey: string,
  index: number,
  total: number,
  isRejected: boolean,
): StageColorClasses {
  if (isRejected) {
    return {
      pill: "border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200",
      dot: "bg-rose-500",
      cardCurrent: "border-rose-400 bg-rose-50/70 ring-2 ring-rose-400/25 dark:border-rose-700 dark:bg-rose-950/40",
      cardDone: "border-rose-200 bg-rose-50/40",
      cardPending: "border-dx-line bg-dx-surface/60 opacity-60",
      iconBgCurrent: "bg-rose-600 text-white",
      arrowBg: "bg-rose-500",
      textAccent: "text-rose-600 dark:text-rose-400",
    };
  }

  const key = stepKey.toLowerCase();
  const isLast = index === total - 1;

  if (isLast || /done|closed|completed|resolved|approved|published|disbursed/.test(key)) {
    return {
      pill: "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200",
      dot: "bg-emerald-500",
      cardCurrent: "border-emerald-400 bg-emerald-50/70 ring-2 ring-emerald-400/25 dark:border-emerald-700 dark:bg-emerald-950/40",
      cardDone: "border-emerald-200 bg-emerald-50/50 dark:border-emerald-900 dark:bg-emerald-950/30",
      cardPending: "border-dx-line bg-dx-surface/70 opacity-65",
      iconBgCurrent: "bg-emerald-600 text-white",
      arrowBg: "bg-emerald-500",
      textAccent: "text-emerald-600 dark:text-emerald-400",
    };
  }

  if (index === 0 || /unverified|todo|pending|scheduled|draft|active|monitoring|requested|planning|queued|unread|open/.test(key)) {
    return {
      pill: "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200",
      dot: "bg-amber-500",
      cardCurrent: "border-amber-400 bg-amber-50/75 ring-2 ring-amber-400/25 dark:border-amber-700 dark:bg-amber-950/40",
      cardDone: "border-emerald-200 bg-emerald-50/50 dark:border-emerald-900 dark:bg-emerald-950/30",
      cardPending: "border-dx-line bg-dx-surface/70 opacity-65",
      iconBgCurrent: "bg-amber-500 text-white",
      arrowBg: "bg-amber-500",
      textAccent: "text-amber-600 dark:text-amber-400",
    };
  }

  if (/ai_screened|review|gate/.test(key)) {
    return {
      pill: "border-violet-300 bg-violet-50 text-violet-800 dark:border-violet-800 dark:bg-violet-950/60 dark:text-violet-200",
      dot: "bg-violet-500",
      cardCurrent: "border-violet-400 bg-violet-50/75 ring-2 ring-violet-400/25 dark:border-violet-700 dark:bg-violet-950/40",
      cardDone: "border-emerald-200 bg-emerald-50/50 dark:border-emerald-900 dark:bg-emerald-950/30",
      cardPending: "border-dx-line bg-dx-surface/70 opacity-65",
      iconBgCurrent: "bg-violet-600 text-white",
      arrowBg: "bg-violet-500",
      textAccent: "text-violet-600 dark:text-violet-400",
    };
  }

  if (/assigned|acknowledged|accepted|submitted/.test(key)) {
    return {
      pill: "border-indigo-300 bg-indigo-50 text-indigo-800 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200",
      dot: "bg-indigo-500",
      cardCurrent: "border-indigo-400 bg-indigo-50/75 ring-2 ring-indigo-400/25 dark:border-indigo-700 dark:bg-indigo-950/40",
      cardDone: "border-emerald-200 bg-emerald-50/50 dark:border-emerald-900 dark:bg-emerald-950/30",
      cardPending: "border-dx-line bg-dx-surface/70 opacity-65",
      iconBgCurrent: "bg-indigo-600 text-white",
      arrowBg: "bg-indigo-500",
      textAccent: "text-indigo-600 dark:text-indigo-400",
    };
  }

  return {
    pill: "border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-200",
    dot: "bg-sky-500",
    cardCurrent: "border-sky-400 bg-sky-50/75 ring-2 ring-sky-400/25 dark:border-sky-700 dark:bg-sky-950/40",
    cardDone: "border-emerald-200 bg-emerald-50/50 dark:border-emerald-900 dark:bg-emerald-950/30",
    cardPending: "border-dx-line bg-dx-surface/70 opacity-65",
    iconBgCurrent: "bg-sky-600 text-white",
    arrowBg: "bg-sky-500",
    textAccent: "text-sky-600 dark:text-sky-400",
  };
}

export function isReviewFormWidget(widget: Pick<RuntimeWidget, "id" | "title" | "workflowRef"> | null | undefined): boolean {
  if (!widget) return false;
  const hay = `${widget.id} ${widget.title} ${widget.workflowRef?.name || ""}`.toLowerCase();
  return /verify|reject|review|decision|decide|approve|acknowledge/.test(hay);
}

export function getFilterTabsForResource(resource: string | undefined): StageFilterTab[] {
  if (resource === "incidents") {
    // Verification is the operator's first job, so the unverified lane leads
    // the queue instead of being buried after "Tất cả".
    return [
      { key: "unverified", label: "Chưa kiểm tra", tone: "amber" },
      { key: "all", label: "Tất cả", tone: "neutral" },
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
  if (resource === "alerts") {
    return [
      { key: "all", label: "Tất cả", tone: "neutral" },
      { key: "active", label: "Mới phát sinh", tone: "amber" },
      { key: "acknowledged", label: "Đã tiếp nhận", tone: "sky" },
      { key: "investigating", label: "Đang kiểm tra", tone: "sky" },
      { key: "resolved", label: "Đã xử lý", tone: "emerald" },
    ];
  }
  if (resource === "budgets") {
    return [
      { key: "all", label: "Tất cả", tone: "neutral" },
      { key: "pending", label: "Chờ duyệt", tone: "amber" },
      { key: "approved", label: "Đã duyệt", tone: "emerald" },
      { key: "disbursed", label: "Đã giải ngân", tone: "emerald" },
      { key: "rejected", label: "Từ chối", tone: "rose" },
    ];
  }
  if (resource === "dispatch" || resource === "events") {
    return [
      { key: "all", label: "Tất cả", tone: "neutral" },
      { key: "pending", label: "Chờ / Theo dõi", tone: "amber" },
      { key: "in_progress", label: "Đang xử lý", tone: "sky" },
      { key: "completed", label: "Hoàn thành / Đóng", tone: "emerald" },
    ];
  }
  if (resource === "commonPages" || resource === "wiki") {
    return [
      { key: "all", label: "Tất cả", tone: "neutral" },
      { key: "draft", label: "Bản nháp", tone: "amber" },
      { key: "in_review", label: "Chờ thẩm định", tone: "sky" },
      { key: "published", label: "Đã ban hành", tone: "emerald" },
      { key: "archived", label: "Lưu trữ", tone: "neutral" },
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
  if (resource === "alerts" || resource === "budgets") {
    return flow.currentStep?.key === tabKey;
  }
  if (resource === "dispatch" || resource === "events") {
    if (tabKey === "pending") return flow.isUnverified;
    if (tabKey === "completed") return flow.isTerminal;
    return !flow.isUnverified && !flow.isTerminal;
  }
  if (resource === "commonPages" || resource === "wiki") {
    return flow.currentStep?.key === tabKey;
  }
  return true;
}

/**
 * Queue priority for incidents: work that still needs a human verification
 * decision comes before everything else, then the normal operational stages.
 * Used as the default order when no column sort is active.
 */
export function incidentQueueRank(row: Record<string, unknown>): number {
  const flow = resolveTicketFlow("incidents", row);
  if (flow.isUnverified) return 0;
  if (flow.isRejected) return 5;
  switch (flow.currentStep?.key) {
    case "acknowledged":
      return 1;
    case "assigned":
    case "investigating":
      return 2;
    case "resolved":
      return 3;
    case "closed":
      return 4;
    default:
      return 6;
  }
}

export async function evaluateWithDecisionModel(
  resource: string | undefined,
  record: Record<string, unknown>,
): Promise<DecisionRouteResult | null> {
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

  const bestChoice = response?.best_choice;
  const confidence = response?.confidence;
  if ((bestChoice !== "approve" && bestChoice !== "reject") ||
    typeof confidence !== "number" || !Number.isFinite(confidence) || confidence < 0 || confidence > 1) {
    return null;
  }

  const { probabilities } = response;
  const validProbabilities = typeof probabilities?.approve === "number" &&
    probabilities.approve >= 0 && probabilities.approve <= 1 &&
    typeof probabilities.reject === "number" && probabilities.reject >= 0 && probabilities.reject <= 1;
  return {
    bestChoice,
    confidence,
    probabilities: validProbabilities ? probabilities : {
      approve: bestChoice === "approve" ? confidence : 1 - confidence,
      reject: bestChoice === "reject" ? confidence : 1 - confidence,
    },
    model: typeof response.model === "string" && response.model ? response.model : "synapse-decision-engine",
    durationMs: response.duration_ms,
  };
}

export function TicketStagePill({
  resource,
  row,
  showProgress = false,
}: {
  resource?: string;
  row: Record<string, unknown>;
  showProgress?: boolean;
}) {
  const uiCopy = useWorkspaceText();
  const flow = resolveTicketFlow(resource, row);
  if (!flow.supported) {
    return (
      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
        {str(row.status) || "—"}
      </span>
    );
  }

  const color = getStageColorClasses(
    flow.currentStep?.key || "",
    flow.currentIndex,
    flow.totalSteps,
    flow.isRejected,
  );

  const pct =
    flow.aiTriage?.confidence !== undefined
      ? ` ${Math.round(flow.aiTriage.confidence * 100)}%`
      : "";

  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-1.5">
        <span
          className={cn(
            "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-semibold shadow-2xs",
            color.pill,
          )}
        >
          <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", color.dot)} />
          <span className="font-mono text-[10px] opacity-80">
            {flow.isRejected ? "×" : `${flow.currentIndex + 1}/${flow.totalSteps}`}
          </span>
          <span>
            {flow.isRejected ? uiCopy("Từ chối") : uiCopy(flow.currentStep?.label || "")}
          </span>
        </span>

        {resource === "incidents" && !flow.isRejected && flow.isUnverified ? (
          flow.aiTriage?.status === "suggested_reject" ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300">
              <ShieldAlert size={10} />
              AI: Spam{pct}
            </span>
          ) : flow.aiTriage?.status === "suggested_approve" ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300">
              <Sparkles size={10} />
              {uiCopy("AI: Duyệt")}{pct}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-medium text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
              <Clock size={10} />
              {uiCopy("Chờ AI")}
            </span>
          )
        ) : null}
      </div>
      {showProgress ? (
        <div className="h-1 w-28 overflow-hidden rounded-full bg-dx-line">
          <div
            className={cn(
              "h-full rounded-full transition-all",
              flow.isRejected
                ? "bg-rose-500"
                : "bg-gradient-to-r from-amber-500 via-sky-500 to-emerald-500",
            )}
            style={{ width: `${flow.progressPct}%` }}
          />
        </div>
      ) : null}
    </div>
  );
}

export function TicketWorkflowStepper({
  resource,
  record,
  compact = false,
  onNodeAction,
}: {
  resource?: string;
  record: Record<string, unknown> | undefined | null;
  compact?: boolean;
  onNodeAction?: (actionKey: string) => void;
}) {
  const uiCopy = useWorkspaceText();
  const flow = resolveTicketFlow(resource, record);
  const topology = getProcessTopology(resource);
  const [viewMode, setViewMode] = useState<"graph" | "steps">(
    !compact && topology ? "graph" : "steps",
  );
  if (!flow.supported) return null;

  const activeColor = getStageColorClasses(
    flow.currentStep?.key || "",
    flow.currentIndex,
    flow.totalSteps,
    flow.isRejected,
  );

  const stepIcon = (key: string) => {
    if (/unverified|ai_screened|review/.test(key)) return Sparkles;
    if (/acknowledged|submitted|approved/.test(key)) return ShieldCheck;
    if (/assigned|pending|requested/.test(key)) return UserCheck;
    if (/investigating|in_progress|doing|en_route|on_scene|execution/.test(key)) return Wrench;
    if (/closed|disbursed|published/.test(key)) return Archive;
    return CheckCircle2;
  };

  return (
    <section className="overflow-hidden rounded-2xl border border-dx-line bg-gradient-to-br from-dx-surface via-dx-surface to-dx-subtle/70 p-4 shadow-xs sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className={cn("text-[10px] font-bold uppercase tracking-[0.16em]", activeColor.textAccent)}>
            {flow.domainLabel}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            {flow.isRejected ? (
              <span className={cn("inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold", activeColor.pill)}>
                <XCircle size={14} />
                {flow.terminalLabel}
              </span>
            ) : (
              <span className={cn("inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold", activeColor.pill)}>
                <span className={cn("h-2 w-2 rounded-full", activeColor.dot, !flow.isTerminal && "animate-pulse")} />
                {uiCopy("Bước")}{" "} {flow.currentIndex + 1}/{flow.totalSteps}: {uiCopy(flow.currentStep?.label || "")}
              </span>
            )}
            {flow.aiTriage?.suggestedAction ? (
              <span
                className={cn(
                  "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
                  flow.aiTriage.suggestedAction === "reject"
                    ? "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-200"
                    : "border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-900 dark:bg-violet-950/60 dark:text-violet-200",
                )}
              >
                <Sparkles size={11} />
                {uiCopy("AI gợi ý:")}{" "} {flow.aiTriage.suggestedAction === "reject" ? uiCopy("Từ chối") : uiCopy("Phê duyệt")}
              </span>
            ) : null}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!compact && topology ? (
            <div className="inline-flex rounded-full border border-dx-line bg-dx-subtle/80 p-0.5 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setViewMode("graph")}
                className={cn(
                  "rounded-full px-2.5 py-0.5 transition",
                  viewMode === "graph"
                    ? "bg-dx-surface text-teal-700 shadow-2xs dark:text-teal-300"
                    : "text-dx-muted hover:text-dx-fg",
                )}
              >
                {uiCopy("Đồ thị quy trình")}
              </button>
              <button
                type="button"
                onClick={() => setViewMode("steps")}
                className={cn(
                  "rounded-full px-2.5 py-0.5 transition",
                  viewMode === "steps"
                    ? "bg-dx-surface text-teal-700 shadow-2xs dark:text-teal-300"
                    : "text-dx-muted hover:text-dx-fg",
                )}
              >
                {uiCopy("Các bước (")}{flow.totalSteps})
              </button>
            </div>
          ) : null}
          <span className="rounded-full border border-dx-line bg-dx-surface px-3 py-1 font-mono text-xs font-bold text-dx-fg shadow-2xs">
            {flow.progressPct}{uiCopy("% hoàn tất")}
          </span>
        </div>
      </div>

      <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-dx-line">
        <div
          className={cn(
            "h-full rounded-full transition-all duration-300",
            flow.isRejected
              ? "bg-rose-500"
              : "bg-gradient-to-r from-amber-500 via-sky-500 via-indigo-500 to-emerald-500",
          )}
          style={{ width: `${flow.progressPct}%` }}
        />
      </div>

      {!compact && topology && viewMode === "graph" ? (
        <div className="mt-4">
          <WorkflowProcessGraph
            resource={resource}
            currentStepKey={flow.currentStep?.key}
            isRejected={flow.isRejected}
            stepOrder={flow.steps.map((s) => s.key)}
            onNodeClick={onNodeAction}
          />
          {flow.isRejected ? (
            <p className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300">
              {str(record?.resolution_notes) ||
                str(record?.ai_verification_reason) ||
                "Quy trình đã kết thúc ở trạng thái từ chối / hủy."}
            </p>
          ) : null}
        </div>
      ) : flow.isRejected ? (
        <p className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300">
          {str(record?.resolution_notes) ||
            str(record?.ai_verification_reason) ||
            "Quy trình đã kết thúc ở trạng thái từ chối / hủy."}
        </p>
      ) : (
        <div className="mt-4">
          <ol
            className={cn(
              "grid gap-2",
              flow.steps.length >= 6
                ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6"
                : flow.steps.length === 5
                  ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-5"
                  : flow.steps.length === 4
                    ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4"
                    : "grid-cols-1 sm:grid-cols-3",
            )}
          >
            {flow.steps.map((step, index) => {
              const Icon = stepIcon(step.key);
              const done = index < flow.currentIndex;
              const current = index === flow.currentIndex;
              const stepColor = getStageColorClasses(
                step.key,
                index,
                flow.totalSteps,
                false,
              );
              return (
                <li key={step.key} className="min-w-0">
                  <div
                    className={cn(
                      "h-full rounded-xl border p-2.5 transition",
                      current
                        ? stepColor.cardCurrent
                        : done
                          ? stepColor.cardDone
                          : stepColor.cardPending,
                    )}
                  >
                    <div className="flex items-start justify-between gap-1.5">
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className={cn(
                            "flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold shadow-2xs",
                            current
                              ? stepColor.iconBgCurrent
                              : done
                                ? "bg-emerald-600 text-white"
                                : "bg-dx-subtle text-dx-muted",
                          )}
                        >
                          {done ? <CheckCircle2 size={13} /> : <Icon size={13} />}
                        </span>
                        <span className="text-xs font-bold leading-tight text-dx-fg">
                          {uiCopy(step.label)}
                        </span>
                      </div>
                      {current ? (
                        <span className="shrink-0 rounded-full bg-white/90 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-dx-fg shadow-2xs dark:bg-slate-900">
                          {uiCopy("Hiện tại")}
                        </span>
                      ) : null}
                    </div>
                    {!compact ? (
                      <p className="mt-1.5 line-clamp-2 text-[11px] leading-4 text-dx-muted">
                        {uiCopy(step.description)}
                      </p>
                    ) : null}
                    {step.timestamp ? (
                      <p className="mt-1 font-mono text-[10px] text-dx-muted">
                        {step.timestamp}
                      </p>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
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
  const uiCopy = useWorkspaceText();
  const row = record || {};
  const { m } = useI18n();
  const savedTriage = extractAiTriage(row);
  const [live, setLive] = useState<DecisionRouteResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reviewed, setReviewed] = useState(false);

  const recordKey = String(row.id || row.title || "");

  const runDecision = async () => {
    if (loading) return;
    setLoading(true);
    setLive(null);
    setReviewed(true);
    setError(null);
    try {
      const result = await evaluateWithDecisionModel(resource, row);
      setLive(result);
    } catch (failure) {
      setError((failure as Error)?.message || m.workspace.decisionCallFailed);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setLive(null);
    setReviewed(false);
    setError(null);
    if (autoEvaluate && recordKey) {
      void runDecision();
    }
  }, [autoEvaluate, recordKey, resource]);

  const previousTriage = reviewed ? undefined : savedTriage;
  const effectiveChoice: "approve" | "reject" | undefined =
    live?.bestChoice ?? previousTriage?.suggestedAction;
  const effectiveConfidence = live?.confidence ?? previousTriage?.confidence;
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
    live?.model || previousTriage?.model || "Synapse Decision Engine";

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
                {uiCopy("Synapse Decision Model · Duyệt trước")}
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
            {previousTriage?.reason && !live ? (
              <p className="mt-1 text-[11px] text-dx-muted">
                {previousTriage.reason}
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
          {live || savedTriage ? m.workspace.reevaluate : m.workspace.runDecision}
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
              {uiCopy("Độ tin cậy:")}{" "}
              <strong className="text-dx-fg">
                {Math.round(effectiveConfidence * 100)}%
              </strong>
            </span>
            <span>
              {uiCopy("Approve")}{" "} {approveProb !== undefined ? `${Math.round(approveProb * 100)}%` : "—"} {" "}{uiCopy("· Reject")}{" "} {rejectProb !== undefined ? `${Math.round(rejectProb * 100)}%` : "—"}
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
                {effectiveChoice === "reject"
                  ? m.workspace.applySuggestionReject
                  : m.workspace.applySuggestionApprove}
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
