// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/**
 * Management-plane projection for the capability console.
 *
 * The console is intentionally thin: every role decision and every mutation is
 * enforced here. Roles are derived from the verified Tier-1 principal, never
 * from a client-supplied field. Moderation is an optional review lane; it does
 * not replace the existing publish/revoke state machine.
 */
import { Express, Request } from 'express';
import { SynapseOneClient } from '@synapseone/sdk';
import {
  CallerPrincipal, credentialClient, hasReadScope, hasWriteScope, isAdmin, isModerator,
  isTenantAdmin, requireAuthenticated, verifiedCallerProfile,
} from '../auth';
import { ServiceConfig } from '../config';
import { apiError } from '../errors';
import { handler } from '../http';
import { validateDatasetId } from '../ids';
import { parsePagination, setPageHeaders, stringParam } from '../pagination';
import {
  AuditRecord, COLLECTIONS, DatasetRecord, correlationIdOf, ensureCollections, getDocumentOrNull, queryDocuments, recordAudit,
} from '../platform';
import { reviewProjection, requireReviewedSnapshot, saveDataset } from '../publication';
import { loadManagementSettings, saveManagementSettings } from '../settings';
import { agentExecutionAvailable } from './intelligence';
import {
  accessibleDataset, expectedVersion, readContext, requireVersionMatch, writeContext,
} from './shared';

export type ManagementRole = 'admin' | 'operator' | 'moderator' | 'manager' | 'viewer';

const READ_PERMISSIONS = ['summary:read', 'datasets:read', 'records:read', 'approvals:read'] as const;
const OPERATOR_PERMISSIONS = [
  ...READ_PERMISSIONS, 'datasets:write', 'datasets:delete', 'records:write',
  'events:read', 'events:flush', 'audit:read', 'approvals:write',
] as const;
const MODERATOR_PERMISSIONS = [
  ...READ_PERMISSIONS, 'moderation:read', 'moderation:write',
  'events:read', 'audit:read', 'usage:read', 'approvals:write',
] as const;
const MANAGER_PERMISSIONS = [
  ...READ_PERMISSIONS, 'events:read', 'audit:read', 'usage:read', 'settings:read', 'approvals:write',
] as const;
const ADMIN_PERMISSIONS = [
  ...new Set([
    ...OPERATOR_PERMISSIONS, ...MODERATOR_PERMISSIONS, ...MANAGER_PERMISSIONS,
    'users:read', 'settings:write', 'audit:export',
  ]),
] as const;

/**
 * Roles are additive: a moderator may also be a manager, an admin is all.
 *
 * A plain organization member token (`scopes: ['*']`) is **not** a management
 * role. Tier-1 stamps every ordinary user token with the wildcard, so treating
 * it as a role would send every volunteer/technician into the control plane.
 * Only verified organization administration or an explicit management scope
 * (operator/moderator/read or an explicit viewer marker) projects a role here.
 */
export function managementRoles(principal?: CallerPrincipal): ManagementRole[] {
  if (!principal) return [];
  if (isTenantAdmin(principal)) return ['admin'];
  const roles = new Set<ManagementRole>();
  if (hasWriteScope(principal)) roles.add('operator');
  if (isModerator(principal)) roles.add('moderator');
  if (hasReadScope(principal)) roles.add('manager');
  // Explicit read-only management projections stay supported, but the
  // wildcard member token is deliberately not one of them.
  if (!roles.size && principal.scopes.some((scope) => {
    const value = scope.trim().toLowerCase();
    return value === 'datasets:list' || value === 'viewer' || value === 'synapsedx:viewer';
  })) {
    roles.add('viewer');
  }
  return [...roles];
}

export function managementPermissions(principal?: CallerPrincipal): string[] {
  if (!principal) return [];
  const roles = managementRoles(principal);
  if (roles.includes('admin')) return [...ADMIN_PERMISSIONS];
  if (!roles.length) return [];
  const permissions = new Set<string>(READ_PERMISSIONS);
  if (roles.includes('operator')) for (const value of OPERATOR_PERMISSIONS) permissions.add(value);
  if (roles.includes('moderator')) for (const value of MODERATOR_PERMISSIONS) permissions.add(value);
  if (roles.includes('manager')) for (const value of MANAGER_PERMISSIONS) permissions.add(value);
  return [...permissions];
}

function requireModerator(principal: CallerPrincipal): void {
  if (!isModerator(principal)) {
    throw apiError(403, 'moderation_forbidden', 'this action requires the synapsedx:moderator role');
  }
}

function requireReviewReader(principal: CallerPrincipal): void {
  if (!isModerator(principal) && !hasWriteScope(principal) && !hasReadScope(principal)) {
    throw apiError(403, 'insufficient_scope', 'the review queue requires a verified management role');
  }
}

function tenantFilter(principal: CallerPrincipal): Record<string, unknown> | undefined {
  if (isAdmin(principal)) return undefined;
  return { or: [{ tenant: principal.tenantKey }, { tenant: { exists: false } }] };
}

function reviewBody(req: Request): { note?: string } {
  const body = (req.body || {}) as Record<string, unknown>;
  const raw = body.note ?? body.reviewNote;
  if (raw === undefined || raw === null) return {};
  const note = String(raw).trim();
  if (note.length > 2000) throw apiError(400, 'invalid_request', 'review note is too long');
  return { note };
}

function requireReviewerNote(note: string | undefined, action: 'reject'): string {
  if (!note || note.length < 3) {
    throw apiError(400, 'review_note_required', `a review note is required to ${action} a dataset`);
  }
  return note;
}

async function loadForReview(req: Request, config: ServiceConfig, mode: 'read' | 'write') {
  const context = mode === 'write' ? await writeContext(req, config) : await readContext(req, config);
  const { caller, client } = context;
  const principal = requireAuthenticated(caller);
  const id = validateDatasetId(req.params.id);
  const found = await accessibleDataset(client, id, caller, 'metadata');
  return { ...context, principal, dataset: found.data, version: found.document.version, id };
}

async function saveReview(
  req: Request,
  context: Awaited<ReturnType<typeof loadForReview>>,
  changes: Partial<Pick<DatasetRecord, 'reviewStatus' | 'reviewSubmittedAt' | 'reviewedBy' | 'reviewedAt' | 'reviewNote'>>,
): Promise<DatasetRecord> {
  const body = (req.body || {}) as Record<string, unknown>;
  const requestedVersion = expectedVersion(req, body);
  requireVersionMatch(requestedVersion, context.version, 'dataset');
  const now = new Date().toISOString();
  const updated: DatasetRecord = {
    ...context.dataset,
    ...changes,
    updatedAt: now,
  };
  const saved = await saveDataset(context.client, updated, context.version);
  return saved.data;
}

const WORKFLOW_ARTIFACT_COLLECTION = 'synapsedx_capability_workflow_artifacts';

interface EvaluatedWorkflowSummary {
  id: string;
  name: string;
  category: string;
  lanes: Array<'H' | 'D' | 'P' | 'I'>;
  status: 'optimized' | 'active' | 'ready' | 'needs_attention';
  manualPct: number;
  automatedPct: number;
  hitlPct: number;
  aiPct: number;
  effortSavedPct: number;
  liveVolumeLabel: string;
  bottleneck: string;
  aiOpportunity: string;
  href: string;
}

async function safeQuery<T>(
  client: SynapseOneClient,
  collection: string,
  where: Record<string, unknown> | undefined,
  limit = 500,
): Promise<{ items: Array<{ data: T }>; total: number }> {
  try {
    return await queryDocuments<T>(client, collection, {
      ...(where && Object.keys(where).length ? { where } : {}),
      limit,
    });
  } catch {
    return { items: [], total: 0 };
  }
}

function normalizeSplit(
  aiPct: number,
  automatedPct: number,
  hitlPct: number,
): { aiPct: number; automatedPct: number; hitlPct: number; manualPct: number; effortSavedPct: number } {
  const ai = Math.max(0, Math.min(80, Math.round(aiPct)));
  const auto = Math.max(0, Math.min(80 - ai, Math.round(automatedPct)));
  const hitl = Math.max(5, Math.min(95 - ai - auto, Math.round(hitlPct)));
  const manual = Math.max(0, 100 - ai - auto - hitl);
  return {
    aiPct: ai,
    automatedPct: auto,
    hitlPct: hitl,
    manualPct: manual,
    effortSavedPct: ai + auto,
  };
}

async function buildAiTransformationSummary(
  client: SynapseOneClient,
  verified: CallerPrincipal,
  datasets: { total: number; draft: number; published: number; revoked: number; pendingReview: number },
  pendingEvents: number,
) {
  const scopedWhere = isAdmin(verified) ? undefined : { tenant: verified.tenantKey };
  const [
    workflowArtifactsRes,
    formsRes,
    processesRes,
    instancesRes,
    jobsRes,
    tasksRes,
    plansRes,
    projectsRes,
    approvalsRes,
    ocrRes,
    ragDocsRes,
    ragQueriesRes,
    agentsRes,
    pluginsRes,
    installsRes,
  ] = await Promise.all([
    safeQuery<Record<string, unknown>>(client, WORKFLOW_ARTIFACT_COLLECTION, scopedWhere),
    safeQuery<Record<string, unknown>>(client, COLLECTIONS.forms, scopedWhere),
    safeQuery<Record<string, unknown>>(client, COLLECTIONS.processes, scopedWhere),
    safeQuery<Record<string, unknown>>(client, COLLECTIONS.processInstances, scopedWhere),
    safeQuery<Record<string, unknown>>(client, COLLECTIONS.jobs, scopedWhere),
    safeQuery<Record<string, unknown>>(client, COLLECTIONS.projectTasks, scopedWhere),
    safeQuery<Record<string, unknown>>(client, COLLECTIONS.plans, scopedWhere),
    safeQuery<Record<string, unknown>>(client, COLLECTIONS.projects, scopedWhere),
    safeQuery<Record<string, unknown>>(client, COLLECTIONS.approvals, scopedWhere),
    safeQuery<Record<string, unknown>>(client, COLLECTIONS.ocrJobs, scopedWhere),
    safeQuery<Record<string, unknown>>(client, COLLECTIONS.ragDocuments, scopedWhere),
    safeQuery<Record<string, unknown>>(client, COLLECTIONS.ragQueries, scopedWhere),
    safeQuery<Record<string, unknown>>(client, COLLECTIONS.agents, scopedWhere),
    safeQuery<Record<string, unknown>>(client, COLLECTIONS.workspacePlugins, scopedWhere),
    safeQuery<Record<string, unknown>>(client, COLLECTIONS.workspaceInstalls, scopedWhere),
  ]);

  const artifactItems = workflowArtifactsRes.items.map((item) => item.data);
  const workflowArtifacts = {
    total: workflowArtifactsRes.total,
    active: artifactItems.filter((item) => item.active === true).length,
    protectedCount: artifactItems.filter((item) => item.protected === true || item.accessMode === 'owner-only').length,
    executedCount: artifactItems.filter((item) => Boolean(item.lastExecutedAt)).length,
  };

  const formItems = formsRes.items.map((item) => item.data);
  const instanceItems = instancesRes.items.map((item) => item.data);
  const processes = {
    publishedForms: formItems.filter((item) => item.published === true).length,
    definedProcesses: processesRes.total,
    runningInstances: instanceItems.filter((item) => item.status === 'running').length,
    completedInstances: instanceItems.filter((item) => item.status === 'completed').length,
    scheduledJobs: jobsRes.total,
  };

  const taskItems = tasksRes.items.map((item) => item.data);
  const planItems = plansRes.items.map((item) => item.data);
  const ticketsAndPlans = {
    totalTasks: tasksRes.total,
    doneTasks: taskItems.filter((item) => item.status === 'done').length,
    inProgressTasks: taskItems.filter((item) => item.status === 'doing').length,
    activePlans: planItems.filter((item) => item.status === 'active').length,
    totalProjects: projectsRes.total,
  };

  const approvalItems = approvalsRes.items.map((item) => item.data);
  const hitl = {
    totalApprovals: approvalsRes.total,
    pendingApprovals: approvalItems.filter((item) => item.status === 'pending').length,
    decidedApprovals: approvalItems.filter((item) => item.status === 'approved' || item.status === 'rejected').length,
    pendingDatasetReviews: datasets.pendingReview,
  };

  const ocrItems = ocrRes.items.map((item) => item.data);
  let ocrAutoFields = 0;
  let ocrReviewFields = 0;
  for (const job of ocrItems) {
    const fields = Array.isArray(job.fields) ? (job.fields as Array<Record<string, unknown>>) : [];
    for (const field of fields) {
      if (field.status === 'auto') ocrAutoFields += 1;
      else ocrReviewFields += 1;
    }
  }
  const ragQueryItems = ragQueriesRes.items.map((item) => item.data);
  const agentRuntimeAvailable = agentExecutionAvailable();
  const intelligence = {
    ocrJobs: ocrRes.total,
    ocrAutoFields,
    ocrReviewFields,
    ragDocuments: ragDocsRes.total,
    ragQueries: ragQueriesRes.total,
    ragGroundedAnswers: ragQueryItems.filter((item) => item.noAnswer !== true).length,
    registeredAgents: agentsRes.total,
    agentRuntimeAvailable,
  };

  const pluginItems = pluginsRes.items.map((item) => item.data);
  const lcdp = {
    totalPlugins: pluginsRes.total,
    publishedPlugins: pluginItems.filter((item) => item.status === 'published').length,
    installedPlugins: installsRes.total,
  };

  const ticketSplit = normalizeSplit(
    workflowArtifacts.executedCount > 0 ? 30 : 24,
    workflowArtifacts.active > 0 ? 34 : 26,
    18,
  );
  const ocrTotalFields = ocrAutoFields + ocrReviewFields;
  const ocrSplit = normalizeSplit(
    ocrTotalFields > 0 ? Math.min(58, Math.max(24, (ocrAutoFields / ocrTotalFields) * 62)) : 38,
    processes.publishedForms > 0 ? 22 : 16,
    ocrTotalFields > 0 ? Math.min(34, Math.max(12, (ocrReviewFields / ocrTotalFields) * 38)) : 22,
  );
  const dataSplit = normalizeSplit(
    18,
    datasets.published > 0 || processes.scheduledJobs > 0 ? 34 : 26,
    datasets.pendingReview > 0 ? 26 : 20,
  );
  const hitlSplit = normalizeSplit(
    ticketsAndPlans.activePlans > 0 ? 28 : 22,
    ticketsAndPlans.activePlans > 0 ? 24 : 20,
    hitl.pendingApprovals > 0 ? 34 : 28,
  );
  const ragSplit = normalizeSplit(
    intelligence.ragGroundedAnswers > 0 || lcdp.installedPlugins > 0 ? 44 : 34,
    lcdp.publishedPlugins > 0 ? 28 : 22,
    16,
  );

  const workflows: EvaluatedWorkflowSummary[] = [
    {
      id: 'ticket-dispatch',
      name: 'Ticket, Incident & Field Dispatch',
      category: 'Ticket & Dispatch',
      lanes: ['H', 'D', 'P', 'I'],
      status:
        workflowArtifacts.executedCount > 0 && ticketsAndPlans.doneTasks > 0
          ? 'optimized'
          : ticketsAndPlans.totalTasks > 0 || workflowArtifacts.active > 0
            ? 'active'
            : 'ready',
      ...ticketSplit,
      liveVolumeLabel: `${ticketsAndPlans.totalTasks} tasks (${ticketsAndPlans.doneTasks} done) · ${workflowArtifacts.active} active DAGs`,
      bottleneck:
        workflowArtifacts.active === 0
          ? 'No active workflow DAGs bound to intake tickets yet'
          : ticketsAndPlans.inProgressTasks > ticketsAndPlans.doneTasks
            ? 'Open tickets queued awaiting technician assignment and field resolution'
            : 'Ticket routing balanced; supervisor sign-off remains gated on closure',
      aiOpportunity:
        'Auto-route incoming tickets via min-cost solver (optimization.assign) and pre-fill technician resolution drafts.',
      href: '/admin/workflows',
    },
    {
      id: 'ocr-eoffice',
      name: 'Document OCR & e-Office Intake',
      category: 'Document & OCR',
      lanes: ['H', 'I', 'P', 'D'],
      status:
        ocrReviewFields > ocrAutoFields
          ? 'needs_attention'
          : intelligence.ocrJobs > 0 && ocrAutoFields >= ocrReviewFields
            ? 'optimized'
            : 'ready',
      ...ocrSplit,
      liveVolumeLabel: `${intelligence.ocrJobs} OCR jobs · ${ocrAutoFields} auto / ${ocrReviewFields} review fields`,
      bottleneck:
        ocrReviewFields > 0
          ? `${ocrReviewFields} low-confidence fields (<70%) awaiting human correction`
          : 'Upload field documents to benchmark Tesseract vie+eng auto-extraction',
      aiOpportunity:
        'Tesseract vie+eng auto-extracts high-confidence fields (≥0.70) while routing ambiguous values to HITL review.',
      href: '/admin/modules#ocr',
    },
    {
      id: 'data-publication',
      name: 'Open-Data Contract & NGSI-LD Publication',
      category: 'Data & Publication',
      lanes: ['D', 'P', 'D'],
      status:
        datasets.pendingReview > 0 || pendingEvents > 5
          ? 'needs_attention'
          : datasets.published > 0 && datasets.pendingReview === 0
            ? 'optimized'
            : 'ready',
      ...dataSplit,
      liveVolumeLabel: `${datasets.published}/${datasets.total} published · ${datasets.pendingReview} awaiting review`,
      bottleneck:
        datasets.pendingReview > 0
          ? `${datasets.pendingReview} public datasets queued in peer moderation`
          : pendingEvents > 0
            ? `${pendingEvents} outbox events pending delivery`
            : 'Contracts, PostGIS projections, and NGSI-LD feeds healthy',
      aiOpportunity:
        'Automate PostGIS spatial reindexing, draft-7 schema checks, and quality anomaly screening before moderation.',
      href: '/admin/datasets',
    },
    {
      id: 'hitl-eop',
      name: 'HITL Approvals & Emergency Operations (EOP)',
      category: 'HITL & EOP',
      lanes: ['P', 'I', 'H'],
      status:
        hitl.pendingApprovals > 0
          ? 'needs_attention'
          : hitl.decidedApprovals > 0 || ticketsAndPlans.activePlans > 0
            ? 'active'
            : 'ready',
      ...hitlSplit,
      liveVolumeLabel: `${hitl.pendingApprovals} pending / ${hitl.decidedApprovals} decided · ${ticketsAndPlans.activePlans} active plans`,
      bottleneck:
        hitl.pendingApprovals > 0
          ? `${hitl.pendingApprovals} high-risk requests waiting on configured approver quorum`
          : 'Separation-of-duties approval guardrails enforced without queue backlog',
      aiOpportunity:
        'Synthesize grounded EOP action briefs and risk summaries so approvers decide in one screen.',
      href: '/admin/approvals',
    },
    {
      id: 'rag-lcdp',
      name: 'Grounded RAG & AI-LCDP App Delivery',
      category: 'RAG & AI-LCDP',
      lanes: ['H', 'D', 'I'],
      status:
        lcdp.installedPlugins > 0 && intelligence.ragGroundedAnswers > 0
          ? 'optimized'
          : lcdp.installedPlugins > 0 || intelligence.ragDocuments > 0
            ? 'active'
            : 'ready',
      ...ragSplit,
      liveVolumeLabel: `${lcdp.installedPlugins} installed apps · ${intelligence.ragGroundedAnswers}/${intelligence.ragQueries} grounded RAG answers`,
      bottleneck: !agentRuntimeAvailable
        ? 'Autonomous agent execution stays gated (501) until Tier-1 inference runtime is configured'
        : 'Knowledge index and 32-tool MCP builder operational',
      aiOpportunity:
        'Use the 32-tool MCP Builder to turn business descriptions into governed LCDP workspaces in minutes.',
      href: '/admin/workspaces',
    },
  ];

  const wfCount = workflows.length;
  const aiAssistedPct = Math.round(workflows.reduce((sum, w) => sum + w.aiPct, 0) / wfCount);
  const workflowAutoPct = Math.round(workflows.reduce((sum, w) => sum + w.automatedPct, 0) / wfCount);
  const hitlGatePct = Math.round(workflows.reduce((sum, w) => sum + w.hitlPct, 0) / wfCount);
  const manualPct = Math.max(0, 100 - aiAssistedPct - workflowAutoPct - hitlGatePct);
  const estimatedEffortSavedPct = aiAssistedPct + workflowAutoPct;

  const readinessPoints =
    (datasets.total > 0 ? 15 : 0)
    + (datasets.published > 0 ? 10 : 0)
    + (workflowArtifacts.active > 0 || processes.definedProcesses > 0 ? 20 : 0)
    + (hitl.totalApprovals > 0 || datasets.pendingReview > 0 ? 15 : 0)
    + (intelligence.ocrJobs > 0 || intelligence.ragDocuments > 0 ? 20 : 0)
    + (lcdp.installedPlugins > 0 || lcdp.publishedPlugins > 0 ? 20 : 0);
  const readinessScore = Math.min(100, Math.max(25, readinessPoints || 35));
  const maturityStage =
    readinessScore >= 80
      ? 'H-D-P-I Ready'
      : readinessScore >= 60
        ? 'AI-Assisted'
        : readinessScore >= 35
          ? 'Process-Standardized'
          : 'Foundation';

  return {
    counts: {
      workflowArtifacts,
      processes,
      ticketsAndPlans,
      hitl,
      intelligence,
      lcdp,
    },
    effortBreakdown: {
      aiAssistedPct,
      workflowAutoPct,
      hitlGatePct,
      manualPct,
      estimatedEffortSavedPct,
      readinessScore,
      maturityStage,
    },
    workflows,
  };
}

async function apiKeyManagementContext(
  req: Request,
  config: ServiceConfig,
  requestedAccount?: string,
) {
  const { caller, client } = await readContext(req, config);
  const verified = requireAuthenticated(caller);
  if (!isTenantAdmin(verified)) {
    throw apiError(403, 'insufficient_scope', 'API key administration requires an administrator');
  }
  if (!caller.credential || caller.credential.kind !== 'bearer'
    || verified.type !== 'jwt' || (verified.kind && verified.kind !== 'user')
    || verified.isServiceCredential === true) {
    throw apiError(403, 'user_token_required', 'API key administration requires a verified user bearer token');
  }
  if (!verified.org) throw apiError(400, 'org_required', 'the caller credential has no organization claim');
  const iam = credentialClient(config, caller.credential).iam;
  const accounts = await iam.listAccounts(verified.org) as Array<{ id: string }>;
  const requested = String(requestedAccount || verified.account || '').trim();
  if (requested && !accounts.some((item) => String(item.id) === requested)) {
    throw apiError(403, 'account_forbidden', 'the requested account is outside this organization');
  }
  const account = requested || (accounts[0]?.id ? String(accounts[0].id) : '');
  if (!account) throw apiError(400, 'account_required', 'no account is available for this organization');
  return { verified, iam, account, accounts, client };
}

function apiKeyView(value: Record<string, any>) {
  return {
    id: String(value.id || ''),
    name: String(value.name || ''),
    prefix: String(value.prefix || value.key_prefix || ''),
    scopes: Array.isArray(value.scopes) ? value.scopes.map(String) : [],
    userId: value.user_id ? String(value.user_id) : null,
    expiresAt: value.expires_at || null,
    revokedAt: value.revoked_at || null,
    lastUsedAt: value.last_used_at || null,
    createdAt: value.created_at || null,
  };
}

export function registerManagementRoutes(app: Express, config: ServiceConfig): void {
  app.get('/v1/capabilities/management/context', handler(async (req, res) => {
    const { caller, principal } = await readContext(req, config);
    const verified = requireAuthenticated(caller);
    const roles = managementRoles(verified);
    const permissions = managementPermissions(verified);
    // Identity enrichment is best-effort and shares the same short-TTL IAM
    // projection cache as organization-admin verification. Authorization
    // still comes only from the credential verified by authenticate().
    const profile: any = await verifiedCallerProfile(config, caller.credential);
    res.setHeader('cache-control', 'no-store');
    res.json({
      user: {
        id: verified.subject,
        kind: verified.kind || verified.type,
        ...(profile?.user?.email || profile?.email ? { email: String(profile?.user?.email || profile?.email) } : {}),
        ...(profile?.user?.displayName || profile?.displayName
          ? { displayName: String(profile?.user?.displayName || profile?.displayName) }
          : {}),
      },
      tenant: verified.tenantKey,
      ...(verified.org ? { org: verified.org } : {}),
      ...(verified.account ? { account: verified.account } : {}),
      roles,
      permissions,
      isOrganizationAdmin: verified.isDxAdmin === true && verified.type === 'jwt' && (!verified.kind || verified.kind === 'user'),
      auth: { kind: verified.type, scopes: verified.scopes },
    });
  }));

  app.get('/v1/capabilities/management/summary', handler(async (req, res) => {
    const { caller, client } = await readContext(req, config);
    const verified = requireAuthenticated(caller);
    const projectedRoles = managementRoles(verified);
    if (projectedRoles.length === 0) {
      throw apiError(403, 'management_forbidden', 'the management console requires a verified management role');
    }
    const base = tenantFilter(verified);
    const statuses = ['draft', 'published', 'revoked'] as const;
    const counts: Record<string, number> = {};
    for (const status of statuses) {
      const where = base ? { and: [base, { status }] } : { status };
      const result = await queryDocuments<DatasetRecord>(client, COLLECTIONS.datasets, { where, limit: 1 });
      counts[status] = result.total;
    }
    const pendingWhere = base
      ? { and: [base, { reviewStatus: 'pending' }] }
      : { reviewStatus: 'pending' };
    const pending = await queryDocuments<DatasetRecord>(client, COLLECTIONS.datasets, {
      where: pendingWhere, limit: 1,
    });
    const datasetSample = await queryDocuments<DatasetRecord>(client, COLLECTIONS.datasets, {
      ...(base ? { where: base } : {}),
      limit: 500,
    });
    const pendingEvents = datasetSample.items.reduce((sum, item) => sum + (item.data.pendingEvents?.length || 0), 0);
    const roles = managementRoles(verified);
    const permissions = managementPermissions(verified);
    const canReadAudit = permissions.includes('audit:read');
    const audit = canReadAudit
      ? await queryDocuments<AuditRecord>(client, COLLECTIONS.audit, {
        ...(base ? { where: base } : {}),
        orderBy: { field: 'at', direction: 'desc' },
        limit: 8,
      })
      : { items: [] as Array<{ data: AuditRecord }> };
    const datasetsSummary = {
      total: counts.draft + counts.published + counts.revoked,
      draft: counts.draft,
      published: counts.published,
      revoked: counts.revoked,
      pendingReview: pending.total,
    };
    const aiTransformation = await buildAiTransformationSummary(client, verified, datasetsSummary, pendingEvents);
    res.setHeader('cache-control', 'no-store');
    res.json({
      generatedAt: new Date().toISOString(),
      datasets: datasetsSummary,
      pendingEvents,
      recentAudit: audit.items.map((item) => item.data),
      roles,
      permissions,
      aiTransformation,
    });
  }));

  app.get('/v1/capabilities/management/settings', handler(async (req, res) => {
    const { caller, client } = await readContext(req, config);
    const verified = requireAuthenticated(caller);
    if (!managementPermissions(verified).includes('settings:read')) {
      throw apiError(403, 'insufficient_scope', 'settings require a manager or administrator role');
    }
    const settings = await loadManagementSettings(client, verified.tenantKey);
    res.setHeader('cache-control', 'no-store');
    res.json({ settings });
  }));

  app.patch('/v1/capabilities/management/settings', handler(async (req, res) => {
    const { caller, client } = await writeContext(req, config);
    const verified = requireAuthenticated(caller);
    if (!isTenantAdmin(verified)) {
      throw apiError(403, 'insufficient_scope', 'only an administrator can change management settings');
    }
    const body = (req.body || {}) as Record<string, unknown>;
    if (typeof body.requireReview !== 'boolean') {
      throw apiError(400, 'invalid_request', 'requireReview must be a boolean');
    }
    const settings = await saveManagementSettings(client, verified.tenantKey, {
      requireReview: body.requireReview,
      updatedBy: verified.subject,
    });
    await recordAudit(client, config, {
      actor: verified.subject,
      tenant: verified.tenantKey,
      action: 'settings.update',
      correlationId: correlationIdOf(req),
      details: { requireReview: settings.requireReview },
    });
    res.json({ settings });
  }));

  app.get('/v1/capabilities/management/api-keys', handler(async (req, res) => {
    const { iam, account, accounts } = await apiKeyManagementContext(req, config, String(req.query.accountId || ''));
    const raw = await iam.listApiKeys(account) as any;
    const rows = Array.isArray(raw) ? raw : (Array.isArray(raw?.items) ? raw.items : []);
    res.setHeader('cache-control', 'no-store');
    res.json({ account, accounts, keys: rows.map(apiKeyView) });
  }));

  app.post('/v1/capabilities/management/api-keys', handler(async (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const { verified, iam, account, client } = await apiKeyManagementContext(req, config, String(body.accountId || ''));
    const name = String(body.name || '').trim();
    if (!name || name.length > 100 || /[<>]/.test(name) || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(name)) {
      throw apiError(400, 'invalid_name', 'name must be 1..100 plain-text characters');
    }
    if (!Array.isArray(body.scopes) || body.scopes.length < 1 || body.scopes.length > 20
      || body.scopes.some((scope) => typeof scope !== 'string' || !/^[A-Za-z0-9_:*.-]{1,80}$/.test(scope))) {
      throw apiError(400, 'invalid_scopes', 'scopes must be 1..20 safe scope strings');
    }
    const scopes = [...new Set(body.scopes as string[])];
    const expiresInSeconds = body.expiresInSeconds === undefined ? 90 * 24 * 60 * 60 : Number(body.expiresInSeconds);
    if (!Number.isInteger(expiresInSeconds) || expiresInSeconds < 3600 || expiresInSeconds > 315360000) {
      throw apiError(400, 'invalid_expiry', 'expiresInSeconds must be an integer from 3600 to 315360000');
    }
    // API-key metadata lives in a Tier-2-owned Base collection. Ensure the
    // collection exists before minting, otherwise IAM would hold a key that DX
    // cannot govern and must immediately revoke.
    await ensureCollections(client);
    const created = await iam.createApiKey(account, name, scopes, { expiresInSeconds }) as any;
    if (!created?.apiKey || !created?.id) {
      throw apiError(502, 'api_key_create_failed', 'the identity provider did not return a complete API key');
    }
    const createdAt = new Date().toISOString();
    const expiresAt = new Date(Date.now() + expiresInSeconds * 1000).toISOString();
    try {
      await client.base.createDocument(COLLECTIONS.workspaceAdminApiKeys, {
        id: String(created.id),
        data: {
          keyId: String(created.id),
          tenant: verified.tenantKey,
          org: verified.org,
          account,
          name,
          scopes,
          createdAt,
          expiresAt,
          revokedAt: null,
        },
      });
    } catch (error) {
      // Never hand out a key that is not governed by the DX registry.
      console.error(`[synapsedx] workspace API-key registry write failed: ${(error as Error).message}`);
      await iam.revokeApiKey(String(created.id)).catch(() => undefined);
      throw apiError(502, 'api_key_create_failed', 'the API key could not be registered for workspace use');
    }
    await recordAudit(client, config, {
      actor: verified.subject,
      tenant: verified.tenantKey,
      action: 'api_keys.create',
      correlationId: correlationIdOf(req),
      details: { account, name, scopes, expiresInSeconds, keyId: created.id || null },
    });
    res.setHeader('cache-control', 'no-store');
    res.status(201).json({
      account,
      key: {
        id: String(created.id || ''),
        apiKey: String(created.apiKey),
        prefix: String(created.prefix || ''),
        name,
        scopes,
        expiresInSeconds,
        warning: 'Save this API key now. It is shown only once.',
      },
    });
  }));

  app.delete('/v1/capabilities/management/api-keys/:keyId', handler(async (req, res) => {
    const keyId = String(req.params.keyId || '');
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(keyId)) throw apiError(400, 'invalid_key_id', 'keyId is invalid');
    const { verified, iam, account, client } = await apiKeyManagementContext(req, config);
    const raw = await iam.listApiKeys(account) as any;
    const rows = Array.isArray(raw) ? raw : (Array.isArray(raw?.items) ? raw.items : []);
    if (!rows.some((item: any) => String(item.id) === keyId)) {
      throw apiError(404, 'api_key_not_found', 'API key was not found in this organization account');
    }
    await iam.revokeApiKey(keyId);
    const governed = await getDocumentOrNull<{ revokedAt: string | null }>(client, COLLECTIONS.workspaceAdminApiKeys, keyId);
    if (governed) {
      await client.base.updateDocument(COLLECTIONS.workspaceAdminApiKeys, keyId, {
        data: { ...governed.data, revokedAt: new Date().toISOString() },
        ifVersion: governed.version,
      });
    }
    await recordAudit(client, config, {
      actor: verified.subject,
      tenant: verified.tenantKey,
      action: 'api_keys.revoke',
      correlationId: correlationIdOf(req),
      details: { account, keyId },
    });
    res.json({ ok: true, id: keyId });
  }));

  app.get('/v1/capabilities/management/team', handler(async (req, res) => {
    const { caller } = await readContext(req, config);
    const verified = requireAuthenticated(caller);
    if (!isTenantAdmin(verified)) throw apiError(403, 'insufficient_scope', 'team administration requires an administrator');
    if (!verified.org) throw apiError(400, 'org_required', 'the caller credential has no organization claim');
    if (caller.credential?.kind !== 'bearer') {
      throw apiError(403, 'user_token_required', 'team administration requires a user bearer token');
    }
    const iam = credentialClient(config, caller.credential).iam;
    const members = await iam.listUsers(verified.org);
    const accounts = await iam.listAccounts(verified.org) as Array<{ id: string; slug?: string; displayName?: string }>;
    const requested = String(req.query.accountId || verified.account || '').trim();
    const account = requested && accounts.some((item: any) => String(item.id) === requested)
      ? requested
      : (accounts[0]?.id ? String(accounts[0].id) : null);
    const roles = account ? await iam.listRoles(account) : [];
    const policies = account ? await iam.listPolicies(account) : [];
    res.setHeader('cache-control', 'no-store');
    res.json({ org: verified.org, account, accounts, members, roles, policies });
  }));

  app.post('/v1/capabilities/management/team/roles', handler(async (req, res) => {
    const { caller, client } = await readContext(req, config);
    const verified = requireAuthenticated(caller);
    if (!isTenantAdmin(verified)) throw apiError(403, 'insufficient_scope', 'team administration requires an administrator');
    if (caller.credential?.kind !== 'bearer') throw apiError(403, 'user_token_required');
    if (!verified.org) throw apiError(400, 'org_required', 'the caller credential has no organization claim');
    const body = (req.body || {}) as Record<string, unknown>;
    const slug = String(body.slug || '').trim().toLowerCase();
    if (!/^[a-z][a-z0-9-]{1,62}$/.test(slug)) {
      throw apiError(400, 'invalid_role_slug', 'role slug must be 2..63 lowercase letters, digits or hyphens');
    }
    const description = body.description === undefined ? '' : String(body.description).slice(0, 300);
    const iam = credentialClient(config, caller.credential).iam;
    const accounts = await iam.listAccounts(verified.org) as Array<{ id: string }>;
    const requested = String(body.accountId || verified.account || '').trim();
    const account = requested && accounts.some((item) => String(item.id) === requested)
      ? requested
      : (accounts[0]?.id ? String(accounts[0].id) : '');
    if (!account) throw apiError(400, 'account_required', 'no account is available for this organization');
    const role = await iam.createRole(account, slug, description);
    await recordAudit(client, config, {
      actor: verified.subject,
      tenant: verified.tenantKey,
      action: 'team.role.create',
      correlationId: correlationIdOf(req),
      details: { account, slug },
    });
    res.status(201).json({ account, role });
  }));

  app.get('/v1/capabilities/management/team/:userId/roles', handler(async (req, res) => {
    const { caller } = await readContext(req, config);
    const verified = requireAuthenticated(caller);
    if (!isTenantAdmin(verified)) throw apiError(403, 'insufficient_scope', 'team administration requires an administrator');
    if (caller.credential?.kind !== 'bearer') throw apiError(403, 'user_token_required');
    const roles = await credentialClient(config, caller.credential).iam.userRoles(String(req.params.userId));
    res.setHeader('cache-control', 'no-store');
    res.json({ userId: String(req.params.userId), roles });
  }));

  app.post('/v1/capabilities/management/team/:userId/roles', handler(async (req, res) => {
    const { caller, client } = await readContext(req, config);
    const verified = requireAuthenticated(caller);
    if (!isTenantAdmin(verified)) throw apiError(403, 'insufficient_scope', 'team administration requires an administrator');
    if (caller.credential?.kind !== 'bearer') throw apiError(403, 'user_token_required');
    const roleId = String((req.body || {}).roleId || '').trim();
    if (!roleId) throw apiError(400, 'field_required', 'roleId is required');
    const result = await credentialClient(config, caller.credential).iam.assignRole(String(req.params.userId), roleId);
    await recordAudit(client, config, {
      actor: verified.subject,
      tenant: verified.tenantKey,
      action: 'team.role.assign',
      correlationId: correlationIdOf(req),
      details: { userId: String(req.params.userId), roleId },
    });
    res.json({ ok: true, result });
  }));

  app.delete('/v1/capabilities/management/team/:userId/roles/:roleId', handler(async (req, res) => {
    const { caller, client } = await readContext(req, config);
    const verified = requireAuthenticated(caller);
    if (!isTenantAdmin(verified)) throw apiError(403, 'insufficient_scope', 'team administration requires an administrator');
    if (caller.credential?.kind !== 'bearer') throw apiError(403, 'user_token_required');
    const result = await credentialClient(config, caller.credential).iam.unassignRole(
      String(req.params.userId),
      String(req.params.roleId),
    );
    await recordAudit(client, config, {
      actor: verified.subject,
      tenant: verified.tenantKey,
      action: 'team.role.unassign',
      correlationId: correlationIdOf(req),
      details: { userId: String(req.params.userId), roleId: String(req.params.roleId) },
    });
    res.json({ ok: true, result });
  }));

  app.get('/v1/capabilities/management/review-queue', handler(async (req, res) => {
    const { caller, client } = await readContext(req, config);
    const verified = requireAuthenticated(caller);
    requireReviewReader(verified);
    const pagination = parsePagination(req, config.maxPageSize);
    const status = stringParam(req.query.status, 32) || 'pending';
    if (!['pending', 'approved', 'rejected', 'all'].includes(status)) {
      throw apiError(400, 'invalid_request', 'status must be pending, approved, rejected or all');
    }
    const base = tenantFilter(verified);
    const where = status === 'all'
      ? base
      : base
        ? { and: [base, { reviewStatus: status }] }
        : { reviewStatus: status };
    const result = await queryDocuments<DatasetRecord>(client, COLLECTIONS.datasets, {
      ...(where ? { where } : {}),
      orderBy: { field: 'updatedAt', direction: 'desc' },
      limit: pagination.limit,
      offset: pagination.offset,
    });
    setPageHeaders(res, {
      total: result.total, limit: pagination.limit, offset: pagination.offset, nextCursor: result.nextCursor,
    });
    res.setHeader('cache-control', 'no-store');
    res.json({
      items: result.items.map((item) => item.data),
      total: result.total,
      limit: pagination.limit,
      offset: pagination.offset,
      nextCursor: result.nextCursor,
    });
  }));

  app.post('/v1/capabilities/management/datasets/:id/submit-review', handler(async (req, res) => {
    const { caller, principal, client } = await writeContext(req, config);
    const verified = requireAuthenticated(caller);
    const id = validateDatasetId(req.params.id);
    const found = await accessibleDataset(client, id, caller, 'write');
    if (!found.data.public) {
      throw apiError(409, 'dataset_not_public', 'only public datasets enter the publication review lane');
    }
    if (found.data.status === 'published') {
      throw apiError(409, 'already_published', 'a published dataset is already visible; revoke it before re-review');
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const version = expectedVersion(req, body);
    requireVersionMatch(version, found.document.version, 'dataset');
    const now = new Date().toISOString();
    const note = reviewBody(req).note;
    const updated: DatasetRecord = {
      ...found.data,
      reviewStatus: 'pending',
      reviewSnapshot: (await reviewProjection(client, found.data)).snapshot,
      reviewSubmittedAt: now,
      reviewSubmittedBy: verified.subject,
      reviewedBy: undefined,
      reviewedAt: undefined,
      reviewNote: note,
      updatedAt: now,
    };
    const saved = await saveDataset(client, updated, found.document.version);
    await recordAudit(client, config, {
      actor: verified.subject,
      tenant: verified.tenantKey,
      action: 'dataset.review.submit',
      datasetId: id,
      correlationId: correlationIdOf(req),
      ...(note ? { details: { note } } : {}),
    });
    res.json(saved.data);
  }));

  app.post('/v1/capabilities/management/datasets/:id/approve', handler(async (req, res) => {
    const context = await loadForReview(req, config, 'read');
    const verified = requireAuthenticated(context.caller);
    requireModerator(verified);
    if (context.dataset.reviewStatus !== 'pending') {
      throw apiError(409, 'review_not_pending', 'this dataset is not awaiting review');
    }
    const submitter = context.dataset.reviewSubmittedBy || context.dataset.owner;
    if (submitter && submitter === verified.subject) {
      throw apiError(403, 'self_approval_forbidden', 'the dataset owner or review submitter cannot approve their own publication');
    }
    const note = reviewBody(req).note;
    requireReviewedSnapshot(context.dataset, (await reviewProjection(context.client, context.dataset)).snapshot);
    const reviewedAt = new Date().toISOString();
    const saved = await saveReview(req, context, {
      reviewStatus: 'approved',
      reviewedBy: verified.subject,
      reviewedAt,
      reviewNote: note,
    });
    await recordAudit(context.client, config, {
      actor: verified.subject,
      tenant: verified.tenantKey,
      action: 'dataset.review.approve',
      datasetId: context.id,
      correlationId: correlationIdOf(req),
      ...(note ? { details: { note } } : {}),
    });
    res.json(saved);
  }));

  app.post('/v1/capabilities/management/datasets/:id/reject', handler(async (req, res) => {
    const context = await loadForReview(req, config, 'read');
    const verified = requireAuthenticated(context.caller);
    requireModerator(verified);
    if (context.dataset.reviewStatus !== 'pending') {
      throw apiError(409, 'review_not_pending', 'this dataset is not awaiting review');
    }
    const submitter = context.dataset.reviewSubmittedBy || context.dataset.owner;
    if (submitter && submitter === verified.subject) {
      throw apiError(403, 'self_approval_forbidden', 'the dataset owner or review submitter cannot approve their own publication');
    }
    const note = requireReviewerNote(reviewBody(req).note, 'reject');
    const reviewedAt = new Date().toISOString();
    const saved = await saveReview(req, context, {
      reviewStatus: 'rejected',
      reviewedBy: verified.subject,
      reviewedAt,
      reviewNote: note,
    });
    await recordAudit(context.client, config, {
      actor: verified.subject,
      tenant: verified.tenantKey,
      action: 'dataset.review.reject',
      datasetId: context.id,
      correlationId: correlationIdOf(req),
      details: { note },
    });
    res.json(saved);
  }));
}
