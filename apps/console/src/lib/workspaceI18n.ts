// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import type { Lang } from "./i18n-context";
import { SOS_WORKSPACE_VI } from "../locales/sos-workspace-vi";

/**
 * Presentation-only translation for product workspace content.
 *
 * Plugin bundles stay English and authoritative. This layer never mutates the
 * fetched object, never touches machine identifiers (`name`, `resource`,
 * `target`, action ids) and only translates display text. Unknown strings fall
 * back to the source text so a newly added SOS label is visible rather than
 * blank while its translation is being reviewed.
 */
type LocalizableWidget = {
  title: string;
  text?: string;
  links?: Array<{ label: string }>;
  fields?: Array<{ label: string }>;
};

type LocalizablePlugin = { name: string; widgets: LocalizableWidget[] };

export function localizeWorkspaceText(text: string, lang: Lang): string {
  if (lang !== "vi" || !text) return text;
  return SOS_WORKSPACE_VI[text] ?? text;
}

function localizeWidget<T extends LocalizableWidget>(widget: T, lang: Lang): T {
  if (lang !== "vi") return widget;
  return {
    ...widget,
    title: localizeWorkspaceText(widget.title, lang),
    ...(widget.text !== undefined ? { text: localizeWorkspaceText(widget.text, lang) } : {}),
    ...(widget.links
      ? { links: widget.links.map((link) => ({ ...link, label: localizeWorkspaceText(link.label, lang) })) }
      : {}),
    ...(widget.fields
      ? { fields: widget.fields.map((field) => ({ ...field, label: localizeWorkspaceText(field.label, lang) })) }
      : {}),
  } as T;
}

export function localizeWorkspacePlugin<T extends LocalizablePlugin>(plugin: T, lang: Lang): T {
  if (lang !== "vi") return plugin;
  return {
    ...plugin,
    name: localizeWorkspaceText(plugin.name, lang),
    widgets: plugin.widgets.map((widget) => localizeWidget(widget, lang)),
  } as T;
}

export function localizeWorkspacePages<T extends LocalizablePlugin>(pages: T[], lang: Lang): T[] {
  return lang === "vi" ? pages.map((page) => localizeWorkspacePlugin(page, lang)) : pages;
}

const FIELD_VI: Record<string, string> = {
  id: "Mã",
  ticket_number: "Số phiếu",
  event_id: "Mã sự kiện",
  emergency_event_id: "Mã sự kiện khẩn cấp",
  organization_id: "Mã tổ chức",
  title: "Tiêu đề",
  description: "Mô tả",
  status: "Trạng thái",
  priority: "Ưu tiên",
  urgency: "Mức khẩn",
  severity: "Mức nghiêm trọng",
  certainty: "Độ chắc chắn",
  owner: "Đơn vị phụ trách",
  assignee: "Người phụ trách",
  assigned_to: "Giao cho",
  created_at: "Thời điểm tạo",
  updated_at: "Cập nhật lúc",
  createdAt: "Thời điểm tạo",
  updatedAt: "Cập nhật lúc",
  due_at: "Hạn xử lý",
  phase: "Giai đoạn",
  kind: "Loại",
  category: "Danh mục",
  district: "Quận/huyện",
  ward: "Xã/phường",
  address: "Địa chỉ",
  location: "Vị trí",
  lat: "Vĩ độ",
  lng: "Kinh độ",
  quantity: "Số lượng",
  unit: "Đơn vị tính",
  capacity: "Công suất",
  capacity_unit: "Đơn vị công suất",
  resource_type: "Loại nguồn lực",
  resource_code: "Mã nguồn lực",
  name: "Tên",
  code: "Mã",
  email: "Email",
  phone: "Điện thoại",
  contact_phone: "Điện thoại liên hệ",
  notes: "Ghi chú",
  note: "Ghi chú",
  reason: "Lý do",
  evidence: "Bằng chứng",
  objective: "Mục tiêu",
  objectives: "Mục tiêu",
  dependencies: "Phụ thuộc",
  ticket_ids: "Các phiếu công việc",
  project_ids: "Các dự án",
  total: "Tổng",
  version: "Phiên bản",
  version_number: "Số phiên bản",
  reported_at: "Thời điểm báo cáo",
  assessed_at: "Thời điểm đánh giá",
  verified_at: "Thời điểm xác minh",
  source: "Nguồn",
  confidence: "Độ tin cậy",
  summary: "Tóm tắt",
  body: "Nội dung",
  message: "Thông điệp",
  announcement: "Thông báo",
  decision: "Quyết định",
  acknowledgements: "Xác nhận",
  acknowledged: "Đã xác nhận",
  created_by: "Người tạo",
  updated_by: "Người cập nhật",
  approved_by: "Người phê duyệt",
  approved_at: "Thời điểm phê duyệt",
  target_date: "Ngày mục tiêu",
  starts_at: "Bắt đầu",
  ends_at: "Kết thúc",
  type: "Loại",
  value: "Giá trị",
};

const STATUS_VI: Record<string, string> = {
  active: "Đang hoạt động",
  monitoring: "Đang theo dõi",
  ready: "Sẵn sàng",
  standby: "Chờ trực",
  pending: "Đang chờ",
  assigned: "Đã giao",
  acknowledged: "Đã xác nhận",
  accepted: "Đã tiếp nhận",
  in_progress: "Đang thực hiện",
  applying: "Đang áp dụng",
  blocked: "Bị chặn",
  paused: "Tạm dừng",
  suspended: "Tạm ngưng",
  resolved: "Đã xử lý",
  verified: "Đã xác minh",
  unverified: "Chưa xác minh",
  closed: "Đã đóng",
  completed: "Hoàn thành",
  done: "Hoàn thành",
  cancelled: "Đã hủy",
  canceled: "Đã hủy",
  draft: "Bản nháp",
  planned: "Đã lập kế hoạch",
  approved: "Đã phê duyệt",
  published: "Đã công bố",
  archived: "Đã lưu trữ",
  expired: "Đã hết hạn",
  reported: "Đã báo cáo",
  met: "Đã đáp ứng",
  waived: "Đã miễn trừ",
  failed: "Thất bại",
  failed_retryable: "Thất bại, có thể thử lại",
  reconciliation_required: "Cần đối soát",
  compensated: "Đã bù trừ",
  submitted: "Đã gửi",
  sent: "Đã gửi",
  delivered: "Đã chuyển",
  partial: "Một phần",
  unknown: "Chưa rõ",
  low: "Thấp",
  medium: "Trung bình",
  high: "Cao",
  critical: "Nghiêm trọng",
  minor: "Nhẹ",
  moderate: "Vừa",
  severe: "Nghiêm trọng",
  catastrophic: "Thảm họa",
  confirmed: "Đã xác nhận",
  provisional: "Tạm thời",
  disputed: "Đang tranh chấp",
  superseded: "Đã được thay thế",
  emergency: "Khẩn cấp",
  recovery: "Phục hồi",
  response: "Ứng phó",
  preparedness: "Chuẩn bị",
  mitigation: "Giảm nhẹ",
};

function humanize(field: string): string {
  return field.replace(/_/g, " ").replace(/\b\w/g, (char) => char.toUpperCase());
}

/** Locale-aware table header. Machine field names stay the lookup key. */
export function workspaceFieldLabel(field: string, lang: Lang): string {
  if (lang !== "vi") return humanize(field);
  return FIELD_VI[field] ?? localizeWorkspaceText(humanize(field), lang);
}

/** Locale-aware status/severity chip label; unknown values remain visible. */
export function workspaceStatusLabel(value: unknown, lang: Lang): string {
  if (lang !== "vi") return String(value ?? "");
  const raw = String(value ?? "");
  return STATUS_VI[raw.toLowerCase()] ?? raw;
}

/** Date/number formatting that follows the selected language. */
export function workspaceLocale(lang: Lang): string {
  return lang === "vi" ? "vi-VN" : "en-US";
}

export function formatWorkspaceDate(value: unknown, lang: Lang): string {
  if (value === null || value === undefined || value === "") return "";
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat(workspaceLocale(lang), {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

/**
 * Common SOS domain errors. The backend code is stable and language-neutral;
 * the message is presentation. Unknown codes fall back to the server message
 * so an operator never sees a blank failure.
 */
const SOS_ERROR_VI: Record<string, string> = {
  organization_context_required: "Phiên làm việc không có tổ chức hợp lệ.",
  record_version_conflict: "Bản ghi đã được người khác cập nhật. Hãy tải lại trước khi thao tác.",
  version_precondition_mismatch: "Phiên bản gửi lên không khớp với yêu cầu.",
  communication_group_forbidden: "Bạn không phải thành viên của nhóm vận hành này.",
  communication_group_not_found: "Không tìm thấy nhóm vận hành.",
  operational_message_not_found: "Không tìm thấy thông điệp vận hành.",
  needs_damage_not_verified: "Chỉ thiệt hại đã xác minh mới có thể làm căn cứ đánh giá nhu cầu.",
  needs_damage_not_found: "Không tìm thấy đánh giá thiệt hại.",
  needs_not_verifiable: "Đánh giá nhu cầu ở trạng thái này không thể xác minh.",
  recovery_strategy_not_approved: "Chỉ phương án phục hồi đã phê duyệt mới được kích hoạt.",
  recovery_strategy_version_stale: "Phương án đã thay đổi. Hãy tải lại phiên bản mới nhất.",
  recovery_strategy_dependency_cycle: "Phụ thuộc khôi phục tạo thành vòng lặp.",
  recovery_tickets_unresolved: "Không thể hoàn thành dự án khi còn phiếu công việc chưa kết thúc.",
  recovery_activation_in_progress: "Một lần kích hoạt khác đang xử lý phương án này.",
  periods_obligations_unacknowledged: "Cần xác nhận các nghĩa vụ bàn giao còn tồn đọng.",
  periods_handover_confirmation_required: "Cần xác nhận không còn nghĩa vụ tồn đọng hoặc xác nhận danh sách bàn giao.",
  readiness_terminal: "Mục sẵn sàng đã xác minh hoặc miễn trừ không thể sửa.",
  alert_archived: "Cảnh báo đã lưu trữ không thể phân loại lại.",
  alerts_reclassify_required: "Phân loại lại cảnh báo cần quyền điều phối khẩn cấp.",
  sos_actions_disabled: "Cầu nối thao tác SOS chưa được cấu hình trên hệ thống này.",
  sos_action_timeout: "Thao tác SOS quá thời gian chờ. Trạng thái có thể chưa thay đổi.",
  sos_action_unavailable: "Dịch vụ SOS tạm thời không khả dụng.",
};

export function localizeWorkspaceError(error: unknown, lang: Lang): string {
  const message =
    error && typeof error === "object" && "message" in error
      ? String((error as { message?: unknown }).message || "")
      : String(error ?? "");
  if (lang !== "vi") return message;
  const code =
    error && typeof error === "object" && "code" in error
      ? String((error as { code?: unknown }).code || "")
      : "";
  return SOS_ERROR_VI[code] ?? message;
}
