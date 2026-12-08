// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import test from 'node:test';
import assert from 'node:assert/strict';
import { COLLECTIONS, type CapabilityRecord } from './platform';
import type { ChatRoomRecord } from './routes/chat';
import { api, startHarness, type Harness } from './testing/harness';

const root = '/v1/capabilities/';
const headers = { 'x-workspace-app': 'sos' };
const when = '2026-12-01T10:00:00.000Z';
const eventId = 'demo-e2e-sos';
const response = 'workspaces/sos-response/' + eventId;

function put(h: Harness, collection: string, id: string, data: Record<string, unknown>) {
  const docs = h.fake.collections.get(collection) ?? new Map();
  docs.set(id, { id, data, version: 1, createdAt: when, updatedAt: when });
  h.fake.collections.set(collection, docs);
}
function putRow(h: Harness, datasetId: string, id: string, data: Record<string, unknown>) {
  put(h, COLLECTIONS.records, id, { id, datasetId, data, published: false, createdAt: when, updatedAt: when });
}

test('SOS approves an AI proposal, opens a username inbox, records source-backed damage and archives the approved report', async () => {
  const h = await startHarness({ FAKE_TIER1_CHAT_ERROR: undefined, FAKE_TIER1_CHAT_REPLY: undefined }, {
    tokens: { 'approver-token': { sub: 'admin-2', account: 'acct-a', org: 'org-a', scopes: ['*'], is_org_admin: true } },
  });
  const previousReply = process.env.FAKE_TIER1_CHAT_REPLY;
  const call = (path: string, method = 'GET', body?: unknown, token = 'admin-token') =>
    api(h, root + path, { token, headers, method, body });
  try {
    for (const id of ['sos-emergency-events', 'sos-eop-plans', 'sos-dispatch-orders', 'sos-resource-units', 'sos-sitreps', 'sos-after-action-reports']) {
      put(h, COLLECTIONS.datasets, id, { id, slug: id, name: id, owner: 'admin-1', tenant: 'org-a', status: 'draft', public: false, createdAt: when, updatedAt: when });
    }
    const warning = { id: 'urn:ngsi-ld:HazardAlert:nchmf-fixture', title: 'Bản tin nguồn',
      sourceUrl: 'https://kttv.gov.vn/', sent: when };
    putRow(h, 'sos-emergency-events', eventId, { title: 'Diễn tập ngập lụt', status: 'monitoring', event_code: 'DRILL-1',
      district: 'Khu diễn tập A', demo: true, exercise_warning: warning });
    putRow(h, 'sos-resource-units', 'team-training', { name: 'Tổ diễn tập', resource_type: 'personnel', status: 'available', demo: true });
    putRow(h, 'sos-resource-units', 'drinking-water', { name: 'Nước đóng chai', resource_type: 'food_supply', status: 'available',
      demo: true, district: 'Khu diễn tập A', available_quantity: 30, capacity_unit: 'chai' });
    putRow(h, 'sos-resource-units', 'water-reserve', { name: 'Nước dự phòng', resource_type: 'food_supply', status: 'available',
      demo: true, district: 'Khu diễn tập B', available_quantity: 60, capacity_unit: 'chai' });
    putRow(h, 'sos-resource-units', 'team-operational', { name: 'Tổ trực thật', resource_type: 'personnel', status: 'available' });
    putRow(h, 'sos-sitreps', 'sitrep-earlier', { emergency_event_id: eventId, status: 'published', reporting_period_end: '2026-12-01T08:00:00Z', numbers: { injuries: 2, damaged_structures: 1 } });
    putRow(h, 'sos-sitreps', 'sitrep-latest', { emergency_event_id: eventId, status: 'published', reporting_period_end: '2026-12-01T09:00:00Z', numbers: { injuries: 4, destroyed_structures: 0 } });
    putRow(h, 'sos-sitreps', 'sitrep-unreviewed', { emergency_event_id: eventId, status: 'draft', reporting_period_end: when, numbers: { injuries: 99 } });
    put(h, COLLECTIONS.people, 'participant-1', { subject: 'member-1', tenant: 'org-a', username: 'canbo-dien-tap', displayName: 'Người diễn tập' });
    put(h, COLLECTIONS.people, 'participant-2', { subject: 'admin-2', tenant: 'org-a', username: 'chi-huy', displayName: 'Chỉ huy' });
    assert.equal((await call('workspaces/sos-response')).status, 200);
    assert.equal((await call(response, 'GET', undefined, 'member-token')).status, 403);
    assert.equal((await call(response, 'GET', undefined, 'other-admin-token')).status, 404);
    const preparing = await call(response);
    assert.deepEqual(preparing.body.event.warning, warning);
    assert.equal(preparing.body.event.status, 'monitoring');
    assert.equal(preparing.body.resources.find((row: { id: string }) => row.id === 'drinking-water').quantity, 30);
    assert.equal((await call(response + '/plan/generate', 'POST', { version: 0 })).body.error.code, 'exercise_not_active');
    assert.equal((await call(response + '/activate', 'POST', { version: 0 })).status, 409);
    assert.equal((await call(response + '/activate', 'POST', { version: preparing.body.event.version }, 'member-token')).status, 403);
    assert.equal((await call(response + '/activate', 'POST', { version: preparing.body.event.version })).body.status, 'active');

    process.env.FAKE_TIER1_CHAT_REPLY = JSON.stringify({ title: 'EOP diễn tập', summary: 'Khoanh vùng và xác minh hiện trường.',
      tasks: [
        { title: 'Xác minh tuyến', description: 'Kiểm tra các báo cáo đã ghi nhận.', priority: 'high', capability: 'personnel' },
        { title: 'Chuẩn bị nước uống', description: 'Đối chiếu lượng nước sẵn có.', priority: 'high', capability: 'food_supply' },
      ] });
    h.fake.collections.delete(COLLECTIONS.sosResponseCases);
    const generated = await call(response + '/plan/generate', 'POST', { version: 0, brief: 'Diễn tập' });
    assert.equal(generated.status, 200, JSON.stringify(generated.body));
    assert.equal(generated.body.plan.tasks[0].resourceId, 'team-training');
    assert.equal(generated.body.plan.tasks[1].resourceId, 'drinking-water');
    assert.equal([...h.fake.collections.get(COLLECTIONS.records)!.values()].filter(row => row.data.datasetId === 'sos-eop-plans').length, 0);
    const [crewTask, foodTask] = generated.body.plan.tasks;
    const plan = { ...generated.body.plan, title: 'EOP sau chỉnh sửa', tasks: [crewTask,
      { ...foodTask, resourceId: 'water-reserve', assigneeId: 'member-1' }] };
    const queued = await call(response + '/plan/submit', 'POST', { version: generated.body.version, plan });
    assert.equal(queued.status, 200, JSON.stringify(queued.body));
    const self = await call(response + '/plan/approve', 'POST', { version: queued.body.version });
    assert.equal(self.status, 403);
    assert.equal(self.body.error.code, 'self_approval_forbidden');
    const finalized = await call(response + '/plan/approve', 'POST', { version: queued.body.version }, 'approver-token');
    assert.equal(finalized.status, 200, JSON.stringify(finalized.body));
    assert.equal(finalized.body.plan.phase, 'complete');
    assert.equal((h.fake.collections.get(COLLECTIONS.records)?.get(finalized.body.plan.planId)?.data as unknown as CapabilityRecord)?.data.title, plan.title);
    const orders = [...h.fake.collections.get(COLLECTIONS.records)!.values()].filter(row => row.data.datasetId === 'sos-dispatch-orders');
    assert.equal(orders.length, 2);
    const dispatchData = orders.map(row => (row.data as unknown as CapabilityRecord).data);
    assert.ok(dispatchData.every(row => row.status === 'pending'));
    assert.deepEqual(new Set(dispatchData.map(row => row.proposed_resource_unit_id)), new Set(['team-training', 'water-reserve']));
    const roomId = finalized.body.plan.roomId;
    const campaign = h.fake.collections.get(COLLECTIONS.chatRooms)?.get(roomId)?.data as unknown as ChatRoomRecord;
    assert.deepEqual(new Set(campaign.memberSubjects), new Set(['admin-1', 'admin-2', 'member-1']));
    assert.deepEqual(campaign.sharedResources?.map(resource => resource.kind), ['synapse_link', 'sos_tasks', 'resource_table', 'sos_resources']);
    const rooms = await api(h, root + 'chat/rooms', { token: 'member-token' });
    const invitedRoom = rooms.body.rooms.find((room: ChatRoomRecord) => room.id === roomId);
    assert.deepEqual(invitedRoom?.sharedResources[0].title, plan.title);
    assert.deepEqual(invitedRoom?.sharedResources[0].description, plan.summary);
    assert.deepEqual(invitedRoom?.sharedResources.find((item: { kind: string }) => item.kind === 'sos_resources').rows.map(
      (row: Record<string, string>) => row['Nguồn lực đề xuất']), ['Tổ diễn tập', 'Nước dự phòng']);
    putRow(h, 'sos-dispatch-orders', 'unrelated-task', { title: 'Nhiệm vụ ngoài chiến dịch', proposed_resource_unit_id: 'team-operational' });
    const unfurl = (kind: string) => api(h, root + 'chat/unfurl', { method: 'POST', token: 'admin-token', headers,
      body: { kind, emergencyEventId: eventId } });
    const resourcesTab = await unfurl('sos_resources');
    assert.equal(resourcesTab.status, 200);
    assert.deepEqual(new Set(resourcesTab.body.rows.map((row: { id: string }) => row.id)), new Set(['team-training', 'water-reserve']));
    assert.match(resourcesTab.body.rows.find((row: { id: string }) => row.id === 'water-reserve')['Trạng thái'], /^Đề xuất/);
    const tasksTab = await unfurl('sos_tasks');
    assert.equal(tasksTab.status, 200);
    assert.ok(tasksTab.body.rows.some((row: { id: string }) => row.id === orders[0].id));
    assert.ok(!tasksTab.body.rows.some((row: { id: string }) => row.id === 'unrelated-task'));
    assert.equal((await call(response + '/plan/finish', 'POST', { version: finalized.body.version })).status, 200);
    assert.equal(h.fake.collections.get(COLLECTIONS.chatRooms)?.size, 1);

    const inbox = await call('chat/rooms', 'POST', { kind: 'dm', sourceRoomId: roomId, username: '@chi-huy' }, 'member-token');
    assert.equal(inbox.status, 201, JSON.stringify(inbox.body));
    assert.deepEqual(inbox.body.room.memberSubjects.sort(), ['admin-2', 'member-1']);
    assert.equal((await call('chat/rooms/' + inbox.body.room.id + '/messages', 'POST', { body: 'Thông tin diễn tập' }, 'member-token')).status, 201);
    assert.equal((await call('chat/rooms', 'POST', { kind: 'dm', sourceRoomId: roomId, username: '@chi-huy' }, 'member-token')).body.room.id, inbox.body.room.id);

    process.env.FAKE_TIER1_CHAT_ERROR = 'true';
    const closure = await call(response + '/report/close', 'POST', { version: finalized.body.version, note: 'Kết thúc diễn tập' });
    assert.equal(closure.status, 503);
    assert.equal(closure.body.error.code, 'ai_report_pending');
    assert.equal((h.fake.collections.get(COLLECTIONS.records)?.get(eventId)?.data as unknown as CapabilityRecord)?.data.status, 'resolved');
    const pending = await call(response);
    assert.equal(pending.body.report.phase, 'awaiting_ai');
    assert.equal(pending.body.report.damage.injuries.value, 4);
    assert.equal(pending.body.report.damage.damaged_structures.value, 1);
    assert.equal(pending.body.report.damage.deaths.value, null);
    assert.equal(pending.body.report.damage.destroyed_structures.value, 0);
    delete process.env.FAKE_TIER1_CHAT_ERROR;
    process.env.FAKE_TIER1_CHAT_REPLY = JSON.stringify({ summary: 'Số liệu theo SITREP đã xác nhận.', recommendations: ['Xác minh mục còn thiếu.'] });
    const report = await call(response + '/report/generate', 'POST', { version: pending.body.version });
    assert.equal(report.status, 200, JSON.stringify(report.body));
    const reported = await call(response + '/report/submit', 'POST', {
      version: report.body.version, summary: report.body.report.summary, recommendations: report.body.report.recommendations,
      corrections: { injuries: { value: 3, reason: 'Đã đối chiếu danh sách trùng tại buổi diễn tập.' } },
    });
    assert.equal(reported.status, 200, JSON.stringify(reported.body));
    const archived = await call(response + '/report/approve', 'POST', { version: reported.body.version }, 'approver-token');
    assert.equal(archived.status, 200, JSON.stringify(archived.body));
    const reportId = archived.body.report.reportId;
    const tree = await call('para/tree?assetKind=aar&assetId=' + reportId);
    assert.equal(tree.status, 200, JSON.stringify(tree.body));
    assert.equal(tree.body.items[0].id, reportId);
    assert.equal(tree.body.items[0].paraNodeId, 'arch:sos-reports');
    const record = await call('datasets/sos-after-action-reports/records/' + reportId);
    assert.equal(record.body.data.status, 'archived');
    assert.equal(record.body.data.damage.injuries.value, 3);
    assert.equal(record.body.data.damage.injuries.source.id, 'sitrep-latest');
  } finally {
    delete process.env.FAKE_TIER1_CHAT_ERROR;
    if (previousReply === undefined) delete process.env.FAKE_TIER1_CHAT_REPLY;
    else process.env.FAKE_TIER1_CHAT_REPLY = previousReply;
    await h.close();
  }
});
