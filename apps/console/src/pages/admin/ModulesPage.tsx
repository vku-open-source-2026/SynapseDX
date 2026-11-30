// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useEffect, useState } from 'react';
import { Link, useSearch } from '@tanstack/react-router';
import { ArrowLeft, ArrowRight, ArrowUpRight, LayoutTemplate, Search } from 'lucide-react';
import { MODULE_CATALOG, CapabilityModule } from '../../components/workspaces/CapabilityModule';
import { WorkspaceIcon } from '../../components/workspaces/WorkspaceIcon';
import { Button, Card } from '../../components/ui';
import { canOpenView, type ConsoleView } from '../../lib/rbac';
import { useAuthStore } from '../../stores/authStore';

export const MODULE_TABS = MODULE_CATALOG;
export type ModuleTabId = (typeof MODULE_CATALOG)[number]['id'];

type LaneKey = 'H' | 'D' | 'P' | 'I';

const LANE_META: Record<LaneKey, { title: string; stage: string; summary: string }> = {
  H: {
    title: 'Human & collaboration',
    stage: 'Stage 1 · Actors & Collaboration',
    summary: 'Identity roles, inbox notifications, PARA wiki, and Kanban task coordination.',
  },
  D: {
    title: 'Data & insights',
    stage: 'Stage 2 · Verified Data Truth',
    summary: 'NGSI-LD datasets, PostGIS spatial records, OLAP warehouse, moderation, quality, and cold audit.',
  },
  P: {
    title: 'Process & HITL',
    stage: 'Stage 3 · Standardized Process & HITL',
    summary: 'Dynamic forms, human-in-the-loop approvals, workflow orchestration, projects, and KPIs.',
  },
  I: {
    title: 'Intelligence',
    stage: 'Stage 4 · Bounded AI Autonomy',
    summary: 'Grounded RAG assistant, governed AI agents, OCR extraction queue, and MCP AI Studio.',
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
  // Read ?module= on mount to preselect the H-D-P-I lane (complements the
  // route-level hash-sync which writes hash from search; hash stays as-is).
  const routeSearch = useSearch({ from: '/admin/modules' }) as unknown as { module?: string };
  const [active, setActive] = useState(() => window.location.hash.slice(1) || routeSearch.module || '');
  const [search, setSearch] = useState('');
  const [targetApp, setTargetApp] = useState('city');
  useEffect(() => {
    if (routeSearch.module && !window.location.hash.slice(1)) {
      setActive(routeSearch.module);
    }
  }, [routeSearch.module]);
  useEffect(() => {
    const change = () => setActive(window.location.hash.slice(1));
    window.addEventListener('hashchange', change);
    return () => window.removeEventListener('hashchange', change);
  }, []);
  const entry = MODULE_CATALOG.find((item) => item.id === active);
  const needle = search.trim().toLowerCase();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-indigo-500">
            Your organization · Capability catalog
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-dx-fg">
            H-D-P-I workspace
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-dx-muted">
            Your existing tools, ready to open or compose into a new page.
          </p>
        </div>
        <a
          href={`/workspace?product=${targetApp}&page=${targetApp}-common-workspace`}
          className="flex items-center gap-2 text-sm font-semibold text-indigo-600"
        >
          Common workspace <ArrowUpRight size={16} />
        </a>
      </div>

      <section
        aria-label="H-D-P-I operational flow"
        className="grid gap-3 rounded-2xl border border-dx-line bg-dx-surface p-4 md:grid-cols-4"
      >
        {(['H', 'D', 'P', 'I'] as LaneKey[]).map((lane, index) => (
          <div
            key={lane}
            className="relative flex flex-col gap-1 rounded-xl border border-dx-line/80 bg-dx-subtle/50 p-3"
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
          </div>
        ))}
      </section>

      <label className="flex items-center gap-3 text-sm text-dx-muted">
        Build for app
        <select
          aria-label="Target app"
          className="rounded-lg border border-dx-line bg-dx-surface px-3 py-2"
          value={targetApp}
          onChange={(event) => setTargetApp(event.target.value)}
        >
          <option value="city">SynapseCity</option>
          <option value="sos">SynapseCity SOS</option>
        </select>
        <span className="text-xs">
          Common workspace membership and data stay inside the selected app.
        </span>
      </label>
      {entry ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button
              variant="ghost"
              onClick={() => {
                window.location.hash = '';
              }}
            >
              <ArrowLeft size={15} /> Catalog
            </Button>
            <a
              href={`/admin/workspaces?product=${targetApp}#template=${entry.id}`}
              className="flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white"
            >
              <LayoutTemplate size={15} /> Use in page builder
            </a>
          </div>
          <nav
            aria-label="H-D-P-I capabilities"
            className="flex gap-1 overflow-x-auto rounded-xl border border-dx-line bg-dx-surface p-2"
          >
            {MODULE_CATALOG.map((item) => (
              <a
                key={item.id}
                href={`#${item.id}`}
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
              </a>
            ))}
          </nav>
          <Card className="p-5">
            <CapabilityModule module={entry.id} />
          </Card>
        </>
      ) : (
        <>
          <label className="flex max-w-lg items-center gap-3 rounded-xl border border-dx-line bg-dx-surface px-4 py-3 text-dx-muted">
            <Search size={17} />
            <input
              aria-label="Find capability"
              className="w-full bg-transparent text-sm outline-none"
              placeholder="Find a capability…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          {(['H', 'D', 'P', 'I'] as LaneKey[]).map((lane) => {
            const moduleCards = MODULE_CATALOG.filter(
              (item) =>
                item.lane === lane &&
                `${item.label} ${item.description}`.toLowerCase().includes(needle),
            );
            const coreCards = CORE_LANE_LINKS.filter(
              (item) =>
                item.lane === lane &&
                canOpenView(context, item.view) &&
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
                        <a
                          href={`#${item.id}`}
                          data-action="module-tab"
                          data-id={item.id}
                          className="text-xs font-semibold text-indigo-600"
                        >
                          Open capability
                        </a>
                        <a
                          href={`/admin/workspaces?product=${targetApp}#template=${item.id}`}
                          className="text-xs text-dx-muted hover:text-indigo-500"
                        >
                          Use in builder →
                        </a>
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
                        <Link
                          to={link.href}
                          data-action="core-lane-link"
                          data-lane={link.lane}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:text-sky-600 dark:text-sky-300"
                        >
                          Open console lane <ArrowRight size={13} />
                        </Link>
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
