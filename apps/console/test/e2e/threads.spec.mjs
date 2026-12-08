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
    await page.addInitScript(() => {
      localStorage.setItem('synapsedx.lang', 'en');
      localStorage.setItem('synapsedx.console.session.v1', JSON.stringify({
        accessToken: 'member-token', refreshToken: '', obtainedAt: new Date().toISOString(),
      }));
    });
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
    await page.getByRole('button', { name: 'Move', exact: true }).click();
    const move = page.getByRole('dialog', { name: 'Di chuyển tài liệu' });
    await move.getByRole('button', { name: /^Lưu trữ/ }).click();
    await move.getByRole('button', { name: 'Di chuyển tài liệu', exact: true }).click();
    await expect(page).toHaveURL(/folder=root%3Aarchive/);
    await expect(page.getByRole('heading', { name: 'Đồng bộ hiện trạng' })).toBeVisible();
    await page.getByRole('link', { name: 'Open discussion', exact: true }).click();
    await expect(page.getByText('Đã nhận kết quả.', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: /^(Thảo luận|Discussions)$/ }).click();
    const search = page.getByRole('searchbox', { name: /Tìm thảo luận|Search discussions/ });
    await search.fill('kiem tra hien truong');
    await search.press('Enter');
    await expect(page.getByRole('link', { name: 'Đồng bộ hiện trạng', exact: true })).toBeVisible();
    await search.fill('da nhan ket qua');
    await search.press('Enter');
    await page.getByRole('button', { name: /^(Bình luận|Comments)$/ }).click();
    await page.getByRole('link', { name: /Mở bình luận trong|Open comment in/ }).click();
    await expect(page).toHaveURL(/comment=/);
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

test('sample discussions show photos and collapsible replies on desktop and mobile without live data calls', async ({ page }) => {
  const discussionRequests = [];
  let product = 'city';
  await page.addInitScript(() => localStorage.setItem('synapsedx.console.session.v1', JSON.stringify({
    accessToken: 'sample-viewer', refreshToken: '', obtainedAt: new Date().toISOString(),
  })));
  await page.route('**/v1/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/management/context')) return route.fulfill({ json: {
      user: { id: 'sample-user', email: 'workspace@example.invalid' }, tenant: 'qa', roles: ['member'],
    } });
    if (path.endsWith('/workspaces/access')) return route.fulfill({ json: {
      products: ['city', 'sos'], productRoles: { city: ['viewer'], sos: ['viewer'] },
      modules: [], organizationModules: [], threadProducts: ['city', 'sos'], isOrganizationAdmin: false,
    } });
    if (path.startsWith('/v1/capabilities/threads/')) {
      if (!path.endsWith('/access')) discussionRequests.push([route.request().method(), path]);
      else return route.fulfill({ json: { canWrite: true, canModerate: true, readOnly: false, tags: product === 'city' ?
        [{ id: 'reports', vi: 'Phản ánh', en: 'Service requests' }, { id: 'infrastructure', vi: 'Hạ tầng', en: 'Infrastructure' }] :
        [{ id: 'logistics', vi: 'Hậu cần', en: 'Logistics' }, { id: 'sitrep', vi: 'SITREP', en: 'SITREP' }] } });
    }
    return route.fulfill({ json: { items: [], total: 0 } });
  });

  await page.setViewportSize({ width: 1440, height: 950 });
  await page.goto('/workspace?product=city&page=city-common-workspace&section=threads&threadView=sample');
  await expect(page.getByText(/Dữ liệu mẫu|Sample data/)).toBeVisible();
  await expect(page.getByRole('button', { name: /Viết bài|New post/ })).toHaveCount(0);
  const pinned = page.getByRole('article').filter({ hasText: 'Lịch kiểm tra tủ điện và đèn chiếu sáng tuần này' });
  await expect(pinned.getByText(/Đã ghim|Pinned/)).toBeVisible();
  await expect(pinned.locator('img')).toHaveJSProperty('complete', true);
  expect(await pinned.locator('img').evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
  if (process.env.SYNAPSE_THREAD_VISUALS) await page.screenshot({ path: process.env.SYNAPSE_THREAD_VISUALS + '/city-feed.png' });
  await page.getByRole('button', { name: /Có cập nhật|Recently active/ }).click();
  await expect(page.getByRole('article').nth(1).getByRole('heading')).toHaveText('Gộp hai phản ánh trùng vị trí sau khi đã phân công?');
  await page.getByRole('button', { name: /Mới đăng|Newest/ }).click();
  await page.getByRole('button', { name: /^(Thu gọn|Compact)$/ }).click();
  await expect(pinned.getByText(/Đội Hạ tầng kiểm tra/)).toHaveCount(0);
  const count = pinned.getByRole('button', { name: /18 (hữu ích|helpful)/ });
  await count.click();
  await expect(pinned.getByRole('button', { name: /19 (hữu ích|helpful)/ })).toHaveAttribute('aria-pressed', 'true');
  await pinned.getByRole('link', { name: /3 (bình luận|comments)/ }).click();
  await page.getByRole('button', { name: /Mở ảnh 1|Open image 1/ }).click();
  const photoDialog = page.getByRole('dialog', { name: 'Lịch kiểm tra tủ điện và đèn chiếu sáng tuần này' });
  await expect(photoDialog.locator('img')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(photoDialog).toHaveCount(0);
  const reply = page.getByText(/Cảm ơn Duy\. Nhờ bạn cập nhật/);
  await expect(reply).toBeVisible();
  await page.getByRole('button', { name: /Thu gọn phản hồi|Collapse replies/ }).click();
  await expect(reply).toHaveCount(0);
  await page.getByRole('button', { name: /Hiện 1 phản hồi|Show 1 replies/ }).click();
  await expect(reply).toBeVisible();

  product = 'sos';
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/workspace?product=sos&page=sos-common-workspace&section=threads&threadView=sample');
  await expect(page.getByRole('link', { name: 'Kiểm đếm thiết bị liên lạc cho buổi diễn tập' })).toBeVisible();
  await expect(page.getByText('Lịch kiểm tra tủ điện và đèn chiếu sáng tuần này')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  if (process.env.SYNAPSE_THREAD_VISUALS) await page.screenshot({ path: process.env.SYNAPSE_THREAD_VISUALS + '/sos-mobile.png' });
  await page.getByRole('button', { name: /^(Lọc|Filters)$/ }).click();
  await page.getByRole('combobox', { name: /Loại bài|Post type/ }).selectOption('question');
  await expect(page.getByRole('article')).toHaveCount(1);
  await page.getByRole('link', { name: 'Cách cập nhật SITREP nếu hiện trường mất kết nối?' }).click();
  await expect(page.getByText(/Câu trả lời đã chọn|Accepted answer/)).toBeVisible();
  expect(discussionRequests).toEqual([]);
  await page.getByRole('button', { name: /Về dữ liệu thật|Return to live data/ }).click();
  await expect(page).not.toHaveURL(/threadView=sample/);
  await expect.poll(() => discussionRequests.length).toBeGreaterThan(0);
});
