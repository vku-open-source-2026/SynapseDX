// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { createFileRoute } from '@tanstack/react-router';
import { ApprovalsPage } from '../../pages/admin/ApprovalsPage';

const APPROVAL_STATUSES = ['pending', 'approved', 'rejected', 'cancelled', 'all'] as const;
const APPROVAL_ID = /^[A-Za-z0-9_-]{8,120}$/;

export const Route = createFileRoute('/admin/approvals')({
  validateSearch: (search: Record<string, unknown>): { status?: string; approval?: string; product?: 'city' | 'sos'; page?: string; entityId?: string; entityType?: string } => ({
    ...(typeof search.entityId === 'string' && /^[A-Za-z0-9_@.:+-]{1,256}$/.test(search.entityId) ? { entityId: search.entityId } : {}),
    ...(typeof search.entityType === 'string' && /^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(search.entityType) ? { entityType: search.entityType } : {}),
    ...(search.product === 'sos' || search.product === 'city' ? { product: search.product } : {}),
    ...(typeof search.page === 'string' && /^[a-z0-9][a-z0-9-]{1,63}$/.test(search.page) ? { page: search.page } : {}),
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
