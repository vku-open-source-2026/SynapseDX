// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** Inbox lane: mentions, assignments and delivery preferences. */
import { useWorkspaceText } from "../../../lib/workspace-copy";
import { Link } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BellOff, BellRing, Archive, CheckCheck, Inbox } from 'lucide-react';
import { useAuthStore } from '../../../stores/authStore';
import { api } from '../../../lib/api';
import { formatApiError } from '../../../lib/httpClient';
import { relativeTime, statusLabel, statusTone } from '../../../lib/format';
import { useAdminT } from '../../../lib/i18n-context';
import { useToastStore } from '../../../stores/toastStore';
import { Button, Card, EmptyState, Pill, Skeleton, TableShell, Thead, Th, Td, Tr } from '../../../components/ui';

interface InboxItem {
  id: string;
  title: string;
  module: string;
  href?: string;
  status: string;
  createdAt: string;
}
interface InboxResponse {
  items?: InboxItem[];
  unread?: number;
}
interface Preferences {
  subject?: string;
  channels?: string[];
  muted?: boolean;
  digest?: string;
}

export function InboxModule({ product = 'city', module }: { product?: string; module?: 'threads' }) {
  const uiCopy = useWorkspaceText();
  const queryClient = useQueryClient();
  const session = useAuthStore(state => state.session?.obtainedAt);
  const push = useToastStore((state) => state.push);
  const t = useAdminT();

  const inbox = useQuery({
    queryKey: ['inbox', session, product, module],
    queryFn: () => api.get<InboxResponse>('/v1/capabilities/inbox' + (module ? '?module=' + module : '')),
    retry: false,
  });
  const prefs = useQuery({
    queryKey: ['notification-preferences', session, product],
    queryFn: () => api.get<{ preferences: Preferences }>('/v1/capabilities/notification-preferences'),
    retry: false,
  });

  const invalidate = () => void queryClient.invalidateQueries({ queryKey: ['inbox'] });

  const mark = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'read' | 'archive' }) =>
      api.post(`/v1/capabilities/inbox/${encodeURIComponent(id)}/${action}`),
    onSuccess: invalidate,
    onError: (failure: Error) => push(formatApiError(failure, t('Không thể cập nhật mục hộp thư.', 'The inbox item could not be updated.')), 'bad'),
  });

  const toggleMute = useMutation({
    mutationFn: async () => {
      const current = await api.get<{ preferences: Preferences }>('/v1/capabilities/notification-preferences');
      const nextMuted = !current.preferences?.muted;
      await api.put('/v1/capabilities/notification-preferences', {
        ...current.preferences,
        muted: nextMuted,
      });
      return nextMuted;
    },
    onSuccess: (nextMuted) => {
      void queryClient.invalidateQueries({ queryKey: ['notification-preferences'] });
      push(nextMuted ? t('Đã tắt âm thông báo.', 'Delivery muted.') : t('Đã bật lại thông báo.', 'Delivery unmuted.'));
    },
    onError: (failure: Error) => push(formatApiError(failure, t('Không thể lưu thiết lập.', 'The preference could not be saved.')), 'bad'),
  });

  const items = inbox.data?.items ?? [];
  const unread = inbox.data?.unread ?? 0;
  const preference = prefs.data?.preferences ?? {};

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-dx-muted">{uiCopy("CAPABILITY MODULE")}</p>
          <h2 className="text-lg font-semibold tracking-tight text-dx-fg">{t('Hộp thư & nhắc tên', 'Inbox and mentions')}</h2>
          <p className="text-sm text-dx-muted">
            {unread} {t('chưa đọc · thiết lập áp dụng theo tổ chức.', 'unread · preferences are tenant-scoped and respected by fan-out.')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/workspace"
            search={{ product, section: 'chat' } as never}
            className="inline-flex items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100 dark:border-teal-900 dark:bg-teal-950/60 dark:text-teal-200 dark:hover:bg-teal-900/60"
          >
            {t('Mở Chat & Hộp thư nội bộ ↗', 'Open Chat & Team Inbox ↗')}
          </Link>
          <Button type="button" variant="ghost" onClick={() => toggleMute.mutate()} disabled={toggleMute.isPending}>
            {preference.muted ? <BellRing size={15} aria-hidden="true" /> : <BellOff size={15} aria-hidden="true" />}
            {preference.muted ? t('Bật thông báo', 'Unmute delivery') : t('Tắt âm thông báo', 'Mute delivery')}
          </Button>
        </div>
      </div>

      {inbox.isLoading ? (
        <div className="grid gap-3">
          {Array.from({ length: 3 }).map((_, index) => (
            <Skeleton key={index} className="h-12 w-full" />
          ))}
        </div>
      ) : inbox.isError ? (
        <EmptyState
          title={t('Không thể tải hộp thư', 'The inbox could not be loaded')}
          message={(inbox.error as Error)?.message}
          action={<Button type="button" variant="primary" onClick={() => void inbox.refetch()}>{uiCopy("Retry")}</Button>}
        />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Inbox size={26} aria-hidden="true" />}
          title={uiCopy("No inbox items yet")}
          message={t('Các lượt nhắc tên và phân công công việc sẽ xuất hiện tại đây.', 'Mentions and assignments arrive here.')}
        />
      ) : (
        <TableShell>
          <Thead>
            <Th>{uiCopy("Item")}</Th>
            <Th>{uiCopy("Status")}</Th>
            <Th>{uiCopy("Created")}</Th>
            <Th>Actions</Th>
          </Thead>
          <tbody>
            {items.map((item) => (
              <Tr key={item.id}>
                <Td>
                  <div className="min-w-0">
                    {item.href?.startsWith('/workspace?')
                      ? <a className="block truncate font-semibold text-dx-accent hover:underline" href={item.href}>{item.title}</a>
                      : <p className="truncate font-semibold text-dx-fg">{item.title}</p>}
                    <p className="text-xs text-dx-muted">{item.module}</p>
                  </div>
                </Td>
                <Td><Pill tone={statusTone(item.status)}>{statusLabel(item.status)}</Pill></Td>
                <Td className="font-mono text-xs text-dx-muted">{relativeTime(item.createdAt)}</Td>
                <Td>
                  <div className="flex items-center gap-2">
                    {item.status !== 'read' ? (
                      <button
                        type="button"
                        disabled={mark.isPending}
                        className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-50 disabled:opacity-50 dark:text-blue-300 dark:hover:bg-blue-950/60"
                        onClick={() => mark.mutate({ id: item.id, action: 'read' })}
                      >
                        <CheckCheck size={13} aria-hidden="true" /> {" "}{uiCopy("Mark read")}
                      </button>
                    ) : null}
                    {item.status !== 'archived' ? (
                      <button
                        type="button"
                        disabled={mark.isPending}
                        className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-dx-muted hover:bg-dx-subtle disabled:opacity-50"
                        onClick={() => mark.mutate({ id: item.id, action: 'archive' })}
                      >
                        <Archive size={13} aria-hidden="true" /> {" "}{uiCopy("Archive")}
                      </button>
                    ) : null}
                  </div>
                </Td>
              </Tr>
            ))}
          </tbody>
        </TableShell>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <Card className="p-4">
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-dx-muted">{uiCopy("Preferences")}</p>
          <h3 className="mt-0.5 text-base font-semibold text-dx-fg">{preference.muted ? 'Muted' : 'Delivering'}</h3>
          <p className="mt-1 text-sm text-dx-muted">
            {uiCopy("Channels:")}{" "} {(preference.channels ?? ['inbox']).join(', ')} {" "}{uiCopy("· digest:")}{" "} {preference.digest || 'instant'}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-dx-muted">{uiCopy("Mentions")}</p>
          <h3 className="mt-0.5 text-base font-semibold text-dx-fg">{uiCopy("Comments create inbox items")}</h3>
          <p className="mt-1 text-sm text-dx-muted">
            {uiCopy("Muted or quiet-hour recipients keep the item but skip external delivery.")}
          </p>
        </Card>
      </div>
    </section>
  );
}
