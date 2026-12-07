// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { ThreadWorkspace } from "../components/workspaces/ThreadWorkspace";
import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useSearch, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowUpRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  LogOut,
  Menu,
  RefreshCw,
  ShieldCheck,
  X,
} from "lucide-react";
import { BrandMark } from "../components/BrandMark";
import { SiteToggles } from "../components/SiteToggles";
import { Toaster } from "../components/Toaster";
import { WorkspaceNavigation } from "../components/workspaces/WorkspaceNavigation";
import { InstalledPluginsContext } from "../components/workspaces/InstalledPluginsContext";
import { AiAssistantDock } from "../components/workspaces/AiAssistantDock";
import { ChatWorkspace } from "../components/workspaces/ChatWorkspace";
import { DxPortalView } from "../components/workspaces/DxPortalView";
import { ExecutiveDssDashboard, WorkspaceDssSummary } from "../components/workspaces/ExecutiveDssDashboard";
import { OperationalPage } from "../components/workspaces/OperationalPage";
import { SosResponseWorkspace, sosResponseHref } from "../components/workspaces/SosResponseWorkspace";
import { DriveModule } from "./admin/modules/DriveModule";
import { fetchChatRooms } from "../lib/chatApi";
import {
  WorkspaceIcon,
  WorkspaceIconDialog,
  useWorkspaceIconUserKey,
  type WorkspaceIconEditorTarget,
} from "../components/workspaces/WorkspaceIcon";
import { WorkspaceSidebarItem } from "../components/workspaces/WorkspaceSidebarItem";
import {
  APP_WORKSPACE_ICONS,
  defaultWorkspaceIcon,
  type WorkspaceIconName,
} from "../lib/workspaceIcons";
import {
  resetWorkspaceIconPreference,
  setWorkspaceIconPreference,
} from "../lib/workspaceIconPreferences";
import {
  CapabilityModule,
  MODULE_CATALOG,
} from "../components/workspaces/CapabilityModule";
import { Card, EmptyState, Skeleton } from "../components/ui";
import { useAuthStore } from "../stores/authStore";
import { useToastStore } from "../stores/toastStore";
import { fetchInstalled, fetchWorkspaceAccess } from "../lib/workspacesApi";
import { formatEnumLabel, formatWorkspaceNavLabel } from "../lib/lcdpFormat";
import { cn } from "../lib/utils";
import { useI18n, useAdminT } from "../lib/i18n-context";
import { hasManagementAccess } from "../lib/landing";
import { useOverlayFocus } from "../lib/useOverlayFocus";

const APPS: Record<
  "city" | "sos",
  {
    name: string;
    label: string;
    icon: WorkspaceIconName;
    color: string;
    ink: string;
    intro: string;
    description: string;
  }
> = {
  city: {
    name: "SynapseCity",
    label: "Infrastructure operations",
    icon: APP_WORKSPACE_ICONS.city,
    color: "bg-teal-500",
    ink: "text-teal-600",
    intro: "A city that keeps moving.",
    description:
      "Infrastructure, field work and the people who keep it running.",
  },
  sos: {
    name: "SynapseCity SOS",
    label: "Emergency operations",
    icon: APP_WORKSPACE_ICONS.sos,
    color: "bg-orange-500",
    ink: "text-orange-600",
    intro: "Every decision, coordinated.",
    description:
      "A shared operational picture for your emergency response team.",
  },
};

const ORGANIZATION_THEME = {
  name: "Workspace",
  label: "Không gian tổ chức",
  icon: "layers" as WorkspaceIconName,
  color: "bg-indigo-600",
  ink: "text-indigo-600",
};
export function WorkspacePage() {
  const { m } = useI18n();
  const t = useAdminT();
  const navigate = useNavigate(),
    search = useSearch({ from: "/workspace" });
  const returnTo = useLocation({
    select: (location) => /^\/workspace\/?$/.test(location.pathname) ? location.href : null,
  });
  const session = useAuthStore((state) => state.session),
    context = useAuthStore((state) => state.context),
    fetchContext = useAuthStore((state) => state.fetchContext),
    logout = useAuthStore((state) => state.logout);
  const canOpenAdministration = hasManagementAccess(context);
  const [mobile, setMobile] = useState(false),
    [switcher, setSwitcher] = useState(false),
    [iconEditor, setIconEditor] = useState<WorkspaceIconEditorTarget | null>(
      null,
    );
  const mobilePanel = useRef<HTMLElement>(null);
  const mobileTrigger = useRef<HTMLButtonElement>(null);
  const closeNavigation = useRef<HTMLButtonElement>(null);
  useOverlayFocus(mobile, mobilePanel, {
    onDismiss: () => setMobile(false), initialFocus: () => closeNavigation.current,
    returnFocus: mobileTrigger, mobileOnly: true,
  });
  const pushToast = useToastStore((state) => state.push);
  const warnedInvalidRecord = useRef(false);
  const iconUserKey = useWorkspaceIconUserKey();
  const scope = session?.obtainedAt || "anonymous";
  const access = useQuery({
    queryKey: ["workspace-access", scope],
    queryFn: fetchWorkspaceAccess,
    enabled: !!session,
    retry: false,
    staleTime: 0,
  });
  const installed = useQuery({
    queryKey: ["workspace-installed", scope],
    queryFn: fetchInstalled,
    enabled:
      !!session &&
      !!access.data?.products.some(
        (product) => product === "city" || product === "sos",
      ),
    retry: false,
  });
  useEffect(() => {
    if (session && !context) void fetchContext();
  }, [session?.obtainedAt]);
  const apps = (access.data?.products || []).filter(
    (item): item is "city" | "sos" => item === "city" || item === "sos",
  );
  const activeApp: "city" | "sos" | undefined =
    search.product === "city" || search.product === "sos"
      ? search.product
      : undefined;
  const app: "dx" | "city" | "sos" = activeApp ?? "dx";
  const isOrganizationView = !activeApp;
  const granted = isOrganizationView || (!!activeApp && apps.includes(activeApp));
  const chatSummary = useQuery({
    queryKey: ["chat-rooms", scope],
    queryFn: fetchChatRooms,
    enabled: !!session && granted,
    retry: false,
    staleTime: 15_000,
  });
  const chatUnread = chatSummary.data?.totalUnread || 0;
  const pages = (installed.data || []).filter((page) => page.product === app);
  const common = pages.find((page) => page.slug === `${app}-common-workspace`);
  const page = search.page
    ? pages.find((page) => page.slug === search.page)
    : pages.find((page) =>
        /operations-overview|command-overview/.test(page.slug),
      );
  const isCommon = page?.id === common?.id;
  const currentSection = search.section || search.module;
  const isThreadView = currentSection === "threads";
  const threadsEnabled = !!activeApp && !!access.data?.threadProducts?.includes(activeApp);
  const commonSlug = common?.slug || app + "-common-workspace";
  const threadsLabel = t("Thảo luận", "Discussions");
  const isChatView = currentSection === "chat";
  const isDriveView = currentSection === "drive";
  const isSosResponse = app === "sos" && currentSection === "response-ai";
  const isMultitaskView = currentSection === "multitask";
  const modules = MODULE_CATALOG.filter(
    (module) =>
      module.id !== "chat" &&
      module.id !== "drive" &&
      access.data?.modules.includes(module.id) &&
      common?.widgets.some(
        (widget) =>
          widget.module === module.id ||
          widget.links?.some(
            (link) =>
              link.target === `module:${module.id}` ||
              link.target === `section:${module.id}`,
          ),
      ),
  );
  const organizationModules = new Set(access.data?.organizationModules ?? access.data?.modules ?? []);
  const canOpenDss = isOrganizationView ? organizationModules.has("reports") : granted && !!access.data?.modules.includes("reports");
  const isDssView = currentSection === "dss" && !search.page;
  const dssHref = activeApp ? `/workspace?product=${activeApp}&section=dss` : "/workspace?section=dss";
  const organizationTools = [
    { id: "chat", label: "Chat nhóm", icon: "message-square", permission: "chat" },
    { id: "drive", label: "Kho tài liệu P.A.R.A", icon: "folder-open", permission: "drive" },
    { id: "multitask", label: "Bảng công việc theo dataset", icon: "clipboard-check", permission: "tasks" },
    { id: "dss", label: "Điều hành DSS", icon: "bar-chart", permission: "reports" },
  ] as const;
  const organizationCatalog = MODULE_CATALOG.filter(module => module.id !== "chat" && module.id !== "drive");
  const organizationTool = organizationTools.find(tool =>
    tool.id === currentSection && organizationModules.has(tool.permission));
  const selectedModule = isOrganizationView
    ? organizationCatalog.find(module => !search.page && module.id === currentSection && organizationModules.has(module.id))
    : isCommon ? modules.find(module => module.id === currentSection) : undefined;
  const unavailableOrganizationSection = isOrganizationView && (
    (search.page && !page) || (currentSection && !organizationTool && !selectedModule && !page)
  );
  const theme = activeApp ? APPS[activeApp] : ORGANIZATION_THEME;
  const sectionLabel = isOrganizationView
    ? organizationTool?.label || selectedModule?.label || (search.page || currentSection ? "Trang không khả dụng" : "Trang chủ")
    : isThreadView ? threadsLabel : isDssView ? "Điều hành DSS" : isChatView ? "Chat & Hộp thư" : isDriveView ? "Kho tài liệu P.A.R.A" : isMultitaskView ? "Bảng công việc theo dataset" : selectedModule?.label || page?.name || "Overview";
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [activeApp, search.page, currentSection]);
  const go = (product?: "city" | "sos", slug?: string, module?: string, dataset?: string) => {
    setMobile(false);
    setSwitcher(false);
    void navigate({
      to: "/workspace",
      // Page/section navigation always drops a stale record deep-link so a
      // shared task URL never leaks into the next page.
      search: {
        product,
        page: slug,
        module: undefined,
        section: module,
        record: undefined,
        resource: undefined,
        widget: undefined,
        room: undefined,
        dataset,
      },
    });
  };
  const openDrive = (folder?: string, asset?: string) => {
    setMobile(false);
    void navigate({
      to: "/workspace",
      search: { product: activeApp, page: undefined, section: "drive", module: undefined,
        record: undefined, resource: undefined, widget: undefined, folder, asset },
    });
  };
  useEffect(() => {
    if (!session && !access.isLoading && returnTo) {
      void navigate({ to: "/login", search: { redirect: returnTo }, replace: true });
    }
  }, [session, access.isLoading, navigate, returnTo]);
  useEffect(() => {
    if (warnedInvalidRecord.current || typeof window === "undefined") return;
    const rawRecord = new URLSearchParams(window.location.search).get("record");
    if (rawRecord && !search.record && search.page) {
      warnedInvalidRecord.current = true;
      pushToast("Shared task link was invalid — showing page", "warn");
    }
  }, [search.record, search.page, pushToast]);
  if (access.isLoading || (activeApp && granted && !isDssView && installed.isLoading))
    return (
      <main className="mx-auto max-w-6xl space-y-4 p-8">
        <Skeleton className="h-16 w-64" />
        <Skeleton className="h-96 w-full" />
      </main>
    );
  if (access.isError)
    return (
      <main className="mx-auto max-w-2xl p-8">
        <EmptyState
          title="Workspace unavailable"
          message={access.error.message}
        />
        <div className="mt-4 flex flex-wrap items-center gap-3 text-sm">
          <button className="text-teal-600" onClick={() => void access.refetch()}>Try again</button>
          <button className="text-teal-600" onClick={() => void logout()}>Sign in again</button>
          <a className="text-dx-muted" href="/">Back to catalog</a>
        </div>
      </main>
    );
  if (!granted)
    return (
      <main className="mx-auto mt-20 max-w-xl p-8">
        <ShieldCheck className="mb-4 text-teal-600" size={30} />
        <h1 className="text-2xl font-semibold">App access required</h1>
        <p className="mt-3 text-sm leading-6 text-dx-muted">
          Your account has no membership in this app. Ask your organization
          administrator to grant access to the correct app.
        </p>
        <div className="mt-5 flex gap-3">
          {apps.map((item) => (
            <button
              key={item}
              onClick={() => go(item)}
              className="rounded-lg border border-dx-line px-4 py-2 text-sm"
            >
              Open {APPS[item].name}
            </button>
          ))}
          <button
            onClick={() => void logout()}
            className="text-sm text-dx-muted"
          >
            Sign out
          </button>
        </div>
      </main>
    );
  return (
    <div className="flex min-h-screen bg-[#f5f7f9] text-dx-fg dark:bg-dx-bg">
      {mobile ? (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-40 bg-slate-950/50 lg:hidden"
          onClick={() => setMobile(false)}
        />
      ) : null}
      <aside
        ref={mobilePanel}
        id="workspace-sidebar"
        role={mobile ? "dialog" : undefined}
        aria-modal={mobile || undefined}
        aria-label={mobile ? m.workspace.sectionsLabel : undefined}
        tabIndex={mobile ? -1 : undefined}
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex w-[248px] flex-col border-r border-dx-line bg-dx-surface lg:sticky lg:top-0 lg:h-screen lg:shrink-0",
          mobile ? "visible translate-x-0" : "invisible -translate-x-full lg:visible lg:translate-x-0",
        )}
      >
        <div className="flex h-[64px] items-center justify-between px-5">
          <BrandMark />
          <button
            ref={closeNavigation}
            aria-label={m.shell.closeNav}
            className="inline-flex size-11 items-center justify-center rounded-lg hover:bg-dx-subtle lg:hidden"
            onClick={() => setMobile(false)}
          >
            <X size={18} />
          </button>
        </div>
        <div className="relative px-3 space-y-2">
          {activeApp ? (
            <button
              type="button"
              onClick={() => go(undefined)}
              className="flex w-full items-center gap-1.5 rounded-lg border border-dx-line bg-dx-surface px-2.5 py-1.5 text-[11px] font-semibold text-indigo-600 transition hover:bg-indigo-50 dark:text-indigo-300 dark:hover:bg-indigo-950/40"
            >
              <ChevronLeft size={13} /> Về không gian tổ chức
            </button>
          ) : null}
          {activeApp ? (
            <>
              <button
                onClick={() => setSwitcher(!switcher)}
                aria-expanded={switcher}
                className="flex w-full items-center gap-3 rounded-xl border border-dx-line bg-dx-subtle/60 p-2.5 text-left"
              >
                <span
                  className={cn(
                    "flex h-9 w-9 items-center justify-center rounded-xl text-white",
                    theme.color,
                  )}
                >
                  <WorkspaceIcon name={theme.icon} size={18} strokeWidth={2.2} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-semibold">{theme.name}</span>
                  <span className="mt-1 block text-[10px] text-dx-muted">
                    {theme.label}
                  </span>
                </span>
                {apps.length > 1 ? <ChevronDown size={14} /> : null}
              </button>
              {switcher && apps.length > 1 ? (
                <div className="absolute left-3 right-3 top-full z-10 mt-1 rounded-xl border border-dx-line bg-dx-surface p-2 shadow-lg">
                  {apps.map((item) => (
                    <button
                      key={item}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs hover:bg-dx-subtle"
                      onClick={() => go(item)}
                    >
                      <WorkspaceIcon
                        name={APPS[item].icon}
                        size={14}
                        className="text-dx-muted"
                      />
                      {APPS[item].name}
                    </button>
                  ))}
                </div>
              ) : null}
            </>
          ) : null}
        </div>
        <nav
          aria-label="App navigation"
          className="mt-2 flex-1 space-y-0.5 overflow-y-auto px-2.5"
        >
          {isOrganizationView ? (
            <>
              <p className="px-2.5 pb-1 text-[9px] font-semibold uppercase tracking-[.18em] text-dx-muted">
                Không gian tổ chức
              </p>
              <WorkspaceSidebarItem
                active={!currentSection && !search.page}
                href="/workspace"
                icon="layout-dashboard"
                itemKey="view:overview"
                label="Trang chủ"
                onEditIcon={(target) => setIconEditor(target)}
                onSelect={() => go(undefined)}
                product="dx"
                userKey={iconUserKey}
              />
              {organizationTools.map(tool => (
                <WorkspaceSidebarItem
                  key={tool.id}
                  active={organizationTool?.id === tool.id}
                  disabled={!organizationModules.has(tool.permission)}
                  badge={tool.id === "chat" && chatUnread > 0 ? String(chatUnread) : undefined}
                  href={`/workspace?section=${tool.id}`}
                  icon={tool.icon}
                  itemKey={`section:${tool.id}`}
                  label={tool.label}
                  onEditIcon={setIconEditor}
                  onSelect={() => go(undefined, undefined, tool.id)}
                  product="dx"
                  userKey={iconUserKey}
                />
              ))}
              <div className="mx-2.5 my-1.5 border-t border-dx-line" />
              <p className="px-2.5 pb-1 text-[9px] font-semibold uppercase tracking-[.18em] text-dx-muted">
                Năng lực H-P-D-I
              </p>
              {organizationCatalog.map(mod => (
                <WorkspaceSidebarItem
                  key={mod.id}
                  active={selectedModule?.id === mod.id}
                  disabled={!organizationModules.has(mod.id)}
                  href={`/workspace?section=${encodeURIComponent(mod.id)}`}
                  icon={mod.icon}
                  itemKey={`section:${mod.id}`}
                  label={mod.label}
                  onEditIcon={setIconEditor}
                  onSelect={() => go(undefined, undefined, mod.id)}
                  product="dx"
                  userKey={iconUserKey}
                />
              ))}
              {apps.length > 0 ? (
                <>
                  <div className="mx-2.5 my-1.5 border-t border-dx-line" />
                  <p className="px-2.5 pb-1 text-[9px] font-semibold uppercase tracking-[.18em] text-dx-muted">
                    Ứng dụng Tầng 3
                  </p>
                  {apps.map((tier3) => (
                    <WorkspaceSidebarItem
                      key={tier3}
                      active={false}
                      href={`/workspace?product=${encodeURIComponent(tier3)}`}
                      icon={APPS[tier3].icon}
                      itemKey={`app:${tier3}`}
                      label={APPS[tier3].name}
                      onEditIcon={(target) => setIconEditor(target)}
                      onSelect={() => go(tier3)}
                      product={tier3}
                      userKey={iconUserKey}
                    />
                  ))}
                </>
              ) : null}
            </>
          ) : (
            <>
              <p className="px-2.5 pb-1 text-[9px] font-semibold uppercase tracking-[.18em] text-dx-muted">
                Operations
              </p>
              <WorkspaceSidebarItem
                active={!search.page && !currentSection}
                href={`/workspace?product=${encodeURIComponent(activeApp!)}`}
                icon={defaultWorkspaceIcon("view:overview", activeApp!)}
                itemKey="view:overview"
                label="Overview"
                onEditIcon={(target) => setIconEditor(target)}
                onSelect={() => go(activeApp)}
                product={activeApp!}
                userKey={iconUserKey}
              />
              {(() => {
                const operationalPages = pages.filter(
                  (item) =>
                    item.id !== common?.id &&
                    !/operations-overview|command-overview/.test(item.slug),
                );
                const primarySlugs =
                  activeApp === "sos"
                    ? new Set([
                        "sos-hazard-watch",
                        "sos-event-command",
                        "sos-phase-boards",
                        "sos-eop-console",
                        "sos-dispatch-board",
                        "sos-rescue-operations",
                        "sos-sitrep-desk",
                        "sos-after-action",
                      ])
                    : new Set([
                        "city-incident-desk",
                        "city-maintenance-workshop",
                        "city-alert-center",
                        "city-technician-work",
                        "city-manager-review",
                      ]);
                const primaryPages = operationalPages.filter((p) => primarySlugs.has(p.slug));
                const secondaryPages = operationalPages.filter((p) => !primarySlugs.has(p.slug));
                const renderPageItem = (item: (typeof pages)[number]) => (
                  <WorkspaceSidebarItem
                    key={item.id}
                    active={page?.id === item.id}
                    href={`/workspace?product=${encodeURIComponent(activeApp!)}&page=${encodeURIComponent(item.slug)}`}
                    icon={defaultWorkspaceIcon(`page:${item.slug}`, activeApp!)}
                    itemKey={`page:${item.slug}`}
                    label={formatWorkspaceNavLabel(item.name)}
                    onEditIcon={(target) => setIconEditor(target)}
                    onSelect={() => go(activeApp, item.slug)}
                    product={activeApp!}
                    userKey={iconUserKey}
                  />
                );
                return (
                  <>
                    {primaryPages.map(renderPageItem)}
                    {secondaryPages.length > 0 ? (
                      <>
                        <div className="mx-2.5 my-1.5 border-t border-dx-line" />
                        <p className="px-2.5 pb-1 text-[9px] font-semibold uppercase tracking-[.18em] text-dx-muted">
                          {activeApp === "sos" ? "Hậu cần & Tương trợ" : "Tài sản & Dữ liệu"}
                        </p>
                        {secondaryPages.map(renderPageItem)}
                      </>
                    ) : null}
                  </>
                );
              })()}
              <div className="mx-2.5 my-1.5 border-t border-dx-line" />
              <p className="px-2.5 pb-1 text-[9px] font-semibold uppercase tracking-[.18em] text-dx-muted">
                Không gian chung (H-P-D-I)
              </p>
              <WorkspaceSidebarItem
                active={isChatView}
                badge={chatUnread > 0 ? String(chatUnread) : undefined}
                href={`/workspace?product=${encodeURIComponent(activeApp!)}&section=chat`}
                icon={defaultWorkspaceIcon("section:chat", activeApp!)}
                itemKey="section:chat"
                label="Chat & Hộp thư"
                onEditIcon={(target) => setIconEditor(target)}
                onSelect={() => go(activeApp, undefined, "chat")}
                product={activeApp!}
                userKey={iconUserKey}
              />
              <WorkspaceSidebarItem
                active={isDriveView}
                href={`/workspace?product=${encodeURIComponent(activeApp!)}&section=drive`}
                icon={defaultWorkspaceIcon("section:drive", activeApp!)}
                itemKey="section:drive"
                label="Kho tài liệu P.A.R.A"
                onEditIcon={(target) => setIconEditor(target)}
                onSelect={() => go(activeApp, undefined, "drive")}
                product={activeApp!}
                userKey={iconUserKey}
              />
              {activeApp === "sos" && canOpenAdministration && (
                <WorkspaceSidebarItem active={isSosResponse} href={sosResponseHref()} icon="clipboard-check"
                  itemKey="section:response-ai" label="Quy trình ứng phó SOS" onEditIcon={setIconEditor}
                  onSelect={() => go("sos", undefined, "response-ai")} product="sos" userKey={iconUserKey} />
              )}
              {canOpenDss && <WorkspaceSidebarItem
                active={isDssView}
                href={dssHref}
                icon="bar-chart"
                itemKey="section:dss"
                label="Điều hành DSS"
                onEditIcon={setIconEditor}
                onSelect={() => go(activeApp, undefined, "dss")}
                product={activeApp!}
                userKey={iconUserKey}
              />}
              {common ? (
                <>
                  <WorkspaceSidebarItem
                    active={isCommon && !selectedModule && !isThreadView && !isChatView && !isDriveView}
                    href={`/workspace?product=${encodeURIComponent(activeApp!)}&page=${encodeURIComponent(common.slug)}`}
                    icon={defaultWorkspaceIcon(`page:${common.slug}`, activeApp!)}
                    itemKey={`page:${common.slug}`}
                    label="Common workspace"
                    onEditIcon={(target) => setIconEditor(target)}
                    onSelect={() => go(activeApp, common.slug)}
                    product={activeApp!}
                    userKey={iconUserKey}
                  />
                  {threadsEnabled && (
                    <WorkspaceSidebarItem
                      active={isThreadView}
                      href={`/workspace?product=${encodeURIComponent(activeApp!)}&page=${encodeURIComponent(common.slug)}&section=threads`}
                      icon="message-square"
                      indent
                      itemKey="section:threads"
                      label={threadsLabel}
                      onEditIcon={setIconEditor}
                      onSelect={() => go(activeApp, common.slug, "threads")}
                      product={activeApp!}
                      userKey={iconUserKey}
                    />
                  )}
                  {modules.map((module) => (
                    <WorkspaceSidebarItem
                      key={module.id}
                      active={selectedModule?.id === module.id}
                      href={`/workspace?product=${encodeURIComponent(activeApp!)}&page=${encodeURIComponent(common.slug)}&section=${encodeURIComponent(module.id)}`}
                      icon={defaultWorkspaceIcon(`section:${module.id}`, activeApp!)}
                      indent
                      itemKey={`section:${module.id}`}
                      label={module.label}
                      onEditIcon={(target) => setIconEditor(target)}
                      onSelect={() => go(activeApp, common.slug, module.id)}
                      product={activeApp!}
                      userKey={iconUserKey}
                    />
                  ))}
                </>
              ) : threadsEnabled ? (
                <>
                  <WorkspaceSidebarItem active={false} href={'/workspace?product=' + app + '&page=' + commonSlug + '&section=threads'}
                    icon={defaultWorkspaceIcon('page:' + commonSlug, app)} itemKey={'page:' + commonSlug}
                    label="Common workspace" onEditIcon={setIconEditor} onSelect={() => go(activeApp, commonSlug, "threads")} product={activeApp!} userKey={iconUserKey} />
                  <WorkspaceSidebarItem active={isThreadView} href={'/workspace?product=' + app + '&page=' + commonSlug + '&section=threads'}
                    icon="message-square" indent itemKey="section:threads" label={threadsLabel} onEditIcon={setIconEditor}
                    onSelect={() => go(activeApp, commonSlug, "threads")} product={activeApp!} userKey={iconUserKey} />
                </>
              ) : null}
            </>
          )}
        </nav>
        <div className="border-t border-dx-line p-2.5">
          {canOpenAdministration ? (
            <>
              <a href="/admin" className="workspace-nav-item">
                <ShieldCheck size={15} />
                Administration
                <ArrowUpRight size={12} className="ml-auto" />
              </a>
              {page ? (
                <Link
                  to="/admin/workspaces"
                  search={{ product: page.product as "city" | "sos" | "dx", plugin: page.id, tab: undefined }}
                  className="workspace-nav-item"
                >
                  <ArrowUpRight size={15} />
                  Edit in Studio
                </Link>
              ) : null}
            </>
          ) : null}
          <Link to="/docs" className="workspace-nav-item">
            <CircleHelp size={15} />
            Help & documentation
          </Link>
          <div className="mt-2 flex items-center gap-2 rounded-xl bg-dx-subtle/70 p-3">
            <span
              className={cn(
                "flex h-8 w-8 items-center justify-center rounded-full text-[10px] font-bold text-white",
                theme.color,
              )}
            >
              {(context?.user?.email || "ME").slice(0, 2).toUpperCase()}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[11px] font-semibold">
                {context?.user?.displayName ||
                  context?.user?.email ||
                  "Your account"}
              </p>
              <p className="mt-0.5 text-[9px] text-dx-muted">
                {(access.data?.productRoles[app] || [])
                  .map(formatEnumLabel)
                  .join(" · ")}
              </p>
            </div>
            <button
              aria-label="Sign out"
              onClick={() => void logout()}
            >
              <LogOut size={14} className="text-dx-muted" />
            </button>
          </div>
        </div>
      </aside>
      <div inert={mobile || undefined} className="min-w-0 flex-1">
        <a href="#workspace-main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[70] focus:rounded-xl focus:bg-dx-surface focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:shadow-lg">
          {t("Chuyển tới nội dung chính", "Skip to main content")}
        </a>
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-dx-line bg-dx-surface/95 px-4 backdrop-blur lg:px-8">
          <button
            ref={mobileTrigger}
            aria-label={t("Mở điều hướng", "Open navigation")}
            aria-expanded={mobile}
            aria-controls="workspace-sidebar"
            className="-ms-2 inline-flex size-11 shrink-0 items-center justify-center rounded-lg lg:hidden"
            onClick={() => setMobile(true)}
          >
            <Menu size={20} />
          </button>
          <WorkspaceIcon
            name={theme.icon}
            size={14}
            className="hidden text-dx-muted sm:block"
          />
          <span className="text-xs text-dx-muted">{theme.name}</span>
          <ChevronRight size={12} className="text-dx-muted" />
          <span className="truncate text-xs font-medium">
            {sectionLabel}
          </span>
          <div className="ml-auto flex items-center gap-3">
            <span className="hidden items-center gap-1.5 text-[10px] text-dx-muted sm:flex">
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full",
                  installed.isError ? "bg-amber-500" : "bg-teal-500",
                )}
              />
              {installed.isError
                ? "Connection issue"
                : installed.isFetching
                  ? "Updating"
                  : "Workspace ready"}
            </span>
            <button
              aria-label="Refresh workspace"
              onClick={() => {
                void installed.refetch();
                void access.refetch();
              }}
              className="rounded-lg p-2 hover:bg-dx-subtle"
            >
              <RefreshCw
                size={14}
                className={installed.isFetching ? "animate-spin" : ""}
              />
            </button>
            <SiteToggles />
          </div>
        </header>
        <main
          id="workspace-main"
          tabIndex={-1}
          className={
            isChatView
              ? "h-[calc(100dvh-4rem)] scroll-mt-16 overflow-hidden p-0"
              : "mx-auto max-w-[1560px] scroll-mt-16 space-y-5 px-4 pt-5 pb-24 sm:px-8 sm:pt-6"
          }
        >
          {activeApp && canOpenDss && !search.page && !currentSection && <WorkspaceDssSummary product={activeApp} />}
          {activeApp && !isDssView && installed.isLoading ? (
            <div className={isChatView ? "p-6" : undefined}>
              <Skeleton className="h-96 w-full" />
            </div>
          ) : activeApp && !isDssView && installed.isError ? (
            <div className={isChatView ? "p-6" : undefined}>
              <Card className="p-6">
                <p role="alert">{installed.error.message}</p>
                <button onClick={() => void installed.refetch()}>
                  Try again
                </button>
              </Card>
            </div>
          ) : unavailableOrganizationSection || (isDssView && !canOpenDss) ? (
            <EmptyState
              title="Không thể mở mục này"
              message="Trang này không tồn tại hoặc tài khoản của bạn chưa có quyền truy cập."
              action={<button type="button" className="font-semibold text-indigo-600 dark:text-indigo-400" onClick={() => go()}>Về trang chủ</button>}
            />
          ) : isThreadView && threadsEnabled && activeApp ? (
            <ThreadWorkspace
              key={`${scope}:${activeApp}`}
              product={activeApp}
              threadId={search.thread}
              commentId={search.comment}
              sample={search.threadView === "sample"}
              onSample={(show) => void navigate({
                to: "/workspace",
                search: { ...search, product: activeApp, page: commonSlug, section: "threads", thread: undefined, comment: undefined, threadView: show ? "sample" : undefined },
              })}
              onOpen={(thread, comment) => void navigate({
                to: "/workspace",
                search: { ...search, product: activeApp, page: commonSlug, section: "threads", thread, comment },
              })}
            />
          ) : isChatView ? (
            <ChatWorkspace product={app} initialRoomId={search.room} />
          ) : isSosResponse ? (
            canOpenAdministration ? <SosResponseWorkspace eventId={search.record} scope={scope}
              onChange={record => void navigate({ to: "/workspace", search: { ...search, record } })} />
              : <EmptyState title="Cần quyền quản trị SOS" message="Quy trình lập và duyệt hồ sơ ứng phó thuộc quyền quản trị viên tổ chức." />
          ) : isDriveView ? (
            <DriveModule
              product={app}
              mode="member"
              key={app}
              folder={search.folder}
              asset={search.asset}
              navigateTo={openDrive}
              onOpenDataset={(!isOrganizationView || organizationModules.has("tasks")) ? datasetId =>
                go(activeApp, undefined, "multitask", datasetId) : undefined}
            />
          ) : isDssView && canOpenDss ? (
            <>
              <h1 className="text-2xl font-semibold tracking-tight">Điều hành DSS</h1>
              <ExecutiveDssDashboard
                key={JSON.stringify([scope, app])}
                compact
                isDemo={search.dssSource === undefined ? undefined : search.dssSource === "demo"}
                datasetId={search.dssDataset}
                onSourceChange={({ demo, datasetId }) => {
                  void navigate({
                    to: "/workspace",
                    search: { ...search, dssSource: demo ? "demo" : "live", dssDataset: datasetId },
                  });
                }}
              />
            </>
          ) : (isOrganizationView && !currentSection && !search.page) || isMultitaskView ? (
            <DxPortalView
              key={isMultitaskView ? "multitask" : "home"}
              grantedApps={apps}
              cacheScope={scope}
              isAdmin={canOpenAdministration}
              view={isMultitaskView ? "multitask" : "home"}
              selectedDatasetId={search.dataset}
              selectedRecordId={search.record}
              onSelectDataset={datasetId => go(activeApp, undefined, "multitask", datasetId)}
              onSelectApp={nextApp => go(nextApp)}
              onOpenDrive={organizationModules.has("drive") ? openDrive : undefined}
              showDss={canOpenDss && isOrganizationView}
              onOpenWiki={organizationModules.has("workspace") ? () => go(undefined, undefined, "workspace") : undefined}
              onOpenInbox={organizationModules.has("inbox") ? () => go(undefined, undefined, "inbox") : undefined}
            />
          ) : search.page && !page ? (
            <EmptyState
              title="Page unavailable"
              message="This page is not installed for your app or your role cannot access it."
            />
          ) : selectedModule &&
            (isOrganizationView ||
              !common?.widgets.some(
                (widget) => widget.section === selectedModule.id,
              )) ? (
            <>
              <div>
                <h1 className="mt-2 text-3xl font-semibold tracking-tight">
                  {selectedModule.label}
                </h1>
              </div>
              <CapabilityModule
                key={app + selectedModule.id}
                module={selectedModule.id}
                product={app}
              />
            </>
          ) : (search.module || search.section) &&
            !page?.widgets.some(
              (widget) => widget.section === (search.section || search.module),
            ) ? (
            <EmptyState
              title="Tool unavailable"
              message="This tool is not part of the Common workspace installed for your app."
            />
          ) : page ? (
            <InstalledPluginsContext.Provider value={installed.data || []}>
              <WorkspaceNavigation.Provider
                value={pages.map((item) => item.slug)}
              >
                <OperationalPage
                  key={page.id}
                  plugin={page}
                  canManageSosResponse={canOpenAdministration}
                  cacheScope={scope}
                  modules={modules.map((module) => module.id)}
                  section={search.section || search.module}
                  onSelectSection={(nextSection) =>
                    go(activeApp, page.slug, nextSection)
                  }
                />
                <AiAssistantDock
                  product={app}
                  pageSlug={page.slug}
                  pageTitle={page.name}
                  widgets={page.widgets}
                  installedId={page.id}
                  role={(access.data?.productRoles[app] || [])
                    .map(formatEnumLabel)
                    .join(" · ")}
                />
              </WorkspaceNavigation.Provider>
            </InstalledPluginsContext.Provider>
          ) : (
            <>
              <section className="relative overflow-hidden rounded-2xl bg-[#132b35] p-7 text-white sm:p-9">
                <span className="text-[10px] font-semibold uppercase tracking-[.18em] text-teal-300">
                  {theme.label}
                </span>
                <h1 className="mt-3 text-3xl font-semibold tracking-tight">
                  {activeApp ? APPS[activeApp].intro : theme.name}
                </h1>
                <p className="mt-3 max-w-xl text-sm leading-6 text-slate-300">
                  {activeApp ? APPS[activeApp].description : theme.label}
                </p>
                <div className="mt-6 flex items-center gap-2 text-xs text-slate-300">
                  <span className="h-2 w-2 rounded-full bg-teal-400" />
                  {pages.length} workspaces available to your account
                </div>
              </section>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {pages.map((item) => (
                  <a
                    key={item.id}
                    href={`/workspace?product=${encodeURIComponent(activeApp || "dx")}&page=${encodeURIComponent(item.slug)}`}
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
                      go(activeApp, item.slug);
                    }}
                    title={`Open ${item.name} — copy link or open in new tab`}
                    className="group rounded-xl border border-dx-line bg-dx-surface p-5 text-left shadow-sm transition hover:border-teal-400"
                  >
                    <span className="flex items-center justify-between">
                      <WorkspaceIcon
                        name={defaultWorkspaceIcon(`page:${item.slug}`, app)}
                        size={18}
                        className={theme.ink}
                      />
                      <ArrowUpRight size={15} className="text-dx-muted" />
                    </span>
                    <h2 className="mt-5 text-sm font-semibold">{item.name}</h2>
                    <p className="mt-2 text-xs leading-5 text-dx-muted">
                      {item.widgets.find((widget) => widget.type === "heading")
                        ?.text || "Open your team’s operational workspace."}
                    </p>
                  </a>
                ))}
              </div>
              {!pages.length ? (
                <EmptyState
                  title="No pages available"
                  message="Ask your app administrator to install the workspaces for your role."
                />
              ) : null}
            </>
          )}
        </main>
        {!isChatView ? (
          <footer className="px-8 pb-5 text-[10px] text-dx-muted">
            {theme.name} · Organization workspace
          </footer>
        ) : null}
      </div>
      <WorkspaceIconDialog
        open={!!iconEditor}
        onClose={() => setIconEditor(null)}
        itemLabel={iconEditor?.label}
        value={iconEditor?.current ?? "file-text"}
        fallback={iconEditor?.fallback ?? "file-text"}
        onSelect={(icon) => {
          if (iconEditor) {
            setWorkspaceIconPreference(
              iconUserKey,
              app,
              iconEditor.key,
              icon,
            );
          }
          setIconEditor(null);
        }}
        onReset={() => {
          if (iconEditor) {
            resetWorkspaceIconPreference(iconUserKey, app, iconEditor.key);
          }
          setIconEditor(null);
        }}
      />
      <Toaster />
    </div>
  );
}
