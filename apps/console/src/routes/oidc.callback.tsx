// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { createFileRoute, Link, redirect } from '@tanstack/react-router';
import { useI18n } from '../lib/i18n-context';
import { resolvePostLoginTarget } from '../lib/landing';
import { completeOidc, takeOidcLogin } from '../lib/oidc';
import { useAuthStore } from '../stores/authStore';

export const Route = createFileRoute('/oidc/callback')({
  beforeLoad: async ({ location }) => {
    const pending = takeOidcLogin();
    const query = new URLSearchParams(location.searchStr);
    const code = query.get('code');
    const state = query.get('state');
    const loginSearch = { redirect: pending?.redirect };
    if (!pending || !state || state !== pending.state || !code) return { loginSearch };

    let href: string;
    try {
      const result = await completeOidc(code, state);
      const context = await useAuthStore.getState().acceptLogin(result);
      href = await resolvePostLoginTarget(pending.redirect, context);
    } catch {
      return { loginSearch };
    }
    throw redirect({ href, replace: true });
  },
  component: OidcCallback,
});

function OidcCallback() {
  const { m } = useI18n();
  const { loginSearch } = Route.useRouteContext();
  return (
    <main className="mx-auto flex min-h-screen max-w-lg items-center px-6">
      <div className="w-full rounded-2xl border border-dx-line bg-dx-surface p-6">
        <h1 className="text-lg font-semibold text-dx-fg">{m.login.authentikError}</h1>
        <Link to="/login" search={loginSearch} replace className="mt-4 inline-block font-semibold text-dx-accent">
          {m.nav.signIn}
        </Link>
      </div>
    </main>
  );
}
