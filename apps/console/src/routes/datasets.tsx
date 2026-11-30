// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { createFileRoute } from '@tanstack/react-router';
import { PublicDatasetsPage } from '../pages/PublicDatasetsPage';

export const Route = createFileRoute('/datasets')({
  validateSearch: (search: Record<string, unknown>): { dataset?: string } =>
    typeof search.dataset === 'string' && /^[a-z0-9][a-z0-9-]{1,63}$/.test(search.dataset)
      ? { dataset: search.dataset }
      : {},
  component: PublicDatasetsPage,
});
