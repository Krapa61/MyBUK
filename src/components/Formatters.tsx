import React from 'react';
import { Modal } from './Modal';

export function ClaudiaRingMark({ size = 34 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="shrink-0"
      aria-hidden="true"
    >
      <path
        d="M21 15C25.2 11.8 30.4 10 36 10C49.2548 10 60 20.7452 60 34C60 47.2548 49.2548 58 36 58C30.4 58 25.2 56.2 21 53"
        stroke="#f5a623"
        strokeWidth="3.5"
        strokeLinecap="round"
      />
      <text
        x="29"
        y="41"
        textAnchor="middle"
        fill="#ffffff"
        fontSize="24"
        fontWeight="700"
        fontStyle="italic"
        fontFamily="Plus Jakarta Sans, Georgia, serif"
      >
        M
      </text>
    </svg>
  );
}

export function MyBukWordmark({ className = 'text-2xl' }: { className?: string }) {
  return (
    <span
      className={`font-brand-cursive font-bold lowercase tracking-normal text-white leading-none select-none whitespace-nowrap shrink-0 ${className}`}
    >
      mybuk
    </span>
  );
}

export function formatMoney(cents: number, currency = 'PGK'): string {
  const value = (Number(cents) || 0) / 100;
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(value));
  const sign = value < 0 ? '-' : '';
  return `${sign}${currency} ${formatted}`;
}

export function formatNumber(cents: number): string {
  const value = (Number(cents) || 0) / 100;
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

export function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const escape = (val: string | number) => {
    const s = String(val ?? '');
    if (s.includes(',') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function triggerPrint(options?: { modalOnly?: boolean }) {
  const modalOnly = Boolean(options?.modalOnly);
  if (modalOnly) {
    document.body.classList.add('printing-modal');
  } else {
    document.body.classList.remove('printing-modal');
  }

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    document.body.classList.remove('printing-modal');
    window.removeEventListener('afterprint', cleanup);
  };

  if (modalOnly) {
    window.addEventListener('afterprint', cleanup);
    setTimeout(cleanup, 2500);
  }

  requestAnimationFrame(() => {
    window.print();
  });
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read file contents.'));
    reader.readAsDataURL(file);
  });
}

export function StatusTag({
  tone,
  children,
}: {
  tone: 'emerald' | 'amber' | 'rose' | 'slate' | 'teal';
  children: React.ReactNode;
}) {
  const cls =
    tone === 'emerald'
      ? 'bg-emerald-950/60 text-emerald-300 border-emerald-800/80'
      : tone === 'teal'
        ? 'bg-[#f5a623]/15 text-[#f5a623] border-[#f5a623]/40'
        : tone === 'amber'
          ? 'bg-amber-950/60 text-amber-300 border-amber-800/80'
          : tone === 'rose'
            ? 'bg-red-950/60 text-red-300 border-red-800/80'
            : 'bg-gray-800 text-gray-300 border-gray-700';
  return (
    <span className={`inline-flex items-center px-2 py-0.5 text-[11px] font-medium border rounded whitespace-nowrap ${cls}`}>
      {children}
    </span>
  );
}

export function StatusDotLabel({
  tone,
  children,
}: {
  tone: 'emerald' | 'amber' | 'rose' | 'slate' | 'teal';
  children: React.ReactNode;
}) {
  const dotCls =
    tone === 'emerald'
      ? 'bg-emerald-400'
      : tone === 'teal'
        ? 'bg-[#f5a623]'
        : tone === 'amber'
          ? 'bg-amber-400'
          : tone === 'rose'
            ? 'bg-red-400'
            : 'bg-gray-400';
  const textCls =
    tone === 'emerald'
      ? 'text-emerald-300'
      : tone === 'teal'
        ? 'text-[#f5a623]'
        : tone === 'amber'
          ? 'text-amber-300'
          : tone === 'rose'
            ? 'text-red-300'
            : 'text-gray-300';
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${textCls}`}>
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotCls}`} />
      {children}
    </span>
  );
}

export function ConfirmActionModal({
  isOpen,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = 'Confirm Action',
  busyLabel = 'Processing...',
  danger = false,
  busy = false,
  details,
}: {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description: string;
  confirmLabel?: string;
  busyLabel?: string;
  danger?: boolean;
  busy?: boolean;
  details?: React.ReactNode;
}) {
  return (
    <Modal isOpen={isOpen} onClose={onClose} title={title} size="md">
      <div className="space-y-4">
        <p className="text-sm text-gray-300 leading-relaxed">{description}</p>
        {details && (
          <div className="bg-[#1c1f24] border border-gray-700 rounded-xl p-3 text-xs text-gray-200 space-y-1">
            {details}
          </div>
        )}
        <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-700">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="px-3.5 py-2 text-xs font-medium text-gray-300 bg-[#1c1f24] border border-gray-700 rounded-xl hover:bg-gray-800 whitespace-nowrap"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={`px-4 py-2 text-xs font-bold rounded-xl whitespace-nowrap transition disabled:opacity-50 ${
              danger
                ? 'bg-red-600 hover:bg-red-700 text-white'
                : 'bg-[#f5a623] hover:bg-[#e0951f] text-gray-950'
            }`}
          >
            {busy ? busyLabel : confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
}
