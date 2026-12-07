// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useEffect, useRef, useState } from "react";
import { Navigate, Outlet, useLocation } from "@tanstack/react-router";
import { useAuthStore } from "../stores/authStore";
import { Sidebar } from "./Sidebar";
import { Topbar } from "./Topbar";
import { Footer } from "./Footer";
import { Toaster } from "./Toaster";
import { Skeleton, Button, Card } from "./ui";
import { LockKeyhole } from "lucide-react";
import { canOpenView, viewForAdminPath } from "../lib/rbac";
import { hasManagementAccess } from "../lib/landing";
import { useI18n, useAdminT } from "../lib/i18n-context";

/** Protected console shell: session gate + admin layout + outbox health. */
export function AdminLayout() {
  const location = useLocation();
  const { m } = useI18n();
  const t = useAdminT();
  const { session, context, status, fetchContext } = useAuthStore();
  const [mobileNav, setMobileNav] = useState(false);

  const fetchedForToken = useRef<string | null>(null);
  useEffect(() => {
    if (!session) {
      fetchedForToken.current = null;
      return;
    }
    if (status === "ready" && context) {
      fetchedForToken.current = session.obtainedAt;
      return;
    }
    if (fetchedForToken.current === session.obtainedAt) return;
    fetchedForToken.current = session.obtainedAt;
    void fetchContext();
  }, [session, status, context, fetchContext]);

  if (!session) {
    return <Navigate to="/login" search={{ redirect: location.href }} replace />;
  }

  if (status === "unavailable") {
    return (
      <div className="flex h-full items-center justify-center bg-dx-bg p-6">
        <div className="max-w-md rounded-2xl border border-dx-line bg-dx-surface p-6 text-center shadow-sm">
          <h1 className="text-xl font-semibold tracking-tight text-dx-fg">
            {m.shell.unavailableTitle}
          </h1>
          <p className="mt-2 text-sm leading-6 text-dx-muted">
            {m.shell.unavailableText}
          </p>
          <div className="mt-4 flex justify-center gap-2">
            <Button variant="primary" onClick={() => void fetchContext()}>
              {m.shell.retry}
            </Button>
            <Button
              variant="ghost"
              onClick={() => void useAuthStore.getState().logout()}
            >
              {m.shell.signOut}
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // A verified member without a management role must never see the control
  // plane shell. This is a navigation guard, not authorization: every admin
  // API still rejects the caller server-side.
  if (status === "ready" && context && !hasManagementAccess(context)) {
    return (
      <Navigate
        to="/workspace"
        search={{
          product: undefined,
          page: undefined,
          section: undefined,
          module: undefined,
          record: undefined,
          resource: undefined,
          widget: undefined,
        }}
        replace
      />
    );
  }

  const isStudio = location.pathname === "/admin/workspaces";
  const ready = status === "ready" && Boolean(context);
  const view = viewForAdminPath(location.pathname);
  const locked = view && !canOpenView(context, view);

  return (
    <div className="flex h-full overflow-hidden bg-dx-bg text-dx-fg">
      {!mobileNav && <a
        href="#admin-main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-xl focus:bg-dx-surface focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-dx-fg focus:shadow-lg focus:ring-2 focus:ring-dx-accent"
      >
        {t("Chuyển tới nội dung chính", "Skip to main content")}
      </a>}
      <Sidebar isMobileOpen={mobileNav} setIsMobileOpen={setMobileNav} />
      <div inert={mobileNav || undefined} className="flex min-w-0 flex-1 flex-col">
        <Topbar context={ready ? context : null} />
        <main id="admin-main" tabIndex={-1} className="min-w-0 flex-1 overflow-y-auto focus:outline-none">
          {ready ? (
            <div
              className={
                isStudio
                  ? "w-full px-3 py-4 xl:px-4"
                  : "mx-auto w-full max-w-[1400px] px-5 py-6"
              }
            >
              {locked ? (
                <Card className="p-6">
                  <h1 className="flex items-center gap-2 text-lg font-semibold">
                    <LockKeyhole size={17} aria-hidden="true" />{m.guest.serviceLocked}
                  </h1>
                  <p className="mt-2 text-sm text-dx-muted">{m.guest.accessDenied}</p>
                </Card>
              ) : <Outlet />}
            </div>
          ) : (
            <div className="mx-auto w-full max-w-[1400px] space-y-4 px-5 py-6">
              <Skeleton className="h-36 w-full" />
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
                {Array.from({ length: 4 }).map((_, index) => (
                  <Skeleton key={index} className="h-24 w-full" />
                ))}
              </div>
              <Skeleton className="h-64 w-full" />
            </div>
          )}
        </main>
        <Footer />
      </div>
      <Toaster />
    </div>
  );
}
