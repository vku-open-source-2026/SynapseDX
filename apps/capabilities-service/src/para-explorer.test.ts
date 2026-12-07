// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import assert from 'node:assert/strict';
import test from 'node:test';
import { COLLECTIONS } from './platform';
import { api, apiBinary, createDataset, startHarness } from './testing/harness';

test('P.A.R.A browses nested folders and moves files without losing placement', async () => {
  const h = await startHarness();
  try {
    const request = (path: string, method = 'GET', body?: unknown, token = 'user-token') =>
      api(h, '/v1/capabilities/' + path, { token, method, body });
    const makeFolder = async (name: string, parentId: string) => {
      const result = await request('para/nodes', 'POST', { name, parentId });
      assert.equal(result.status, 201, JSON.stringify(result.body));
      return result.body.node.id as string;
    };
    const top = await makeFolder('Bảo trì', 'root:resources');
    const mid = await makeFolder('Khu vực A', top);
    const end = await makeFolder('Phiếu kiểm tra', mid);
    const wrongRoot = await request('para/nodes', 'POST', { name: 'Sai nhánh', parentId: top, para: 'archive' });
    assert.equal(wrongRoot.status, 400);
    assert.equal((await request('para/nodes/' + top, 'PATCH', { parentId: end })).status, 409);
    assert.equal((await request('para/nodes/' + top, 'DELETE')).status, 409);
    assert.equal((await request('para/tree?nodeId=' + top, 'GET', undefined, 'other-token')).status, 404);

    const filenames = ['check-1.csv', 'check-2.csv'];
    const ids = [];
    for (const filename of filenames) {
      const f = await request('files', 'POST', { filename, contentType: 'text/csv', size: 8, para: 'resources', paraNodeId: end });
      assert.equal(f.status, 201, JSON.stringify(f.body));
      ids.push(f.body.id);
    }
    const bytes = Buffer.from('val\n123\n');
    const uploaded = await api(h, '/v1/capabilities/files/' + ids[0] + '/content', {
      method: 'PUT', token: 'user-token', buffer: bytes, headers: { 'content-type': 'text/csv' },
    });
    assert.equal(uploaded.status, 200, JSON.stringify(uploaded.body));
    const direct = await request('para/tree?scope=direct&nodeId=' + top);
    assert.equal(direct.body.total, 0);
    assert.equal(direct.body.nodes.find((node: any) => node.id === top).count, 2);
    assert.equal((await request('para/tree?nodeId=' + top)).body.total, 2);
    const page = await request('para/tree?scope=direct&limit=1&offset=1&kind=file&nodeId=' + end);
    assert.equal(page.body.total, 2);
    assert.equal(page.body.items.length, 1);
    const onlyTree = await request('para/tree?treeOnly=true');
    assert.equal(onlyTree.body.items.length, 0);
    assert.equal((await request('para/nodes/' + end, 'DELETE')).status, 409);
    const moved = await request('para/items/file/' + ids[0], 'PATCH', { paraNodeId: 'root:archive' });
    assert.equal(moved.status, 200, JSON.stringify(moved.body));
    const found = await request('para/tree?assetKind=file&assetId=' + ids[0]);
    assert.equal(found.body.items[0].paraNodeId, 'root:archive');
    assert.equal(found.body.items[0].downloadable, true);
    const downloaded = await apiBinary(h, '/v1/capabilities/files/' + ids[0] + '/content', { token: 'user-token' });
    assert.equal(downloaded.status, 200);
    assert.deepEqual(downloaded.body, bytes);
    assert.equal((await request('para/nodes/' + end, 'PATCH', { parentId: 'root:archive' })).status, 409);
    assert.equal((await request('para/nodes/' + end, 'PATCH', { parentId: top })).status, 200);
    assert.equal((await request('para/tree?scope=direct&nodeId=' + end)).body.total, 1);

    const old = await request('files', 'POST', {
      filename: 'inventory.csv', contentType: 'text/csv', size: 8, para: 'resources', folderPath: 'Nhà máy/Thiết bị',
    });
    assert.equal(old.status, 201);
    const legacy = await request('para/tree?assetKind=file&assetId=' + old.body.id);
    const oldFolder = legacy.body.nodes.find((node: any) => node.id === legacy.body.items[0].paraNodeId);
    assert.equal(oldFolder.name, 'Thiết bị');
    assert.equal(legacy.body.nodes.find((node: any) => node.id === oldFolder.parentId).name, 'Nhà máy');
  } finally { await h.close(); }
});

test('P.A.R.A mirrors Wiki membership and legacy page visibility without exposing other workspaces', async () => {
  const h = await startHarness();
  try {
    const request = (path: string, method = 'GET', body?: unknown, token = 'user-token') =>
      api(h, '/v1/capabilities/' + path, { token, method, body });
    const allowed = await request('workspaces', 'POST', {
      name: 'Sổ tay vận hành', para: 'resources', visibility: 'private', members: [{ subject: 'reader', role: 'viewer' }],
    });
    const hidden = await request('workspaces', 'POST', { name: 'Nội dung hạn chế', visibility: 'team' });
    const allowedId = allowed.body.workspace.id;
    const hiddenId = hidden.body.workspace.id;
    const page = await request('workspaces/' + allowedId + '/pages', 'POST', { title: 'SOP thiết bị', markdown: 'Nội dung' });
    const hiddenPage = await request('workspaces/' + hiddenId + '/pages', 'POST', { title: 'SOP giới hạn', markdown: 'Nội dung giới hạn' });
    assert.equal(page.status, 201);
    assert.equal(hiddenPage.status, 201);
    const id = page.body.page.id;
    const documents = h.fake.collections.get(COLLECTIONS.pages)!;
    delete documents.get(id)!.data.tenant;

    const tree = await request('para/tree?kind=wiki', 'GET', undefined, 'read-token');
    assert.equal(tree.status, 200, JSON.stringify(tree.body));
    assert.equal(tree.body.items.length, 1);
    assert.equal(tree.body.items[0].id, id);
    assert.equal(tree.body.items[0].workspaceId, allowedId);
    assert.equal(tree.body.items[0].canMove, false);
    assert.equal(tree.body.nodes.find((node: any) => node.id === tree.body.items[0].paraNodeId).name, 'Sổ tay vận hành');
    assert.equal((await request('pages/' + id, 'GET', undefined, 'read-token')).status, 200);
    assert.equal((await request('pages/' + hiddenPage.body.page.id, 'GET', undefined, 'read-token')).status, 404);
    assert.ok(!(await request('para/sovereign-manifest', 'GET', undefined, 'read-token')).body.items.some((item: any) => item.id === hiddenPage.body.page.id));
  } finally { await h.close(); }
});


test('P.A.R.A scopes Wiki folders to the selected application and reads beyond the first page', async () => {
  const h = await startHarness();
  try {
    const request = (path: string, method = 'GET', body?: unknown, product?: 'city' | 'sos') =>
      api(h, '/v1/capabilities/' + path, { token: 'admin-token', method, body, headers: product ? { 'x-workspace-app': product } : undefined });
    const city = await request('workspaces', 'POST', { name: 'City Guide', para: 'resources' }, 'city');
    const sos = await request('workspaces', 'POST', { name: 'SOS Guide', para: 'resources' }, 'sos');
    assert.equal(city.status, 201);
    assert.equal(sos.status, 201);
    const cityId = city.body.workspace.id;
    const sosId = sos.body.workspace.id;
    const cityPage = await request('workspaces/' + cityId + '/pages', 'POST', { title: 'City SOP', markdown: 'City only' }, 'city');
    const sosPage = await request('workspaces/' + sosId + '/pages', 'POST', { title: 'SOS SOP', markdown: 'SOS only' }, 'sos');
    assert.equal(cityPage.status, 201);
    assert.equal(sosPage.status, 201);
    const documents = h.fake.collections.get(COLLECTIONS.pages)!;
    const sample = documents.get(cityPage.body.page.id)!;
    for (let n = 0; n < 1001; n++) {
      const id = 'city-sop-' + String(n).padStart(4, '0');
      documents.set(id, { ...sample, id, data: { ...sample.data, id, title: 'Guide ' + n } });
    }
    const listing = await request('para/tree?kind=wiki&limit=1&offset=1000', 'GET', undefined, 'city');
    assert.equal(listing.status, 200, JSON.stringify(listing.body));
    assert.equal(listing.body.total, 1002);
    assert.equal(listing.body.items.length, 1);
    assert.equal(listing.body.items[0].workspaceId, cityId);
    assert.ok(!listing.body.nodes.some((node: any) => node.name === 'SOS Guide'));
    const exact = await request('para/tree?assetKind=wiki&assetId=' + sosPage.body.page.id, 'GET', undefined, 'city');
    assert.equal(exact.body.total, 0);
  } finally { await h.close(); }
});


test('published product datasets appear only for organization readers with the native app grant', async () => {
  const h = await startHarness();
  try {
    const created = await createDataset(h, { slug: 'city-para-inventory' }, { token: 'admin-token' });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const id = created.body.id as string;
    const stored = h.fake.collections.get(COLLECTIONS.datasets)!.get(id)!;
    stored.data.status = 'published';
    const native = '/v1/capabilities/datasets/' + id + '/records?limit=1';
    const catalog = '/v1/capabilities/para/tree?assetKind=dataset&assetId=' + encodeURIComponent(id);
    assert.equal((await api(h, native, { token: 'read-token' })).status, 404);
    const before = await api(h, catalog, { token: 'read-token' });
    assert.equal(before.status, 200);
    assert.equal(before.body.total, 0);

    const grant = await api(h, '/v1/capabilities/workspaces/members/reader', {
      token: 'admin-token', method: 'PUT', body: { productRoles: { city: ['volunteer'] } },
    });
    assert.ok([200, 201].includes(grant.status), JSON.stringify(grant.body));
    assert.equal((await api(h, native, { token: 'read-token' })).status, 200);
    for (const headers of [undefined, { 'x-workspace-app': 'city' }]) {
      const after = await api(h, catalog, { token: 'read-token', headers });
      assert.equal(after.status, 200, JSON.stringify(after.body));
      assert.equal(after.body.total, 1);
    }
  } finally { await h.close(); }
});

test('P.A.R.A only retries transient failures of read-only catalog pages', async (context) => {
  const h = await startHarness();
  const fake = h.fake as unknown as {
    handleBase(method: string, path: string, url: URL, body: unknown, response: import('node:http').ServerResponse): void;
  };
  const handleBase = fake.handleBase.bind(fake);
  const failures: number[] = [];
  const queries: unknown[] = [];
  context.mock.method(fake, 'handleBase', (...[method, path, url, body, response]: Parameters<typeof handleBase>) => {
    if (path === '/v1/base/collections/' + COLLECTIONS.files + '/query' && method === 'POST') {
      queries.push(body);
      const status = failures.shift();
      if (status) {
        response.writeHead(status, { 'content-type': 'text/html' });
        response.end('<html>Proxy response</html>');
        return;
      }
    }
    handleBase(method, path, url, body, response);
  });
  try {
    const list = () => api(h, '/v1/capabilities/para/tree?treeOnly=true', { token: 'user-token' });

    failures.push(503, 429);
    assert.equal((await list()).status, 200);
    assert.equal(queries.length, 3);
    assert.deepEqual(queries[0], queries[1]);
    assert.deepEqual(queries[1], queries[2]);

    queries.length = 0;
    failures.push(400);
    assert.notEqual((await list()).status, 200);
    assert.equal(queries.length, 1);

    queries.length = 0;
    failures.push(502, 503, 504, 503);
    const unavailable = await list();
    assert.equal(unavailable.status, 503);
    assert.equal(unavailable.body.error.code, 'dependency_unavailable');
    assert.equal(queries.length, 3);
    assert.equal(failures.length, 1);
  } finally { await h.close(); }
});

test('native Wiki and dataset reads recover after opening their catalog entries', async (context) => {
  const h = await startHarness();
  try {
    const request = (path: string, method = 'GET', body?: unknown) =>
      api(h, '/v1/capabilities/' + path, { token: 'user-token', method, body });
    const ws = await request('workspaces', 'POST', { name: 'Pump operations', visibility: 'private' });
    assert.equal(ws.status, 201);
    const workspaceId = ws.body.workspace.id;
    const pagePath = 'workspaces/' + workspaceId + '/pages';
    const page = await request(pagePath, 'POST', { title: 'Pump procedure', markdown: 'Inspect the pump' });
    const related = await request(pagePath, 'POST', { title: 'Inspection checklist', markdown: 'See [[Pump procedure]].' });
    assert.equal(page.status, 201);
    assert.equal(related.status, 201);
    const pageId = page.body.page.id;

    const dataset = await createDataset(h, { slug: 'pump-inventory', public: false });
    assert.equal(dataset.status, 201);
    const recordsPath = 'datasets/' + dataset.body.id + '/records';
    const added = await request(recordsPath, 'POST', { id: 'pump-1', data: { quantity: 2 } });
    assert.equal(added.status, 201);
    assert.equal((await request('para/tree?assetKind=wiki&assetId=' + pageId)).body.total, 1);
    assert.equal((await request('para/tree?assetKind=dataset&assetId=' + dataset.body.id)).body.total, 1);

    const fake = h.fake as unknown as {
      handleBase(method: string, path: string, url: URL, body: unknown, response: import('node:http').ServerResponse): void;
    };
    const handleBase = fake.handleBase.bind(fake);
    const counts = new Map<string, number>();
    const faults = new Set<string>();
    context.mock.method(fake, 'handleBase', (...[method, path, url, body, response]: Parameters<typeof handleBase>) => {
      const collection = method === 'POST' ? /^\/v1\/base\/collections\/([^/]+)\/query$/.exec(path)?.[1] : undefined;
      if (collection) counts.set(collection, (counts.get(collection) ?? 0) + 1);
      if (collection && faults.delete(collection)) {
        response.writeHead(503, { 'content-type': 'text/html' });
        response.end('<html>Temporary outage</html>');
        return;
      }
      handleBase(method, path, url, body, response);
    });

    faults.add(COLLECTIONS.workspaces);
    const workspaces = await request('workspaces');
    assert.equal(workspaces.status, 200);
    assert.ok(workspaces.body.items.some((item: any) => item.id === workspaceId));
    assert.equal(counts.get(COLLECTIONS.workspaces), 2);

    faults.add(COLLECTIONS.pages);
    const pages = await request(pagePath);
    assert.equal(pages.status, 200);
    assert.equal(pages.body.total, 2);
    faults.add(COLLECTIONS.pages);
    const detail = await request('pages/' + pageId);
    assert.equal(detail.status, 200);
    assert.deepEqual(detail.body.backlinks.map((item: any) => item.id), [related.body.page.id]);
    assert.equal(counts.get(COLLECTIONS.pages), 4);

    faults.add(COLLECTIONS.records);
    const rows = await request(recordsPath + '?limit=1');
    assert.equal(rows.status, 200);
    assert.equal(rows.body.total, 1);
    assert.deepEqual(rows.body.items[0].data, { quantity: 2 });
    assert.equal(counts.get(COLLECTIONS.records), 2);
  } finally { await h.close(); }
});

test('PARA answers from the selected tree, rechecks document ACL and returns agent citations without persisting excerpts', async () => {
  const h = await startHarness({ SYNAPSEDX_RAG_GENERATE: 'false' });
  try {
    const request = (path: string, method = 'GET', body?: unknown, token = 'user-token') =>
      api(h, '/v1/capabilities/' + path, { token, method, body });
    const root = (await request('para/nodes', 'POST', { name: 'Demo ngập', parentId: 'root:resources' })).body.node.id;
    const sub = (await request('para/nodes', 'POST', { name: 'Nhật ký', parentId: root })).body.node.id;
    const excerpt = 'Tổ hậu cần kiểm tra sức chứa khu Đông trong kịch bản demo.';
    const visible = await request('rag/documents', 'POST', {
      title: 'Sức chứa diễn tập', text: excerpt, paraNodeId: sub,
    });
    const privateText = 'Sức chứa mật của tổ điều phối.';
    await request('rag/documents', 'POST', { title: 'Sức chứa riêng', text: privateText, paraNodeId: sub, acl: ['user-1'] });
    await request('rag/documents', 'POST', { title: 'Sức chứa ngoài thư mục', text: 'Ở khu Tây.' });
    assert.equal(visible.status, 201);
    const answer = await request('para/assistant', 'POST', { folderId: root, question: 'Sức chứa khu Đông?' }, 'read-token');
    assert.equal(answer.status, 200);
    assert.equal(answer.body.generator, 'extractive');
    assert.deepEqual(answer.body.citations.map((item: any) => [item.id, item.folderId]), [[visible.body.document.id, sub]]);
    assert.ok(answer.body.answer.includes(excerpt));
    assert.ok(!answer.body.answer.includes(privateText));
    assert.equal((await request('para/assistant', 'POST', { folderId: root, question: 'Sức chứa?' }, 'other-token')).status, 404);

    const agent = await request('agents', 'POST', { name: 'Demo Agent PARA', model: 'dx-bounded-v1', promptVersion: 'v1', tools: ['para.query'] });
    const run = await request('agents/' + agent.body.agent.id + '/runs', 'POST', {
      input: { question: 'diễn tập', folderId: root },
    });
    assert.equal(run.status, 201, JSON.stringify(run.body));
    assert.ok(run.body.paraAnswers[0].answer.includes(excerpt));
    assert.ok(!JSON.stringify(run.body.run).includes(excerpt));

    const moved = await request('para/items/rag/' + visible.body.document.id, 'PATCH', { paraNodeId: 'root:archive' });
    assert.equal(moved.status, 200);
    const old = await request('para/assistant', 'POST', { folderId: root, question: 'khu Đông' }, 'read-token');
    assert.deepEqual(old.body.citations, []);
    const direct = await request('para/assistant', 'POST', {
      assetId: visible.body.document.id, kind: 'rag', question: 'Tóm tắt tài liệu',
    }, 'read-token');
    assert.equal(direct.body.citations[0].folderId, 'root:archive');
    h.fake.collections.get(COLLECTIONS.ragDocuments)!.get(visible.body.document.id)!.data.acl = ['user-1'];
    assert.equal((await request('para/assistant', 'POST', {
      assetId: visible.body.document.id, kind: 'rag', question: 'Tóm tắt tài liệu',
    }, 'read-token')).status, 404);
  } finally { await h.close(); }
});

test('the workflow library is a system folder directly under PARA Operations', async () => {
  const h = await startHarness();
  try {
    const tree = await api(h, '/v1/capabilities/para/tree?nodeId=root%3Aareas&scope=direct', { token: 'admin-token' });
    assert.equal(tree.status, 200);
    assert.equal(tree.body.nodes.find((node: any) => node.id === 'root:areas')?.name, 'Vận hành');
    const library = tree.body.nodes.find((node: any) => node.id === 'area:workflows');
    assert.equal(library?.name, 'Thư viện workflow');
    assert.equal(library?.parentId, 'root:areas');
    assert.equal(library?.para, 'areas');
    assert.equal(library?.canDeposit, false);
    assert.equal((await api(h, '/v1/capabilities/para/tree?nodeId=area%3Aworkflows', { token: 'admin-token' })).status, 200);
  } finally { await h.close(); }
});
