// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useWorkspaceText } from "../../lib/workspace-copy";
import { createContext, useContext, useMemo, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import {
  ArrowRight,
  CheckCircle2,
  ShieldAlert,
  Sparkles,
  Workflow,
} from "lucide-react";
import type { RuntimeWidget, WidgetData } from "../../lib/workspaces";
import {
  buildWorkspaceRecordHref,
  isSafeRecordId,
  isSafeResourceKey,
  isSafeWidgetId,
  safeCellText,
} from "../../lib/workspaces";
import { formatEnumLabel } from "../../lib/lcdpFormat";
import { useI18n, fill } from "../../lib/i18n-context";
import { RecordSelection } from "./RecordSelection";
import {
  TicketStagePill,
  getStageColorClasses,
  resolveTicketFlow,
} from "./TicketWorkflowTracker";
import { cn } from "../../lib/utils";

export const BoardActions = createContext<{
  canMove: (widget: RuntimeWidget) => boolean;
  move: (
    widget: RuntimeWidget,
    row: Record<string, unknown>,
    status: string,
  ) => Promise<void>;
}>({ canMove: () => false, move: async () => {} });

function recordShareHref(
  widget: RuntimeWidget,
  row: Record<string, unknown>,
): string | null {
  const id = String(row.id ?? "");
  const params =
    typeof window !== "undefined"
      ? new URLSearchParams(window.location.search)
      : null;
  const product = params?.get("product") || "city";
  const page = params?.get("page") || "";
  if (
    !id ||
    !widget.resource ||
    !isSafeRecordId(id) ||
    !isSafeResourceKey(widget.resource) ||
    !page
  )
    return null;
  return buildWorkspaceRecordHref(product, page, {
    record: id,
    resource: widget.resource,
    ...(isSafeWidgetId(widget.id) ? { widget: widget.id } : {}),
  });
}

function openSharedRecord(
  event: ReactMouseEvent,
  select: ((resource: string, row: Record<string, unknown>) => void) | undefined,
  widget: RuntimeWidget,
  row: Record<string, unknown>,
) {
  if (
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey ||
    event.altKey ||
    event.button !== 0
  ) {
    return;
  }
  event.preventDefault();
  select?.(widget.resource || "", row);
}

export function KanbanView({
  widget,
  data,
}: {
  widget: RuntimeWidget;
  data?: WidgetData;
}) {
  // Null-safe outside the member runtime (admin builder preview).
  const selection = useContext(RecordSelection);
  const select = selection?.select;
  const actions = useContext(BoardActions);
  const { m } = useI18n();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [over, setOver] = useState("");
  const rows = data?.rows || [],
    group = widget.groupBy || widget.columns?.[1] || "status";
  const groups = [
    ...new Set([
      ...(widget.groups || []),
      ...rows.map((row) => String(row[group] ?? m.workspace.unassignedGroup)),
    ]),
  ];
  const writable = actions.canMove(widget);
  const move = async (row: Record<string, unknown>, status: string) => {
    if (busy || !writable || row[group] === status) return;
    setBusy(true);
    setError("");
    try {
      await actions.move(widget, row, status);
    } catch (failure) {
      setError((failure as Error).message || m.workspace.statusUpdateFailed);
    } finally {
      setBusy(false);
      setOver("");
    }
  };
  return (
    <div aria-busy={busy}>
      <div role="status" aria-live="polite" className="sr-only">
        {busy ? m.workspace.updatingStatus : null}
      </div>
      {error ? (
        <p
          role="alert"
          className="mb-3 rounded-lg bg-rose-50 p-3 text-xs text-rose-700"
        >
          {error}
        </p>
      ) : null}
      {writable ? (
        <p className="mb-3 text-xs text-dx-muted">
          {m.workspace.kanbanHint}
        </p>
      ) : null}
      {groups.length > 0 ? (
        <div className="mb-3 flex flex-wrap items-center gap-1.5 rounded-xl border border-dx-line bg-dx-subtle/60 p-2">
          {groups.map((status, idx) => {
            const count = rows.filter(
              (row) => String(row[group] ?? m.workspace.unassignedGroup) === status,
            ).length;
            const colTheme = getStageColorClasses(
              status,
              idx,
              groups.length,
              /reject|cancel|failed/.test(status.toLowerCase()),
            );
            return (
              <div key={status} className="flex items-center gap-1.5">
                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
                    colTheme.pill,
                  )}
                >
                  <span className={cn("h-1.5 w-1.5 rounded-full", colTheme.dot)} />
                  <span>{formatEnumLabel(status)}</span>
                  <span className="rounded-full bg-white/80 px-1.5 font-mono text-[10px] dark:bg-slate-900/70">
                    {count}
                  </span>
                </span>
                {idx < groups.length - 1 ? (
                  <ArrowRight size={12} className="text-dx-muted" />
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}
      <div className="flex gap-4 overflow-x-auto pb-3">
        {groups.map((status, colIdx) => {
          const colTheme = getStageColorClasses(
            status,
            colIdx,
            groups.length,
            /reject|cancel|failed/.test(status.toLowerCase()),
          );
          const colRows = rows.filter(
            (row) => String(row[group] ?? m.workspace.unassignedGroup) === status,
          );
          return (
          <section
            key={status}
            aria-label={`${status.replaceAll("_", " ")} column`}
            onDragOver={(event) => {
              if (writable && !busy) {
                event.preventDefault();
                setOver(status);
              }
            }}
            onDragLeave={() => setOver("")}
            onDrop={(event) => {
              event.preventDefault();
              const id = event.dataTransfer.getData(`application/x-dx-card`);
              const row = rows.find((row) => String(row.id) === id);
              if (row) void move(row, status);
            }}
            className={cn(
              "min-w-[256px] flex-1 overflow-hidden rounded-xl border transition",
              over === status
                ? "border-teal-400 bg-teal-50/70 dark:bg-teal-950/60"
                : "border-dx-line bg-dx-subtle/70",
            )}
          >
            <div className={cn("h-1.5 w-full", colTheme.arrowBg)} />
            <div className="p-3">
              <div className="mb-3 flex items-center justify-between text-xs font-semibold">
                <span className="flex items-center gap-1.5 text-dx-fg">
                  <span className={cn("h-2 w-2 rounded-full", colTheme.dot)} />
                  {formatEnumLabel(status)}
                </span>
                <span className={cn("rounded-full border px-2 py-0.5 font-mono text-[11px]", colTheme.pill)}>
                  {colRows.length}
                </span>
              </div>
              <div className="space-y-2.5">
                {colRows.map((row) => (
                  <article
                    key={String(row.id)}
                    aria-label={fill(m.workspace.taskInColumn, {
                      label: safeCellText(row[widget.columns?.[0] || "title"]),
                      status,
                    })}
                    title={m.workspace.dragHint}
                    draggable={writable && !busy}
                    onDragStart={(event) => {
                      event.dataTransfer.setData(
                        "application/x-dx-card",
                        String(row.id),
                      );
                      event.dataTransfer.effectAllowed = "move";
                    }}
                    className={cn(
                      "rounded-xl border border-l-4 border-dx-line bg-dx-surface p-3.5 shadow-sm transition hover:border-teal-400",
                      /reject|cancel|failed/.test(status.toLowerCase())
                        ? "border-l-rose-500"
                        : colIdx === groups.length - 1 || /done|complete|closed|resolved|approved/.test(status.toLowerCase())
                          ? "border-l-emerald-500"
                          : colIdx === 0 || /todo|pending|reported|open/.test(status.toLowerCase())
                            ? "border-l-amber-500"
                            : "border-l-sky-500",
                    )}
                  >
                    {(() => {
                      const href = recordShareHref(widget, row);
                      const label = safeCellText(row[widget.columns?.[0] || "title"]);
                      if (!href) {
                        return (
                          <button
                            onClick={() => select?.(widget.resource || "", row)}
                            title={fill(m.workspace.openCopyable, { label })}
                            className="block w-full text-left text-sm font-semibold text-dx-fg hover:text-teal-600"
                          >
                            {label}
                          </button>
                        );
                      }
                      return (
                        <a
                          href={href}
                          onClick={(e) => openSharedRecord(e, select, widget, row)}
                          title={fill(m.workspace.openCopyable, { label })}
                          className="block w-full text-left text-sm font-semibold text-dx-fg hover:text-teal-600"
                        >
                          {label}
                        </a>
                      );
                    })()}
                    {resolveTicketFlow(widget.resource, row).supported ? (
                      <div className="mt-2">
                        <TicketStagePill resource={widget.resource} row={row} showProgress />
                      </div>
                    ) : null}
                    <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px] text-dx-muted">
                      <span className="truncate">
                        {widget.columns
                          ?.slice(2)
                          .map((key) => safeCellText(row[key]))
                          .filter((text) => text && text !== "—")
                          .join(" · ") || "—"}
                      </span>
                      {(() => {
                        const href = recordShareHref(widget, row);
                        const label = safeCellText(row[widget.columns?.[0] || "title"]);
                        if (!href) {
                          return (
                            <button
                              type="button"
                              onClick={() => select?.(widget.resource || "", row)}
                              title={fill(m.workspace.openCopyable, { label })}
                              className="inline-flex shrink-0 items-center gap-0.5 font-semibold text-teal-600 hover:underline dark:text-teal-400"
                            >
                              {m.workspace.flowAction} <ArrowRight size={10} />
                            </button>
                          );
                        }
                        return (
                          <a
                            href={href}
                            onClick={(e) => openSharedRecord(e, select, widget, row)}
                            title={fill(m.workspace.openCopyable, { label })}
                            className="inline-flex shrink-0 items-center gap-0.5 font-semibold text-teal-600 hover:underline dark:text-teal-400"
                          >
                            {m.workspace.flowAction} <ArrowRight size={10} />
                          </a>
                        );
                      })()}
                    </div>
                    {writable ? (
                      <select
                        disabled={busy}
                        aria-label={fill(m.workspace.statusFor, {
                          label: safeCellText(row[widget.columns?.[0] || "title"]),
                        })}
                        value={String(row[group])}
                        onChange={(event) => void move(row, event.target.value)}
                        className="mt-3 w-full rounded-md border border-dx-line bg-dx-surface px-2 py-1.5 text-[11px]"
                      >
                        {groups.map((value) => (
                          <option key={value} value={value}>
                            {formatEnumLabel(value)}
                          </option>
                        ))}
                      </select>
                    ) : null}
                  </article>
                ))}
              </div>
            </div>
          </section>
          );
        })}
      </div>
      {!groups.length ? (
        <p className="p-6 text-sm text-dx-muted">{m.workspace.noRecordsYet}</p>
      ) : null}
    </div>
  );
}
export function TimelineView({
  widget,
  data,
}: {
  widget: RuntimeWidget;
  data?: WidgetData;
}) {
  // Null-safe outside the member runtime (admin builder preview).
  const selection = useContext(RecordSelection);
  const select = selection?.select;
  const date = widget.columns?.[1] || "createdAt";
  const { m } = useI18n();
  const rows = [...(data?.rows || [])].sort((a, b) =>
    String(a[date] || "").localeCompare(String(b[date] || "")),
  );
  return (
    <ol className="ml-2 space-y-6 border-l-2 border-dx-line pl-5">
      {rows.map((row) => {
        const flow = resolveTicketFlow(widget.resource, row);
        const dotColor = flow.supported
          ? getStageColorClasses(
              flow.currentStep?.key || "",
              flow.currentIndex,
              flow.totalSteps,
              flow.isRejected,
            ).dot
          : "bg-teal-500";
        return (
        <li key={String(row.id)} className="relative">
          <span className={cn("absolute -left-[25px] top-1.5 h-2.5 w-2.5 rounded-full ring-2 ring-dx-surface", dotColor)} />
          <p className="text-[10px] text-dx-muted" aria-label={safeCellText(row[date])}>{safeCellText(row[date])}</p>
          {(() => {
            const href = recordShareHref(widget, row);
            const label = safeCellText(row[widget.columns?.[0] || "title"]);
            if (!href) {
              return (
                <button
                  className="mt-1 text-sm font-semibold hover:text-teal-600"
                  title={fill(m.workspace.openCopyable, { label })}
                  onClick={() => select?.(widget.resource || "", row)}
                >
                  {label}
                </button>
              );
            }
            return (
              <a
                href={href}
                className="mt-1 inline-block text-sm font-semibold hover:text-teal-600"
                title={fill(m.workspace.openCopyable, { label })}
                onClick={(e) => openSharedRecord(e, select, widget, row)}
              >
                {label}
              </a>
            );
          })()}
          {flow.supported ? (
            <div className="mt-1.5">
              <TicketStagePill resource={widget.resource} row={row} showProgress />
            </div>
          ) : null}
          <p className="mt-1 text-xs text-dx-muted">
            {widget.columns
              ?.slice(2)
              .map((key) => safeCellText(row[key]))
              .join(" · ")}
          </p>
        </li>
        );
      })}
      {!rows.length ? (
        <li className="text-sm text-dx-muted">{m.workspace.timelineEmpty}</li>
      ) : null}
    </ol>
  );
}
export type WorkflowBlockColor =
  | "amber"
  | "sky"
  | "indigo"
  | "violet"
  | "cyan"
  | "teal"
  | "emerald"
  | "rose"
  | "slate";

export interface WorkflowBlockStep {
  label: string;
  color: WorkflowBlockColor;
  description: string;
}

export interface WorkflowBlockLoop {
  from: string;
  to: string;
  label?: string;
}

export interface ParsedWorkflowBlock {
  title: string;
  subtitle?: string;
  steps: WorkflowBlockStep[];
  branch?: WorkflowBlockStep;
  parallels?: WorkflowBlockStep[];
  loops?: WorkflowBlockLoop[];
}

const VALID_WORKFLOW_COLORS = new Set<string>([
  "amber",
  "sky",
  "indigo",
  "violet",
  "cyan",
  "teal",
  "emerald",
  "rose",
  "slate",
]);

function normalizeBlockColor(value: string | undefined): WorkflowBlockColor {
  const c = (value || "").trim().toLowerCase();
  return VALID_WORKFLOW_COLORS.has(c) ? (c as WorkflowBlockColor) : "sky";
}

function parseStepSpec(raw: string): WorkflowBlockStep | null {
  const parts = raw.split("|").map((p) => p.trim());
  const label = parts[0];
  if (!label) return null;
  if (parts.length === 1) {
    return { label, color: "sky", description: "" };
  }
  if (parts.length === 2) {
    const maybeColor = parts[1].toLowerCase();
    if (VALID_WORKFLOW_COLORS.has(maybeColor)) {
      return { label, color: maybeColor as WorkflowBlockColor, description: "" };
    }
    return { label, color: "sky", description: parts[1] };
  }
  return {
    label,
    color: normalizeBlockColor(parts[1]),
    description: parts.slice(2).join(" | "),
  };
}

export function parseWorkflowBlock(raw: string): ParsedWorkflowBlock {
  const lines = raw.replace(/\r/g, "").split("\n");
  let title = "";
  let subtitle: string | undefined;
  const steps: WorkflowBlockStep[] = [];
  let branch: WorkflowBlockStep | undefined;
  const parallels: WorkflowBlockStep[] = [];
  const loops: WorkflowBlockLoop[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line === "steps:") continue;
    if (/^title:/i.test(line)) {
      title = line.replace(/^title:/i, "").trim() || title;
      continue;
    }
    if (/^subtitle:/i.test(line)) {
      subtitle = line.replace(/^subtitle:/i, "").trim() || undefined;
      continue;
    }
    if (/^branch:/i.test(line)) {
      const parsed = parseStepSpec(line.replace(/^branch:/i, "").trim());
      if (parsed) branch = { ...parsed, color: parsed.color || "rose" };
      continue;
    }
    if (/^parallel:/i.test(line)) {
      const parsed = parseStepSpec(line.replace(/^parallel:/i, "").trim());
      if (parsed) parallels.push({ ...parsed, color: parsed.color || "indigo" });
      continue;
    }
    if (/^loop:/i.test(line)) {
      const spec = line.replace(/^loop:/i, "").trim();
      const [pair, label] = spec.split("|").map((s) => s.trim());
      const arrowParts = (pair || "").split(/->|→/).map((s) => s.trim());
      if (arrowParts[0] && arrowParts[1]) {
        loops.push({ from: arrowParts[0], to: arrowParts[1], label: label || "Lặp lại ↺" });
      }
      continue;
    }
    const bullet = line.replace(/^[-*]\s+/, "").replace(/^\d+\.\s+/, "");
    const step = parseStepSpec(bullet);
    if (step) steps.push(step);
  }

  return {
    title,
    subtitle,
    steps,
    branch,
    ...(parallels.length ? { parallels } : {}),
    ...(loops.length ? { loops } : {}),
  };
}

const WORKFLOW_CARD_STYLES: Record<
  WorkflowBlockColor,
  { bar: string; card: string; badge: string; dot: string }
> = {
  amber: {
    bar: "from-amber-500 to-orange-500",
    card: "border-amber-200 bg-amber-50/70 dark:border-amber-800/80 dark:bg-amber-950/35",
    badge: "bg-amber-100 text-amber-800 dark:bg-amber-900/70 dark:text-amber-200",
    dot: "bg-amber-500",
  },
  sky: {
    bar: "from-sky-500 to-blue-600",
    card: "border-sky-200 bg-sky-50/70 dark:border-sky-800/80 dark:bg-sky-950/35",
    badge: "bg-sky-100 text-sky-800 dark:bg-sky-900/70 dark:text-sky-200",
    dot: "bg-sky-500",
  },
  indigo: {
    bar: "from-indigo-500 to-blue-600",
    card: "border-indigo-200 bg-indigo-50/70 dark:border-indigo-800/80 dark:bg-indigo-950/35",
    badge: "bg-indigo-100 text-indigo-800 dark:bg-indigo-900/70 dark:text-indigo-200",
    dot: "bg-indigo-500",
  },
  violet: {
    bar: "from-violet-600 via-fuchsia-500 to-pink-500",
    card: "border-violet-200 bg-violet-50/70 dark:border-violet-800/80 dark:bg-violet-950/35",
    badge: "bg-violet-100 text-violet-800 dark:bg-violet-900/70 dark:text-violet-200",
    dot: "bg-violet-500",
  },
  cyan: {
    bar: "from-cyan-500 to-teal-500",
    card: "border-cyan-200 bg-cyan-50/70 dark:border-cyan-800/80 dark:bg-cyan-950/35",
    badge: "bg-cyan-100 text-cyan-800 dark:bg-cyan-900/70 dark:text-cyan-200",
    dot: "bg-cyan-500",
  },
  teal: {
    bar: "from-teal-500 to-emerald-500",
    card: "border-teal-200 bg-teal-50/70 dark:border-teal-800/80 dark:bg-teal-950/35",
    badge: "bg-teal-100 text-teal-800 dark:bg-teal-900/70 dark:text-teal-200",
    dot: "bg-teal-500",
  },
  emerald: {
    bar: "from-emerald-500 to-green-600",
    card: "border-emerald-200 bg-emerald-50/70 dark:border-emerald-800/80 dark:bg-emerald-950/35",
    badge: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/70 dark:text-emerald-200",
    dot: "bg-emerald-500",
  },
  rose: {
    bar: "from-rose-500 to-red-500",
    card: "border-rose-200 bg-rose-50/70 dark:border-rose-800/80 dark:bg-rose-950/35",
    badge: "bg-rose-100 text-rose-800 dark:bg-rose-900/70 dark:text-rose-200",
    dot: "bg-rose-500",
  },
  slate: {
    bar: "from-slate-500 to-slate-600",
    card: "border-slate-200 bg-slate-50/70 dark:border-slate-700 dark:bg-slate-900/50",
    badge: "bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-200",
    dot: "bg-slate-500",
  },
};

function WorkflowFlowDiagram({ raw }: { raw: string }) {
  const uiCopy = useWorkspaceText();
  const parsed = parseWorkflowBlock(raw);
  const { m } = useI18n();
  const [viewMode, setViewMode] = useState<"graph" | "cards">("graph");
  const title = parsed.title || m.workspace.workflowDefaultTitle;
  const steps = parsed.steps;

  // Build 2D non-linear node/edge topology from parsed markdown steps + branch/parallel/loop directives.
  const graph = useMemo(() => {
    const parallels = parsed.parallels || [];
    const hasBranch = Boolean(parsed.branch);
    const hasParallels = parallels.length > 0;
    const mainRow = hasBranch || hasParallels ? 1 : 0;

    type NodeSpec = {
      id: string;
      step: WorkflowBlockStep;
      col: number;
      row: number;
      kind: "start" | "gate" | "step" | "parallel" | "done" | "reject";
      stepBadge?: string;
    };
    const nodes: NodeSpec[] = [];
    const edges: Array<{ from: string; to: string; label?: string; kind: "main" | "branch" | "reject" | "loop" }> = [];

    let gateIdx = steps.findIndex(
      (s) =>
        s.color === "violet" ||
        /ai|decision|duyệt|thẩm định|kiểm tra|nghiệm thu|xác minh/i.test(s.label),
    );
    if (gateIdx < 0 && steps.length >= 2) gateIdx = 1;

    steps.forEach((step, idx) => {
      const isGate =
        step.color === "violet" ||
        /ai|decision|duyệt|thẩm định|kiểm tra|nghiệm thu|xác minh/i.test(step.label);
      const isEnd = idx === steps.length - 1 || step.color === "emerald";
      nodes.push({
        id: `s-${idx}`,
        step,
        col: idx,
        row: mainRow,
        kind: idx === 0 ? "start" : isGate ? "gate" : isEnd ? "done" : "step",
        stepBadge: fill(m.workspace.workflowStep, { index: String(idx + 1) }),
      });
      if (idx > 0) {
        edges.push({ from: `s-${idx - 1}`, to: `s-${idx}`, kind: "main" });
      }
    });

    if (parsed.branch && steps.length > 0) {
      const anchor = Math.max(0, gateIdx >= 0 ? gateIdx : 0);
      const branchCol = Math.min(Math.max(anchor + 1, 1), Math.max(steps.length - 1, 1));
      nodes.push({
        id: "branch-reject",
        step: parsed.branch,
        col: branchCol,
        row: 0,
        kind: "reject",
        stepBadge: "Rẽ nhánh",
      });
      edges.push({
        from: `s-${anchor}`,
        to: "branch-reject",
        label: parsed.branch.label,
        kind: "reject",
      });
    }

    if (hasParallels && steps.length > 0) {
      const forkIdx = Math.max(0, gateIdx >= 0 ? gateIdx : 0);
      const joinIdx = Math.min(steps.length - 1, forkIdx + 2);
      parallels.forEach((p, pIdx) => {
        const pid = `p-${pIdx}`;
        const pCol = Math.min(steps.length - 1, forkIdx + 1);
        const pRow = hasBranch ? 2 + pIdx : 1 + pIdx;
        nodes.push({
          id: pid,
          step: p,
          col: pCol,
          row: pRow,
          kind: "parallel",
          stepBadge: "Song song",
        });
        edges.push({ from: `s-${forkIdx}`, to: pid, label: "Song song", kind: "branch" });
        if (joinIdx > pCol) {
          edges.push({ from: pid, to: `s-${joinIdx}`, kind: "branch" });
        }
      });
    }

    const findNodeId = (needle: string) => {
      const low = needle.toLowerCase();
      return nodes.find((n) => n.step.label.toLowerCase().includes(low))?.id;
    };

    if (parsed.loops?.length) {
      for (const lp of parsed.loops) {
        const fromId = findNodeId(lp.from);
        const toId = findNodeId(lp.to);
        if (fromId && toId) {
          edges.push({ from: fromId, to: toId, label: lp.label || "Lặp lại ↺", kind: "loop" });
        }
      }
    } else {
      // Infer natural rework loop when a middle review/verify gate follows an execution step.
      const reviewIdx = steps.findIndex(
        (s, idx) =>
          idx > 0 &&
          idx < steps.length - 1 &&
          /nghiệm thu|thẩm định|review|verify|kiểm tra/i.test(s.label),
      );
      if (reviewIdx > 0) {
        edges.push({
          from: `s-${reviewIdx}`,
          to: `s-${reviewIdx - 1}`,
          label: "Sửa lại ↺",
          kind: "loop",
        });
      }
    }

    const maxCol = nodes.reduce((acc, n) => Math.max(acc, n.col), 0);
    const maxRow = nodes.reduce((acc, n) => Math.max(acc, n.row), 0);
    return { nodes, edges, maxCol, maxRow };
  }, [parsed, steps, m.workspace.workflowStep]);

  const NODE_W = 186;
  const NODE_H = 104;
  const COL_GAP = 42;
  const ROW_GAP = 28;
  const PAD_X = 16;
  const PAD_Y = 18;
  const svgW = Math.max(380, PAD_X * 2 + (graph.maxCol + 1) * NODE_W + graph.maxCol * COL_GAP);
  const svgH = Math.max(150, PAD_Y * 2 + (graph.maxRow + 1) * NODE_H + graph.maxRow * ROW_GAP + (graph.edges.some((e) => e.kind === "loop") ? 30 : 0));
  const posOf = (col: number, row: number) => ({
    x: PAD_X + col * (NODE_W + COL_GAP),
    y: PAD_Y + row * (NODE_H + ROW_GAP),
  });
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));

  return (
    <div className="my-4 overflow-hidden rounded-2xl border border-dx-line bg-dx-surface shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dx-line bg-gradient-to-r from-amber-50/80 via-sky-50/70 to-emerald-50/80 px-4 py-2.5 dark:from-amber-950/30 dark:via-sky-950/25 dark:to-emerald-950/30">
        <div className="flex items-center gap-2">
          <Workflow size={15} className="text-teal-600" />
          <span className="text-xs font-bold text-dx-fg">{title}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {parsed.subtitle ? (
            <span className="rounded-full border border-dx-line bg-white/80 px-2.5 py-0.5 text-[10px] font-semibold text-dx-muted dark:bg-slate-900/80">
              {parsed.subtitle}
            </span>
          ) : null}
          {steps.length > 0 ? (
            <div className="inline-flex rounded-lg border border-dx-line bg-dx-surface p-0.5 text-[10px] font-semibold">
              <button
                type="button"
                onClick={() => setViewMode("graph")}
                className={cn(
                  "rounded-md px-2 py-0.5 transition",
                  viewMode === "graph" ? "bg-teal-600 text-white" : "text-dx-muted hover:text-dx-fg",
                )}
              >
                {uiCopy("Đồ thị phi tuyến")}
              </button>
              <button
                type="button"
                onClick={() => setViewMode("cards")}
                className={cn(
                  "rounded-md px-2 py-0.5 transition",
                  viewMode === "cards" ? "bg-teal-600 text-white" : "text-dx-muted hover:text-dx-fg",
                )}
              >
                {uiCopy("Danh sách bước")}
              </button>
            </div>
          ) : null}
        </div>
      </div>

      {viewMode === "graph" && steps.length > 0 ? (
        <div className="overflow-x-auto p-3">
          <div className="relative" style={{ width: svgW, height: svgH }}>
            <svg width={svgW} height={svgH} className="pointer-events-none absolute inset-0" aria-hidden="true">
              <defs>
                <marker id="wiki-arr-main" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                  <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#14b8a6" />
                </marker>
                <marker id="wiki-arr-branch" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                  <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#6366f1" />
                </marker>
                <marker id="wiki-arr-reject" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                  <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#f43f5e" />
                </marker>
                <marker id="wiki-arr-loop" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                  <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#f59e0b" />
                </marker>
              </defs>
              {graph.edges.map((edge, idx) => {
                const a = byId.get(edge.from);
                const b = byId.get(edge.to);
                if (!a || !b) return null;
                const p1 = posOf(a.col, a.row);
                const p2 = posOf(b.col, b.row);
                let d = "";
                let lx = 0;
                let ly = 0;
                if (edge.kind === "loop") {
                  const sx = p1.x + NODE_W / 2;
                  const sy = p1.y + NODE_H;
                  const tx = p2.x + NODE_W / 2;
                  const ty = p2.y + NODE_H;
                  const depth = Math.max(sy, ty) + 28;
                  d = `M ${sx} ${sy} C ${sx} ${depth}, ${tx} ${depth}, ${tx} ${ty}`;
                  lx = (sx + tx) / 2;
                  ly = depth - 4;
                } else if (a.col === b.col) {
                  const sx = p1.x + NODE_W / 2;
                  const sy = a.row < b.row ? p1.y + NODE_H : p1.y;
                  const tx = p2.x + NODE_W / 2;
                  const ty = a.row < b.row ? p2.y : p2.y + NODE_H;
                  d = `M ${sx} ${sy} L ${tx} ${ty}`;
                  lx = sx + 6;
                  ly = (sy + ty) / 2;
                } else {
                  const sx = p1.x + NODE_W;
                  const sy = p1.y + NODE_H / 2;
                  const tx = p2.x;
                  const ty = p2.y + NODE_H / 2;
                  const mid = (sx + tx) / 2;
                  d = `M ${sx} ${sy} C ${mid} ${sy}, ${mid} ${ty}, ${tx} ${ty}`;
                  lx = mid;
                  ly = (sy + ty) / 2 - 6;
                }
                const color =
                  edge.kind === "reject"
                    ? "#f43f5e"
                    : edge.kind === "loop"
                      ? "#f59e0b"
                      : edge.kind === "branch"
                        ? "#6366f1"
                        : "#14b8a6";
                const marker =
                  edge.kind === "reject"
                    ? "url(#wiki-arr-reject)"
                    : edge.kind === "loop"
                      ? "url(#wiki-arr-loop)"
                      : edge.kind === "branch"
                        ? "url(#wiki-arr-branch)"
                        : "url(#wiki-arr-main)";
                return (
                  <g key={`${edge.from}-${edge.to}-${idx}`}>
                    <path
                      d={d}
                      fill="none"
                      stroke={color}
                      strokeWidth={1.75}
                      strokeDasharray={edge.kind === "reject" || edge.kind === "loop" ? "5 3" : undefined}
                      markerEnd={marker}
                      opacity={0.85}
                    />
                    {edge.label ? (
                      <text x={lx} y={ly} textAnchor="middle" fontSize={9.5} fontWeight={700} fill={color}>
                        {edge.label}
                      </text>
                    ) : null}
                  </g>
                );
              })}
            </svg>
            {graph.nodes.map((node) => {
              const p = posOf(node.col, node.row);
              const style = WORKFLOW_CARD_STYLES[node.step.color] || WORKFLOW_CARD_STYLES.sky;
              return (
                <div
                  key={node.id}
                  style={{ position: "absolute", left: p.x, top: p.y, width: NODE_W, height: NODE_H }}
                  className={cn("overflow-hidden rounded-xl border shadow-2xs", style.card)}
                >
                  <div className={cn("h-1 w-full bg-gradient-to-r", style.bar)} />
                  <div className="flex h-[calc(100%-4px)] flex-col justify-start px-3 py-2">
                    <div className="flex shrink-0 items-center justify-between gap-1">
                      <span className={cn("inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase", style.badge)}>
                        <span className={cn("h-1.5 w-1.5 rounded-full", style.dot)} />
                        {node.kind === "gate" ? `◆ ${node.stepBadge}` : node.stepBadge}
                      </span>
                      {node.kind === "gate" ? (
                        <Sparkles size={11} className="shrink-0 text-violet-600 dark:text-violet-300" />
                      ) : node.kind === "done" ? (
                        <CheckCircle2 size={11} className="shrink-0 text-emerald-600 dark:text-emerald-300" />
                      ) : null}
                    </div>
                    <h5 className="mt-1.5 shrink-0 line-clamp-2 text-[11px] font-bold leading-4 text-dx-fg" title={node.step.label}>
                      {node.step.label}
                    </h5>
                    {node.step.description ? (
                      <p className="mt-1 line-clamp-2 text-[10px] leading-3.5 text-dx-muted" title={node.step.description}>
                        {node.step.description}
                      </p>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="overflow-x-auto p-4">
          <div className="flex min-w-max items-stretch gap-2.5">
            {steps.map((step, index) => {
              const style = WORKFLOW_CARD_STYLES[step.color] || WORKFLOW_CARD_STYLES.sky;
              const isAi = step.color === "violet" || /ai|decision/i.test(step.label);
              const isEnd = index === steps.length - 1 || step.color === "emerald";
              return (
                <div key={`${step.label}-${index}`} className="flex items-center gap-2.5">
                  <div
                    className={cn(
                      "w-48 overflow-hidden rounded-xl border transition shadow-2xs",
                      style.card,
                    )}
                  >
                    <div className={cn("h-1.5 w-full bg-gradient-to-r", style.bar)} />
                    <div className="p-3">
                      <div className="flex items-center justify-between gap-1.5">
                        <span
                          className={cn(
                            "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase",
                            style.badge,
                          )}
                        >
                          <span className={cn("h-1.5 w-1.5 rounded-full", style.dot)} />
                          {fill(m.workspace.workflowStep, { index: String(index + 1) })}
                        </span>
                        {isAi ? (
                          <Sparkles size={13} className="text-violet-600 dark:text-violet-300" />
                        ) : isEnd ? (
                          <CheckCircle2 size={13} className="text-emerald-600 dark:text-emerald-300" />
                        ) : null}
                      </div>
                      <h5 className="mt-2 text-xs font-bold leading-snug text-dx-fg">
                        {step.label}
                      </h5>
                      {step.description ? (
                        <p className="mt-1 text-[11px] leading-4 text-dx-muted">
                          {step.description}
                        </p>
                      ) : null}
                    </div>
                  </div>
                  {index < steps.length - 1 ? (
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-teal-200 bg-teal-50 text-teal-600 dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-300">
                      <ArrowRight size={13} />
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {parsed.branch && viewMode === "cards" ? (
        <div className="flex items-start gap-2 border-t border-rose-200/80 bg-rose-50/70 px-4 py-2.5 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/35 dark:text-rose-200">
          <ShieldAlert size={14} className="mt-0.5 shrink-0 text-rose-600" />
          <span>
            <strong className="font-bold">{fill(m.workspace.workflowBranch, { label: parsed.branch.label })}</strong>{" "}
            {parsed.branch.description}
          </span>
        </div>
      ) : null}
    </div>
  );
}

function renderInlineNodes(text: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https:\/\/[^\s)]+\))/g);
  return parts.map((part, idx) => {
    const link = /^\[([^\]]+)\]\((https:\/\/[^\s)]+)\)$/.exec(part);
    if (link) {
      try {
        const url = new URL(link[2]);
        if (url.protocol === "https:" && !url.username && !url.password) {
          return <a key={idx} className="text-dx-accent underline" href={url.href} target="_blank" rel="noreferrer">{link[1]}</a>;
        }
      } catch {
        return part;
      }
    }
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-dx-fg">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={idx}
          className="rounded bg-dx-subtle px-1.5 py-0.5 font-mono text-[12px] text-indigo-700 dark:text-indigo-300"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return part;
  });
}

function parseTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

/** Render Markdown as React elements with validated HTTPS links. */
export function MarkdownView({ text }: { text: string }) {
  const lines = text.replace(/\r/g, "").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code blocks (`workflow` renders visual diagram; others render safe code block)
    if (line.trim().startsWith("```")) {
      const lang = line.trim().slice(3).trim().toLowerCase();
      const body: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        body.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      if (lang === "workflow") {
        blocks.push(<WorkflowFlowDiagram key={`wf-${blocks.length}`} raw={body.join("\n")} />);
      } else {
        blocks.push(
          <pre
            key={`code-${blocks.length}`}
            className="my-2 overflow-x-auto rounded-xl border border-dx-line bg-slate-950 p-3 font-mono text-xs leading-5 text-slate-100"
          >
            {body.join("\n")}
          </pre>,
        );
      }
      continue;
    }

    // Markdown table
    if (
      line.trim().startsWith("|") &&
      i + 1 < lines.length &&
      /^\s*\|[\s:-]+\|/.test(lines[i + 1])
    ) {
      const headers = parseTableRow(line);
      i += 2;
      const bodyRows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        bodyRows.push(parseTableRow(lines[i]));
        i += 1;
      }
      blocks.push(
        <div
          key={`tbl-${blocks.length}`}
          className="my-3 overflow-x-auto rounded-xl border border-dx-line"
        >
          <table className="min-w-full text-left text-xs">
            <thead className="bg-dx-subtle">
              <tr>
                {headers.map((h, idx) => (
                  <th
                    key={idx}
                    className="whitespace-nowrap px-3.5 py-2.5 font-semibold text-dx-fg"
                  >
                    {renderInlineNodes(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-dx-line bg-dx-surface">
              {bodyRows.map((row, rIdx) => (
                <tr key={rIdx} className="hover:bg-dx-subtle/50">
                  {headers.map((_, cIdx) => (
                    <td key={cIdx} className="px-3.5 py-2 text-dx-muted">
                      {renderInlineNodes(row[cIdx] ?? "")}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    // Callout blockquote
    if (line.startsWith("> ")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].startsWith("> ")) {
        quoteLines.push(lines[i].slice(2));
        i += 1;
      }
      blocks.push(
        <blockquote
          key={`quote-${blocks.length}`}
          className="my-2 rounded-r-xl border-l-4 border-teal-500 bg-teal-50/60 px-4 py-2.5 text-xs leading-6 text-teal-900 dark:bg-teal-950/35 dark:text-teal-100"
        >
          {quoteLines.map((q, qIdx) => (
            <p key={qIdx}>{renderInlineNodes(q)}</p>
          ))}
        </blockquote>,
      );
      continue;
    }

    if (line.trim() === "---") {
      blocks.push(<hr key={`hr-${blocks.length}`} className="my-3 border-dx-line" />);
      i += 1;
      continue;
    }

    if (line.startsWith("### ")) {
      blocks.push(
        <h4 key={`h3-${blocks.length}`} className="pt-2 text-base font-bold text-dx-fg">
          {renderInlineNodes(line.slice(4))}
        </h4>,
      );
      i += 1;
      continue;
    }

    if (line.startsWith("## ")) {
      blocks.push(
        <h3
          key={`h2-${blocks.length}`}
          className="border-b border-dx-line/70 pb-1 pt-2 text-lg font-bold text-dx-fg"
        >
          {renderInlineNodes(line.slice(3))}
        </h3>,
      );
      i += 1;
      continue;
    }

    if (line.startsWith("# ")) {
      blocks.push(
        <h2 key={`h1-${blocks.length}`} className="text-xl font-bold tracking-tight text-dx-fg sm:text-2xl">
          {renderInlineNodes(line.slice(2))}
        </h2>,
      );
      i += 1;
      continue;
    }

    if (line.startsWith("- ") || /^\d+\.\s+/.test(line)) {
      const ordered = /^\d+\.\s+/.test(line);
      const listItems: string[] = [];
      while (
        i < lines.length &&
        (ordered ? /^\d+\.\s+/.test(lines[i]) : lines[i].startsWith("- "))
      ) {
        listItems.push(
          ordered ? lines[i].replace(/^\d+\.\s+/, "") : lines[i].slice(2),
        );
        i += 1;
      }
      blocks.push(
        ordered ? (
          <ol key={`ol-${blocks.length}`} className="list-decimal space-y-1 pl-6 text-sm leading-6 text-dx-fg">
            {listItems.map((item, idx) => (
              <li key={idx}>{renderInlineNodes(item)}</li>
            ))}
          </ol>
        ) : (
          <ul key={`ul-${blocks.length}`} className="list-disc space-y-1 pl-6 text-sm leading-6 text-dx-fg">
            {listItems.map((item, idx) => (
              <li key={idx}>{renderInlineNodes(item)}</li>
            ))}
          </ul>
        ),
      );
      continue;
    }

    if (!line.trim()) {
      i += 1;
      continue;
    }

    blocks.push(
      <p key={`p-${blocks.length}`} className="whitespace-pre-wrap text-sm leading-7 text-dx-fg">
        {renderInlineNodes(line)}
      </p>,
    );
    i += 1;
  }

  return <div className="space-y-3 text-sm leading-7">{blocks}</div>;
}
