// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { createContext, useContext, useState } from "react";
import { ArrowRight } from "lucide-react";
import type { RuntimeWidget, WidgetData } from "../../lib/workspaces";
import { safeCellText } from "../../lib/workspaces";
import { formatEnumLabel } from "../../lib/lcdpFormat";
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
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [over, setOver] = useState("");
  const rows = data?.rows || [],
    group = widget.groupBy || widget.columns?.[1] || "status";
  const groups = [
    ...new Set([
      ...(widget.groups || []),
      ...rows.map((row) => String(row[group] ?? "Unassigned")),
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
      setError((failure as Error).message || "Status could not be updated.");
    } finally {
      setBusy(false);
      setOver("");
    }
  };
  return (
    <div aria-busy={busy}>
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
          Drag a card to change its status, or use the status menu on each card.
        </p>
      ) : null}
      {groups.length > 0 ? (
        <div className="mb-3 flex flex-wrap items-center gap-1.5 rounded-xl border border-dx-line bg-dx-subtle/60 p-2">
          {groups.map((status, idx) => {
            const count = rows.filter(
              (row) => String(row[group] ?? "Unassigned") === status,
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
            (row) => String(row[group] ?? "Unassigned") === status,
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
                    <button
                      onClick={() => select?.(widget.resource || "", row)}
                      className="block w-full text-left text-sm font-semibold text-dx-fg hover:text-teal-600"
                    >
                      {safeCellText(row[widget.columns?.[0] || "title"])}
                    </button>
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
                      <button
                        type="button"
                        onClick={() => select?.(widget.resource || "", row)}
                        className="inline-flex shrink-0 items-center gap-0.5 font-semibold text-teal-600 hover:underline dark:text-teal-400"
                      >
                        Flow <ArrowRight size={10} />
                      </button>
                    </div>
                    {writable ? (
                      <select
                        disabled={busy}
                        aria-label={`Status for ${safeCellText(row[widget.columns?.[0] || "title"])}`}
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
        <p className="p-6 text-sm text-dx-muted">No records yet.</p>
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
          <p className="text-[10px] text-dx-muted">{safeCellText(row[date])}</p>
          <button
            className="mt-1 text-sm font-semibold hover:text-teal-600"
            onClick={() => select?.(widget.resource || "", row)}
          >
            {safeCellText(row[widget.columns?.[0] || "title"])}
          </button>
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
        <li className="text-sm text-dx-muted">No timeline entries yet.</li>
      ) : null}
    </ol>
  );
}
/** Escaped React text nodes only; no HTML or executable URLs. */
export function MarkdownView({ text }: { text: string }) {
  return (
    <div className="space-y-3 text-sm leading-7">
      {text.split("\n").map((line, index) =>
        line.startsWith("### ") ? (
          <h4 key={index} className="text-base font-semibold">
            {line.slice(4)}
          </h4>
        ) : line.startsWith("## ") ? (
          <h3 key={index} className="text-lg font-semibold">
            {line.slice(3)}
          </h3>
        ) : line.startsWith("# ") ? (
          <h2 key={index} className="text-2xl font-semibold">
            {line.slice(2)}
          </h2>
        ) : line.startsWith("- ") ? (
          <p className="pl-4" key={index}>
            • {line.slice(2)}
          </p>
        ) : (
          <p key={index} className="whitespace-pre-wrap">
            {line || "\u00a0"}
          </p>
        ),
      )}
    </div>
  );
}
