// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useContext, useMemo, useState } from "react";
import { ArrowUpDown, Download, Eye } from "lucide-react";
import {
  safeCellText,
  type RuntimeWidget,
  type WidgetData,
} from "../../lib/workspaces";
import { WorkspaceActions } from "./WorkspaceActions";
import { RecordSelection } from "./RecordSelection";
import { formatFieldLabel } from "../../lib/lcdpFormat";
import { EmptyState, Skeleton } from "../ui";
import { SemanticBadge, summarizeCompactValue } from "./StructuredFieldView";
import {
  TicketStagePill,
  getFilterTabsForResource,
  matchesFilterTab,
  resolveTicketFlow,
} from "./TicketWorkflowTracker";
import { cn } from "../../lib/utils";

export function fieldLabel(name: string) {
  return formatFieldLabel(name);
}
export function RecordTable({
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
  const actions = useContext(WorkspaceActions);
  // Null-safe outside the member runtime (the admin builder preview renders
  // real data without a RecordSelection provider).
  const selection = useContext(RecordSelection);
  const select = selection?.select;
  const [sort, setSort] = useState<{ field: string; asc: boolean } | null>(
    null,
  );
  const [stageFilter, setStageFilter] = useState("all");
  const filterTabs = useMemo(
    () => getFilterTabsForResource(widget.resource),
    [widget.resource],
  );
  const columns = (widget.columns || data?.columns || []).filter(
    (column) => column !== "id",
  );
  const rawRows = data?.rows || [];
  const rows = useMemo(() => {
    const filtered =
      filterTabs.length && stageFilter !== "all"
        ? rawRows.filter((row) => matchesFilterTab(widget.resource, row, stageFilter))
        : rawRows;
    const list = [...filtered];
    if (sort)
      list.sort(
        (a, b) =>
          String(a[sort.field] ?? "").localeCompare(
            String(b[sort.field] ?? ""),
            undefined,
            { numeric: true },
          ) * (sort.asc ? 1 : -1),
      );
    return list;
  }, [rawRows, filterTabs.length, stageFilter, widget.resource, sort]);

  if (preview)
    return (
      <div className="rounded-xl border border-dx-line bg-dx-subtle p-5 text-xs text-dx-muted">
        Searchable records · {columns.map(fieldLabel).join(" / ")} · Details and
        actions
      </div>
    );
  if (loading) return <Skeleton className="h-48 w-full" />;
  if (error)
    return (
      <p role="alert" className="text-sm text-rose-600">
        {error}
      </p>
    );
  if (!rawRows.length)
    return (
      <EmptyState
        title="No matching records"
        message="Try changing your search or filters. New records will appear here after they are saved."
      />
    );
  return (
    <div>
      {filterTabs.length > 0 ? (
        <div
          role="tablist"
          aria-label="Workflow stage filters"
          className="mb-3 flex flex-wrap gap-1.5"
        >
          {filterTabs.map((tab) => {
            const count =
              tab.key === "all"
                ? rawRows.length
                : rawRows.filter((row) =>
                    matchesFilterTab(widget.resource, row, tab.key),
                  ).length;
            const active = stageFilter === tab.key;
            const activeTabTone =
              tab.tone === "amber"
                ? "border-amber-400 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200"
                : tab.tone === "emerald"
                  ? "border-emerald-400 bg-emerald-50 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-200"
                  : tab.tone === "rose"
                    ? "border-rose-400 bg-rose-50 text-rose-800 dark:border-rose-700 dark:bg-rose-950/60 dark:text-rose-200"
                    : tab.tone === "sky"
                      ? "border-sky-400 bg-sky-50 text-sky-800 dark:border-sky-700 dark:bg-sky-950/60 dark:text-sky-200"
                      : "border-teal-500 bg-teal-50 text-teal-800 dark:bg-teal-950/60 dark:text-teal-200";
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setStageFilter(tab.key)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold transition",
                  active
                    ? activeTabTone
                    : "border-dx-line bg-dx-surface text-dx-muted hover:text-dx-fg",
                )}
              >
                <span>{tab.label}</span>
                <span className="rounded-full bg-white/80 px-1.5 py-0.5 font-mono text-[10px] dark:bg-slate-900/70">
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      ) : null}
      <div className="mb-3 flex items-center justify-between text-xs text-dx-muted">
        <span>
          {stageFilter === "all"
            ? `${data?.total.toLocaleString()} records`
            : `${rows.length} / ${rawRows.length} loaded`}
        </span>
        <button
          type="button"
          className="flex items-center gap-1.5 rounded-lg border border-dx-line px-2.5 py-1.5 hover:bg-dx-subtle"
          disabled={!widget.onExport}
          onClick={() => {
            if (widget.onExport)
              void actions?.run(widget.onExport).catch(() => {});
          }}
        >
          <Download size={13} />
          Export this page
        </button>
      </div>
      <div className="overflow-x-auto rounded-xl border border-dx-line">
        <table className="min-w-full text-left text-xs">
          <thead className="bg-dx-subtle">
            <tr>
              {columns.map((column) => (
                <th
                  key={column}
                  className="whitespace-nowrap px-4 py-3 font-medium text-dx-muted"
                >
                  <button
                    type="button"
                    className="flex items-center gap-2"
                    onClick={() =>
                      setSort({
                        field: column,
                        asc: sort?.field === column ? !sort.asc : true,
                      })
                    }
                  >
                    {fieldLabel(column)}
                    <ArrowUpDown size={11} />
                  </button>
                </th>
              ))}
              <th className="px-3">
                <span className="sr-only">Details</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-dx-line">
            {rows.map((row, index) => (
              <tr
                key={String(row.id ?? index)}
                className="group hover:bg-dx-subtle/70"
              >
                {columns.map((column, i) => (
                  <td
                    key={column}
                    className="max-w-[19rem] truncate px-4 py-3.5"
                    title={safeCellText(row[column])}
                  >
                    {column === "status" &&
                    resolveTicketFlow(widget.resource, row).supported ? (
                      <TicketStagePill resource={widget.resource} row={row} showProgress />
                    ) : /status|severity|priority|stage|phase|tier|risk|ai_verification_status|ai_suggested_action|category/.test(
                        column,
                      ) ? (
                      <SemanticBadge fieldKey={column} value={row[column]} />
                    ) : column === "ai_confidence_score" &&
                      typeof row[column] === "number" ? (
                      <span className="font-mono text-xs font-semibold text-dx-fg">
                        {Math.round(Number(row[column]) * 100)}%
                      </span>
                    ) : i === 0 ? (
                      <button
                        type="button"
                        onClick={() => select?.(widget.resource || "", row)}
                        className="font-semibold text-dx-fg hover:text-teal-600"
                      >
                        {typeof row[column] === "object"
                          ? summarizeCompactValue(column, row[column])
                          : safeCellText(row[column])}
                      </button>
                    ) : (
                      <span className="text-dx-muted">
                        {typeof row[column] === "object"
                          ? summarizeCompactValue(column, row[column])
                          : safeCellText(row[column])}
                      </span>
                    )}
                  </td>
                ))}
                <td className="px-3">
                  <button
                    type="button"
                    aria-label={`View ${safeCellText(row.name ?? row.title ?? row.id)}`}
                    className="rounded-lg p-2 text-dx-muted hover:bg-dx-line"
                    onClick={() => select?.(widget.resource || "", row)}
                  >
                    <Eye size={15} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
