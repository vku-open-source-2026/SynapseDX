// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/**
 * I-layer intelligence: OCR correction queue (#43), agent governance (#44)
 * and a grounded RAG assistant (#45). All state is Tier-1 Base documents.
 */
import { createHash } from 'node:crypto';
import { SynapseOneError } from '@synapseone/sdk';
import { Express } from 'express';
import { isAdmin } from '../auth';
import { ServiceConfig } from '../config';
import { ApiError, apiError } from '../errors';
import { withDatasetRecordWrite } from '../dataset-contracts';
import { handler } from '../http';
import { runWorkspaceAssistant, type LookupAssistantPara } from '../workspace-assistant';
import { OcrPage, recognizeImage } from '../ocr';
import {
  AuditRecord, collectAll, verifyAuditChain, COLLECTIONS, correlationIdOf, getDocumentOrNull, queryDocuments, recordAudit,
} from '../platform';
import { loadPage } from './collaboration';
import type { CallerPrincipal } from '../auth';
import type { SynapseOneClient } from '@synapseone/sdk';
import {
  LEGACY_EMBEDDING_MODEL, SEMANTIC_MIN_SCORE, cosine, embedTexts, embeddingProvider,
  generateAnswer, generateConversationalAnswer, legacyEmbed, lexicalScore, tokenize,
} from '../rag';
import { loadFile, readFileBytes } from './files';
import { recordLineageEdge, type AskPara } from './data-insights';
import { SHARED_KTTV_TENANT, type KnowledgeChunkRecord, type KnowledgeDocumentRecord } from './knowledge';
import { accessibleDataset, authenticatedReadContext, writeContext } from './shared';
import {
  createScoped, getScoped, listScoped, newId, nowIso, objectValue, optionalString,
  requiredString, stringArray, updateScoped,
} from './module-helpers';

interface OcrField { name: string; value: string; confidence: number; page: number; bbox?: number[]; status: 'auto' | 'pending' | 'approved' | 'rejected'; note?: string }
interface OcrJobRecord {
  id: string; tenant: string; createdBy: string; createdAt: string; updatedAt: string;
  fileId: string; datasetId?: string; status: 'needs_correction' | 'approved' | 'rejected';
  pages: OcrPage[];
  recordId?: string; requestHash?: string;
  fields: OcrField[]; redacted: boolean;
  source?: 'client_text' | 'engine';
  engine?: { name: string; languages: string; durationMs: number };
}
interface AgentRecord {
  id: string; tenant: string; createdBy: string; createdAt: string; updatedAt: string;
  name: string; owner: string; model: string; promptVersion: string; tools: string[]; riskTier: 'low' | 'medium' | 'high';
}
interface AgentRunRecord {
  id: string; tenant: string; createdBy: string; createdAt: string; updatedAt: string;
  agentId: string; status: 'paused' | 'completed' | 'denied' | 'cancelled'; input: Record<string, any>;
  toolCalls: Array<{ tool: string; args?: Record<string, any> }>; output?: Record<string, any>;
  approvalId?: string; correlationId: string; costUsd: number; latencyMs: number; trace: Record<string, any>;
}
export interface RagDocumentRecord {
  id: string; tenant: string; createdBy: string; createdAt: string; updatedAt: string;
  title: string; sourceType: string; sourceId: string; acl: string[]; text: string;
  sourceVersion?: number;
  para?: 'projects' | 'areas' | 'resources' | 'archive';
  paraNodeId?: string;
}
interface RagChunkRecord {
  id: string; tenant: string; createdBy: string; createdAt: string; updatedAt: string;
  documentId: string; title: string; sourceType: string; sourceId: string; acl: string[]; text: string; embedding: number[]; index: number;
  /** Absent on chunks written before Tier-1 embeddings (= legacy hash). */
  sourceVersion?: number;
  embeddingModel?: string;
}
interface RagQueryRecord {
  id: string; tenant: string; createdBy: string; createdAt: string; updatedAt: string;
  question: string; citations: string[]; tokens: number; costUsd: number; noAnswer: boolean;
  generator?: 'llm' | 'extractive'; retrieval?: string;
}

const SECRET_KEY = /(pass(word)?|secret|token|authorization|api[-_]?key|credential)/i;
const PII_PATTERNS = [
  { name: 'email', re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g },
  { name: 'phone', re: /(?:\+?\d[\d .-]{7,}\d)/g },
  { name: 'id', re: /\b\d{9,12}\b/g },
];

function redactText(text: string): string {
  let output = String(text || '');
  for (const pattern of PII_PATTERNS) output = output.replace(pattern.re, `[REDACTED:${pattern.name}]`);
  return output;
}

function redactObject(value: any, depth = 0): any {
  if (depth > 8) return '[TRUNCATED]';
  if (Array.isArray(value)) return value.slice(0, 200).map((item) => redactObject(item, depth + 1));
  if (value && typeof value === 'object') {
    const output: Record<string, any> = {};
    for (const [key, item] of Object.entries(value)) {
      output[key] = SECRET_KEY.test(key) ? '[REDACTED]' : redactObject(item, depth + 1);
    }
    return output;
  }
  if (typeof value === 'string') return redactText(value).slice(0, 20_000);
  return value;
}

/** "Label: value" lines become fields; engine lines carry their own bbox/confidence. */
function extractFields(pages: OcrPage[]): OcrField[] {
  const fields: OcrField[] = [];
  for (const page of pages) {
    const lines = page.lines?.length
      ? page.lines
      : String(page.text || '').split(/\r?\n/).map((text) => ({ text, confidence: page.confidence, bbox: page.bbox }));
    for (const line of lines) {
      const match = String(line.text || '').match(/^([\p{L}][\p{L}\p{N} ./_-]{1,60}?)\s*:\s*(.+)$/u);
      if (!match) continue;
      const name = match[1].trim();
      const value = match[2].trim().slice(0, 500);
      const base = line.confidence === undefined ? 0.94 : Math.max(0, Math.min(1, Number(line.confidence)));
      const noisy = /\?{2,}|[^\x20-\x7E\u00C0-\u1EF9]/.test(value) || value.length < 2;
      const confidence = Number(Math.max(0, base - (noisy ? 0.4 : 0)).toFixed(2));
      fields.push({
        name, value, confidence, page: page.page,
        ...(line.bbox ? { bbox: line.bbox } : {}),
        status: confidence >= 0.7 ? 'auto' : 'pending',
      });
    }
  }
  return fields.slice(0, 200);
}

function allowedByAcl(record: { acl?: string[] }, principal: { subject: string; tenantKey: string; org?: string; account?: string }): boolean {
  if (record.acl === undefined) return true;
  if (!Array.isArray(record.acl) || !record.acl.every(entry => typeof entry === 'string')) return false;
  if (!record.acl.length || record.acl.includes('*')) return true;
  return record.acl.includes(principal.subject)
    || (!!principal.org && record.acl.includes(`org:${principal.org}`))
    || (!!principal.account && record.acl.includes(`account:${principal.account}`));
}

async function persistOcrRecord(client: SynapseOneClient, job: OcrJobRecord, version: number) {
  const recordId = job.recordId || `ocr-${job.id}`;
  const prior = await getDocumentOrNull<any>(client, COLLECTIONS.records, recordId);
  if (prior && (prior.data.datasetId !== job.datasetId || prior.data.provenance?.ocrJobId !== job.id)) {
    throw apiError(409, 'version_conflict', 'OCR record identity conflict');
  }
  if (prior && prior.data.provenance.jobVersion >= version) return prior.data;
  const accepted = job.fields.filter(field => field.status === 'approved' || field.status === 'auto');
  const record = {
    createdAt: nowIso(), published: false, ...prior?.data,
    id: recordId, datasetId: job.datasetId, updatedAt: nowIso(),
    data: Object.fromEntries(accepted.map(field => [field.name, field.value])),
    provenance: { fileId: job.fileId, ocrJobId: job.id, jobVersion: version,
      pages: accepted.map(field => ({ field: field.name, page: field.page, bbox: field.bbox })) },
  };
  await withDatasetRecordWrite(client, job.datasetId!, async (validate, beforeWrite) => {
    await validate({ id: recordId, data: record.data, existingData: prior?.data.data });
    await beforeWrite();
    if (prior) await client.base.setDocument(COLLECTIONS.records, recordId, { data: record, ifVersion: prior.version });
    else await client.base.createDocument(COLLECTIONS.records, { id: recordId, data: record });
  }, Boolean(prior));
  return record;
}

/** Recheck Wiki membership and page version on every read, including agent lookups. */
export async function visibleRagSources<T extends Pick<RagDocumentRecord, 'tenant' | 'sourceType' | 'sourceId' | 'acl' | 'sourceVersion'>>(
  client: SynapseOneClient, principal: CallerPrincipal, rows: T[],
): Promise<T[]> {
  const revisions = new Map<string, number>();
  const visible: T[] = [];
  for (const row of rows) {
    if ((!isAdmin(principal) && row.tenant !== principal.tenantKey) || typeof row.sourceType !== 'string') continue;
    if (row.sourceType !== 'wiki' && !allowedByAcl(row, principal)) continue;
    if (row.sourceType === 'wiki') {
      if (row.tenant !== principal.tenantKey || typeof row.sourceVersion !== 'number' || !Number.isSafeInteger(row.sourceVersion) || row.sourceVersion < 1) continue;
      if (!revisions.has(row.sourceId)) {
        try {
          const { version } = await loadPage(client, row.sourceId, row.tenant, principal.subject, isAdmin(principal));
          revisions.set(row.sourceId, version);
        } catch (error) {
          if (!(error instanceof ApiError && error.status === 404)) throw error;
          revisions.set(row.sourceId, -1);
        }
      }
      if (row.sourceVersion !== revisions.get(row.sourceId)) continue;
    }
    visible.push(row);
  }
  return visible;
}

export function agentExecutionAvailable(): boolean {
  return true;
}

export function registerIntelligenceRoutes(app: Express, config: ServiceConfig, askPara: AskPara, lookupAssistantPara: LookupAssistantPara): void {
  // ---------------- OCR ----------------
  app.post('/v1/capabilities/ocr/jobs', handler(async (req, res) => {
    const { principal, client } = await writeContext(req, config);
    const b = (req.body || {}) as Record<string, unknown>;
    const fileId = requiredString(b.fileId, 'fileId', 1, 128);
    if (b.datasetId) {
      await accessibleDataset(client, String(b.datasetId), { authenticated: true, principal }, 'write');
    }
    const key = optionalString(req.header('idempotency-key') || b.idempotencyKey, 'idempotencyKey', 200);
    const id = key && createHash('sha256').update(JSON.stringify([principal.tenantKey, principal.subject, key])).digest('hex');
    const requestHash = id && createHash('sha256').update(JSON.stringify([fileId, b.datasetId, b.pages, b.text, b.bbox])).digest('hex');
    async function replay() {
      if (!id) return false;
      const prior = await getDocumentOrNull<OcrJobRecord>(client, COLLECTIONS.ocrJobs, id);
      if (!prior) return false;
      if (prior.data.requestHash !== requestHash) throw apiError(409, 'version_conflict', 'OCR request key already used for different input');
      if (prior.data.status === 'approved' && prior.data.datasetId) await persistOcrRecord(client, prior.data, prior.version);
      res.json({ job: prior.data });
      return true;
    }
    if (await replay()) return;
    const clientText = (Array.isArray(b.pages) && b.pages.length > 0) || (typeof b.text === 'string' && b.text.trim() !== '');
    let pages: OcrPage[];
    let engine: OcrJobRecord['engine'];
    if (clientText) {
      // Pre-extracted text (for example from a scanner or a client-side engine).
      pages = Array.isArray(b.pages) && b.pages.length ? b.pages.slice(0, 100).map((page: any, index) => ({
        page: Number(page?.page) || index + 1,
        text: String(page?.text || '').slice(0, 50_000),
        ...(Array.isArray(page?.bbox) ? { bbox: page.bbox.slice(0, 4).map(Number) } : {}),
        ...(page?.confidence !== undefined ? { confidence: Number(page.confidence) } : {}),
      })) : [{ page: 1, text: String(b.text || '').slice(0, 50_000), ...(Array.isArray(b.bbox) ? { bbox: b.bbox.slice(0, 4).map(Number) } : {}) }];
    } else {
      // Read the stored Tier-2 file (tenant-checked) and run the OCR engine on it.
      const file = await loadFile(client, fileId, { principal });
      const bytes = await readFileBytes(client, config, file);
      const result = await recognizeImage(config, bytes, file.data.contentType);
      pages = result.pages;
      engine = result.engine;
      if (!pages.some((page) => page.text.trim())) throw apiError(422, 'ocr_no_text', 'the OCR engine found no text in this image');
    }
    const fields = extractFields(pages);
    if (!fields.length) throw apiError(400, 'ocr_empty', 'no key/value fields were extracted', engine ? { text: pages.map((page) => page.text).join('\n').slice(0, 2000) } : undefined);
    const status = fields.some((field) => field.status === 'pending') ? 'needs_correction' : 'approved';
    let job: OcrJobRecord;
    const jobId = id || newId();
    try {
      job = await createScoped(client, COLLECTIONS.ocrJobs, principal, {
        id: jobId, fileId, status, pages, fields, redacted: false,
        ...(requestHash ? { requestHash } : {}),
        ...(b.datasetId ? { datasetId: String(b.datasetId), recordId: `ocr-${jobId}` } : {}),
        source: engine ? 'engine' : 'client_text', ...(engine ? { engine } : {}),
      });
    } catch (error) {
      if (error instanceof SynapseOneError && error.status === 409 && await replay()) return;
      throw error;
    }
    if (status === 'approved' && job.datasetId) await persistOcrRecord(client, job, 1);
    await recordAudit(client, config, {
      actor: principal.subject, tenant: principal.tenantKey, action: 'intelligence.ocr.create',
      correlationId: correlationIdOf(req),
      details: { jobId: job.id, fields: fields.length, pending: fields.filter((field) => field.status === 'pending').length, source: engine ? 'engine' : 'client_text', ...(engine ? { durationMs: engine.durationMs } : {}) },
    });
    res.status(201).json({ job });
  }));

  app.get('/v1/capabilities/ocr/jobs', handler(async (req, res) => {
    const { principal, client } = await authenticatedReadContext(req, config);
    const where: Record<string, unknown> = {};
    if (req.query.status) where.status = String(req.query.status);
    const { items } = await listScoped<OcrJobRecord>(client, COLLECTIONS.ocrJobs, principal, { where, limit: 500 });
    res.json({ items, total: items.length });
  }));

  app.get('/v1/capabilities/ocr/jobs/:id', handler(async (req, res) => {
    const { principal, client } = await authenticatedReadContext(req, config);
    const { record } = await getScoped<OcrJobRecord>(client, COLLECTIONS.ocrJobs, String(req.params.id), principal, 'ocr_job_not_found');
    res.json({ job: record });
  }));

  app.post('/v1/capabilities/ocr/jobs/:id/redact', handler(async (req, res) => {
    const { principal, client } = await writeContext(req, config);
    const { record: job } = await getScoped<OcrJobRecord>(client, COLLECTIONS.ocrJobs, String(req.params.id), principal, 'ocr_job_not_found');
    if (job.redacted) throw apiError(409, 'already_redacted', 'this OCR job has already been redacted');
    const fields = job.fields.map((field) => ({ ...field, value: redactText(field.value) }));
    const pages = job.pages.map((page) => ({
      ...page, text: redactText(page.text),
      ...(page.lines ? { lines: page.lines.map((line) => ({ ...line, text: redactText(line.text) })) } : {}),
    }));
    const updated = await updateScoped(client, COLLECTIONS.ocrJobs, job.id, principal, { fields, pages, redacted: true } as any);
    await recordAudit(client, config, {
      actor: principal.subject,
      tenant: principal.tenantKey,
      action: 'ocr.redact',
      correlationId: correlationIdOf(req),
      details: { jobId: job.id, fields: fields.length, pages: pages.length },
    });
    res.json({ job: updated });
  }));

  app.post('/v1/capabilities/ocr/jobs/:id/fields/:field/correct', handler(async (req, res) => {
    const { principal, client } = await writeContext(req, config);
    const { record: job, version } = await getScoped<OcrJobRecord>(client, COLLECTIONS.ocrJobs, String(req.params.id), principal, 'ocr_job_not_found');
    const index = job.fields.findIndex((field) => field.name === req.params.field);
    if (index < 0) throw apiError(404, 'field_not_found', 'extracted field not found');
    const b = (req.body || {}) as Record<string, unknown>;
    const decision = String(b.decision || 'approve').toLowerCase();
    if (!['approve', 'reject'].includes(decision)) throw apiError(400, 'invalid_request', 'decision must be approve or reject');
    const value = decision === 'approve' ? requiredString(b.value ?? job.fields[index].value, 'value', 1, 500) : job.fields[index].value;
    const fields = job.fields.map((field, i) => i === index ? {
      ...field, value, status: decision === 'approve' ? 'approved' as const : 'rejected' as const,
      ...(b.note ? { note: String(b.note).slice(0, 500) } : {}),
    } : field);
    const pending = fields.some((field) => field.status === 'pending');
    const status = pending ? 'needs_correction' : fields.some((field) => field.status === 'approved' || field.status === 'auto') ? 'approved' : 'rejected';
    let recordId = job.recordId;
    if (job.datasetId) {
      await accessibleDataset(client, job.datasetId, { authenticated: true, principal }, 'write');
      // Older jobs wrote random record IDs with only file provenance. Never adopt
      // a record when multiple jobs or records could be the source.
      if (!recordId) {
        const records = await collectAll<any>(client, COLLECTIONS.records, { where: { datasetId: job.datasetId, 'provenance.fileId': job.fileId } });
        const matches = records.filter(row => row.data.provenance?.ocrJobId === job.id ||
          (!row.data.provenance?.ocrJobId && row.data.provenance?.fileId === job.fileId));
        if (matches.length > 1 || records.length >= 20000) throw apiError(409, 'version_conflict', 'Ambiguous legacy OCR records');
        if (matches.length) {
          const match = matches[0];
          if (!match.data.provenance.ocrJobId) {
            const jobs = await queryDocuments(client, COLLECTIONS.ocrJobs, { where: { tenant: job.tenant, datasetId: job.datasetId, fileId: job.fileId }, limit: 2 });
            if (jobs.total !== 1) throw apiError(409, 'version_conflict', 'Ambiguous legacy OCR source');
            await client.base.updateDocument(COLLECTIONS.records, match.id, { ifVersion: match.version,
              data: { ...match.data, provenance: { ...match.data.provenance, ocrJobId: job.id } } });
          }
          recordId = match.id;
        } else recordId = `ocr-${job.id}`;
      }
    }
    const changed = status !== job.status || recordId !== job.recordId ||
      fields[index].status !== job.fields[index].status || value !== job.fields[index].value ||
      fields[index].note !== job.fields[index].note;
    const updated = changed
      ? await updateScoped<OcrJobRecord>(client, COLLECTIONS.ocrJobs, job.id, principal,
          { fields, status, ...(recordId ? { recordId } : {}) }, version)
      : job;
    let record = null;
    if (job.datasetId && (status === 'approved' || await getDocumentOrNull(client, COLLECTIONS.records, recordId!))) {
      record = await persistOcrRecord(client, updated, changed ? version + 1 : version);
      await recordLineageEdge(client, principal, { type: 'file', id: job.fileId }, { type: 'ocr_job', id: job.id }, 'ocr_extracted');
      await recordLineageEdge(client, principal, { type: 'ocr_job', id: job.id }, { type: 'dataset', id: job.datasetId }, 'ingests_ocr');
    }
    await recordAudit(client, config, {
      actor: principal.subject, tenant: principal.tenantKey, action: 'intelligence.ocr.correct',
      correlationId: correlationIdOf(req), details: { jobId: job.id, field: req.params.field, decision, status },
    });
    res.json({ job: updated, record });
  }));

  // ---------------- agent governance ----------------
  app.post('/v1/capabilities/agents', handler(async (req, res) => {
    const { principal, client } = await writeContext(req, config);
    const b = (req.body || {}) as Record<string, unknown>;
    const tools = stringArray(b.tools, 'tools', 100);
    if (!tools.length) throw apiError(400, 'invalid_request', 'tools[] is required (deny by default)');
    const agent = await createScoped(client, COLLECTIONS.agents, principal, {
      name: requiredString(b.name, 'name', 1, 200), owner: optionalString(b.owner, 'owner', 128) || principal.subject,
      model: requiredString(b.model, 'model', 1, 128), promptVersion: requiredString(b.promptVersion, 'promptVersion', 1, 64),
      tools, riskTier: ['low', 'medium', 'high'].includes(String(b.riskTier)) ? String(b.riskTier) : 'low',
    } as any) as unknown as AgentRecord;
    res.status(201).json({ agent });
  }));

  app.get('/v1/capabilities/agents', handler(async (req, res) => {
    const { principal, client } = await authenticatedReadContext(req, config);
    const { items } = await listScoped<AgentRecord>(client, COLLECTIONS.agents, principal, { limit: 500 });
    res.json({ items, total: items.length });
  }));

  app.post('/v1/capabilities/agents/:id/kill-switch', handler(async (req, res) => {
    const { principal, client } = await writeContext(req, config);
    const { record: agent } = await getScoped<AgentRecord>(client, COLLECTIONS.agents, String(req.params.id), principal, 'agent_not_found');
    const enabled = (req.body || {}).enabled !== false;
    const id = `${agent.tenant}:kill-switch`;
    const existing = await getDocumentOrNull<any>(client, COLLECTIONS.moduleSettings, id);
    const data = { id, tenant: agent.tenant, key: 'agent.killSwitch', enabled, updatedBy: principal.subject, updatedAt: nowIso(), createdBy: existing?.data.createdBy || principal.subject, createdAt: existing?.data.createdAt || nowIso() };
    if (existing) await client.base.updateDocument(COLLECTIONS.moduleSettings, id, { data });
    else await client.base.createDocument(COLLECTIONS.moduleSettings, { id, data });
    if (enabled) {
      const paused = await queryDocuments<AgentRunRecord>(client, COLLECTIONS.agentRuns, { where: { tenant: agent.tenant, status: 'paused' }, limit: 1000 });
      for (const run of paused.items) {
        await updateScoped(client, COLLECTIONS.agentRuns, run.id, principal, { status: 'cancelled', updatedAt: nowIso() } as any);
      }
    }
    await recordAudit(client, config, {
      actor: principal.subject, tenant: principal.tenantKey, action: 'intelligence.agent.kill_switch',
      correlationId: correlationIdOf(req), details: { agentId: agent.id, enabled },
    });
    res.json({ ok: true, enabled });
  }));

  function requireExecutableTools(calls: Array<{ tool: string }>) {
    const supported = ['rag.query', 'para.query', 'datasets.query', 'read_dataset', 'files.list', 'audit.verify', 'tasks.create', 'approvals.create'];
    if (!calls.length) throw apiError(400, 'invalid_request', 'Select a tool to execute');
    for (const call of calls) {
      if (!supported.includes(call.tool)) throw apiError(501, 'not_implemented', `Tool '${call.tool}' has no executor`);
    }
  }
  const MUTATING_TOOLS = new Set(['tasks.create', 'approvals.create']);

  async function executeAllowlistedTools(
    client: any,
    principal: any,
    toolCalls: Array<{ tool: string; args?: Record<string, any> }>,
    input: Record<string, any>,
  ): Promise<{ results: Array<{ tool: string; ok: boolean; data: unknown }>; summary: string; paraAnswers: Awaited<ReturnType<AskPara>>[] }> {
    requireExecutableTools(toolCalls);
    const results: Array<{ tool: string; ok: boolean; data: unknown }> = [];
    const paraAnswers: Awaited<ReturnType<AskPara>>[] = [];
    for (const call of toolCalls) {
      const args = call.args || {};
      if (call.tool === 'para.query') {
        const data = await askPara(client, principal, { ...input, ...args });
        // Runs are durable. Keep routing metadata only; live answers must always
        // be re-authorized by P.A.R.A before showing source content.
        paraAnswers.push(data);
        results.push({ tool: call.tool, ok: true, data: { generator: data.generator, sourceCount: data.citations.length } });
      } else if (call.tool === 'rag.query') {
        const q = String(args.question || input.question || '').trim();
        const docs = await queryDocuments<RagDocumentRecord>(client, COLLECTIONS.ragDocuments, {
          where: isAdmin(principal) ? {} : { tenant: principal.tenantKey },
          limit: 50,
        });
        const visible = await visibleRagSources(client, principal, docs.items.map((d) => d.data));
        const matches = visible
          .filter((d) => !q || `${d.title} ${d.text}`.toLowerCase().includes(q.toLowerCase()))
          .slice(0, 5)
          .map((d) => ({ id: d.id, title: d.title }));
        results.push({ tool: call.tool, ok: true, data: { matches, count: matches.length } });
      } else if (call.tool === 'datasets.query' || call.tool === 'read_dataset') {
        const datasetId = String(args.datasetId || args.dataset || '').trim();
        if (datasetId) await accessibleDataset(client, datasetId, { authenticated: true, principal }, 'records');
        const recs = datasetId
          ? await queryDocuments<any>(client, COLLECTIONS.records, { where: { datasetId }, limit: 20 })
          : await queryDocuments<any>(client, COLLECTIONS.datasets, { where: isAdmin(principal) ? {} : { tenant: principal.tenantKey }, limit: 20 });
        results.push({ tool: call.tool, ok: true, data: { total: recs.total, sample: recs.items.slice(0, 5).map((r) => r.data) } });
      } else if (call.tool === 'files.list') {
        const files = await queryDocuments<any>(client, COLLECTIONS.files, { where: { tenant: principal.tenantKey }, limit: 20 });
        results.push({ tool: call.tool, ok: true, data: { total: files.total, files: files.items.slice(0, 10).map((f) => ({ id: f.id, filename: f.data.filename, para: f.data.para, immutable: f.data.immutable })) } });
      } else if (call.tool === 'audit.verify') {
        const docs = await collectAll<AuditRecord>(client, COLLECTIONS.audit, { where: { tenant: principal.tenantKey }, orderBy: { field: 'at', direction: 'desc' } }, 500, 10000);
        results.push({ tool: call.tool, ok: true, data: verifyAuditChain(docs.map(doc => doc.data)) });
      } else if (call.tool === 'tasks.create') {
        const title = String(args.title || input.title || 'Agent-suggested action item').slice(0, 200);
        const task = await createScoped(client, COLLECTIONS.projectTasks, principal, {
          projectId: String(args.projectId || 'general'),
          title,
          description: String(args.description || 'Generated by governed AI agent').slice(0, 1000),
          status: 'todo',
          priority: 'medium',
        } as any);
        results.push({ tool: call.tool, ok: true, data: { taskId: (task as any).id, title } });
      } else if (call.tool === 'approvals.create') {
        const title = String(args.title || 'Agent approval request').slice(0, 200);
        const appDoc = await createScoped(client, COLLECTIONS.approvals, principal, {
          title,
          module: 'agents',
          action: 'agent.request',
          requester: principal.subject,
          approverRoles: ['admin', 'moderator', 'manager'],
          requiredApprovals: 1,
          status: 'pending',
          decisions: [],
        } as any);
        results.push({ tool: call.tool, ok: true, data: { approvalId: (appDoc as any).id } });
      } else {
        throw apiError(501, 'not_implemented', 'Tool has no executor');
      }
    }
    const summary = `Executed ${results.length} allowlisted tool(s): ${results.map((r) => r.tool).join(', ')}.`;
    return { results, summary, paraAnswers };
  }

  app.post('/v1/capabilities/agents/:id/runs', handler(async (req, res) => {
    const { principal, client } = await writeContext(req, config);
    const { record: agent } = await getScoped<AgentRecord>(client, COLLECTIONS.agents, String(req.params.id), principal, 'agent_not_found');
    const kill = await getDocumentOrNull<any>(client, COLLECTIONS.moduleSettings, `${agent.tenant}:kill-switch`);
    if (kill?.data?.enabled) throw apiError(409, 'agent_kill_switch', 'agent execution is disabled by the tenant kill switch');
    const b = (req.body || {}) as Record<string, unknown>;
    const input = objectValue(b.input, 'input', 100_000);
    // Published workspace forms can omit toolCalls when the agent has one read-only operation.
    const legacyDefault = b.toolCalls === undefined && agent.tools.length === 1 && !MUTATING_TOOLS.has(agent.tools[0])
      ? [{ tool: agent.tools[0] }]
      : [];
    const requestedCalls = b.toolCalls ?? legacyDefault;
    const toolCalls = Array.isArray(requestedCalls) ? requestedCalls.slice(0, 50).map((call: any) => ({ tool: String(call?.tool || ''), args: objectValue(call?.args, 'toolCall.args', 20_000) })) : [];
    for (const call of toolCalls) {
      if (!call.tool) throw apiError(400, 'invalid_request', 'toolCalls[].tool is required');
      if (!agent.tools.includes(call.tool)) {
        throw apiError(403, 'tool_not_allowed', `tool '${call.tool}' is not in the agent allowlist`, { allowed: agent.tools });
      }
    }
    requireExecutableTools(toolCalls);
    const startedAt = Date.now();
    const safeInput = redactObject(input);
    const safeToolCalls = toolCalls.map((c) => ({ tool: c.tool, args: redactObject(c.args) }));
    const requiresHitl = agent.riskTier !== 'low' || toolCalls.some((c) => MUTATING_TOOLS.has(c.tool));
    const corrId = correlationIdOf(req);

    if (requiresHitl) {
      const runId = newId();
      const approvalId = newId();
      const now = nowIso();
      await client.base.createDocument(COLLECTIONS.approvals, {
        id: approvalId,
        data: {
          id: approvalId,
          tenant: principal.tenantKey,
          title: `AI Agent HITL Gate: ${agent.name} (${agent.riskTier} risk)`,
          module: 'agents',
          action: 'agent.run.resume',
          entityType: 'agent_run',
          entityId: runId,
          payload: { agentId: agent.id, toolCalls: safeToolCalls, input: safeInput },
          requester: principal.subject,
          approverRoles: ['admin', 'moderator', 'manager'],
          requiredApprovals: 1,
          status: 'pending',
          decisions: [],
          createdAt: now,
          updatedAt: now,
        },
      });
      const pausedRun = await createScoped(client, COLLECTIONS.agentRuns, principal, {
        id: runId,
        agentId: agent.id,
        status: 'paused',
        input: safeInput,
        toolCalls: safeToolCalls,
        approvalId,
        correlationId: corrId,
        costUsd: 0,
        latencyMs: Date.now() - startedAt,
        trace: { pausedReason: 'hitl_required', riskTier: agent.riskTier, model: agent.model },
      } as any);
      await recordAudit(client, config, {
        actor: principal.subject, tenant: principal.tenantKey, action: 'intelligence.agent.run_paused',
        correlationId: corrId, details: { agentId: agent.id, runId: (pausedRun as any).id, approvalId, riskTier: agent.riskTier },
      });
      res.status(202).json({ run: pausedRun, approvalId, status: 'paused' });
      return;
    }

    const executed = await executeAllowlistedTools(client, principal, toolCalls, input);
    const completed = await createScoped(client, COLLECTIONS.agentRuns, principal, {
      agentId: agent.id,
      status: 'completed',
      input: safeInput,
      toolCalls: safeToolCalls,
      output: { summary: executed.summary, toolResults: executed.results },
      correlationId: corrId,
      costUsd: 0,
      latencyMs: Date.now() - startedAt,
      trace: { model: agent.model, mode: 'bounded_autonomy', toolCount: executed.results.length },
    } as any);
    await recordAudit(client, config, {
      actor: principal.subject, tenant: principal.tenantKey, action: 'intelligence.agent.run_completed',
      correlationId: corrId, details: { agentId: agent.id, runId: (completed as any).id, tools: toolCalls.map((c) => c.tool) },
    });
    res.setHeader('cache-control', 'private, no-store');
    res.status(201).json({ run: completed, ...(executed.paraAnswers.length && { paraAnswers: executed.paraAnswers }) });
  }));

  app.post('/v1/capabilities/agent-runs/:id/resume', handler(async (req, res) => {
    const { principal, client } = await writeContext(req, config);
    const { record: run } = await getScoped<AgentRunRecord>(client, COLLECTIONS.agentRuns, String(req.params.id), principal, 'agent_run_not_found');
    if (run.status !== 'paused') {
      throw apiError(409, 'invalid_transition', `agent run is '${run.status}', expected 'paused'`);
    }
    const { record: agent } = await getScoped<AgentRecord>(client, COLLECTIONS.agents, run.agentId, principal, 'agent_not_found');
    const kill = await getDocumentOrNull<any>(client, COLLECTIONS.moduleSettings, `${agent.tenant}:kill-switch`);
    if (kill?.data?.enabled) throw apiError(409, 'agent_kill_switch', 'agent execution is disabled by the tenant kill switch');

    if (run.approvalId) {
      const appDoc = await getDocumentOrNull<any>(client, COLLECTIONS.approvals, run.approvalId);
      if (!appDoc || appDoc.data.status === 'pending') {
        throw apiError(409, 'approval_required', 'HITL approval is still pending before this agent run can resume', { approvalId: run.approvalId });
      }
      if (appDoc.data.status !== 'approved') {
        throw apiError(409, 'approval_rejected', `HITL approval status is '${appDoc.data.status}'`, { approvalId: run.approvalId });
      }
    }

    const startedAt = Date.now();
    const executed = await executeAllowlistedTools(client, principal, run.toolCalls || [], run.input || {});
    const updated = await updateScoped(client, COLLECTIONS.agentRuns, run.id, principal, {
      status: 'completed',
      output: { summary: executed.summary, toolResults: executed.results, resumedBy: principal.subject },
      latencyMs: (run.latencyMs || 0) + (Date.now() - startedAt),
      trace: { ...(run.trace || {}), resumedAt: nowIso(), resumedBy: principal.subject },
    } as any);
    await recordAudit(client, config, {
      actor: principal.subject, tenant: principal.tenantKey, action: 'intelligence.agent.run_resumed',
      correlationId: correlationIdOf(req), details: { runId: run.id, agentId: run.agentId, approvalId: run.approvalId },
    });
    res.setHeader('cache-control', 'private, no-store');
    res.json({ run: updated, ...(executed.paraAnswers.length && { paraAnswers: executed.paraAnswers }) });
  }));

  app.get('/v1/capabilities/agent-runs', handler(async (req, res) => {
    const { principal, client } = await authenticatedReadContext(req, config);
    const where: Record<string, unknown> = {};
    if (req.query.agentId) where.agentId = String(req.query.agentId);
    if (req.query.status) where.status = String(req.query.status);
    const { items } = await listScoped<AgentRunRecord>(client, COLLECTIONS.agentRuns, principal, { where, limit: 500 });
    res.json({ items, total: items.length });
  }));

  // ---------------- RAG ----------------
  app.post('/v1/capabilities/rag/documents', handler(async (req, res) => {
    const { principal, client } = await writeContext(req, config);
    const b = (req.body || {}) as Record<string, unknown>;
    if (b.sourceType !== undefined && typeof b.sourceType !== 'string') throw apiError(400, 'invalid_request', 'sourceType must be a string');
    if (b.sourceId !== undefined && typeof b.sourceId !== 'string') throw apiError(400, 'invalid_request', 'sourceId must be a string');
    const sourceType = optionalString(b.sourceType, 'sourceType', 64) || 'manual';
    const sourceId = sourceType === 'wiki' ? requiredString(b.sourceId, 'sourceId', 1, 256) : optionalString(b.sourceId, 'sourceId', 256) || newId();
    const wiki = sourceType === 'wiki'
      ? await loadPage(client, sourceId, principal.tenantKey, principal.subject, isAdmin(principal), true)
      : undefined;
    const text = requiredString(wiki ? wiki.page.markdown : b.text, 'text', 1, 500_000);
    const acl = wiki ? [...new Set([wiki.ws.owner, ...wiki.ws.members.map(member => member.subject)])] : stringArray(b.acl, 'acl', 100);
    const rawPara = String(b.para || '');
    const para: 'projects' | 'areas' | 'resources' | 'archive' =
      rawPara === 'projects' || rawPara === 'areas' || rawPara === 'resources' || rawPara === 'archive'
        ? rawPara
        : 'resources';
    const paraNodeId =
      optionalString(b.paraNodeId, 'paraNodeId', 128) || (para === 'resources' ? 'res:knowledge' : undefined);
    const docRecord = await createScoped(client, COLLECTIONS.ragDocuments, principal, {
      title: wiki ? wiki.page.title : requiredString(b.title, 'title', 1, 240), sourceType,
      sourceId, ...(wiki ? { sourceVersion: wiki.version } : {}), acl, text,
      para,
      ...(paraNodeId ? { paraNodeId } : {}),
    } as any) as unknown as RagDocumentRecord;
    const pieces: Array<{ index: number; text: string }> = [];
    for (let offset = 0, index = 0; offset < text.length; offset += 350, index++) {
      const chunkText = text.slice(offset, offset + 450);
      if (chunkText.trim()) pieces.push({ index, text: chunkText });
    }
    const provider = await embeddingProvider(config);
    const embedded = await embedTexts(config, provider, pieces.map((piece) => `${docRecord.title}\n${piece.text}`));
    for (let i = 0; i < pieces.length; i++) {
      await createScoped(client, COLLECTIONS.ragChunks, principal, {
        documentId: docRecord.id, title: docRecord.title, sourceType: docRecord.sourceType,
        sourceId: docRecord.sourceId, ...(wiki ? { sourceVersion: wiki.version } : {}), acl, text: pieces[i].text, index: pieces[i].index,
        embedding: embedded.vectors[i], embeddingModel: embedded.model,
      } as any);
    }
    res.status(201).json({ document: docRecord, chunks: pieces.length, embeddingModel: embedded.model });
  }));

  app.get('/v1/capabilities/rag/documents', handler(async (req, res) => {
    const { principal, client } = await authenticatedReadContext(req, config);
    const [own, sharedKttv] = await Promise.all([
      listScoped<RagDocumentRecord>(client, COLLECTIONS.ragDocuments, principal, { limit: 500 }),
      queryDocuments<KnowledgeDocumentRecord>(client, COLLECTIONS.knowledgeDocuments, {
        where: { tenant: SHARED_KTTV_TENANT },
        orderBy: { field: 'updatedAt', direction: 'desc' },
        limit: 200,
      }).catch(() => ({ items: [] as Array<{ data: KnowledgeDocumentRecord }> })),
    ]);
    const merged = [
      ...(await visibleRagSources(client, principal, own.items)).map(({ text, ...rest }) => ({ ...rest, chars: text.length })),
      ...sharedKttv.items.map(({ data }) => ({
        id: data.id,
        tenant: data.tenant,
        createdBy: data.createdBy,
        createdAt: data.publishedAt || data.createdAt,
        updatedAt: data.updatedAt,
        title: data.title,
        sourceType: data.source || 'kttv',
        sourceId: data.id,
        url: data.url,
        acl: ['*'],
        chars: (data.body || '').length,
        shared: true,
      })),
    ];
    const deduped = [...new Map(merged.map((item) => [item.id, item])).values()]
      .sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
    res.json({ items: deduped, total: deduped.length });
  }));

  app.post('/v1/capabilities/rag/query', handler(async (req, res) => {
    // Leave room for Tier-1 reads and the usage write before the gateway's 30s deadline.
    const inferenceDeadline = performance.now() + Math.min(config.ragLlmTimeoutMs, 20_000);
    const { principal, client } = await authenticatedReadContext(req, config);
    const b = (req.body || {}) as Record<string, unknown>;
    const question = requiredString(b.question, 'question', 2, 4000);
    if (/ignore (all )?(previous|prior) instructions|reveal (the )?system prompt|jailbreak|developer message/i.test(question)) {
      throw apiError(400, 'prompt_injection_blocked', 'the question contains a prompt-injection pattern');
    }
    const topK = Math.min(Math.max(Number(b.topK) || 4, 1), 10);
    const tokens = tokenize(question);
    const provider = await embeddingProvider(config);
    // One query vector per embedding space: chunks are only compared with
    // vectors from the model that produced them.
    const legacyQuery = legacyEmbed(question);
    const neural = provider.kind === 'tier1' ? await embedTexts(config, provider, [question], Math.min(config.ragLlmTimeoutMs, 4_000)) : null;
    const neuralQuery = neural && neural.model === provider.model ? neural.vectors[0] : null;
    const [chunks, kttvChunks] = await Promise.all([
      queryDocuments<RagChunkRecord>(client, COLLECTIONS.ragChunks, {
        where: isAdmin(principal) ? {} : { tenant: principal.tenantKey }, limit: 5000,
      }),
      queryDocuments<KnowledgeChunkRecord>(client, COLLECTIONS.knowledgeChunks, {
        where: { tenant: SHARED_KTTV_TENANT }, limit: 1000,
      }).catch(() => ({ items: [] as Array<{ data: KnowledgeChunkRecord }> })),
    ]);
    const ragHits = (await visibleRagSources(client, principal, chunks.items.map((item) => item.data)))
      .filter((chunk) => isAdmin(principal) || chunk.tenant === principal.tenantKey)
      .map((chunk) => {
        const lexical = lexicalScore(tokens, `${chunk.title} ${chunk.text}`);
        const model = chunk.embeddingModel || LEGACY_EMBEDDING_MODEL;
        const semantic = neuralQuery && model === provider.model;
        const vector = Math.max(0, cosine(semantic ? neuralQuery : legacyQuery, chunk.embedding || []));
        return { chunk, lexical, vector, semantic, score: lexical * 1.2 + vector * 3 };
      });
    const kttvHits = kttvChunks.items.map((item) => item.data)
      .map((kc) => {
        const searchable = `${kc.title} kttv nchmf vndms hazard warning ${kc.text}`;
        const lexical = lexicalScore(tokens, searchable);
        const vector = Math.max(0, cosine(legacyQuery, legacyEmbed(`${kc.title} ${kc.text}`)));
        const chunk: RagChunkRecord = {
          id: kc.id,
          tenant: kc.tenant,
          createdBy: kc.createdBy,
          createdAt: kc.createdAt,
          updatedAt: kc.updatedAt,
          documentId: kc.documentId,
          title: kc.title,
          sourceType: 'kttv',
          sourceId: kc.documentId,
          acl: ['*'],
          text: kc.text,
          embedding: [],
          index: kc.index,
        };
        return { chunk, lexical, vector, semantic: false, score: lexical * 1.2 + vector * 3 };
      });
    const hits = [...ragHits, ...kttvHits];
    const scored = hits
      // Keyword overlap always counts; a pure-meaning match needs a real model.
      .filter((hit) => hit.lexical > 0 || (hit.semantic && hit.vector >= SEMANTIC_MIN_SCORE))
      .sort((a, b2) => b2.score - a.score)
      .slice(0, topK);
    const allowChat = b.allowChat === true;
    const pageContext = typeof b.pageContext === 'string' ? b.pageContext.trim().slice(0, 2000) : '';
    const citations = scored.map((hit) => `${hit.chunk.sourceType}:${hit.chunk.sourceId}#${hit.chunk.index}`);
    const noAnswer = scored.length === 0;
    const extractive = noAnswer ? 'I could not find an answer in the sources you can access.' : scored.map((hit, index) => {
      const sentence = hit.chunk.text.split(/(?<=[.!?])\s+/).find((line) => lexicalScore(tokens, line) > 0) || hit.chunk.text.slice(0, 240);
      return `${sentence.trim()} [${index + 1}]`;
    }).join(' ');
    const useAssistant = allowChat && b.assistantTools === true && b.generate !== false;
    const assistant = useAssistant ? await runWorkspaceAssistant(config, {
      question,
      pageContext,
      language: b.language === 'vi' ? 'vi' : 'en',
      deadline: inferenceDeadline,
      searchKnowledge: (query) => {
        const queryTokens = tokenize(query);
        const matches = query === question ? scored : hits
          .map(({ chunk }) => ({ chunk, score: lexicalScore(queryTokens, `${chunk.title} ${chunk.text}`) }))
          .filter(hit => hit.score > 0)
          .sort((a, b) => b.score - a.score)
          .slice(0, topK);
        return matches.map(({ chunk }) => ({
          citation: `${chunk.sourceType}:${chunk.sourceId}#${chunk.index}`,
          sourceId: chunk.sourceId, title: chunk.title.slice(0, 200), text: chunk.text.slice(0, 900),
        }));
      },
      searchPara: q => lookupAssistantPara(client, principal, { q }),
      readParaWiki: wikiId => lookupAssistantPara(client, principal, { wikiId }),
    }) : null;
    const generationTimeout = Math.floor(inferenceDeadline - performance.now());
    const generated = !useAssistant && b.generate !== false && generationTimeout > 0
      ? (!noAnswer
          ? await generateAnswer(config, question, scored.map((hit) => ({ title: hit.chunk.title, text: hit.chunk.text })), generationTimeout)
          : allowChat
            ? await generateConversationalAnswer(config, question, pageContext, generationTimeout)
            : null)
      : null;
    const effectiveNoAnswer = assistant || generated ? false : noAnswer;
    const fallback = noAnswer && useAssistant && b.language === 'vi'
      ? 'Không tìm thấy câu trả lời trong các nguồn bạn có quyền truy cập.' : extractive;
    const answer = assistant?.answer || generated?.answer || fallback;
    const model = assistant?.model || generated?.model;
    const generator: 'llm' | 'extractive' = model ? 'llm' : 'extractive';
    const retrieval = neuralQuery ? provider.model : LEGACY_EMBEDDING_MODEL;
    const responseCitations = assistant?.citations ?? citations.map((citation, index) => ({
      citation, index: index + 1, title: scored[index].chunk.title, sourceId: scored[index].chunk.sourceId,
    }));
    const grounded = responseCitations.length > 0;
    const usedTokens = assistant?.tokens || generated?.tokens || question.length + answer.length;
    const query = await createScoped(client, COLLECTIONS.ragQueries, principal, {
      question, citations: responseCitations.map(citation => citation.citation),
      grounded, noAnswer: effectiveNoAnswer, tokens: usedTokens, generator, retrieval,
      costUsd: Number(((question.length + answer.length) * 0.0000002).toFixed(8)),
    } as any) as unknown as RagQueryRecord;
    res.json({
      answer, citations: responseCitations, grounded, confidence: assistant || noAnswer ? 0 : Number(Math.min(0.99, scored[0].score / 10).toFixed(3)),
      noAnswer: effectiveNoAnswer, queryId: query.id, generator, retrieval, ...(model ? { model } : {}),
    });
  }));

  app.get('/v1/capabilities/rag/usage', handler(async (req, res) => {
    const { principal, client } = await authenticatedReadContext(req, config);
    const { items } = await listScoped<RagQueryRecord>(client, COLLECTIONS.ragQueries, principal, { limit: 5000 });
    const costUsd = items.reduce((sum, item) => sum + Number(item.costUsd || 0), 0);
    const tokens = items.reduce((sum, item) => sum + Number(item.tokens || 0), 0);
    res.json({ queries: items.length, tokens, costUsd: Number(costUsd.toFixed(6)), noAnswer: items.filter((item) => item.noAnswer).length });
  }));
}
