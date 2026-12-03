// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** System-wide action button icon + color. Every workflow action gets a distinct visual. */
import {
  Archive,
  Eye,
  FilePlus2,
  GitMerge,
  List,
  MailOpen,
  MessageSquare,
  Pencil,
  Play,
  Plus,
  Send,
  ShieldCheck,
  ThumbsUp,
  Trash2,
  Upload,
  UserCheck,
  Wrench,
  XCircle,
  Zap,
  type LucideIcon,
} from "lucide-react";
import type { RuntimeWidget } from "../../lib/workspaces";

export interface ActionVisual {
  Icon: LucideIcon;
  button: string;
  softButton: string;
  badge?: string;
}

function hayOf(widget: Pick<RuntimeWidget, "id" | "title"> & { workflowRef?: { name?: string } }): string {
  return `${widget.id} ${widget.title} ${(widget as { workflowRef?: { name?: string } }).workflowRef?.name || ""}`.toLowerCase();
}

// Distinct solid colors so operators recognize actions at a glance.
// White text on saturated backgrounds; keep contrast AA.
const SOLID: Record<string, string> = {
  emerald: "bg-emerald-600 text-white hover:bg-emerald-700",
  teal: "bg-teal-600 text-white hover:bg-teal-700",
  sky: "bg-sky-600 text-white hover:bg-sky-700",
  indigo: "bg-indigo-600 text-white hover:bg-indigo-700",
  blue: "bg-blue-600 text-white hover:bg-blue-700",
  violet: "bg-violet-600 text-white hover:bg-violet-700",
  amber: "bg-amber-500 text-white hover:bg-amber-600",
  slate: "bg-slate-600 text-white hover:bg-slate-700",
  rose: "bg-rose-600 text-white hover:bg-rose-700",
};

const SOFT: Record<string, string> = {
  emerald: "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200",
  teal: "border-teal-200 bg-teal-50 text-teal-800 hover:bg-teal-100 dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-200",
  sky: "border-sky-200 bg-sky-50 text-sky-800 hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-200",
  indigo: "border-indigo-200 bg-indigo-50 text-indigo-800 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200",
  violet: "border-violet-200 bg-violet-50 text-violet-800 hover:bg-violet-100 dark:border-violet-800 dark:bg-violet-950/60 dark:text-violet-200",
  amber: "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200",
  slate: "border-dx-line bg-dx-surface text-dx-fg hover:bg-dx-subtle",
  rose: "border-rose-200 bg-rose-50 text-rose-800 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200",
};

export function isDestructiveAction(
  widget: Pick<RuntimeWidget, "id" | "title" | "action"> & { workflowRef?: { name?: string } },
): boolean {
  return widget.action === "delete" || /\b(delete|remove|retire|purge|xóa|gỡ)\b/i.test(hayOf(widget));
}

export function partitionRecordActions(
  widgets: RuntimeWidget[],
  resource: string,
  flow: { supported: boolean; currentIndex: number; recommendedFormKeywords: string[] },
  maxPrimary = 3,
): { primary: RuntimeWidget[]; secondary: RuntimeWidget[] } {
  const candidates = widgets.filter(
    (w) => w.type === "form" && w.resource === resource && w.action !== "create",
  );
  const rank = (w: RuntimeWidget): number => {
    if (isDestructiveAction(w)) return 1000;
    if (!flow.supported || !flow.recommendedFormKeywords.length) return 100;
    const hay = hayOf(w);
    const matchIdx = flow.recommendedFormKeywords.findIndex((kw) => hay.includes(kw));
    if (matchIdx >= 0) return matchIdx;
    if (flow.currentIndex === 0 && /\b(close|cancel|archive)\b/.test(hay)) return 500;
    return 100;
  };
  const sorted = [...candidates].sort((a, b) => rank(a) - rank(b));
  const recommended = sorted.filter((w) => rank(w) < 100);
  const fallbackSafe = sorted.filter((w) => !isDestructiveAction(w) && rank(w) < 500);
  const primary = (recommended.length > 0 ? recommended : fallbackSafe).slice(0, maxPrimary);
  const primaryIds = new Set(primary.map((w) => w.id));
  const secondary = sorted.filter((w) => !primaryIds.has(w.id));
  return { primary, secondary };
}

const ACTION_TITLE_VI: Record<string, string> = {
  "acknowledge an incident": "Tiếp nhận sự cố",
  "tiếp nhận sự cố": "Tiếp nhận sự cố",
  "assign an incident": "Phân công / Chuyển giao",
  "phân công / chuyển giao": "Phân công / Chuyển giao",
  "nhận việc / chuyển giao sự cố": "Nhận việc / Chuyển giao",
  "nhận việc / chuyển giao bảo trì": "Nhận việc / Chuyển giao",
  "sửa thông tin sự cố": "Sửa thông tin",
  "sửa thông tin lệnh bảo trì": "Sửa thông tin",
  "nghiệm thu kết quả xử lý": "Nghiệm thu kết quả",
  "reject an incident": "Từ chối / Spam",
  "verify a resolution": "Nghiệm thu kết quả",
  "resolve an incident": "Đánh dấu đã khắc phục",
  "hoàn tất khắc phục sự cố": "Đánh dấu đã khắc phục",
  "close an incident": "Đóng hồ sơ",
  "đóng phiếu sự cố": "Đóng hồ sơ",
  "merge duplicate incidents": "Gộp sự cố trùng",
  "add a comment": "Ghi chú / Trao đổi",
  "add an incident note": "Thêm bình luận",
  "add a work note": "Ghi chú hiện trường",
  "thêm bình luận / nhật ký hiện trường": "Ghi chú hiện trường",
  "assign a work order": "Phân công KTV bảo trì",
  "assign a maintenance technician": "Phân công KTV bảo trì",
  "schedule a work order": "Lập lịch bảo trì",
  "start a work order": "Bắt đầu thi công",
  "start maintenance work": "Bắt đầu thi công",
  "complete a work order": "Hoàn thành bảo trì",
  "verify a scheduled date": "Xác nhận lịch hẹn",
  "cancel a work order": "Hủy lệnh bảo trì",
  "update maintenance work order": "Cập nhật lệnh bảo trì",
  "advance an event phase": "Chuyển giai đoạn sự kiện",
  "update event details": "Cập nhật sự kiện",
  "close an event": "Đóng sự kiện & AAR",
  "delete an event record": "Xóa sự kiện",
  "review or publish an eop": "Trình duyệt / Xuất bản EOP",
  "update an eop draft": "Chỉnh sửa dự thảo EOP",
  "delete an eop draft": "Xóa bản nháp EOP",
  "assign a resource unit": "Điều phối đơn vị (4 mắt)",
  "start transit": "Xuất phát di chuyển",
  "mark on scene": "Đã tới hiện trường",
  "complete dispatch": "Hoàn tất điều phối",
  "cancel dispatch": "Hủy lệnh điều phối",
  "submit or publish a sitrep": "Nộp / Xuất bản SITREP",
  "publish an aar report": "Ban hành báo cáo AAR",
};

export function localizeActionTitle(title: string, lang: string): string {
  if (lang !== "vi") return title;
  const raw = String(title ?? "").trim();
  const key = raw.toLowerCase();
  if (ACTION_TITLE_VI[key]) return ACTION_TITLE_VI[key];
  for (const [k, vi] of Object.entries(ACTION_TITLE_VI)) {
    if (key.startsWith(k)) return vi;
  }
  return raw;
}

export function actionVisualFor(widget: Pick<RuntimeWidget, "id" | "title" | "action"> & { workflowRef?: { name?: string } }): ActionVisual {
  const hay = hayOf(widget);
  const has = (...keys: string[]) => keys.some((k) => hay.includes(k));

  // Order matters: specific lifecycle verbs first, generic create/update last.
  if (has("merge", "duplicate")) return { Icon: GitMerge, button: SOLID.violet, softButton: SOFT.violet };
  if (has("assign", "giao")) return { Icon: UserCheck, button: SOLID.indigo, softButton: SOFT.indigo };
  if (has("acknowledge", "tiếp nhận", "ack")) return { Icon: Eye, button: SOLID.sky, softButton: SOFT.sky };
  if (has("resolve", "complete", "fixed", "khắc phục", "hoàn thành")) return { Icon: Wrench, button: SOLID.emerald, softButton: SOFT.emerald };
  if (has("verify", "approve", "nghiệm thu", "phê duyệt", "decision", "decide")) return { Icon: ShieldCheck, button: SOLID.emerald, softButton: SOFT.emerald };
  if (has("reject", "dismiss", "từ chối", "không hợp lệ")) return { Icon: XCircle, button: SOLID.rose, softButton: SOFT.rose };
  if (has("cancel", "hủy")) return { Icon: XCircle, button: SOLID.rose, softButton: SOFT.rose };
  if (has("close", "đóng")) return { Icon: Archive, button: SOLID.slate, softButton: SOFT.slate };
  if (has("comment", "note", "bình luận", "trao đổi")) return { Icon: MessageSquare, button: SOLID.amber, softButton: SOFT.amber };
  if (has("upvote", "quan tâm")) return { Icon: ThumbsUp, button: SOLID.amber, softButton: SOFT.amber };
  if (has("visibility", "hiển thị")) return { Icon: Eye, button: SOLID.slate, softButton: SOFT.slate };
  if (has("start", "bắt đầu")) return { Icon: Play, button: SOLID.sky, softButton: SOFT.sky };
  if (has("delete", "remove", "retire", "xóa", "gỡ")) return { Icon: Trash2, button: SOLID.rose, softButton: SOFT.rose };
  if (has("upload", "tải lên", "attach", "đính kèm")) return { Icon: Upload, button: SOLID.blue, softButton: SOFT.slate };
  if (has("read", "đọc", "đã đọc")) return { Icon: MailOpen, button: SOLID.slate, softButton: SOFT.slate };
  if (has("run", "execute", "validate", "generate", "check", "extract", "query", "redact", "chạy")) return { Icon: Zap, button: SOLID.violet, softButton: SOFT.violet };
  if (has("create", "report", "register", "add", "new", "tạo", "báo cáo", "thêm")) return { Icon: Plus, button: SOLID.teal, softButton: SOFT.teal };
  if (has("update", "edit", "sửa", "cập nhật")) return { Icon: Pencil, button: SOLID.blue, softButton: SOFT.slate };
  if (widget.action === "create") return { Icon: FilePlus2, button: SOLID.teal, softButton: SOFT.teal };
  if (widget.action === "delete") return { Icon: Trash2, button: SOLID.rose, softButton: SOFT.rose };
  if (widget.action === "execute") return { Icon: Send, button: SOLID.violet, softButton: SOFT.violet };
  return { Icon: List, button: SOLID.slate, softButton: SOFT.slate };
}
