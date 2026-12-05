// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** Team and roles: tenant members, role assignment and policy visibility (Tier-1 owned). */
import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Search, ShieldCheck, Trash2, UserCog, Users } from 'lucide-react';
import { api } from '../../lib/api';
import { formatApiError } from '../../lib/httpClient';
import { useAdminT } from '../../lib/i18n-context';
import { can } from '../../lib/rbac';
import { useAuthStore } from '../../stores/authStore';
import { useToastStore } from '../../stores/toastStore';
import {
  Button,
  Card,
  CardHeader,
  Chip,
  ConfirmDialog,
  EmptyState,
  Field,
  Pill,
  Skeleton,
  SmallButton,
  TableShell,
  Thead,
  Th,
  Td,
  Tr,
  inputClassName,
  selectClassName,
} from '../../components/ui';
import { Modal, ModalError } from '../../components/Modal';
import type { TeamDto } from '../../types';

interface RoleAssignment {
  id?: string;
  roleId?: string;
  slug?: string;
  name?: string;
}

function assignmentRoleId(assignment: RoleAssignment | string): string {
  return typeof assignment === 'string' ? assignment : assignment.id || assignment.roleId || '';
}
function assignmentRoleLabel(assignment: RoleAssignment | string): string {
  if (typeof assignment === 'string') return assignment;
  return assignment.slug || assignment.name || assignment.id || assignment.roleId || 'role';
}

function NewRoleModal({
  open,
  accountId,
  onClose,
  onCreated,
}: {
  open: boolean;
  accountId?: string;
  onClose: () => void;
  onCreated: () => void;
}) {
  const push = useToastStore((state) => state.push);
  const t = useAdminT();
  const [slug, setSlug] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setSlug('');
      setDescription('');
      setError(null);
    }
  }, [open]);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const value = slug.trim().toLowerCase();
    if (!/^[a-z0-9-]+$/.test(value)) {
      setError(t('Slug chỉ được chứa chữ thường, số hoặc dấu gạch ngang (-).', 'Slug must use lowercase letters, digits or hyphens.'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.post('/v1/capabilities/management/team/roles', {
        slug: value,
        description: description.trim(),
        ...(accountId ? { accountId } : {}),
      });
      push(t('Đã tạo vai trò. Hãy gán cho thành viên bên dưới.', 'Role created. Assign it to a team member.'));
      onCreated();
      onClose();
    } catch (failure) {
      setError(formatApiError(failure, t('Không tạo được vai trò.', 'The role could not be created.')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => { if (!busy) onClose(); }}
      dismissible={!busy}
      title={t('Tạo vai trò mới', 'New role')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>{t('Hủy', 'Cancel')}</Button>
          <Button variant="primary" form="role-form" type="submit" disabled={busy || !slug.trim()}>
            {busy ? t('Đang tạo…', 'Creating…') : t('Tạo vai trò', 'Create role')}
          </Button>
        </>
      }
    >
      <form id="role-form" onSubmit={submit} className="grid gap-4">
        <Field label={t('Mã vai trò (slug)', 'Role slug')} required help={t('Chữ thường, số hoặc dấu gạch ngang; dùng trong chính sách định danh.', 'Lowercase letters, digits or hyphens; used by the identity policy.')}>
          <input className={inputClassName} value={slug} onChange={(event) => setSlug(event.target.value)} placeholder="moderator" required />
        </Field>
        <Field label={t('Mô tả', 'Description')}>
          <textarea className={inputClassName} rows={3} value={description} onChange={(event) => setDescription(event.target.value)} />
        </Field>
        <ModalError message={error} />
      </form>
    </Modal>
  );
}

export function TeamPage() {
  const context = useAuthStore((state) => state.context);
  const queryClient = useQueryClient();
  const push = useToastStore((state) => state.push);
  const t = useAdminT();
  const navigate = useNavigate();
  const search = useSearch({ from: '/admin/team' }) as unknown as { q?: string };
  const [accountId, setAccountId] = useState<string>('');
  const [query, setQuery] = useState(() => search?.q ?? '');
  const [newRoleOpen, setNewRoleOpen] = useState(false);
  const [assignSelections, setAssignSelections] = useState<Record<string, string>>({});
  const [pendingUserId, setPendingUserId] = useState<string | null>(null);
  const [removeTarget, setRemoveTarget] = useState<{ userId: string; roleId: string; roleLabel: string; memberLabel: string } | null>(null);
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [memberLimit, setMemberLimit] = useState(20);

  const readable = can(context, 'users:read');
  const writable = can(context, 'users:write') || context?.isOrganizationAdmin === true;

  const teamQuery = useQuery({
    queryKey: ['management/team', accountId || 'default'],
    enabled: readable,
    queryFn: () =>
      api.get<TeamDto>(
        accountId
          ? `/v1/capabilities/management/team?accountId=${encodeURIComponent(accountId)}`
          : '/v1/capabilities/management/team',
      ),
    retry: false,
  });
  const data = teamQuery.data;
  const members = data?.members ?? [];
  const roles = data?.roles ?? [];
  const policies = data?.policies ?? [];
  const accounts = data?.accounts ?? [];
  const activeAccount = data?.account || accountId;

  useEffect(() => {
    if (data?.account && !accountId) setAccountId(data.account);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.account]);

  useEffect(() => {
    const trimmed = query || undefined;
    if ((search?.q || undefined) === trimmed) return;
    void navigate({
      to: '/admin/team',
      search: { q: trimmed } as never,
      replace: true,
    });
  }, [navigate, query, search?.q]);

  const invalidate = () => void queryClient.invalidateQueries({ queryKey: ['management/team'] });

  const assignMutation = useMutation({
    mutationFn: ({ userId, roleId }: { userId: string; roleId: string }) => {
      setPendingUserId(userId);
      return api.post(`/v1/capabilities/management/team/${encodeURIComponent(userId)}/roles`, { roleId });
    },
    onSuccess: () => {
      invalidate();
      push(t('Đã gán vai trò.', 'Role assigned.'));
    },
    onError: (failure: Error) => push(formatApiError(failure, t('Không thể gán vai trò.', 'The role could not be assigned.')), 'bad'),
    onSettled: () => setPendingUserId(null),
  });

  const removeMutation = useMutation({
    mutationFn: ({ userId, roleId }: { userId: string; roleId: string }) =>
      api.del(`/v1/capabilities/management/team/${encodeURIComponent(userId)}/roles/${encodeURIComponent(roleId)}`),
    onSuccess: () => {
      invalidate();
      setRemoveTarget(null);
      push(t('Đã gỡ vai trò.', 'Role removed.'));
    },
    onError: (failure: Error) => push(formatApiError(failure, t('Không thể gỡ vai trò.', 'The role could not be removed.')), 'bad'),
  });

  const filteredMembers = useMemo(() => {
    const q = query.trim().toLowerCase();
    return members.filter((member) => {
      if (roleFilter === 'no-roles') {
        if ((member.roles ?? []).length > 0) return false;
      } else if (roleFilter !== 'all') {
        const slugs = (member.roles ?? []).map((assignment) =>
          assignmentRoleLabel(assignment as RoleAssignment).toLowerCase(),
        );
        const ids = (member.roles ?? []).map((assignment) =>
          assignmentRoleId(assignment as RoleAssignment).toLowerCase(),
        );
        if (!slugs.includes(roleFilter.toLowerCase()) && !ids.includes(roleFilter.toLowerCase())) return false;
      }
      if (!q) return true;
      const haystack = `${member.displayName || ''} ${member.email || ''} ${member.id || ''}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [members, query, roleFilter]);
  const visibleMembers = filteredMembers.slice(0, query.trim() ? 50 : memberLimit);

  if (!readable) {
    return (
      <Card className="p-6">
        <p className="text-sm font-semibold text-red-700 dark:text-red-300">
          {t('Quản lý đội ngũ yêu cầu quyền quản trị viên.', 'Team administration requires an administrator.')}
        </p>
      </Card>
    );
  }

  const roleSlug = (role: { id?: string; slug?: string; name?: string }) => role.slug || role.name || role.id || '';

  return (
    <div className="space-y-6">
      <Card className="overflow-hidden">
        <CardHeader
          eyebrow={t('KIỂM SOÁT TRUY CẬP', 'ACCESS CONTROL')}
          title={t('Đội ngũ và vai trò', 'Team and roles')}
          description={t(
            'Thành viên được quản lý tại dịch vụ định danh (IAM) của tổ chức; trang này dùng để gán vai trò và mọi thay đổi đều được kiểm toán.',
            'Organization membership is managed in identity administration. Use this view to assign or remove roles; all changes are audited.',
          )}
          actions={
            <>
              {accounts.length > 0 ? (
                <select
                  className={`${selectClassName} w-44`}
                  aria-label={t('Tài khoản', 'Account')}
                  id="team-account"
                  value={activeAccount || ''}
                  onChange={(event) => setAccountId(event.target.value)}
                >
                  {accounts.map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.displayName || account.slug || account.id}
                    </option>
                  ))}
                </select>
              ) : null}
              {writable ? (
                <Button variant="primary" data-action="new-role" onClick={() => setNewRoleOpen(true)}>
                  <UserCog size={16} aria-hidden="true" /> {t('Tạo vai trò', 'New role')}
                </Button>
              ) : null}
              <Pill>
                <span aria-live="polite">
                  {members.length} {t('thành viên', `member${members.length === 1 ? '' : 's'}`)}
                </span>
              </Pill>
            </>
          }
        />
        <div className="flex flex-wrap items-center gap-2 border-b border-dx-line px-5 py-3">
          <div className="relative min-w-[220px] flex-1">
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-dx-muted" aria-hidden="true" />
            <input
              id="team-search"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t('Tìm tên, email hoặc ID thành viên…', 'Search member, email or id…')}
              aria-label={t('Tìm thành viên', 'Search members')}
              className={`${inputClassName} pl-9`}
            />
          </div>
          <select
            aria-label={t('Lọc theo vai trò', 'Filter by role')}
            className={`${selectClassName} w-40`}
            value={roleFilter}
            onChange={(event) => setRoleFilter(event.target.value)}
          >
            <option value="all">{t('Tất cả vai trò', 'All roles')}</option>
            <option value="no-roles">{t('Chưa có vai trò', 'No roles')}</option>
            {roles.map((role) => (
              <option key={role.id} value={roleSlug(role)}>
                {roleSlug(role)}
              </option>
            ))}
          </select>
          <span aria-live="polite" className="text-xs text-dx-muted">
            {t('Hiển thị', 'Showing')} {visibleMembers.length} / {filteredMembers.length}
          </span>
        </div>

        {teamQuery.isLoading ? (
          <div className="grid gap-3 px-5 py-6">
            {Array.from({ length: 3 }).map((_, index) => (
              <Skeleton key={index} className="h-12 w-full rounded-xl" />
            ))}
          </div>
        ) : teamQuery.isError ? (
          <div className="px-5 py-8">
            <EmptyState
              title={t('Không tải được danh sách đội ngũ', 'The team could not be loaded')}
              message={formatApiError(teamQuery.error)}
              action={<Button variant="primary" onClick={() => void teamQuery.refetch()}>{t('Thử lại', 'Retry')}</Button>}
            />
          </div>
        ) : members.length === 0 ? (
          <div className="px-5 py-8">
            <EmptyState
              icon={<Users size={26} aria-hidden="true" />}
              title={t('Chưa có thành viên nào trong tổ chức này', 'No members are visible for this tenant')}
              message={t('Hãy mời hoặc cấp quyền thành viên trong trang quản trị tổ chức (IAM), hoặc chuyển tài khoản.', 'Invite members in your organization IAM console, or switch account above.')}
              action={
                <Link to="/admin/settings" className="text-xs font-semibold text-dx-accent hover:underline">
                  {t('Kiểm tra thông tin tổ chức →', 'Check tenant settings →')}
                </Link>
              }
            />
          </div>
        ) : filteredMembers.length === 0 ? (
          <div className="px-5 py-8">
            <EmptyState
              icon={<Users size={24} aria-hidden="true" />}
              title={t('Không tìm thấy thành viên phù hợp', 'No matching members')}
              message={t('Thử từ khóa khác hoặc xóa bộ lọc vai trò.', 'Try another search term or clear the role filter.')}
              action={
                <Button variant="ghost" onClick={() => { setQuery(''); setRoleFilter('all'); }}>
                  {t('Xóa bộ lọc', 'Clear filters')}
                </Button>
              }
            />
          </div>
        ) : (
          <>
          <TableShell>
            <Thead>
              <Th>{t('Thành viên', 'Member')}</Th>
              <Th>{t('Vai trò', 'Roles')}</Th>
              <Th>{t('Gán vai trò', 'Assign')}</Th>
            </Thead>
            <tbody>
              {visibleMembers.map((member) => {
                const current = member.roles ?? [];
                const selectedRole = assignSelections[member.id] ?? roles[0]?.id ?? '';
                const isRowAssigning = assignMutation.isPending && pendingUserId === member.id;
                const memberDisplay = member.displayName || member.email || member.id;
                return (
                  <Tr key={member.id} data-team-row>
                    <Td>
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-dx-fg">{memberDisplay}</p>
                        <p className="truncate font-mono text-[11px] text-dx-muted">{member.email || member.id}</p>
                      </div>
                    </Td>
                    <Td>
                      <div className="flex max-w-xs flex-wrap gap-1.5">
                        {current.length === 0 ? <span className="text-xs text-dx-muted">{t('Chưa có vai trò', 'No roles')}</span> : null}
                        {current.map((assignment, index) => {
                          const roleId = assignmentRoleId(assignment as RoleAssignment);
                          const label = assignmentRoleLabel(assignment as RoleAssignment);
                          return (
                            <span key={`${roleId}-${index}`} className="inline-flex items-center gap-1 rounded-full border border-dx-line bg-dx-subtle py-0.5 pl-2.5 pr-1 text-[11px] font-medium text-dx-fg">
                              {label}
                              {writable ? (
                                <button
                                  type="button"
                                  aria-label={`Remove ${label} from ${memberDisplay}`}
                                  className="inline-flex h-6 w-6 items-center justify-center rounded-full text-dx-muted hover:bg-red-100 hover:text-red-700 disabled:opacity-40 dark:hover:bg-red-950/60 dark:hover:text-red-300"
                                  disabled={removeMutation.isPending}
                                  onClick={() =>
                                    setRemoveTarget({
                                      userId: member.id,
                                      roleId,
                                      roleLabel: label,
                                      memberLabel: memberDisplay,
                                    })
                                  }
                                >
                                  <Trash2 size={12} aria-hidden="true" />
                                </button>
                              ) : null}
                            </span>
                          );
                        })}
                      </div>
                    </Td>
                    <Td>
                      {!writable ? (
                        <span className="text-xs text-dx-muted">{t('Chỉ xem', 'Read only')}</span>
                      ) : roles.length > 0 ? (
                        <div className="flex items-center gap-2">
                          <select
                            className={`${selectClassName} w-36`}
                            data-role-select={member.id}
                            aria-label={`Role for ${member.email || member.id}`}
                            value={selectedRole}
                            onChange={(event) => setAssignSelections((curr) => ({ ...curr, [member.id]: event.target.value }))}
                          >
                            {roles.map((role) => (
                              <option key={role.id} value={role.id}>{roleSlug(role)}</option>
                            ))}
                          </select>
                          <SmallButton
                            variant="ghost"
                            data-action="assign-role"
                            disabled={assignMutation.isPending}
                            onClick={() => {
                              if (!selectedRole) {
                                push(t('Hãy chọn một vai trò trước.', 'Choose a role first.'), 'warn');
                                return;
                              }
                              assignMutation.mutate({ userId: member.id, roleId: selectedRole });
                            }}
                          >
                            {isRowAssigning ? t('Đang gán…', 'Assigning…') : t('Gán', 'Assign')}
                          </SmallButton>
                        </div>
                      ) : (
                        <span className="text-xs text-dx-muted">{t('Hãy tạo vai trò trước', 'Create a role first')}</span>
                      )}
                    </Td>
                  </Tr>
                );
              })}
            </tbody>
          </TableShell>
          {filteredMembers.length > visibleMembers.length ? (
            <div className="flex justify-center border-t border-dx-line px-5 py-3">
              <Button variant="ghost" onClick={() => setMemberLimit((current) => current + 20)}>
                {t(
                  `Xem thêm ${Math.min(20, filteredMembers.length - visibleMembers.length)}`,
                  `Show ${Math.min(20, filteredMembers.length - visibleMembers.length)} more`,
                )}
              </Button>
            </div>
          ) : null}
          </>
        )}
      </Card>

      <section className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-dx-muted">{t('Vai trò', 'Roles')}</p>
          <h2 className="mt-0.5 text-lg font-semibold tracking-tight text-dx-fg">
            {roles.length} {t('vai trò', `role${roles.length === 1 ? '' : 's'}`)}
          </h2>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {roles.length ? roles.map((role) => <Chip key={role.id}>{roleSlug(role)}</Chip>) : <p className="text-sm text-dx-muted">{t('Chưa có vai trò', 'No roles')}</p>}
          </div>
        </Card>
        <Card className="p-5">
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-dx-muted">{t('Chính sách', 'Policies')}</p>
          <h2 className="mt-0.5 text-lg font-semibold tracking-tight text-dx-fg">
            {policies.length} {t('chính sách', policies.length === 1 ? 'policy' : 'policies')}
          </h2>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {policies.length ? policies.map((policy) => <Chip key={policy.id}>{policy.name || policy.id}</Chip>) : <p className="text-sm text-dx-muted">{t('Chưa có chính sách', 'No policies')}</p>}
          </div>
          <div className="mt-4 flex items-center gap-2 text-xs text-dx-muted">
            <ShieldCheck size={14} className="text-emerald-500" aria-hidden="true" />
            {t('Chính sách quyền được kiểm tra ở dịch vụ định danh trên mọi yêu cầu.', 'Policy evaluation happens on every request.')}
          </div>
        </Card>
      </section>

      <NewRoleModal open={newRoleOpen} accountId={accountId || undefined} onClose={() => setNewRoleOpen(false)} onCreated={invalidate} />
      <ConfirmDialog
        open={Boolean(removeTarget)}
        title={removeTarget ? t(`Gỡ vai trò "${removeTarget.roleLabel}"?`, `Remove role "${removeTarget.roleLabel}"?`) : ''}
        message={
          removeTarget
            ? t(
                `Thành viên ${removeTarget.memberLabel} sẽ mất ngay các quyền đi kèm vai trò "${removeTarget.roleLabel}".`,
                `${removeTarget.memberLabel} will immediately lose all permissions granted by "${removeTarget.roleLabel}".`,
              )
            : ''
        }
        label={t('Gỡ vai trò', 'Remove role')}
        busyLabel={t('Đang gỡ…', 'Removing…')}
        danger
        busy={removeMutation.isPending}
        onCancel={() => setRemoveTarget(null)}
        onConfirm={() => {
          if (removeTarget && !removeMutation.isPending) {
            removeMutation.mutate({ userId: removeTarget.userId, roleId: removeTarget.roleId });
          }
        }}
      />
    </div>
  );
}
