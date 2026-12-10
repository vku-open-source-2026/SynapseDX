// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useSearch } from '@tanstack/react-router';
import { ArrowLeft, ArrowRight, ArrowUpRight, LayoutTemplate, Search, X } from 'lucide-react';
import { MODULE_CATALOG, CapabilityModule } from '../../components/workspaces/CapabilityModule';
import { WorkspaceIcon } from '../../components/workspaces/WorkspaceIcon';
import { Button, Card } from '../../components/ui';
import { LockedService } from '../../components/LockedService';
import { canOpenView, type ConsoleView } from '../../lib/rbac';
import { setWorkspaceAppHeaderOverride } from '../../lib/httpClient';
import { useAuthStore } from '../../stores/authStore';

export const MODULE_TABS = MODULE_CATALOG;
export type ModuleTabId = (typeof MODULE_CATALOG)[number]['id'];

type LaneKey = 'H' | 'P' | 'D' | 'I';
type TargetApp = 'org' | 'city' | 'sos';

const LANE_ORDER: LaneKey[] = ['H', 'P', 'D', 'I'];

const LANE_META: Record<LaneKey, { title: string; stage: string; summary: string }> = {
  H: {
    title: 'Human · Con người số',
    stage: 'Stage 1 · Human (Con người số)',
    summary: 'Danh bạ nhân sự, hộp thư thông báo, Wiki PARA và quản lý công việc.',
  },
  P: {
    title: 'Process · Quy trình số & HITL',
    stage: 'Stage 2 · Process (Quy trình số & HITL)',
    summary: 'Biểu mẫu động, phê duyệt HITL 4 mắt, quy trình nghiệp vụ, dự án và KPI.',
  },
  D: {
    title: 'Data · Dữ liệu số & Lakehouse',
    stage: 'Stage 3 · Data (Dữ liệu số & Lakehouse)',
    summary: 'Dataset NGSI-LD, WebGIS, chất lượng dữ liệu, báo cáo OLAP và kiểm toán.',
  },
  I: {
    title: 'Intelligence · Trí tuệ số & AI',
    stage: 'Stage 4 · Intelligence (Trí tuệ số & AI)',
    summary: 'OCR bóc tách & định tuyến nghiệp vụ, trợ lý RAG có trích dẫn, Agent quản trị và Studio LCDP.',
  },
};

interface CoreLaneLink {
  lane: LaneKey;
  view: ConsoleView;
  href: string;
  title: string;
  description: string;
}

const CORE_LANE_LINKS: CoreLaneLink[] = [
  {
    lane: 'H',
    view: 'team',
    href: '/admin/team',
    title: 'Team & role directory',
    description: 'Manage IAM members, accounts, role assignments, and RBAC policies.',
  },
  {
    lane: 'D',
    view: 'datasets',
    href: '/admin/datasets',
    title: 'Datasets & NGSI-LD DaaS',
    description: 'Register dataset contracts, schema versions, licenses, and public projections.',
  },
  {
    lane: 'D',
    view: 'records',
    href: '/admin/records',
    title: 'Records & WebGIS spatial',
    description: 'Browse, import, and query structured records and PostGIS geometries.',
  },
  {
    lane: 'D',
    view: 'warehouse',
    href: '/admin/warehouse',
    title: 'Warehouse & OLAP analytics',
    description: 'Run analytical warehouse reports and IOC operational aggregations.',
  },
  {
    lane: 'D',
    view: 'moderation',
    href: '/admin/moderation',
    title: 'Publication moderation',
    description: 'Peer-review public datasets before live publication.',
  },
  {
    lane: 'D',
    view: 'events',
    href: '/admin/events',
    title: 'Events & outbox stream',
    description: 'Inspect real-time capability events and replay outbox backlogs.',
  },
  {
    lane: 'D',
    view: 'audit',
    href: '/admin/audit',
    title: 'Immutable cold audit & usage',
    description: 'Verify tenant-scoped mutation trails and API consumption metrics.',
  },
  {
    lane: 'P',
    view: 'approvals',
    href: '/admin/approvals',
    title: 'HITL approvals gate',
    description: 'Enforce separation-of-duties human sign-off on high-impact decisions.',
  },
  {
    lane: 'P',
    view: 'workflows',
    href: '/admin/workflows',
    title: 'Workflows & BPMN artifacts',
    description: 'Version, scrub, reconcile, and execute protected Tier-1 workflow DAGs.',
  },
  {
    lane: 'I',
    view: 'workspaces',
    href: '/admin/workspaces',
    title: 'MCP AI Studio & LCDP',
    description: 'Describe business flows via MCP so AI drafts declarative low-code pages.',
  },
];

export function ModulesPage() {
  const context = useAuthStore((state) => state.context);
  const routeSearch = useSearch({ from: '/admin/modules' });
  const location = useLocation();
  const navigate = useNavigate();
  const hashId = location.hash.replace(/^#/, '');
  const active = hashId || routeSearch.module || '';
  const [search, setSearch] = useState('');
  const [laneFilter, setLaneFilter] = useState<LaneKey | null>(null);
  const targetApp: TargetApp = routeSearch.product ?? 'org';

  // Apply X-Workspace-App synchronously before child QueryClient fires its initial queries.
  useMemo(() => {
    setWorkspaceAppHeaderOverride(targetApp === 'org' ? null : targetApp);
  }, [targetApp]);

  useEffect(() => {
    return () => setWorkspaceAppHeaderOverride(null);
  }, []);
  const entry = MODULE_CATALOG.find((item) => item.id === active);
  const datasetId = entry?.id === 'quality' ? routeSearch.dataset : undefined;
  const needle = search.trim().toLowerCase();
  const builderProduct = targetApp === 'org' ? 'dx' : targetApp;
  const visibleLanes = laneFilter ? [laneFilter] : LANE_ORDER;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-indigo-500">
            Your organization · Capability catalog
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-dx-fg">
            Không gian năng lực H-P-D-I
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-dx-muted">
            Chuỗi tiến hóa chuyển đổi số 4 không gian Human → Process → Data → Intelligence (DX-Lab Open-Core), phục vụ DX-Portal và các ứng dụng Tầng 3 đã đăng ký.
          </p>
        </div>
        <Link
          to="/workspace"
          search={{ product: targetApp === 'org' ? undefined : targetApp, page: targetApp === 'org' ? undefined : `${targetApp}-common-workspace` } as never}
          className="flex items-center gap-2 text-sm font-semibold text-indigo-600 dark:text-indigo-400"
        >
          {targetApp === 'org' ? 'Cổng DX-Portal (Tổ chức)' : 'Common workspace'} <ArrowUpRight size={16} aria-hidden="true" />
        </Link>
      </div>

      <section
        aria-label="H-P-D-I operational flow"
        className="grid gap-3 rounded-2xl border border-dx-line bg-dx-surface p-4 md:grid-cols-4"
      >
        {LANE_ORDER.map((lane, index) => {
          const isSelected = laneFilter === lane;
          return (
            <button
              key={lane}
              type="button"
              onClick={() => {
                if (entry) void navigate({ to: '/admin/modules', search: { module: undefined, product: routeSearch.product }, hash: '' });
                setLaneFilter((prev) => (prev === lane ? null : lane));
              }}
              className={`relative flex flex-col gap-1 rounded-xl border p-3 text-left transition ${
                isSelected
                  ? 'border-indigo-500 bg-indigo-50/70 ring-1 ring-indigo-500/40 dark:bg-indigo-950/40'
                  : 'border-dx-line/80 bg-dx-subtle/50 hover:border-indigo-300'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-indigo-100 text-xs font-bold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                  {lane}
                </span>
                {index < 3 ? (
                  <ArrowRight size={14} className="hidden text-dx-muted md:block" aria-hidden="true" />
                ) : null}
              </div>
              <p className="mt-1 text-xs font-semibold text-dx-fg">{LANE_META[lane].stage}</p>
              <p className="text-[11px] leading-4 text-dx-muted">{LANE_META[lane].summary}</p>
            </button>
          );
        })}
      </section>

      <div className="flex flex-wrap items-center gap-3 text-sm text-dx-muted">
        <label className="flex items-center gap-3">
          Build for app
          <select
            aria-label="Target app"
            className="rounded-lg border border-dx-line bg-dx-surface px-3 py-2 text-dx-fg"
            value={targetApp}
            onChange={(event) => {
              const next = event.target.value as TargetApp;
              void navigate({ to: '/admin/modules', search: { module: undefined, product: next === 'org' ? undefined : next }, hash: active });
            }}
          >
            <option value="org">Toàn tổ chức (DX-OS Open-Core)</option>
            <option value="city">SynapseCity (Tầng 3 · Đô thị)</option>
            <option value="sos">SynapseCity SOS (Tầng 3 · Khẩn cấp)</option>
          </select>
        </label>
        <span className="text-xs">
          {targetApp === 'org'
            ? 'Đang xem dữ liệu cấp tổ chức (bao gồm cả các luồng liên ứng dụng).'
            : 'Dữ liệu Common workspace, Task, Dự án và OCR được cô lập theo ứng dụng đã chọn.'}
        </span>
      </div>
      {entry ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button
              variant="ghost"
              onClick={() => {
                void navigate({ to: '/admin/modules', search: { module: undefined, product: routeSearch.product }, hash: '' });
              }}
            >
              <ArrowLeft size={15} aria-hidden="true" /> Catalog
            </Button>
            <Link
              to="/admin/workspaces"
              search={{ product: builderProduct } as never}
              hash={`template=${entry.id}`}
              className="flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
            >
              <LayoutTemplate size={15} aria-hidden="true" /> Use in page builder
            </Link>
          </div>
          <nav
            aria-label="H-P-D-I capabilities"
            className="flex gap-1 overflow-x-auto rounded-xl border border-dx-line bg-dx-surface p-2"
          >
            {MODULE_CATALOG.map((item) => (
              <Link
                key={item.id}
                to="/admin/modules"
                search={{ module: undefined, product: routeSearch.product }}
                hash={item.id}
                data-action="module-tab"
                data-id={item.id}
                aria-current={entry.id === item.id ? 'page' : undefined}
                className={
                  entry.id === item.id
                    ? 'inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300'
                    : 'inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-xs text-dx-muted hover:bg-dx-subtle'
                }
              >
                <WorkspaceIcon name={item.icon} size={13} />
                {item.label}
              </Link>
            ))}
          </nav>
          <Card className="p-5">
            <CapabilityModule
              key={JSON.stringify([targetApp, entry.id, datasetId])}
              module={entry.id}
              product={builderProduct}
              datasetId={datasetId}
            />
          </Card>
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex max-w-lg flex-1 items-center gap-3 rounded-xl border border-dx-line bg-dx-surface px-4 py-3 text-dx-muted">
              <Search size={17} />
              <input
                aria-label="Find capability"
                className="w-full bg-transparent text-sm outline-none"
                placeholder="Find a capability…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            {laneFilter ? (
              <Button variant="ghost" onClick={() => setLaneFilter(null)}>
                <X size={14} /> Bỏ lọc không gian {laneFilter}
              </Button>
            ) : null}
          </div>
          {visibleLanes.map((lane) => {
            const moduleCards = MODULE_CATALOG.filter(
              (item) =>
                item.lane === lane &&
                `${item.label} ${item.description}`.toLowerCase().includes(needle),
            );
            const coreCards = CORE_LANE_LINKS.filter(
              (item) =>
                item.lane === lane &&
                `${item.title} ${item.description}`.toLowerCase().includes(needle),
            );
            return (
              <section key={lane} className="space-y-3">
                <div className="flex items-center gap-3">
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-100 text-xs font-bold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                    {lane}
                  </span>
                  <div>
                    <h2 className="text-sm font-semibold">{LANE_META[lane].title}</h2>
                    <p className="text-xs text-dx-muted">{LANE_META[lane].summary}</p>
                  </div>
                </div>
                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {moduleCards.map((item) => (
                    <Card
                      key={item.id}
                      className="group p-5 transition hover:border-indigo-300 hover:shadow-md"
                    >
                      <div className="flex items-center justify-between">
                        <h3 className="flex items-center gap-2 font-semibold text-dx-fg">
                          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600 dark:bg-indigo-950/70 dark:text-indigo-300">
                            <WorkspaceIcon name={item.icon} size={15} />
                          </span>
                          {item.label}
                        </h3>
                        <ArrowUpRight
                          size={16}
                          className="text-dx-muted group-hover:text-indigo-500"
                        />
                      </div>
                      <p className="mt-2 min-h-10 text-sm text-dx-muted">{item.description}</p>
                      <div className="mt-4 flex items-center justify-between border-t border-dx-line pt-3">
                        <Link
                          to="/admin/modules"
                          search={{ module: undefined, product: routeSearch.product }}
                          hash={item.id}
                          data-action="module-tab"
                          data-id={item.id}
                          className="text-xs font-semibold text-indigo-600 dark:text-indigo-400"
                        >
                          Open capability
                        </Link>
                        {canOpenView(context, 'workspaces') ? (
                          <Link
                            to="/admin/workspaces"
                            search={{ product: builderProduct } as never}
                            hash={`template=${item.id}`}
                            className="text-xs text-dx-muted hover:text-indigo-500"
                          >
                            Use in builder →
                          </Link>
                        ) : (
                          <LockedService className="text-xs text-dx-muted">Use in builder</LockedService>
                        )}
                      </div>
                    </Card>
                  ))}
                  {coreCards.map((link) => (
                    <Card
                      key={link.href}
                      className="group border-dashed p-5 transition hover:border-sky-300 hover:shadow-md"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="font-semibold text-dx-fg">{link.title}</h3>
                        <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-sky-700 dark:bg-sky-950/70 dark:text-sky-300">
                          Control plane
                        </span>
                      </div>
                      <p className="mt-2 min-h-10 text-sm text-dx-muted">{link.description}</p>
                      <div className="mt-4 flex items-center justify-between border-t border-dx-line pt-3">
                        {canOpenView(context, link.view) ? (
                          <Link
                            to={link.href}
                            data-action="core-lane-link"
                            data-lane={link.lane}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:text-sky-600 dark:text-sky-300"
                          >
                            Open console lane <ArrowRight size={13} />
                          </Link>
                        ) : (
                          <LockedService className="text-xs text-dx-muted">Open console lane</LockedService>
                        )}
                      </div>
                    </Card>
                  ))}
                </div>
              </section>
            );
          })}
        </>
      )}
    </div>
  );
}
