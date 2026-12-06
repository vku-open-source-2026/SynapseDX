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

/**
 * Navigation is additive and permission-driven. Public visitors only see the
 * catalog; authenticated management users see exactly the lanes they can use.
 */
export function navigationFor(context: ManagementContext | null): NavItem[] {
  const items: NavItem[] = [
    { view: 'overview', label: 'Overview', group: 'control', icon: 'dashboard' },
    { view: 'datasets', label: 'Datasets', group: 'D', icon: 'datasets' },
  ];
  if (context && (hasRole(context, 'manager') || hasRole(context, 'admin') || hasRole(context, 'operator') || can(context, 'datasets:read'))) {
    items.push({ view: 'warehouse', label: 'Warehouse', group: 'D', icon: 'warehouse' });
  }
  if (can(context, 'records:read')) items.push({ view: 'records', label: 'Records', group: 'D', icon: 'records' });
  if (can(context, 'records:read') || can(context, 'datasets:read')) {
    items.push({ view: 'modules', label: 'Modules', group: 'control', icon: 'modules' });
  }
  if (can(context, 'moderation:read')) items.push({ view: 'moderation', label: 'Moderation', group: 'D', icon: 'moderation' });
  if (can(context, 'approvals:read')) items.push({ view: 'approvals', label: 'Approvals', group: 'P', icon: 'approvals' });
  if (can(context, 'users:read')) items.push({ view: 'team', label: 'Team', group: 'H', icon: 'team' });
  if (can(context, 'events:read')) items.push({ view: 'events', label: 'Events', group: 'D', icon: 'events' });
  if (hasRole(context, 'admin') || can(context, 'workspaces:write') || can(context, 'workspaces:manage') || can(context, 'settings:write')) {
    items.push({ view: 'workspaces', label: 'Workspace builder', group: 'studio', icon: 'workspaces' });
  }
  if (hasRole(context, 'admin') || can(context, 'workflows:write') || can(context, 'workflows:manage') || can(context, 'settings:write')) {
    items.push({ view: 'workflows', label: 'Workflows', group: 'P', icon: 'workflows', href: '/admin/workflows' });
  }
  if (context?.isOrganizationAdmin || hasRole(context, 'admin')) {
    items.push({ view: 'hpdi', label: 'Đánh giá HPDI', group: 'control', icon: 'dashboard', href: '/admin/hpdi' });
  }
  if (can(context, 'audit:read')) items.push({ view: 'audit', label: 'Audit & usage', group: 'D', icon: 'audit' });
  if (can(context, 'settings:read') || can(context, 'settings:write')) {
    items.push({ view: 'settings', label: 'Settings', group: 'studio', icon: 'settings' });
  }
  return items;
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
): Array<{ group: NavGroup; items: NavItem[] }> {
  const flat = navigationFor(context);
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

export function canOpenView(context: ManagementContext | null, view: ConsoleView): boolean {
  return navigationFor(context).some((item) => item.view === view);
}
