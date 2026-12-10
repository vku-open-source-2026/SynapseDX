// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { test, expect } from '@playwright/test';

async function mockMember(page, organizationModules, admin = false, options = {}) {
  await page.addInitScript(() => {
    localStorage.setItem('synapsedx.lang', 'vi');
    localStorage.setItem('synapsedx.console.session.v1', JSON.stringify({
      accessToken: 'fixture', refreshToken: '', obtainedAt: new Date().toISOString(),
    }));
  });
  const assessments = [];
  const creates = [];
  const patches = [];
  const plans = [];
  const projectTasks = [{ id: 'task-1', title: 'Kiểm tra tủ điện', projectId: 'project-1', status: 'todo', version: 2, priority: 4 }];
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
    } else if (path.endsWith('/dss/sources')) {
      json = { tasks: { id: 'tasks', label: 'Công việc và dự án' }, demo: { id: 'dss-demo', label: 'Dữ liệu demo · Hạ tầng' },
        datasets: options.sourceFixture ? [
          { id: 'sos-emergency-events', name: 'SynapseCitySOS emergency events' },
          { id: 'city-assets', name: 'SynapseCity infrastructure assets' },
          { id: 'city-incidents', name: 'SynapseCity infrastructure incidents' },
          { id: 'city-ingest-jobs', name: 'SynapseCity ingest jobs' },
        ] : [] };
    } else if (path.endsWith('/project-tasks/decision-context')) {
      const projectId = new URL(route.request().url()).searchParams.get('projectId');
      const items = options.noProjects ? [] : projectTasks.filter(task => !projectId || task.projectId === projectId);
      json = {
        projects: options.noProjects ? [] : [{ id: 'project-1', name: 'Bảo trì hạ tầng' }], items,
        resources: [{ id: 'team-dien', name: 'Đội điện', activeCount: 1 }],
        permissions: { canWrite: options.readOnly !== true }, total: items.length,
      };
    } else if (path.endsWith('/projects/project-1/tasks') && route.request().method() === 'POST') {
      const body = route.request().postDataJSON();
      creates.push(body);
      const task = { id: 'task-intake', title: body.title, projectId: 'project-1', status: 'todo', version: 1, priority: body.decision.priority };
      projectTasks.push(task);
      return route.fulfill({ status: 201, json: { task, version: task.version } });
    } else if (path.endsWith('/project-tasks/task-intake') && route.request().method() === 'PATCH') {
      const body = route.request().postDataJSON();
      patches.push(body);
      const task = projectTasks.find(item => item.id === 'task-intake');
      if (options.conflict && patches.length === 1) {
        Object.assign(task, { assignee: 'Nhóm trực', version: task.version + 1 });
        return route.fulfill({ status: 409, json: { error: { code: 'version_conflict', message: 'Task changed' } } });
      }
      if (body.ifVersion !== task.version) {
        return route.fulfill({ status: 409, json: { error: { code: 'version_conflict', message: 'Task changed' } } });
      }
      Object.assign(task, { version: task.version + 1, assignee: body.assignee });
      json = { task, version: task.version };
    } else if (path.endsWith('/dss/extract-tasks')) {
      json = { model: 'fixture', tasks: [{ title: 'Đo mực nước', priority: 3, quote: 'Đo mực nước ở hố ga A' }] };
    } else if (path.endsWith('/dss/resource-suggestions')) {
      const { demands, resources, planId } = route.request().postDataJSON();
      plans.push({ planId, demands, resources });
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
      const query = new URL(route.request().url()).searchParams;
      const mock = options.sourceFixture && query.get('demo') === 'true';
      const incident = query.get('datasetId') === 'city-incidents';
      const emergency = query.get('datasetId') === 'sos-emergency-events';
      const activeSource = mock ? { id: 'dss-demo', label: 'Dữ liệu demo · Hạ tầng' }
        : incident ? { id: 'city-incidents', label: 'Sự cố hạ tầng · City' }
          : emergency ? { id: 'sos-emergency-events', label: 'Sự kiện khẩn cấp · SOS' }
          : { id: 'tasks', label: 'Công việc thử nghiệm' };
      json = { activeSource, items: rows, availableDatasets: [],
        ...(mock && { demoInputs: { hpdiScores: [37, 23, 24, 16], note: 'Biên bản mô phỏng.',
          resources: [{ id: 'demo-team', name: 'Đội diễn tập', skills: ['điện'], capacity: 2, available: true }] } }),
        permissions: { canClosePeriod: false }, generatedAt: new Date().toISOString(), days: 30, slaHours: 48,
        lagging: { totalReceived: 8, completionRatePct: 50, avgCycleHours: null, slaMetPct: null, trustScorePct: null },
        leading: { pendingApprovals: 1, backlogCount: 1, overdueCount: 1, backlogRatePct: 10, runningProcesses: 0, avgOpenLagHours: 50 },
        maturity: { level: 1, nextPeriodForecast: null, trendDeltaPct: null }, timeSeries: [], byPriority: [], byCategory: [], workloadByAssignee: [],
        facets: { assignees: [], priorities: [], categories: [], statuses: [] },
        sovereignty: { structuredCount: 1, unstructuredCount: 0, legalSnapshotsCount: 0, qualityRunsTotal: 0, qualityRunsPassed: 0 } };
    }
    await route.fulfill({ json });
  });
  return { creates, patches, plans };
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
  const nav = page.getByRole('navigation', { name: 'Điều hướng ứng dụng' });
  await expect(nav.getByRole('link', { name: 'Radar HPDI', exact: true })).toHaveCount(0);
  await expect(nav.getByRole('link', { name: 'Công việc', exact: true })).toBeVisible();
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
    await page.getByRole('navigation', { name: 'Điều hướng ứng dụng' }).getByRole('link', { name: 'Điều hành DSS' }).click();
    await expect(page).toHaveURL(new RegExp('product=' + scope + '.*section=dss'));
    await expect(page.getByRole('heading', { name: 'Điều hành DSS', exact: true })).toBeVisible();
    await expect.poll(() => scopes.at(-1)).toBe(scope);
    await expect(page.getByRole('heading', { name: 'Bản xem trước chốt kỳ' })).toHaveCount(0);
  }
});

test('DSS demo suggests allocation without writing canonical tasks', async ({ page }) => {
  const { creates, patches } = await mockMember(page, ['reports']);
  await page.goto('/workspace?section=dss&dssSource=demo');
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
  await expect(page.getByRole('heading', { name: 'Điều phối công việc dự án' })).toHaveCount(0);
  expect(creates).toHaveLength(0);
  expect(patches).toHaveLength(0);
});

test('DSS accepts reviewed intake and saves an explicitly confirmed, current assignment', async ({ page }) => {
  const { creates, patches, plans } = await mockMember(page, ['reports'], false, { conflict: true });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/workspace?section=dss');
  const desk = page.getByRole('region', { name: 'Điều phối công việc dự án' });
  await expect(desk).toBeVisible();
  await desk.getByLabel('Dự án điều phối').selectOption('project-1');
  const preview = desk.getByRole('button', { name: 'Xem phương án phân công' });
  await expect(preview).toBeDisabled();
  await expect(preview).toHaveAccessibleDescription('Chọn ít nhất một việc đang mở để lập phương án.');
  await desk.getByText('Tiếp nhận việc từ biên bản', { exact: true }).click();
  await desk.getByLabel('Biên bản, yêu cầu hoặc nhật ký').fill('Đo mực nước ở hố ga A');
  await desk.getByRole('button', { name: 'Trích việc từ biên bản' }).click();
  await expect(desk.getByRole('blockquote')).toHaveText('Đo mực nước ở hố ga A');
  expect(creates).toHaveLength(0);
  await desk.getByLabel('Tiêu đề công việc').fill('Đo mực nước tại hố ga A');
  await desk.getByRole('button', { name: 'Tạo công việc', exact: true }).click();
  await expect(desk.getByText('Đã tạo công việc Đo mực nước tại hố ga A')).toBeVisible();
  expect(creates).toHaveLength(1);
  expect(creates[0]).toMatchObject({
    title: 'Đo mực nước tại hố ga A',
    decision: { kind: 'llm-intake', priority: 3, quote: 'Đo mực nước ở hố ga A' },
  });
  await desk.getByRole('button', { name: 'Chọn việc vừa tạo' }).click();
  await expect(desk.getByRole('heading', { name: 'Chọn người và số suất' })).toBeFocused();
  await expect(desk.getByRole('checkbox', { name: 'Đo mực nước tại hố ga A', exact: true })).toBeChecked();
  await desk.getByRole('checkbox', { name: 'Đội điện', exact: true }).check();
  await expect(preview).toHaveAccessibleDescription('Nhập từ 1 đến 20 suất cho mỗi người đã chọn.');
  await desk.getByRole('spinbutton', { name: 'Số suất Đội điện' }).fill('1');
  await preview.click();
  const plan = desk.getByRole('region', { name: 'Phương án phân công' });
  await expect(plan.getByRole('heading', { name: 'Phương án phân công' })).toBeFocused();
  await expect(plan.getByText('Từ chưa phân công sang Đội điện')).toBeVisible();
  expect(patches).toHaveLength(0);
  const review = plan.getByRole('button', { name: 'Rà soát phân công' });
  await review.click();
  const confirm = plan.getByRole('region', { name: 'Xác nhận phân công' });
  await expect(confirm.getByRole('heading')).toBeFocused();
  await expect(confirm).toContainText('Giao Đo mực nước tại hố ga A cho Đội điện.');
  await expect(confirm.getByText('Áp dụng thay đổi này trong dự án Bảo trì hạ tầng.')).toBeVisible();
  await confirm.getByRole('button', { name: 'Quay lại' }).click();
  await expect(review).toBeFocused();
  expect(patches).toHaveLength(0);
  await review.click();
  await confirm.getByRole('button', { name: 'Lưu phân công' }).click();
  await expect(plan.getByRole('alert')).toHaveText('Công việc đã thay đổi. Tải lại để lập phương án mới.');
  expect(patches[0]).toMatchObject({ assignee: 'team-dien', ifVersion: 1, decision: { kind: 'grasp-assignment' } });
  await plan.getByRole('button', { name: 'Tải việc mới nhất để lập lại phương án' }).click();
  await expect(plan).toHaveCount(0);
  await desk.getByRole('button', { name: 'Xem phương án phân công' }).click();
  await expect(plan.getByText('Từ Nhóm trực sang Đội điện')).toBeVisible();
  await plan.getByRole('button', { name: 'Rà soát phân công' }).click();
  await confirm.getByRole('button', { name: 'Lưu phân công' }).click();
  await expect(plan.getByText('Đã lưu phân công')).toBeVisible();
  expect(patches[1]).toMatchObject({ assignee: 'team-dien', ifVersion: 2, decision: { kind: 'grasp-assignment' } });
  expect(patches.map(patch => patch.decision.planId)).toEqual(plans.map(plan => plan.planId));
  expect(patches[1].decision.planId).not.toBe(patches[0].decision.planId);
});

test('DSS read-only role can preview a plan without task creation or assignment buttons', async ({ page }) => {
  const { creates, patches } = await mockMember(page, ['reports'], false, { readOnly: true });
  await page.goto('/workspace?section=dss');
  const desk = page.getByRole('region', { name: 'Điều phối công việc dự án' });
  await desk.getByLabel('Dự án điều phối').selectOption('project-1');
  await expect(desk.getByText('Quyền hiện tại cho phép xem công việc và lập phương án.')).toBeVisible();
  await desk.getByText('Tiếp nhận việc từ biên bản', { exact: true }).click();
  await desk.getByLabel('Biên bản, yêu cầu hoặc nhật ký').fill('Đo mực nước ở hố ga A');
  await desk.getByRole('button', { name: 'Trích việc từ biên bản' }).click();
  await expect(desk.getByRole('blockquote')).toBeVisible();
  await expect(desk.getByRole('button', { name: 'Tạo công việc', exact: true })).toHaveCount(0);
  await desk.getByRole('checkbox', { name: 'Kiểm tra tủ điện', exact: true }).check();
  await desk.getByRole('checkbox', { name: 'Đội điện', exact: true }).check();
  await desk.getByRole('spinbutton', { name: 'Số suất Đội điện' }).fill('1');
  await desk.getByRole('button', { name: 'Xem phương án phân công' }).click();
  const plan = desk.getByRole('region', { name: 'Phương án phân công' });
  await expect(plan.getByText('Từ chưa phân công sang Đội điện')).toBeVisible();
  await expect(plan.getByRole('button', { name: 'Rà soát phân công' })).toHaveCount(0);
  expect(creates).toHaveLength(0);
  expect(patches).toHaveLength(0);
});

test('organization DSS directs dispatchers to an installed Common task board when projects are app-scoped', async ({ page }) => {
  await mockMember(page, ['reports'], false, { noProjects: true });
  await page.route('**/v1/capabilities/workspaces/access', route => route.fulfill({ json: {
    products: ['city'], productRoles: { city: ['technician'] },
    modules: ['tasks', 'reports'], organizationModules: ['reports'], isOrganizationAdmin: false,
  } }));
  await page.route('**/v1/capabilities/workspaces/installed', route => route.fulfill({ json: {
    items: [{
      id: 'city-common', product: 'city', slug: 'city-common-workspace', name: 'City Common',
      audience: 'member', roles: ['technician'], version: 1, publishedVersion: 1,
      publishedAt: '2026-12-06T12:00:00Z', checksum: 'test',
      widgets: [{
        type: 'kanban', id: 'board', title: 'Bảng công việc',
        resource: 'commonTasks', section: 'tasks', columns: ['title', 'status'], groupBy: 'status', groups: ['todo', 'doing', 'done'],
      }],
    }], total: 1,
  } }));
  await page.goto('/workspace?section=dss');
  const desk = page.getByRole('region', { name: 'Điều phối công việc dự án' });
  await expect(desk.getByText('Phạm vi này chưa có dự án đang hoạt động.')).toBeVisible();
  const link = desk.getByRole('link', { name: 'Công việc SynapseCity' });
  await expect(link).toHaveAttribute('href', /product=city.*page=city-common-workspace.*section=tasks/);
  await expect(desk.getByRole('link', { name: 'Công việc SynapseCity SOS' })).toHaveCount(0);
});


test('DSS switches directly from demo to an authorized dataset and preserves the source on reload', async ({ page }) => {
  await mockMember(page, ['reports', 'drive'], false, { sourceFixture: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/workspace?section=dss&dssSource=demo');
  const source = page.getByLabel('Nguồn dữ liệu DSS');
  await expect(source).toHaveValue(':demo');
  await expect(page.getByRole('img', { name: /H 37%, P 23%, D 24%, I 16%/ })).toBeVisible();
  await page.getByText('Phân bổ nguồn lực bằng GRASP', { exact: true }).click();
  await expect(page.getByLabel('Tên hoặc mã nguồn lực')).toHaveValue('Đội diễn tập');
  const optionValues = ['tasks', 'city-incidents', 'sos-emergency-events', ':demo'];
  expect(await source.locator('option').evaluateAll(options => options.map(option => option.value))).toEqual(optionValues);
  await source.selectOption('city-incidents');
  await expect(page).toHaveURL(/dssDataset=city-incidents/);
  await expect(page.getByText('Quản trị viên chưa chia sẻ đánh giá HPDI cho phạm vi này.')).toBeVisible();
  await expect(page.getByRole('img', { name: /H 37%, P 23%, D 24%, I 16%/ })).toHaveCount(0);
  await page.reload();
  await expect(source).toHaveValue('city-incidents');
  await expect(page.getByText('Đang xem Sự cố hạ tầng · City')).toBeVisible();
  await source.selectOption('sos-emergency-events');
  await expect(page.getByText('Đang xem Sự kiện khẩn cấp · SOS')).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 900 });
  const navigation = page.getByRole('navigation', { name: 'Điều hướng ứng dụng' });
  await navigation.getByRole('link', { name: 'Trang chủ', exact: true }).click();
  await navigation.getByRole('link', { name: 'Điều hành DSS', exact: true }).click();
  await expect(source).toHaveValue('sos-emergency-events');
  await expect(page.getByText('Đang xem Sự kiện khẩn cấp · SOS')).toBeVisible();
  expect(await source.locator('option').evaluateAll(options => options.map(option => option.value))).toEqual(optionValues);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/workspace?section=dss&dssSource=live&dssDataset=city-assets');
  await expect(source).toHaveValue('tasks');
  await expect(page.getByText('Nguồn đã lưu không còn trong danh sách. Đang xem Công việc và dự án.')).toBeVisible();
  expect(await page.locator('html').evaluate(node => node.scrollWidth)).toBeLessThanOrEqual(390);
});

test('PARA Agent answers for the active folder and opens a cited document', async ({ page }) => {
  await mockMember(page, ['drive']);
  const folder = { id: 'demo-folder', para: 'resources', source: 'custom', name: 'Tài liệu mô phỏng', count: 1 };
  const doc = { id: 'notice', kind: 'file', para: 'resources', paraNodeId: folder.id, title: 'Nhat-ky.md',
    contentType: 'text/markdown', downloadable: true, size: 30 };
  await page.route('**/v1/capabilities/para/tree?*', route => route.fulfill({ json: {
    nodes: [folder], items: [doc], total: 1, byKind: { file: 1 },
    counts: { all: 1, projects: 0, areas: 0, resources: 1, archive: 0 },
    permissions: { manageFolders: false, upload: false },
  } }));
  await page.route('**/v1/capabilities/para/assistant', route => {
    expect(route.request().postDataJSON()).toEqual({ folderId: 'demo-folder', question: 'Tuyến nào cần xác minh?' });
    return route.fulfill({ json: {
      answer: 'Xác minh tuyến khu Bắc. [1]', generator: 'llm', model: 'fixture',
      citations: [{ kind: 'file', id: 'notice', folderId: 'demo-folder', title: 'Nhat-ky.md', index: 1 }],
    } });
  });
  await page.goto('/workspace?section=drive&folder=demo-folder');
  await page.getByText('Hỏi Agent PARA', { exact: true }).click();
  await page.getByLabel('Hỏi trong thư mục này và các thư mục con').fill('Tuyến nào cần xác minh?');
  await page.getByRole('button', { name: 'Gửi câu hỏi' }).click();
  await expect(page.getByText('Xác minh tuyến khu Bắc. [1]')).toBeVisible();
  await page.getByRole('link', { name: '[1] Nhat-ky.md', exact: true }).click();
  await expect(page).toHaveURL(/asset=file(?:%3A|:)notice/);
  await expect(page.getByRole('heading', { name: 'Nhat-ky.md', exact: true })).toBeVisible();
});

for (const admin of [false, true]) {
  test(`the PARA workflow opens in the workspace for ${admin ? 'admins' : 'members'}`, async ({ page }) => {
    await mockMember(page, ['drive'], admin);
    if (!admin) await page.setViewportSize({ width: 390, height: 844 });
    const nodes = [
      { id: 'root:areas', para: 'areas', source: 'system', name: 'Vận hành', count: 0 },
      { id: 'root:resources', para: 'resources', source: 'system', name: 'Tài nguyên', count: 0 },
      { id: 'area:workflows', parentId: 'root:areas', para: 'areas', source: 'system', name: 'Thư viện workflow', count: 0, canDeposit: false },
    ];
    await page.route('**/v1/capabilities/para/tree?*', route => route.fulfill({ json: {
      nodes, items: [], total: 0, byKind: {},
      counts: { all: 0, projects: 0, areas: 0, resources: 0, archive: 0 },
      permissions: { manageFolders: true, upload: true },
    } }));
    const artifact = { id: 'workflow-fixture', name: 'Quy trình kiểm tra hiện trường', workflowId: 'one-flow',
      revision: 1, active: true, nodeCount: 1, credentialRedactions: [],
      updatedAt: '2026-12-06T09:00:00Z' };
    await page.route('**/v1/capabilities/para/workflows?*', route => route.fulfill({ json: {
      items: [artifact], total: 1,
    } }));
    await page.route('**/v1/capabilities/para/workflows/workflow-fixture', route => route.fulfill({ json: {
      ...artifact, description: 'Hướng dẫn kiểm tra hiện trường',
      nodes: [{ name: 'Tiếp nhận', type: 'n8n-nodes-base.manualTrigger' }],
      connections: {},
    } }));
    await page.goto('/workspace?section=drive');
    const folders = page.getByRole('list', { name: 'Thư mục con' });
    await folders.getByRole('link', { name: /Tài nguyên/ }).click();
    await expect(page.getByRole('heading', { name: 'Tài nguyên', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Thư viện workflow' })).toHaveCount(0);
    await page.goto('/workspace?section=drive');
    await folders.getByRole('link', { name: /Vận hành/ }).click();
    await folders.getByRole('link', { name: 'Thư viện workflow' }).click();
    await expect(page.getByRole('navigation', { name: 'Đường dẫn thư mục' })).toContainText('Vận hành');
    await expect(page.getByRole('heading', { name: 'Thư viện workflow' })).toBeVisible();
    const entry = page.getByRole('link', { name: /Quy trình kiểm tra hiện trường/ });
    await expect(entry).toBeVisible();
    await expect(page.getByRole('button', { name: 'Tải tệp lên' })).toHaveCount(0);
    if (!admin) expect(await page.locator('html').evaluate(node => node.scrollWidth)).toBeLessThanOrEqual(390);
    const administration = page.getByRole('link', { name: 'Quản trị', exact: true });
    if (admin) await expect(administration).toBeVisible();
    else await expect(administration).toHaveCount(0);
    await entry.click();
    await expect(page).toHaveURL(url => url.pathname === '/workspace' && url.searchParams.get('asset') === 'workflow:workflow-fixture');
    const workflowTitle = page.getByRole('heading', { name: 'Quy trình kiểm tra hiện trường' });
    await expect(workflowTitle).toBeVisible();
    await expect(page.getByText('Hướng dẫn kiểm tra hiện trường')).toBeVisible();
    await expect(page.getByRole('button', { name: /workflow JSON|Run workflow/i })).toHaveCount(0);
    await page.reload();
    await expect(workflowTitle).toBeVisible();
    await page.goBack();
    await expect(entry).toBeVisible();
  });
}


test('Monitor HPDI refreshes the organization assessment while the DSS source changes', async ({ page }) => {
  await mockMember(page, ['reports'], false, { sourceFixture: true });
  await page.clock.install();
  // Keep the shared assessment stable across requests during page startup.
  let scores = [40, 24, 24, 12];
  await page.route('**/v1/capabilities/dss/hpdi', route => route.fulfill({ json: {
    assessment: { assessmentId: 'assessment-1', period: '2026-12', scope: 'Tổ chức',
      methodVersion: 'synapsedx-operational-v1', sharedAt: '2026-12-06T12:00:00Z',
      scores },
  } }));
  await page.goto('/workspace?section=dss');
  await expect(page.getByRole('heading', { name: 'Monitor HPDI' })).toBeVisible();
  await expect(page.getByRole('img', { name: /H 40%, P 24%, D 24%, I 12%/ })).toBeVisible();
  const source = page.getByLabel('Nguồn dữ liệu DSS');
  await source.selectOption('city-incidents');
  await expect(page.getByText('Đang xem Sự cố hạ tầng · City')).toBeVisible();
  await expect(page.getByRole('img', { name: /H 40%, P 24%, D 24%, I 12%/ })).toBeVisible();

  scores = [38, 24, 24, 14];
  await page.clock.fastForward(61_000);
  await expect(page.getByRole('img', { name: /H 38%, P 24%, D 24%, I 14%/ })).toBeVisible();
  await expect(page.getByText(/Kiểm tra thành công lúc/)).toBeVisible();

  scores = [36, 24, 24, 16];
  await page.getByRole('button', { name: 'Cập nhật HPDI' }).click();
  await expect(page.getByRole('img', { name: /H 36%, P 24%, D 24%, I 16%/ })).toBeVisible();
  await source.selectOption(':demo');
  await expect(page.getByRole('img', { name: /H 37%, P 23%, D 24%, I 16%/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cập nhật HPDI' })).toHaveCount(0);
});

test('SOS response admin edits a generated allocation before sending it for approval', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await mockMember(page, ['drive'], true);
  await page.route('**/v1/capabilities/workspaces/access', route => route.fulfill({ json: {
    products: ['sos'], productRoles: { sos: ['admin'] }, modules: [], organizationModules: ['drive'], isOrganizationAdmin: true,
  } }));
  const event = { id: 'demo-case', title: 'Diễn tập ngập lụt', status: 'monitoring', training: true, version: 3,
    warning: { id: 'urn:ngsi-ld:HazardAlert:nchmf-fixture', title: 'Bản tin NCHMF', sent: '2026-12-01T08:00:00Z',
      sourceUrl: 'https://kttv.gov.vn/' } };
  let version = 0;
  let plan;
  const generation = Promise.withResolvers();
  await page.route('**/v1/capabilities/workspaces/sos-response?*', route => route.fulfill({ json: { events: [event], nextOffset: null } }));
  await page.route('**/v1/capabilities/workspaces/sos-response/demo-case', route => route.fulfill({ json: {
    version, event, actor: 'member-1', plan, resources: [
      { id: 'crew', kind: 'personnel', name: 'Tổ diễn tập' },
      { id: 'backup-crew', kind: 'personnel', name: 'Tổ dự phòng' },
      { id: 'food', kind: 'food_supply', name: 'Gạo', quantity: 20, unit: 'kg' },
    ],
    people: [{ subject: 'peer', displayName: 'Chỉ huy', username: 'chi-huy' }],
  } }));
  await page.route('**/sos-response/demo-case/activate', route => {
    expect(route.request().postDataJSON()).toEqual({ version: 3 });
    event.status = 'active';
    event.version++;
    return route.fulfill({ json: { status: 'active' } });
  });
  await page.route('**/sos-response/demo-case/plan/generate', async route => {
    expect(route.request().postDataJSON().version).toBe(0);
    await generation.promise;
    version = 1;
    plan = { phase: 'draft', author: 'member-1', model: 'fixture-ai', title: 'Kế hoạch diễn tập', summary: 'Xác minh thông tin.',
      participantIds: [], tasks: [{ id: 'action-1', title: 'Phân công trực', description: 'Kiểm tra báo cáo', capability: 'personnel',
        priority: 'high', resourceId: 'crew' }] };
    return route.fulfill({ json: { version, plan } });
  });
  await page.route('**/sos-response/demo-case/plan/submit', route => {
    const input = route.request().postDataJSON();
    expect(input.version).toBe(1);
    expect(input.plan).toMatchObject({ title: 'Kế hoạch đã rà', participantIds: ['peer'], tasks: [{ resourceId: 'backup-crew' }] });
    version = 2;
    plan = { ...plan, ...input.plan, phase: 'review' };
    return route.fulfill({ json: { version, plan } });
  });
  await page.goto('/workspace?product=sos&section=response-ai&record=demo-case');
  await expect(page.getByRole('heading', { name: 'Quy trình ứng phó SOS' })).toBeVisible();
  await expect(page.getByText('Trước thiên tai', { exact: true })).toHaveAttribute('aria-current', 'step');
  await expect(page.getByRole('link', { name: 'Bản tin NCHMF' })).toBeVisible();
  await page.getByLabel('Lọc theo loại nguồn lực').selectOption('food_supply');
  await expect(page.getByRole('row', { name: /Gạo/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Tổ diễn tập/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Kích hoạt chiến dịch diễn tập' }).click();
  await expect(page.getByText('Trong thiên tai', { exact: true })).toHaveAttribute('aria-current', 'step');
  await page.getByRole('button', { name: 'Soạn kế hoạch ứng phó' }).click();
  try {
    const loading = page.getByRole('button', { name: 'Đang soạn kế hoạch…', exact: true });
    await expect(loading).toBeDisabled();
    await expect(loading).toHaveAttribute('aria-busy', 'true');
    await expect(loading).toHaveCSS('opacity', '1');
    await expect(loading.locator('svg[aria-hidden="true"]')).toHaveCSS('animation-name', 'spin');
  } finally {
    generation.resolve();
  }
  await expect(page.getByLabel('Nguồn lực trong kế hoạch')).toHaveValue('crew');
  await page.getByLabel('Nguồn lực trong kế hoạch').selectOption('backup-crew');
  await expect(page.getByText(/Nguồn lực trước khi chỉnh sửa · Tổ diễn tập/)).toBeVisible();
  await page.getByLabel('Tên kế hoạch').fill('Kế hoạch đã rà');
  await page.getByRole('checkbox', { name: 'Chỉ huy · @chi-huy', exact: true }).check();
  await page.getByRole('button', { name: 'Gửi duyệt kế hoạch' }).click();
  await expect(page.getByText('Đang chờ một quản trị viên khác duyệt.')).toBeVisible();
  await expect(page.getByText('Tổ dự phòng', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Mở nhóm chat SOS' })).toHaveCount(0);
});

test('SOS report shows processing through failed analysis and retry', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mockMember(page, ['drive'], true);
  await page.route('**/v1/capabilities/workspaces/access', route => route.fulfill({ json: {
    products: ['sos'], productRoles: { sos: ['admin'] }, modules: [], organizationModules: ['drive'], isOrganizationAdmin: true,
  } }));
  const event = { id: 'report-case', title: 'Diễn tập ngập lụt', status: 'active', training: true, version: 1 };
  const first = Promise.withResolvers();
  const retry = Promise.withResolvers();
  let version = 0;
  let report;
  await page.route('**/v1/capabilities/workspaces/sos-response?*', route => route.fulfill({ json: { events: [event], nextOffset: null } }));
  await page.route('**/v1/capabilities/workspaces/sos-response/report-case', route =>
    route.fulfill({ json: { version, event, report, actor: 'member-1', resources: [], people: [] } }));
  await page.route('**/sos-response/report-case/report/close', async route => {
    await first.promise;
    event.status = 'resolved';
    version = 1;
    report = { phase: 'awaiting_ai', author: 'member-1', summary: '', recommendations: [], damage: {},
      sources: [], dispatch: { total: 0, complete: 0 } };
    return route.fulfill({ status: 503, json: { error: { code: 'ai_report_pending', message: 'AI chưa trả báo cáo hợp lệ.' } } });
  });
  await page.route('**/sos-response/report-case/report/generate', async route => {
    expect(route.request().postDataJSON().version).toBe(1);
    await retry.promise;
    version = 2;
    report = { ...report, phase: 'draft', summary: 'Tổng kết diễn tập.' };
    return route.fulfill({ json: { version, report } });
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/workspace?product=sos&section=response-ai&record=report-case');
  await page.getByRole('button', { name: 'Kết thúc tình trạng khẩn cấp', exact: true }).click();
  await page.getByLabel('Ghi chú kết thúc tình trạng khẩn cấp').fill('Đã kết thúc diễn tập.');
  await page.getByRole('button', { name: 'Xác nhận kết thúc và phân tích thiệt hại' }).click();
  const loading = page.getByRole('button', { name: 'Đang phân tích thiệt hại…', exact: true });
  try {
    await expect(loading).toBeDisabled();
    await expect(loading).toHaveAttribute('aria-busy', 'true');
    await expect(loading.locator('svg')).toHaveCSS('animation-name', 'none');
  } finally {
    first.resolve();
  }
  await expect(page.getByRole('alert')).toContainText('AI chưa trả báo cáo hợp lệ.');
  await page.getByRole('button', { name: 'Phân tích lại', exact: true }).click();
  try {
    await expect(loading).toBeDisabled();
    await expect(loading).toHaveAttribute('aria-busy', 'true');
  } finally {
    retry.resolve();
  }
  await expect(page.getByRole('textbox', { name: 'Phân tích thiệt hại', exact: true })).toHaveValue('Tổng kết diễn tập.');
  await expect(loading).toHaveCount(0);
});
