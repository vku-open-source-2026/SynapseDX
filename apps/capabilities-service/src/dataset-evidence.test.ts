// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import type { SynapseOneClient } from '@synapseone/sdk';
import type { ServiceConfig } from './config';
import { readDatasetArchive, readLegacyArchive, writeDatasetArchive } from './dataset-archive';
import { datasetFingerprint } from './dataset-evidence';
import { COLLECTIONS } from './platform';
import { assertDatasetPublishable } from './routes/data-insights';
import { normalizeReading } from './routes/telemetry';

const hash = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex');

function fixture(count: number) {
  const rows = Array.from({ length: count }, (_, i) => ({
    id: String(i).padStart(4, '0'), version: 1,
    data: { datasetId: 'dataset', data: { value: i, label: 'x'.repeat(300) }, updatedAt: '2026-01-01' },
  }));
  const objects = new Map<string, Buffer>();
  const rules = { version: 1, data: { rules: [{ type: 'required', field: 'value' }], blockPublication: true } };
  const run = { data: { status: 'passed', dataFingerprint: '', rulesVersion: 1 } };
  const client = {
    base: { queryDocuments(collection: string, options: { cursor?: string; limit: number }) {
      if (collection === COLLECTIONS.qualityRules) return { items: [rules], total: 1 };
      if (collection === COLLECTIONS.qualityRuns) return { items: [run], total: 1 };
      assert.equal(collection, COLLECTIONS.records);
      const start = Number(options.cursor || 0);
      const end = start + options.limit;
      return { items: rows.slice(start, end), total: rows.length, nextCursor: end < rows.length ? String(end) : null };
    } },
    ocs: {
      putObject(_bucket: string, key: string, bytes: Buffer) { objects.set(key, Buffer.from(bytes)); },
      getObject(_bucket: string, key: string) { return objects.get(key); },
    },
  } as unknown as SynapseOneClient;
  return { rows, client, objects, rules, run };
}

test('multipart snapshot restores all 1001 rows and matches the independent archive hash', async () => {
  const { client, rows, objects } = fixture(1001);
  const config = { filesBucket: 'bucket', filesPrefix: 'prefix' } as ServiceConfig;
  const snapshot = await writeDatasetArchive(client, config, 'dataset', 'tenant', 'snapshot');
  const expected = JSON.stringify(rows.map(({ id, version, data }) => ({ id, version, data: data.data, updatedAt: data.updatedAt })));
  assert.equal(snapshot.rowCount, 1001);
  assert.ok(snapshot.records.length < snapshot.rowCount);
  assert.ok(snapshot.archive.parts.length > 1);
  assert.equal(snapshot.snapshotHash, hash(expected));
  async function restore(manifest = snapshot.archive, digest = snapshot.snapshotHash) {
    const chunks = [];
    for await (const bytes of readDatasetArchive(client, manifest, digest)) chunks.push(bytes);
    return Buffer.concat(chunks).toString();
  }
  rows.length = 0;
  assert.equal(await restore(), expected);
  const integrityError = { code: 'dependency_unavailable' };
  await assert.rejects(restore({ ...snapshot.archive, parts: [], size: 0 }), integrityError);
  await assert.rejects(restore({ ...snapshot.archive, size: 1 }), integrityError);
  await assert.rejects(restore(snapshot.archive, hash('different archive')), integrityError);
  objects.get(snapshot.archive.prefix + '/0')![0] ^= 1;
  await assert.rejects(restore(), integrityError);
});

test('legacy inline restore verifies completeness and hash', () => {
  const records = [{ id: 'old', version: 3, data: { value: 0 } }];
  const expected = JSON.stringify(records);
  const snap = { records, rowCount: 1, snapshotHash: hash(expected) };
  assert.equal(readLegacyArchive(snap).toString(), expected);
  for (const change of [{ truncated: true }, { rowCount: 2 }, { snapshotHash: hash('[]') }, { records: undefined }]) {
    assert.throws(() => readLegacyArchive({ ...snap, ...change }), { code: 'version_conflict' });
  }
});

test('publication requires matching last-page data and the current rules revision', async () => {
  const { client, rows, rules, run } = fixture(1001);
  const publish = () => assertDatasetPublishable(client, { id: 'dataset' });
  run.data.dataFingerprint = await datasetFingerprint(client, 'dataset');
  await publish();
  rows[1000].data.data.value++;
  const stale = { code: 'quality_run_required' };
  await assert.rejects(publish(), stale);
  run.data.dataFingerprint = await datasetFingerprint(client, 'dataset');
  await publish();
  rules.data.rules[0].field = 'label';
  rules.version++;
  await assert.rejects(publish(), stale);
  run.data.rulesVersion = rules.version;
  await publish();
});

test('a repeated row within one page invalidates scan evidence', async () => {
  const { rows, client } = fixture(2);
  rows[1].id = rows[0].id;
  await assert.rejects(datasetFingerprint(client, 'dataset'), { code: 'version_conflict' });
});

test('telemetry rejects missing, coercible nonnumeric and nonfinite values and preserves zero', () => {
  const reading = (value: unknown) => normalizeReading({ sensor_id: 'sensor', value }, 0);
  for (const value of [null, undefined, '', '  ', false, true, [], [1], {}, 'abc', '1e999', NaN, Infinity]) {
    assert.throws(() => reading(value), { code: 'invalid_request' });
  }
  for (const value of [0, '0', ' -1.25 ']) {
    assert.equal(reading(value).record.data.value, Number(value));
  }
});
