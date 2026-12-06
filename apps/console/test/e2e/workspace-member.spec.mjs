// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { test, expect } from '@playwright/test';

async function mockMember(page, organizationModules, admin = false) {
  await page.addInitScript(() => {
    localStorage.setItem('synapsedx.console.session.v1', JSON.stringify({
      accessToken: 'fixture', refreshToken: '', obtainedAt: new Date().toISOString(),
    }));
  });
  const assessments = [];
  const shares = Object.fromEntries(['org', 'city', 'sos'].map(target => [target, { version: 0, value: null }]));
  const rows = [{ id: 'task-1', title: 'Kiểm tra tủ điện', assignee: 'Đội điện', priority: 'normal',
    category: 'Hạ tầng', status: 'todo', slaBreached: true, currentLagHours: 50, createdAt: '2026-12-06T12:00:00Z' }];
  await page.route('**/v1/**', async route => {
    const path = new URL(route.request().url()).pathname;
    let json = { items: [], total: 0 };
    if (path.endsWith('/management/context')) {
      json = { user: { id: 'member-1', email: 'member@example.invalid' }, tenant: 'qa',
        roles: admin ? ['admin'] : ['member'], isOrganizationAdmin: admin, permissions: [] };
    } else if (path.endsWith('/workspaces/access')) {
      json = { products: [], productRoles: {}, modules: [], organizationModules, isOrganizationAdmin: false };
    } else if (path.endsWith('/hpdi/shares')) {
      if (route.request().method() === 'PUT') {
        const { target, assessmentId } = route.request().postDataJSON();
        const record = assessments.find(item => item.id === assessmentId);
        const value = record ? { assessmentId, period: record.period, scope: record.scope, methodVersion: record.methodVersion,
          scores: record.scores, sharedAt: '2026-12-06T12:00:00Z' } : null;
        shares[target] = { version: shares[target].version + 1, value };
        return route.fulfill({ json: { value } });
      }
      json = { shares };
    } else if (path.endsWith('/dss/hpdi')) {
      json = { assessment: shares.org.value };
    } else if (path.endsWith('/dss/extract-tasks')) {
      json = { model: 'fixture', tasks: [{ title: 'Đo mực nước', priority: 3, quote: 'Đo mực nước ở hố ga A' }] };
    } else if (path.endsWith('/dss/resource-suggestions')) {
      const { demands, resources } = route.request().postDataJSON();
      json = { algorithm: 'grasp', seed: 42, assignedCount: demands.length, demandCount: demands.length,
        assignments: demands.map(item => ({ demandId: item.id, resourceId: resources[0].id })),
        resourceUsage: [{ resourceId: resources[0].id, used: demands.length, capacity: resources[0].capacity }], unassigned: [] };
    } else if (path.endsWith('/hpdi/assessments')) {
      if (route.request().method() === 'POST') {
        const saved = { ...route.request().postDataJSON(), id: 'hpdi-1', createdBy: 'member-1',
          createdAt: '2026-12-06T12:00:00Z', methodVersion: 'dx-os-ch2-v1', scores: [28, 24, 24, 24] };
        assessments.push(saved);
        return route.fulfill({ status: 201, json: saved });
      }
      json = { items: assessments, total: assessments.length, permissions: { canSave: true } };
    } else if (path.endsWith('/dss/executive')) {
      json = { activeSource: { id: 'tasks', label: 'Công việc thử nghiệm' }, items: rows, availableDatasets: [],
        permissions: { canClosePeriod: false }, generatedAt: new Date().toISOString(), days: 30, slaHours: 48,
        lagging: { totalReceived: 8, completionRatePct: 50, avgCycleHours: null, slaMetPct: null, trustScorePct: null },
        leading: { pendingApprovals: 1, backlogCount: 1, overdueCount: 1, backlogRatePct: 10, runningProcesses: 0, avgOpenLagHours: 50 },
        maturity: { level: 1, nextPeriodForecast: null, trendDeltaPct: null }, timeSeries: [], byPriority: [], byCategory: [], workloadByAssignee: [],
        facets: { assignees: [], priorities: [], categories: [], statuses: [] },
        sovereignty: { structuredCount: 1, unstructuredCount: 0, legalSnapshotsCount: 0, qualityRunsTotal: 0, qualityRunsPassed: 0 } };
    }
    await route.fulfill({ json });
  });
}

test('admin customizes HPDI in the control plane and shares a read-only radar into DSS', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockMember(page, ['tasks', 'reports'], true);
  await page.goto('/admin/hpdi');
  await expect(page.getByRole('heading', { name: 'Quản trị đánh giá HPDI', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Cấu hình và chấm DTI', exact: true }).click();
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
  await page.getByRole('button', { name: 'Chia sẻ hồ sơ vào DSS đã chọn' }).click();
  await expect(page.getByText('Đã chia sẻ kết quả vào DSS.')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Cấu hình và chấm DTI', exact: true }).click();
  await expect(sections.first().getByLabel('Điểm đạt', { exact: true })).toHaveValue('8');
  await page.goto('/workspace?section=dss');
  await expect(page.getByRole('heading', { name: 'Điều hành DSS', exact: true })).toBeVisible();
  await expect(page.getByRole('img', { name: /Radar tỷ trọng HPDI, H 28%, P 24%, D 24%, I 24%/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cấu hình và chấm DTI' })).toHaveCount(0);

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

test('DSS combines selected structured tasks and reviewed LLM suggestions in resource allocation', async ({ page }) => {
  await mockMember(page, ['reports']);
  await page.goto('/workspace?section=dss');
  await expect(page.getByRole('heading', { name: 'Gợi ý xử lý và phân bổ công việc' })).toBeVisible();
  await page.getByText('Trích công việc từ nội dung phi cấu trúc', { exact: true }).click();
  await page.getByLabel('Biên bản, yêu cầu hoặc nhật ký').fill('Đo mực nước ở hố ga A');
  await page.getByRole('button', { name: 'Trích xuất bằng mô hình SynapseOne' }).click();
  await expect(page.getByRole('blockquote').filter({ hasText: 'Đo mực nước ở hố ga A' })).toBeVisible();
  await page.getByRole('button', { name: 'Thêm vào phương án' }).click();
  await page.getByText('Phân bổ nguồn lực bằng GRASP', { exact: true }).click();
  await page.getByRole('button', { name: 'Thêm nguồn lực', exact: true }).click();
  await page.getByLabel('Tên hoặc mã nguồn lực').fill('Đội điện');
  await page.getByLabel('Số việc đồng thời').fill('2');
  await page.getByRole('button', { name: 'Chạy gợi ý phân bổ' }).click();
  await expect(page.getByText('Đã gợi ý 2/2 việc · GRASP')).toBeVisible();
  await expect(page.getByText('Đo mực nước → Đội điện')).toBeVisible();
});
