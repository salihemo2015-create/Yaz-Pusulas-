import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  FileWarning,
  Info,
  Loader2,
  X,
} from 'lucide-react';
import { getCountdownParts, SUBMISSION_STATUS_LABELS } from '../../shared/validation';
import type { SubmissionStatus } from '../../shared/types';

export function BrandLogo({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0">
      <svg
        width="28"
        height="28"
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect width="32" height="32" rx="7" className="fill-slate-900 dark:fill-sky-600" />
        <path
          d="M16 5L21 15.5L16 27L11 15.5L16 5Z"
          className="stroke-white"
          strokeWidth="1.7"
          strokeLinejoin="round"
        />
        <circle cx="16" cy="15.5" r="2" className="fill-teal-400" />
        <path d="M16 20V26" className="stroke-teal-300" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
      {!compact && (
        <span className="font-editorial text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          YazıPusulası
        </span>
      )}
    </span>
  );
}

export function PageHeader({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-col gap-3 border-b border-slate-200 pb-5 sm:flex-row sm:items-end sm:justify-between dark:border-slate-800">
      <div className="min-w-0">
        <h1 className="font-editorial text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl dark:text-slate-50">
          {title}
        </h1>
        {subtitle && (
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{subtitle}</p>
        )}
      </div>
      {action && <div className="flex shrink-0 items-center gap-2.5">{action}</div>}
    </div>
  );
}

export function StatTile({
  label,
  value,
  hint,
}: {
  label: string;
  value: string | number;
  hint?: string;
}) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-4 py-3.5 dark:border-slate-800 dark:bg-slate-900">
      <div className="text-xs font-medium text-slate-500 dark:text-slate-400">{label}</div>
      <div className="mt-1.5 font-mono-tabular text-2xl font-semibold text-slate-900 dark:text-slate-50">
        {value}
      </div>
      {hint && <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">{hint}</div>}
    </div>
  );
}

export function StatusIndicator({ status }: { status: SubmissionStatus | string }) {
  const label = SUBMISSION_STATUS_LABELS[status as SubmissionStatus] || status;

  let tone = 'text-slate-700 dark:text-slate-300';
  let Icon = Clock;

  if (status === 'Published' || status === 'Eligible' || status === 'Submitted') {
    tone = 'text-emerald-700 dark:text-emerald-400';
    Icon = CheckCircle2;
  } else if (status === 'Invalid Word Count' || status === 'Formatting Review' || status === 'OCR Review') {
    tone = 'text-amber-700 dark:text-amber-400';
    Icon = FileWarning;
  } else if (status === 'AI Evaluated' || status === 'Teacher Review' || status === 'Reopened') {
    tone = 'text-sky-700 dark:text-sky-400';
    Icon = Info;
  }

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${tone}`}>
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

export function CountdownTimer({
  deadlineAt,
  serverTimeUtc,
}: {
  deadlineAt: string | null;
  serverTimeUtc?: string;
}) {
  const [offsetMs] = useState(() => {
    if (!serverTimeUtc) return 0;
    const srv = Date.parse(serverTimeUtc);
    return Number.isNaN(srv) ? 0 : srv - Date.now();
  });

  const [parts, setParts] = useState(() => getCountdownParts(deadlineAt, Date.now() + offsetMs));

  useEffect(() => {
    setParts(getCountdownParts(deadlineAt, Date.now() + offsetMs));
    const timer = setInterval(() => {
      setParts(getCountdownParts(deadlineAt, Date.now() + offsetMs));
    }, 1000);
    return () => clearInterval(timer);
  }, [deadlineAt, offsetMs]);

  if (!deadlineAt) {
    return <span className="text-xs text-slate-500 dark:text-slate-400">Süre başlatılmadı</span>;
  }

  if (parts.expired) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-700 dark:text-rose-400">
        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Süre Doldu — Teslimler Kapalı</span>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 font-mono-tabular text-xs font-medium text-sky-700 dark:text-sky-300">
      <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>
        {parts.days}g {String(parts.hours).padStart(2, '0')}s {String(parts.minutes).padStart(2, '0')}d{' '}
        {String(parts.seconds).padStart(2, '0')}sn
      </span>
    </span>
  );
}

export function LoadingState({ label = 'Yükleniyor...' }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-slate-200 bg-white py-14 text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
      <Loader2 className="h-6 w-6 animate-spin text-sky-600" aria-hidden="true" />
      <p className="mt-3 text-sm">{label}</p>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white px-6 py-12 text-center dark:border-slate-700 dark:bg-slate-900">
      <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
      <p className="mt-1.5 max-w-md text-sm text-slate-600 dark:text-slate-400">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function AlertBanner({
  variant = 'info',
  title,
  children,
  onClose,
}: {
  variant?: 'info' | 'success' | 'warning' | 'error';
  title?: string;
  children: React.ReactNode;
  onClose?: () => void;
}) {
  const styles = {
    info: 'border-sky-200 bg-sky-50 text-sky-900 dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-200',
    success:
      'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200',
    warning:
      'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200',
    error: 'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200',
  };

  return (
    <div className={`flex items-start gap-3 rounded-lg border px-4 py-3 text-sm ${styles[variant]}`} role="alert">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        {title && <div className="font-semibold">{title}</div>}
        <div className={title ? 'mt-0.5 opacity-90' : ''}>{children}</div>
      </div>
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label="Bildirimi kapat"
          className="rounded p-1 hover:bg-black/5 dark:hover:bg-white/10"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Onayla',
  cancelLabel = 'Vazgeç',
  danger = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4" role="dialog" aria-modal="true">
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
        <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">{title}</h2>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">{description}</p>
        <div className="mt-6 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`rounded-lg px-4 py-2 text-sm font-medium text-white ${
              danger
                ? 'bg-rose-600 hover:bg-rose-700'
                : 'bg-slate-900 hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
