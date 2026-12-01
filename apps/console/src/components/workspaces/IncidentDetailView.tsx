// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** Redmine-style full-page incident detail: header + sidebar + tracking + inline comment. */
import { useContext, useMemo, useState } from "react";
import { ArrowLeft, ChevronDown, MapPin, MessageSquare, Send, ShieldCheck, Siren, Sparkles, Wrench } from "lucide-react";
import { safeCellText, type RuntimeWidget } from "../../lib/workspaces";
import { actionVisualFor, isDestructiveAction, localizeActionTitle, partitionRecordActions } from "./ActionStyle";
import { useI18n } from "../../lib/i18n-context";
import { AddressMapPopup, extractLatLng } from "./LocationMapPopup";
import { WorkspaceActions } from "./WorkspaceActions";
import { MarkdownView } from "./CollectionViews";
import { StructuredValue } from "./StructuredFieldView";
import { TicketWorkflowStepper, resolveTicketFlow } from "./TicketWorkflowTracker";
import { formatFieldLabel } from "../../lib/lcdpFormat";

function Empty() {
  return (
    <span className="rounded-md border border-dashed border-dx-line bg-dx-subtle/50 px-2 py-0.5 text-xs italic text-dx-muted">
      Trống
    </span>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-dx-line/80 bg-dx-surface px-3.5 py-2.5">
      <dt className="text-[10px] font-semibold uppercase tracking-wider text-dx-muted">
        {label}
      </dt>
      <dd className="mt-1.5">{children}</dd>
    </div>
  );
}

function isEmpty(v: unknown) {
  return v === null || v === undefined || v === "";
}

export function IncidentDetailView({
  record,
  resource,
  widgets,
  onBack,
  onOpenAction,
  sharePath,
  onCopyLink,
  copied,
  preReviewSlot,
  onCreateMaintenance,
  onEscalateSos,
}: {
  record: Record<string, unknown>;
  resource: string;
  widgets: RuntimeWidget[];
  onBack: () => void;
  onOpenAction: (w: RuntimeWidget) => void;
  sharePath: string | null;
  onCopyLink: () => void;
  copied: boolean;
  preReviewSlot?: React.ReactNode;
  onCreateMaintenance?: () => void;
  onEscalateSos?: () => void;
}) {
  const { lang } = useI18n();
  const actions = useContext(WorkspaceActions);
  const [comment, setComment] = useState("");
  const [internal, setInternal] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const flow = useMemo(() => resolveTicketFlow(resource, record), [resource, record]);
  const { primary: shownPrimary, secondary } = useMemo(
    () => partitionRecordActions(widgets, resource, flow, 3),
    [widgets, resource, flow],
  );

  const commentWidget = useMemo(
    () => widgets.find((w) => w.id === "incident-comment" && w.resource === resource),
    [widgets, resource],
  );
  const commentSubmit = commentWidget?.onSubmit;

  const submitComment = async () => {
    if (!comment.trim() || !commentSubmit) return;
    setSending(true);
    setError(null);
    try {
      await actions?.run(commentSubmit, {
        values: {
          incident_id: String(record.id ?? ""),
          comment: comment.trim(),
          is_internal: internal,
        },
      });
      setComment("");
      // Data refetch is handled by WorkspaceActionProvider invalidation.
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSending(false);
    }
  };

  const comments = Array.isArray(record.comments) ? (record.comments as Record<string, unknown>[]) : [];
  const mapPoint = useMemo(() => extractLatLng(record), [record]);
  const [mapOpen, setMapOpen] = useState(false);
  const sidebarFields: Array<{ key: string; label: string }> = [
    { key: "assigned_to", label: "Operator / Người phụ trách" },
    { key: "status", label: "Trạng thái" },
    { key: "severity", label: "Mức độ" },
    { key: "category", label: "Loại sự cố" },
    { key: "incident_number", label: "Mã ticket" },
    { key: "asset_id", label: "Tài sản" },
    { key: "reported_at", label: "Ngày báo cáo" },
    { key: "acknowledged_at", label: "Ngày tiếp nhận" },
    { key: "assigned_at", label: "Ngày phân công" },
    { key: "resolved_at", label: "Ngày khắc phục" },
    { key: "closed_at", label: "Ngày đóng" },
    { key: "reporter_type", label: "Nguồn báo cáo" },
    { key: "upvotes", label: "Lượt quan tâm" },
  ];

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="mb-2 inline-flex items-center gap-1.5 rounded-lg border border-dx-line px-2.5 py-1.5 text-xs font-medium text-dx-muted hover:bg-dx-subtle hover:text-dx-fg"
          >
            <ArrowLeft size={13} />
            Quay lại danh sách
          </button>
          <p className="text-[11px] font-semibold uppercase tracking-[.14em] text-teal-600">
            {String(record.incident_number ?? record.incident_code ?? record.id ?? "INC")} · {formatFieldLabel(resource)}
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-dx-fg">
            {safeCellText(record.title ?? record.name ?? record.id)}
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <StructuredValue fieldKey="status" value={record.status} />
            <StructuredValue fieldKey="severity" value={record.severity} />
            <StructuredValue fieldKey="category" value={record.category} />
            {typeof record.ai_confidence_score === "number" ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-teal-200 bg-teal-50 px-2.5 py-0.5 text-[11px] font-semibold text-teal-800 dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-200">
                <Sparkles size={11} />
                AI: {Math.round(record.ai_confidence_score * 100)}%
              </span>
            ) : null}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {sharePath ? (
            <>
              <button
                type="button"
                onClick={onCopyLink}
                className="rounded-lg border border-dx-line px-3 py-1.5 text-xs font-semibold hover:bg-dx-subtle"
              >
                {copied ? "Đã copy link" : "Copy link"}
              </button>
              <a
                href={sharePath}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-lg border border-dx-line px-3 py-1.5 text-xs font-semibold hover:bg-dx-subtle"
              >
                Mở trang mới
              </a>
            </>
          ) : null}
        </div>
      </div>

      {/* Workflow stepper / non-linear graph */}
      {flow.supported ? (
        <div className="rounded-2xl border border-dx-line bg-dx-surface p-4">
          <TicketWorkflowStepper
            resource={resource}
            record={record}
            onNodeAction={(actionKey) => {
              if (actionKey === "maintenance") {
                onCreateMaintenance?.();
                return;
              }
              if (actionKey === "sos") {
                onEscalateSos?.();
                return;
              }
              const match = widgets.find(
                (w) =>
                  w.type === "form" &&
                  w.resource === resource &&
                  w.action !== "create" &&
                  `${w.id} ${w.title}`.toLowerCase().includes(actionKey),
              );
              if (match) onOpenAction(match);
            }}
          />
        </div>
      ) : null}

      {/* Primary actions for current lifecycle stage + secondary dropdown + 1-click bridges */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-dx-line bg-dx-subtle/40 p-3">
        <span className="mr-1 text-[11px] font-semibold uppercase tracking-wider text-dx-muted">
          Thao tác bước hiện tại:
        </span>
        {shownPrimary.map((w) => {
          const { Icon, button } = actionVisualFor(w);
          const displayTitle = localizeActionTitle(w.title, lang);
          return (
            <button
              key={w.id}
              type="button"
              onClick={() => onOpenAction(w)}
              title={w.title}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold shadow-sm ${button}`}
            >
              <Icon size={14} />
              {displayTitle}
            </button>
          );
        })}
        {onCreateMaintenance ? (
          <button
            type="button"
            onClick={onCreateMaintenance}
            title="Chuyển sang Xưởng bảo trì với thông tin tài sản và sự cố được điền sẵn"
            className="inline-flex items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-3.5 py-2 text-xs font-semibold text-sky-800 shadow-sm hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-200 dark:hover:bg-sky-950"
          >
            <Wrench size={14} />
            + Lệnh bảo trì ↗
          </button>
        ) : null}
        {onEscalateSos ? (
          <button
            type="button"
            onClick={onEscalateSos}
            title="Kích hoạt sự kiện khẩn cấp trên SynapseCity SOS với thông tin sự cố điền sẵn"
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-800 shadow-sm hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200 dark:hover:bg-amber-950"
          >
            <Siren size={14} />
            Chuyển SOS Khẩn cấp ↗
          </button>
        ) : null}
        {secondary.length > 0 ? (
          <details className="relative ml-auto">
            <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 rounded-lg border border-dx-line bg-dx-surface px-3 py-2 text-xs font-semibold text-dx-fg hover:bg-dx-subtle [&::-webkit-details-marker]:hidden">
              Thao tác khác ({secondary.length})
              <ChevronDown size={13} />
            </summary>
            <div className="absolute right-0 z-30 mt-1.5 w-60 space-y-1 rounded-xl border border-dx-line bg-dx-surface p-1.5 shadow-xl">
              {secondary.map((w) => {
                const { Icon } = actionVisualFor(w);
                const destructive = isDestructiveAction(w);
                return (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => onOpenAction(w)}
                    className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium hover:bg-dx-subtle ${destructive ? "text-rose-600 dark:text-rose-400" : "text-dx-fg"}`}
                  >
                    <Icon size={13} className={`shrink-0 ${destructive ? "text-rose-500" : "text-dx-muted"}`} />
                    <span className="truncate">{localizeActionTitle(w.title, lang)}</span>
                  </button>
                );
              })}
            </div>
          </details>
        ) : null}
      </div>

      {preReviewSlot}

      <div className="grid grid-cols-12 gap-5">
        {/* Main column */}
        <div className="col-span-12 space-y-4 lg:col-span-8">
          <div className="rounded-2xl border border-dx-line bg-dx-surface p-4">
            <h2 className="text-sm font-semibold">Mô tả</h2>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-6">
              {String(record.description ?? "").trim() || <Empty />}
            </p>
            {typeof record.location === "object" && record.location !== null ? (
              <div className="mt-3 space-y-2">
                <button
                  type="button"
                  onClick={() => mapPoint && setMapOpen(true)}
                  title={mapPoint ? "Mở popup bản đồ, focus vào vị trí này" : "Chưa có tọa độ"}
                  disabled={!mapPoint}
                  className="flex items-center gap-1.5 text-left text-xs font-semibold text-teal-700 hover:underline disabled:cursor-not-allowed disabled:opacity-50 dark:text-teal-300"
                >
                  <MapPin size={13} />
                  {String((record.location as Record<string, unknown>).address ?? record.address ?? "Xem vị trí trên bản đồ")}
                </button>
                <StructuredValue fieldKey="location" value={record.location} />
              </div>
            ) : (
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <Field label="Địa chỉ">
                  {isEmpty(record.address) ? (
                    <Empty />
                  ) : (
                    <button
                      type="button"
                      onClick={() => mapPoint && setMapOpen(true)}
                      title="Mở popup bản đồ, focus vào vị trí này"
                      className="text-left text-xs font-semibold text-teal-700 hover:underline dark:text-teal-300"
                    >
                      {String(record.address)}
                    </button>
                  )}
                </Field>
                <Field label="Tọa độ">
                  {isEmpty((record.location as Record<string, unknown> | undefined)?.coordinates) ? (
                    <Empty />
                  ) : (
                    <StructuredValue fieldKey="location" value={record.location} />
                  )}
                </Field>
              </div>
            )}
          </div>

          {/* Tracking / history */}
          <div className="rounded-2xl border border-dx-line bg-dx-surface p-4">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <MessageSquare size={14} className="text-teal-600" />
              Lịch sử & trao đổi ({comments.length})
            </h2>
            <p className="mt-1 text-xs text-dx-muted">
              Mọi chuyển trạng thái (phân công, xác nhận, khắc phục, đóng...) đều tự động ghi vào đây. Bình luận cũng là một loại tracking.
            </p>
            <div className="mt-3 space-y-3">
              {comments.length === 0 ? (
                <p className="rounded-xl border border-dashed border-dx-line p-4 text-center text-xs text-dx-muted">
                  Chưa có bình luận / nhật ký nào.
                </p>
              ) : (
                comments.map((c, idx) => {
                  const o = c as Record<string, unknown>;
                  const author = String(
                    o.author_display ?? o.user_name ?? o.user_id ?? o.author ?? o.actor ?? "Thành viên",
                  );
                  const ts = String(o.posted_at ?? o.created_at ?? o.timestamp ?? "");
                  const text = String(o.comment ?? o.message ?? o.note ?? o.text ?? o.action ?? "");
                  const sys = Boolean(o.system);
                  return (
                    <div
                      key={String(o.id ?? idx)}
                      className={
                        sys
                          ? "rounded-xl border border-teal-200 bg-teal-50/60 px-3.5 py-2.5 text-xs dark:border-teal-900 dark:bg-teal-950/30"
                          : "rounded-xl border border-dx-line bg-dx-subtle/40 px-3.5 py-2.5 text-xs"
                      }
                    >
                      <p className="font-semibold">
                        {author}{" "}
                        <span className="font-normal text-dx-muted">{ts}</span>
                        {sys ? <span className="ml-2 rounded bg-teal-600 px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">Hệ thống</span> : null}
                        {o.is_internal ? <span className="ml-2 rounded bg-slate-600 px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">Nội bộ</span> : null}
                      </p>
                      <p className="mt-1 whitespace-pre-wrap leading-5">{text || <Empty />}</p>
                    </div>
                  );
                })
              )}
            </div>

            {/* Inline comment */}
            <div className="mt-4 rounded-xl border border-dx-line p-3">
              <label className="text-xs font-semibold" htmlFor="incident-inline-comment">
                Thêm bình luận / cập nhật tiến độ
              </label>
              <textarea
                id="incident-inline-comment"
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                rows={3}
                placeholder="Ví dụ: Đội kỹ thuật đã đến kiểm tra, đang đánh giá tình trạng..."
                className="mt-2 w-full rounded-lg border border-dx-line bg-dx-surface px-3 py-2 text-sm outline-none focus:border-teal-500"
              />
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-xs text-dx-muted">
                  <input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} />
                  Ghi chú nội bộ (không hiện cho citizen)
                </label>
                <button
                  type="button"
                  disabled={!comment.trim() || sending || !commentSubmit}
                  title={!commentSubmit ? "Form bình luận chưa được bound workflow — cần publish plugin" : "Gửi bình luận"}
                  onClick={submitComment}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Send size={13} />
                  {sending ? "Đang gửi..." : "Gửi bình luận"}
                </button>
              </div>
              {error ? <p className="mt-2 text-xs text-rose-600">{error}</p> : null}
              {!commentSubmit ? (
                <p className="mt-2 text-xs text-amber-700">
                  Form bình luận chưa bound workflow — hãy publish plugin incident-desk bản mới nhất.
                </p>
              ) : null}
            </div>
          </div>
        </div>

        {/* Sidebar */}
        <div className="col-span-12 space-y-3 lg:col-span-4">
          <div className="rounded-2xl border border-teal-200/80 bg-teal-50/40 p-4 dark:border-teal-900/70 dark:bg-teal-950/20">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-1.5 text-sm font-semibold text-dx-fg">
                <MapPin size={14} className="text-teal-600" />
                Vị trí không gian (PostGIS)
              </h2>
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                <ShieldCheck size={10} />
                PDDL 1.0 · Ẩn PII
              </span>
            </div>
            <p className="mt-2 text-xs text-dx-muted">
              {mapPoint
                ? `${mapPoint.lat.toFixed(5)}° N, ${mapPoint.lng.toFixed(5)}° E${mapPoint.address ? ` — ${mapPoint.address}` : ""}`
                : String(record.address || "Chưa gắn tọa độ GIS trên bản đồ")}
            </p>
            {mapPoint ? (
              <button
                type="button"
                onClick={() => setMapOpen(true)}
                className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg bg-teal-600 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-700"
              >
                <MapPin size={13} />
                Mở bản đồ PostGIS ↗
              </button>
            ) : null}
          </div>
          <div className="rounded-2xl border border-dx-line bg-dx-surface p-4">
            <h2 className="text-sm font-semibold">Thông tin ticket</h2>
            <dl className="mt-3 space-y-3">
              {sidebarFields.map(({ key, label }) => {
                const rawVal = record[key];
                const isHexId =
                  key === "asset_id" &&
                  typeof rawVal === "string" &&
                  /^[a-f0-9]{20,}$/i.test(rawVal.trim());
                const assetName = String(
                  (record as Record<string, unknown>).asset_name ?? "",
                ).trim();
                return (
                  <div key={key} className="flex items-start justify-between gap-3 border-b border-dx-line/60 pb-2 last:border-0 last:pb-0">
                    <dt className="w-32 shrink-0 text-[11px] font-medium uppercase tracking-wide text-dx-muted">{label}</dt>
                    <dd className="min-w-0 flex-1 text-right text-xs">
                      {isEmpty(rawVal) ? (
                        <Empty />
                      ) : isHexId ? (
                        <span
                          title={String(rawVal)}
                          className="inline-flex items-center rounded-md border border-dx-line bg-dx-subtle/60 px-2 py-0.5 font-mono text-[11px] text-dx-fg"
                        >
                          {assetName || `#…${String(rawVal).slice(-6)}`}
                        </span>
                      ) : (
                        <StructuredValue fieldKey={key} value={rawVal} />
                      )}
                    </dd>
                  </div>
                );
              })}
            </dl>
          </div>
          {typeof (record as Record<string, unknown>).markdown === "string" &&
          String((record as Record<string, unknown>).markdown).trim() ? (
            <div className="rounded-2xl border border-dx-line bg-dx-surface p-4">
              <MarkdownView text={String((record as Record<string, unknown>).markdown)} />
            </div>
          ) : null}
        </div>
      </div>
      {mapPoint ? (
        <AddressMapPopup
          open={mapOpen}
          onClose={() => setMapOpen(false)}
          title={String(record.incident_number ?? record.title ?? "Vị trí sự cố")}
          lat={mapPoint.lat}
          lng={mapPoint.lng}
          address={mapPoint.address}
          isIncident
        />
      ) : null}
    </div>
  );
}
