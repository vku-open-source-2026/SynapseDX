// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import type {
  AiTransformationSummaryDto,
  EvaluatedWorkflowDto,
  ManagementSummaryDto,
} from '../types';

export const WORKFLOW_CATEGORIES = [
  'All',
  'Ticket & Dispatch',
  'Document & OCR',
  'Data & Publication',
  'HITL & EOP',
  'RAG & AI-LCDP',
] as const;

export type WorkflowCategoryFilter = (typeof WORKFLOW_CATEGORIES)[number];

function normalizeWorkflow(wf: EvaluatedWorkflowDto): EvaluatedWorkflowDto {
  const aiPct = Math.max(0, Math.min(80, Math.round(wf.aiPct)));
  const automatedPct = Math.max(0, Math.min(80 - aiPct, Math.round(wf.automatedPct)));
  const hitlPct = Math.max(0, Math.min(100 - aiPct - automatedPct, Math.round(wf.hitlPct)));
  const manualPct = Math.max(0, 100 - aiPct - automatedPct - hitlPct);
  return {
    ...wf,
    aiPct,
    automatedPct,
    hitlPct,
    manualPct,
    effortSavedPct: aiPct + automatedPct,
  };
}

/**
 * Normalizes live backend `aiTransformation` telemetry or derives a
 * deterministic baseline assessment from core summary metrics when optional
 * fields are absent (for older payloads or mocked E2E fixtures).
 */
export function assessWorkflowTransformation(
  summary?: ManagementSummaryDto | null,
): AiTransformationSummaryDto {
  if (summary?.aiTransformation) {
    const raw = summary.aiTransformation;
    const workflows = raw.workflows.map(normalizeWorkflow);
    const eb = raw.effortBreakdown;
    const aiAssistedPct = Math.max(0, Math.min(80, Math.round(eb.aiAssistedPct)));
    const workflowAutoPct = Math.max(0, Math.min(80 - aiAssistedPct, Math.round(eb.workflowAutoPct)));
    const hitlGatePct = Math.max(0, Math.min(100 - aiAssistedPct - workflowAutoPct, Math.round(eb.hitlGatePct)));
    const manualPct = Math.max(0, 100 - aiAssistedPct - workflowAutoPct - hitlGatePct);
    return {
      counts: raw.counts,
      baseline: false,
      effortBreakdown: {
        ...eb,
        aiAssistedPct,
        workflowAutoPct,
        hitlGatePct,
        manualPct,
        estimatedEffortSavedPct: aiAssistedPct + workflowAutoPct,
      },
      workflows,
    };
  }

  const datasets = summary?.datasets ?? {
    total: 0,
    draft: 0,
    published: 0,
    revoked: 0,
    pendingReview: 0,
  };
  const pendingEvents = summary?.pendingEvents ?? 0;
  const recentAuditCount = summary?.recentAudit?.length ?? 0;

  const workflows: EvaluatedWorkflowDto[] = [
    normalizeWorkflow({
      id: 'ticket-dispatch',
      name: 'Ticket, Incident & Field Dispatch',
      category: 'Ticket & Dispatch',
      lanes: ['H', 'D', 'P', 'I'],
      status: recentAuditCount > 0 ? 'active' : 'ready',
      aiPct: 24,
      automatedPct: 26,
      hitlPct: 18,
      manualPct: 32,
      effortSavedPct: 50,
      liveVolumeLabel: `${recentAuditCount} recent operational events tracked`,
      bottleneck: 'Bind intake forms to active workflow artifacts to unlock automatic technician dispatch.',
      aiOpportunity: 'Auto-route incoming tickets via min-cost solver (optimization.assign) and pre-fill technician resolution drafts.',
      href: '/admin/workflows',
    }),
    normalizeWorkflow({
      id: 'ocr-eoffice',
      name: 'Document OCR & e-Office Intake',
      category: 'Document & OCR',
      lanes: ['H', 'I', 'P', 'D'],
      status: 'ready',
      aiPct: 38,
      automatedPct: 16,
      hitlPct: 22,
      manualPct: 24,
      effortSavedPct: 54,
      liveVolumeLabel: 'Tesseract vie+eng extraction queue ready',
      bottleneck: 'Low-confidence extracted fields (<70%) route automatically to human correction.',
      aiOpportunity: 'Tesseract vie+eng auto-extracts high-confidence fields (≥0.70) while gating uncertain fields with HITL.',
      href: '/admin/modules#ocr',
    }),
    normalizeWorkflow({
      id: 'data-publication',
      name: 'Open-Data Contract & NGSI-LD Publication',
      category: 'Data & Publication',
      lanes: ['D', 'P', 'D'],
      status:
        datasets.pendingReview > 0 || pendingEvents > 5
          ? 'needs_attention'
          : datasets.published > 0
            ? 'optimized'
            : 'ready',
      aiPct: 18,
      automatedPct: datasets.published > 0 ? 34 : 26,
      hitlPct: datasets.pendingReview > 0 ? 26 : 20,
      manualPct: datasets.published > 0 ? 22 : 36,
      effortSavedPct: datasets.published > 0 ? 52 : 44,
      liveVolumeLabel: `${datasets.published}/${datasets.total} published · ${datasets.pendingReview} awaiting review`,
      bottleneck:
        datasets.pendingReview > 0
          ? `${datasets.pendingReview} public datasets queued in peer moderation`
          : pendingEvents > 0
            ? `${pendingEvents} outbox events awaiting delivery`
            : 'Dataset contracts and NGSI-LD projections balanced.',
      aiOpportunity: 'Automate PostGIS spatial reindexing, draft-7 schema checks, and quality screening before moderation.',
      href: '/admin/datasets',
    }),
    normalizeWorkflow({
      id: 'hitl-eop',
      name: 'HITL Approvals & Emergency Operations (EOP)',
      category: 'HITL & EOP',
      lanes: ['P', 'I', 'H'],
      status: datasets.pendingReview > 0 ? 'needs_attention' : 'ready',
      aiPct: 22,
      automatedPct: 20,
      hitlPct: 28,
      manualPct: 30,
      effortSavedPct: 42,
      liveVolumeLabel: `${datasets.pendingReview} review gate items in queue`,
      bottleneck: 'High-risk operational decisions enforce separation-of-duties human sign-off.',
      aiOpportunity: 'Synthesize grounded EOP action briefs and risk summaries so approvers decide faster.',
      href: '/admin/approvals',
    }),
    normalizeWorkflow({
      id: 'rag-lcdp',
      name: 'Grounded RAG & AI-LCDP App Delivery',
      category: 'RAG & AI-LCDP',
      lanes: ['H', 'D', 'I'],
      status: 'ready',
      aiPct: 34,
      automatedPct: 22,
      hitlPct: 16,
      manualPct: 28,
      effortSavedPct: 56,
      liveVolumeLabel: 'Citation-enforced RAG & 32-tool MCP Builder ready',
      bottleneck: 'Autonomous agent execution stays gated (501) until Tier-1 inference runtime is configured.',
      aiOpportunity: 'Use the 32-tool MCP Builder to turn business descriptions into governed LCDP workspaces in minutes.',
      href: '/admin/workspaces',
    }),
  ];

  const count = workflows.length;
  const aiAssistedPct = Math.round(workflows.reduce((sum, w) => sum + w.aiPct, 0) / count);
  const workflowAutoPct = Math.round(workflows.reduce((sum, w) => sum + w.automatedPct, 0) / count);
  const hitlGatePct = Math.round(workflows.reduce((sum, w) => sum + w.hitlPct, 0) / count);
  const manualPct = Math.max(0, 100 - aiAssistedPct - workflowAutoPct - hitlGatePct);
  const readinessScore = Math.min(
    100,
    35 + (datasets.total > 0 ? 15 : 0) + (datasets.published > 0 ? 10 : 0) + (recentAuditCount > 0 ? 10 : 0),
  );

  return {
    counts: {
      workflowArtifacts: { total: 0, active: 0, protectedCount: 0, executedCount: 0 },
      processes: {
        publishedForms: 0,
        definedProcesses: 0,
        runningInstances: 0,
        completedInstances: 0,
        scheduledJobs: 0,
      },
      ticketsAndPlans: {
        totalTasks: 0,
        doneTasks: 0,
        inProgressTasks: 0,
        activePlans: 0,
        totalProjects: 0,
      },
      hitl: {
        totalApprovals: 0,
        pendingApprovals: 0,
        decidedApprovals: 0,
        pendingDatasetReviews: datasets.pendingReview,
      },
      intelligence: {
        ocrJobs: 0,
        ocrAutoFields: 0,
        ocrReviewFields: 0,
        ragDocuments: 0,
        ragQueries: 0,
        ragGroundedAnswers: 0,
        registeredAgents: 0,
        agentRuntimeAvailable: false,
      },
      lcdp: { totalPlugins: 0, publishedPlugins: 0, installedPlugins: 0 },
    },
    baseline: true,
    effortBreakdown: {
      aiAssistedPct,
      workflowAutoPct,
      hitlGatePct,
      manualPct,
      estimatedEffortSavedPct: aiAssistedPct + workflowAutoPct,
      readinessScore,
      maturityStage: readinessScore >= 60 ? 'AI-Assisted' : 'Process-Standardized',
    },
    workflows,
  };
}

export function filterEvaluatedWorkflows(
  workflows: EvaluatedWorkflowDto[],
  category: WorkflowCategoryFilter,
): EvaluatedWorkflowDto[] {
  if (category === 'All') return workflows;
  return workflows.filter((workflow) => workflow.category === category);
}
