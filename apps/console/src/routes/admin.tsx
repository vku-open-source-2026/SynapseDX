// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useEffect } from 'react';
import { createFileRoute, Link, redirect } from '@tanstack/react-router';
import { api } from '../lib/api';
import { hasManagementAccess } from '../lib/landing';
import type { ManagementContext } from '../lib/rbac';
import { clearSession, loadSession } from '../lib/httpClient';
import { useAuthStore } from '../stores/authStore';
import { useAdminT } from '../lib/i18n-context';
import { trackAdminEvent } from '../lib/telemetry';
import { AdminLayout } from '../components/AdminLayout';
import { Button } from '../components/ui';

function AdminError({ error }: { error?: unknown }) {
  const t = useAdminT();
  const message =
    error instanceof Error
      ? error.message
      : t(
          'Trang quản trị gặp sự cố hiển thị.',
          'The management console could not render this page.',
        );
  useEffect(() => {
    trackAdminEvent('admin_render_error', { message });
  }, [message]);

  return (
    <div className="flex min-h-[60vh] items-center justify-center bg-dx-bg p-6">
      <div className="max-w-lg rounded-2xl border border-dx-line bg-dx-surface p-6 text-center shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-amber-600">
          {t('Khôi phục giao diện', 'Console recovery')}
        </p>
        <h1 className="mt-2 text-xl font-semibold tracking-tight text-dx-fg">
          {t('Trang này gặp lỗi hiển thị', 'This page hit a render error')}
        </h1>
        <p className="mt-2 break-words text-sm leading-6 text-dx-muted">{message}</p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <Button variant="primary" onClick={() => window.location.reload()}>
            {t('Tải lại trang', 'Reload page')}
          </Button>
          <Link
            to="/workspace"
            search={{ product: undefined, page: undefined, section: undefined, module: undefined, record: undefined, resource: undefined, widget: undefined }}
            className="inline-flex items-center rounded-xl border border-dx-line px-4 py-2 text-sm font-semibold text-dx-fg hover:bg-dx-subtle"
          >
            {t('Mở workspace thành viên', 'Open member workspace')}
          </Link>
          <Link
            to="/"
            className="inline-flex items-center rounded-xl border border-dx-line px-4 py-2 text-sm font-semibold text-dx-fg hover:bg-dx-subtle"
          >
            {t('Danh mục công khai', 'Public catalog')}
          </Link>
        </div>
      </div>
    </div>
  );
}

export const Route = createFileRoute('/admin')({
  beforeLoad: async ({ location }) => {
    const session = loadSession();
    if (!session) {
      throw redirect({ to: '/login', search: { redirect: location.href }, replace: true });
    }
    const store = useAuthStore.getState();
    let context: ManagementContext | null =
      store.status === 'ready' &&
      store.context &&
      store.session?.obtainedAt === session.obtainedAt
        ? store.context
        : null;

    if (!context) {
      try {
        context = await api.get<ManagementContext>('/v1/capabilities/management/context');
        useAuthStore.setState({ session, context, status: 'ready', error: undefined });
      } catch (error) {
        const status = (error as { status?: number })?.status;
        if (status === 401) {
          clearSession();
          useAuthStore.setState({ session: null, context: null, status: 'idle' });
          throw redirect({ to: '/login', search: { redirect: location.href }, replace: true });
        }
        // A transport/5xx failure is not a render crash. Let AdminLayout fetch the
        // context and render its dedicated unavailable state with Retry/Sign out.
        return;
      }
    }
    // Redirects must be thrown outside the try/catch above: TanStack Router
    // signals navigation with a thrown object, and swallowing it here left
    // non-admin sessions stuck on the admin shell.
    if (!hasManagementAccess(context)) {
      throw redirect({
        to: '/workspace',
        search: { product: undefined, page: undefined, section: undefined, module: undefined, record: undefined, resource: undefined, widget: undefined },
        replace: true,
      });
    }
  },
  component: () => <AdminLayout />,
  errorComponent: AdminError,
});
