// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/**
 * Where an authenticated person should land.
 *
 * A verified organization administrator / management role opens the control
 * plane (`/admin`); every other member (technician, volunteer, responder,
 * operator without the management console role) opens the Tier-2 workspace.
 * The decision is a navigation convenience only: the capability service still
 * enforces every read and mutation on the server.
 */
import type { ManagementContext } from './rbac';
import { fetchWorkspaceAccess } from './workspacesApi';

const CONSOLE_ORIGIN = 'https://synapsedx.sbs';
const CITY_WORKSPACE = '/workspace?product=city';

/** Roles that may open the management console shell. */
export const MANAGEMENT_ROLES = ['admin', 'manager', 'operator', 'moderator'] as const;

export function hasManagementAccess(context: ManagementContext | null): boolean {
  return context?.isOrganizationAdmin === true;
}

/** Default destination after sign-in for the verified context. */
export function landingPath(context: ManagementContext | null): '/admin' | '/workspace' {
  return hasManagementAccess(context) ? '/admin' : '/workspace';
}

/**
 * Only same-origin absolute paths are accepted. Protocol-relative and
 * backslash variants are rejected so an attacker cannot turn a login link into
 * an open redirect.
 */
export function safeRedirectPath(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const candidate = value.trim();
  if (!candidate.startsWith('/') || candidate.startsWith('//') || candidate.includes('\\') || /[\r\n\t]/.test(candidate)) return null;
  const url = new URL(candidate, CONSOLE_ORIGIN);
  if (url.origin !== CONSOLE_ORIGIN || url.pathname.startsWith('//') || /^\/login(?:\/|$)/i.test(url.pathname)) return null;
  return `${url.pathname}${url.search}${url.hash}`;
}

export function isCityWorkspaceRedirect(rawRedirect: unknown): boolean {
  const path = safeRedirectPath(rawRedirect);
  if (!path) return false;
  const url = new URL(path, CONSOLE_ORIGIN);
  return /^\/workspace\/?$/.test(url.pathname) && url.searchParams.get('product') === 'city';
}

/**
 * Resolve the post-login target: an explicit same-origin redirect only when
 * the verified context may open it; otherwise the role-appropriate landing.
 */
export function resolveLoginTarget(rawRedirect: unknown, context: ManagementContext | null): string {
  const landing = landingPath(context);
  const redirect = safeRedirectPath(rawRedirect);
  if (!redirect) return landing;
  if (!hasManagementAccess(context) && /^\/admin(?:\/|[?#]|$)/i.test(redirect)) {
    return landing;
  }
  return redirect;
}

export async function resolvePostLoginTarget(rawRedirect: unknown, context: ManagementContext): Promise<string> {
  const target = resolveLoginTarget(rawRedirect, context);
  // Older City links sent users to the bare workspace. Resolve that ambiguous
  // link only when the verified account administers City and no other app.
  if (!/^\/workspace\/?$/.test(target) || !safeRedirectPath(rawRedirect)) return target;
  try {
    const access = await fetchWorkspaceAccess();
    if (access.products.includes('city') && access.productRoles.city?.includes('admin') && !access.productRoles.sos?.includes('admin')) {
      return CITY_WORKSPACE;
    }
  } catch {
    // The workspace can display its own access error and retry.
  }
  return target;
}
