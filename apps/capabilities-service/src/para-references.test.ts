// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import assert from 'node:assert/strict';
import test from 'node:test';
import { type Harness, type RequestOptions, api, apiBinary, startHarness } from './testing/harness';

const BASE = '/v1/capabilities/para/';
const MINE = 'personal:mine';
const PINS = 'personal:pins';
const SHARES = 'res:member-shares';

function browse(h: Harness, token: string, filter: Record<string, string> = {}, headers?: RequestOptions['headers']) {
  return api(h, BASE + 'tree?' + new URLSearchParams(filter), { token, headers });
}

async function upload(h: Harness, token: string, filename: string, text = 'quantity\n42\n', contentType = 'text/csv') {
  const bytes = Buffer.from(text);
  const file = await api(h, BASE + 'personal/files', {
    method: 'POST', token, body: { filename, contentType, size: bytes.length },
  });
  assert.equal(file.status, 201, JSON.stringify(file.body));
  assert.match(file.body.id, /^pf:/);
  const content = await api(h, file.body.upload.url, {
    method: 'PUT', token, buffer: bytes, headers: { 'content-type': contentType },
  });
  assert.equal(content.status, 200, JSON.stringify(content.body));
  return { id: file.body.id as string, bytes, contentPath: file.body.upload.url as string };
}

test('private originals, member share aliases and pins are owner-isolated and revocable', async () => {
  const h = await startHarness();
  try {
    const owner = 'read-token';
    const colleague = 'user-token';
    const file = await upload(h, owner, 'private-inventory.csv');
    const mine = await browse(h, owner, { nodeId: MINE, scope: 'direct' });
    assert.equal(mine.status, 200);
    assert.equal(mine.body.items[0].id, file.id);
    assert.equal(mine.body.items[0].storageKind, 'personal');
    assert.equal(mine.body.items[0].pinned, false);
    assert.equal(mine.body.items[0].canShare, true);
    assert.ok(mine.body.nodes.some((node: any) => node.id === SHARES && !node.canDeposit && node.canReceiveShare));
    assert.equal((await browse(h, colleague, { nodeId: MINE })).body.total, 0);
    assert.equal((await api(h, file.contentPath, { token: colleague })).status, 404);
    assert.equal((await api(h, BASE + 'personal/files/' + encodeURIComponent(file.id) + '/shares', { token: 'admin-token' })).status, 404);
    const machine = await api(h, BASE + 'tree?treeOnly=true', { apiKey: 'service-key' });
    assert.equal(machine.status, 200);
    assert.ok(!machine.body.nodes.some((node: any) => node.id === MINE || node.id === PINS));

    const share = (nodeId: string, token = owner) => api(h, BASE + 'shares', {
      method: 'POST', token, body: { fileId: file.id, nodeId },
    });
    assert.equal((await share('res:library')).status, 403);
    assert.equal((await share(MINE)).status, 404);
    assert.equal((await share(SHARES, colleague)).status, 404);
    const made = await share(SHARES);
    assert.equal(made.status, 201, JSON.stringify(made.body));
    const alias = made.body.share.id;
    assert.match(alias, /^ps:/);
    const repeated = await share(SHARES);
    assert.equal(repeated.status, 200);
    assert.equal(repeated.body.share.id, alias);

    const folder = await browse(h, colleague, { nodeId: SHARES });
    assert.equal(folder.body.items[0].id, alias);
    assert.equal(folder.body.items[0].storageKind, 'shared');
    assert.equal(folder.body.items[0].canMove, false);
    assert.equal(folder.body.items[0].canRevokeShare, false);
    const aliasPath = BASE + 'shares/' + encodeURIComponent(alias);
    const downloaded = await apiBinary(h, aliasPath + '/content', { token: colleague });
    assert.equal(downloaded.status, 200);
    assert.deepEqual(downloaded.body, file.bytes);
    assert.equal((await api(h, aliasPath + '/content', { token: 'other-token' })).status, 404);
    assert.equal((await api(h, aliasPath, { method: 'DELETE', token: colleague })).status, 404);

    const pinPath = BASE + 'pins/file/' + encodeURIComponent(alias);
    assert.equal((await api(h, pinPath, { method: 'PUT', token: colleague })).status, 200);
    assert.equal((await api(h, pinPath, { method: 'PUT', token: colleague })).status, 200);
    const pinned = await browse(h, colleague, { nodeId: PINS, scope: 'direct' });
    assert.equal(pinned.body.total, 1);
    assert.equal(pinned.body.items[0].id, alias);
    assert.equal(pinned.body.items[0].paraNodeId, SHARES);
    assert.equal(pinned.body.items[0].pinned, true);
    assert.equal((await browse(h, owner, { nodeId: PINS })).body.total, 0);

    const list = await api(h, BASE + 'personal/files/' + encodeURIComponent(file.id) + '/shares', { token: owner });
    assert.deepEqual(list.body.items.map((row: any) => row.id), [alias]);
    const manifest = await api(h, BASE + 'sovereign-manifest', { token: owner });
    assert.ok(!manifest.body.items.some((item: any) => [alias, file.id].includes(item.id)));
    assert.ok(!manifest.body.nodes.some((node: any) => [MINE, PINS].includes(node.id)));

    assert.equal((await api(h, aliasPath, { method: 'DELETE', token: owner })).status, 200);
    assert.equal((await browse(h, colleague, { nodeId: PINS })).body.total, 0);
    assert.equal((await api(h, aliasPath + '/content', { token: colleague })).status, 404);
    assert.equal((await api(h, pinPath, { method: 'DELETE', token: colleague })).status, 200);
    assert.equal((await apiBinary(h, file.contentPath, { token: owner })).status, 200);
  } finally { await h.close(); }
});

test('personal pins span an owner’s authorized views while aliases retain destination scope and ACL', async () => {
  const h = await startHarness();
  try {
    const owner = 'admin-token';
    const colleague = 'read-token';
    const city = { 'x-workspace-app': 'city' };
    const membership = await api(h, '/v1/capabilities/workspaces/members/reader', {
      method: 'PUT', token: owner, body: { productRoles: { city: ['volunteer'] } },
    });
    assert.ok([200, 201].includes(membership.status));
    const file = await upload(h, owner, 'dispatch.csv');
    const pinPath = BASE + 'pins/file/' + encodeURIComponent(file.id);
    assert.equal((await api(h, pinPath, { method: 'PUT', token: owner })).status, 200);
    assert.equal((await browse(h, owner, { nodeId: PINS }, city)).body.items[0].id, file.id);
    assert.equal((await api(h, pinPath, { method: 'DELETE', token: owner, headers: city })).status, 200);
    assert.equal((await browse(h, owner, { nodeId: PINS })).body.total, 0);

    const folder = await api(h, BASE + 'nodes', {
      method: 'POST', token: owner, headers: city, body: { name: 'Dispatch supervisors', parentId: 'root:resources' },
    });
    assert.equal(folder.status, 201);
    const nodeId = folder.body.node.id;
    const made = await api(h, BASE + 'shares', { method: 'POST', token: owner, headers: city, body: { fileId: file.id, nodeId } });
    assert.equal(made.status, 201);
    const alias = made.body.share.id;
    const aliasPath = BASE + 'shares/' + encodeURIComponent(alias) + '/content';
    assert.equal((await apiBinary(h, aliasPath, { token: colleague, headers: city })).status, 200);
    assert.equal((await api(h, aliasPath, { token: colleague })).status, 404);
    assert.equal((await api(h, BASE + 'nodes/' + nodeId, { method: 'DELETE', token: owner, headers: city })).status, 409);
    const list = await api(h, BASE + 'personal/files/' + encodeURIComponent(file.id) + '/shares', { token: owner });
    assert.equal(list.body.items[0].product, 'city');

    const pinAlias = BASE + 'pins/file/' + encodeURIComponent(alias);
    assert.equal((await api(h, pinAlias, { method: 'PUT', token: colleague, headers: city })).status, 200);
    assert.equal((await browse(h, colleague, { nodeId: PINS }, city)).body.total, 1);
    const acl = await api(h, BASE + 'nodes/' + nodeId, {
      method: 'PATCH', token: owner, headers: city, body: { aclRoles: ['private-role'] },
    });
    assert.equal(acl.status, 200);
    assert.equal((await api(h, aliasPath, { token: colleague, headers: city })).status, 404);
    assert.equal((await browse(h, colleague, { nodeId: PINS }, city)).body.total, 0);

    const original = await api(h, file.contentPath.replace(/\/content$/, ''), { method: 'DELETE', token: owner });
    assert.equal(original.status, 204);
    assert.equal((await api(h, aliasPath, { token: owner, headers: city })).status, 404);
    assert.equal((await browse(h, owner, { kind: 'file', assetKind: 'file', assetId: alias }, city)).body.total, 0);
  } finally { await h.close(); }
});

test('ordinary organization members see only their own files, pins and member shares', async () => {
  const h = await startHarness();
  try {
    const first = 'member-token';
    const second = 'ordinary-second-token';
    h.fake.issuedTokens.set(second, { sub: 'member-2', account: 'acct-a', org: 'org-a', scopes: ['*'] });
    const roles = await api(h, '/v1/capabilities/workspaces/access', { token: first });
    assert.deepEqual(roles.body.products, []);
    assert.deepEqual(roles.body.organizationModules, ['chat', 'drive']);

    const admin = 'admin-token';
    const shared = await api(h, '/v1/capabilities/files', {
      method: 'POST', token: admin, body: { filename: 'operations.csv', contentType: 'text/csv', size: 8 },
    });
    assert.equal(shared.status, 201);
    const restricted = await browse(h, first);
    assert.equal(restricted.status, 200);
    assert.equal(restricted.body.permissions.restrictedCatalog, true);
    assert.deepEqual(restricted.body.nodes.map((node: any) => node.id).sort(), [MINE, PINS, SHARES, 'root:resources'].sort());
    assert.equal(restricted.body.total, 0);
    assert.equal((await browse(h, first, { assetKind: 'file', assetId: shared.body.id })).body.total, 0);
    assert.equal((await browse(h, first, { nodeId: 'res:library' })).status, 404);
    assert.equal((await browse(h, first, {}, { 'x-workspace-app': 'city' })).status, 403);
    assert.equal((await api(h, BASE + 'sovereign-manifest', { token: first })).status, 403);
    assert.equal((await api(h, '/v1/capabilities/PARA/sovereign-manifest', { token: first })).status, 403);
    assert.equal((await api(h, '/v1/capabilities/files/' + shared.body.id, { token: first })).status, 403);
    assert.equal((await api(h, BASE + 'nodes', { method: 'POST', token: first, body: { name: 'Forbidden', parentId: SHARES } })).status, 403);

    const file = await upload(h, first, 'member-only.csv');
    assert.equal((await browse(h, first, { nodeId: MINE })).body.items[0].id, file.id);
    assert.equal((await browse(h, second, { nodeId: MINE })).body.total, 0);
    assert.equal((await api(h, file.contentPath, { token: second })).status, 404);

    const makeAlias = (nodeId: string) => api(h, BASE + 'shares', {
      method: 'POST', token: first, body: { nodeId, fileId: file.id },
    });
    assert.equal((await makeAlias('root:resources')).status, 403);
    assert.equal((await makeAlias('res:library')).status, 404);
    const alias = await makeAlias(SHARES);
    assert.equal(alias.status, 201);
    const id = encodeURIComponent(alias.body.share.id);
    assert.equal((await apiBinary(h, BASE + 'shares/' + id + '/content', { token: second })).status, 200);
    assert.equal((await api(h, BASE + 'pins/file/' + id, { token: second, method: 'PUT' })).status, 200);
    assert.equal((await browse(h, second, { nodeId: PINS })).body.total, 1);
    assert.equal((await browse(h, first, { nodeId: PINS })).body.total, 0);
    assert.equal((await api(h, BASE + 'shares/' + id, { token: second, method: 'DELETE' })).status, 404);
    assert.equal((await api(h, BASE + 'shares/' + id, { token: first, method: 'DELETE' })).status, 200);
    assert.equal((await browse(h, second, { nodeId: PINS })).body.total, 0);
  } finally { await h.close(); }
});


test('PARA Agent can cite shared text while a revoked share and its personal original stay private', async () => {
  const h = await startHarness({ SYNAPSEDX_RAG_GENERATE: 'false' });
  try {
    const file = await upload(h, 'read-token', 'demo.txt', 'Xác minh điểm tập kết khu Bắc.', 'text/plain');
    const created = await api(h, BASE + 'shares', {
      method: 'POST', token: 'read-token', body: { fileId: file.id, nodeId: SHARES },
    });
    assert.equal(created.status, 201);
    const alias = created.body.share.id;
    const ask = (assetId: string, token = 'user-token') => api(h, BASE + 'assistant', {
      method: 'POST', token, body: { kind: 'file', assetId, question: 'Điểm tập kết?' },
    });
    const answer = await ask(alias);
    assert.equal(answer.status, 200);
    assert.match(answer.body.answer, /khu Bắc/);
    assert.equal(answer.body.citations[0].id, alias);
    assert.equal((await ask(file.id)).status, 404);
    assert.equal((await ask(alias, 'other-token')).status, 404);
    assert.equal((await api(h, BASE + 'shares/' + encodeURIComponent(alias), { method: 'DELETE', token: 'read-token' })).status, 200);
    assert.equal((await ask(alias)).status, 404);
  } finally { await h.close(); }
});
