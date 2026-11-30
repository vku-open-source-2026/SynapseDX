// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { createFileRoute } from '@tanstack/react-router';
import { WorkflowsPage } from '../../pages/admin/WorkflowsPage';

export const Route = createFileRoute('/admin/workflows')({
  validateSearch: (search: Record<string, unknown>): { artifact?: string } =>
    typeof search.artifact === 'string' && /^[A-Za-z0-9_-]{8,120}$/.test(search.artifact)
      ? { artifact: search.artifact }
      : {},
  component: WorkflowsPage,
});
