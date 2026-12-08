// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import assert from 'node:assert/strict';
import test from 'node:test';
import { api, startHarness } from './testing/harness';

test('DSS GRASP produces repeatable suggestions within capacity and skills', async () => {
  const harness = await startHarness();
  const path = '/v1/capabilities/dss/resource-suggestions';
  try {
    const body = {
      seed: 19,
      resources: [{ id: 'team-a', skills: ['wiring'], capacity: 1 }, { id: 'team-b', capacity: 1 },
        { id: 'unavailable', available: false }],
      demands: [{ id: 'inspection', priority: 1 }, { id: 'safety-check', priority: 5 },
        { id: 'electrical', requiredSkills: ['wiring'], priority: 5 }],
      options: { costMatrix: [[0, 0, 0], [0, 0, 0], [0, null, 0]] },
    };
    const run = (token?: string) => api(harness, path, { method: 'POST', token, body });
    assert.equal((await run()).status, 401);
    const result = await run('read-token');
    assert.equal(result.status, 200);
    assert.equal(result.body.algorithm, 'grasp');
    assert.deepEqual(result.body.assignments.map(({ demandId, resourceId }: any) => [demandId, resourceId]),
      [['safety-check', 'team-b'], ['electrical', 'team-a']]);
    assert.deepEqual(result.body.unassigned, [{ demandId: 'inspection', reason: 'capacity' }]);
    assert.deepEqual((await run('read-token')).body, result.body);
    assert.equal((await api(harness, path, { method: 'POST', token: 'read-token', body: { ...body, seed: -1 } })).status, 400);
  } finally {
    await harness.close();
  }
});

test('DSS parses model output and retains only source-grounded suggestions', async () => {
  const harness = await startHarness();
  const path = '/v1/capabilities/dss/extract-tasks';
  const env = process.env.FAKE_TIER1_CHAT_REPLY;
  try {
    process.env.FAKE_TIER1_CHAT_REPLY = JSON.stringify({ tasks: [
      { title: 'Kiểm tra tủ điện', priority: 5, quote: 'Kiểm tra tủ điện trong ngày' },
      { title: 'Ngoài biên bản', priority: 5, quote: 'Câu này không có' },
    ] });
    const result = await api(harness, path, {
      method: 'POST', token: 'read-token', body: { text: 'Biên bản. Kiểm tra tủ điện trong ngày.' },
    });
    assert.equal(result.status, 200);
    assert.deepEqual(result.body.tasks, [{ title: 'Kiểm tra tủ điện', priority: 5, quote: 'Kiểm tra tủ điện trong ngày' }]);
    assert.equal(harness.fake.chatRequests.length, 1);
    assert.equal(harness.fake.chatRequests[0].tools, undefined);
    process.env.FAKE_TIER1_CHAT_REPLY = JSON.stringify([{ title: 'Việc A', quote: 'Việc A', priority: 2 }]);
    const array = await api(harness, path, { method: 'POST', token: 'read-token', body: { text: 'Việc A' } });
    assert.deepEqual(array.body.tasks, [{ title: 'Việc A', quote: 'Việc A', priority: 2 }]);
    process.env.FAKE_TIER1_CHAT_REPLY = 'plain text';
    assert.equal((await api(harness, path, { method: 'POST', token: 'read-token', body: { text: 'Việc A' } })).status, 502);
    assert.equal(harness.fake.chatRequests.length, 4);
    process.env.FAKE_TIER1_CHAT_REPLY = JSON.stringify({ tasks: [{ title: 'Việc B', quote: 'Việc B' }] });
    assert.equal((await api(harness, path, { method: 'POST', token: 'read-token', body: { text: 'Việc A' } })).status, 502);
  } finally {
    if (env === undefined) delete process.env.FAKE_TIER1_CHAT_REPLY;
    else process.env.FAKE_TIER1_CHAT_REPLY = env;
    await harness.close();
  }
});
