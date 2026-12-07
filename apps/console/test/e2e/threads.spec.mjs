// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { createRequire } from 'node:module';
import { expect, test } from '@playwright/test';

const require = createRequire(import.meta.url);
const { api, startHarness } = require('../../../capabilities-service/dist/src/testing/harness.js');

test('City discussion uses the workspace shell and keeps posts and PARA links out of SOS', async ({ page }) => {
  const h = await startHarness({
    SYNAPSEDX_THREADS_PRODUCTS: 'city,sos',
    SYNAPSEDX_THREAD_MEDIA_KEY: '8a'.repeat(32),
  });
  try {
    const member = await api(h, '/v1/capabilities/workspaces/members/member-1', {
      method: 'PUT', token: 'admin-token', body: { productRoles: { city: ['manager'], sos: ['viewer'] } },
    });
    expect(member.status).toBe(200);
    await page.addInitScript(() => localStorage.setItem('synapsedx.console.session.v1', JSON.stringify({
      accessToken: 'member-token', refreshToken: '', obtainedAt: new Date().toISOString(),
    })));
    await page.route('**/v1/**', async route => {
      const url = new URL(route.request().url());
      if (url.pathname === '/v1/capabilities/workspaces/installed') {
        return route.fulfill({ json: { items: [{
          id: 'city-common', product: 'city', slug: 'city-common-workspace', name: 'City Common',
          audience: 'member', roles: ['manager'], version: 1, publishedVersion: 1, publishedAt: '2026-12-07T12:00:00Z', checksum: 'fixture', widgets: [],
        }] } });
      }
      await route.fulfill({ response: await route.fetch({ url: h.base + url.pathname + url.search }) });
    });

    await page.goto('/workspace?product=city&page=city-common-workspace&section=threads');
    await expect(page.getByRole('link', { name: 'Common workspace', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: /^(Thảo luận|Discussions)$/ })).toBeVisible();
    await page.getByRole('button', { name: /Viết bài|New post/ }).click();
    await page.getByRole('textbox', { name: /Tiêu đề|Title/ }).fill('Đồng bộ hiện trạng');
    await page.getByRole('textbox', { name: /Nội dung|Body/ }).fill('Kết quả kiểm tra hiện trường.');
    await page.getByRole('button', { name: /Đăng bài|Publish/ }).click();

    await expect(page.getByRole('heading', { name: 'Đồng bộ hiện trạng' })).toBeVisible();
    await page.getByRole('textbox', { name: /^(Bình luận|Comment)$/ }).fill('Đã nhận kết quả.');
    await page.getByRole('button', { name: /Gửi bình luận|Send comment/ }).click();
    await expect(page.getByText('Đã nhận kết quả.', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: /Tham chiếu PARA|PARA references/ }).click();
    await page.getByRole('combobox', { name: /Thư mục PARA|PARA folder/ }).selectOption('res:library');
    await page.getByRole('button', { name: /Thêm tham chiếu|Add reference/ }).click();
    await page.getByRole('button', { name: /Tham chiếu PARA|PARA references/ }).click();
    await page.getByRole('link', { name: /Thư viện & Tài liệu Đào tạo/ }).click();
    await expect(page.getByRole('heading', { name: 'Đồng bộ hiện trạng' })).toBeVisible();
    await page.getByRole('button', { name: 'Di chuyển', exact: true }).click();
    const move = page.getByRole('dialog', { name: 'Di chuyển tài liệu' });
    await move.getByRole('button', { name: /^Lưu trữ/ }).click();
    await move.getByRole('button', { name: 'Di chuyển tài liệu', exact: true }).click();
    await expect(page).toHaveURL(/folder=root%3Aarchive/);
    await expect(page.getByRole('heading', { name: 'Đồng bộ hiện trạng' })).toBeVisible();
    await page.getByRole('link', { name: 'Mở thảo luận' }).click();
    await expect(page.getByText('Đã nhận kết quả.', { exact: true })).toBeVisible();

    await page.goto('/workspace?product=sos&page=sos-common-workspace&section=threads');
    await expect(page.getByRole('link', { name: 'Common workspace', exact: true })).toBeVisible();
    await expect(page.getByText(/Chưa có bài thảo luận|No discussions yet/)).toBeVisible();
    await expect(page.getByRole('button', { name: /Viết bài|New post/ })).toHaveCount(0);
    await expect(page.getByText('Đồng bộ hiện trạng')).toHaveCount(0);
  } finally {
    await h.close();
  }
});
