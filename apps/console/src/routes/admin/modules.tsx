// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { createFileRoute } from '@tanstack/react-router';
import { useEffect } from 'react';
import { paraSearch } from '../../lib/para-search';
import { ModulesPage } from '../../pages/admin/ModulesPage';

function ModulesRoute() {
  const { module } = Route.useSearch();
  useEffect(() => {
    // Honor `?module=` deep-links (e.g. from the admin overview H lane) via
    // the existing hash-driven tab state in ModulesPage.
    if (module && window.location.hash.slice(1) !== module) {
      window.location.hash = module;
    }
  }, [module]);
  return <ModulesPage />;
}

export const Route = createFileRoute('/admin/modules')({
  validateSearch: (search: Record<string, unknown>) => ({
    ...paraSearch(search),
    ...(search.product === 'city' || search.product === 'sos' ? { product: search.product as 'city' | 'sos' } : {}),
    module: typeof search.module === 'string' && search.module.length > 0 ? search.module : undefined,
    ...(typeof search.dataset === 'string' && search.dataset.length > 0 ? { dataset: search.dataset } : {}),
  }),
  component: ModulesRoute,
});
