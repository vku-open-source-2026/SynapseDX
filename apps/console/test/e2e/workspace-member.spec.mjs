// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { test, expect } from '@playwright/test';

async function mockMember(page, organizationModules) {
  await page.addInitScript(() => {
    localStorage.setItem('synapsedx.console.session.v1', JSON.stringify({
      accessToken: 'fixture', refreshToken: '', obtainedAt: new Date().toISOString(),
    }));
  });
  const assessments = [];
  await page.route('**/v1/**', async route => {
    const path = new URL(route.request().url()).pathname;
    let json = { items: [], total: 0 };
    if (path.endsWith('/management/context')) {
      json = { user: { id: 'member-1', email: 'member@example.invalid' }, tenant: 'qa',
        roles: ['member'], isOrganizationAdmin: false, permissions: [] };
    } else if (path.endsWith('/workspaces/access')) {
      json = { products: [], productRoles: {}, modules: [], organizationModules, isOrganizationAdmin: false };
    } else if (path.endsWith('/hpdi/assessments')) {
      if (route.request().method() === 'POST') {
        const saved = { ...route.request().postDataJSON(), id: 'hpdi-1', createdBy: 'member-1',
          createdAt: '2026-12-06T12:00:00Z', methodVersion: 'dx-os-ch2-v1', scores: [28, 24, 24, 24] };
        assessments.push(saved);
        return route.fulfill({ status: 201, json: saved });
      }
      json = { items: assessments, total: assessments.length, permissions: { canSave: true } };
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
  await page.getByLabel('Bộ tiêu chí DTI').selectOption('sme');
  await page.getByLabel('Kỳ đánh giá').fill('2026-12');
  await page.getByLabel('Ngành hoặc lĩnh vực').fill('Bán lẻ');
  await page.getByLabel('Phạm vi tổ chức hoặc luồng việc').fill('Xử lý đơn hàng');
  await page.getByLabel('Mã, liên kết hoặc phiên bản bảng điểm DTI').fill('DTI-2026-12');
  const sections = page.locator('fieldset');
  for (let i = 0; i < 3; i++) {
    await sections.nth(i).getByLabel('Mã tiêu chí và nội dung').fill(['2.2 Tự động hóa', '2.3 Dashboard', '7.2 Dự báo'][i]);
    await sections.nth(i).getByLabel('Điểm đạt', { exact: true }).fill('8');
    await sections.nth(i).getByLabel('Điểm tối đa', { exact: true }).fill('10');
    await sections.nth(i).getByLabel('Hệ số thực chứng').selectOption('1');
    await sections.nth(i).getByLabel('Bằng chứng và lý do chọn hệ số').fill('Nhật ký vận hành ' + (i + 1));
  }
  await expect(page.getByText('3/3 trục đã có điểm và bằng chứng')).toBeVisible();
  await page.getByRole('link', { name: 'Xem kết quả HPDI', exact: true }).click();
  await expect(page.getByRole('img', { name: /Radar tỷ trọng HPDI, H 28%, P 24%, D 24%, I 24%/ })).toBeInViewport();
  await page.getByRole('button', { name: 'Lưu hồ sơ cho tổ chức' }).click();
  await expect(page.getByText('Đã lưu hồ sơ kỳ 2026-12.')).toBeVisible();
  await page.getByText('2026-12 · Xử lý đơn hàng · H 28%').click();
  await expect(page.getByText('Nhật ký vận hành 1').last()).toBeVisible();
  await page.reload();
  await expect(sections.first().getByLabel('Điểm đạt', { exact: true })).toHaveValue('8');
  await page.goto('/workspace');
  await page.goBack();
  await expect(sections.first().getByLabel('Điểm đạt', { exact: true })).toHaveValue('8');
  await page.getByRole('button', { name: 'Khảo sát nhanh', exact: true }).click();
  await sections.nth(0).getByRole('radio').nth(2).check();
  await sections.nth(1).getByRole('radio').nth(1).check();
  await sections.nth(2).getByRole('radio').nth(1).check();
  await expect(page.getByRole('img', { name: 'Radar tỷ trọng HPDI, H 60%, P 20%, D 10%, I 10%' })).toBeVisible();
  await expect(page.getByText('Mức 2 · Rời rạc')).toBeVisible();
  await page.getByRole('button', { name: 'Đánh giá theo DTI', exact: true }).click();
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

test('DSS opens inside the member workspace and reloads data for the selected product', async ({ page }) => {
  await mockMember(page, ['reports']);
  await page.route('**/v1/capabilities/workspaces/access', route => route.fulfill({ json: {
    products: ['city', 'sos'], productRoles: { city: ['viewer'], sos: ['viewer'] },
    modules: ['reports'], organizationModules: ['reports'], isOrganizationAdmin: false,
  } }));
  const scopes = [];
  await page.route('**/v1/capabilities/dss/executive*', route => {
    const scope = route.request().headers()['x-workspace-app'] || 'org';
    scopes.push(scope);
    const received = { org: 8, city: 4, sos: 2 }[scope];
    return route.fulfill({ json: {
      activeSource: { id: 'tasks', label: 'Công việc ' + scope }, availableDatasets: [],
      permissions: { canClosePeriod: false }, generatedAt: new Date().toISOString(), days: 30, slaHours: 48,
      previewFingerprint: 'a'.repeat(64),
      lagging: { totalReceived: received, completedCount: 0, completionRatePct: 0, avgCycleHours: null, slaMetPct: null, trustScorePct: null },
      leading: { backlogCount: received, backlogRatePct: 100, overdueCount: 0, pendingApprovals: 0, runningProcesses: 0, avgOpenLagHours: null },
      maturity: { level: 1, nextPeriodForecast: null, trendDeltaPct: null }, timeSeries: [],
      byPriority: [], byCategory: [], workloadByAssignee: [], items: [],
      facets: { assignees: [], priorities: [], categories: [], statuses: [] },
      sovereignty: { structuredCount: 0, unstructuredCount: 0, openFormatResourcesPct: null, nonOpenFormatResourcesCount: 0, wormLockedCount: 0, legalSnapshotsCount: 0, qualityRunsTotal: 0, qualityRunsPassed: 0, trustScorePct: null },
    } });
  });
  await page.goto('/workspace');
  const summary = page.getByRole('region', { name: 'Tổng quan điều hành' });
  await expect(summary).toContainText('Công việc org');
  await summary.getByRole('link', { name: 'Mở bảng điều hành DSS' }).click();
  await expect(page.getByRole('heading', { name: 'Điều hành DSS', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Chốt kỳ', exact: true })).toHaveCount(0);
  for (const scope of ['city', 'sos']) {
    await page.goto('/workspace?product=' + scope);
    await page.getByRole('navigation', { name: 'App navigation' }).getByRole('link', { name: 'Điều hành DSS' }).click();
    await expect(page).toHaveURL(new RegExp('product=' + scope + '.*section=dss'));
    await expect(page.getByRole('heading', { name: 'Điều hành DSS', exact: true })).toBeVisible();
    await expect.poll(() => scopes.at(-1)).toBe(scope);
    await expect(page.getByRole('heading', { name: 'Bản xem trước chốt kỳ' })).toHaveCount(0);
  }
});
