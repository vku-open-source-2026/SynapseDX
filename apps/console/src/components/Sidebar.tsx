// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import React, { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import {
  LayoutDashboard,
  Database,
  BarChart3,
  Table2,
  Scale,
  LayoutGrid,
  CheckCircle2,
  Users,
  Radio,
  ScrollText,
  Settings,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  X,
  LogOut,
  Globe,
  BookOpen,
  FolderOpen,
  Gauge,
  LayoutTemplate,
  Workflow,
  Briefcase,
  BrainCircuit,
  Sparkles,
  ScanText,
} from "lucide-react";
import { useAuthStore } from "../stores/authStore";
import { cn } from "../lib/utils";
import {
  adminViewPath,
  canOpenView,
  groupedNavigationFor,
  primaryRole,
  type NavGroup,
  type NavItem,
} from "../lib/rbac";
import { useI18n } from "../lib/i18n-context";
import { useOverlayFocus } from "../lib/useOverlayFocus";
import { BrandMark } from "./BrandMark";
import { LockedService } from "./LockedService";

const ICONS: Record<
  NavItem["icon"],
  React.ComponentType<{ size?: number; className?: string }>
> = {
  dashboard: LayoutDashboard,
  datasets: Database,
  warehouse: BarChart3,
  records: Table2,
  moderation: Scale,
  modules: LayoutGrid,
  approvals: CheckCircle2,
  team: Users,
  events: Radio,
  workspaces: LayoutTemplate,
  workflows: Workflow,
  audit: ScrollText,
  settings: Settings,
};

function initialsOf(email?: string): string {
  const source = (email || "DX").trim();
  return source.slice(0, 2).toUpperCase();
}

const SECONDARY_LINK =
  "flex items-center gap-3 rounded-lg px-3 py-2 text-[13px] font-medium text-slate-400 transition-colors hover:bg-slate-800/70 hover:text-white";

export function Sidebar({ isMobileOpen, setIsMobileOpen, previewFeature }: {
  isMobileOpen: boolean; setIsMobileOpen: (open: boolean) => void; previewFeature?: string;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const { m } = useI18n();
  const preview = previewFeature !== undefined;
  const sidebarPreference = preview ? "synapsedx.guest.sidebar-collapsed" : "synapsedx.admin.sidebar-collapsed";
  const mobilePanel = useRef<HTMLDivElement>(null);
  const mobileTrigger = useRef<HTMLButtonElement>(null);
  const mobileClose = useRef<HTMLButtonElement>(null);
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return (
        localStorage.getItem(sidebarPreference) === "true"
      );
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(
        sidebarPreference,
        String(collapsed),
      );
    } catch {
      /* Navigation still works when browser storage is unavailable. */
    }
  }, [collapsed, sidebarPreference]);

  useOverlayFocus(isMobileOpen, mobilePanel, {
    onDismiss: () => setIsMobileOpen(false), initialFocus: () => mobileClose.current,
    returnFocus: mobileTrigger, mobileOnly: true,
  });

  const labelClass = collapsed ? "lg:sr-only" : undefined;
  const secondaryClass = cn(
    SECONDARY_LINK,
    collapsed && "lg:justify-center lg:px-0",
  );
  const { context, session, logout } = useAuthStore();
  const sections = groupedNavigationFor(preview ? null : context, preview || Boolean(context));
  const showIntelligenceShortcuts = preview || canOpenView(context, "modules");
  const intelligenceItems = [
    {
      href: "/admin/modules#assistant",
      hash: "assistant",
      label: m.shell.intelligence.assistant,
      icon: BrainCircuit,
    },
    {
      href: "/admin/modules#agents",
      hash: "agents",
      label: m.shell.intelligence.agents,
      icon: Sparkles,
    },
    {
      href: "/admin/modules#ocr",
      hash: "ocr",
      label: m.shell.intelligence.ocr,
      icon: ScanText,
    },
  ];
  const currentHash = location.hash.replace(/^#/, "");
  const activeCapability = preview ? previewFeature : location.pathname === "/admin/modules" ? currentHash : undefined;
  const isIntelligenceHashActive =
    location.pathname === "/admin/modules" &&
    (intelligenceItems.some((item) => item.hash === currentHash) ||
      currentHash === "drive" ||
      currentHash === "reports");

  const orderedSections: Array<
    | { kind: "nav"; group: NavGroup; items: NavItem[] }
    | { kind: "intelligence"; group: "I" }
  > = [];
  for (const section of sections) {
    if (section.group === "studio" && showIntelligenceShortcuts) {
      orderedSections.push({ kind: "intelligence", group: "I" });
    }
    orderedSections.push({ kind: "nav", group: section.group, items: section.items });
  }
  if (
    showIntelligenceShortcuts &&
    !sections.some((section) => section.group === "studio")
  ) {
    orderedSections.push({ kind: "intelligence", group: "I" });
  }
  const role = primaryRole(context);
  const roleText = role
    ? ((m.shell.roles as Record<string, string>)[role] ?? role)
    : m.shell.publicRole;

  const logoutNow = async () => {
    await logout();
    void navigate({ to: "/login" });
  };

  const renderGroupHeading = (group: NavGroup, index: number) => (
    <p
      className={cn(
        "px-3 pb-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400/90",
        index > 0 ? "mt-3 border-t border-slate-800/80 pt-2 dark:border-[#1a2638]" : "pt-0.5",
        collapsed && "lg:sr-only",
      )}
    >
      {m.shell.navGroups[group]}
    </p>
  );

  return (
    <>
      <button
        ref={mobileTrigger}
        type="button"
        onClick={() => setIsMobileOpen(true)}
        aria-label={m.shell.toggleNav}
        aria-expanded={isMobileOpen}
        aria-controls="admin-sidebar"
        className={cn("fixed left-2 top-2.5 z-[60] inline-flex size-11 items-center justify-center rounded-lg bg-slate-900 text-white shadow-lg lg:hidden", isMobileOpen && "invisible")}
      >
        <Menu size={20} aria-hidden="true" />
      </button>

      <div
        ref={mobilePanel}
        id="admin-sidebar"
        tabIndex={isMobileOpen ? -1 : undefined}
        role={isMobileOpen ? "dialog" : undefined}
        aria-modal={isMobileOpen || undefined}
        aria-label={isMobileOpen ? m.shell.sections : undefined}
        data-collapsed={collapsed}
        className={cn(
          "fixed inset-y-0 left-0 z-[55] flex w-[264px] shrink-0 flex-col border-r border-slate-800 bg-slate-900 text-slate-300 transition-[width,transform] duration-200 motion-reduce:transition-none dark:border-[#1a2638] dark:bg-[#0b1322]",
          "lg:visible lg:pointer-events-auto lg:static lg:z-auto lg:flex lg:translate-x-0",
          collapsed ? "lg:w-[72px]" : "lg:w-[264px]",
          isMobileOpen
            ? "visible pointer-events-auto translate-x-0"
            : "invisible pointer-events-none -translate-x-full lg:translate-x-0",
        )}
      >
        {isMobileOpen && <button ref={mobileClose} type="button" aria-label={m.shell.closeNav} onClick={() => setIsMobileOpen(false)}
          className="absolute left-2 top-2.5 inline-flex size-11 items-center justify-center rounded-lg text-white hover:bg-slate-800 lg:hidden">
          <X size={20} aria-hidden="true" />
        </button>}
        <div
          className={cn(
            "flex h-16 shrink-0 items-center border-b border-slate-800 pl-14 pr-5 dark:border-[#1a2638] lg:pl-5",
            collapsed && "lg:px-[18px]",
          )}
        >
          <Link to={preview ? "/guest" : "/admin"} preload={preview ? false : undefined} onClick={() => setIsMobileOpen(false)}>
            <BrandMark onDark wordmarkClassName={labelClass} />
          </Link>
        </div>

        <div className="hidden shrink-0 px-3 pt-2 lg:block">
          <button
            type="button"
            onClick={() => setCollapsed((value) => !value)}
            aria-label={collapsed ? m.shell.expandNav : m.shell.collapseNav}
            title={collapsed ? m.shell.expandNav : m.shell.collapseNav}
            aria-expanded={!collapsed}
            aria-controls="primary-nav"
            className={cn(
              "flex w-full items-center gap-3 rounded-lg px-3 py-2 text-xs font-medium text-slate-400 hover:bg-slate-800/70 hover:text-white",
              collapsed && "justify-center px-0",
            )}
          >
            {collapsed ? (
              <PanelLeftOpen size={18} aria-hidden="true" />
            ) : (
              <PanelLeftClose size={18} aria-hidden="true" />
            )}
            <span className={labelClass}>
              {collapsed ? m.shell.expandNav : m.shell.collapseNav}
            </span>
          </button>
        </div>

        <nav
          id="primary-nav"
          aria-label={m.shell.sections}
          className="flex-1 space-y-0.5 overflow-y-auto px-3 py-2 scrollbar-thin"
        >
          {orderedSections.map((section, sectionIndex) => (
            <div key={section.group} className="space-y-0.5">
              {renderGroupHeading(section.group, sectionIndex)}
              {section.kind === "intelligence"
                ? intelligenceItems.map((shortcut) => {
                    const Icon = shortcut.icon;
                    const active = activeCapability === shortcut.hash;
                    return (
                      <Link
                        key={shortcut.href}
                        to={preview ? "/guest" : "/admin/modules"}
                        search={preview ? { feature: shortcut.hash } : { module: undefined }}
                        hash={preview ? undefined : shortcut.hash}
                        preload={preview ? false : undefined}
                        onClick={() => setIsMobileOpen(false)}
                        title={shortcut.label}
                        aria-label={shortcut.label}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                          "flex items-center gap-3 rounded-lg px-3 py-1.5 text-[13px] font-medium transition-colors",
                          collapsed && "lg:justify-center lg:px-0",
                          active
                            ? "bg-gradient-to-r from-cyan-500/90 to-blue-600 text-white shadow-md shadow-blue-950/40"
                            : "text-slate-300 hover:bg-slate-800/70 hover:text-white",
                        )}
                      >
                        <Icon size={15} className="shrink-0" aria-hidden="true" />
                        <span className={cn("min-w-0 flex-1 truncate", labelClass)}>
                          {shortcut.label}
                        </span>
                      </Link>
                    );
                  })
                : section.items.map((item) => {
                    const Icon = ICONS[item.icon];
                    const to = item.href ?? adminViewPath(item.view);
                    const active = preview
                      ? item.view === previewFeature
                      : item.view === "overview"
                        ? location.pathname === "/admin" || location.pathname === "/admin/"
                        : item.view === "modules"
                          ? location.pathname.startsWith(to) && !isIntelligenceHashActive
                          : location.pathname.startsWith(to);
                    const label = m.shell.nav[item.view] ?? item.label;
                    if (!preview && !canOpenView(context, item.view)) {
                      return (
                        <LockedService key={item.view} nav={item.view} label={label} compact={collapsed}
                          className="px-3 py-1.5 text-[13px] font-medium text-slate-400">
                          <Icon size={16} className="shrink-0" aria-hidden="true" />
                          <span className={cn("min-w-0 flex-1 truncate", labelClass)}>{label}</span>
                        </LockedService>
                      );
                    }
                    return (
                      <Link
                        key={item.view}
                        to={preview ? "/guest" : to}
                        search={preview ? { feature: item.view === "overview" ? undefined : item.view } : undefined}
                        preload={preview ? false : undefined}
                        onClick={() => setIsMobileOpen(false)}
                        title={label}
                        aria-label={label}
                        data-nav={item.view}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                          "flex items-center gap-3 rounded-lg px-3 py-1.5 text-[13px] font-medium transition-colors",
                          collapsed && "lg:justify-center lg:px-0",
                          active
                            ? "bg-gradient-to-r from-cyan-500/90 to-blue-600 text-white shadow-md shadow-blue-950/40"
                            : "text-slate-300 hover:bg-slate-800/70 hover:text-white",
                        )}
                      >
                        <Icon size={16} className="shrink-0" aria-hidden="true" />
                        <span className={cn("min-w-0 flex-1 truncate", labelClass)}>
                          {label}
                        </span>
                      </Link>
                    );
                  })}
              {section.kind === "nav" &&
                section.group === "D" &&
                showIntelligenceShortcuts && (
                  <>
                    <Link
                      to={preview ? "/guest" : "/admin/modules"}
                      search={preview ? { feature: "reports" } : { module: undefined }}
                      hash={preview ? undefined : "reports"}
                      preload={preview ? false : undefined}
                      onClick={() => setIsMobileOpen(false)}
                      title="Executive DSS (Chương 7)"
                      aria-label="Executive DSS (Chương 7)"
                      aria-current={
                        activeCapability === "reports"
                          ? "page"
                          : undefined
                      }
                      className={cn(
                        "flex items-center gap-3 rounded-lg px-3 py-1.5 text-[13px] font-medium transition-colors",
                        collapsed && "lg:justify-center lg:px-0",
                        activeCapability === "reports"
                          ? "bg-gradient-to-r from-cyan-500/90 to-blue-600 text-white shadow-md shadow-blue-950/40"
                          : "text-slate-300 hover:bg-slate-800/70 hover:text-white",
                      )}
                    >
                      <Gauge size={15} className="shrink-0" aria-hidden="true" />
                      <span className={cn("min-w-0 flex-1 truncate", labelClass)}>
                        Executive DSS
                      </span>
                    </Link>
                    <Link
                      to={preview ? "/guest" : "/admin/modules"}
                      search={preview ? { feature: "drive" } : { module: undefined }}
                      hash={preview ? undefined : "drive"}
                      preload={preview ? false : undefined}
                      onClick={() => setIsMobileOpen(false)}
                      title="P.A.R.A Data Hub"
                      aria-label="P.A.R.A Data Hub"
                      aria-current={
                        activeCapability === "drive"
                          ? "page"
                          : undefined
                      }
                      className={cn(
                        "flex items-center gap-3 rounded-lg px-3 py-1.5 text-[13px] font-medium transition-colors",
                        collapsed && "lg:justify-center lg:px-0",
                        activeCapability === "drive"
                          ? "bg-gradient-to-r from-cyan-500/90 to-blue-600 text-white shadow-md shadow-blue-950/40"
                          : "text-slate-300 hover:bg-slate-800/70 hover:text-white",
                      )}
                    >
                      <FolderOpen size={15} className="shrink-0" aria-hidden="true" />
                      <span className={cn("min-w-0 flex-1 truncate", labelClass)}>
                        P.A.R.A Data Hub
                      </span>
                    </Link>
                  </>
                )}
            </div>
          ))}
          <div className="mt-3 border-t border-slate-800 pt-3 dark:border-[#1a2638]">
            <Link
              to={preview ? "/guest" : "/workspace"}
              search={preview ? { feature: "member" } : { product: undefined, page: undefined, section: undefined, module: undefined, record: undefined, resource: undefined, widget: undefined }}
              preload={preview ? false : undefined}
              onClick={() => setIsMobileOpen(false)}
              className={secondaryClass}
              aria-label={m.shell.workspaceLink}
              title={m.shell.workspaceLink}
            >
              <Briefcase size={15} className="shrink-0" aria-hidden="true" />{" "}
              <span className={labelClass}>{m.shell.workspaceLink}</span>
            </Link>
            <Link
              to="/"
              preload={preview ? false : undefined}
              className={secondaryClass}
              aria-label={m.shell.publicCatalog}
              title={m.shell.publicCatalog}
            >
              <Globe size={15} className="shrink-0" aria-hidden="true" />{" "}
              <span className={labelClass}>{m.shell.publicCatalog}</span>
            </Link>
            <Link
              to="/docs"
              preload={preview ? false : undefined}
              className={secondaryClass}
              aria-label={m.shell.apiRef}
              title={m.shell.apiRef}
            >
              <BookOpen size={15} className="shrink-0" aria-hidden="true" />{" "}
              <span className={labelClass}>{m.shell.apiRef}</span>
            </Link>
          </div>
        </nav>

        {!preview && (
          <div className="border-t border-slate-800 p-3 dark:border-[#1a2638]">
            <div
              className={cn(
                "flex items-center gap-2.5 rounded-xl bg-slate-800/60 p-3 dark:bg-[#121d30]",
                collapsed && "lg:flex-col lg:gap-2 lg:p-1",
              )}
            >
              <div
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-tr from-cyan-500 to-blue-600 text-xs font-bold text-white"
                title={context?.user?.email}
              >
                {initialsOf(context?.user?.email)}
              </div>
              <div className={cn("min-w-0 flex-1", collapsed && "lg:hidden")}>
                <p className="truncate text-xs font-semibold text-white">
                  {context?.user?.email ||
                    (session ? m.shell.signedIn : m.shell.session)}
                </p>
                <p className="truncate text-[11px] font-medium text-slate-400">
                  {roleText}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void logoutNow()}
                aria-label={m.shell.signOut}
                title={m.shell.signOut}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-700 hover:text-white"
              >
                <LogOut size={16} aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
      </div>

      {isMobileOpen ? (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-[50] bg-slate-950/50 lg:hidden"
          onClick={() => setIsMobileOpen(false)}
        />
      ) : null}
    </>
  );
}
