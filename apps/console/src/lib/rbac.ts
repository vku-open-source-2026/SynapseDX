// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** Role/permission helpers shared by the console and its unit tests. */

export interface ManagementContext {
  user?: { id: string; email?: string; displayName?: string };
  isOrganizationAdmin?: boolean;
  tenant?: string;
  account?: string;
  org?: string;
  roles?: string[];
  permissions?: string[];
  auth?: { kind?: string; scopes?: string[] };
}

export const ROLE_LABELS: Record<string, string> = {
  admin: 'Administrator',
  operator: 'Operator',
  moderator: 'Moderator',
  manager: 'Manager',
  viewer: 'Viewer',
};

const ROLE_ORDER = ['admin', 'moderator', 'operator', 'manager', 'viewer'];

export function hasRole(context: ManagementContext | null, role: string): boolean {
  return Boolean(context?.roles?.includes(role));
}

export function can(context: ManagementContext | null, permission: string): boolean {
  return Boolean(context?.permissions?.includes(permission));
}

export function primaryRole(context: ManagementContext | null): string | null {
  if (!context?.roles) return null;
  return ROLE_ORDER.find((role) => context.roles!.includes(role)) ?? null;
}

export function roleLabel(context: ManagementContext | null): string {
  const role = primaryRole(context);
  return role ? ROLE_LABELS[role] : 'Public';
}

export type ConsoleView =
  | 'overview'
  | 'datasets'
  | 'warehouse'
  | 'records'
  | 'moderation'
  | 'approvals'
  | 'modules'
  | 'team'
  | 'events'
  | 'workspaces'
  | 'workflows'
  | 'hpdi'
  | 'audit'
  | 'settings';

export type NavGroup = 'control' | 'H' | 'D' | 'P' | 'I' | 'studio';

export interface NavItem {
  view: ConsoleView;
  label: string;
  group?: NavGroup;
  /** lucide-react icon name as rendered by the sidebar. */
  icon:
    | 'dashboard'
    | 'datasets'
    | 'warehouse'
    | 'records'
    | 'moderation'
    | 'modules'
    | 'approvals'
    | 'team'
    | 'events'
    | 'workspaces'
    | 'workflows'
    | 'audit'
    | 'settings';
  /** Plain anchor target for pages owned by another console task. */
  href?: string;
}

const CONSOLE_NAVIGATION: NavItem[] = [
  { view: 'overview', label: 'Overview', group: 'control', icon: 'dashboard' },
  { view: 'datasets', label: 'Datasets', group: 'D', icon: 'datasets' },
  { view: 'warehouse', label: 'Warehouse', group: 'D', icon: 'warehouse' },
  { view: 'records', label: 'Records', group: 'D', icon: 'records' },
  { view: 'modules', label: 'Modules', group: 'control', icon: 'modules' },
  { view: 'moderation', label: 'Moderation', group: 'D', icon: 'moderation' },
  { view: 'approvals', label: 'Approvals', group: 'P', icon: 'approvals' },
  { view: 'team', label: 'Team', group: 'H', icon: 'team' },
  { view: 'events', label: 'Events', group: 'D', icon: 'events' },
  { view: 'workspaces', label: 'Workspace builder', group: 'studio', icon: 'workspaces' },
  { view: 'workflows', label: 'Workflows', group: 'P', icon: 'workflows', href: '/admin/workflows' },
  { view: 'hpdi', label: 'Đánh giá HPDI', group: 'control', icon: 'dashboard', href: '/admin/hpdi' },
  { view: 'audit', label: 'Audit & usage', group: 'D', icon: 'audit' },
  { view: 'settings', label: 'Settings', group: 'studio', icon: 'settings' },
];

export function adminViewPath(view: ConsoleView): string {
  return view === 'overview' ? '/admin' : `/admin/${view}`;
}

export function viewForAdminPath(path: string): ConsoleView | undefined {
  const pathname = path.replace(/\/+$/, '');
  return CONSOLE_NAVIGATION.find(({ view }) => adminViewPath(view) === pathname)?.view;
}

export function canOpenView(context: ManagementContext | null, view: ConsoleView): boolean {
  switch (view) {
    case 'overview':
    case 'datasets':
      return true;
    case 'warehouse':
      return ['manager', 'admin', 'operator'].some((role) => hasRole(context, role)) || can(context, 'datasets:read');
    case 'modules':
      return can(context, 'records:read') || can(context, 'datasets:read');
    case 'workspaces':
      return hasRole(context, 'admin') || can(context, 'workspaces:write') || can(context, 'workspaces:manage') || can(context, 'settings:write');
    case 'workflows':
      return hasRole(context, 'admin') || can(context, 'workflows:write') || can(context, 'workflows:manage') || can(context, 'settings:write');
    case 'hpdi':
      return Boolean(context?.isOrganizationAdmin) || hasRole(context, 'admin');
    case 'settings':
      return can(context, 'settings:read') || can(context, 'settings:write');
    case 'team':
      return can(context, 'users:read');
    default:
      return can(context, `${view}:read`);
  }
}

export function navigationFor(context: ManagementContext | null): NavItem[] {
  return CONSOLE_NAVIGATION.filter(({ view }) => canOpenView(context, view));
}

const GROUP_ORDER: NavGroup[] = ['control', 'H', 'P', 'D', 'I', 'studio'];
const GROUP_VIEW_ORDER: Partial<Record<NavGroup, ConsoleView[]>> = {
  control: ['overview', 'modules', 'hpdi'],
  H: ['team'],
  P: ['approvals', 'workflows'],
  D: ['datasets', 'records', 'warehouse', 'moderation', 'events', 'audit'],
  studio: ['workspaces', 'settings'],
};

export function groupedNavigationFor(
  context: ManagementContext | null,
  includeLocked = false,
): Array<{ group: NavGroup; items: NavItem[] }> {
  const flat = includeLocked ? CONSOLE_NAVIGATION : navigationFor(context);
  return GROUP_ORDER.flatMap((group) => {
    const order = GROUP_VIEW_ORDER[group] ?? [];
    const items = flat
      .filter((item) => (item.group ?? 'control') === group)
      .sort((a, b) => {
        const ia = order.indexOf(a.view);
        const ib = order.indexOf(b.view);
        return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
      });
    return items.length ? [{ group, items }] : [];
  });
}
