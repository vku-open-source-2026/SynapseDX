import { materializeActions } from "../../src/lib/studioActions.ts";
// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { test, expect } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";

// Debug screenshots honour TMPDIR (os.tmpdir) so the suite also runs where
// /tmp itself is not writable (sandboxed runners); CI keeps using /tmp.
const TMP = os.tmpdir();
const widgets = materializeActions(
  JSON.parse(
    fs.readFileSync(
      new URL("../../src/lib/commonTemplate.json", import.meta.url),
      "utf8",
    ),
  ),
);
const stamp = "2026-11-15T00:00:00Z";
async function setup(page) {
  await page.addInitScript(() => {
    localStorage.setItem(
      "synapsedx.console.session.v1",
      JSON.stringify({
        accessToken: "test-token",
        refreshToken: "test-refresh",
        obtainedAt: "2026-11-15",
      }),
    );
    localStorage.setItem("synapsedx.lang", "en");
  });
  const plugins = ["city", "sos"].map((product) => ({
    id: product + "-common",
    product,
    name: "Common workspace",
    slug: product + "-common-workspace",
    audience: "member",
    roles: ["volunteer"],
    widgets: widgets.map((widget) => ({
      ...widget,
      ...(widget.type === "form" ? { canSubmit: true } : {}),
    })),
    version: 2,
    publishedVersion: 2,
    publishedAt: stamp,
    checksum: "sha256:" + "a".repeat(64),
  }));
  const tasks = {
    city: [
      {
        id: "task-1",
        title: "Inspect field notes",
        status: "todo",
        assignee: "Team A",
        endDate: "2026-11-20",
        projectId: "project-1",
      },
    ],
    sos: [],
  };
  const submissions = [];
  const decisionRequests = [];
  await page.route("**/v1/capabilities/**", async (route) => {
    const request = route.request(),
      url = new URL(request.url()),
      path = url.pathname;
    let json = { items: [], total: 0 };
    if (path.endsWith("/management/context"))
      json = {
        user: { id: "member", email: "member@example.com" },
        isOrganizationAdmin: false,
        roles: ["member"],
        permissions: [],
        tenant: "org:demo",
      };
    else if (path.endsWith("/workspaces/access"))
      json = {
        products: ["city", "sos"],
        productRoles: { city: ["volunteer"], sos: ["volunteer"] },
        modules: [
          "tasks",
          "projects",
          "workspace",
          "inbox",
          "forms",
          "reports",
          "ocr",
          "assistant",
        ],
        isOrganizationAdmin: false,
      };
    else if (path.endsWith("/workspaces/installed"))
      json = { items: plugins, total: 2 };
    else if (path.endsWith("/project-tasks/decision-context")) {
      const app = request.headers()["x-workspace-app"];
      decisionRequests.push({ app, method: request.method(), path });
      const items = (tasks[app] ?? []).map(task => ({ ...task, version: task.version ?? 1 }));
      json = {
        projects: app === "city" ? [{ id: "project-1", name: "City improvements" }] : [],
        items, resources: app === "city" ? [{ id: "team-b", name: "Team B", activeCount: 0 }] : [],
        permissions: { canWrite: app === "city" }, total: items.length,
      };
    } else if (path.endsWith("/dss/resource-suggestions")) {
      const app = request.headers()["x-workspace-app"];
      const body = request.postDataJSON();
      decisionRequests.push({ app, method: request.method(), path, body });
      json = {
        assignedCount: 1, demandCount: 1, assignments: [{ demandId: "task-1", resourceId: "team-b" }], unassigned: [],
      };
    } else if (path.endsWith("/project-tasks/task-1") && request.method() === "PATCH") {
      const app = request.headers()["x-workspace-app"];
      const body = request.postDataJSON();
      decisionRequests.push({ app, method: request.method(), path, body });
      const task = tasks[app].find(row => row.id === "task-1");
      task.assignee = body.assignee;
      task.version = 2;
      json = { task, version: 2 };
    } else if (path.includes("/widgets/")) {
      const match = path.match(
        /installed\/(city|sos)-common\/widgets\/([^/]+)\/(.*)/,
      );
      if (!match)
        return route.fulfill({
          status: 404,
          json: {
            error: { code: "not_found", message: "Unexpected widget route" },
          },
        });
      const [, app, id, operation] = match,
        widget = widgets.find((widget) => widget.id === id);
      if (operation === "data") {
        const rows =
          widget.resource === "commonTasks"
            ? tasks[app]
            : widget.resource === "commonProjects"
              ? [
                  {
                    id: "project-1",
                    name: "City improvements",
                    program: "Roads",
                    startDate: "2026-11-01",
                    endDate: "2026-12-01",
                  },
                ]
              : [];
        json =
          widget.type === "metric"
            ? { type: "metric", count: rows.length }
            : {
                type: widget.type,
                items: rows,
                columns: widget.columns,
                total: rows.length,
              };
      } else if (operation.startsWith("options/"))
        json = { items: [{ value: "project-1", label: "City improvements" }] };
      else if (operation.startsWith("records/"))
        json = {
          data: tasks[app].find((row) => row.id === operation.slice(8)),
          version: 1,
        };
      else if (operation === "execute") {
        const values = request.postDataJSON().values;
        submissions.push({
          app,
          id,
          values,
          header: request.headers()["x-workspace-app"],
        });
        if (id === "task-create") tasks[app].push({ id: "task-2", ...values });
        if (id === "task-status")
          tasks[app].find((row) => row.id === values.record_id).status =
            values.status;
        json = {
          completed: true,
          result:
            id === "assistant-query"
              ? {
                  answer: "# Team answer\nInspection is due this week.",
                  citations: [{ title: "Inspection handbook" }],
                }
              : { ok: true },
        };
      }
    }
    return route.fulfill({ json });
  });
  return { submissions, tasks, decisionRequests };
}
test("LCDP Common supports references, task creation, board drag, sections and app separation", async ({
  page,
}) => {
  const { submissions } = await setup(page);
  await page.goto("/workspace?product=city&page=city-common-workspace");
  await expect(
    page.getByRole("heading", { name: "Task board", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Project portfolio" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "New record", exact: true }).click();
  await page.getByLabel("Project", { exact: true }).selectOption("project-1");
  await page.getByLabel("Task title").fill("Field inspection");
  await page.getByLabel("Estimate (hours)").fill("4");
  await page.getByRole("button", { name: "Submit", exact: true }).click();
  await page
    .getByRole("button", { name: "Confirm action", exact: true })
    .click();
  await expect(page.getByText("Completed successfully.")).toBeVisible();
  expect(submissions[0]).toEqual({
    app: "city",
    id: "task-create",
    values: {
      projectId: "project-1",
      title: "Field inspection",
      status: "todo",
      estimateHours: 4,
    },
    header: "city",
  });
  await page.getByRole("button", { name: "Quay lại", exact: true }).click();
  const card = page.getByRole("article", { name: "Task Field inspection in todo" });
  const doingColumn = page.getByRole("region", { name: "doing column" });
  await expect(card).toBeVisible();
  await card.dragTo(doingColumn);
  await page
    .getByRole("button", { name: "Confirm action", exact: true })
    .click();
  await expect(
    doingColumn.getByRole("article", { name: "Task Field inspection in doing" }),
  ).toBeVisible();
  expect(submissions.at(-1)).toEqual({
    app: "city",
    id: "task-status",
    values: { record_id: "task-2", status: "doing" },
    header: "city",
  });
  await page.screenshot({
    path: TMP + "/dx-lcdp-common-desktop.png",
    fullPage: true,
  });
  await page.getByRole("link", { name: "Projects", exact: true }).click();
  await expect(page).toHaveURL(/section=projects/);
  await expect(
    page.getByRole("heading", { name: "Projects and portfolio", exact: true }),
  ).toBeVisible();
  await page.getByText("Xem dữ liệu LCDP gốc (projects)", { exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Project portfolio", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Task board", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "Projects", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await page.goto(
    "/workspace?product=sos&page=sos-common-workspace&section=tasks",
  );
  await expect(page.getByRole("heading", { name: "Task board", exact: true })).toBeVisible();
  await expect(page.getByRole("article", { name: /^Task Field inspection in / })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Administration" })).toHaveCount(
    0,
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: TMP + "/dx-lcdp-common-mobile.png",
    fullPage: true,
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});

test("LCDP Kanban opens app-scoped coordination and refreshes the canonical card after approval", async ({ page }) => {
  const { decisionRequests } = await setup(page);
  let failedRead = false;
  await page.route('**/v1/capabilities/workspaces/installed/city-common/widgets/task-board/data?*', route => {
    if (failedRead) return route.fallback();
    failedRead = true;
    return route.fulfill({ status: 503, json: { error: { code: 'unavailable', message: 'Temporary issue' } } });
  });
  await page.goto("/workspace?product=city&page=city-common-workspace&section=tasks");
  await page.getByRole('button', { name: 'Retry: Task board', exact: true }).click();
  const card = page.getByRole("region", { name: "todo column" }).getByRole("article", { name: /Inspect field notes/ });
  await expect(card).toContainText("Team A");
  expect(decisionRequests).toEqual([]);

  await page.getByRole("button", { name: "Coordinate tasks", exact: true }).click();
  const desk = page.getByRole("region", { name: "Điều phối công việc dự án" });
  await expect(desk.getByLabel("Dự án điều phối")).toHaveValue("project-1");
  await expect(desk.getByRole("checkbox", { name: "Inspect field notes", exact: true })).toBeChecked();
  await desk.getByRole("checkbox", { name: "Team B", exact: true }).check();
  await desk.getByLabel("Số suất Team B").fill("1");
  await desk.getByRole("button", { name: "Xem phương án phân công" }).click();
  await expect(desk.getByRole("region", { name: "Phương án phân công" })).toContainText("Từ Team A sang Team B");
  await desk.getByRole("button", { name: "Rà soát phân công" }).click();
  const confirmation = desk.getByRole("region", { name: "Xác nhận phân công" });
  await expect(confirmation).toBeVisible();
  expect(decisionRequests.filter(item => item.method === "PATCH")).toEqual([]);

  await confirmation.getByRole("button", { name: "Lưu phân công" }).click();
  await expect(card).toContainText("team-b");
  expect(decisionRequests.filter(item => item.method === "PATCH")).toEqual([{
    app: "city", method: "PATCH", path: "/v1/capabilities/project-tasks/task-1",
    body: { assignee: "team-b", ifVersion: 1, decision: { kind: "grasp-assignment", planId: expect.any(String) } },
  }]);

  await page.goto("/workspace?product=sos&page=sos-common-workspace&section=tasks");
  await page.getByRole("button", { name: "Coordinate tasks", exact: true }).click();
  await expect(desk.getByText("Phạm vi này chưa có dự án đang hoạt động.")).toBeVisible();
  await expect(desk.getByText("Inspect field notes", { exact: true })).toHaveCount(0);
  expect(decisionRequests.at(-1)).toMatchObject({ app: "sos", method: "GET" });
});

test("declarative assistant renders an answer and citations without exposing the transport payload", async ({
  page,
}) => {
  await setup(page);
  await page.goto(
    "/workspace?product=city&page=city-common-workspace&section=assistant",
  );
  await page
    .getByLabel("Question", { exact: true })
    .fill("What inspection is due?");
  await page.getByRole("button", { name: "Run action", exact: true }).click();
  await page
    .getByRole("button", { name: "Confirm action", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Team answer" }),
  ).toBeVisible();
  await expect(page.getByText("[1] Inspection handbook")).toBeVisible();
  await expect(page.getByText("queryId")).toHaveCount(0);
});

test("SOS assistant popup summarizes the accessible PARA catalog without querying the model", async ({ page }) => {
  await setup(page);
  const ragRequests = [];
  page.on("request", request => {
    if (new URL(request.url()).pathname.endsWith("/rag/query")) ragRequests.push(request.url());
  });
  await page.route("**/v1/capabilities/para/tree?limit=5", route => {
    expect(route.request().headers()["x-workspace-app"]).toBe("sos");
    return route.fulfill({ json: {
      total: 12,
      byKind: { wiki: 7, file: 5 },
      items: [{ id: "rescue-guide", kind: "wiki", title: "Hướng dẫn cứu trợ", paraNodeId: "res:library" }],
    } });
  });
  await page.goto("/workspace?product=sos");
  await page.getByRole("navigation", { name: "App navigation" }).getByRole("link", { name: "Common workspace", exact: true }).click();
  await page.getByRole("button", { name: "Open AI assistant (Ctrl+J)" }).click({ timeout: 10_000 });
  const input = page.getByPlaceholder("Ask about this page…");
  await input.fill("tóm tắt kho tài liệu para");
  await input.press("Enter");

  await expect(page.getByText("Bạn có thể truy cập 12 mục trong kho PARA.")).toBeVisible();
  await expect(page.getByText("5 tệp, 7 trang wiki.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Hướng dẫn cứu trợ" })).toHaveAttribute(
    "href", "/workspace?product=sos&section=drive&folder=res%3Alibrary&asset=wiki%3Arescue-guide",
  );
  expect(ragRequests).toEqual([]);
});

test("the SOS popup enables model tool calling and opens PARA citations", async ({ page }) => {
  await setup(page);
  await page.route("**/v1/capabilities/rag/query", route => {
    const request = route.request();
    expect(request.headers()["x-workspace-app"]).toBe("sos");
    expect(request.postDataJSON()).toMatchObject({
      question: "What is missing from the relief checklist?",
      allowChat: true,
      assistantTools: true,
    });
    return route.fulfill({ json: {
      answer: "The relief team needs three first aid kits. [1]",
      generator: "llm",
      citations: [{ citation: "para:wiki:relief", index: 1, title: "Relief checklist",
        sourceId: "relief", paraKind: "wiki", folderId: "res:library" }],
    } });
  });
  await page.goto("/workspace?product=sos&page=sos-common-workspace");
  await page.getByRole("button", { name: "Open AI assistant (Ctrl+J)" }).click();
  const input = page.getByPlaceholder("Ask about this page…");
  await input.fill("What is missing from the relief checklist?");
  await input.press("Enter");
  await expect(page.getByText(/The relief team needs three first aid kits/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Relief checklist" })).toHaveAttribute(
    "href", "/workspace?product=sos&section=drive&folder=res%3Alibrary&asset=wiki%3Arelief",
  );
});

test("native file fields preview CSV and upload/download through explicitly named app actions", async ({ page }) => {
  await setup(page);
  const content = 'name,value\nĐường phố,7\n';
  const seen = [];
  await page.route("**/v1/capabilities/workspaces/installed/*/widgets/**", async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.pathname.endsWith('/widgets/file-upload/upload')) {
      expect(url.searchParams.get('action')).toBe('act-file-upload-upload-file-id');
      expect(request.headers()['x-workspace-app']).toBe('city');
      expect(request.postDataBuffer().toString('utf8')).toBe(content);
      seen.push('upload');
      return route.fulfill({ status: 201, json: { id: 'file-1', filename: 'assets.csv', size: Buffer.byteLength(content), contentType: 'text/csv' } });
    }
    if (url.pathname.endsWith('/widgets/files-list/data')) return route.fulfill({ json: { type: 'table', items: [{ id: 'file-1', filename: 'assets.csv', size: Buffer.byteLength(content), contentType: 'text/csv' }], total: 1, columns: ['filename','contentType','size','createdAt'] } });
    if (url.pathname.includes('/widgets/files-list/records/')) return route.fulfill({ json: { data: { id: 'file-1', filename: 'assets.csv' }, version: 1 } });
    if (url.pathname.endsWith('/widgets/files-list/download')) {
      expect(url.searchParams.get('action')).toBe('download-file');
      expect(request.postDataJSON()).toEqual({ values: { file_id: 'file-1' } });
      seen.push('download');
      return route.fulfill({ contentType: 'text/csv', body: content });
    }
    return route.fallback();
  });
  await page.goto('/workspace?product=city&page=city-common-workspace&section=files');
  await page.getByText('Xem dữ liệu LCDP gốc (files)', { exact: true }).click();
  await page.getByLabel('File', { exact: true }).setInputFiles({ name: 'assets.csv', mimeType: 'text/csv', buffer: Buffer.from(content) });
  await expect(page.getByText('CSV preview · 1 rows')).toBeVisible();
  await page.getByRole('button', { name: 'Upload file', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Uploaded' })).toBeVisible();
  expect(seen).toEqual(['upload']);
  await page.getByRole('link', { name: 'assets.csv', exact: true }).click();
  await page.getByRole('button', { name: 'Quay lại danh sách' }).click();
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download selected file', exact: true }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe('assets.csv');
  expect(seen).toEqual(['upload','download']);
});

for (const interrupted of [false, true]) test(`CSV batch actions ${interrupted ? 'resume after a failed batch' : 'wait for each workflow and aggregate results'}`, async ({ page }) => {
  await setup(page);
  const bundle = JSON.parse(fs.readFileSync(new URL('../../../../../SynapseCity/plugins/city-data-ingest.plugin.json', import.meta.url), 'utf8'));
  const plugin = { ...bundle.plugin, id: 'ingest-page', roles: ['volunteer'], version: 8, publishedVersion: 8, publishedAt: stamp, checksum: bundle.checksum, widgets: bundle.plugin.widgets.map(({ workflowRef, ...widget }) => ({ ...widget, ...(workflowRef ? { workflowArtifactId: 'fixture-artifact', workflowArtifactRevision: 1, workflowArtifactChecksum: 'a'.repeat(64) } : {}), ...(widget.type === 'form' ? { canSubmit: true } : {}) })) };
  const offsets = []; let failed = false, polls = 0;
  await page.route('**/v1/capabilities/workspaces/installed', route => route.fulfill({ json: { items: [plugin] } }));
  await page.route('**/v1/capabilities/workspaces/installed/ingest-page/widgets/**', async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.pathname.endsWith('/upload')) return route.fulfill({ status: 201, json: { id: 'csv-file', filename: 'assets.csv' } });
    if (url.pathname.endsWith('/execute')) {
      expect(url.searchParams.get('action')).toBe('import-all-csv-batches');
      const values = request.postDataJSON().values; expect(values.file_id).toBe('csv-file'); offsets.push(values.batch_offset);
      if (values.batch_offset === 500 && interrupted && !failed) { failed = true; return route.fulfill({ status: 503, json: { error: 'capability_unavailable', message: 'Temporary outage' } }); }
      if (values.batch_offset === 0) return route.fulfill({ json: { executionId: 'batch-first', execution: { status: 'running' } } });
      return route.fulfill({ json: { completed: true, result: { imported: 1, skipped: 0, invalid: 0 } } });
    }
    if (url.pathname.endsWith('/executions/batch-first')) { polls++; return route.fulfill({ json: { completed: true, result: { imported: 498, skipped: 1, invalid: 1, errors: [{ row: 42, message: 'Invalid latitude' }], nextOffset: 500 } } }); }
    return route.fulfill({ json: { type: 'table', columns: [], items: [], total: 0 } });
  });
  await page.goto('/workspace?product=city&page=city-data-ingest');
  await page.getByLabel('CSV file', { exact: true }).setInputFiles({ name: 'assets.csv', mimeType: 'text/csv', buffer: Buffer.from('asset_code,name\nA,Bridge\n') });
  await page.getByRole('button', { name: 'Upload file', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Uploaded' })).toBeVisible();
  const submit = async () => { await page.getByRole('button', { name: 'Run action', exact: true }).click(); await page.getByRole('button', { name: 'Confirm action', exact: true }).click(); };
  await submit();
  if (interrupted) {
    await expect(page.getByRole('alert').filter({ hasText: 'Batch stopped at offset 500' })).toBeVisible();
    await expect(page.getByLabel('Resume at row offset', { exact: true })).toHaveValue('500');
    await submit();
  }
  await expect(page.getByText('Completed successfully.', { exact: true })).toBeVisible();
  await expect(page.getByText('Import results', { exact: true })).toBeVisible();
  expect(offsets).toEqual(interrupted ? [0, 500, 500] : [0, 500]); expect(polls).toBe(1);
  if (!interrupted) { await expect(page.getByText('499', { exact: true })).toBeVisible(); await expect(page.getByText('Invalid latitude', { exact: true })).toBeVisible(); }
});

test('native schema, query and map editors preserve advanced settings and submit through the declared action', async ({ page }) => {
  await setup(page);
  const fields = [
    { name: 'schema', label: 'Request schema', type: 'json', editor: 'schema', defaultValue: JSON.stringify({ type: 'object', description: 'Keep advanced metadata', properties: { name: { type: 'string', minLength: 2 } } }) },
    { name: 'query', label: 'Report query', type: 'json', editor: 'query', defaultValue: JSON.stringify({ limit: 20, where: { status: 'open', reference: '001', threshold: 2, critical: false }, extension: { preserved: true } }) },
    { name: 'geometry_json', label: 'Service area', type: 'json', editor: 'geometry' },
  ];
  const definitions = materializeActions([{ id: 'configure', type: 'form', presentation: 'inline', title: 'Configure workspace data', resource: 'commonForms', action: 'create', fields }]);
  const plugin = { id: 'editors', product: 'city', slug: 'editor-test', name: 'Data editors', roles: ['volunteer'], audience: 'member', version: 1, publishedVersion: 1, publishedAt: stamp, checksum: 'a'.repeat(64), widgets: definitions.map(w => ({ ...w, ...(w.type === 'form' ? { canSubmit: true } : {}) })) };
  const submissions = [];
  await page.route('**/v1/capabilities/workspaces/installed', route => route.fulfill({ json: { items: [plugin] } }));
  await page.route('**/v1/capabilities/workspaces/installed/editors/widgets/configure/execute?*', async route => { expect(new URL(route.request().url()).searchParams.get('action')).toBe('act-configure-submit'); submissions.push(route.request().postDataJSON().values); return route.fulfill({ json: { completed: true, result: {} } }); });
  await page.route('**/v1/capabilities/geo/tiles/**', route => route.fulfill({ status: 404 }));
  await page.goto('/workspace?product=city&page=editor-test');
  await page.getByText(/^Cấu hình JSON nâng cao/).click();
  await page.getByLabel('Schema title').fill('Site inspection');
  await page.getByRole('button', { name: 'Add schema field', exact: true }).click();
  await page.getByLabel('Schema field field_1', { exact: true }).fill('email');
  await page.getByLabel('Schema field field_1', { exact: true }).press('Tab');
  await page.getByLabel('Format of email', { exact: true }).selectOption('email');
  await page.getByLabel('Query aggregation').selectOption('sum');
  await page.getByLabel('Query value field').fill('cost');
  await page.getByLabel('Filter value status').fill('completed');
  await page.getByLabel('Filter value reference').fill('002');
  await page.getByLabel('Filter value threshold').fill('-3.5');
  await page.getByLabel('Filter value critical').selectOption('true');
  await page.getByRole('button', { name: 'Draw geometry', exact: true }).click();
  await page.getByLabel('Service area drawing type').selectOption('Polygon');
  const map = page.getByLabel('Service area drawing map');
  for (const position of [{ x: 120, y: 80 }, { x: 200, y: 80 }, { x: 180, y: 160 }]) await map.click({ position });
  await page.getByRole('button', { name: 'Use geometry', exact: true }).click();
  await page.screenshot({ path: TMP + '/dx-native-editors.png', fullPage: true });
  const jsonTab = page.getByRole('tablist', { name: 'Service area editor', exact: true }).getByRole('tab', { name: 'JSON', exact: true });
  await jsonTab.click();
  const editorGeometry = JSON.parse(await page.getByLabel('Service area', { exact: true }).inputValue());
  await page.getByRole('button', { name: 'Submit', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm action', exact: true }).click();
  await expect(page.getByText('Completed successfully.', { exact: true })).toBeVisible();
  expect(submissions).toHaveLength(1);
  const schema = JSON.parse(submissions[0].schema), query = JSON.parse(submissions[0].query), geometry = JSON.parse(submissions[0].geometry_json);
  expect(schema.description).toBe('Keep advanced metadata'); expect(schema.properties.name.minLength).toBe(2); expect(schema.properties.email.format).toBe('email');
  expect(query).toEqual({ limit: 20, aggregate: 'sum', field: 'cost', where: { status: 'completed', reference: '002', threshold: -3.5, critical: true }, extension: { preserved: true } });
  expect(geometry).toEqual(editorGeometry);
  expect(geometry.type).toBe('Polygon'); expect(geometry.coordinates[0]).toHaveLength(4); expect(geometry.coordinates[0][0]).toEqual(geometry.coordinates[0][3]);
});

test('selected record bindings prefill nested geometry without replacing it with the record identifier', async ({ page }) => {
  await setup(page);
  const geometry = { type: 'Point', coordinates: [108.2, 16.1] }, row = { id: 'area-1', name: 'Old service area', metadata: { area: geometry } };
  const other = { id: 'area-2', name: 'Other service area', metadata: { area: { type: 'Point', coordinates: [109.3, 17.2] } } };
  const definitions = materializeActions([
    { id: 'areas', type: 'table', title: 'Saved areas', resource: 'commonForms', columns: ['name', 'metadata'] },
    { id: 'edit-area', type: 'form', presentation: 'inline', title: 'Edit area', resource: 'commonForms', action: 'update', fields: [{ name: 'record_id', label: 'Area record', type: 'text' }, { name: 'geometry_json', label: 'Area geometry', type: 'json', editor: 'geometry', selectionPath: 'metadata.area' }] },
  ]);
  const plugin = { id: 'bound-editor', product: 'city', slug: 'bound-editor-test', name: 'Saved area editor', roles: ['volunteer'], audience: 'member', version: 1, publishedVersion: 1, publishedAt: stamp, checksum: 'a'.repeat(64), widgets: definitions.map(w => ({ ...w, ...(w.type === 'form' ? { canSubmit: true } : {}) })) };
  await page.route('**/v1/capabilities/workspaces/installed', route => route.fulfill({ json: { items: [plugin] } }));
  await page.route('**/v1/capabilities/workspaces/installed/bound-editor/widgets/**', route => route.fulfill({ json: route.request().url().includes('/records/') ? { data: route.request().url().includes('/records/area-2') ? other : row, version: 1 } : { type: 'table', columns: ['name', 'metadata'], items: [row, other], total: 2 } }));
  await page.route('**/v1/capabilities/geo/tiles/**', route => route.fulfill({ status: 404 }));
  await page.goto('/workspace?product=city&page=bound-editor-test');
  await page.getByRole('link', { name: 'Old service area', exact: true }).click();
  await page.getByRole('button', { name: 'Quay lại danh sách' }).click();
  await expect(page.locator('p[title="area-1"]')).toBeVisible();
  await page.getByRole('tablist', { name: 'Area geometry editor', exact: true }).getByRole('tab', { name: 'JSON', exact: true }).click();
  await expect(page.getByLabel('Area geometry', { exact: true })).toHaveValue(JSON.stringify(geometry));
  await page.getByRole('tablist', { name: 'Area geometry editor', exact: true }).getByRole('tab', { name: 'Visual', exact: true }).click();
  await page.getByRole('button', { name: 'Edit vertices', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Use geometry', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Other service area', exact: true }).click();
  await page.getByRole('button', { name: 'Quay lại danh sách' }).click();
  await expect(page.locator('p[title="area-2"]')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Use geometry', exact: true })).toHaveCount(0);
  await page.getByRole('tablist', { name: 'Area geometry editor', exact: true }).getByRole('tab', { name: 'JSON', exact: true }).click();
  await expect(page.getByLabel('Area geometry', { exact: true })).toHaveValue(JSON.stringify(other.metadata.area));
});

test('late record details fill untouched fields while preserving the geometry being edited', async ({ page }) => {
  await setup(page);
  const row = { id: 'area-1', name: 'Saved area' };
  const oldGeometry = { type: 'Point', coordinates: [108.2, 16.1] };
  const draftGeometry = JSON.stringify({ type: 'Point', coordinates: [109.1, 17.2] });
  const definitions = materializeActions([
    { id: 'areas', type: 'table', title: 'Saved areas', resource: 'commonForms', columns: ['name'] },
    { id: 'edit-area', type: 'form', presentation: 'inline', title: 'Edit area', resource: 'commonForms', action: 'update', fields: [
      { name: 'record_id', label: 'Area record', type: 'text' },
      { name: 'description', label: 'Area description', type: 'text' },
      { name: 'geometry_json', label: 'Area geometry', type: 'json', editor: 'geometry', selectionPath: 'metadata.area' },
    ] },
  ]);
  const plugin = { id: 'bound-editor', product: 'city', slug: 'bound-editor-test', name: 'Saved area editor', roles: ['volunteer'], audience: 'member', version: 1, publishedVersion: 1, publishedAt: stamp, checksum: 'a'.repeat(64), widgets: definitions.map(w => ({ ...w, ...(w.type === 'form' ? { canSubmit: true } : {}) })) };
  let releaseDetails;
  const gate = new Promise(resolve => { releaseDetails = resolve; });
  await page.route('**/v1/capabilities/workspaces/installed', route => route.fulfill({ json: { items: [plugin] } }));
  await page.route('**/v1/capabilities/workspaces/installed/bound-editor/widgets/**', async route => {
    if (route.request().url().includes('/records/')) {
      await gate;
      return route.fulfill({ json: { data: { ...row, description: 'Loaded description', metadata: { area: oldGeometry } }, version: 1 } });
    }
    return route.fulfill({ json: { type: 'table', columns: ['name'], items: [row], total: 1 } });
  });
  await page.route('**/v1/capabilities/geo/tiles/**', route => route.fulfill({ status: 404 }));
  await page.goto('/workspace?product=city&page=bound-editor-test');
  await page.getByRole('link', { name: 'Saved area', exact: true }).click();
  await page.getByRole('button', { name: 'Quay lại danh sách' }).click();
  await page.getByRole('tablist', { name: 'Area geometry editor', exact: true }).getByRole('tab', { name: 'JSON', exact: true }).click();
  await page.getByLabel('Area geometry', { exact: true }).fill(draftGeometry);
  releaseDetails();
  await expect(page.getByLabel('Area description', { exact: true })).toHaveValue('Loaded description');
  await expect(page.getByLabel('Area geometry', { exact: true })).toHaveValue(draftGeometry);
  await expect(page.locator('p[title="area-1"]')).toBeVisible();
});
