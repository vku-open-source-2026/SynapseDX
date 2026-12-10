// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** Dataset contracts/quality/lineage (#40) and reports/dashboards (#39). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { api, createDataset, startHarness } from './testing/harness';
import { COLLECTIONS } from './platform';

test('contracts reject incompatible schema changes unless a migration is recorded (#40)', async () => {
  const harness = await startHarness();
  try {
    const dataset = await createDataset(harness, { slug: 'contract-data', public: false });
    assert.equal(dataset.status, 201);
    const id = dataset.body.id;

    const first = await api(harness, `/v1/capabilities/datasets/${id}/contract`, {
      method: 'POST', token: 'user-token',
      body: {
        schema: { type: 'object', required: ['id'], properties: { id: { type: 'string' }, name: { type: 'string' } } },
        semanticTypes: { id: 'identifier', name: 'label' }, compatibility: 'backward', license: 'CC-BY-4.0',
      },
    });
    assert.equal(first.status, 201, JSON.stringify(first.body));
    assert.equal(first.body.contract.version, 1);

    const incompatible = await api(harness, `/v1/capabilities/datasets/${id}/contract`, {
      method: 'POST', token: 'user-token',
      body: { schema: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } }, compatibility: 'full' },
    });
    assert.equal(incompatible.status, 409);
    assert.equal(incompatible.body.error.code, 'incompatible_schema');

    const migrated = await api(harness, `/v1/capabilities/datasets/${id}/contract`, {
      method: 'POST', token: 'user-token',
      body: { schema: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } }, compatibility: 'full', migration: true },
    });
    assert.equal(migrated.status, 201, JSON.stringify(migrated.body));
    assert.equal(migrated.body.contract.version, 2);

    const read = await api(harness, `/v1/capabilities/datasets/${id}/contract`, { token: 'user-token' });
    assert.equal(read.status, 200);
    assert.equal(read.body.versions.length, 2);
    const foreign = await api(harness, `/v1/capabilities/datasets/${id}/contract`, { token: 'other-token' });
    assert.equal(foreign.status, 404);
  } finally {
    await harness.close();
  }
});

test('a dataset contract version can be saved by only one editor', async () => {
  const harness = await startHarness();
  try {
    const dataset = await createDataset(harness, { slug: 'contract-concurrency', public: false });
    assert.equal(dataset.status, 201);
    const path = `/v1/capabilities/datasets/${dataset.body.id}/contract`;
    const schema = { type: 'object', properties: { code: { type: 'string' } }, required: ['code'] };
    const save = (ifVersion: number, title: string) => api(harness, path, {
      method: 'POST', token: 'user-token', body: { schema: { ...schema, title }, ifVersion },
    });
    const first = await save(0, 'Initial schema');
    assert.equal(first.status, 201, JSON.stringify(first.body));
    const results = await Promise.all([save(1, 'First editor'), save(1, 'Second editor')]);
    assert.deepEqual(results.map(response => response.status).sort(), [201, 409]);
    const conflict = results.find(response => response.status === 409);
    assert.equal(conflict?.body.error.code, 'version_conflict');
    const winner = results.find(response => response.status === 201);
    const retry = await save(1, winner?.body.contract.schema.title);
    assert.equal(retry.status, 409);
    const current = await api(harness, path, { token: 'user-token' });
    assert.equal(current.body.contract.schema.title, winner?.body.contract.schema.title);
    assert.deepEqual(current.body.versions.map((contract: { version: number }) => contract.version), [2, 1]);
  } finally {
    await harness.close();
  }
});

test('a schema migration previews existing schema and key violations and rechecks before activation', async () => {
  const h = await startHarness();
  try {
    await createDataset(h, { slug: 'migration-parents', public: false });
    await createDataset(h, { slug: 'migration-rows', public: false });
    const path = '/v1/capabilities/datasets/migration-rows';
    const call = (method: string, suffix: string, body?: unknown) => api(h, path + suffix, { method, body, token: 'user-token' });
    const baseline = {
      type: 'object', required: ['value', 'key', 'parent'],
      properties: { value: { type: 'string' }, key: { type: 'string' }, parent: { type: 'string' } },
    };
    const initial = await call('POST', '/contract', { ifVersion: 0, schema: baseline });
    assert.equal(initial.status, 201, JSON.stringify(initial.body));
    assert.equal((await api(h, '/v1/capabilities/datasets/migration-parents/records', {
      method: 'POST', token: 'user-token', body: { id: 'migration-parent', data: {} },
    })).status, 201);
    const first = { value: '12', key: 'duplicate', parent: 'missing' };
    const second = { value: '34', key: 'duplicate', parent: 'migration-parent' };
    for (const [id, data] of [['migration-first', first], ['migration-second', second]] as const) {
      assert.equal((await call('POST', '/records', { id, data })).status, 201);
    }
    const schema = { ...baseline, properties: { ...baseline.properties, value: { type: 'integer' } } };
    const draft = {
      schema, primaryKey: 'key',
      foreignKeys: [{ field: 'parent', targetDatasetId: 'migration-parents' }],
      migration: true,
    };
    const preview = await call('POST', '/contract/preview', { ...draft, ifVersion: 1 });
    assert.equal(preview.status, 200, JSON.stringify(preview.body));
    assert.equal(preview.body.compatibility.compatible, false);
    assert.equal(preview.body.report.checked, 2);
    assert.equal(preview.body.report.invalid, 2);
    const problems = preview.body.report.issues.find((row: { recordId: string }) => row.recordId === 'migration-first');
    assert.match(problems.messages.join('\n'), /must be integer/);
    assert.match(problems.messages.join('\n'), /is not unique/);
    assert.match(problems.messages.join('\n'), /must match a record/);

    const blocked = await call('POST', '/contract', { ...draft, ifVersion: 1 });
    assert.equal(blocked.status, 409);
    assert.equal(blocked.body.error.code, 'contract_migration_blocked');
    assert.equal(blocked.body.error.details.invalid, 2);
    assert.equal((await call('GET', '/contract')).body.contract.version, 1);
    assert.deepEqual((await call('GET', '/records/migration-first')).body.data, first);

    const bridge = { ...baseline, properties: { ...baseline.properties, value: { type: ['integer', 'string'] } } };
    assert.equal((await call('POST', '/contract', { ifVersion: 1, migration: true, schema: bridge })).status, 201);
    assert.equal((await call('PATCH', '/records/migration-first', { data: { value: 12, key: 'first', parent: 'migration-parent' } })).status, 200);
    assert.equal((await call('PATCH', '/records/migration-second', { data: { ...second, value: 34 } })).status, 200);
    assert.equal((await call('POST', '/contract/preview', { ...draft, ifVersion: 2 })).body.report.invalid, 0);
    // A green preview cannot authorize saving after later writes introduce new failures.
    assert.equal((await call('PATCH', '/records/migration-second', { data: second })).status, 200);
    const staleData = await call('POST', '/contract', { ...draft, ifVersion: 2 });
    assert.equal(staleData.body.error.code, 'contract_migration_blocked');
    assert.equal(staleData.body.error.details.invalid, 1);
    assert.equal((await call('PATCH', '/records/migration-second', { data: { ...second, value: 34 } })).status, 200);
    const applied = await call('POST', '/contract', { ...draft, ifVersion: 2 });
    assert.equal(applied.status, 201, JSON.stringify(applied.body));
    assert.equal(applied.body.contract.version, 3);
    assert.equal((await call('POST', '/records', { data: { ...second, key: 'third' } })).body.error.code, 'contract_validation_failed');
  } finally {
    await h.close();
  }
});

test('dataset constraints apply to updates, concurrent creates, bulk writes and form submissions', async () => {
  const h = await startHarness();
  try {
    await createDataset(h, { slug: 'departments', public: false });
    await createDataset(h, { slug: 'employees', public: false });
    const apiCall = (path: string, method: string, body: unknown) => api(h, `/v1/capabilities/${path}`, {
      method, token: 'user-token', body,
    });
    assert.equal((await apiCall('datasets/departments/records', 'POST', { id: 'dept-1', data: { code: 'HR' } })).status, 201);
    const path = 'datasets/employees';
    const contract = {
      schema: {
        type: 'object', additionalProperties: false, required: ['department', 'score'],
        properties: { code: { type: 'string' }, department: { type: 'string' }, score: { type: 'integer', minimum: 0 } },
      },
      primaryKey: 'code', protectedColumns: ['department'],
      foreignKeys: [{ field: 'department', targetDatasetId: 'departments', targetField: 'code' }],
    };
    const bad = await apiCall(`${path}/contract`, 'POST', { ...contract, primaryKey: 'missing' });
    assert.equal(bad.status, 400);
    const saved = await apiCall(`${path}/contract`, 'POST', { ...contract, ifVersion: 0 });
    assert.equal(saved.status, 201, JSON.stringify(saved.body));
    assert.equal(saved.body.contract.enforceOnWrite, true);
    assert.equal((await apiCall(`${path}/contract`, 'POST', { ...contract, ifVersion: 0 })).status, 409);

    const create = (id: string, data: Record<string, unknown>) => apiCall(`${path}/records`, 'POST', { id, data });
    const department = 'HR';
    assert.equal((await create('no-key', { department, score: 1 })).body.error.code, 'invalid_primary_key');
    const concurrent = await Promise.all([
      create('first', { code: 'ONE', department, score: 1 }),
      create('second', { code: 'ONE', department, score: 1 }),
    ]);
    assert.deepEqual(concurrent.map(response => response.status).sort(), [201, 409]);
    const winner = concurrent.find(response => response.status === 201)!.body.id;
    const badUpdate = await apiCall(`${path}/records/${winner}`, 'PATCH', { data: { code: 'ONE', department, score: -1 } });
    assert.equal(badUpdate.body.error.code, 'contract_validation_failed');
    const immutable = await apiCall(`${path}/records/${winner}`, 'PATCH', { data: { code: 'ONE', department: 'IT', score: 2 } });
    assert.equal(immutable.body.error.code, 'protected_column_immutable');
    assert.equal((await apiCall(`${path}/records/${winner}`, 'PATCH', { data: { code: 'ONE', department, score: 2 } })).status, 200);

    const rows = [
      { id: 'batch-1', data: { code: 'TWO', department, score: 1 } },
      { id: 'batch-2', data: { code: 'TWO', department, score: 2 } },
      { id: 'batch-3', data: { code: 'THREE', department: 'UNKNOWN', score: 1 } },
      { id: 'batch-4', data: { code: 'FOUR', department, score: 'wrong type' } },
    ];
    const bulk = await apiCall(`${path}/records/bulk`, 'POST', { records: rows });
    assert.equal(bulk.status, 200, JSON.stringify(bulk.body));
    assert.deepEqual(bulk.body.created.map((row: { id: string }) => row.id), ['batch-1']);
    assert.deepEqual(bulk.body.errors.map(({ index, code }: { index: number; code: string }) => [index, code]), [
      [1, 'duplicate_primary_key'], [2, 'foreign_key_violation'], [3, 'contract_validation_failed'],
    ]);
    const retry = await apiCall(`${path}/records/bulk`, 'POST', { records: rows.slice(0, 1) });
    assert.equal(retry.body.errors[0].code, 'record_already_exists');

    const form = await apiCall('forms', 'POST', {
      name: 'Employee entry', targetDatasetId: 'employees', schema: { type: 'object', properties: {} },
    });
    assert.equal(form.status, 201, JSON.stringify(form.body));
    const submitted = await apiCall(`forms/${form.body.form.id}/submit`, 'POST', {
      values: { code: 'FORM', department, score: -1 },
    });
    assert.equal(submitted.body.error.code, 'contract_validation_failed');
    assert.equal(h.fake.collections.get(COLLECTIONS.formSubmissions)?.size ?? 0, 0);

    const departmentRow = 'datasets/departments/records/dept-1';
    const restrictedUpdate = await apiCall(departmentRow, 'PATCH', { data: { code: 'FIN' } });
    assert.equal(restrictedUpdate.status, 409);
    assert.equal(restrictedUpdate.body.error.code, 'record_referenced');
    const restrictedDelete = await apiCall(departmentRow, 'DELETE', undefined);
    assert.equal(restrictedDelete.body.error.code, 'record_referenced');
    const restrictedPurge = await apiCall('datasets/departments?purgeRecords=true', 'DELETE', undefined);
    assert.equal(restrictedPurge.body.error.code, 'record_referenced');

    assert.equal((await apiCall(`${path}/contract`, 'POST', { ...contract, foreignKeys: [], ifVersion: 1 })).status, 201);
    assert.equal((await apiCall(departmentRow, 'DELETE', undefined)).status, 204);
  } finally {
    await h.close();
  }
});

test('quality rules run over records and block publication when configured (#40)', async () => {
  const harness = await startHarness();
  try {
    const dataset = await createDataset(harness, { slug: 'quality-data', public: false });
    const id = dataset.body.id;
    const records = [
      { id: 'r1', data: { email: 'a@example.com', score: 4 } },
      { id: 'r2', data: { email: '', score: 9 } },
    ];
    for (const record of records) {
      const created = await api(harness, `/v1/capabilities/datasets/${id}/records`, { method: 'POST', token: 'user-token', body: record });
      assert.equal(created.status, 201, JSON.stringify(created.body));
    }
    const rules = await api(harness, `/v1/capabilities/datasets/${id}/quality/rules`, {
      method: 'PUT', token: 'user-token',
      body: {
        blockPublication: true,
        rules: [
          { name: 'email required', type: 'required', field: 'email' },
          { name: 'score range', type: 'range', field: 'score', min: 1, max: 5 },
        ],
      },
    });
    assert.equal(rules.status, 200, JSON.stringify(rules.body));

    const run = await api(harness, `/v1/capabilities/datasets/${id}/quality/run`, { method: 'POST', token: 'user-token' });
    assert.equal(run.status, 201, JSON.stringify(run.body));
    assert.equal(run.body.run.status, 'failed');
    assert.equal(run.body.run.failed, 2);

    const published = await api(harness, `/v1/capabilities/datasets/${id}/publish`, { method: 'POST', token: 'user-token' });
    assert.equal(published.status, 409);
    assert.equal(published.body.error.code, 'quality_gate_failed');

    const quality = await api(harness, `/v1/capabilities/datasets/${id}/quality`, { token: 'user-token' });
    assert.equal(quality.body.latest.status, 'failed');
    assert.ok(quality.body.latest.results.some((result: any) => result.name === 'email required'));
  } finally {
    await harness.close();
  }
});

test('quality rules reject an uncompilable regex at save time and report it per rule at run time (#88)', async () => {
  const harness = await startHarness();
  try {
    const dataset = await createDataset(harness, { slug: 'quality-regex', public: false });
    const id = dataset.body.id;
    const created = await api(harness, `/v1/capabilities/datasets/${id}/records`, {
      method: 'POST', token: 'user-token', body: { id: 'r1', data: { email: 'a@example.com', status: 'new' } },
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));

    // Save-time: a pattern that cannot compile is a typed 400 naming the rule.
    const invalid = await api(harness, `/v1/capabilities/datasets/${id}/quality/rules`, {
      method: 'PUT', token: 'user-token',
      body: {
        blockPublication: true,
        rules: [{ name: 'status regex', type: 'regex', field: 'status', pattern: '(unclosed' }],
      },
    });
    assert.equal(invalid.status, 400);
    assert.equal(invalid.body.error.code, 'invalid_pattern');
    assert.ok(String(invalid.body.error.message).includes('status regex'));

    // A legacy rule saved before this validation can still reach a run; the
    // run must mark the RULE as invalid instead of failing every row.
    const rulesCollection = harness.fake.collections.get('synapsedx_capability_quality_rules');
    assert.ok(rulesCollection);
    const now = new Date().toISOString();
    rulesCollection!.set('seeded', {
      id: 'seeded', version: 1, createdAt: now, updatedAt: now,
      data: {
        id: 'seeded', tenant: 'org-a', createdBy: 'user-1', createdAt: now, updatedAt: now,
        datasetId: id, blockPublication: true,
        rules: [
          { name: 'broken regex', type: 'regex', field: 'status', pattern: '(unclosed' },
          { name: 'email required', type: 'required', field: 'email' },
        ],
      },
    });

    const run = await api(harness, `/v1/capabilities/datasets/${id}/quality/run`, { method: 'POST', token: 'user-token' });
    assert.equal(run.status, 201, JSON.stringify(run.body));
    // The other rule is still evaluated over the row; only the broken rule is
    // reported as a rule error.
    assert.equal(run.body.run.failed, 0);
    assert.deepEqual(run.body.run.ruleErrors, [
      { name: 'broken regex', type: 'regex', field: 'status', ruleError: 'invalid_pattern' },
    ]);
    const broken = run.body.run.results.find((result: any) => result.name === 'broken regex');
    assert.equal(broken.ruleError, 'invalid_pattern');
    assert.equal(broken.failed, 0);
    const healthy = run.body.run.results.find((result: any) => result.name === 'email required');
    assert.equal(healthy.failed, 0);
    assert.equal(healthy.passed, 1);

    // The publication gate names the invalid rule instead of blaming the data.
    const published = await api(harness, `/v1/capabilities/datasets/${id}/publish`, { method: 'POST', token: 'user-token' });
    assert.equal(published.status, 409);
    assert.equal(published.body.error.code, 'quality_gate_failed');
    assert.ok(String(published.body.error.message).includes('broken regex'));
    assert.equal(published.body.error.details.ruleErrors[0].ruleError, 'invalid_pattern');
  } finally {
    await harness.close();
  }
});

test('lineage is tenant-scoped and traversable (#40)', async () => {
  const harness = await startHarness();
  try {
    const dataset = await createDataset(harness, { slug: 'lineage-data', public: false });
    const id = dataset.body.id;
    const link = await api(harness, '/v1/capabilities/lineage', {
      method: 'POST', token: 'user-token',
      body: { from: { type: 'dataset', id }, to: { type: 'report', id: 'report-1' }, relation: 'feeds' },
    });
    assert.equal(link.status, 201);
    const downstream = await api(harness, `/v1/capabilities/lineage/dataset/${id}?direction=downstream`, { token: 'user-token' });
    assert.equal(downstream.status, 200);
    assert.equal(downstream.body.nodes.length, 2);
    assert.equal(downstream.body.links.length, 1);
    const foreign = await api(harness, `/v1/capabilities/lineage/dataset/${id}?direction=downstream`, { token: 'other-token' });
    assert.equal(foreign.status, 200);
    assert.equal(foreign.body.nodes.length, 1);
    assert.equal(foreign.body.links.length, 0);
  } finally {
    await harness.close();
  }
});

test('reports honour dataset permissions, export idempotently and schedule (#39)', async () => {
  const harness = await startHarness();
  try {
    const dataset = await createDataset(harness, { slug: 'report-data', public: false });
    const id = dataset.body.id;
    for (const record of [{ id: 'r1', data: { status: 'open', amount: 10 } }, { id: 'r2', data: { status: 'closed', amount: 5 } }]) {
      const created = await api(harness, `/v1/capabilities/datasets/${id}/records`, { method: 'POST', token: 'user-token', body: record });
      assert.equal(created.status, 201);
    }
    const report = await api(harness, '/v1/capabilities/reports', {
      method: 'POST', token: 'user-token',
      body: { name: 'Incident cost', kind: 'metric', datasetId: id, query: { aggregate: 'sum', field: 'amount', where: { status: 'open' } } },
    });
    assert.equal(report.status, 201, JSON.stringify(report.body));
    const reportId = report.body.report.id;

    const run = await api(harness, `/v1/capabilities/reports/${reportId}/run`, { method: 'POST', token: 'user-token', body: {} });
    assert.equal(run.status, 200, JSON.stringify(run.body));
    assert.equal(run.body.rows[0].value, 10);
    assert.equal(run.body.total, 1);

    const foreign = await api(harness, `/v1/capabilities/reports/${reportId}/run`, { method: 'POST', token: 'other-token', body: {} });
    assert.equal(foreign.status, 404);

    const export1 = await api(harness, `/v1/capabilities/reports/${reportId}/export`, {
      method: 'POST', token: 'user-token', body: { format: 'csv', idempotencyKey: 'export-1' },
    });
    assert.equal(export1.status, 201, JSON.stringify(export1.body));
    assert.match(export1.body.content, /10/);
    const export2 = await api(harness, `/v1/capabilities/reports/${reportId}/export`, {
      method: 'POST', token: 'user-token', body: { format: 'csv', idempotencyKey: 'export-1' },
    });
    assert.equal(export2.status, 200);
    assert.equal(export2.body.duplicate, true);

    const formulaRecord = await api(harness, `/v1/capabilities/datasets/${id}/records`, {
      method: 'POST', token: 'user-token', body: { id: 'r3', data: { status: 'open', amount: 1, note: '=SUM(1,1)' } },
    });
    assert.equal(formulaRecord.status, 201);
    const tableReport = await api(harness, '/v1/capabilities/reports', {
      method: 'POST', token: 'user-token',
      body: { name: 'Incident table', kind: 'table', datasetId: id, query: {} },
    });
    assert.equal(tableReport.status, 201);
    const formulaExport = await api(harness, `/v1/capabilities/reports/${tableReport.body.report.id}/export`, {
      method: 'POST', token: 'user-token', body: { format: 'csv' },
    });
    assert.equal(formulaExport.status, 201, JSON.stringify(formulaExport.body));
    assert.match(formulaExport.body.content, /'=SUM\(1,1\)/);

    const badCron = await api(harness, `/v1/capabilities/reports/${reportId}/schedule`, {
      method: 'POST', token: 'admin-token', body: { cron: 'not-a-cron', format: 'ndjson' },
    });
    assert.equal(badCron.status, 400);
    const foreignRecipient = await api(harness, `/v1/capabilities/reports/${reportId}/schedule`, {
      method: 'POST', token: 'user-token', body: { cron: '0 6 * * *', format: 'ndjson', recipient: 'ops@example.com' },
    });
    assert.equal(foreignRecipient.status, 403);
    assert.equal(foreignRecipient.body.error.code, 'recipient_not_allowed');
    const schedule = await api(harness, `/v1/capabilities/reports/${reportId}/schedule`, {
      method: 'POST', token: 'admin-token', body: { cron: '0 6 * * *', format: 'ndjson', recipient: 'ops@example.com' },
    });
    assert.equal(schedule.status, 200);
    assert.equal(schedule.body.report.schedule.format, 'ndjson');
    assert.ok(schedule.body.report.schedule.nextRunAt);
    // A daily schedule created now is not due on the next invocation.
    const notDue = await api(harness, '/v1/capabilities/report-schedules/run-due', { method: 'POST', token: 'user-token', body: {} });
    assert.equal(notDue.status, 200);
    assert.equal(notDue.body.deliveries.length, 0);

    // Simulate the next occurrence becoming due.
    const reports = harness.fake.collections.get('synapsedx_capability_reports')!;
    const stored = reports.get(reportId) as any;
    stored.data.schedule.nextRunAt = new Date(Date.now() - 60_000).toISOString();
    const due = await api(harness, '/v1/capabilities/report-schedules/run-due', { method: 'POST', token: 'user-token', body: {} });
    assert.equal(due.status, 200);
    assert.equal(due.body.deliveries.length, 1);
    assert.equal(due.body.deliveries[0].delivery.status, 'sent');
    assert.ok(due.body.deliveries[0].delivery.notificationIds.length >= 1);
    assert.equal((harness.fake.notifications.size || 0), 1);

    const dueAgain = await api(harness, '/v1/capabilities/report-schedules/run-due', { method: 'POST', token: 'user-token', body: {} });
    assert.equal(dueAgain.body.deliveries.length, 0);
  } finally {
    await harness.close();
  }
});

test('reports and dashboards hide per-record unpublished rows from projection readers (#76)', async () => {
  const harness = await startHarness();
  try {
    const dataset = await createDataset(harness, { slug: 'publication-report', public: true });
    const datasetId = dataset.body.id;
    const withdrawn = await api(harness, `/v1/capabilities/datasets/${datasetId}/records`, {
      method: 'POST', token: 'user-token',
      body: { id: 'withdrawn', publish: false, data: { status: 'open', amount: 99 } },
    });
    assert.equal(withdrawn.status, 201, JSON.stringify(withdrawn.body));
    const publish = await api(harness, `/v1/capabilities/datasets/${datasetId}/publish`, { method: 'POST', token: 'user-token' });
    assert.equal(publish.status, 200);
    const visible = await api(harness, `/v1/capabilities/datasets/${datasetId}/records`, {
      method: 'POST', token: 'user-token',
      body: { id: 'visible', data: { status: 'open', amount: 5 } },
    });
    assert.equal(visible.status, 201, JSON.stringify(visible.body));

    // Common-workspace tenants carry the app suffix; seed membership so a plain
    // member (viewer only, no draft right) can reach the report endpoints.
    for (const [subject, roles] of [['member-1', ['volunteer']], ['admin-1', ['admin']]] as const) {
      const member = await api(harness, `/v1/capabilities/workspaces/members/${subject}`, {
        method: 'PUT', token: 'admin-token', body: { productRoles: { city: roles } },
      });
      assert.ok([200, 201].includes(member.status), JSON.stringify(member.body));
    }
    const report = await api(harness, '/v1/capabilities/reports', {
      method: 'POST', token: 'admin-token', headers: { 'x-workspace-app': 'city' },
      body: { name: 'Published only', kind: 'table', datasetId, query: {} },
    });
    assert.equal(report.status, 201, JSON.stringify(report.body));
    const reportId = report.body.report.id;
    // A plain member can read the public projection but has no draft right.
    const run = await api(harness, `/v1/capabilities/reports/${reportId}/run`, {
      method: 'POST', token: 'member-token', headers: { 'x-workspace-app': 'city' }, body: {},
    });
    assert.equal(run.status, 200, JSON.stringify(run.body));
    assert.equal(run.body.total, 1);
    assert.equal(JSON.stringify(run.body.rows).includes('99'), false);

    const dashboard = await api(harness, '/v1/capabilities/dashboards', {
      method: 'POST', token: 'admin-token', headers: { 'x-workspace-app': 'city' },
      body: { name: 'Public dashboard', widgets: [{ id: 'w1', reportId }] },
    });
    assert.equal(dashboard.status, 201, JSON.stringify(dashboard.body));
    const data = await api(harness, `/v1/capabilities/dashboards/${dashboard.body.dashboard.id}/data`, {
      token: 'member-token', headers: { 'x-workspace-app': 'city' },
    });
    assert.equal(data.status, 200, JSON.stringify(data.body));
    assert.equal(data.body.widgets[0].total, 1);
    assert.equal(JSON.stringify(data.body.widgets[0].rows).includes('99'), false);
  } finally {
    await harness.close();
  }
});

test('dashboards apply the same filters to every widget (#39)', async () => {
  const harness = await startHarness();
  try {
    const dataset = await createDataset(harness, { slug: 'dashboard-data', public: false });
    const id = dataset.body.id;
    for (const record of [{ id: 'r1', data: { status: 'open', amount: 10 } }, { id: 'r2', data: { status: 'closed', amount: 5 } }]) {
      await api(harness, `/v1/capabilities/datasets/${id}/records`, { method: 'POST', token: 'user-token', body: record });
    }
    const report = await api(harness, '/v1/capabilities/reports', {
      method: 'POST', token: 'user-token', body: { name: 'Amount', kind: 'table', datasetId: id, query: {} },
    });
    const reportId = report.body.report.id;
    const dashboard = await api(harness, '/v1/capabilities/dashboards', {
      method: 'POST', token: 'user-token',
      body: { name: 'Ops', filters: { status: 'open' }, widgets: [{ id: 'w1', reportId, x: 0, y: 0, w: 4, h: 2 }] },
    });
    assert.equal(dashboard.status, 201, JSON.stringify(dashboard.body));
    const dashboardId = dashboard.body.dashboard.id;
    const data = await api(harness, `/v1/capabilities/dashboards/${dashboardId}/data`, { token: 'user-token' });
    assert.equal(data.status, 200);
    assert.equal(data.body.widgets[0].rows.length, 1);
    assert.equal(data.body.widgets[0].rows[0].status, 'open');
    const share = await api(harness, `/v1/capabilities/dashboards/${dashboardId}/share`, { method: 'POST', token: 'user-token', body: {} });
    assert.equal(share.status, 200);
    assert.match(share.body.shareUrl, /dashboards\/shared\//);
  } finally {
    await harness.close();
  }
});

test('scheduled DSS close seals the previous UTC month with the same source and filters as manual close', async () => {
  const harness = await startHarness();
  try {
    const token = 'user-token';
    const dataset = await createDataset(harness, { slug: 'monthly-dss' });
    const datasetId = dataset.body.id;
    const report = await api(harness, '/v1/capabilities/reports', {
      method: 'POST', token, body: { name: 'Monthly', datasetId, query: {} },
    });
    assert.equal(report.status, 201);
    const reportId = report.body.report.id;
    const path = '/v1/capabilities/reports/' + reportId + '/schedule';
    const cron = '0 6 1 * *';
    const invalid = await api(harness, path, { method: 'POST', token, body: { cron, dssClose: { datasetId: 'override' } } });
    assert.equal(invalid.status, 400);
    const schedule = await api(harness, path, { method: 'POST', token, body: { cron, dssClose: { priority: 'high' } } });
    assert.equal(schedule.status, 200);
    const stored = harness.fake.collections.get('synapsedx_capability_reports')!.get(reportId)!;
    (stored.data.schedule as { nextRunAt: string }).nextRunAt = '2026-01-01T06:00:00Z';
    const run = await api(harness, '/v1/capabilities/report-schedules/run-due', { method: 'POST', token, body: {} });
    assert.equal(run.status, 200);
    const [automatic] = run.body.deliveries;
    assert.equal(automatic.period, '2025-12');
    assert.ok(automatic.pdfFileId);
    const manual = await api(harness, '/v1/capabilities/dss/period-close', { method: 'POST', token,
      body: { datasetId, period: '2025-12', priority: 'high' } });
    assert.equal(manual.status, 200);
    assert.equal(automatic.pdfFileId, manual.body.pdfFileId);
    assert.equal(automatic.fileId, manual.body.fileId);
  } finally { await harness.close(); }
});
