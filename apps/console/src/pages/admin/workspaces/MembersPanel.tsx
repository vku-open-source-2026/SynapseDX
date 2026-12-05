// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Pencil, Plus, RefreshCw, ShieldCheck } from 'lucide-react';
import { api } from '../../../lib/api';
import { formatApiError } from '../../../lib/httpClient';
import { Button, Card, EmptyState, Field, Skeleton, SmallButton, TableShell, Td, Th, Thead, Tr, inputClassName, selectClassName } from '../../../components/ui';
import { Modal, ModalError } from '../../../components/Modal';
import { toast } from '../../../stores/toastStore';
import {
  catalogProducts,
  catalogRoles,
  type WorkspaceCatalog,
  type WorkspaceMember,
  type WorkspaceProduct,
} from '../../../lib/workspaces';
import { fetchMembers, updateMemberRoles } from '../../../lib/workspacesApi';
import type { TeamDto } from '../../../types';

const PRODUCT_LABELS: Partial<Record<WorkspaceProduct, string>> = {
  city: 'SynapseCity',
  sos: 'SynapseCity SOS',
  dx: 'Capability templates',
};

/**
 * Member products and their assignable roles come from the workspace catalog
 * the capability service advertises — never from a hardcoded list, so a new
 * product or role ships without editing this panel.
 */
export function MembersPanel({ catalog, onChanged }: { catalog: WorkspaceCatalog | null; onChanged: () => void }) {
  const members = useQuery({ queryKey: ['workspace-members'], queryFn: fetchMembers, retry: false });
  const team = useQuery({
    queryKey: ['management/team', 'members-panel'],
    queryFn: () => api.get<TeamDto>('/v1/capabilities/management/team'),
    retry: false,
    staleTime: 60_000,
  });
  const identityMap = useMemo(() => {
    const map = new Map<string, { displayName?: string; email?: string }>();
    for (const m of team.data?.members ?? []) {
      if (m.id) map.set(m.id, { displayName: m.displayName, email: m.email });
    }
    return map;
  }, [team.data?.members]);
  const [open, setOpen] = useState(false);
  const [editingExisting, setEditingExisting] = useState(false);
  const [subject, setSubject] = useState('');
  const [grants, setGrants] = useState<WorkspaceMember['productRoles']>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const products = catalogProducts(catalog).map((item) => item.product);
  const rolesFor = (product: WorkspaceProduct) => catalogRoles(catalog, product);
  const labelFor = (product: WorkspaceProduct) => PRODUCT_LABELS[product] ?? product;
  const teamMembers = team.data?.members ?? [];
  const edit = (member?: WorkspaceMember) => {
    setEditingExisting(Boolean(member));
    setSubject(member?.subject || '');
    setGrants(structuredClone(member?.productRoles || {}));
    setError('');
    setOpen(true);
  };
  const save = async () => {
    if (!subject.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      await updateMemberRoles(subject.trim(), grants);
      await members.refetch();
      onChanged();
      setOpen(false);
      toast('App membership updated.');
    } catch (e) {
      setError(formatApiError(e, 'App membership could not be updated.'));
    } finally {
      setBusy(false);
    }
  };
  const activeIdentity = subject ? identityMap.get(subject) : undefined;
  return (
    <div className="space-y-5">
      <Card className="p-6">
        <div className="flex flex-wrap justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-teal-600 dark:text-teal-400">App access</p>
            <h2 className="mt-2 text-xl font-semibold text-dx-fg">Members &amp; roles</h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-dx-muted">
              Assign each app independently. A City role never grants SOS access. Each app’s Common workspace uses that app’s members and its own data.
            </p>
          </div>
          <div className="flex items-start gap-2">
            <Button type="button" variant="ghost" onClick={() => void members.refetch()} disabled={members.isFetching}>
              <RefreshCw size={14} aria-hidden="true" /> Refresh
            </Button>
            <Button type="button" variant="primary" onClick={() => edit()}>
              <Plus size={14} aria-hidden="true" /> Add member
            </Button>
          </div>
        </div>
      </Card>

      {members.isLoading ? (
        <div className="space-y-2">
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
        </div>
      ) : members.isError ? (
        <Card className="p-6">
          <ModalError message={formatApiError(members.error, 'Members could not be loaded.')} />
          <Button type="button" className="mt-3" variant="primary" onClick={() => void members.refetch()}>
            Retry
          </Button>
        </Card>
      ) : !(members.data || []).length ? (
        <EmptyState
          title="No app memberships"
          message="Assign a verified organization user to an app to get started."
          action={<Button type="button" variant="primary" onClick={() => edit()}><Plus size={14} aria-hidden="true" /> Add member</Button>}
        />
      ) : (
        <Card>
          <TableShell>
            <Thead>
              <Th>Member</Th>
              {products.map((product) => (
                <Th key={product}>{labelFor(product)}</Th>
              ))}
              <Th>Access</Th>
            </Thead>
            <tbody>
              {members.data?.map((member) => {
                const info = identityMap.get(member.subject);
                const primary = info?.displayName || info?.email || member.subject;
                const secondary =
                  info?.email && info?.displayName
                    ? `${info.email} · ${member.subject}`
                    : info?.email || info?.displayName
                      ? member.subject
                      : null;
                return (
                  <Tr key={member.subject}>
                    <Td>
                      <span className="block font-semibold text-dx-fg">{primary}</span>
                      {secondary ? <span className="block font-mono text-[11px] text-dx-muted">{secondary}</span> : null}
                    </Td>
                    {products.map((product) => (
                      <Td key={product}>
                        {member.productRoles[product]?.length ? (
                          member.productRoles[product]!.join(' · ')
                        ) : (
                          <span className="text-dx-muted">No membership</span>
                        )}
                      </Td>
                    ))}
                    <Td>
                      <SmallButton type="button" onClick={() => edit(member)}>
                        <Pencil size={12} aria-hidden="true" /> Edit app roles
                      </SmallButton>
                    </Td>
                  </Tr>
                );
              })}
            </tbody>
          </TableShell>
        </Card>
      )}

      <Modal
        open={open}
        onClose={() => {
          if (!busy) setOpen(false);
        }}
        dismissible={!busy}
        title="App membership"
        eyebrow="Organization administration"
        footer={
          <>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)} disabled={busy}>
              Cancel
            </Button>
            <Button type="button" variant="primary" onClick={() => void save()} disabled={busy || !subject.trim()}>
              {busy ? 'Saving…' : 'Save app access'}
            </Button>
          </>
        }
      >
        {editingExisting ? (
          <div className="rounded-xl border border-dx-line bg-dx-subtle px-3 py-2 text-xs">
            <span className="block font-semibold text-dx-fg">
              {activeIdentity?.displayName || activeIdentity?.email || subject}
            </span>
            <span className="block font-mono text-[11px] text-dx-muted">
              {activeIdentity?.email ? `${activeIdentity.email} · ` : ''}{subject}
            </span>
          </div>
        ) : (
          <div className="space-y-3">
            {teamMembers.length > 0 ? (
              <Field label="Select organization member">
                <select
                  className={selectClassName}
                  value={teamMembers.some((m) => m.id === subject) ? subject : ''}
                  onChange={(event) => {
                    if (event.target.value) setSubject(event.target.value);
                  }}
                >
                  <option value="">Choose a team member or enter ID below…</option>
                  {teamMembers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.displayName || m.email || m.id} ({m.email || m.id})
                    </option>
                  ))}
                </select>
              </Field>
            ) : null}
            <Field label="Organization user ID" required>
              <input
                className={inputClassName}
                value={subject}
                onChange={(event) => setSubject(event.target.value)}
                placeholder="Verified user ID"
              />
            </Field>
          </div>
        )}
        <div className="mt-5 space-y-4">
          {products.map((product) => {
            const roles = rolesFor(product);
            return (
              <fieldset key={product} className="rounded-xl border border-dx-line p-4">
                <legend className="px-1 text-sm font-semibold text-dx-fg">{labelFor(product)}</legend>
                <p className="mb-3 text-xs text-dx-muted">Operations and this app’s Common workspace</p>
                {roles.length ? (
                  <div className="flex flex-wrap gap-3">
                    {roles.map((role) => (
                      <label key={role} className="flex items-center gap-2 text-xs text-dx-fg">
                        <input
                          type="checkbox"
                          checked={grants[product]?.includes(role) || false}
                          onChange={(event) =>
                            setGrants((current) => ({
                              ...current,
                              [product]: event.target.checked
                                ? [...(current[product] || []), role]
                                : (current[product] || []).filter((value) => value !== role),
                            }))
                          }
                        />
                        {role}
                      </label>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-amber-700 dark:text-amber-300">
                    The catalog did not advertise roles for this app; server-side validation stays authoritative.
                  </p>
                )}
              </fieldset>
            );
          })}
        </div>
        <p className="mt-4 flex gap-2 text-xs leading-5 text-dx-muted">
          <ShieldCheck size={16} className="shrink-0" aria-hidden="true" />
          App admin roles manage business operations. Only the verified organization administrator can open Studio and DX administration.
        </p>
        <div className="mt-3">
          <ModalError message={error} />
        </div>
      </Modal>
    </div>
  );
}
