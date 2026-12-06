// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { api, startHarness } from './testing/harness';

const signingEnv = {
  SYNAPSEDX_SIGNING_ENABLED: 'true',
  SYNAPSEDX_SIGNING_REQUIRED: 'false',
  SYNAPSEDX_SIGNING_KEY_NAME: 'test-evidence',
  SYNAPSEDX_SIGNING_AUTO_PROVISION: 'true',
};

async function uploadFile(harness: any, filename: string, bytes: Buffer, token = 'user-token') {
  const created = await api(harness, '/v1/capabilities/files', {
    method: 'POST', token,
    body: { filename, contentType: 'application/octet-stream', size: bytes.length },
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const checksum = createHash('sha256').update(bytes).digest('hex');
  const uploaded = await api(harness, `/v1/capabilities/files/${created.body.id}/content`, {
    method: 'PUT', token,
    headers: { 'content-type': 'application/octet-stream', 'x-checksum-sha256': checksum },
    buffer: bytes,
  });
  assert.equal(uploaded.status, 200, JSON.stringify(uploaded.body));
  return { id: created.body.id as string, checksum };
}

test('file signatures bind the verified bytes and survive storage changes as untrusted', async () => {
  const harness = await startHarness(signingEnv);
  try {
    const file = await uploadFile(harness, 'evidence.bin', Buffer.from('sealed evidence v1'));
    const signed = await api(harness, '/v1/capabilities/signatures', {
      method: 'POST', token: 'user-token',
      body: { kind: 'file', resourceId: file.id, purpose: 'dss-period-close' },
    });
    assert.equal(signed.status, 201, JSON.stringify(signed.body));
    assert.equal(signed.body.kind, 'file');
    assert.equal(signed.body.resourceId, file.id);
    assert.equal(signed.body.payloadHash, `sha256:${file.checksum}`);
    assert.equal(signed.body.status, 'active');
    assert.equal(signed.body.signerKind, 'user');
    assert.equal(signed.body.timestampStatus, 'valid');
    assert.ok(signed.body.envelope.signature);

    const verified = await api(harness, `/v1/capabilities/signatures/${signed.body.id}/verify`, {
      method: 'POST', token: 'user-token', body: {},
    });
    assert.equal(verified.status, 200, JSON.stringify(verified.body));
    assert.equal(verified.body.valid, true);
    assert.equal(verified.body.trusted, true);
    assert.equal(verified.body.resourceMatch, true);
    assert.equal(verified.body.timestampStatus, 'valid');

    // Replace the object: the historical signature stays cryptographically
    // valid, but the current artifact no longer matches and is untrusted.
    const replacement = Buffer.from('sealed evidence v2');
    const replacementHash = createHash('sha256').update(replacement).digest('hex');
    const replaced = await api(harness, `/v1/capabilities/files/${file.id}/content`, {
      method: 'PUT', token: 'user-token',
      headers: { 'content-type': 'application/octet-stream', 'x-checksum-sha256': replacementHash },
      buffer: replacement,
    });
    assert.equal(replaced.status, 200, JSON.stringify(replaced.body));
    const changed = await api(harness, `/v1/capabilities/signatures/${signed.body.id}/verify`, {
      method: 'POST', token: 'user-token', body: {},
    });
    assert.equal(changed.status, 200);
    assert.equal(changed.body.valid, true);
    assert.equal(changed.body.trusted, false);
    assert.equal(changed.body.resourceMatch, false);
    assert.equal(changed.body.reason, 'resource_changed');

    const deleted = await api(harness, `/v1/capabilities/files/${file.id}`, {
      method: 'DELETE', token: 'user-token',
    });
    assert.equal(deleted.status, 204, JSON.stringify(deleted.body));
    const afterDelete = await api(harness, `/v1/capabilities/signatures/${signed.body.id}/verify`, {
      method: 'POST', token: 'user-token', body: {},
    });
    assert.equal(afterDelete.status, 200, JSON.stringify(afterDelete.body));
    assert.equal(afterDelete.body.valid, true);
    assert.equal(afterDelete.body.trusted, false);
    assert.equal(afterDelete.body.resourceMatch, false);
    assert.equal(afterDelete.body.reason, 'resource_unavailable');

    const revoked = await api(harness, `/v1/capabilities/signatures/${signed.body.id}/revoke`, {
      method: 'POST', token: 'user-token', body: { reason: 'superseded by correction' },
    });
    assert.equal(revoked.status, 200, JSON.stringify(revoked.body));
    assert.equal(revoked.body.status, 'revoked');
    const afterRevoke = await api(harness, `/v1/capabilities/signatures/${signed.body.id}/verify`, {
      method: 'POST', token: 'user-token', body: {},
    });
    assert.equal(afterRevoke.body.trusted, false);
    assert.equal(afterRevoke.body.reason, 'signature_revoked');
  } finally {
    await harness.close();
  }
});

test('named default keys follow rotation, while explicitly selected versions stay pinned', async () => {
  const harness = await startHarness(signingEnv);
  try {
    const sign = (keyId?: string) => api(harness, '/v1/capabilities/signatures', {
      method: 'POST', token: 'user-token',
      body: { kind: 'payload', payload: { period: '2026-12' }, ...(keyId ? { keyId } : {}) },
    });
    const first = await sign();
    assert.equal(first.status, 201, JSON.stringify(first.body));
    const oldKey = harness.fake.signingKeys.get(first.body.envelope.keyId)!;
    oldKey.status = 'retired';
    const nextKey = { ...oldKey, id: 'a1c7b5e8-b07e-4b21-a5e8-352b1c4c2c6e', version: 2, status: 'active' };
    harness.fake.signingKeys.set(nextKey.id, nextKey);

    const second = await sign();
    assert.equal(second.status, 201, JSON.stringify(second.body));
    assert.equal(second.body.envelope.keyId, nextKey.id);

    const pinned = await sign(oldKey.id);
    assert.equal(pinned.status, 409, JSON.stringify(pinned.body));
    assert.equal(pinned.body.error.code, 'key_not_active');
  } finally {
    await harness.close();
  }
});

test('signatures are tenant scoped and inline payloads are idempotent', async () => {
  const harness = await startHarness(signingEnv);
  try {
    const body = { period: '2026-12', rows: 2, decision: 'approved' };
    const first = await api(harness, '/v1/capabilities/signatures', {
      method: 'POST', token: 'user-token',
      headers: { 'idempotency-key': 'approval-2026-12' },
      body: { kind: 'payload', payload: body, purpose: 'approval' },
    });
    assert.equal(first.status, 201, JSON.stringify(first.body));
    const replay = await api(harness, '/v1/capabilities/signatures', {
      method: 'POST', token: 'user-token',
      headers: { 'idempotency-key': 'approval-2026-12' },
      body: { kind: 'payload', payload: body, purpose: 'approval' },
    });
    assert.equal(replay.status, 200);
    assert.equal(replay.body.id, first.body.id);
    assert.equal(replay.body.replayed, true);

    const list = await api(harness, '/v1/capabilities/signatures?kind=payload', { token: 'user-token' });
    assert.equal(list.status, 200);
    assert.equal(list.body.total, 1);
    assert.equal(list.body.items[0].payloadSnapshot, undefined);

    const crossTenant = await api(harness, `/v1/capabilities/signatures/${first.body.id}`, { token: 'other-token' });
    assert.equal(crossTenant.status, 404);
    const crossVerify = await api(harness, `/v1/capabilities/signatures/${first.body.id}/verify`, {
      method: 'POST', token: 'other-token', body: {},
    });
    assert.equal(crossVerify.status, 404);
  } finally {
    await harness.close();
  }
});

test('the API is disabled unless the deployment opts in', async () => {
  const harness = await startHarness({ SYNAPSEDX_SIGNING_ENABLED: undefined });
  try {
    const denied = await api(harness, '/v1/capabilities/signatures', {
      method: 'POST', token: 'user-token',
      body: { kind: 'payload', payload: { a: 1 } },
    });
    assert.equal(denied.status, 503);
    assert.equal(denied.body.error.code, 'signing_disabled');
  } finally {
    await harness.close();
  }
});
