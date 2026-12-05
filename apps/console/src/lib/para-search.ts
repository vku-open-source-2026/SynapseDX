// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC

export function paraSearch(search: Record<string, unknown>) {
  const id = /^[A-Za-z0-9_@.:+-]{1,256}$/;
  return {
    ...(typeof search.folder === 'string' && id.test(search.folder) ? { folder: search.folder } : {}),
    ...(typeof search.asset === 'string' && /^[a-z]+:[A-Za-z0-9_@.:+-]{1,256}$/.test(search.asset) ? { asset: search.asset } : {}),
    ...(typeof search.wikiPage === 'string' && id.test(search.wikiPage) ? { wikiPage: search.wikiPage } : {}),
  };
}

export function paraWorkspaceHref(product: string, folder?: string, asset?: string) {
  const params = new URLSearchParams();
  if (product === 'city' || product === 'sos') params.set('product', product);
  params.set('section', 'drive');
  if (folder) params.set('folder', folder);
  if (asset) params.set('asset', asset);
  return '/workspace?' + params;
}
