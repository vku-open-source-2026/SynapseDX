// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import assert from 'node:assert/strict';
import test from 'node:test';
import { HPDI_METHOD_VERSION, HPDI_RECORDS_PATH, quickHpdiLevel, quickHpdiScores } from './hpdi-method';
import type { HpdiAssessmentInput } from './hpdi-method';
import { api, startHarness } from './testing/harness';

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
    const results = await Promise.all([save('user-token', body), save('user-token', body)]);
    assert.deepEqual(results.map(result => result.status).sort(), [200, 201]);
    assert.deepEqual(results[0].body, results[1].body);
    const record = results[0].body;
    assert.equal(record.methodVersion, HPDI_METHOD_VERSION);
    assert.equal(record.createdBy, 'user-1');
    assert.equal(record.tenant, undefined);
    assert.deepEqual(record.scores.map((value: number) => Number(value.toFixed(2))), [70.21, 15.84, 9, 4.95]);
    assert.equal(record.axes.P.criteria[1].status, 'not-applicable');
    const list = await api(harness, endpoint + '?limit=1', { token: 'read-token' });
    assert.equal(list.body.permissions.canSave, false);
    assert.equal(list.body.total, 1);
    assert.deepEqual(list.body.items, [record]);
    const other = await api(harness, endpoint, { token: 'other-admin-token' });
    assert.deepEqual(other.body.items, []);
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
