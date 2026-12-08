// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import test from 'node:test';
import assert from 'node:assert/strict';
import { api, createDataset, startHarness } from './testing/harness';

test('management context derives additive roles from verified scopes', async () => {
  const harness = await startHarness();
  try {
    const operator = await api(harness, '/v1/capabilities/management/context', { token: 'user-token' });
    assert.equal(operator.status, 200);
    assert.deepEqual(operator.body.roles.sort(), ['manager', 'operator']);
    assert.ok(operator.body.permissions.includes('datasets:write'));
    assert.ok(operator.body.permissions.includes('records:write'));
    assert.equal(operator.body.permissions.includes('moderation:write'), false);

    const reader = await api(harness, '/v1/capabilities/management/context', { token: 'read-token' });
    assert.equal(reader.status, 200);
    assert.deepEqual(reader.body.roles, ['manager']);
    assert.equal(reader.body.permissions.includes('datasets:write'), false);
    assert.ok(reader.body.permissions.includes('audit:read'));

    const moderator = await api(harness, '/v1/capabilities/management/context', { token: 'moderator-token' });
    assert.equal(moderator.status, 200);
    assert.deepEqual(moderator.body.roles.sort(), ['manager', 'moderator']);
    assert.ok(moderator.body.permissions.includes('moderation:write'));

    const admin = await api(harness, '/v1/capabilities/management/context', { token: 'admin-token' });
    assert.equal(admin.status, 200);
    assert.deepEqual(admin.body.roles, ['admin']);
    assert.ok(admin.body.permissions.includes('users:read'));
    assert.ok(admin.body.permissions.includes('settings:write'));

    assert.equal((await api(harness, '/v1/capabilities/management/context')).status, 401);
  } finally {
    await harness.close();
  }
});

test('operator submits a public draft for review; only a moderator can decide', async () => {
  const harness = await startHarness();
  try {
    await createDataset(harness, { slug: 'review-me', name: 'Review me', public: true });

    const submitted = await api(harness, '/v1/capabilities/management/datasets/review-me/submit-review', {
      method: 'POST', token: 'user-token', body: { note: 'ready for peer review' },
    });
    assert.equal(submitted.status, 200);
    assert.equal(submitted.body.reviewStatus, 'pending');
    assert.ok(submitted.body.reviewSubmittedAt);

    const queue = await api(harness, '/v1/capabilities/management/review-queue', { token: 'moderator-token' });
    assert.equal(queue.status, 200);
    assert.deepEqual(queue.body.items.map((item: any) => item.id), ['review-me']);

    const forbidden = await api(harness, '/v1/capabilities/management/datasets/review-me/approve', {
      method: 'POST', token: 'user-token',
    });
    assert.equal(forbidden.status, 403);
    assert.equal(forbidden.body.error.code, 'moderation_forbidden');

    const approved = await api(harness, '/v1/capabilities/management/datasets/review-me/approve', {
      method: 'POST', token: 'moderator-token', body: { note: 'license and schema look good' },
    });
    assert.equal(approved.status, 200);
    assert.equal(approved.body.reviewStatus, 'approved');
    assert.equal(approved.body.reviewedBy, 'moderator-1');
    assert.ok(approved.body.reviewedAt);

    const second = await api(harness, '/v1/capabilities/management/datasets/review-me/approve', {
      method: 'POST', token: 'moderator-token',
    });
    assert.equal(second.status, 409);
    assert.equal(second.body.error.code, 'review_not_pending');
  } finally {
    await harness.close();
  }
});

test('reject requires a note and keeps the dataset unpublished', async () => {
  const harness = await startHarness();
  try {
    await createDataset(harness, { slug: 'reject-me', name: 'Reject me', public: true });
    await api(harness, '/v1/capabilities/management/datasets/reject-me/submit-review', {
      method: 'POST', token: 'user-token',
    });

    const missingNote = await api(harness, '/v1/capabilities/management/datasets/reject-me/reject', {
      method: 'POST', token: 'moderator-token', body: { note: '' },
    });
    assert.equal(missingNote.status, 400);
    assert.equal(missingNote.body.error.code, 'review_note_required');

    const rejected = await api(harness, '/v1/capabilities/management/datasets/reject-me/reject', {
      method: 'POST', token: 'moderator-token', body: { note: 'personal data must be removed' },
    });
    assert.equal(rejected.status, 200);
    assert.equal(rejected.body.reviewStatus, 'rejected');
    assert.equal(rejected.body.reviewNote, 'personal data must be removed');
    assert.equal(rejected.body.status, 'draft');
  } finally {
    await harness.close();
  }
});

test('a wildcard organization member is not projected into the management console', async () => {
  const harness = await startHarness();
  try {
    const context = await api(harness, '/v1/capabilities/management/context', { token: 'member-token' });
    assert.equal(context.status, 200);
    assert.deepEqual(context.body.roles, []);
    assert.deepEqual(context.body.permissions, []);
    const summary = await api(harness, '/v1/capabilities/management/summary', { token: 'member-token' });
    assert.equal(summary.status, 403);
    assert.equal(summary.body.error.code, 'management_forbidden');
  } finally {
    await harness.close();
  }
});

test('verified organization-admin projection is cached across page requests', async () => {
  const harness = await startHarness();
  try {
    const meCalls = () => harness.fake.requests.filter((request) => request.path === '/v1/auth/me').length;
    const before = meCalls();
    for (let index = 0; index < 4; index += 1) {
      const context = await api(harness, '/v1/capabilities/management/context', { token: 'admin-token' });
      assert.equal(context.status, 200);
      assert.deepEqual(context.body.roles, ['admin']);
    }
    assert.equal(meCalls() - before, 1);
  } finally {
    await harness.close();
  }
});

test('a viewer sees summary counts but not the audit projection', async () => {
  const harness = await startHarness();
  try {
    await createDataset(harness, { slug: 'viewer-a', name: 'Viewer A', public: true });
    const context = await api(harness, '/v1/capabilities/management/context', { token: 'viewer-token' });
    assert.equal(context.status, 200);
    assert.deepEqual(context.body.roles, ['viewer']);
    assert.equal(context.body.permissions.includes('audit:read'), false);
    const summary = await api(harness, '/v1/capabilities/management/summary', { token: 'viewer-token' });
    assert.equal(summary.status, 200);
    assert.deepEqual(summary.body.recentAudit, []);
    assert.equal(summary.body.datasets.total, 1);
  } finally {
    await harness.close();
  }
});

test('review lane is tenant-scoped and refuses private or published datasets', async () => {
  const harness = await startHarness();
  try {
    await createDataset(harness, { slug: 'tenant-a', name: 'Tenant A', public: true });
    const crossTenant = await api(harness, '/v1/capabilities/management/datasets/tenant-a/submit-review', {
      method: 'POST', token: 'other-token',
    });
    assert.equal(crossTenant.status, 404);

    await createDataset(harness, { slug: 'private-draft', name: 'Private', public: false, license: 'LicenseRef-Proprietary' });
    const privateReview = await api(harness, '/v1/capabilities/management/datasets/private-draft/submit-review', {
      method: 'POST', token: 'user-token',
    });
    assert.equal(privateReview.status, 409);
    assert.equal(privateReview.body.error.code, 'dataset_not_public');

    await createDataset(harness, { slug: 'live', name: 'Live', public: true });
    await api(harness, '/v1/capabilities/datasets/live/publish', { method: 'POST', token: 'user-token' });
    const publishedReview = await api(harness, '/v1/capabilities/management/datasets/live/submit-review', {
      method: 'POST', token: 'user-token',
    });
    assert.equal(publishedReview.status, 409);
    assert.equal(publishedReview.body.error.code, 'already_published');
  } finally {
    await harness.close();
  }
});

test('administrators can inspect and assign team roles', async () => {
  const harness = await startHarness();
  try {
    const team = await api(harness, '/v1/capabilities/management/team', { token: 'admin-token' });
    assert.equal(team.status, 200);
    assert.equal(team.body.members.length, 2);
    assert.equal(team.body.roles[0].slug, 'admin');
    assert.equal((await api(harness, '/v1/capabilities/management/team', { token: 'user-token' })).status, 403);

    const role = await api(harness, '/v1/capabilities/management/team/roles', {
      method: 'POST', token: 'admin-token', body: { slug: 'moderator', description: 'Peer reviewer' },
    });
    assert.equal(role.status, 201, JSON.stringify(role.body));
    assert.equal(role.body.role.slug, 'moderator');
    assert.equal((await api(harness, '/v1/capabilities/management/team/roles', {
      method: 'POST', token: 'user-token', body: { slug: 'nope' },
    })).status, 403);

    const assigned = await api(harness, '/v1/capabilities/management/team/user-2/roles', {
      method: 'POST', token: 'admin-token', body: { roleId: 'role-operator' },
    });
    assert.equal(assigned.status, 200);
    const roles = await api(harness, '/v1/capabilities/management/team/user-2/roles', { token: 'admin-token' });
    assert.equal(roles.status, 200);
    assert.equal(roles.body.roles[0].slug, 'operator');
    const removed = await api(harness, '/v1/capabilities/management/team/user-2/roles/role-operator', {
      method: 'DELETE', token: 'admin-token',
    });
    assert.equal(removed.status, 200);
    const summary = await api(harness, '/v1/capabilities/management/summary', { token: 'admin-token' });
    assert.ok(summary.body.recentAudit.some((item: any) => item.action === 'team.role.assign'));
  } finally {
    await harness.close();
  }
});

test('organization administrators can create, list and revoke scoped API keys', async () => {
  const harness = await startHarness();
  try {
    assert.equal((await api(harness, '/v1/capabilities/management/api-keys', { token: 'user-token' })).status, 403);
    assert.equal((await api(harness, '/v1/capabilities/management/api-keys', { apiKey: 'service-key' })).status, 403);
    assert.equal((await api(harness, '/v1/capabilities/management/api-keys', { apiKey: 'workspace-admin-key' })).status, 403);
    const foreignAccount = await api(harness, '/v1/capabilities/management/api-keys?accountId=acct-b', { token: 'admin-token' });
    assert.equal(foreignAccount.status, 403);
    assert.equal(foreignAccount.body.error.code, 'account_forbidden');
    const initial = await api(harness, '/v1/capabilities/management/api-keys', { token: 'admin-token' });
    assert.equal(initial.status, 200);
    assert.equal(initial.body.account, 'acct-a');
    assert.ok(Array.isArray(initial.body.keys));

    const created = await api(harness, '/v1/capabilities/management/api-keys', {
      method: 'POST', token: 'admin-token',
      body: { name: 'Tier-3 plugin sync', scopes: ['synapsedx:workspace:admin'], expiresInSeconds: 86400 },
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    assert.match(created.body.key.apiKey, /^synapseone_test_/);
    assert.equal(created.body.key.warning, 'Save this API key now. It is shown only once.');
    assert.equal(created.headers.get('cache-control'), 'no-store');

    const workspaceAccess = await api(harness, '/v1/capabilities/workspaces/catalog', {
      apiKey: created.body.key.apiKey,
    });
    assert.equal(workspaceAccess.status, 200, JSON.stringify(workspaceAccess.body));

    const listed = await api(harness, '/v1/capabilities/management/api-keys', { token: 'admin-token' });
    assert.equal(listed.status, 200);
    assert.ok(!JSON.stringify(listed.body).includes(created.body.key.apiKey));
    const metadata = listed.body.keys.find((item: any) => item.id === created.body.key.id);
    assert.equal(metadata.name, 'Tier-3 plugin sync');
    assert.deepEqual(metadata.scopes, ['synapsedx:workspace:admin']);
    assert.equal(metadata.revokedAt, null);

    const invalid = await api(harness, '/v1/capabilities/management/api-keys', {
      method: 'POST', token: 'admin-token', body: { name: 'bad', scopes: ['*'], expiresInSeconds: 10 },
    });
    assert.equal(invalid.status, 400);

    const revoked = await api(harness, `/v1/capabilities/management/api-keys/${encodeURIComponent(created.body.key.id)}`, {
      method: 'DELETE', token: 'admin-token',
    });
    assert.equal(revoked.status, 200);
    const revokedAccess = await api(harness, '/v1/capabilities/workspaces/catalog', {
      apiKey: created.body.key.apiKey,
    });
    assert.equal(revokedAccess.status, 401);
    const after = await api(harness, '/v1/capabilities/management/api-keys', { token: 'admin-token' });
    assert.ok(after.body.keys.find((item: any) => item.id === created.body.key.id).revokedAt);
    const summary = await api(harness, '/v1/capabilities/management/summary', { token: 'admin-token' });
    assert.ok(summary.body.recentAudit.some((item: any) => item.action === 'api_keys.create'));
    assert.ok(summary.body.recentAudit.some((item: any) => item.action === 'api_keys.revoke'));
  } finally {
    await harness.close();
  }
});

test('tenant settings enforce review before publication', async () => {
  const harness = await startHarness();
  try {
    const initial = await api(harness, '/v1/capabilities/management/settings', { token: 'admin-token' });
    assert.equal(initial.status, 200);
    assert.equal(initial.body.settings.requireReview, false);
    assert.equal((await api(harness, '/v1/capabilities/management/settings', { token: 'user-token' })).status, 200);

    const changed = await api(harness, '/v1/capabilities/management/settings', {
      method: 'PATCH', token: 'admin-token', body: { requireReview: true },
    });
    assert.equal(changed.status, 200);
    assert.equal(changed.body.settings.requireReview, true);
    assert.equal((await api(harness, '/v1/capabilities/management/settings', { token: 'read-token' })).status, 200);
    assert.equal((await api(harness, '/v1/capabilities/management/settings', {
      method: 'PATCH', token: 'user-token', body: { requireReview: false },
    })).status, 403);

    await createDataset(harness, { slug: 'gated', name: 'Gated', public: true });
    const blocked = await api(harness, '/v1/capabilities/datasets/gated/publish', { method: 'POST', token: 'user-token' });
    assert.equal(blocked.status, 409);
    assert.equal(blocked.body.error.code, 'review_required');

    await api(harness, '/v1/capabilities/management/datasets/gated/submit-review', { method: 'POST', token: 'user-token' });
    await api(harness, '/v1/capabilities/management/datasets/gated/approve', { method: 'POST', token: 'moderator-token' });
    const published = await api(harness, '/v1/capabilities/datasets/gated/publish', { method: 'POST', token: 'user-token' });
    assert.equal(published.status, 200);
    assert.equal(published.body.status, 'published');
  } finally {
    await harness.close();
  }
});

test('summary reports status and review counts for the caller tenant', async () => {
  const harness = await startHarness();
  try {
    await createDataset(harness, { slug: 'summary-a', name: 'Summary A', public: true });
    await createDataset(harness, { slug: 'summary-b', name: 'Summary B', public: true });
    await api(harness, '/v1/capabilities/management/datasets/summary-a/submit-review', {
      method: 'POST', token: 'user-token',
    });
    const summary = await api(harness, '/v1/capabilities/management/summary', { token: 'user-token' });
    assert.equal(summary.status, 200);
    assert.equal(summary.body.datasets.total, 2);
    assert.equal(summary.body.datasets.draft, 2);
    assert.equal(summary.body.datasets.pendingReview, 1);
    assert.ok(Array.isArray(summary.body.recentAudit));
    assert.ok(summary.body.recentAudit.some((item: any) => item.action === 'dataset.review.submit'));
    assert.equal(summary.body.datasets.published, 0);

    const ai = summary.body.aiTransformation;
    assert.ok(ai, 'aiTransformation telemetry should be included in summary');
    assert.equal(ai.counts.intelligence.agentRuntimeAvailable, true);
    assert.equal(ai.counts.hitl.pendingDatasetReviews, 1);
    const eb = ai.effortBreakdown;
    assert.equal(eb.aiAssistedPct + eb.workflowAutoPct + eb.hitlGatePct + eb.manualPct, 100);
    assert.equal(eb.estimatedEffortSavedPct, eb.aiAssistedPct + eb.workflowAutoPct);
    assert.equal(ai.workflows.length, 5);
    for (const wf of ai.workflows) {
      assert.equal(wf.aiPct + wf.automatedPct + wf.hitlPct + wf.manualPct, 100);
      assert.equal(wf.effortSavedPct, wf.aiPct + wf.automatedPct);
    }
  } finally {
    await harness.close();
  }
});

test('Diễn tập: a reviewed storm summary publishes exactly the reviewed projection', async () => {
  const harness = await startHarness();
  const id = 'exercise-road-closures';
  const base = '/v1/capabilities/datasets';
  const dataset = base + '/' + id;
  const lane = '/v1/capabilities/management/datasets/' + id;
  const operator = 'user-token';
  const moderator = 'moderator-token';
  const post = (path: string, token: string, body = {}) => api(harness, path, { method: 'POST', token, body });
  const catalog = async () => (await api(harness, base + '?publicOnly=true')).body.map((row: any) => row.id);
  const hidden = async () => {
    assert.deepEqual(await catalog(), []);
    assert.deepEqual((await api(harness, dataset + '/entities')).body, []);
  };
  try {
    const settings = await api(harness, '/v1/capabilities/management/settings', {
      token: 'admin-token', method: 'PATCH', body: { requireReview: true },
    });
    assert.equal(settings.body.settings.requireReview, true);
    const created = await createDataset(harness, {
      slug: id, name: 'Diễn tập • Storm road closures', entityType: 'RoadClosureSummary',
      description: 'Synthetic flood exercise counts. Publisher: Exercise Desk. Updated: 2026-12-07.',
      schemaVersion: '1.0.0', license: 'CC-BY-4.0',
    });
    assert.equal(created.status, 201);
    const source = { area: 'Sector A', closedRoads: 2, internalNote: 'exercise-only' };
    const publicRow = { area: source.area, closedRoads: source.closedRoads };
    assert.equal((await post(dataset + '/records', operator, { id: 'sector-a', data: publicRow })).status, 201);
    await hidden();
    assert.equal((await post(lane + '/submit-review', operator)).body.reviewStatus, 'pending');
    assert.equal((await post(lane + '/reject', moderator, { note: 'Confirm the exercise count.' })).body.status, 'draft');
    await hidden();
    assert.equal((await post(dataset + '/publish', operator)).status, 409);
    assert.equal((await post(lane + '/submit-review', operator)).body.reviewStatus, 'pending');
    assert.equal((await post(lane + '/approve', moderator)).body.status, 'draft');

    const corrected = { ...publicRow, closedRoads: 3 };
    assert.equal((await api(harness, dataset + '/records/sector-a', {
      method: 'PATCH', token: operator, body: { data: corrected },
    })).status, 200);
    const stale = await post(dataset + '/publish', operator);
    assert.equal(stale.body.error.code, 'review_snapshot_changed');
    await hidden();
    await post(lane + '/submit-review', operator);
    assert.equal((await api(harness, dataset, { method: 'PATCH', token: operator,
      body: { description: 'Source: synthetic storm exercise. Publisher: Exercise Desk. Updated: 2026-12-07.' },
    })).status, 200);
    assert.equal((await post(lane + '/approve', moderator)).body.error.code, 'review_snapshot_changed');
    await post(lane + '/submit-review', operator);
    const approved = await post(lane + '/approve', moderator);
    assert.equal(approved.body.reviewStatus, 'approved');
    await hidden();
    const published = await post(dataset + '/publish', operator);
    assert.equal(published.body.status, 'published');
    assert.deepEqual(await catalog(), [id]);
    const metadata = (await api(harness, dataset)).body;
    const catalogEntry = (await api(harness, base + '?publicOnly=true')).body[0];
    for (const field of ['reviewNote', 'reviewedBy', 'reviewSubmittedBy', 'owner', 'tenant', 'pendingEvents']) {
      assert.equal(field in metadata, false);
      assert.equal(field in catalogEntry, false);
    }
    assert.equal(catalogEntry.license, 'CC-BY-4.0');
    const entities = await api(harness, dataset + '/entities');
    assert.equal(entities.headers.get('x-lds-license'), 'CC-BY-4.0');
    assert.deepEqual(entities.body.map((entity: any) => entity.data), [corrected]);
    const frozen = await api(harness, dataset + '/records/sector-a', {
      method: 'PATCH', token: operator, body: { data: publicRow },
    });
    assert.equal(frozen.body.error.code, 'review_required');
    assert.deepEqual((await api(harness, dataset + '/entities')).body, entities.body);
    const audit = (await api(harness, '/v1/capabilities/management/summary', { token: moderator })).body.recentAudit;
    assert.ok(audit.some((entry: any) => entry.action === 'dataset.publish' && entry.actor === 'user-1'
      && entry.details?.reviewSnapshot === approved.body.reviewSnapshot));
    assert.equal((await post(dataset + '/revoke', operator)).body.status, 'revoked');
    await hidden();
    assert.equal((await api(harness, '/v1/lds/datasources/' + published.body.ldsDatasourceId + '/entities')).status, 404);
  } finally {
    await harness.close();
  }
});
