// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useId, type ReactNode } from 'react';
import { LockKeyhole } from 'lucide-react';
import { useI18n } from '../lib/i18n-context';
import { cn } from '../lib/utils';

export function LockedService({ children, className, label, compact, nav }: {
  children: ReactNode;
  className?: string;
  label?: string;
  compact?: boolean;
  nav?: string;
}) {
  const { m } = useI18n();
  const hint = useId();
  return (
    <span
      role="link"
      aria-disabled="true"
      aria-label={label}
      aria-describedby={hint}
      data-nav={nav}
      tabIndex={0}
      title={compact ? `${label}. ${m.guest.accessDenied}` : undefined}
      className={cn('group/locked block cursor-default rounded-lg focus-visible:outline-2 focus-visible:outline-dx-accent', className)}
    >
      <span className="flex items-center gap-2">
        {children}
        <LockKeyhole size={13} aria-hidden="true" className="ml-auto shrink-0" />
      </span>
      <span id={hint} className={cn(
        'sr-only text-xs leading-5',
        !compact && 'group-hover/locked:not-sr-only group-focus/locked:not-sr-only [@media(hover:none)]:not-sr-only',
      )}>
        {m.guest.accessDenied}
      </span>
    </span>
  );
}
