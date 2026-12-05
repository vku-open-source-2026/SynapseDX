// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import test from 'node:test';
import assert from 'node:assert/strict';
import { COLLECTIONS } from './platform';
import { api, startHarness } from './testing/harness';

async function createApproval(harness: any, overrides: Record<string, unknown> = {}, token = 'user-token') {
  return api(harness, '/v1/capabilities/approvals', {
    method: 'POST',
    token,
    body: {
      title: 'Approve dispatch',
      module: 'sos.dispatch',
      action: 'dispatch.assign',
      approverRoles: ['moderator'],
      requiredApprovals: 1,
      payload: { unit: 'u1' },
      ...overrides,
    },
  });
}

test('creates, lists and reads a tenant-scoped approval', async () => {
  const harness = await startHarness();
  try {
    const created = await createApproval(harness);
    assert.equal(created.status, 201, JSON.stringify(created.body));
    assert.equal(created.body.approval.status, 'pending');
    assert.equal(created.body.approval.requester, 'user-1');
    assert.deepEqual(created.body.approval.decisions, []);

    const list = await api(harness, '/v1/capabilities/approvals?status=pending&mine=requester', { token: 'user-token' });
    assert.equal(list.status, 200);
    assert.deepEqual(list.body.items.map((item: any) => item.id), [created.body.approval.id]);
    const approverList = await api(harness, '/v1/capabilities/approvals?mine=approver', { token: 'moderator-token' });
    assert.equal(approverList.body.items.length, 1);
    const otherTenant = await api(harness, `/v1/capabilities/approvals/${created.body.approval.id}`, { token: 'other-token' });
    assert.equal(otherTenant.status, 404);
  } finally {
    await harness.close();
  }
});

test('empty approver role sets are rejected instead of becoming any-member approvals (#81)', async () => {
  const harness = await startHarness();
  try {
    const created = await api(harness, '/v1/capabilities/approvals', {
      method: 'POST', token: 'user-token',
      body: {
        title: 'No approver', module: 'sos.dispatch', action: 'dispatch.approve',
        approverRoles: [], requiredApprovals: 1,
      },
    });
    assert.equal(created.status, 400);
    assert.equal(created.body.error.code, 'approver_roles_required');
  } finally {
    await harness.close();
  }
});

test('separation of duties, approver roles and duplicate decisions are enforced', async () => {
  const harness = await startHarness();
  try {
    const created = await createApproval(harness);
    const id = created.body.approval.id;

    const self = await api(harness, `/v1/capabilities/approvals/${id}/decide`, {
      method: 'POST', token: 'user-token', body: { decision: 'approve' },
    });
    assert.equal(self.status, 403);
    assert.equal(self.body.error.code, 'self_approval_forbidden');

    const reader = await api(harness, `/v1/capabilities/approvals/${id}/decide`, {
      method: 'POST', token: 'read-token', body: { decision: 'approve' },
    });
    assert.equal(reader.status, 403);
    assert.equal(reader.body.error.code, 'approver_role_required');

    const approved = await api(harness, `/v1/capabilities/approvals/${id}/decide`, {
      method: 'POST', token: 'moderator-token', body: { decision: 'approve', note: 'checked' },
    });
    assert.equal(approved.status, 200, JSON.stringify(approved.body));
    assert.equal(approved.body.approval.status, 'approved');
    assert.equal(approved.body.approval.decisions[0].actor, 'moderator-1');

    const duplicate = await api(harness, `/v1/capabilities/approvals/${id}/decide`, {
      method: 'POST', token: 'moderator-token', body: { decision: 'approve' },
    });
    assert.equal(duplicate.status, 409);
    assert.equal(duplicate.body.error.code, 'approval_not_pending');
  } finally {
    await harness.close();
  }
});

test('required approvals accumulate and a reject closes the request', async () => {
  const harness = await startHarness();
  try {
    const two = await createApproval(harness, { requiredApprovals: 2, approverRoles: ['moderator', 'admin'] });
    const id = two.body.approval.id;
    const first = await api(harness, `/v1/capabilities/approvals/${id}/decide`, {
      method: 'POST', token: 'moderator-token', body: { decision: 'approve' },
    });
    assert.equal(first.status, 200);
    assert.equal(first.body.approval.status, 'pending');
    const second = await api(harness, `/v1/capabilities/approvals/${id}/decide`, {
      method: 'POST', token: 'admin-token', body: { decision: 'approve' },
    });
    assert.equal(second.status, 200);
    assert.equal(second.body.approval.status, 'approved');

    const rejected = await createApproval(harness, { title: 'Reject me', requiredApprovals: 1 });
    const reject = await api(harness, `/v1/capabilities/approvals/${rejected.body.approval.id}/decide`, {
      method: 'POST', token: 'moderator-token', body: { decision: 'reject', note: 'unsafe' },
    });
    assert.equal(reject.status, 200);
    assert.equal(reject.body.approval.status, 'rejected');
  } finally {
    await harness.close();
  }
});

test('only the requester or an administrator can cancel a pending approval', async () => {
  const harness = await startHarness();
  try {
    const created = await createApproval(harness);
    const id = created.body.approval.id;
    const denied = await api(harness, `/v1/capabilities/approvals/${id}/cancel`, { method: 'POST', token: 'moderator-token' });
    assert.equal(denied.status, 403);
    assert.equal(denied.body.error.code, 'cancel_forbidden');
    const cancelled = await api(harness, `/v1/capabilities/approvals/${id}/cancel`, { method: 'POST', token: 'user-token' });
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.body.approval.status, 'cancelled');
    const again = await api(harness, `/v1/capabilities/approvals/${id}/cancel`, { method: 'POST', token: 'user-token' });
    assert.equal(again.status, 409);
  } finally {
    await harness.close();
  }
});

test('concurrent authorized decisions both count toward quorum', async () => {
  const h = await startHarness();
  try {
    const created = await createApproval(h, { requiredApprovals: 2, approverRoles: ['moderator', 'admin'] });
    const path = `/v1/capabilities/approvals/${created.body.approval.id}`;
    const decisions = await Promise.all(['moderator-token', 'admin-token'].map(token =>
      api(h, path + '/decide', { method: 'POST', token, body: { decision: 'approve' } })));
    for (const response of decisions) assert.equal(response.status, 200, JSON.stringify(response.body));
    const result = await api(h, path, { token: 'user-token' });
    assert.equal(result.body.approval.status, 'approved');
    assert.deepEqual(result.body.approval.decisions.map((d: any) => d.actor).sort(), ['admin-1', 'moderator-1']);
  } finally {
    await h.close();
  }
});


test('linked approval preserves the decision when its parent update fails and retries it once', async () => {
  const h = await startHarness();
  try {
    const entityId = 'timesheet-qa';
    const created = await createApproval(h, { module: 'people.timesheet', entityId });
    assert.equal(created.status, 201);
    const { id, tenant, createdAt } = created.body.approval;
    const path = `/v1/capabilities/approvals/${id}`;
    h.fake.collections.set(COLLECTIONS.timesheets, new Map());
    const timesheets = h.fake.collections.get(COLLECTIONS.timesheets)!;
    timesheets.set(entityId, {
      id: entityId, version: 1, createdAt, updatedAt: createdAt,
      data: { id: entityId, tenant, approvalId: id, status: 'submitted' },
    });

    h.fake.failBaseUpdateOnCall = h.fake.baseDocumentUpdateCalls + 2;
    const decision = await api(h, path + '/decide', {
      method: 'POST', token: 'moderator-token', body: { decision: 'approve', note: 'Reviewed hours' },
    });
    assert.equal(decision.status, 200, JSON.stringify(decision.body));
    assert.equal(decision.body.approval.status, 'approved');
    assert.deepEqual(decision.body.approval.synchronization, { status: 'pending', reason: 'dependency_unavailable' });
    assert.equal(timesheets.get(entityId)?.data.status, 'submitted');
    const listed = await api(h, '/v1/capabilities/approvals?status=approved', { token: 'moderator-token' });
    assert.equal(listed.body.items[0].canRetrySync, true);
    const get = await api(h, path, { token: 'user-token' });
    assert.deepEqual(get.body.approval.synchronization, decision.body.approval.synchronization);
    assert.equal(get.body.approval.canRetrySync, undefined);
    const retry = (token: string) => api(h, path + '/retry-sync', { method: 'POST', token });
    assert.equal((await retry('user-token')).status, 403);
    assert.equal((await retry('other-token')).status, 404);
    const results = await Promise.all([retry('moderator-token'), retry('moderator-token')]);
    for (const result of results) {
      assert.equal(result.status, 200, JSON.stringify(result.body));
      assert.equal(result.body.approval.synchronization.status, 'applied');
      assert.deepEqual(result.body.approval.decisions, decision.body.approval.decisions);
    }
    assert.equal(timesheets.get(entityId)?.data.status, 'approved');
    assert.equal(timesheets.get(entityId)?.data.note, 'Reviewed hours');
    assert.equal(timesheets.get(entityId)?.version, 2);
  } finally {
    await h.close();
  }
});

test('legacy terminal approval rechecks the current parent link before marking synchronization applied', async () => {
  const h = await startHarness();
  try {
    const entityId = 'legacy-timesheet';
    const created = await createApproval(h, { module: 'timesheets', entityId });
    assert.equal(created.status, 201);
    const { id, tenant, createdAt } = created.body.approval;
    const path = `/v1/capabilities/approvals/${id}`;
    const approval = h.fake.collections.get(COLLECTIONS.approvals)!.get(id)!;
    Object.assign(approval.data, {
      status: 'rejected', decisions: [{ actor: 'moderator-1', decision: 'reject', at: createdAt }],
    });
    h.fake.collections.set(COLLECTIONS.timesheets, new Map());
    const timesheets = h.fake.collections.get(COLLECTIONS.timesheets)!;
    const parent = {
      id: entityId, version: 1, createdAt, updatedAt: createdAt,
      data: { id: entityId, tenant, approvalId: 'different-approval', status: 'rejected' },
    };
    timesheets.set(entityId, parent);
    const retry = () => api(h, path + '/retry-sync', { method: 'POST', token: 'moderator-token' });
    const conflict = await retry();
    assert.equal(conflict.status, 200, JSON.stringify(conflict.body));
    assert.deepEqual(conflict.body.approval.synchronization, { status: 'pending', reason: 'target_changed' });
    assert.equal(timesheets.get(entityId)?.data.approvalId, 'different-approval');
    parent.data.approvalId = id;
    const synced = await retry();
    assert.equal(synced.body.approval.synchronization.status, 'applied');
    assert.equal(timesheets.get(entityId)?.version, 1);
  } finally {
    await h.close();
  }
});
