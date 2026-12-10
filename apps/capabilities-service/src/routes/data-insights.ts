// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/**
 * D-layer data products (#40) and reusable reports/dashboards (#39).
 * Dataset contracts, schema compatibility, quality rules, lineage and
 * permission-checked report execution with scheduled exports.
 */
import type { Request } from 'express';
import {
  isThreadProduct, readableThread, threadHref, threadHuman, threadMode, threadPermissions,
  type ParaThreadReference, type ThreadRecord,
} from '../threads';
import { createHash, createHmac, randomUUID } from 'crypto';
import { Express } from 'express';
import type { CapabilityRecord } from '../platform';
import type { SynapseOneClient } from '@synapseone/sdk';
import type { CallerPrincipal } from '../auth';
import type { ParaAnswer, ParaCitation } from '../para-assistant-contract';
import { PARA_WORKFLOW_LIBRARY, SOS_CRAWLER_REFERENCES, SOS_PARA_FEEDS, SOS_PARA_REPORTS } from '../para-layout';
import { generateAnswer, lexicalScore, tokenize } from '../rag';
import { isAdmin, canAccessDataset, hasWriteScope, isTenantAdmin, isMachineCredential } from '../auth';
import { ServiceConfig } from '../config';
import { isValidCron, nextCronRun } from '../cron';
import { ApiError, apiError } from '../errors';
import { handler } from '../http';
import type { LookupAssistantPara } from '../workspace-assistant';
import {
  COLLECTIONS, ParaBucket, correlationIdOf, ensureCollection, eventIdFor, isConflict, isNotFound, getDocumentOrNull, normalizeParaBucket, queryDocuments, queryDocumentsWithRetry, isTransientQueryError, recordAudit,
} from '../platform';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { readDatasetArchive, readLegacyArchive, writeDatasetArchive } from '../dataset-archive';
import { datasetFingerprint } from '../dataset-evidence';
import {
  listOwnPersonalParaFiles, loadPersonalParaFile, readPersonalParaFileBytes, sendPersonalParaFileContent,
  type PersonalParaFile,
} from './para-personal';
import { ensureOcsBucket, loadFile, readFileBytes } from './files';
import { DSS_DEMO_SOVEREIGNTY, demoDssScenario, demoDssRows } from './dss-demo';
import { DSS_DATASET_SOURCES, DSS_TASK_SOURCE } from '../dss-source-catalog';
import { dssRange, summarizeDss } from './dss-metrics';
import { canAccessWorkspace, canEditWorkspace, loadPage, type PageRecord } from './collaboration';
import { visibleRagSources, type RagDocumentRecord } from './intelligence';
import { loadDataset } from '../publication';
import { csvCell } from '../tabular';
import { assertRecipientBinding, readNotificationPreference } from './notifications';
import { validateObjectSchema } from '../form-schema';
import { latestDatasetContract, withDatasetContractLocks, type DatasetContract } from '../dataset-contracts';
import { checkContractMigration } from '../dataset-contract-migration';
import { validateDatasetId } from '../ids';
import { validateRetentionDays } from '../licenses';
import { accessibleDataset, canUseOrganizationCommonCapabilities, expectedVersion, personalParaIdentity, readContext, requiredDatasetApp, writeContext } from './shared';
import { canReadRecords, authenticatedReadContext, canReadCapabilityRecord, canReadRecordDrafts, canWriteDataset, readableRecordsWhere } from './shared';
import {
  createScoped, deleteScoped, getScoped, listScoped, newId, nowIso, objectValue, optionalString,
  requiredString, stringArray, updateScoped,
} from './module-helpers';

interface ContractRecord extends DatasetContract {
  tenant: string; createdBy: string; createdAt: string; updatedAt: string;
  semanticTypes: Record<string, string>;
  owner?: string; sla?: string; retentionDays?: number; license?: string;
  compatibility: 'backward' | 'forward' | 'full'; migration?: boolean;
}
interface QualityRuleRecord {
  id: string; tenant: string; createdBy: string; createdAt: string; updatedAt: string;
  datasetId: string; rules: Array<Record<string, any>>; blockPublication: boolean;
}
interface QualityRunRecord {
  id: string; tenant: string; createdBy: string; createdAt: string; updatedAt: string;
  dataFingerprint?: string; rulesVersion?: number;
  datasetId: string; status: 'passed' | 'failed'; results: Array<Record<string, any>>; checked: number; failed: number;
  /** Rules that could not be evaluated (e.g. invalid_pattern), separate from row failures. */
  ruleErrors?: Array<{ name: string; type: string; field: string; ruleError: string }>;
}
interface LineageRecord {
  id: string; tenant: string; createdBy: string; createdAt: string; updatedAt: string;
  from: { type: string; id: string }; to: { type: string; id: string }; relation: string;
}
interface ReportRecord {
  id: string; tenant: string; createdBy: string; createdAt: string; updatedAt: string;
  name: string; description?: string; kind: string; datasetId?: string;
  indicatorRole?: 'leading' | 'lagging' | 'operational';
  query: Record<string, any>; parameters: string[];
  schedule?: {
    cron: string;
    format: 'csv' | 'json' | 'ndjson';
    recipient?: string;
    enabled: boolean;
    dssClose?: { filters: Record<string, unknown>; subject: string };
    lastClose?: { period: string; fileId: string; pdfFileId: string; rowCount: number };
    lastRunAt?: string;
    nextRunAt?: string;
    lastError?: string;
  };
}
interface DashboardRecord {
  id: string; tenant: string; createdBy: string; createdAt: string; updatedAt: string;
  name: string; widgets: Array<{ id: string; reportId: string; title?: string; x: number; y: number; w: number; h: number }>;
  filters: Record<string, any>; shareId?: string;
}
interface ReportRunRecord {
  id: string; tenant: string; createdBy: string; createdAt: string; updatedAt: string;
  reportId: string; format: string; rowCount: number; content: string; idempotencyKey?: string;
  delivery?: { status: 'sent' | 'skipped' | 'failed'; recipient?: string; notificationIds?: string[]; reason?: string; error?: string };
}

function propsOf(schema: Record<string, any>): Record<string, any> {
  return schema?.properties && typeof schema.properties === 'object' ? schema.properties : schema;
}
function requiredOf(schema: Record<string, any>): string[] {
  return Array.isArray(schema?.required) ? schema.required.map(String) : [];
}

/** Compatibility check between the previous and next contract schema. */
export function checkSchemaCompatibility(previous: Record<string, any> | null, next: Record<string, any>, mode: string): { compatible: boolean; reason?: string } {
  if (!previous) return { compatible: true };
  const oldProps = propsOf(previous);
  const newProps = propsOf(next);
  const oldRequired = requiredOf(previous);
  const newRequired = requiredOf(next);
  if (mode === 'backward') {
    for (const key of oldRequired) {
      if (!(key in newProps)) return { compatible: false, reason: `required field '${key}' was removed` };
      if (oldProps[key]?.type && newProps[key]?.type && oldProps[key].type !== newProps[key].type) {
        return { compatible: false, reason: `field '${key}' changed type` };
      }
    }
  } else if (mode === 'forward') {
    for (const key of newRequired) {
      if (!(key in oldProps)) return { compatible: false, reason: `new required field '${key}' breaks old consumers` };
    }
  } else {
    const oldKeys = Object.keys(oldProps).sort();
    const newKeys = Object.keys(newProps).sort();
    if (oldKeys.join('|') !== newKeys.join('|')) return { compatible: false, reason: 'full compatibility requires an identical field set' };
    for (const key of oldKeys) {
      if (oldProps[key]?.type !== newProps[key]?.type) return { compatible: false, reason: `field '${key}' changed type` };
    }
    if (oldRequired.sort().join('|') !== newRequired.sort().join('|')) return { compatible: false, reason: 'full compatibility requires identical required fields' };
  }
  return { compatible: true };
}

export async function recordLineageEdge(
  client: any,
  principal: { tenantKey: string; subject: string },
  from: { type: string; id: string },
  to: { type: string; id: string },
  relation = 'derived_from',
): Promise<void> {
  const edge = {
    from: { type: String(from.type).slice(0, 64), id: String(from.id).slice(0, 256) },
    to: { type: String(to.type).slice(0, 64), id: String(to.id).slice(0, 256) },
    relation: String(relation).slice(0, 64),
  };
  const id = eventIdFor([JSON.stringify([principal.tenantKey, edge])]);
  try {
    await createScoped(client, COLLECTIONS.lineage, principal as any, { id, ...edge });
  } catch (error) {
    if (!isConflict(error)) throw error;
    const existing = await getDocumentOrNull<LineageRecord>(client, COLLECTIONS.lineage, id);
    if (!existing || existing.data.tenant !== principal.tenantKey ||
        existing.data.from.id !== edge.from.id || existing.data.to.id !== edge.to.id ||
        existing.data.from.type !== edge.from.type || existing.data.to.type !== edge.to.type ||
        existing.data.relation !== edge.relation) throw error;
  }
}

/** Called by the dataset publish route. A failing or missing quality run
 *  blocks publication when the tenant configured `blockPublication`. */
export async function assertDatasetPublishable(client: any, dataset: { id: string; tenant?: string }): Promise<void> {
  const rules = await queryDocuments<QualityRuleRecord>(client, COLLECTIONS.qualityRules, {
    where: { datasetId: dataset.id }, limit: 1,
  });
  const config = rules.items[0]?.data;
  if (!config?.blockPublication) return;
  const runs = await queryDocuments<QualityRunRecord>(client, COLLECTIONS.qualityRuns, {
    where: { datasetId: dataset.id }, orderBy: { field: 'createdAt', direction: 'desc' }, limit: 1,
  });
  const latest = runs.items[0]?.data;
  if (!latest) {
    throw apiError(409, 'quality_run_required', 'quality gate is enabled: run data quality checks before publishing');
  }
  if (latest.status === 'failed') {
    const ruleErrors = Array.isArray((latest as any).ruleErrors) ? (latest as any).ruleErrors : [];
    throw apiError(409, 'quality_gate_failed',
      ruleErrors.length
        ? `quality rule(s) ${ruleErrors.map((rule: any) => `'${rule.name}'`).join(', ')} cannot be evaluated (invalid_pattern); fix the rule before publishing`
        : 'quality rules are failing; fix the data or disable the publication gate',
      {
        failed: latest.failed, checked: latest.checked,
        ...(ruleErrors.length ? { ruleErrors } : {}),
      },
    );
  }
  const currentRows: Array<Record<string, any>> = [];
  const timeRules = config.rules.filter(rule => rule.type === 'freshness');
  const fingerprint = await datasetFingerprint(client, dataset.id, timeRules.length
    ? row => currentRows.push(row.data) : undefined);
  if (latest.dataFingerprint !== fingerprint || latest.rulesVersion !== rules.items[0].version ||
      evaluateRules(timeRules, currentRows).some(result => result.failed > 0)) {
    throw apiError(409, 'quality_run_required', 'data, rules or freshness changed; run quality checks again');
  }
}

function evaluateRules(rules: Array<Record<string, any>>, records: Array<Record<string, any>>): Array<Record<string, any>> {
  const results: Array<Record<string, any>> = [];
  for (const rule of rules) {
    const type = String(rule.type || '');
    const field = String(rule.field || '');
    const name = String(rule.name || `${type}:${field}`);
    // A regex pattern that cannot compile is a broken RULE, not broken data:
    // report the rule as invalid and keep evaluating the remaining rules (#88).
    let compiled: RegExp | null = null;
    if (type === 'regex') {
      try {
        compiled = new RegExp(String(rule.pattern || '.*'));
      } catch {
        results.push({
          name, type, field, ruleError: 'invalid_pattern',
          pattern: String(rule.pattern ?? ''), failed: 0, passed: 0, examples: [],
        });
        continue;
      }
    }
    const values = records.map((record) => record[field]);
    const frequencies = new Map<unknown, number>();
    if (type === 'unique') {
      for (const value of values) frequencies.set(value, (frequencies.get(value) || 0) + 1);
    }
    let failed = 0;
    const examples: any[] = [];
    for (let index = 0; index < records.length; index++) {
      const value = values[index];
      let ok = true;
      if (type === 'required') ok = value !== undefined && value !== null && value !== '';
      else if (type === 'unique') ok = frequencies.get(value) === 1;
      else if (type === 'range') ok = typeof value === 'number' && (rule.min === undefined || value >= Number(rule.min)) && (rule.max === undefined || value <= Number(rule.max));
      else if (type === 'regex') ok = typeof value === 'string' && compiled!.test(value);
      else if (type === 'freshness') {
        const at = new Date(String(value)).getTime();
        ok = Number.isFinite(at) && Date.now() - at <= Number(rule.maxAgeSeconds || 86400) * 1000;
      }
      if (!ok) {
        failed++;
        if (examples.length < 5) examples.push({ index, value });
      }
    }
    results.push({ name, type, field, failed, passed: records.length - failed, examples });
  }
  return results;
}

function filterRecords(records: Array<Record<string, any>>, where: Record<string, any>): Array<Record<string, any>> {
  return records.filter((record) => Object.entries(where).every(([key, value]) => {
    if (key.includes('.')) {
      const actual = key.split('.').reduce((obj: any, part) => (obj == null ? undefined : obj[part]), record);
      return actual === value;
    }
    return record[key] === value;
  }));
}

function reportRows(report: ReportRecord, records: Array<Record<string, any>>, params: Record<string, any>): { rows: any[]; total: number } {
  const where = { ...(report.query.where || {}), ...params };
  const filtered = filterRecords(records, where);
  const field = report.query.field ? String(report.query.field) : '';
  if (report.kind === 'metric') {
    const op = String(report.query.aggregate || 'count');
    const value = op === 'count' ? filtered.length
      : filtered.reduce((sum, row) => sum + (Number(row[field]) || 0), 0);
    return { rows: [{ value: op === 'avg' ? (filtered.length ? value / filtered.length : 0) : value, aggregate: op, field }], total: filtered.length };
  }
  if (report.kind === 'trend' || report.kind === 'line' || report.kind === 'bar') {
    const groupBy = String(report.query.groupBy || 'date');
    const buckets = new Map<string, { key: string; value: number; count: number }>();
    for (const row of filtered) {
      const key = String(row[groupBy] ?? '').slice(0, 10);
      const bucket = buckets.get(key) || { key, value: 0, count: 0 };
      bucket.value += Number(row[field]) || (field ? 0 : 1);
      bucket.count++;
      buckets.set(key, bucket);
    }
    return { rows: [...buckets.values()].sort((a, b) => a.key.localeCompare(b.key)), total: filtered.length };
  }
  return { rows: filtered.slice(0, Math.min(Number(report.query.limit) || 100, 5000)), total: filtered.length };
}

function toCsv(rows: any[]): string {
  if (!rows.length) return '';
  const headers = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  // Reuse the tabular encoder: it prefixes spreadsheet formula leads
  // (`= + - @`, tab/CR) so a value like `=SUM(1,1)` is inert in Excel/LibreOffice.
  return [
    headers.map((header) => csvCell(header)).join(','),
    ...rows.map((row) => headers.map((header) => csvCell(row[header])).join(',')),
  ].join('\n');
}

/**
 * Records visible to a report reader. This is the same publication rule as the
 * record API (explicit draft capability, otherwise published/inherited rows
 * only); reports and dashboards must not aggregate rows the API hides.
 */
async function readableReportRecords(
  client: any,
  datasetId: string,
  caller: { authenticated: boolean; principal: any },
): Promise<{ rows: Array<Record<string, any>>; datasetId: string }> {
  const dataset = await loadDataset(client, datasetId);
  if (!dataset || !canReadRecords(dataset.data, caller as any)) {
    throw apiError(404, 'dataset_not_found', 'dataset not found');
  }
  const result = await queryDocuments<{ data: Record<string, any> }>(client, COLLECTIONS.records, {
    where: readableRecordsWhere(dataset.data, caller as any),
    limit: 5000,
  });
  return { rows: result.items.map((item) => item.data?.data || {}), datasetId };
}

/** Send a scheduled report through the notification capability with preference gating. */
async function deliverReport(
  client: any,
  report: ReportRecord,
  run: ReportRunRecord,
): Promise<ReportRunRecord['delivery']> {
  const recipient = report.schedule?.recipient;
  if (!recipient) return { status: 'skipped', reason: 'recipient_missing' };
  const preference = await readNotificationPreference(client, report.tenant, recipient);
  if (preference.unsubscribed) return { status: 'skipped', recipient, reason: 'unsubscribed' };
  if (preference.channels.length && !preference.channels.includes('email')) {
    return { status: 'skipped', recipient, reason: 'channel_disabled' };
  }
  try {
    const response: any = await client.notifications.send({
      channels: ['email'],
      recipient: { email: recipient },
      subject: `Scheduled report: ${report.name}`,
      body: String(run.content || '').slice(0, 100_000),
      data: { reportId: report.id, runId: run.id, format: run.format, rowCount: run.rowCount, scheduled: true },
      idempotencyKey: run.idempotencyKey,
    });
    const ids = (Array.isArray(response?.notifications) ? response.notifications : [])
      .map((entry: any) => entry?.id)
      .filter(Boolean)
      .map(String);
    return { status: 'sent', recipient, notificationIds: ids };
  } catch (error) {
    return { status: 'failed', recipient, error: (error as Error)?.message || 'delivery failed' };
  }
}

export type AskPara = (
  client: SynapseOneClient, principal: CallerPrincipal, input: Record<string, unknown>,
) => Promise<ParaAnswer>;

export function registerDataInsightRoutes(app: Express, config: ServiceConfig): { askPara: AskPara; lookupAssistantPara: LookupAssistantPara } {
  // ---------------- contracts ----------------
  app.post(['/v1/capabilities/datasets/:id/contract', '/v1/capabilities/datasets/:id/contract/preview'], handler(async (req, res) => {
    const preview = req.path.endsWith('/preview');
    const { caller, principal, client } = await writeContext(req, config);
    const { data: dataset } = await accessibleDataset(client, validateDatasetId(req.params.id), caller, 'write');
    const b = (req.body || {}) as Record<string, unknown>;
    const schema = { type: 'object', ...objectValue(b.schema, 'schema', 200_000) } as Record<string, any>;
    validateObjectSchema(schema);
    for (const key of ['enforceOnWrite', 'migration']) {
      if (b[key] !== undefined && typeof b[key] !== 'boolean') throw apiError(400, 'invalid_request', `${key} must be a boolean`);
    }
    const compatibility = String(b.compatibility ?? 'backward').toLowerCase();
    if (compatibility !== 'backward' && compatibility !== 'forward' && compatibility !== 'full') {
      throw apiError(400, 'invalid_request', 'compatibility must be backward, forward or full');
    }
    const ifVersion = expectedVersion(req, { ifVersion: b.ifVersion });
    const versionConflict = () => apiError(409, 'version_conflict', 'The dataset contract changed. Reopen the editor to load the latest version.');
    function contractField(value: unknown, label: string, declared = true): string {
      if (typeof value !== 'string' || !value.trim() || value.length > 80 ||
          ['__proto__', 'constructor', 'prototype'].includes(value) ||
          (declared && !Object.hasOwn(schema.properties, value))) {
        throw apiError(400, 'invalid_request', declared
          ? `${label} must name a declared top-level schema property`
          : `${label} must be a valid top-level property name`);
      }
      return value;
    }
    const primaryKey = b.primaryKey === undefined ? undefined : contractField(b.primaryKey, 'primaryKey');
    const protectedColumns = stringArray(b.protectedColumns, 'protectedColumns', 50).map(field => contractField(field, 'protectedColumns[]'));
    if (b.foreignKeys !== undefined && (!Array.isArray(b.foreignKeys) || b.foreignKeys.length > 20)) {
      throw apiError(400, 'invalid_request', 'foreignKeys must be an array of at most 20 references');
    }
    const foreignKeys: NonNullable<DatasetContract['foreignKeys']> = [];
    for (const source of (b.foreignKeys ?? []) as unknown[]) {
      const fk = objectValue(source, 'foreignKeys[]');
      const field = contractField(fk.field, 'foreignKeys[].field');
      const targetId = fk.targetDatasetId ?? fk.refDatasetId;
      if (typeof targetId !== 'string') throw apiError(400, 'invalid_request', 'foreignKeys[].targetDatasetId is required');
      const targetDatasetId = validateDatasetId(targetId);
      const targetField = contractField(fk.targetField ?? fk.refField ?? 'id', 'foreignKeys[].targetField', false);
      if (foreignKeys.some(ref => ref.field === field && ref.targetDatasetId === targetDatasetId && ref.targetField === targetField)) {
        throw apiError(400, 'invalid_request', `duplicate foreign key reference for '${field}'`);
      }
      const target = await accessibleDataset(client, targetDatasetId, caller, 'records');
      if (target.data.tenant !== dataset.tenant) throw apiError(404, 'dataset_not_found', 'reference dataset not found');
      foreignKeys.push({ field, targetDatasetId, targetField });
    }
    const targetIds = [...new Set(foreignKeys.map(fk => fk.targetDatasetId))];
    const enforceOnWrite = b.enforceOnWrite !== false;
    const result = await withDatasetContractLocks(client, [dataset.id, ...targetIds], async verify => {
      for (const id of new Set([dataset.id, ...targetIds])) {
        if (!(await loadDataset(client, id))) throw apiError(404, 'dataset_not_found', 'dataset not found');
      }
      const previous = await latestDatasetContract(client, dataset.id);
      const previousVersion = previous?.version ?? 0;
      if (ifVersion !== undefined && ifVersion !== previousVersion) throw versionConflict();
      const check = checkSchemaCompatibility(previous?.schema ?? null, schema, compatibility);
      if (!preview && !check.compatible && b.migration !== true) {
        throw apiError(409, 'incompatible_schema', check.reason || 'schema change is not compatible', { compatibility, previousVersion });
      }
      const draft = { datasetId: dataset.id, schema, primaryKey, foreignKeys };
      if (preview) {
        const report = await checkContractMigration(client, draft, verify);
        return { preview: true as const, report, compatibility: check, previousVersion };
      }
      const report = enforceOnWrite ? await checkContractMigration(client, draft, verify) : undefined;
      if (report && report.invalid > 0) {
        throw apiError(409, 'contract_migration_blocked', 'Existing records do not meet the proposed contract', { ...report });
      }
      await verify();
      const version = previousVersion + 1;
      const contract = await createScoped(client, COLLECTIONS.contracts, principal, {
        id: eventIdFor(['dataset-contract', dataset.id, String(version)]),
        datasetId: dataset.id, version,
        schema, semanticTypes: objectValue(b.semanticTypes, 'semanticTypes', 50_000),
        owner: optionalString(b.owner, 'owner', 200), sla: optionalString(b.sla, 'sla', 200),
        retentionDays: b.retentionDays === undefined ? dataset.retentionDays : validateRetentionDays(b.retentionDays),
        license: optionalString(b.license, 'license', 200) || dataset.license,
        compatibility, migration: b.migration === true,
        ...(primaryKey ? { primaryKey } : {}),
        ...(foreignKeys.length ? { foreignKeys, foreignKeyTargets: targetIds } : {}),
        enforceOnWrite,
        ...(protectedColumns.length ? { protectedColumns } : {}),
      }).catch((error: unknown) => {
        if (isConflict(error)) throw versionConflict();
        throw error;
      });
      return { preview: false as const, contract, check, checked: report?.checked };
    });
    if (result.preview) {
      res.json(result);
      return;
    }
    const { contract, check, checked } = result;
    await recordAudit(client, config, {
      actor: principal.subject, tenant: principal.tenantKey, action: 'data.contract.create',
      correlationId: correlationIdOf(req), details: { datasetId: dataset.id, version: contract.version, compatibility, migration: b.migration === true, ...(checked === undefined ? {} : { checked }) },
    });
    res.status(201).json({ contract, compatibility: check });
  }));

  app.get('/v1/capabilities/datasets/:id/contract', handler(async (req, res) => {
    const { principal, client } = await authenticatedReadContext(req, config);
    const dataset = await loadDataset(client, String(req.params.id));
    if (!dataset || !canAccessDataset(dataset.data, { authenticated: true, principal }) || (!isAdmin(principal) && dataset.data.tenant !== (principal.sourceTenantKey || principal.tenantKey))) throw apiError(404, 'dataset_not_found', 'dataset not found');
    const versions = await queryDocuments<ContractRecord>(client, COLLECTIONS.contracts, {
      where: { datasetId: dataset.data.id }, orderBy: { field: 'version', direction: 'desc' }, limit: 100,
    });
    res.json({ contract: versions.items[0]?.data || null, versions: versions.items.map((item) => item.data) });
  }));

  // ---------------- quality ----------------
  app.put('/v1/capabilities/datasets/:id/quality/rules', handler(async (req, res) => {
    const { principal, client } = await writeContext(req, config);
    const dataset = await loadDataset(client, String(req.params.id));
    if (!dataset || !canAccessDataset(dataset.data, { authenticated: true, principal }) || (!isAdmin(principal) && dataset.data.tenant !== (principal.sourceTenantKey || principal.tenantKey))) throw apiError(404, 'dataset_not_found', 'dataset not found');
    const b = (req.body || {}) as Record<string, unknown>;
    if (/^(city|sos)-/.test(dataset.data.id) && !isTenantAdmin(principal) && !isMachineCredential(principal)) throw apiError(403, 'workspace_action_required', 'product data rules require organization administration');
    const rules = Array.isArray(b.rules) ? b.rules.slice(0, 50) : [];
    for (const rule of rules) {
      if (!rule || typeof rule !== 'object' || !['required', 'unique', 'range', 'regex', 'freshness'].includes(String(rule.type)) || !String(rule.field || '').trim()) {
        throw apiError(400, 'invalid_request', 'each rule needs type required|unique|range|regex|freshness and a field');
      }
      // Reject a regex pattern that cannot compile at save time, so a broken
      // rule can never reach a run and fail every row (#88).
      if (String(rule.type) === 'regex') {
        try {
          new RegExp(String(rule.pattern ?? '.*'));
        } catch (error) {
          throw apiError(400, 'invalid_pattern', `rule '${String(rule.name || `regex:${String(rule.field)}`)}' has a pattern that does not compile: ${(error as Error)?.message || 'invalid regular expression'}`);
        }
      }
    }
    const existing = await queryDocuments<QualityRuleRecord>(client, COLLECTIONS.qualityRules, { where: { datasetId: dataset.data.id }, limit: 1 });
    let saved: QualityRuleRecord;
    if (existing.items[0]) {
      saved = await updateScoped(client, COLLECTIONS.qualityRules, existing.items[0].id, principal, {
        rules, blockPublication: b.blockPublication === true,
      } as any);
    } else {
      saved = await createScoped(client, COLLECTIONS.qualityRules, principal, {
        datasetId: dataset.data.id, rules, blockPublication: b.blockPublication === true,
      } as any) as unknown as QualityRuleRecord;
    }
    res.json({ quality: saved });
  }));

  app.post('/v1/capabilities/datasets/:id/quality/run', handler(async (req, res) => {
    const { principal, client } = await writeContext(req, config);
    const dataset = await loadDataset(client, String(req.params.id));
    if (!dataset || !canAccessDataset(dataset.data, { authenticated: true, principal }) || (!isAdmin(principal) && dataset.data.tenant !== (principal.sourceTenantKey || principal.tenantKey))) throw apiError(404, 'dataset_not_found', 'dataset not found');
    const rulesDoc = await queryDocuments<QualityRuleRecord>(client, COLLECTIONS.qualityRules, { where: { datasetId: dataset.data.id }, limit: 1 });
    const rules = rulesDoc.items[0]?.data.rules || [];
    const rows: Array<Record<string, any>> = [];
    const dataFingerprint = await datasetFingerprint(client, dataset.data.id, row => rows.push(row.data || {}));
    const results = evaluateRules(rules, rows);
    const failed = results.reduce((sum, result) => sum + Number(result.failed || 0), 0);
    // Rule errors (e.g. a regex that cannot compile) are kept apart from row
    // failures so the gate blocks with the real reason (#88).
    const ruleErrors = results
      .filter((result) => result.ruleError)
      .map((result) => ({ name: result.name, type: result.type, field: result.field, ruleError: result.ruleError }));
    const run = await createScoped(client, COLLECTIONS.qualityRuns, principal, {
      datasetId: dataset.data.id,
      status: failed > 0 || ruleErrors.length > 0 ? 'failed' : 'passed',
      results, checked: rows.length, failed, dataFingerprint, rulesVersion: rulesDoc.items[0]?.version,
      ...(ruleErrors.length ? { ruleErrors } : {}),
    } as any) as unknown as QualityRunRecord;
    await recordAudit(client, config, {
      actor: principal.subject, tenant: principal.tenantKey, action: 'data.quality.run',
      correlationId: correlationIdOf(req), details: { datasetId: dataset.data.id, failed, checked: rows.length, ruleErrors: ruleErrors.length },
    });
    res.status(201).json({ run });
  }));

  app.get('/v1/capabilities/datasets/:id/quality', handler(async (req, res) => {
    const { principal, client } = await authenticatedReadContext(req, config);
    const dataset = await loadDataset(client, String(req.params.id));
    if (!dataset || !canAccessDataset(dataset.data, { authenticated: true, principal }) || (!isAdmin(principal) && dataset.data.tenant !== (principal.sourceTenantKey || principal.tenantKey))) throw apiError(404, 'dataset_not_found', 'dataset not found');
    const rules = await queryDocuments<QualityRuleRecord>(client, COLLECTIONS.qualityRules, { where: { datasetId: dataset.data.id }, limit: 1 });
    const runs = await queryDocuments<QualityRunRecord>(client, COLLECTIONS.qualityRuns, {
      where: { datasetId: dataset.data.id }, orderBy: { field: 'createdAt', direction: 'desc' }, limit: 20,
    });
    res.json({ rules: rules.items[0]?.data || null, latest: runs.items[0]?.data || null, runs: runs.items.map((item) => item.data) });
  }));

  // ---------------- lineage ----------------
  app.post('/v1/capabilities/lineage', handler(async (req, res) => {
    const { principal, client } = await writeContext(req, config);
    const b = (req.body || {}) as Record<string, unknown>;
    const from = b.from as any; const to = b.to as any;
    if (!from?.type || !from?.id || !to?.type || !to?.id) throw apiError(400, 'invalid_request', 'from/to need type and id');
    const link = await createScoped(client, COLLECTIONS.lineage, principal, {
      from: { type: String(from.type).slice(0, 64), id: String(from.id).slice(0, 256) },
      to: { type: String(to.type).slice(0, 64), id: String(to.id).slice(0, 256) },
      relation: optionalString(b.relation, 'relation', 64) || 'derived_from',
    } as any) as unknown as LineageRecord;
    res.status(201).json({ link });
  }));

  app.get('/v1/capabilities/lineage/:type/:id', handler(async (req, res) => {
    const { principal, client } = await authenticatedReadContext(req, config);
    const direction = String(req.query.direction || 'downstream');
    if (!['upstream', 'downstream'].includes(direction)) throw apiError(400, 'invalid_request', 'direction must be upstream or downstream');
    const depth = Math.min(Math.max(Number(req.query.depth) || 3, 1), 10);
    const byEdge = new Map<string, LineageRecord>();
    let cursor: string | undefined;
    do {
      const page = await queryDocuments<LineageRecord>(client, COLLECTIONS.lineage, {
        where: isAdmin(principal) ? {} : { tenant: principal.tenantKey }, limit: 500, cursor,
      });
      for (const { data: link } of page.items) {
        byEdge.set(JSON.stringify([link.tenant, link.from.type, link.from.id, link.to.type, link.to.id, link.relation]), link);
      }
      if (cursor && cursor === page.nextCursor) throw apiError(503, 'dependency_unavailable', 'incomplete lineage scan');
      cursor = page.nextCursor || undefined;
    } while (cursor);
    const links = [...byEdge.values()];
    const start = { type: String(req.params.type), id: String(req.params.id) };
    const nodes = new Map<string, { type: string; id: string; depth: number }>();
    nodes.set(`${start.type}:${start.id}`, { ...start, depth: 0 });
    let frontier = [start];
    for (let level = 1; level <= depth; level++) {
      const next: Array<{ type: string; id: string }> = [];
      for (const node of frontier) {
        for (const link of links) {
          const matches = direction === 'downstream'
            ? link.from.type === node.type && link.from.id === node.id
            : link.to.type === node.type && link.to.id === node.id;
          if (!matches) continue;
          const target = direction === 'downstream' ? link.to : link.from;
          const key = `${target.type}:${target.id}`;
          if (!nodes.has(key)) {
            nodes.set(key, { ...target, depth: level });
            next.push(target);
          }
        }
      }
      frontier = next;
    }
    res.json({ root: start, direction, nodes: [...nodes.values()], links: links.filter((link) =>
      nodes.has(`${link.from.type}:${link.from.id}`) && nodes.has(`${link.to.type}:${link.to.id}`)) });
  }));

  // ---------------- reports ----------------
  app.post('/v1/capabilities/reports', handler(async (req, res) => {
    const { principal, client } = await writeContext(req, config);
    const b = (req.body || {}) as Record<string, unknown>;
    const kind = ['metric', 'trend', 'table', 'bar', 'line', 'map', 'status'].includes(String(b.kind)) ? String(b.kind) : 'table';
    if (b.datasetId) {
      const dataset = await loadDataset(client, String(b.datasetId));
      if (!dataset || !canAccessDataset(dataset.data, { authenticated: true, principal }) || (!isAdmin(principal) && dataset.data.tenant !== (principal.sourceTenantKey || principal.tenantKey))) throw apiError(404, 'dataset_not_found', 'dataset not found');
    }
    const indicatorRole = ['leading', 'lagging', 'operational'].includes(String(b.indicatorRole)) ? String(b.indicatorRole) as any : undefined;
    const reportPara = normalizeParaBucket(b.para, 'areas');
    if (b.para !== undefined && !reportPara) {
      throw apiError(400, 'invalid_request', 'para must be projects, areas, resources or archive');
    }
    const report = await createScoped(client, COLLECTIONS.reports, principal, {
      name: requiredString(b.name, 'name', 1, 200), description: optionalString(b.description, 'description', 1000),
      kind, datasetId: optionalString(b.datasetId, 'datasetId', 128), query: objectValue(b.query, 'query', 100_000),
      parameters: stringArray(b.parameters, 'parameters', 30),
      para: reportPara || 'areas',
      ...(indicatorRole ? { indicatorRole } : {}),
    } as any) as unknown as ReportRecord;
    if (report.datasetId) {
      await recordLineageEdge(client, principal, { type: 'dataset', id: report.datasetId }, { type: 'report', id: report.id }, 'powers_report');
    }
    res.status(201).json({ report });
  }));

  app.get('/v1/capabilities/reports', handler(async (req, res) => {
    const { principal, client } = await authenticatedReadContext(req, config);
    const { items } = await listScoped<ReportRecord>(client, COLLECTIONS.reports, principal, { limit: 500 });
    res.json({ items, total: items.length });
  }));

  app.post('/v1/capabilities/reports/:id/run', handler(async (req, res) => {
    const { principal, client } = await authenticatedReadContext(req, config);
    const { record: report } = await getScoped<ReportRecord>(client, COLLECTIONS.reports, String(req.params.id), principal, 'report_not_found');
    let records: Array<Record<string, any>> = [];
    if (report.datasetId) {
      const readable = await readableReportRecords(client, report.datasetId, { authenticated: true, principal });
      records = readable.rows;
    }
    const params = objectValue((req.body || {}).params, 'params', 20_000);
    const { rows, total } = reportRows(report, records, params);
    res.json({ report: { id: report.id, name: report.name, kind: report.kind }, rows, total, generatedAt: nowIso() });
  }));

  app.post('/v1/capabilities/reports/:id/export', handler(async (req, res) => {
    const { principal, client } = await writeContext(req, config);
    const { record: report } = await getScoped<ReportRecord>(client, COLLECTIONS.reports, String(req.params.id), principal, 'report_not_found');
    const b = (req.body || {}) as Record<string, unknown>;
    const format = ['csv', 'json', 'ndjson'].includes(String(b.format)) ? String(b.format) as 'csv' | 'json' | 'ndjson' : 'json';
    const idempotencyKey = optionalString(b.idempotencyKey, 'idempotencyKey', 200) || req.header('idempotency-key') || undefined;
    if (idempotencyKey) {
      const existing = await queryDocuments<ReportRunRecord>(client, COLLECTIONS.reportRuns, {
        where: { tenant: principal.tenantKey, reportId: report.id, idempotencyKey }, limit: 1,
      });
      if (existing.items[0]) return res.json({ run: existing.items[0].data, duplicate: true });
    }
    let records: Array<Record<string, any>> = [];
    if (report.datasetId) {
      const readable = await readableReportRecords(client, report.datasetId, { authenticated: true, principal });
      records = readable.rows;
    }
    const { rows, total } = reportRows(report, records, objectValue(b.params, 'params', 20_000));
    const content = format === 'csv' ? toCsv(rows) : format === 'ndjson' ? rows.map((row) => JSON.stringify(row)).join('\n') : JSON.stringify(rows);
    const run = await createScoped(client, COLLECTIONS.reportRuns, principal, {
      reportId: report.id, format, rowCount: total, content: content.slice(0, 2_000_000),
      ...(idempotencyKey ? { idempotencyKey } : {}),
    } as any) as unknown as ReportRunRecord;
    await recordAudit(client, config, {
      actor: principal.subject, tenant: principal.tenantKey, action: 'data.report.export',
      correlationId: correlationIdOf(req), details: { reportId: report.id, format, rowCount: total },
    });
    res.status(201).json({ run, content, format });
  }));

  app.post('/v1/capabilities/reports/:id/schedule', handler(async (req, res) => {
    const { principal, client } = await writeContext(req, config);
    const { record: report } = await getScoped<ReportRecord>(client, COLLECTIONS.reports, String(req.params.id), principal, 'report_not_found');
    const b = (req.body || {}) as Record<string, unknown>;
    const cron = requiredString(b.cron, 'cron', 5, 100);
    if (!isValidCron(cron)) throw apiError(400, 'invalid_request', 'cron must be a valid 5-field schedule expression');
    const format = ['csv', 'json', 'ndjson'].includes(String(b.format)) ? String(b.format) as 'csv' | 'json' | 'ndjson' : 'csv';
    const enabled = b.enabled !== false;
    const recipient = optionalString(b.recipient, 'recipient', 320);
    if (recipient) assertRecipientBinding(principal, recipient, config);
    let dssClose: NonNullable<ReportRecord['schedule']>['dssClose'];
    if (b.dssClose !== undefined) {
      if (!b.dssClose || Array.isArray(b.dssClose) || typeof b.dssClose !== 'object' || recipient) {
        throw apiError(400, 'invalid_request', 'dssClose requires a filter object and stores its artifacts in Drive');
      }
      if (principal.tenantKey !== report.tenant) throw apiError(403, 'forbidden', 'schedule the close in the source tenant');
      const filters = objectValue(b.dssClose, 'dssClose', 4_000);
      const allowed = ['priority', 'status', 'category', 'assignee', 'onlyOverdue', 'slaHours'];
      if (Object.keys(filters).some(key => !allowed.includes(key)) ||
          ['priority', 'status', 'category', 'assignee'].some(key => filters[key] !== undefined && typeof filters[key] !== 'string') ||
          (filters.onlyOverdue !== undefined && typeof filters.onlyOverdue !== 'boolean') ||
          (filters.slaHours !== undefined && (!Number.isInteger(filters.slaHours) || filters.slaHours < 1 || filters.slaHours > 720))) {
        throw apiError(400, 'invalid_request', 'invalid DSS schedule filter');
      }
      dssClose = { filters, subject: principal.subject };
    }
    const now = new Date();
    const schedule = {
      cron,
      format,
      ...(recipient ? { recipient } : {}),
      ...(dssClose ? { dssClose } : {}),
      enabled,
      // Persist the next occurrence so run-due can select only due schedules.
      ...(enabled ? { nextRunAt: nextCronRun(cron, now) } : {}),
    };
    const updated = await updateScoped(client, COLLECTIONS.reports, report.id, principal, { schedule } as any);
    res.json({ report: updated });
  }));

  app.post('/v1/capabilities/report-schedules/run-due', handler(async (req, res) => {
    const context = await writeContext(req, config);
    const { principal, client } = context;
    const reports = await readAll<ReportRecord>(client, COLLECTIONS.reports, {
      where: isAdmin(principal) ? {} : { tenant: principal.tenantKey },
    });
    const now = new Date();
    const deliveries: Array<Record<string, unknown>> = [];
    for (const snapshot of reports.items) {
      const report = snapshot.data;
      const schedule = report.schedule;
      if (!schedule?.enabled || !isValidCron(schedule.cron)) continue;
      // Legacy schedules (created before nextRunAt was stored) are seeded from
      // their last run/creation time, so the first invocation runs the missed
      // occurrence once rather than treating every enabled report as due.
      const scheduledFor = schedule.nextRunAt
        || nextCronRun(schedule.cron, new Date(schedule.lastRunAt || report.createdAt || now.toISOString()));
      if (Date.parse(scheduledFor) > now.getTime()) continue;
      if (schedule.dssClose) {
        // The scheduler uses the same caller, dataset and row visibility as the manual close.
        if (report.tenant !== principal.tenantKey || schedule.dssClose.subject !== principal.subject) continue;
        const occurrence = new Date(scheduledFor);
        occurrence.setUTCDate(0);
        const period = occurrence.toISOString().slice(0, 7);
        try {
          const sealed = await executeDssClose(context, {
            ...schedule.dssClose.filters, datasetId: report.datasetId || 'tasks', period,
          }, correlationIdOf(req));
          const lastClose = { period, fileId: sealed.fileId, pdfFileId: sealed.pdfFileId, rowCount: sealed.rowCount };
          await client.base.updateDocument(COLLECTIONS.reports, report.id, { ifVersion: snapshot.version,
            data: { ...report, updatedAt: now.toISOString(), schedule: { ...schedule,
              lastClose, lastRunAt: now.toISOString(), nextRunAt: nextCronRun(schedule.cron, new Date(scheduledFor)) } } });
          deliveries.push({ reportId: report.id, ...lastClose, duplicate: sealed.replayed });
        } catch (error) {
          // Keep this occurrence due if sealing or committing its schedule state failed.
          deliveries.push({ reportId: report.id, period, error: (error as { code?: string }).code || 'close_failed' });
        }
        continue;
      }
      const key = `schedule:${report.id}:${scheduledFor}`;
      const existing = await queryDocuments<ReportRunRecord>(client, COLLECTIONS.reportRuns, {
        where: { tenant: report.tenant, reportId: report.id, idempotencyKey: key }, limit: 1,
      });
      const nextRunAt = nextCronRun(schedule.cron, now);
      const scheduleState = {
        ...schedule,
        lastRunAt: existing.items[0]?.data.createdAt || now.toISOString(),
        nextRunAt,
      };
      if (existing.items[0]) {
        await updateScoped(client, COLLECTIONS.reports, report.id, principal, { schedule: scheduleState } as any);
        deliveries.push({ reportId: report.id, duplicate: true, runId: existing.items[0].id });
        continue;
      }

      const reportPrincipal = { ...principal, tenantKey: report.tenant };
      let records: Array<Record<string, any>> = [];
      let runError: string | undefined;
      if (report.datasetId) {
        try {
          records = (await readableReportRecords(client, report.datasetId, { authenticated: true, principal: reportPrincipal })).rows;
        } catch {
          // A report whose dataset was deleted/revoked must not leak data or
          // silently use another tenant's rows; it still advances its schedule.
          runError = 'dataset_not_found';
        }
      }
      const { rows, total } = reportRows(report, records, {});
      const format = schedule.format;
      const content = format === 'csv' ? toCsv(rows) : format === 'ndjson' ? rows.map((row) => JSON.stringify(row)).join('\n') : JSON.stringify(rows);
      let run = await createScoped(client, COLLECTIONS.reportRuns, reportPrincipal, {
        reportId: report.id,
        format,
        rowCount: total,
        content: content.slice(0, 2_000_000),
        idempotencyKey: key,
        ...(runError ? { error: runError } : {}),
      } as any) as unknown as ReportRunRecord;
      const delivery = await deliverReport(client, report, run);
      run = await updateScoped(client, COLLECTIONS.reportRuns, run.id, reportPrincipal, { delivery } as any) as unknown as ReportRunRecord;
      await updateScoped(client, COLLECTIONS.reports, report.id, principal, {
        schedule: {
          ...scheduleState,
          lastRunAt: now.toISOString(),
          ...(delivery?.status === 'failed' ? { lastError: delivery.error } : { lastError: undefined }),
        },
      } as any);
      deliveries.push({
        reportId: report.id,
        runId: run.id,
        recipient: schedule.recipient,
        duplicate: false,
        delivery,
        ...(runError ? { error: runError } : {}),
      });
    }
    res.json({ deliveries, count: deliveries.length });
  }));

  // ---------------- dashboards ----------------
  app.post('/v1/capabilities/dashboards', handler(async (req, res) => {
    const { principal, client } = await writeContext(req, config);
    const b = (req.body || {}) as Record<string, unknown>;
    const widgets = Array.isArray(b.widgets) ? b.widgets.slice(0, 50).map((widget: any) => ({
      id: String(widget?.id || newId()), reportId: requiredString(widget?.reportId, 'widget.reportId', 1, 128),
      title: optionalString(widget?.title, 'widget.title', 200),
      x: Number(widget?.x) || 0, y: Number(widget?.y) || 0, w: Number(widget?.w) || 4, h: Number(widget?.h) || 2,
    })) : [];
    const dashPara = normalizeParaBucket(b.para, 'areas');
    if (b.para !== undefined && !dashPara) {
      throw apiError(400, 'invalid_request', 'para must be projects, areas, resources or archive');
    }
    const dashboard = await createScoped(client, COLLECTIONS.dashboards, principal, {
      name: requiredString(b.name, 'name', 1, 200), widgets, filters: objectValue(b.filters, 'filters', 20_000),
      para: dashPara || 'areas',
    } as any) as unknown as DashboardRecord;
    for (const widget of widgets) {
      await recordLineageEdge(client, principal, { type: 'report', id: widget.reportId }, { type: 'dashboard', id: dashboard.id }, 'visualized_in');
    }
    res.status(201).json({ dashboard });
  }));

  app.get('/v1/capabilities/dashboards', handler(async (req, res) => {
    const { principal, client } = await authenticatedReadContext(req, config);
    const { items } = await listScoped<DashboardRecord>(client, COLLECTIONS.dashboards, principal, { limit: 200 });
    res.json({ items, total: items.length });
  }));

  app.post('/v1/capabilities/dashboards/:id/share', handler(async (req, res) => {
    const { principal, client } = await writeContext(req, config);
    const { record: dashboard } = await getScoped<DashboardRecord>(client, COLLECTIONS.dashboards, String(req.params.id), principal, 'dashboard_not_found');
    const shareId = createHash('sha256').update(`${dashboard.id}:${dashboard.tenant}:${config.serviceToken || 'local'}`).digest('hex').slice(0, 32);
    const updated = await updateScoped(client, COLLECTIONS.dashboards, dashboard.id, principal, { shareId } as any);
    res.json({ dashboard: updated, shareUrl: `/dashboards/shared/${shareId}` });
  }));

  app.get('/v1/capabilities/dashboards/:id/data', handler(async (req, res) => {
    const { principal, client } = await authenticatedReadContext(req, config);
    const { record: dashboard } = await getScoped<DashboardRecord>(client, COLLECTIONS.dashboards, String(req.params.id), principal, 'dashboard_not_found');
    let queryFilters: Record<string, any> = {};
    if (typeof req.query.filters === 'string' && req.query.filters) {
      try { queryFilters = JSON.parse(req.query.filters); } catch { throw apiError(400, 'invalid_request', 'filters must be JSON'); }
    }
    const filters = { ...(dashboard.filters || {}), ...queryFilters };
    const widgets = [];
    for (const widget of dashboard.widgets) {
      const reportDoc = await getDocumentOrNull<ReportRecord>(client, COLLECTIONS.reports, widget.reportId);
      if (!reportDoc) { widgets.push({ ...widget, error: 'report_not_found' }); continue; }
      if (reportDoc.data.tenant !== principal.tenantKey && !isAdmin(principal)) { widgets.push({ ...widget, error: 'report_not_found' }); continue; }
      let records: Array<Record<string, any>> = [];
      if (reportDoc.data.datasetId) {
        try {
          const readable = await readableReportRecords(client, reportDoc.data.datasetId, { authenticated: true, principal });
          records = readable.rows;
        } catch {
          widgets.push({ ...widget, error: 'dataset_not_found' });
          continue;
        }
      }
      const data = reportRows(reportDoc.data, records, filters);
      widgets.push({ ...widget, report: { id: reportDoc.data.id, name: reportDoc.data.name, kind: reportDoc.data.kind }, ...data });
    }
    res.json({ dashboard: { id: dashboard.id, name: dashboard.name, filters }, widgets });
  }));

  app.get('/v1/capabilities/dashboards/shared/:shareId', handler(async (req, res) => {
    const shareId = String(req.params.shareId || '').trim();
    if (!/^[a-f0-9]{16,64}$/i.test(shareId)) throw apiError(404, 'dashboard_not_found', 'shared dashboard not found');
    const { client } = await readContext(req, config);
    const matches = await queryDocuments<DashboardRecord>(client, COLLECTIONS.dashboards, {
      where: { shareId }, limit: 1,
    });
    const dashboard = matches.items[0]?.data;
    if (!dashboard) throw apiError(404, 'dashboard_not_found', 'shared dashboard not found');
    const filters = dashboard.filters || {};
    const widgets = [];
    for (const widget of dashboard.widgets) {
      const reportDoc = await getDocumentOrNull<ReportRecord>(client, COLLECTIONS.reports, widget.reportId);
      if (!reportDoc || reportDoc.data.tenant !== dashboard.tenant) {
        widgets.push({ ...widget, error: 'report_not_found' });
        continue;
      }
      let rowsData: Array<Record<string, any>> = [];
      if (reportDoc.data.datasetId) {
        const ds = await loadDataset(client, reportDoc.data.datasetId);
        if (ds && ds.data.public && ds.data.status === 'published') {
          const recs = await queryDocuments<{ data: Record<string, any> }>(client, COLLECTIONS.records, {
            where: { datasetId: ds.data.id, published: true }, limit: 5000,
          });
          rowsData = recs.items.map((item) => item.data?.data || {});
        }
      }
      const computed = reportRows(reportDoc.data, rowsData, filters);
      widgets.push({ ...widget, report: { id: reportDoc.data.id, name: reportDoc.data.name, kind: reportDoc.data.kind, indicatorRole: reportDoc.data.indicatorRole }, ...computed });
    }
    res.json({ dashboard: { id: dashboard.id, name: dashboard.name, shareId, filters }, widgets });
  }));

  // ---------------- immutable cold dataset legal snapshots ----------------
  app.post('/v1/capabilities/datasets/:id/snapshot', handler(async (req, res) => {
    const { principal, client } = await writeContext(req, config);
    const dataset = await loadDataset(client, String(req.params.id));
    if (!dataset || !canAccessDataset(dataset.data, { authenticated: true, principal }) || (!isAdmin(principal) && dataset.data.tenant !== (principal.sourceTenantKey || principal.tenantKey))) {
      throw apiError(404, 'dataset_not_found', 'dataset not found');
    }
    const b = (req.body || {}) as Record<string, unknown>;
    const reason = optionalString(b.reason, 'reason', 300) || 'Cold vault legal snapshot';
    const id = newId();
    await ensureOcsBucket(client, config);
    const archive = await writeDatasetArchive(client, config, dataset.data.id, principal.tenantKey, id);
    const { rowCount, snapshotHash, records } = archive;
    const snapshot = await createScoped(client, COLLECTIONS.datasetSnapshots, principal, {
      id, datasetId: dataset.data.id, datasetName: dataset.data.name, para: 'archive', reason,
      ...archive, immutable: true, archiveComplete: true, truncated: records.length < rowCount,
    });
    await recordLineageEdge(client, principal, { type: 'dataset', id: dataset.data.id }, { type: 'snapshot', id: (snapshot as any).id }, 'frozen_as_cold_snapshot');
    await recordAudit(client, config, {
      actor: principal.subject, tenant: principal.tenantKey, action: 'data.dataset.snapshot',
      datasetId: dataset.data.id, correlationId: correlationIdOf(req), details: { snapshotId: (snapshot as any).id, snapshotHash, rowCount, reason },
    });
    res.status(201).json({ snapshot });
  }));

  app.get('/v1/capabilities/datasets/:id/snapshots/:snapshotId/content', handler(async (req, res) => {
    const { principal, client } = await authenticatedReadContext(req, config);
    const dataset = await loadDataset(client, String(req.params.id));
    if (!dataset || !canAccessDataset(dataset.data, { authenticated: true, principal }) ||
        (!isAdmin(principal) && dataset.data.tenant !== (principal.sourceTenantKey || principal.tenantKey))) {
      throw apiError(404, 'dataset_not_found', 'dataset not found');
    }
    const found = await getDocumentOrNull<any>(client, COLLECTIONS.datasetSnapshots, String(req.params.snapshotId));
    if (!found || found.data.datasetId !== dataset.data.id || (!isAdmin(principal) &&
        found.data.tenant !== principal.tenantKey && found.data.tenant !== principal.sourceTenantKey)) {
      throw apiError(404, 'not_found', 'snapshot not found');
    }
    const snap = found.data;
    res.setHeader('Cache-Control', 'private, no-store');
    res.type('application/json');
    const filename = `snapshot-${found.id.replace(/[^a-zA-Z0-9_-]/g, '_')}.json`;
    if (!snap.archive) {
      const bytes = readLegacyArchive(snap);
      res.setHeader('X-Checksum-Sha256', snap.snapshotHash);
      res.attachment(filename).send(bytes);
      return;
    }
    res.setHeader('X-Checksum-Sha256', snap.snapshotHash);
    res.attachment(filename).setHeader('Content-Length', snap.archive.size);
    await pipeline(Readable.from(readDatasetArchive(client, snap.archive, snap.snapshotHash)), res);
  }));

  app.get('/v1/capabilities/datasets/:id/snapshots', handler(async (req, res) => {
    const { principal, client } = await authenticatedReadContext(req, config);
    const dataset = await loadDataset(client, String(req.params.id));
    if (!dataset || !canAccessDataset(dataset.data, { authenticated: true, principal }) || (!isAdmin(principal) && dataset.data.tenant !== (principal.sourceTenantKey || principal.tenantKey))) {
      throw apiError(404, 'dataset_not_found', 'dataset not found');
    }
    const result = await queryDocuments<any>(client, COLLECTIONS.datasetSnapshots, {
      where: { datasetId: dataset.data.id }, orderBy: { field: 'createdAt', direction: 'desc' }, limit: 100,
    });
    res.json({ items: result.items.map((d) => d.data), total: result.items.length });
  }));

  // ---------------- Unified Dynamic P.A.R.A Tree & Data Hub ----------------
  interface ParaNodeRecord {
    id: string;
    tenant: string;
    createdBy: string;
    createdAt: string;
    updatedAt: string;
    para: ParaBucket;
    parentId?: string;
    name: string;
    description?: string;
    aclRoles?: string[];
  }

  const paraRoots: Record<ParaBucket, string> = {
    projects: 'Dự án', areas: 'Vận hành', resources: 'Tài nguyên', archive: 'Lưu trữ',
  };
  const personalFolder = 'personal:mine';
  const pinnedFolder = 'personal:pins';
  const memberSharesFolder = 'res:member-shares';
  type StorageKind = 'personal' | 'shared';
  interface ParaShare {
    id: string;
    nodeId: string;
    tenant: string;
    sourceTenant: string;
    owner: string;
    fileId: string;
    product?: 'city' | 'sos';
    createdAt: string;
  }
  interface ParaPin {
    id: string;
    tenant: string;
    owner: string;
    fileId: string;
    storageKind?: StorageKind;
  }

  const shareId = (tenant: string, nodeId: string, fileId: string) =>
    'ps:' + eventIdFor([tenant, nodeId, fileId]);
  const pinId = (tenant: string, owner: string, fileId: string) =>
    eventIdFor([tenant, owner, 'para-file-pin', fileId]);

  async function loadShareSource(client: Awaited<ReturnType<typeof writeContext>>['client'], share: ParaShare) {
    try {
      const { data } = await loadPersonalParaFile(client, { id: share.fileId, tenant: share.sourceTenant, owner: share.owner });
      return data.storageKey ? data : undefined;
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return undefined;
      throw error;
    }
  }

  const paraKinds = ['project', 'file', 'dataset', 'wiki', 'form', 'report', 'dashboard', 'warehouse', 'rag', 'snapshot', 'thread', 'feed', 'aar'] as const;
  type ParaKind = typeof paraKinds[number];
  type ParaQuery = {
    paraFilter?: ParaBucket; nodeFilter?: string; smart?: string; q?: string; kind?: ParaKind;
    direct?: boolean; treeOnly?: boolean; limit?: number; offset?: number; assetId?: string; threadSource?: string; includeReferences?: boolean;
  };

  function defaultNodeForPara(para: ParaBucket, hint = ''): string {
    if (para === 'projects') return 'proj:general';
    if (para === 'resources') return 'res:library';
    if (para === 'archive') return 'arch:worm';
    if (hint.startsWith('city-')) return 'area:app:city';
    if (hint.startsWith('sos-')) return 'area:app:sos';
    return 'area:app:core';
  }

  function inferDatasetClassification(d: any): { para: ParaBucket; nodeId: string; inferred: boolean } {
    const explicitPara = normalizeParaBucket(d.para);
    if (explicitPara) {
      const nodeId = String(d.paraNodeId || '') || defaultNodeForPara(explicitPara, String(d.slug || d.id || ''));
      return { para: explicitPara, nodeId, inferred: false };
    }
    if (d.status === 'revoked') return { para: 'archive', nodeId: 'arch:revoked', inferred: true };
    if (d.id === 'sos-hazard-layers' || d.id === 'sos-hazard-ingest-runs') {
      return { para: 'areas', nodeId: SOS_PARA_FEEDS, inferred: false };
    }
    if (d.public === true && d.status === 'published') return { para: 'resources', nodeId: 'res:open-data', inferred: true };
    const slug = String(d.slug || d.id || '');
    if (slug.startsWith('city-')) return { para: 'areas', nodeId: 'area:app:city', inferred: true };
    if (slug.startsWith('sos-')) return { para: 'areas', nodeId: 'area:app:sos', inferred: true };
    return { para: 'areas', nodeId: 'area:app:core', inferred: true };
  }

  function inferFileClassification(
    f: any,
    datasetIndex: Map<string, { para: ParaBucket; nodeId: string }>,
  ): { para: ParaBucket; nodeId: string; inferred: boolean } {
    if (f.immutable) {
      return {
        para: normalizeParaBucket(f.para, 'archive')!,
        nodeId: String(f.paraNodeId || '') || 'arch:worm',
        inferred: !f.para,
      };
    }
    const explicitPara = normalizeParaBucket(f.para);
    if (explicitPara) {
      return {
        para: explicitPara,
        nodeId: String(f.paraNodeId || '') || defaultNodeForPara(explicitPara, String(f.datasetId || '')),
        inferred: false,
      };
    }
    if (f.datasetId && datasetIndex.has(f.datasetId)) {
      const parentDs = datasetIndex.get(f.datasetId)!;
      return { para: parentDs.para, nodeId: parentDs.nodeId, inferred: true };
    }
    if (f.projectId) {
      return { para: 'projects', nodeId: `proj:${f.projectId}`, inferred: true };
    }
    return { para: 'resources', nodeId: 'res:library', inferred: true };
  }

  async function queryParaCollection<T>(client: Awaited<ReturnType<typeof writeContext>>['client'], collection: string,
    options: Parameters<typeof queryDocuments>[2]) {
    try {
      return await queryDocumentsWithRetry<T>(client, collection, options);
    } catch (error) {
      if (!isTransientQueryError(error)) throw error;
      throw apiError(503, 'dependency_unavailable', 'The P.A.R.A catalog is temporarily unavailable', {
        dependency: 'synapseone-base',
      });
    }
  }

  async function buildParaTreePayload(
    client: any,
    principal: any,
    params: ParaQuery,
  ) {
    const tenant = principal.tenantKey;
    const identity = personalParaIdentity(principal);
    const hasCommonAccess = Boolean(principal.workspaceApp) || canUseOrganizationCommonCapabilities(principal);
    const scoped = async <T>(collection: string) => (
      await readAll<T>(client, collection, { where: { tenant } }, queryParaCollection)
    ).items.map(({ data }) => data);
    const common = <T>(collection: string) => hasCommonAccess ? scoped<T>(collection) : Promise.resolve([] as T[]);
    const [
      customNodes, projects, orgUnits, files, datasetsRes, workspaces,
      forms, reports, dashboards, snapshots, rag, warehouseReports, warehouseDashboards, personalFiles, shares, pins,
    ] = await Promise.all([
      common<ParaNodeRecord>(COLLECTIONS.paraNodes),
      common<any>(COLLECTIONS.projects),
      common<any>(COLLECTIONS.orgUnits),
      common<any>(COLLECTIONS.files),
      hasCommonAccess ? readAll<any>(client, COLLECTIONS.datasets, {
        where: { or: [{ tenant: principal.sourceTenantKey || tenant }, { tenant: { exists: false } }] },
      }, queryParaCollection) : { items: [] },
      common<any>(COLLECTIONS.workspaces),
      common<any>(COLLECTIONS.forms),
      common<ReportRecord>(COLLECTIONS.reports),
      common<DashboardRecord>(COLLECTIONS.dashboards),
      common<any>(COLLECTIONS.datasetSnapshots),
      common<RagDocumentRecord>(COLLECTIONS.ragDocuments),
      common<any>(COLLECTIONS.warehouseReports),
      common<any>(COLLECTIONS.warehouseDashboards),
      params.includeReferences && identity ? listOwnPersonalParaFiles(client, principal) : [],
      params.includeReferences ? scoped<ParaShare>(COLLECTIONS.paraShares) : [],
      params.includeReferences && identity ? readAll<ParaPin>(client, COLLECTIONS.paraPins, {
        where: { and: [{ owner: identity.owner }, { or: [{ tenant }, { tenant: identity.tenant }] }] },
      }, queryParaCollection).then(result => result.items.map(({ data }) => data)) : [],
    ]);
    const visibleWsById = new Map(workspaces
      .filter(ws => canAccessWorkspace(ws, principal.subject, isAdmin(principal)))
      .map(ws => [ws.id, ws]));
    const wikiPages: PageRecord[] = [];
    const workspaceIds = [...visibleWsById.keys()];
    for (let offset = 0; offset < workspaceIds.length; offset += 100) {
      const result = await readAll<PageRecord>(client, COLLECTIONS.pages, {
        where: [{ field: 'workspaceId', op: 'in', value: workspaceIds.slice(offset, offset + 100) }],
      }, queryParaCollection);
      wikiPages.push(...result.items.map(({ data }) => data).filter(page => !page.tenant || page.tenant === tenant));
    }

    const OPEN_FORMAT_RE = /\.(md|pdf|csv|json|xml|parquet|txt|yaml|yml|svg|png|jpe?g|webp|mp4|webm|docx|xlsx)$/i;
    const STRUCTURED_FILE_RE = /\.(csv|json|xml|parquet|xlsx)$/i;

    const visibleDatasetIds = new Set<string>();
    const datasetIndex = new Map<string, { para: ParaBucket; nodeId: string }>();
    const allItems: Array<{
      kind: ParaKind;
      id: string;
      title: string;
      para: ParaBucket;
      paraNodeId: string;
      inferred?: boolean;
      openFormat?: boolean;
      dataClass?: 'structured' | 'unstructured';
      owner?: string;
      immutable: boolean;
      subtitle?: string;
      status?: string;
      folderPath?: string;
      workspaceId?: string;
      datasetId?: string;
      contentType?: string;
      size?: number;
      warehouseType?: 'report' | 'dashboard';
      sourceType?: string;
      sourceId?: string;
      href?: string;
      canUnlink?: boolean;
      downloadable?: boolean;
      storageKind?: StorageKind;
      canShare?: boolean;
      canPin?: boolean;
      pinned?: boolean;
      canRevokeShare?: boolean;
      canMove: boolean;
      updatedAt?: string;
    }> = [];

    const canWrite = hasCommonAccess && hasWriteScope(principal);
    for (const proj of projects) {
      const archived = proj.status === 'archived' || proj.status === 'completed';
      const para: ParaBucket = archived ? 'archive' : 'projects';
      const paraNodeId = archived ? 'arch:projects' : `proj:${proj.id}`;
      allItems.push({
        kind: 'project',
        id: proj.id,
        title: proj.name || proj.id,
        para,
        paraNodeId,
        dataClass: 'unstructured',
        owner: proj.createdBy,
        immutable: archived,
        canMove: false,
        subtitle: `${proj.program || 'Portfolio'} · Stage ${proj.stage || 1}`,
        status: proj.status || 'active',
        updatedAt: proj.updatedAt || proj.createdAt,
      });
    }

    for (const doc of datasetsRes.items) {
      const d = doc.data;
      const requiredApp = requiredDatasetApp(d.id, principal);
      if (requiredApp && !principal.workspaceProducts?.includes(requiredApp)) continue;
      if (!canReadRecords(d, { authenticated: true, principal })) continue;
      if (!isAdmin(principal) && d.tenant && d.tenant !== (principal.sourceTenantKey || principal.tenantKey)) continue;
      visibleDatasetIds.add(d.id);
      const cls = inferDatasetClassification(d);
      datasetIndex.set(d.id, { para: cls.para, nodeId: cls.nodeId });
      allItems.push({
        kind: 'dataset',
        id: d.id,
        title: d.name || d.id,
        para: cls.para,
        paraNodeId: cls.nodeId,
        inferred: cls.inferred,
        dataClass: 'structured',
        owner: d.paraOwner || d.owner,
        immutable: false,
        canMove: canWriteDataset(d, { authenticated: true, principal }),
        subtitle: `${d.entityType || 'Entity'} · ${d.status || 'draft'}`,
        status: d.status,
        updatedAt: d.updatedAt || d.createdAt,
      });
    }

    if (principal.workspaceApp === 'sos') {
      for (const source of SOS_CRAWLER_REFERENCES) {
        allItems.push({
          ...source, kind: 'feed', para: 'areas', paraNodeId: SOS_PARA_FEEDS, dataClass: 'structured',
          canMove: false, immutable: false, downloadable: false,
        });
      }
    }

    if (principal.workspaceApp === 'sos' && (!params.kind || params.kind === 'aar') && !params.treeOnly) {
      const dataset = datasetsRes.items.find(({ data }) => data.id === 'sos-after-action-reports')?.data;
      const caller = { authenticated: true, principal } as const;
      if (dataset && visibleDatasetIds.has(dataset.id)) {
        const result = await readAll<CapabilityRecord>(client, COLLECTIONS.records, {
          where: readableRecordsWhere(dataset, caller, {
            'data.para_reference': 'sos-damage-report', 'data.status': 'archived', deletedAt: { exists: false },
            ...(params.assetId && { id: params.assetId }),
          }),
        }, queryParaCollection);
        const cases = await readAll<{ report?: { reportId?: string } }>(client, COLLECTIONS.sosResponseCases, {
          where: { tenant, 'report.phase': 'complete', ...(params.assetId && { 'report.reportId': params.assetId }) },
        }, queryParaCollection);
        const archived = new Set(cases.items.map(({ data }) => data.report?.reportId));
        for (const { data } of result.items) {
          if (!archived.has(data.id)) continue;
          allItems.push({ kind: 'aar', id: data.id, datasetId: dataset.id, title: String(data.data.title || data.id),
            para: 'archive', paraNodeId: SOS_PARA_REPORTS, dataClass: 'structured', canMove: false,
            immutable: false, downloadable: false, updatedAt: data.updatedAt,
            subtitle: data.data.demo === true ? 'Báo cáo thiệt hại mẫu' : 'Báo cáo thiệt hại đã duyệt' });
        }
      }
    }

    const filesWithLegacyPaths = new Set<string>();
    for (const f of files) {
      if (f.deletedAt) continue;
      if (f.folderPath && !f.paraNodeId) filesWithLegacyPaths.add(f.id);
      const cls = inferFileClassification(f, datasetIndex);
      const fname = String(f.filename || f.id);
      allItems.push({
        kind: 'file',
        id: f.id,
        title: fname,
        para: cls.para,
        paraNodeId: cls.nodeId,
        inferred: cls.inferred,
        openFormat: OPEN_FORMAT_RE.test(fname),
        dataClass: STRUCTURED_FILE_RE.test(fname) ? 'structured' : 'unstructured',
        owner: f.owner,
        immutable: Boolean(f.immutable),
        canMove: canWrite && !f.immutable,
        downloadable: Boolean(f.storageKey),
        contentType: f.contentType,
        size: f.size,
        datasetId: f.datasetId && visibleDatasetIds.has(f.datasetId) ? f.datasetId : undefined,
        subtitle: f.contentType,
        folderPath: f.folderPath,
        updatedAt: f.updatedAt || f.createdAt,
      });
    }

    const wikiItems = new Map<string, typeof allItems[number]>();
    for (const p of wikiPages) {
      const ws = visibleWsById.get(p.workspaceId);
      if (!ws) continue;
      const explicitPara = normalizeParaBucket(p.folder);
      const para = explicitPara || normalizeParaBucket(ws.para, 'resources')!;
      const explicitNode = String(p.paraNodeId || '').trim();
      const paraNodeId = explicitNode || (para === 'resources' ? 'res:knowledge' : defaultNodeForPara(para));
      const item: typeof allItems[number] = {
        kind: 'wiki',
        id: p.id,
        title: p.title || p.id,
        para,
        paraNodeId,
        inferred: !explicitPara || !explicitNode,
        owner: ws.owner,
        immutable: false,
        subtitle: ws.name,
        workspaceId: p.workspaceId,
        canMove: canWrite && canEditWorkspace(ws, principal.subject, isAdmin(principal)),
        folderPath: p.folder || ws.para || 'resources',
        updatedAt: p.updatedAt || p.createdAt,
      };
      allItems.push(item);
      wikiItems.set(item.id, item);
    }

    for (const doc of await visibleRagSources(client, principal, rag)) {
      const explicitPara = normalizeParaBucket(doc.para);
      const para = explicitPara || 'resources';
      const explicitNode = String(doc.paraNodeId || '').trim();
      const paraNodeId = explicitNode || (para === 'resources' ? 'res:knowledge' : defaultNodeForPara(para));
      allItems.push({
        kind: 'rag',
        id: doc.id,
        title: doc.title || doc.id,
        para,
        paraNodeId,
        inferred: !explicitPara || !explicitNode,
        owner: doc.createdBy,
        immutable: false,
        canMove: canWrite,
        subtitle: doc.sourceType || 'knowledge',
        sourceType: doc.sourceType,
        sourceId: doc.sourceId,
        updatedAt: doc.updatedAt || doc.createdAt,
      });
    }

    for (const form of forms) {
      const explicitPara = normalizeParaBucket((form as any).para);
      const para: ParaBucket = explicitPara || 'resources';
      const paraNodeId = String((form as any).paraNodeId || '') || (para === 'resources' ? 'res:forms' : defaultNodeForPara(para));
      allItems.push({
        kind: 'form',
        id: form.id,
        title: form.name || form.id,
        para,
        paraNodeId,
        inferred: !explicitPara,
        owner: form.createdBy,
        immutable: false,
        canMove: canWrite,
        subtitle: form.public ? 'Biểu mẫu công khai' : 'Biểu mẫu nội bộ',
        status: form.published ? 'published' : 'draft',
        updatedAt: form.updatedAt || form.createdAt,
      });
    }

    for (const rep of reports) {
      const explicitPara = normalizeParaBucket((rep as any).para);
      const dsParent = rep.datasetId ? datasetIndex.get(rep.datasetId) : undefined;
      const para: ParaBucket = explicitPara || dsParent?.para || 'areas';
      const paraNodeId =
        String((rep as any).paraNodeId || '') ||
        dsParent?.nodeId ||
        defaultNodeForPara(para, String(rep.datasetId || ''));
      allItems.push({
        kind: 'report',
        id: rep.id,
        title: rep.name || rep.id,
        para,
        paraNodeId,
        inferred: !explicitPara,
        owner: rep.createdBy,
        immutable: false,
        canMove: canWrite,
        datasetId: rep.datasetId && visibleDatasetIds.has(rep.datasetId) ? rep.datasetId : undefined,
        subtitle: `${rep.kind}${rep.datasetId ? ` · ${rep.datasetId}` : ''}`,
        updatedAt: rep.updatedAt || rep.createdAt,
      });
    }

    for (const dash of dashboards) {
      const explicitPara = normalizeParaBucket((dash as any).para);
      const para: ParaBucket = explicitPara || 'areas';
      const paraNodeId = String((dash as any).paraNodeId || '') || defaultNodeForPara(para);
      allItems.push({
        kind: 'dashboard',
        id: dash.id,
        title: dash.name || dash.id,
        para,
        paraNodeId,
        inferred: !explicitPara,
        owner: dash.createdBy,
        immutable: false,
        canMove: canWrite,
        subtitle: `${(dash.widgets || []).length} widget(s)`,
        updatedAt: dash.updatedAt || dash.createdAt,
      });
    }

    for (const whRep of warehouseReports) {
      const explicitPara = normalizeParaBucket(whRep.para);
      const para = explicitPara || 'areas';
      const explicitNode = String(whRep.paraNodeId || '').trim();
      const paraNodeId = explicitNode || defaultNodeForPara(para, String(whRep.datasetId || ''));
      allItems.push({
        kind: 'warehouse',
        id: whRep.id,
        title: whRep.name || whRep.id,
        para,
        paraNodeId,
        inferred: !explicitPara || !explicitNode,
        owner: whRep.createdBy,
        immutable: false,
        canMove: canWrite,
        warehouseType: 'report',
        subtitle: `SQL Report · ${whRep.visibility || 'private'}`,
        updatedAt: whRep.updatedAt || whRep.createdAt,
      });
    }

    for (const whDash of warehouseDashboards) {
      const explicitPara = normalizeParaBucket(whDash.para);
      const para = explicitPara || 'areas';
      const explicitNode = String(whDash.paraNodeId || '').trim();
      const paraNodeId = explicitNode || defaultNodeForPara(para);
      allItems.push({
        kind: 'warehouse',
        id: whDash.id,
        title: whDash.name || whDash.id,
        para,
        paraNodeId,
        inferred: !explicitPara || !explicitNode,
        owner: whDash.createdBy,
        immutable: false,
        canMove: canWrite,
        warehouseType: 'dashboard',
        subtitle: `Warehouse Dashboard · ${(whDash.widgets || []).length} widget(s)`,
        updatedAt: whDash.updatedAt || whDash.createdAt,
      });
    }

    for (const snap of snapshots) {
      if (snap.datasetId && !visibleDatasetIds.has(snap.datasetId)) continue;
      allItems.push({
        kind: 'snapshot',
        id: snap.id,
        title: `${snap.datasetName || snap.datasetId} · Legal Snapshot`,
        para: 'archive',
        paraNodeId: 'arch:snapshots',
        owner: snap.createdBy,
        immutable: true,
        canMove: false,
        datasetId: snap.datasetId,
        downloadable: Boolean(snap.archive || (Array.isArray(snap.records) && !snap.truncated && snap.rowCount === snap.records.length)),
        subtitle: `${snap.rowCount ?? 0} bản ghi · SHA-256 ${String(snap.snapshotHash || '').slice(0, 12)}`,
        updatedAt: snap.createdAt,
      });
    }

    const callerRoles = new Set((principal.roles || []).map((role: string) => role.toLowerCase()));
    const customById = new Map(customNodes.map(node => [node.id, node]));
    const canBrowseFolder = (node: ParaNodeRecord) =>
      !node.aclRoles?.length || isTenantAdmin(principal) || node.aclRoles.some(role => callerRoles.has(role.toLowerCase()));
    const treeNodes: Array<{
      id: string;
      parentId?: string;
      para: ParaBucket;
      name: string;
      description?: string;
      source: 'system' | 'project' | 'org_unit' | 'app' | 'custom' | 'personal';
      count: number;
      directCount: number;
      projectId?: string;
      aclRoles?: string[];
      canManage: boolean;
      canRename: boolean;
      canDelete: boolean;
      canDeposit: boolean;
      canReceiveShare: boolean;
    }> = [];
    const addNode = (node: Omit<typeof treeNodes[number], 'count' | 'directCount' | 'canManage' | 'canRename' | 'canDelete' | 'canDeposit' | 'canReceiveShare'>) => {
      if (!hasCommonAccess && node.source !== 'personal' && node.id !== 'root:resources' && node.id !== memberSharesFolder) return;
      const custom = customById.get(node.id);
      const canManage = canWrite && !!custom && (isTenantAdmin(principal) || custom.createdBy === principal.subject);
      const canDeposit = canWrite && node.id !== PARA_WORKFLOW_LIBRARY && node.source !== 'personal' && !/^(wiki|path):/.test(node.id);
      treeNodes.push({ ...node, parentId: node.parentId ?? (node.id.startsWith('root:') || node.source === 'personal' ? undefined : `root:${node.para}`),
        count: 0, directCount: 0, canManage, canRename: canManage, canDelete: canManage, canDeposit,
        canReceiveShare: Boolean(identity) && (canDeposit || node.id === memberSharesFolder) });
    };
    for (const para of Object.keys(paraRoots) as ParaBucket[]) {
      addNode({ id: `root:${para}`, para, name: paraRoots[para], source: 'system' });
    }

    if (identity && params.includeReferences) {
      addNode({ id: personalFolder, para: 'resources', name: 'Tệp của tôi', source: 'personal' });
      addNode({ id: pinnedFolder, para: 'resources', name: 'Đã ghim', source: 'personal' });
    }

    // [P] Projects branches (active projects auto-mounted + general bucket)
    addNode({ id: 'proj:general', para: 'projects', name: 'Dự án & Hồ sơ chung', source: 'system' });
    for (const proj of projects) {
      if (proj.status === 'archived' || proj.status === 'completed') continue;
      addNode({
        id: `proj:${proj.id}`,
        para: 'projects',
        name: proj.name || proj.id,
        description: proj.program,
        source: 'project',
        projectId: proj.id,
      });
    }

    // [A] Areas branches (Core + optional City/SOS app spaces + Org Units)
    addNode({ id: PARA_WORKFLOW_LIBRARY, para: 'areas', name: 'Thư viện workflow', source: 'system' });
    addNode({ id: 'area:app:core', para: 'areas', name: 'Dữ liệu vận hành Lõi (DX Core)', source: 'app' });
    if (allItems.some(item => item.paraNodeId === 'area:app:city') || customNodes.some(node => node.parentId === 'area:app:city')) {
      addNode({ id: 'area:app:city', para: 'areas', name: 'SynapseCity', source: 'app' });
    }
    if (principal.workspaceApp === 'sos' || allItems.some(item => [SOS_PARA_FEEDS, 'area:app:sos'].includes(item.paraNodeId)) || customNodes.some(node => node.parentId === 'area:app:sos')) {
      addNode({ id: 'area:app:sos', para: 'areas', name: 'SynapseCity SOS', source: 'app' });
      addNode({ id: SOS_PARA_FEEDS, parentId: 'area:app:sos', para: 'areas', name: 'Nguồn cảnh báo và nhật ký nhập', source: 'system' });
    }
    for (const unit of orgUnits) {
      addNode({
        id: `area:unit:${unit.id}`,
        para: 'areas',
        name: unit.name || unit.id,
        source: 'org_unit',
      });
    }

    // [R] Resources branches — Chapter 7.3.3 4-zone standard hierarchy (10 Governance, 20 Experience, 30 Education, 40 Assets)
    addNode({ id: memberSharesFolder, para: 'resources', name: 'Tệp thành viên chia sẻ', source: 'system' });
    addNode({ id: 'res:10-governance', para: 'resources', name: '10. GOVERNANCE · Quản trị & Tiêu chuẩn', source: 'system' });
    addNode({ id: 'res:knowledge', parentId: 'res:10-governance', para: 'resources', name: '12. SOP & Kho Tri thức RAG [I]', source: 'system' });
    addNode({ id: 'res:forms', parentId: 'res:10-governance', para: 'resources', name: '14. Templates & Biểu mẫu Poka-Yoke [P]', source: 'system' });
    addNode({ id: 'res:20-experience', para: 'resources', name: '20. EXPERIENCE · Kinh nghiệm & Thực chiến', source: 'system' });
    addNode({ id: 'res:lessons', parentId: 'res:20-experience', para: 'resources', name: '21. Lessons Learned & Case Studies', source: 'system' });
    addNode({ id: 'res:30-education', para: 'resources', name: '30. EDUCATION · Đào tạo & Tham khảo', source: 'system' });
    addNode({ id: 'res:library', parentId: 'res:30-education', para: 'resources', name: '34. Thư viện & Tài liệu Đào tạo', source: 'system' });
    addNode({ id: 'res:40-assets', para: 'resources', name: '40. ASSETS · Tài sản số & Data Lake', source: 'system' });
    addNode({ id: 'res:open-data', parentId: 'res:40-assets', para: 'resources', name: '41. Structured Data (CSV/JSON/Open)', source: 'system' });
    addNode({ id: 'res:unstructured', parentId: 'res:40-assets', para: 'resources', name: '42. Unstructured Data (Media/Scan)', source: 'system' });
    addNode({ id: 'res:versioned', parentId: 'res:40-assets', para: 'resources', name: '44. Versioned Assets (Code/Prompts)', source: 'system' });

    // [A] Archive branches
    addNode({ id: 'arch:snapshots', para: 'archive', name: 'Snapshots Pháp lý Bất biến [WORM]', source: 'system' });
    addNode({ id: 'arch:worm', para: 'archive', name: 'Hồ sơ Niêm phong WORM', source: 'system' });
    addNode({ id: 'arch:revoked', para: 'archive', name: 'Datasets Đã thu hồi', source: 'system' });
    if (principal.workspaceApp === 'sos') addNode({ id: SOS_PARA_REPORTS, para: 'archive', name: 'Báo cáo thiệt hại SOS', source: 'system' });
    addNode({ id: 'arch:projects', para: 'archive', name: 'Dự án Đã kết thúc & Lưu trữ', source: 'system' });

    // Mount each readable Wiki under its own folder when a page has no explicit
    // P.A.R.A placement. The native Workspace remains the source of membership.
    const mountedWikis = new Set<string>();
    for (const page of wikiPages) {
      const workspace = visibleWsById.get(page.workspaceId);
      const item = wikiItems.get(page.id);
      if (!workspace || !item || page.paraNodeId) continue;
      const id = `wiki:${item.para}:${workspace.id}`;
      if (!mountedWikis.has(id)) {
        addNode({ id, parentId: item.paraNodeId, para: item.para,
          name: workspace.name || workspace.id, source: 'system' });
        mountedWikis.add(id);
      }
      item.paraNodeId = id;
    }
    const systemById = new Map(treeNodes.map(node => [node.id, node]));
    const addedPaths = new Set<string>();
    for (const item of allItems) {
      if (item.kind !== 'file' || !item.folderPath || !filesWithLegacyPaths.has(item.id)) continue;
      let parentId = systemById.has(item.paraNodeId) ? item.paraNodeId : `root:${item.para}`;
      for (const name of item.folderPath.split('/').map(part => part.trim()).filter(Boolean).slice(0, 12)) {
        const id = 'path:' + createHash('sha256').update(JSON.stringify([tenant, parentId, name])).digest('hex').slice(0, 32);
        if (!addedPaths.has(id)) {
          addNode({ id, parentId, para: item.para, name, source: 'system' });
          addedPaths.add(id);
        }
        parentId = id;
      }
      item.paraNodeId = parentId;
    }
    for (const node of treeNodes) systemById.set(node.id, node);

    const resolvedParents = new Map<string, string | null>();
    function visibleParent(node: ParaNodeRecord, stack: Set<string>): string | null {
      if (resolvedParents.has(node.id)) return resolvedParents.get(node.id)!;
      if (stack.has(node.id) || stack.size >= 100 || !canBrowseFolder(node)) return null;
      const parent = node.parentId ? customById.get(node.parentId) : undefined;
      const builtin = node.parentId ? systemById.get(node.parentId) : undefined;
      const parentVisible = !parent || visibleParent(parent, new Set([...stack, node.id]));
      const parentId = !parentVisible ? null : parent?.para === node.para ? parent.id
        : builtin?.para === node.para ? builtin.id : `root:${node.para}`;
      resolvedParents.set(node.id, parentId);
      return parentId;
    }
    for (const custom of customNodes) {
      const parentId = visibleParent(custom, new Set());
      if (parentId) addNode({ id: custom.id, parentId, para: custom.para, name: custom.name,
        description: custom.description, source: 'custom', aclRoles: custom.aclRoles });
    }
    const nodesById = new Map(treeNodes.map(node => [node.id, node]));
    const visibleItems = allItems.filter(item => !customById.has(item.paraNodeId) || nodesById.has(item.paraNodeId));
    for (const item of visibleItems) {
      const folder = nodesById.get(item.paraNodeId);
      if (folder && folder.source !== 'personal') item.para = folder.para;
      else {
        item.inferred = true;
        const fallback = defaultNodeForPara(item.para, item.id);
        item.paraNodeId = nodesById.has(fallback) ? fallback : `root:${item.para}`;
      }
    }

    function fileReference(file: PersonalParaFile, reference: Pick<typeof allItems[number], 'id' | 'para' | 'paraNodeId' | 'storageKind'>) {
      return {
        ...reference, kind: 'file' as const, title: file.filename, contentType: file.contentType, size: file.size,
        dataClass: STRUCTURED_FILE_RE.test(file.filename) ? 'structured' as const : 'unstructured' as const,
        openFormat: OPEN_FORMAT_RE.test(file.filename), immutable: false, canMove: false,
        downloadable: Boolean(file.storageKey), updatedAt: file.updatedAt,
      };
    }
    for (const file of personalFiles) {
      visibleItems.push({
        ...fileReference(file, { id: file.id, para: 'resources', paraNodeId: personalFolder, storageKind: 'personal' }),
        canShare: Boolean(file.storageKey) && treeNodes.some(node => node.canReceiveShare),
      });
    }
    const sourceById = new Map<string, PersonalParaFile | undefined>();
    for (const share of shares) {
      if (share.tenant !== tenant) continue;
      const destination = nodesById.get(share.nodeId);
      if (!destination || destination.source === 'personal') continue;
      const sourceKey = JSON.stringify([share.sourceTenant, share.owner, share.fileId]);
      if (!sourceById.has(sourceKey)) sourceById.set(sourceKey, await loadShareSource(client, share));
      const file = sourceById.get(sourceKey);
      if (!file) continue;
      visibleItems.push({
        ...fileReference(file, { id: share.id, para: destination.para, paraNodeId: destination.id, storageKind: 'shared' }),
        canRevokeShare: identity?.tenant === share.sourceTenant && identity.owner === share.owner,
      });
    }
    const product = principal.workspaceApp;
    const discussionMode = isThreadProduct(product) ? threadMode(config, product, principal.sourceTenantKey || principal.org || principal.tenantKey) : 'off';
    const discussionRights = isThreadProduct(product) && threadHuman(principal) && discussionMode !== 'off'
      ? await threadPermissions(client, principal, product) : undefined;
    const canLinkThread = discussionMode === 'enabled' && discussionRights?.canWrite === true;
    if (isThreadProduct(product) && discussionRights) {
      const references = await scoped<ParaThreadReference>(COLLECTIONS.paraThreadReferences);
      const threadIndex = new Map<string, ThreadRecord>();
      const ids = [...new Set(references.filter(ref => ref.product === product && nodesById.has(ref.nodeId))
        .map(ref => ref.threadId))];
      for (let offset = 0; offset < ids.length; offset += 100) {
        const rows = await queryParaCollection<ThreadRecord>(client, COLLECTIONS.threads, {
          where: { and: [{ field: 'tenant', op: 'eq', value: tenant }, { field: 'status', op: 'eq', value: 'visible' },
            { field: 'id', op: 'in', value: ids.slice(offset, offset + 100) }] }, limit: 100,
        });
        for (const { data } of rows.items) threadIndex.set(data.id, data);
      }
      for (const ref of references) {
        const thread = threadIndex.get(ref.threadId);
        const folder = nodesById.get(ref.nodeId);
        if (!thread || !folder || ref.product !== product || folder.source === 'personal') continue;
        const canManage = canLinkThread && folder.canDeposit === true && (ref.addedBy === principal.subject || ref.addedBy === principal.userId || isTenantAdmin(principal));
        visibleItems.push({
          id: ref.id, kind: 'thread', title: thread.title, para: folder.para, paraNodeId: folder.id,
          sourceType: 'thread', sourceId: thread.id, href: threadHref(product, thread.id),
          subtitle: thread.authorName, status: thread.resolved ? 'resolved' : 'open',
          updatedAt: ref.createdAt, canMove: canManage, canUnlink: canManage, immutable: false, downloadable: false,
        });
      }
    }
    const pinsById = new Map(pins.map(pin => [pin.id, pin]));
    const pinned = nodesById.get(pinnedFolder);
    for (const item of visibleItems) {
      if (item.kind === 'file' && identity && params.includeReferences) {
        const pinTenant = item.storageKind === 'personal' ? identity.tenant : tenant;
        const pin = pinsById.get(pinId(pinTenant, identity.owner, item.id));
        item.canPin = true;
        item.pinned = Boolean(pin && pin.tenant === pinTenant && pin.owner === identity.owner && pin.fileId === item.id
          && pin.storageKind === item.storageKind);
        if (item.pinned && pinned) {
          pinned.directCount++;
          pinned.count++;
        }
      }
      const home = nodesById.get(item.paraNodeId)!;
      home.directCount++;
      for (let ancestor: typeof home | undefined = home; ancestor; ancestor = nodesById.get(ancestor.parentId || '')) ancestor.count++;
    }
    for (const node of treeNodes) {
      node.canDelete &&= node.directCount === 0 && !customNodes.some(child => child.parentId === node.id);
    }
    const activeNode = params.nodeFilter && nodesById.get(params.nodeFilter);
    if (params.nodeFilter && !activeNode) throw apiError(404, 'not_found', 'folder not found');
    const childrenByParent = new Map<string, string[]>();
    for (const node of treeNodes) if (node.parentId) {
      const siblings = childrenByParent.get(node.parentId) || [];
      siblings.push(node.id);
      childrenByParent.set(node.parentId, siblings);
    }
    const activeNodeSet = activeNode ? new Set([activeNode.id]) : undefined;
    if (activeNodeSet && !params.direct) {
      for (const nodeId of activeNodeSet) for (const childId of childrenByParent.get(nodeId) || []) activeNodeSet.add(childId);
    }

    const organizationalItems = visibleItems.filter(item => item.storageKind !== 'personal');
    const counts = {
      all: organizationalItems.length,
      projects: organizationalItems.filter((i) => i.para === 'projects').length,
      areas: organizationalItems.filter((i) => i.para === 'areas').length,
      resources: organizationalItems.filter((i) => i.para === 'resources').length,
      archive: organizationalItems.filter((i) => i.para === 'archive').length,
    };

    const structuredCount = organizationalItems.filter(
      (i) =>
        i.dataClass === 'structured' ||
        ['dataset', 'report', 'dashboard', 'warehouse', 'snapshot'].includes(i.kind),
    ).length;
    const unstructuredCount = organizationalItems.length - structuredCount;
    const resourceFiles = organizationalItems.filter((i) => i.para === 'resources' && i.kind === 'file');
    const openFormatResourcesCount = resourceFiles.filter((i) => i.openFormat).length;
    const nonOpenFormatResourcesCount = resourceFiles.length - openFormatResourcesCount;
    const openFormatResourcesPct =
      resourceFiles.length > 0 ? Math.round((openFormatResourcesCount / resourceFiles.length) * 100) : 100;
    const wormLockedCount = organizationalItems.filter((i) => i.immutable).length;

    const unclassifiedLegacyCount = visibleItems.filter((i) => i.inferred).length;
    const searchNeedle = (params.q || '').trim().toLowerCase();
    const filtered = visibleItems
      .filter(item => (!params.kind || item.kind === params.kind) && (!params.assetId || item.id === params.assetId))
      .filter(item => !params.threadSource || (item.kind === 'thread' && item.sourceId === params.threadSource))
      .filter((item) => (!params.paraFilter || item.para === params.paraFilter))
      .filter(item => params.nodeFilter === pinnedFolder ? item.pinned : (!activeNodeSet || activeNodeSet.has(item.paraNodeId)))
      .filter((item) => {
        if (params.smart === 'worm') return item.immutable;
        if (params.smart === 'unclassified') return Boolean(item.inferred);
        return true;
      })
      .filter((item) => (!searchNeedle || `${item.title} ${item.subtitle || ''} ${item.kind} ${item.id} ${item.paraNodeId}`.toLowerCase().includes(searchNeedle)))
      .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')) || a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id));

    const byKind = {
      project: filtered.filter((i) => i.kind === 'project').length,
      file: filtered.filter((i) => i.kind === 'file').length,
      dataset: filtered.filter((i) => i.kind === 'dataset').length,
      wiki: filtered.filter((i) => i.kind === 'wiki').length,
      form: filtered.filter((i) => i.kind === 'form').length,
      report: filtered.filter((i) => i.kind === 'report').length,
      dashboard: filtered.filter((i) => i.kind === 'dashboard').length,
      warehouse: filtered.filter((i) => i.kind === 'warehouse').length,
      rag: filtered.filter((i) => i.kind === 'rag').length,
      snapshot: filtered.filter((i) => i.kind === 'snapshot').length,
      thread: filtered.filter((i) => i.kind === 'thread').length,
      feed: filtered.filter((i) => i.kind === 'feed').length,
      aar: filtered.filter((i) => i.kind === 'aar').length,
    };

    return {
      para: params.paraFilter || 'all',
      nodeId: params.nodeFilter || 'all',
      counts,
      byKind,
      unclassifiedLegacyCount,
      sovereignty: {
        structuredCount,
        unstructuredCount,
        resourcesFilesTotal: resourceFiles.length,
        openFormatResourcesCount,
        nonOpenFormatResourcesCount,
        openFormatResourcesPct,
        wormLockedCount,
      },
      nodes: treeNodes,
      permissions: { manageFolders: canWrite, upload: canWrite, personalUpload: Boolean(params.includeReferences && identity), restrictedCatalog: !hasCommonAccess, linkThread: canLinkThread },
      total: filtered.length,
      items: params.treeOnly ? [] : filtered.slice(params.offset ?? 0, params.limit === undefined ? undefined : (params.offset ?? 0) + params.limit),
    };
  }

  const handleParaHub = handler(async (req, res) => {
    const { principal, client } = await authenticatedReadContext(req, config);
    const paraFilter = req.query.para !== undefined ? normalizeParaBucket(req.query.para) : undefined;
    if (req.query.para !== undefined && !paraFilter) {
      throw apiError(400, 'invalid_request', 'para must be projects, areas, resources or archive');
    }
    const nodeFilter = typeof req.query.nodeId === 'string' && req.query.nodeId.trim() ? req.query.nodeId.trim() : undefined;
    const smart = typeof req.query.smart === 'string' ? req.query.smart : undefined;
    const q = typeof req.query.q === 'string' ? req.query.q : undefined;
    const rawKind = req.query.assetKind ?? req.query.kind;
    const kind = typeof rawKind === 'string' && (paraKinds as readonly string[]).includes(rawKind) ? rawKind as ParaKind : undefined;
    const threadSource = req.query.threadSource === undefined ? undefined
      : requiredString(req.query.threadSource, 'threadSource', 1, 96);
    const assetId = typeof req.query.assetId === 'string' ? req.query.assetId : undefined;
    if ((rawKind !== undefined && !kind) || (req.query.assetId !== undefined && (!assetId || !kind))) {
      throw apiError(400, 'invalid_request', 'an asset lookup requires a valid kind and id');
    }
    const limit = req.query.limit === undefined ? undefined : Math.max(0, Math.min(100, Number(req.query.limit) || 0));
    const offset = Math.max(0, Math.trunc(Number(req.query.offset) || 0));
    const data = await buildParaTreePayload(client, principal, {
      paraFilter, nodeFilter, smart, q, kind, assetId, threadSource, limit, offset,
      direct: req.query.scope === 'direct', treeOnly: req.query.treeOnly === 'true', includeReferences: true,
    });
    res.setHeader('cache-control', 'private, no-store');
    res.json(data);
  });

  app.get('/v1/capabilities/para/hub', handleParaHub);
  app.get('/v1/capabilities/para/tree', handleParaHub);

  const askPara: AskPara = async (client, principal, input) => {
    const question = requiredString(input.question, 'question', 2, 2000);
    const nodeFilter = optionalString(input.folderId, 'folderId', 200);
    const assetId = optionalString(input.assetId, 'assetId', 256);
    const rawKind = input.kind;
    const kind = rawKind === 'wiki' || rawKind === 'rag' || rawKind === 'file' ? rawKind : undefined;
    if ((!nodeFilter && !assetId) || (assetId && !kind) || (rawKind !== undefined && (!kind || !assetId))) {
      throw apiError(400, 'invalid_request', 'Choose a P.A.R.A folder or a specific text document');
    }

    const payload = await buildParaTreePayload(client, principal, { nodeFilter, assetId, kind, includeReferences: true });
    const supported = payload.items.filter(item => item.storageKind !== 'personal' && (
      item.kind === 'wiki' || item.kind === 'rag' ||
      (item.kind === 'file' && item.downloadable && Number(item.size) <= 65_536 &&
        (/^text\/(plain|markdown)(?:;|$)/i.test(item.contentType || '') || /\.(txt|md)$/i.test(item.title)))
    ));
    if (assetId && !payload.items.length) throw apiError(404, 'not_found', 'P.A.R.A document not found');
    if (assetId && !supported.length) throw apiError(400, 'invalid_request', 'Choose a Wiki, indexed text, Markdown or plain text file');
    const tokens = [...new Set(tokenize(question))];
    const files = new Set(supported.filter(item => item.kind === 'file').slice(0, 8).map(item => item.id));
    const candidates = supported.filter(item => item.kind !== 'file' || files.has(item.id)).slice(0, 80);
    // Read in small batches. A folder may contain many records and file retrieval
    // uses a separate Tier-1 object request per source.
    const passages: Array<{ source: Omit<ParaCitation, 'index'>; text: string; score: number }> = [];
    for (let offset = 0; offset < candidates.length; offset += 8) {
      const batch = await Promise.all(candidates.slice(offset, offset + 8).map(async item => {
        let content = '';
        try {
          if (item.kind === 'wiki') {
            const { page } = await loadPage(client, item.id, principal.tenantKey, principal.subject, isAdmin(principal));
            content = page.markdown || '';
          } else if (item.kind === 'rag') {
            const doc = await getDocumentOrNull<RagDocumentRecord>(client, COLLECTIONS.ragDocuments, item.id);
            if (doc?.data.tenant === principal.tenantKey && (await visibleRagSources(client, principal, [doc.data])).length) {
              content = doc.data.text;
            }
          } else if (item.kind === 'file') {
            let bytes: Uint8Array | undefined;
            if (item.storageKind === 'shared') {
              const reference = await getDocumentOrNull<ParaShare>(client, COLLECTIONS.paraShares, item.id);
              if (reference?.data.tenant === principal.tenantKey && reference.data.nodeId === item.paraNodeId) {
                const source = await loadShareSource(client, reference.data);
                if (source && source.size <= 65_536) bytes = await readPersonalParaFileBytes(client, config, source);
              }
            } else {
              const found = await loadFile(client, item.id, { principal });
              if (found.data.tenant === principal.tenantKey && found.data.size <= 65_536) {
                bytes = await readFileBytes(client, config, found);
              }
            }
            if (bytes && bytes.length <= 65_536) {
              try { content = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
              catch (error) { if (!(error instanceof TypeError)) throw error; }
            }
          } else {
            return [];
          }
        } catch (error) {
          if (error instanceof ApiError && error.status === 404) return [];
          throw error;
        }
        if (!content.trim()) return [];
        const source = { id: item.id, kind: item.kind, title: item.title, folderId: item.paraNodeId };
        const ranked = (content.slice(0, 64_000).match(/[\s\S]{1,760}(?=\s|$)|[\s\S]{1,760}/g) || [])
          .map(text => ({ source, text: text.trim(), score: lexicalScore(tokens, item.title + ' ' + text) }))
          .filter(passage => passage.text && (assetId || passage.score > 0))
          .sort((a, b) => b.score - a.score);
        return ranked.slice(0, 2);
      }));
      for (const rows of batch) passages.push(...rows);
    }
    const sources = passages.sort((a, b) => b.score - a.score).slice(0, 6);
    if (!sources.length) return { answer: 'Không tìm thấy nội dung liên quan trong phạm vi đã chọn.', citations: [], generator: 'none' };
    const generated = await generateAnswer(config, question, sources.map(({ source, text }) => ({ title: source.title, text })));
    const citedIndexes = generated ? new Set([...generated.answer.matchAll(/\[(\d+)\]/g)].map(match => Number(match[1]))) : null;
    const citations = sources.map(({ source }, index) => ({ ...source, index: index + 1 }))
      .filter(citation => !citedIndexes || citedIndexes.has(citation.index));
    return {
      answer: generated?.answer ?? sources.map(({ text }, index) => `[${index + 1}] ${text}`).join('\n\n'),
      citations,
      generator: generated ? 'llm' : 'extractive',
      ...(generated && { model: generated.model }),
    };
  };

  app.post('/v1/capabilities/para/assistant', handler(async (req, res) => {
    const { principal, client } = await authenticatedReadContext(req, config);
    const result = await askPara(client, principal, req.body ?? {});
    await recordAudit(client, config, {
      actor: principal.subject, tenant: principal.tenantKey, action: 'para.assistant.query',
      correlationId: correlationIdOf(req), details: { generator: result.generator, citations: result.citations.length },
    });
    res.setHeader('cache-control', 'private, no-store');
    res.json(result);
  }));

  const lookupAssistantPara: LookupAssistantPara = async (client, principal, filters) => {
    if ('wikiId' in filters) {
      try {
        const { page } = await loadPage(client, filters.wikiId, principal.tenantKey, principal.subject, isAdmin(principal));
        const catalog = await buildParaTreePayload(client, principal, { kind: 'wiki', assetId: page.id, limit: 1 });
        return catalog.items.map(item => ({
          citation: `para:wiki:${item.id}`, sourceId: item.id, title: item.title.slice(0, 200),
          paraKind: item.kind, folderId: item.paraNodeId, text: page.markdown.slice(0, 2400),
        }));
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return [];
        throw error;
      }
    }
    const catalog = await buildParaTreePayload(client, principal, { q: filters.q, limit: 5 });
    return catalog.items.map(item => ({
      citation: `para:${item.kind}:${item.id}`, sourceId: item.id, title: item.title.slice(0, 200),
      paraKind: item.kind, folderId: item.paraNodeId,
    }));
  };

  // Serialize folder changes and moves from this process. Tier-1 versions protect
  // each persisted update, and reads repair legacy links with a missing parent.
  const paraWrites = new Map<string, Promise<void>>();
  async function withParaWrite<T>(tenant: string, update: () => Promise<T>): Promise<T> {
    const previous = paraWrites.get(tenant) ?? Promise.resolve();
    const next = previous.then(update);
    const settled = next.then(() => undefined, () => undefined);
    paraWrites.set(tenant, settled);
    try { return await next; }
    finally {
      if (paraWrites.get(tenant) === settled) paraWrites.delete(tenant);
    }
  }

  function assertedPara(raw: unknown): ParaBucket | undefined {
    if (raw === undefined) return undefined;
    const para = normalizeParaBucket(raw);
    if (!para) throw apiError(400, 'invalid_request', 'invalid P.A.R.A category');
    return para;
  }

  async function findFolder(client: any, principal: any, nodeId: string) {
    const tree = await buildParaTreePayload(client, principal, { nodeFilter: nodeId, treeOnly: true });
    return { node: tree.nodes.find(node => node.id === nodeId)!, nodes: tree.nodes };
  }

  async function folderHasContent(client: any, tenant: string, nodeId: string) {
    const collections = [
      COLLECTIONS.files, COLLECTIONS.datasets, COLLECTIONS.pages, COLLECTIONS.forms,
      COLLECTIONS.reports, COLLECTIONS.dashboards, COLLECTIONS.ragDocuments,
      COLLECTIONS.warehouseReports, COLLECTIONS.warehouseDashboards, COLLECTIONS.paraThreadReferences,
    ];
    const queries = await Promise.all([
      queryDocuments<ParaNodeRecord>(client, COLLECTIONS.paraNodes, { where: { tenant, parentId: nodeId }, limit: 1 }),
      // Include legacy documents and source records hidden by permissions.
      // Folder IDs are globally unique, so any existing reference blocks deletion.
      ...collections.map(collection => queryDocuments(client, collection, {
        where: collection === COLLECTIONS.paraThreadReferences ? { tenant, nodeId } :
          { paraNodeId: nodeId, ...(collection === COLLECTIONS.files ? { deletedAt: { exists: false } } : {}) },
        limit: 1,
      })),
    ]);
    if (queries.some(result => result.items.length > 0)) return true;
    const shares = await readAll<ParaShare>(client, COLLECTIONS.paraShares, {
      where: { tenant, nodeId },
    }, queryParaCollection);
    for (const { data } of shares.items) {
      if (data.tenant === tenant && data.nodeId === nodeId && await loadShareSource(client, data)) return true;
    }
    return false;
  }

  async function threadParaContext(req: Request) {
    const { principal, client } = await writeContext(req, config);
    const product = principal.workspaceApp;
    if (!isThreadProduct(product) || threadMode(config, product, principal.sourceTenantKey || principal.org || principal.tenantKey) !== 'enabled') {
      throw apiError(403, 'app_context_required', 'open a City or SOS workspace with discussions enabled');
    }
    const rights = await threadPermissions(client, principal, product);
    if (!rights.canWrite || rights.tenant !== principal.tenantKey) throw apiError(403, 'forbidden', 'workspace is read-only');
    return { principal, client, product, rights };
  }

  const threadRefId = (tenant: string, nodeId: string, threadId: string) =>
    'thread-ref:' + eventIdFor([tenant, nodeId, threadId]);

  app.put('/v1/capabilities/para/nodes/:nodeId/references/thread/:threadId', handler(async (req, res) => {
    const { principal, client, rights, product } = await threadParaContext(req);
    const nodeId = requiredString(req.params.nodeId, 'nodeId', 1, 128);
    const threadId = requiredString(req.params.threadId, 'threadId', 1, 128);
    const tenant = rights.tenant;
    const result = await withParaWrite(tenant, async () => {
      const { node } = await findFolder(client, principal, nodeId);
      if (!node.canDeposit || node.source === 'personal') throw apiError(403, 'forbidden', 'folder cannot hold the reference');
      await readableThread(client, tenant, threadId);
      const id = threadRefId(tenant, nodeId, threadId);
      const record: ParaThreadReference = { id, tenant, product, nodeId, threadId, addedBy: rights.actor, createdAt: nowIso() };
      await ensureCollection(client, COLLECTIONS.paraThreadReferences);
      try { await client.base.createDocument(COLLECTIONS.paraThreadReferences, { id, data: { ...record } }); }
      catch (error) {
        if (!isConflict(error)) throw error;
        const existing = await getDocumentOrNull<ParaThreadReference>(client, COLLECTIONS.paraThreadReferences, id);
        if (!existing || existing.data.tenant !== tenant || existing.data.nodeId !== nodeId || existing.data.threadId !== threadId) throw error;
        return existing.data;
      }
      await recordAudit(client, config, { tenant, actor: rights.actor, action: 'para.thread.link',
        correlationId: correlationIdOf(req), details: { id, product, nodeId, threadId } });
      return record;
    });
    res.json(result);
  }));

  app.delete('/v1/capabilities/para/nodes/:nodeId/references/thread/:threadId', handler(async (req, res) => {
    const { principal, client, rights } = await threadParaContext(req);
    const nodeId = String(req.params.nodeId);
    const threadId = String(req.params.threadId);
    const id = threadRefId(rights.tenant, nodeId, threadId);
    await withParaWrite(rights.tenant, async () => {
      const { node } = await findFolder(client, principal, nodeId);
      if (!node.canDeposit) throw apiError(403, 'forbidden', 'folder is read-only');
      const reference = await getDocumentOrNull<ParaThreadReference>(client, COLLECTIONS.paraThreadReferences, id);
      if (!reference || reference.data.tenant !== rights.tenant) return;
      if (reference.data.addedBy !== rights.actor && !isTenantAdmin(principal)) {
        throw apiError(403, 'forbidden', 'only the person who added the reference or an organization admin can remove it');
      }
      try { await client.base.deleteDocument(COLLECTIONS.paraThreadReferences, id); }
      catch (error) { if (!isNotFound(error)) throw error; }
      await recordAudit(client, config, { tenant: rights.tenant, actor: rights.actor, action: 'para.thread.unlink',
        correlationId: correlationIdOf(req), details: { id, nodeId, threadId } });
    });
    res.json({ deleted: true });
  }));

  app.post('/v1/capabilities/para/shares', handler(async (req, res) => {
    const { principal, client } = await authenticatedReadContext(req, config);
    const identity = personalParaIdentity(principal);
    if (!identity) throw apiError(403, 'forbidden', 'a member session is required');
    const body = (req.body || {}) as Record<string, unknown>;
    const fileId = requiredString(body.fileId, 'fileId', 1, 128);
    const nodeId = requiredString(body.nodeId, 'nodeId', 1, 128);
    const tenant = principal.tenantKey;
    const result = await withParaWrite(tenant, async () => {
      const { data: file } = await loadPersonalParaFile(client, { ...identity, id: fileId });
      if (!file.storageKey) throw apiError(409, 'version_conflict', 'upload the full file before sharing it');
      const { node } = await findFolder(client, principal, nodeId);
      if (!node.canReceiveShare) throw apiError(403, 'forbidden', 'this folder cannot receive your shares');

      const id = shareId(tenant, nodeId, fileId);
      const share: ParaShare = { id, tenant, nodeId, fileId, owner: identity.owner, sourceTenant: identity.tenant,
        ...(principal.workspaceApp ? { product: principal.workspaceApp } : {}), createdAt: nowIso() };
      await ensureCollection(client, COLLECTIONS.paraShares);
      try {
        await client.base.createDocument(COLLECTIONS.paraShares, { id, data: { ...share } });
        return { id, nodeId, product: share.product, created: true };
      } catch (error) {
        if (!isConflict(error)) throw error;
        const prior = await getDocumentOrNull<ParaShare>(client, COLLECTIONS.paraShares, id);
        if (!prior || prior.data.tenant !== tenant || prior.data.sourceTenant !== identity.tenant
            || prior.data.fileId !== fileId || prior.data.owner !== identity.owner || prior.data.nodeId !== nodeId) throw error;
        return { id, nodeId, product: prior.data.product, created: false };
      }
    });
    res.status(result.created ? 201 : 200).json({ share: { id: result.id, nodeId, product: result.product } });
  }));

  app.get('/v1/capabilities/para/personal/files/:id/shares', handler(async (req, res) => {
    const { principal, client } = await authenticatedReadContext(req, config);
    const identity = personalParaIdentity(principal);
    if (!identity) throw apiError(403, 'forbidden', 'a member session is required');
    const fileId = String(req.params.id);
    await loadPersonalParaFile(client, { ...identity, id: fileId });
    const rows = await readAll<ParaShare>(client, COLLECTIONS.paraShares, {
      where: { fileId, sourceTenant: identity.tenant, owner: identity.owner },
    }, queryParaCollection);
    const items = rows.items.map(({ data }) => data)
      .filter(row => row.fileId === fileId && row.sourceTenant === identity.tenant && row.owner === identity.owner)
      .map(({ id, nodeId, product, createdAt }) => ({ id, nodeId, product, createdAt }));
    res.setHeader('cache-control', 'private, no-store');
    res.json({ items, total: items.length });
  }));

  app.delete('/v1/capabilities/para/shares/:id', handler(async (req, res) => {
    const { principal, client } = await authenticatedReadContext(req, config);
    const identity = personalParaIdentity(principal);
    const id = String(req.params.id);
    const stored = await getDocumentOrNull<ParaShare>(client, COLLECTIONS.paraShares, id);
    if (!identity || !stored || stored.data.sourceTenant !== identity.tenant || stored.data.owner !== identity.owner) {
      throw apiError(404, 'not_found', 'shared file not found');
    }
    await withParaWrite(stored.data.tenant, async () => {
      try { await client.base.deleteDocument(COLLECTIONS.paraShares, id); }
      catch (error) { if (!isNotFound(error)) throw error; }
    });
    res.json({ deleted: true });
  }));

  app.get('/v1/capabilities/para/shares/:id/content', handler(async (req, res) => {
    const { principal, client } = await authenticatedReadContext(req, config);
    const id = String(req.params.id);
    const stored = await getDocumentOrNull<ParaShare>(client, COLLECTIONS.paraShares, id);
    if (!stored || stored.data.tenant !== principal.tenantKey) throw apiError(404, 'not_found', 'shared file not found');
    const { node } = await findFolder(client, principal, stored.data.nodeId);
    if (node.source === 'personal') throw apiError(404, 'not_found', 'shared file not found');
    const source = await loadShareSource(client, stored.data);
    if (!source) throw apiError(404, 'not_found', 'shared file not found');
    await sendPersonalParaFileContent(client, config, source, res);
  }));

  app.put('/v1/capabilities/para/pins/:kind/:id', handler(async (req, res) => {
    const { principal, client } = await authenticatedReadContext(req, config);
    const identity = personalParaIdentity(principal);
    const fileId = String(req.params.id);
    if (!identity || req.params.kind !== 'file') throw apiError(404, 'not_found', 'file not found');
    const payload = await buildParaTreePayload(client, principal, {
      kind: 'file', assetId: fileId, includeReferences: true,
    });
    const item = payload.items[0];
    if (!item?.canPin) throw apiError(404, 'not_found', 'file not found');
    const tenant = item.storageKind === 'personal' ? identity.tenant : principal.tenantKey;
    const id = pinId(tenant, identity.owner, fileId);
    const pin: ParaPin = { id, tenant, owner: identity.owner, fileId, ...(item.storageKind ? { storageKind: item.storageKind } : {}) };
    await ensureCollection(client, COLLECTIONS.paraPins);
    try { await client.base.createDocument(COLLECTIONS.paraPins, { id, data: { ...pin } }); }
    catch (error) {
      if (!isConflict(error)) throw error;
      const stored = await getDocumentOrNull<ParaPin>(client, COLLECTIONS.paraPins, id);
      if (!stored || stored.data.tenant !== tenant || stored.data.owner !== identity.owner ||
        stored.data.fileId !== fileId || stored.data.storageKind !== item.storageKind) throw error;
    }
    res.json({ pinned: true });
  }));

  app.delete('/v1/capabilities/para/pins/:kind/:id', handler(async (req, res) => {
    const { principal, client } = await authenticatedReadContext(req, config);
    const identity = personalParaIdentity(principal);
    const fileId = String(req.params.id);
    if (!identity || req.params.kind !== 'file') throw apiError(404, 'not_found', 'file not found');
    const tenant = fileId.startsWith('pf:') ? identity.tenant : principal.tenantKey;
    const id = pinId(tenant, identity.owner, fileId);
    const stored = await getDocumentOrNull<ParaPin>(client, COLLECTIONS.paraPins, id);
    if (stored && stored.data.tenant === tenant && stored.data.owner === identity.owner && stored.data.fileId === fileId) {
      try { await client.base.deleteDocument(COLLECTIONS.paraPins, id); }
      catch (error) { if (!isNotFound(error)) throw error; }
    }
    res.json({ pinned: false });
  }));

  app.post('/v1/capabilities/para/nodes', handler(async (req, res) => {
    const { principal, client } = await writeContext(req, config);
    const body = (req.body || {}) as Record<string, unknown>;
    const node = await withParaWrite(principal.tenantKey, async () => {
      const parentId = optionalString(body.parentId, 'parentId', 128);
      const requestedPara = assertedPara(body.para);
      const parent = parentId ? (await findFolder(client, principal, parentId)).node : undefined;
      const para = parent?.para ?? requestedPara;
      if (!para || (parent && requestedPara && parent.para !== requestedPara) || (parent && !parent.canDeposit)) {
        throw apiError(400, 'invalid_request', 'select a folder within its P.A.R.A category');
      }
      if (body.aclRoles !== undefined && !isTenantAdmin(principal)) {
        throw apiError(403, 'forbidden', 'folder access requires organization administration');
      }
      return createScoped(client, COLLECTIONS.paraNodes, principal, {
        para, parentId: parent?.id ?? `root:${para}`,
        name: requiredString(body.name, 'name', 1, 160),
        description: optionalString(body.description, 'description', 400),
        ...(Array.isArray(body.aclRoles) ? { aclRoles: stringArray(body.aclRoles, 'aclRoles', 20) } : {}),
      });
    });
    res.status(201).json({ node });
  }));

  app.patch('/v1/capabilities/para/nodes/:id', handler(async (req, res) => {
    const { principal, client } = await writeContext(req, config);
    const id = String(req.params.id);
    const body = (req.body || {}) as Record<string, unknown>;
    const node = await withParaWrite(principal.tenantKey, async () => {
      const current = await findFolder(client, principal, id);
      if (!current.node.canManage) throw apiError(403, 'forbidden', 'folder owner or administrator permission required');
      const patch: Partial<ParaNodeRecord> = {};
      if (body.name !== undefined) patch.name = requiredString(body.name, 'name', 1, 160);
      if (body.description !== undefined) patch.description = optionalString(body.description, 'description', 400);
      if (body.aclRoles !== undefined) {
        if (!isTenantAdmin(principal)) throw apiError(403, 'forbidden', 'folder access requires organization administration');
        patch.aclRoles = stringArray(body.aclRoles, 'aclRoles', 20);
      }
      if (body.parentId !== undefined || body.para !== undefined) {
        const requestedPara = assertedPara(body.para);
        const parentId = optionalString(body.parentId, 'parentId', 128) ?? `root:${requestedPara ?? current.node.para}`;
        const nodes = new Map(current.nodes.map(node => [node.id, node]));
        const parent = nodes.get(parentId);
        if (!parent) throw apiError(404, 'not_found', 'destination folder not found');
        if ((requestedPara && parent.para !== requestedPara) || !parent.canDeposit) {
          throw apiError(400, 'invalid_request', 'select a folder within its P.A.R.A category');
        }
        for (let cursor: typeof parent | undefined = parent; cursor; cursor = nodes.get(cursor.parentId || '')) {
          if (cursor.id === id) throw apiError(409, 'version_conflict', 'a folder cannot be moved into itself');
        }
        if (parent.para !== current.node.para && await folderHasContent(client, principal.tenantKey, id)) {
          throw apiError(409, 'version_conflict', 'move the folder contents before changing its P.A.R.A category');
        }
        patch.para = parent.para;
        patch.parentId = parentId;
      }
      return updateScoped<ParaNodeRecord>(client, COLLECTIONS.paraNodes, id, principal, patch);
    });
    res.json({ node });
  }));

  app.delete('/v1/capabilities/para/nodes/:id', handler(async (req, res) => {
    const { principal, client } = await writeContext(req, config);
    const id = String(req.params.id);
    await withParaWrite(principal.tenantKey, async () => {
      const { node } = await findFolder(client, principal, id);
      if (!node.canManage) throw apiError(403, 'forbidden', 'folder owner or administrator permission required');
      if (await folderHasContent(client, principal.tenantKey, id)) {
        throw apiError(409, 'version_conflict', 'move the contents or subfolders before deleting this folder');
      }
      await deleteScoped(client, COLLECTIONS.paraNodes, id, principal);
    });
    res.json({ deleted: true });
  }));

  app.post('/v1/capabilities/para/backfill', handler(async (req, res) => {
    const { principal, client } = await writeContext(req, config);
    if (!isAdmin(principal) && !isTenantAdmin(principal)) {
      throw apiError(403, 'admin_required', 'P.A.R.A backfill requires an organization administrator');
    }
    const now = nowIso();
    const [dsRes, filesRes, formsRes, reportsRes, dashRes, wsRes, pagesRes, ragRes, whRepRes, whDashRes] = await Promise.all([
      queryDocuments<any>(client, COLLECTIONS.datasets, { where: { tenant: principal.tenantKey }, limit: 1000 }),
      queryDocuments<any>(client, COLLECTIONS.files, { where: { tenant: principal.tenantKey }, limit: 1000 }),
      listScoped<any>(client, COLLECTIONS.forms, principal, { limit: 500 }),
      listScoped<ReportRecord>(client, COLLECTIONS.reports, principal, { limit: 500 }),
      listScoped<DashboardRecord>(client, COLLECTIONS.dashboards, principal, { limit: 200 }),
      queryDocuments<any>(client, COLLECTIONS.workspaces, { where: { tenant: principal.tenantKey }, limit: 500 }),
      queryDocuments<any>(client, COLLECTIONS.pages, { where: { tenant: principal.tenantKey }, limit: 1000 }),
      listScoped<any>(client, COLLECTIONS.ragDocuments, principal, { limit: 500 }),
      listScoped<any>(client, COLLECTIONS.warehouseReports, principal, { limit: 300 }),
      listScoped<any>(client, COLLECTIONS.warehouseDashboards, principal, { limit: 200 }),
    ]);

    const datasetIndex = new Map<string, { para: ParaBucket; nodeId: string }>();
    const wsById = new Map<string, any>(wsRes.items.map((doc) => [doc.data.id, doc.data]));
    let dsUpdated = 0;
    let fileUpdated = 0;
    let formUpdated = 0;
    let reportUpdated = 0;
    let dashUpdated = 0;
    let wikiUpdated = 0;
    let ragUpdated = 0;
    let warehouseUpdated = 0;

    for (const doc of dsRes.items) {
      const d = doc.data;
      const cls = inferDatasetClassification(d);
      datasetIndex.set(d.id, { para: cls.para, nodeId: cls.nodeId });
      if (!d.para || !d.paraNodeId) {
        await client.base.updateDocument(COLLECTIONS.datasets, d.id, {
          data: { ...d, para: cls.para, paraNodeId: cls.nodeId, updatedAt: now },
        });
        dsUpdated++;
      }
    }

    for (const doc of filesRes.items) {
      const f = doc.data;
      if (f.deletedAt) continue;
      const cls = inferFileClassification(f, datasetIndex);
      if (!f.para || !f.paraNodeId) {
        await client.base.updateDocument(COLLECTIONS.files, f.id, {
          data: { ...f, para: cls.para, paraNodeId: cls.nodeId, updatedAt: now },
        });
        fileUpdated++;
      }
    }

    for (const form of formsRes.items) {
      if (!(form as any).para || !(form as any).paraNodeId) {
        const para: ParaBucket = normalizeParaBucket((form as any).para, 'resources')!;
        const paraNodeId = String((form as any).paraNodeId || '') || (para === 'resources' ? 'res:forms' : defaultNodeForPara(para));
        await updateScoped(client, COLLECTIONS.forms, form.id, principal, { para, paraNodeId } as any);
        formUpdated++;
      }
    }

    for (const rep of reportsRes.items) {
      if (!(rep as any).para || !(rep as any).paraNodeId) {
        const dsParent = rep.datasetId ? datasetIndex.get(rep.datasetId) : undefined;
        const para: ParaBucket = normalizeParaBucket((rep as any).para, dsParent?.para || 'areas')!;
        const paraNodeId = String((rep as any).paraNodeId || '') || dsParent?.nodeId || defaultNodeForPara(para, String(rep.datasetId || ''));
        await updateScoped(client, COLLECTIONS.reports, rep.id, principal, { para, paraNodeId } as any);
        reportUpdated++;
      }
    }

    for (const dash of dashRes.items) {
      if (!(dash as any).para || !(dash as any).paraNodeId) {
        const para: ParaBucket = normalizeParaBucket((dash as any).para, 'areas')!;
        const paraNodeId = String((dash as any).paraNodeId || '') || defaultNodeForPara(para);
        await updateScoped(client, COLLECTIONS.dashboards, dash.id, principal, { para, paraNodeId } as any);
        dashUpdated++;
      }
    }

    for (const doc of pagesRes.items) {
      const p = doc.data;
      const validFolder = normalizeParaBucket(p.folder);
      if (!validFolder || !String(p.paraNodeId || '').trim()) {
        const ws = wsById.get(p.workspaceId);
        const para: ParaBucket = validFolder || normalizeParaBucket(ws?.para, 'resources')!;
        const paraNodeId = String(p.paraNodeId || '').trim() || (para === 'resources' ? 'res:knowledge' : defaultNodeForPara(para));
        await client.base.updateDocument(COLLECTIONS.pages, p.id, {
          data: { ...p, folder: para, paraNodeId, updatedAt: now },
        });
        wikiUpdated++;
      }
    }

    for (const ragDoc of ragRes.items) {
      const validPara = normalizeParaBucket((ragDoc as any).para);
      if (!validPara || !String((ragDoc as any).paraNodeId || '').trim()) {
        const para: ParaBucket = validPara || 'resources';
        const paraNodeId = String((ragDoc as any).paraNodeId || '').trim() || (para === 'resources' ? 'res:knowledge' : defaultNodeForPara(para));
        await updateScoped(client, COLLECTIONS.ragDocuments, ragDoc.id, principal, { para, paraNodeId } as any);
        ragUpdated++;
      }
    }

    for (const whRep of whRepRes.items) {
      const validPara = normalizeParaBucket((whRep as any).para);
      if (!validPara || !String((whRep as any).paraNodeId || '').trim()) {
        const para: ParaBucket = validPara || 'areas';
        const paraNodeId = String((whRep as any).paraNodeId || '').trim() || defaultNodeForPara(para, String((whRep as any).datasetId || ''));
        await updateScoped(client, COLLECTIONS.warehouseReports, whRep.id, principal, { para, paraNodeId } as any);
        warehouseUpdated++;
      }
    }

    for (const whDash of whDashRes.items) {
      const validPara = normalizeParaBucket((whDash as any).para);
      if (!validPara || !String((whDash as any).paraNodeId || '').trim()) {
        const para: ParaBucket = validPara || 'areas';
        const paraNodeId = String((whDash as any).paraNodeId || '').trim() || defaultNodeForPara(para);
        await updateScoped(client, COLLECTIONS.warehouseDashboards, whDash.id, principal, { para, paraNodeId } as any);
        warehouseUpdated++;
      }
    }

    const total = dsUpdated + fileUpdated + formUpdated + reportUpdated + dashUpdated + wikiUpdated + ragUpdated + warehouseUpdated;
    await recordAudit(client, config, {
      actor: principal.subject,
      tenant: principal.tenantKey,
      action: 'para.backfill',
      correlationId: correlationIdOf(req),
      details: { dsUpdated, fileUpdated, formUpdated, reportUpdated, dashUpdated, wikiUpdated, ragUpdated, warehouseUpdated, total },
    });
    res.json({
      updated: {
        datasets: dsUpdated,
        files: fileUpdated,
        forms: formUpdated,
        reports: reportUpdated,
        dashboards: dashUpdated,
        wikis: wikiUpdated,
        rags: ragUpdated,
        warehouses: warehouseUpdated,
        total,
      },
    });
  }));

  app.patch('/v1/capabilities/para/items/:kind/:id', handler(async (req, res) => {
    const { caller, principal, client } = await writeContext(req, config);
    const kind = String(req.params.kind);
    const id = String(req.params.id);
    const b = (req.body || {}) as Record<string, unknown>;
    const requestedPara = assertedPara(b.para);
    const nextNodeId = optionalString(b.paraNodeId, 'paraNodeId', 128) ?? (requestedPara ? defaultNodeForPara(requestedPara, id) : undefined);
    if (!nextNodeId) throw apiError(400, 'invalid_request', 'destination folder is required');
    return withParaWrite(principal.tenantKey, async () => {
      const validKind = (paraKinds as readonly string[]).includes(kind);
      if (!validKind || kind === 'project') throw apiError(400, 'invalid_request', 'unsupported asset type');
      const selection = await buildParaTreePayload(client, principal, { kind: kind as ParaKind, assetId: id, includeReferences: kind === 'thread' });
      const destination = selection.nodes.find(node => node.id === nextNodeId);
      if (!destination) throw apiError(404, 'not_found', 'destination folder not found');
      const nextPara = destination.para;
      if ((requestedPara && requestedPara !== nextPara) || !destination.canDeposit) {
        throw apiError(400, 'invalid_request', 'select a writable folder within its P.A.R.A category');
      }
      const asset = selection.items[0];
      if (!asset) throw apiError(404, 'not_found', 'asset not found');
      if (!asset.immutable && !asset.canMove) throw apiError(403, 'forbidden', 'asset cannot be moved');
      const now = nowIso();

      if (kind === 'thread') {
        const { rights } = await threadParaContext(req);
        const stored = await getDocumentOrNull<ParaThreadReference>(client, COLLECTIONS.paraThreadReferences, id);
        if (!stored || stored.data.tenant !== rights.tenant) throw apiError(404, 'not_found', 'reference unavailable');
        if (stored.data.nodeId === nextNodeId) return res.json({ id, para: nextPara, paraNodeId: nextNodeId });
        const nextId = threadRefId(rights.tenant, nextNodeId, stored.data.threadId);
        const replacement = { ...stored.data, id: nextId, nodeId: nextNodeId };
        try { await client.base.createDocument(COLLECTIONS.paraThreadReferences, { id: nextId, data: replacement }); }
        catch (error) {
          if (!isConflict(error)) throw error;
          const existing = await getDocumentOrNull<ParaThreadReference>(client, COLLECTIONS.paraThreadReferences, nextId);
          if (!existing || existing.data.tenant !== rights.tenant || existing.data.threadId !== stored.data.threadId || existing.data.nodeId !== nextNodeId) throw error;
        }
        await client.base.deleteDocument(COLLECTIONS.paraThreadReferences, id);
        await recordAudit(client, config, { tenant: rights.tenant, actor: rights.actor, action: 'para.thread.move',
          correlationId: correlationIdOf(req), details: { id, nextId, nodeId: nextNodeId } });
        return res.json({ id: nextId, para: nextPara, paraNodeId: nextNodeId });
      }

      if (kind === 'snapshot') {
        throw apiError(409, 'file_immutable_worm', 'legal snapshots are immutable inside archive');
      }

      if (kind === 'file') {
        const found = await getDocumentOrNull<any>(client, COLLECTIONS.files, id);
        if (!found || found.data.deletedAt || found.data.tenant !== principal.tenantKey) {
          throw apiError(404, 'file_not_found', 'file not found');
        }
        if (found.data.immutable) {
          throw apiError(409, 'file_immutable_worm', 'file is locked by WORM legal hold');
        }
        await client.base.updateDocument(COLLECTIONS.files, id, {
          data: { ...found.data, para: nextPara, paraNodeId: nextNodeId, updatedAt: now },
          ifVersion: found.version,
        });
      } else if (kind === 'dataset') {
        const { document, data } = await accessibleDataset(client, id, caller, 'write');
        await client.base.updateDocument(COLLECTIONS.datasets, data.id, {
          data: { ...data, para: nextPara, paraNodeId: nextNodeId, updatedAt: now },
          ifVersion: document.version,
        });
      } else if (kind === 'form') {
        await getScoped(client, COLLECTIONS.forms, id, principal, 'form_not_found');
        await updateScoped(client, COLLECTIONS.forms, id, principal, { para: nextPara, paraNodeId: nextNodeId } as any);
      } else if (kind === 'report') {
        await getScoped(client, COLLECTIONS.reports, id, principal, 'report_not_found');
        await updateScoped(client, COLLECTIONS.reports, id, principal, { para: nextPara, paraNodeId: nextNodeId } as any);
      } else if (kind === 'dashboard') {
        await getScoped(client, COLLECTIONS.dashboards, id, principal, 'dashboard_not_found');
        await updateScoped(client, COLLECTIONS.dashboards, id, principal, { para: nextPara, paraNodeId: nextNodeId } as any);
      } else if (kind === 'wiki') {
        const { page, version } = await loadPage(client, id, principal.tenantKey, principal.subject, isAdmin(principal), true);
        await client.base.updateDocument(COLLECTIONS.pages, id, {
          data: { ...page, folder: nextPara, paraNodeId: nextNodeId, updatedAt: now },
          ifVersion: version,
        });
      } else if (kind === 'rag') {
        await getScoped(client, COLLECTIONS.ragDocuments, id, principal, 'rag_document_not_found');
        await updateScoped(client, COLLECTIONS.ragDocuments, id, principal, { para: nextPara, paraNodeId: nextNodeId } as any);
      } else if (kind === 'warehouse') {
        const whRep = await getDocumentOrNull<any>(client, COLLECTIONS.warehouseReports, id);
        if (whRep && whRep.data.tenant === principal.tenantKey) {
          await client.base.updateDocument(COLLECTIONS.warehouseReports, id, {
            data: { ...whRep.data, para: nextPara, paraNodeId: nextNodeId, updatedAt: now },
          });
        } else {
          const whDash = await getDocumentOrNull<any>(client, COLLECTIONS.warehouseDashboards, id);
          if (!whDash || whDash.data.tenant !== principal.tenantKey) {
            throw apiError(404, 'report_not_found', 'warehouse report or dashboard not found');
          }
          await client.base.updateDocument(COLLECTIONS.warehouseDashboards, id, {
            data: { ...whDash.data, para: nextPara, paraNodeId: nextNodeId, updatedAt: now },
          });
        }
      } else {
        throw apiError(400, 'invalid_request', `unsupported P.A.R.A item kind "${kind}"`);
      }

      await recordAudit(client, config, {
        actor: principal.subject,
        tenant: principal.tenantKey,
        action: 'para.reclassify',
        ...(kind === 'dataset' ? { datasetId: id } : {}),
        correlationId: correlationIdOf(req),
        details: { kind, id, para: nextPara, paraNodeId: nextNodeId },
      });
      res.json({ ok: true, kind, id, para: nextPara, paraNodeId: nextNodeId });
    });
  }));

  async function readAll<T>(client: Awaited<ReturnType<typeof writeContext>>['client'], collection: string,
    options: Parameters<typeof queryDocuments>[2], query: typeof queryDocuments = queryDocuments) {
    const items = [];
    const seen = new Set<string>();
    let cursor: string | undefined;
    let total: number | undefined;
    for (;;) {
      const page: Awaited<ReturnType<typeof queryDocuments<T>>> = await query<T>(client, collection, {
        ...options, orderBy: { field: 'id', direction: 'asc' }, cursor, offset: items.length, limit: 500,
      });
      total ??= page.total;
      if (total !== page.total) throw apiError(409, 'version_conflict', 'collection changed while reading; retry');
      for (const item of page.items) {
        if (seen.has(item.id)) throw apiError(409, 'version_conflict', 'duplicate item while reading; retry');
        seen.add(item.id);
        items.push(item);
      }
      if (!page.nextCursor && items.length === total) return { items };
      if (!page.items.length || items.length > total || (cursor && cursor === page.nextCursor)) {
        throw apiError(503, 'dependency_unavailable', 'incomplete collection scan');
      }
      cursor = page.nextCursor || undefined;
    }
  }

  // ---------------- Chapter 7 Executive DSS & Sovereignty Endpoints ----------------
  async function readDssDatasets({ principal, client }: Pick<Awaited<ReturnType<typeof authenticatedReadContext>>, 'principal' | 'client'>) {
    const orgAggregate = !principal.workspaceApp && (isAdmin(principal) || isTenantAdmin(principal));
    const datasetTenant = principal.sourceTenantKey || principal.tenantKey;
    const caller = { authenticated: true, principal };
    const inOrgScope = (tenant: string) => tenant === principal.tenantKey ||
      (orgAggregate && tenant.startsWith(principal.tenantKey + ':'));
    const datasetsRes = await readAll<any>(client, COLLECTIONS.datasets, orgAggregate
      ? {} : { where: { or: [{ tenant: datasetTenant }, { tenant: { exists: false } }] } });
    return datasetsRes.items
      .map((d) => d.data)
      .filter((dataset) => {
        if (dataset.id === DSS_TASK_SOURCE.id || dataset.status === 'revoked' || (dataset.tenant && dataset.tenant !== datasetTenant && !inOrgScope(dataset.tenant))) return false;
        const taggedProduct = dataset.product === 'city' || dataset.product === 'sos' ? dataset.product : undefined;
        if (principal.workspaceApp && taggedProduct && taggedProduct !== principal.workspaceApp) return false;
        const requiredApp = requiredDatasetApp(dataset.id, principal);
        if (requiredApp && !principal.workspaceProducts?.includes(requiredApp)) return false;
        if (taggedProduct && !isTenantAdmin(principal) && !isMachineCredential(principal)
            && !principal.workspaceProducts?.includes(taggedProduct)) return false;
        return canAccessDataset(dataset, caller) && canReadRecords(dataset, caller);
      })
      .sort((a, b) => String(a.name || a.id).localeCompare(String(b.name || b.id), 'vi') || String(a.id).localeCompare(String(b.id)));
  }

  app.get('/v1/capabilities/dss/sources', handler(async (req, res) => {
    const context = await authenticatedReadContext(req, config);
    const datasets = await readDssDatasets(context);
    res.setHeader('cache-control', 'no-store');
    res.json({
      tasks: DSS_TASK_SOURCE,
      demo: demoDssScenario(context.principal.workspaceApp).source,
      datasets: DSS_DATASET_SOURCES.filter(source =>
        datasets.some(dataset => dataset.id === source.id || dataset.slug === source.id)),
    });
  }));

  async function executive({ principal, client }: Awaited<ReturnType<typeof authenticatedReadContext>>, query: Record<string, unknown>, legacyTenantTasks = false) {
    const range = dssRange(query);
    const { days, slaHours } = range;
    const requestedDatasetId = typeof query.datasetId === 'string' && query.datasetId.trim() ? query.datasetId.trim() : '';
    const orgAggregate = !principal.workspaceApp && (isAdmin(principal) || isTenantAdmin(principal));
    const inOrgScope = (docTenant: unknown) => {
      const t = String(docTenant || '');
      return t === principal.tenantKey || (orgAggregate && t.startsWith(`${principal.tenantKey}:`));
    };

    const [
      tasksRes,
      projectsRes,
      approvalsRes,
      instancesRes,
      qualityRes,
      visibleDatasets,
      filesRes,
      pagesRes,
      snapsRes,
      ragRes,
    ] = await Promise.all([
      readAll<any>(client, COLLECTIONS.projectTasks, orgAggregate
        ? { limit: 2000 }
        : { where: { tenant: principal.tenantKey }, limit: 2000 }),
      readAll<any>(client, COLLECTIONS.projects, orgAggregate
        ? { limit: 500 }
        : { where: { tenant: principal.tenantKey }, limit: 500 }),
      readAll<any>(client, COLLECTIONS.approvals, orgAggregate
        ? { limit: 1000 }
        : { where: { tenant: principal.tenantKey }, limit: 1000 }),
      readAll<any>(client, COLLECTIONS.processInstances, orgAggregate
        ? { limit: 1000 }
        : { where: { tenant: principal.tenantKey }, limit: 1000 }),
      readAll<QualityRunRecord>(client, COLLECTIONS.qualityRuns, { where: { tenant: principal.tenantKey } }),
      readDssDatasets({ client, principal }),
      readAll<any>(client, COLLECTIONS.files, { where: { tenant: principal.tenantKey }, limit: 1000 }),
      readAll<any>(client, COLLECTIONS.pages, { where: { tenant: principal.tenantKey }, limit: 1000 }),
      readAll<any>(client, COLLECTIONS.datasetSnapshots, { where: { tenant: principal.tenantKey } }),
      readAll<any>(client, COLLECTIONS.ragDocuments, { where: { tenant: principal.tenantKey } }),
    ]);

    const scopedTasks = tasksRes.items.filter((d) => legacyTenantTasks ? d.data?.tenant === principal.tenantKey : inOrgScope(d.data?.tenant));
    const scopedProjects = projectsRes.items.filter((d) => inOrgScope(d.data?.tenant)).map((d) => d.data);
    const scopedApprovals = approvalsRes.items.filter((d) => inOrgScope(d.data?.tenant));
    const scopedInstances = instancesRes.items.filter((d) => inOrgScope(d.data?.tenant));

    const projectById = new Map<string, any>(scopedProjects.map((p) => [p.id, p]));
    const nowMs = Date.now();
    const TERMINAL_STATUS_RE = /^(done|closed|resolved|completed|approved|verified|archived)$/i;

    const visibleDatasetById = new Map<string, any>();
    for (const ds of visibleDatasets) {
      visibleDatasetById.set(String(ds.id), ds);
    }
    for (const ds of visibleDatasets) {
      if (ds.slug && !visibleDatasetById.has(String(ds.slug))) visibleDatasetById.set(String(ds.slug), ds);
    }

    const normalizeTask = ({ data: task }: { data: any }) => {
      const proj = task.projectId ? projectById.get(task.projectId) : undefined;
      const createdAtStr = String(task.createdAt || '');
      const updatedAtStr = String(task.updatedAt || createdAtStr);
      const createdMs = Date.parse(createdAtStr);
      const isDone = TERMINAL_STATUS_RE.test(String(task.status || ''));
      const closedMs = isDone ? Date.parse(String(task.closedAt || task.completedAt || task.resolvedAt || '')) : undefined;
      const currentLagHours = Math.max(0, Math.round(((closedMs ?? nowMs) - createdMs) / 3_600_000));
      const priority = String(task.priority || (task.status === 'doing' ? 'high' : 'medium'));
      const assignee = String(task.assignee || 'Chưa phân công');
      const category = String(proj?.program || proj?.name || 'Vận hành chung');
      const status = isDone ? 'done' : String(task.status || 'todo');
      const slaBreached = !isDone && currentLagHours > slaHours;
      return {
        id: String(task.id),
        title: String(task.title || task.id),
        assignee,
        priority,
        category,
        status,
        createdAt: Number.isFinite(createdMs) ? new Date(createdMs).toISOString() : createdAtStr,
        updatedAt: updatedAtStr,
        closedAt: Number.isFinite(closedMs) ? new Date(closedMs!).toISOString() : undefined,
        requiredSkills: Array.isArray(task.requiredSkills) ? task.requiredSkills : [],
        handlingNote: String(task.description || task.notes || task.note || ''),
        currentLagHours,
        slaBreached,
        createdMs,
      };
    };

    let allNormalized = scopedTasks.map(normalizeTask);
    let activeSource = DSS_TASK_SOURCE;

    const defaultDatasetId = principal.workspaceApp === 'sos' ? 'sos-emergency-events'
      : principal.workspaceApp === 'city' ? 'city-incidents' : undefined;
    const fallback = (defaultDatasetId && visibleDatasetById.get(defaultDatasetId)) || visibleDatasets[0];
    const targetDataset =
      requestedDatasetId && requestedDatasetId !== DSS_TASK_SOURCE.id
        ? visibleDatasetById.get(requestedDatasetId)
        : !requestedDatasetId && !allNormalized.length ? fallback : undefined;
    if (requestedDatasetId && requestedDatasetId !== 'tasks' && !targetDataset) {
      throw apiError(404, 'dataset_not_found', 'Selected DSS dataset is unavailable');
    }

    if (targetDataset) {
      const recsRes = await readAll<any>(client, COLLECTIONS.records, {
        where: readableRecordsWhere(targetDataset, { authenticated: true, principal }),
      });

      const datasetRecords = recsRes.items
        .filter(({ data: rec }) => {
          return rec?.datasetId === targetDataset.id && canReadCapabilityRecord(targetDataset, { authenticated: true, principal }, rec);
        })
        .map(({ id: docId, data: rec }) => {
          const payload = (rec?.data && typeof rec.data === 'object' ? rec.data : {}) as Record<string, any>;
          const ds = visibleDatasetById.get(String(rec.datasetId || ''));
          const createdAtStr = String(payload.createdAt || payload.created_at || payload.reportedAt || payload.reported_at || rec.createdAt || '');
          const updatedAtStr = String(payload.updatedAt || payload.updated_at || rec.updatedAt || createdAtStr);
          const createdMs = Date.parse(createdAtStr);
          const rawStatus = String(payload.status || payload.state || (rec.published ? 'published' : 'open'));
          const isDone = TERMINAL_STATUS_RE.test(rawStatus);
          const closedMs = isDone ? Date.parse(String(payload.closedAt || payload.closed_at || payload.completedAt || payload.completed_at || payload.resolvedAt || payload.resolved_at || payload.verified_at || '')) : undefined;
          const currentLagHours = Math.max(0, Math.round(((closedMs ?? nowMs) - createdMs) / 3_600_000));
          const title = String(
            payload.title || payload.task_title || payload.name || payload.summary || payload.incidentType || payload.type || payload.code || docId,
          );
          const priority = String(payload.priority || payload.severity || payload.urgency || 'medium');
          const assignee = String(
            payload.assignee || payload.assignedTo || payload.assigned_to || payload.assigned_resource_unit_id || payload.owner || 'Chưa phân công',
          );
          const skills = payload.requiredSkills ?? payload.required_skills ?? (payload.required_capability ? [payload.required_capability] : []);
          const category = String(payload.category || payload.event_type || payload.district || payload.ward || ds?.name || rec.datasetId || 'Dataset');
          const handlingNote = String(payload.description || payload.notes || payload.resolution || payload.address || '');
          const slaBreached = !isDone && currentLagHours > slaHours;
          return {
            id: String(rec.id || docId),
            title,
            assignee,
            priority,
            category,
            status: isDone ? 'done' : rawStatus,
            createdAt: Number.isFinite(createdMs) ? new Date(createdMs).toISOString() : createdAtStr,
            updatedAt: updatedAtStr,
            closedAt: Number.isFinite(closedMs) ? new Date(closedMs!).toISOString() : undefined,
            handlingNote,
            requiredSkills: Array.isArray(skills) ? skills.filter(skill => typeof skill === 'string') : [],
            currentLagHours,
            slaBreached,
            createdMs,
          };
        });

      allNormalized = datasetRecords;
      const sourceName = DSS_DATASET_SOURCES.find(source => source.id === targetDataset.id || source.id === targetDataset.slug)?.name;
      activeSource = { id: String(targetDataset.id), label: sourceName ?? String(targetDataset.name || targetDataset.id) };
    }

    const availableDatasets = visibleDatasets
      .map((d) => ({ id: String(d.id), name: String(d.name || d.id) }));

    const qualityTotal = qualityRes.items.length;
    const qualityPassed = qualityRes.items.filter((q) => q.data.status === 'passed').length;
    const trustScorePct = qualityTotal > 0 ? Math.round((qualityPassed / qualityTotal) * 100) : null;

    const pendingApprovals = scopedApprovals.filter((d) => d.data?.status === 'pending').length;
    const runningProcesses = scopedInstances.filter((d) => d.data?.status === 'running').length;

    const OPEN_FORMAT_RE = /\.(md|pdf|csv|json|xml|parquet|txt|yaml|yml|svg|png|jpe?g|webp|mp4|webm|docx|xlsx)$/i;
    const STRUCTURED_FILE_RE = /\.(csv|json|xml|parquet|xlsx)$/i;
    const activeFiles = filesRes.items.map((d) => d.data).filter((f) => !f.deletedAt);
    const structuredFiles = activeFiles.filter((f) => STRUCTURED_FILE_RE.test(String(f.filename || f.id)));
    const resourceFiles = activeFiles.filter((f) => (f.para || 'resources') === 'resources');
    const openFmtResFiles = resourceFiles.filter((f) => OPEN_FORMAT_RE.test(String(f.filename || f.id)));

    const structuredCount = visibleDatasets.length + snapsRes.items.length + structuredFiles.length;
    const unstructuredCount = pagesRes.items.length + ragRes.items.length + (activeFiles.length - structuredFiles.length);
    const wormLockedCount = activeFiles.filter((f) => Boolean(f.immutable)).length + snapsRes.items.length;

    return {
      rowScope: targetDataset ? (canReadRecordDrafts(targetDataset, { authenticated: true, principal }) ? 'all' : 'published') : (orgAggregate && !legacyTenantTasks ? 'org' : 'tenant'),
      generatedAt: nowIso(),
      slaHours,
      days,
      activeSource,
      availableDatasets,
      ...summarizeDss(allNormalized, query, range, nowMs, { trustScorePct, pendingApprovals, runningProcesses }),
      sovereignty: {
        structuredCount,
        unstructuredCount,
        openFormatResourcesPct: resourceFiles.length > 0 ? Math.round((openFmtResFiles.length / resourceFiles.length) * 100) : null,
        nonOpenFormatResourcesCount: resourceFiles.length - openFmtResFiles.length,
        wormLockedCount,
        legalSnapshotsCount: snapsRes.items.length,
        qualityRunsTotal: qualityTotal,
        qualityRunsPassed: qualityPassed,
        trustScorePct,
      },
    };
  }


  function dssSelection(query: Record<string, unknown>, data: Awaited<ReturnType<typeof executive>>) {
    return {
      period: String(query.period), datasetId: data.activeSource.id, slaHours: data.slaHours, rowScope: data.rowScope,
      status: query.status || '', priority: query.priority || '', assignee: query.assignee || '',
      crossDim: query.crossDim || '', crossValue: query.crossValue || '', category: query.category || '',
      date: query.date || '', onlyOverdue: String(query.onlyOverdue) === 'true',
    };
  }

  app.get('/v1/capabilities/dss/executive', handler(async (req, res) => {
    const context = await authenticatedReadContext(req, config);
    res.setHeader('cache-control', 'no-store');
    if (req.query.demo === 'true') {
      const range = dssRange(req.query);
      const nowMs = Date.now();
      const { qualityRunsPassed, qualityRunsTotal } = DSS_DEMO_SOVEREIGNTY;
      const trustScorePct = Math.round(qualityRunsPassed / qualityRunsTotal * 100);
      const scenario = demoDssScenario(context.principal.workspaceApp);
      const rows = demoDssRows(nowMs, range.slaHours, scenario);
      res.json({
        demo: true,
        generatedAt: new Date(nowMs).toISOString(),
        days: range.days,
        slaHours: range.slaHours,
        activeSource: scenario.source,
        demoInputs: { note: scenario.note, resources: scenario.resources, hpdiScores: scenario.hpdiScores },
        availableDatasets: [],
        ...summarizeDss(rows, req.query, range, nowMs, { trustScorePct, pendingApprovals: 4, runningProcesses: 6 }),
        sovereignty: { ...DSS_DEMO_SOVEREIGNTY, trustScorePct },
        permissions: { canClosePeriod: false },
      });
      return;
    }
    const data = await executive(context, req.query);
    const { dssPreviewFingerprint } = await import('./dss-artifacts');
    const previewFingerprint = req.query.period
      ? dssPreviewFingerprint(context.principal.tenantKey, dssSelection(req.query, data), data.items) : undefined;
    res.json({ ...data, previewFingerprint, permissions: { canClosePeriod: hasWriteScope(context.principal) } });
  }));

  async function executeDssClose(context: Awaited<ReturnType<typeof writeContext>>, body: Record<string, unknown>, correlationId: string) {
    if (body.demo === true || body.demo === 'true') {
      throw apiError(400, 'invalid_request', 'DSS demo data cannot be closed');
    }
    const query: Record<string, unknown> = { period: new Date().toISOString().slice(0, 7), datasetId: 'tasks', ...body };
    for (const key of ['datasetId', 'status', 'priority', 'assignee', 'category', 'date', 'crossDim', 'crossValue']) {
      if (query[key] !== undefined && typeof query[key] !== 'string') throw apiError(400, 'invalid_request', 'Invalid ' + key);
    }
    if (typeof query.datasetId !== 'string' || !query.datasetId.trim() || query.days !== undefined ||
        (query.onlyOverdue !== undefined && ![true, false, 'true', 'false'].some(value => value === query.onlyOverdue)) ||
        (Boolean(query.crossDim) !== Boolean(query.crossValue)) ||
        (query.crossDim && !['date', 'assignee', 'category', 'priority'].includes(String(query.crossDim)))) {
      throw apiError(400, 'invalid_request', 'Invalid period close selection');
    }
    const previewFingerprint = optionalString(query.previewFingerprint, 'previewFingerprint', 64);
    const supersedesFileId = optionalString(query.supersedesFileId, 'supersedesFileId', 72);
    const correctionReason = optionalString(query.correctionReason, 'correctionReason', 300);
    if ((previewFingerprint && !/^[a-f0-9]{64}$/.test(previewFingerprint)) ||
        (supersedesFileId && !/^dss-[a-f0-9]{64}-csv$/.test(supersedesFileId)) ||
        (Boolean(supersedesFileId) !== Boolean(correctionReason)) || (supersedesFileId && !previewFingerprint)) {
      throw apiError(400, 'invalid_request', 'Invalid preview or correction details');
    }
    const data = await executive(context, query, body.datasetId === undefined);
    const { closeDssPeriod } = await import('./dss-artifacts');
    return closeDssPeriod(context, config, dssSelection(query, data), data.items, correlationId,
      typeof query.note === 'string' ? query.note.trim().slice(0, 300) : undefined,
      { previewFingerprint, supersedesFileId, correctionReason });
  }

  app.post('/v1/capabilities/dss/period-close', handler(async (req, res) => {
    const result = await executeDssClose(await writeContext(req, config), req.body || {}, correlationIdOf(req));
    res.status(result.replayed ? 200 : 201).json(result);
  }));

  app.get('/v1/capabilities/para/sovereign-manifest', handler(async (req, res) => {
    const { principal, client } = await authenticatedReadContext(req, config);
    const payload = await buildParaTreePayload(client, principal, {});
    const canonical = JSON.stringify({ nodes: payload.nodes, items: payload.items });
    const sha256 = createHash('sha256').update(canonical, 'utf8').digest('hex');
    res.setHeader('cache-control', 'no-store');
    res.json({
      generatedAt: nowIso(),
      tenant: principal.tenantKey,
      mode: 'one_way_read_only_pull',
      standard: '3-2-1-sovereign-backup',
      sha256,
      summary: {
        counts: payload.counts,
        sovereignty: payload.sovereignty,
      },
      nodes: payload.nodes,
      items: payload.items,
    });
  }));
  return { askPara, lookupAssistantPara };
}
