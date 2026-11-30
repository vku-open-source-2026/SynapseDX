// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** Operator directory helpers shared by the member-facing management modules. */

export interface DirectoryPerson {
  id?: string;
  name?: string;
  email?: string;
  subject?: string;
  title?: string;
  role?: string;
  manager?: string;
  productRoles?: Record<string, string[]>;
  status?: string;
}
export interface CityUserRecord {
  id: string;
  data: Record<string, unknown>;
}
export interface OperatorOption {
  value: string;
  label: string;
  role: string;
  aliases: string[];
}
export interface MemberSummary extends OperatorOption {
  total: number;
  todo: number;
  doing: number;
  done: number;
  hours: number;
  overdue: number;
  tasks: AssignableTask[];
}

export interface AssignableTask {
  id: string;
  title: string;
  status: string;
  assignee?: string;
  incidentId?: string;
  assetId?: string;
  assetName?: string;
  location?: string;
  latitude?: number;
  longitude?: number;
  startDate?: string;
  endDate?: string;
  estimateHours?: number;
  history?: Array<{ at: string; by: string; action: string; from?: string; to?: string; note?: string }>;
}

export interface AssigneeGroup {
  value: string;
  label: string;
  role: string;
  items: AssignableTask[];
}

const ROLE_LABEL: Record<string, string> = {
  operator: 'Operator',
  technician: 'Technician',
  admin: 'Administrator',
  manager: 'Manager',
  volunteer: 'Volunteer',
  citizen: 'Citizen',
  viewer: 'Viewer',
};
export const ASSIGNABLE_ROLES = ['operator', 'technician'];

export function isAssignableRole(role?: string): boolean {
  return ASSIGNABLE_ROLES.includes(String(role || '').trim().toLowerCase());
}
export function roleLabel(role?: string): string {
  const value = String(role || '').trim();
  return ROLE_LABEL[value.toLowerCase()] || value || 'Unknown';
}
export function cityUserValue(item: CityUserRecord): string {
  const data = item.data || {};
  return String(data.username || data.email || item.id || '').trim();
}
export function cityUserLabel(item: CityUserRecord): string {
  const data = item.data || {};
  const value = cityUserValue(item);
  return String(data.full_name || data.username || data.email || value || item.id || 'Unknown');
}
export function cityUserRole(item: CityUserRecord): string {
  return String(item.data?.role || item.data?.workspaceRole || '').trim().toLowerCase();
}
export function personRole(person: DirectoryPerson): string {
  return String(person.role || person.title || (person.productRoles?.city?.length ? person.productRoles.city[0] : '') || '').trim().toLowerCase();
}
export function personValue(person: DirectoryPerson): string {
  return (person.email || person.name || person.subject || person.id || '').trim();
}

/**
 * Only operators/technicians may be task assignees. Legacy team labels such as
 * `doi-iot` remain visible in history, but are never offered as new assignees.
 */
export function buildOperatorOptions(
  people: DirectoryPerson[],
  cityUsers: CityUserRecord[],
): OperatorOption[] {
  const options = new Map<string, OperatorOption>();
  for (const item of cityUsers) {
    const role = cityUserRole(item);
    if (!isAssignableRole(role) || String(item.data?.status || '').toLowerCase() === 'deleted') continue;
    const value = cityUserValue(item);
    if (!value) continue;
    const aliases = [value, cityUserLabel(item), String(item.id || '')].filter(Boolean);
    options.set(value, { value, label: cityUserLabel(item), role, aliases: [...new Set(aliases)] });
  }
  for (const person of people) {
    const role = personRole(person);
    if (!isAssignableRole(role)) continue;
    const value = personValue(person);
    if (!value) continue;
    if (options.has(value)) continue;
    options.set(value, {
      value,
      label: person.name || person.email || person.subject || value,
      role,
      aliases: [...new Set([value, person.subject, person.email, person.name, person.id].filter((alias): alias is string => typeof alias === "string" && alias.length > 0))],
    });
  }
  return [...options.values()].sort((a, b) => a.label.localeCompare(b.label));
}

export function matchesAssignee(assignee: string, aliases: string[]): boolean {
  const raw = String(assignee || '').trim().toLowerCase();
  if (!raw) return false;
  return aliases.some((alias) => String(alias || '').trim().toLowerCase() === raw);
}

export function assigneeLabel(assignee: string | undefined, options: OperatorOption[]): string {
  const raw = String(assignee || '').trim();
  if (!raw) return 'Unassigned';
  const found = options.find((option) => matchesAssignee(raw, option.aliases));
  return found?.label || raw;
}

export function summarizeAssignees(
  tasks: AssignableTask[],
  options: OperatorOption[],
): MemberSummary[] {
  const summaries = new Map<string, MemberSummary>();
  for (const option of options) {
    summaries.set(option.value, { ...option, total: 0, todo: 0, doing: 0, done: 0, hours: 0, overdue: 0, tasks: [] });
  }
  const now = Date.now();
  for (const task of tasks) {
    const key = (task.assignee || '').trim();
    const option = options.find((candidate) => matchesAssignee(key, candidate.aliases));
    const assignee = option?.value || key || 'Unassigned';
    const summary = summaries.get(assignee) || {
      value: assignee,
      label: option?.label || assignee,
      role: option?.role || 'legacy',
      aliases: option?.aliases || [assignee],
      total: 0,
      todo: 0,
      doing: 0,
      done: 0,
      hours: 0,
      overdue: 0,
      tasks: [],
    };
    summary.total += 1;
    if (task.status === 'todo') summary.todo += 1;
    if (task.status === 'doing') summary.doing += 1;
    if (task.status === 'done') summary.done += 1;
    else {
      summary.hours += Number(task.estimateHours || 0);
      if (task.endDate && Number.isFinite(Date.parse(task.endDate)) && Date.parse(task.endDate) < now) summary.overdue += 1;
    }
    summary.tasks.push(task);
    summaries.set(assignee, summary);
  }
  return [...summaries.values()]
    .filter((entry) => isAssignableRole(entry.role))
    .sort((a, b) => (b.todo + b.doing) - (a.todo + a.doing) || a.label.localeCompare(b.label));
}

/**
 * Bucket tasks by canonical assignee so the schedule can render one swimlane per
 * operator. Unassigned and legacy team labels are kept in separate rows instead
 * of silently disappearing from the chart.
 */
export function groupTasksByAssignee(tasks: AssignableTask[], options: OperatorOption[]): AssigneeGroup[] {
  const groups = new Map<string, AssigneeGroup>();
  for (const option of options) {
    groups.set(option.value, { value: option.value, label: option.label, role: option.role, items: [] });
  }
  for (const task of tasks) {
    const raw = String(task.assignee || '').trim();
    const option = raw ? options.find((candidate) => matchesAssignee(raw, candidate.aliases)) : undefined;
    const value = option?.value || (raw ? `legacy:${raw}` : 'unassigned');
    let group = groups.get(value);
    if (!group) {
      group = { value, label: raw || 'Chưa gán', role: option?.role || 'legacy', items: [] };
      groups.set(value, group);
    }
    group.items.push(task);
  }
  const rank = (group: AssigneeGroup): number => {
    if (isAssignableRole(group.role)) return 0;
    if (group.value === 'unassigned') return 2;
    return 1;
  };
  const active = (group: AssigneeGroup): number => group.items.filter((task) => task.status !== 'done').length;
  return [...groups.values()]
    .filter((group) => group.items.length > 0)
    .sort((a, b) => rank(a) - rank(b) || active(b) - active(a) || b.items.length - a.items.length || a.label.localeCompare(b.label));
}
