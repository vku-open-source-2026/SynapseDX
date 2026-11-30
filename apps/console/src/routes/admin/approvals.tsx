// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { createFileRoute } from '@tanstack/react-router';
import { ApprovalsPage } from '../../pages/admin/ApprovalsPage';

const APPROVAL_STATUSES = ['pending', 'approved', 'rejected', 'cancelled', 'all'] as const;
const APPROVAL_ID = /^[A-Za-z0-9_-]{8,120}$/;

export const Route = createFileRoute('/admin/approvals')({
  validateSearch: (search: Record<string, unknown>): { status?: string; approval?: string } => ({
    ...(typeof search.status === 'string' &&
    (APPROVAL_STATUSES as readonly string[]).includes(search.status)
      ? { status: search.status }
      : {}),
    ...(typeof search.approval === 'string' && APPROVAL_ID.test(search.approval)
      ? { approval: search.approval }
      : {}),
  }),
  component: ApprovalsPage,
});
