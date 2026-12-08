// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/**
 * Immutable chronological ticket audit timeline + inline comment composer.
 * Displays every system state transition, AI triage verdict, field diff (from -> to),
 * and manual comment without exposing any delete/edit action on logged history.
 */
import { useWorkspaceText } from "../../lib/workspace-copy";
import { useMemo, useState } from "react";
import { ArrowRight, History, Lock, MessageSquare, Send, ShieldCheck, Sparkles } from "lucide-react";

type FilterKind = "all" | "changes" | "comments";

interface ChangeDiff {
  field: string;
  from: unknown;
  to: unknown;
}

const ACTION_LABELS_VI: Record<string, string> = {
  "incidents.create": "Tạo báo cáo sự cố",
  "incidents.spamTriage": "SynapseFlow AI sàng lọc",
  "incidents.acknowledge": "Tiếp nhận sự cố",
  "incidents.assign": "Phân công / Chuyển giao",
  "incidents.edit": "Chỉnh sửa thông tin phiếu",
  "incidents.update": "Cập nhật phiếu",
  "incidents.resolve": "Đánh dấu đã khắc phục",
  "incidents.verify": "Nghiệm thu kết quả",
  "incidents.close": "Đóng hồ sơ",
  "incidents.reject": "Từ chối / Spam",
  "incidents.visibility": "Thay đổi hiển thị",
  "incidents.merge": "Gộp phiếu trùng",
  "incidents.comment": "Bình luận",
  "maintenance.create": "Tạo lệnh bảo trì",
  "maintenance.assign": "Phân công / Chuyển giao KTV",
  "maintenance.start": "Bắt đầu thi công",
  "maintenance.edit": "Chỉnh sửa lệnh bảo trì",
  "maintenance.complete": "Hoàn thành bảo trì",
  "maintenance.cancel": "Hủy lệnh bảo trì",
  "maintenance.schedule": "Lập lịch định kỳ",
  "maintenance.comment": "Ghi chú hiện trường",
  assign: "Phân công KTV",
  start: "Bắt đầu thi công",
  complete: "Hoàn thành",
  cancel: "Hủy",
  approve: "Phê duyệt",
  reject: "Từ chối",
};

const FIELD_LABELS_VI: Record<string, string> = {
  status: "Trạng thái",
  assigned_to: "Người phụ trách",
  severity: "Mức độ",
  priority: "Độ ưu tiên",
  category: "Phân loại",
  title: "Tiêu đề",
  description: "Mô tả",
  asset_id: "Tài sản",
  address: "Địa chỉ",
  latitude: "Vĩ độ",
  longitude: "Kinh độ",
  resolution_type: "Hình thức xử lý",
  resolution_notes: "Biên bản khắc phục",
  ai_verification_status: "Trạng thái AI",
  public_visible: "Hiển thị công khai",
  scheduled_date: "Ngày dự kiến",
  estimated_cost: "Chi phí dự kiến",
  actual_cost: "Chi phí thực tế",
  work_performed: "Kết quả thi công",
  preventive_schedule: "Lịch định kỳ",
  merged_reporter_ids: "Phiếu gộp",
};

const VALUE_LABELS_VI: Record<string, string> = {
  reported: "Mới báo cáo",
  open: "Đang mở",
  acknowledged: "Đã tiếp nhận",
  assigned: "Đã phân công",
  investigating: "Đang xử lý",
  in_progress: "Đang thi công",
  waiting_approval: "Chờ phê duyệt",
  resolved: "Đã khắc phục · Chờ nghiệm thu",
  closed: "Đã đóng",
  rejected: "Từ chối / Spam",
  scheduled: "Lập kế hoạch",
  on_hold: "Tạm hoãn",
  completed: "Hoàn thành",
  cancelled: "Đã hủy",
  low: "Thấp",
  medium: "Trung bình",
  high: "Cao",
  critical: "Khẩn cấp",
  urgent: "Khẩn cấp",
  pending: "Chờ kiểm tra",
  suggested_approve: "AI đề xuất duyệt",
  suggested_reject: "AI đề xuất từ chối",
  verified: "Đã xác minh / Đạt",
  rework_requested: "Yêu cầu xử lý lại",
  fixed: "Đã khắc phục",
  duplicate: "Trùng lặp",
  not_an_issue: "Không phải sự cố",
  transferred: "Chuyển đơn vị khác",
  damage: "Hư hỏng hạ tầng",
  malfunction: "Trục trặc thiết bị",
  safety_hazard: "Nguy cơ an toàn",
  vandalism: "Phá hoại",
  other: "Khác",
};

export function formatHistoryFieldName(field: string): string {
  return FIELD_LABELS_VI[field] || field.replace(/_/g, " ");
}

export interface CommentWidgetFieldSpec {
  name: string;
  type?: string;
}

/**
 * Builds form submission values for the inline timeline comment box so both
 * checkbox booleans and select string enums (`"true"`/`"false"`) validate cleanly.
 */
export function buildCommentSubmitValues(
  fields: readonly CommentWidgetFieldSpec[] | undefined,
  recordId: string,
  text: string,
  isInternal: boolean,
  defaultIdField = "incident_id",
): Record<string, unknown> {
  const list = fields || [];
  const idField =
    list.find((f) => ["work_order_id", "incident_id", "record_id"].includes(f.name))?.name ||
    defaultIdField;
  const textField =
    list.find((f) => ["comment", "notes", "note"].includes(f.name))?.name || "comment";
  const internalField = list.find((f) => f.name === "is_internal");
  const values: Record<string, unknown> = {
    [idField]: recordId,
    [textField]: text.trim(),
  };
  if (internalField) {
    values.is_internal = internalField.type === "select" ? String(isInternal) : isInternal;
  }
  return values;
}

export function formatHistoryFieldValue(field: string, value: unknown): string {
  if (value === null || value === undefined || value === "") return "Trống";
  if (typeof value === "boolean") return value ? "Có" : "Không";
  if (Array.isArray(value)) return value.length ? value.join(", ") : "Trống";
  if (typeof value === "object") return JSON.stringify(value);
  const raw = String(value).trim();
  if (!raw) return "Trống";
  if (
    ["status", "severity", "priority", "category", "resolution_type", "ai_verification_status"].includes(
      field,
    )
  ) {
    return VALUE_LABELS_VI[raw.toLowerCase()] || raw;
  }
  return raw.length > 90 ? `${raw.slice(0, 87)}…` : raw;
}

function formatTs(raw: unknown): string {
  const s = typeof raw === "string" ? raw.trim() : "";
  if (!s) return "";
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s;
  return d.toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function parseEntryKind(o: Record<string, unknown>): "ai" | "system" | "internal" | "comment" {
  const kind = String(o.kind ?? "").toLowerCase();
  if (kind === "ai_triage" || String(o.action ?? "") === "incidents.spamTriage") return "ai";
  if (o.system === true || kind === "system_change") return "system";
  if (o.is_internal === true || kind === "internal_comment") return "internal";
  return "comment";
}

export function TicketActivityTimeline({
  comments,
  canComment,
  allowInternalToggle = false,
  onSubmitComment,
  unavailableHint,
  placeholder = "Ví dụ: Đã kiểm tra hiện trường, cập nhật tiến độ xử lý...",
}: {
  comments: unknown[];
  canComment: boolean;
  allowInternalToggle?: boolean;
  onSubmitComment?: (comment: string, isInternal: boolean) => Promise<void>;
  unavailableHint?: string;
  placeholder?: string;
}) {
  const uiCopy = useWorkspaceText();
  const [filter, setFilter] = useState<FilterKind>("all");
  const [text, setText] = useState("");
  const [internal, setInternal] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const normalized = useMemo(() => {
    const rawList = Array.isArray(comments)
      ? (comments.filter((c) => Boolean(c && typeof c === "object")) as Record<string, unknown>[])
      : [];
    const seen = new Set<string>();
    const deduped = rawList.filter((o) => {
      const k = o.id ? String(o.id) : JSON.stringify(o);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    deduped.sort((a, b) => {
      const ta = Date.parse(String(a.created_at ?? a.posted_at ?? a.timestamp ?? ""));
      const tb = Date.parse(String(b.created_at ?? b.posted_at ?? b.timestamp ?? ""));
      return (Number.isFinite(ta) ? ta : 0) - (Number.isFinite(tb) ? tb : 0);
    });
    return deduped;
  }, [comments]);

  const counts = useMemo(() => {
    let changes = 0;
    let manual = 0;
    for (const o of normalized) {
      const k = parseEntryKind(o);
      if (k === "ai" || k === "system") changes += 1;
      else manual += 1;
    }
    return { all: normalized.length, changes, comments: manual };
  }, [normalized]);

  const visible = useMemo(() => {
    if (filter === "all") return normalized;
    return normalized.filter((o) => {
      const k = parseEntryKind(o);
      const isChange = k === "ai" || k === "system";
      return filter === "changes" ? isChange : !isChange;
    });
  }, [normalized, filter]);

  const handleSubmit = async () => {
    if (!text.trim() || !onSubmitComment || !canComment) return;
    setSending(true);
    setError(null);
    try {
      await onSubmitComment(text.trim(), internal);
      setText("");
    } catch (e) {
      setError((e as Error).message || "Không thể gửi bình luận.");
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="rounded-2xl border border-dx-line bg-dx-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-dx-fg">
            <History size={15} className="text-teal-600" />
            {uiCopy("Lịch sử thay đổi & bình luận (")}{counts.all})
          </h2>
          <p className="mt-1 text-xs text-dx-muted">
            {uiCopy("Tự động ghi lại toàn bộ lịch sử cập nhật trường dữ liệu, phân công, AI, nghiệm thu và bình luận.")}
          </p>
        </div>
        <span
          title={uiCopy("Toàn bộ lịch sử được lưu nối tiếp (append-only) và bảo vệ chống sửa/xóa")}
          className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200"
        >
          <Lock size={11} />
          {uiCopy("Nhật ký bất biến · Không thể xóa/sửa")}
        </span>
      </div>

      {/* Filter tabs */}
      <div className="mt-3 flex flex-wrap gap-1.5 border-b border-dx-line pb-2.5">
        {(
          [
            ["all", `Tất cả (${counts.all})`],
            ["changes", `Thay đổi (${counts.changes})`],
            ["comments", `Bình luận (${counts.comments})`],
          ] as Array<[FilterKind, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilter(key)}
            className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
              filter === key
                ? "bg-teal-600 text-white shadow-sm"
                : "bg-dx-subtle/70 text-dx-muted hover:text-dx-fg"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Immutable Timeline */}
      <div className="mt-3 space-y-2.5">
        {visible.length === 0 ? (
          <p className="rounded-xl border border-dashed border-dx-line p-4 text-center text-xs text-dx-muted">
            {uiCopy("Chưa có bản ghi nào trong mục này.")}
          </p>
        ) : (
          visible.map((o, idx) => {
            const entryKind = parseEntryKind(o);
            const author = String(
              o.author_display ?? o.user_name ?? o.user_id ?? o.author ?? o.actor ?? "Hệ thống",
            );
            const ts = formatTs(o.posted_at ?? o.created_at ?? o.timestamp);
            const rawAction = String(o.action ?? "").trim();
            const actionLabel = rawAction ? ACTION_LABELS_VI[rawAction] || rawAction : "";
            const body = String(o.comment ?? o.message ?? o.note ?? o.text ?? "").trim();
            const changes = Array.isArray(o.changes) ? (o.changes as ChangeDiff[]) : [];

            const cardCls =
              entryKind === "ai"
                ? "border-violet-200 bg-violet-50/60 dark:border-violet-900 dark:bg-violet-950/25"
                : entryKind === "system"
                  ? "border-sky-200 bg-sky-50/50 dark:border-sky-900 dark:bg-sky-950/25"
                  : entryKind === "internal"
                    ? "border-amber-200 bg-amber-50/50 dark:border-amber-900 dark:bg-amber-950/25"
                    : "border-dx-line bg-dx-subtle/40";

            const Icon =
              entryKind === "ai"
                ? Sparkles
                : entryKind === "system"
                  ? ShieldCheck
                  : entryKind === "internal"
                    ? Lock
                    : MessageSquare;

            return (
              <div
                key={String(o.id ?? idx)}
                data-immutable={String(o.immutable ?? (entryKind !== "comment" || true))}
                className={`rounded-xl border px-3.5 py-2.5 text-xs ${cardCls}`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 font-semibold text-dx-fg">
                    <Icon size={12} className="shrink-0 text-teal-600" />
                    {author}
                  </span>
                  {actionLabel ? (
                    <span className="rounded bg-dx-surface/90 px-1.5 py-0.5 text-[10px] font-semibold text-dx-fg ring-1 ring-dx-line">
                      {actionLabel}
                    </span>
                  ) : null}
                  {entryKind === "ai" ? (
                    <span className="rounded bg-violet-600 px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">
                      AI
                    </span>
                  ) : entryKind === "system" ? (
                    <span className="rounded bg-sky-600 px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">
                      {uiCopy("Hệ thống")}
                    </span>
                  ) : null}
                  {o.is_internal ? (
                    <span className="rounded bg-amber-600 px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">
                      {uiCopy("Nội bộ")}
                    </span>
                  ) : null}
                  {ts ? <span className="ml-auto text-[11px] text-dx-muted">{ts}</span> : null}
                </div>

                {body ? (
                  <p className="mt-1.5 whitespace-pre-wrap text-xs leading-5 text-dx-fg">{body}</p>
                ) : null}

                {changes.length > 0 ? (
                  <div className="mt-2 space-y-1 border-t border-dx-line/60 pt-2">
                    {changes.map((ch, cIdx) => {
                      const fieldName = String(ch.field ?? "");
                      const fromText = formatHistoryFieldValue(fieldName, ch.from);
                      const toText = formatHistoryFieldValue(fieldName, ch.to);
                      return (
                        <div
                          key={`${fieldName}-${cIdx}`}
                          className="flex flex-wrap items-center gap-1.5 text-[11px]"
                        >
                          <span className="font-semibold text-dx-fg">
                            {formatHistoryFieldName(fieldName)}:
                          </span>
                          <span className="rounded bg-rose-50 px-1.5 py-0.5 text-rose-700 line-through dark:bg-rose-950/50 dark:text-rose-300">
                            {fromText}
                          </span>
                          <ArrowRight size={11} className="text-dx-muted" />
                          <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-semibold text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200">
                            {toText}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            );
          })
        )}
      </div>

      {/* Inline comment composer */}
      <div className="mt-4 rounded-xl border border-dx-line p-3">
        <label className="text-xs font-semibold text-dx-fg" htmlFor="ticket-inline-comment">
          {uiCopy("Thêm bình luận / nhật ký công việc (lưu vĩnh viễn)")}
        </label>
        <textarea
          id="ticket-inline-comment"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && text.trim() && canComment && !sending) {
              e.preventDefault();
              void handleSubmit();
            }
          }}
          rows={3}
          placeholder={placeholder}
          className="mt-2 w-full rounded-lg border border-dx-line bg-dx-surface px-3 py-2 text-sm outline-none focus:border-teal-500"
        />
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          {allowInternalToggle ? (
            <label className="flex items-center gap-2 text-xs text-dx-muted">
              <input
                type="checkbox"
                checked={internal}
                onChange={(e) => setInternal(e.target.checked)}
              />
              {uiCopy("Ghi chú nội bộ (không hiện công khai)")}
            </label>
          ) : (
            <span className="text-[11px] text-dx-muted">
              {uiCopy("Nhấn Ctrl+Enter để gửi nhanh")}
            </span>
          )}
          <button
            type="button"
            disabled={!text.trim() || sending || !canComment}
            onClick={() => void handleSubmit()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Send size={13} />
            {sending ? "Đang gửi..." : "Gửi bình luận"}
          </button>
        </div>
        {error ? <p className="mt-2 text-xs text-rose-600">{error}</p> : null}
        {!canComment && unavailableHint ? (
          <p className="mt-2 text-xs text-amber-700">{unavailableHint}</p>
        ) : null}
      </div>
    </div>
  );
}
