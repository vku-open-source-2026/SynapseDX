// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { test, expect } from '@playwright/test';

for (const [product, name, steps, photos] of [
  ['city', 'SynapseCity', ['Tình nguyện viên', 'Kỹ thuật viên', 'Điều hành viên', 'Quản lý', 'Quản trị viên'], 3],
  ['sos', 'SynapseCity SOS', ['Tình nguyện viên', 'Lực lượng ứng cứu', 'Điều hành viên', 'Quản lý', 'Quản trị viên'], 4],
]) {
  test(`${name} wiki is public and has bilingual guides and screenshots for all roles`, async ({ page }) => {
    await page.goto(`/wiki/${product}?lang=vi`);
    await expect(page).toHaveURL(new RegExp(`/wiki/${product}\\b`));
    await expect(page.locator('html')).toHaveAttribute('lang', 'vi');
    await expect(page.getByRole('heading', { level: 1, name: `Hướng dẫn sử dụng ${name}`, exact: true })).toBeVisible();
    await expect(page).toHaveTitle(`Hướng dẫn sử dụng ${name}`);
    await expect(page.getByRole('heading', { level: 2, name: 'Khách và người xem', exact: true })).toBeVisible();
    for (const role of steps) await expect(page.getByRole('heading', { level: 2, name: role, exact: true })).toBeVisible();
    const figures = page.locator('figure img');
    await expect(figures).toHaveCount(photos);
    for (const img of await figures.all()) {
      await img.scrollIntoViewIfNeeded();
      await expect.poll(() => img.evaluate(node => node.naturalWidth)).toBe(1360);
      await expect(img).toHaveAttribute('src', /-vi\.webp$/);
    }
    await page.getByRole('button', { name: 'Switch to English' }).last().click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('heading', { level: 1, name: `${name} user guide`, exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'Administrator', exact: true })).toBeVisible();
    for (const img of await figures.all()) {
      await img.scrollIntoViewIfNeeded();
      await expect(img).toHaveAttribute('src', /-en\.webp$/);
      await expect.poll(() => img.evaluate(node => node.naturalWidth)).toBe(1360);
    }
  });
}

test('switching workspace language translates the product page and leaves record text untouched', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('synapsedx.lang', 'vi');
    localStorage.setItem('synapsedx.console.session.v1', JSON.stringify({
      accessToken: 'wiki-fixture', obtainedAt: new Date().toISOString(),
    }));
  });
  await page.route('**/v1/**', async route => {
    const path = new URL(route.request().url()).pathname;
    let json = {items: [], total: 0};
    if (path.endsWith('/management/context')) json = {
      user: {id: 'viewer', displayName: 'Test viewer'}, tenant: 'qa',
      roles: ['member'], permissions: [], isOrganizationAdmin: false,
    };
    if (path.endsWith('/workspaces/access')) json = {
      products: ['city', 'sos'], productRoles: {city: ['manager'], sos: ['manager']},
      modules: ['workspace'], organizationModules: [], isOrganizationAdmin: false,
    };
    if (path.endsWith('/workspaces/installed')) json = {items: [{
      id: 'fixture-city', product: 'city', slug: 'city-incident-desk', name: 'City incident desk',
      roles: ['manager'], audience: 'member', version: 1, publishedVersion: 1,
      publishedAt: '2026-12-01T00:00:00Z', checksum: 'fixture',
      widgets: [
        {id: 'incidents', title: 'Incident queue', type: 'table', resource: 'sampleRecords', columns: ['title', 'status'], onLoad: 'load-incidents'},
        {id: 'load-incidents', title: 'Load incidents', type: 'action', operation: {kind: 'query', source: 'sampleRecords', target: 'incidents', actions: [], inputs: [], mappings: [], javascript: ''}},
      ],
    }], total: 1};
    if (path.endsWith('/widgets/incidents/data')) json = {
      type: 'table', items: [{id: 'issue-1', title: 'Original database text', status: 'reported'}], total: 1,
    };
    await route.fulfill({json});
  });
  await page.goto('/workspace?product=city&page=city-incident-desk');
  await expect(page.getByRole('navigation', {name: 'Điều hướng ứng dụng'}).getByRole('link', {name: 'Bàn xử lý sự cố', exact: true})).toBeVisible();
  await expect(page.getByText('Hàng đợi sự cố', {exact: true})).toBeVisible();
  await expect(page.getByText('Original database text', {exact: true})).toBeVisible();
  await expect(page.getByRole('link', {name: 'Wiki hướng dẫn'})).toHaveAttribute('href', '/wiki/city');
  await page.getByRole('button', {name: 'Switch to English'}).click();
  await expect(page.getByRole('navigation', {name: 'App navigation'}).getByRole('link', {name: 'Incident desk', exact: true})).toBeVisible();
  await expect(page.getByText('Incident queue', {exact: true})).toBeVisible();
  await expect(page.getByText('Original database text', {exact: true})).toBeVisible();
});
