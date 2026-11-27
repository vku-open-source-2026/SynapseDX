// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { describe, expect, it } from 'vitest';
import {
  assessWorkflowTransformation,
  filterEvaluatedWorkflows,
} from '../src/lib/workflowAssessment';
import type { ManagementSummaryDto } from '../src/types';

describe('workflowAssessment', () => {
  it('synthesizes deterministic fallback splits summing to 100 when aiTransformation is omitted', () => {
    const summary: ManagementSummaryDto = {
      datasets: { total: 3, draft: 1, published: 1, revoked: 1, pendingReview: 1 },
      pendingEvents: 2,
      recentAudit: [{ id: 'a1', at: '2026-11-28T00:00:00Z', action: 'dataset.review.submit' }],
      roles: ['admin'],
      permissions: ['summary:read'],
    };

    const result = assessWorkflowTransformation(summary);
    expect(result.workflows).toHaveLength(5);
    const eb = result.effortBreakdown;
    expect(eb.aiAssistedPct + eb.workflowAutoPct + eb.hitlGatePct + eb.manualPct).toBe(100);
    expect(eb.estimatedEffortSavedPct).toBe(eb.aiAssistedPct + eb.workflowAutoPct);

    for (const wf of result.workflows) {
      expect(wf.aiPct + wf.automatedPct + wf.hitlPct + wf.manualPct).toBe(100);
      expect(wf.effortSavedPct).toBe(wf.aiPct + wf.automatedPct);
    }

    expect(filterEvaluatedWorkflows(result.workflows, 'All')).toHaveLength(5);
    expect(filterEvaluatedWorkflows(result.workflows, 'Ticket & Dispatch')).toHaveLength(1);
    expect(filterEvaluatedWorkflows(result.workflows, 'Document & OCR')[0]?.id).toBe('ocr-eoffice');
  });

  it('normalizes live backend aiTransformation telemetry consistently', () => {
    const result = assessWorkflowTransformation({
      datasets: { total: 2, draft: 0, published: 2, revoked: 0, pendingReview: 0 },
      pendingEvents: 0,
      recentAudit: [],
      roles: ['admin'],
      permissions: ['summary:read'],
      aiTransformation: {
        counts: {
          workflowArtifacts: { total: 4, active: 3, protectedCount: 3, executedCount: 2 },
          processes: { publishedForms: 2, definedProcesses: 2, runningInstances: 1, completedInstances: 5, scheduledJobs: 1 },
          ticketsAndPlans: { totalTasks: 12, doneTasks: 8, inProgressTasks: 4, activePlans: 1, totalProjects: 2 },
          hitl: { totalApprovals: 6, pendingApprovals: 1, decidedApprovals: 5, pendingDatasetReviews: 0 },
          intelligence: { ocrJobs: 3, ocrAutoFields: 18, ocrReviewFields: 2, ragDocuments: 5, ragQueries: 10, ragGroundedAnswers: 9, registeredAgents: 2, agentRuntimeAvailable: false },
          lcdp: { totalPlugins: 30, publishedPlugins: 30, installedPlugins: 30 },
        },
        effortBreakdown: {
          aiAssistedPct: 36,
          workflowAutoPct: 28,
          hitlGatePct: 18,
          manualPct: 18,
          estimatedEffortSavedPct: 64,
          readinessScore: 100,
          maturityStage: 'H-D-P-I Ready',
        },
        workflows: [
          {
            id: 'ticket-dispatch',
            name: 'Ticket, Incident & Field Dispatch',
            category: 'Ticket & Dispatch',
            lanes: ['H', 'D', 'P', 'I'],
            status: 'optimized',
            aiPct: 30,
            automatedPct: 34,
            hitlPct: 18,
            manualPct: 18,
            effortSavedPct: 64,
            liveVolumeLabel: '12 tasks (8 done)',
            bottleneck: 'Balanced',
            aiOpportunity: 'Solver routing',
            href: '/admin/workflows',
          },
        ],
      },
    });

    expect(result.effortBreakdown.maturityStage).toBe('H-D-P-I Ready');
    expect(result.effortBreakdown.estimatedEffortSavedPct).toBe(64);
    expect(result.counts.lcdp.installedPlugins).toBe(30);
  });
});
