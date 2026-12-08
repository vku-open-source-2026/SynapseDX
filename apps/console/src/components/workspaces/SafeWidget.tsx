// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useWorkspaceText } from "../../lib/workspace-copy";
import { ChartWidget } from "./ChartWidget";
import { WorkspaceActions } from "./WorkspaceActions";
import { fieldInput } from "../../lib/studioActionRuntime";
import { BoundField } from "./BoundField";
import { KanbanView, TimelineView, MarkdownView } from "./CollectionViews";
/**
 * The only renderer for declarative workspace widgets. Text is always a React
 * text node (never HTML), tables only read declared columns and forms submit
 * only when the backend advertises validated write support.
 */
import {
  useContext,
  useEffect,
  useLayoutEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  BarChart3,
  Table2,
  Type as TypeIcon,
  ClipboardList,
  Send,
  Navigation,
  MousePointer2,
  PanelsTopLeft,
  ChartNoAxesColumn,
  List,
  Info,
  Gauge,
} from "lucide-react";
import { Button, Card, Skeleton } from "../ui";
import { formatNumber } from "../../lib/format";
import {
  buildWorkspacePageHref,
  formDisabledReason,
  isFormWritable,
  safeCellText,
  type RuntimeWidget,
  type WidgetData,
} from "../../lib/workspaces";
import {
  WorkspaceModules,
  WorkspaceNavigation,
  WorkspaceSectionSelect,
} from "./WorkspaceNavigation";
import {
  WorkspaceIcon,
  useWorkspaceIconPreference,
  useWorkspaceIconUserKey,
} from "./WorkspaceIcon";
import { defaultWorkspaceIcon } from "../../lib/workspaceIcons";
import { MapWidget } from "./MapWidget";
import { RecordTable } from "./RecordTable";
import { RecordSelection } from "./RecordSelection";
import { workspaceFieldLabel } from "../../lib/workspace-copy";
import { useI18n, fill } from "../../lib/i18n-context";
import { cn } from "../../lib/utils";
import { useAuthStore } from "../../stores/authStore";
import { useAdminT } from "../../lib/i18n-context";

export interface SafeWidgetProps {
  installedId?: string;
  widget: RuntimeWidget;
  data?: WidgetData;
  dataLoading?: boolean;
  dataError?: string | null;
  preview?: boolean;
  product?: string;
  formUnavailableReason?: string | null;
  onFormSubmit?: (values: Record<string, unknown>) => Promise<unknown>;
  formBusy?: boolean;
  onSpatialSearch?: (bbox: string) => void;
  onRetry?: () => void;
  retrying?: boolean;
}

const ICONS: Partial<Record<RuntimeWidget["type"], typeof TypeIcon>> = {
  text: TypeIcon,
  metric: BarChart3,
  table: Table2,
  form: ClipboardList,
  navigation: Navigation,
  button: MousePointer2,
  tabs: PanelsTopLeft,
  chart: ChartNoAxesColumn,
  list: List,
  alert: Info,
  progress: Gauge,
};

const ACTION_LABEL_KEYS = {
  create: "submitCreate",
  update: "submitUpdate",
  delete: "submitDelete",
  execute: "submitExecute",
} as const;

function WorkspaceLinkIcon({
  product,
  target,
  userKey,
  size = 14,
}: {
  product: string;
  target: string;
  userKey: string;
  size?: number;
}) {
  const fallback = defaultWorkspaceIcon(target, product);
  const { icon } = useWorkspaceIconPreference(
    userKey,
    product,
    target,
    fallback,
  );
  return <WorkspaceIcon name={icon} size={size} className="shrink-0" />;
}

function WidgetShell({
  widget,
  children,
  footer,
}: {
  widget: RuntimeWidget;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const { m } = useI18n();
  const Icon = ICONS[widget.type] ?? TypeIcon;
  const isMetric = widget.type === "metric";
  return (
    <Card
      className={cn(
        "flex flex-1 flex-col",
        isMetric ? "p-3.5" : "p-4",
        widget.width === "full" ? "sm:col-span-2" : "",
      )}
    >
      <div className={cn("flex items-start justify-between gap-2", isMetric ? "mb-1.5" : "mb-3")}>
        <h3 className={cn("flex min-w-0 items-center gap-2 font-semibold text-slate-900 dark:text-slate-100", isMetric ? "text-xs text-slate-600 dark:text-slate-300" : "text-sm")}>
          <Icon
            size={isMetric ? 14 : 16}
            className="shrink-0 text-sky-600 dark:text-sky-400"
            aria-hidden="true"
          />
          <span className="min-w-0 [overflow-wrap:anywhere]">{widget.title}</span>
        </h3>
        {widget.resource ? (
          <span
            className="h-1.5 w-1.5 rounded-full bg-indigo-400"
            title={m.workspace.connectedData}
          />
        ) : null}
      </div>
      <div className="min-w-0 flex-1">{children}</div>
      {footer ? (
        <div className="mt-3 text-[11px] text-slate-500 dark:text-slate-400">
          {footer}
        </div>
      ) : null}
    </Card>
  );
}

function WidgetFeedback({
  message,
  tone = "neutral",
}: {
  message: string;
  tone?: "neutral" | "bad";
}) {
  return (
    <p
      className={cn(
        "rounded-lg px-3 py-2 text-xs leading-5 [overflow-wrap:anywhere]",
        tone === "bad"
          ? "border border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300"
          : "border border-slate-200 bg-slate-50 text-slate-600 dark:border-[#26354d] dark:bg-[#142136] dark:text-slate-300",
      )}
    >
      {message}
    </p>
  );
}

function DataLoading({ title, className }: { title: string; className: string }) {
  const { m } = useI18n();
  return (
    <div aria-live="polite">
      <p role="status" className="sr-only">{fill(m.workspace.loadingLabel, { title })}</p>
      <Skeleton className={className} />
    </div>
  );
}

function TextWidget({ widget }: { widget: RuntimeWidget }) {
  const { m } = useI18n();
  if (!widget.text) {
    return (
      <p className="text-sm italic text-slate-400 dark:text-slate-500">
        {m.workspace.emptyTextWidget}
      </p>
    );
  }
  return (
    <p className="whitespace-pre-line break-words text-sm leading-6 text-slate-700 dark:text-slate-300">
      {widget.text}
    </p>
  );
}

function MetricWidget({
  widget,
  data,
  loading,
  error,
  preview,
}: {
  widget: RuntimeWidget;
  data?: WidgetData;
  loading?: boolean;
  error?: string | null;
  preview?: boolean;
}) {
  const { m } = useI18n();
  if (preview) {
    return (
      <div className="space-y-2">
        <p className="text-3xl font-semibold tracking-tight text-slate-300 dark:text-slate-600">
          —
        </p>
        <WidgetFeedback message={m.workspace.liveCountHint} />
      </div>
    );
  }
  if (loading) return <DataLoading title={widget.title} className="h-9 w-24" />;
  if (error)
    return <WidgetFeedback tone="bad" message={fill(m.workspace.dataUnavailable, { error })} />;
  return (
    <div>
      <p className="text-2xl font-bold tracking-tight text-slate-900 tabular-nums dark:text-slate-100">
        {formatNumber(data?.total ?? 0)}
      </p>
    </div>
  );
}

function FormWidget({
  widget,
  preview,
  unavailableReason,
  onSubmit,
  busy,
  installedId,
}: {
  widget: RuntimeWidget;
  preview?: boolean;
  unavailableReason?: string | null;
  onSubmit?: (values: Record<string, unknown>) => Promise<unknown>;
  busy?: boolean;
  installedId?: string;
}) {
  const uiCopy = useWorkspaceText();
  const { m } = useI18n();
  const t = useAdminT();
  const canOpenApprovals = useAuthStore(state => state.context?.isOrganizationAdmin === true);
  const prefix = useId();
  const pageActions = useContext(WorkspaceActions);
  const { selected } = useContext(RecordSelection);
  const fields = widget.fields ?? [];
  const writable = isFormWritable(widget);
  const editedFields = useRef(new Set<string>());
  const selectedKey = useRef<string | null>(null);
  const [values, setValues] = useState<Record<string, string>>(() => {
    const base = Object.fromEntries(
      fields.map((field) => [field.name, field.defaultValue || ""]),
    );
    if (typeof window !== "undefined" && widget.action === "create") {
      try {
        const key = `synapsedx.prefill.${widget.id}`;
        const raw = window.sessionStorage.getItem(key);
        if (raw) {
          window.sessionStorage.removeItem(key);
          const parsed = JSON.parse(raw) as Record<string, unknown>;
          for (const field of fields) {
            if (parsed[field.name] !== undefined && parsed[field.name] !== null) {
              const rawVal = parsed[field.name];
              base[field.name] =
                typeof rawVal === "object"
                  ? JSON.stringify(rawVal, null, 2)
                  : String(rawVal);
            }
          }
        }
      } catch {
        // Ignore malformed session prefill
      }
    }
    return base;
  });
  useEffect(() => {
    if (preview || !pageActions) return;
    const payload = Object.fromEntries(
      fields.map((f) => {
        try {
          return [f.name, fieldInput(f.type, values[f.name] ?? "")];
        } catch {
          return [f.name, undefined];
        }
      }),
    );
    pageActions.capture(widget.id, payload);
  }, [values, widget.id, pageActions?.capture, preview]);
  useLayoutEffect(
    () =>
      pageActions?.registerForm(widget.id, (patch) => {
        if (patch === null) editedFields.current.clear();
        else Object.keys(patch).forEach(key => editedFields.current.add(key));
        setValues((current) =>
          patch === null
            ? Object.fromEntries(
                fields.map((f) => [f.name, f.defaultValue || ""]),
              )
            : {
                ...current,
                ...Object.fromEntries(
                  Object.entries(patch)
                    .filter(([key]) => fields.some((f) => f.name === key))
                    .map(([key, value]) => [
                      key,
                      typeof value === "object"
                        ? JSON.stringify(value)
                        : String(value ?? ""),
                    ]),
                ),
              },
        );
      }),
    [pageActions?.registerForm, widget.id],
  );
  const [submitting, setSubmitting] = useState(false);
  const [saved, setSaved] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [confirmed, setConfirmed] = useState(false);
  useEffect(() => {
    if (!selected) {
      selectedKey.current = null;
      editedFields.current.clear();
      return;
    }
    if (
      selected.resource !== widget.resource ||
      widget.action === "create"
    )
      return;
    const row = selected.row;
    const key = JSON.stringify([widget.id, selected.resource, row.id, selected.widgetId, selected.actionId]);
    if (selectedKey.current !== key) editedFields.current.clear();
    selectedKey.current = key;
    setValues(current => ({
      ...current,
      ...Object.fromEntries(
        fields.map((field, index) => {
          if (editedFields.current.has(field.name)) return [field.name, current[field.name] ?? ""];
          const bound = field.selectionPath
            ? field.selectionPath.split(".").reduce<unknown>((value, key) => value && typeof value === "object" && Object.hasOwn(value, key) ? (value as Record<string, unknown>)[key] : undefined, row)
            : field.name === "record_id" || (field.type !== "file" && index === 0 && /_id$/.test(field.name))
              ? (row.id ?? (row as Record<string, unknown>)._id)
              : row[field.name];
          const transitionValue =
            field.type === "select" && field.options?.length === 1
              ? field.defaultValue ?? field.options[0]
              : undefined;
          const value = transitionValue ?? bound ?? field.defaultValue ?? "";
          return [field.name, typeof value === "object" ? JSON.stringify(value) : field.type === "date" ? String(value).slice(0, 10) : String(value)];
        }),
      ),
    }));
    setSaved(false);
    setConfirmed(false);
  }, [selected, widget.id]);
  const [error, setError] = useState<string | null>(null);
  const disabledReason = formDisabledReason(widget);
  const disabled =
    !writable || !widget.onSubmit || preview || !onSubmit || Boolean(busy);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (disabled || submitting || (widget.action === "delete" && !confirmed))
      return;
    setError(null);
    setSaved(false);

    const payload: Record<string, unknown> = {};
    for (const field of fields) {
      // System-bound IDs (incident_id/record_id) must still submit even when
      // rendered read-only/hidden — otherwise workflows reject missing IDs.
      // Other readOnly fields (asset_name, location_address, ...) are display-only.
      if (field.readOnly && field.name !== "incident_id" && field.name !== "record_id") continue;
      let raw = (values[field.name] ?? "").trim();
      // Some dataset rows expose the identifier as `_id`, and a form opened
      // from a deep link can arrive before the field state is hydrated. Fall
      // back to the selected record so generic update/delete workflows never
      // reject a valid ticket with `record_id_invalid`.
      if (
        !raw &&
        (field.name === "incident_id" || field.name === "record_id") &&
        selected?.row
      ) {
        const row = selected.row as Record<string, unknown>;
        raw = String(row.id ?? row._id ?? "").trim();
      }
      if (field.required && !raw) {
        setError(fill(m.workspace.fieldRequired, { label: field.label }));
        return;
      }
      if (!raw) continue;
      if (field.type === "checkbox") {
        payload[field.name] = raw === "true";
      } else if (field.type === "number") {
        const number = Number(raw);
        if (!Number.isFinite(number)) {
          setError(fill(m.workspace.fieldNumber, { label: field.label }));
          return;
        }
        payload[field.name] = number;
      } else {
        payload[field.name] = raw;
      }
    }

    setSubmitting(true);
    try {
      const response = await onSubmit?.(payload);
      setResult(response);
      setSaved(true);
      if (widget.action === "create" || widget.action === "execute") {
        editedFields.current.clear();
        setValues(Object.fromEntries(fields.map((field) => [field.name, field.defaultValue || ""])));
        setConfirmed(false);
      }
    } catch (failure) {
      setError(
        (failure as Error)?.message || m.workspace.createFailed,
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (fields.length === 0) {
    return (
      <WidgetFeedback message={m.workspace.formNotConfigured} />
    );
  }

  const approvalLink = new URLSearchParams();
  if (!preview && canOpenApprovals && fields.some(field => field.name === "approval_id")) {
    const route = new URLSearchParams(window.location.search);
    for (const key of ["product", "page"]) {
      const value = route.get(key);
      if (value) approvalLink.set(key, value);
    }
    if (widget.resource) approvalLink.set("entityType", widget.resource);
    if (selected?.row.id) approvalLink.set("entityId", String(selected.row.id));
    if (values.approval_id) approvalLink.set("approval", values.approval_id);
  }

  const statusMessage = preview
    ? m.workspace.formPreviewOnly
    : !writable
      ? unavailableReason || disabledReason || m.workspace.formReadOnlyFallback
      : disabled
        ? m.workspace.formCannotSubmit
        : null;

  return (
    <form onSubmit={submit} className="space-y-3" noValidate>
      {approvalLink.size > 0 && (
        <a className="text-sm underline" href={`/admin/approvals?${approvalLink}`} target="_blank" rel="noreferrer">
          {t("Mở phê duyệt", "Open approval")}
        </a>
      )}
      {statusMessage ? (
        <WidgetFeedback
          tone={!preview && !writable ? "bad" : "neutral"}
          message={statusMessage}
        />
      ) : null}
      <fieldset
        disabled={disabled || submitting}
        className="space-y-3 disabled:opacity-60"
      >
        {(() => {
          const optionalJsonSet = new Set(
            fields
              .filter((f) => f.type === "json" && !f.required)
              .map((f) => f.name),
          );
          const collapseOptionalJson = optionalJsonSet.size >= 2;
          const mainFields = collapseOptionalJson
            ? fields.filter((f) => !optionalJsonSet.has(f.name))
            : fields;
          const advancedJsonFields = collapseOptionalJson
            ? fields.filter((f) => optionalJsonSet.has(f.name))
            : [];
          const renderFieldItem = (field: (typeof fields)[number]) => {
            const id = `${prefix}-${field.name}`;
            const setValue = (next: string) => {
              editedFields.current.add(field.name);
              setValues((current) => ({ ...current, [field.name]: next }));
              setSaved(false);
            };
            const isSystemId =
              (field.name === "incident_id" || field.name === "record_id") &&
              widget.action !== "create" &&
              selected &&
              selected.resource === widget.resource;
            if (isSystemId) {
              const rowRec = selected.row as Record<string, unknown>;
              const rawId = String(rowRec.id ?? rowRec._id ?? "").trim();
              const isOpaque =
                /^[a-f0-9]{24}$/i.test(rawId) ||
                /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(rawId);
              const ticketRef =
                String(
                  rowRec["incident_number"] ??
                    rowRec["incident_code"] ??
                    rowRec["work_order_number"] ??
                    rowRec["event_code"] ??
                    rowRec["report_code"] ??
                    rowRec["plan_code"] ??
                    "",
                ).trim() ||
                String(rowRec["task_title"] ?? selected.row.title ?? selected.row.name ?? "").trim() ||
                (isOpaque ? `#…${rawId.slice(-6)}` : rawId);
              return (
                <div
                  key={JSON.stringify([field.name, selected.row.id])}
                  className="rounded-xl border border-dx-line bg-dx-subtle/50 px-3.5 py-2.5"
                >
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-dx-muted">
                    {m.workspace.processingTicket}
                  </p>
                  <p className="mt-1 truncate text-sm font-semibold text-dx-fg" title={rawId}>
                    {ticketRef}
                  </p>
                </div>
              );
            }
            return (
              <label
                key={JSON.stringify([field.name, widget.action !== "create" && selected && selected.resource === widget.resource ? selected.row.id : null])}
                htmlFor={id}
                className="block text-sm font-medium text-slate-700 dark:text-slate-200"
              >
                <span>
                  {field.label}
                  {field.required ? (
                    <span className="ml-0.5 text-red-500">*</span>
                  ) : null}
                </span>
                <div className="mt-1.5">
                  <BoundField
                    field={field}
                    id={id}
                    value={values[field.name] ?? ""}
                    onChange={setValue}
                    installedId={preview ? undefined : installedId}
                    widgetId={widget.id}
                  />
                </div>
              </label>
            );
          };
          return (
            <>
              {mainFields.map(renderFieldItem)}
              {advancedJsonFields.length > 0 ? (
                <details className="rounded-xl border border-dx-line bg-dx-subtle/30 p-3">
                  <summary className="cursor-pointer text-xs font-semibold text-dx-fg">
                    {uiCopy("Cấu hình JSON nâng cao (")}{advancedJsonFields.length} {" "}{uiCopy("trường — tuỳ chọn)")}
                  </summary>
                  <div className="mt-3 space-y-3">
                    {advancedJsonFields.map(renderFieldItem)}
                  </div>
                </details>
              ) : null}
            </>
          );
        })()}
      </fieldset>
      {widget.action === "delete" ? (
        <label className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(event) => setConfirmed(event.target.checked)}
          />
          {m.workspace.confirmDeleteLabel}
        </label>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="submit"
          variant="primary"
          disabled={
            disabled || submitting || (widget.action === "delete" && !confirmed)
          }
        >
          <Send size={14} />{" "}
          {submitting
            ? m.workspace.submittingLabel
            : saved
              ? m.workspace.submitAgain
              : m.workspace[ACTION_LABEL_KEYS[widget.action ?? "create"]]}
        </Button>
        {saved ? (
          <span
            role="status"
            className="text-xs font-medium text-emerald-700 dark:text-emerald-300"
          >
            {result?.completed
              ? m.workspace.submitSuccessSingle
              : m.workspace.submitSuccessAccepted}
          </span>
        ) : null}
      </div>
      {result?.completed && widget.action === "execute" ? (
        <ActionResult result={result.result} />
      ) : null}
      {error ? (
        <p
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300"
        >
          {error}
        </p>
      ) : null}
    </form>
  );
}

function ActionResult({ result }: { result: any }) {
  const { m, lang } = useI18n();
  if (!result) return null;
  if (typeof result.imported === "number")
    return <div role="status" className="space-y-3 rounded-xl border border-dx-line bg-dx-subtle p-4 text-sm">
      <p className="font-semibold">{m.workspace.importResults}</p>
      <dl className="grid grid-cols-3 gap-4">{[[m.workspace.importedLabel, result.imported], [m.workspace.skippedLabel, result.skipped], [m.workspace.invalidLabel, result.invalid]].map(([label, value]) =>
        <div key={label}><dt className="text-xs text-dx-muted">{label}</dt><dd className="mt-1 text-xl font-semibold">{value}</dd></div>)}</dl>
      {!!result.errors?.length && <div className="max-h-64 overflow-auto"><table className="w-full text-left text-xs"><thead><tr><th className="py-2">{m.workspace.importRowLabel}</th><th>{m.workspace.correctionNeeded}</th></tr></thead><tbody>{result.errors.map((error: any, index: number) => <tr key={index}><td className="border-t border-dx-line py-2">{error.row}</td><td className="border-t border-dx-line py-2">{String(error.message)}</td></tr>)}</tbody></table></div>}
    </div>;
  if (typeof result.file_id === "string" && typeof result.rowCount === "number")
    return <div role="status" className="rounded-xl border border-dx-line bg-dx-subtle p-4 text-sm"><p className="font-semibold">{String(result.filename || m.workspace.reportGenerated)}</p><p className="mt-1 text-dx-muted">{fill(m.workspace.reportSelectHint, { count: String(result.rowCount) })}</p></div>;
  if (typeof result.answer === "string")
    return (
      <div className="rounded-xl bg-dx-subtle p-5">
        <MarkdownView text={result.answer} />
        {result.citations?.length ? (
          <ol className="mt-4 space-y-1 text-xs text-dx-muted">
            {result.citations.map((citation: any, index: number) => (
              <li key={index}>
                [{index + 1}] {String(citation.title || citation.citation)}
              </li>
            ))}
          </ol>
        ) : null}
      </div>
    );
  if (typeof result.valid === "boolean")
    return (
      <div role="status" className="rounded-xl bg-dx-subtle p-4 text-sm">
        <p className="font-semibold">
          {result.valid ? m.workspace.formValidMsg : m.workspace.formInvalidMsg}
        </p>
        {result.errors?.map((error: string, index: number) => (
          <p key={index} className="mt-2 text-rose-600">
            {error}
          </p>
        ))}
      </div>
    );
  if (Array.isArray(result.rows)) {
    const columns = Object.keys(result.rows[0] || {}).slice(0, 20);
    return (
      <div className="max-h-96 overflow-auto rounded-xl border border-dx-line">
        <table className="w-full text-left text-xs">
          <thead>
            <tr>
              {columns.map((column) => (
                <th key={column} className="bg-dx-subtle p-3">
                  {workspaceFieldLabel(column, lang)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {result.rows.slice(0, 100).map((row: any, index: number) => (
              <tr key={index}>
                {columns.map((column) => (
                  <td key={column} className="border-t border-dx-line p-3">
                    {safeCellText(row[column])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="p-3 text-xs text-dx-muted">
          {fill(m.workspace.resultsShown, { total: String(result.total ?? result.rows.length) })}
        </p>
      </div>
    );
  }
  return null;
}

function ActionButton({
  widget,
  preview,
}: {
  widget: RuntimeWidget;
  preview?: boolean;
}) {
  const actions = useContext(WorkspaceActions);
  return (
    <WidgetShell widget={widget}>
      <Button
        variant="primary"
        disabled={preview || !actions}
        onClick={() => {
          void actions?.run(widget.onClick!).catch(() => {});
        }}
      >
        {widget.title}
      </Button>
    </WidgetShell>
  );
}

export function SafeWidget({
  installedId,
  widget,
  product = "dx",
  data,
  dataLoading,
  dataError,
  preview,
  formUnavailableReason,
  onFormSubmit,
  formBusy,
  onSpatialSearch,
  onRetry,
  retrying = false,
}: SafeWidgetProps) {
  const pageActions = useContext(WorkspaceActions);
  const allowedPages = useContext(WorkspaceNavigation);
  const allowedModules = useContext(WorkspaceModules);
  const selectSection = useContext(WorkspaceSectionSelect);
  const iconUserKey = useWorkspaceIconUserKey();
  const { m, lang } = useI18n();
  const isVi = lang === "vi";
  // Builder preview with real data: when the admin preview lane provides a
  // payload (or a load error), data widgets render through their runtime path
  // instead of the placeholder, so a preview can never lie about the query.
  const livePreview =
    preview === true &&
    (data !== undefined || Boolean(dataLoading) || Boolean(dataError));
  const links = widget.links?.filter(
    (link) =>
      preview ||
      !allowedPages ||
      (link.target.startsWith("module:") &&
        (!allowedModules || allowedModules.includes(link.target.slice(7)))) ||
      link.target.startsWith("section:") ||
      (link.target.startsWith("page:") &&
        allowedPages.includes(link.target.slice(5))),
  );
  if (widget.type === "action") return null;
  if (widget.type === "button" && widget.onClick)
    return <ActionButton widget={widget} preview={preview} />;
  if (widget.type === "code")
    return (
      <WidgetShell widget={widget}>
        <p className="rounded-xl border border-dashed border-indigo-200 bg-indigo-50 p-6 text-sm text-indigo-700">
          {m.workspace.codeCustomTitle}
          <br />
          <span className="text-xs">
            {m.workspace.codeCustomHint}
          </span>
        </p>
      </WidgetShell>
    );
  if (widget.type === "heading")
    return (
      <div className={cn("py-3", widget.width === "full" && "sm:col-span-2")}>
        <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-indigo-500">
          {m.workspace.workspaceEyebrow}
        </p>
        <h2 className="mt-1 text-2xl font-semibold tracking-tight text-dx-fg">
          {widget.title}
        </h2>
        {widget.text ? (
          <p className="mt-2 max-w-3xl text-sm leading-6 text-dx-muted">
            {widget.text}
          </p>
        ) : null}
      </div>
    );
  if (widget.type === "divider")
    return (
      <div
        className={cn(
          "flex items-center gap-3 py-4",
          widget.width === "full" && "sm:col-span-2",
        )}
      >
        <span className="text-xs font-semibold uppercase tracking-wider text-dx-muted">
          {widget.title}
        </span>
        <hr className="flex-1 border-dx-line" />
      </div>
    );
  if (widget.type === "capability")
    return (
      <WidgetFeedback message={m.workspace.legacyModuleHint} />
    );
  if (dataError && onRetry) return (
    <WidgetShell widget={widget}>
      <div className="space-y-2">
        <div role="alert"><WidgetFeedback tone="bad" message={fill(m.workspace.dataUnavailable, { error: dataError })} /></div>
        <Button type="button" onClick={onRetry} disabled={retrying}
          aria-label={`${m.workspace.retry}: ${widget.title}`}>
          {retrying ? fill(m.workspace.loadingLabel, { title: widget.title }) : m.workspace.retry}
        </Button>
      </div>
    </WidgetShell>
  );
  const navigation = ["navigation", "button", "tabs"].includes(widget.type);
  const activeSection =
    new URLSearchParams(window.location.search).get("section") ||
    new URLSearchParams(window.location.search).get("module") ||
    "tasks";
  const currentPage =
    new URLSearchParams(window.location.search).get("page") || undefined;
  const pageHref = (target: string) =>
    preview ? undefined : buildWorkspacePageHref(product, target, currentPage);

  if (widget.type === "tabs") {
    const COMMON_TAB_META: Record<string, { lane: "H" | "P" | "D" | "I"; vi: string }> = {
      "section:tasks": { lane: "H", vi: "Công việc" },
      "section:projects": { lane: "H", vi: "Dự án" },
      "section:workspace": { lane: "D", vi: "Wiki & Tri thức" },
      "section:inbox": { lane: "H", vi: "Hộp thư" },
      "section:forms": { lane: "P", vi: "Biểu mẫu & Duyệt" },
      "section:reports": { lane: "D", vi: "Báo cáo BI" },
      "section:files": { lane: "D", vi: "Hồ sơ & Tệp" },
      "section:ocr": { lane: "I", vi: "OCR Tài liệu" },
      "section:assistant": { lane: "I", vi: "Trợ lý AI" },
      "module:people": { lane: "P", vi: "Nhân sự & KPI" },
    };
    const LANE_TAB_TONE: Record<"H" | "P" | "D" | "I", string> = {
      H: "bg-indigo-100 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300",
      P: "bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300",
      D: "bg-teal-100 text-teal-800 dark:bg-teal-950/70 dark:text-teal-300",
      I: "bg-violet-100 text-violet-800 dark:bg-violet-950/70 dark:text-violet-300",
    };
    return (
      <div className="rounded-2xl border border-dx-line bg-dx-surface px-3 py-2.5 shadow-2xs">
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="text-[10px] font-semibold uppercase tracking-[.16em] text-dx-muted">
            {widget.id === "common-tools"
              ? "Điều hướng Phân hệ H-P-D-I"
              : widget.title}
          </span>
        </div>
        <nav aria-label={widget.title} className="flex flex-wrap gap-1.5">
          {links?.map((link) => {
            const href = pageHref(link.target);
            const meta = COMMON_TAB_META[link.target];
            const displayLabel = isVi && meta ? meta.vi : link.label;
            const isCurrent =
              link.target === `section:${activeSection}` ||
              link.target === `module:${activeSection}`;
            const lanePill = meta ? (
              <span
                className={cn(
                  "rounded px-1 py-0.5 text-[9px] font-bold leading-none",
                  LANE_TAB_TONE[meta.lane],
                )}
              >
                {meta.lane}
              </span>
            ) : null;
            if (preview || (!href && !link.actionId)) {
              return (
                <span
                  key={link.target}
                  aria-disabled="true"
                  tabIndex={-1}
                  title={
                    preview
                      ? m.workspace.previewNavDisabled
                      : fill(m.workspace.navUnavailable, { target: displayLabel })
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-dx-line bg-dx-subtle px-3 py-1.5 text-xs font-medium text-dx-fg opacity-60"
                >
                  {lanePill}
                  <WorkspaceLinkIcon product={product} target={link.target} userKey={iconUserKey} />
                  {displayLabel}
                </span>
              );
            }
            if (!href && link.actionId) {
              return (
                <button
                  key={link.target}
                  type="button"
                  onClick={() => {
                    void pageActions?.run(link.actionId!).catch(() => {});
                  }}
                  title={fill(m.workspace.runLabel, { label: displayLabel })}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-dx-line bg-dx-subtle px-3 py-1.5 text-xs font-medium text-dx-fg transition hover:border-teal-400"
                >
                  {lanePill}
                  <WorkspaceLinkIcon product={product} target={link.target} userKey={iconUserKey} />
                  {displayLabel}
                </button>
              );
            }
            return (
              <a
                key={link.target}
                href={href as string}
                title={fill(m.workspace.openPageHint, { label: displayLabel })}
                aria-current={isCurrent ? "page" : undefined}
                onClick={(e) => {
                  if (
                    e.ctrlKey ||
                    e.metaKey ||
                    e.shiftKey ||
                    e.altKey ||
                    e.button !== 0
                  ) {
                    return;
                  }
                  if (link.target.startsWith("section:") && selectSection) {
                    e.preventDefault();
                    selectSection(link.target.slice(8));
                    return;
                  }
                  if (link.actionId && pageActions) {
                    e.preventDefault();
                    void pageActions.run(link.actionId).catch(() => {
                      if (href) window.location.assign(href);
                    });
                  }
                }}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition",
                  isCurrent
                    ? "border-teal-500 bg-teal-50 text-teal-800 shadow-2xs dark:border-teal-500 dark:bg-teal-950/60 dark:text-teal-200"
                    : "border-dx-line bg-dx-subtle/70 text-dx-fg hover:border-teal-400 hover:bg-dx-surface",
                )}
              >
                {lanePill}
                <WorkspaceLinkIcon product={product} target={link.target} userKey={iconUserKey} />
                {displayLabel}
              </a>
            );
          })}
        </nav>
      </div>
    );
  }

  return (
    <WidgetShell widget={widget}>
      {navigation ? (
        <nav
          aria-label={widget.title}
          className="flex flex-wrap gap-2"
        >
          {links?.map((link) => {
            const href = pageHref(link.target);
            if (preview || (!href && !link.actionId)) {
              return (
                <span
                  key={link.target}
                  aria-disabled="true"
                  tabIndex={-1}
                  title={
                    preview
                      ? m.workspace.previewNavDisabled
                      : fill(m.workspace.navUnavailable, { target: link.target })
                  }
                  className={cn(
                    "inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition",
                    "border border-dx-line bg-dx-subtle text-dx-fg opacity-60",
                  )}
                >
                  <WorkspaceLinkIcon
                    product={product}
                    target={link.target}
                    userKey={iconUserKey}
                  />
                  {link.label}
                </span>
              );
            }
            if (!href && link.actionId) {
              return (
                <button
                  key={link.target}
                  type="button"
                  onClick={() => {
                    void pageActions?.run(link.actionId!).catch(() => {});
                  }}
                  title={fill(m.workspace.runLabel, { label: link.label })}
                  className={cn(
                    "inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition",
                    widget.type === "button"
                      ? "bg-indigo-600 text-white hover:bg-indigo-500"
                      : "border border-dx-line bg-dx-subtle text-dx-fg hover:border-indigo-400",
                  )}
                >
                  <WorkspaceLinkIcon
                    product={product}
                    target={link.target}
                    userKey={iconUserKey}
                  />
                  {link.label}
                </button>
              );
            }
            return (
            <a
              key={link.target}
              href={href as string}
              title={fill(m.workspace.openPageHint, { label: link.label })}
              onClick={(e) => {
                // Allow Ctrl/Cmd+click, middle-click and long-press context
                // menu so every LCDP page link is a real copyable URL.
                if (
                  e.ctrlKey ||
                  e.metaKey ||
                  e.shiftKey ||
                  e.altKey ||
                  e.button !== 0
                ) {
                  return;
                }
                if (link.actionId && pageActions) {
                  e.preventDefault();
                  void pageActions.run(link.actionId).catch(() => {
                    // If the governed action is unavailable (e.g. role
                    // filtered), fall back to the plain shareable page URL.
                    if (href) window.location.assign(href);
                  });
                  return;
                }
                // No governed action: LCDP page links still navigate as plain
                // shareable URLs so Studio pages work without extra wiring.
              }}
              aria-current={
                link.target === `section:${activeSection}` ? "page" : undefined
              }
              className={cn(
                "inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition",
                link.target === `section:${activeSection}` &&
                  "ring-2 ring-teal-500 text-teal-700 dark:text-teal-300",
                widget.type === "button"
                  ? "bg-indigo-600 text-white hover:bg-indigo-500"
                  : "border border-dx-line bg-dx-subtle text-dx-fg hover:border-indigo-400",
              )}
            >
              <WorkspaceLinkIcon
                product={product}
                target={link.target}
                userKey={iconUserKey}
              />
              {link.label}
            </a>
            );
          })}
        </nav>
      ) : null}
      {widget.type === "alert" ? (
        <div
          role="note"
          className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200"
        >
          {widget.text}
        </div>
      ) : null}
      {widget.type === "progress" ? (
        <div>
          <div className="mb-2 text-right text-2xl font-semibold tabular-nums">
            {widget.value ?? 0}%
          </div>
          <progress
            className="h-2 w-full overflow-hidden rounded-full accent-indigo-500"
            max={100}
            value={widget.value ?? 0}
            aria-label={widget.title}
          />
        </div>
      ) : null}
      {widget.type === "chart" ? (
        dataError ? (
          <WidgetFeedback tone="bad" message={dataError} />
        ) : dataLoading ? (
          <DataLoading title={widget.title} className="h-64 w-full" />
        ) : (
          <ChartWidget widget={widget} data={data} preview={preview && !livePreview} />
        )
      ) : null}
      {widget.type === "list" ? (
        <RecordTable
          widget={widget}
          data={data}
          loading={dataLoading}
          error={dataError}
          preview={preview && !livePreview}
        />
      ) : null}
      {widget.type === "markdown" ? (
        <MarkdownView text={widget.text || ""} />
      ) : null}
      {widget.type === "kanban" ? (
        dataError ? (
          <WidgetFeedback tone="bad" message={dataError} />
        ) : dataLoading ? (
          <DataLoading title={widget.title} className="h-48 w-full" />
        ) : (
          <KanbanView widget={widget} data={data} />
        )
      ) : null}
      {widget.type === "timeline" ? (
        dataError ? (
          <WidgetFeedback tone="bad" message={dataError} />
        ) : dataLoading ? (
          <DataLoading title={widget.title} className="h-48 w-full" />
        ) : (
          <TimelineView widget={widget} data={data} />
        )
      ) : null}
      {widget.type === "text" ? <TextWidget widget={widget} /> : null}
      {widget.type === "metric" ? (
        <MetricWidget
          widget={widget}
          data={data}
          loading={dataLoading}
          error={dataError}
          preview={preview && !livePreview}
        />
      ) : null}
      {widget.type === "map" ? (
        dataLoading ? (
          <DataLoading title={widget.title} className="h-96 w-full" />
        ) : dataError ? (
          <WidgetFeedback tone="bad" message={dataError} />
        ) : (
          <MapWidget
            widget={widget}
            data={data}
            preview={preview && !livePreview}
            onSpatialSearch={onSpatialSearch}
            onRetry={onRetry}
          />
        )
      ) : null}
      {widget.type === "table" ? (
        <RecordTable
          widget={widget}
          data={data}
          loading={dataLoading}
          error={dataError}
          preview={preview && !livePreview}
        />
      ) : null}
      {widget.type === "form" ? (
        <FormWidget
          widget={widget}
          preview={preview}
          unavailableReason={formUnavailableReason}
          onSubmit={onFormSubmit}
          busy={formBusy}
          installedId={installedId}
        />
      ) : null}
    </WidgetShell>
  );
}
