// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import assert from 'node:assert/strict';
import test from 'node:test';
import { HPDI_AUTOMATIC_PATH, HPDI_DSS_PATH, HPDI_METHOD_VERSION, HPDI_RECORDS_PATH, HPDI_SHARE_PATH, quickHpdiLevel, quickHpdiScores } from './hpdi-method';
import type { HpdiAssessmentInput } from './hpdi-method';
import { api, startHarness } from './testing/harness';
import { COLLECTIONS, ensureCollection, serviceClient } from './platform';

function assessment(): HpdiAssessmentInput {
  return {
    period: '2026-12', scope: 'Xử lý đơn hàng', profile: 'sme', industry: 'Bán lẻ', dtiSource: 'DTI-2026-12',
    axes: {
      P: { factor: 0.66, evidence: 'Nhật ký ERP ghi nhận cảnh báo có thể bỏ qua.', criteria: [
        { reference: '2.2 Tự động hóa', status: 'scored', earned: 8, max: 10 },
        { reference: '7.2 Quản lý luồng', status: 'not-applicable', reason: 'Ngoài phạm vi luồng đã chọn' },
      ] },
      D: { factor: 0.5, evidence: 'Trích xuất file mỗi giờ.', criteria: [
        { reference: '2.3 Dashboard', status: 'scored', earned: 6, max: 10 },
      ] },
      I: { factor: 0.33, evidence: 'Bản ghi trợ lý hỏi đáp.', criteria: [
        { reference: '2.3 AI/ML', status: 'scored', earned: 5, max: 10 },
      ] },
    },
  };
}

test('saves server-computed HPDI once and keeps history within the organization', async () => {
  const harness = await startHarness();
  const endpoint = HPDI_RECORDS_PATH;
  try {
    assert.equal((await api(harness, endpoint)).status, 401);
    assert.equal((await api(harness, endpoint, { token: 'member-token' })).status, 403);
    assert.equal((await api(harness, endpoint, { token: 'admin-token', headers: { 'x-workspace-app': 'city' } })).status, 400);
    const body = { ...assessment(), scores: [10, 30, 30, 30], tenant: 'org-b', createdBy: 'forged' };
    const save = (token: string, value: unknown) => api(harness, endpoint, { method: 'POST', token, body: value });
    assert.equal((await save('read-token', body)).status, 403);
    assert.equal((await save('user-token', body)).status, 403);
    const results = await Promise.all([save('admin-token', body), save('admin-token', body)]);
    assert.deepEqual(results.map(result => result.status).sort(), [200, 201]);
    assert.deepEqual(results[0].body, results[1].body);
    const record = results[0].body;
    assert.equal(record.methodVersion, HPDI_METHOD_VERSION);
    assert.equal(record.createdBy, 'admin-1');
    assert.equal(record.tenant, undefined);
    assert.deepEqual(record.scores.map((value: number) => Number(value.toFixed(2))), [70.21, 15.84, 9, 4.95]);
    assert.equal(record.axes.P.criteria[1].status, 'not-applicable');
    const list = await api(harness, endpoint + '?limit=1', { token: 'read-token' });
    assert.equal(list.status, 403);
    const adminList = await api(harness, endpoint + '?limit=1', { token: 'admin-token' });
    assert.equal(adminList.body.permissions.canSave, true);
    assert.equal(adminList.body.total, 1);
    assert.deepEqual(adminList.body.items, [record]);
    const other = await api(harness, endpoint, { token: 'other-admin-token' });
    assert.deepEqual(other.body.items, []);
    const publish = (token: string, assessmentId: string | null, version: number) => api(harness, HPDI_SHARE_PATH, {
      method: 'PUT', token, body: { target: 'org', assessmentId, version },
    });
    const dss = (token: string) => api(harness, HPDI_DSS_PATH, { token });
    assert.equal((await dss('read-token')).body.assessment, null);
    assert.equal((await publish('user-token', record.id, 0)).status, 403);
    assert.equal((await publish('other-admin-token', record.id, 0)).status, 404);
    assert.equal((await publish('admin-token', record.id, 0)).status, 200);
    const shared = (await dss('read-token')).body.assessment;
    assert.deepEqual(shared.scores, record.scores);
    assert.equal(shared.axes, undefined);
    assert.equal(shared.dtiSource, undefined);
    assert.equal((await dss('other-admin-token')).body.assessment, null);
    assert.equal((await publish('admin-token', null, 0)).status, 409);
    const state = await api(harness, HPDI_SHARE_PATH, { token: 'admin-token' });
    assert.equal((await publish('admin-token', null, state.body.shares.org.version)).status, 200);
    assert.equal((await dss('read-token')).body.assessment, null);
  } finally {
    await harness.close();
  }
});

test('requires evidence, a recognized factor and non-duplicated scored criteria on each HPDI axis', async () => {
  const harness = await startHarness();
  try {
    const invalid = [
      (body: HpdiAssessmentInput) => { body.axes.P.evidence = ' '; },
      (body: HpdiAssessmentInput) => { body.axes.P.factor = 0; },
      (body: HpdiAssessmentInput) => { body.axes.D.criteria.push(body.axes.D.criteria[0]); },
      (body: HpdiAssessmentInput) => { body.axes.P.criteria.shift(); },
      (body: HpdiAssessmentInput) => { body.axes.P.criteria[0] = { reference: '2.2', status: 'scored', earned: 11, max: 10 }; },
      (body: HpdiAssessmentInput) => { body.period = '2026-13'; },
    ];
    for (const change of invalid) {
      const body = assessment();
      change(body);
      assert.equal((await api(harness, HPDI_RECORDS_PATH, { method: 'POST', token: 'admin-token', body })).status, 400);
    }
  } finally {
    await harness.close();
  }
});

test('quick survey uses the chapter point choices and level boundaries', () => {
  assert.equal(quickHpdiScores([10, 10, null]), null);
  assert.equal(quickHpdiScores([33, 10, 10]), null);
  assert.deepEqual(quickHpdiScores([20, 10, 10]), [60, 20, 10, 10]);
  assert.deepEqual(quickHpdiScores([0, 0, 0]), [100, 0, 0, 0]);
  assert.deepEqual(quickHpdiScores([30, 30, 30]), [10, 30, 30, 30]);
  assert.deepEqual([80, 60, 40, 20, 10].map(h => quickHpdiLevel(h).slice(0, 5)), ['Mức 1', 'Mức 2', 'Mức 3', 'Mức 4', 'Mức 5']);
});

test('operational HPDI stores tenant-scoped evidence and computes a reproducible radar', async () => {
  const harness = await startHarness();
  try {
    const client = serviceClient(harness.config);
    const at = new Date(Date.now() - 1000).toISOString();
    for (const [collection, id, extra] of [
      [COLLECTIONS.projectTasks, 'task', { tenant: 'org-a:common:city', title: 'Task A', status: 'todo', assignee: 'operator', history: [{}] }],
      [COLLECTIONS.projectTasks, 'other', { tenant: 'org-b', title: 'Unrelated', status: 'todo' }],
      [COLLECTIONS.projectTasks, 'old', { tenant: 'org-a', title: 'Old', createdAt: '2000-01-01T00:00:00.000Z' }],
      [COLLECTIONS.datasets, 'source', { tenant: 'org-a', status: 'published' }],
      [COLLECTIONS.qualityRuns, 'check', { tenant: 'org-a', status: 'failed' }],
      [COLLECTIONS.ragQueries, 'rag', { tenant: 'org-a', generator: 'llm', noAnswer: false, citations: ['data'] }],
    ] as const) {
      await ensureCollection(client, collection);
      await client.base.createDocument(collection, { id, data: { id, createdAt: at, updatedAt: at, ...extra } });
    }
    const run = (token: string, target = 'org') => api(harness, HPDI_AUTOMATIC_PATH, { method: 'POST', token, body: { target } });
    assert.equal((await run('user-token')).status, 403);
    const first = await run('admin-token');
    assert.equal(first.status, 201, JSON.stringify(first.body));
    assert.deepEqual(first.body.scores, [40, 30, 20, 10]);
    const assigned = first.body.indicators.find((indicator: any) => indicator.id === 'assigned');
    assert.deepEqual([assigned.numerator, assigned.denominator], [1, 1]);
    const replay = await run('admin-token');
    assert.equal(replay.status, 200);
    assert.equal(replay.body.id, first.body.id);
    assert.equal((await api(harness, HPDI_DSS_PATH, { token: 'read-token' })).body.assessment, null);
    assert.equal((await api(harness, HPDI_SHARE_PATH, {
      method: 'PUT', token: 'admin-token', body: { target: 'sos', assessmentId: first.body.id, version: 0 },
    })).status, 409);
    const incomplete = await run('admin-token', 'sos');
    assert.equal(incomplete.status, 201);
    assert.equal(incomplete.body.scores, null);
    assert.equal((await api(harness, HPDI_SHARE_PATH, {
      method: 'PUT', token: 'admin-token', body: { target: 'sos', assessmentId: incomplete.body.id, version: 0 },
    })).status, 409);
  } finally {
    await harness.close();
  }
});
