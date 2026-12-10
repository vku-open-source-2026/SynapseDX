// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** Session, publication policy, API keys and role model. */
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { LogOut, ShieldCheck, Copy, Check, Download, ExternalLink } from 'lucide-react';
import { api, getHealth } from '../../lib/api';
import { formatApiError } from '../../lib/httpClient';
import { useAdminT } from '../../lib/i18n-context';
import { can } from '../../lib/rbac';
import { useAuthStore } from '../../stores/authStore';
import { useToastStore } from '../../stores/toastStore';
import { Button, Card, CardHeader, Chip, ConfirmDialog, Pill } from '../../components/ui';
import { ModalError } from '../../components/Modal';
import { ApiKeysCard } from './ApiKeysCard';

const PLATFORM_MANIFEST_URL = new URL('../../../../../infra/platform/synapsedx.json', import.meta.url).href;
const SYNAPSEONE_CONSOLE = (import.meta.env.VITE_SYNAPSEONE_CONSOLE_URL || 'https://cloud.synapseone.space').replace(/\/$/, '');
const PLATFORM_LINK_CLASS = 'inline-flex min-h-11 items-center gap-2 rounded-lg border border-dx-border px-3 text-sm font-medium text-dx-fg hover:bg-dx-subtle focus-visible:outline focus-visible:outline-2 focus-visible:outline-dx-accent';

const ROLE_MODEL = [
  { role: 'Administrator', textVi: 'Toàn quyền, cài đặt tổ chức và quản lý vai trò.', textEn: 'Full control, tenant settings and role visibility.' },
  { role: 'Operator', textVi: 'Quản lý bộ dữ liệu, bản ghi, xuất bản và sự kiện.', textEn: 'Datasets, records, publication and outbox recovery.' },
  { role: 'Moderator', textVi: 'Kiểm duyệt chéo, phê duyệt/từ chối và xem kiểm toán.', textEn: 'Peer review, approval/rejection and audit review.' },
  { role: 'Manager', textVi: 'Xem bảng điều khiển, báo cáo sử dụng và kiểm toán.', textEn: 'Read-only dashboards, audit and usage reporting.' },
];

export function SettingsPage() {
  const context = useAuthStore((state) => state.context);
  const queryClient = useQueryClient();
  const push = useToastStore((state) => state.push);
  const t = useAdminT();
  const logout = useAuthStore((state) => state.logout);
  const logoutAll = useAuthStore((state) => state.logoutAll);

  const [requireReview, setRequireReview] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [logoutAllOpen, setLogoutAllOpen] = useState(false);
  const [logoutAllBusy, setLogoutAllBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const canReadSettings = can(context, 'settings:read') || can(context, 'settings:write');
  const canWrite = can(context, 'settings:write');

  const settingsQuery = useQuery({
    queryKey: ['management/settings'],
    enabled: canReadSettings,
    queryFn: () => api.get<{ settings: { requireReview: boolean } }>('/v1/capabilities/management/settings'),
    retry: false,
  });
  const healthQuery = useQuery({ queryKey: ['health'], queryFn: getHealth, retry: false, staleTime: 30_000 });

  useEffect(() => {
    if (settingsQuery.data?.settings && !loaded) {
      setRequireReview(Boolean(settingsQuery.data.settings.requireReview));
      setLoaded(true);
    }
  }, [settingsQuery.data, loaded]);

  const savedValue = settingsQuery.data?.settings?.requireReview;
  const dirty = settingsQuery.isSuccess && requireReview !== Boolean(savedValue);

  const savePolicy = async () => {
    if (saving || !settingsQuery.isSuccess || !dirty) return;
    setSaving(true);
    setError(null);
    try {
      const result = await api.patch<{ settings?: { requireReview: boolean } }>('/v1/capabilities/management/settings', { requireReview });
      void queryClient.setQueryData(['management/settings'], { settings: result?.settings ?? { requireReview } });
      push(t('Đã lưu chính sách xuất bản.', 'Publication policy saved.'));
    } catch (failure) {
      setError(formatApiError(failure, t('Không thể lưu chính sách.', 'The policy could not be saved.')));
    } finally {
      setSaving(false);
    }
  };

  const confirmLogoutAll = async () => {
    if (logoutAllBusy) return;
    setLogoutAllBusy(true);
    try {
      await logoutAll();
      push(t('Đã đăng xuất toàn bộ phiên làm việc.', 'All sessions signed out.'));
    } catch (failure) {
      push(formatApiError(failure, t('Không thể đăng xuất các phiên.', 'The sessions could not be revoked.')), 'bad');
    } finally {
      setLogoutAllBusy(false);
      setLogoutAllOpen(false);
    }
  };

  const copyTenant = async () => {
    const tenant = context?.tenant || '';
    if (!tenant) return;
    try {
      await navigator.clipboard.writeText(tenant);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      push(t('Trình duyệt từ chối quyền clipboard. Hãy bôi đen và sao chép thủ công.', 'Clipboard access was denied. Copy the tenant ID manually.'), 'warn');
    }
  };

  const scopes = context?.auth?.scopes ?? [];
  const email = context?.user?.email || context?.user?.id || '—';

  const healthTitle = healthQuery.isLoading
    ? t('Đang kiểm tra kết nối…', 'Checking service health…')
    : healthQuery.isError || healthQuery.data?.status !== 'ok'
      ? t('Kết nối dịch vụ gián đoạn', 'Service health degraded')
      : t('Dịch vụ hoạt động bình thường', 'Service health normal');

  const policyTitle = !canReadSettings || settingsQuery.isLoading || settingsQuery.isError
    ? t('Chính sách xuất bản', 'Publication policy')
    : requireReview
      ? t('Bắt buộc kiểm duyệt', 'Review required')
      : t('Xuất bản trực tiếp', 'Direct publication');

  return (
    <div className="space-y-6">
      <section className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader eyebrow={t('DANH TÍNH ĐÃ XÁC THỰC', 'VERIFIED PRINCIPAL')} title={email} />
          <div className="space-y-3 px-5 py-4 text-sm text-dx-muted">
            <p>{t('Vai trò', 'Roles')}: <span className="font-medium text-dx-fg">{(context?.roles ?? []).join(', ') || t('không có', 'none')}</span></p>
            <dl className="grid grid-cols-[minmax(5rem,7rem)_minmax(0,1fr)] gap-y-2">
              <dt className="text-dx-muted">Tenant</dt>
              <dd className="flex min-w-0 items-center gap-2 font-mono text-xs text-dx-fg">
                <span className="[overflow-wrap:anywhere]">{context?.tenant || '—'}</span>
                {context?.tenant ? (
                  <button
                    type="button"
                    onClick={() => void copyTenant()}
                    aria-label={t('Sao chép mã tenant', 'Copy tenant id')}
                    className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-dx-muted hover:bg-dx-subtle hover:text-dx-fg pointer-coarse:size-11"
                  >
                    {copied ? <Check size={14} className="text-emerald-500" aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                  </button>
                ) : null}
              </dd>
              <dt className="text-dx-muted">{t('Tài khoản', 'Account')}</dt>
              <dd className="font-mono text-xs text-dx-fg [overflow-wrap:anywhere]">{context?.account || '—'}</dd>
              <dt className="text-dx-muted">{t('Tổ chức', 'Organization')}</dt>
              <dd className="font-mono text-xs text-dx-fg [overflow-wrap:anywhere]">{context?.org || '—'}</dd>
              <dt className="text-dx-muted">{t('Xác thực', 'Credential')}</dt>
              <dd className="font-mono text-xs text-dx-fg">{context?.auth?.kind || '—'}</dd>
            </dl>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-dx-muted">Scopes</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {scopes.length ? scopes.map((scope) => <Chip key={scope}>{scope}</Chip>) : <span className="text-xs text-dx-muted">{t('Phiên người dùng (không giới hạn scope API)', 'User session (no restricted key scopes)')}</span>}
              </div>
            </div>
          </div>
        </Card>

        <Card>
          <CardHeader
            eyebrow={t('PHỤ THUỘC HỆ THỐNG', 'DEPENDENCIES')}
            title={healthTitle}
            description={t('Bảng điều khiển chỉ đọc qua biên API công khai.', 'The console reads the public boundary only.')}
          />
          <div className="space-y-3 px-5 py-4 text-sm text-dx-muted">
            <dl className="grid grid-cols-[minmax(5rem,7rem)_minmax(0,1fr)] gap-y-2">
              <dt className="text-dx-muted">Gateway</dt>
              <dd>
                {healthQuery.isLoading ? (
                  <Pill tone="neutral">{t('Đang kiểm tra', 'Checking')}</Pill>
                ) : !healthQuery.isError && healthQuery.data?.status === 'ok' ? (
                  <Pill tone="ok">OK</Pill>
                ) : (
                  <Pill tone="bad">{t('Cần kiểm tra', 'Check')}</Pill>
                )}
              </dd>
              <dt className="text-dx-muted">API base</dt>
              <dd className="font-mono text-xs text-dx-fg [overflow-wrap:anywhere]">{window.location.origin}</dd>
              <dt className="text-dx-muted">{t('Tài liệu', 'Docs')}</dt>
              <dd>
                <a className="text-dx-accent hover:underline" href="https://github.com/vku-open-source-2026/SynapseDX/blob/main/docs/API.md" target="_blank" rel="noreferrer">
                  {t('Tài liệu tham chiếu API ↗', 'API reference ↗')}
                </a>
              </dd>
            </dl>
            <div className="flex flex-wrap gap-2 pt-1">
              <Button variant="ghost" onClick={() => setLogoutAllOpen(true)}>
                <LogOut size={15} aria-hidden="true" /> {t('Đăng xuất mọi thiết bị', 'Sign out all sessions')}
              </Button>
              <Button variant="ghost" onClick={() => void logout()}>
                <LogOut size={15} aria-hidden="true" /> {t('Đăng xuất', 'Sign out')}
              </Button>
            </div>
          </div>
        </Card>
      </section>

      {canReadSettings && (
        <Card>
          <CardHeader
            title="Platform as Code"
            description={t(
              'Manifest này khai báo các collection và kênh sự kiện mặc định mà SynapseDX sử dụng trên SynapseOne.',
              'This manifest declares the default collections and event channels SynapseDX uses on SynapseOne.',
            )}
          />
          <div className="flex flex-wrap gap-2 px-5 py-4">
            <a className={PLATFORM_LINK_CLASS} href={PLATFORM_MANIFEST_URL} download="synapsedx.json">
              <Download size={16} aria-hidden="true" /> {t('Tải manifest SynapseDX', 'Download SynapseDX manifest')}
            </a>
            <a className={PLATFORM_LINK_CLASS} href={`${SYNAPSEONE_CONSOLE}/platform-as-code`} target="_blank" rel="noreferrer">
              <ExternalLink size={16} aria-hidden="true" /> {t('Mở Console SynapseOne', 'Open SynapseOne Console')}
            </a>
          </div>
        </Card>
      )}

      <Card>
        <CardHeader
          eyebrow={t('CHÍNH SÁCH XUẤT BẢN', 'PUBLICATION POLICY')}
          title={policyTitle}
          description={t(
            'Khi bật bắt buộc kiểm duyệt, mọi bộ dữ liệu công khai phải được kiểm duyệt viên phê duyệt trước khi xuất bản.',
            'When review is required, a public dataset must be approved by a moderator before an operator can publish it.',
          )}
        />
        <div className="space-y-3 px-5 py-4">
          {!canReadSettings ? (
            <p className="text-sm text-dx-muted">{t('Vai trò của bạn không có quyền xem chính sách này.', 'The policy is unavailable for this role.')}</p>
          ) : settingsQuery.isLoading ? (
            <p className="text-sm text-dx-muted">{t('Đang tải chính sách xuất bản…', 'Loading publication policy…')}</p>
          ) : settingsQuery.isError ? (
            <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300">
              {t('Không tải được chính sách xuất bản:', 'Could not load the publication policy:')} {formatApiError(settingsQuery.error)}
              <button type="button" className="ml-2 font-semibold underline" onClick={() => void settingsQuery.refetch()}>
                {t('Thử lại', 'Retry')}
              </button>
            </div>
          ) : (
            <>
              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-dx-line bg-dx-subtle/70 p-3">
                <input
                  id="require-review"
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 accent-blue-600"
                  checked={requireReview}
                  disabled={!canWrite || saving}
                  onChange={(event) => setRequireReview(event.target.checked)}
                />
                <span className="text-sm text-dx-fg">
                  <span className="font-semibold">{t('Yêu cầu kiểm duyệt viên phê duyệt trước khi xuất bản', 'Require moderator approval before publication')}</span>
                  <span className="mt-0.5 block text-xs text-dx-muted">
                    {canWrite
                      ? t('Thay đổi áp dụng cho toàn bộ lượt xuất bản của tổ chức này.', 'Changes apply to every publication on this tenant.')
                      : t('Vai trò của bạn chỉ được xem, không thể thay đổi chính sách.', 'Your role can view but not change this policy.')}
                  </span>
                </span>
              </label>
              {canWrite ? (
                <div>
                  <Button variant="primary" data-action="save-settings" onClick={() => void savePolicy()} disabled={saving || !dirty}>
                    {saving ? t('Đang lưu…', 'Saving…') : t('Lưu chính sách', 'Save policy')}
                  </Button>
                </div>
              ) : null}
              <ModalError message={error} />
            </>
          )}
        </div>
      </Card>

      {canWrite ? <ApiKeysCard /> : null}

      <Card>
        <CardHeader eyebrow={t('MÔ HÌNH VAI TRÒ', 'ROLE MODEL')} title={t('Các vai trò quản trị', 'Management roles')} />
        <div className="grid gap-4 px-5 py-4 sm:grid-cols-2 xl:grid-cols-4">
          {ROLE_MODEL.map((item) => (
            <div key={item.role} className="rounded-2xl border border-dx-line bg-dx-subtle/70 p-4">
              <p className="flex items-center gap-2 text-sm font-semibold text-dx-fg">
                <ShieldCheck size={14} className="text-dx-accent" aria-hidden="true" /> {item.role}
              </p>
              <p className="mt-1 text-xs leading-5 text-dx-muted">{t(item.textVi, item.textEn)}</p>
            </div>
          ))}
        </div>
      </Card>

      <ConfirmDialog
        open={logoutAllOpen}
        title={t('Đăng xuất khỏi tất cả thiết bị?', 'Sign out all sessions?')}
        message={t(
          'Bạn sẽ bị đăng xuất ngay lập tức khỏi trình duyệt này và toàn bộ các thiết bị đang đăng nhập khác.',
          'You will be signed out of this browser and all other active devices immediately.',
        )}
        label={t('Đăng xuất tất cả', 'Sign out all')}
        busyLabel={t('Đang đăng xuất…', 'Signing out…')}
        danger
        busy={logoutAllBusy}
        onCancel={() => setLogoutAllOpen(false)}
        onConfirm={() => void confirmLogoutAll()}
      />
    </div>
  );
}
