// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import assert from 'node:assert/strict';
import test from 'node:test';
import { api, apiBinary, startHarness, type RequestOptions } from './testing/harness';

const city = '/v1/capabilities/threads/city';
const common = '/v1/capabilities';
const draft = { title: 'Hạ tầng đường phố', body: 'Kiểm tra kết nối đường phố', type: 'question', tags: ['infrastructure'] };
const flags = { SYNAPSEDX_THREADS_PRODUCTS: 'city,sos', SYNAPSEDX_THREAD_MEDIA_KEY: '70'.repeat(32) };
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgZGIGAAAOAAfXb+R4AAAAAElFTkSuQmCC', 'base64');

function status(response: Awaited<ReturnType<typeof api>>, expected: number) {
  assert.equal(response.status, expected, JSON.stringify(response.body));
  return response.body;
}

test('City discussion and its PARA references enforce membership and moderation across versions', async t => {
  const h = await startHarness(flags);
  t.after(() => h.close());
  for (const [subject, productRoles] of [
    ['member-1', { city: ['manager'], sos: ['manager'] }],
    ['viewer-1', { city: ['viewer'] }],
    ['moderator-1', { city: ['moderator'] }],
  ] as const) status(await api(h, common + '/workspaces/members/' + subject, { method: 'PUT', token: 'admin-token', body: { productRoles } }), 200);

  const request = (path: string, options: RequestOptions = {}) => api(h, city + path, { token: 'member-token', ...options });
  const post = (path: string, body: unknown, key: string, token = 'member-token') =>
    request(path, { method: 'POST', token, body, headers: { 'Idempotency-Key': key } });
  status(await request('/access', { token: undefined }), 401);
  status(await request('/access', { token: 'other-token' }), 403);
  assert.equal(status(await request('/access', { token: 'viewer-token' }), 200).canWrite, false);
  status(await post('', draft, 'view-only-request', 'viewer-token'), 403);
  status(await post('', { ...draft, type: 'announcement' }, 'announcement-denied'), 403);

  const uploaded = status(await request('/uploads', {
    method: 'POST', buffer: png, headers: { 'Content-Type': 'image/png' },
  }), 201);
  status(await request('/uploads', { method: 'POST', buffer: png, headers: { 'Content-Type': 'image/jpeg' } }), 415);
  const data = { ...draft, mediaIds: [uploaded.id] };
  const created = status(await post('', data, 'thread-create-1'), 201);
  assert.equal(status(await post('', data, 'thread-create-1'), 200).id, created.id);
  status(await post('', { ...data, title: 'Changed' }, 'thread-create-1'), 409);

  const path = '/' + created.id;
  const image = created.imagePaths[0].path;
  const file = await apiBinary(h, image, { token: 'viewer-token' });
  assert.equal(file.status, 200);
  assert.equal(file.headers.get('content-type'), 'image/webp');
  assert.equal(file.headers.get('cache-control'), 'private, no-store');
  assert.equal(file.body.subarray(8, 12).toString(), 'WEBP');
  assert.equal((await api(h, image.replace('/city/', '/sos/'), { token: 'member-token' })).status, 404);
  assert.equal((await api(h, image, { token: 'other-token' })).status, 403);

  const newest = status(await post('', { ...draft, title: 'Cập nhật thứ hai', body: 'Tổng hợp cuối tuần', tags: ['reports'] }, 'thread-create-2'), 201);
  assert.equal(status(await request('?sort=newest'), 200).items[0].id, newest.id);
  const reply = status(await post(path + '/comments', { body: 'Đã đối chiếu dữ liệu.' }, 'comment-create-1', 'moderator-token'), 201);
  const nested = status(await post(path + '/comments', { body: 'Cảm ơn', parentId: reply.id }, 'comment-create-2'), 201);
  status(await post(path + '/comments', { body: 'Quá sâu', parentId: nested.id }, 'comment-create-3'), 400);
  assert.equal(status(await request('?tag=infrastructure&q=HẠ+TẦNG'), 200).items[0].id, created.id);
  assert.equal(status(await request('?sort=activity'), 200).items[0].id, created.id);
  assert.equal(status(await request('?q=duong+pho&type=question'), 200).items[0].id, created.id);
  assert.equal(status(await request('?q=kiem+tra+ket+noi'), 200).items[0].id, created.id);
  const replyResults = status(await request('/search/comments?q=da+doi+chieu'), 200).items;
  assert.equal(replyResults[0].id, reply.id);
  assert.equal(replyResults[0].threadTitle, created.title);
  assert.equal(status(await request('/search/comments?q=doi+chieu&type=announcement'), 200).items.length, 0);
  assert.equal(status(await api(h, '/v1/capabilities/threads/sos/search/comments?q=doi+chieu', { token: 'member-token' }), 200).items.length, 0);

  assert.equal(status(await request(path + '/comments/' + nested.id), 200).parent.id, reply.id);

  status(await request(path + '/helpful', { method: 'PUT' }), 200);
  status(await request(path + '/helpful', { method: 'PUT' }), 200);
  const current = status(await request(path), 200);
  assert.equal(current.helpful, 1);
  status(await request(path, { method: 'PATCH', body: { resolved: true, version: current.version, commentId: reply.id } }), 200);

  const headers = { 'X-Workspace-App': 'city' };
  const root = 'res:library';
  const para = common + '/para/nodes/' + encodeURIComponent(root) + '/references/thread/' + created.id;
  const tree = common + '/para/tree?kind=thread';
  const browse = (token = 'viewer-token', product = 'city') => api(h, tree, { token, headers: { 'X-Workspace-App': product } });
  const first = status(await api(h, para, { method: 'PUT', token: 'member-token', headers }), 200);
  assert.equal(status(await api(h, para, { method: 'PUT', token: 'member-token', headers }), 200).id, first.id);
  assert.equal(status(await browse(), 200).items[0].sourceId, created.id);
  assert.equal(status(await browse('member-token', 'sos'), 200).items.length, 0);
  const sos = city.replace('/city', '/sos');
  const sosPost = status(await api(h, sos, {
    method: 'POST', token: 'member-token', headers: { 'Idempotency-Key': 'thread-create-1' },
    body: { title: 'Thông tin hậu cần', body: 'Theo dõi điều phối nguồn lực.', type: 'coordination', tags: ['logistics'] },
  }), 201);
  assert.notEqual(sosPost.id, created.id);
  status(await request('/' + sosPost.id), 404);


  const review = path + '/moderation';
  const queue = '/moderation/reports';
  status(await request(path + '/reports', { method: 'POST', body: { reason: 'privacy' } }), 202);
  status(await request(queue, { token: 'viewer-token' }), 403);
  const reports = status(await request(queue, { token: 'moderator-token' }), 200).items;
  assert.equal(reports.length, 1);
  const moderate = (action: string, report: any, reason?: string) => request(review, { method: 'PATCH',
    token: 'moderator-token', body: { action, version: report.targetVersion, reportId: report.id, reason } });
  status(await moderate('hide', reports[0]), 400);
  status(await moderate('hide', reports[0], 'Có dữ liệu cá nhân'), 200);
  status(await request(path), 404);
  assert.equal(status(await request('/search/comments?q=doi+chieu'), 200).items.length, 0);
  status(await api(h, image, { token: 'viewer-token' }), 404);
  assert.equal(status(await browse(), 200).items.length, 0);
  const reviewed = status(await request(queue + '?status=resolved', { token: 'moderator-token' }), 200).items[0];
  status(await moderate('restore', reviewed, 'Nội dung đã được kiểm tra'), 200);
  assert.equal(status(await browse(), 200).items[0].id, first.id);
  const archive = 'arch:projects';
  const moved = status(await api(h, common + '/para/items/thread/' + encodeURIComponent(first.id), {
    method: 'PATCH', token: 'member-token', headers, body: { para: 'archive', paraNodeId: archive },
  }), 200);
  assert.equal(moved.paraNodeId, archive);
  const afterMove = status(await browse(), 200).items;
  assert.equal(afterMove.length, 1);
  assert.equal(afterMove[0].id, moved.id);
  assert.equal(afterMove[0].sourceId, created.id);
  const inbox = status(await api(h, common + '/inbox?module=threads', { token: 'member-token', headers }), 200);
  assert.ok(inbox.unread > 0);
  assert.ok(inbox.items.some((item: { href?: string }) => item.href?.includes('comment=' + reply.id)));
  const archivedReference = common + '/para/nodes/' + encodeURIComponent(archive) + '/references/thread/' + created.id;
  status(await api(h, archivedReference, { method: 'DELETE', token: 'member-token', headers }), 200);
  assert.equal(status(await browse(), 200).items.length, 0);
  status(await request(path), 200);

  const announcements = [];
  for (let index = 0; index < 4; index++) {
    const announcement = status(await post('', {
      title: 'Thông báo ' + index, type: 'announcement', body: 'Lịch trực nội bộ.',
    }, 'moderation-pin-' + index, 'moderator-token'), 201);
    announcements.push(announcement);
    status(await request('/' + announcement.id + '/moderation', {
      method: 'PATCH', token: 'moderator-token',
      body: { action: 'pin', version: announcement.version },
    }), index < 3 ? 200 : 409);
  }
  const pinned = status(await request('?type=announcement'), 200).items;
  assert.deepEqual(pinned.slice(0, 3).map((item: { id: string }) => item.id), announcements.slice(0, 3).reverse().map(item => item.id));
  assert.equal(pinned[3].id, announcements[3].id);
});

test('pilot allowlist and read-only mode protect write entry points', async t => {
  const h = await startHarness({ ...flags, SYNAPSEDX_THREADS_ORGANIZATIONS: 'org-a', SYNAPSEDX_THREADS_READ_ONLY_PRODUCTS: 'city' });
  t.after(() => h.close());
  status(await api(h, city + '/access', { token: 'other-admin-token' }), 404);
  const access = status(await api(h, city + '/access', { token: 'admin-token' }), 200);
  assert.equal(access.readOnly, true);
  assert.equal(access.canWrite, false);
  status(await api(h, city, { token: 'admin-token', method: 'POST', body: draft }), 403);
});
