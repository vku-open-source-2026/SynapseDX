// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import React, { useEffect, useState, useId } from 'react';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { Building2, ShieldCheck, Layers, ScrollText, Loader2, KeyRound } from 'lucide-react';
import { PublicHeader } from '../components/PublicHeader';
import { PublicFooter } from '../components/PublicFooter';
import { SiteToggles } from '../components/SiteToggles';
import { useAuthStore } from '../stores/authStore';
import { toast } from '../stores/toastStore';
import { Toaster } from '../components/Toaster';
import { Button, Field, inputClassName } from '../components/ui';
import { useI18n, fill } from '../lib/i18n-context';
import { isCityWorkspaceRedirect, resolvePostLoginTarget } from '../lib/landing';
import { getOidcConfig, startOidc, type OidcConfig } from '../lib/oidc';
import { SITES } from '../lib/site';

const POINT_ICONS = [Layers, ShieldCheck, ScrollText];

export function LoginPage() {
  const navigate = useNavigate();
  const { m } = useI18n();
  const t = m.login;
  const { redirect } = useSearch({ from: '/login' });
  const cityLogin = isCityWorkspaceRedirect(redirect);
  const login = useAuthStore((state) => state.login);
  const session = useAuthStore((state) => state.session);
  const context = useAuthStore((state) => state.context);
  const status = useAuthStore((state) => state.status);
  const fetchContext = useAuthStore((state) => state.fetchContext);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [orgSlug, setOrgSlug] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [ssoConfig, setSsoConfig] = useState<OidcConfig | null>(null);
  const [startingSso, setStartingSso] = useState(false);
  const [checkingSession, setCheckingSession] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [missing, setMissing] = useState({ email: false, password: false });
  const emailId = useId();
  const passwordId = useId();
  const orgId = useId();
  const errorId = useId();
  const header = cityLogin ? (
    <header className="border-b border-dx-line bg-dx-surface">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        <a href={SITES.city} className="inline-flex items-center gap-2 font-semibold text-dx-fg">
          <Building2 size={22} className="text-teal-600" aria-hidden="true" /> SynapseCity
        </a>
        <SiteToggles />
      </div>
    </header>
  ) : <PublicHeader />;
  const footer = cityLogin ? null : <PublicFooter />;

  useEffect(() => {
    if (session) return;
    let mounted = true;
    void getOidcConfig().then(config => {
      if (mounted && config.provider === 'authentik' && config.synapseDxSsoAvailable) setSsoConfig(config);
    }).catch(() => undefined);
    return () => { mounted = false; };
  }, [session]);

  const signInWithAuthentik = async () => {
    if (!ssoConfig || startingSso || submitting) return;
    setStartingSso(true);
    setError(null);
    try {
      await startOidc(ssoConfig, orgSlug.trim(), redirect);
    } catch (failure) {
      setError((failure as Error)?.message || t.authentikError);
      setStartingSso(false);
    }
  };

  useEffect(() => {
    if (!session || submitting) return;
    let cancelled = false;
    const go = async () => {
      setCheckingSession(true);
      let current = context;
      if (!current && (status === 'idle' || status === 'unavailable')) {
        current = await fetchContext();
      }
      if (cancelled) return;
      if (current) {
        const href = await resolvePostLoginTarget(redirect, current);
        if (!cancelled) await navigate({ href, replace: true });
        return;
      }
      setCheckingSession(false);
    };
    void go();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, redirect]);

  if (session && (checkingSession || status === 'loading')) {
    return (
      <div className="flex min-h-full flex-col bg-dx-bg text-dx-fg">
        {header}
        <main className="mx-auto flex w-full max-w-6xl flex-1 items-center justify-center px-4 py-16">
          <div className="w-full max-w-md rounded-2xl border border-dx-line bg-dx-surface p-8 text-center shadow-sm">
            <Loader2 size={28} className="mx-auto animate-spin text-dx-accent" aria-hidden="true" />
            <h1 className="mt-4 text-lg font-semibold tracking-tight">{t.verifyingTitle}</h1>
            <p className="mt-1 text-sm text-dx-muted">{t.verifyingText}</p>
            <Link to="/" className="mt-4 inline-block text-sm font-semibold text-dx-accent hover:underline">
              {t.back}
            </Link>
          </div>
        </main>
        {footer}
      </div>
    );
  }

  if (session && !context && status === 'unavailable') {
    return (
      <div className="flex min-h-full flex-col bg-dx-bg text-dx-fg">
        {header}
        <main className="mx-auto flex w-full max-w-6xl flex-1 items-center justify-center px-4 py-16">
          <div className="w-full max-w-md rounded-2xl border border-dx-line bg-dx-surface p-8 text-center shadow-sm">
            <ShieldCheck size={28} className="mx-auto text-amber-500" aria-hidden="true" />
            <h1 className="mt-4 text-lg font-semibold tracking-tight">{t.unavailableTitle}</h1>
            <p className="mt-1 text-sm text-dx-muted">{t.unavailableText}</p>
            <div className="mt-5 flex justify-center gap-2">
              <Button
                variant="primary"
                onClick={() => {
                  void (async () => {
                    const current = await fetchContext();
                    if (current) {
                      await navigate({ href: await resolvePostLoginTarget(redirect, current), replace: true });
                    }
                  })();
                }}
              >
                {t.retryVerification}
              </Button>
              <Button
                variant="ghost"
                onClick={() => void useAuthStore.getState().logout()}
              >
                {t.signOut}
              </Button>
            </div>
          </div>
        </main>
        {footer}
      </div>
    );
  }

  const onSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting || startingSso) return;
    setError(null);
    const fields = { email: !email.trim(), password: !password };
    setMissing(fields);
    if (fields.email || fields.password) {
      setError(fields.email && fields.password ? t.errRequired : fields.email ? t.errEmail : t.errPassword);
      const input = event.currentTarget.elements.namedItem(fields.email ? 'email' : 'password');
      if (input instanceof HTMLInputElement) input.focus();
      return;
    }
    setSubmitting(true);
    try {
      const next = await login(email.trim(), password, orgSlug.trim() || undefined);
      toast(fill(t.signedIn, { who: next.user?.email || next.user?.id || 'operator' }));
      await navigate({ href: await resolvePostLoginTarget(redirect, next), replace: true });
    } catch (failure) {
      setError((failure as Error)?.message || t.errRefused);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-full flex-col bg-dx-bg text-dx-fg">
      {header}
      <main className="mx-auto grid w-full max-w-6xl flex-1 gap-10 px-4 py-12 sm:px-6 lg:grid-cols-2 lg:items-center lg:py-20">
        <div className="hidden min-w-0 lg:block">
          {!cityLogin && <p className="text-sm font-medium text-dx-accent">{m.home.tierLine}</p>}
          <p className="mt-3 max-w-lg text-4xl font-semibold leading-[1.15] tracking-tight text-balance">{cityLogin ? t.cityWorkspace : m.home.title}</p>
          {!cityLogin && <>
            <p className="mt-5 max-w-md leading-relaxed text-dx-muted text-pretty">{t.lead}</p>
            <ul className="mt-8 max-w-md divide-y divide-dx-line border-y border-dx-line">
              {t.points.map((point, index) => {
                const Icon = POINT_ICONS[index];
                return (
                  <li key={point} className="flex items-center gap-3 py-3 text-sm text-dx-fg">
                    <Icon size={17} className="shrink-0 text-dx-accent" aria-hidden="true" /> {point}
                  </li>
                );
              })}
            </ul>
            <p className="mt-6 max-w-md text-xs leading-relaxed text-dx-muted">{t.footnote}</p>
          </>}
        </div>

        <div className="flex justify-center lg:justify-end">
          <form
            onSubmit={onSubmit}
            className="w-full max-w-md rounded-2xl border border-dx-line bg-dx-surface p-6 shadow-sm sm:p-8"
            noValidate
          >
            <div className="mb-6 flex items-center gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-sky-400 to-blue-600 text-white shadow-md shadow-sky-500/25">
                <KeyRound size={20} aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h1 className="text-lg font-semibold tracking-tight text-dx-fg">{cityLogin ? t.cityTitle : t.formTitle}</h1>
                <p className="text-sm text-dx-muted">{t.formLead}</p>
              </div>
            </div>

            <div className="space-y-4">
              <Field label={t.email} required>
                <input
                  id={emailId}
                  name="email"
                  type="email"
                  autoComplete="username"
                  className={inputClassName}
                  placeholder="operator@example.com"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  aria-invalid={missing.email && !email.trim()}
                  aria-describedby={error ? errorId : undefined}
                  required
                />
              </Field>
              <Field label={t.password} required>
                <input
                  id={passwordId}
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  className={inputClassName}
                  placeholder="••••••••"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  aria-invalid={missing.password && !password}
                  aria-describedby={error ? errorId : undefined}
                  required
                />
              </Field>
              <Field label={t.org} help={t.orgHelp}>
                <input
                  id={orgId}
                  name="orgSlug"
                  type="text"
                  autoComplete="organization"
                  className={inputClassName}
                  placeholder="acme"
                  value={orgSlug}
                  onChange={(event) => setOrgSlug(event.target.value)}
                />
              </Field>
            </div>

            {error ? (
              <p
                id={errorId}
                role="alert"
                className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300"
              >
                {error}
              </p>
            ) : null}

            <Button type="submit" variant="primary" className="mt-6 w-full justify-center py-2.5" disabled={submitting || startingSso}>
              {submitting ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : null}
              {t.submit}
            </Button>
            {ssoConfig && (
              <Button type="button" variant="ghost" className="mt-3 w-full justify-center py-2.5" disabled={submitting || startingSso} onClick={() => void signInWithAuthentik()}>
                {startingSso && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
                {t.authentik}
              </Button>
            )}
            {!cityLogin && (
              <Link to="/guest" search={{ feature: undefined }}
                className="mt-4 block rounded-xl border border-dx-line px-4 py-2.5 text-center text-sm font-semibold text-dx-accent hover:bg-dx-subtle">
                {m.guest.tryMode}
              </Link>
            )}
            <p className="mt-5 text-center text-sm text-dx-muted">
              {cityLogin ? <a href={SITES.city} className="font-semibold text-dx-accent hover:underline">{t.cityBack}</a> : <>
                {t.noAccount}{' '}
                <Link to="/" className="font-semibold text-dx-accent hover:underline">{t.back}</Link>
              </>}
            </p>
          </form>
        </div>
      </main>
      {footer}
      <Toaster />
    </div>
  );
}
