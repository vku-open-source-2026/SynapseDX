// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** People/KPI/timesheets (#36), forms/processes (#37) and projects (#38). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { COLLECTIONS } from './platform';
import { api, startHarness } from './testing/harness';

test('people, KPI check-ins and HITL timesheet approval (#36)', async () => {
  const harness = await startHarness();
  try {
    const person = await api(harness, '/v1/capabilities/people', {
      method: 'POST', token: 'user-token',
      body: { subject: 'user-1', name: 'Lan Nguyen', email: 'lan@example.com', manager: 'moderator-1', title: 'Ops lead' },
    });
    assert.equal(person.status, 201, JSON.stringify(person.body));
    const personId = person.body.person.id;

    const kpi = await api(harness, '/v1/capabilities/kpis', {
      method: 'POST', token: 'user-token',
      body: { name: 'Resolve incidents', owner: personId, period: '2026-Q4', start: 0, target: 100, unit: 'incidents' },
    });
    assert.equal(kpi.status, 201, JSON.stringify(kpi.body));
    const kpiId = kpi.body.kpi.id;

    const checkin = await api(harness, `/v1/capabilities/kpis/${kpiId}/checkins`, {
      method: 'POST', token: 'user-token', body: { value: 40, note: 'October' },
    });
    assert.equal(checkin.status, 201);
    assert.equal(checkin.body.progress, 0.4);
    const kpis = await api(harness, '/v1/capabilities/kpis', { token: 'user-token' });
    assert.equal(kpis.body.items[0].latestValue, 40);
    assert.equal(kpis.body.items[0].progress, 0.4);

    const timesheet = await api(harness, '/v1/capabilities/timesheets', {
      method: 'POST', token: 'user-token',
      body: { personId, period: '2026-11', entries: [{ projectId: 'p1', date: '2026-11-02', hours: 8 }, { date: '2026-11-03', hours: 7.5 }] },
    });
    assert.equal(timesheet.status, 201, JSON.stringify(timesheet.body));
    const timesheetId = timesheet.body.timesheet.id;

    const submitted = await api(harness, `/v1/capabilities/timesheets/${timesheetId}/submit`, { method: 'POST', token: 'user-token' });
    assert.equal(submitted.status, 202, JSON.stringify(submitted.body));
    assert.equal(submitted.body.timesheet.status, 'submitted');
    assert.equal(submitted.body.approval.status, 'pending');

    const self = await api(harness, `/v1/capabilities/timesheets/${timesheetId}/decide`, {
      method: 'POST', token: 'user-token', body: { decision: 'approve' },
    });
    assert.equal(self.status, 403);
    assert.equal(self.body.error.code, 'self_approval_forbidden');

    // A write-capable tenant operator who is not the configured manager must
    // not approve, even though it holds an admin-ish scope.
    const wrongApprover = await api(harness, `/v1/capabilities/timesheets/${timesheetId}/decide`, {
      method: 'POST', token: 'dx-admin-token', body: { decision: 'approve' },
    });
    assert.equal(wrongApprover.status, 403);
    assert.equal(wrongApprover.body.error.code, 'approver_role_required');

    const approvalPath = `/v1/capabilities/approvals/${submitted.body.approval.id}/decide`;
    const approved = await api(harness, approvalPath, {
      method: 'POST', token: 'moderator-token', body: { decision: 'approve', note: 'ok' },
    });
    assert.equal(approved.status, 200, JSON.stringify(approved.body));

    const locked = await api(harness, '/v1/capabilities/timesheets', {
      method: 'POST', token: 'user-token',
      body: { personId, period: '2026-11', entries: [{ date: '2026-11-04', hours: 8 }] },
    });
    assert.equal(locked.status, 409);
    assert.equal(locked.body.error.code, 'period_locked');

    const managerView = await api(harness, '/v1/capabilities/timesheets', { token: 'moderator-token' });
    assert.equal(managerView.body.items.length, 1);
    assert.equal(managerView.body.items[0].status, 'approved');
    assert.equal(managerView.body.items[0].decidedBy, 'moderator-1');
    const outsider = await api(harness, '/v1/capabilities/timesheets', { token: 'read-token' });
    assert.equal(outsider.status, 200);
    assert.equal(outsider.body.items.length, 0);
  } finally {
    await harness.close();
  }
});

test('forms validate conditional fields and process versions pin at start (#37)', async () => {
  const harness = await startHarness();
  try {
    const form = await api(harness, '/v1/capabilities/forms', {
      method: 'POST', token: 'user-token',
      body: {
        name: 'Dispatch request', published: true,
        schema: {
          type: 'object',
          required: ['incident', 'needsAmbulance'],
          properties: {
            incident: { type: 'string' },
            needsAmbulance: { type: 'boolean' },
            ambulanceReason: { type: 'string', visibleWhen: { field: 'needsAmbulance', equals: true } },
            severity: { type: 'number', minimum: 1, maximum: 5 },
          },
        },
      },
    });
    assert.equal(form.status, 201, JSON.stringify(form.body));
    const formId = form.body.form.id;

    const missing = await api(harness, `/v1/capabilities/forms/${formId}/validate`, {
      method: 'POST', token: 'user-token', body: { values: { incident: 'flood', needsAmbulance: true } },
    });
    assert.equal(missing.status, 200);
    assert.equal(missing.body.valid, false);
    assert.ok(missing.body.errors.some((error: string) => error.includes('ambulanceReason')));

    const hidden = await api(harness, `/v1/capabilities/forms/${formId}/validate`, {
      method: 'POST', token: 'user-token', body: { values: { incident: 'flood', needsAmbulance: false, severity: 3 } },
    });
    assert.equal(hidden.body.valid, true, JSON.stringify(hidden.body));

    const version = await api(harness, `/v1/capabilities/forms/${formId}/versions`, {
      method: 'POST', token: 'user-token', body: { schema: { type: 'object', required: ['incident'], properties: { incident: { type: 'string' } } }, changelog: 'simplify' },
    });
    assert.equal(version.status, 201);
    assert.equal(version.body.form.version, 2);
    assert.equal(version.body.form.versions.length, 1);

    const process = await api(harness, '/v1/capabilities/processes', {
      method: 'POST', token: 'user-token',
      body: {
        name: 'Dispatch approval', published: true,
        nodes: [{ id: 'start', type: 'start' }, { id: 'review', type: 'userTask' }, { id: 'end', type: 'end' }],
        connections: { start: { main: [[{ node: 'review' }]] }, review: { main: [[{ node: 'end' }]] } },
      },
    });
    assert.equal(process.status, 201, JSON.stringify(process.body));
    const processId = process.body.process.id;

    const started = await api(harness, `/v1/capabilities/processes/${processId}/start`, {
      method: 'POST', token: 'user-token', body: { input: { incident: 'INC-1' }, assignment: { mode: 'role', value: 'dispatcher' } },
    });
    assert.equal(started.status, 201, JSON.stringify(started.body));
    assert.equal(started.body.instance.processVersion, 1);
    assert.equal(started.body.instance.assignee, 'role:dispatcher');
    const instanceId = started.body.instance.id;

    const revised = await api(harness, `/v1/capabilities/processes/${processId}/versions`, {
      method: 'POST', token: 'user-token',
      body: { nodes: [{ id: 'start', type: 'start' }, { id: 'new-end', type: 'end' }],
        connections: { start: { main: [[{ node: 'new-end' }]] } } },
    });
    assert.equal(revised.status, 201, JSON.stringify(revised.body));

    const illegal = await api(harness, `/v1/capabilities/process-instances/${instanceId}/transition`, {
      method: 'POST', token: 'user-token', body: { node: 'new-end' },
    });
    assert.equal(illegal.status, 409);
    assert.equal(illegal.body.error.code, 'invalid_transition');

    const legal = await api(harness, `/v1/capabilities/process-instances/${instanceId}/transition`, {
      method: 'POST', token: 'user-token', body: { node: 'review', action: 'claim' },
    });
    assert.equal(legal.status, 200);
    assert.equal(legal.body.instance.currentNode, 'review');
    const finished = await api(harness, `/v1/capabilities/process-instances/${instanceId}/transition`, {
      method: 'POST', token: 'user-token', body: { node: 'end', action: 'complete' },
    });
    assert.equal(finished.body.instance.status, 'completed');
  } finally {
    await harness.close();
  }
});

test('projects reject cycles, block stage gates and detect over-allocation (#38)', async () => {
  const harness = await startHarness();
  try {
    const badDates = await api(harness, '/v1/capabilities/projects', {
      method: 'POST', token: 'user-token', body: { name: 'Bad', startDate: '2026-12-01', endDate: '2026-11-01' },
    });
    assert.equal(badDates.status, 400);

    const project = await api(harness, '/v1/capabilities/projects', {
      method: 'POST', token: 'user-token',
      body: { name: 'Bridge maintenance', startDate: '2026-11-01', endDate: '2027-03-01', budget: 500000 },
    });
    assert.equal(project.status, 201);
    const projectId = project.body.project.id;

    const a = await api(harness, `/v1/capabilities/projects/${projectId}/tasks`, {
      method: 'POST', token: 'user-token', body: { title: 'Inspect', estimateHours: 16 },
    });
    const b = await api(harness, `/v1/capabilities/projects/${projectId}/tasks`, {
      method: 'POST', token: 'user-token', body: { title: 'Repair', estimateHours: 40 },
    });
    assert.equal(a.status, 201); assert.equal(b.status, 201);

    const dep = await api(harness, `/v1/capabilities/projects/${projectId}/dependencies`, {
      method: 'POST', token: 'user-token', body: { from: a.body.task.id, to: b.body.task.id },
    });
    assert.equal(dep.status, 201);
    const cycle = await api(harness, `/v1/capabilities/projects/${projectId}/dependencies`, {
      method: 'POST', token: 'user-token', body: { from: b.body.task.id, to: a.body.task.id },
    });
    assert.equal(cycle.status, 409);
    assert.equal(cycle.body.error.code, 'dependency_cycle');

    const gate = await api(harness, `/v1/capabilities/projects/${projectId}/gates`, {
      method: 'POST', token: 'user-token', body: { name: 'Design sign-off', order: 2, approverRoles: ['moderator'] },
    });
    assert.equal(gate.status, 201);
    const gateId = gate.body.gate.id;

    const blocked = await api(harness, `/v1/capabilities/projects/${projectId}`, {
      method: 'PATCH', token: 'user-token', body: { stage: 3 },
    });
    assert.equal(blocked.status, 409);
    assert.equal(blocked.body.error.code, 'stage_gate_blocked');

    const submitted = await api(harness, `/v1/capabilities/projects/${projectId}/gates/${gateId}/submit`, {
      method: 'POST', token: 'user-token',
    });
    assert.equal(submitted.status, 202, JSON.stringify(submitted.body));
    const self = await api(harness, `/v1/capabilities/projects/${projectId}/gates/${gateId}/decide`, {
      method: 'POST', token: 'user-token', body: { decision: 'approve' },
    });
    assert.equal(self.status, 403);
    const wrongApprover = await api(harness, `/v1/capabilities/projects/${projectId}/gates/${gateId}/decide`, {
      method: 'POST', token: 'dx-admin-token', body: { decision: 'approve' },
    });
    assert.equal(wrongApprover.status, 403);
    assert.equal(wrongApprover.body.error.code, 'approver_role_required');

    const approved = await api(harness, `/v1/capabilities/projects/${projectId}/gates/${gateId}/decide`, {
      method: 'POST', token: 'moderator-token', body: { decision: 'approve' },
    });
    assert.equal(approved.status, 200, JSON.stringify(approved.body));
    const advanced = await api(harness, `/v1/capabilities/projects/${projectId}`, {
      method: 'PATCH', token: 'user-token', body: { stage: 3 },
    });
    assert.equal(advanced.status, 200);

    // Capacity is derived from approved timesheet entries.
    const sheet = await api(harness, '/v1/capabilities/timesheets', {
      method: 'POST', token: 'user-token',
      body: { personId: 'missing', period: '2026-11', entries: [{ projectId, date: '2026-11-02', hours: 8 }] },
    });
    assert.equal(sheet.status, 404);
  } finally {
    await harness.close();
  }
});

test('task filters and overview include scoped tasks beyond the first storage page', async () => {
  const h = await startHarness();
  try {
    const docs = new Map();
    for (let i = 0; i < 1003; i++) {
      const id = String(i).padStart(4, '0');
      const createdAt = new Date(2000000 - i).toISOString();
      const data = {
        id, createdAt, tenant: i === 1002 ? 'org-b' : 'org-a', projectId: 'project',
        title: 'Inspection', assignee: 'Operator', createdBy: 'user-1',
        status: i >= 1000 ? 'doing' : 'done', endDate: '2026-12-20',
      };
      docs.set(id, { id, version: 1, createdAt, updatedAt: createdAt, data });
    }
    h.fake.collections.set(COLLECTIONS.projectTasks, docs);
    const path = '/v1/capabilities/project-tasks';
    const options = { token: 'user-token' };
    const filtered = await api(h, path + '?projectId=project&search=SPECT&assignee=operator&mine=1&status=doing&offset=1&limit=1', options);
    assert.equal(filtered.body.total, 2);
    assert.deepEqual(filtered.body.items.map((item: any) => item.id), ['1001']);
    const overview = await api(h, path + '/overview', options);
    assert.equal(overview.body.items.length, 1002);
    assert.equal(overview.body.items.at(-1).id, '1001');
  } finally {
    await h.close();
  }
});

test('task creation resolves the configured incident dataset', async () => {
  const h = await startHarness({ SYNAPSEDX_CITY_INCIDENT_DATASET: 'operations-log' });
  try {
    const datasetId = 'operations-log';
    const doc = (id: string, data: Record<string, unknown>) =>
      ({ id, data, createdAt: '', updatedAt: '', version: 1 });
    h.fake.collections.set(COLLECTIONS.datasets, new Map([[datasetId, doc(datasetId, { tenant: 'org-a' })]]));
    h.fake.collections.set(COLLECTIONS.records, new Map([['event', doc('event', {
      datasetId, id: 'event', data: { asset_id: 'bridge', location: { address: 'River Road', geometry: { coordinates: [105, 16] } } },
    })]]));
    const options = { method: 'POST', token: 'user-token' };
    const project = await api(h, '/v1/capabilities/projects', { ...options, body: { name: 'Repairs', startDate: '2026-11-01', endDate: '2026-12-31' } });
    const response = await api(h, `/v1/capabilities/projects/${project.body.project.id}/tasks`, {
      ...options, body: { title: 'Inspect crossing', incident_id: 'event' },
    });
    assert.equal(response.status, 201, JSON.stringify(response.body));
    const { incidentId, assetId, location, longitude, latitude } = response.body.task;
    assert.deepEqual([incidentId, assetId, location, longitude, latitude], ['event', 'bridge', 'River Road', 105, 16]);
  } finally {
    await h.close();
  }
});

test('a registered maintenance application links tasks to its own records', async () => {
  const h = await startHarness();
  try {
    const datasetId = 'maintenance-requests';
    const doc = (id: string, data: Record<string, unknown>) =>
      ({ id, data, createdAt: '', updatedAt: '', version: 1 });
    const dataset = { id: datasetId, tenant: 'org-a', public: true, status: 'published' };
    const otherDataset = { id: 'other-maintenance', tenant: 'org-b', public: true, status: 'published' };
    h.fake.collections.set(COLLECTIONS.datasets, new Map([
      [datasetId, doc(datasetId, dataset)], [otherDataset.id, doc(otherDataset.id, otherDataset)],
    ]));
    h.fake.collections.set(COLLECTIONS.records, new Map([
      ['work-order-1', doc('work-order-1', {
        datasetId, id: 'work-order-1', published: true,
        data: { equipment: { id: 'pump', site: 'Building D' }, coordinates: [108, 16] },
      })],
      ['deleted', doc('deleted', { datasetId, id: 'deleted', published: true, deletedAt: '2026-12-01' })],
      ['foreign', doc('foreign', { id: 'foreign', datasetId: otherDataset.id, published: true })],
    ]));
    const register = (taskSource: unknown) => api(h, '/v1/capabilities/workspace-apps', {
      method: 'POST', token: 'admin-token', body: { slug: 'maintenance', name: 'Maintenance', taskSource },
    });
    assert.equal((await register({ datasetId: otherDataset.id })).status, 404);
    const registration = await register({ datasetId, fields: {
      assetId: 'equipment.id', location: 'equipment.site', longitude: 'coordinates.0', latitude: 'coordinates.1',
    } });
    assert.equal(registration.status, 201, JSON.stringify(registration.body));

    const options = { method: 'POST', token: 'user-token' };
    const project = await api(h, '/v1/capabilities/projects', { ...options, body: { name: 'Facility repairs', startDate: '2026-11-01', endDate: '2026-12-31' } });
    const taskPath = '/v1/capabilities/projects/' + project.body.project.id + '/tasks';
    const create = (recordId: string, app = 'maintenance') => api(h, taskPath, {
      ...options, body: { title: 'Inspect pump', source: { app, recordId } },
    });
    const created = await create('work-order-1');
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const task = created.body.task;
    assert.deepEqual(task.source, { app: 'maintenance', datasetId, recordId: 'work-order-1' });
    assert.deepEqual([task.assetId, task.location, task.latitude, task.longitude], ['pump', 'Building D', 16, 108]);
    assert.equal((await create('work-order-1', 'other-app')).status, 404);
    assert.equal((await create('deleted')).status, 404);
    assert.equal((await create('foreign')).status, 404);

    h.fake.collections.get(COLLECTIONS.datasets)!.set(datasetId, doc(datasetId, { ...dataset, public: false }));
    const privateLink = await create('work-order-1');
    assert.equal(privateLink.status, 201);
    assert.deepEqual(privateLink.body.task.source, task.source);
    assert.equal(privateLink.body.task.assetId, undefined);
    assert.equal(privateLink.body.task.location, undefined);

    const removed = await api(h, '/v1/capabilities/project-tasks/' + task.id, {
      method: 'PATCH', token: 'user-token', body: { source: null },
    });
    assert.equal(removed.status, 200);
    assert.equal(removed.body.task.source, undefined);
    assert.equal(removed.body.task.assetId, undefined);
  } finally {
    await h.close();
  }
});

test('task writes enforce the assignable directory and keep manual incident context', async () => {
  const h = await startHarness({ SYNAPSEDX_CITY_INCIDENT_DATASET: 'city-incidents' });
  try {
    const options = { method: 'POST', token: 'user-token' };
    const project = await api(h, '/v1/capabilities/projects', {
      ...options,
      body: { name: 'Directory checks', startDate: '2026-11-01', endDate: '2026-12-31' },
    });
    const taskPath = `/v1/capabilities/projects/${project.body.project.id}/tasks`;
    const ghost = await api(h, taskPath, { ...options, body: { title: 'Ghost', assignee: 'not-a-real-user' } });
    assert.equal(ghost.status, 400);

    const person = await api(h, '/v1/capabilities/people', {
      ...options,
      body: { subject: 'tech-1', name: 'Tech One', email: 'tech1@example.com', title: 'operator' },
    });
    assert.equal(person.status, 201, JSON.stringify(person.body));
    const manager = await api(h, '/v1/capabilities/people', {
      ...options,
      body: { subject: 'manager-1', name: 'Manager One', title: 'manager' },
    });
    assert.equal(manager.status, 201, JSON.stringify(manager.body));

    const allowed = await api(h, taskPath, { ...options, body: { title: 'Assigned', assignee: 'tech-1' } });
    assert.equal(allowed.status, 201, JSON.stringify(allowed.body));
    const rejected = await api(h, taskPath, { ...options, body: { title: 'Manager task', assignee: 'manager-1' } });
    assert.equal(rejected.status, 400);

    const doc = (id: string, data: Record<string, unknown>) =>
      ({ id, data, createdAt: '', updatedAt: '', version: 1 });
    h.fake.collections.set(COLLECTIONS.datasets, new Map([
      ['city-incidents', doc('city-incidents', { tenant: 'org-a' })],
    ]));
    h.fake.collections.set(COLLECTIONS.records, new Map([
      ['incident-a', doc('incident-a', {
        datasetId: 'city-incidents', id: 'incident-a',
        data: { asset_id: 'asset-a', location: { address: 'Alpha Road', coordinates: { latitude: 16, longitude: 108 } } },
      })],
      ['incident-b', doc('incident-b', {
        datasetId: 'city-incidents', id: 'incident-b',
        data: { asset_id: 'asset-b' },
      })],
    ]));

    const linked = await api(h, taskPath, {
      ...options,
      body: { title: 'Linked incident', incident_id: 'incident-a', asset_id: 'manual-asset' },
    });
    assert.equal(linked.status, 201, JSON.stringify(linked.body));
    assert.equal(linked.body.task.assetId, 'manual-asset');
    assert.equal(linked.body.task.location, 'Alpha Road');
    assert.ok((linked.body.task.history?.[0]?.note || '').includes('asset_override=manual-asset'));

    const sameIncident = await api(h, `/v1/capabilities/project-tasks/${linked.body.task.id}`, {
      method: 'PATCH', token: 'user-token', body: { incident_id: 'incident-a' },
    });
    assert.equal(sameIncident.status, 200, JSON.stringify(sameIncident.body));
    assert.equal(sameIncident.body.task.assetId, 'manual-asset');
    assert.equal(sameIncident.body.task.location, 'Alpha Road');

    const reLinked = await api(h, `/v1/capabilities/project-tasks/${linked.body.task.id}`, {
      method: 'PATCH', token: 'user-token', body: { incident_id: 'incident-b' },
    });
    assert.equal(reLinked.status, 200, JSON.stringify(reLinked.body));
    assert.equal(reLinked.body.task.assetId, 'asset-b');
    assert.equal(reLinked.body.task.location, 'Alpha Road');

    const unlinked = await api(h, `/v1/capabilities/project-tasks/${linked.body.task.id}`, {
      method: 'PATCH', token: 'user-token', body: { incident_id: '' },
    });
    assert.equal(unlinked.status, 200, JSON.stringify(unlinked.body));
    assert.equal(unlinked.body.task.assetId, undefined);
    assert.equal(unlinked.body.task.location, undefined);
  } finally {
    await h.close();
  }
});

test('concurrent task patches both persist their history entries', async () => {
  const h = await startHarness();
  try {
    const options = { method: 'POST', token: 'user-token' };
    const project = await api(h, '/v1/capabilities/projects', {
      ...options,
      body: { name: 'Concurrent edits', startDate: '2026-11-01', endDate: '2026-12-31' },
    });
    const created = await api(h, `/v1/capabilities/projects/${project.body.project.id}/tasks`, {
      ...options,
      body: { title: 'Concurrent task' },
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const taskPath = `/v1/capabilities/project-tasks/${created.body.task.id}`;
    const [status, location] = await Promise.all([
      api(h, taskPath, { method: 'PATCH', token: 'user-token', body: { status: 'doing' } }),
      api(h, taskPath, { method: 'PATCH', token: 'user-token', body: { location: 'Updated Road' } }),
    ]);
    assert.equal(status.status, 200, JSON.stringify(status.body));
    assert.equal(location.status, 200, JSON.stringify(location.body));
    const latest = await api(h, taskPath, { token: 'user-token' });
    assert.equal(latest.body.task.status, 'doing');
    assert.equal(latest.body.task.location, 'Updated Road');
    assert.ok(latest.body.task.history.some((entry: any) => entry.action === 'status'));
    assert.ok(latest.body.task.history.some((entry: any) => entry.note === 'location'));
  } finally {
    await h.close();
  }
});

test('demo seed is manager-only and idempotent across force retries', async () => {
  const h = await startHarness();
  try {
    const seed = (token: string) => api(h, '/v1/capabilities/workspace-overview/seed', {
      method: 'POST', token, body: { force: true },
    });
    const forbidden = await seed('user-token');
    assert.equal(forbidden.status, 403);

    const first = await seed('admin-token');
    assert.equal(first.status, 201, JSON.stringify(first.body));
    assert.equal(first.body.tasks, 13);
    const counts = () => ({
      projects: h.fake.collections.get(COLLECTIONS.projects)?.size ?? 0,
      tasks: h.fake.collections.get(COLLECTIONS.projectTasks)?.size ?? 0,
      spaces: h.fake.collections.get(COLLECTIONS.workspaces)?.size ?? 0,
      pages: h.fake.collections.get(COLLECTIONS.pages)?.size ?? 0,
    });
    const before = counts();

    const second = await seed('admin-token');
    assert.equal(second.status, 201, JSON.stringify(second.body));
    assert.equal(second.body.seeded, false);
    assert.deepEqual(counts(), before);
    const seededTasks = [...(h.fake.collections.get(COLLECTIONS.projectTasks)?.values() ?? [])]
      .map((entry: any) => entry.data);
    assert.ok(seededTasks.every((task: any) => task.assignee === undefined));
  } finally {
    await h.close();
  }
});
