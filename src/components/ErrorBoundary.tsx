import React from 'react';

type State = { hasError: boolean; message: string };

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'An unexpected application error occurred.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[ErrorBoundary]', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#22252a] text-gray-100 flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-[#2b2f36] border border-red-800/70 rounded-2xl p-6 shadow-2xl space-y-4">
            <h2 className="text-base font-bold text-white">Something went wrong</h2>
            <p className="text-xs text-red-200 bg-red-950/60 border border-red-900/60 rounded-xl p-3 break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full bg-[#f5a623] hover:bg-[#e0951f] text-gray-950 font-bold rounded-xl py-2.5 text-xs transition"
            >
              Reload MyBUK
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
