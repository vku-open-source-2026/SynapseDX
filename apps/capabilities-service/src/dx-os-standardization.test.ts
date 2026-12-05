// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** End-to-end verification for OLP 2026 DX-OS standardization & DX-Lab flows. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { api, createDataset, startHarness } from './testing/harness';
import { COLLECTIONS } from './platform';

test('hash-chain cold audit detects tampering and exports verification proof', async () => {
  const harness = await startHarness();
  try {
    await createDataset(harness, { slug: 'audit-chain-test', public: true });
    const verify1 = await api(harness, '/v1/capabilities/audit/verify', { token: 'user-token' });
    assert.equal(verify1.status, 200, JSON.stringify(verify1.body));
    assert.equal(verify1.body.verified, true);
    assert.ok(verify1.body.checked >= 1);
    assert.ok(verify1.body.headHash);

    const exported = await api(harness, '/v1/capabilities/audit/export?format=json', { token: 'user-token' });
    assert.equal(exported.status, 200);
    assert.equal(exported.body.chain.verified, true);
    assert.ok(exported.body.items.length >= 1);

    // Simulate tampering on the persisted audit row.
    const auditCol = harness.fake.collections.get(COLLECTIONS.audit);
    const firstKey = auditCol ? [...auditCol.keys()][0] : undefined;
    assert.ok(firstKey);
    const stored = auditCol!.get(firstKey)!;
    auditCol!.set(firstKey, { ...stored, data: { ...stored.data, actor: 'tampered-attacker' } });

    const verify2 = await api(harness, '/v1/capabilities/audit/verify', { token: 'user-token' });
    assert.equal(verify2.status, 200);
    assert.equal(verify2.body.verified, false);
    assert.equal(verify2.body.brokenAt, firstKey);
  } finally {
    await harness.close();
  }
});

test('P.A.R.A files and WORM lock enforce immutable Virtual Data Room storage', async () => {
  const harness = await startHarness();
  try {
    const payload = Buffer.from('Quyet dinh phe duyet kinh phi so 01');
    const created = await api(harness, '/v1/capabilities/files', {
      method: 'POST',
      token: 'user-token',
      body: {
        filename: 'quyet-dinh-01.txt',
        contentType: 'text/plain',
        size: payload.length,
        para: 'projects',
        folderPath: '2026/olp',
        tags: ['legal'],
      },
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    assert.equal(created.body.para, 'projects');
    assert.equal(created.body.folderPath, '2026/olp');

    const fileId = created.body.id;
    const locked = await api(harness, `/v1/capabilities/files/${fileId}/lock`, {
      method: 'POST',
      token: 'user-token',
      body: { reason: 'Freeze contract v1 in archive' },
    });
    assert.equal(locked.status, 200, JSON.stringify(locked.body));
    assert.equal(locked.body.immutable, true);

    const overwriteBlocked = await api(harness, `/v1/capabilities/files/${fileId}`, {
      method: 'PATCH',
      token: 'user-token',
      body: { para: 'resources' },
    });
    assert.equal(overwriteBlocked.status, 409);
    assert.equal(overwriteBlocked.body.error.code, 'file_immutable_worm');

    const deleteBlocked = await api(harness, `/v1/capabilities/files/${fileId}`, {
      method: 'DELETE',
      token: 'user-token',
    });
    assert.equal(deleteBlocked.status, 409);
    assert.equal(deleteBlocked.body.error.code, 'file_immutable_worm');
  } finally {
    await harness.close();
  }
});

test('relational PK/FK contracts, Poka-Yoke form submit, self-approval block, snapshots & app registry', async () => {
  const harness = await startHarness();
  try {
    await createDataset(harness, { slug: 'departments', public: false });
    await createDataset(harness, { slug: 'employees', public: true });

    const deptRec = await api(harness, '/v1/capabilities/datasets/departments/records', {
      method: 'POST',
      token: 'user-token',
      body: { data: { code: 'IT', name: 'Cong nghe thong tin' } },
    });
    assert.equal(deptRec.status, 201);

    const contract = await api(harness, '/v1/capabilities/datasets/employees/contract', {
      method: 'POST',
      token: 'user-token',
      body: {
        enforceOnWrite: true,
        primaryKey: 'empCode',
        protectedColumns: ['empCode'],
        foreignKeys: [{ field: 'deptCode', targetDatasetId: 'departments', targetField: 'code' }],
        schema: {
          type: 'object',
          required: ['empCode', 'deptCode'],
          properties: { empCode: { type: 'string' }, deptCode: { type: 'string' }, name: { type: 'string' } },
        },
      },
    });
    assert.equal(contract.status, 201, JSON.stringify(contract.body));

    const badFk = await api(harness, '/v1/capabilities/datasets/employees/records', {
      method: 'POST',
      token: 'user-token',
      body: { data: { empCode: 'E01', deptCode: 'MISSING', name: 'An' } },
    });
    assert.equal(badFk.status, 422);
    assert.equal(badFk.body.error.code, 'foreign_key_violation');

    const okEmp = await api(harness, '/v1/capabilities/datasets/employees/records', {
      method: 'POST',
      token: 'user-token',
      body: { data: { empCode: 'E01', deptCode: 'IT', name: 'An' } },
    });
    assert.equal(okEmp.status, 201, JSON.stringify(okEmp.body));

    const dupPk = await api(harness, '/v1/capabilities/datasets/employees/records', {
      method: 'POST',
      token: 'user-token',
      body: { data: { empCode: 'E01', deptCode: 'IT', name: 'Binh' } },
    });
    assert.equal(dupPk.status, 409);
    assert.equal(dupPk.body.error.code, 'duplicate_primary_key');

    // Dataset moderation self-approval must be blocked (create & submit as moderator-1, try self-approve)
    await createDataset(harness, { slug: 'mod-self-check', public: true });
    await api(harness, '/v1/capabilities/management/datasets/employees/submit-review', {
      method: 'POST',
      token: 'user-token',
      body: { note: 'Submit for review' },
    });
    const modApprove = await api(harness, '/v1/capabilities/management/datasets/employees/approve', {
      method: 'POST',
      token: 'moderator-token',
      body: { note: 'Peer verified' },
    });
    assert.equal(modApprove.status, 200);

    await api(harness, '/v1/capabilities/management/datasets/mod-self-check/submit-review', {
      method: 'POST',
      token: 'user-token',
      body: { note: 'Submit' },
    });
    const modCollection = harness.fake.collections.get(COLLECTIONS.datasets);
    const modRec = modCollection?.get('mod-self-check') as any;
    if (modRec) {
      modCollection!.set('mod-self-check', {
        ...modRec,
        data: { ...modRec.data, reviewSubmittedBy: 'moderator-1' },
      });
    }
    const selfApprove = await api(harness, '/v1/capabilities/management/datasets/mod-self-check/approve', {
      method: 'POST',
      token: 'moderator-token',
      body: { note: 'Self try' },
    });
    assert.equal(selfApprove.status, 403);
    assert.equal(selfApprove.body.error.code, 'self_approval_forbidden');

    // Cold dataset legal snapshot + auto-lineage
    const snap = await api(harness, '/v1/capabilities/datasets/employees/snapshot', {
      method: 'POST',
      token: 'user-token',
      body: { reason: 'End of month cold archive' },
    });
    assert.equal(snap.status, 201, JSON.stringify(snap.body));
    assert.ok(snap.body.snapshot.snapshotHash);
    assert.equal(snap.body.snapshot.rowCount, 1);

    const lineage = await api(harness, '/v1/capabilities/lineage/dataset/employees?direction=downstream', {
      token: 'user-token',
    });
    assert.equal(lineage.status, 200);
    assert.ok(lineage.body.nodes.some((n: any) => n.type === 'snapshot'));

    // Poka-Yoke Form submit -> record + HITL approval
    const form = await api(harness, '/v1/capabilities/forms', {
      method: 'POST',
      token: 'user-token',
      body: {
        name: 'Yeu cau ho tro IT',
        published: true,
        public: true,
        targetDatasetId: 'departments',
        requireApproval: true,
        pokaYoke: { phone: 'vn_phone', code: 'non_empty' },
        schema: {
          type: 'object',
          required: ['code', 'phone'],
          properties: { code: { type: 'string' }, phone: { type: 'string' }, name: { type: 'string' } },
        },
      },
    });
    assert.equal(form.status, 201);
    const formId = form.body.form.id;

    const badPhone = await api(harness, `/v1/capabilities/forms/${formId}/submit`, {
      method: 'POST',
      token: 'user-token',
      body: { values: { code: 'HR', phone: '123', name: 'Nhan su' } },
    });
    assert.equal(badPhone.status, 422);
    assert.equal(badPhone.body.error.code, 'form_validation_failed');

    const okSub = await api(harness, `/v1/capabilities/forms/${formId}/submit`, {
      method: 'POST',
      token: 'user-token',
      body: { values: { code: 'HR', phone: '0912345678', name: 'Nhan su' } },
    });
    assert.equal(okSub.status, 201, JSON.stringify(okSub.body));
    assert.ok(okSub.body.recordId);
    assert.ok(okSub.body.approvalId);

    // Register generic Tier-3 workspace app
    const regApp = await api(harness, '/v1/capabilities/workspace-apps', {
      method: 'POST',
      token: 'admin-token',
      body: { slug: 'vku-twin', name: 'VKU Digital Twin', description: 'Campus 3D Asset Twin' },
    });
    assert.equal(regApp.status, 201, JSON.stringify(regApp.body));
    const listApps = await api(harness, '/v1/capabilities/workspace-apps', { token: 'user-token' });
    assert.equal(listApps.status, 200);
    assert.ok(listApps.body.items.some((a: any) => a.slug === 'dx'));
    assert.ok(listApps.body.items.some((a: any) => a.slug === 'vku-twin'));

    // Unified P.A.R.A Data Hub: datasets + snapshots + forms + reclassify across Space [D] & [H]
    const hubAll = await api(harness, '/v1/capabilities/para/hub', { token: 'user-token' });
    assert.equal(hubAll.status, 200, JSON.stringify(hubAll.body));
    assert.ok(hubAll.body.items.some((it: any) => it.kind === 'dataset' && it.id === 'employees' && it.para === 'areas'));
    assert.ok(hubAll.body.items.some((it: any) => it.kind === 'snapshot' && it.para === 'archive' && it.immutable === true));
    assert.ok(hubAll.body.items.some((it: any) => it.kind === 'form' && it.id === formId && it.para === 'resources'));

    const reclassify = await api(harness, '/v1/capabilities/para/items/dataset/departments', {
      method: 'PATCH',
      token: 'user-token',
      body: { para: 'projects' },
    });
    assert.equal(reclassify.status, 200);
    assert.equal(reclassify.body.para, 'projects');

    const hubProjects = await api(harness, '/v1/capabilities/para/hub?para=projects', { token: 'user-token' });
    assert.equal(hubProjects.status, 200);
    assert.ok(hubProjects.body.items.some((it: any) => it.kind === 'dataset' && it.id === 'departments'));

    const dsFiltered = await api(harness, '/v1/capabilities/datasets?para=projects', { token: 'user-token' });
    assert.equal(dsFiltered.status, 200);
    assert.ok(dsFiltered.body.some((d: any) => d.id === 'departments'));
  } finally {
    await harness.close();
  }
});
