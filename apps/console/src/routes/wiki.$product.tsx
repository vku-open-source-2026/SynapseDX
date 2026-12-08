// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { createFileRoute, notFound } from '@tanstack/react-router';
import type { Lang } from '../lib/i18n-context';
import { ProductWikiPage } from '../pages/ProductWikiPage';

export const Route = createFileRoute('/wiki/$product')({
  validateSearch: (search: Record<string, unknown>): { lang?: Lang } =>
    search.lang === 'vi' || search.lang === 'en' ? { lang: search.lang } : {},
  beforeLoad: ({ params }) => {
    if (params.product !== 'city' && params.product !== 'sos') throw notFound();
    return { guideProduct: params.product as 'city' | 'sos' };
  },
  component: WikiRoute,
});

function WikiRoute() {
  const { guideProduct } = Route.useRouteContext();
  const { lang } = Route.useSearch();
  return <ProductWikiPage product={guideProduct} requestedLanguage={lang} />;
}
