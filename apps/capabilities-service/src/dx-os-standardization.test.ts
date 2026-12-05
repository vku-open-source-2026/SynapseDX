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

    // Simulate a legacy dataset without persisted `para` / `paraNodeId` to test inference + backfill
    const dsCol = harness.fake.collections.get(COLLECTIONS.datasets);
    const empRaw = dsCol?.get('employees') as any;
    if (empRaw) {
      const cleanedData = { ...empRaw.data, status: 'published' };
      delete cleanedData.para;
      delete cleanedData.paraNodeId;
      dsCol!.set('employees', { ...empRaw, data: cleanedData });
    }
    const deptRaw = dsCol?.get('departments') as any;
    if (deptRaw) {
      const cleanedDept = { ...deptRaw.data };
      delete cleanedDept.para;
      delete cleanedDept.paraNodeId;
      dsCol!.set('departments', { ...deptRaw, data: cleanedDept });
    }

    const customNode = await api(harness, '/v1/capabilities/para/nodes', {
      method: 'POST',
      token: 'user-token',
      body: { para: 'projects', name: 'Ha tang So hoa 2026' },
    });
    assert.equal(customNode.status, 201, JSON.stringify(customNode.body));
    const customNodeId = customNode.body.node.id;

    const projRes = await api(harness, '/v1/capabilities/projects', {
      method: 'POST',
      token: 'user-token',
      body: { name: 'Du an Camera AI', program: 'Smart Campus', startDate: '2026-12-01', endDate: '2026-12-31' },
    });
    assert.equal(projRes.status, 201, JSON.stringify(projRes.body));
    const projId = projRes.body.project.id;

    const projFile = await api(harness, '/v1/capabilities/files', {
      method: 'POST',
      token: 'user-token',
      body: {
        filename: 'thiet-ke-camera.pdf',
        contentType: 'application/pdf',
        size: 128,
        para: 'projects',
        paraNodeId: `proj:${projId}`,
      },
    });
    assert.equal(projFile.status, 201);

    const hubAll = await api(harness, '/v1/capabilities/para/hub', { token: 'user-token' });
    assert.equal(hubAll.status, 200, JSON.stringify(hubAll.body));
    assert.ok(hubAll.body.nodes.some((n: any) => n.id === customNodeId && n.source === 'custom'));
    assert.ok(hubAll.body.nodes.some((n: any) => n.id === `proj:${projId}` && n.source === 'project'));
    assert.ok(hubAll.body.items.some((it: any) => it.kind === 'project' && it.id === projId));
    assert.ok(hubAll.body.items.some((it: any) => it.kind === 'dataset' && it.id === 'employees' && it.para === 'resources' && it.paraNodeId === 'res:open-data'));
    assert.ok(hubAll.body.items.some((it: any) => it.kind === 'snapshot' && it.para === 'archive' && it.paraNodeId === 'arch:snapshots' && it.immutable === true));
    assert.ok(hubAll.body.items.some((it: any) => it.kind === 'form' && it.id === formId && it.para === 'resources' && it.paraNodeId === 'res:forms'));

    // Wiki, RAG & Warehouse full P.A.R.A integration + legacy wiki backfill
    const wikiWs = await api(harness, '/v1/capabilities/workspaces', {
      method: 'POST',
      token: 'user-token',
      body: { name: 'Camera AI Knowledge', para: 'projects', visibility: 'team' },
    });
    assert.equal(wikiWs.status, 201);
    const wikiPageProj = await api(harness, `/v1/capabilities/workspaces/${wikiWs.body.workspace.id}/pages`, {
      method: 'POST',
      token: 'user-token',
      body: {
        title: 'Spec trien khai Camera',
        markdown: '# Camera Spec\n- Node P.A.R.A',
        folder: 'projects',
        paraNodeId: `proj:${projId}`,
        projectId: projId,
      },
    });
    assert.equal(wikiPageProj.status, 201);
    const wikiPageLegacy = await api(harness, `/v1/capabilities/workspaces/${wikiWs.body.workspace.id}/pages`, {
      method: 'POST',
      token: 'user-token',
      body: { title: 'Legacy Root SOP', markdown: 'Legacy root wiki page' },
    });
    assert.equal(wikiPageLegacy.status, 201);
    // Simulate legacy `"root"` folder
    const pageCol = harness.fake.collections.get(COLLECTIONS.pages);
    const legacyPageRaw = pageCol?.get(wikiPageLegacy.body.page.id) as any;
    if (legacyPageRaw) {
      pageCol!.set(wikiPageLegacy.body.page.id, {
        ...legacyPageRaw,
        data: { ...legacyPageRaw.data, folder: 'root' },
      });
    }

    const ragDoc = await api(harness, '/v1/capabilities/rag/documents', {
      method: 'POST',
      token: 'user-token',
      body: { sourceType: 'wiki', sourceId: wikiPageProj.body.page.id },
    });
    assert.equal(ragDoc.status, 201);

    const reclassify = await api(harness, '/v1/capabilities/para/items/dataset/departments', {
      method: 'PATCH',
      token: 'user-token',
      body: { para: 'projects', paraNodeId: customNodeId },
    });
    assert.equal(reclassify.status, 200);
    assert.equal(reclassify.body.paraNodeId, customNodeId);

    const reclassifyWiki = await api(harness, `/v1/capabilities/para/items/wiki/${wikiPageLegacy.body.page.id}`, {
      method: 'PATCH',
      token: 'user-token',
      body: { para: 'areas', paraNodeId: 'area:app:core' },
    });
    assert.equal(reclassifyWiki.status, 200, JSON.stringify(reclassifyWiki.body));
    assert.equal(reclassifyWiki.body.para, 'areas');

    const reclassifyRag = await api(harness, `/v1/capabilities/para/items/rag/${ragDoc.body.document.id}`, {
      method: 'PATCH',
      token: 'user-token',
      body: { para: 'projects', paraNodeId: customNodeId },
    });
    assert.equal(reclassifyRag.status, 200, JSON.stringify(reclassifyRag.body));
    assert.equal(reclassifyRag.body.paraNodeId, customNodeId);

    const hubByNode = await api(harness, `/v1/capabilities/para/tree?nodeId=${encodeURIComponent(customNodeId)}`, { token: 'user-token' });
    assert.equal(hubByNode.status, 200);
    assert.ok(hubByNode.body.items.some((it: any) => it.kind === 'dataset' && it.id === 'departments'));
    assert.ok(hubByNode.body.items.some((it: any) => it.kind === 'rag' && it.id === ragDoc.body.document.id));

    const backfillRes = await api(harness, '/v1/capabilities/para/backfill', {
      method: 'POST',
      token: 'admin-token',
    });
    assert.equal(backfillRes.status, 200, JSON.stringify(backfillRes.body));
    const hubAfterBackfill = await api(harness, '/v1/capabilities/para/hub', { token: 'user-token' });
    assert.equal(hubAfterBackfill.body.unclassifiedLegacyCount, 0);

    const projArch = await api(harness, `/v1/capabilities/projects/${projId}/archive`, {
      method: 'POST',
      token: 'user-token',
      body: { lockFiles: true },
    });
    assert.equal(projArch.status, 200, JSON.stringify(projArch.body));
    assert.equal(projArch.body.project.status, 'archived');
    assert.ok(projArch.body.archivedAssets >= 2);

    const archivedWikiCheck = await api(harness, `/v1/capabilities/pages/${wikiPageProj.body.page.id}`, { token: 'user-token' });
    assert.equal(archivedWikiCheck.status, 200);
    assert.equal(archivedWikiCheck.body.page.folder, 'archive');
    assert.equal(archivedWikiCheck.body.page.paraNodeId, 'arch:projects');

    const overviewRes = await api(harness, '/v1/capabilities/workspace-overview', { token: 'user-token' });
    assert.equal(overviewRes.status, 200, JSON.stringify(overviewRes.body));
    assert.ok(overviewRes.body.knowledge);
    assert.ok(overviewRes.body.knowledge.wikiPages >= 2);
    assert.ok(overviewRes.body.knowledge.wormLocked >= 1);

    const archivedFileCheck = await api(harness, `/v1/capabilities/files/${projFile.body.id}`, { token: 'user-token' });
    assert.equal(archivedFileCheck.status, 200);
    assert.equal(archivedFileCheck.body.para, 'archive');
    assert.equal(archivedFileCheck.body.immutable, true);

    // Chapter 7 P.A.R.A Hierarchy, Executive DSS Dashboard, Period Close & 3-2-1 Manifest
    const hubCh7 = await api(harness, '/v1/capabilities/para/hub', { token: 'user-token' });
    assert.equal(hubCh7.status, 200);
    assert.ok(hubCh7.body.nodes.some((n: any) => n.id === 'res:10-governance' && n.parentId === 'root:resources'));
    assert.ok(hubCh7.body.nodes.some((n: any) => n.id === 'res:40-assets' && n.parentId === 'root:resources'));
    assert.ok(hubCh7.body.nodes.some((n: any) => n.id === 'res:open-data' && n.parentId === 'res:40-assets'));
    assert.ok(hubCh7.body.sovereignty && typeof hubCh7.body.sovereignty.openFormatResourcesPct === 'number');

    const dssTask = await api(harness, `/v1/capabilities/projects/${projId}/tasks`, {
      method: 'POST',
      token: 'user-token',
      body: { title: 'Xu ly su co he thong', status: 'doing' },
    });
    assert.equal(dssTask.status, 201);

    const dssExec = await api(harness, '/v1/capabilities/dss/executive?days=30&slaHours=48', { token: 'user-token' });
    assert.equal(dssExec.status, 200, JSON.stringify(dssExec.body));
    assert.ok(dssExec.body.lagging && typeof dssExec.body.lagging.totalReceived === 'number');
    assert.ok(dssExec.body.leading && typeof dssExec.body.leading.backlogCount === 'number');
    assert.ok(Array.isArray(dssExec.body.workloadByAssignee));
    assert.ok(Array.isArray(dssExec.body.byPriority));
    assert.ok(Array.isArray(dssExec.body.items));
    assert.equal(dssExec.body.sovereignty.trustScorePct, null);
    const period = dssTask.body.task.createdAt.slice(0, 7);

    const closeRes = await api(harness, '/v1/capabilities/dss/period-close', {
      method: 'POST',
      token: 'user-token',
      body: { period, datasetId: 'tasks', slaHours: 48, note: 'Test period close' },
    });
    assert.equal(closeRes.status, 201, JSON.stringify(closeRes.body));
    assert.equal(closeRes.body.filename, `Snapshot_DSS_${period}.csv`);
    assert.equal(closeRes.body.paraNodeId, 'res:open-data');
    assert.ok(closeRes.body.sha256);
    assert.ok(String(closeRes.body.csvContent).includes('Xu ly su co he thong'));

    const closedFile = await api(harness, `/v1/capabilities/files/${closeRes.body.fileId}`, { token: 'user-token' });
    assert.equal(closedFile.status, 200);
    assert.equal(closedFile.body.para, 'resources');
    assert.equal(closedFile.body.immutable, true);

    const manifestRes = await api(harness, '/v1/capabilities/para/sovereign-manifest', { token: 'user-token' });
    assert.equal(manifestRes.status, 200, JSON.stringify(manifestRes.body));
    assert.equal(manifestRes.body.mode, 'one_way_read_only_pull');
    assert.ok(manifestRes.body.sha256);
  } finally {
    await harness.close();
  }
});
