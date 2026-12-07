// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { createFileRoute, lazyRouteComponent } from '@tanstack/react-router';

export const Route = createFileRoute('/guest')({
  validateSearch: (search: Record<string, unknown>): { feature?: string } =>
    typeof search.feature === 'string' && /^[a-z]+$/.test(search.feature)
      ? { feature: search.feature }
      : {},
  component: lazyRouteComponent(() => import('../pages/GuestPage'), 'GuestPage'),
});
