// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { CheckCircle2, AlertTriangle, XCircle, X } from 'lucide-react';
import { useToastStore } from '../stores/toastStore';

const ICONS = {
  ok: <CheckCircle2 size={16} className="text-emerald-500" aria-hidden="true" />,
  warn: <AlertTriangle size={16} className="text-amber-500" aria-hidden="true" />,
  bad: <XCircle size={16} className="text-red-500" aria-hidden="true" />,
};

export function Toaster() {
  const { toasts, dismiss } = useToastStore();
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed bottom-5 right-5 z-[95] flex w-80 max-w-[calc(100vw-2.5rem)] flex-col gap-2"
    >
      {toasts.map((item) => (
        <div
          key={item.id}
          role={item.tone === 'bad' ? 'alert' : 'status'}
          className="pointer-events-auto flex items-start gap-2 rounded-xl border border-dx-line bg-dx-surface px-3 py-2.5 text-sm text-dx-fg shadow-lg dark:shadow-none"
        >
          <span className="mt-0.5 shrink-0">{ICONS[item.tone]}</span>
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{item.message}</span>
          <button
            type="button"
            onClick={() => dismiss(item.id)}
            aria-label="Dismiss notification"
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-dx-muted hover:bg-dx-subtle hover:text-dx-fg"
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  );
}
