// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useEffect, useRef } from "react";
import { Navigate, Outlet, useLocation } from "@tanstack/react-router";
import { useAuthStore } from "../stores/authStore";
import { AdminShell } from "./AdminShell";
import { Skeleton, Button, Card } from "./ui";
import { LockKeyhole } from "lucide-react";
import { canOpenView, viewForAdminPath } from "../lib/rbac";
import { hasManagementAccess } from "../lib/landing";
import { useI18n } from "../lib/i18n-context";

/** Protected console shell: session gate + admin layout + outbox health. */
export function AdminLayout() {
  const location = useLocation();
  const { m } = useI18n();
  const { session, context, status, fetchContext } = useAuthStore();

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
    <AdminShell context={ready ? context : null} studio={ready && isStudio}>
      {ready ? (
        locked ? (
          <Card className="p-6">
            <h1 className="flex items-center gap-2 text-lg font-semibold">
              <LockKeyhole size={17} aria-hidden="true" />{m.guest.serviceLocked}
            </h1>
            <p className="mt-2 text-sm text-dx-muted">{m.guest.accessDenied}</p>
          </Card>
        ) : <Outlet />
      ) : (
        <div className="space-y-4">
          <Skeleton className="h-36 w-full" />
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, index) => (
              <Skeleton key={index} className="h-24 w-full" />
            ))}
          </div>
          <Skeleton className="h-64 w-full" />
        </div>
      )}
    </AdminShell>
  );
}
