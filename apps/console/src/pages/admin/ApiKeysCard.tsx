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
import { formatApiError } from '../../lib/httpClient';
import { useAdminT } from '../../lib/i18n-context';
import { formatDate, statusLabel } from '../../lib/format';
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

function statusOf(key: ApiKeyMetadata): 'active' | 'expired' | 'revoked' {
  if (key.revokedAt) return 'revoked';
  if (key.expiresAt && Date.parse(key.expiresAt) <= Date.now()) return 'expired';
  return 'active';
}

export function ApiKeysCard() {
  const queryClient = useQueryClient();
  const t = useAdminT();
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
    if (busy || !accountId) return;
    setError(null);
    if (!name.trim()) {
      setError(t('Tên khóa API là bắt buộc.', 'A key name is required.'));
      return;
    }
    const days = Number(expiresDays);
    if (!Number.isInteger(days) || days < 1 || days > 3650) {
      setError(t('Thời hạn phải từ 1 đến 3650 ngày.', 'Expiry must be between 1 and 3650 days.'));
      return;
    }
    const scopes = purpose === 'custom'
      ? customScopes.split(/[\s,]+/).map((scope) => scope.trim()).filter(Boolean)
      : PRESETS[purpose];
    if (!scopes.length) {
      setError(t('Nhập ít nhất một phạm vi quyền (scope).', 'Enter at least one scope.'));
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
      setError(formatApiError(failure, t('Không thể tạo khóa API.', 'Could not create API key.')));
    } finally {
      setBusy(null);
    }
  };

  const copyKey = async () => {
    if (!issued) return;
    try {
      await navigator.clipboard.writeText(issued.apiKey);
      toast(t('Đã sao chép khóa API. Hãy lưu vào biến môi trường máy chủ ngay.', 'API key copied. Store it in the server environment now.'));
    } catch {
      toast(t('Trình duyệt từ chối clipboard. Hãy chọn và sao chép thủ công.', 'Clipboard access was refused. Select the key text manually.'), 'warn');
    }
  };

  const confirmRevoke = async () => {
    if (!revoking || busy) return;
    setBusy(revoking.id);
    try {
      await api.del(`/v1/capabilities/management/api-keys/${encodeURIComponent(revoking.id)}`);
      toast(t('Đã thu hồi khóa API.', 'API key revoked.'));
      setRevoking(null);
      await keys.refetch();
      await queryClient.invalidateQueries({ queryKey: ['management/summary'] });
    } catch (failure) {
      toast(formatApiError(failure, t('Không thể thu hồi khóa API.', 'Could not revoke API key.')), 'bad');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader
          eyebrow={t('KHÓA XÁC THỰC MÁY', 'MACHINE CREDENTIALS')}
          title={t('Khóa API (API keys)', 'API keys')}
          description={t(
            'Tạo khóa phạm vi tổ chức cho dịch vụ tích hợp, đồng bộ workspace và công cụ MCP. Giá trị khóa chỉ hiển thị một lần.',
            'Create organization-scoped keys for downstream services, workspace sync and the MCP builder. Secrets are shown once and never stored by the console.',
          )}
          actions={
            <Button variant="ghost" onClick={() => void keys.refetch()} disabled={keys.isFetching}>
              <RefreshCw size={14} className={keys.isFetching ? 'animate-spin' : undefined} aria-hidden="true" /> {t('Làm mới', 'Refresh')}
            </Button>
          }
        />
        <div className="grid gap-3 px-5 py-4 md:grid-cols-2 xl:grid-cols-[1fr_1.2fr_1fr_120px_auto] xl:items-end">
          <Field label={t('Tài khoản', 'Account')}>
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
          <Field label={t('Tên khóa', 'Name')} required>
            <input
              className={inputClassName}
              value={name}
              maxLength={100}
              placeholder={t('Đồng bộ workspace sản phẩm', 'Product plugin sync')}
              onChange={(event) => setName(event.target.value)}
            />
          </Field>
          <Field label={t('Mục đích', 'Purpose')}>
            <select
              className={selectClassName}
              value={purpose}
              onChange={(event) => setPurpose(event.target.value as Purpose)}
            >
              <option value="workspace-admin">{t('Chỉ quản trị Workspace Studio', 'Workspace admin only')}</option>
              <option value="tier3-service">{t('Dịch vụ sản phẩm (đọc + ghi)', 'Product service (read + write)')}</option>
              <option value="unified">{t('Toàn quyền dữ liệu & workspace', 'Unified (data + workspace admin)')}</option>
              <option value="custom">{t('Phạm vi tùy chỉnh', 'Custom scopes')}</option>
            </select>
          </Field>
          <Field label={t('Hạn (ngày)', 'Expires in days')}>
            <input
              className={inputClassName}
              type="number"
              min={1}
              max={3650}
              value={expiresDays}
              onChange={(event) => setExpiresDays(event.target.value)}
            />
          </Field>
          <Button variant="primary" onClick={() => void create()} disabled={Boolean(busy) || keys.isLoading || !accountId}>
            <KeyRound size={14} aria-hidden="true" /> {busy === 'create' ? t('Đang tạo…', 'Creating…') : t('Tạo khóa', 'Create key')}
          </Button>
          {purpose === 'custom' ? (
            <Field label={t('Phạm vi (cách bằng dấu phẩy hoặc khoảng trắng)', 'Scopes (comma or space separated)')}>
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
          <p className="text-xs leading-5 text-dx-muted">
            {t(
              'Khóa quản trị workspace chỉ thao tác trên cấu hình plugin/workflow. Không đưa khóa vào URL, mã nguồn, chat hay log; chỉ truyền qua biến môi trường.',
              'Workspace-admin keys manage plugins and workflow artifacts without granting dataset access. Never place a key in a URL, source file, chat message or log; pass it only via environment variables.',
            )}
          </p>
        </div>
      </Card>

      {keys.isLoading ? (
        <Skeleton className="h-56 w-full" />
      ) : keys.isError ? (
        <Card className="p-6">
          <ModalError message={formatApiError(keys.error)} />
          <Button className="mt-3" variant="primary" onClick={() => void keys.refetch()}>{t('Thử lại', 'Retry')}</Button>
        </Card>
      ) : (keys.data?.keys ?? []).length === 0 ? (
        <Card className="p-6">
          <EmptyState icon={<KeyRound size={20} aria-hidden="true" />} title={t('Chưa có khóa API nào', 'No API keys')} message={t('Tạo khóa theo phạm vi cho dịch vụ hoặc tự động hóa workspace.', 'Create a scoped key for a deployment or plugin automation.')} />
        </Card>
      ) : (
        <Card>
          <TableShell>
            <Thead>
              <Th>{t('Tên', 'Name')}</Th>
              <Th>{t('Tiền tố', 'Prefix')}</Th>
              <Th>Scopes</Th>
              <Th>{t('Trạng thái', 'Status')}</Th>
              <Th>{t('Tạo lúc', 'Created')}</Th>
              <Th>{t('Hết hạn', 'Expires')}</Th>
              <Th>{t('Dùng gần nhất', 'Last used')}</Th>
              <Th><span className="sr-only">{t('Thao tác', 'Actions')}</span></Th>
            </Thead>
            <tbody>
              {(keys.data?.keys ?? []).map((key) => {
                const status = statusOf(key);
                return (
                  <Tr key={key.id}>
                    <Td className="font-medium">{key.name || t('Khóa chưa đặt tên', 'Unnamed key')}</Td>
                    <Td className="font-mono text-xs">{key.prefix ? `${key.prefix}…` : '—'}</Td>
                    <Td className="text-xs">{key.scopes.join(', ') || '—'}</Td>
                    <Td>
                      <Pill tone={status === 'active' ? 'ok' : status === 'expired' ? 'warn' : 'bad'}>{statusLabel(status)}</Pill>
                    </Td>
                    <Td className="text-xs text-dx-muted">{key.createdAt ? formatDate(key.createdAt) : '—'}</Td>
                    <Td className="text-xs text-dx-muted">{key.expiresAt ? formatDate(key.expiresAt) : '—'}</Td>
                    <Td className="text-xs text-dx-muted">{key.lastUsedAt ? formatDate(key.lastUsedAt) : '—'}</Td>
                    <Td>
                      <SmallButton
                        variant="danger"
                        onClick={() => setRevoking(key)}
                        disabled={status === 'revoked' || Boolean(busy)}
                      >
                        <ShieldOff size={13} aria-hidden="true" /> {t('Thu hồi', 'Revoke')}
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
        dismissible={false}
        title={t('Sao chép khóa API ngay', 'Copy this API key now')}
        footer={
          <>
            <Button variant="ghost" onClick={() => void copyKey()}>
              <Copy size={14} aria-hidden="true" /> {t('Sao chép khóa', 'Copy key')}
            </Button>
            <Button variant="primary" onClick={() => setIssued(null)}>
              {t('Tôi đã lưu khóa', 'I stored it')}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-dx-muted">
            {issued?.warning || t('Đây là lần duy nhất khóa API gốc được hiển thị.', 'This is the only time the plaintext API key is shown.')}{' '}
            {t('Đóng hộp thoại này sẽ xóa khóa khỏi bộ nhớ trình duyệt vĩnh viễn.', 'Closing this dialog discards it from browser state permanently.')}
          </p>
          <code className="block select-all break-all rounded-xl bg-slate-950 px-3 py-3 font-mono text-xs text-emerald-200">
            {issued?.apiKey}
          </code>
          <p className="text-xs text-amber-700 dark:text-amber-300">
            {t('Đặt vào biến môi trường', 'Set it as')} <code>SYNAPSEDX_API_KEY</code>.{' '}
            {t('Không dán vào chat, mã nguồn, URL hay log.', 'Do not paste it into chat, source code, URLs, bundles or logs.')}
          </p>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(revoking)}
        title={revoking ? t(`Thu hồi khóa "${revoking.name}"?`, `Revoke "${revoking.name}"?`) : ''}
        message={t(
          `${revoking?.name || 'Khóa này'} sẽ ngừng hoạt động ngay lập tức. Các dịch vụ đang dùng khóa này phải được cập nhật trước.`,
          `${revoking?.name || 'This key'} will stop working immediately. Services using it must be updated first.`,
        )}
        label={t('Thu hồi khóa', 'Revoke key')}
        busyLabel={t('Đang thu hồi…', 'Revoking…')}
        danger
        busy={Boolean(busy && revoking)}
        onCancel={() => setRevoking(null)}
        onConfirm={() => void confirmRevoke()}
      />
    </div>
  );
}
