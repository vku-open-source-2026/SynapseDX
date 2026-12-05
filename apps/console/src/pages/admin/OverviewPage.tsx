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
import { formatApiError } from '../../lib/httpClient';
import { useAdminT } from '../../lib/i18n-context';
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
  Skeleton,
  TableShell,
  Td,
  Th,
  Thead,
  Tr,
  type PillTone,
} from '../../components/ui';
import type { EvaluatedWorkflowDto, ManagementSummaryDto } from '../../types';

const STATUS_META: Record<EvaluatedWorkflowDto['status'], { labelVi: string; labelEn: string; tone: PillTone }> = {
  optimized: { labelVi: 'Tối ưu AI', labelEn: 'AI-Optimized', tone: 'ok' },
  active: { labelVi: 'Luồng hoạt động', labelEn: 'Active Flow', tone: 'ok' },
  ready: { labelVi: 'Sẵn sàng', labelEn: 'Ready', tone: 'neutral' },
  needs_attention: { labelVi: 'Cần chú ý', labelEn: 'Needs Attention', tone: 'warn' },
};

export function OverviewPage() {
  const navigate = useNavigate();
  const t = useAdminT();
  const search = useSearch({ from: '/admin/' }) as unknown as { category?: string };
  const context = useAuthStore((state) => state.context);
  const initialCategory: WorkflowCategoryFilter = (
    search.category && (WORKFLOW_CATEGORIES as readonly string[]).includes(search.category)
      ? search.category
      : 'All'
  ) as WorkflowCategoryFilter;
  const [category, setCategory] = useState<WorkflowCategoryFilter>(initialCategory);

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
    return (
      <Card className="p-6">
        <p role="alert" className="text-sm font-semibold text-red-700 dark:text-red-300">
          {formatApiError(summary.error, t('Không tải được tổng quan.', 'Could not load the summary.'))}
        </p>
        <div className="mt-3 flex gap-2">
          <Button variant="primary" onClick={() => void summary.refetch()}>
            {t('Thử lại', 'Retry')}
          </Button>
        </div>
      </Card>
    );
  }

  const loadingSummary = summary.isLoading;
  const data = summary.data;
  const dependencies = health.data?.dependencies ?? [];
  const unhealthy = dependencies.filter((dependency) => dependency.status !== 'ok');
  const metrics = data?.datasets;
  const recentAudit = (data?.recentAudit ?? []).slice(0, 6);
  const canWriteDatasets = can(context, 'datasets:write');

  const assessment = assessWorkflowTransformation(data);
  const { counts, effortBreakdown, workflows } = assessment;
  const visibleWorkflows = filterEvaluatedWorkflows(workflows, category);

  const healthCardValue = health.isLoading
    ? t('Đang kiểm tra…', 'Checking…')
    : health.isError
      ? t('Không kết nối được', 'Unreachable')
      : unhealthy.length > 0 || health.data?.status !== 'ok'
        ? t('Gián đoạn', 'Degraded')
        : t('Đã kết nối', 'Connected');

  const healthCardHint = health.isLoading
    ? t('Đang kiểm tra phụ thuộc…', 'Checking dependencies…')
    : health.isError
      ? t('Không thể kiểm tra /health', 'Could not reach /health')
      : unhealthy.length > 0
        ? t(`${unhealthy.length} dịch vụ cần kiểm tra`, `${unhealthy.length} dependencies need attention`)
        : t('Hệ thống hoạt động bình thường', 'Service health is normal');

  const flowStages = [
    {
      lane: 'H' as const,
      title: t('Con người & Nhóm', 'Human & Teams'),
      summary: loadingSummary
        ? '…'
        : `${formatNumber(counts.ticketsAndPlans.totalTasks)} ${t('tác vụ', 'tasks')} · ${formatNumber(counts.ticketsAndPlans.totalProjects)} ${t('dự án', 'projects')}`,
      detail: t(
        'Cộng tác qua Hộp thư, Wiki PARA, bảng Kanban và danh bạ phân quyền.',
        'Collaborate in Inbox, PARA Wiki, Kanban boards, and RBAC directories.',
      ),
      to: '/admin/modules' as const,
      module: 'inbox',
      cta: t('Mở phân hệ H', 'Open H modules'),
      icon: Users,
    },
    {
      lane: 'P' as const,
      title: t('Quy trình & Phê duyệt', 'Process & HITL'),
      summary: loadingSummary
        ? '…'
        : `${formatNumber(counts.workflowArtifacts.active)} ${t('quy trình chạy', 'active workflows')} · ${formatNumber(counts.hitl.pendingApprovals + (metrics?.pendingReview ?? 0))} ${t('chờ duyệt', 'gates')}`,
      detail: t(
        'Chuẩn hóa biểu mẫu Poka-Yoke, quy trình tự động hóa và kiểm soát phê duyệt đa cấp.',
        'Standardize Poka-Yoke forms, pinned workflows, and separation-of-duties approvals.',
      ),
      to: '/admin/approvals' as const,
      cta: t('Xem phê duyệt', 'Review approvals'),
      icon: Workflow,
    },
    {
      lane: 'D' as const,
      title: t('Dữ liệu & Chuẩn hóa', 'Data & Truth'),
      summary: loadingSummary
        ? '…'
        : `${formatNumber(metrics?.published ?? 0)}/${formatNumber(metrics?.total ?? 0)} ${t('bộ dữ liệu công khai', 'datasets live')}`,
      detail: t(
        'Chuẩn hóa schema PK/FK, WebGIS PostGIS, Executive DSS và sổ cái kiểm toán băm chuỗi.',
        'Normalize PK/FK contracts, PostGIS geometry, Executive DSS, and hash-chain cold vault.',
      ),
      to: '/admin/datasets' as const,
      cta: t('Quản lý bộ dữ liệu', 'Manage datasets'),
      icon: Database,
    },
    {
      lane: 'I' as const,
      title: t('Trí tuệ có kiểm soát', 'Bounded Intelligence'),
      summary: loadingSummary
        ? '…'
        : `${formatNumber(counts.intelligence.ocrJobs)} OCR · ${formatNumber(counts.intelligence.ragQueries)} RAG · ${formatNumber(counts.lcdp.installedPlugins)} Studio`,
      detail: t(
        'Tăng tốc với OCR tiếng Việt, trợ lý RAG có trích dẫn và Workspace Studio.',
        'Accelerate with Tesseract OCR, cited RAG, and Workspace Studio.',
      ),
      to: '/admin/workspaces' as const,
      cta: t('Mở Workspace Studio', 'Open Studio'),
      icon: BrainCircuit,
    },
  ];

  return (
    <div className="space-y-6">
      <section
        className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-blue-700 via-blue-600 to-cyan-500 p-6 text-white shadow-lg sm:p-8"
        aria-label={t('Tổng quan vận hành', 'Capability overview hero')}
      >
        <div className="pointer-events-none absolute -right-10 -top-10 h-56 w-56 rounded-full border border-white/15" />
        <div className="pointer-events-none absolute -right-24 top-16 h-56 w-56 rounded-full border border-white/10" />
        <div className="pointer-events-none absolute -right-28 top-48 h-56 w-56 rounded-full border border-white/5" />
        <div className="relative flex flex-wrap items-center justify-between gap-6">
          <div className="max-w-2xl">
            <p className="text-[11px] font-semibold uppercase tracking-[0.25em] text-cyan-100/90">
              {roleLabel(context).toUpperCase()} WORKSPACE
            </p>
            <h2 className="mt-2 text-2xl font-bold leading-tight tracking-tight sm:text-3xl">
              {t('Vận hành lớp năng lực dựa trên bằng chứng.', 'Govern the capability layer with evidence.')}
            </h2>
            <p className="mt-2 max-w-xl text-sm leading-6 text-blue-50/90">
              {t(
                'Bộ dữ liệu, bản ghi, xuất bản, kiểm duyệt và kiểm toán cùng chia sẻ một chuẩn thống nhất theo từng tổ chức.',
                'Datasets, records, publication, review and audit are one contract. Every mutation is tenant-scoped and recorded.',
              )}
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              {canWriteDatasets ? (
                <Button
                  variant="ghost"
                  className="border-white/30 bg-white text-blue-800 hover:bg-blue-50 dark:border-white/30 dark:bg-white dark:text-blue-800 dark:hover:bg-blue-50"
                  onClick={() => void navigate({ to: '/admin/datasets', search: { new: '1' } as never })}
                >
                  {t('Tạo bộ dữ liệu', 'New dataset')} <ArrowRight size={16} aria-hidden="true" />
                </Button>
              ) : null}
              <Link
                to="/admin/modules"
                search={{ module: undefined }}
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-white/95 underline-offset-4 hover:underline"
              >
                {t('Khám phá luồng H-P-D-I', 'Explore H-P-D-I flow')} <ArrowRight size={14} aria-hidden="true" />
              </Link>
              <Link
                to="/admin/modules"
                search={{ module: undefined }}
                hash="reports"
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-white/95 underline-offset-4 hover:underline"
              >
                {t('Mở Bảng điều khiển DSS', 'Open Executive DSS')} <ArrowRight size={14} aria-hidden="true" />
              </Link>
              <Link
                to="/admin/audit"
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-white/90 underline-offset-4 hover:underline"
              >
                {t('Mở nhật ký kiểm toán', 'Open audit trail')} <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </div>
          </div>
          <div className="hidden h-28 w-28 shrink-0 items-center justify-center rounded-3xl border border-white/25 bg-white/10 backdrop-blur md:flex">
            <Boxes size={64} strokeWidth={1.4} className="text-white/90" aria-hidden="true" />
          </div>
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label={t('Chỉ số chính', 'Key metrics')}>
        {loadingSummary ? (
          Array.from({ length: 4 }).map((_, idx) => <Skeleton key={idx} className="h-24 w-full" />)
        ) : (
          <>
            <KpiCard label={t('Bộ dữ liệu', 'Datasets')} value={formatNumber(metrics?.total)} icon={<Database size={18} aria-hidden="true" />} hint={t('Đã đăng ký', 'Registered')} />
            <KpiCard label={t('Đã xuất bản', 'Published')} value={formatNumber(metrics?.published)} icon={<CheckCircle2 size={18} aria-hidden="true" />} hint={t('Đang hiển thị công khai', 'Live on the public projection')} />
            <KpiCard label={t('Chờ kiểm duyệt', 'Awaiting review')} value={formatNumber(metrics?.pendingReview)} icon={<Scale size={18} aria-hidden="true" />} hint={t('Hàng đợi kiểm duyệt', 'Moderator queue')} />
            <KpiCard
              label={t('Trạng thái dịch vụ', 'Service health')}
              value={healthCardValue}
              icon={<RadioTower size={18} aria-hidden="true" />}
              hint={healthCardHint}
            />
          </>
        )}
      </section>

      <section aria-label={t('Điều hướng luồng vận hành H-P-D-I', 'H-P-D-I UX flow navigator')}>
        <Card className="p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-dx-accent">
                {t('Luồng vận hành · H → P → D → I', 'Operations Flow · H → P → D → I')}
              </p>
              <h2 className="mt-0.5 text-lg font-semibold tracking-tight text-dx-fg">
                {t('Điều hướng theo 4 trụ cột năng lực', 'Guided Operational Flow')}
              </h2>
            </div>
            <Link
              to="/admin/modules"
              search={{ module: undefined }}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-dx-accent hover:underline"
            >
              {t('Mở toàn bộ danh mục phân hệ', 'Open full capability catalog')} <ArrowRight size={13} aria-hidden="true" />
            </Link>
          </div>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            {flowStages.map((stage, index) => {
              const Icon = stage.icon;
              return (
                <div
                  key={stage.lane}
                  className="flex flex-col justify-between rounded-xl border border-dx-line bg-dx-subtle/70 p-4 transition hover:border-dx-accent/50"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-xs font-bold text-dx-accent">
                        <span className="flex h-6 w-6 items-center justify-center rounded-md bg-blue-100 text-blue-700 dark:bg-sky-950 dark:text-sky-300">
                          {stage.lane}
                        </span>
                        {stage.title}
                      </span>
                      <Icon size={16} className="text-dx-muted" aria-hidden="true" />
                    </div>
                    <p className="mt-2.5 text-sm font-semibold text-dx-fg">
                      {stage.summary}
                    </p>
                    <p className="mt-1 text-xs leading-5 text-dx-muted">
                      {stage.detail}
                    </p>
                  </div>
                  <div className="mt-3 flex items-center justify-between border-t border-dx-line pt-2.5">
                    <span className="text-[10px] font-medium uppercase tracking-wider text-dx-muted">
                      {t(`Bước ${index + 1} / 4`, `Step ${index + 1} of 4`)}
                    </span>
                    {'module' in stage && stage.module ? (
                      <Link
                        to={stage.to}
                        search={{ module: stage.module }}
                        className="inline-flex min-h-7 items-center gap-1 text-xs font-semibold text-dx-accent hover:underline"
                      >
                        {stage.cta} <ArrowRight size={12} aria-hidden="true" />
                      </Link>
                    ) : (
                      <Link
                        to={stage.to}
                        className="inline-flex min-h-7 items-center gap-1 text-xs font-semibold text-dx-accent hover:underline"
                      >
                        {stage.cta} <ArrowRight size={12} aria-hidden="true" />
                      </Link>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      </section>

      <section aria-label={t('Đánh giá mức độ tự động hóa quy trình', 'AI transformation and workflow effort evaluation')} className="space-y-4">
        <Card className="p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-dx-line pb-4">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-dx-accent">
                {t('Tự động hóa & Phân bổ công sức', 'Automation & Effort Assessment')}
              </p>
              <h2 className="mt-0.5 text-lg font-semibold tracking-tight text-dx-fg">
                {t('Đánh giá quy trình & Mức sẵn sàng AI', 'Workflow Evaluation & Effort Allocation')}
              </h2>
              <p className="mt-1 max-w-3xl text-xs leading-5 text-dx-muted">
                {t(
                  'Tách bạch phần hỗ trợ AI, quy trình tự động hóa, điểm kiểm soát phê duyệt con người (HITL) và thao tác thủ công.',
                  'Separates AI-assisted extraction, automated workflows, intentional human approval gates, and remaining manual effort.',
                )}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Pill tone={effortBreakdown.readinessScore >= 60 ? 'ok' : 'neutral'}>
                {effortBreakdown.maturityStage} · {effortBreakdown.readinessScore}/100
              </Pill>
              {assessment.baseline ? (
                <Pill tone="warn">
                  {t('Ước lượng chuẩn', 'Baseline estimates')}
                </Pill>
              ) : null}
            </div>
          </div>

          {assessment.baseline ? (
            <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              {t(
                'Chưa có số liệu đo lường trực tiếp từ server — các tỷ lệ bên dưới là ước lượng chuẩn để tham chiếu.',
                'Live telemetry is not yet available — percentages below are deterministic baseline estimates rather than measured runtime values.',
              )}
            </p>
          ) : null}

          <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-xl border border-dx-line bg-dx-subtle/70 p-4">
              <div className="flex items-center justify-between text-xs font-medium text-dx-muted">
                <span>{t('Công sức tiết kiệm (AI + Tự động)', 'AI + Automation Effort Saved')}</span>
                <Sparkles size={15} className="text-dx-accent" aria-hidden="true" />
              </div>
              <p className="mt-1.5 text-2xl font-bold tabular-nums text-dx-fg">
                {effortBreakdown.estimatedEffortSavedPct}%
              </p>
              <p className="mt-1 text-[11px] text-dx-muted">
                {effortBreakdown.aiAssistedPct}% AI + {effortBreakdown.workflowAutoPct}% {t('tự động hóa', 'automated')}
              </p>
            </div>

            <div className="rounded-xl border border-dx-line bg-dx-subtle/70 p-4">
              <div className="flex items-center justify-between text-xs font-medium text-dx-muted">
                <span>{t('Mức sẵn sàng AI', 'AI Readiness Score')}</span>
                <BrainCircuit size={15} className="text-cyan-600 dark:text-cyan-400" aria-hidden="true" />
              </div>
              <p className="mt-1.5 text-2xl font-bold tabular-nums text-dx-fg">
                {effortBreakdown.readinessScore}/100
              </p>
              <p className="mt-1 text-[11px] text-dx-muted">
                {t('Giai đoạn', 'Stage')}: {effortBreakdown.maturityStage}
              </p>
            </div>

            <div className="rounded-xl border border-dx-line bg-dx-subtle/70 p-4">
              <div className="flex items-center justify-between text-xs font-medium text-dx-muted">
                <span>{t('Quy trình & Trang Workspace', 'Workflows & Workspace Apps')}</span>
                <LayoutTemplate size={15} className="text-teal-600 dark:text-teal-400" aria-hidden="true" />
              </div>
              <p className="mt-1.5 text-2xl font-bold tabular-nums text-dx-fg">
                {loadingSummary ? '…' : `${formatNumber(counts.workflowArtifacts.active)} / ${formatNumber(counts.lcdp.installedPlugins)}`}
              </p>
              <p className="mt-1 text-[11px] text-dx-muted">
                {formatNumber(counts.workflowArtifacts.protectedCount)} {t('quy trình bảo vệ', 'protected workflows')} · {formatNumber(counts.lcdp.publishedPlugins)} {t('trang xuất bản', 'published pages')}
              </p>
            </div>

            <div className="rounded-xl border border-dx-line bg-dx-subtle/70 p-4">
              <div className="flex items-center justify-between text-xs font-medium text-dx-muted">
                <span>{t('Độ phủ kiểm soát con người', 'Human Approval Coverage')}</span>
                <ShieldCheck size={15} className="text-amber-600 dark:text-amber-400" aria-hidden="true" />
              </div>
              <p className="mt-1.5 text-2xl font-bold tabular-nums text-dx-fg">
                {effortBreakdown.hitlGatePct}% {t('có rào chắn', 'gated')}
              </p>
              <p className="mt-1 text-[11px] text-dx-muted">
                {counts.intelligence.agentRuntimeAvailable
                  ? t('Tác tử AI hoạt động kèm duyệt con người', 'Agent runtime active with human gates')
                  : t('Chạy tự động đang tắt; phê duyệt con người đang bật', 'Automated runs disabled; human review active')}
              </p>
            </div>
          </div>

          <div className="mt-5 rounded-xl border border-dx-line p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-dx-fg">
                {t('Phân bổ tổng công sức vận hành (100%)', 'Aggregate Effort Breakdown (100% of operational load)')}
              </span>
              <span className="text-dx-muted">
                {t(
                  'Điểm kiểm soát phê duyệt là bước đảm bảo trách nhiệm có chủ đích.',
                  'Approval gates are intentional accountability checkpoints, not manual waste.',
                )}
              </span>
            </div>
            <div
              role="img"
              aria-label={`Effort allocation: ${effortBreakdown.aiAssistedPct}% AI-assisted, ${effortBreakdown.workflowAutoPct}% workflow automated, ${effortBreakdown.hitlGatePct}% HITL governed, ${effortBreakdown.manualPct}% manual`}
              className="mt-3 flex h-4 w-full overflow-hidden rounded-full bg-dx-subtle"
            >
              <div className="bg-blue-600" style={{ width: `${effortBreakdown.aiAssistedPct}%` }} title={`AI-Assisted: ${effortBreakdown.aiAssistedPct}%`} />
              <div className="bg-cyan-500" style={{ width: `${effortBreakdown.workflowAutoPct}%` }} title={`Automated: ${effortBreakdown.workflowAutoPct}%`} />
              <div className="bg-amber-500" style={{ width: `${effortBreakdown.hitlGatePct}%` }} title={`Human-Governed: ${effortBreakdown.hitlGatePct}%`} />
              <div className="bg-slate-400 dark:bg-slate-600" style={{ width: `${effortBreakdown.manualPct}%` }} title={`Manual: ${effortBreakdown.manualPct}%`} />
            </div>
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-xs text-dx-muted">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-blue-600" aria-hidden="true" />
                {t('Hỗ trợ AI', 'AI-Assisted')} ({effortBreakdown.aiAssistedPct}%)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-cyan-500" aria-hidden="true" />
                {t('Quy trình tự động', 'Workflow Automated')} ({effortBreakdown.workflowAutoPct}%)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-amber-500" aria-hidden="true" />
                {t('Phê duyệt con người', 'Human-Governed')} ({effortBreakdown.hitlGatePct}%)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-slate-400 dark:bg-slate-600" aria-hidden="true" />
                {t('Thủ công', 'Manual Human')} ({effortBreakdown.manualPct}%)
              </span>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-2" role="group" aria-label={t('Nhóm quy trình', 'Workflow categories')}>
            {WORKFLOW_CATEGORIES.map((item) => {
              const selected = category === item;
              return (
                <button
                  key={item}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => selectCategory(item)}
                  className={
                    selected
                      ? 'rounded-lg bg-dx-accent px-3 py-1.5 text-xs font-semibold text-white'
                      : 'rounded-lg border border-dx-line bg-dx-surface px-3 py-1.5 text-xs font-medium text-dx-muted hover:bg-dx-subtle hover:text-dx-fg'
                  }
                >
                  {item === 'All' ? t(`Tất cả quy trình (${workflows.length})`, `All workflows (${workflows.length})`) : item}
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
                  className="flex flex-col justify-between rounded-2xl border border-dx-line bg-dx-surface p-4"
                >
                  <div>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {wf.lanes.map((lane, idx) => (
                            <span
                              key={`${wf.id}-${lane}-${idx}`}
                              className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-700 dark:bg-sky-950 dark:text-sky-300"
                            >
                              {lane}
                            </span>
                          ))}
                          <span className="text-[11px] font-medium text-dx-muted">
                            {wf.category}
                          </span>
                        </div>
                        <h3 className="mt-1.5 text-sm font-semibold text-dx-fg">
                          {wf.name}
                        </h3>
                      </div>
                      <Pill tone={statusMeta.tone}>{t(statusMeta.labelVi, statusMeta.labelEn)}</Pill>
                    </div>

                    <div className="mt-3">
                      <div className="mb-1 flex items-center justify-between text-[11px] text-dx-muted">
                        <span>{t('Tiết kiệm', 'Effort saved')}: {wf.effortSavedPct}% (AI {wf.aiPct}% + {t('Tự động', 'Auto')} {wf.automatedPct}%)</span>
                        <span>HITL {wf.hitlPct}% · {t('Thủ công', 'Manual')} {wf.manualPct}%</span>
                      </div>
                      <div
                        role="img"
                        aria-label={`${wf.name}: ${wf.aiPct}% AI, ${wf.automatedPct}% automated, ${wf.hitlPct}% human gate, ${wf.manualPct}% manual`}
                        className="flex h-2.5 w-full overflow-hidden rounded-full bg-dx-subtle"
                      >
                        <div className="bg-blue-600" style={{ width: `${wf.aiPct}%` }} />
                        <div className="bg-cyan-500" style={{ width: `${wf.automatedPct}%` }} />
                        <div className="bg-amber-500" style={{ width: `${wf.hitlPct}%` }} />
                        <div className="bg-slate-400 dark:bg-slate-600" style={{ width: `${wf.manualPct}%` }} />
                      </div>
                    </div>

                    <p className="mt-3 text-xs font-medium text-dx-fg">
                      {t('Lưu lượng thực tế', 'Live volume')}: <span className="font-normal text-dx-muted">{wf.liveVolumeLabel}</span>
                    </p>
                    <p className="mt-1 text-xs leading-5 text-dx-muted">
                      <strong className="font-semibold text-dx-fg">{t('Nhận định:', 'Diagnosis:')}</strong> {wf.bottleneck}
                    </p>
                    <p className="mt-1 text-xs leading-5 text-dx-accent">
                      <strong className="font-semibold">{t('Cơ hội nâng cấp AI:', 'AI upgrade:')}</strong> {wf.aiOpportunity}
                    </p>
                  </div>

                  <div className="mt-3 flex items-center justify-end border-t border-dx-line pt-2.5">
                    <Link
                      to={wf.href as never}
                      className="inline-flex min-h-7 items-center gap-1 text-xs font-semibold text-dx-accent hover:underline"
                    >
                      {t('Mở phân hệ quy trình', 'Open workflow lane')} <ArrowRight size={12} aria-hidden="true" />
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <Card>
          <div className="border-b border-dx-line px-5 py-4">
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-dx-muted">
              {t('Ngữ cảnh tổ chức', 'Tenant context')}
            </p>
            <h2 className="mt-0.5 text-lg font-semibold tracking-tight text-dx-fg">
              {data?.roles?.join(' · ') || t('Chưa có vai trò', 'No role')}
            </h2>
            <p className="mt-1 text-xs text-dx-muted">
              Tenant <code className="rounded bg-dx-subtle px-1">{context?.tenant || '—'}</code> · {t('tài khoản', 'account')}{' '}
              <code className="rounded bg-dx-subtle px-1">{context?.account || '—'}</code>
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5 px-5 py-4">
            {(data?.permissions ?? []).slice(0, 10).map((permission) => (
              <Chip key={permission}>{permission}</Chip>
            ))}
            {!data?.permissions?.length ? (
              <p className="text-sm text-dx-muted">{t('Không có quyền nào được gán.', 'No permissions projected.')}</p>
            ) : null}
          </div>
        </Card>

        <Card className="flex flex-col">
          <div className="border-b border-dx-line px-5 py-4">
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-dx-muted">Outbox</p>
            <h2 className="mt-0.5 text-lg font-semibold tracking-tight text-dx-fg">
              {loadingSummary ? '…' : `${formatNumber(data?.pendingEvents ?? 0)} ${t('sự kiện chờ xử lý', `pending event${data?.pendingEvents === 1 ? '' : 's'}`)}`}
            </h2>
            <p className="mt-1 text-sm leading-6 text-dx-muted">
              {t(
                'Sự kiện chờ phát hành được lưu trong outbox để đảm bảo gửi ít nhất một lần.',
                'Pending items stay in the dataset outbox for reliable delivery and inspection.',
              )}
            </p>
          </div>
          <div className="mt-auto px-5 py-4">
            <Link to="/admin/events" className="inline-flex min-h-7 items-center gap-1.5 text-sm font-semibold text-dx-accent hover:underline">
              {t('Mở nhật ký sự kiện', 'Inspect event feed')} <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </div>
        </Card>
      </section>

      <Card>
        <div className="flex items-center justify-between gap-3 border-b border-dx-line px-5 py-4">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-dx-muted">
              {t('Thay đổi gần đây', 'Recent mutations')}
            </p>
            <h2 className="mt-0.5 text-lg font-semibold tracking-tight text-dx-fg">
              {t('Nhật ký kiểm toán', 'Audit trail')}
            </h2>
          </div>
          <Link to="/admin/audit" className="text-sm font-semibold text-dx-accent hover:underline">
            {t('Xem tất cả →', 'View all →')}
          </Link>
        </div>
        {loadingSummary ? (
          <div className="grid gap-3 px-5 py-6">
            {Array.from({ length: 3 }).map((_, idx) => <Skeleton key={idx} className="h-10 w-full" />)}
          </div>
        ) : recentAudit.length === 0 ? (
          <p className="px-5 py-6 text-sm text-dx-muted">{t('Chưa có thay đổi nào được ghi nhận.', 'No mutations recorded yet.')}</p>
        ) : (
          <TableShell>
            <Thead>
              <Th>{t('Thời gian', 'When')}</Th>
              <Th>{t('Người thực hiện', 'Actor')}</Th>
              <Th>{t('Hành động', 'Action')}</Th>
              <Th>{t('Bộ dữ liệu', 'Dataset')}</Th>
            </Thead>
            <tbody>
              {recentAudit.map((item) => (
                <Tr key={item.id}>
                  <Td className="font-mono text-xs text-dx-muted">{relativeTime(item.at)}</Td>
                  <Td>{item.actor || '—'}</Td>
                  <Td>
                    <span className="rounded-md bg-dx-subtle px-2 py-0.5 font-mono text-xs text-dx-fg">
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
