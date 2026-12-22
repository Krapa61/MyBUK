import React from 'react';

type Props = {
  onClick: () => void;
  disabled?: boolean;
  label?: string;
  sublabel?: string;
  className?: string;
};

export function MicrosoftSignInButton({
  onClick,
  disabled,
  label = 'Continue with Microsoft',
  sublabel = 'Outlook · OneDrive',
  className = '',
}: Props) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`group flex min-h-12 w-full items-center justify-between gap-2 sm:gap-3 rounded-xl border border-gray-600/80 bg-[#1c1f24] px-3 sm:px-4 py-2.5 text-left text-sm font-medium text-gray-100 shadow-sm transition hover:border-[#f5a623] hover:bg-[#242830] focus:outline-none focus:ring-2 focus:ring-[#f5a623]/40 disabled:cursor-not-allowed disabled:opacity-60 ${className}`}
    >
      <span className="flex min-w-0 items-center gap-3">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#2b2f36] p-1 border border-gray-700/80">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 21 21"
            className="h-4 w-4 block"
            aria-hidden="true"
          >
            <rect x="1" y="1" width="9" height="9" fill="#F25022" />
            <rect x="11" y="1" width="9" height="9" fill="#7FBA00" />
            <rect x="1" y="11" width="9" height="9" fill="#00A4EF" />
            <rect x="11" y="11" width="9" height="9" fill="#FFB900" />
          </svg>
        </span>
        <span className="truncate text-xs sm:text-sm font-semibold text-white">{label}</span>
      </span>
      {sublabel && (
        <span className="hidden min-[420px]:inline shrink-0 text-[11px] font-medium text-gray-400 transition group-hover:text-gray-300">
          {sublabel}
        </span>
      )}
    </button>
  );
}
