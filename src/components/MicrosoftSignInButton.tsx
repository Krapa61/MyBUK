import React from 'react';

type Props = {
  onClick: () => void;
  disabled?: boolean;
  label?: string;
  className?: string;
};

export function MicrosoftSignInButton({
  onClick,
  disabled,
  label = 'Continue with Microsoft (Outlook)',
  className = '',
}: Props) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`group relative flex h-10 items-center justify-center gap-3 rounded border border-[#8c8c8c]/60 bg-[#2f2f2f] px-4 text-sm font-medium text-white transition hover:border-white/70 hover:bg-[#3a3a3a] focus:outline-none focus:ring-2 focus:ring-[#f5a623]/50 disabled:cursor-not-allowed disabled:opacity-60 ${className}`}
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 21 21"
        className="h-[18px] w-[18px] shrink-0"
        aria-hidden="true"
      >
        <rect x="1" y="1" width="9" height="9" fill="#F25022" />
        <rect x="11" y="1" width="9" height="9" fill="#7FBA00" />
        <rect x="1" y="11" width="9" height="9" fill="#00A4EF" />
        <rect x="11" y="11" width="9" height="9" fill="#FFB900" />
      </svg>
      <span className="truncate tracking-[0.01em]">{label}</span>
    </button>
  );
}
