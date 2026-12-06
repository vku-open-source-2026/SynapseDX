// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/**
 * /admin/workspaces — organization plugin builder. Admin-only at the API
 * boundary; this page never treats a hidden button as authorization.
 */
import { useEffect, useMemo, useState } from "react";
import { Link, useBlocker, useNavigate, useSearch } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bot,
  ExternalLink,
  Layers,
  LayoutTemplate,
  Plus,
  RefreshCw,
  ShieldAlert,
} from "lucide-react";
import { Button, Card, ConfirmDialog, Field, Pill, Skeleton, inputClassName } from "../../components/ui";
import { Modal, ModalError } from "../../components/Modal";
import { api } from "../../lib/api";
import { useToastStore } from "../../stores/toastStore";
import { BuilderPanel } from "./workspaces/BuilderPanel";
import { McpConnectCard } from "./workspaces/McpConnectCard";
import { InstallPanel } from "./workspaces/InstallPanel";
import { MembersPanel } from "./workspaces/MembersPanel";
import { TokensPanel } from "./workspaces/TokensPanel";
import { catalogProducts, type WorkspaceProduct } from "../../lib/workspaces";
import { fetchCatalog, fetchPlugins } from "../../lib/workspacesApi";
import { formatApiError } from "../../lib/httpClient";

type Tab = "builder" | "install" | "members" | "tokens";

const TABS: Array<{ id: Tab; label: string }> = [
  { id: "builder", label: "Builder" },
  { id: "install", label: "Organization install" },
  { id: "members", label: "Members & roles" },
  { id: "tokens", label: "Runtime tokens" },
];

function errorText(error: unknown): string {
  return formatApiError(error, "The capability service refused the request.");
}

export function WorkspacesPage() {
  const [dirty, setDirty] = useState(false);
  const [mcpOpen, setMcpOpen] = useState(false);
  const [pendingLeave, setPendingLeave] = useState<{ onConfirm: () => void } | null>(null);
  const [appSlug, setAppSlug] = useState("");
  const [appName, setAppName] = useState("");
  const [appBaseUrl, setAppBaseUrl] = useState("");
  const [appDesc, setAppDesc] = useState("");
  const [appTaskDataset, setAppTaskDataset] = useState("");
  const [appRegisterBusy, setAppRegisterBusy] = useState(false);
  const queryClient = useQueryClient();
  const push = useToastStore((s) => s.push);
  const search = useSearch({ from: "/admin/workspaces" });
  const navigate = useNavigate();
  const product: WorkspaceProduct = search.product ?? "city";
  // Studio tab lives in ?tab= so sections are shareable and survive reload.
  // Validation happens in the route; an absent tab is the builder default.
  const tab: Tab = search.tab ?? "builder";
  const applyTab = (value: Tab) => {
    setDirty(false);
    void navigate({
      to: "/admin/workspaces",
      search: {
        product,
        plugin: search.plugin,
        tab: value === "builder" ? undefined : value,
      },
      replace: true,
    });
  };
  const setTab = (value: Tab) => {
    if (value === tab) return;
    if (dirty) {
      setPendingLeave({ onConfirm: () => applyTab(value) });
      return;
    }
    applyTab(value);
  };
  const setProduct = (value: WorkspaceProduct) =>
    void navigate({
      to: "/admin/workspaces",
      search: { product: value, plugin: undefined, tab: search.tab },
    });

  // Guard against silent draft loss: switching Studio tabs or the workspace
  // product already confirms, but an in-app route change (sidebar link) used to
  // unmount the builder and discard an unsaved draft. Search-only changes
  // (page/plugin selection) are the builder's own navigation and stay unblocked.
  const blocker = useBlocker({
    withResolver: true,
    shouldBlockFn: ({ current, next }) => {
      if (!dirty) return false;
      if (current.pathname !== next.pathname) return true;
      const currentSearch = current.search as Record<string, unknown>;
      const nextSearch = next.search as Record<string, unknown>;
      return currentSearch.product !== nextSearch.product ||
        (Boolean(currentSearch.plugin) && !nextSearch.plugin);
    },
  });

  const catalogQuery = useQuery({
    queryKey: ["workspace-catalog"],
    queryFn: fetchCatalog,
    retry: false,
    staleTime: 60_000,
  });
  const pluginsQuery = useQuery({
    queryKey: ["workspace-plugins", product],
    queryFn: () => fetchPlugins(product),
    retry: false,
  });
  const workspaceAppsQuery = useQuery({
    queryKey: ["workspace-apps"],
    queryFn: () =>
      api.get<{
        items?: Array<{ id: string; slug: string; name: string; baseUrl?: string; description?: string; status?: string }>;
      }>("/v1/capabilities/workspace-apps"),
    retry: false,
  });

  const registerTier3App = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!appSlug.trim() || !appName.trim() || appRegisterBusy) return;
    setAppRegisterBusy(true);
    try {
      await api.post("/v1/capabilities/workspace-apps", {
        slug: appSlug.trim().toLowerCase(),
        name: appName.trim(),
        ...(appBaseUrl.trim() ? { baseUrl: appBaseUrl.trim() } : {}),
        ...(appDesc.trim() ? { description: appDesc.trim() } : {}),
        ...(appTaskDataset.trim() ? { taskSource: { datasetId: appTaskDataset.trim() } } : {}),
      });
      setAppSlug("");
      setAppName("");
      setAppBaseUrl("");
      setAppDesc("");
      setAppTaskDataset("");
      void queryClient.invalidateQueries({ queryKey: ["workspace-apps"] });
      push("Đã đăng ký ứng dụng Tầng 3 mới.");
    } catch (err) {
      push(errorText(err), "bad");
    } finally {
      setAppRegisterBusy(false);
    }
  };

  const catalog = catalogQuery.data ?? null;
  const products = useMemo(
    () => catalogProducts(catalog).map((item) => item.product),
    [catalog],
  );

  useEffect(() => {
    if (catalog && !products.includes(product) && products[0])
      setProduct(products[0]);
  }, [products, product]);

  const refresh = () => {
    void catalogQuery.refetch();
    void pluginsQuery.refetch();
  };

  const needsCatalog = tab === "builder" || tab === "install";

  return (
    <div className="space-y-4">
      <div className="sticky top-0 z-20 rounded-2xl border border-dx-line bg-dx-surface shadow-sm">
        <div className="flex flex-wrap items-center gap-2 px-3 py-2.5">
          <LayoutTemplate size={18} className="shrink-0 text-indigo-500" />
          <h1 className="mr-1 text-sm font-semibold text-dx-fg">
            Workspace Studio
          </h1>
          <div
            className="flex flex-wrap items-center gap-1"
            role="tablist"
            aria-label="Studio sections"
          >
            {TABS.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                onClick={() => setTab(item.id)}
                className={
                  tab === item.id
                    ? "shrink-0 whitespace-nowrap rounded-lg bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300"
                    : "shrink-0 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs text-dx-muted hover:bg-dx-subtle"
                }
              >
                {item.label}
              </button>
            ))}
          </div>
          <label className="ml-auto flex items-center gap-1.5 text-xs text-dx-muted">
            Workspace
            <select
              className="rounded-lg border border-dx-line bg-dx-subtle px-2.5 py-1.5 text-xs font-medium text-dx-fg"
              value={product}
              onChange={(event) => {
                const nextProduct = event.target.value as WorkspaceProduct;
                if (dirty) {
                  setPendingLeave({
                    onConfirm: () => {
                      setDirty(false);
                      setProduct(nextProduct);
                    },
                  });
                  return;
                }
                setDirty(false);
                setProduct(nextProduct);
              }}
            >
              {products.map((item) => (
                <option key={item} value={item}>
                  {item === "dx"
                    ? "Capability templates"
                    : item === "city"
                      ? "SynapseCity"
                      : "SynapseCity SOS"}
                </option>
              ))}
            </select>
          </label>
          <details className="relative xl:hidden">
            <summary className="cursor-pointer list-none rounded-full border border-dx-line bg-dx-surface px-2.5 py-1 text-[11px] font-semibold text-dx-fg hover:bg-dx-subtle [&::-webkit-details-marker]:hidden">
              More
            </summary>
            <div className="absolute right-0 z-30 mt-1 w-48 rounded-xl border border-dx-line bg-dx-surface p-1 shadow-lg">
              <Link
                to="/admin/workflows"
                onClick={(event) => {
                  const details = event.currentTarget.closest("details");
                  if (details) details.open = false;
                }}
                className="block rounded-lg px-2.5 py-1.5 text-left text-xs font-semibold text-dx-fg hover:bg-dx-subtle"
              >
                {catalog
                  ? catalog.workflowExecution?.ready &&
                    catalog.workflowOrgReadiness?.ready
                    ? 'Workflows Ready'
                    : 'Workflow Gate Closed'
                  : 'Workflows'}
              </Link>
              <Link
                to="/admin/modules"
                search={{} as never}
                onClick={(event) => {
                  const details = event.currentTarget.closest("details");
                  if (details) details.open = false;
                }}
                className="block rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-dx-muted hover:bg-dx-subtle"
              >
                H-P-D-I catalog
              </Link>
            </div>
          </details>
          <Link
            to="/admin/workflows"
            className={
              catalog?.workflowExecution?.ready &&
              catalog?.workflowOrgReadiness?.ready
                ? "hidden xl:inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300"
                : "hidden xl:inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-700 hover:bg-amber-100 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-300"
            }
            title="Inspect workflow execution readiness and protected workflow artifacts"
          >
            {catalog
              ? catalog.workflowExecution?.ready &&
                catalog.workflowOrgReadiness?.ready
                ? "Workflows SHA-256 pinned"
                : "Workflow Gate Closed"
              : "Workflows"}
          </Link>
          <Button
            variant="ghost"
            onClick={() => setMcpOpen(true)}
            title="AI builder via MCP — vibe code a workspace"
          >
            <Bot size={13} aria-hidden="true" /> AI MCP
          </Button>
          <Button
            variant="ghost"
            aria-label="Refresh Studio"
            onClick={refresh}
            disabled={catalogQuery.isFetching || pluginsQuery.isFetching}
          >
            <RefreshCw size={13} aria-hidden="true" />
          </Button>
          <Link
            to="/admin/modules"
            search={{} as never}
            className="hidden 2xl:block whitespace-nowrap text-xs font-medium text-dx-muted hover:text-indigo-500"
          >
            H-P-D-I catalog
          </Link>
          <Link
            to={product === "dx" ? "/admin/modules" : "/workspace"}
            search={(product === "dx" ? {} : { product }) as never}
            className="flex shrink-0 whitespace-nowrap items-center gap-2 rounded-lg border border-dx-line px-3 py-1.5 text-xs font-semibold hover:bg-dx-subtle"
          >
            <ExternalLink size={13} aria-hidden="true" /> Open workspace
          </Link>
        </div>
        {tab === "builder" && (
          <div
            id="workspace-studio-controls"
            aria-label="Studio plugin controls"
          />
        )}
      </div>

      {catalog && tab !== "builder" ? (
        <details className="rounded-xl border border-dx-line bg-dx-surface">
          <summary className="cursor-pointer px-4 py-3 text-xs text-dx-muted">
            Workflow connection details
          </summary>
          <Card className="p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-dx-fg">
                  Workflow execution readiness
                </p>
                <div className="mt-2 space-y-1.5 text-xs leading-5 text-dx-muted">
                  <p>
                    <Pill
                      tone={catalog.workflowExecution?.ready ? "ok" : "warn"}
                    >
                      SDK:{" "}
                      {catalog.workflowExecution?.ready
                        ? "ready"
                        : "gate closed"}
                    </Pill>{" "}
                    {catalog.workflowExecution?.requirement}
                  </p>
                  <p>
                    <Pill
                      tone={catalog.workflowOrgReadiness?.ready ? "ok" : "warn"}
                    >
                      org identity:{" "}
                      {catalog.workflowOrgReadiness?.ready
                        ? "verified"
                        : catalog.workflowOrgReadiness?.reason ||
                          "not reported"}
                    </Pill>{" "}
                    {catalog.workflowOrgReadiness?.requirement}
                  </p>
                  {!catalog.workflowExecution?.ready ||
                  !catalog.workflowOrgReadiness?.ready ? (
                    <p className="text-amber-700 dark:text-amber-300">
                      Forms can be designed and saved, but members cannot submit
                      until the deployment operator closes these gates. This
                      console cannot set secrets or grant roles.
                    </p>
                  ) : null}
                </div>
              </div>
              <Link
                to="/admin/workflows"
                className="inline-flex items-center gap-2 rounded-xl border border-dx-line bg-dx-surface px-3 py-2 text-xs font-semibold text-dx-fg shadow-sm hover:bg-dx-subtle"
              >
                Open workflow artifacts
              </Link>
            </div>
          </Card>
        </details>
      ) : null}

      {needsCatalog && catalogQuery.isError ? (
        <Card className="p-5">
          <div className="flex items-start gap-3">
            <ShieldAlert
              size={20}
              className="mt-0.5 shrink-0 text-amber-600"
              aria-hidden="true"
            />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-dx-fg">
                Workspace administration is protected
              </p>
              <p className="mt-1 text-sm text-dx-fg">
                {errorText(catalogQuery.error)}
              </p>
              <p className="mt-1 text-xs text-dx-muted">
                Plugin, member, token and install management require a
                Tier-1-verified organization administrator. The capability
                service bootstraps that administrator's org membership on the
                first admin request; this console cannot grant itself access.
              </p>
              <Button
                className="mt-3"
                variant="ghost"
                onClick={() => void catalogQuery.refetch()}
              >
                Retry catalog
              </Button>
            </div>
          </div>
        </Card>
      ) : null}

      <Modal
        open={mcpOpen}
        onClose={() => setMcpOpen(false)}
        title="AI builder via MCP"
        wide
      >
        <McpConnectCard defaultOpen embeddedInModal />
      </Modal>

      <ConfirmDialog
        open={Boolean(pendingLeave) || blocker.status === "blocked"}
        title="Discard unsaved changes to this draft?"
        message="You have unsaved draft changes that will be lost if you switch or leave now."
        label="Discard changes"
        danger
        onCancel={() => {
          setPendingLeave(null);
          if (blocker.status === "blocked") blocker.reset();
        }}
        onConfirm={() => {
          const action = pendingLeave;
          setPendingLeave(null);
          if (action) {
            action.onConfirm();
          }
          if (blocker.status === "blocked") {
            setDirty(false);
            blocker.proceed();
          }
        }}
      />

      {tab === "builder" ? (
        <>
          {pluginsQuery.isError ? (
          <Card className="p-5">
            <ModalError message={errorText(pluginsQuery.error)} />
            <Button
              className="mt-3"
              variant="primary"
              onClick={() => void pluginsQuery.refetch()}
            >
              Retry plugins
            </Button>
          </Card>
        ) : catalogQuery.isLoading || pluginsQuery.isLoading ? (
          <Skeleton className="h-[420px] w-full" />
        ) : (
          <BuilderPanel
            key={product}
            requestedPluginId={search.plugin}
            onSelected={(id) =>
              void navigate({
                to: "/admin/workspaces",
                search: { product, plugin: id || undefined, tab: search.tab },
                replace: true,
              })
            }
            product={product}
            catalog={catalog}
            plugins={pluginsQuery.data ?? []}
            loading={pluginsQuery.isFetching}
            onDirtyChange={setDirty}
            onChanged={() => {
              void pluginsQuery.refetch();
            }}
          />
          )}
        </>
      ) : null}

      {tab === "install" ? (
        pluginsQuery.isError ? (
          <Card className="p-5">
            <ModalError message={errorText(pluginsQuery.error)} />
            <Button
              className="mt-3"
              variant="primary"
              onClick={() => void pluginsQuery.refetch()}
            >
              Retry plugins
            </Button>
          </Card>
        ) : (
          <InstallPanel
            key={product}
            product={product}
            catalog={catalog}
            plugins={pluginsQuery.data ?? []}
            loading={pluginsQuery.isLoading}
            onChanged={() => {
              void pluginsQuery.refetch();
            }}
          />
        )
      ) : null}

      {tab === "members" ? (
        <MembersPanel catalog={catalog} onChanged={refresh} />
      ) : null}
      {tab === "tokens" ? (
        <TokensPanel product={product} catalog={catalog} onChanged={refresh} />
      ) : null}

      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-indigo-500">
              <Layers size={13} /> TIER-3 APP REGISTRY
            </p>
            <h2 className="mt-0.5 text-base font-semibold text-dx-fg">Đăng ký ứng dụng Tầng 3</h2>
            <p className="text-xs text-dx-muted">
              Mọi ứng dụng chuyên biệt (domain-specific) nằm ở Tầng 3 và tiêu thụ nền tảng Open-Core Tầng 2 qua đây.
            </p>
          </div>
          <Pill tone="ok">{(workspaceAppsQuery.data?.items ?? []).length} ứng dụng mở rộng</Pill>
        </div>
        <form onSubmit={registerTier3App} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Field label="Slug *" required>
            <input className={inputClassName} value={appSlug} onChange={(e) => setAppSlug(e.target.value)} placeholder="vd: vku-twin" required />
          </Field>
          <Field label="Tên ứng dụng *" required>
            <input className={inputClassName} value={appName} onChange={(e) => setAppName(e.target.value)} placeholder="VKU Digital Twin" required />
          </Field>
          <Field label="Base URL (tùy chọn)">
            <input className={inputClassName} value={appBaseUrl} onChange={(e) => setAppBaseUrl(e.target.value)} placeholder="https://twin.vku.edu.vn" />
          </Field>
          <Field label="Dataset nguồn công việc (tùy chọn)">
            <input className={inputClassName} value={appTaskDataset} onChange={(e) => setAppTaskDataset(e.target.value)} placeholder="maintenance-requests" />
          </Field>
          <div className="flex min-w-0 items-end gap-2 sm:col-span-full">
            <div className="min-w-0 flex-1">
              <Field label="Mô tả ngắn">
                <input className={inputClassName} value={appDesc} onChange={(e) => setAppDesc(e.target.value)} placeholder="Quản lý tài sản 3D" />
              </Field>
            </div>
            <Button type="submit" variant="primary" disabled={appRegisterBusy || !appSlug.trim() || !appName.trim()}>
              <Plus size={14} /> Đăng ký
            </Button>
          </div>
        </form>
        {(workspaceAppsQuery.data?.items ?? []).length > 0 ? (
          <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {(workspaceAppsQuery.data?.items ?? []).map((appItem) => (
              <div key={appItem.id} className="flex min-w-0 items-start justify-between gap-2 rounded-xl border border-dx-line bg-dx-subtle/40 px-3 py-2 text-xs">
                <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                  <p className="font-semibold text-dx-fg">{appItem.name}</p>
                  <p className="text-xs text-dx-muted">{appItem.slug}{appItem.description ? ` · ${appItem.description}` : ""}</p>
                </div>
                <Pill tone="ok">{appItem.status || "active"}</Pill>
              </div>
            ))}
          </div>
        ) : null}
      </Card>
    </div>
  );
}
