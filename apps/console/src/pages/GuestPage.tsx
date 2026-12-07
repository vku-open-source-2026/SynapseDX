// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { ArrowRight, LockKeyhole } from 'lucide-react';
import { BrandMark } from '../components/BrandMark';
import { SiteToggles } from '../components/SiteToggles';
import { Card, TableShell, Td, Th, Thead } from '../components/ui';
import { MODULE_CATALOG } from '../components/workspaces/capability-catalog';
import { useI18n } from '../lib/i18n-context';
import { groupedNavigationFor } from '../lib/rbac';
import { cn } from '../lib/utils';

const EXAMPLES: Record<string, ReadonlyArray<readonly [string, string]>> = {
  overview: [['Sample organization', 'Development workspace'], ['Sample catalog', '2 datasets']],
  modules: [['Workspace & wiki', 'Knowledge base'], ['Reports', 'Data analysis']],
  hpdi: [['Sample organization', 'Assessment draft']],
  team: [['Demo Member', 'Viewer'], ['Demo Reviewer', 'Moderator']],
  approvals: [['Publish road sensor data', 'Awaiting review'], ['Update service directory', 'Approved']],
  workflows: [['Publish road sensor data', 'Approval required'], ['Review document', 'Completed']],
  datasets: [['Road sensor readings', 'Published'], ['Service directory', 'Draft']],
  records: [['SENSOR-001', 'Active'], ['SENSOR-002', 'Under maintenance']],
  warehouse: [['sensor_hourly', '128 rows'], ['service_summary', '24 rows']],
  moderation: [['Service directory', 'Pending review'], ['Road sensor readings', 'Accepted']],
  events: [['dataset.published', 'Delivered'], ['approval.requested', 'Queued']],
  audit: [['dataset.read', 'Allowed'], ['record.update', 'Allowed']],
  workspaces: [['Sample operations', 'Draft'], ['Sample intake', 'Ready']],
  settings: [['Publication review', 'Required'], ['Time zone', 'UTC']],
  chat: [['Operations', 'Prototype room'], ['Data team', 'Prototype room']],
  inbox: [['Publication review requested', 'Unread'], ['Report ready', 'Read']],
  workspace: [['Operations handbook', 'Wiki'], ['Onboarding checklist', 'Wiki']],
  drive: [['Operations', 'Folder'], ['sensor-readings.csv', 'Sample file']],
  tasks: [['Review detector readings', 'To do'], ['Validate sensor records', 'In progress'], ['Draft weekly report', 'Done']],
  forms: [['Service request', 'Draft'], ['Publish dataset', 'Ready']],
  projects: [['Sensor rollout', 'In progress'], ['Service inventory', 'Planned']],
  people: [['Demo Operator', 'Operations'], ['Demo Analyst', 'Data']],
  reports: [['Daily readings', 'Dashboard'], ['Service coverage', 'Report']],
  quality: [['Sensor ID is present', 'Passed'], ['Timestamp is valid', 'Passed']],
  ocr: [['sample-invoice.pdf', 'Extracted'], ['sample-request.pdf', 'Queued']],
  assistant: [['Where is the operations handbook?', 'Workspace & wiki']],
  agents: [['Catalog assistant', 'Draft'], ['Document classifier', 'Disabled']],
};

export function GuestPage() {
  const { m } = useI18n();
  const { feature } = useSearch({ from: '/guest' });
  const navigate = useNavigate();
  const management = groupedNavigationFor(null, true);
  const groups = (['control', 'H', 'P', 'D', 'I', 'studio'] as const).map((group) => ({
    group,
    label: m.shell.navGroups[group],
    items: [
      ...(management.find((section) => section.group === group)?.items ?? [])
        .map(({ view, label }) => ({ id: view, label: m.shell.nav[view] ?? label })),
      ...MODULE_CATALOG.filter((module) => module.lane === group)
        .map(({ id, label }) => ({ id, label })),
    ],
  }));
  const entries = groups.flatMap((group) => group.items);
  const current = entries.find(({ id }) => id === feature) || entries[0];
  const component = MODULE_CATALOG.find(({ id }) => id === current.id);
  const rows = EXAMPLES[current.id] ?? EXAMPLES.overview;

  return (
    <div className="min-h-full overflow-y-auto bg-dx-bg text-dx-fg">
      <header className="border-b border-dx-line bg-dx-surface">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Link to="/guest" search={{ feature: undefined }}><BrandMark /></Link>
          <div className="flex items-center gap-3">
            <SiteToggles />
            <Link to="/login" search={{ redirect: undefined }} preload={false}
              className="rounded-lg bg-dx-accent px-4 py-2 text-sm font-semibold text-white">
              {m.nav.signIn}
            </Link>
          </div>
        </div>
      </header>
      <div className="mx-auto grid max-w-7xl gap-5 px-4 py-5 sm:px-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
        <label className="rounded-xl border border-dx-line bg-dx-surface p-3 text-sm font-medium lg:hidden">
          {m.shell.sections}
          <select value={current.id} className="mt-1 block w-full rounded-lg border border-dx-line bg-dx-surface p-2"
            onChange={(event) => void navigate({ to: '/guest', search: { feature: event.target.value } })}>
            {groups.map((group) => (
              <optgroup key={group.group} label={group.label}>
                {group.items.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
              </optgroup>
            ))}
          </select>
        </label>
        <nav className="hidden max-h-[calc(100dvh-7rem)] overflow-auto rounded-xl bg-slate-900 p-3 text-slate-300 lg:block"
          aria-label={m.shell.sections}>
          {groups.map((group) => (
            <div key={group.group} className="mb-3 last:mb-0">
              <p className="px-2 pb-1 text-xs font-semibold text-slate-400">{group.label}</p>
              {group.items.map(({ id, label }) => (
                <Link key={id} to="/guest" search={{ feature: id === 'overview' ? undefined : id }}
                  aria-current={current.id === id ? 'page' : undefined}
                  className={cn('block rounded-lg px-2 py-1.5 text-sm', current.id === id
                    ? 'bg-blue-600 font-semibold text-white' : 'hover:bg-slate-800 hover:text-white')}>
                  {label}
                </Link>
              ))}
            </div>
          ))}
        </nav>
        <main className="min-w-0 space-y-5">
          <div className="rounded-xl border border-dx-line bg-dx-subtle p-4 text-sm">
            <strong>{m.guest.mode}</strong>
            <p className="mt-1 text-dx-muted">{m.guest.description}</p>
          </div>
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-start justify-between gap-3 p-5">
              <div className="min-w-0">
                <h1 className="text-xl font-semibold">{current.label}</h1>
                {component && <p className="mt-1 text-sm text-dx-muted">{component.description}</p>}
                <p className="mt-3 text-xs font-semibold text-dx-accent">{m.guest.sample}</p>
              </div>
              <span aria-disabled="true" className="inline-flex cursor-default items-center gap-2 rounded-lg bg-dx-subtle px-3 py-2 text-sm text-dx-muted">
                <LockKeyhole size={14} aria-hidden="true" />{m.guest.signIn}
              </span>
            </div>
            {current.id === 'tasks' || current.id === 'workflows' ? (
              <div className="grid gap-3 border-t border-dx-line p-5 sm:grid-cols-3">
                {rows.map(([name, status]) => (
                  <div key={name} className="rounded-lg border border-dx-line bg-dx-subtle p-3">
                    <p className="text-xs text-dx-muted">{status}</p>
                    <p className="mt-1 text-sm font-semibold">{name}</p>
                  </div>
                ))}
              </div>
            ) : (
              <TableShell>
                <Thead><Th>{m.guest.example}</Th><Th>{m.guest.status}</Th></Thead>
                <tbody className="divide-y divide-dx-line">
                  {rows.map(([name, status]) => <tr key={name}><Td>{name}</Td><Td>{status}</Td></tr>)}
                </tbody>
              </TableShell>
            )}
          </Card>
          {current.id === 'overview' && (
            <div className="grid gap-3 sm:grid-cols-3">
              {['datasets', 'approvals', 'workspaces'].map((id) => (
                <Link key={id} to="/guest" search={{ feature: id }}
                  className="flex items-center justify-between gap-2 rounded-xl border border-dx-line bg-dx-surface p-4 text-sm font-semibold hover:text-dx-accent">
                  {entries.find((entry) => entry.id === id)?.label}<ArrowRight size={16} aria-hidden="true" />
                </Link>
              ))}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
