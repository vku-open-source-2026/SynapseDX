import { useWorkspaceText } from "../../lib/workspace-copy";
import { WorkspaceActions, WorkspaceActionProvider } from "./WorkspaceActions";
// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { sosResponseHref } from "./SosResponseWorkspace";
import {
  useContext,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  MessageSquare,
  Plus,
  Siren,
  SlidersHorizontal,
} from "lucide-react";
import { api } from "../../lib/api";
import { createOrOpenSosWarRoom } from "../../lib/chatApi";
import { useToastStore } from "../../stores/toastStore";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import {
  safeCellText,
  buildWorkspaceRecordHref,
  isSafeRecordId,
  isSafeResourceKey,
  isSafeWidgetId,
  isTaskDecisionBoard,
  type InstalledPlugin,
  type RuntimeWidget,
  type WorkflowSdkVersions,
} from "../../lib/workspaces";
import { fetchWidgetData, fetchWorkflowReadiness } from "../../lib/workspacesApi";
import { buildQueryParamsForAction } from "../../lib/studioActionRuntime";
import { useInstalledPlugins } from "./InstalledPluginsContext";
import { MarkdownView } from "./CollectionViews";
import { Modal } from "../Modal";
import { Button } from "../ui";
import { RuntimeWidgetCard } from "./RuntimeWidgetCard";
import { CommonDashboard } from "./CommonDashboard";
import { OcrModule } from "../../pages/admin/modules/OcrModule";
import { WorkspaceModule } from "../../pages/admin/modules/WorkspaceModule";
import { DriveModule } from "../../pages/admin/modules/DriveModule";
import { ProjectsModule } from "../../pages/admin/modules/ProjectsModule";
import {
  WorkspaceIcon,
  useWorkspaceIconPreference,
  useWorkspaceIconUserKey,
} from "./WorkspaceIcon";
import { defaultWorkspaceIcon } from "../../lib/workspaceIcons";
import { StructuredRecordView } from "./StructuredFieldView";
import { RecordSelection, type SelectedRecord } from "./RecordSelection";
import { WorkspaceModules, WorkspaceSectionSelect } from "./WorkspaceNavigation";
import { fieldLabel } from "./RecordTable";
import { useI18n, fill } from "../../lib/i18n-context";
import { workspaceFieldLabel, workspaceOptionLabel } from "../../lib/workspace-copy";
import {
  DecisionPreReviewCard,
  TicketWorkflowStepper,
  isReviewFormWidget,
  resolveTicketFlow,
} from "./TicketWorkflowTracker";
import { IncidentDetailView } from "./IncidentDetailView";
import { GenericDetailView } from "./GenericDetailView";
import { RecordLinkTag } from "./RecordLinkTag";
import { SITES } from "../../lib/site";
import { FullPageFormView } from "./FullPageFormView";
import { actionVisualFor } from "./ActionStyle";

function cityAssetReportTag(row: Record<string, unknown>) {
  if (row.public_visible === false) return null;
  const rawCode = row.asset_code ?? row.assetCode ?? row.assetId ?? row.feature_code ?? row.id;
  const code = typeof rawCode === "string" ? rawCode.trim() : "";
  if (!code || code === "." || code === "..") return null;
  return <RecordLinkTag key={code} code={code} href={`${SITES.city}/public/report/${encodeURIComponent(code)}`} />;
}

function SectionTabButton({
  active,
  onSelect,
  product,
  page,
  sectionId,
  userKey,
}: {
  active: boolean;
  onSelect?: () => void;
  product: string;
  page: string;
  sectionId: string;
  userKey: string;
}) {
  const { lang } = useI18n();
  const itemKey = `section:${sectionId}`;
  const fallback = defaultWorkspaceIcon(itemKey, product);
  const { icon } = useWorkspaceIconPreference(
    userKey,
    product,
    itemKey,
    fallback,
  );
  return (
    <Link
      to="/workspace"
      search={{
        product: (product === "city" || product === "sos" ? product : undefined) as "city" | "sos" | undefined,
        page,
        section: sectionId,
        module: undefined,
        record: undefined,
        resource: undefined,
        widget: undefined,
      }}
      role="tab"
      aria-selected={active}
      onClick={() => onSelect?.()}
      className={
        active
          ? "inline-flex items-center gap-1.5 rounded-lg bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-700 dark:bg-teal-950/60 dark:text-teal-300"
          : "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-dx-muted hover:bg-dx-subtle"
      }
    >
      <WorkspaceIcon name={icon} size={13} className="shrink-0" />
      {workspaceFieldLabel(sectionId, lang)}
    </Link>
  );
}

function SosCampaignBanner({
  currentSlug,
  cacheScope,
  onJump,
}: {
  currentSlug: string;
  cacheScope: string;
  onJump: (slug: string, formId?: string, prefill?: Record<string, unknown>) => void;
}) {
  const uiCopy = useWorkspaceText();
  const navigate = useNavigate();
  const pushToast = useToastStore((s) => s.push);
  const [creatingChat, setCreatingChat] = useState(false);
  const installed = useInstalledPlugins();
  const resolvedEvents = useMemo(() => {
    const ordered = [
      ...installed.filter(
        (p) =>
          p.product === "sos" &&
          (p.slug === "sos-event-command" || p.slug === "sos-command-overview"),
      ),
      ...installed.filter(
        (p) =>
          p.product === "sos" &&
          p.slug !== "sos-event-command" &&
          p.slug !== "sos-command-overview",
      ),
    ];
    for (const p of ordered) {
      const w = p.widgets.find(
        (item) =>
          item.resource === "events" &&
          Boolean(item.onLoad) &&
          (item.type === "table" || item.type === "list"),
      );
      if (w) return { plugin: p, widget: w };
    }
    return null;
  }, [installed]);
  const eventsPlugin = resolvedEvents?.plugin;
  const eventsWidget = resolvedEvents?.widget;
  const eventsQuery = useQuery({
    queryKey: [
      "sos-banner-events",
      cacheScope,
      eventsPlugin?.id,
      eventsWidget?.id,
      eventsWidget?.onLoad,
    ],
    enabled: Boolean(
      eventsPlugin?.id && eventsWidget?.id && eventsWidget?.onLoad,
    ),
    queryFn: () =>
      fetchWidgetData(
        eventsPlugin!.id,
        eventsWidget!,
        buildQueryParamsForAction(eventsPlugin!.widgets, eventsWidget!.onLoad, {
          limit: 25,
        }),
        eventsWidget!.onLoad,
      ),
    staleTime: 30_000,
    retry: false,
  });

  const rows = eventsQuery.data?.rows || [];
  const [selectedId, setSelectedId] = useState<string>(() => {
    if (typeof window === "undefined") return "";
    try {
      const raw = window.sessionStorage.getItem("synapsedx.activeSosEvent");
      if (raw) return String((JSON.parse(raw) as { id?: string }).id || "");
    } catch {
      /* ignore */
    }
    return "";
  });

  const activeRow =
    rows.find((r) => String(r.id ?? r._id ?? "") === selectedId) || rows[0];
  const activeId = activeRow ? String(activeRow.id ?? activeRow._id ?? "").trim() : selectedId;
  const activeLabel = activeRow
    ? String(activeRow.title ?? activeRow.event_code ?? activeId).trim()
    : activeId;

  useEffect(() => {
    if (!activeId || typeof window === "undefined") return;
    try {
      window.sessionStorage.setItem(
        "synapsedx.activeSosEvent",
        JSON.stringify({ id: activeId, label: activeLabel }),
      );
    } catch {
      /* ignore */
    }
  }, [activeId, activeLabel]);

  if (!rows.length && !activeId) return null;

  const phases = [
    { label: "① Canh gác", slug: "sos-hazard-watch", active: currentSlug === "sos-hazard-watch" },
    { label: "② Chỉ huy & EOP", slug: "sos-eop-console", active: ["sos-event-command", "sos-eop-console", "sos-phase-boards"].includes(currentSlug) },
    { label: "③ Điều phối 4 mắt", slug: "sos-dispatch-board", active: ["sos-dispatch-board", "sos-rescue-operations"].includes(currentSlug) },
    { label: "④ SITREP / AAR", slug: "sos-sitrep-desk", active: ["sos-sitrep-desk", "sos-after-action"].includes(currentSlug) },
  ];
  const now = new Date();
  const minus24 = new Date(now.getTime() - 86_400_000);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-orange-200/90 bg-gradient-to-r from-orange-50/90 via-amber-50/70 to-dx-surface px-4 py-2.5 shadow-2xs dark:border-orange-900/70 dark:from-orange-950/35 dark:via-amber-950/20 dark:to-dx-surface">
      <div className="flex min-w-0 flex-wrap items-center gap-2.5">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-orange-600 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
          <Siren size={11} />
          {uiCopy("Chiến dịch ghim")}
        </span>
        {rows.length > 0 ? (
          <select
            aria-label={uiCopy("Chọn sự kiện khẩn cấp đang ghim")}
            value={activeId}
            onChange={(e) => {
              const nextId = e.target.value;
              setSelectedId(nextId);
              const found = rows.find((r) => String(r.id ?? r._id ?? "") === nextId);
              if (found && typeof window !== "undefined") {
                try {
                  window.sessionStorage.setItem(
                    "synapsedx.activeSosEvent",
                    JSON.stringify({
                      id: nextId,
                      label: String(found.title ?? found.event_code ?? nextId),
                    }),
                  );
                } catch {
                  /* ignore */
                }
              }
            }}
            className="max-w-xs truncate rounded-lg border border-orange-200 bg-dx-surface px-2.5 py-1 text-xs font-semibold text-dx-fg dark:border-orange-800"
          >
            {rows.map((r) => {
              const id = String(r.id ?? r._id ?? "");
              const code = String(r.event_code ?? "").trim();
              const title = String(r.title ?? r.name ?? id).trim();
              return (
                <option key={id} value={id}>
                  {code ? `${code} · ${title}` : title}
                </option>
              );
            })}
          </select>
        ) : (
          <span className="truncate text-xs font-semibold text-dx-fg">{activeLabel}</span>
        )}
        <div className="hidden items-center gap-1 xl:flex">
          {phases.map((phase) => (
            <button
              key={phase.slug}
              type="button"
              onClick={() => onJump(phase.slug)}
              className={
                phase.active
                  ? "rounded-full bg-orange-600/15 px-2.5 py-0.5 text-[11px] font-bold text-orange-800 ring-1 ring-orange-400/50 dark:text-orange-200"
                  : "rounded-full px-2.5 py-0.5 text-[11px] font-medium text-dx-muted hover:bg-dx-surface hover:text-dx-fg"
              }
            >
              {uiCopy(phase.label)}
            </button>
          ))}
        </div>
      </div>

      {activeId ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() =>
              onJump("sos-eop-console", "eop-create", {
                emergency_event_id: activeId,
                title: `[EOP] ${activeLabel}`,
              })
            }
            className="rounded-lg border border-orange-200 bg-dx-surface px-2.5 py-1 text-[11px] font-semibold text-orange-800 hover:bg-orange-50 dark:border-orange-800 dark:text-orange-200"
          >
            + EOP ↗
          </button>
          <button
            type="button"
            onClick={() =>
              onJump("sos-dispatch-board", "dispatch-create", {
                emergency_event_id: activeId,
                task_title: `Điều phối · ${activeLabel}`,
              })
            }
            className="rounded-lg border border-orange-200 bg-dx-surface px-2.5 py-1 text-[11px] font-semibold text-orange-800 hover:bg-orange-50 dark:border-orange-800 dark:text-orange-200"
          >
            {uiCopy("+ Điều phối ↗")}
          </button>
          <button
            type="button"
            onClick={() =>
              onJump("sos-sitrep-desk", "sitrep-create", {
                emergency_event_id: activeId,
                title: `SITREP · ${activeLabel}`,
                reporting_period_start: minus24.toISOString(),
                reporting_period_end: now.toISOString(),
              })
            }
            className="rounded-lg border border-orange-200 bg-dx-surface px-2.5 py-1 text-[11px] font-semibold text-orange-800 hover:bg-orange-50 dark:border-orange-800 dark:text-orange-200"
          >
            + SITREP ↗
          </button>
          <button
            type="button"
            disabled={creatingChat}
            onClick={() => {
              setCreatingChat(true);
              const eventCode = activeRow?.event_code ? String(activeRow.event_code) : undefined;
              void createOrOpenSosWarRoom({
                emergencyEventId: activeId,
                eventCode,
                eventTitle: activeLabel,
              })
                .then(({ room, created }) => {
                  pushToast(
                    created
                      ? `Đã tạo nhóm chat ứng phó ${room.name}`
                      : `Đã mở nhóm chat ${room.name}`,
                  );
                  void navigate({
                    to: "/workspace",
                    search: {
                      product: "sos",
                      page: undefined,
                      module: undefined,
                      section: "chat",
                      record: undefined,
                      resource: undefined,
                      widget: undefined,
                      room: room.id,
                    },
                  });
                })
                .catch((err: Error) =>
                  pushToast(err.message || "Không mở được nhóm chat ứng phó", "bad"),
                )
                .finally(() => setCreatingChat(false));
            }}
            className="inline-flex items-center gap-1 rounded-lg bg-orange-600 px-2.5 py-1 text-[11px] font-semibold text-white shadow-2xs hover:bg-orange-700 disabled:opacity-60"
          >
            <MessageSquare size={12} />
            {creatingChat ? uiCopy("Đang mở nhóm…") : uiCopy("Nhóm chat ứng phó")}
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function OperationalPage({
  plugin,
  cacheScope,
  modules,
  section,
  onSelectSection,
  canManageSosResponse = false,
}: {
  plugin: InstalledPlugin;
  cacheScope: string;
  modules: string[];
  canManageSosResponse?: boolean;
  section?: string;
  onSelectSection?: (section: string) => void;
}) {
  const uiCopy = useWorkspaceText();
  const iconUserKey = useWorkspaceIconUserKey();
  const installedPlugins = useInstalledPlugins();
  const { m, lang } = useI18n();
  const navigate = useNavigate();
  const routeSearch = useSearch({ from: "/workspace" }) as unknown as {
    product?: string;
    page?: string;
    section?: string;
    module?: string;
    record?: string;
    resource?: string;
    widget?: string;
  };
  const [selected, setSelected] = useState<SelectedRecord | null>(null),
    [details, setDetails] = useState(false),
    [action, setAction] = useState<RuntimeWidget | null>(null),
    [actionsOpen, setActionsOpen] = useState(false),
    [copied, setCopied] = useState(false);
  const [openNativeSections, setOpenNativeSections] = useState<string[]>([]);
  const active =
    section || plugin.widgets.find((widget) => widget.section)?.section;
  const select = useCallback(
    (resource: string, row: Record<string, unknown>, origin?: { widgetId: string; actionId: string }) => {
      const id = String((row as Record<string, unknown>).id ?? "");
      setSelected({ resource, row, ...origin });
      setDetails(true);
      setCopied(false);
      // Push a shareable URL so the task opens in a new page/tab with query
      // params and the link can be copied. Invalid ids stay modal-only.
      if (resource && id && isSafeRecordId(id) && isSafeResourceKey(resource)) {
        void navigate({
          to: "/workspace",
          search: {
            product: (plugin.product === "city" || plugin.product === "sos"
              ? plugin.product
              : undefined) as "city" | "sos" | undefined,
            page: plugin.slug,
            section: active,
            module: undefined,
            record: id,
            resource,
            widget:
              origin?.widgetId && isSafeWidgetId(origin.widgetId)
                ? origin.widgetId
                : undefined,
          },
        }).catch(() => {});
      }
    },
    [navigate, plugin.product, plugin.slug, active],
  );
  const closeDetails = useCallback(() => {
    setDetails(false);
    setCopied(false);
    void navigate({
      to: "/workspace",
      search: (prev: Record<string, unknown>) => {
        const p = prev as unknown as {
          product?: "city" | "sos" | "dx";
          page?: string;
          section?: string;
          module?: string;
        };
        const rawProduct = p.product ?? plugin.product;
        return {
          product: (rawProduct === "city" || rawProduct === "sos"
            ? rawProduct
            : undefined) as "city" | "sos" | undefined,
          page: p.page,
          section: p.section,
          module: p.module,
          record: undefined,
          resource: undefined,
          widget: undefined,
        };
      },
      replace: true,
    }).catch(() => {});
  }, [navigate, plugin.product]);
  const source = plugin.widgets.find(
    (widget) =>
      widget.id === selected?.widgetId && widget.resource === selected?.resource &&
      ["table", "list", "map", "kanban", "timeline"].includes(widget.type),
  );
  const detail = useQuery({
    queryKey: [
      "workspace-record",
      cacheScope,
      plugin.id,
      source?.id,
      selected?.actionId,
      selected?.row.id,
    ],
    enabled: !!selected && !!source && details,
    retry: false,
    queryFn: () =>
      api.get<{ data: Record<string, unknown>; version: number }>(
        `/v1/capabilities/workspaces/installed/${encodeURIComponent(plugin.id)}/widgets/${encodeURIComponent(source!.id)}/records/${encodeURIComponent(String(selected!.row.id))}?action=${encodeURIComponent(selected!.actionId || "")}`,
      ),
  });
  const current = useMemo<SelectedRecord | null>(
    () =>
      selected
        ? {
            ...selected,
            row: { ...selected.row, ...detail.data?.data, id: selected.row.id },
          }
        : null,
    [selected, detail.data],
  );
  const sections = useMemo(
    () => [
      ...new Set(
        plugin.widgets
          .map((widget) => widget.section)
          .filter((value): value is string => Boolean(value)),
      ),
    ],
    [plugin.widgets],
  );
  const visible = plugin.widgets.filter(
    (widget) => !widget.section || widget.section === active,
  );
  const hasInlineSectionNav = visible.some(
    (widget) =>
      (widget.type === "tabs" || widget.type === "navigation") &&
      widget.links?.some((link) => link.target.startsWith("section:")),
  );
  useEffect(() => {
    setSelected(null);
    setDetails(false);
    setAction(null);
    setCopied(false);
    if (typeof window !== "undefined") {
      try {
        const pendingFormId = window.sessionStorage.getItem("synapsedx.openForm");
        if (pendingFormId) {
          const match = plugin.widgets.find(
            (w) => w.type === "form" && w.id === pendingFormId,
          );
          if (match) {
            window.sessionStorage.removeItem("synapsedx.openForm");
            setAction(match);
          }
        }
      } catch {
        // Ignore sessionStorage errors
      }
    }
  }, [plugin.id, active, plugin.widgets]);
  // Deep-link: open ?record=&resource=&widget= in a new page/tab with the
  // details dialog open so the URL can be copied and shared.
  useEffect(() => {
    if (selected || details) return;
    const record = routeSearch.record;
    const resource = routeSearch.resource;
    if (!record || !resource) return;
    if (routeSearch.page && routeSearch.page !== plugin.slug) return;
    if (routeSearch.product && routeSearch.product !== plugin.product) return;
    if (!isSafeRecordId(record) || !isSafeResourceKey(resource)) return;
    const widgetId =
      routeSearch.widget && isSafeWidgetId(routeSearch.widget)
        ? routeSearch.widget
        : undefined;
    const candidates = plugin.widgets.filter(
      (w) =>
        w.resource === resource &&
        ["table", "list", "map", "kanban", "timeline"].includes(w.type),
    );
    if (!candidates.length) return;
    const sourceWidget =
      (widgetId && candidates.find((w) => w.id === widgetId)) || candidates[0];
    setSelected({
      resource,
      row: { id: record },
      widgetId: sourceWidget.id,
      actionId: sourceWidget.onRowClick || "",
    });
    setDetails(true);
  }, [
    routeSearch.record,
    routeSearch.resource,
    routeSearch.widget,
    routeSearch.page,
    routeSearch.product,
    plugin.id,
    plugin.slug,
    plugin.product,
    selected,
    details,
  ]);
  const sharePath = useMemo(() => {
    const id = String(selected?.row.id ?? routeSearch.record ?? "");
    const resource = String(selected?.resource ?? routeSearch.resource ?? "");
    if (!id || !resource) return null;
    return buildWorkspaceRecordHref(plugin.product, plugin.slug, {
      record: id,
      resource,
      ...(selected?.widgetId || routeSearch.widget
        ? { widget: String(selected?.widgetId ?? routeSearch.widget) }
        : {}),
      ...(active ? { section: active } : {}),
    });
  }, [
    selected?.row.id,
    selected?.resource,
    selected?.widgetId,
    routeSearch.record,
    routeSearch.resource,
    routeSearch.widget,
    plugin.product,
    plugin.slug,
    active,
  ]);
  const copyShareLink = useCallback(async () => {
    if (!sharePath) return;
    const absolute =
      typeof window !== "undefined"
        ? `${window.location.origin}${sharePath}`
        : sharePath;
    try {
      await navigator.clipboard.writeText(absolute);
      setCopied(true);
    } catch {
      window.prompt(m.workspace.copyLinkPrompt, absolute);
    }
  }, [sharePath, m.workspace.copyLinkPrompt]);
  const forms = visible.filter(
    (widget) => widget.type === "form" && widget.presentation !== "inline",
  );
  const content = visible.filter(
    (widget) =>
      widget.type !== "action" &&
      (widget.type !== "form" || widget.presentation === "inline") &&
      !(widget.type === "heading" && !widget.section),
  );
  const taskDecisionBoard = content.find((widget) => widget.onLoad && isTaskDecisionBoard(widget));
  const heading = visible.find((widget) => widget.type === "heading");
  const recordActions = visible
    .filter((widget) => widget.type === "form")
    .filter(
      (widget) =>
        widget.resource === selected?.resource && widget.action !== "create",
    );
  const currentFlow = current
    ? resolveTicketFlow(selected?.resource, current.row)
    : null;
  const reviewableResource = [
    "incidents",
    "maintenance",
    "commonTasks",
    "commonApprovals",
    "alerts",
    "budgets",
    "dispatch",
    "eop",
    "sitrep",
    "events",
    "afterAction",
    "mutualAid",
  ].includes(selected?.resource || "");
  useEffect(() => {
    if (
      typeof window !== "undefined" &&
      plugin.product === "sos" &&
      selected?.resource === "events" &&
      current?.row?.id
    ) {
      try {
        const row = current.row as Record<string, unknown>;
        const id = String(row.id ?? row._id ?? "").trim();
        const label = String(row.title ?? row.event_code ?? id).trim();
        if (id) {
          window.sessionStorage.setItem(
            "synapsedx.activeSosEvent",
            JSON.stringify({ id, label }),
          );
        }
      } catch {
        // Ignore storage errors
      }
    }
  }, [plugin.product, selected?.resource, current?.row]);
  const isRecommendedAction = (widget: RuntimeWidget) => {
    if (!currentFlow?.supported || !currentFlow.recommendedFormKeywords.length) {
      return false;
    }
    const hay = `${widget.id} ${widget.sourceTitle ?? widget.title} ${widget.workflowRef?.name || ""}`.toLowerCase();
    return currentFlow.recommendedFormKeywords.some((kw) => hay.includes(kw));
  };
  const isAiSuggestedButton = (widget: RuntimeWidget) => {
    const suggestion = currentFlow?.aiTriage?.suggestedAction;
    if (!suggestion) return false;
    const hay = `${widget.id} ${widget.sourceTitle ?? widget.title} ${widget.workflowRef?.name || ""}`.toLowerCase();
    if (suggestion === "reject") return /reject/.test(hay);
    return /verify|acknowledge|approve/.test(hay);
  };
  const sortedRecordActions = [...recordActions].sort((a, b) => {
    const score = (w: RuntimeWidget) =>
      (isAiSuggestedButton(w) ? 4 : 0) + (isRecommendedAction(w) ? 2 : 0);
    return score(b) - score(a);
  });
  const openAction = (widget: RuntimeWidget) => {
    if (canManageSosResponse && plugin.product === "sos" && ["event-close", "eop-ai-draft"].includes(widget.id)) {
      const eventId = selected?.resource === "events" ? selected.row.id : selected?.row.emergency_event_id;
      void navigate({ href: sosResponseHref(typeof eventId === "string" ? eventId : undefined) });
      return;
    }
    // Preserve ?record=/resource/widget in the URL: opening the action-form
    // modal keeps `selected` and never navigates, so Back from the form
    // returns to the record detail instead of the list.
    setAction(widget);
    setActionsOpen(false);
    // Full-page detail for all resources: keep `selected` so closing
    // the form returns to the detail view instead of the list.
  };
  const closeAction = () => {
    setAction(null);
    // Return to full-page detail when it launched the form.
    if (selected) setDetails(true);
  };
  const handleApplyAiSuggestion = (suggestion: "approve" | "reject") => {
    const match =
      recordActions.find((widget) => {
        const hay = `${widget.id} ${widget.sourceTitle ?? widget.title} ${widget.workflowRef?.name || ""}`.toLowerCase();
        return suggestion === "reject"
          ? /reject|decision|decide/.test(hay)
          : /verify|acknowledge|approve|decision|decide/.test(hay);
      }) || recordActions[0];
    if (match) openAction(match);
  };
  // The pinned-workflow gate message needs this deployment's SDK versions;
  // fetch the readiness payload only when a form actually reports that reason.
  const needsSdkReadiness = plugin.widgets.some(
    (widget) => widget.canSubmitReason === "workflow_sdk_release_required",
  );
  const sdkReadiness = useQuery({
    queryKey: ["workflow-readiness", cacheScope],
    enabled: needsSdkReadiness,
    queryFn: fetchWorkflowReadiness,
    retry: false,
    staleTime: 60_000,
  });
  const sdkVersions: WorkflowSdkVersions | null =
    sdkReadiness.data?.workflowExecution ?? null;
  const render = (widget: RuntimeWidget) => canManageSosResponse && plugin.product === "sos" &&
    ["event-close", "eop-ai-draft"].includes(widget.id) ? (
      <a key={widget.id} href={sosResponseHref()} className="inline-flex min-h-10 items-center font-medium text-dx-accent underline">
        {widget.id === "event-close" ? "Kết thúc và lập báo cáo thiệt hại" : "Soạn kế hoạch, nhiệm vụ và phân bổ bằng AI"}
      </a>
    ) : (
    <RuntimeWidgetCard
      key={widget.id}
      installedId={plugin.id}
      widgets={plugin.widgets}
      product={plugin.product}
      widget={widget}
      cacheScope={cacheScope}
      sdkVersions={sdkVersions}
      showTaskDecisionDesk={widget.id === taskDecisionBoard?.id}
    />
  );
  return (
    <WorkspaceModules.Provider value={modules}>
      <WorkspaceSectionSelect.Provider value={onSelectSection || null}>
        <RecordSelection.Provider value={{ selected: current, select }}>
        <WorkspaceActionProvider
          key={plugin.id + active}
          installedId={plugin.id}
          widgets={plugin.widgets}
          cacheScope={cacheScope}
          product={plugin.product}
          openForm={openAction}
        >
          {canManageSosResponse && plugin.product === "sos" &&
            ["sos-event-command", "sos-eop-console", "sos-after-action"].includes(plugin.slug) && (
            <a href={sosResponseHref()} className="mb-3 inline-flex min-h-10 items-center text-sm font-semibold text-dx-accent underline">
              Mở quy trình ứng phó SOS
            </a>
          )}
          {plugin.product === "sos" && plugin.slug !== "sos-common-workspace" ? (
            <SosCampaignBanner
              currentSlug={plugin.slug}
              cacheScope={cacheScope}
              onJump={(slug, formId, prefill) => {
                if (formId && prefill && typeof window !== "undefined") {
                  try {
                    window.sessionStorage.setItem(
                      `synapsedx.prefill.${formId}`,
                      JSON.stringify(prefill),
                    );
                    window.sessionStorage.setItem("synapsedx.openForm", formId);
                  } catch {
                    /* ignore */
                  }
                }
                void navigate({
                  to: "/workspace",
                  search: {
                    product: "sos",
                    page: slug,
                    section: undefined,
                    module: undefined,
                    record: undefined,
                    resource: undefined,
                    widget: undefined,
                  },
                });
              }}
            />
          ) : null}
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[.16em] text-teal-600">
                {plugin.product === "sos"
                  ? m.workspace.productSos
                  : m.workspace.productInfra}
              </p>
              <h1 className="mt-2 text-[28px] font-semibold tracking-tight sm:text-3xl">
                {plugin.name}
              </h1>
              {heading?.text ? (
                <p className="mt-2 max-w-3xl text-sm leading-6 text-dx-muted">
                  {heading.text}
                </p>
              ) : null}
            </div>
            <div className="flex gap-2">
              {!(plugin.slug.endsWith("-common-workspace") && (active === "ocr" || active === "workspace" || active === "files" || active === "drive" || active === "projects")) ? (
                <>
                  {forms.some((widget) => widget.action === "create") ? (
                    <RegisteredOpenButton
                      widgets={plugin.widgets}
                      widget={forms.find((w) => w.action === "create")!}
                      onBefore={() => setSelected(null)}
                      variant="primary"
                    >
                      <Plus size={15} />
                      {m.workspace.newRecord}
                    </RegisteredOpenButton>
                  ) : null}
                  {forms.length ? (
                    <button
                      type="button"
                      aria-label={m.workspace.actions}
                      title={m.workspace.availableActions}
                      onClick={() => setActionsOpen(true)}
                      className="flex items-center gap-2 rounded-lg border border-dx-line bg-dx-surface px-3.5 py-2 text-xs font-medium hover:bg-dx-subtle"
                    >
                      <SlidersHorizontal size={14} />
                      {m.workspace.actions}
                      <span className="rounded-full bg-dx-subtle px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-dx-muted">
                        {forms.length}
                      </span>
                    </button>
                  ) : null}
                </>
              ) : null}
            </div>
          </div>
          {sections.length > 1 && onSelectSection && !hasInlineSectionNav ? (
            <div
              role="tablist"
              aria-label={m.workspace.sectionsLabel}
              className="flex flex-wrap gap-1.5 rounded-xl border border-dx-line bg-dx-surface p-1.5"
            >
              {sections.map((sectionId) => (
                <SectionTabButton
                  key={sectionId}
                  active={sectionId === active}
                  onSelect={() => onSelectSection(sectionId)}
                  product={plugin.product}
                  page={plugin.slug}
                  sectionId={sectionId}
                  userKey={iconUserKey}
                />
              ))}
            </div>
          ) : null}
          {plugin.slug.endsWith("-common-workspace") && active === "tasks" ? (
            <CommonDashboard product={plugin.product} />
          ) : null}
          {action ? (
            <FullPageFormView
              title={action.title}
              eyebrow={plugin.name}
              onBack={closeAction}
              wide
            >
              <div className="space-y-4">
                {current && current.resource === action.resource ? (
                  <>
                    <TicketWorkflowStepper
                      resource={action.resource || selected?.resource}
                      record={current.row}
                      compact
                    />
                    {isReviewFormWidget(action) ? (
                      <DecisionPreReviewCard
                        resource={action.resource || selected?.resource}
                        record={current.row}
                        autoEvaluate
                      />
                    ) : null}
                  </>
                ) : null}
                {render(action)}
              </div>
            </FullPageFormView>
          ) : details && current && selected?.resource ? (
            <div className="rounded-2xl border border-dx-line bg-dx-surface/50 p-4 sm:p-6">
              {detail.isError ? (
                <div role="alert" className="mb-4 flex flex-wrap items-center gap-2 text-xs text-rose-600">
                  <span>
                    {m.workspace.detailsLoadError} {detail.error.message}
                  </span>
                  <button
                    type="button"
                    onClick={() => void detail.refetch()}
                    className="rounded-lg border border-rose-300 px-2.5 py-1 font-semibold hover:bg-rose-50"
                  >
                    {m.workspace.tryAgain}
                  </button>
                </div>
              ) : null}
              {selected.resource === "incidents" ? (
                <IncidentDetailView
                  record={current.row}
                  resource={selected.resource}
                  widgets={plugin.widgets}
                  onBack={closeDetails}
                  onOpenAction={openAction}
                  sharePath={sharePath}
                  onCopyLink={() => void copyShareLink()}
                  copied={copied}
                  onCreateMaintenance={
                    plugin.product === "city"
                      ? () => {
                          try {
                            const assetId = String(current.row.asset_id ?? "").trim();
                            const title = String(current.row.title ?? "").trim();
                            const desc = String(current.row.description ?? "").trim();
                            const code = String(current.row.incident_number ?? current.row.id ?? "").trim();
                            const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
                            const sev = String(current.row.severity ?? "").trim().toLowerCase();
                            const priority = ["low", "medium", "high", "critical"].includes(sev) ? sev : "medium";
                            window.sessionStorage.setItem(
                              "synapsedx.prefill.maintenance-create",
                              JSON.stringify({
                                ...(assetId ? { asset_id: assetId } : {}),
                                title: title ? `[Bảo trì từ ${code}] ${title}` : "",
                                description: desc,
                                priority,
                                scheduled_date: tomorrow,
                              }),
                            );
                            window.sessionStorage.setItem("synapsedx.openForm", "maintenance-create");
                          } catch {
                            // Ignore storage failure
                          }
                          const localCreateForm = plugin.widgets.find(
                            (w) => w.type === "form" && w.id === "maintenance-create",
                          );
                          if (localCreateForm) {
                            openAction(localCreateForm);
                            return;
                          }
                          const targetMaintPage =
                            plugin.slug === "city-technician-work" ||
                            !installedPlugins.some((p) => p.slug === "city-maintenance-workshop")
                              ? "city-technician-work"
                              : "city-maintenance-workshop";
                          void navigate({
                            to: "/workspace",
                            search: {
                              product: "city",
                              page: targetMaintPage,
                              section: undefined,
                              module: undefined,
                              record: undefined,
                              resource: undefined,
                              widget: undefined,
                            },
                          });
                        }
                      : undefined
                  }
                  onEscalateSos={
                    plugin.product === "city"
                      ? () => {
                          try {
                            const title = String(current.row.title ?? "").trim();
                            const desc = String(current.row.description ?? "").trim();
                            const code = String(current.row.incident_number ?? current.row.id ?? "").trim();
                            const sev = String(current.row.severity ?? "").trim().toLowerCase();
                            const severity = ["low", "medium", "high", "critical"].includes(sev) ? sev : "high";
                            const locObj = current.row.location as Record<string, unknown> | undefined;
                            const addr = String(current.row.address ?? locObj?.address ?? "").trim();
                            window.sessionStorage.setItem(
                              "synapsedx.prefill.event-create",
                              JSON.stringify({
                                title: title ? `[SOS từ ${code}] ${title}` : `SOS · ${code}`,
                                description: `${desc}${addr ? `\nĐịa điểm: ${addr}` : ""}`.trim(),
                                severity,
                                ...(addr ? { location_name: addr } : {}),
                              }),
                            );
                            window.sessionStorage.setItem("synapsedx.openForm", "event-create");
                          } catch {
                            // Ignore storage failure
                          }
                          void navigate({
                            to: "/workspace",
                            search: {
                              product: "sos",
                              page: "sos-event-command",
                              section: undefined,
                              module: undefined,
                              record: undefined,
                              resource: undefined,
                              widget: undefined,
                            },
                          });
                        }
                      : undefined
                  }
                  preReviewSlot={
                    reviewableResource && current ? (
                      <DecisionPreReviewCard
                        resource={selected?.resource}
                        record={current.row}
                        onApplySuggestion={handleApplyAiSuggestion}
                      />
                    ) : null
                  }
                />
              ) : (
                <GenericDetailView
                  record={current.row}
                  resource={selected.resource}
                  widgets={plugin.widgets}
                  onBack={closeDetails}
                  onOpenAction={openAction}
                  sharePath={sharePath}
                  onCopyLink={() => void copyShareLink()}
                  copied={copied}
                  headerActions={
                    plugin.product === "city" &&
                    plugin.slug === "city-asset-registry" &&
                    detail.isSuccess &&
                    selected.resource === "assets"
                      ? cityAssetReportTag(current.row)
                      : null
                  }
                  preReviewSlot={
                    reviewableResource && current ? (
                      <DecisionPreReviewCard
                        resource={selected?.resource}
                        record={current.row}
                        onApplySuggestion={handleApplyAiSuggestion}
                      />
                    ) : null
                  }
                  lifecycleLinks={
                    plugin.product === "sos" && selected.resource === "events"
                      ? (() => {
                          const row = current.row as Record<string, unknown>;
                          const eventId = String(row.id ?? row._id ?? "").trim();
                          const eventTitle = String(row.title ?? row.event_code ?? eventId).trim();
                          const severity = String(row.severity ?? "high").trim().toLowerCase();
                          const jump = (
                            pageSlug: string,
                            formId: string,
                            prefill: Record<string, unknown>,
                          ) => {
                            try {
                              window.sessionStorage.setItem(
                                `synapsedx.prefill.${formId}`,
                                JSON.stringify(prefill),
                              );
                              window.sessionStorage.setItem("synapsedx.openForm", formId);
                            } catch {
                              // Ignore storage errors
                            }
                            void navigate({
                              to: "/workspace",
                              search: {
                                product: "sos",
                                page: pageSlug,
                                section: undefined,
                                module: undefined,
                                record: undefined,
                                resource: undefined,
                                widget: undefined,
                              },
                            });
                          };
                          const now = new Date();
                          const minus24 = new Date(now.getTime() - 86_400_000);
                          return [
                            {
                              id: "bridge-eop",
                              label: canManageSosResponse ? "Soạn EOP bằng AI" : "Tạo EOP",
                              title: "Lập kế hoạch ứng phó cho sự kiện này",
                              onClick: () => canManageSosResponse
                                ? void navigate({ href: sosResponseHref(eventId) })
                                : jump("sos-eop-console", "eop-create", {
                                  emergency_event_id: eventId,
                                  title: `[EOP] ${eventTitle}`,
                                }),
                            },
                            {
                              id: "bridge-dispatch",
                              label: "Điều phối",
                              title: "Mở Dispatch board và tạo lệnh điều phối cho sự kiện này",
                              onClick: () =>
                                jump("sos-dispatch-board", "dispatch-create", {
                                  emergency_event_id: eventId,
                                  task_title: `Điều phối ứng phó · ${eventTitle}`,
                                  priority: ["low", "medium", "high", "critical"].includes(severity)
                                    ? severity
                                    : "high",
                                }),
                            },
                            {
                              id: "bridge-sitrep",
                              label: "Tạo SITREP",
                              title: "Mở Situation report desk với kỳ báo cáo 24h điền sẵn",
                              onClick: () =>
                                jump("sos-sitrep-desk", "sitrep-create", {
                                  emergency_event_id: eventId,
                                  title: `SITREP · ${eventTitle}`,
                                  reporting_period_start: minus24.toISOString(),
                                  reporting_period_end: now.toISOString(),
                                }),
                            },
                            {
                              id: "bridge-aar",
                              label: "Tổng kết AAR",
                              title: "Mở After-action review và gắn sẵn Sự kiện khẩn cấp",
                              onClick: () =>
                                jump("sos-after-action", "aar-create", {
                                  emergency_event_id: eventId,
                                  title: `AAR · ${eventTitle}`,
                                }),
                            },
                          ];
                        })()
                      : selected.resource === "commonPages"
                        ? (() => {
                            const pageTitle = String(current.row.title ?? "Tài liệu Wiki").trim();
                            return [
                              {
                                id: "bridge-assistant",
                                label: "Hỏi Trợ lý AI",
                                title: "Mở Trợ lý AI / RAG để truy vấn kho tri thức",
                                onClick: () => {
                                  closeDetails();
                                  onSelectSection?.("assistant");
                                },
                              },
                              {
                                id: "bridge-approval",
                                label: "Gửi duyệt SOP",
                                title: "Khởi tạo yêu cầu phê duyệt 4 mắt cho tài liệu Wiki này",
                                onClick: () => {
                                  try {
                                    window.sessionStorage.setItem(
                                      "synapsedx.prefill.approval-create",
                                      JSON.stringify({
                                        title: `[Duyệt Wiki SOP] ${pageTitle}`,
                                      }),
                                    );
                                    window.sessionStorage.setItem("synapsedx.openForm", "approval-create");
                                  } catch {
                                    // Ignore storage failure
                                  }
                                  closeDetails();
                                  onSelectSection?.("forms");
                                },
                              },
                            ];
                          })()
                      : undefined
                  }
                />
              )}
            </div>
          ) : plugin.slug.endsWith("-common-workspace") &&
            (active === "ocr" || active === "workspace" || active === "files" || active === "drive" || active === "projects") ? (
            <div className="space-y-5">
              <div className="grid grid-cols-12 gap-4">
                {content
                  .filter((widget) => !widget.section)
                  .map((widget) => (
                    <div key={widget.id} className="col-span-12">
                      {render(widget)}
                    </div>
                  ))}
              </div>
              {active === "ocr" ? (
                <OcrModule product={plugin.product} embedded />
              ) : active === "workspace" ? (
                <WorkspaceModule product={plugin.product} embedded />
              ) : active === "files" || active === "drive" ? (
                <DriveModule product={plugin.product} mode="member" />
              ) : (
                <ProjectsModule />
              )}
              {content.some((widget) => widget.section === active) ? (
                <details
                  className="rounded-xl border border-dx-line bg-dx-surface px-4 py-3"
                  open={openNativeSections.includes(active)}
                  onToggle={event => {
                    if (event.target !== event.currentTarget) return;
                    const open = event.currentTarget.open;
                    setOpenNativeSections(current => {
                      if (open === current.includes(active)) return current;
                      return open ? [...current, active] : current.filter(section => section !== active);
                    });
                  }}
                >
                  <summary className="cursor-pointer text-xs font-semibold text-dx-muted hover:text-dx-fg">
                    {uiCopy("Xem dữ liệu LCDP gốc (")}{active})
                  </summary>
                  <div className="mt-4 grid grid-cols-12 gap-4">
                    {content
                      .filter((widget) => widget.section === active)
                      .map((widget) => (
                        <div key={widget.id} className="col-span-12">
                          {render(widget)}
                        </div>
                      ))}
                  </div>
                </details>
              ) : null}
            </div>
          ) : (
          <div className="grid grid-cols-12 gap-4">
            {content.length === 0 ? (
              <div className="col-span-12 rounded-xl border border-dashed border-dx-line p-6 text-center text-sm text-dx-muted">
                {m.workspace.emptySection}
              </div>
            ) : null}
            {content.map((widget) => {
              const colClass =
                widget.type === "metric"
                  ? "col-span-12 sm:col-span-6 xl:col-span-3"
                  : widget.width === "quarter"
                    ? "col-span-12 sm:col-span-6 xl:col-span-3"
                    : widget.width === "third"
                      ? "col-span-12 lg:col-span-4"
                      : widget.width === "half"
                        ? "col-span-12 lg:col-span-6"
                        : "col-span-12";
              const hideRedundantQuickNav =
                widget.id === "workspace-navigation" && widget.type === "navigation"
                  ? "lg:hidden"
                  : "";
              return (
                <div key={widget.id} className={`${colClass} ${hideRedundantQuickNav}`.trim()}>
                  {render(widget)}
                </div>
              );
            })}
          </div>
          )}
          <Modal
            open={actionsOpen}
            onClose={() => setActionsOpen(false)}
            title={m.workspace.availableActions}
            eyebrow={plugin.name}
          >
            <div className="space-y-2">
              {forms.map((widget) => {
                const { Icon, softButton } = actionVisualFor(widget);
                return (
                <RegisteredOpenButton
                  widgets={plugin.widgets}
                  widget={widget}
                  key={widget.id}
                  className={`flex w-full items-center gap-3 rounded-xl border p-4 text-left ${softButton}`}
                >
                  <Icon size={18} className="shrink-0" />
                  <span className="flex-1">
                    <span className="block text-sm font-medium">
                      {widget.title}
                    </span>
                    <span className="mt-1 block text-xs opacity-80">
                      {workspaceOptionLabel(widget.action || "execute", lang)} ·{" "}
                      {fieldLabel(widget.resource || m.workspace.defaultActionTitle)}
                    </span>
                  </span>
                  <ArrowRight size={14} />
                </RegisteredOpenButton>
                );
              })}
            </div>
          </Modal>
          <Modal
            open={false}
            onClose={closeAction}
            title={action?.title || m.workspace.defaultActionTitle}
            eyebrow={plugin.name}
            wide={Boolean(action && current && (isReviewFormWidget(action) || currentFlow?.supported))}
          >
            {action ? (
              <div className="space-y-4">
                {current && current.resource === action.resource ? (
                  <>
                    <TicketWorkflowStepper
                      resource={action.resource || selected?.resource}
                      record={current.row}
                      compact
                    />
                    {isReviewFormWidget(action) ? (
                      <DecisionPreReviewCard
                        resource={action.resource || selected?.resource}
                        record={current.row}
                        autoEvaluate
                      />
                    ) : null}
                  </>
                ) : null}
                {render(action)}
              </div>
            ) : null}
          </Modal>
          <Modal
            open={false}
            onClose={closeDetails}
            title={safeCellText(
              current?.row.name ?? current?.row.title ?? current?.row.id,
            )}
            eyebrow={fieldLabel(selected?.resource || m.workspace.recordLabel)}
            wide
            footer={
              <div className="flex flex-wrap items-center gap-2">
                {sharePath ? (
                  <>
                    <button
                      type="button"
                      onClick={() => void copyShareLink()}
                      className="rounded-lg border border-dx-line px-3 py-1.5 text-xs font-semibold hover:bg-dx-subtle"
                    >
                      {copied ? m.workspace.copied : m.workspace.copyLink}
                    </button>
                    <a
                      href={sharePath}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="rounded-lg border border-dx-line px-3 py-1.5 text-xs font-semibold hover:bg-dx-subtle"
                    >
                      {m.workspace.openInNewTab}
                    </a>
                  </>
                ) : null}
                {sortedRecordActions.map((widget) => {
                    const recommended = isRecommendedAction(widget);
                    const aiSuggested = isAiSuggestedButton(widget);
                    return (
                      <RegisteredOpenButton
                        widgets={plugin.widgets}
                        widget={widget}
                        key={widget.id}
                        variant={
                          widget.action === "delete"
                            ? "ghost"
                            : recommended || !currentFlow?.supported
                              ? "primary"
                              : "ghost"
                        }
                      >
                        <span>{widget.title}</span>
                        {aiSuggested ? (
                          <span className="ml-1 rounded bg-white/25 px-1.5 py-0.5 text-[10px] font-bold uppercase">
                            {m.workspace.aiSuggested}
                          </span>
                        ) : null}
                      </RegisteredOpenButton>
                    );
                  })}
              </div>
            }
          >
            {detail.isError ? (
              <div role="alert" className="mb-4 flex flex-wrap items-center gap-2 text-xs text-rose-600">
                <span>
                  {m.workspace.detailsLoadError} {detail.error.message}
                </span>
                <button
                  type="button"
                  onClick={() => void detail.refetch()}
                  className="rounded-lg border border-rose-300 px-2.5 py-1 font-semibold hover:bg-rose-50"
                >
                  {m.workspace.tryAgain}
                </button>
              </div>
            ) : null}
            {current && currentFlow?.supported ? (
              <div className="mb-5 space-y-4">
                <TicketWorkflowStepper
                  resource={selected?.resource}
                  record={current.row}
                />
                {reviewableResource ? (
                  <DecisionPreReviewCard
                    resource={selected?.resource}
                    record={current.row}
                    onApplySuggestion={handleApplyAiSuggestion}
                  />
                ) : null}
              </div>
            ) : null}
            {typeof current?.row.markdown === "string" && current.row.markdown.trim() ? (
              <div className="mb-4 rounded-xl border border-dx-line bg-dx-surface p-4">
                <MarkdownView text={current.row.markdown} />
              </div>
            ) : null}
            <StructuredRecordView
              record={current?.row}
              hiddenKeys={[
                ...(typeof current?.row.markdown === "string" ? ["markdown"] : []),
                ...(selected?.resource === "commonPages"
                  ? ["tenant", "workspaceId", "versions", "createdBy", "id"]
                  : []),
              ]}
            />
          </Modal>
        </WorkspaceActionProvider>
      </RecordSelection.Provider>
      </WorkspaceSectionSelect.Provider>
    </WorkspaceModules.Provider>
  );
}

function RegisteredOpenButton({
  widgets,
  widget,
  onBefore,
  children,
  variant,
  className,
}: {
  widgets: RuntimeWidget[];
  widget: RuntimeWidget;
  onBefore?: () => void;
  children: ReactNode;
  variant?: "ghost" | "primary";
  className?: string;
}) {
  const actions = useContext(WorkspaceActions),
    open = widgets.find(
      (w) =>
        w.type === "action" &&
        w.operation?.kind === "openForm" &&
        w.operation.target === widget.id,
    );
  const { m } = useI18n();
  return (
    <Button
      className={className}
      variant={variant}
      disabled={!open}
      title={
        open
          ? fill(m.workspace.openFormTitle, { title: widget.title })
          : fill(m.workspace.openFormUnavailable, { title: widget.title })
      }
      onClick={() => {
        onBefore?.();
        if (open) void actions?.run(open.id).catch(() => {});
      }}
    >
      {children}
    </Button>
  );
}
