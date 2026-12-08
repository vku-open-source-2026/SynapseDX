// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** Tenant-scoped HITL approvals with requester-cannot-approve enforcement. */
import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, CheckCircle2, XCircle, CheckSquare, Eye } from 'lucide-react';
import { api } from '../../lib/api';
import { formatApiError } from '../../lib/httpClient';
import { useAdminT } from '../../lib/i18n-context';
import { trackAdminEvent } from '../../lib/telemetry';
import { can } from '../../lib/rbac';
import { relativeTime, statusLabel, parseJsonObject } from '../../lib/format';
import { useAuthStore } from '../../stores/authStore';
import { useToastStore } from '../../stores/toastStore';
import {
  Button,
  Card,
  CardHeader,
  EmptyState,
  Field,
  Skeleton,
  SmallButton,
  inputClassName,
} from '../../components/ui';
import { Modal, ModalError } from '../../components/Modal';
import { StructuredRecordView } from '../../components/workspaces/StructuredFieldView';
import {
  DecisionPreReviewCard,
  TicketStagePill,
  TicketWorkflowStepper,
  type DecisionRouteResult,
} from '../../components/workspaces/TicketWorkflowTracker';
import type { ApprovalDto, TeamDto } from '../../types';
import { cn } from '../../lib/utils';

const STATUS_TABS = ['pending', 'approved', 'rejected', 'cancelled', 'all'] as const;
type ApprovalStatus = (typeof STATUS_TABS)[number];

const APPROVAL_ID_PATTERN = /^[A-Za-z0-9_-]{8,120}$/;

function isApprovalStatus(value: unknown): value is ApprovalStatus {
  return typeof value === 'string' && (STATUS_TABS as readonly string[]).includes(value);
}

interface ApprovalList {
  items?: ApprovalDto[];
  total?: number;
}

function ownApprovalDecision(approval: ApprovalDto, currentUser?: string) {
  return currentUser ? approval.decisions?.find(decision => decision.actor === currentUser) : undefined;
}

function canDecideApproval(approval: ApprovalDto, canWrite: boolean, currentUser?: string) {
  return Boolean(currentUser && canWrite && approval.status === 'pending' &&
    approval.requester !== currentUser && !ownApprovalDecision(approval, currentUser));
}

function ApprovalDecisionStatus({ approval, currentUser }: { approval: ApprovalDto; currentUser?: string }) {
  const t = useAdminT();
  const ownDecision = ownApprovalDecision(approval, currentUser);
  if (approval.status !== 'pending' || !ownDecision) return null;
  const votes = (approval.decisions ?? []).filter(item => item.decision === 'approve').length;
  const remaining = Math.max(0, approval.requiredApprovals - votes);
  return <p className="text-sm text-dx-muted">
    {t(`Bạn đã ghi nhận quyết định · còn ${remaining} lượt duyệt`, `Your decision is recorded · ${remaining} ${remaining === 1 ? 'approval' : 'approvals'} remaining`)}
  </p>;
}

function ApprovalSyncStatus({ synchronization }: Pick<ApprovalDto, 'synchronization'>) {
  const t = useAdminT();
  if (!synchronization) return null;
  if (synchronization.status === 'applied') {
    return <p className="text-xs text-emerald-700 dark:text-emerald-300">{t('Đã cập nhật hồ sơ liên kết', 'Linked record updated')}</p>;
  }
  const messages = {
    target_unavailable: t('Hồ sơ liên kết chưa khả dụng', 'Linked record is unavailable'),
    target_changed: t('Hồ sơ không còn liên kết với quyết định này', 'This decision is no longer linked to the record'),
    dependency_unavailable: t('Dịch vụ lưu trữ chưa khả dụng', 'Storage service is unavailable'),
    version_conflict: t('Xung đột phiên bản hồ sơ', 'Linked record version conflict'),
  };
  return (
    <div className="text-xs text-amber-800 dark:text-amber-300">
      <p>{t('Cần đồng bộ hồ sơ liên kết', 'Linked record needs synchronization')}</p>
      {synchronization.reason && <p>{messages[synchronization.reason]}</p>}
    </div>
  );
}

function NewApprovalModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
}) {
  const { entityId, entityType } = useSearch({ from: '/admin/approvals' });
  const push = useToastStore((state) => state.push);
  const t = useAdminT();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const team = useQuery({
    queryKey: ['management/team'],
    queryFn: () => api.get<TeamDto>('/v1/capabilities/management/team'),
    retry: false,
    enabled: open,
  });

  useEffect(() => {
    if (open) setError(null);
  }, [open]);

  const onSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const str = (name: string) => String(form.get(name) || '');
    const title = str('title').trim();
    const module = str('module').trim();
    const action = str('action').trim();
    if (!title || !module || !action) {
      setError(t('Tiêu đề, phân hệ và hành động là bắt buộc.', 'Title, module and action are required.'));
      return;
    }
    let payload: Record<string, unknown>;
    try {
      payload = parseJsonObject(str('payload') || '{}', 'payload');
    } catch (failure) {
      setError((failure as Error).message);
      return;
    }
    const approverRoles = str('approverRoles').split(',').map((item) => item.trim()).filter(Boolean);
    if (!approverRoles.length) {
      setError(t('Chọn ít nhất một vai trò phê duyệt.', 'Select at least one approver role.'));
      return;
    }
    if (team.data) {
      const known = new Set((team.data.roles || []).flatMap((role) => [role.id, role.slug, role.name].filter(Boolean) as string[]));
      const unknown = approverRoles.filter((role) => !known.has(role));
      if (unknown.length) {
        setError(t(`Vai trò không tồn tại: ${unknown.join(', ')}`, `Unknown approver role(s): ${unknown.join(', ')}`));
        return;
      }
      const eligible = (team.data.members || []).filter((member) =>
        (member.roles || []).some((assignment) => {
          const labels = typeof assignment === 'string'
            ? [assignment]
            : [assignment.id, assignment.roleId, assignment.slug, assignment.name].filter(Boolean) as string[];
          return labels.some((label) => approverRoles.includes(label));
        }),
      ).length;
      const required = Number(str('requiredApprovals') || 1);
      if (team.data.members?.every(member => Array.isArray(member.roles)) && Number.isInteger(required) && required > eligible) {
        setError(
          t(
            `Chỉ có ${eligible} thành viên giữ vai trò đã chọn; số lượt phê duyệt yêu cầu không thể vượt quá số đó.`,
            `Only ${eligible} member(s) hold the selected approver role(s); required approvals cannot exceed ${eligible}.`,
          ),
        );
        return;
      }
    }
    const dueAt = str('dueAt').trim();
    setBusy(true);
    setError(null);
    try {
      await api.post('/v1/capabilities/approvals', {
        title,
        module,
        action,
        ...(str('entityType').trim() && { entityType: str('entityType').trim() }),
        ...(str('entityId').trim() && { entityId: str('entityId').trim() }),
        approverRoles,
        requiredApprovals: Number(str('requiredApprovals') || 1),
        ...(dueAt ? { dueAt: new Date(dueAt).toISOString() } : {}),
        payload,
      });
      push(t('Đã tạo yêu cầu phê duyệt.', 'Approval request created.'));
      onCreated();
      onClose();
    } catch (failure) {
      setError(formatApiError(failure, t('Không tạo được yêu cầu phê duyệt.', 'The approval request could not be created.')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => { if (!busy) onClose(); }}
      dismissible={!busy}
      title={t('Tạo yêu cầu phê duyệt', 'New approval request')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>{t('Hủy', 'Cancel')}</Button>
          <Button variant="primary" form="approval-form" type="submit" disabled={busy}>
            {busy ? t('Đang tạo…', 'Creating…') : t('Tạo yêu cầu', 'Create request')}
          </Button>
        </>
      }
    >
      <form id="approval-form" onSubmit={onSubmit} className="grid gap-4">
        <Field label={t('Tiêu đề', 'Title')} required>
          <input name="title" className={inputClassName} placeholder={t('Phê duyệt điều phối sự cố 42', 'Approve dispatch for incident 42')} required />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('Phân hệ', 'Module')} required>
            <input name="module" className={inputClassName} placeholder="sos.dispatch" required />
          </Field>
          <Field label={t('Hành động', 'Action')} required>
            <input name="action" className={inputClassName} placeholder="dispatch.assign" required />
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('Loại thực thể', 'Entity type')}>
            <input name="entityType" defaultValue={entityType} maxLength={64} className={inputClassName} placeholder="dispatch" />
          </Field>
          <Field label={t('Mã thực thể', 'Entity ID')}>
            <input name="entityId" defaultValue={entityId} maxLength={256} className={inputClassName} />
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('Vai trò phê duyệt', 'Approver roles')} help={t('Cách nhau bằng dấu phẩy. Cần ít nhất một vai trò hợp lệ.', 'Comma-separated role slugs. At least one is required.')}>
            <input name="approverRoles" className={inputClassName} defaultValue="moderator" placeholder="moderator,admin" list="approver-role-options" />
            <datalist id="approver-role-options">
              {(team.data?.roles || []).map((role) => (
                <option key={role.id} value={role.slug || role.name || role.id} />
              ))}
            </datalist>
          </Field>
          <Field label={t('Số lượt duyệt cần thiết', 'Required approvals')}>
            <input name="requiredApprovals" type="number" min={1} className={inputClassName} defaultValue={1} />
          </Field>
        </div>
        <Field label={t('Hạn xử lý', 'Due at')}>
          <input name="dueAt" type="datetime-local" className={inputClassName} />
        </Field>
        <Field label={t('Dữ liệu đính kèm (JSON)', 'Payload (JSON object)')}>
          <textarea name="payload" rows={5} className={`${inputClassName} font-mono`} defaultValue="{}" />
        </Field>
        <ModalError message={error} />
      </form>
    </Modal>
  );
}

function DecisionModal({
  approval,
  decision,
  onClose,
  onDone,
}: {
  approval: ApprovalDto | null;
  decision: 'approve' | 'reject' | null;
  onClose: () => void;
  onDone: (approval: ApprovalDto) => void;
}) {
  const push = useToastStore((state) => state.push);
  const t = useAdminT();
  const [note, setNote] = useState('');
  const [aiSuggestion, setAiSuggestion] = useState<DecisionRouteResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const rejecting = decision === 'reject';

  useEffect(() => {
    setNote('');
    setAiSuggestion(null);
    setError(null);
  }, [approval, decision]);

  if (!approval || !decision) return null;

  const submit = async () => {
    if (busy) return;
    const trimmed = note.trim();
    if (rejecting && trimmed.length < 3) {
      setError(t('Vui lòng nhập lý do từ chối tối thiểu 3 ký tự.', 'Enter a rejection reason of at least 3 characters.'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await api.post<{ approval: ApprovalDto }>(`/v1/capabilities/approvals/${encodeURIComponent(approval.id)}/decide`, {
        decision,
        ...(trimmed ? { note: trimmed } : {}),
      });
      trackAdminEvent('approval_decided', {
        decision,
        aiSuggested: aiSuggestion?.bestChoice,
        aiOverridden: Boolean(aiSuggestion && aiSuggestion.bestChoice !== decision),
      });
      push(rejecting ? t('Đã từ chối yêu cầu.', 'Approval rejected.') : t('Đã ghi nhận phê duyệt.', 'Approval recorded.'));
      onDone(response.approval);
      onClose();
    } catch (failure) {
      setError(formatApiError(failure, t('Không thể ghi nhận quyết định.', 'The decision could not be recorded.')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={Boolean(approval)}
      onClose={() => { if (!busy) onClose(); }}
      dismissible={!busy}
      title={rejecting ? t(`Từ chối ${approval.title}`, `Reject ${approval.title}`) : t(`Phê duyệt ${approval.title}`, `Approve ${approval.title}`)}
      wide
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>{t('Hủy', 'Cancel')}</Button>
          <Button
            variant={rejecting ? 'danger' : 'primary'}
            title={rejecting ? `Reject ${approval.title}` : `Approve ${approval.title}`}
            onClick={() => void submit()}
            disabled={busy}
          >
            {busy
              ? rejecting ? t('Đang từ chối…', 'Rejecting…') : t('Đang phê duyệt…', 'Approving…')
              : rejecting ? t('Từ chối yêu cầu', 'Reject request') : t('Phê duyệt yêu cầu', 'Approve request')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <TicketWorkflowStepper
          resource="commonApprovals"
          record={approval as unknown as Record<string, unknown>}
          compact
        />
        <DecisionPreReviewCard
          resource="commonApprovals"
          record={approval as unknown as Record<string, unknown>}
          autoEvaluate
          onApplySuggestion={(choice, result) => {
            setAiSuggestion(result);
            setNote(
              `[Decision Model: ${choice.toUpperCase()} · ${Math.round(result.confidence * 100)}%] Reviewed via ${result.model}.`,
            );
          }}
        />
        {aiSuggestion && aiSuggestion.bestChoice !== decision ? (
          <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
            {t(
              'Lưu ý: Decision Model đang gợi ý',
              'Note: Decision Model recommends',
            )}{' '}
            <strong>
              {aiSuggestion.bestChoice === 'reject' ? t('Từ chối', 'Reject') : t('Phê duyệt', 'Approve')}
            </strong>{' '}
            ({Math.round(aiSuggestion.confidence * 100)}%),{' '}
            {t(
              'khác với lựa chọn hiện tại của bạn. Bạn vẫn có quyền quyết định cuối cùng.',
              'which differs from your selected action. You retain final authority.',
            )}
          </p>
        ) : null}
        <p className="text-sm leading-6 text-dx-muted">
          {rejecting
            ? t('Người yêu cầu sẽ thấy ghi chú này trong nhật ký kiểm toán.', 'The requester sees this note in the audit trail.')
            : t('Quyết định phê duyệt được ghi nhận kèm danh tính và dấu thời gian của bạn.', 'Approval is recorded with your principal and timestamp.')}
        </p>
        <div>
          <Field label={rejecting ? t('Lý do từ chối (tối thiểu 3 ký tự)', 'Reason (minimum 3 characters)') : t('Ghi chú', 'Note')} required={rejecting}>
            <textarea className={inputClassName} rows={4} value={note} onChange={(event) => setNote(event.target.value)} />
          </Field>
        </div>
        {(() => {
          const payload = (approval as unknown as Record<string, unknown>).payload;
          return payload && typeof payload === 'object' ? (
            <div className="space-y-1.5">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-dx-muted">
                {t('Chi tiết yêu cầu phê duyệt', 'Request payload')}
              </p>
              <StructuredRecordView record={payload as Record<string, unknown>} />
            </div>
          ) : null;
        })()}
        <ModalError message={error} />
      </div>
    </Modal>
  );
}

export function ApprovalsPage() {
  const context = useAuthStore((state) => state.context);
  const queryClient = useQueryClient();
  const push = useToastStore((state) => state.push);
  const t = useAdminT();
  const search = useSearch({ from: '/admin/approvals' });
  const navigate = useNavigate({ from: '/admin/approvals' });
  const initialSearchRef = useRef(search);
  const initialStatus: ApprovalStatus = isApprovalStatus(initialSearchRef.current.status)
    ? initialSearchRef.current.status
    : 'pending';
  const [status, setStatus] = useState<ApprovalStatus>(initialStatus);
  const [formOpen, setFormOpen] = useState(false);
  const [inspectFor, setInspectFor] = useState<ApprovalDto | null>(null);
  const [inspectNote, setInspectNote] = useState('');
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [inspectBusy, setInspectBusy] = useState<'approve' | 'reject' | 'sync' | null>(null);
  const [decisionFor, setDecisionFor] = useState<ApprovalDto | null>(null);
  const [decision, setDecision] = useState<'approve' | 'reject' | null>(null);

  const canRead = can(context, 'approvals:read');
  const canWrite = can(context, 'approvals:write');

  const list = useQuery({
    queryKey: ['approvals', search.product ?? 'org', status],
    enabled: canRead,
    queryFn: () =>
      api.get<ApprovalList>(
        status === 'all' ? '/v1/capabilities/approvals' : `/v1/capabilities/approvals?status=${encodeURIComponent(status)}`,
      ),
    retry: false,
  });
  const items = list.data?.items ?? [];

  useEffect(() => {
    setInspectNote('');
    setInspectError(null);
  }, [inspectFor?.id]);

  useEffect(() => {
    if (search.status === status) return;
    void navigate({
      to: '/admin/approvals',
      search: (prev) => ({ ...prev, status }),
      replace: true,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  const inspectId = inspectFor?.id;
  useEffect(() => {
    if (!inspectId || search.approval === inspectId) return;
    void navigate({
      to: '/admin/approvals',
      search: (prev) => ({ ...prev, approval: inspectId }),
      replace: false,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inspectId]);

  useEffect(() => {
    const requested = search.approval;
    if (!requested || requested === inspectFor?.id) return;
    if (!APPROVAL_ID_PATTERN.test(requested)) return;
    const inLane = items.find((item) => item.id === requested);
    if (inLane) {
      setInspectFor(inLane);
      return;
    }
    if (!items.length && list.isLoading) return;
    let cancelled = false;
    api
      .get<{ approval?: ApprovalDto }>(`/v1/capabilities/approvals/${encodeURIComponent(requested)}`)
      .then((response) => {
        if (!cancelled && response?.approval) setInspectFor(response.approval);
      })
      .catch((failure) => {
        if (!cancelled) {
          push(
            formatApiError(failure, t('Không tìm thấy yêu cầu phê duyệt được liên kết.', 'Linked approval request could not be loaded.')),
            'warn',
          );
        }
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search.approval, items]);

  const closeInspect = () => {
    if (inspectBusy) return;
    setInspectFor(null);
    if (search.approval) {
      void navigate({
        to: '/admin/approvals',
        search: (prev) => ({ ...prev, approval: undefined }),
        replace: true,
      });
    }
  };
  const currentUser = context?.user?.id;

  if (!canRead) {
    return (
      <Card className="p-6">
        <p className="text-sm font-semibold text-red-700 dark:text-red-300">
          {t('Vai trò hiện tại không có quyền xem phê duyệt.', 'Your role cannot read approvals.')}
        </p>
      </Card>
    );
  }

  const done = () => {
    void queryClient.invalidateQueries({ queryKey: ['approvals'] });
  };

  const showPendingSync = (approval: ApprovalDto) => {
    if (approval.synchronization?.status !== 'pending') return false;
    setStatus('all');
    setInspectFor(approval);
    return true;
  };

  const retrySync = async () => {
    if (!inspectFor || inspectBusy) return;
    setInspectBusy('sync');
    setInspectError(null);
    try {
      const response = await api.post<{ approval: ApprovalDto }>(
        `/v1/capabilities/approvals/${encodeURIComponent(inspectFor.id)}/retry-sync`,
      );
      setInspectFor(response.approval);
      done();
    } catch (failure) {
      setInspectError(formatApiError(failure, t('Chưa thể đồng bộ hồ sơ.', 'The linked record could not be synchronized.')));
    } finally {
      setInspectBusy(null);
    }
  };

  const decideFromInspect = async (choice: 'approve' | 'reject') => {
    if (!inspectFor || inspectBusy || !canDecideApproval(inspectFor, canWrite, currentUser)) return;
    const trimmed = inspectNote.trim();
    if (choice === 'reject' && trimmed.length < 3) {
      setInspectError(t('Vui lòng nhập lý do từ chối tối thiểu 3 ký tự.', 'Enter a rejection reason of at least 3 characters.'));
      return;
    }
    setInspectBusy(choice);
    setInspectError(null);
    try {
      const response = await api.post<{ approval: ApprovalDto }>(`/v1/capabilities/approvals/${encodeURIComponent(inspectFor.id)}/decide`, {
        decision: choice,
        ...(trimmed ? { note: trimmed } : {}),
      });
      push(choice === 'reject' ? t('Đã từ chối yêu cầu.', 'Approval rejected.') : t('Đã ghi nhận phê duyệt.', 'Approval recorded.'));
      setInspectBusy(null);
      done();
      if (showPendingSync(response.approval)) return;
      setInspectFor(null);
      if (search.approval) {
        void navigate({
          to: '/admin/approvals',
          search: (prev) => ({ ...prev, approval: undefined }),
          replace: true,
        });
      }
    } catch (failure) {
      setInspectError(formatApiError(failure, t('Không thể ghi nhận quyết định.', 'The decision could not be recorded.')));
      setInspectBusy(null);
    }
  };

  return (
    <Card>
      <CardHeader
        eyebrow="HUMAN IN THE LOOP"
        title={t('Phê duyệt', 'Approvals')}
        description={t(
          'Chuỗi quyết định theo tổ chức cho các hành động rủi ro cao. Người tạo yêu cầu không thể tự phê duyệt.',
          'One tenant-scoped decision trail for dispatch, budget, publication and other high-risk actions. Requesters cannot approve their own request.',
        )}
        actions={
          canWrite ? (
            <Button variant="primary" data-action="new-approval" onClick={() => setFormOpen(true)}>
              <Plus size={16} aria-hidden="true" /> {t('Yêu cầu mới', 'New approval')}
            </Button>
          ) : null
        }
      />
      <div className="flex flex-wrap items-center gap-2 border-b border-dx-line px-5 py-3">
        <div className="flex flex-wrap items-center gap-1 rounded-xl bg-dx-subtle p-1" role="group" aria-label={t('Bộ lọc trạng thái phê duyệt', 'Approval status filters')}>
          {STATUS_TABS.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={status === value}
              data-action="approval-tab"
              data-id={value}
              onClick={() => setStatus(value)}
              className={cn(
                'rounded-lg px-3 py-1.5 text-xs font-semibold capitalize transition-colors',
                status === value ? 'bg-dx-surface text-dx-fg shadow-sm' : 'text-dx-muted hover:text-dx-fg',
              )}
            >
              {statusLabel(value)}
            </button>
          ))}
        </div>
      </div>

      {list.isLoading ? (
        <div className="grid gap-3 px-5 py-6">
          {Array.from({ length: 3 }).map((_, index) => (
            <Skeleton key={index} className="h-12 w-full rounded-xl" />
          ))}
        </div>
      ) : list.isError ? (
        <div className="px-5 py-8">
          <EmptyState
            title={t('Không tải được danh sách phê duyệt', 'Approvals could not be loaded')}
            message={formatApiError(list.error)}
            action={<Button variant="primary" onClick={() => void list.refetch()}>{t('Thử lại', 'Retry')}</Button>}
          />
        </div>
      ) : items.length === 0 ? (
        <div className="px-5 py-8">
          <EmptyState
            icon={<CheckSquare size={26} aria-hidden="true" />}
            title={t('Chưa có yêu cầu nào trong mục này', 'No approvals in this lane')}
            message={t('Các yêu cầu mới sẽ hiển thị tại đây ngay khi được gửi.', 'Requests appear here as soon as an operator files one.')}
          />
        </div>
      ) : (
        <ul className="divide-y divide-dx-line">
          {items.map((approval) => {
            const votes = (approval.decisions ?? []).filter(item => item.decision === 'approve').length;
            const decidable = canDecideApproval(approval, canWrite, currentUser);
            return (
              <li key={approval.id} className="grid min-w-0 gap-3 px-5 py-4 xl:grid-cols-[minmax(0,1fr)_minmax(10rem,auto)_auto] xl:items-start">
                <div className="min-w-0 space-y-1">
                  <p className="break-words font-semibold text-dx-fg">{approval.title}</p>
                  <p className="break-all text-xs text-dx-muted">{approval.module} · {approval.action}</p>
                  <p className="break-words text-xs text-dx-muted">{t('Người gửi', 'Requester')} · {approval.requester}</p>
                  <p className="text-xs text-dx-muted">
                    {t('Tạo lúc', 'Created')} {relativeTime(approval.createdAt)}
                    {approval.dueAt && ` · ${t('Hạn', 'Due')} ${relativeTime(approval.dueAt)}`}
                  </p>
                </div>
                <div className="min-w-0 space-y-1">
                  <TicketStagePill resource="commonApprovals" row={approval as unknown as Record<string, unknown>} />
                  <p className="text-xs text-dx-muted">{t('Lượt duyệt', 'Approvals')} {votes} / {approval.requiredApprovals}</p>
                  <ApprovalDecisionStatus approval={approval} currentUser={currentUser} />
                  <ApprovalSyncStatus synchronization={approval.synchronization} />
                  {approval.requester === currentUser && <p className="text-xs text-dx-muted">{t('Yêu cầu của bạn', 'Your request')}</p>}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <SmallButton variant="ghost" onClick={() => setInspectFor(approval)}>
                    <Eye size={14} aria-hidden="true" /> {t('Chi tiết', 'Inspect')}
                  </SmallButton>
                  {decidable && (
                    <>
                      <SmallButton
                        variant="ok"
                        data-action="approval-approve"
                        title={t(`Duyệt ${approval.title}`, `Approve ${approval.title}`)}
                        onClick={() => { setDecisionFor(approval); setDecision('approve'); }}
                      >
                        <CheckCircle2 size={14} aria-hidden="true" /> {t('Duyệt', 'Approve')}
                      </SmallButton>
                      <SmallButton
                        variant="danger"
                        data-action="approval-reject"
                        title={t(`Từ chối ${approval.title}`, `Reject ${approval.title}`)}
                        onClick={() => { setDecisionFor(approval); setDecision('reject'); }}
                      >
                        <XCircle size={14} aria-hidden="true" /> {t('Từ chối', 'Reject')}
                      </SmallButton>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <NewApprovalModal open={formOpen} onClose={() => setFormOpen(false)} onCreated={done} />
      <DecisionModal approval={decisionFor} decision={decision} onClose={() => { setDecisionFor(null); setDecision(null); }} onDone={(approval) => { done(); showPendingSync(approval); }} />
      <Modal
        open={Boolean(inspectFor)}
        onClose={closeInspect}
        dismissible={!inspectBusy}
        title={inspectFor?.title || t('Chi tiết phê duyệt', 'Approval flow')}
        eyebrow={inspectFor ? `${inspectFor.module} · ${inspectFor.action}` : 'APPROVAL'}
        wide
        footer={
          inspectFor && canDecideApproval(inspectFor, canWrite, currentUser) ? (
            <div className="flex flex-wrap gap-2">
              <Button variant="ghost" onClick={closeInspect} disabled={Boolean(inspectBusy)}>{t('Đóng', 'Close')}</Button>
              <Button
                variant="danger"
                title={`Reject ${inspectFor.title}`}
                disabled={Boolean(inspectBusy)}
                onClick={() => void decideFromInspect('reject')}
              >
                <XCircle size={14} aria-hidden="true" /> {inspectBusy === 'reject' ? t('Đang từ chối…', 'Rejecting…') : t('Từ chối yêu cầu', 'Reject request')}
              </Button>
              <Button
                variant="primary"
                title={`Approve ${inspectFor.title}`}
                disabled={Boolean(inspectBusy)}
                onClick={() => void decideFromInspect('approve')}
              >
                <CheckCircle2 size={14} aria-hidden="true" /> {inspectBusy === 'approve' ? t('Đang phê duyệt…', 'Approving…') : t('Phê duyệt yêu cầu', 'Approve request')}
              </Button>
            </div>
          ) : (
            <div className="flex gap-2">
              <Button variant="ghost" onClick={closeInspect} disabled={Boolean(inspectBusy)}>{t('Đóng', 'Close')}</Button>
              {inspectFor?.canRetrySync && (
                <Button variant="primary" disabled={Boolean(inspectBusy)} onClick={() => void retrySync()}>
                  {inspectBusy === 'sync' ? t('Đang đồng bộ…', 'Synchronizing…') : t('Thử đồng bộ lại', 'Retry synchronization')}
                </Button>
              )}
            </div>
          )
        }
      >
        {inspectFor ? (
          <div className="space-y-4">
            <TicketWorkflowStepper
              resource="commonApprovals"
              record={inspectFor as unknown as Record<string, unknown>}
            />
            {search.product && search.page && (
              <a className="text-sm underline" href={`/workspace?product=${search.product}&page=${encodeURIComponent(search.page)}&record=${encodeURIComponent(inspectFor.entityId ?? '')}`}>
                {t('Quay lại không gian làm việc', 'Back to workspace')}
              </a>
            )}
            <Field label={t('Mã phê duyệt', 'Approval reference')}>
              <input className={inputClassName} readOnly value={inspectFor.id} onFocus={event => event.currentTarget.select()} />
            </Field>
            <ApprovalSyncStatus synchronization={inspectFor.synchronization} />
            <ApprovalDecisionStatus approval={inspectFor} currentUser={currentUser} />
            {canDecideApproval(inspectFor, canWrite, currentUser) && (
              <DecisionPreReviewCard
                resource="commonApprovals"
                record={inspectFor as unknown as Record<string, unknown>}
                autoEvaluate
                onApplySuggestion={(choice, result) => {
                  setInspectNote(
                    `[Decision Model: ${choice.toUpperCase()} · ${Math.round(result.confidence * 100)}%] Reviewed via ${result.model}.`,
                  );
                }}
              />
            )}
            {canDecideApproval(inspectFor, canWrite, currentUser) ? (
              <div className="space-y-2">
                <Field label={t('Ghi chú / Lý do (bắt buộc tối thiểu 3 ký tự nếu từ chối)', 'Decision note (minimum 3 characters required to reject)')}>
                  <textarea
                    className={inputClassName}
                    rows={3}
                    value={inspectNote}
                    onChange={(event) => setInspectNote(event.target.value)}
                  />
                </Field>
              </div>
            ) : null}
            <ModalError message={inspectError} />
            {(() => {
              const payload = (inspectFor as unknown as Record<string, unknown>).payload;
              return (
                <StructuredRecordView
                  record={{
                    status: inspectFor.status,
                    requester: inspectFor.requester,
                    module: inspectFor.module,
                    action: inspectFor.action,
                    requiredApprovals: inspectFor.requiredApprovals,
                    createdAt: inspectFor.createdAt,
                    dueAt: inspectFor.dueAt,
                    decisions: inspectFor.decisions,
                    entityId: inspectFor.entityId,
                    entityType: inspectFor.entityType,
                    ...(payload && typeof payload === 'object'
                      ? { payload }
                      : {}),
                  }}
                />
              );
            })()}
          </div>
        ) : null}
      </Modal>
    </Card>
  );
}
