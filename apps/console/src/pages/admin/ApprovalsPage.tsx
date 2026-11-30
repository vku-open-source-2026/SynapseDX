// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** Tenant-scoped HITL approvals with requester-cannot-approve enforcement. */
import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, CheckCircle2, XCircle, CheckSquare, Eye } from 'lucide-react';
import { api } from '../../lib/api';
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
  TableShell,
  Thead,
  Th,
  Td,
  Tr,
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

function NewApprovalModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
}) {
  const push = useToastStore((state) => state.push);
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
      setError('Title, module and action are required.');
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
      setError('Select at least one approver role.');
      return;
    }
    if (team.data) {
      const known = new Set((team.data.roles || []).flatMap((role) => [role.id, role.slug, role.name].filter(Boolean) as string[]));
      const unknown = approverRoles.filter((role) => !known.has(role));
      if (unknown.length) {
        setError(`Unknown approver role(s): ${unknown.join(', ')}`);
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
      if (Number.isInteger(required) && required > eligible) {
        setError(`Only ${eligible} member(s) hold the selected approver role(s); requiredApprovals cannot exceed that.`);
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
        approverRoles,
        requiredApprovals: Number(str('requiredApprovals') || 1),
        ...(dueAt ? { dueAt: new Date(dueAt).toISOString() } : {}),
        payload,
      });
      push('Approval request created.');
      onCreated();
      onClose();
    } catch (failure) {
      setError((failure as Error)?.message || 'The approval request could not be created.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New approval request"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button variant="primary" form="approval-form" type="submit" disabled={busy}>
            {busy ? 'Creating…' : 'Create request'}
          </Button>
        </>
      }
    >
      <form id="approval-form" onSubmit={onSubmit} className="grid gap-4">
        <Field label="Title" required>
          <input name="title" className={inputClassName} placeholder="Approve dispatch for incident 42" required autoFocus />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Module" required>
            <input name="module" className={inputClassName} placeholder="sos.dispatch" required />
          </Field>
          <Field label="Action" required>
            <input name="action" className={inputClassName} placeholder="dispatch.assign" required />
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Approver roles" help="Comma-separated role slugs. At least one is required; unknown roles are rejected.">
            <input name="approverRoles" className={inputClassName} defaultValue="moderator" placeholder="moderator,admin" list="approver-role-options" />
            <datalist id="approver-role-options">
              {(team.data?.roles || []).map((role) => (
                <option key={role.id} value={role.slug || role.name || role.id} />
              ))}
            </datalist>
          </Field>
          <Field label="Required approvals">
            <input name="requiredApprovals" type="number" min={1} className={inputClassName} defaultValue={1} />
          </Field>
        </div>
        <Field label="Due at">
          <input name="dueAt" type="datetime-local" className={inputClassName} />
        </Field>
        <Field label="Payload (JSON object)">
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
  onDone: () => void;
}) {
  const push = useToastStore((state) => state.push);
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
    const trimmed = note.trim();
    if (rejecting && trimmed.length < 3) {
      setError('A reason is required.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.post(`/v1/capabilities/approvals/${encodeURIComponent(approval.id)}/decide`, {
        decision,
        ...(trimmed ? { note: trimmed } : {}),
      });
      push(rejecting ? 'Approval rejected.' : 'Approval recorded.');
      onDone();
      onClose();
    } catch (failure) {
      setError((failure as Error)?.message || 'The decision could not be recorded.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={Boolean(approval)}
      onClose={onClose}
      title={`${rejecting ? 'Reject' : 'Approve'} ${approval.title}`}
      wide
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button variant={rejecting ? 'danger' : 'primary'} title={rejecting ? `Reject ${approval.title}` : `Approve ${approval.title}`} onClick={() => void submit()} disabled={busy}>
            {busy ? 'Working…' : rejecting ? 'Reject' : 'Approve'}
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
          <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            Lưu ý: Decision Model đang gợi ý <strong>{aiSuggestion.bestChoice === 'reject' ? 'Từ chối' : 'Phê duyệt'}</strong> ({Math.round(aiSuggestion.confidence * 100)}%), khác với lựa chọn hiện tại của bạn. Bạn vẫn có quyền quyết định cuối cùng.
          </p>
        ) : null}
        <p className="text-sm leading-6 text-slate-600">
          {rejecting
            ? 'The requester sees this note in the audit trail.'
            : 'Approval is recorded with your principal and timestamp.'}
        </p>
        <div>
          <Field label={rejecting ? 'Reason (required)' : 'Note'}>
            <textarea className={inputClassName} rows={4} value={note} onChange={(event) => setNote(event.target.value)} autoFocus />
          </Field>
        </div>
        {(() => {
          const payload = (approval as unknown as Record<string, unknown>).payload;
          return payload && typeof payload === 'object' ? (
            <div className="space-y-1.5">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Chi tiết yêu cầu phê duyệt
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
  const search = useSearch({ from: '/admin/approvals' });
  const navigate = useNavigate();
  // Router is read once on mount (status + selected approval); afterwards
  // status writes back with replace while selection pushes so the back
  // button walks through previously viewed approvals.
  const initialSearchRef = useRef(search);
  const initialStatus: ApprovalStatus = isApprovalStatus(initialSearchRef.current.status)
    ? initialSearchRef.current.status
    : 'pending';
  const [status, setStatus] = useState<ApprovalStatus>(initialStatus);
  const [formOpen, setFormOpen] = useState(false);
  const [inspectFor, setInspectFor] = useState<ApprovalDto | null>(null);
  const [decisionFor, setDecisionFor] = useState<ApprovalDto | null>(null);
  const [decision, setDecision] = useState<'approve' | 'reject' | null>(null);

  const canRead = can(context, 'approvals:read');
  const canWrite = can(context, 'approvals:write');

  const list = useQuery({
    queryKey: ['approvals', status],
    enabled: canRead,
    queryFn: () =>
      api.get<ApprovalList>(
        status === 'all' ? '/v1/capabilities/approvals' : `/v1/capabilities/approvals?status=${encodeURIComponent(status)}`,
      ),
    retry: false,
  });
  const items = list.data?.items ?? [];

  // Status writes back with replace so the URL stays shareable.
  useEffect(() => {
    if (search.status === status) return;
    void navigate({
      to: '/admin/approvals',
      search: (prev) => ({ ...prev, status }),
      replace: true,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  // Selection pushes (replace: false) so back walks approvals.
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

  // Deep-link + back/forward: resolve ?approval= against the current lane,
  // falling back to a single fetch when the id lives in another lane.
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
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search.approval, items]);

  const closeInspect = () => {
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
        <p className="text-sm font-semibold text-red-700">Your role cannot read approvals.</p>
      </Card>
    );
  }

  const done = () => {
    void queryClient.invalidateQueries({ queryKey: ['approvals'] });
  };

  return (
    <Card>
      <CardHeader
        eyebrow="HUMAN IN THE LOOP"
        title="Approvals"
        description="One tenant-scoped decision trail for dispatch, budget, publication and other high-risk actions. Requesters cannot approve their own request."
        actions={canWrite ? <Button variant="primary" data-action="new-approval" onClick={() => setFormOpen(true)}><Plus size={16} /> New approval</Button> : null}
      />
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-5 py-3">
        <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1" role="tablist" aria-label="Approval lanes">
          {STATUS_TABS.map((value) => (
            <button
              key={value}
              role="tab"
              aria-selected={status === value}
              data-action="approval-tab"
              data-id={value}
              onClick={() => setStatus(value)}
              className={cn(
                'rounded-lg px-3 py-1.5 text-xs font-semibold capitalize transition-colors',
                status === value ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700',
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
            <div key={index} className="h-12 animate-pulse rounded-xl bg-slate-100" />
          ))}
        </div>
      ) : list.isError ? (
        <div className="px-5 py-8">
          <EmptyState
            title="Approvals could not be loaded"
            message={(list.error as Error)?.message}
            action={<Button variant="primary" onClick={() => void list.refetch()}>Retry</Button>}
          />
        </div>
      ) : items.length === 0 ? (
        <div className="px-5 py-8">
          <EmptyState icon={<CheckSquare size={26} />} title="No approvals in this lane" message="Requests appear here as soon as an operator files one." />
        </div>
      ) : (
        <TableShell>
          <Thead>
            <Th>Request</Th>
            <Th>Requester</Th>
            <Th>Approvals</Th>
            <Th>Status</Th>
            <Th>Created</Th>
            <Th>Due</Th>
            <Th>Actions</Th>
          </Thead>
          <tbody>
            {items.map((approval) => {
              const approvals = (approval.decisions ?? []).filter((item) => item.decision === 'approve').length;
              const ownRequest = approval.requester === currentUser;
              const decidable = approval.status === 'pending' && canWrite && !ownRequest;
              return (
                <Tr key={approval.id}>
                  <Td>
                    <button
                      type="button"
                      onClick={() => setInspectFor(approval)}
                      className="min-w-0 text-left group"
                    >
                      <p className="truncate font-semibold text-slate-900 group-hover:text-teal-600">{approval.title}</p>
                      <p className="font-mono text-[11px] text-slate-400">{approval.module} · {approval.action}</p>
                    </button>
                  </Td>
                  <Td className="font-mono text-xs">{approval.requester}</Td>
                  <Td className="font-mono text-xs">{approvals} / {approval.requiredApprovals}</Td>
                  <Td>
                    <TicketStagePill
                      resource="commonApprovals"
                      row={approval as unknown as Record<string, unknown>}
                      showProgress
                    />
                  </Td>
                  <Td className="font-mono text-xs text-slate-500">{relativeTime(approval.createdAt)}</Td>
                  <Td className="font-mono text-xs text-slate-500">{approval.dueAt ? relativeTime(approval.dueAt) : '—'}</Td>
                  <Td>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setInspectFor(approval)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <Eye size={12} /> Flow
                      </button>
                      {decidable ? (
                        <>
                          <button type="button" data-action="approval-approve" title={`Approve ${approval.title}`} onClick={() => { setDecisionFor(approval); setDecision('approve'); }} className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100">
                            <CheckCircle2 size={12} /> Approve
                          </button>
                          <button type="button" data-action="approval-reject" title={`Reject ${approval.title}`} onClick={() => { setDecisionFor(approval); setDecision('reject'); }} className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100">
                            <XCircle size={12} /> Reject
                          </button>
                        </>
                      ) : (
                        <span className="text-xs text-slate-400">{ownRequest ? 'Your request' : ''}</span>
                      )}
                    </div>
                  </Td>
                </Tr>
              );
            })}
          </tbody>
        </TableShell>
      )}

      <NewApprovalModal open={formOpen} onClose={() => setFormOpen(false)} onCreated={done} />
      <DecisionModal approval={decisionFor} decision={decision} onClose={() => { setDecisionFor(null); setDecision(null); }} onDone={done} />
      <Modal
        open={Boolean(inspectFor)}
        onClose={closeInspect}
        title={inspectFor?.title || 'Approval flow'}
        eyebrow={inspectFor ? `${inspectFor.module} · ${inspectFor.action}` : 'APPROVAL'}
        wide
        footer={
          inspectFor && inspectFor.status === 'pending' && canWrite && inspectFor.requester !== currentUser ? (
            <div className="flex gap-2">
              <Button variant="ghost" onClick={closeInspect}>Đóng</Button>
              <Button
                variant="danger"
                title={`Reject ${inspectFor.title}`}
                onClick={() => {
                  const target = inspectFor;
                  closeInspect();
                  setDecisionFor(target);
                  setDecision('reject');
                }}
              >
                <XCircle size={14} /> Từ chối
              </Button>
              <Button
                variant="primary"
                title={`Approve ${inspectFor.title}`}
                onClick={() => {
                  const target = inspectFor;
                  closeInspect();
                  setDecisionFor(target);
                  setDecision('approve');
                }}
              >
                <CheckCircle2 size={14} /> Phê duyệt
              </Button>
            </div>
          ) : undefined
        }
      >
        {inspectFor ? (
          <div className="space-y-4">
            <TicketWorkflowStepper
              resource="commonApprovals"
              record={inspectFor as unknown as Record<string, unknown>}
            />
            <DecisionPreReviewCard
              resource="commonApprovals"
              record={inspectFor as unknown as Record<string, unknown>}
              autoEvaluate
            />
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
                    ...(payload && typeof payload === 'object'
                      ? (payload as Record<string, unknown>)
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
