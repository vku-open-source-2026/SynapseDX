// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC

export interface DatasetDto {
  id: string;
  name?: string;
  slug?: string;
  description?: string;
  entityType?: string;
  para?: 'projects' | 'areas' | 'resources' | 'archive';
  paraOwner?: string;
  license?: string;
  licenseUrl?: string;
  status?: string;
  public?: boolean;
  reviewStatus?: string;
  reviewSubmittedAt?: string;
  reviewNote?: string;
  schemaVersion?: string;
  retentionDays?: number;
  pendingEvents?: unknown[];
  updatedAt?: string;
  version?: number;
}

export interface RecordDto {
  id: string;
  data: Record<string, unknown>;
  version?: number;
  published?: boolean;
  updatedAt?: string;
}

export interface ApprovalDto {
  entityId?: string;
  entityType?: string;
  id: string;
  title: string;
  module: string;
  action: string;
  requester: string;
  requiredApprovals: number;
  status: string;
  decisions?: Array<{ decision: string; note?: string; actor?: string; at?: string }>;
  synchronization?:
    | { status: 'pending'; reason?: 'target_unavailable' | 'target_changed' | 'dependency_unavailable' | 'version_conflict' }
    | { status: 'applied'; appliedAt: string };
  canRetrySync?: boolean;
  createdAt?: string;
  dueAt?: string;
}

export interface AuditEntryDto {
  id: string;
  at: string;
  actor?: string;
  action?: string;
  datasetId?: string;
  recordId?: string;
  correlationId?: string;
}

export interface TeamDto {
  org?: string;
  account?: string;
  accounts?: Array<{ id: string; slug?: string; displayName?: string }>;
  members?: Array<{
    id: string;
    email?: string;
    displayName?: string;
    roles?: Array<{ id?: string; roleId?: string; slug?: string; name?: string } | string>;
  }>;
  roles?: Array<{ id: string; slug?: string; name?: string }>;
  policies?: Array<{ id: string; name?: string }>;
}

export interface EvaluatedWorkflowDto {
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

export interface AiTransformationCountsDto {
  workflowArtifacts: {
    total: number;
    active: number;
    protectedCount: number;
    executedCount: number;
  };
  processes: {
    publishedForms: number;
    definedProcesses: number;
    runningInstances: number;
    completedInstances: number;
    scheduledJobs: number;
  };
  ticketsAndPlans: {
    totalTasks: number;
    doneTasks: number;
    inProgressTasks: number;
    activePlans: number;
    totalProjects: number;
  };
  hitl: {
    totalApprovals: number;
    pendingApprovals: number;
    decidedApprovals: number;
    pendingDatasetReviews: number;
  };
  intelligence: {
    ocrJobs: number;
    ocrAutoFields: number;
    ocrReviewFields: number;
    ragDocuments: number;
    ragQueries: number;
    ragGroundedAnswers: number;
    registeredAgents: number;
    agentRuntimeAvailable: boolean;
  };
  lcdp: {
    totalPlugins: number;
    publishedPlugins: number;
    installedPlugins: number;
  };
}

export interface EffortBreakdownDto {
  aiAssistedPct: number;
  workflowAutoPct: number;
  hitlGatePct: number;
  manualPct: number;
  estimatedEffortSavedPct: number;
  readinessScore: number;
  maturityStage: string;
}

export interface AiTransformationSummaryDto {
  counts: AiTransformationCountsDto;
  effortBreakdown: EffortBreakdownDto;
  workflows: EvaluatedWorkflowDto[];
  /** True when no live backend telemetry exists and the numbers below are
   * deterministic baseline estimates (older payloads / mocked E2E fixtures).
   * UI must badge this so estimates are never read as measured values. */
  baseline?: boolean;
}

export interface ManagementSummaryDto {
  generatedAt?: string;
  datasets: { total: number; draft: number; published: number; revoked: number; pendingReview: number };
  pendingEvents: number;
  recentAudit: AuditEntryDto[];
  roles: string[];
  permissions: string[];
  aiTransformation?: AiTransformationSummaryDto;
}

export interface LoginResponse {
  accessToken?: string;
  access_token?: string;
  refreshToken?: string;
  refresh_token?: string;
}
