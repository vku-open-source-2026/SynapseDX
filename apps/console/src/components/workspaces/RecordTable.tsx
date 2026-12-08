// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useWorkspaceText } from "../../lib/workspace-copy";
import { useContext, useMemo, useState } from "react";
import { ArrowUpDown, Download, Eye } from "lucide-react";
import {
  buildWorkspaceRecordHref,
  isSafeRecordId,
  isSafeResourceKey,
  isSafeWidgetId,
  safeCellText,
  type RuntimeWidget,
  type WidgetData,
} from "../../lib/workspaces";
import { WorkspaceActions } from "./WorkspaceActions";
import { RecordSelection } from "./RecordSelection";
import { useI18n, fill } from "../../lib/i18n-context";
import { workspaceFieldLabel } from "../../lib/workspace-copy";
import type { Lang } from "../../lib/i18n-context";
import { relativeTime } from "../../lib/format";
import { EmptyState, ScrollRegion, Skeleton } from "../ui";
import { SemanticBadge, summarizeCompactValue } from "./StructuredFieldView";
import {
  TicketStagePill,
  getFilterTabsForResource,
  incidentQueueRank,
  matchesFilterTab,
  resolveTicketFlow,
} from "./TicketWorkflowTracker";
import { cn } from "../../lib/utils";

export function fieldLabel(name: string, lang: Lang = "en") {
  return workspaceFieldLabel(name, lang);
}

function formatCompactCell(column: string, raw: unknown): string {
  if (raw === null || raw === undefined || raw === "") return "—";
  if (typeof raw === "object") return summarizeCompactValue(column, raw);
  const text = safeCellText(raw);
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(text.trim())) {
    const rel = relativeTime(text);
    if (rel && rel !== "—") return rel;
    const parsed = new Date(text);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toLocaleString("vi-VN", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
    }
  }
  if (/^[a-f0-9]{24}$/i.test(text.trim())) {
    return `#…${text.trim().slice(-6)}`;
  }
  return text;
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
  const uiCopy = useWorkspaceText();
  const actions = useContext(WorkspaceActions);
  // Null-safe outside the member runtime (the admin builder preview renders
  // real data without a RecordSelection provider).
  const selection = useContext(RecordSelection);
  const select = selection?.select;
  const { m, lang } = useI18n();
  const [sort, setSort] = useState<{ field: string; asc: boolean } | null>(
    null,
  );
  // Operators triage the unverified lane first; "Tất cả" is still one click
  // away and keeps its full count.
  const [stageFilter, setStageFilter] = useState(() =>
    widget.resource === "incidents" ? "unverified" : "all",
  );
  const filterTabs = useMemo(
    () => getFilterTabsForResource(widget.resource),
    [widget.resource],
  );
  const rawColumns = (widget.columns || data?.columns || []).filter(
    (column) => column !== "id",
  );
  // Status pill on incidents already renders AI verification badge & % score.
  const columns =
    widget.resource === "incidents" && rawColumns.includes("status")
      ? rawColumns.filter(
          (c) =>
            c !== "ai_verification_status" &&
            c !== "ai_suggested_action" &&
            c !== "ai_confidence_score",
        )
      : rawColumns;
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
    else if (widget.resource === "incidents")
      // Keep unverified tickets at the top even when the operator switches
      // back to the full "Tất cả" lane.
      list.sort((a, b) => incidentQueueRank(a) - incidentQueueRank(b));
    return list;
  }, [rawRows, filterTabs.length, stageFilter, widget.resource, sort]);

  if (preview)
    return (
      <div className="rounded-xl border border-dx-line bg-dx-subtle p-5 text-xs text-dx-muted">
        {fill(m.workspace.searchPreview, {
          columns: columns.map(column => fieldLabel(column, lang)).join(" / "),
        })}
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
        title={m.workspace.noMatchingRecords}
        message={m.workspace.noMatchingHint}
      />
    );
  if (!rows.length)
    return (
      <div>
        {filterTabs.length > 0 ? (
          <div
            role="group"
            aria-label={m.workspace.stageFiltersLabel}
            className="mb-3 flex flex-wrap gap-1.5"
          >
            {filterTabs.map((tab) => (
              <button
                key={tab.key}
                type="button"
                aria-pressed={stageFilter === tab.key}
                onClick={() => setStageFilter(tab.key)}
                className="inline-flex items-center gap-1.5 rounded-full border border-dx-line bg-dx-surface px-3 py-1 text-[11px] font-semibold text-dx-muted"
              >
                <span>{uiCopy(tab.label)}</span>
              </button>
            ))}
          </div>
        ) : null}
        <EmptyState
          title={m.workspace.noFilterMatch}
          message={m.workspace.filterHidesRows}
          action={
            <button
              type="button"
              className="rounded-lg border border-dx-line px-3 py-1.5 text-xs font-semibold hover:bg-dx-subtle"
              onClick={() => setStageFilter('all')}
            >
              {m.workspace.clearFilter}
            </button>
          }
        />
      </div>
    );
  return (
    <div>
      {filterTabs.length > 0 ? (
        <div
          role="group"
          aria-label={m.workspace.stageFiltersLabel}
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
                aria-pressed={active}
                onClick={() => setStageFilter(tab.key)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold transition",
                  active
                    ? activeTabTone
                    : "border-dx-line bg-dx-surface text-dx-muted hover:text-dx-fg",
                )}
              >
                <span>{uiCopy(tab.label)}</span>
                <span className="rounded-full bg-white/80 px-1.5 py-0.5 font-mono text-[10px] dark:bg-slate-900/70">
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      ) : null}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-dx-muted">
        <span>
          {stageFilter === "all"
            ? fill(m.workspace.recordsTotal, {
                total: (data?.total ?? 0).toLocaleString(),
              })
            : fill(m.workspace.loadedCount, {
                shown: String(rows.length),
                total: String(rawRows.length),
              })}
        </span>
        <button
          type="button"
          className="flex items-center gap-1.5 rounded-lg border border-dx-line px-2.5 py-1.5 hover:bg-dx-subtle disabled:cursor-not-allowed disabled:opacity-60"
          disabled={!widget.onExport}
          title={
            widget.onExport
              ? m.workspace.downloadCsvTitle
              : m.workspace.exportDisabledHint
          }
          onClick={() => {
            if (widget.onExport)
              void actions?.run(widget.onExport).catch(() => {});
          }}
        >
          <Download size={13} />
          {m.workspace.exportPage}
        </button>
      </div>
      <ScrollRegion label={widget.title} className="max-h-[32rem] overflow-auto rounded-xl border border-dx-line">
        <table className="min-w-full text-left text-xs">
          <thead className="sticky top-0 z-10 bg-dx-subtle">
            <tr>
              {columns.map((column) => (
                <th
                  key={column}
                  className="whitespace-nowrap px-2.5 py-2.5 font-medium text-dx-muted"
                  aria-sort={
                    sort?.field === column
                      ? sort.asc
                        ? "ascending"
                        : "descending"
                      : "none"
                  }
                >
                  <button
                    type="button"
                    className="flex items-center gap-1.5"
                    aria-label={fill(m.workspace.sortBy, {
                      field: fieldLabel(column, lang),
                    })}
                    onClick={() =>
                      setSort({
                        field: column,
                        asc: sort?.field === column ? !sort.asc : true,
                      })
                    }
                  >
                    {fieldLabel(column, lang)}
                    <ArrowUpDown size={11} />
                  </button>
                </th>
              ))}
              <th className="sticky right-0 z-20 bg-dx-subtle px-2.5">
                <span className="sr-only">{m.workspace.detailsLabel}</span>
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
                    className={cn(
                      "px-2.5 py-2.5",
                      column === "status"
                        ? "min-w-[140px] whitespace-normal"
                        : "max-w-[13.5rem] truncate",
                    )}
                    title={safeCellText(row[column])}
                  >
                    {column === "status" &&
                    resolveTicketFlow(widget.resource, row).supported ? (
                      <span className="inline-flex flex-col gap-1">
                        <TicketStagePill resource={widget.resource} row={row} showProgress />
                        {!columns.includes("assigned_to") &&
                        !columns.includes("assignee") &&
                        (row.assignee || row.assigned_to) ? (
                          <span className="text-[11px] text-dx-muted">
                            {m.workspace.assigneeLabel} {formatCompactCell("assigned_to", row.assignee ?? row.assigned_to)}
                          </span>
                        ) : null}
                      </span>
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
                      (() => {
                        const id = String(row.id ?? "");
                        const params =
                          typeof window !== "undefined"
                            ? new URLSearchParams(window.location.search)
                            : null;
                        const product = params?.get("product") || "city";
                        const page = params?.get("page") || "";
                        const href =
                          id &&
                          widget.resource &&
                          isSafeRecordId(id) &&
                          isSafeResourceKey(widget.resource) &&
                          page
                            ? buildWorkspaceRecordHref(product, page, {
                                record: id,
                                resource: widget.resource,
                                ...(isSafeWidgetId(widget.id)
                                  ? { widget: widget.id }
                                  : {}),
                              })
                            : null;
                        // Hard rule: never show raw IDs as the clickable title.
                        // Prefer human-friendly fields (title/name/number) when the
                        // first column value looks like a technical ID.
                        const rawLabel =
                          typeof row[column] === "object"
                            ? summarizeCompactValue(column, row[column])
                            : safeCellText(row[column]);
                        const looksLikeId =
                          /^[a-f0-9]{16,}$/i.test(rawLabel.replace(/-/g, "")) ||
                          /^[A-Za-z0-9_.:-]{20,}$/.test(rawLabel);
                        const friendly =
                          safeCellText(
                            (row as Record<string, unknown>)["title"] ??
                              (row as Record<string, unknown>)["name"] ??
                              (row as Record<string, unknown>)["incident_number"] ??
                              (row as Record<string, unknown>)["incident_code"] ??
                              "",
                          ).trim();
                        const label = looksLikeId && friendly ? friendly : rawLabel;
                        const open = () =>
                          select?.(widget.resource || "", row);
                        if (!href) {
                          return (
                            <button
                              type="button"
                              onClick={open}
                              title={`${m.workspace.openDetails}: ${label}`}
                              className="font-semibold text-dx-fg hover:text-teal-600"
                            >
                              {label}
                            </button>
                          );
                        }
                        return (
                          <a
                            href={href}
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
                              e.preventDefault();
                              open();
                            }}
                            title={`${m.workspace.openDetails}: ${label} (${m.workspace.copyLink} / ${m.workspace.openInNewTab})`}
                            className="font-semibold text-dx-fg hover:text-teal-600 hover:underline"
                          >
                            {label}
                          </a>
                        );
                      })()
                    ) : (
                      <span className="text-dx-muted">
                        {formatCompactCell(column, row[column])}
                      </span>
                    )}
                  </td>
                ))}
                <td className="sticky right-0 bg-dx-surface/95 px-2.5 backdrop-blur-sm group-hover:bg-dx-subtle/95">
                  {(() => {
                    const id = String(row.id ?? "");
                    const params =
                      typeof window !== "undefined"
                        ? new URLSearchParams(window.location.search)
                        : null;
                    const product = params?.get("product") || "city";
                    const page = params?.get("page") || "";
                    const href =
                      id &&
                      widget.resource &&
                      isSafeRecordId(id) &&
                      isSafeResourceKey(widget.resource) &&
                      page
                        ? buildWorkspaceRecordHref(product, page, {
                            record: id,
                            resource: widget.resource,
                            ...(isSafeWidgetId(widget.id)
                              ? { widget: widget.id }
                              : {}),
                          })
                        : null;
                    const label = safeCellText(
                      row.name ?? row.title ?? row.id,
                    );
                    const open = () =>
                      select?.(widget.resource || "", row);
                    if (!href) {
                      return (
                        <button
                          type="button"
                          aria-label={fill(m.workspace.viewLabel, { label })}
                          title={`${m.workspace.openDetails}: ${label} (${m.workspace.copyLink})`}
                          className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-dx-line bg-dx-subtle/70 px-2.5 py-1 text-[11px] font-semibold text-dx-fg hover:border-teal-400 hover:bg-teal-50 hover:text-teal-700 dark:hover:bg-teal-950/50 dark:hover:text-teal-300"
                          onClick={open}
                        >
                          <Eye size={13} />
                          <span>{uiCopy("Xem")}</span>
                        </button>
                      );
                    }
                    return (
                      <a
                        href={href}
                        aria-label={fill(m.workspace.viewLabel, { label })}
                        title={`${m.workspace.openDetails}: ${label} (${m.workspace.copyLink})`}
                        className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-dx-line bg-dx-subtle/70 px-2.5 py-1 text-[11px] font-semibold text-dx-fg hover:border-teal-400 hover:bg-teal-50 hover:text-teal-700 dark:hover:bg-teal-950/50 dark:hover:text-teal-300"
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
                          e.preventDefault();
                          open();
                        }}
                      >
                        <Eye size={13} />
                        <span>{uiCopy("Xem")}</span>
                      </a>
                    );
                  })()}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollRegion>
    </div>
  );
}
