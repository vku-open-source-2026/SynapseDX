// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { createFileRoute } from '@tanstack/react-router';
import { ModerationPage } from '../../pages/admin/ModerationPage';

const REVIEW_STATUSES = ['pending', 'approved', 'rejected', 'all'] as const;

export const Route = createFileRoute('/admin/moderation')({
  validateSearch: (search: Record<string, unknown>): { status?: string; offset?: number } => ({
    ...(typeof search.status === 'string' &&
    (REVIEW_STATUSES as readonly string[]).includes(search.status)
      ? { status: search.status }
      : {}),
    ...(typeof search.offset === 'string' && /^\d+$/.test(search.offset)
      ? { offset: Number(search.offset) }
      : typeof search.offset === 'number' &&
          Number.isInteger(search.offset) &&
          search.offset >= 0
        ? { offset: search.offset }
        : {}),
  }),
  component: ModerationPage,
});
