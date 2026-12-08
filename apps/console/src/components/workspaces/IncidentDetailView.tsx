// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** Redmine-style full-page incident detail: header + sidebar + tracking + inline comment. */
import { useWorkspaceText } from "../../lib/workspace-copy";
import { useMemo, useState } from "react";
import { ArrowLeft, ChevronDown, MapPin, Pencil, ShieldCheck, Siren, Sparkles, UserCheck, Wrench } from "lucide-react";
import { safeCellText, type RuntimeWidget } from "../../lib/workspaces";
import { actionVisualFor, isDestructiveAction, localizeActionTitle, partitionRecordActions } from "./ActionStyle";
import { AddressMapPopup, extractLatLng } from "./LocationMapPopup";
import { MarkdownView } from "./CollectionViews";
import { StructuredValue } from "./StructuredFieldView";
import { TicketActivityTimeline, buildCommentSubmitValues } from "./TicketActivityTimeline";
import { TicketWorkflowStepper, resolveTicketFlow } from "./TicketWorkflowTracker";
import { WorkspaceActions } from "./WorkspaceActions";
import { workspaceFieldLabel } from "../../lib/workspace-copy";
import { useI18n } from "../../lib/i18n-context";
import { useContext } from "react";

function Empty() {
  const uiCopy = useWorkspaceText();
  return (
    <span className="rounded-md border border-dashed border-dx-line bg-dx-subtle/50 px-2 py-0.5 text-xs italic text-dx-muted">
      {uiCopy("Trống")}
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
  const uiCopy = useWorkspaceText();
  const { lang } = useI18n();
  const actions = useContext(WorkspaceActions);

  const flow = useMemo(() => resolveTicketFlow(resource, record), [resource, record]);
  const { primary: shownPrimary, secondary } = useMemo(
    () => partitionRecordActions(widgets, resource, flow, 3),
    [widgets, resource, flow],
  );

  const editWidget = useMemo(
    () => widgets.find((w) => w.type === "form" && w.resource === resource && w.id === "incident-edit"),
    [widgets, resource],
  );
  const assignWidget = useMemo(
    () => widgets.find((w) => w.type === "form" && w.resource === resource && w.id === "incident-assign"),
    [widgets, resource],
  );
  const commentWidget = useMemo(
    () =>
      widgets.find(
        (w) =>
          w.type === "form" &&
          w.resource === resource &&
          (w.id === "incident-comment" || w.id === "incident-note"),
      ),
    [widgets, resource],
  );
  const commentSubmit = commentWidget?.onSubmit;
  const allowInternalToggle = Boolean(
    commentWidget?.fields?.some((f) => f.name === "is_internal"),
  );

  const submitComment = async (text: string, isInternal: boolean) => {
    if (!text.trim() || !commentSubmit) return;
    await actions?.run(commentSubmit, {
      values: buildCommentSubmitValues(
        commentWidget?.fields,
        String(record.id ?? ""),
        text,
        isInternal,
        "incident_id",
      ),
    });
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
            {uiCopy("Quay lại danh sách")}
          </button>
          <p className="text-[11px] font-semibold uppercase tracking-[.14em] text-teal-600">
            {String(record.incident_number ?? record.incident_code ?? record.id ?? "INC")} · {workspaceFieldLabel(resource, lang)}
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
                {copied ? "Đã copy link" : uiCopy("Copy link")}
              </button>
              <a
                href={sharePath}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-lg border border-dx-line px-3 py-1.5 text-xs font-semibold hover:bg-dx-subtle"
              >
                {uiCopy("Mở trang mới")}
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
                  `${w.id} ${w.sourceTitle ?? w.title}`.toLowerCase().includes(actionKey),
              );
              if (match) onOpenAction(match);
            }}
          />
        </div>
      ) : null}

      {/* Primary actions for current lifecycle stage + secondary dropdown + 1-click bridges */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-dx-line bg-dx-subtle/40 p-3">
        <span className="mr-1 text-[11px] font-semibold uppercase tracking-wider text-dx-muted">
          {uiCopy("Thao tác bước hiện tại:")}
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
        {editWidget && !shownPrimary.some((w) => w.id === editWidget.id) ? (
          <button
            type="button"
            onClick={() => onOpenAction(editWidget)}
            title={uiCopy("Chỉnh sửa thông tin phiếu hoặc chuyển trạng thái linh hoạt")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-blue-300 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-800 shadow-sm hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-200 dark:hover:bg-blue-950"
          >
            <Pencil size={13} />
            {uiCopy("Sửa thông tin")}
          </button>
        ) : null}
        {assignWidget && !shownPrimary.some((w) => w.id === assignWidget.id) && String(record.status || "").toLowerCase() !== "closed" ? (
          <button
            type="button"
            onClick={() => onOpenAction(assignWidget)}
            title={uiCopy("Phân công hoặc chuyển giao người phụ trách")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-800 shadow-sm hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200 dark:hover:bg-indigo-950"
          >
            <UserCheck size={13} />
            {uiCopy("Chuyển giao")}
          </button>
        ) : null}
        {onCreateMaintenance ? (
          <button
            type="button"
            onClick={onCreateMaintenance}
            title={uiCopy("Chuyển sang Xưởng bảo trì với thông tin tài sản và sự cố được điền sẵn")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-3.5 py-2 text-xs font-semibold text-sky-800 shadow-sm hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-200 dark:hover:bg-sky-950"
          >
            <Wrench size={14} />
            {uiCopy("+ Lệnh bảo trì ↗")}
          </button>
        ) : null}
        {onEscalateSos ? (
          <button
            type="button"
            onClick={onEscalateSos}
            title={uiCopy("Kích hoạt sự kiện khẩn cấp trên SynapseCity SOS với thông tin sự cố điền sẵn")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-800 shadow-sm hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200 dark:hover:bg-amber-950"
          >
            <Siren size={14} />
            {uiCopy("Chuyển SOS Khẩn cấp ↗")}
          </button>
        ) : null}
        {secondary.length > 0 ? (
          <details className="relative ml-auto">
            <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 rounded-lg border border-dx-line bg-dx-surface px-3 py-2 text-xs font-semibold text-dx-fg hover:bg-dx-subtle [&::-webkit-details-marker]:hidden">
              {uiCopy("Thao tác khác (")}{secondary.length})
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
            <h2 className="text-sm font-semibold">{uiCopy("Mô tả")}</h2>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-6">
              {String(record.description ?? "").trim() || <Empty />}
            </p>
            {typeof record.location === "object" && record.location !== null ? (
              <div className="mt-3 space-y-2">
                <button
                  type="button"
                  onClick={() => mapPoint && setMapOpen(true)}
                  title={mapPoint ? uiCopy("Mở popup bản đồ, focus vào vị trí này") : uiCopy("Chưa có tọa độ")}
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
                <Field label={uiCopy("Địa chỉ")}>
                  {isEmpty(record.address) ? (
                    <Empty />
                  ) : (
                    <button
                      type="button"
                      onClick={() => mapPoint && setMapOpen(true)}
                      title={uiCopy("Mở popup bản đồ, focus vào vị trí này")}
                      className="text-left text-xs font-semibold text-teal-700 hover:underline dark:text-teal-300"
                    >
                      {String(record.address)}
                    </button>
                  )}
                </Field>
                <Field label={uiCopy("Tọa độ")}>
                  {isEmpty((record.location as Record<string, unknown> | undefined)?.coordinates) ? (
                    <Empty />
                  ) : (
                    <StructuredValue fieldKey="location" value={record.location} />
                  )}
                </Field>
              </div>
            )}
          </div>

          {/* Immutable tracking / history & comments */}
          <TicketActivityTimeline
            comments={comments}
            canComment={Boolean(commentSubmit)}
            allowInternalToggle={allowInternalToggle}
            onSubmitComment={submitComment}
            unavailableHint="Form bình luận chưa bound workflow — hãy publish plugin bản mới nhất."
          />
        </div>

        {/* Sidebar */}
        <div className="col-span-12 space-y-3 lg:col-span-4">
          <div className="rounded-2xl border border-teal-200/80 bg-teal-50/40 p-4 dark:border-teal-900/70 dark:bg-teal-950/20">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-1.5 text-sm font-semibold text-dx-fg">
                <MapPin size={14} className="text-teal-600" />
                {uiCopy("Vị trí không gian (PostGIS)")}
              </h2>
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                <ShieldCheck size={10} />
                {uiCopy("PDDL 1.0 · Ẩn PII")}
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
                {uiCopy("Mở bản đồ PostGIS ↗")}
              </button>
            ) : null}
          </div>
          <div className="rounded-2xl border border-dx-line bg-dx-surface p-4">
            <h2 className="text-sm font-semibold">{uiCopy("Thông tin ticket")}</h2>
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
