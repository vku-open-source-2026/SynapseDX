// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { createFileRoute } from '@tanstack/react-router';
import { OverviewPage } from '../../pages/admin/OverviewPage';

export const Route = createFileRoute('/admin/')({
  validateSearch: (search: Record<string, unknown>): { category?: string } => {
    const raw = typeof search.category === 'string' ? search.category : undefined;
    return { category: raw && raw.length > 0 && raw.length <= 32 ? raw : undefined };
  },
  component: OverviewPage,
});
