// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** Generic Redmine-style full-page detail for wiki / iot / tasks / etc. No raw IDs. */
import { useContext, useMemo, useState } from "react";
import { ArrowLeft, ArrowUpRight, ChevronDown, Cpu, MapPin, Pencil, UserCheck } from "lucide-react";
import { safeCellText, type RuntimeWidget } from "../../lib/workspaces";
import { actionVisualFor, isDestructiveAction, localizeActionTitle, partitionRecordActions } from "./ActionStyle";
import { AddressMapPopup, extractLatLng } from "./LocationMapPopup";
import { StructuredValue } from "./StructuredFieldView";
import { MarkdownView } from "./CollectionViews";
import { TicketActivityTimeline } from "./TicketActivityTimeline";
import { TicketWorkflowStepper, resolveTicketFlow } from "./TicketWorkflowTracker";
import { WorkspaceActions } from "./WorkspaceActions";
import { formatFieldLabel } from "../../lib/lcdpFormat";
import { Esp32FirmwareDialog } from "./Esp32FirmwareDialog";

function Empty() {
  return (
    <span className="rounded-md border border-dashed border-dx-line bg-dx-subtle/50 px-2 py-0.5 text-xs italic text-dx-muted">
      Trống
    </span>
  );
}

function isEmpty(v: unknown) {
  return v === null || v === undefined || v === "";
}

const HIDE_KEYS = new Set([
  "id",
  "record_id",
  "incident_id",
  "task_id",
  "project_id",
  "file_id",
  "user_id",
  "assigned_to_id",
  "assigned_to_name",
  "version",
  "tenant",
  "workspaceid",
  "workspace_id",
  "comments",
  "internal_comments",
]);

function friendlyTitle(record: Record<string, unknown>): string {
  const rec = record as Record<string, unknown>;
  return (
    safeCellText(
      rec.title ??
        rec.name ??
        rec.task_title ??
        rec.event_code ??
        rec.work_order_number ??
        rec.report_code ??
        rec.plan_code ??
        rec.incident_number ??
        rec.id,
    ).trim() || "Chi tiết"
  );
}

export interface LifecycleLinkAction {
  id: string;
  label: string;
  title?: string;
  onClick: () => void;
}

export function GenericDetailView({
  record,
  resource,
  widgets,
  onBack,
  onOpenAction,
  sharePath,
  onCopyLink,
  copied,
  preReviewSlot,
  lifecycleLinks,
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
  lifecycleLinks?: LifecycleLinkAction[];
}) {
  const actions = useContext(WorkspaceActions);
  const flow = useMemo(() => resolveTicketFlow(resource, record), [resource, record]);
  const { primary: shownPrimary, secondary } = useMemo(
    () => partitionRecordActions(widgets, resource, flow, 3),
    [widgets, resource, flow],
  );
  const editWidget = useMemo(
    () =>
      widgets.find(
        (w) =>
          w.type === "form" &&
          w.resource === resource &&
          w.action !== "create" &&
          (w.id.endsWith("-edit") || w.id.includes("edit")),
      ),
    [widgets, resource],
  );
  const assignWidget = useMemo(
    () =>
      widgets.find(
        (w) =>
          w.type === "form" &&
          w.resource === resource &&
          w.action !== "create" &&
          w.id.includes("assign"),
      ),
    [widgets, resource],
  );
  const commentWidget = useMemo(
    () =>
      widgets.find(
        (w) =>
          w.type === "form" &&
          w.resource === resource &&
          w.action !== "create" &&
          (w.id.includes("comment") || w.id.includes("note")),
      ),
    [widgets, resource],
  );
  const comments = Array.isArray(record.comments) ? (record.comments as unknown[]) : [];
  const showTimeline = resource === "maintenance" || comments.length > 0 || Boolean(commentWidget);
  const allowInternalToggle = Boolean(commentWidget?.fields?.some((f) => f.name === "is_internal"));
  const submitComment = async (text: string, isInternal: boolean) => {
    if (!text.trim() || !commentWidget?.onSubmit) return;
    const fields = commentWidget.fields || [];
    const idField = fields.find((f) =>
      ["work_order_id", "incident_id", "record_id"].includes(f.name),
    )?.name || "work_order_id";
    const textField = fields.find((f) => ["comment", "notes", "note"].includes(f.name))?.name || "comment";
    await actions?.run(commentWidget.onSubmit, {
      values: {
        [idField]: String(record.id ?? ""),
        [textField]: text.trim(),
        ...(allowInternalToggle ? { is_internal: isInternal } : {}),
      },
    });
  };

  const entries = Object.entries(record).filter(([k]) => !HIDE_KEYS.has(k.toLowerCase()));
  const badges = entries.filter(([k, v]) =>
    ["status", "state", "severity", "priority", "category", "stage"].includes(k.toLowerCase()) && typeof v !== "object",
  );
  const mainText =
    typeof record.description === "string" && record.description.trim()
      ? record.description
      : typeof record.markdown === "string" && record.markdown.trim()
        ? null
        : null;

  const mapPoint = useMemo(() => extractLatLng(record), [record]);
  const [mapOpen, setMapOpen] = useState(false);
  const [firmwareOpen, setFirmwareOpen] = useState(false);

  return (
    <div className="space-y-5">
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
            {formatFieldLabel(resource)}
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-dx-fg">{friendlyTitle(record)}</h1>
          {badges.length ? (
            <div className="mt-2 flex flex-wrap gap-2">
              {badges.map(([k, v]) => (
                <StructuredValue key={k} fieldKey={k} value={v} />
              ))}
            </div>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2">
          {sharePath ? (
            <>
              <button type="button" onClick={onCopyLink} className="rounded-lg border border-dx-line px-3 py-1.5 text-xs font-semibold hover:bg-dx-subtle">
                {copied ? "Đã copy link" : "Copy link"}
              </button>
              <a href={sharePath} target="_blank" rel="noopener noreferrer" className="rounded-lg border border-dx-line px-3 py-1.5 text-xs font-semibold hover:bg-dx-subtle">
                Mở trang mới
              </a>
            </>
          ) : null}
        </div>
      </div>

      {flow.supported ? (
        <div className="rounded-2xl border border-dx-line bg-dx-surface p-4">
          <TicketWorkflowStepper
            resource={resource}
            record={record}
            onNodeAction={(actionKey) => {
              const bridge = lifecycleLinks?.find((l) => l.id.includes(actionKey));
              if (bridge) {
                bridge.onClick();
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

      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-dx-line bg-dx-subtle/40 p-3">
        <span className="mr-1 text-[11px] font-semibold uppercase tracking-wider text-dx-muted">
          {flow.supported ? "Thao tác bước hiện tại:" : "Thao tác:"}
        </span>
        {shownPrimary.map((w) => {
          const { Icon, button } = actionVisualFor(w);
          return (
            <button key={w.id} type="button" onClick={() => onOpenAction(w)} title={w.title} className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold shadow-sm ${button}`}>
              <Icon size={14} />
              {localizeActionTitle(w.title, "vi")}
            </button>
          );
        })}
        {editWidget && !shownPrimary.some((w) => w.id === editWidget.id) ? (
          <button
            type="button"
            onClick={() => onOpenAction(editWidget)}
            title={editWidget.title}
            className="inline-flex items-center gap-1.5 rounded-lg border border-blue-300 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-800 shadow-sm hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-200 dark:hover:bg-blue-950"
          >
            <Pencil size={13} />
            Sửa thông tin
          </button>
        ) : null}
        {assignWidget && !shownPrimary.some((w) => w.id === assignWidget.id) && !["completed", "cancelled", "closed"].includes(String(record.status || "").toLowerCase()) ? (
          <button
            type="button"
            onClick={() => onOpenAction(assignWidget)}
            title={assignWidget.title}
            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-800 shadow-sm hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200 dark:hover:bg-indigo-950"
          >
            <UserCheck size={13} />
            Chuyển giao
          </button>
        ) : null}
        {lifecycleLinks?.map((link) => (
          <button
            key={link.id}
            type="button"
            onClick={link.onClick}
            title={link.title}
            className="inline-flex items-center gap-1 rounded-lg border border-sky-300 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-800 shadow-sm hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-200 dark:hover:bg-sky-950"
          >
            {link.label}
            <ArrowUpRight size={13} />
          </button>
        ))}
        {resource === "iot" ? (
          <button
            type="button"
            onClick={() => setFirmwareOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-teal-700"
          >
            <Cpu size={14} />
            Xuất code ESP32
          </button>
        ) : null}
        {secondary.length > 0 ? (
          <details className="relative ml-auto">
            <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 rounded-lg border border-dx-line bg-dx-surface px-3 py-2 text-xs font-semibold text-dx-fg hover:bg-dx-subtle [&::-webkit-details-marker]:hidden">
              Thao tác khác ({secondary.length})
              <ChevronDown size={13} />
            </summary>
            <div className="absolute right-0 z-30 mt-1.5 w-64 space-y-1 rounded-xl border border-dx-line bg-dx-surface p-1.5 shadow-xl">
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
                    <span className="truncate">{localizeActionTitle(w.title, "vi")}</span>
                  </button>
                );
              })}
            </div>
          </details>
        ) : null}
        {!shownPrimary.length && !secondary.length && !lifecycleLinks?.length && resource !== "iot" ? (
          <span className="text-xs text-dx-muted">Không có thao tác khả dụng.</span>
        ) : null}
      </div>

      {preReviewSlot}

      <div className="grid grid-cols-12 gap-5">
        <div className="col-span-12 space-y-4 lg:col-span-8">
          {mainText ? (
            <div className="rounded-2xl border border-dx-line bg-dx-surface p-4">
              <h2 className="text-sm font-semibold">Mô tả</h2>
              <p className="mt-2 whitespace-pre-wrap text-sm leading-6">{isEmpty(mainText) ? <Empty /> : String(mainText)}</p>
            </div>
          ) : null}
          {typeof record.markdown === "string" && record.markdown.trim() ? (
            <div className="rounded-2xl border border-dx-line bg-dx-surface p-4">
              <h2 className="text-sm font-semibold">Nội dung</h2>
              <div className="mt-2"><MarkdownView text={String(record.markdown)} /></div>
            </div>
          ) : null}
          <div className="rounded-2xl border border-dx-line bg-dx-surface p-4">
            <h2 className="text-sm font-semibold">Chi tiết</h2>
            <dl className="mt-3 grid gap-3 sm:grid-cols-2">
              {entries
                .filter(([k]) => !["description", "markdown", "title", "name", "status", "severity", "category", "priority"].includes(k.toLowerCase()))
                .map(([k, v]) => (
                  <div key={k} className="rounded-xl border border-dx-line/80 bg-dx-surface px-3.5 py-2.5">
                    <dt className="text-[10px] font-semibold uppercase tracking-wider text-dx-muted">{formatFieldLabel(k)}</dt>
                    <dd className="mt-1.5">{isEmpty(v) ? <Empty /> : <StructuredValue fieldKey={k} value={v} />}</dd>
                  </div>
                ))}
            </dl>
          </div>
          {showTimeline ? (
            <TicketActivityTimeline
              comments={comments}
              canComment={Boolean(commentWidget?.onSubmit)}
              allowInternalToggle={allowInternalToggle}
              onSubmitComment={submitComment}
              unavailableHint="Form ghi chú chưa được gắn workflow — hãy publish plugin bản mới nhất."
            />
          ) : null}
        </div>
        <div className="col-span-12 space-y-3 lg:col-span-4">
          <div className="rounded-2xl border border-dx-line bg-dx-surface p-4">
            <h2 className="text-sm font-semibold">Thông tin</h2>
            {mapPoint ? (
              <button
                type="button"
                onClick={() => setMapOpen(true)}
                title="Mở popup bản đồ, focus vào vị trí này"
                className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg bg-teal-600 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-700"
              >
                <MapPin size={13} />
                Xem vị trí trên bản đồ
              </button>
            ) : null}
            <dl className="mt-3 space-y-3">
              {([
                "event_code",
                "work_order_number",
                "priority",
                "severity",
                "status",
                "assigned_to",
                "assignee",
                "technician",
                "assigned_resource_unit_id",
                "asset_id",
                "scheduled_date",
                "updated_at",
                "created_at",
              ] as const).map((k) => {
                if (!(k in record)) return null;
                return (
                  <div key={k} className="flex items-start justify-between gap-3 border-b border-dx-line/60 pb-2 last:border-0 last:pb-0">
                    <dt className="w-32 shrink-0 text-[11px] font-medium uppercase tracking-wide text-dx-muted">{formatFieldLabel(k)}</dt>
                    <dd className="min-w-0 flex-1 text-right text-xs">{isEmpty(record[k]) ? <Empty /> : <StructuredValue fieldKey={k} value={record[k]} />}</dd>
                  </div>
                );
              })}
            </dl>
          </div>
        </div>
      </div>
      <Esp32FirmwareDialog
        open={firmwareOpen}
        onClose={() => setFirmwareOpen(false)}
        record={record}
      />
      {mapPoint ? (
        <AddressMapPopup
          open={mapOpen}
          onClose={() => setMapOpen(false)}
          title={friendlyTitle(record)}
          lat={mapPoint.lat}
          lng={mapPoint.lng}
          address={mapPoint.address}
          isIncident={String(resource).toLowerCase().includes("incident")}
        />
      ) : null}
    </div>
  );
}
