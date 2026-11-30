// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** Organization API-key management. Plaintext secrets stay in component state only. */
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, KeyRound, RefreshCw, ShieldOff } from 'lucide-react';
import {
  Button,
  Card,
  CardHeader,
  ConfirmDialog,
  EmptyState,
  Field,
  Pill,
  Skeleton,
  SmallButton,
  TableShell,
  Td,
  Th,
  Thead,
  Tr,
  inputClassName,
  selectClassName,
} from '../../components/ui';
import { Modal, ModalError } from '../../components/Modal';
import { api } from '../../lib/api';
import { formatDate } from '../../lib/format';
import { toast } from '../../stores/toastStore';

interface ApiKeyMetadata {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  userId: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  lastUsedAt: string | null;
  createdAt: string | null;
}

interface CreatedApiKey {
  id: string;
  apiKey: string;
  prefix: string;
  name: string;
  scopes: string[];
  expiresInSeconds: number;
  warning: string;
}

interface ApiKeyList {
  account: string;
  accounts: Array<{ id: string; slug?: string; displayName?: string }>;
  keys: ApiKeyMetadata[];
}

type Purpose = 'workspace-admin' | 'tier3-service' | 'unified' | 'custom';

const PRESETS: Record<Exclude<Purpose, 'custom'>, string[]> = {
  'workspace-admin': ['synapsedx:workspace:admin'],
  'tier3-service': ['read', 'write'],
  unified: ['*', 'synapsedx:workspace:admin'],
};

function errorText(error: unknown): string {
  const value = error as { message?: string; code?: string };
  const message = value?.message || 'The capability service refused the request.';
  return value?.code ? `${message} (${value.code})` : message;
}

function statusOf(key: ApiKeyMetadata): 'active' | 'expired' | 'revoked' {
  if (key.revokedAt) return 'revoked';
  if (key.expiresAt && Date.parse(key.expiresAt) <= Date.now()) return 'expired';
  return 'active';
}

export function ApiKeysCard() {
  const queryClient = useQueryClient();
  const [accountId, setAccountId] = useState('');
  const [name, setName] = useState('');
  const [purpose, setPurpose] = useState<Purpose>('workspace-admin');
  const [customScopes, setCustomScopes] = useState('');
  const [expiresDays, setExpiresDays] = useState('90');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [issued, setIssued] = useState<CreatedApiKey | null>(null);
  const [revoking, setRevoking] = useState<ApiKeyMetadata | null>(null);

  const keys = useQuery({
    queryKey: ['management/api-keys', accountId],
    queryFn: () => api.get<ApiKeyList>(`/v1/capabilities/management/api-keys${accountId ? `?accountId=${encodeURIComponent(accountId)}` : ''}`),
    retry: false,
  });

  useEffect(() => {
    if (keys.data?.account && !accountId) setAccountId(keys.data.account);
  }, [keys.data, accountId]);

  const create = async () => {
    if (busy) return;
    setError(null);
    if (!name.trim()) {
      setError('A key name is required.');
      return;
    }
    const days = Number(expiresDays);
    if (!Number.isInteger(days) || days < 1 || days > 3650) {
      setError('Expiry must be between 1 and 3650 days.');
      return;
    }
    const scopes = purpose === 'custom'
      ? customScopes.split(/[\s,]+/).map((scope) => scope.trim()).filter(Boolean)
      : PRESETS[purpose];
    if (!scopes.length) {
      setError('Enter at least one scope.');
      return;
    }
    setBusy('create');
    try {
      const result = await api.post<{ key: CreatedApiKey }>('/v1/capabilities/management/api-keys', {
        accountId,
        name: name.trim(),
        scopes,
        expiresInSeconds: days * 86400,
      });
      setIssued(result.key);
      setName('');
      setCustomScopes('');
      await keys.refetch();
      await queryClient.invalidateQueries({ queryKey: ['management/summary'] });
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(null);
    }
  };

  const copyKey = async () => {
    if (!issued) return;
    try {
      await navigator.clipboard.writeText(issued.apiKey);
      toast('API key copied. Store it in the server environment now.');
    } catch {
      toast('Clipboard access was refused. Select the key text manually.', 'warn');
    }
  };

  const confirmRevoke = async () => {
    if (!revoking || busy) return;
    setBusy(revoking.id);
    try {
      await api.del(`/v1/capabilities/management/api-keys/${encodeURIComponent(revoking.id)}`);
      toast('API key revoked.');
      setRevoking(null);
      await keys.refetch();
      await queryClient.invalidateQueries({ queryKey: ['management/summary'] });
    } catch (failure) {
      toast(errorText(failure), 'bad');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader
          eyebrow="MACHINE CREDENTIALS"
          title="API keys"
          description="Create organization-scoped keys for Tier-3 services, plugin sync and the MCP builder. Secrets are shown once and never stored by the console."
          actions={
            <Button variant="ghost" onClick={() => void keys.refetch()} disabled={keys.isFetching}>
              <RefreshCw size={14} /> Refresh
            </Button>
          }
        />
        <div className="grid gap-3 px-5 py-4 md:grid-cols-2 xl:grid-cols-[1fr_1.2fr_1fr_120px_auto] xl:items-end">
          <Field label="Account">
            <select
              className={selectClassName}
              value={accountId}
              onChange={(event) => setAccountId(event.target.value)}
              disabled={!keys.data?.accounts.length}
            >
              {(keys.data?.accounts ?? []).map((account) => (
                <option key={account.id} value={account.id}>
                  {account.displayName || account.slug || account.id}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Name" required>
            <input
              className={inputClassName}
              value={name}
              maxLength={100}
              placeholder="City plugin sync"
              onChange={(event) => setName(event.target.value)}
            />
          </Field>
          <Field label="Purpose">
            <select
              className={selectClassName}
              value={purpose}
              onChange={(event) => setPurpose(event.target.value as Purpose)}
            >
              <option value="workspace-admin">Plugin workspace admin only</option>
              <option value="tier3-service">Tier-3 service (read + write)</option>
              <option value="unified">City + SOS unified (data + plugin admin)</option>
              <option value="custom">Custom scopes</option>
            </select>
          </Field>
          <Field label="Expires in days">
            <input
              className={inputClassName}
              type="number"
              min={1}
              max={3650}
              value={expiresDays}
              onChange={(event) => setExpiresDays(event.target.value)}
            />
          </Field>
          <Button variant="primary" onClick={() => void create()} disabled={Boolean(busy)}>
            <KeyRound size={14} /> {busy === 'create' ? 'Creating…' : 'Create key'}
          </Button>
          {purpose === 'custom' ? (
            <Field label="Scopes (comma or space separated)">
              <input
                className={inputClassName}
                value={customScopes}
                placeholder="read, write"
                onChange={(event) => setCustomScopes(event.target.value)}
              />
            </Field>
          ) : null}
        </div>
        <div className="px-5 pb-4">
          <ModalError message={error} />
          <p className="text-xs leading-5 text-slate-500 dark:text-slate-400">
            Workspace-admin keys can manage plugins/workflow artifacts but do not grant generic dataset access,
            create memberships or submit human forms. Tier-3 service keys carry tenant data read/write authority.
            Never put a key in a URL, source file,
            plugin bundle, chat message or log; pass it only through the process environment.
          </p>
        </div>
      </Card>

      {keys.isLoading ? (
        <Skeleton className="h-56 w-full" />
      ) : keys.isError ? (
        <Card className="p-6">
          <ModalError message={errorText(keys.error)} />
          <Button className="mt-3" variant="primary" onClick={() => void keys.refetch()}>Retry</Button>
        </Card>
      ) : (keys.data?.keys ?? []).length === 0 ? (
        <Card className="p-6">
          <EmptyState icon={<KeyRound size={20} />} title="No API keys" message="Create a scoped key for a Tier-3 deployment or plugin automation." />
        </Card>
      ) : (
        <Card>
          <TableShell>
            <Thead>
              <Th>Name</Th>
              <Th>Prefix</Th>
              <Th>Scopes</Th>
              <Th>Status</Th>
              <Th>Created</Th>
              <Th>Expires</Th>
              <Th>Last used</Th>
              <Th><span className="sr-only">Actions</span></Th>
            </Thead>
            <tbody>
              {(keys.data?.keys ?? []).map((key) => {
                const status = statusOf(key);
                return (
                  <Tr key={key.id}>
                    <Td className="font-medium">{key.name || 'Unnamed key'}</Td>
                    <Td className="font-mono text-xs">{key.prefix ? `${key.prefix}…` : '—'}</Td>
                    <Td className="text-xs">{key.scopes.join(', ') || '—'}</Td>
                    <Td>
                      <Pill tone={status === 'active' ? 'ok' : status === 'expired' ? 'warn' : 'bad'}>{status}</Pill>
                    </Td>
                    <Td className="text-xs text-slate-500">{key.createdAt ? formatDate(key.createdAt) : '—'}</Td>
                    <Td className="text-xs text-slate-500">{key.expiresAt ? formatDate(key.expiresAt) : '—'}</Td>
                    <Td className="text-xs text-slate-500">{key.lastUsedAt ? formatDate(key.lastUsedAt) : '—'}</Td>
                    <Td>
                      <SmallButton
                        type="button"
                        variant="danger"
                        onClick={() => setRevoking(key)}
                        disabled={status === 'revoked' || Boolean(busy)}
                      >
                        <ShieldOff size={13} /> Revoke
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
        open={Boolean(issued)}
        onClose={() => setIssued(null)}
        title="Copy this API key now"
        footer={
          <>
            <Button variant="ghost" onClick={() => void copyKey()}>
              <Copy size={14} /> Copy key
            </Button>
            <Button variant="primary" onClick={() => setIssued(null)}>I stored it</Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {issued?.warning || 'This is the only time the plaintext API key is shown.'} Closing this dialog discards it from browser state.
          </p>
          <code className="block select-all break-all rounded-xl bg-slate-950 px-3 py-3 font-mono text-xs text-emerald-200">
            {issued?.apiKey}
          </code>
          <p className="text-xs text-amber-700 dark:text-amber-300">
            Set it as <code>SYNAPSEDX_API_KEY</code> in the Tier-3 environment. Do not paste it into chat, source code, URLs, bundles, audit fields or logs.
          </p>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(revoking)}
        title="Revoke this API key?"
        message={`${revoking?.name || 'This key'} will stop working immediately. Tier-3 services using it must be updated first.`}
        label="Revoke key"
        danger
        busy={Boolean(busy && revoking)}
        onCancel={() => setRevoking(null)}
        onConfirm={() => void confirmRevoke()}
      />
    </div>
  );
}
