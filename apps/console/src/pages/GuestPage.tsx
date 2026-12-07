// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { Link, useSearch } from '@tanstack/react-router';
import { ArrowRight, LockKeyhole } from 'lucide-react';
import { AdminShell } from '../components/AdminShell';
import { Card, TableShell, Td, Th, Thead } from '../components/ui';
import { MODULE_CATALOG } from '../components/workspaces/capability-catalog';
import { useI18n } from '../lib/i18n-context';
import { groupedNavigationFor } from '../lib/rbac';

const EXAMPLES: Record<string, ReadonlyArray<readonly [string, string]>> = {
  overview: [['Sample organization', 'Development workspace'], ['Sample catalog', '2 datasets']],
  member: [['Sample organization', 'Member workspace'], ['Operations handbook', 'Wiki']],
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
  const management = groupedNavigationFor(null, true).flatMap(({ items }) =>
    items.map(({ view, label }) => ({ id: view, label: m.shell.nav[view] ?? label })),
  );
  const entries = [...management, ...MODULE_CATALOG, { id: 'member', label: m.shell.workspaceLink }];
  const current = entries.find(({ id }) => id === feature) || management[0];
  const capability = MODULE_CATALOG.find(({ id }) => id === current.id);
  const rows = EXAMPLES[current.id] ?? EXAMPLES.overview;

  return (
    <AdminShell preview={current} studio={current.id === 'workspaces'}>
      <div className="space-y-5">
      <div className="rounded-xl border border-dx-line bg-dx-subtle p-4 text-sm">
        <strong>{m.guest.mode}</strong>
        <p className="mt-1 text-dx-muted">{m.guest.description}</p>
      </div>
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-start justify-between gap-3 p-5">
          <div className="min-w-0">
            <h1 className="text-xl font-semibold">{current.label}</h1>
            {capability && <p className="mt-1 text-sm text-dx-muted">{capability.description}</p>}
            <p className="mt-3 text-xs font-semibold text-dx-accent">{m.guest.sample}</p>
          </div>
          <span aria-disabled="true" className="inline-flex cursor-default items-center gap-2 rounded-lg bg-dx-subtle px-3 py-2 text-sm text-dx-muted">
            <LockKeyhole size={14} aria-hidden="true" />{m.guest.signIn}
          </span>
        </div>
        {current.id === 'modules' ? (
          <div className="grid gap-3 border-t border-dx-line p-5 sm:grid-cols-2 xl:grid-cols-3">
            {MODULE_CATALOG.map((item) => (
              <Link key={item.id} to="/guest" search={{ feature: item.id }}
                className="block rounded-xl border border-dx-line bg-dx-subtle p-4 hover:border-dx-accent">
                <span className="flex items-center justify-between gap-2 text-sm font-semibold">
                  {item.label}<ArrowRight size={15} aria-hidden="true" />
                </span>
                <span className="mt-1 block text-xs text-dx-muted">{item.description}</span>
              </Link>
            ))}
          </div>
        ) : current.id === 'tasks' || current.id === 'workflows' ? (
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
      {(current.id === 'overview' || current.id === 'member') && (
        <div className="grid gap-3 sm:grid-cols-3">
          {['datasets', 'modules', 'workspaces'].map((id) => (
            <Link key={id} to="/guest" search={{ feature: id }}
              className="flex items-center justify-between gap-2 rounded-xl border border-dx-line bg-dx-surface p-4 text-sm font-semibold hover:text-dx-accent">
              {entries.find((entry) => entry.id === id)?.label}<ArrowRight size={16} aria-hidden="true" />
            </Link>
          ))}
        </div>
      )}
      </div>
    </AdminShell>
  );
}
