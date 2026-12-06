// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** Runtime widget card: loads DX widget data and executes bound forms in DX. */
import { useContext, useEffect, useId, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ListChecks } from "lucide-react";
import { CodeWidget } from "./CodeWidget";
import { SafeWidget } from "./SafeWidget";
import { WorkspaceActions } from "./WorkspaceActions";
import { RecordSelection } from "./RecordSelection";
import { BoardActions } from "./CollectionViews";
import { TaskDecisionDesk } from "./TaskDecisionDesk";
import type { WidgetData, WorkflowSdkVersions } from "../../lib/workspaces";
import { useI18n, fill } from "../../lib/i18n-context";
import {
  parseWidgetData,
  formReasonMessage,
  isSafeRecordId,
  isTaskDecisionBoard,
  type RuntimeWidget,
} from "../../lib/workspaces";

const DEFAULT_PAGE_SIZE = 50;

function paginationState(
  data: WidgetData | undefined,
  offset: number,
  previousOffsets: number[],
) {
  const currentOffset = data?.offset ?? offset;
  const previousOffset = previousOffsets.at(-1);
  const historyStep =
    previousOffset !== undefined && currentOffset > previousOffset
      ? currentOffset - previousOffset
      : 0;
  // The response is authoritative. Older endpoints may omit limit, so retain
  // the visited page step before falling back to the loaded/requested size.
  const pageSize =
    data?.limit ??
    (historyStep > 0
      ? historyStep
      : data?.rows.length || DEFAULT_PAGE_SIZE);
  const total = data?.total ?? 0;
  const rowCount = data?.rows.length ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const currentPage = Math.min(
    totalPages,
    Math.floor(currentOffset / pageSize) + 1,
  );
  const nextOffset = currentOffset + (data?.limit ?? rowCount);
  return {
    currentPage,
    totalPages,
    rangeStart: rowCount ? currentOffset + 1 : 0,
    rangeEnd: rowCount ? Math.min(total, currentOffset + rowCount) : 0,
    total,
    nextOffset,
    hasNext: rowCount > 0 && nextOffset < total,
  };
}

export function RuntimeWidgetCard({
  installedId,
  widgets = [],
  product,
  widget,
  cacheScope,
  formUnavailableReason,
  sdkVersions,
  showTaskDecisionDesk = true,
}: {
  installedId: string;
  widgets?: RuntimeWidget[];
  product?: string;
  widget: RuntimeWidget;
  cacheScope: string;
  formUnavailableReason?: string | null;
  sdkVersions?: WorkflowSdkVersions | null;
  showTaskDecisionDesk?: boolean;
}) {
  const actions = useContext(WorkspaceActions);
  const selection = useContext(RecordSelection);
  const queryClient = useQueryClient();
  const [offset, setOffset] = useState(0),
    [search, setSearch] = useState(""),
    [term, setTerm] = useState(""),
    [bbox, setBbox] = useState(""),
    [mineOnly, setMineOnly] = useState(false);
  const [previousOffsets, setPreviousOffsets] = useState<number[]>([]);
  const [taskDecisionIds, setTaskDecisionIds] = useState<string[] | null>(null);
  const [taskDecisionOpen, setTaskDecisionOpen] = useState(false);
  const taskDecisionId = useId();
  const { m } = useI18n();
  const isTaskWidget = widget.resource === "commonTasks";
  const read = widgets.find(w => w.id === widget.onLoad)?.operation;
  const canOpenTaskDecisionDesk = showTaskDecisionDesk && isTaskDecisionBoard(widget) && !!read && !!actions;
  const accepts = (field: string) => read?.kind === "function" || read?.mappings.some(m => m.field === field && m.source === "event" && m.value === field);
  useEffect(() => {
    if (search === term) return;
    const id = setTimeout(() => {
      setTerm(search);
      setOffset(0);
      setPreviousOffsets([]);
    }, 300);
    return () => clearTimeout(id);
  }, [search, term]);
  const [submitting, setSubmitting] = useState(false);
  const needsData = [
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
      "workspace-widget",
      cacheScope,
      installedId,
      widget.id,
      offset,
      term,
      bbox,
      mineOnly,
      widget.onLoad,
    ],
    queryFn: async () => {
      if (!actions || !widget.onLoad)
        throw new Error(m.workspace.queryNeedsAction);
      // `mine` is a server-side task filter; the backend resolves the caller's
      // canonical identity set before pagination so older rows are reachable.
      const value = (await actions.run(
        widget.onLoad,
        {
          limit: 50,
          offset,
          search: term,
          ...(bbox ? { bbox } : {}),
          ...(mineOnly && isTaskWidget ? { mine: "1" } : {}),
        },
        { silent: true },
      )) as WidgetData;
      if (
        !value ||
        !Array.isArray(value.rows) ||
        !Number.isFinite(value.total) ||
        !Array.isArray(value.columns)
      )
        throw new Error(m.workspace.queryShapeError);
      return parseWidgetData(
        {
          type: widget.type,
          items: value.rows,
          total: value.total,
          count: value.total,
          columns: value.columns,
          limit: value.limit,
          offset: value.offset,
        },
        widget.type as "table",
      );
    },
    enabled: needsData && !!widget.onLoad && !!actions,
    retry: false,
  });

  const submit = async (values: Record<string, unknown>) => {
    setSubmitting(true);
    try {
      if (!actions || !widget.onSubmit)
        throw new Error(m.workspace.submitNeedsAction);
      return await actions.run(widget.onSubmit, { values }, { silent: true });
    } finally {
      setSubmitting(false);
    }
  };

  useEffect(() => {
    if (query.data) actions?.captureData(widget.id, query.data);
  }, [query.data, widget.id, actions?.captureData]);
  if (widget.type === "code" && widget.code)
    return (
      <CodeWidget
        key={widget.id}
        code={widget.code}
        title={widget.title}
        installedId={installedId}
        widgets={widgets}
        cacheScope={cacheScope}
        actionId={`code:${widget.id}`}
      />
    );

  const governedSelect = (_resource: string, row: Record<string, unknown>) => {
    if (widget.onRowClick) {
      void actions?.run(widget.onRowClick, { row }).catch(() => {});
      return;
    }
    // Fallback: open the shareable details dialog even when Studio did not
    // wire an explicit row-click action, so titles never look dead.
    selection.select(_resource || widget.resource || "", row, {
      widgetId: widget.id,
      actionId: "",
    });
  };
  const hasPagination = ["table", "list", "map", "kanban", "timeline"].includes(
    widget.type,
  );
  const canPaginate = !!widget.onLoad && accepts("offset");
  const paginationReason = !widget.onLoad
    ? m.workspace.paginationNoQuery
    : !canPaginate
      ? m.workspace.paginationNoOffset
      : null;
  const pagination = paginationState(query.data, offset, previousOffsets);
  const toggleTaskDecisionDesk = () => {
    if (taskDecisionIds === null) {
      // Only a declared canonical query can lend the desk its current rows.
      const ids = read?.kind === "query" && read.source === "commonTasks"
        ? query.data?.rows.flatMap(({ id }) => isSafeRecordId(id) ? [id] : []) ?? []
        : [];
      setTaskDecisionIds([...new Set(ids)]);
    }
    setTaskDecisionOpen(open => !open);
  };
  const refreshInstalledPage = () => {
    void queryClient.invalidateQueries({ queryKey: ["workspace-widget", cacheScope, installedId] });
    void queryClient.invalidateQueries({ queryKey: ["workspace-record", cacheScope, installedId] });
    void queryClient.invalidateQueries({ queryKey: ["workspace-reference", installedId] });
    void queryClient.invalidateQueries({ queryKey: ["common-overview", product] });
  };
  return (
    <RecordSelection.Provider
      value={{ selected: selection.selected, select: governedSelect }}
    >
      <BoardActions.Provider
        value={{
          canMove: () =>
            !!widget.onChange &&
            !!widgets.find((w) => w.id === widget.updateForm)?.canSubmit,
          move: async (_widget, row, value) => {
            if (!actions || !widget.onChange)
              throw new Error(m.workspace.changeNeedsAction);
            await actions.run(
              widget.onChange,
              { row, value },
              { silent: true },
            );
          },
        }}
      >
        <div
          className={
            widget.width === "full"
              ? "flex min-w-0 flex-col sm:col-span-2"
              : "flex min-w-0 flex-col"
          }
        >
          {hasPagination ? (
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  aria-label={fill(m.workspace.searchAria, { title: widget.title })}
                  className="rounded-lg border border-dx-line bg-dx-surface px-3 py-2 text-xs outline-none focus:border-teal-500 disabled:cursor-not-allowed disabled:opacity-60"
                  placeholder={m.workspace.searchPlaceholder}
                  value={search}
                  disabled={!accepts("search")}
                  title={
                    accepts("search")
                      ? fill(m.workspace.searchAria, { title: widget.title })
                      : m.workspace.searchDisabledHint
                  }
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setBbox("");
                  }}
                />
                {isTaskWidget ? (
                  <button
                    type="button"
                    aria-pressed={mineOnly}
                    onClick={() => {
                      setMineOnly((value) => !value);
                      setOffset(0);
                      setPreviousOffsets([]);
                    }}
                    className={`rounded-lg border px-3 py-2 text-xs font-medium transition ${
                      mineOnly
                        ? "border-teal-500 bg-teal-50 text-teal-700 dark:bg-teal-950 dark:text-teal-300"
                        : "border-dx-line bg-dx-surface text-dx-muted hover:text-dx-fg"
                    }`}
                  >
                    {m.workspace.myTasks}
                  </button>
                ) : null}
                {canOpenTaskDecisionDesk ? (
                  <button
                    type="button"
                    aria-expanded={taskDecisionOpen}
                    aria-controls={taskDecisionId}
                    className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-dx-line bg-dx-surface px-3 text-sm font-semibold hover:bg-dx-subtle aria-expanded:bg-dx-accent-soft"
                    onClick={toggleTaskDecisionDesk}
                  >
                    <ListChecks size={16} aria-hidden="true" /> {m.workspace.coordinateTasks}
                    <ChevronDown size={14} aria-hidden="true" className={taskDecisionOpen ? "rotate-180" : undefined} />
                  </button>
                ) : null}
              </div>
              {hasPagination ? (
                <nav
                  aria-label={fill(m.workspace.paginationLabel, { title: widget.title })}
                  className="flex flex-wrap items-center justify-end gap-2 text-xs text-dx-muted"
                >
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      className="rounded-lg border border-dx-line px-2.5 py-1.5 font-medium hover:bg-dx-subtle disabled:cursor-not-allowed disabled:opacity-50"
                      disabled={
                        !canPaginate ||
                        !previousOffsets.length ||
                        query.isFetching
                      }
                      title={paginationReason || m.workspace.paginationPrevious}
                      onClick={() => {
                        setOffset(previousOffsets.at(-1) || 0);
                        setPreviousOffsets(previousOffsets.slice(0, -1));
                      }}
                    >
                      {m.workspace.paginationPrevious}
                    </button>
                    <span
                      aria-live="polite"
                      className="font-medium tabular-nums text-dx-fg"
                    >
                      {fill(m.workspace.pageOfTotal, {
                        current: String(pagination.currentPage),
                        total: String(pagination.totalPages),
                      })}
                    </span>
                    <button
                      type="button"
                      className="rounded-lg border border-dx-line px-2.5 py-1.5 font-medium hover:bg-dx-subtle disabled:cursor-not-allowed disabled:opacity-50"
                      disabled={!canPaginate || query.isFetching || !pagination.hasNext}
                      title={paginationReason || m.workspace.paginationNext}
                      onClick={() => {
                        const start = query.data?.offset ?? offset;
                        setPreviousOffsets([...previousOffsets, start]);
                        setOffset(pagination.nextOffset);
                      }}
                    >
                      {m.workspace.paginationNext}
                    </button>
                  </div>
                  <span className="tabular-nums" aria-live="polite">
                    {fill(m.workspace.rangeOfTotal, {
                      start: pagination.rangeStart.toLocaleString(),
                      end: pagination.rangeEnd.toLocaleString(),
                      total: pagination.total.toLocaleString(),
                    })}
                  </span>
                  {paginationReason ? (
                    <p role="note" className="w-full text-right text-[11px]">
                      {paginationReason}
                    </p>
                  ) : null}
                </nav>
              ) : null}
            </div>
          ) : null}
          {canOpenTaskDecisionDesk ? (
            <div id={taskDecisionId} hidden={!taskDecisionOpen} className="mb-3">
              {taskDecisionIds !== null ? (
                <TaskDecisionDesk initialTaskIds={taskDecisionIds} onChanged={refreshInstalledPage} />
              ) : null}
            </div>
          ) : null}
          <SafeWidget
            installedId={installedId}
            widget={widget}
            product={product}
            data={query.data}
            onSpatialSearch={widget.type === "map" ? (value) => {
              setBbox(value);
              setOffset(0);
              setPreviousOffsets([]);
            } : undefined}
            onRetry={needsData && widget.onLoad && actions ? () => { void query.refetch(); } : undefined}
            retrying={query.isFetching}
            dataLoading={query.isLoading}
            dataError={
              needsData && !widget.onLoad
                ? m.workspace.noQueryAction
                : query.error
                  ? (query.error as Error).message
                  : null
            }
            formUnavailableReason={
              widget.canSubmit && widget.onSubmit
                ? null
                : !widget.onSubmit
                  ? m.workspace.noSubmitAction
                  : formReasonMessage(
                      widget.canSubmitReason,
                      formUnavailableReason,
                      sdkVersions,
                    )
            }
            onFormSubmit={widget.type === "form" ? submit : undefined}
            formBusy={submitting}
          />
        </div>
      </BoardActions.Provider>
    </RecordSelection.Provider>
  );
}
