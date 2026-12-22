import React from 'react';

type Props = {
  onClick: () => void;
  disabled?: boolean;
  label?: string;
  sublabel?: string;
  className?: string;
};

export function GoogleSignInButton({
  onClick,
  disabled,
  label = 'Continue with Google',
  sublabel = 'Gmail · Drive',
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
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-white p-1 shadow-xs">
          <svg
            version="1.1"
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 48 48"
            className="h-4 w-4 block"
            aria-hidden="true"
          >
            <path
              fill="#EA4335"
              d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
            />
            <path
              fill="#4285F4"
              d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
            />
            <path
              fill="#FBBC05"
              d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
            />
            <path
              fill="#34A853"
              d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
            />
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
