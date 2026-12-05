// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** Org-internal Common Workspace Chat, SynapseStream real-time sync, and 1-click SOS War-Room tests. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { api, startHarness } from './testing/harness';
import { COLLECTIONS } from './platform';

test('org chat supports directory, DM idempotency, group @mentions -> inbox + SynapseStream, and reactions', async () => {
  const harness = await startHarness();
  try {
    // Seed a fellow member in the same org ("org-a" is user-token's default org in FakeTier1)
    if (!harness.fake.collections.has(COLLECTIONS.people)) {
      harness.fake.collections.set(COLLECTIONS.people, new Map());
    }
    harness.fake.collections.get(COLLECTIONS.people)!.set('person-linh', {
      id: 'person-linh',
      version: 1,
      createdAt: '2026-12-03T00:00:00.000Z',
      updatedAt: '2026-12-03T00:00:00.000Z',
      data: {
        id: 'person-linh',
        tenant: 'org-a:common:city',
        subject: 'linh-operator',
        email: 'linh@example.local',
        displayName: 'Nguyễn Linh',
        role: 'operator',
      },
    });

    const dir = await api(harness, '/v1/capabilities/chat/directory', { token: 'user-token' });
    assert.equal(dir.status, 200, JSON.stringify(dir.body));
    assert.ok(dir.body.members.some((m: any) => m.subject === 'linh-operator'));

    // 1. Idempotent DM creation
    const dm1 = await api(harness, '/v1/capabilities/chat/rooms', {
      method: 'POST',
      token: 'user-token',
      body: { kind: 'dm', memberSubjects: ['linh-operator'] },
    });
    assert.equal(dm1.status, 201, JSON.stringify(dm1.body));
    const dm2 = await api(harness, '/v1/capabilities/chat/rooms', {
      method: 'POST',
      token: 'user-token',
      body: { kind: 'dm', memberSubjects: ['linh-operator'] },
    });
    assert.equal(dm2.status, 200);
    assert.equal(dm2.body.created, false);
    assert.equal(dm2.body.room.id, dm1.body.room.id);

    // 2. Group chat + initial stream cursor
    const grp = await api(harness, '/v1/capabilities/chat/rooms', {
      method: 'POST',
      token: 'user-token',
      body: { kind: 'group', name: 'Đội trực ban Đô thị', memberSubjects: ['linh-operator'] },
    });
    assert.equal(grp.status, 201, JSON.stringify(grp.body));
    const roomId = grp.body.room.id;

    const listBefore = await api(harness, '/v1/capabilities/chat/rooms', { token: 'user-token' });
    assert.equal(listBefore.status, 200);
    assert.ok(listBefore.body.streamTopic.startsWith('synapsedx-chat-'));
    const cursorBefore = listBefore.body.streamCursor;

    // 3. Send message with @linh@example.local mention + inline table attachment
    const sent = await api(harness, `/v1/capabilities/chat/rooms/${roomId}/messages`, {
      method: 'POST',
      token: 'user-token',
      body: {
        body: 'Nhờ @linh@example.local kiểm tra bảng trạm bơm Hải Châu.',
        pinToShared: true,
        attachments: [
          {
            kind: 'table',
            title: 'Trạm bơm ưu tiên',
            columns: ['Mã trạm', 'Trạng thái'],
            rows: [{ 'Mã trạm': 'PUMP-01', 'Trạng thái': 'Trực chiến' }],
          },
        ],
      },
    });
    assert.equal(sent.status, 201, JSON.stringify(sent.body));
    assert.ok(sent.body.message.mentions.includes('linh-operator'));
    assert.ok(sent.body.streamEventId, 'should publish event to SynapseStream');
    assert.equal(sent.body.room.sharedResources.length, 1);

    // Verify H-layer Inbox received the mention
    const inboxDocs = [...(harness.fake.collections.get(COLLECTIONS.inbox)?.values() || [])];
    assert.ok(inboxDocs.some((d) => d.data.recipient === 'linh-operator' && d.data.module === 'chat'));

    // Verify SynapseStream cursor pull returns the live chat event
    const eventsRes = await api(
      harness,
      `/v1/capabilities/chat/events?since=${encodeURIComponent(String(cursorBefore || '0-0'))}`,
      { token: 'user-token' },
    );
    assert.equal(eventsRes.status, 200, JSON.stringify(eventsRes.body));
    assert.ok(
      eventsRes.body.events.some(
        (ev: any) => ev.payload?.type === 'chat.message' && ev.payload?.roomId === roomId,
      ),
    );

    // 4. Toggle reaction
    const msgId = sent.body.message.id;
    const react1 = await api(harness, `/v1/capabilities/chat/rooms/${roomId}/messages/${msgId}/reactions`, {
      method: 'POST',
      token: 'user-token',
      body: { emoji: '🚨' },
    });
    assert.equal(react1.status, 200);
    assert.equal(react1.body.message.reactions['🚨'].length, 1);

    // 5. Foreign org user must never access this org's room (404)
    const crossOrg = await api(harness, `/v1/capabilities/chat/rooms/${roomId}/messages`, {
      token: 'other-token',
    });
    assert.equal(crossOrg.status, 404);
  } finally {
    await harness.close();
  }
});

test('1-click SOS war-room creates idempotent group and unfurls live SOS resources, tasks & EOP URL', async () => {
  const harness = await startHarness();
  try {
    // Seed published SOS datasets and live records
    for (const [slug, name] of [
      ['sos-resource-units', 'SOS Resources'],
      ['sos-dispatch-orders', 'SOS Dispatches'],
      ['sos-eop-plans', 'SOS EOP Plans'],
      ['sos-sitreps', 'SOS SITREPs'],
    ]) {
      await api(harness, '/v1/capabilities/datasets', {
        method: 'POST',
        token: 'admin-token',
        body: { id: slug, slug, name, entityType: 'sos', license: 'CC-BY-4.0', public: true },
      });
      await api(harness, `/v1/capabilities/datasets/${slug}/publish`, { method: 'POST', token: 'admin-token' });
    }

    await api(harness, '/v1/capabilities/datasets/sos-resource-units/records', {
      method: 'POST',
      token: 'admin-token',
      body: {
        id: 'shl-01',
        data: {
          name: 'Cung Thể thao Tiên Sơn',
          resource_code: 'SOS-SHL-01',
          resource_type: 'shelter',
          district: 'Hải Châu',
          capacity: 500,
          available_quantity: 420,
          status: 'available',
        },
      },
    });
    await api(harness, '/v1/capabilities/datasets/sos-eop-plans/records', {
      method: 'POST',
      token: 'admin-token',
      body: {
        id: 'eop-01',
        data: {
          emergency_event_id: 'ev-danang-1',
          title: 'Kế hoạch sơ tán bão Đà Nẵng',
          version: 2,
          status: 'approved',
        },
      },
    });
    await api(harness, '/v1/capabilities/datasets/sos-dispatch-orders/records', {
      method: 'POST',
      token: 'admin-token',
      body: {
        id: 'disp-01',
        data: {
          emergency_event_id: 'ev-danang-1',
          resource_unit_id: 'shl-01',
          title: 'Mở cửa điểm sơ tán Tiên Sơn',
          priority: 'high',
          status: 'pending',
        },
      },
    });

    // 1-click SOS war-room
    const war1 = await api(harness, '/v1/capabilities/chat/rooms/from-sos', {
      method: 'POST',
      token: 'admin-token',
      body: {
        emergencyEventId: 'ev-danang-1',
        eventCode: 'SOS-DN-01',
        eventTitle: 'Ứng phó lũ sông Hàn',
      },
    });
    assert.equal(war1.status, 201, JSON.stringify(war1.body));
    assert.equal(war1.body.room.kind, 'sos_campaign');
    assert.ok(war1.body.room.sharedResources.some((s: any) => s.kind === 'sos_resources'));
    assert.ok(war1.body.room.sharedResources.some((s: any) => s.kind === 'sos_tasks'));

    const war2 = await api(harness, '/v1/capabilities/chat/rooms/from-sos', {
      method: 'POST',
      token: 'admin-token',
      body: { emergencyEventId: 'ev-danang-1' },
    });
    assert.equal(war2.status, 200);
    assert.equal(war2.body.created, false);
    assert.equal(war2.body.room.id, war1.body.room.id);

    // Unfurl SOS allocated resources table
    const resUnfurl = await api(harness, '/v1/capabilities/chat/unfurl', {
      method: 'POST',
      token: 'admin-token',
      body: { kind: 'sos_resources', emergencyEventId: 'ev-danang-1' },
    });
    assert.equal(resUnfurl.status, 200, JSON.stringify(resUnfurl.body));
    assert.equal(resUnfurl.body.kind, 'sos_resources');
    assert.ok(resUnfurl.body.rows.some((r: any) => /Tiên Sơn/.test(String(r['Đơn vị / Điểm trú ẩn']))));

    // Unfurl SOS related tasks table
    const tasksUnfurl = await api(harness, '/v1/capabilities/chat/unfurl', {
      method: 'POST',
      token: 'admin-token',
      body: { kind: 'sos_tasks', emergencyEventId: 'ev-danang-1' },
    });
    assert.equal(tasksUnfurl.status, 200, JSON.stringify(tasksUnfurl.body));
    assert.ok(tasksUnfurl.body.rows.some((r: any) => /Kế hoạch sơ tán/.test(String(r['Tiêu đề công việc']))));
    assert.ok(tasksUnfurl.body.rows.some((r: any) => /Mở cửa điểm sơ tán/.test(String(r['Tiêu đề công việc']))));

    // Unfurl internal SynapseDX page URL
    const linkUnfurl = await api(harness, '/v1/capabilities/chat/unfurl', {
      method: 'POST',
      token: 'admin-token',
      body: { url: 'https://synapsedx.sbs/workspace?product=sos&page=sos-eop-console' },
    });
    assert.equal(linkUnfurl.status, 200, JSON.stringify(linkUnfurl.body));
    assert.equal(linkUnfurl.body.kind, 'dataset_table');
    assert.equal(linkUnfurl.body.datasetSlug, 'sos-eop-plans');
    assert.ok(linkUnfurl.body.rows.length >= 1);
    const paraLink = '/workspace?product=sos&section=drive&asset=wiki%3Aguide';
    const para = await api(harness, '/v1/capabilities/chat/unfurl', {
      method: 'POST', token: 'admin-token', body: { url: 'https://synapsedx.sbs' + paraLink },
    });
    assert.equal(para.status, 200);
    assert.equal(para.body.kind, 'synapse_link');
    assert.equal(para.body.href, paraLink);
    assert.equal(para.body.rows, undefined);
  } finally {
    await harness.close();
  }
});
