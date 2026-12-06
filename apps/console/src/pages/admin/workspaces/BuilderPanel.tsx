// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import {
  ACTION_EVENTS,
  ACTION_DATA_TYPES,
  actionGovernanceErrors,
  materializeActions,
} from "../../../lib/studioActions";
import { createPortal } from "react-dom";
import { STARTER_ACTION } from "../../../lib/studioActionRuntime";
const ActionEditor = lazy(() =>
  import("./ActionEditor").then((m) => ({ default: m.ActionEditor })),
);
import { lazy, Suspense } from "react";
import { STARTER_CODE } from "../../../lib/studioCode";
const CodeStudio = lazy(() =>
  import("./CodeStudio").then((module) => ({ default: module.CodeStudio })),
);
// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/**
 * Visual low-code plugin builder. Everything is declarative: widgets are added
 * from a fixed safe palette, reordered, configured against catalog keys, and
 * previewed. No JSON editor is required and no schema value is ever executed.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  Copy,
  History,
  Download,
  FileJson,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
} from "lucide-react";
import {
  FORM_FIELD_PRESETS,
  RESOURCE_COLUMN_SUGGESTIONS,
  STUDIO_BLUEPRINTS,
  instantiateBlueprint,
} from "./StudioBlueprints";
import {
  Button,
  Card,
  ConfirmDialog,
  Field,
  EmptyState,
  Skeleton,
  SmallButton,
  inputClassName,
  selectClassName,
} from "../../../components/ui";
import { formatApiError } from "../../../lib/httpClient";
import { Modal, ModalError } from "../../../components/Modal";
import {
  VisualDesigner,
  COMPONENTS,
} from "../../../components/workspaces/VisualDesigner";
import { MODULE_CATALOG } from "../../../components/workspaces/CapabilityModule";
import { commonTemplateForSection } from "../../../lib/commonTemplate";
import { SafeWidget } from "../../../components/workspaces/SafeWidget";
import { toast } from "../../../stores/toastStore";
import { formatEnumLabel } from "../../../lib/lcdpFormat";
import { relativeTime } from "../../../lib/format";
import {
  CAPABILITY_MODULES,
  DATA_WIDGETS,
  FIELD_TYPES,
  NAV_WIDGETS,
  TEXT_WIDGETS,
  buildWorkspacePageHref,
  canAddWidget,
  catalogActionTypes,
  catalogMutation,
  catalogResources,
  catalogRoles,
  catalogUnavailableActions,
  catalogWidgetTypes,
  exportBundleFileName,
  isSafeWorkflowArtifactId,
  moveItem,
  nextWidgetId,
  parsePluginBundle,
  slugify,
  toWriteWidget,
  validatePluginDraft,
  validateWidget,
  type PluginBundle,
  type PluginRevisionSummary,
  type ValidationIssue,
  type WorkspaceCatalog,
  type WorkspaceField,
  type WorkspaceFormAction,
  type WorkspaceOrgReadiness,
  type WorkspacePlugin,
  type WorkspaceProduct,
  type WorkspaceWidget,
  type WorkspaceWidgetType,
} from "../../../lib/workspaces";
import {
  buildPluginBundle,
  createPlugin,
  deletePlugin,
  duplicatePlugin,
  exportPluginBundle,
  fetchPluginPreviewData,
  fetchPluginRevisions,
  fetchWorkflowArtifacts,
  importPluginBundle,
  importPluginBundles,
  publishPlugin,
  restorePluginRevision,
  unpublishPlugin,
  updatePlugin,
  type PluginBulkImportResult,
} from "../../../lib/workspacesApi";
import type { WorkflowArtifactSummary } from "../../../lib/workspaces";

/** One file selected in the import dialog, parsed locally before any upload. */
interface ImportCandidate {
  fileName: string;
  bundle: PluginBundle | null;
  issues: ValidationIssue[];
}

interface BuilderPanelProps {
  requestedPluginId?: string;
  onSelected?: (id: string) => void;
  product: WorkspaceProduct;
  catalog: WorkspaceCatalog | null;
  plugins: WorkspacePlugin[];
  loading: boolean;
  onChanged: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}

interface BuildArtifact {
  pluginName: string;
  version: number;
  repository: string;
  path: string;
  checksum: string;
  filename: string;
}

const WIDGET_LABELS = Object.fromEntries(
  COMPONENTS.map((item) => [item.type, item.label]),
) as Record<WorkspaceWidgetType, string>;

function clonePlugin(plugin: WorkspacePlugin): WorkspacePlugin {
  return JSON.parse(JSON.stringify(plugin)) as WorkspacePlugin;
}

function snapshotOf(plugin: WorkspacePlugin): string {
  return JSON.stringify({
    name: plugin.name,
    slug: plugin.slug,
    audience: plugin.audience,
    roles: plugin.roles,
    widgets: plugin.widgets,
  });
}

function errorText(error: unknown): string {
  return formatApiError(error, "The capability service refused the request.");
}

function downloadJson(filename: string, value: unknown): void {
  const blob = new Blob([JSON.stringify(value, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

function defaultWidget(
  type: WorkspaceWidgetType,
  existing: string[],
  resources: string[],
): WorkspaceWidget {
  const widget: WorkspaceWidget = {
    id: nextWidgetId(type, existing),
    type,
    title: `New ${WIDGET_LABELS[type].toLowerCase()}`,
    width: "half",
  };
  if (TEXT_WIDGETS.includes(type)) widget.text = "";
  if (NAV_WIDGETS.includes(type))
    widget.links = [{ label: "Tasks", target: "module:tasks" }];
  if (type === "capability") {
    widget.module = "tasks";
    widget.width = "full";
  }
  if (type === "action") widget.operation = structuredClone(STARTER_ACTION);
  if (type === "code") {
    widget.code = structuredClone(STARTER_CODE);
    widget.width = "full";
  }
  if (type === "progress") widget.value = 50;
  if (type === "heading" || type === "divider" || NAV_WIDGETS.includes(type))
    widget.width = "full";
  if (DATA_WIDGETS.includes(type)) {
    if (resources[0]) widget.resource = resources[0];
  }
  if (["table", "chart", "list", "map", "kanban", "timeline"].includes(type))
    widget.columns = type === "chart" ? ["name", "value"] : ["id"];
  if (type === "kanban") {
    widget.width = "full";
    widget.columns = ["title", "status", "assignee"];
    widget.groupBy = "status";
    widget.groups = ["todo", "doing", "done"];
  }
  if (type === "timeline") {
    widget.width = "full";
    widget.columns = ["title", "createdAt"];
  }
  if (type === "map") {
    widget.width = "full";
    widget.columns = [
      "id",
      "name",
      "title",
      "status",
      "latitude",
      "longitude",
      "geometry",
      "location",
      "current_location",
    ];
  }
  if (type === "form") {
    widget.action = "create";
    widget.fields = [{ name: "notes", label: "Notes", type: "textarea" }];
  }
  return widget;
}

function Issues({
  issues,
  max = 8,
}: {
  issues: ValidationIssue[];
  max?: number;
}) {
  if (issues.length === 0) return null;
  return (
    <ul
      role="alert"
      className="space-y-1 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300"
    >
      {issues.slice(0, max).map((issue, index) => (
        <li key={`${issue.path}-${index}`}>
          {issue.path ? <span className="font-mono">{issue.path}</span> : null}
          {issue.path ? ": " : ""}
          {issue.message}
        </li>
      ))}
      {issues.length > max ? (
        <li>…and {issues.length - max} more issue(s).</li>
      ) : null}
    </ul>
  );
}

function NavTargetField({
  index,
  value,
  plugins,
  sections,
  product,
  draftSlug,
  onChange,
}: {
  index: number;
  value: string;
  plugins: WorkspacePlugin[];
  sections: string[];
  product: WorkspaceProduct;
  draftSlug: string;
  onChange: (next: string) => void;
}) {
  const href = buildWorkspacePageHref(product, value, draftSlug || undefined);
  const options = useMemo(() => {
    const items: { value: string; label: string }[] = [];
    for (const plugin of plugins) {
      if (plugin.slug) items.push({ value: `page:${plugin.slug}`, label: `Page: ${plugin.slug}` });
    }
    for (const section of sections) {
      items.push({ value: `section:${section}`, label: `Section: ${section}` });
    }
    for (const module of CAPABILITY_MODULES) {
      items.push({ value: `module:${module}`, label: `Module: ${module}` });
    }
    return items;
  }, [plugins, sections]);
  return (
    <div className="space-y-1.5">
      <input
        aria-label={`Link ${index + 1} destination`}
        className={inputClassName}
        value={value}
        placeholder="section:tasks or page:my-page"
        onChange={(event) => onChange(event.target.value)}
      />
      <select
        aria-label={`Insert target for link ${index + 1}`}
        className={selectClassName}
        value=""
        onChange={(event) => {
          if (event.target.value) onChange(event.target.value);
        }}
      >
        <option value="">Insert target…</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {value ? (
        href ? (
          <p className="break-all font-mono text-[11px] text-slate-500 dark:text-slate-400">
            {href}
          </p>
        ) : (
          <p role="alert" className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
            Unknown target — check the page slug, section id or module name.
          </p>
        )
      ) : null}
    </div>
  );
}

function WidgetEditor({
  widget,
  widgets,
  index,
  resources,
  artifacts,
  artifactsError,
  formExecutionReady,
  formExecutionRequirement,
  actions,
  orgReadiness,
  unavailableActions,
  plugins,
  product,
  draftSlug,
  onChange,
  onAutoWire,
}: {
  widget: WorkspaceWidget;
  widgets: WorkspaceWidget[];
  index: number;
  resources: string[];
  artifacts: WorkflowArtifactSummary[];
  artifactsError: string | null;
  formExecutionReady: boolean;
  formExecutionRequirement?: string;
  actions: WorkspaceFormAction[];
  orgReadiness?: WorkspaceOrgReadiness;
  /** Catalog-declared capability actions this deployment cannot execute. */
  unavailableActions: WorkspaceFormAction[];
  plugins: WorkspacePlugin[];
  product: WorkspaceProduct;
  draftSlug: string;
  onChange: (patch: Partial<WorkspaceWidget>) => void;
  onAutoWire?: () => void;
}) {
  const [inspectorTab, setInspectorTab] = useState<"content" | "events" | "layout">("content");
  const [columnsText, setColumnsText] = useState(
    (widget.columns ?? []).join(", "),
  );

  useEffect(() => {
    setColumnsText((widget.columns ?? []).join(", "));
  }, [widget.id, widget.columns]);

  const issues = validateWidget(widget, index);
  const draftSections = useMemo(
    () =>
      [
        ...new Set(
          widgets
            .map((item) => item.section)
            .filter((value): value is string => Boolean(value)),
        ),
      ],
    [widgets],
  );
  const boundArtifact = widget.workflowArtifactId
    ? artifacts.find((artifact) => artifact.id === widget.workflowArtifactId)
    : undefined;

  const updateField = (fieldIndex: number, patch: Partial<WorkspaceField>) => {
    const fields = (widget.fields ?? []).map((field, current) =>
      current === fieldIndex ? { ...field, ...patch } : field,
    );
    onChange({ fields });
  };
  const moveField = (from: number, to: number) => {
    const fields = [...(widget.fields ?? [])];
    if (to < 0 || to >= fields.length || from === to) return;
    const [moved] = fields.splice(from, 1);
    fields.splice(to, 0, moved);
    onChange({ fields });
  };
  const duplicateField = (fieldIndex: number) => {
    const fields = [...(widget.fields ?? [])];
    if (fields.length >= 30) return;
    const source = fields[fieldIndex];
    const names = new Set(fields.map((field) => field.name));
    let name = `${String(source.name).replace(/(_copy\d*)$/, "")}_copy`;
    for (let attempt = 2; names.has(name); attempt += 1)
      name = `${String(source.name).replace(/(_copy\d*)$/, "")}_copy${attempt}`;
    fields.splice(fieldIndex + 1, 0, {
      ...JSON.parse(JSON.stringify(source)),
      name,
      label: `${String(source.label).slice(0, 190)} copy`,
    });
    onChange({ fields });
  };

  if (widget.type === "action")
    return (
      <Suspense fallback={<p>Loading action editor…</p>}>
        <ActionEditor widget={widget} widgets={widgets} onChange={onChange} />
      </Suspense>
    );

  const isDataType = [
    "metric",
    "table",
    "chart",
    "list",
    "map",
    "kanban",
    "timeline",
  ].includes(widget.type);
  const isColumnType = ["table", "chart", "list", "map", "kanban", "timeline"].includes(
    widget.type,
  );
  const suggestedColumns =
    widget.resource && RESOURCE_COLUMN_SUGGESTIONS[widget.resource]
      ? RESOURCE_COLUMN_SUGGESTIONS[widget.resource]
      : [];
  const currentColumns = widget.columns ?? [];

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 rounded-xl border border-dx-line bg-dx-subtle p-1 text-[11px] font-semibold">
        {(
          [
            { id: "content", label: "Dữ liệu" },
            { id: "events", label: "Sự kiện" },
            { id: "layout", label: "Bố cục" },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setInspectorTab(t.id)}
            className={`rounded-lg px-2 py-1.5 transition ${
              inspectorTab === t.id
                ? "bg-dx-surface text-dx-fg shadow-2xs"
                : "text-dx-muted hover:text-dx-fg"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {inspectorTab === "layout" ? (
        <div className="space-y-3">
          <Field label="Widget title" required>
            <input
              className={inputClassName}
              value={widget.title}
              maxLength={200}
              onChange={(event) => onChange({ title: event.target.value })}
            />
          </Field>
          <Field label="Width">
            <div className="grid grid-cols-4 gap-1.5">
              {(
                [
                  { id: "quarter", label: "1/4" },
                  { id: "third", label: "1/3" },
                  { id: "half", label: "1/2" },
                  { id: "full", label: "Full" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChange({ width: opt.id })}
                  className={`rounded-lg border px-2 py-1.5 text-xs font-semibold transition ${
                    (widget.width ?? "half") === opt.id
                      ? "border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-200"
                      : "border-dx-line bg-dx-surface text-dx-muted hover:text-dx-fg"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </Field>
          <Field
            label="Section"
            help="Widgets with the same section id appear together. Leave blank to appear in every section."
          >
            <input
              aria-label="Widget section"
              className={inputClassName}
              value={widget.section || ""}
              placeholder="tasks"
              onChange={(event) =>
                onChange({ section: event.target.value || undefined })
              }
            />
          </Field>
          {widget.type === "form" ? (
            <Field label="Form display">
              <select
                className={selectClassName}
                value={widget.presentation || "dialog"}
                onChange={(event) =>
                  onChange({
                    presentation: event.target.value as "inline" | "dialog",
                  })
                }
              >
                <option value="dialog">Action dialog</option>
                <option value="inline">Inline on page</option>
              </select>
            </Field>
          ) : null}
          {widget.type === "kanban" ? (
            <>
              <Field label="Group field">
                <input
                  className={inputClassName}
                  value={widget.groupBy || ""}
                  onChange={(event) =>
                    onChange({ groupBy: event.target.value || undefined })
                  }
                />
              </Field>
              <Field
                label="Group values"
                help="Comma-separated status values in display order."
              >
                <input
                  className={inputClassName}
                  value={widget.groups?.join(", ") || ""}
                  onChange={(event) =>
                    onChange({
                      groups: event.target.value
                        .split(",")
                        .map((value) => value.trim())
                        .filter(Boolean),
                    })
                  }
                />
              </Field>
              <Field
                label="Update form id"
                help="Dragging submits this page’s authorized update form. It must declare record_id and the group field."
              >
                <input
                  className={inputClassName}
                  value={widget.updateForm || ""}
                  onChange={(event) =>
                    onChange({ updateForm: event.target.value || undefined })
                  }
                />
              </Field>
            </>
          ) : null}
          {widget.type === "progress" ? (
            <Field label="Progress (%)">
              <input
                className={inputClassName}
                type="number"
                min={0}
                max={100}
                value={widget.value ?? 0}
                onChange={(event) =>
                  onChange({ value: Number(event.target.value) })
                }
              />
            </Field>
          ) : null}
        </div>
      ) : null}

      {inspectorTab === "content" ? (
        <>
          <div className="grid gap-2.5">
            <Field label="Widget title" required>
              <input
                className={inputClassName}
                value={widget.title}
                maxLength={200}
                onChange={(event) => onChange({ title: event.target.value })}
              />
            </Field>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-dx-muted">Kích thước:</span>
              <div className="flex gap-1">
                {(
                  [
                    { id: "quarter", label: "1/4" },
                    { id: "third", label: "1/3" },
                    { id: "half", label: "1/2" },
                    { id: "full", label: "Full" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChange({ width: opt.id })}
                    className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold transition ${
                      (widget.width ?? "half") === opt.id
                        ? "border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-200"
                        : "border-dx-line bg-dx-surface text-dx-muted hover:text-dx-fg"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {TEXT_WIDGETS.includes(widget.type) ? (
            <Field
              label="Plain text"
              help="No HTML, JavaScript, eval or URLs. Line breaks are preserved."
            >
              <textarea
                className={`${inputClassName} min-h-[120px]`}
                value={widget.text ?? ""}
                maxLength={4000}
                onChange={(event) => onChange({ text: event.target.value })}
              />
            </Field>
          ) : null}

          {isDataType ? (
            <Field
              label="Catalog resource"
              required
              help="Only resource keys are stored. The browser never receives a product URL or dataset id."
            >
              <select
                className={selectClassName}
                value={widget.resource ?? ""}
                onChange={(event) => {
                  const nextRes = event.target.value || undefined;
                  const nextSuggested =
                    nextRes && isColumnType
                      ? RESOURCE_COLUMN_SUGGESTIONS[nextRes]
                      : undefined;
                  onChange({
                    resource: nextRes,
                    ...(nextRes !== "commonTasks" && widget.taskDecisionEnabled !== undefined
                      ? { taskDecisionEnabled: undefined }
                      : {}),
                    ...(nextRes?.startsWith("common")
                      ? { workflowArtifactId: undefined }
                      : {}),
                    ...(nextSuggested &&
                    (currentColumns.length === 0 ||
                      (currentColumns.length === 1 && currentColumns[0] === "id"))
                      ? { columns: nextSuggested }
                      : {}),
                  });
                }}
              >
                <option value="">Choose a resource</option>
                {resources.map((resource) => (
                  <option key={resource} value={resource}>
                    {resource}
                  </option>
                ))}
              </select>
            </Field>
          ) : null}

          {widget.type === "kanban" && widget.resource === "commonTasks" ? (
            <label className="flex items-center gap-2 text-sm font-medium text-dx-fg">
              <input
                type="checkbox"
                checked={widget.taskDecisionEnabled !== false}
                onChange={(event) => onChange({ taskDecisionEnabled: event.target.checked ? undefined : false })}
              />
              Hiện nút điều phối công việc
            </label>
          ) : null}

          {isColumnType ? (
            <div className="space-y-2">
              <Field
                label="Columns"
                help="Comma-separated field names or toggle suggestions below."
              >
                <input
                  className={inputClassName}
                  value={columnsText}
                  placeholder="id, status, updatedAt"
                  onChange={(event) => {
                    const next = event.target.value;
                    setColumnsText(next);
                    const columns = next
                      .split(",")
                      .map((column) => column.trim())
                      .filter(Boolean);
                    onChange({ columns });
                  }}
                />
              </Field>
              {suggestedColumns.length > 0 ? (
                <div className="flex flex-wrap gap-1">
                  {suggestedColumns.map((col) => {
                    const activeCol = currentColumns.includes(col);
                    return (
                      <button
                        key={col}
                        type="button"
                        onClick={() => {
                          const next = activeCol
                            ? currentColumns.filter((c) => c !== col)
                            : [...currentColumns.filter((c) => c !== "id"), col];
                          if (next.length > 0) {
                            onChange({ columns: next });
                            setColumnsText(next.join(", "));
                          }
                        }}
                        className={`rounded-md border px-1.5 py-0.5 font-mono text-[10px] transition ${
                          activeCol
                            ? "border-teal-500 bg-teal-50 text-teal-800 dark:bg-teal-950/60 dark:text-teal-200"
                            : "border-dx-line bg-dx-surface text-dx-muted hover:text-dx-fg"
                        }`}
                      >
                        {activeCol ? "✓ " : "+ "}
                        {col}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
          ) : null}
        </>
      ) : null}

      {inspectorTab === "events" && widget.type !== "code" ? (
        <div className="space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/30 p-3 dark:border-indigo-900/60 dark:bg-indigo-950/20">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold">Declared widget events</p>
            {onAutoWire ? (
              <button
                type="button"
                onClick={onAutoWire}
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2 py-1 text-[10px] font-semibold text-white hover:bg-indigo-500"
              >
                <Sparkles size={11} /> Auto-wire
              </button>
            ) : null}
          </div>
          {ACTION_EVENTS.filter((event) =>
            event === "onLoad"
              ? ACTION_DATA_TYPES.includes(widget.type)
              : event === "onSubmit"
                ? widget.type === "form"
                : event === "onClick"
                  ? widget.type === "button"
                  : event === "onChange"
                    ? widget.type === "kanban"
                    : ["table", "list", "map", "kanban", "timeline"].includes(
                        widget.type,
                      ),
          ).map((event) => (
            <Field
              key={event}
              label={event}
              help={
                event === "onRowClick"
                  ? "Row click opens the shareable details dialog (`?record=&resource=&widget=`) — no extra wiring needed; assign an inspect action only to override."
                  : undefined
              }
            >
              <select
                aria-label={`Widget ${event}`}
                className={selectClassName}
                value={widget[event] || ""}
                onChange={(e) =>
                  onChange({
                    [event]: e.target.value || undefined,
                    ...(event === "onClick" && e.target.value
                      ? { links: undefined }
                      : {}),
                  })
                }
              >
                <option value="">Disabled · choose an action</option>
                {widgets
                  .filter(
                    (w) =>
                      w.type === "action" &&
                      (event === "onLoad"
                        ? (w.operation?.kind === "query" &&
                            w.operation.target === widget.id) ||
                          (w.operation?.kind === "function" &&
                            w.operation.inputs.includes(widget.id) &&
                            !w.operation.actions.length)
                        : event === "onSubmit"
                          ? w.operation?.target === widget.id &&
                            w.operation.kind === (widget.action || "create")
                          : event === "onChange"
                            ? w.operation?.kind === "update" &&
                              w.operation.target === widget.updateForm
                            : event === "onRowClick"
                              ? w.operation?.kind === "showRecord" &&
                                w.operation.target === widget.id
                              : event === "onExport"
                                ? w.operation?.kind === "export" &&
                                  w.operation.target === widget.id
                                : true),
                  )
                  .map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.title} · {w.operation?.kind}
                    </option>
                  ))}
              </select>
            </Field>
          ))}
          <p className="text-[10px] text-dx-muted">
            Bấm Auto-wire hoặc tạo action trong panel Actions bên trái.
          </p>
        </div>
      ) : null}

      {inspectorTab === "content" ? (
        <>
      {widget.type === "chart" && (
        <>
          <Field label="Chart type">
            <select
              className={selectClassName}
              value={widget.chartType || "bar"}
              onChange={(e) =>
                onChange({
                  chartType: e.target.value as WorkspaceWidget["chartType"],
                })
              }
            >
              {["bar", "line", "area", "pie", "donut"].map((t) => (
                <option key={t} value={t}>
                  {formatEnumLabel(t)}
                </option>
              ))}
            </select>
          </Field>
          <Field
            label="Aggregate loaded records"
            help="First column is the category. Other columns are numeric series. Aggregation applies to the loaded query page."
          >
            <select
              className={selectClassName}
              value={widget.aggregation || "none"}
              onChange={(e) =>
                onChange({
                  aggregation: e.target.value as WorkspaceWidget["aggregation"],
                })
              }
            >
              {["none", "count", "sum", "average"].map((t) => (
                <option key={t} value={t}>
                  {formatEnumLabel(t)}
                </option>
              ))}
            </select>
          </Field>
        </>
      )}
      {widget.type === "code" ? (
        <Suspense fallback={<p>Loading code editor…</p>}>
          <CodeStudio
            key={widget.id}
            widget={widget}
            widgets={widgets}
            onChange={onChange}
          />
        </Suspense>
      ) : null}
      {widget.type === "capability" ? (
        <Field label="H-P-D-I capability">
          <select
            className={selectClassName}
            value={widget.module ?? "tasks"}
            onChange={(event) => onChange({ module: event.target.value })}
          >
            {MODULE_CATALOG.map((item) => (
              <option key={item.id} value={item.id}>
                {item.lane} · {item.label}
              </option>
            ))}
          </select>
        </Field>
      ) : null}
      {widget.type === "progress" ? (
        <Field label="Progress (%)">
          <input
            className={inputClassName}
            type="number"
            min={0}
            max={100}
            value={widget.value ?? 0}
            onChange={(event) =>
              onChange({ value: Number(event.target.value) })
            }
          />
        </Field>
      ) : null}
      {NAV_WIDGETS.includes(widget.type) && !widget.onClick ? (
        <div className="space-y-3">
          <p className="text-xs text-dx-muted">
            Link to a section, page slug or capability module.
          </p>
          {(widget.links ?? []).map((link, index) => (
            <div
              key={index}
              className="space-y-2 rounded-lg border border-dx-line p-2"
            >
              <input
                aria-label={`Link ${index + 1} label`}
                className={inputClassName}
                maxLength={80}
                value={link.label}
                onChange={(event) =>
                  onChange({
                    links: widget.links?.map((item, i) =>
                      i === index
                        ? { ...item, label: event.target.value }
                        : item,
                    ),
                  })
                }
              />
              <NavTargetField
                index={index}
                value={link.target}
                plugins={plugins}
                sections={draftSections}
                product={product}
                draftSlug={draftSlug}
                onChange={(next) =>
                  onChange({
                    links: widget.links?.map((item, i) =>
                      i === index ? { ...item, target: next } : item,
                    ),
                  })
                }
              />
              <select
                aria-label={`Choose capability for link ${index + 1}`}
                className={selectClassName}
                value={
                  link.target.startsWith("module:") ? link.target.slice(7) : ""
                }
                onChange={(event) => {
                  if (event.target.value)
                    onChange({
                      links: widget.links?.map((item, i) =>
                        i === index
                          ? { ...item, target: `module:${event.target.value}` }
                          : item,
                      ),
                    });
                }}
              >
                <option value="">Choose capability…</option>
                {MODULE_CATALOG.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
              <Field label="Navigation action">
                <select
                  aria-label={`Link ${index + 1} action`}
                  className={selectClassName}
                  value={link.actionId || ""}
                  onChange={(e) =>
                    onChange({
                      links: widget.links?.map((item, i) =>
                        i === index
                          ? {
                              ...item,
                              actionId: e.target.value || undefined,
                              target:
                                widgets.find((w) => w.id === e.target.value)
                                  ?.operation?.destination || item.target,
                            }
                          : item,
                      ),
                    })
                  }
                >
                  <option value="">Choose a created action</option>
                  {widgets
                    .filter(
                      (w) =>
                        w.type === "action" && w.operation?.kind === "navigate",
                    )
                    .map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.title} · {w.operation?.destination}
                      </option>
                    ))}
                </select>
              </Field>
              <SmallButton
                type="button"
                onClick={() =>
                  onChange({
                    links: widget.links?.filter((_, i) => i !== index),
                  })
                }
              >
                Remove link
              </SmallButton>
            </div>
          ))}
          <Button
            variant="ghost"
            disabled={(widget.links?.length ?? 0) >= 12}
            onClick={() =>
              onChange({
                links: [
                  ...(widget.links ?? []),
                  { label: "New link", target: "module:tasks" },
                ],
              })
            }
          >
            <Plus size={14} /> Add link
          </Button>
        </div>
      ) : null}

      {widget.type === "form" ? (
        <div className="space-y-3">
          {!widget.resource?.startsWith("common") &&
          (!formExecutionReady || (orgReadiness && !orgReadiness.ready)) ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-800 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-300">
              <p className="font-semibold">
                Form execution is currently unavailable.
              </p>
              {!formExecutionReady ? (
                <p>
                  {formExecutionRequirement ||
                    "The capability service reports the global execution gate is closed."}
                </p>
              ) : null}
              {orgReadiness && !orgReadiness.ready ? (
                <p>
                  {orgReadiness.requirement}
                  {orgReadiness.reason ? ` (${orgReadiness.reason})` : ""}
                </p>
              ) : null}
            </div>
          ) : null}
          <Field
            label="Declared action"
            help="The bound workflow performs the operation. The action is declarative metadata for the product workflow."
          >
            <select
              className={selectClassName}
              value={widget.action ?? "create"}
              onChange={(event) =>
                onChange({
                  action: event.target.value as WorkspaceWidget["action"],
                })
              }
            >
              {actions.map((action) => (
                <option key={action} value={action}>
                  {action}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Catalog resource" required>
            <select
              className={selectClassName}
              value={widget.resource ?? ""}
              onChange={(event) =>
                onChange({
                  resource: event.target.value || undefined,
                  ...(event.target.value.startsWith("common")
                    ? { workflowArtifactId: undefined }
                    : {}),
                })
              }
            >
              <option value="">Choose a resource</option>
              {resources.map((resource) => (
                <option key={resource} value={resource}>
                  {resource}
                </option>
              ))}
            </select>
          </Field>

          {widget.resource?.startsWith("common") ? (
            <>
              <p className="rounded-lg bg-teal-50 p-3 text-xs leading-5 text-teal-800 dark:bg-teal-950 dark:text-teal-200">
                Bound to the Common capability. Actions use the member’s app
                permissions.
              </p>
              {unavailableActions.includes(
                (widget.action ?? "create") as WorkspaceFormAction,
              ) ? (
                <div
                  role="note"
                  className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-800 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-300"
                >
                  <p className="font-semibold">
                    This action is unavailable on this deployment.
                  </p>
                  <p>
                    The bound capability operation needs the agent runtime,
                    which is not configured here. The published form stays
                    read-only and submits are refused with reason{" "}
                    <span className="font-mono">capability_unavailable</span>{" "}
                    until a real runtime is configured.
                  </p>
                </div>
              ) : null}
            </>
          ) : (
            <>
              <Field
                label="Bound workflow artifact"
                help="Form values are sent only to this same-organization workflow. Unbound forms stay read-only in the member workspace."
              >
                <select
                  className={selectClassName}
                  value={widget.workflowArtifactId ?? ""}
                  onChange={(event) =>
                    onChange({
                      workflowArtifactId: event.target.value || undefined,
                    })
                  }
                >
                  <option value="">Unbound (read-only)</option>
                  {widget.workflowArtifactId && !boundArtifact ? (
                    <option value={widget.workflowArtifactId}>
                      {widget.workflowArtifactId} (not in the current list)
                    </option>
                  ) : null}
                  {artifacts.map((artifact) => (
                    <option key={artifact.id} value={artifact.id}>
                      {artifact.name}
                      {artifact.active ? "" : " (inactive)"}
                      {artifact.syncState && artifact.syncState !== "ready"
                        ? ` (${artifact.syncState})`
                        : ""}{" "}
                      · {artifact.id}
                    </option>
                  ))}
                </select>
              </Field>

              <Field
                label="Artifact id"
                help="Selection or direct input. The capability service verifies same-organization ownership before execution."
              >
                <input
                  className={inputClassName}
                  value={widget.workflowArtifactId ?? ""}
                  placeholder="artifact id"
                  onChange={(event) =>
                    onChange({
                      workflowArtifactId: event.target.value || undefined,
                    })
                  }
                />
              </Field>
              {widget.workflowArtifactId &&
              isSafeWorkflowArtifactId(widget.workflowArtifactId) ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-200 bg-sky-50/70 px-3 py-2 text-xs dark:border-sky-900 dark:bg-sky-950/40">
                  <span className="truncate font-medium text-sky-900 dark:text-sky-200">
                    {boundArtifact?.name ?? widget.workflowArtifactId}
                  </span>
                  <a
                    href="/admin/workflows"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex shrink-0 items-center gap-1 font-semibold text-sky-700 hover:underline dark:text-sky-300"
                  >
                    Xem đồ thị Workflow (DAG) ↗
                  </a>
                </div>
              ) : null}

              {artifactsError ? (
                <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-300">
                  Workflow artifacts could not be listed: {artifactsError}. You
                  can paste an artifact id; execution stays server-validated.
                </p>
              ) : null}
              {boundArtifact && !boundArtifact.active ? (
                <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-300">
                  This artifact is inactive. Execution may be refused by the
                  workflow capability.
                </p>
              ) : null}
              {boundArtifact &&
              boundArtifact.syncState &&
              boundArtifact.syncState !== "ready" ? (
                <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-300">
                  This artifact sync state is{" "}
                  <span className="font-mono">{boundArtifact.syncState}</span>.
                  Reconcile it in{" "}
                  <a
                    className="font-semibold underline underline-offset-2"
                    href="/admin/workflows"
                  >
                    Workflows
                  </a>{" "}
                  before publishing or execution.
                </p>
              ) : null}
              {widget.workflowArtifactId &&
              !isSafeWorkflowArtifactId(widget.workflowArtifactId) ? (
                <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300">
                  Artifact id must be 8–120 letters, digits, underscores or
                  hyphens.
                </p>
              ) : null}
            </>
          )}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Declared fields
              </p>
              <SmallButton
                type="button"
                onClick={() =>
                  onChange({
                    fields: [
                      ...(widget.fields ?? []),
                      {
                        name: `field${(widget.fields?.length ?? 0) + 1}`,
                        label: "New field",
                        type: "text",
                      },
                    ],
                  })
                }
                disabled={(widget.fields?.length ?? 0) >= 30}
              >
                <Plus size={13} /> Add field
              </SmallButton>
            </div>
            <div className="mb-2 flex flex-wrap gap-1">
              {FORM_FIELD_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  disabled={(widget.fields?.length ?? 0) >= 30}
                  onClick={() => {
                    const currentFields = widget.fields ?? [];
                    const candidate = preset.create(currentFields.length + 1);
                    const used = new Set(currentFields.map((f) => f.name));
                    let nextName = candidate.name;
                    let n = 2;
                    while (used.has(nextName)) nextName = `${candidate.name}_${n++}`;
                    onChange({
                      fields: [...currentFields, { ...candidate, name: nextName }],
                    });
                  }}
                  className="rounded-md border border-dx-line bg-dx-subtle/70 px-1.5 py-0.5 text-[10px] font-medium text-dx-muted transition hover:border-indigo-400 hover:text-dx-fg disabled:opacity-50"
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <div className="space-y-2">
              {(widget.fields ?? []).map((field, fieldIndex) => (
                <div
                  key={fieldIndex}
                  className="space-y-2 rounded-xl border border-slate-200 bg-dx-subtle/30 p-2.5 dark:border-[#26354d]"
                >
                  <div className="grid grid-cols-2 gap-1.5">
                    <input
                      className={`${inputClassName} py-1 text-xs`}
                      value={field.name}
                      placeholder="name"
                      maxLength={64}
                      onChange={(event) =>
                        updateField(fieldIndex, { name: event.target.value })
                      }
                    />
                    <input
                      className={`${inputClassName} py-1 text-xs`}
                      value={field.label}
                      placeholder="Label"
                      maxLength={200}
                      onChange={(event) =>
                        updateField(fieldIndex, { label: event.target.value })
                      }
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <select
                      className={`${selectClassName} min-w-[110px] flex-1 py-1 text-xs`}
                      value={field.type}
                      onChange={(event) =>
                        updateField(fieldIndex, {
                          type: event.target.value as WorkspaceField["type"],
                          ...(event.target.value !== "json" ? { editor: undefined } : {}),
                          ...(event.target.value !== "file" ? { uploadAction: undefined, accept: undefined, maxBytes: undefined } : { defaultValue: undefined }),
                          ...(event.target.value !== "select"
                            ? { options: undefined, optionsResource: undefined, optionRole: undefined, optionStatus: undefined }
                            : {}),
                        })
                      }
                    >
                      {FIELD_TYPES.map((type) => (
                        <option key={type} value={type}>
                          {type}
                        </option>
                      ))}
                    </select>
                    <label className="flex shrink-0 items-center gap-1 text-xs text-slate-600 dark:text-slate-300">
                      <input
                        type="checkbox"
                        checked={field.required === true}
                        onChange={(event) =>
                          updateField(fieldIndex, {
                            required: event.target.checked,
                          })
                        }
                      />
                      Req.
                    </label>
                    <div className="ml-auto flex items-center gap-0.5">
                      <SmallButton
                        type="button"
                        variant="ghost"
                        aria-label={`Move field ${field.label} up`}
                        disabled={fieldIndex === 0}
                        onClick={() => moveField(fieldIndex, fieldIndex - 1)}
                      >
                        <ArrowUp size={13} />
                      </SmallButton>
                      <SmallButton
                        type="button"
                        variant="ghost"
                        aria-label={`Move field ${field.label} down`}
                        disabled={fieldIndex === (widget.fields?.length ?? 0) - 1}
                        onClick={() => moveField(fieldIndex, fieldIndex + 1)}
                      >
                        <ArrowDown size={13} />
                      </SmallButton>
                      <SmallButton
                        type="button"
                        variant="ghost"
                        aria-label={`Duplicate field ${field.label}`}
                        disabled={(widget.fields?.length ?? 0) >= 30}
                        onClick={() => duplicateField(fieldIndex)}
                      >
                        <Copy size={13} />
                      </SmallButton>
                      <SmallButton
                        type="button"
                        variant="danger"
                        aria-label={`Remove field ${field.label}`}
                        onClick={() =>
                          onChange({
                            fields: (widget.fields ?? []).filter(
                              (_, current) => current !== fieldIndex,
                            ),
                          })
                        }
                      >
                        <Trash2 size={13} />
                      </SmallButton>
                    </div>
                  </div>
                  <div className="space-y-2">
                    {field.type === "json" && (
                      <label className="block text-xs text-dx-muted">
                        Editor
                        <select
                          aria-label={`Editor for ${field.label}`}
                          className={selectClassName + " mt-1"}
                          value={field.editor || "json"}
                          onChange={(e) =>
                            updateField(fieldIndex, {
                              editor: e.target.value as WorkspaceField["editor"],
                            })
                          }
                        >
                          <option value="json">JSON</option>
                          <option value="schema">Form schema designer</option>
                          <option value="query">Report query builder</option>
                          <option value="geometry">Map geometry editor</option>
                        </select>
                      </label>
                    )}
                    {field.type === "file" && (
                      <>
                        <select
                          aria-label={`Upload action for ${field.label}`}
                          className={selectClassName}
                          value={field.uploadAction || ""}
                          onChange={(e) =>
                            updateField(fieldIndex, {
                              uploadAction: e.target.value || undefined,
                            })
                          }
                        >
                          <option value="">Choose upload action</option>
                          {widgets
                            .filter(
                              (w) =>
                                w.type === "action" &&
                                w.operation?.kind === "upload" &&
                                w.operation.target === widget.id &&
                                w.operation.source === field.name,
                            )
                            .map((w) => (
                              <option key={w.id} value={w.id}>
                                {w.title}
                              </option>
                            ))}
                        </select>
                        <input
                          aria-label={`Accepted MIME types for ${field.label}`}
                          className={inputClassName}
                          placeholder="image/*,application/pdf,text/csv"
                          value={field.accept || ""}
                          onChange={(e) =>
                            updateField(fieldIndex, {
                              accept: e.target.value || undefined,
                            })
                          }
                        />
                        <input
                          aria-label={`File size limit for ${field.label}`}
                          className={inputClassName}
                          type="number"
                          min={1}
                          max={20971520}
                          placeholder="10485760 bytes"
                          value={field.maxBytes || ""}
                          onChange={(e) =>
                            updateField(fieldIndex, {
                              maxBytes: Number(e.target.value) || undefined,
                            })
                          }
                        />
                      </>
                    )}

                    {field.type === "select" ? (
                      <>
                        <input
                          aria-label={`Options for ${field.label}`}
                          className={inputClassName}
                          placeholder="Options, separated, by commas"
                          value={field.options?.join(", ") || ""}
                          onChange={(event) =>
                            updateField(fieldIndex, {
                              options: event.target.value
                                .split(",")
                                .map((value) => value.trim())
                                .filter(Boolean),
                            })
                          }
                        />
                        <select
                          aria-label={`Reference for ${field.label}`}
                          className={selectClassName}
                          value={field.optionsResource || ""}
                          onChange={(event) =>
                            updateField(fieldIndex, {
                              optionsResource: event.target.value || undefined,
                            })
                          }
                        >
                          <option value="">Static options only</option>
                          {resources.map((resource) => (
                            <option key={resource}>{resource}</option>
                          ))}
                        </select>
                        {field.optionsResource && (
                          <div className="grid grid-cols-2 gap-1.5">
                            <input
                              aria-label={`Allowed roles for ${field.label}`}
                              className={inputClassName}
                              placeholder="Role: technician"
                              value={field.optionRole || ""}
                              onChange={(e) =>
                                updateField(fieldIndex, {
                                  optionRole: e.target.value || undefined,
                                })
                              }
                            />
                            <input
                              aria-label={`Allowed status for ${field.label}`}
                              className={inputClassName}
                              placeholder="Status: active"
                              value={field.optionStatus || ""}
                              onChange={(e) =>
                                updateField(fieldIndex, {
                                  optionStatus: e.target.value || undefined,
                                })
                              }
                            />
                          </div>
                        )}
                        {field.optionsResource && (
                          <select
                            aria-label={`Reference query for ${field.label}`}
                            className={selectClassName}
                            value={field.optionsAction || ""}
                            onChange={(e) =>
                              updateField(fieldIndex, {
                                optionsAction: e.target.value || undefined,
                              })
                            }
                          >
                            <option value="">
                              Choose a reference query action
                            </option>
                            {widgets
                              .filter(
                                (w) =>
                                  w.type === "action" &&
                                  w.operation?.kind === "query" &&
                                  w.operation.target === widget.id &&
                                  w.operation.source === field.optionsResource,
                              )
                              .map((w) => (
                                <option key={w.id} value={w.id}>
                                  {w.title}
                                </option>
                              ))}
                          </select>
                        )}
                      </>
                    ) : null}

                    <details className="rounded-lg border border-dx-line/70 bg-dx-surface/60 px-2 py-1">
                      <summary className="cursor-pointer text-[11px] font-medium text-dx-muted">
                        Mặc định &amp; Ánh xạ bản ghi
                      </summary>
                      <div className="mt-2 space-y-1.5 pb-1">
                        <label className="block text-[11px] text-dx-muted">
                          Selected record field
                          <input
                            aria-label={`Selected record field for ${field.label}`}
                            className={inputClassName + " mt-1"}
                            placeholder={field.name}
                            value={field.selectionPath || ""}
                            onChange={(e) =>
                              updateField(fieldIndex, {
                                selectionPath: e.target.value || undefined,
                              })
                            }
                          />
                        </label>
                        <input
                          aria-label={`Default for ${field.label}`}
                          className={inputClassName}
                          placeholder="Default value (optional)"
                          value={field.defaultValue || ""}
                          onChange={(event) =>
                            updateField(fieldIndex, {
                              defaultValue: event.target.value || undefined,
                            })
                          }
                        />
                      </div>
                    </details>
                  </div>
                </div>
              ))}
              {(widget.fields?.length ?? 0) === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Add at least one declared field.
                </p>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
        </>
      ) : null}

      <p className="text-[11px] text-slate-500 dark:text-slate-400">
        {widget.type === "form"
          ? widget.resource?.startsWith("common")
            ? "Actions use app-scoped capability permissions. Only declared fields are submitted."
            : "Execution runs the bound workflow through Tier 1. Only declared fields are submitted."
          : "Data is read through the DX runtime endpoint, never through the Tier-3 product API."}
      </p>
      <Issues issues={issues} max={4} />
    </div>
  );
}

export function BuilderPanel({
  requestedPluginId,
  onSelected,
  product,
  catalog,
  plugins,
  loading,
  onChanged,
  onDirtyChange,
}: BuilderPanelProps) {
  const [librarySearch, setLibrarySearch] = useState("");
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [header, setHeader] = useState<HTMLElement | null>(null);
  useEffect(() => {
    setHeader(document.getElementById("workspace-studio-controls"));
  }, []);
  const [draft, setDraft] = useState<WorkspacePlugin | null>(null);
  const [baseline, setBaseline] = useState("");
  const [selectedWidgetId, setSelectedWidgetId] = useState<string | null>(null);
  const [issues, setIssues] = useState<ValidationIssue[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [past, setPast] = useState<WorkspacePlugin[]>([]);
  const [future, setFuture] = useState<WorkspacePlugin[]>([]);
  const lastEdit = useRef(0);
  const [template, setTemplate] = useState("blank");
  const [preview, setPreview] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newSlug, setNewSlug] = useState("");
  const [newSlugTouched, setNewSlugTouched] = useState(false);
  const [newAudience, setNewAudience] = useState<"admin" | "member">("member");
  const [importOpen, setImportOpen] = useState(false);
  const [importQueue, setImportQueue] = useState<ImportCandidate[]>([]);
  const [importIssues, setImportIssues] = useState<ValidationIssue[]>([]);
  const [importError, setImportError] = useState<string | null>(null);
  const [bulkResult, setBulkResult] = useState<PluginBulkImportResult | null>(
    null,
  );
  const [buildArtifact, setBuildArtifact] = useState<BuildArtifact | null>(
    null,
  );
  const [revisionsOpen, setRevisionsOpen] = useState(false);
  const [revisions, setRevisions] = useState<PluginRevisionSummary[]>([]);
  const [revisionsLoading, setRevisionsLoading] = useState(false);
  const [revisionsError, setRevisionsError] = useState<string | null>(null);
  const [restoringVersion, setRestoringVersion] = useState<number | null>(
    null,
  );
  const [newError, setNewError] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    title: string;
    message: string;
    label: string;
    danger?: boolean;
    onConfirm: () => void | Promise<void>;
  } | null>(null);
  const fileInput = useRef<HTMLInputElement | null>(null);

  const artifactsQuery = useQuery({
    queryKey: ["workflow-artifacts"],
    queryFn: fetchWorkflowArtifacts,
    retry: false,
  });

  const resources = useMemo(
    () => catalogResources(catalog, product).map((resource) => resource.key),
    [catalog, product],
  );
  const roles = useMemo(
    () => catalogRoles(catalog, product),
    [catalog, product],
  );
  const widgetTypes = useMemo(
    () => catalogWidgetTypes(catalog, product),
    [catalog, product],
  );
  const actionTypes = useMemo(
    () => catalogActionTypes(catalog, product),
    [catalog, product],
  );
  const orgReadiness = catalog?.workflowOrgReadiness;
  const mutation = useMemo(() => catalogMutation(catalog), [catalog]);

  useEffect(() => {
    if (
      draft &&
      (!draft.id || !requestedPluginId || draft.id === requestedPluginId)
    )
      return;
    if (draft && snapshotOf(draft) !== baseline) return;
    const first = requestedPluginId
      ? plugins.find((plugin) => plugin.id === requestedPluginId)
      : plugins[0];
    if (requestedPluginId && !first) {
      setError(
        "The requested plugin is unavailable in this app. Choose an existing page below.",
      );
      return;
    }
    if (!first) {
      setBaseline("");
      setSelectedWidgetId(null);
      return;
    }
    const cloned = clonePlugin(first);
    setDraft(cloned);
    setBaseline(snapshotOf(cloned));
    setSelectedWidgetId(cloned.widgets[0]?.id ?? null);
  }, [plugins, draft, requestedPluginId]);

  const isDirty = Boolean(
    draft && (!draft.id || snapshotOf(draft) !== baseline),
  );
  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);
  const allIssues = useMemo(
    () =>
      draft
        ? validatePluginDraft(draft, {
            allowedRoles: roles.length > 0 ? roles : undefined,
          })
        : [],
    [draft, roles],
  );
  const selectedIndex =
    draft?.widgets.findIndex((widget) => widget.id === selectedWidgetId) ?? -1;
  const selectedWidget =
    selectedIndex >= 0 ? (draft?.widgets[selectedIndex] ?? null) : null;

  const loadPlugin = (plugin: WorkspacePlugin) => {
    const cloned = clonePlugin(plugin);
    setDraft(cloned);
    setPast([]);
    setFuture([]);
    lastEdit.current = 0;
    setBaseline(snapshotOf(cloned));
    setSelectedWidgetId(cloned.widgets[0]?.id ?? null);
    setIssues([]);
    setError(null);
    setPreview(false);
  };

  const executeSelectPlugin = (plugin: WorkspacePlugin) => {
    loadPlugin(plugin);
    onSelected?.(plugin.id);
    setLibraryOpen(false);
  };

  const selectPlugin = (plugin: WorkspacePlugin) => {
    if (draft && isDirty) {
      setConfirmAction({
        title: "Discard unsaved changes to this draft?",
        message: "Switching pages will discard your unsaved edits in the current draft.",
        label: "Discard changes",
        danger: true,
        onConfirm: () => executeSelectPlugin(plugin),
      });
      return;
    }
    executeSelectPlugin(plugin);
  };

  const patchDraft = (patch: Partial<WorkspacePlugin>) => {
    if (!draft) return;
    if (Date.now() - lastEdit.current > 500)
      setPast((items) => [...items.slice(-49), clonePlugin(draft)]);
    lastEdit.current = Date.now();
    setFuture([]);
    setDraft({ ...draft, ...patch });
  };
  const patchWidget = (id: string, patch: Partial<WorkspaceWidget>) => {
    if (draft)
      patchDraft({
        widgets: draft.widgets.map((widget) =>
          widget.id === id ? { ...widget, ...patch } : widget,
        ),
      });
  };
  const undo = () => {
    if (!draft || !past.length) return;
    setFuture((items) => [clonePlugin(draft), ...items]);
    setDraft(past[past.length - 1]);
    setPast(past.slice(0, -1));
    lastEdit.current = 0;
  };
  const redo = () => {
    if (!draft || !future.length) return;
    setPast((items) => [...items, clonePlugin(draft)]);
    setDraft(future[0]);
    setFuture(future.slice(1));
    lastEdit.current = 0;
  };
  useEffect(() => {
    if (!isDirty) return;
    const prevent = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", prevent);
    return () => window.removeEventListener("beforeunload", prevent);
  }, [isDirty]);

  const addWidget = (type: WorkspaceWidgetType, index?: number) => {
    if (!draft || !canAddWidget(draft.widgets, type)) return;
    lastEdit.current = 0;
    const widget = defaultWidget(
      type,
      draft.widgets.map((item) => item.id),
      resources,
    );
    if (
      widget.resource &&
      RESOURCE_COLUMN_SUGGESTIONS[widget.resource] &&
      ["table", "list"].includes(widget.type)
    ) {
      widget.columns = [...RESOURCE_COLUMN_SUGGESTIONS[widget.resource]];
    }
    const widgets = [...draft.widgets];
    widgets.splice(index ?? widgets.length, 0, widget);
    const wired =
      DATA_WIDGETS.includes(type) || NAV_WIDGETS.includes(type)
        ? materializeActions(widgets)
        : widgets;
    patchDraft({ widgets: wired });
    setSelectedWidgetId(widget.id);
    setPreview(false);
  };

  const addBlueprint = (blueprintId: string, index?: number) => {
    if (!draft) return;
    const result = instantiateBlueprint(
      blueprintId,
      draft.widgets,
      product,
      resources,
      artifactOptions,
      index,
    );
    if (!result || result.insertedIds.length === 0) {
      toast("Không thể thêm khối (vượt giới hạn widget hoặc không hợp lệ).", "warn");
      return;
    }
    lastEdit.current = 0;
    patchDraft({ widgets: result.widgets });
    setSelectedWidgetId(result.insertedIds[0]);
    setPreview(false);
    toast(`Đã thêm ${result.insertedIds.length} widget và tự động nối action.`);
  };

  const moveWidget = (from: number, to: number) => {
    if (!draft || to < 0 || to >= draft.widgets.length) return;
    lastEdit.current = 0;
    patchDraft({ widgets: moveItem(draft.widgets, from, to) });
  };

  const save = async () => {
    if (!draft || busy) return;
    const validation = validatePluginDraft(draft, {
      allowedRoles: roles.length > 0 ? roles : undefined,
    });
    setIssues(validation);
    setError(null);
    if (validation.length > 0) return;
    setBusy("save");
    try {
      const body = {
        name: draft.name.trim(),
        slug: draft.slug.trim(),
        audience: draft.audience,
        roles: draft.roles,
        widgets: draft.widgets.map(toWriteWidget),
        ...(draft.id ? { version: draft.version } : {}),
      };
      const saved = draft.id
        ? await updatePlugin(draft.id, body)
        : await createPlugin({ ...body, product: draft.product });
      loadPlugin(saved);
      onSelected?.(saved.id);
      toast(draft.id ? "Draft saved." : "Plugin created as a draft.");
      onChanged();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(null);
    }
  };

  const publish = async () => {
    if (!draft?.id || busy) return;
    if (isDirty) {
      const msg = "Save the draft before publishing.";
      setError(msg);
      toast(msg, "warn");
      return;
    }
    if (allIssues.length > 0) {
      setIssues(allIssues);
      toast("Fix validation issues before publishing.", "warn");
      return;
    }
    const governance = actionGovernanceErrors(draft.widgets);
    if (governance.length) {
      const msg = governance.join("; ");
      setError(msg);
      toast(msg, "bad");
      return;
    }
    setBusy("publish");
    setError(null);
    try {
      let target = draft;
      // Immutable snapshot versions cannot be overwritten when bound workflow
      // revisions advance; save a fresh draft version before publishing.
      if (draft.status === "published" && draft.publishedVersion === draft.version) {
        const body = {
          name: draft.name.trim(),
          slug: draft.slug.trim(),
          audience: draft.audience,
          roles: draft.roles,
          widgets: draft.widgets.map(toWriteWidget),
          version: draft.version,
        };
        target = await updatePlugin(draft.id, body);
        loadPlugin(target);
      }
      const published = await publishPlugin(target.id!, target.version);
      loadPlugin(published);
      toast(`Published immutable snapshot v${published.publishedVersion ?? published.version}.`);
      onChanged();
    } catch (failure) {
      const msg = errorText(failure);
      setError(msg);
      toast(msg, "bad");
    } finally {
      setBusy(null);
    }
  };

  const executeUnpublish = async () => {
    if (!draft?.id || busy) return;
    setBusy("unpublish");
    setError(null);
    try {
      const result = await unpublishPlugin(draft.id, draft.version);
      loadPlugin(result);
      toast("Plugin unpublished.");
      onChanged();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(null);
    }
  };

  const unpublish = () => {
    if (!draft?.id || busy) return;
    setConfirmAction({
      title: `Unpublish "${draft.name}"?`,
      message: "Members and runtime tokens immediately lose access to the published snapshot until you publish again.",
      label: "Unpublish",
      danger: true,
      onConfirm: executeUnpublish,
    });
  };

  const executeDuplicate = async () => {
    if (!draft?.id || busy) return;
    setBusy("duplicate");
    setError(null);
    try {
      const copy = await duplicatePlugin(draft.id);
      loadPlugin(copy);
      onSelected?.(copy.id);
      toast("Duplicated as a new draft. It was not published or installed.");
      onChanged();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(null);
    }
  };

  const duplicateCurrent = () => {
    if (!draft?.id || busy) return;
    if (isDirty) {
      setConfirmAction({
        title: "Discard unsaved changes and duplicate the saved draft?",
        message: "Unsaved changes on this page will be replaced by the duplicated saved draft.",
        label: "Duplicate saved draft",
        danger: true,
        onConfirm: executeDuplicate,
      });
      return;
    }
    void executeDuplicate();
  };

  const executeDelete = async () => {
    if (!draft?.id || busy) return;
    setBusy("delete");
    setError(null);
    try {
      await deletePlugin(draft.id, draft.version);
      setDraft(null);
      setBaseline("");
      setPast([]);
      setFuture([]);
      setSelectedWidgetId(null);
      setPreview(false);
      setIssues([]);
      onSelected?.("");
      toast("Page deleted.");
      onChanged();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(null);
    }
  };

  const deleteCurrent = () => {
    if (!draft?.id || busy) return;
    if (draft.installed) {
      setError(
        "This page is installed for your organization. Uninstall it before deleting it.",
      );
      return;
    }
    setConfirmAction({
      title: `Delete "${draft.name}" permanently?`,
      message: "The draft, its revision history and its published snapshots are removed. This cannot be undone.",
      label: "Delete",
      danger: true,
      onConfirm: executeDelete,
    });
  };

  const exportBundle = async () => {
    if (!draft?.id || busy) return;
    setBusy("export");
    setError(null);
    try {
      // Export is the authoring/backup view and intentionally serializes the
      // editable draft. The Tier-3 build below uses the immutable snapshot.
      const raw = await exportPluginBundle(draft.id, { draft: true });
      const parsed = parsePluginBundle(raw);
      if (!parsed.ok) {
        setIssues(parsed.issues);
        setError(
          "The exported bundle failed client validation; nothing was downloaded.",
        );
        return;
      }
      downloadJson(exportBundleFileName(draft), raw);
      toast("Draft bundle downloaded.");
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(null);
    }
  };

  const buildForTier3 = async () => {
    if (!draft?.id || busy) return;
    setBusy("build");
    setError(null);
    try {
      const raw = await buildPluginBundle(draft.id);
      const parsed = parsePluginBundle(raw);
      if (!parsed.ok || !parsed.bundle.source) {
        if (!parsed.ok) setIssues(parsed.issues);
        setError(
          "The Tier-3 build failed client validation; nothing was downloaded.",
        );
        return;
      }
      const filename =
        parsed.bundle.source.path.split("/").pop() ||
        `${draft.slug}.plugin.json`;
      downloadJson(filename, raw);
      setBuildArtifact({
        pluginName: parsed.bundle.plugin.name,
        version: draft.publishedVersion ?? draft.version,
        repository: parsed.bundle.source.repository,
        path: parsed.bundle.source.path,
        checksum: parsed.bundle.checksum ?? "missing",
        filename,
      });
      toast("Tier-3 build downloaded.");
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(null);
    }
  };

  const openRevisions = async () => {
    if (!draft?.id) return;
    setRevisionsOpen(true);
    setRevisionsLoading(true);
    setRevisionsError(null);
    try {
      setRevisions(await fetchPluginRevisions(draft.id));
    } catch (failure) {
      setRevisions([]);
      setRevisionsError(errorText(failure));
    } finally {
      setRevisionsLoading(false);
    }
  };

  const executeRestoreRevision = async (version: number) => {
    if (!draft?.id || restoringVersion !== null) return;
    setRestoringVersion(version);
    setRevisionsError(null);
    try {
      const restored = await restorePluginRevision(draft.id, version);
      loadPlugin(restored);
      toast(
        `Revision v${version} restored as a new draft (v${restored.version}). History was not rewritten.`,
      );
      setRevisionsOpen(false);
      onChanged();
    } catch (failure) {
      setRevisionsError(errorText(failure));
    } finally {
      setRestoringVersion(null);
    }
  };

  const restoreRevision = (version: number) => {
    if (!draft?.id || restoringVersion !== null) return;
    setConfirmAction({
      title: `Restore revision v${version} as a new draft?`,
      message: isDirty
        ? "Unsaved edits in the current draft will be discarded before restoring this revision as a new draft."
        : "Its widgets and settings will be copied into a new draft version without rewriting history.",
      label: "Restore revision",
      danger: isDirty,
      onConfirm: () => executeRestoreRevision(version),
    });
  };

  const parseImportFile = async (file: File): Promise<ImportCandidate> => {
    if (file.size > 256 * 1024) {
      return {
        fileName: file.name,
        bundle: null,
        issues: [
          { path: "file", message: "Bundle file must be 256 KiB or smaller." },
        ],
      };
    }
    try {
      const text = await file.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        return {
          fileName: file.name,
          bundle: null,
          issues: [{ path: "file", message: "The file is not valid JSON." }],
        };
      }
      const result = parsePluginBundle(parsed);
      if (!result.ok) {
        return { fileName: file.name, bundle: null, issues: result.issues };
      }
      return { fileName: file.name, bundle: result.bundle, issues: [] };
    } catch (failure) {
      return {
        fileName: file.name,
        bundle: null,
        issues: [{ path: "file", message: errorText(failure) }],
      };
    }
  };

  const readImportFiles = async (files: File[]) => {
    if (files.length === 0) return;
    setImportIssues([]);
    setImportError(null);
    setBulkResult(null);
    const parsed = await Promise.all(files.map((file) => parseImportFile(file)));
    setImportQueue(parsed);
    setImportOpen(true);
  };

  /** Bundles in the queue that passed local validation for this workspace. */
  const importableEntries = importQueue
    .map((candidate, queueIndex) => ({ candidate, queueIndex }))
    .filter(
      (
        entry,
      ): entry is {
        candidate: ImportCandidate & { bundle: PluginBundle };
        queueIndex: number;
      } =>
        entry.candidate.bundle !== null &&
        entry.candidate.bundle.plugin.product === product,
    );
  const importableBundles = importableEntries.map(
    (entry) => entry.candidate.bundle,
  );
  const wrongProduct = importQueue.filter(
    (candidate) =>
      candidate.bundle !== null && candidate.bundle.plugin.product !== product,
  );

  const confirmImport = async () => {
    if (importableBundles.length === 0 || busy) return;
    if (wrongProduct.length > 0) {
      setImportError(
        `Select the ${wrongProduct[0].bundle?.plugin.product} workspace before importing ${wrongProduct[0].fileName}.`,
      );
      return;
    }
    if (importableBundles.length === 1) {
      setBusy("import");
      setImportError(null);
      try {
        const imported = await importPluginBundle(importableBundles[0]);
        loadPlugin(imported);
        setImportOpen(false);
        setImportQueue([]);
        toast("Bundle imported as a draft. It was not installed.");
        onChanged();
      } catch (failure) {
        setImportError(errorText(failure));
      } finally {
        setBusy(null);
      }
      return;
    }
    setBusy("import");
    setImportError(null);
    try {
      const result = await importPluginBundles(importableBundles);
      setBulkResult(result);
      const firstImported = result.results.find((item) => item.ok);
      if (firstImported?.pluginId) onSelected?.(firstImported.pluginId);
      if (result.summary.failed === 0) {
        setImportOpen(false);
        setImportQueue([]);
        toast(
          `${result.summary.imported} bundles imported as drafts. They were not installed.`,
        );
      } else {
        toast(
          `${result.summary.imported} of ${result.summary.total} bundles imported; ${result.summary.failed} failed.`,
        );
      }
      onChanged();
    } catch (failure) {
      setImportError(errorText(failure));
    } finally {
      setBusy(null);
    }
  };

  const createNew = () => {
    const name = newName.trim();
    const slug = slugify(newSlugTouched ? newSlug : name);
    if (!name || !slug) {
      setNewError("A name and slug are required.");
      return;
    }
    setNewError(null);
    const pluginWidgets: WorkspaceWidget[] = template.startsWith("blueprint:")
      ? (instantiateBlueprint(
          template.slice(10),
          [],
          product,
          resources,
          artifactOptions,
        )?.widgets ?? [])
      : [
            "tasks",
            "projects",
            "workspace",
            "inbox",
            "forms",
            "reports",
            "ocr",
            "assistant",
          ].includes(template)
        ? commonTemplateForSection(template)
        : template !== "blank"
          ? [
              {
                id: "page-heading",
                type: "heading",
                title: name,
                text: "Your organization workspace",
                width: "full",
              },
              {
                id: "workspace-navigation",
                type: "navigation",
                title: "Quick access",
                width: "full",
                links: MODULE_CATALOG.slice(0, 6).map((item) => ({
                  label: item.label,
                  target: `module:${item.id}`,
                })),
              },
              {
                id: "module-intro",
                type: "text",
                title:
                  MODULE_CATALOG.find((item) => item.id === template)?.label ??
                  name,
                text: "Add tables, metrics, charts and forms from the palette and bind them to your catalog resources. Members see this page after you publish and install it.",
                width: "full",
              },
            ]
          : [];
    const plugin: WorkspacePlugin = {
      id: "",
      product,
      name,
      slug,
      audience: newAudience,
      roles: roles.includes("admin") ? ["admin"] : roles.slice(0, 1),
      widgets: pluginWidgets,
      status: "draft",
      version: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      installed: false,
    };
    setDraft(plugin);
    setLibraryOpen(false);
    setPreview(false);
    onSelected?.("");
    setPast([]);
    setFuture([]);
    lastEdit.current = 0;
    setBaseline(snapshotOf(plugin));
    setSelectedWidgetId(null);
    setIssues([]);
    setError(null);
    setNewOpen(false);
    setNewError(null);
    setNewName("");
    setNewSlug("");
    setNewSlugTouched(false);
    setNewAudience("member");
  };

  useEffect(() => {
    const requested = new URLSearchParams(window.location.hash.slice(1)).get(
      "template",
    );
    if (
      requested &&
      (CAPABILITY_MODULES as readonly string[]).includes(requested)
    ) {
      const label =
        MODULE_CATALOG.find((item) => item.id === requested)?.label ??
        "Workspace";
      setTemplate(requested);
      setNewName(label);
      setNewSlug(slugify(label));
      setNewSlugTouched(false);
      setNewError(null);
      setNewOpen(true);
      window.history.replaceState(
        null,
        "",
        window.location.pathname + window.location.search,
      );
    }
  }, [product]);

  const roleOptions = useMemo(() => {
    const union = new Set<string>([...roles, ...(draft?.roles ?? [])]);
    return Array.from(union);
  }, [roles, draft]);

  const artifactOptions = artifactsQuery.data ?? [];
  const availableBlueprints = useMemo(
    () => STUDIO_BLUEPRINTS.filter((bp) => bp.products.includes(product)),
    [product],
  );
  const libraryResults = plugins.filter((plugin) =>
    (plugin.name + " " + plugin.slug)
      .toLowerCase()
      .includes(librarySearch.toLowerCase()),
  );
  const pluginToolbar = (
    <div
      role="toolbar"
      aria-label="Studio toolbar"
      className="flex flex-wrap items-center gap-x-2 gap-y-2 border-t border-dx-line px-3 py-2"
    >
      <div role="group" aria-label="Draft" className="flex flex-wrap items-center gap-1.5">
        <select
          aria-label="Choose page"
          className="min-w-32 max-w-56 rounded-lg border border-dx-line bg-dx-subtle px-2.5 py-1.5 text-xs font-semibold"
          value={draft?.id || ""}
          onChange={(event) => {
            const plugin = plugins.find((item) => item.id === event.target.value);
            if (plugin) selectPlugin(plugin);
          }}
        >
          {!draft?.id ? (
            <option value="">
              {draft ? `${draft.name} · unsaved` : "Select a page"}
            </option>
          ) : null}
          {plugins.map((plugin) => (
            <option key={plugin.id} value={plugin.id}>
              {plugin.name}
            </option>
          ))}
        </select>
        {draft ? (
          <span
            className={`hidden sm:inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${
              isDirty
                ? "bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300"
                : draft.status === "published"
                  ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                  : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
            }`}
          >
            {loading
              ? "Syncing…"
              : isDirty
                ? "Unsaved"
                : draft.status === "published"
                  ? `published · v${draft.publishedVersion ?? draft.version}`
                  : `${draft.status} · v${draft.version}`}
          </span>
        ) : null}
        <Button variant="ghost" onClick={() => setLibraryOpen(true)}>
          Plugin library
        </Button>
        <Button
          variant="ghost"
          onClick={() => {
            if (isDirty) {
              setConfirmAction({
                title: "Discard unsaved changes to this draft?",
                message: "Starting a new plugin will discard your unsaved edits in the current draft.",
                label: "Discard changes",
                danger: true,
                onConfirm: () => {
                  setNewError(null);
                  setNewOpen(true);
                },
              });
              return;
            }
            setNewError(null);
            setNewOpen(true);
          }}
          disabled={Boolean(busy)}
        >
          <Plus size={14} aria-hidden="true" /> New plugin
        </Button>
      </div>
      <div
        role="group"
        aria-label="Ship: preview, save, publish and bundle"
        className="ml-auto flex flex-wrap items-center gap-1.5"
      >
        {draft ? (
          <>
            <Button
              variant="ghost"
              onClick={() => setPreview((value) => !value)}
            >
              <Wand2 size={14} /> {preview ? "Edit" : "Preview"}
            </Button>
            <Button
              variant="primary"
              onClick={() => void save()}
              disabled={Boolean(busy) || (!isDirty && Boolean(draft.id))}
            >
              <Save size={14} /> {busy === "save" ? "Saving…" : "Save draft"}
            </Button>
            <Button
              variant="ok"
              onClick={() => void publish()}
              disabled={
                Boolean(busy) ||
                !draft.id ||
                isDirty ||
                allIssues.length > 0
              }
            >
              {busy === "publish" ? "Publishing…" : "Publish"}
            </Button>
            {draft.id ? (
              <Button
                variant="ghost"
                onClick={() => void openRevisions()}
                disabled={Boolean(busy)}
                aria-label="Revision history"
                title="Revision history"
              >
                <History size={14} />
              </Button>
            ) : null}
            {draft.id ? (
              <Button
                variant="ghost"
                onClick={() => void duplicateCurrent()}
                disabled={Boolean(busy)}
                aria-label="Duplicate"
                title="Duplicate page as a new draft"
              >
                <Copy size={14} />
              </Button>
            ) : null}
            {draft.id ? (
              <Button
                variant="warn"
                onClick={() => void deleteCurrent()}
                disabled={Boolean(busy) || draft.installed}
                aria-label="Delete"
                title={
                  draft.installed
                    ? "Uninstall this page for your organization before deleting it."
                    : "Delete this page and its history permanently"
                }
              >
                <Trash2 size={14} />
              </Button>
            ) : null}
          </>
        ) : null}
        <details className="relative">
          <summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded-lg border border-dx-line bg-dx-surface px-2.5 py-1.5 text-xs font-medium text-dx-fg hover:bg-dx-subtle [&::-webkit-details-marker]:hidden">
            More <ChevronDown size={13} />
          </summary>
          <div className="absolute right-0 z-30 mt-1.5 w-48 space-y-1 rounded-xl border border-dx-line bg-dx-surface p-1.5 shadow-xl">
            {draft ? (
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-dx-fg hover:bg-dx-subtle"
              >
                Page settings
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              disabled={Boolean(busy)}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-dx-fg hover:bg-dx-subtle disabled:opacity-50"
            >
              <Upload size={13} /> Import bundles
            </button>
            {draft ? (
              <>
                <button
                  type="button"
                  onClick={() => void exportBundle()}
                  disabled={Boolean(busy) || !draft.id || isDirty}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-dx-fg hover:bg-dx-subtle disabled:opacity-50"
                >
                  <Download size={13} /> Export draft
                </button>
                <button
                  type="button"
                  onClick={() => void buildForTier3()}
                  disabled={
                    Boolean(busy) ||
                    !draft.id ||
                    isDirty ||
                    draft.status !== "published"
                  }
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-dx-fg hover:bg-dx-subtle disabled:opacity-50"
                >
                  <Download size={13} />{" "}
                  {busy === "build" ? "Building…" : "Build bundle"}
                </button>
                {draft.id && draft.status === "published" ? (
                  <button
                    type="button"
                    onClick={() => void unpublish()}
                    disabled={Boolean(busy)}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-amber-700 hover:bg-amber-50 dark:text-amber-300 dark:hover:bg-amber-950/40 disabled:opacity-50"
                  >
                    {busy === "unpublish" ? "Working…" : "Unpublish"}
                  </button>
                ) : null}
              </>
            ) : null}
            <button
              type="button"
              onClick={() => void onChanged()}
              disabled={Boolean(busy)}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-dx-fg hover:bg-dx-subtle disabled:opacity-50"
            >
              <RefreshCw size={13} /> Refresh pages
            </button>
          </div>
        </details>
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      <Modal
        open={libraryOpen}
        onClose={() => setLibraryOpen(false)}
        title="Existing plugins"
        eyebrow={
          product === "sos"
            ? "SynapseCity SOS"
            : product === "city"
              ? "SynapseCity"
              : "Capability templates"
        }
        wide
      >
        <div className="border-t border-dx-line p-4">
          <input
            aria-label="Search existing plugins"
            placeholder="Find a page by name or slug…"
            className="mb-3 w-full rounded-lg border border-dx-line bg-dx-subtle px-3 py-2 text-sm"
            value={librarySearch}
            onChange={(e) => setLibrarySearch(e.target.value)}
          />
          <div className="grid max-h-80 gap-3 overflow-auto sm:grid-cols-2 xl:grid-cols-3">
            {libraryResults.map((plugin) => (
                <button
                  key={plugin.id}
                  type="button"
                  aria-label={`Edit ${plugin.name}`}
                  onClick={() => selectPlugin(plugin)}
                  className={`rounded-xl border p-4 text-left hover:border-indigo-400 ${draft?.id === plugin.id ? "border-indigo-400 bg-indigo-50 dark:bg-indigo-950/30" : "border-dx-line"}`}
                >
                  <span className="block text-sm font-semibold">
                    {plugin.name}
                  </span>
                  <span className="mt-1 block font-mono text-[10px] text-dx-muted">
                    {plugin.slug}
                  </span>
                  <span className="mt-3 block text-xs tabular-nums text-dx-muted">
                    {plugin.installed ? "Installed · " : ""}
                    {plugin.status} · v{plugin.version} ·{" "}
                    {plugin.widgets.length} components
                  </span>
                  {/* Source sync chip: stored build provenance only — the
                      console makes no network call to check the repository. */}
                  <span
                    aria-label={`Source sync for ${plugin.name}`}
                    className={`mt-2 inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                      plugin.lastBuild
                        ? "border-teal-200 bg-teal-50 text-teal-700 dark:border-teal-900 dark:bg-teal-950/40 dark:text-teal-300"
                        : "border-dx-line bg-dx-subtle text-dx-muted"
                    }`}
                  >
                    {plugin.lastBuild ? (
                      <>
                        <span
                          className="inline-block size-1.5 rounded-full bg-teal-500"
                          aria-hidden="true"
                        />
                        built {relativeTime(plugin.lastBuild.builtAt)} ·
                        checksum{" "}
                        {plugin.lastBuild.checksum
                          .replace(/^sha256:/, "")
                          .slice(0, 8)}
                      </>
                    ) : (
                      "never built"
                    )}
                  </span>
                </button>
              ))}
          </div>
          {libraryResults.length === 0 ? (
            <div className="mt-3 rounded-xl border border-dashed border-dx-line p-6 text-center">
              <p className="text-sm font-semibold text-dx-fg">
                {plugins.length === 0 ? "No pages yet" : "No pages match"}
              </p>
              <p className="mt-1 text-xs text-dx-muted">
                {plugins.length === 0
                  ? "Create your first page to start designing."
                  : "Try a different search or start a new page."}
              </p>
              {plugins.length === 0 ? (
                <Button
                  className="mt-3"
                  variant="primary"
                  onClick={() => {
                    setLibraryOpen(false);
                    setNewOpen(true);
                  }}
                >
                  <Plus size={14} /> New plugin
                </Button>
              ) : (
                <Button
                  className="mt-3"
                  onClick={() => setLibrarySearch("")}
                >
                  Clear search
                </Button>
              )}
            </div>
          ) : null}
        </div>
      </Modal>
      {header ? createPortal(pluginToolbar, header) : pluginToolbar}
      <input
        ref={fileInput}
        type="file"
        accept="application/json,.json"
        multiple
        className="hidden"
        onChange={(event) => {
          void readImportFiles(Array.from(event.target.files ?? []));
          event.target.value = "";
        }}
      />

      {error ? <ModalError message={error} /> : null}
      {issues.length > 0 ? <Issues issues={issues} /> : null}
      {draft && actionGovernanceErrors(draft.widgets).length > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
          <span>
            {actionGovernanceErrors(draft.widgets).length} action connections
            need attention before publishing.
          </span>
          <Button
            onClick={() => {
              patchDraft({ widgets: materializeActions(draft.widgets) });
            }}
          >
            Create actions for legacy bindings
          </Button>
        </div>
      )}

      <div className="space-y-4">
        {draft ? (
          <div className="space-y-4">
            <Modal
              open={settingsOpen}
              onClose={() => setSettingsOpen(false)}
              title="Page settings"
              wide
            >
              <div className="grid gap-3 px-5 py-4 lg:grid-cols-2">
                <Field label="Name" required>
                  <input
                    className={inputClassName}
                    value={draft.name}
                    maxLength={160}
                    onChange={(event) =>
                      patchDraft({ name: event.target.value })
                    }
                  />
                </Field>
                <Field
                  label="Slug"
                  required
                  help="Used in portable bundle filenames and repository sync."
                >
                  <input
                    className={inputClassName}
                    value={draft.slug}
                    maxLength={64}
                    onChange={(event) =>
                      patchDraft({ slug: event.target.value })
                    }
                  />
                </Field>
                <Field label="Audience">
                  <select
                    className={selectClassName}
                    value={draft.audience}
                    onChange={(event) =>
                      patchDraft({
                        audience: event.target.value as "admin" | "member",
                      })
                    }
                  >
                    <option value="member">Member</option>
                    <option value="admin">Admin</option>
                  </select>
                </Field>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  <p>
                    Product: <span className="font-mono">{draft.product}</span>
                  </p>
                  <p>
                    Version: {draft.version}
                    {draft.publishedVersion !== undefined
                      ? ` · published ${draft.publishedVersion}`
                      : ""}
                  </p>
                  <p>Status: {draft.status}</p>
                </div>
              </div>
              <div className="border-t border-slate-100 px-5 py-3 dark:border-[#1f2c40]">
                <p className="mb-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Audience roles
                </p>
                {roleOptions.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    The catalog did not advertise roles. Role updates stay
                    server-validated.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {roleOptions.map((role) => (
                      <label
                        key={role}
                        className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 dark:border-[#26354d] dark:text-slate-200"
                      >
                        <input
                          type="checkbox"
                          checked={draft.roles.includes(role)}
                          onChange={(event) =>
                            patchDraft({
                              roles: event.target.checked
                                ? [...draft.roles, role]
                                : draft.roles.filter((item) => item !== role),
                            })
                          }
                        />
                        {role}
                      </label>
                    ))}
                  </div>
                )}
              </div>
            </Modal>

            {preview ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50/60 px-4 py-2 text-xs text-indigo-800 dark:border-indigo-900 dark:bg-indigo-950/30 dark:text-indigo-200">
                  <Wand2 size={13} aria-hidden="true" />
                  {draft.id ? (
                    <span>
                      Live preview — data widgets run the exact member query
                      path against this saved draft. Forms stay read-only.
                    </span>
                  ) : (
                    <span>
                      Save this draft to preview live data; new unsaved pages
                      show placeholders.
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-12 gap-4 rounded-2xl border border-dx-line bg-dx-surface p-4 sm:p-5">
                  {draft.widgets
                    .filter((widget) => widget.type !== "action")
                    .map((widget) => (
                      <div
                        key={widget.id}
                        className={
                          widget.width === "quarter"
                            ? "col-span-12 sm:col-span-6 xl:col-span-3"
                            : widget.width === "third"
                              ? "col-span-12 lg:col-span-4"
                              : widget.width === "half"
                                ? "col-span-12 lg:col-span-6"
                                : "col-span-12"
                        }
                      >
                        <PreviewWidgetCard
                          key={`${widget.id}-${widget.onLoad ?? ""}`}
                          pluginId={draft.id}
                          widget={widget}
                        />
                      </div>
                    ))}
                </div>
              </div>
            ) : (
              <VisualDesigner
                widgets={draft.widgets}
                types={widgetTypes}
                selected={selectedWidgetId}
                onSelect={setSelectedWidgetId}
                onAdd={addWidget}
                blueprints={availableBlueprints}
                onAddBlueprint={addBlueprint}
                onMove={moveWidget}
                onPatch={patchWidget}
                onRemove={(id) => {
                  lastEdit.current = 0;
                  const widgets = draft.widgets.filter(
                    (item) => item.id !== id,
                  );
                  patchDraft({ widgets });
                  if (id === selectedWidgetId)
                    setSelectedWidgetId(widgets[0]?.id ?? null);
                }}
                onDuplicate={(id) => {
                  const original = draft.widgets.find((item) => item.id === id);
                  if (!original || !canAddWidget(draft.widgets, original.type))
                    return;
                  const copy = {
                    ...JSON.parse(JSON.stringify(original)),
                    id: nextWidgetId(
                      original.type,
                      draft.widgets.map((item) => item.id),
                    ),
                    title: `${original.title.slice(0, 190)} copy`,
                  };
                  lastEdit.current = 0;
                  patchDraft({ widgets: [...draft.widgets, copy] });
                  setSelectedWidgetId(copy.id);
                }}
                undo={undo}
                redo={redo}
                canUndo={past.length > 0}
                canRedo={future.length > 0}
                inspector={
                  selectedWidget ? (
                    <WidgetEditor
                      widgets={draft.widgets}
                      key={selectedWidget.id}
                      widget={selectedWidget}
                      index={selectedIndex}
                      resources={resources}
                      artifacts={artifactOptions}
                      artifactsError={
                        artifactsQuery.error
                          ? errorText(artifactsQuery.error)
                          : null
                      }
                      formExecutionReady={
                        catalog?.workflowExecution?.ready ??
                        mutation.formExecution
                      }
                      formExecutionRequirement={
                        catalog?.workflowExecution?.requirement ??
                        mutation.reason
                      }
                      actions={actionTypes}
                      orgReadiness={orgReadiness}
                      unavailableActions={catalogUnavailableActions(
                        catalog,
                        product,
                        selectedWidget.resource || "",
                      )}
                      plugins={plugins}
                      product={product}
                      draftSlug={draft.slug}
                      onChange={(patch) =>
                        patchWidget(selectedWidget.id, patch)
                      }
                      onAutoWire={() => {
                        patchDraft({ widgets: materializeActions(draft.widgets) });
                        toast("Đã tự động nối action cho các widget.");
                      }}
                    />
                  ) : (
                    <EmptyState
                      title="Select a component"
                      message="Click a component on the canvas to edit its properties."
                    />
                  )
                }
              />
            )}
          </div>
        ) : (
          <Card className="flex items-center justify-center py-16">
            <EmptyState
              icon={<FileJson size={20} />}
              title="No plugin selected"
              message="Create a plugin or import a portable bundle to start designing a page."
              action={
                <Button
                  variant="primary"
                  onClick={() => {
                    setNewError(null);
                    setNewOpen(true);
                  }}
                >
                  <Plus size={14} aria-hidden="true" /> New plugin
                </Button>
              }
            />
          </Card>
        )}
      </div>

      <Modal
        open={newOpen}
        onClose={() => {
          setNewError(null);
          setNewOpen(false);
        }}
        title="New workspace plugin"
        footer={
          <>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setNewError(null);
                setNewOpen(false);
              }}
            >
              Cancel
            </Button>
            <Button type="button" variant="primary" onClick={createNew}>
              Create draft
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {
            <Field label="Start from a blueprint or workspace">
              <select
                className={selectClassName}
                value={template}
                onChange={(event) => setTemplate(event.target.value)}
              >
                <option value="blank">Blank page</option>
                <optgroup label="Khối nghiệp vụ kéo thả (Blueprints)">
                  {availableBlueprints.map((bp) => (
                    <option key={bp.id} value={`blueprint:${bp.id}`}>
                      {bp.glyph} {bp.name} ({bp.badge})
                    </option>
                  ))}
                </optgroup>
                <optgroup label="H-P-D-I Modules">
                  {MODULE_CATALOG.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.lane} · {item.label}
                    </option>
                  ))}
                </optgroup>
              </select>
            </Field>
          }
          <Field label="Name" required>
            <input
              className={inputClassName}
              value={newName}
              maxLength={160}
              onChange={(event) => {
                setNewName(event.target.value);
                setNewError(null);
                if (!newSlugTouched) setNewSlug(slugify(event.target.value));
              }}
            />
          </Field>
          <Field label="Slug" required>
            <input
              className={inputClassName}
              value={newSlug}
              maxLength={64}
              onChange={(event) => {
                setNewSlugTouched(true);
                setNewError(null);
                setNewSlug(event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""));
              }}
            />
          </Field>
          <Field label="Audience">
            <select
              className={selectClassName}
              value={newAudience}
              onChange={(event) =>
                setNewAudience(event.target.value as "admin" | "member")
              }
            >
              <option value="member">Member</option>
              <option value="admin">Admin</option>
            </select>
          </Field>
          <ModalError message={newError} />
        </div>
      </Modal>

      <Modal
        open={importOpen}
        onClose={() => {
          setImportOpen(false);
          setImportQueue([]);
          setImportIssues([]);
          setImportError(null);
          setBulkResult(null);
        }}
        title="Import portable bundles"
        wide
        footer={
          <>
            <Button
              variant="ghost"
              onClick={() => {
                setImportOpen(false);
                setImportQueue([]);
                setBulkResult(null);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={() => void confirmImport()}
              disabled={importableBundles.length === 0 || Boolean(busy)}
            >
              {busy === "import"
                ? "Importing…"
                : importableBundles.length > 1
                  ? `Import ${importableBundles.length} bundles`
                  : "Import as draft"}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Imports create a DRAFT and never auto-install. Server state, tenant
            ids, tokens and membership are rejected. Select several bundle files
            at once to import them in one reviewable batch; a bad file never
            blocks the valid ones beside it.
          </p>
          <Issues issues={importIssues} max={12} />
          <ModalError message={importError} />
          {wrongProduct.length > 0 ? (
            <p role="alert" className="text-xs font-medium text-amber-700 dark:text-amber-300">
              {wrongProduct.length} file(s) belong to another workspace product
              and will not be imported until you switch workspace.
            </p>
          ) : null}
          {importQueue.length > 0 ? (
            <ul className="space-y-2">
              {importQueue.map((candidate, index) => {
                const position = importableEntries.findIndex(
                  (entry) => entry.queueIndex === index,
                );
                const outcome =
                  position >= 0
                    ? bulkResult?.results.find(
                        (item) => item.index === position,
                      )
                    : undefined;
                const valid =
                  candidate.bundle !== null &&
                  candidate.bundle.plugin.product === product;
                return (
                  <li
                    key={`${candidate.fileName}-${index}`}
                    className="rounded-xl border border-slate-200 p-3 text-sm dark:border-[#26354d]"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-slate-900 dark:text-slate-100">
                          {candidate.bundle?.plugin.name ?? candidate.fileName}
                        </p>
                        <p className="mt-1 break-all text-xs text-slate-500 dark:text-slate-400">
                          {candidate.fileName}
                          {candidate.bundle
                            ? ` · ${candidate.bundle.plugin.product} · ${candidate.bundle.plugin.widgets.length} widget(s)`
                            : ""}
                        </p>
                      </div>
                      <span
                        className={
                          outcome
                            ? outcome.ok
                              ? "shrink-0 text-xs font-semibold text-emerald-700 dark:text-emerald-400"
                              : "shrink-0 text-xs font-semibold text-red-700 dark:text-red-400"
                            : valid
                              ? "shrink-0 text-xs font-semibold text-slate-500"
                              : "shrink-0 text-xs font-semibold text-amber-700 dark:text-amber-300"
                        }
                      >
                        {outcome
                          ? outcome.ok
                            ? "imported"
                            : outcome.error?.code || "failed"
                          : valid
                            ? "ready"
                            : "skipped"}
                      </span>
                    </div>
                    {outcome && !outcome.ok ? (
                      <p className="mt-1 text-xs text-red-700 dark:text-red-400">
                        {outcome.error?.message}
                      </p>
                    ) : null}
                    {!outcome && candidate.issues.length > 0 ? (
                      <ul className="mt-1 space-y-0.5 text-xs text-red-700 dark:text-red-400">
                        {candidate.issues.slice(0, 4).map((issue, issueIndex) => (
                          <li key={issueIndex}>
                            {issue.path ? `${issue.path}: ` : ""}
                            {issue.message}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : null}
          {bulkResult ? (
            <p className="text-xs font-medium tabular-nums text-slate-600 dark:text-slate-300">
              {bulkResult.summary.imported} of {bulkResult.summary.total}{" "}
              imported as drafts · {bulkResult.summary.failed} failed
            </p>
          ) : null}
        </div>
      </Modal>

      <Modal
        open={buildArtifact !== null}
        onClose={() => setBuildArtifact(null)}
        title="Portable build ready"
        eyebrow={
          buildArtifact
            ? `${buildArtifact.pluginName} · published v${buildArtifact.version}`
            : undefined
        }
        footer={
          <Button variant="primary" onClick={() => setBuildArtifact(null)}>
            Done
          </Button>
        }
      >
        {buildArtifact ? (
          <div className="space-y-3 text-sm">
            <p className="text-slate-600 dark:text-slate-300">
              The bundle was built from the immutable published snapshot. Commit
              it to the owning repository; the Tier-3 sync CLI validates the
              same checksum and provenance.
            </p>
            <dl className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-[#26354d]">
              <div>
                <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Repository
                </dt>
                <dd className="break-all font-mono text-xs text-slate-800 dark:text-slate-200">
                  {buildArtifact.repository}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Tracked path
                </dt>
                <dd className="break-all font-mono text-xs text-slate-800 dark:text-slate-200">
                  {buildArtifact.path}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Checksum
                </dt>
                <dd className="break-all font-mono text-xs text-slate-800 dark:text-slate-200">
                  {buildArtifact.checksum}
                </dd>
              </div>
            </dl>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Downloaded file:{" "}
              <span className="font-mono">{buildArtifact.filename}</span>. No
              secret, token, tenant id or environment-specific artifact id is
              included.
            </p>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={revisionsOpen}
        onClose={() => setRevisionsOpen(false)}
        title="Revision history"
        eyebrow={draft ? `${draft.name} · v${draft.version}` : undefined}
        wide
      >
        <div className="space-y-3">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Restoring a revision copies its widgets and settings into a{" "}
            <strong>new draft version</strong> through the normal update path.
            The stored history is never rewritten, and the restored draft is
            editable and publishable as usual.
          </p>
          <ModalError message={revisionsError} />
          {revisionsLoading ? (
            <div className="space-y-2 py-2">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : revisions.length === 0 && !revisionsError ? (
            <div className="rounded-xl border border-dashed border-dx-line p-4 text-center">
              <p className="text-sm text-slate-500 dark:text-slate-400">
                No revisions yet. Save or publish the draft to create history.
              </p>
              <Button
                className="mt-3"
                variant="primary"
                onClick={() => void save()}
                disabled={Boolean(busy)}
              >
                <Save size={14} /> Save draft now
              </Button>
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-[#1f2c40]">
              {revisions.map((revision) => (
                <li
                  key={revision.version}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5"
                >
                  <span className="font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    v{revision.version}
                  </span>
                  <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] uppercase text-slate-600 dark:bg-[#1a2740] dark:text-slate-300">
                    {revision.status}
                  </span>
                  <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                    {relativeTime(revision.createdAt)}
                    {revision.createdBy ? ` · ${revision.createdBy}` : ""}
                  </span>
                  <span className="max-w-full truncate font-mono text-[10px] text-slate-400">
                    {revision.checksum.replace(/^sha256:/, "").slice(0, 12)}
                  </span>
                  <span className="ml-auto">
                    <Button
                      variant="ghost"
                      onClick={() => void restoreRevision(revision.version)}
                      disabled={restoringVersion !== null}
                      aria-label={`Restore revision v${revision.version}`}
                    >
                      {restoringVersion === revision.version
                        ? "Restoring…"
                        : `Restore v${revision.version}`}
                    </Button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmAction)}
        title={confirmAction?.title ?? ""}
        message={confirmAction?.message}
        label={confirmAction?.label ?? "Confirm"}
        danger={confirmAction?.danger}
        busy={Boolean(busy) || restoringVersion !== null}
        onCancel={() => setConfirmAction(null)}
        onConfirm={() => {
          if (!confirmAction) return;
          const run = confirmAction.onConfirm;
          setConfirmAction(null);
          void run();
        }}
      />
    </div>
  );
}

/**
 * One preview-mode widget with live data: data widgets that declare a query
 * action fetch through the admin draft-preview lane (`widgetDataPayload` behind
 * GET /plugins/:id/preview/...), so the admin validates the real binding —
 * including honest provisioning errors — before publishing. Widgets without a
 * saved draft or a query action keep the placeholder preview.
 */
function PreviewWidgetCard({
  pluginId,
  widget,
}: {
  pluginId: string;
  widget: WorkspaceWidget;
}) {
  const isDataWidget = [
    "metric",
    "table",
    "chart",
    "list",
    "map",
    "kanban",
    "timeline",
  ].includes(widget.type);
  const query = useQuery({
    queryKey: [
      "plugin-preview-data",
      pluginId,
      widget.id,
      widget.resource ?? "",
      widget.onLoad ?? "",
    ],
    enabled:
      Boolean(pluginId) &&
      isDataWidget &&
      Boolean(widget.resource) &&
      Boolean(widget.onLoad),
    retry: false,
    staleTime: 30_000,
    queryFn: () =>
      fetchPluginPreviewData(
        pluginId,
        widget as { id: string; type: typeof widget.type },
        { limit: widget.type === "metric" ? 1 : 25 },
        widget.onLoad,
      ),
  });
  return (
    <SafeWidget
      widget={widget}
      preview
      data={query.data}
      dataLoading={query.isFetching}
      dataError={query.isError ? errorText(query.error) : null}
    />
  );
}
