// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { createFileRoute, redirect } from '@tanstack/react-router';
import { loadSession } from '../lib/httpClient';
import { WorkspacePage } from '../pages/WorkspacePage';
import { paraSearch } from '../lib/para-search';
import { CAPABILITY_MODULES } from '../lib/workspaces';
export const Route = createFileRoute('/workspace')({
  beforeLoad: ({ location }) => {
    if (!loadSession()) {
      throw redirect({ to: '/login', search: { redirect: location.href }, replace: true });
    }
  },
  validateSearch: (search: Record<string, unknown>): {
    product: 'city' | 'sos' | 'dx' | undefined;
    page: string | undefined;
    section: string | undefined;
    module: string | undefined;
    record: string | undefined;
    resource: string | undefined;
    widget: string | undefined;
    room?: string;
    thread?: string;
    threadView?: 'sample';
    comment?: string;
    dataset?: string;
    folder?: string;
    asset?: string;
    wikiPage?: string;
    dssSource?: 'demo' | 'live';
    dssDataset?: string;
  } => ({
    ...paraSearch(search),
    product: search.product === 'city' || search.product === 'sos' || search.product === 'dx' ? search.product : undefined,
    page: typeof search.page === 'string' && /^[a-z0-9][a-z0-9-]{1,63}$/.test(search.page) ? search.page : undefined,
    section: search.section === 'hpdi' ? 'dss' : typeof search.section === 'string' && /^[a-z][a-z0-9-]{0,63}$/.test(search.section) ? search.section : undefined,
    module: typeof search.module === 'string' && (CAPABILITY_MODULES as readonly string[]).includes(search.module) ? search.module : undefined,
    // Deep-link a single record so a task can be opened in a new page/tab
    // via a copyable URL such as
    // `/workspace?product=city&page=city-maintenance-workshop&resource=maintenance&widget=maintenance-table&record=<id>`.
    // Validation mirrors the Tier-1 record-id contract; invalid values are
    // dropped instead of breaking the page.
    record: typeof search.record === 'string' && /^[A-Za-z0-9_@.:+-]{1,256}$/.test(search.record) ? search.record : undefined,
    resource: typeof search.resource === 'string' && /^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(search.resource) ? search.resource : undefined,
    widget: typeof search.widget === 'string' && /^[a-z0-9][a-z0-9-]{0,63}$/.test(search.widget) ? search.widget : undefined,
    ...(typeof search.dssDataset === 'string' && /^[A-Za-z0-9_@.:+-]{1,256}$/.test(search.dssDataset) ? { dssDataset: search.dssDataset } : {}),
    ...(search.dssSource === 'demo' || search.dssSource === 'live' ? { dssSource: search.dssSource } : {}),
    ...(typeof search.dataset === 'string' && /^[A-Za-z0-9_@.:+-]{1,256}$/.test(search.dataset) ? { dataset: search.dataset } : {}),
    ...(search.threadView === 'sample' ? { threadView: 'sample' as const } : {}),
    ...(typeof search.thread === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(search.thread) ? { thread: search.thread } : {}),
    ...(typeof search.comment === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(search.comment) ? { comment: search.comment } : {}),
    ...(typeof search.room === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(search.room) ? { room: search.room } : {}),
  }),
  component: WorkspacePage,
});
