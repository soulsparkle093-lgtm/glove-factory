import React, { useEffect } from 'react';
import { AlertTriangle, X } from 'lucide-react';

interface DuplicateConfirmModalProps {
  isOpen: boolean;
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  secondaryLabel?: string;
  onConfirmYes: () => void;
  onConfirmSecondary?: () => void;
  onCancelNo: () => void;
  isBusy?: boolean;
}

export const DuplicateConfirmModal: React.FC<DuplicateConfirmModalProps> = ({
  isOpen,
  title = 'Duplicate Entry Warning',
  message,
  confirmLabel = 'YES',
  cancelLabel = 'NO',
  secondaryLabel,
  onConfirmYes,
  onConfirmSecondary,
  onCancelNo,
  isBusy = false,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isBusy) {
        onCancelNo();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, isBusy, onCancelNo]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-blue-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-blue-100 bg-blue-50 px-5 py-3.5">
          <div className="flex items-center gap-2.5 text-blue-900">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
              <AlertTriangle size={18} />
            </div>
            <h3 className="text-sm font-bold tracking-tight">{title}</h3>
          </div>
          <button
            type="button"
            disabled={isBusy}
            onClick={onCancelNo}
            className="rounded-lg p-1 text-slate-500 transition hover:bg-blue-100 hover:text-slate-700 disabled:opacity-50"
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>

        <div className="px-5 py-5">
          <p className="text-sm font-medium leading-relaxed text-slate-700">{message}</p>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 bg-slate-50 px-5 py-3.5">
          <button
            type="button"
            disabled={isBusy}
            onClick={onCancelNo}
            className="min-w-[84px] rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
          >
            {cancelLabel}
          </button>
          {secondaryLabel && onConfirmSecondary && (
            <button
              type="button"
              disabled={isBusy}
              onClick={onConfirmSecondary}
              className="min-w-[92px] rounded-xl border border-blue-300 bg-blue-50 px-4 py-2 text-xs font-bold text-blue-700 transition hover:bg-blue-100 disabled:opacity-50 cursor-pointer"
            >
              {secondaryLabel}
            </button>
          )}
          <button
            type="button"
            disabled={isBusy}
            onClick={onConfirmYes}
            className="min-w-[92px] rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
          >
            {isBusy ? 'Saving...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
