// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** Small design system shared by the public catalog and the admin console. */
import React from 'react';
import { cn } from '../lib/utils';
import { useAdminT } from '../lib/i18n-context';
import { Modal } from './Modal';

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'min-w-0 rounded-2xl border border-dx-line bg-dx-surface shadow-sm dark:shadow-none',
        className,
      )}
      {...props}
    />
  );
}

export function CardHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-dx-line px-5 py-4">
      <div className="min-w-0">
        {eyebrow ? (
          <p className="text-xs font-medium text-dx-muted">
            {eyebrow}
          </p>
        ) : null}
        <h2 className="mt-0.5 text-lg font-semibold tracking-tight text-dx-fg">{title}</h2>
        {description ? (
          <p className="mt-1 max-w-2xl text-sm leading-6 text-dx-muted">{description}</p>
        ) : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export type ButtonVariant = 'primary' | 'ghost' | 'danger' | 'ok' | 'warn';

const BUTTON_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'inline-flex items-center gap-2 rounded-xl bg-sky-700 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-sky-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-sky-400 dark:text-slate-950 dark:hover:bg-sky-300',
  ghost:
    'inline-flex items-center gap-2 rounded-xl border border-dx-line bg-dx-surface px-4 py-2 text-sm font-semibold text-dx-fg shadow-sm transition hover:bg-dx-subtle dark:shadow-none disabled:cursor-not-allowed disabled:opacity-50',
  danger:
    'inline-flex items-center gap-2 rounded-xl bg-red-700 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-50',
  ok:
    'inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-700 transition hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-950 disabled:cursor-not-allowed disabled:opacity-50',
  warn:
    'inline-flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-sm font-semibold text-amber-800 transition hover:bg-amber-100 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-300 dark:hover:bg-amber-950 disabled:cursor-not-allowed disabled:opacity-50',
};

export function Button({
  variant = 'ghost',
  type = 'button',
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }) {
  return <button type={type} className={cn(BUTTON_CLASSES[variant], 'max-w-full pointer-coarse:min-h-11 [&>svg]:shrink-0', className)} {...props} />;
}

export function SmallButton({
  variant = 'ghost',
  type = 'button',
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }) {
  return (
    <button
      type={type}
      className={cn(
        BUTTON_CLASSES[variant],
        'rounded-lg px-2.5 py-1.5 text-xs',
        className,
      )}
      {...props}
    />
  );
}

export type PillTone = 'ok' | 'warn' | 'bad' | 'neutral';

const PILL_CLASSES: Record<PillTone, string> = {
  ok: 'inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-900',
  warn:
    'inline-flex items-center rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-inset ring-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:ring-amber-900',
  bad: 'inline-flex items-center rounded-full bg-red-50 px-2.5 py-0.5 text-[11px] font-semibold text-red-700 ring-1 ring-inset ring-red-200 dark:bg-red-950/60 dark:text-red-300 dark:ring-red-900',
  neutral:
    'inline-flex items-center rounded-full bg-dx-subtle px-2.5 py-0.5 text-[11px] font-semibold text-dx-muted ring-1 ring-inset ring-dx-line',
};

export function Pill({ tone = 'neutral', children }: { tone?: PillTone; children: React.ReactNode }) {
  return <span className={PILL_CLASSES[tone]}>{children}</span>;
}

export function Chip({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-dx-line bg-dx-subtle px-2.5 py-0.5 font-mono text-[11px] text-dx-muted">
      {children}
    </span>
  );
}

export function EmptyState({
  icon,
  title,
  message,
  action,
}: {
  icon?: React.ReactNode;
  title: string;
  message?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-dx-line px-6 py-12 text-center">
      {icon ? <div className="text-dx-muted/60">{icon}</div> : null}
      <p className="text-sm font-semibold text-dx-fg">{title}</p>
      {message ? <p className="max-w-md text-sm text-dx-muted">{message}</p> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-lg bg-slate-200/70 dark:bg-[#1a2840]', className)} aria-hidden="true" />;
}

export function ScrollRegion({ children, label, className }: {
  children: React.ReactNode; label: string; className?: string;
}) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [scrollable, setScrollable] = React.useState(false);
  React.useEffect(() => {
    const region = ref.current;
    if (!region) return;
    const measure = () => setScrollable(region.scrollWidth > region.clientWidth + 1 || region.scrollHeight > region.clientHeight + 1);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(region);
    if (region.firstElementChild) observer.observe(region.firstElementChild);
    return () => observer.disconnect();
  }, [children]);
  // Keep positioned labels, including sr-only column titles, within the scrollport.
  return <div ref={ref} className={cn('relative', className)} tabIndex={scrollable ? 0 : undefined}
    role={scrollable ? 'region' : undefined} aria-label={scrollable ? label : undefined}>{children}</div>;
}

export function TableShell({ children }: { children: React.ReactNode }) {
  const t = useAdminT();
  return (
    <ScrollRegion label={t('Bảng dữ liệu cuộn ngang', 'Scrollable data table')} className="max-w-full overflow-x-auto">
      <table className="min-w-full divide-y divide-dx-line text-sm">{children}</table>
    </ScrollRegion>
  );
}

export function Thead({ children }: { children: React.ReactNode }) {
  return (
    <thead className="bg-dx-subtle">
      <tr>{children}</tr>
    </thead>
  );
}

export function Th({ children, className, scope = 'col', ...rest }: React.ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th
      scope={scope}
      className={cn(
        'whitespace-nowrap px-4 py-2.5 text-left text-xs font-semibold text-dx-muted',
        className,
      )}
      {...rest}
    >
      {children}
    </th>
  );
}

export function Td({ children, className, ...rest }: React.TdHTMLAttributes<HTMLTableCellElement>) {
  return (
    <td className={cn('px-4 py-3 align-middle text-dx-fg', className)} {...rest}>
      {children}
    </td>
  );
}

export function Tr({ children, className }: React.HTMLAttributes<HTMLTableRowElement>) {
  return <tr className={cn('border-b border-dx-line last:border-0 hover:bg-dx-subtle/70', className)}>{children}</tr>;
}

export const inputClassName =
  'w-full rounded-xl border border-dx-line bg-dx-surface px-3 py-2 text-sm text-dx-fg placeholder-dx-muted/70 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:shadow-none dark:focus:border-sky-500';

export const selectClassName = inputClassName;

/** Confirmation dialog driven by local page state. */
export function ConfirmDialog({
  open,
  title,
  message,
  label,
  busyLabel,
  danger,
  busy,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  message?: string;
  label?: string;
  busyLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const t = useAdminT();
  if (!open) return null;
  const resolvedLabel = label ?? t('Xác nhận', 'Confirm');
  const resolvedBusy = busyLabel ?? t('Đang xử lý…', 'Working…');
  return (
    <Modal
      open={open}
      onClose={() => {
        if (!busy) onCancel();
      }}
      dismissible={!busy}
      title={title}
      footer={
        <>
          <Button variant="ghost" onClick={onCancel} disabled={busy}>
            {t('Hủy', 'Cancel')}
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm} disabled={busy}>
            {busy ? resolvedBusy : resolvedLabel}
          </Button>
        </>
      }
    >
      <p className="text-sm leading-6 text-dx-muted">{message}</p>
    </Modal>
  );
}

/** Simple disclosure-style action menu for table rows. */
export function ActionMenu({ children, label }: { children: React.ReactNode; label?: string }) {
  const ref = React.useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = React.useState(false);
  const close = React.useCallback(() => {
    ref.current?.removeAttribute('open');
    setOpen(false);
  }, []);
  React.useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) {
        close();
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        close();
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, close]);
  return (
    <details
      ref={ref}
      className="relative inline-block"
      onToggle={(event) => setOpen((event.target as HTMLDetailsElement).open)}
    >
      <summary
        aria-expanded={open}
        aria-label={label}
        className="inline-flex min-h-7 cursor-pointer list-none items-center rounded-lg border border-dx-line bg-dx-surface px-2.5 py-1.5 text-xs font-semibold text-dx-fg shadow-sm hover:bg-dx-subtle dark:shadow-none [&::-webkit-details-marker]:hidden"
      >
        Actions
      </summary>
      <div
        className="absolute right-0 z-20 mt-1 w-44 rounded-xl border border-dx-line bg-dx-surface p-1 shadow-xl dark:shadow-none"
        onClick={(event) => {
          const target = event.target as HTMLElement | null;
          const interactive = target?.closest('button, a');
          if (interactive && !interactive.hasAttribute('disabled')) {
            close();
          }
        }}
      >
        {children}
      </div>
    </details>
  );
}

/** Full-width action item for ActionMenu. */
export function MenuButton({
  variant = 'ghost',
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'ghost' | 'danger' | 'ok' | 'warn' | 'primary' }) {
  const tone =
    variant === 'danger'
      ? 'text-red-700 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-950/50'
      : variant === 'ok'
        ? 'text-emerald-800 hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-950/50'
        : variant === 'warn'
          ? 'text-amber-800 hover:bg-amber-50 dark:text-amber-300 dark:hover:bg-amber-950/50'
          : 'text-dx-fg hover:bg-dx-subtle';
  return (
    <button
      type="button"
      className={cn(
        'block w-full rounded-lg px-2.5 py-1.5 text-left text-xs font-medium disabled:cursor-not-allowed disabled:opacity-50',
        tone,
        className,
      )}
      {...props}
    />
  );
}

export function Field({
  label,
  required,
  help,
  children,
}: {
  label: string;
  required?: boolean;
  help?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block text-sm font-medium text-dx-fg">
      <span className="flex items-center gap-1">
        {label}
        {required ? <span className="text-red-500" aria-hidden="true">*</span> : null}
      </span>
      <div className="mt-1.5">{children}</div>
      {help ? <small className="mt-1 block text-xs font-normal text-dx-muted">{help}</small> : null}
    </label>
  );
}

export function KpiCard({
  label,
  value,
  icon,
  hint,
}: {
  label: string;
  value: React.ReactNode;
  icon?: React.ReactNode;
  hint?: string;
}) {
  return (
    <Card className="flex items-center gap-4 p-5">
      {icon ? (
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-sky-400 to-blue-600 text-white shadow-md shadow-sky-500/25">
          {icon}
        </div>
      ) : null}
      <div className="min-w-0">
        <p className="whitespace-nowrap text-sm font-medium text-dx-muted">{label}</p>
        <p className="mt-0.5 truncate text-2xl font-semibold tracking-tight text-dx-fg tabular-nums">{value}</p>
        {hint ? <p className="mt-0.5 text-xs text-dx-muted">{hint}</p> : null}
      </div>
    </Card>
  );
}
