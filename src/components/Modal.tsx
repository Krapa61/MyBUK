import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

type ModalProps = {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  size?: 'md' | 'lg' | 'xl';
  printable?: boolean;
  children: React.ReactNode;
};

export function Modal({
  isOpen,
  onClose,
  title,
  size = 'md',
  printable = false,
  children,
}: ModalProps) {
  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    if (isOpen) {
      window.addEventListener('keydown', handleEsc);
    }
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isOpen, onClose]);

  if (!isOpen || typeof document === 'undefined') return null;

  const widthClass =
    size === 'xl' ? 'max-w-4xl' : size === 'lg' ? 'max-w-2xl' : 'max-w-md';

  return createPortal(
    <div
      className={`fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4 backdrop-blur-sm ${
        printable ? 'printable-modal-root' : 'no-print'
      }`}
      onClick={onClose}
    >
      <div
        className={`bg-[#2b2f36] border border-gray-700 rounded-2xl shadow-2xl w-full ${widthClass} max-h-[90vh] flex flex-col text-gray-100 ${
          printable ? 'printable-modal-card' : ''
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-between items-center border-b border-gray-700 px-5 py-3.5 shrink-0">
          <h3 className="font-semibold text-sm text-white font-display">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="text-gray-400 hover:text-white p-1.5 rounded-lg hover:bg-gray-800 transition no-print"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto">{children}</div>
      </div>
    </div>,
    document.body
  );
}
