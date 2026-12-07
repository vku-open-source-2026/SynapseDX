// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useAdminT } from '../lib/i18n-context';
import type { ManagementContext } from '../lib/rbac';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';
import { Footer } from './Footer';
import { Toaster } from './Toaster';

export function AdminShell({ children, context = null, studio = false, preview }: {
  children: ReactNode;
  context?: ManagementContext | null;
  studio?: boolean;
  preview?: { id: string; label: string };
}) {
  const t = useAdminT();
  const [mobileNav, setMobileNav] = useState(false);
  const main = useRef<HTMLElement>(null);
  const previewId = preview?.id;
  useEffect(() => {
    if (previewId && main.current) main.current.scrollTop = 0;
  }, [previewId]);

  return (
    <div className="flex h-full overflow-hidden bg-dx-bg text-dx-fg">
      {!mobileNav && (
        <a href="#admin-main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-xl focus:bg-dx-surface focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-dx-fg focus:shadow-lg focus:ring-2 focus:ring-dx-accent">
          {t('Chuyển tới nội dung chính', 'Skip to main content')}
        </a>
      )}
      <Sidebar isMobileOpen={mobileNav} setIsMobileOpen={setMobileNav} previewFeature={preview?.id} />
      <div inert={mobileNav || undefined} className="flex min-w-0 flex-1 flex-col">
        <Topbar context={context} previewTitle={preview?.label} />
        <main ref={main} id="admin-main" tabIndex={-1} className="min-w-0 flex-1 overflow-y-auto focus:outline-none">
          <div className={studio ? 'w-full px-3 py-4 xl:px-4' : 'mx-auto w-full max-w-[1400px] px-5 py-6'}>
            {children}
          </div>
        </main>
        <Footer guest={Boolean(preview)} />
      </div>
      {!preview && <Toaster />}
    </div>
  );
}
