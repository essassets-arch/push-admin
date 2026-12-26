'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Info,
  Loader2,
  RefreshCw,
  X,
} from 'lucide-react';
import { BadgeTone, humanStatusLabel, statusBadgeTone } from '@/lib/format';

/* ======================== STATUS BADGE ======================== */

const TONE_CLASSES: Record<BadgeTone, { pill: string; dot: string }> = {
  success: {
    pill: 'bg-[#EDFBF3] text-[#15803D] border-[#D3F4E0]',
    dot: 'bg-[#22C55E]',
  },
  warning: {
    pill: 'bg-[#FFF8EB] text-[#B45309] border-[#FDE8C0]',
    dot: 'bg-[#F59E0B]',
  },
  danger: {
    pill: 'bg-[#FEF2F2] text-[#B91C1C] border-[#FAD6D6]',
    dot: 'bg-[#EF4444]',
  },
  info: {
    pill: 'bg-[#EEF0FF] text-[#4F46E5] border-[#DCE0FE]',
    dot: 'bg-[#6366F1]',
  },
  neutral: {
    pill: 'bg-[#F4F5FA] text-[#5D657A] border-[#E5E8F2]',
    dot: 'bg-[#94A3B8]',
  },
};

export function StatusBadge({
  status,
  label,
  tone,
}: {
  status: string;
  label?: string;
  tone?: BadgeTone;
}) {
  const resolvedTone = tone ?? statusBadgeTone(status);
  const style = TONE_CLASSES[resolvedTone];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium whitespace-nowrap ${style.pill}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} />
      {label ?? humanStatusLabel(status)}
    </span>
  );
}

/* ======================== BUTTON ======================== */

type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary:
    'bg-[#111318] text-white hover:bg-[#252936] border-transparent shadow-[0_2px_10px_rgba(17,19,24,0.16)] focus-visible:ring-[#111318]',
  secondary:
    'bg-white text-[#0E1117] hover:bg-[#F8F9FC] hover:border-[#D5DAE8] border-[#E5E8F2] shadow-[0_1px_2px_rgba(15,23,42,0.03)] focus-visible:ring-[#8B92F6]',
  danger:
    'bg-[#DC2626] text-white hover:bg-[#B91C1C] border-transparent shadow-[0_2px_10px_rgba(220,38,38,0.16)] focus-visible:ring-[#DC2626]',
  ghost:
    'bg-transparent text-[#5D657A] hover:bg-[#ECEEF5]/75 hover:text-[#0E1117] border-transparent focus-visible:ring-[#8B92F6]',
};

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: 'sm' | 'md';
  loading?: boolean;
}

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled,
  className = '',
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  const sizeCls = size === 'sm' ? 'h-8.5 px-3.5 text-xs gap-1.5' : 'h-10 px-5 text-sm gap-2';
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center rounded-full border font-medium transition-all duration-150 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 ${sizeCls} ${BUTTON_VARIANTS[variant]} ${className}`}
      {...rest}
    >
      {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
      {children}
    </button>
  );
}

/* ======================== CIRCULAR ACTION ARROW ======================== */

export function CircleActionIcon({
  className = '',
}: {
  className?: string;
}) {
  return (
    <span
      className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#EAECF4] bg-white text-[#5D657A] transition-all duration-150 group-hover:border-[#111318] group-hover:bg-[#111318] group-hover:text-white ${className}`}
    >
      <ArrowUpRight className="h-3.5 w-3.5" />
    </span>
  );
}

/* ======================== SURFACE CARD & PAGE HEADER ======================== */

export function Card({
  children,
  className = '',
  padding = 'p-6',
}: {
  children: React.ReactNode;
  className?: string;
  padding?: string;
}) {
  return (
    <div
      className={`rounded-[24px] border border-[#ECEEF5] bg-white shadow-[0_2px_14px_rgba(15,23,42,0.03)] ${padding} ${className}`}
    >
      {children}
    </div>
  );
}

export function PageHeader({
  title,
  subtitle,
  breadcrumbs,
  actions,
}: {
  title: string;
  subtitle?: string;
  breadcrumbs?: Array<{ label: string; href?: string }>;
  actions?: React.ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-col gap-3.5 sm:flex-row sm:items-end sm:justify-between">
      <div>
        {breadcrumbs && breadcrumbs.length > 0 && (
          <nav
            aria-label="Breadcrumb"
            className="mb-1.5 flex items-center gap-1.5 text-xs text-[#8E95A9]"
          >
            {breadcrumbs.map((b, idx) => (
              <React.Fragment key={`${b.label}-${idx}`}>
                {idx > 0 && <span className="text-[#CBD1E0]">/</span>}
                {b.href ? (
                  <Link href={b.href} className="transition-colors hover:text-[#0E1117]">
                    {b.label}
                  </Link>
                ) : (
                  <span className="font-medium text-[#5D657A]">{b.label}</span>
                )}
              </React.Fragment>
            ))}
          </nav>
        )}
        <h1 className="font-display text-[26px] leading-tight font-bold tracking-tight text-[#0E1117]">
          {title}
        </h1>
        {subtitle && <p className="mt-1 text-sm text-[#5D657A]">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2.5">{actions}</div>}
    </div>
  );
}

/* ======================== CLICKABLE KPI STAT CARD (PILLIO STYLE) ======================== */

export function StatCard({
  label,
  value,
  meta,
  href,
  icon,
  accent = 'default',
}: {
  label: string;
  value: string | number;
  meta?: string;
  href?: string;
  icon: React.ReactNode;
  accent?: 'default' | 'success' | 'warning' | 'danger' | 'brand';
}) {
  const dotColor = {
    default: 'bg-[#94A3B8]',
    brand: 'bg-[#7C83F7]',
    success: 'bg-[#22C55E]',
    warning: 'bg-[#F59E0B]',
    danger: 'bg-[#EF4444]',
  }[accent];

  const iconTint = {
    default: 'text-[#8E95A9]',
    brand: 'text-[#6366F1]',
    success: 'text-[#16A34A]',
    warning: 'text-[#D97706]',
    danger: 'text-[#DC2626]',
  }[accent];

  const inner = (
    <div className="group flex h-full flex-col justify-between rounded-[22px] border border-[#ECEEF5] bg-white p-5 shadow-[0_2px_14px_rgba(15,23,42,0.03)] transition-all duration-150 hover:-translate-y-0.5 hover:border-[#D7DCF4] hover:shadow-[0_8px_24px_rgba(15,23,42,0.06)]">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className={`shrink-0 ${iconTint}`}>{icon}</span>
          <span className="truncate text-[13px] font-medium text-[#5D657A]">{label}</span>
        </div>
        {href ? (
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[#8E95A9] transition-colors group-hover:bg-[#F4F5FA] group-hover:text-[#0E1117]">
            <ArrowUpRight className="h-3.5 w-3.5" />
          </span>
        ) : (
          <span className={`h-2 w-2 shrink-0 rounded-full ${dotColor}`} />
        )}
      </div>

      <div className="mt-4 flex flex-col gap-1.5">
        <div className="font-display text-[30px] leading-none font-semibold tracking-tight text-[#0E1117] tabular-nums">
          {value}
        </div>
        {meta && (
          <p className="truncate text-[11px] font-medium text-[#8E95A9]" title={meta}>
            {meta}
          </p>
        )}
      </div>
    </div>
  );

  if (href) {
    return (
      <Link
        href={href}
        className="block rounded-[22px] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#8B92F6]"
      >
        {inner}
      </Link>
    );
  }
  return inner;
}

/* ======================== LOADING, EMPTY & ERROR STATES ======================== */

export function TableSkeleton({ rows = 6, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <div className="overflow-hidden rounded-[24px] border border-[#ECEEF5] bg-white shadow-[0_2px_14px_rgba(15,23,42,0.03)]">
      <div className="border-b border-[#ECEEF5] bg-[#FAFBFD] px-6 py-4">
        <div className="h-4 w-48 animate-pulse rounded-full bg-[#ECEEF5]" />
      </div>
      <div className="divide-y divide-[#F1F3F9]">
        {Array.from({ length: rows }).map((_, r) => (
          <div
            key={r}
            className="grid gap-4 px-6 py-4"
            style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
          >
            {Array.from({ length: cols }).map((__, c) => (
              <div key={c} className="h-4 animate-pulse rounded-full bg-[#F4F5FA]" />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-[24px] border border-dashed border-[#DDE1EE] bg-white px-6 py-14 text-center">
      <div className="mb-3.5 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F4F5FA] text-[#5D657A]">
        {icon}
      </div>
      <h3 className="font-display text-base font-semibold text-[#0E1117]">{title}</h3>
      <p className="mt-1.5 max-w-md text-sm text-[#8E95A9]">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-[24px] border border-[#FAD6D6] bg-[#FEF2F2] px-6 py-12 text-center">
      <AlertCircle className="mb-3 h-8 w-8 text-[#DC2626]" />
      <h3 className="font-display text-base font-semibold text-[#991B1B]">
        Unable to load this view
      </h3>
      <p className="mt-1 max-w-md text-sm text-[#B91C1C]">{message}</p>
      {onRetry && (
        <Button variant="secondary" size="sm" onClick={onRetry} className="mt-5">
          <RefreshCw className="h-3.5 w-3.5" /> Try Again
        </Button>
      )}
    </div>
  );
}

/* ======================== PAGINATION BAR ======================== */

export function PaginationBar({
  page,
  limit,
  total,
  totalPages,
  onPageChange,
}: {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  onPageChange: (nextPage: number) => void;
}) {
  const start = total === 0 ? 0 : (page - 1) * limit + 1;
  const end = Math.min(total, page * limit);

  return (
    <div className="flex flex-col items-center justify-between gap-3 border-t border-[#F1F3F9] bg-[#FAFBFD] px-6 py-3.5 text-xs text-[#5D657A] sm:flex-row">
      <span className="tabular-nums">
        Showing <strong className="font-semibold text-[#0E1117]">{start}</strong>–
        <strong className="font-semibold text-[#0E1117]">{end}</strong> of{' '}
        <strong className="font-semibold text-[#0E1117]">{total}</strong>
      </span>
      <div className="flex items-center gap-2">
        <Button
          variant="secondary"
          size="sm"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          <ChevronLeft className="h-3.5 w-3.5" /> Previous
        </Button>
        <span className="rounded-full bg-[#F4F5FA] px-3 py-1 font-mono text-xs font-medium tabular-nums text-[#0E1117]">
          {page} / {Math.max(1, totalPages)}
        </span>
        <Button
          variant="secondary"
          size="sm"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
        >
          Next <ChevronRight className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  );
}

/* ======================== MODAL & SLIDE-OVER DRAWER ======================== */

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  maxWidth = 'max-w-lg',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0E1117]/40 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`w-full ${maxWidth} max-h-[90vh] overflow-y-auto rounded-[28px] border border-[#ECEEF5] bg-white shadow-[0_24px_60px_rgba(15,23,42,0.16)]`}
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#F1F3F9] px-7 py-5">
          <div>
            <h2 id="modal-title" className="font-display text-lg font-bold text-[#0E1117]">
              {title}
            </h2>
            {description && <p className="mt-0.5 text-sm text-[#5D657A]">{description}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#ECEEF5] bg-[#F8F9FC] text-[#5D657A] transition-colors hover:bg-[#ECEEF5] hover:text-[#0E1117] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="px-7 py-6">{children}</div>
      </div>
    </div>
  );
}

export function SlideOverDrawer({
  open,
  onClose,
  title,
  subtitle,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#0E1117]/35 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex h-full w-full max-w-[500px] flex-col rounded-l-[28px] border-l border-[#ECEEF5] bg-white shadow-[0_24px_60px_rgba(15,23,42,0.18)]">
        <div className="flex items-start justify-between gap-4 border-b border-[#F1F3F9] px-7 py-5">
          <div className="min-w-0">
            <h2 className="font-display truncate text-lg font-bold text-[#0E1117]">{title}</h2>
            {subtitle && <p className="mt-0.5 truncate font-mono text-xs text-[#8E95A9]">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close drawer"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#ECEEF5] bg-[#F8F9FC] text-[#5D657A] transition-colors hover:bg-[#ECEEF5] hover:text-[#0E1117] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-7 py-6">{children}</div>
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = 'Confirm',
  danger = false,
  loading = false,
  children,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description: string;
  confirmLabel?: string;
  danger?: boolean;
  loading?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <Modal open={open} onClose={onClose} title={title} description={description} maxWidth="max-w-md">
      {children && <div className="mb-5">{children}</div>}
      <div className="flex items-center justify-end gap-2.5">
        <Button variant="secondary" onClick={onClose} disabled={loading}>
          Cancel
        </Button>
        <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm} loading={loading}>
          {confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}

/* ======================== TOAST NOTIFICATIONS ======================== */

interface ToastItem {
  id: string;
  type: 'success' | 'error' | 'info';
  title: string;
  message?: string;
}

interface ToastContextValue {
  pushToast: (toast: Omit<ToastItem, 'id'>) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const pushToast = useCallback((toast: Omit<ToastItem, 'id'>) => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev, { ...toast, id }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  return (
    <ToastContext.Provider value={{ pushToast }}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed right-5 bottom-5 z-[60] flex w-full max-w-sm flex-col gap-2.5"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className="pointer-events-auto flex items-start gap-3 rounded-[20px] border border-[#ECEEF5] bg-white p-4 shadow-[0_12px_32px_rgba(15,23,42,0.12)]"
          >
            {t.type === 'success' && (
              <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#EDFBF3] text-[#15803D]">
                <CheckCircle2 className="h-3.5 w-3.5" />
              </span>
            )}
            {t.type === 'error' && (
              <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#FEF2F2] text-[#DC2626]">
                <AlertCircle className="h-3.5 w-3.5" />
              </span>
            )}
            {t.type === 'info' && (
              <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#EEF0FF] text-[#4F46E5]">
                <Info className="h-3.5 w-3.5" />
              </span>
            )}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-[#0E1117]">{t.title}</p>
              {t.message && <p className="mt-0.5 text-xs leading-relaxed text-[#5D657A]">{t.message}</p>}
            </div>
            <button
              type="button"
              onClick={() => setToasts((prev) => prev.filter((item) => item.id !== t.id))}
              aria-label="Dismiss notification"
              className="rounded-full p-1 text-[#8E95A9] hover:bg-[#F4F5FA] hover:text-[#0E1117] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside ToastProvider');
  return ctx;
}
