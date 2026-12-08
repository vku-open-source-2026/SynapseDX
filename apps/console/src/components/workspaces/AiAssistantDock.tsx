// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/**
 * Sample reusable AI assistant popup dock (bottom-LEFT).
 *
 * Three states: FAB (48px, collapsed) -> peek (one-line suggestion) ->
 * full dock (380x520, mobile full-width sheet). Esc collapses, Ctrl/Cmd+J
 * toggles. Thread history is keyed per page+record. Answers stream through
 * the member `assistant-query` form execute path when the current page
 * declares one; otherwise an honest "not configured" state is rendered
 * (no mocks, no canned answers). Prefill never auto-submits.
 * Maintenance records additionally offer an honest client-side extractive
 * summary chip (no backend, no AI): it only quotes fields already loaded
 * on the page (or fetched through the installed record endpoint) and
 * labels the result as not AI-reviewed. Missing data is shown as "—",
 * never fabricated.
 */
import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useSearch } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  Bot,
  ChevronUp,
  Copy,
  PenLine,
  RotateCcw,
  Send,
  Square,
  X,
} from "lucide-react";
import { useI18n } from "../../lib/i18n-context";
import { api } from "../../lib/api";
import { WorkspaceNavigation } from "./WorkspaceNavigation";
import { WorkspaceActions } from "./WorkspaceActions";
import { RecordSelection } from "./RecordSelection";
import {
  buildWorkspaceRecordHref,
  type RuntimeWidget,
  type WidgetData,
} from "../../lib/workspaces";
import { paraWorkspaceHref } from "../../lib/para-search";
import { executeFormWidget } from "../../lib/workspacesApi";
import { cn } from "../../lib/utils";

export interface AssistantCitation {
  dataset?: string;
  resource?: string;
  id?: string;
  title?: string;
  href?: string;
}

export interface AssistantPrefill {
  formId?: string;
  form?: string;
  values: Record<string, unknown>;
  label?: string;
}

export interface AssistantAnswerValue {
  text: string;
  citations?: AssistantCitation[];
  prefill?: AssistantPrefill | null;
  suggestions?: string[];
}

export interface AssistantQueryInput {
  question: string;
  page: string;
  record?: string;
  resource?: string;
  role?: string;
}

export type AssistantAnswerFn = (
  input: AssistantQueryInput,
) => Promise<AssistantAnswerValue | string>;

export interface AiAssistantDockProps {
  product: string;
  pageSlug: string;
  pageTitle?: string;
  widgets: RuntimeWidget[];
  installedId?: string;
  role?: string;
  /** Pluggable answer provider. Defaults to the page's assistant form. */
  answer?: AssistantAnswerFn;
}

interface ParaCatalogSummary {
  total: number;
  byKind: Record<string, number>;
  items: Array<{ id: string; kind: string; title: string; paraNodeId: string }>;
}

const PARA_SUMMARY_LABELS: Record<string, [vi: string, en: string]> = {
  file: ["tệp", "files"],
  wiki: ["trang wiki", "wiki pages"],
  rag: ["tài liệu tri thức", "knowledge documents"],
  form: ["biểu mẫu", "forms"],
  dataset: ["bảng dữ liệu", "datasets"],
  report: ["báo cáo", "reports"],
  dashboard: ["bảng điều hành", "dashboards"],
  warehouse: ["mục phân tích", "analytics items"],
  snapshot: ["bản chụp dữ liệu", "data snapshots"],
  project: ["dự án", "projects"],
  thread: ["thảo luận", "discussions"],
  feed: ["nguồn dữ liệu", "data feeds"],
  aar: ["báo cáo sau sự cố", "after-action reports"],
};

export function paraCatalogSummaryLanguage(question: string): "vi" | "en" | null {
  const normalized = question.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "")
    .replace(/đ/g, "d").replace(/[^a-z0-9]+/g, " ").trim();
  const text = normalized.replace(/\bp a r a\b/g, "para");
  if (/^(?:hay )?(?:tom tat|tong quan)(?: ve)? (?:kho(?: tai lieu)? para|thu vien para|para)(?: giup (?:minh|toi))?$/.test(text)) return "vi";
  if (/^(?:please )?(?:summari[sz]e|summary of|overview of) (?:the )?para(?: (?:document )?(?:library|catalog|repository))?$/.test(text)) return "en";
  return null;
}

export function buildParaCatalogSummary(
  catalog: ParaCatalogSummary,
  product: string,
  language: "vi" | "en",
): AssistantAnswerValue {
  const isVi = language === "vi";
  const number = new Intl.NumberFormat(isVi ? "vi-VN" : "en-US");
  const breakdown = Object.entries(PARA_SUMMARY_LABELS)
    .filter(([kind]) => catalog.byKind[kind] > 0)
    .map(([kind, label]) => {
      const count = catalog.byKind[kind];
      const name = isVi ? label[0] : count === 1 ? label[1].replace(/s$/, "") : label[1];
      return `${number.format(count)} ${name}`;
    });
  const count = number.format(catalog.total);
  const overview = catalog.total
    ? isVi
      ? `Bạn có thể truy cập ${count} mục trong kho PARA.`
      : `You can access ${count} ${catalog.total === 1 ? "item" : "items"} in the PARA library.`
    : isVi ? "Kho PARA hiện chưa có mục nào bạn có thể truy cập." : "There are no items you can access in the PARA library.";
  const text = breakdown.length ? `${overview}\n\n${breakdown.join(", ")}.` : overview;
  const citations = catalog.items.map((item) => ({
    title: item.title,
    href: paraWorkspaceHref(product, item.paraNodeId, `${item.kind}:${item.id}`),
  }));
  return { text, citations: citations.length ? citations : [{ title: isVi ? "Mở kho PARA" : "Open PARA library", href: paraWorkspaceHref(product) }] };
}

export const ASSISTANT_UNCONFIGURED = "ASSISTANT_UNCONFIGURED";

export function assistantUnconfiguredError(page: string): Error {
  const error = new Error(`AI chưa cấu hình cho trang này (${page})`);
  (error as { code?: string }).code = ASSISTANT_UNCONFIGURED;
  return error;
}

export function isAssistantUnconfigured(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error as { code?: string }).code === ASSISTANT_UNCONFIGURED
  );
}

/** Assistant form: type=form + resource starting with commonAssistant (or workflowRef name containing assistant) + authorized. */
export function findAssistantForm(
  widgets: RuntimeWidget[],
): RuntimeWidget | null {
  return (
    widgets.find(
      (widget) =>
        widget.type === "form" &&
        widget.canSubmit === true &&
        ((widget.resource || "").startsWith("commonAssistant") ||
          (widget.workflowRef?.name || "")
            .toLowerCase()
            .includes("assistant")),
    ) ?? null
  );
}

/** Executable action bound to a form: prefer the form's own onSubmit, else a matching target action. */
export function findAssistantExecuteAction(
  widgets: RuntimeWidget[],
  form: RuntimeWidget,
): RuntimeWidget | null {
  const wired =
    (form.onSubmit &&
      widgets.find(
        (widget) => widget.type === "action" && widget.id === form.onSubmit,
      )) ||
    null;
  if (wired) return wired;
  const targets = widgets.filter(
    (widget) =>
      widget.type === "action" && widget.operation?.target === form.id,
  );
  return (
    targets.find((widget) => widget.operation?.kind === "execute") ??
    targets.find(
      (widget) =>
        widget.operation?.kind &&
        ["create", "update", "execute", "batch"].includes(
          widget.operation.kind,
        ),
    ) ??
    targets[0] ??
    null
  );
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/**
 * Filter assistant context fields against what both the form and its bound
 * action actually declare, so strict Studio/Tier-2 validators never reject
 * undeclared metadata like `page`, `record`, or `resource`.
 */
export function buildDeclaredAssistantValues(
  form: RuntimeWidget,
  action: RuntimeWidget | null,
  input: AssistantQueryInput,
): Record<string, unknown> {
  const candidates: Record<string, unknown> = {
    question: input.question,
    page: input.page,
    ...(input.record ? { record: input.record } : {}),
    ...(input.resource ? { resource: input.resource } : {}),
    ...(input.role ? { role: input.role } : {}),
  };
  const formFields = form.fields?.length ? new Set(form.fields.map((f) => f.name)) : null;
  const op = action?.operation;
  const actionFields =
    op && op.kind !== "function"
      ? new Set((op.mappings || []).map((m) => m.field))
      : null;

  const filtered: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(candidates)) {
    if (value === undefined || value === "") continue;
    if (formFields && !formFields.has(key)) continue;
    if (actionFields && !actionFields.has(key)) continue;
    filtered[key] = value;
  }
  return filtered;
}
/** Normalize the member form execute receipt into answer text, citations, prefill and suggestions. */
export function parseAssistantReceipt(receipt: unknown): AssistantAnswerValue {
  const node = asRecord(receipt);
  const result =
    asRecord(node?.result) ??
    asRecord(asRecord(node?.execution)?.output) ??
    node;
  if (typeof receipt === "string") return { text: receipt };
  if (typeof result === "string") return { text: result };
  const text = String(
    result?.answer ?? result?.text ?? result?.message ?? result?.output ?? "",
  );
  const rawCitations = Array.isArray(result?.citations)
    ? (result?.citations as unknown[])
    : [];
  const citations: AssistantCitation[] = rawCitations
    .map((item): AssistantCitation | null => {
      const row = asRecord(item);
      if (!row) return null;
      const citeToken = typeof row.citation === "string" ? row.citation : "";
      const citeMatch = citeToken.match(/^([^:]+):([^#]+)#(\d+)$/);
      const dataset =
        typeof row.dataset === "string"
          ? row.dataset
          : typeof row.resource === "string"
            ? row.resource
            : citeMatch
              ? citeMatch[1]
              : undefined;
      const id =
        typeof row.id === "string"
          ? row.id
          : citeMatch
            ? citeMatch[2]
            : typeof row.sourceId === "string"
              ? row.sourceId
              : undefined;
      const title =
        typeof row.title === "string"
          ? row.title
          : citeToken || undefined;
      return dataset || id || title
        ? { dataset, resource: dataset, id, title }
        : null;
    })
    .filter((item): item is AssistantCitation => item !== null)
    .slice(0, 12);
  const rawPrefill = asRecord(result?.prefill) ?? asRecord(result?.action);
  const prefillValues = asRecord(rawPrefill?.values);
  const prefill: AssistantPrefill | null =
    rawPrefill && prefillValues
      ? {
          formId:
            typeof rawPrefill.formId === "string"
              ? rawPrefill.formId
              : typeof rawPrefill.form === "string"
                ? rawPrefill.form
                : undefined,
          form:
            typeof rawPrefill.form === "string" ? rawPrefill.form : undefined,
          values: prefillValues,
          label:
            typeof rawPrefill.label === "string" ? rawPrefill.label : undefined,
        }
      : null;
  const rawSuggestions = Array.isArray(result?.suggestions)
    ? result?.suggestions
    : Array.isArray(result?.quickReplies)
      ? result?.quickReplies
      : [];
  const suggestions = (rawSuggestions as unknown[])
    .filter((item): item is string => typeof item === "string" && !!item.trim())
    .slice(0, 4);
  return { text, citations, prefill, suggestions };
}

/**
 * Honest client-side extractive summary for maintenance records.
 * No backend, no AI, no mocks: every line quotes a field already present
 * on the host page (or fetched through the installed widget record
 * endpoint). Absent fields render as "—", never fabricated.
 */

/** Maintenance-record context: resource is "maintenance*" with a record id. */
export function isMaintenanceRecordContext(
  resource: unknown,
  record: unknown,
): boolean {
  return (
    typeof resource === "string" &&
    (resource === "maintenance" || resource.startsWith("maintenance")) &&
    typeof record === "string" &&
    record.length > 0
  );
}

const MAINTENANCE_ROW_WIDGET_TYPES = new Set([
  "table",
  "list",
  "map",
  "kanban",
  "timeline",
]);

/** Installed widget that can serve one maintenance record (mirrors the host page's deep-link choice). */
export function findMaintenanceSourceWidget(
  widgets: RuntimeWidget[],
  resource: string,
  widgetId?: string,
): RuntimeWidget | null {
  const candidates = widgets.filter(
    (widget) =>
      widget.resource === resource &&
      MAINTENANCE_ROW_WIDGET_TYPES.has(widget.type),
  );
  if (candidates.length === 0) return null;
  if (widgetId) {
    const preferred = candidates.find((widget) => widget.id === widgetId);
    if (preferred) return preferred;
  }
  return candidates[0];
}

/** Extractive truncation: quote at most `max` chars, never rewrite content. */
export function truncateExtractiveText(value: unknown, max = 300): string {
  if (value === null || value === undefined) return "";
  const text =
    typeof value === "object" ? JSON.stringify(value) : String(value);
  const trimmed = text.trim();
  if (trimmed.length <= max) return trimmed;
  return trimmed.slice(0, max).trimEnd();
}

/** Status code -> static display label. Unknown codes pass through raw; empty renders as "—". */
export function maintenanceStatusLabel(
  status: unknown,
  lang: "vi" | "en",
): string {
  const raw = String(status ?? "").trim();
  if (!raw) return "—";
  const table: Record<string, { vi: string; en: string }> = {
    scheduled: { vi: "Kế hoạch", en: "Scheduled" },
    assigned: { vi: "Đã giao việc", en: "Assigned" },
    in_progress: { vi: "Đang thực hiện", en: "In progress" },
    completed: { vi: "Hoàn thành", en: "Completed" },
    cancelled: { vi: "Đã hủy", en: "Cancelled" },
  };
  const hit: { vi: string; en: string } | undefined =
    table[raw.toLowerCase()];
  if (!hit) return raw;
  return lang === "vi" ? `${hit.vi} (${raw})` : `${hit.en} (${raw})`;
}

function extractiveCell(value: unknown): string {
  if (value === undefined || value === null) return "—";
  const text =
    typeof value === "object" ? JSON.stringify(value) : String(value);
  const trimmed = text.trim();
  return trimmed ? trimmed : "—";
}

export interface MaintenanceExtractiveSummary {
  title: string;
  text: string;
}

/** Build the extractive summary text from an already-loaded record row. Missing fields stay "—". */
export function buildMaintenanceExtractiveSummary(
  row: Record<string, unknown>,
  options: {
    lang: "vi" | "en";
    resource: string;
    recordId: string;
    extractiveNote: string;
  },
): MaintenanceExtractiveSummary {
  const { lang, resource, recordId, extractiveNote } = options;
  const pick = (...keys: string[]): unknown => {
    for (const key of keys) {
      const value = row[key];
      if (
        value !== undefined &&
        value !== null &&
        String(value).trim() !== ""
      )
        return value;
    }
    return undefined;
  };
  const label = (vi: string, en: string): string =>
    lang === "vi" ? vi : en;
  const titleRaw = pick("title", "name", "subject");
  const title =
    titleRaw === undefined ? recordId : extractiveCell(titleRaw);
  const lines = [
    `[${resource}#${recordId}]`,
    `${label("Tiêu đề", "Title")}: ${title}`,
    `${label("Trạng thái", "Status")}: ${maintenanceStatusLabel(pick("status"), lang)}`,
    `${label("Ưu tiên", "Priority")}: ${extractiveCell(pick("priority"))}`,
    `${label("Tài sản", "Asset")}: ${extractiveCell(pick("asset", "asset_id", "assetId", "equipment"))}`,
    `${label("Phụ trách", "Assignee")}: ${extractiveCell(pick("assigned_to", "technician", "assignee"))}`,
    `${label("Ngày lên lịch", "Scheduled date")}: ${extractiveCell(pick("scheduled_date", "scheduledDate", "scheduled_at"))}`,
    `${label("Thực hiện", "Work performed")}: ${truncateExtractiveText(pick("work_performed", "workPerformed")) || "—"}`,
    `${label("Ghi chú", "Notes")}: ${truncateExtractiveText(pick("notes", "note")) || "—"}`,
    extractiveNote,
  ];
  return { title, text: lines.join("\n") };
}

export interface LivePageWidgetSnapshot {
  widgetId: string;
  title: string;
  type: string;
  resource?: string;
  total: number;
  rows: Array<Record<string, unknown>>;
}

export interface LivePageContextInput {
  lang: "vi" | "en";
  pageSlug: string;
  pageTitle?: string;
  role?: string;
  recordId?: string;
  resource?: string;
  selectedRow?: Record<string, unknown> | null;
  activeSosEvent?: { id?: string; label?: string } | null;
  widgets: RuntimeWidget[];
  widgetSnapshots: LivePageWidgetSnapshot[];
}

function summarizeStatusCounts(rows: Array<Record<string, unknown>>): string {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const raw = row.status ?? row.approval_status ?? row.severity;
    if (raw === undefined || raw === null || String(raw).trim() === "") continue;
    const key = String(raw).trim();
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  if (!counts.size) return "";
  return [...counts.entries()]
    .slice(0, 5)
    .map(([k, v]) => `${k}: ${v}`)
    .join(", ");
}

/**
 * Answer page-context quick questions strictly from data already loaded on
 * the current page (no fabricated metrics). Returns null for RAG/domain queries.
 */
export function buildLivePageContextAnswer(
  question: string,
  ctx: LivePageContextInput,
): AssistantAnswerValue | null {
  const q = question.trim().toLowerCase();
  const isVi = ctx.lang === "vi";
  const pageName = ctx.pageTitle ? `${ctx.pageTitle} (${ctx.pageSlug})` : ctx.pageSlug;

  const isSummarize =
    /(?:^|\b)(summar(?:ize|y)\s+(?:of\s+)?this\s+page|summarize\s+page|page\s+summary|tóm\s+tắt\s+trang(?:\s+này)?|tổng\s+quan\s+trang|trang\s+này\s+có\s+gì)(?:\b|$)/i.test(
      q,
    );
  const isRecordAbout =
    /(?:^|\b)(what is this record about|summarize this record|bản ghi này nói về gì|chi tiết bản ghi)(?:\b|$)/i.test(
      q,
    );
  const isNextStep =
    /(?:^|\b)(what should i do next|next step|việc cần làm tiếp theo|bước tiếp theo|làm gì tiếp)(?:\b|$)/i.test(
      q,
    );

  if (!isSummarize && !isRecordAbout && !isNextStep) return null;

  const citations: AssistantCitation[] = [];
  const seenCites = new Set<string>();
  const addCite = (resource: string | undefined, row: Record<string, unknown>) => {
    const id = String(row.id ?? row._id ?? "").trim();
    if (!resource || !id) return;
    const key = `${resource}:${id}`;
    if (seenCites.has(key) || citations.length >= 4) return;
    seenCites.add(key);
    const title = String(row.title ?? row.name ?? row.event_code ?? id).trim();
    citations.push({ dataset: resource, resource, id, title });
  };

  if (isRecordAbout) {
    if (!ctx.selectedRow) {
      return {
        text: isVi
          ? `Hiện chưa có bản ghi nào đang mở trên trang ${pageName}. Hãy nhấp chọn một dòng trong bảng dữ liệu rồi hỏi lại.`
          : `No record is currently open on ${pageName}. Click a row in the table first, then ask again.`,
        suggestions: isVi
          ? ["Tóm tắt trang này", "Việc cần làm tiếp theo là gì?"]
          : ["Summarize this page", "What should I do next?"],
      };
    }
    const row = ctx.selectedRow;
    const res = ctx.resource || "record";
    const rid = ctx.recordId || String(row.id ?? row._id ?? "—");
    addCite(ctx.resource, row);
    const lines = [
      `[${res}#${rid}]`,
      `${isVi ? "Tiêu đề" : "Title"}: ${extractiveCell(row.title ?? row.name ?? row.subject)}`,
      `${isVi ? "Trạng thái" : "Status"}: ${extractiveCell(row.status ?? row.approval_status)}`,
      `${isVi ? "Mức độ / Ưu tiên" : "Severity / Priority"}: ${extractiveCell(row.severity ?? row.priority)}`,
      `${isVi ? "Tóm tắt / Mô tả" : "Summary"}: ${truncateExtractiveText(row.summary ?? row.description ?? row.notes, 240) || "—"}`,
      `${isVi ? "Phụ trách / Đơn vị" : "Owner / Assignee"}: ${extractiveCell(row.assigned_to ?? row.assignee ?? row.owner ?? row.requester)}`,
      `${isVi ? "Cập nhật" : "Updated"}: ${extractiveCell(row.updated_at ?? row.updatedAt ?? row.created_at ?? row.createdAt)}`,
      isVi ? "(Tổng hợp trực tiếp từ bản ghi đang mở trên trang.)" : "(Extracted directly from the open record on this page.)",
    ];
    return { text: lines.join("\n"), citations };
  }

  const actionableForms = ctx.widgets.filter(
    (w) =>
      w.type === "form" &&
      w.canSubmit === true &&
      !(w.resource || "").startsWith("commonAssistant"),
  );

  if (isNextStep) {
    const pendingHighlights: string[] = [];
    for (const snap of ctx.widgetSnapshots) {
      if (!snap.rows.length) continue;
      const pendingRows = snap.rows.filter((r) =>
        /^(draft|pending|submitted|open|reported|triaged|todo|doing|in_progress|active|awaiting_review)$/i.test(
          String(r.status ?? r.approval_status ?? ""),
        ),
      );
      if (pendingRows.length > 0) {
        addCite(snap.resource, pendingRows[0]);
        pendingHighlights.push(
          isVi
            ? `• ${snap.title}: ${pendingRows.length}/${snap.rows.length} bản ghi đang mở/chờ xử lý.`
            : `• ${snap.title}: ${pendingRows.length}/${snap.rows.length} loaded record(s) require attention.`,
        );
      }
    }
    const formList = actionableForms.slice(0, 6).map((f) => f.title).join(", ");
    const lines = [
      isVi ? `Đề xuất thao tác tiếp theo trên ${pageName}:` : `Suggested next steps on ${pageName}:`,
      ...(ctx.activeSosEvent?.label
        ? [
            isVi
              ? `• Chiến dịch đang ghim: ${ctx.activeSosEvent.label}`
              : `• Pinned SOS event: ${ctx.activeSosEvent.label}`,
          ]
        : []),
      ...(pendingHighlights.length
        ? pendingHighlights
        : [
            isVi
              ? "• Chưa thấy bản ghi chờ duyệt trong các bảng đã tải."
              : "• No pending items found in the currently loaded tables.",
          ]),
      formList
        ? isVi
          ? `• Thao tác khả dụng cho vai trò ${ctx.role || "hiện tại"}: ${formList}.`
          : `• Available forms for ${ctx.role || "your role"}: ${formList}.`
        : isVi
          ? "• Bạn đang ở chế độ chỉ xem trên trang này."
          : "• Your role currently has read-only access on this page.",
    ];
    return {
      text: lines.join("\n"),
      citations,
      suggestions: isVi
        ? ["Tóm tắt trang này", "Bản tin dự báo thủy văn & KTTV mới nhất?"]
        : ["Summarize this page", "Latest KTTV hazard warnings?"],
    };
  }

  // Summarize this page
  const deduped = new Map<string, LivePageWidgetSnapshot>();
  for (const snap of ctx.widgetSnapshots) {
    const existing = deduped.get(snap.widgetId);
    if (!existing || snap.rows.length > existing.rows.length) {
      deduped.set(snap.widgetId, snap);
    }
  }
  const snapshots = [...deduped.values()];
  const lines: string[] = [
    isVi
      ? `Tóm tắt trang ${pageName}${ctx.role ? ` (vai trò: ${ctx.role})` : ""}:`
      : `Page summary for ${pageName}${ctx.role ? ` (role: ${ctx.role})` : ""}:`,
  ];
  if (ctx.activeSosEvent?.label) {
    lines.push(
      isVi
        ? `• Sự kiện khẩn cấp đang ghim: ${ctx.activeSosEvent.label}`
        : `• Pinned emergency event: ${ctx.activeSosEvent.label}`,
    );
  }
  if (snapshots.length === 0) {
    lines.push(
      isVi
        ? "• Chưa có bảng dữ liệu nào hoàn tất tải trên trang."
        : "• No loaded data widgets on this page yet.",
    );
  } else {
    for (const snap of snapshots.slice(0, 6)) {
      const dist = summarizeStatusCounts(snap.rows);
      lines.push(
        `• ${snap.title} (${snap.type}): ${snap.total} ${isVi ? "bản ghi" : "total"}${
          dist ? ` · ${dist}` : ""
        }`,
      );
      if (snap.rows[0]) addCite(snap.resource, snap.rows[0]);
    }
  }
  if (actionableForms.length) {
    lines.push(
      isVi
        ? `• Biểu mẫu thao tác (${actionableForms.length}): ${actionableForms
            .slice(0, 5)
            .map((f) => f.title)
            .join(", ")}`
        : `• Available actions (${actionableForms.length}): ${actionableForms
            .slice(0, 5)
            .map((f) => f.title)
            .join(", ")}`,
    );
  }
  return {
    text: lines.join("\n"),
    citations,
    suggestions: isVi
      ? ["Việc cần làm tiếp theo là gì?", "Bản tin dự báo thủy văn & KTTV mới nhất?"]
      : ["What should I do next?", "Latest KTTV hazard warnings?"],
  };
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  question?: string;
  citations?: AssistantCitation[];
  prefill?: AssistantPrefill | null;
  suggestions?: string[];
  pending?: boolean;
  stopped?: boolean;
  unconfigured?: boolean;
  error?: string;
}

const CITATION_RE = /(\[[A-Za-z][A-Za-z0-9_-]*#[A-Za-z0-9_@.:+-]+\])/g;

function splitCitationToken(token: string): {
  dataset: string;
  id: string;
} | null {
  const match = /^\[([A-Za-z][A-Za-z0-9_-]*)#([A-Za-z0-9_@.:+-]+)\]$/.exec(
    token,
  );
  return match ? { dataset: match[1], id: match[2] } : null;
}

export function AiAssistantDock({
  product,
  pageSlug,
  pageTitle,
  widgets,
  installedId,
  role,
  answer,
}: AiAssistantDockProps) {
  const { lang, m } = useI18n();
  const allowedPages = useContext(WorkspaceNavigation);
  const pageActions = useContext(WorkspaceActions);
  const selection = useContext(RecordSelection);
  const queryClient = useQueryClient();
  const search = useSearch({ from: "/workspace" });
  const record = typeof search.record === "string" ? search.record : "";
  const resource = typeof search.resource === "string" ? search.resource : "";
  const widgetParam =
    typeof (search as Record<string, unknown>).widget === "string"
      ? String((search as Record<string, unknown>).widget)
      : "";
  const threadKey = `${pageSlug}::${resource}::${record}`;

  const [mode, setMode] = useState<"fab" | "peek" | "open">("fab");
  const [threads, setThreads] = useState<Record<string, ChatMessage[]>>({});
  const [draft, setDraft] = useState("");
  const [unread, setUnread] = useState(0);
  const [prefillState, setPrefillState] = useState<
    Record<string, { status: string; ok: boolean }>
  >({});
  const idRef = useRef(0);
  const requestRef = useRef(0);
  const fabRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const copy = m.workspace.assistant;
  const t = useMemo(
    () =>
      lang === "vi"
        ? {
            stop: "Dừng",
            retry: "Thử lại",
            expand: "Mở rộng",
            dismiss: "Ẩn gợi ý",
            typing: "Trợ lý đang trả lời…",
            stopped: "Đã dừng theo yêu cầu.",
            prefill: "Điền vào form",
            copyValues: "Sao chép giá trị",
            prefilled: "Đã điền vào form đích (chưa gửi).",
            prefillCopied:
              "Đã sao chép giá trị — mở form đích để dán (chưa gửi gì cả).",
            prefillUnavailable:
              "Mở form đích trong trang trước, rồi bấm lại (không tự gửi).",
            configuredHint: "Hỏi quản trị viên để bật trợ lý cho trang này.",
            quickTitle: "Gợi ý nhanh",
            quick: [
              "Tóm tắt trang này",
              "Bản ghi này nói về gì?",
              "Việc cần làm tiếp theo là gì?",
              "Bản tin dự báo thủy văn & KTTV mới nhất?",
            ],
            contextRecord: "bản ghi",
            contextRole: "vai trò",
            contextPage: "trang",
          }
        : {
            stop: "Stop",
            retry: "Retry",
            expand: "Expand",
            dismiss: "Dismiss suggestion",
            typing: "Assistant is answering…",
            stopped: "Stopped on request.",
            prefill: "Prefill form",
            copyValues: "Copy values",
            prefilled: "Target form prefilled (nothing submitted).",
            prefillCopied:
              "Values copied — open the target form to paste (nothing submitted).",
            prefillUnavailable:
              "Open the target form on this page first, then retry (never auto-submits).",
            configuredHint: "Ask an administrator to enable the assistant for this page.",
            quickTitle: "Quick replies",
            quick: [
              "Summarize this page",
              "What is this record about?",
              "What should I do next?",
              "Latest KTTV hazard warnings?",
            ],
            contextRecord: "record",
            contextRole: "role",
            contextPage: "page",
          },
    [lang],
  );

  const pageAllowed = !allowedPages || allowedPages.includes(pageSlug);
  // Agent is configured when the page is allowed: prefer the page-declared
  // assistant form (explicit per-page config), otherwise fall back to direct
  // RAG so the button works everywhere instead of showing "not configured".
  const configured = pageAllowed && (!!answer || !!pageActions || !!installedId);

  const defaultAnswer = useCallback(
    async (input: AssistantQueryInput): Promise<AssistantAnswerValue> => {
      const paraLanguage = paraCatalogSummaryLanguage(input.question);
      if (paraLanguage) {
        const catalog = await api.get<ParaCatalogSummary>("/v1/capabilities/para/tree?limit=5");
        return buildParaCatalogSummary(catalog, product, paraLanguage);
      }

      // Check loaded page widgets / selected record first for page-context intents
      // ("Summarize this page", "What is this record about?", "What should I do next?").
      const snapshots: LivePageWidgetSnapshot[] = [];
      try {
        const cachedWidgets = queryClient.getQueriesData<WidgetData>({
          queryKey: ["workspace-widget"],
        });
        for (const [qKey, data] of cachedWidgets) {
          if (!Array.isArray(qKey) || !data) continue;
          if (installedId && qKey[2] !== installedId) continue;
          const widgetId = String(qKey[3] ?? "");
          const meta = widgets.find((w) => w.id === widgetId);
          if (!meta || !["metric", "table", "list", "map", "kanban", "timeline", "chart"].includes(meta.type)) continue;
          if (!Array.isArray(data.rows)) continue;
          snapshots.push({
            widgetId,
            title: meta.title || widgetId,
            type: meta.type,
            resource: meta.resource,
            total: Number.isFinite(data.total) ? data.total : data.rows.length,
            rows: data.rows,
          });
        }
      } catch {
        // Best-effort cache read
      }
      let activeSosEvent: { id?: string; label?: string } | null = null;
      if (product === "sos" && typeof window !== "undefined") {
        try {
          const rawSos = window.sessionStorage.getItem("synapsedx.activeSosEvent");
          if (rawSos) activeSosEvent = JSON.parse(rawSos) as { id?: string; label?: string };
        } catch {
          /* ignore */
        }
      }
      let openRow: Record<string, unknown> | null = selection?.selected?.row ?? null;
      if (!openRow && input.record) {
        try {
          for (const [rKey, data] of queryClient.getQueriesData<unknown>({ queryKey: ["workspace-record"] })) {
            if (Array.isArray(rKey) && rKey[rKey.length - 1] === input.record) {
              const row = asRecord(asRecord(data)?.data);
              if (row) {
                openRow = row;
                break;
              }
            }
          }
        } catch {
          /* ignore */
        }
      }
      const pageCtx = {
        lang,
        pageSlug: input.page,
        pageTitle,
        role: input.role,
        recordId: input.record,
        resource: input.resource || selection?.selected?.resource,
        selectedRow: openRow,
        activeSosEvent,
        widgets,
        widgetSnapshots: snapshots,
      };
      const contextAnswer = buildLivePageContextAnswer(input.question, pageCtx);
      if (contextAnswer) return contextAnswer;

      const form = findAssistantForm(widgets);
      const action = form ? findAssistantExecuteAction(widgets, form) : null;
      // Preferred path: page-declared custom assistant form (non-commonAssistant).
      // Pages backed by commonAssistant forward to POST /v1/capabilities/rag/query,
      // which cannot accept undeclared pageContext through validateCommonValues,
      // so let them fall through directly to the direct RAG + pageContext LLM call.
      if (form && action && pageAllowed && (form.resource || "") !== "commonAssistant") {
        const values = buildDeclaredAssistantValues(form, action, input);
        let receipt: unknown;
        if (pageActions) {
          receipt = await pageActions.run(
            action.id,
            { values },
            { silent: true },
          );
        } else if (installedId) {
          receipt = await executeFormWidget(
            installedId,
            form.id,
            values,
            action.id,
          );
        } else {
          throw assistantUnconfiguredError(input.page);
        }
        return parseAssistantReceipt(receipt);
      }
      // The workspace assistant can select read tools and receives the live page context.
      try {
        const pageContext =
          buildLivePageContextAnswer("Summarize this page", pageCtx)?.text?.slice(0, 1500) ?? "";
        const res = await api.post<unknown>("/v1/capabilities/rag/query", {
          question: input.question,
          topK: 4,
          allowChat: true,
          assistantTools: true,
          language: lang,
          ...(pageContext ? { pageContext } : {}),
        });
        const node = (typeof res === "object" && res !== null ? res as Record<string, unknown> : null);
        const answer = String(node?.["answer"] ?? "");
        const rawCites = Array.isArray(node?.["citations"]) ? (node?.["citations"] as unknown[]) : [];
        const citations = rawCites
          .map((c) => {
            const o = (typeof c === "object" && c !== null ? c as Record<string, unknown> : null);
            if (typeof o?.paraKind === "string" && typeof o.folderId === "string" && typeof o.sourceId === "string") {
              return {
                id: o.sourceId,
                title: String(o.title ?? ""),
                href: paraWorkspaceHref(product, o.folderId, `${o.paraKind}:${o.sourceId}`),
              };
            }
            const cite = String(o?.["citation"] ?? "");
            const m = cite.match(/^([^:]+):([^#]+)#(\d+)$/);
            return {
              dataset: m ? m[1] : undefined,
              resource: m ? m[1] : undefined,
              id: m ? m[2] : String(o?.["sourceId"] ?? ""),
              title: String(o?.["title"] ?? cite),
            };
          })
          .filter((c) => c.id || c.title)
          .slice(0, 8);
        if (!answer) throw assistantUnconfiguredError(input.page);
        const uncitedChat = node?.generator === "llm" && !citations.length;
        const label = lang === "vi" ? "Phản hồi AI không có nguồn trích dẫn" : "AI response without cited sources";
        return { text: uncitedChat ? `${label}\n\n${answer}` : answer, citations };
      } catch (e) {
        if (e instanceof Error && (e as { code?: string }).code === ASSISTANT_UNCONFIGURED) throw e;
        // If RAG is unreachable, surface honest error (not fake unconfigured).
        throw e instanceof Error ? e : new Error(String(e));
      }
    },
    [widgets, pageActions, installedId, pageAllowed, queryClient, selection, product, lang, pageTitle],
  );
  const answerFn = answer ?? defaultAnswer;

  const messages = threads[threadKey] ?? [];
  const busy = messages.some((message) => message.pending);

  const patchThread = useCallback(
    (key: string, patch: (items: ChatMessage[]) => ChatMessage[]) => {
      setThreads((current) => ({ ...current, [key]: patch(current[key] ?? []) }));
    },
    [],
  );

  const isMaintenanceContext = isMaintenanceRecordContext(resource, record);
  const maintenanceSource = useMemo(
    () =>
      isMaintenanceContext
        ? findMaintenanceSourceWidget(
            widgets,
            resource,
            widgetParam || undefined,
          )
        : null,
    [isMaintenanceContext, widgets, resource, widgetParam],
  );

  /**
   * Resolve the open maintenance record without fabricating fields:
   * host selection first, then the page's loaded record cache, then the
   * installed widget record endpoint (only with a known source widget).
   * Returns null when the user must open the record first.
   * (WorkspaceActions exposes no input getter, so there is nothing to
   * read from the input capture without changing its API.)
   */
  const resolveMaintenanceRow = useCallback(async (): Promise<Record<
    string,
    unknown
  > | null> => {
    const selected = selection?.selected;
    if (
      selected &&
      (selected.resource === resource ||
        selected.resource.startsWith("maintenance")) &&
      String(selected.row?.id ?? "") === record &&
      Object.keys(selected.row).length > 1
    ) {
      return selected.row;
    }
    try {
      const entries =
        queryClient.getQueriesData<unknown>({
          queryKey: ["workspace-record"],
        });
      for (const [key, data] of entries) {
        if (!Array.isArray(key) || key[key.length - 1] !== record) continue;
        const row = asRecord(asRecord(data)?.data);
        if (
          row &&
          Object.keys(row).length > 1 &&
          String(row.id ?? "") === record
        ) {
          return row;
        }
      }
    } catch {
      /* cache read is best-effort; fall through to the endpoint */
    }
    if (!installedId || !maintenanceSource) return null;
    const payload = await api.get<unknown>(
      `/v1/capabilities/workspaces/installed/${encodeURIComponent(installedId)}/widgets/${encodeURIComponent(maintenanceSource.id)}/records/${encodeURIComponent(record)}?action=${encodeURIComponent(maintenanceSource.onRowClick || "")}`,
    );
    const node = asRecord(payload);
    const row =
      asRecord(node?.data) ??
      asRecord(node?.record) ??
      (node && Object.keys(node).length > 0 ? node : null);
    if (!row || Object.keys(row).length === 0) return null;
    return { ...row, id: row.id ?? record };
  }, [
    selection,
    queryClient,
    resource,
    record,
    installedId,
    maintenanceSource,
  ]);

  /** Local extractive summary: posts the chip label, then a completed message. No backend, no fake delay. */
  const runExtractiveSummary = useCallback(() => {
    if (busy) return;
    const question = copy.summarize;
    const requestId = ++requestRef.current;
    const userId = `u${++idRef.current}`;
    const pendingId = `a${++idRef.current}`;
    patchThread(threadKey, (items) => [
      ...items,
      { id: userId, role: "user", text: question },
      {
        id: pendingId,
        role: "assistant",
        text: "",
        question,
        pending: true,
      },
    ]);
    void (async () => {
      try {
        const row = await resolveMaintenanceRow();
        if (requestRef.current !== requestId) return;
        if (!row) {
          patchThread(threadKey, (items) =>
            items.map((message) =>
              message.id === pendingId
                ? { ...message, pending: false, text: copy.openRecordFirst }
                : message,
            ),
          );
          return;
        }
        const summary = buildMaintenanceExtractiveSummary(row, {
          lang,
          resource,
          recordId: record,
          extractiveNote: copy.extractiveNote,
        });
        patchThread(threadKey, (items) =>
          items.map((message) =>
            message.id === pendingId
              ? {
                  ...message,
                  pending: false,
                  text: summary.text,
                  citations: [
                    {
                      dataset: resource,
                      resource,
                      id: record,
                      title: summary.title,
                    },
                  ],
                }
              : message,
          ),
        );
      } catch (error) {
        if (requestRef.current !== requestId) return;
        const message =
          error instanceof Error ? error.message : String(error);
        patchThread(threadKey, (items) =>
          items.map((item) =>
            item.id === pendingId
              ? { ...item, pending: false, error: message }
              : item,
          ),
        );
      }
    })();
  }, [
    busy,
    copy.summarize,
    copy.openRecordFirst,
    copy.extractiveNote,
    lang,
    patchThread,
    threadKey,
    resource,
    record,
    resolveMaintenanceRow,
  ]);

  const lastAssistant = [...messages]
    .reverse()
    .find((message) => message.role === "assistant" && !message.pending);

  const runQuestion = useCallback(
    async (question: string, key: string) => {
      const trimmed = question.trim();
      if (!trimmed) return;
      const requestId = ++requestRef.current;
      const userId = `u${++idRef.current}`;
      const pendingId = `a${++idRef.current}`;
      patchThread(key, (items) => [
        ...items,
        { id: userId, role: "user", text: trimmed },
        {
          id: pendingId,
          role: "assistant",
          text: "",
          question: trimmed,
          pending: true,
        },
      ]);
      try {
        const raw = await answerFn({
          question: trimmed,
          page: pageSlug,
          ...(record ? { record } : {}),
          ...(resource ? { resource } : {}),
          ...(role ? { role } : {}),
        });
        if (requestRef.current !== requestId) return;
        const parsed: AssistantAnswerValue =
          typeof raw === "string" ? { text: raw } : raw;
        patchThread(key, (items) =>
          items.map((message) =>
            message.id === pendingId
              ? {
                  ...message,
                  pending: false,
                  text: parsed.text || "(empty answer)",
                  citations: parsed.citations,
                  prefill: parsed.prefill,
                  suggestions: parsed.suggestions,
                }
              : message,
          ),
        );
        setMode((current) => {
          // Unread increments only for backend suggestions (assistant answers),
          // never for the user's own message which is already visible.
          if (current === "open") {
            setUnread(0);
            return current;
          }
          setUnread((count) => count + 1);
          return "peek";
        });
      } catch (error) {
        if (requestRef.current !== requestId) return;
        const message = error instanceof Error ? error.message : String(error);
        patchThread(key, (items) =>
          items.map((item) =>
            item.id === pendingId
              ? {
                  ...item,
                  pending: false,
                  error: message,
                  unconfigured: isAssistantUnconfigured(error),
                }
              : item,
          ),
        );
        setMode((current) => (current === "open" ? current : "peek"));
      }
    },
    [answerFn, pageSlug, patchThread, record, resource, role],
  );

  const send = useCallback(() => {
    if (busy) return;
    const next = draft;
    setDraft("");
    void runQuestion(next, threadKey);
  }, [busy, draft, runQuestion, threadKey]);

  const stop = useCallback(() => {
    requestRef.current += 1;
    patchThread(threadKey, (items) =>
      items.map((message) =>
        message.pending
          ? { ...message, pending: false, stopped: true, error: undefined }
          : message,
      ),
    );
  }, [patchThread, threadKey]);

  const retry = useCallback(
    (messageId: string) => {
      if (busy) return;
      const failed = messages.find((message) => message.id === messageId);
      const question = failed?.question;
      if (!question) return;
      patchThread(threadKey, (items) =>
        items.filter((message) => message.id !== messageId),
      );
      void runQuestion(question, threadKey);
    },
    [busy, messages, patchThread, runQuestion, threadKey],
  );

  const collapse = useCallback(() => {
    setMode("fab");
    requestAnimationFrame(() => fabRef.current?.focus());
  }, []);

  const toggle = useCallback(() => {
    setMode((current) => {
      const next = current === "open" ? "fab" : "open";
      if (next === "open") setUnread(0);
      if (next === "fab")
        requestAnimationFrame(() => fabRef.current?.focus());
      return next;
    });
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || document.querySelector('[aria-modal="true"]')) return;
      const isToggle =
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === "j";
      if (isToggle) {
        const target = event.target as HTMLElement | null;
        const tag = target?.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA") return;
        event.preventDefault();
        toggle();
        return;
      }
      if (event.key === "Escape" && (panelRef.current?.contains(document.activeElement) || fabRef.current === document.activeElement)) {
        setMode((current) => {
          if (current === "open" || current === "peek") {
            requestAnimationFrame(() => fabRef.current?.focus());
            return "fab";
          }
          return current;
        });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggle]);

  useEffect(() => {
    if (mode !== "open") return;
    const input = inputRef.current;
    if (input && !input.disabled) input.focus();
    else panelRef.current?.focus();
  }, [mode]);

  const prefillForm = useCallback(
    async (message: ChatMessage) => {
      const formId = message.prefill?.formId ?? message.prefill?.form;
      const values = message.prefill?.values;
      if (!formId || !values) {
        setPrefillState((current) => ({
          ...current,
          [message.id]: { status: t.prefillUnavailable, ok: false },
        }));
        return;
      }
      // Never auto-submit: only a setValues action may run here.
      const setter = widgets.find(
        (widget) =>
          widget.type === "action" &&
          widget.operation?.kind === "setValues" &&
          widget.operation?.target === formId,
      );
      if (pageActions && setter) {
        try {
          await pageActions.run(setter.id, { values }, { silent: true });
          setPrefillState((current) => ({
            ...current,
            [message.id]: { status: t.prefilled, ok: true },
          }));
        } catch (error) {
          setPrefillState((current) => ({
            ...current,
            [message.id]: {
              status: error instanceof Error ? error.message : String(error),
              ok: false,
            },
          }));
        }
        return;
      }
      try {
        await navigator.clipboard.writeText(
          JSON.stringify({ form: formId, values }, null, 2),
        );
        setPrefillState((current) => ({
          ...current,
          [message.id]: { status: t.prefillCopied, ok: true },
        }));
      } catch {
        setPrefillState((current) => ({
          ...current,
          [message.id]: { status: t.prefillUnavailable, ok: false },
        }));
      }
    },
    [pageActions, t, widgets],
  );

  const copyShareText = useCallback(async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      /* clipboard unavailable: selection still works */
    }
  }, []);

  const renderRichText = useCallback(
    (text: string) => {
      const parts = text.split(CITATION_RE);
      return parts.map((part, index) => {
        const citation = splitCitationToken(part);
        if (!citation) return <span key={index}>{part}</span>;
        const href = buildWorkspaceRecordHref(product, pageSlug, {
          record: citation.id,
          resource: citation.dataset,
        });
        return href ? (
          <a
            key={index}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            title={`${citation.dataset} · ${citation.id}`}
            className="mx-0.5 inline-block rounded-md bg-teal-50 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-teal-700 hover:bg-teal-100 dark:bg-teal-950 dark:text-teal-300"
          >
            {part}
          </a>
        ) : (
          <span
            key={index}
            className="mx-0.5 inline-block rounded-md bg-dx-subtle px-1.5 py-0.5 font-mono text-[11px] text-dx-muted"
          >
            {part}
          </span>
        );
      });
    },
    [pageSlug, product],
  );

  const peekText = lastAssistant?.error
    ? lastAssistant.error
    : (lastAssistant?.text || "").replace(/\s+/g, " ").slice(0, 90);

  return (
    <div className="fixed bottom-4 right-4 z-[60] flex flex-col items-end gap-2">
      {mode === "peek" && peekText ? (
        <div className="flex w-[320px] max-w-[calc(100vw-2rem)] items-center gap-2 rounded-2xl border border-dx-line bg-dx-surface p-3 shadow-xl">
          <SparkleBadge />
          <p className="min-w-0 flex-1 truncate text-xs text-dx-fg">
            {peekText}
          </p>
          <button
            type="button"
            onClick={() => {
              setMode("open");
              setUnread(0);
            }}
            aria-label={t.expand}
            className="rounded-lg p-1.5 hover:bg-dx-subtle"
          >
            <ChevronUp size={15} />
          </button>
          <button
            type="button"
            onClick={() => setMode("fab")}
            aria-label={t.dismiss}
            className="rounded-lg p-1.5 hover:bg-dx-subtle"
          >
            <X size={15} />
          </button>
        </div>
      ) : null}

      {mode === "open" ? (
        <div
          ref={panelRef}
          role="dialog"
          tabIndex={-1}
          aria-label={copy.title}
          className="flex h-[min(520px,calc(100dvh-7rem))] w-[380px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border border-dx-line bg-dx-surface shadow-2xl max-sm:h-[min(70dvh,calc(100dvh-6rem))]"
        >
          <div className="flex items-center gap-2 border-b border-dx-line px-4 py-3">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-teal-600 text-white">
              <Bot size={16} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">{copy.title}</p>
              <p className="truncate text-[11px] text-dx-muted">
                {t.contextPage} {pageTitle || pageSlug}
                {record ? ` · ${t.contextRecord} ${record}` : ""}
                {role ? ` · ${t.contextRole}: ${role}` : ""}
              </p>
            </div>
            <button
              type="button"
              onClick={collapse}
              aria-label={copy.close}
              className="inline-flex size-8 items-center justify-center rounded-lg hover:bg-dx-subtle pointer-coarse:size-11"
            >
              <X size={16} />
            </button>
          </div>

          <div
            role="log"
            aria-live="polite"
            aria-label={copy.title}
            className="flex-1 space-y-3 overflow-y-auto px-4 py-3"
          >
            {!configured ? (
              <div className="rounded-xl border border-dashed border-dx-line bg-dx-subtle/50 p-4 text-center">
                <Bot size={20} className="mx-auto text-dx-muted" />
                <p className="mt-2 text-sm font-medium">
                  {copy.unconfigured}
                </p>
                <p className="mt-1 text-xs leading-5 text-dx-muted">
                  {t.configuredHint}
                </p>
              </div>
            ) : null}

            {messages.map((message) =>
              message.role === "user" ? (
                <div key={message.id} className="flex justify-end">
                  <p className="max-w-[85%] rounded-2xl rounded-br-md bg-teal-600 px-3 py-2 text-xs leading-5 text-white">
                    {message.text}
                  </p>
                </div>
              ) : (
                <div key={message.id} className="flex justify-start">
                  <div className="max-w-[90%] rounded-2xl rounded-bl-md border border-dx-line bg-dx-subtle/60 px-3 py-2">
                    {message.pending ? (
                      <p className="flex items-center gap-1.5 text-xs text-dx-muted">
                        <span className="flex gap-1" aria-hidden="true">
                          <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-teal-500" />
                          <span
                            className="h-1.5 w-1.5 animate-bounce rounded-full bg-teal-500 [animation-delay:150ms]"
                          />
                          <span
                            className="h-1.5 w-1.5 animate-bounce rounded-full bg-teal-500 [animation-delay:300ms]"
                          />
                        </span>
                        {t.typing}
                      </p>
                    ) : message.error && !message.stopped ? (
                      <div>
                        <p role="alert" className="text-xs leading-5 text-rose-600">
                          {message.unconfigured
                            ? copy.unconfigured
                            : message.error}
                        </p>
                        {message.question ? (
                          <button
                            type="button"
                            onClick={() => retry(message.id)}
                            disabled={busy}
                            className="mt-1.5 inline-flex items-center gap-1 rounded-lg border border-dx-line px-2 py-1 text-[11px] font-medium hover:bg-dx-surface disabled:opacity-50"
                          >
                            <RotateCcw size={12} />
                            {t.retry}
                          </button>
                        ) : null}
                      </div>
                    ) : message.stopped ? (
                      <div>
                        <p className="text-xs text-dx-muted">{t.stopped}</p>
                        {message.question ? (
                          <button
                            type="button"
                            onClick={() => retry(message.id)}
                            disabled={busy}
                            className="mt-1.5 inline-flex items-center gap-1 rounded-lg border border-dx-line px-2 py-1 text-[11px] font-medium hover:bg-dx-surface disabled:opacity-50"
                          >
                            <RotateCcw size={12} />
                            {t.retry}
                          </button>
                        ) : null}
                      </div>
                    ) : (
                      <div>
                        <div className="whitespace-pre-wrap text-xs leading-5">
                          {renderRichText(message.text)}
                        </div>
                        {message.citations && message.citations.length > 0 ? (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {message.citations.map((citation, index) => {
                              const label = citation.title
                                ? citation.title
                                : citation.dataset && citation.id
                                  ? `[${citation.dataset}#${citation.id}]`
                                  : citation.dataset || citation.id || "?";
                              const href =
                                citation.href ?? (citation.dataset && citation.id
                                  ? buildWorkspaceRecordHref(
                                      product,
                                      pageSlug,
                                      {
                                        record: citation.id,
                                        resource: citation.dataset,
                                      },
                                    )
                                  : null);
                              return href ? (
                                <a
                                  key={index}
                                  href={href}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="rounded-md bg-teal-50 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-teal-700 hover:bg-teal-100 dark:bg-teal-950 dark:text-teal-300"
                                >
                                  {label}
                                </a>
                              ) : (
                                <span
                                  key={index}
                                  className="rounded-md bg-dx-surface px-1.5 py-0.5 text-[11px] text-dx-muted"
                                >
                                  {label}
                                </span>
                              );
                            })}
                          </div>
                        ) : null}
                        {message.prefill?.values ? (
                          <div className="mt-2 rounded-xl border border-dx-line bg-dx-surface p-2.5">
                            <p className="flex items-center gap-1.5 text-[11px] font-semibold">
                              <PenLine size={12} />
                              {message.prefill.label ||
                                (message.prefill.formId ??
                                  message.prefill.form ??
                                  "form")}
                            </p>
                            <dl className="mt-1.5 space-y-1">
                              {Object.entries(message.prefill.values)
                                .slice(0, 5)
                                .map(([key, value]) => (
                                  <div
                                    key={key}
                                    className="flex gap-2 text-[11px]"
                                  >
                                    <dt className="shrink-0 font-medium text-dx-muted">
                                      {key}
                                    </dt>
                                    <dd className="min-w-0 truncate">
                                      {typeof value === "object"
                                        ? JSON.stringify(value)
                                        : String(value ?? "")}
                                    </dd>
                                  </div>
                                ))}
                            </dl>
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              <button
                                type="button"
                                onClick={() => void prefillForm(message)}
                                className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-teal-700"
                              >
                                <PenLine size={12} />
                                {t.prefill}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  void copyShareText(
                                    JSON.stringify(
                                      message.prefill?.values ?? {},
                                      null,
                                      2,
                                    ),
                                  )
                                }
                                title={t.prefillCopied}
                                className="inline-flex items-center gap-1 rounded-lg border border-dx-line px-2 py-1 text-[11px] hover:bg-dx-subtle"
                              >
                                <Copy size={12} />
                                {t.copyValues}
                              </button>
                            </div>
                            {prefillState[message.id] ? (
                              <p
                                role="status"
                                title={prefillState[message.id].status}
                                className={cn(
                                  "mt-1.5 text-[11px]",
                                  prefillState[message.id].ok
                                    ? "text-teal-600"
                                    : "text-rose-600",
                                )}
                              >
                                {prefillState[message.id].status}
                              </p>
                            ) : null}
                          </div>
                        ) : null}
                        {message.suggestions &&
                        message.suggestions.length > 0 ? (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {message.suggestions.map((suggestion) => (
                              <button
                                key={suggestion}
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void runQuestion(suggestion, threadKey)
                                }
                                className="rounded-full border border-dx-line bg-dx-surface px-2 py-1 text-[11px] hover:bg-dx-subtle disabled:opacity-50"
                              >
                                {suggestion}
                              </button>
                            ))}
                          </div>
                        ) : null}
                        {message.question ? (
                          <button
                            type="button"
                            onClick={() => retry(message.id)}
                            disabled={busy}
                            aria-label={t.retry}
                            title={t.retry}
                            className="mt-1.5 inline-flex items-center gap-1 text-[11px] text-dx-muted hover:text-dx-fg disabled:opacity-50"
                          >
                            <RotateCcw size={12} />
                            {t.retry}
                          </button>
                        ) : null}
                      </div>
                    )}
                  </div>
                </div>
              ),
            )}

            {(configured || isMaintenanceContext) &&
            messages.length === 0 ? (
              <div>
                <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-dx-muted">
                  {t.quickTitle}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {isMaintenanceContext ? (
                    <button
                      key="__maintenance-summary"
                      type="button"
                      disabled={busy}
                      onClick={runExtractiveSummary}
                      title={copy.summarizeHint}
                      className="rounded-full border border-teal-500 bg-teal-50 px-2.5 py-1 text-[11px] font-semibold text-teal-700 hover:bg-teal-100 disabled:opacity-50 dark:bg-teal-950 dark:text-teal-300"
                    >
                      {copy.summarize}
                    </button>
                  ) : null}
                  {t.quick.map((suggestion) => (
                    <button
                      key={suggestion}
                      type="button"
                      onClick={() => void runQuestion(suggestion, threadKey)}
                      className="rounded-full border border-dx-line px-2.5 py-1 text-[11px] hover:bg-dx-subtle"
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          {isMaintenanceContext && messages.length > 0 ? (
            <div className="flex flex-wrap gap-1.5 px-3 pt-2">
              <button
                type="button"
                disabled={busy}
                onClick={runExtractiveSummary}
                title={copy.summarizeHint}
                className="rounded-full border border-teal-500 bg-teal-50 px-2.5 py-1 text-[11px] font-semibold text-teal-700 hover:bg-teal-100 disabled:opacity-50 dark:bg-teal-950 dark:text-teal-300"
              >
                {copy.summarize}
              </button>
            </div>
          ) : null}

          <form
            className="flex items-center gap-2 border-t border-dx-line p-3"
            onSubmit={(event) => {
              event.preventDefault();
              send();
            }}
          >
            <label htmlFor="ai-dock-input" className="sr-only">
              {copy.title}
            </label>
            <input
              ref={inputRef}
              id="ai-dock-input"
              value={draft}
              disabled={!configured || busy}
              onChange={(event) => setDraft(event.target.value)}
              placeholder={copy.placeholder}
              className="min-w-0 flex-1 rounded-xl border border-dx-line bg-dx-subtle/40 px-3 py-2 text-xs outline-none focus:border-teal-500 disabled:opacity-50"
            />
            {busy ? (
              <button
                type="button"
                onClick={stop}
                aria-label={t.stop}
                title={t.stop}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-600 text-white hover:bg-rose-700"
              >
                <Square size={14} />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!configured || !draft.trim()}
                aria-label={copy.send}
                title={copy.send}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-600 text-white hover:bg-teal-700 disabled:opacity-50"
              >
                <Send size={14} />
              </button>
            )}
          </form>
        </div>
      ) : null}

      <div className="relative">
        <button
          ref={fabRef}
          type="button"
          onClick={toggle}
          aria-label={mode === "fab" ? copy.open : copy.close}
          aria-expanded={mode === "open"}
          aria-haspopup="dialog"
          className="flex h-12 w-12 items-center justify-center rounded-full bg-teal-600 text-white shadow-xl hover:bg-teal-700"
        >
          {mode === "fab" ? <Bot size={22} /> : <X size={20} />}
        </button>
        {mode === "fab" && unread > 0 ? (
          <span
            aria-label={`${unread}`}
            className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white"
          >
            {unread > 9 ? "9+" : unread}
          </span>
        ) : null}
      </div>
    </div>
  );
}

function SparkleBadge() {
  return (
    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-teal-600 text-white">
      <Bot size={14} />
    </span>
  );
}
