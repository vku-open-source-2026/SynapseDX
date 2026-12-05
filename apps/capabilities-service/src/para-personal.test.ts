// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { COLLECTIONS } from './platform';
import { api, apiBinary, startHarness } from './testing/harness';

const personalFiles = '/v1/capabilities/para/personal/files';

test('personal upload uses organization and verified subject across apps, never legacy Drive metadata', async () => {
  const harness = await startHarness();
  harness.fake.tokens.set('same-subject-other-org', { sub: 'viewer-1', org: 'org-b', scopes: ['read'] });
  try {
    const grant = await api(harness, '/v1/capabilities/workspaces/members/viewer-1', {
      method: 'PUT', token: 'admin-token', body: { productRoles: { city: ['volunteer'], sos: ['volunteer'] } },
    });
    assert.equal(grant.status, 200);
    const bytes = Buffer.from('{"văn bản":"tài liệu cá nhân"}');
    const created = await api(harness, personalFiles, {
      method: 'POST', token: 'viewer-token', headers: { 'X-Workspace-App': 'city' },
      body: { filename: 'Ghi chú.json', contentType: 'application/json', size: bytes.length, tenant: 'org-b', owner: 'admin-1' },
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const id = created.body.id;
    const upload = created.body.upload.url;
    assert.equal(upload, `${personalFiles}/${encodeURIComponent(id)}/content`);
    assert.equal(created.headers.get('cache-control'), 'private, no-store');
    assert.equal(created.body.storageKey, undefined);
    const stored = harness.fake.collections.get(COLLECTIONS.paraPersonalFiles)!.get(id)!;
    assert.equal(stored.data.owner, 'viewer-1');
    assert.equal(stored.data.tenant, 'org-a');

    const pending = await apiBinary(harness, upload, { token: 'viewer-token', headers: { 'X-Workspace-App': 'city' } });
    assert.equal(pending.status, 404);
    const unauthorizedUpload = await api(harness, upload, {
      method: 'PUT', token: 'user-token', headers: { 'content-type': 'application/json' }, buffer: bytes,
    });
    assert.equal(unauthorizedUpload.status, 404);
    const wrongMime = await api(harness, upload, {
      method: 'PUT', token: 'viewer-token', headers: { 'X-Workspace-App': 'city', 'content-type': 'text/plain' }, buffer: bytes,
    });
    assert.equal(wrongMime.status, 415);
    const wrongLength = await api(harness, upload, {
      method: 'PUT', token: 'viewer-token', headers: { 'X-Workspace-App': 'city', 'content-type': 'application/json' }, buffer: bytes.subarray(0, 5),
    });
    assert.equal(wrongLength.status, 400);
    const put = () => api(harness, upload, {
      method: 'PUT', token: 'viewer-token', headers: { 'X-Workspace-App': 'city', 'content-type': 'application/json' }, buffer: bytes,
    });
    const uploads = await Promise.all([put(), put()]);
    const checksum = createHash('sha256').update(bytes).digest('hex');
    for (const result of uploads) {
      assert.equal(result.status, 200, JSON.stringify(result.body));
      assert.equal(result.body.checksumSha256, checksum);
      assert.equal(result.body.storageKey, undefined);
    }

    const download = await apiBinary(harness, upload, { token: 'viewer-token', headers: { 'X-Workspace-App': 'sos' } });
    assert.equal(download.status, 200);
    assert.deepEqual(download.body, bytes);
    assert.equal(download.headers.get('cache-control'), 'private, no-store');
    assert.equal(download.headers.get('x-checksum-sha256'), checksum);
    for (const token of ['admin-token', 'user-token', 'other-token', 'same-subject-other-org']) {
      assert.equal((await apiBinary(harness, upload, { token })).status, 404, token);
    }
    assert.equal((await api(harness, upload, { apiKey: 'service-key' })).status, 403);
    assert.equal((await api(harness, `/v1/capabilities/files/${id}`, { token: 'admin-token' })).status, 404);
    assert.equal((await api(harness, '/v1/capabilities/files', { token: 'admin-token' })).body.items.length, 0);
    assert.equal((await api(harness, `${personalFiles}/${id}`, { method: 'DELETE', token: 'admin-token' })).status, 404);

    const del = await api(harness, `${personalFiles}/${id}`, {
      method: 'DELETE', token: 'viewer-token', headers: { 'X-Workspace-App': 'sos' },
    });
    assert.equal(del.status, 204, JSON.stringify(del.body));
    assert.ok(!harness.fake.collections.get(COLLECTIONS.paraPersonalFiles)!.has(id));
    assert.equal((await apiBinary(harness, upload, { token: 'viewer-token', headers: { 'X-Workspace-App': 'city' } })).status, 404);
  } finally {
    await harness.close();
  }
});

test('personal reservations count toward the existing file quota without entering shared listing', async () => {
  const harness = await startHarness({ SYNAPSEDX_FILES_QUOTA_BYTES: '1100', SYNAPSEDX_FILES_ALLOWED_TYPES: 'text/plain' });
  try {
    const request = (filename: string, size: number, contentType = 'text/plain') => api(harness, personalFiles, {
      method: 'POST', token: 'read-token', body: { filename, size, contentType },
    });
    assert.equal((await request('../escape.txt', 1)).status, 400);
    assert.equal((await request('unsafe.html', 1, 'text/html')).status, 415);
    const attempts = await Promise.all([request('first.txt', 700), request('second.txt', 700)]);
    assert.deepEqual(attempts.map(result => result.status).sort(), [201, 413]);
    const file = attempts.find(result => result.status === 201)!.body;
    const quota = await api(harness, '/v1/capabilities/files/quota', { token: 'admin-token' });
    assert.equal(quota.status, 200);
    assert.equal(quota.body.usedBytes, 700);
    assert.equal(quota.body.files, 0);
    const blockedShared = await api(harness, '/v1/capabilities/files', {
      method: 'POST', token: 'user-token', body: { filename: 'team.txt', contentType: 'text/plain', size: 500 },
    });
    assert.equal(blockedShared.status, 413);
    assert.equal((await api(harness, `${personalFiles}/${file.id}`, { method: 'DELETE', token: 'read-token' })).status, 204);
    assert.equal((await request('retry.txt', 700)).status, 201);
  } finally {
    await harness.close();
  }
});
