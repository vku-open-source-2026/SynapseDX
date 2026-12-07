// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import assert from 'node:assert/strict';
import test from 'node:test';
import { api, startHarness } from './testing/harness';
import { COLLECTIONS } from './platform';

test('DSS uses organization and app permissions for data, task scope and period close', async () => {
  const harness = await startHarness();
  try {
    const grant = (subject: string, productRoles: Record<string, string[]>) => api(harness, '/v1/capabilities/workspaces/members/' + subject, {
      method: 'PUT', token: 'admin-token', body: { productRoles },
    });
    assert.equal((await grant('reader', { city: ['volunteer'], sos: ['volunteer'] })).status, 200);
    assert.equal((await grant('member-1', { city: ['volunteer'] })).status, 200);
    const path = '/v1/capabilities/dss/executive';
    const get = (token: string, app?: string, datasetId?: string) => api(harness, path + '?days=0' +
      (datasetId ? '&datasetId=' + encodeURIComponent(datasetId) : ''), {
      token, ...(app ? { headers: { 'X-Workspace-App': app } } : {}),
    });
    assert.equal((await get('member-token')).status, 403);
    assert.equal((await get('member-token', 'sos')).status, 403);
    assert.equal((await get('member-token', 'unknown')).status, 400);

    for (const id of ['city-fleet', 'sos-fleet', 'team-tagged']) {
      const dataset = await api(harness, '/v1/capabilities/datasets', {
        method: 'POST', token: 'admin-token',
        body: { slug: id, name: id, entityType: 'Vehicle', license: 'LicenseRef-Proprietary', public: false },
      });
      assert.equal(dataset.status, 201, JSON.stringify(dataset.body));
      const stored = harness.fake.collections.get(COLLECTIONS.datasets)!.get(id)!;
      if (id === 'team-tagged') stored.data.product = 'sos';
      const record = await api(harness, `/v1/capabilities/datasets/${id}/records`, {
        method: 'POST', token: 'admin-token', body: { data: { title: id + ' row' } },
      });
      assert.equal(record.status, 201, JSON.stringify(record.body));
      // Model a prior dataset publication; tenant-scoped readers see inherited
      // publication through the same record guard used by other data readers.
      stored.data.status = 'published';
    }

    for (const app of ['city', 'sos']) {
      const appRequest = (suffix: string, body: Record<string, unknown>) => api(harness, '/v1/capabilities/' + suffix, {
        method: 'POST', token: 'admin-token', headers: { 'X-Workspace-App': app }, body,
      });
      const project = await appRequest('projects', { name: app + ' project', startDate: '2026-10-01', endDate: '2027-01-01' });
      assert.equal(project.status, 201, JSON.stringify(project.body));
      const task = await appRequest(`projects/${project.body.project.id}/tasks`, { title: app + ' scoped task' });
      assert.equal(task.status, 201, JSON.stringify(task.body));
    }
    const city = await get('read-token', 'city', 'tasks');
    assert.equal(city.status, 200, JSON.stringify(city.body.error));
    assert.deepEqual(city.body.items.map((row: any) => row.title), ['city scoped task']);
    assert.deepEqual(city.body.availableDatasets.map((row: any) => row.id), ['city-fleet']);
    assert.equal(city.body.permissions.canClosePeriod, true);
    const sources = await api(harness, '/v1/capabilities/dss/sources', {
      token: 'read-token', headers: { 'X-Workspace-App': 'city' },
    });
    assert.equal(sources.status, 200);
    assert.deepEqual(sources.body.datasets, []);
    assert.equal(sources.body.tasks.label, city.body.activeSource.label);
    const cityDataset = await get('read-token', 'city', 'city-fleet');
    assert.equal(cityDataset.status, 200);
    assert.deepEqual(cityDataset.body.items.map((row: any) => row.title), ['city-fleet row']);
    assert.equal((await get('read-token', 'city', 'sos-fleet')).status, 404);
    assert.equal((await get('admin-token', 'city', 'team-tagged')).status, 404);
    assert.equal((await get('admin-token', 'city', 'sos-fleet')).status, 404);

    const sos = await get('read-token', 'sos', 'tasks');
    assert.equal(sos.status, 200);
    assert.deepEqual(sos.body.items.map((row: any) => row.title), ['sos scoped task']);
    assert.deepEqual(sos.body.availableDatasets.map((row: any) => row.id).sort(), ['sos-fleet', 'team-tagged']);
    const org = await get('admin-token', undefined, 'tasks');
    assert.equal(org.status, 200);
    assert.deepEqual(org.body.items.map((row: any) => row.title).sort(), ['city scoped task', 'sos scoped task']);
    const viewer = await get('read-token', undefined, 'tasks');
    assert.equal(viewer.status, 200);
    assert.equal(viewer.body.permissions.canClosePeriod, false);
    assert.equal((await api(harness, '/v1/capabilities/dss/period-close', {
      method: 'POST', token: 'read-token', body: { period: '2026-12', datasetId: 'tasks' },
    })).status, 403);
  } finally {
    await harness.close();
  }
});

test('the DSS demo supports live filters without becoming a source for official period close', async () => {
  const harness = await startHarness();
  try {
    const token = 'admin-token';
    const path = '/v1/capabilities/dss/executive?days=0';
    const [live, demo] = await Promise.all([
      api(harness, path, { token }),
      api(harness, path + '&demo=true', { token }),
    ]);
    assert.equal(live.status, 200);
    assert.equal(demo.status, 200);
    assert.equal(live.body.lagging.totalReceived, 0);
    assert.equal(demo.body.demo, true);
    assert.equal(demo.body.permissions.canClosePeriod, false);
    assert.equal(demo.body.previewFingerprint, undefined);
    assert.ok(demo.body.lagging.completedCount > 0);
    assert.ok(demo.body.leading.overdueCount > 0);
    assert.ok(demo.body.timeSeries.length > 10);
    assert.equal(demo.body.workloadByAssignee.length, 5);
    assert.ok(demo.body.items.every((row: { id: string }) => row.id.startsWith('DEMO-')));

    assert.deepEqual(demo.body.demoInputs.hpdiScores, [37, 23, 24, 16]);
    assert.ok(demo.body.demoInputs.resources.some((resource: any) => resource.available === false));
    assert.ok(Object.values(demo.body.suggestions).some((suggestion: any) => suggestion.riskPct !== null && suggestion.sampleSize >= 5));
    const sosDemo = await api(harness, path + '&demo=true', { token, headers: { 'X-Workspace-App': 'sos' } });
    assert.match(sosDemo.body.activeSource.label, /Diễn tập/);
    assert.match(sosDemo.body.demoInputs.note, /sơ tán/);
    assert.deepEqual(sosDemo.body.demoInputs.hpdiScores, [48, 22, 18, 12]);

    const filtered = await api(harness, path + '&demo=true&crossDim=priority&crossValue=urgent', { token });
    assert.equal(filtered.status, 200);
    assert.ok(filtered.body.lagging.totalReceived > 0);
    assert.ok(filtered.body.lagging.totalReceived < demo.body.lagging.totalReceived);
    assert.ok(filtered.body.items.every((row: { priority: string }) => row.priority === 'urgent'));

    const close = await api(harness, '/v1/capabilities/dss/period-close', {
      method: 'POST', token, body: { demo: true },
    });
    assert.equal(close.status, 400);
  } finally {
    await harness.close();
  }
});


test('DSS source catalog offers only the primary City and SOS datasets in a fixed order', async () => {
  const harness = await startHarness();
  try {
    for (const id of ['sos-emergency-events', 'city-incidents', 'city-assets', 'city-ingest-jobs', 'sos-eop-plans']) {
      const result = await api(harness, '/v1/capabilities/datasets', {
        method: 'POST', token: 'admin-token',
        body: { slug: id, name: 'Source ' + id, entityType: 'Event', license: 'LicenseRef-Proprietary', public: false },
      });
      assert.equal(result.status, 201, JSON.stringify(result.body));
    }
    const list = (workspace?: 'city' | 'sos') => api(harness, '/v1/capabilities/dss/sources', {
      token: 'admin-token', headers: workspace ? { 'X-Workspace-App': workspace } : {},
    });
    const org = await list();
    assert.deepEqual(org.body.datasets, [
      { id: 'city-incidents', name: 'Sự cố hạ tầng · City' },
      { id: 'sos-emergency-events', name: 'Sự kiện khẩn cấp · SOS' },
    ]);
    assert.deepEqual((await list('city')).body.datasets, [org.body.datasets[0]]);
    assert.deepEqual((await list('sos')).body.datasets, [org.body.datasets[1]]);
    assert.deepEqual((await list()).body.datasets, org.body.datasets);
  } finally { await harness.close(); }
});
