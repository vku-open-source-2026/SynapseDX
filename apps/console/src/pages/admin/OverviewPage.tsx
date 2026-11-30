// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  Boxes,
  BrainCircuit,
  CheckCircle2,
  Database,
  LayoutTemplate,
  RadioTower,
  Scale,
  ShieldCheck,
  Sparkles,
  Users,
  Workflow,
} from 'lucide-react';
import { api, getHealth } from '../../lib/api';
import { can, roleLabel } from '../../lib/rbac';
import { formatNumber, relativeTime } from '../../lib/format';
import {
  assessWorkflowTransformation,
  filterEvaluatedWorkflows,
  WORKFLOW_CATEGORIES,
  type WorkflowCategoryFilter,
} from '../../lib/workflowAssessment';
import { useAuthStore } from '../../stores/authStore';
import {
  Button,
  Card,
  Chip,
  KpiCard,
  Pill,
  TableShell,
  Td,
  Th,
  Thead,
  Tr,
  type PillTone,
} from '../../components/ui';
import type { EvaluatedWorkflowDto, ManagementSummaryDto } from '../../types';

const STATUS_META: Record<EvaluatedWorkflowDto['status'], { label: string; tone: PillTone }> = {
  optimized: { label: 'AI-Optimized', tone: 'ok' },
  active: { label: 'Active Flow', tone: 'ok' },
  ready: { label: 'Ready', tone: 'neutral' },
  needs_attention: { label: 'Needs Attention', tone: 'warn' },
};

export function OverviewPage() {
  const navigate = useNavigate();
  const search = useSearch({ from: '/admin/' }) as unknown as { category?: string };
  const context = useAuthStore((state) => state.context);
  const initialCategory: WorkflowCategoryFilter = (
    search.category && (WORKFLOW_CATEGORIES as readonly string[]).includes(search.category)
      ? search.category
      : 'All'
  ) as WorkflowCategoryFilter;
  const [category, setCategory] = useState<WorkflowCategoryFilter>(initialCategory);
  // Sync ?category= with replace so the filter is shareable; 'All' clears the param.
  const selectCategory = (item: WorkflowCategoryFilter) => {
    setCategory(item);
    const current = search.category ?? 'All';
    if (current === item) return;
    void navigate({
      to: '/admin',
      search: { category: item === 'All' ? undefined : item } as never,
      replace: true,
    });
  };
  // Back/forward restores the filter shown for that URL.
  useEffect(() => {
    const next = search.category ?? 'All';
    if (next !== category && (WORKFLOW_CATEGORIES as readonly string[]).includes(next)) {
      setCategory(next as WorkflowCategoryFilter);
    } else if (!search.category && category !== 'All') {
      setCategory('All');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search.category]);
  const summary = useQuery({
    queryKey: ['management/summary'],
    queryFn: () => api.get<ManagementSummaryDto>('/v1/capabilities/management/summary'),
    retry: false,
  });
  const health = useQuery({
    queryKey: ['health'],
    queryFn: getHealth,
    retry: false,
    staleTime: 30_000,
  });

  if (summary.isError) {
    const message = (summary.error as Error)?.message || 'Could not load the summary.';
    return (
      <Card className="p-6">
        <p className="text-sm font-semibold text-red-700">{message}</p>
        <div className="mt-3 flex gap-2">
          <Button variant="primary" onClick={() => void summary.refetch()}>
            Retry
          </Button>
        </div>
      </Card>
    );
  }

  const data = summary.data;
  const dependencies = health.data?.dependencies ?? [];
  const unhealthy = dependencies.filter((dependency) => dependency.status !== 'ok');
  const metrics = data?.datasets;
  const recentAudit = (data?.recentAudit ?? []).slice(0, 6);
  const canWriteDatasets = can(context, 'datasets:write');

  const assessment = assessWorkflowTransformation(data);
  const { counts, effortBreakdown, workflows } = assessment;
  const visibleWorkflows = filterEvaluatedWorkflows(workflows, category);

  const flowStages = [
    {
      lane: 'H' as const,
      title: 'Human & Teams',
      summary: `${formatNumber(counts.ticketsAndPlans.totalTasks)} tasks · ${formatNumber(counts.ticketsAndPlans.totalProjects)} projects`,
      detail: 'Collaborate in Inbox, PARA Wiki, Kanban boards, and RBAC directories.',
      to: '/admin/modules',
      module: 'inbox',
      cta: 'Open H modules',
      icon: Users,
    },
    {
      lane: 'D' as const,
      title: 'Data & Truth',
      summary: `${formatNumber(metrics?.published ?? 0)}/${formatNumber(metrics?.total ?? 0)} datasets live`,
      detail: 'Normalize contracts, PostGIS geometry, OLAP warehouse, and immutable audit.',
      href: '/admin/datasets',
      cta: 'Manage datasets',
      icon: Database,
    },
    {
      lane: 'P' as const,
      title: 'Process & HITL',
      summary: `${formatNumber(counts.workflowArtifacts.active)} active DAGs · ${formatNumber(counts.hitl.pendingApprovals + (metrics?.pendingReview ?? 0))} gates`,
      detail: 'Standardize forms, pinned Tier-1 DAGs, and separation-of-duties approvals.',
      href: '/admin/approvals',
      cta: 'Review approvals',
      icon: Workflow,
    },
    {
      lane: 'I' as const,
      title: 'Bounded Intelligence',
      summary: `${formatNumber(counts.intelligence.ocrJobs)} OCR · ${formatNumber(counts.intelligence.ragQueries)} RAG · ${formatNumber(counts.lcdp.installedPlugins)} LCDP`,
      detail: 'Accelerate with Tesseract OCR, cited RAG, and the 32-tool MCP Studio.',
      href: '/admin/workspaces',
      cta: 'Open AI Studio',
      icon: BrainCircuit,
    },
  ];

  return (
    <div className="space-y-6">
      <section
        className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-blue-700 via-blue-600 to-cyan-500 p-6 text-white shadow-lg sm:p-8"
        aria-label="Capability overview hero"
      >
        <div className="pointer-events-none absolute -right-10 -top-10 h-56 w-56 rounded-full border border-white/15" />
        <div className="pointer-events-none absolute -right-24 top-16 h-56 w-56 rounded-full border border-white/10" />
        <div className="pointer-events-none absolute -right-28 top-48 h-56 w-56 rounded-full border border-white/5" />
        <div className="relative flex flex-wrap items-center justify-between gap-6">
          <div className="max-w-2xl">
            <p className="text-[11px] font-semibold uppercase tracking-[0.25em] text-cyan-100/90">
              {roleLabel(context).toUpperCase()} WORKSPACE
            </p>
            <h1 className="mt-2 text-2xl font-bold leading-tight tracking-tight sm:text-3xl">
              Govern the capability layer with evidence.
            </h1>
            <p className="mt-2 max-w-xl text-sm leading-6 text-blue-50/90">
              Datasets, records, publication, review and audit are one contract. Every mutation is
              tenant-scoped and recorded in Tier-1.
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              {canWriteDatasets ? (
                <Button
                  variant="primary"
                  className="!bg-white !bg-none !text-blue-800 hover:!bg-blue-50"
                  onClick={() => void navigate({ to: '/admin/datasets', search: { new: '1' } as never })}
                >
                  New dataset <ArrowRight size={16} />
                </Button>
              ) : null}
              <Link to="/admin/modules" search={{ module: undefined }} className="inline-flex items-center gap-1.5 text-sm font-semibold text-white/95 underline-offset-4 hover:underline">
                Explore H-D-P-I flow <ArrowRight size={14} />
              </Link>
              <Link to="/admin/audit" className="inline-flex items-center gap-1.5 text-sm font-semibold text-white/90 underline-offset-4 hover:underline">
                Open audit trail <ArrowRight size={14} />
              </Link>
            </div>
          </div>
          <div className="hidden h-28 w-28 shrink-0 items-center justify-center rounded-3xl border border-white/25 bg-white/10 backdrop-blur md:flex">
            <Boxes size={64} strokeWidth={1.4} className="text-white/90" />
          </div>
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Key metrics">
        <KpiCard label="Datasets" value={formatNumber(metrics?.total)} icon={<Database size={18} />} hint="Registered" />
        <KpiCard label="Published" value={formatNumber(metrics?.published)} icon={<CheckCircle2 size={18} />} hint="Live on the public projection" />
        <KpiCard label="Awaiting review" value={formatNumber(metrics?.pendingReview)} icon={<Scale size={18} />} hint="Moderator queue" />
        <KpiCard
          label="Tier chain"
          value={unhealthy.length ? 'Degraded' : 'Connected'}
          icon={<RadioTower size={18} />}
          hint={unhealthy.length ? `${unhealthy.length} dependencies need attention` : 'Tier chain healthy'}
        />
      </section>

      <section aria-label="H-D-P-I UX flow navigator">
        <Card className="p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-indigo-600 dark:text-indigo-400">
                End-to-End UX Flow · H → D → P → I
              </p>
              <h2 className="mt-0.5 text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
                Guided DX-OS Operational Flow
              </h2>
            </div>
            <Link
              to="/admin/modules"
              search={{ module: undefined }}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:text-blue-600 dark:text-sky-300"
            >
              Open full capability catalog <ArrowRight size={13} />
            </Link>
          </div>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            {flowStages.map((stage, index) => {
              const Icon = stage.icon;
              return (
                <div
                  key={stage.lane}
                  className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-4 transition hover:border-indigo-300 dark:border-[#1f2c40] dark:bg-[#142136]"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-xs font-bold text-indigo-700 dark:text-indigo-300">
                        <span className="flex h-6 w-6 items-center justify-center rounded-md bg-indigo-100 dark:bg-indigo-950">
                          {stage.lane}
                        </span>
                        {stage.title}
                      </span>
                      <Icon size={16} className="text-slate-400" aria-hidden="true" />
                    </div>
                    <p className="mt-2.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {stage.summary}
                    </p>
                    <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">
                      {stage.detail}
                    </p>
                  </div>
                  <div className="mt-3 flex items-center justify-between border-t border-slate-200/80 pt-2.5 dark:border-[#1f2c40]">
                    <span className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
                      Step {index + 1} of 4
                    </span>
                    {'module' in stage && stage.module ? (
                      <Link
                        to={stage.to}
                        search={{ module: stage.module }}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:text-blue-600 dark:text-sky-300"
                      >
                        {stage.cta} <ArrowRight size={12} />
                      </Link>
                    ) : (
                      <a
                        href={stage.href}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:text-blue-600 dark:text-sky-300"
                      >
                        {stage.cta} <ArrowRight size={12} />
                      </a>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      </section>

      <section aria-label="AI transformation and workflow effort evaluation" className="space-y-4">
        <Card className="p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4 dark:border-[#1f2c40]">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-indigo-600 dark:text-indigo-400">
                AI Transformation &amp; Effort Assessment
              </p>
              <h2 className="mt-0.5 text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
                Workflow Evaluation &amp; Effort Allocation
              </h2>
              <p className="mt-1 max-w-3xl text-xs leading-5 text-slate-500 dark:text-slate-400">
                Evaluates ticket, OCR, data-publication, HITL EOP, and RAG/LCDP workflows by separating
                AI-assisted extraction, deterministic DAG automation, intentional HITL safety gates, and remaining manual effort.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Pill tone={effortBreakdown.readinessScore >= 60 ? 'ok' : 'neutral'}>
                {effortBreakdown.maturityStage} · {effortBreakdown.readinessScore}/100
              </Pill>
              {assessment.baseline ? (
                <span title="No live backend telemetry — these percentages are deterministic baseline estimates, not measured values">
                  <Pill tone="warn">
                    Baseline estimates
                  </Pill>
                </span>
              ) : null}
            </div>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-[#1f2c40] dark:bg-[#142136]">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                <span>AI + Automation Effort Saved</span>
                <Sparkles size={15} className="text-indigo-500" aria-hidden="true" />
              </div>
              <p className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {effortBreakdown.estimatedEffortSavedPct}%
              </p>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                {effortBreakdown.aiAssistedPct}% AI-assisted + {effortBreakdown.workflowAutoPct}% DAG automated
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-[#1f2c40] dark:bg-[#142136]">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                <span>DX-OS AI Readiness</span>
                <BrainCircuit size={15} className="text-cyan-600" aria-hidden="true" />
              </div>
              <p className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {effortBreakdown.readinessScore}/100
              </p>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Stage: {effortBreakdown.maturityStage}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-[#1f2c40] dark:bg-[#142136]">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                <span>Workflows &amp; LCDP Apps</span>
                <LayoutTemplate size={15} className="text-teal-600" aria-hidden="true" />
              </div>
              <p className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {formatNumber(counts.workflowArtifacts.active)} / {formatNumber(counts.lcdp.installedPlugins)}
              </p>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                {formatNumber(counts.workflowArtifacts.protectedCount)} protected DAGs · {formatNumber(counts.lcdp.publishedPlugins)} published pages
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-[#1f2c40] dark:bg-[#142136]">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                <span>HITL Safety Coverage</span>
                <ShieldCheck size={15} className="text-amber-600" aria-hidden="true" />
              </div>
              <p className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {effortBreakdown.hitlGatePct}% gated
              </p>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                {counts.intelligence.agentRuntimeAvailable
                  ? 'Agent runtime active with HITL gates'
                  : 'Agent autonomous run gated (501); HITL active'}
              </p>
            </div>
          </div>

          <div className="mt-5 rounded-xl border border-slate-200 p-4 dark:border-[#1f2c40]">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                Aggregate Effort Breakdown (100% of operational load)
              </span>
              <span className="text-slate-500 dark:text-slate-400">
                HITL gates are intentional accountability checkpoints, not manual waste.
              </span>
            </div>
            <div
              role="img"
              aria-label={`Effort allocation: ${effortBreakdown.aiAssistedPct}% AI-assisted, ${effortBreakdown.workflowAutoPct}% workflow automated, ${effortBreakdown.hitlGatePct}% HITL governed, ${effortBreakdown.manualPct}% manual`}
              className="mt-3 flex h-4 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
            >
              <div
                className="bg-indigo-600"
                style={{ width: `${effortBreakdown.aiAssistedPct}%` }}
                title={`AI-Assisted: ${effortBreakdown.aiAssistedPct}%`}
              />
              <div
                className="bg-cyan-500"
                style={{ width: `${effortBreakdown.workflowAutoPct}%` }}
                title={`Workflow DAG Automated: ${effortBreakdown.workflowAutoPct}%`}
              />
              <div
                className="bg-amber-500"
                style={{ width: `${effortBreakdown.hitlGatePct}%` }}
                title={`HITL Governed: ${effortBreakdown.hitlGatePct}%`}
              />
              <div
                className="bg-slate-400 dark:bg-slate-600"
                style={{ width: `${effortBreakdown.manualPct}%` }}
                title={`Manual Human: ${effortBreakdown.manualPct}%`}
              />
            </div>
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-xs text-slate-600 dark:text-slate-300">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-indigo-600" />
                AI-Assisted ({effortBreakdown.aiAssistedPct}%)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-cyan-500" />
                Workflow DAG Automated ({effortBreakdown.workflowAutoPct}%)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
                HITL Governed ({effortBreakdown.hitlGatePct}%)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-slate-400 dark:bg-slate-600" />
                Manual Human ({effortBreakdown.manualPct}%)
              </span>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-2" role="tablist" aria-label="Workflow categories">
            {WORKFLOW_CATEGORIES.map((item) => {
              const selected = category === item;
              return (
                <button
                  key={item}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => selectCategory(item)}
                  className={
                    selected
                      ? 'rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white'
                      : 'rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-[#26354d] dark:bg-[#142136] dark:text-slate-300 dark:hover:bg-[#1a2840]'
                  }
                >
                  {item === 'All' ? `All workflows (${workflows.length})` : item}
                </button>
              );
            })}
          </div>

          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            {visibleWorkflows.map((wf) => {
              const statusMeta = STATUS_META[wf.status];
              return (
                <div
                  key={wf.id}
                  className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#1f2c40] dark:bg-[#0d1626]"
                >
                  <div>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {wf.lanes.map((lane, idx) => (
                            <span
                              key={`${wf.id}-${lane}-${idx}`}
                              className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300"
                            >
                              {lane}
                            </span>
                          ))}
                          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            {wf.category}
                          </span>
                        </div>
                        <h3 className="mt-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {wf.name}
                        </h3>
                      </div>
                      <Pill tone={statusMeta.tone}>{statusMeta.label}</Pill>
                    </div>

                    <div className="mt-3">
                      <div className="mb-1 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                        <span>Effort saved: {wf.effortSavedPct}% (AI {wf.aiPct}% + DAG {wf.automatedPct}%)</span>
                        <span>HITL {wf.hitlPct}% · Manual {wf.manualPct}%</span>
                      </div>
                      <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <div className="bg-indigo-600" style={{ width: `${wf.aiPct}%` }} />
                        <div className="bg-cyan-500" style={{ width: `${wf.automatedPct}%` }} />
                        <div className="bg-amber-500" style={{ width: `${wf.hitlPct}%` }} />
                        <div className="bg-slate-400 dark:bg-slate-600" style={{ width: `${wf.manualPct}%` }} />
                      </div>
                    </div>

                    <p className="mt-3 text-xs font-medium text-slate-700 dark:text-slate-200">
                      Live volume: <span className="font-normal text-slate-500 dark:text-slate-400">{wf.liveVolumeLabel}</span>
                    </p>
                    <p className="mt-1 text-xs leading-5 text-slate-600 dark:text-slate-300">
                      <strong className="font-semibold">Diagnosis:</strong> {wf.bottleneck}
                    </p>
                    <p className="mt-1 text-xs leading-5 text-indigo-700 dark:text-indigo-300">
                      <strong className="font-semibold">AI upgrade:</strong> {wf.aiOpportunity}
                    </p>
                  </div>

                  <div className="mt-3 flex items-center justify-end border-t border-slate-100 pt-2.5 dark:border-[#1f2c40]">
                    <a
                      href={wf.href}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:text-blue-600 dark:text-sky-300"
                    >
                      Open workflow lane <ArrowRight size={12} />
                    </a>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <Card>
          <div className="border-b border-slate-100 px-5 py-4 dark:border-[#1f2c40]">
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-400">Tenant context</p>
            <h2 className="mt-0.5 text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              {data?.roles?.join(' · ') || 'No role'}
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Tenant <code className="rounded bg-slate-100 px-1 dark:bg-slate-800">{context?.tenant || '—'}</code> · account{' '}
              <code className="rounded bg-slate-100 px-1 dark:bg-slate-800">{context?.account || '—'}</code>
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5 px-5 py-4">
            {(data?.permissions ?? []).slice(0, 10).map((permission) => (
              <Chip key={permission}>{permission}</Chip>
            ))}
            {!data?.permissions?.length ? <p className="text-sm text-slate-500 dark:text-slate-400">No permissions projected.</p> : null}
          </div>
        </Card>

        <Card className="flex flex-col">
          <div className="border-b border-slate-100 px-5 py-4 dark:border-[#1f2c40]">
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-400">Outbox</p>
            <h2 className="mt-0.5 text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              {formatNumber(data?.pendingEvents ?? 0)} pending event{data?.pendingEvents === 1 ? '' : 's'}
            </h2>
            <p className="mt-1 text-sm leading-6 text-slate-500 dark:text-slate-400">
              Queue delivery is at-least-once. Pending items stay in the dataset outbox and can be replayed by an operator.
            </p>
          </div>
          <div className="mt-auto px-5 py-4">
            <Link to="/admin/events" className="inline-flex items-center gap-1.5 text-sm font-semibold text-blue-700 hover:text-blue-600 dark:text-sky-300">
              Inspect event feed <ArrowRight size={14} />
            </Link>
          </div>
        </Card>
      </section>

      <Card>
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4 dark:border-[#1f2c40]">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-400">Recent mutations</p>
            <h2 className="mt-0.5 text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">Audit trail</h2>
          </div>
          <Link to="/admin/audit" className="text-sm font-semibold text-blue-700 hover:text-blue-600 dark:text-sky-300">
            View all →
          </Link>
        </div>
        {recentAudit.length === 0 ? (
          <p className="px-5 py-6 text-sm text-slate-500 dark:text-slate-400">No mutations recorded yet.</p>
        ) : (
          <TableShell>
            <Thead>
              <Th>When</Th>
              <Th>Actor</Th>
              <Th>Action</Th>
              <Th>Dataset</Th>
            </Thead>
            <tbody>
              {recentAudit.map((item) => (
                <Tr key={item.id}>
                  <Td className="font-mono text-xs text-slate-500 dark:text-slate-400">{relativeTime(item.at)}</Td>
                  <Td>{item.actor || '—'}</Td>
                  <Td>
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      {item.action || '—'}
                    </span>
                  </Td>
                  <Td className="font-mono text-xs">{item.datasetId || '—'}</Td>
                </Tr>
              ))}
            </tbody>
          </TableShell>
        )}
      </Card>
    </div>
  );
}
