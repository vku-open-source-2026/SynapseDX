// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** Accessible modal dialog with Escape/backdrop dismissal. */
import React, { useId, useRef } from 'react';
import { X } from 'lucide-react';
import { cn } from '../lib/utils';
import { useAdminT } from '../lib/i18n-context';
import { useOverlayFocus } from '../lib/useOverlayFocus';

export function Modal({
  open,
  onClose,
  title,
  eyebrow,
  children,
  footer,
  wide,
  studio,
  describedBy,
  dismissible = true,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  eyebrow?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  wide?: boolean;
  studio?: boolean;
  describedBy?: string;
  dismissible?: boolean;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const t = useAdminT();
  const titleId = useId();
  useOverlayFocus(open, panelRef, {
    onDismiss: dismissible ? onClose : undefined,
    initialFocus: 'input:not([type="hidden"]), textarea, select',
  });

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-slate-950/50 backdrop-blur-[2px]"
        onClick={dismissible ? onClose : undefined}
        aria-hidden="true"
      />
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={describedBy}
        className={cn(
          'relative flex max-h-[calc(100dvh-2rem)] w-full min-w-0 flex-col overflow-hidden rounded-2xl border border-dx-line bg-dx-surface shadow-2xl dark:shadow-none',
          studio ? 'max-w-[1400px]' : wide ? 'max-w-5xl' : 'max-w-xl',
        )}
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-dx-line px-4 py-3 sm:px-6 sm:py-4">
          <div className="min-w-0 [overflow-wrap:anywhere]">
            {eyebrow ? <p className="text-xs font-medium text-dx-muted">{eyebrow}</p> : null}
            <h2 id={titleId} className="mt-0.5 text-lg font-semibold tracking-tight text-dx-fg">
              {title}
            </h2>
          </div>
          {dismissible ? (
            <button
              type="button"
              onClick={onClose}
              aria-label={t('Đóng hộp thoại', 'Close dialog')}
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-dx-muted transition-colors hover:bg-dx-subtle hover:text-dx-fg sm:size-8"
            >
              <X size={18} aria-hidden="true" />
            </button>
          ) : null}
        </div>
        <div className="min-h-0 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6">
          {children}
        </div>
        {footer ? (
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-dx-line px-4 py-3 sm:px-6">
            {footer}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function ModalError({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <p
      role="alert"
      className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300"
    >
      {message}
    </p>
  );
}
