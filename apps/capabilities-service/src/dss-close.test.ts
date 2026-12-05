// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { COLLECTIONS } from './platform';
import { api, apiBinary, createDataset, startHarness } from './testing/harness';

test('DSS closes the selected UTC month and dataset, persists both Drive files and replays the original selection', async () => {
  const h = await startHarness();
  try {
    const token = 'user-token';
    const ds = await createDataset(h, { slug: 'dss-qa' });
    assert.equal(ds.status, 201);
    const datasetId = ds.body.id;
    const records = h.fake.collections.get(COLLECTIONS.records)!;
    for (const [id, createdAt, priority] of [
      ['included', '2024-03-01T00:30:00+01:00', 'high'],
      ['outside', '2024-03-01T00:00:00Z', 'high'],
      ['filtered', '2024-02-01T12:00:00Z', 'low'],
    ]) {
      records.set(id, { id, version: 1, createdAt, updatedAt: createdAt, data: { id, datasetId, createdAt,
        published: true, data: { status: 'closed', priority, closedAt: '2024-03-01T03:30:00Z' } } });
    }
    const body = { datasetId, period: '2024-02', priority: 'high' };
    const path = '/v1/capabilities/dss';
    const view = await api(h, path + '/executive?' + new URLSearchParams(body), { token });
    assert.equal(view.status, 200);
    assert.deepEqual(view.body.items.map((r: any) => r.id), ['included']);
    assert.equal(view.body.lagging.avgCycleHours, 4);
    assert.equal(view.body.lagging.trustScorePct, null);
    const close = () => api(h, path + '/period-close', { token, method: 'POST',
      body: { ...body, previewFingerprint: view.body.previewFingerprint } });
    const included = records.get('included')!;
    records.delete('included');
    assert.equal((await close()).status, 409);
    records.set('included', included);
    const [first, concurrent] = await Promise.all([close(), close()]);
    assert.ok([200, 201].includes(first.status), JSON.stringify(first.body));
    assert.equal(concurrent.body.fileId, first.body.fileId);
    assert.equal(first.body.rowCount, 1);
    records.delete('included');
    const retry = await close();
    assert.equal(retry.status, 200);
    assert.equal(retry.body.csvContent, first.body.csvContent);
    assert.equal(retry.body.pdfFileId, first.body.pdfFileId);
    for (const [id, checksum, type] of [[first.body.fileId, first.body.sha256, 'text/csv'],
      [first.body.pdfFileId, first.body.pdfSha256, 'application/pdf']]) {
      const file = '/v1/capabilities/files/' + id;
      const download = await apiBinary(h, file + '/content', { token });
      assert.equal(download.status, 200);
      assert.ok(download.headers.get('content-type')?.startsWith(type));
      assert.equal(createHash('sha256').update(download.body).digest('hex'), checksum);
      assert.equal((await api(h, file, { token, method: 'DELETE' })).status, 409);
    }
    const audits = [...h.fake.collections.get(COLLECTIONS.audit)!.values()]
      .filter(doc => doc.data.action === 'dss.period_close');
    assert.equal(audits.length, 1);
    assert.equal((audits[0].data.details as Record<string, unknown>).pdfSha256, first.body.pdfSha256);
    for (const [bad, status] of [[{ ...body, period: '2024-13' }, 400], [{ ...body, datasetId: 'missing' }, 404],
      [{ ...body, datasetId: [] }, 400], [{ ...body, onlyOverdue: 'yes' }, 400]] as const) {
      assert.equal((await api(h, path + '/period-close', { token, method: 'POST', body: bad })).status, status);
    }
    const current = await api(h, path + '/executive?' + new URLSearchParams(body), { token });
    const replacement = { ...body, previewFingerprint: current.body.previewFingerprint,
      supersedesFileId: first.body.fileId, correctionReason: 'Loại hồ sơ nhập nhầm' };
    const correct = (payload = replacement) => api(h, path + '/period-close', { token, method: 'POST', body: payload });
    assert.equal((await correct({ ...replacement, correctionReason: '' })).status, 400);
    assert.equal((await correct({ ...replacement, previewFingerprint: view.body.previewFingerprint })).status, 409);
    const amended = await correct();
    assert.equal(amended.status, 201, JSON.stringify(amended.body));
    assert.equal(amended.body.rowCount, 0);
    assert.equal(amended.body.supersedesFileId, first.body.fileId);
    assert.notEqual(amended.body.fileId, first.body.fileId);
    assert.notEqual(amended.body.pdfFileId, first.body.pdfFileId);
    assert.equal((await correct()).body.fileId, amended.body.fileId);
    assert.equal((await correct({ ...replacement, correctionReason: 'Lý do khác' })).status, 409);
    assert.equal((await close()).body.fileId, first.body.fileId);
    for (const fileId of [first.body.fileId, first.body.pdfFileId, amended.body.fileId, amended.body.pdfFileId]) {
      assert.equal((await apiBinary(h, '/v1/capabilities/files/' + fileId + '/content', { token })).status, 200);
    }
    const changedScope = { ...body, period: '2024-03' };
    const changedView = await api(h, path + '/executive?' + new URLSearchParams(changedScope), { token });
    assert.equal((await correct({ ...replacement, ...changedScope, previewFingerprint: changedView.body.previewFingerprint })).status, 404);
    const amendedAudit = [...h.fake.collections.get(COLLECTIONS.audit)!.values()]
      .find(doc => (doc.data.details as any)?.fileId === amended.body.fileId);
    assert.equal((amendedAudit?.data.details as any)?.correctionReason, replacement.correctionReason);
  } finally { await h.close(); }
});

test('DSS resumes a failed PDF upload from the sealed CSV after source rows change', async () => {
  const { closeDssPeriod } = await import('./routes/dss-artifacts');
  const { SynapseOneError } = await import('@synapseone/sdk');
  const docs = new Map<string, any>();
  const objects = new Map<string, Buffer>();
  let failPdf = true;
  const client = {
    base: {
      async getDocument(_collection: string, id: string) {
        if (!docs.has(id)) throw new SynapseOneError('missing', { status: 404 });
        return docs.get(id);
      },
      async createDocument(_collection: string, doc: { id: string }) {
        if (docs.has(doc.id)) throw new SynapseOneError('conflict', { status: 409 });
        docs.set(doc.id, doc);
      },
      async queryDocuments() { return { items: [] }; },
    },
    ocs: {
      async createBucket() {},
      async putObject(_bucket: string, key: string, bytes: Buffer) {
        if (failPdf && key.endsWith('.pdf')) throw new Error('injected upload failure');
        objects.set(key, bytes);
      },
      async getObject(_bucket: string, key: string) { return objects.get(key); },
    },
  };
  const context = { client, principal: { tenantKey: 'org', subject: 'writer' } };
  const config = { filesPrefix: 'files', filesBucket: 'drive', filesMaxBytes: 65536, auditEnabled: true };
  const close = (title: string) => closeDssPeriod(context as any, config as any,
    { period: '2024-02', datasetId: 'tasks', slaHours: 48, assignee: 'Nguyễn Thị Ánh' },
    [{ title, status: title === 'original' ? 'done' : 'open', currentLagHours: title === 'original' ? 7 : 91 }], 'test');
  await assert.rejects(close('original'), /injected upload failure/);
  assert.equal(docs.size, 1);
  failPdf = false;
  const [a,b] = await Promise.all([close('changed'), close('changed again')]);
  assert.equal(a.pdfFileId, b.pdfFileId);
  assert.equal(a.sha256, b.sha256);
  assert.match(a.csvContent, /original/);
  assert.equal(objects.size, 2);
  assert.equal(docs.size, 3);
  const pdf = objects.get(docs.get(a.pdfFileId).data.storageKey)!.toString();
  assert.match(pdf, /^%PDF-1.4/);
  const { text } = await require('pdf-parse/lib/pdf-parse.js')(objects.get(docs.get(a.pdfFileId).data.storageKey));
  for (const line of ['Báo cáo chốt kỳ DSS', 'assignee: Nguyễn Thị Ánh', 'Tổng số: 1', 'Hoàn thành: 1',
    'Tồn đọng: 0', 'Chu kỳ trung bình (giờ): 7.0', 'Đạt SLA: 100%', a.sha256]) {
    assert.ok(text.includes(line), text);
  }
  assert.match(pdf, /%%EOF\s*$/);
});

test('DSS period close signs both sealed artifacts when Tier-1 signing is enabled', async () => {
  const h = await startHarness({
    SYNAPSEDX_SIGNING_ENABLED: 'true',
    SYNAPSEDX_SIGNING_KEY_NAME: 'dss-close-evidence',
    SYNAPSEDX_SIGNING_AUTO_PROVISION: 'true',
  });
  try {
    const ds = await createDataset(h, { slug: 'dss-signed' });
    assert.equal(ds.status, 201);
    const datasetId = ds.body.id;
    const records = h.fake.collections.get(COLLECTIONS.records)!;
    records.set('sealed', { id: 'sealed', version: 1, createdAt: '2024-02-01T00:00:00Z', updatedAt: '2024-02-01T00:00:00Z',
      data: { id: 'sealed', datasetId, createdAt: '2024-02-01T00:00:00Z', published: true,
        data: { status: 'done', closedAt: '2024-02-01T04:00:00Z', currentLagHours: 4 } } });
    const closed = await api(h, '/v1/capabilities/dss/period-close', {
      token: 'user-token', method: 'POST',
      body: { datasetId, period: '2024-02', previewFingerprint: undefined },
    });
    assert.equal(closed.status, 201, JSON.stringify(closed.body));
    assert.equal(closed.body.signatures?.length, 2);
    for (const entry of closed.body.signatures) {
      assert.ok(entry.signatureId);
      const verified = await api(h, `/v1/capabilities/signatures/${entry.signatureId}/verify`, {
        token: 'user-token', method: 'POST', body: {},
      });
      assert.equal(verified.status, 200, JSON.stringify(verified.body));
      assert.equal(verified.body.valid, true);
      assert.equal(verified.body.trusted, true);
      assert.equal(verified.body.resourceMatch, true);
    }
  } finally { await h.close(); }
});
