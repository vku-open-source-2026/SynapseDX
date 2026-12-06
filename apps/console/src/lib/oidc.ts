// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { api } from './api';
import { safeRedirectPath } from './landing';
import type { LoginResponse } from '../types';

const PENDING_LOGIN = 'synapsedx.console.oidc';
const OIDC_API = '/v1/capabilities/auth/oidc';

export interface OidcConfig {
  issuer: string;
  provider: string;
  synapseDxSsoAvailable?: boolean;
}

export function getOidcConfig(): Promise<OidcConfig> {
  return api.get<OidcConfig>(`${OIDC_API}/config`);
}

export async function startOidc(config: OidcConfig, org: string, redirect: unknown): Promise<void> {
  const query = new URLSearchParams({ client: 'synapsedx', ...(org ? { org } : {}) });
  const result = await api.get<{ authorizeUrl: string; state: string }>(`${OIDC_API}/start?${query}`);
  const target = new URL(result.authorizeUrl);
  if (target.protocol !== 'https:' || target.origin !== new URL(config.issuer).origin || !result.state) {
    throw new Error('The identity service returned an invalid sign-in URL.');
  }
  sessionStorage.setItem(PENDING_LOGIN, JSON.stringify({ state: result.state, redirect: safeRedirectPath(redirect) }));
  window.location.assign(target);
}

export function takeOidcLogin(): { state: string; redirect?: string } | null {
  try {
    const raw = sessionStorage.getItem(PENDING_LOGIN);
    sessionStorage.removeItem(PENDING_LOGIN);
    const pending = raw ? JSON.parse(raw) : null;
    if (typeof pending?.state !== 'string') return null;
    return { state: pending.state, redirect: safeRedirectPath(pending.redirect) ?? undefined };
  } catch {
    return null;
  }
}

export function completeOidc(code: string, state: string): Promise<LoginResponse> {
  return api.post<LoginResponse>(`${OIDC_API}/callback`, { client: 'synapsedx', code, state });
}
