// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { COLLECTIONS } from './platform';
import { materializeActions } from './studio-actions';
import { api, startHarness } from './testing/harness';

const widgets = materializeActions<any>(JSON.parse(
  readFileSync(resolve(__dirname, '../../../console/src/lib/commonTemplate.json'), 'utf8'),
));

test('one project task travels from DSS intake through confirmed assignment to the published LCDP Kanban', async () => {
  const h = await startHarness();
  h.config.publicUrl = h.base;
  const initialReply = process.env.FAKE_TIER1_CHAT_REPLY;
  const request = (path: string, method = 'GET', body?: unknown, token = 'member-token', app?: 'city' | 'sos') =>
    api(h, '/v1/capabilities/' + path, { method, token, body, ...(app ? { headers: { 'X-Workspace-App': app } } : {}) });
  const city = (path: string, method = 'GET', body?: unknown) => request(path, method, body, 'member-token', 'city');
  const admin = (path: string, method: string, body?: unknown) => request(path, method, body, 'admin-token');
  try {
    assert.equal((await admin('workspaces/members/member-1', 'PUT', { productRoles: { city: ['manager'], sos: ['manager'] } })).status, 200);
    assert.equal((await admin('workspaces/members/user-1', 'PUT', { productRoles: { city: ['technician'] } })).status, 200);
    const plugin = await admin('workspaces/plugins', 'POST', {
      product: 'city', name: 'Common work', slug: 'task-decision-acceptance', audience: 'member',
      roles: ['manager'], widgets,
    });
    assert.equal(plugin.status, 201, JSON.stringify(plugin.body));
    const pluginPath = 'workspaces/plugins/' + plugin.body.id;
    assert.equal((await admin(pluginPath + '/publish', 'POST')).status, 200);
    assert.equal((await admin(pluginPath + '/install', 'POST', { roles: ['manager'] })).status, 201);
    const boardAction = widgets.find(widget => widget.id === 'task-board').onLoad;
    const readBoard = () => request(`workspaces/installed/${plugin.body.id}/widgets/task-board/data?action=${boardAction}`);

    const project = await city('projects', 'POST', {
      name: 'Điều phối hạ tầng', startDate: '2026-12-01', endDate: '2026-12-31',
    });
    assert.equal(project.status, 201, JSON.stringify(project.body));
    const projectId = project.body.project.id;
    const contextPath = 'project-tasks/decision-context?projectId=' + projectId;

    const intake = { title: 'Kiểm tra tủ điện', priority: 4, quote: 'Kiểm tra tủ điện trước cuối ca.' };
    process.env.FAKE_TIER1_CHAT_REPLY = JSON.stringify({ tasks: [intake] });
    const extracted = await city('dss/extract-tasks', 'POST', { text: 'Giao ban. ' + intake.quote });
    assert.equal(extracted.status, 200, JSON.stringify(extracted.body));
    assert.deepEqual(extracted.body.tasks, [intake]);
    assert.equal((await readBoard()).body.total, 0, 'LLM only offers a draft');

    const createPath = `projects/${projectId}/tasks`;
    const draft = { title: intake.title, decision: { kind: 'llm-intake', intentId: randomUUID(), priority: intake.priority, quote: intake.quote } };
    const created = await city(createPath, 'POST', draft);
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const taskId = created.body.task.id;
    const replay = await city(createPath, 'POST', draft);
    assert.ok([200, 201].includes(replay.status));
    assert.equal(replay.body.task.id, taskId, 'retry keeps the same task');
    const boardBefore = await readBoard();
    assert.deepEqual(boardBefore.body.items.map((item: any) => item.id), [taskId]);

    const context = await city(contextPath);
    assert.equal(context.status, 200, JSON.stringify(context.body));
    const task = context.body.items.find((item: any) => item.id === taskId);
    assert.ok(task, 'existing LCDP item is available in DSS');
    assert.ok(Number.isInteger(task.version));
    const resource = context.body.resources[0];
    assert.ok(resource, 'DSS uses the eligible app roster');
    const planId = randomUUID();
    const suggestion = await city('dss/resource-suggestions', 'POST', {
      planId,
      resources: [{ id: resource.id, capacity: 1 }], demands: [{ id: taskId, priority: task.priority }],
      options: { costMatrix: [[0]] },
    });
    assert.equal(suggestion.status, 200, JSON.stringify(suggestion.body));
    assert.deepEqual(suggestion.body.assignments.map((item: any) => [item.demandId, item.resourceId]), [[taskId, resource.id]]);
    assert.ok(!(await readBoard()).body.items[0].assignee, 'GRASP preview keeps the task unassigned');

    const allocation = { assignee: resource.id, ifVersion: task.version, decision: { kind: 'grasp-assignment', planId } };
    const applied = await city('project-tasks/' + taskId, 'PATCH', allocation);
    assert.equal(applied.status, 200, JSON.stringify(applied.body));
    const boardAfter = await readBoard();
    assert.equal(boardAfter.body.items[0].id, taskId);
    assert.equal(boardAfter.body.items[0].assignee, resource.id);
    assert.equal(boardAfter.body.items[0].status, 'todo');
    const audit = [...(h.fake.collections.get(COLLECTIONS.audit)?.values() ?? [])].map(document => document.data);
    const correlated = audit.filter(row => (row.details as Record<string, unknown> | undefined)?.planId === planId);
    assert.deepEqual(correlated.map(row => row.action), ['dss.resource_suggestions', 'project.task.update']);
    assert.ok(correlated.every(row => row.tenant === 'org-a:common:city'));
    const stale = await city('project-tasks/' + taskId, 'PATCH', { ...allocation, decision: { ...allocation.decision, planId: randomUUID() } });
    assert.equal(stale.status, 409, JSON.stringify(stale.body));
    const crossApp = await request('project-tasks/decision-context', 'GET', undefined, 'member-token', 'sos');
    assert.equal(crossApp.status, 200);
    assert.equal(crossApp.body.items.some((item: any) => item.id === taskId), false);
    assert.equal(crossApp.body.resources.some((item: any) => item.id === resource.id), false);
  } finally {
    if (initialReply === undefined) delete process.env.FAKE_TIER1_CHAT_REPLY;
    else process.env.FAKE_TIER1_CHAT_REPLY = initialReply;
    await h.close();
  }
});
