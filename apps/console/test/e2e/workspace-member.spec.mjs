// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { test, expect } from '@playwright/test';

async function mockMember(page, organizationModules) {
  await page.addInitScript(() => {
    localStorage.setItem('synapsedx.console.session.v1', JSON.stringify({
      accessToken: 'fixture', refreshToken: '', obtainedAt: new Date().toISOString(),
    }));
  });
  await page.route('**/v1/**', async route => {
    const path = new URL(route.request().url()).pathname;
    let json = { items: [], total: 0 };
    if (path.endsWith('/management/context')) {
      json = { user: { id: 'member-1', email: 'member@example.invalid' }, tenant: 'qa',
        roles: ['member'], isOrganizationAdmin: false, permissions: [] };
    } else if (path.endsWith('/workspaces/access')) {
      json = { products: [], productRoles: {}, modules: [], organizationModules, isOrganizationAdmin: false };
    } else if (path.endsWith('/dss/executive')) {
      json = { activeSource: { id: 'tasks', label: 'Công việc thử nghiệm' },
        lagging: { totalReceived: 8, completionRatePct: 50 }, leading: { pendingApprovals: 1 } };
    }
    await route.fulfill({ json });
  });
}

test('member opens Radar from the workspace shell and keeps their draft through Back and reload', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockMember(page, ['tasks', 'reports']);
  await page.goto('/workspace');
  await expect(page.getByRole('heading', { name: 'Trang chủ', exact: true })).toBeVisible();
  await expect(page.getByRole('navigation')).toHaveCount(0);
  await page.getByRole('button', { name: 'Open navigation' }).click();
  const nav = page.getByRole('navigation', { name: 'App navigation' });
  await expect(nav.getByRole('link', { name: 'Điều hành DSS', exact: true })).toBeVisible();
  await nav.getByRole('link', { name: 'Radar HPDI', exact: true }).click();
  await expect(page).toHaveURL(/[?&]section=hpdi/);
  await expect(page.getByRole('heading', { name: 'Radar HPDI', exact: true })).toBeVisible();
  await expect(page.locator('header').getByText('Radar HPDI', { exact: true })).toBeVisible();
  await expect(page.getByRole('navigation')).toHaveCount(0);
  await expect(page.getByText('Công việc thử nghiệm', { exact: true })).toBeVisible();
  const sections = page.locator('fieldset');
  for (let i = 0; i < 3; i++) {
    await sections.nth(i).getByLabel('Điểm đạt', { exact: true }).fill('8');
    await sections.nth(i).getByLabel('Điểm tối đa', { exact: true }).fill('10');
    await sections.nth(i).getByRole('combobox').selectOption('1');
  }
  await expect(page.getByRole('status')).toContainText('3/3');
  await page.getByRole('link', { name: 'Xem kết quả HPDI', exact: true }).click();
  await expect(page.getByRole('img', { name: /Radar tỷ trọng HPDI, H 28%, P 24%, D 24%, I 24%/ })).toBeInViewport();
  await page.reload();
  await expect(sections.first().getByLabel('Điểm đạt', { exact: true })).toHaveValue('8');
  await page.goto('/workspace');
  await page.goBack();
  await expect(sections.first().getByLabel('Điểm đạt', { exact: true })).toHaveValue('8');
});

test('an organization section outside a member grant shows a clear unavailable state', async ({ page }) => {
  await mockMember(page, ['tasks']);
  const reportRequests = [];
  page.on('request', request => {
    if (new URL(request.url()).pathname.endsWith('/dss/executive')) reportRequests.push(request.url());
  });
  await page.goto('/workspace?section=hpdi');
  await expect(page.getByText('Không thể mở mục này')).toBeVisible();
  const nav = page.getByRole('navigation', { name: 'App navigation' });
  await expect(nav.getByRole('link', { name: 'Radar HPDI', exact: true })).toHaveCount(0);
  await expect(nav.getByRole('link', { name: 'Tasks', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Về trang chủ', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Trang chủ', exact: true })).toBeVisible();
  expect(reportRequests).toEqual([]);
});
