// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useQuery } from '@tanstack/react-query';
import { getHealth } from '../lib/api';
import { useI18n, useAdminT } from '../lib/i18n-context';

/** Console footer: product, licence and the last real health-check stamp. */
export function Footer({ guest = false }: { guest?: boolean }) {
  const { m, lang } = useI18n();
  const t = useAdminT();
  const { dataUpdatedAt, isError, isLoading } = useQuery({
    queryKey: ['health'],
    enabled: !guest,
    queryFn: getHealth,
    refetchInterval: 60_000,
    retry: false,
    staleTime: 30_000,
  });
  const at = dataUpdatedAt ? new Date(dataUpdatedAt) : null;
  return (
    <footer className="border-t border-dx-line bg-dx-surface px-5 py-3 text-xs text-dx-muted">
      <div className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-between gap-2">
        <span>SynapseDX · {m.shell.footer}</span>
        {guest ? <span>{m.guest.sample}</span> : <span>
          {isLoading ? (
            m.shell.health.checking
          ) : isError ? (
            t('Kiểm tra hệ thống thất bại', 'Health check failed')
          ) : at ? (
            <>
              {m.shell.checked}{' '}
              <time dateTime={at.toISOString()}>
                {at.toLocaleTimeString(lang === 'vi' ? 'vi-VN' : 'en-GB')}
              </time>
            </>
          ) : (
            t('Chưa kiểm tra', 'Not checked yet')
          )}
          {' · '}
          <a className="underline underline-offset-2 hover:text-dx-fg" href="/health" target="_blank" rel="noreferrer">
            /health
          </a>
        </span>}
      </div>
    </footer>
  );
}
