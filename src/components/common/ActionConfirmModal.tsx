import React, { useEffect, useState } from 'react';
import { AlertTriangle, ShieldAlert, Trash2, X, Loader2 } from 'lucide-react';

export interface ActionConfirmModalProps {
  isOpen: boolean;
  mode: 'confirm' | 'blocked';
  title: string;
  message: string;
  itemLabel?: string;
  confirmText?: string;
  cancelText?: string;
  relatedEntryCount?: number;
  doubleConfirm?: boolean;
  doubleConfirmMessage?: string;
  onClose: () => void;
  onConfirm?: () => Promise<void> | void;
}

export const ActionConfirmModal: React.FC<ActionConfirmModalProps> = ({
  isOpen,
  mode,
  title,
  message,
  itemLabel,
  confirmText = 'Yes, Delete',
  cancelText = mode === 'blocked' ? 'Go Back' : 'Cancel',
  relatedEntryCount = 0,
  doubleConfirm = false,
  doubleConfirmMessage,
  onClose,
  onConfirm,
}) => {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [step, setStep] = useState<1 | 2>(1);

  useEffect(() => {
    if (isOpen) {
      setStep(1);
      setIsSubmitting(false);
    }
  }, [isOpen, title, message]);

  if (!isOpen) return null;

  const needsSecondStep = mode === 'confirm' && (doubleConfirm || relatedEntryCount > 0);

  const handleConfirm = async () => {
    if (isSubmitting || !onConfirm) return;
    if (needsSecondStep && step === 1) {
      setStep(2);
      return;
    }
    setIsSubmitting(true);
    try {
      await onConfirm();
      onClose();
    } catch (err) {
      console.error('ActionConfirmModal confirm error:', err);
    } finally {
      setIsSubmitting(false);
    }
  };

  const isBlocked = mode === 'blocked';
  const activeTitle = step === 2 ? 'Confirm Major Deletion' : title;
  const activeMessage =
    step === 2
      ? doubleConfirmMessage ||
        `This is a major deletion${
          relatedEntryCount > 0 ? ` containing ${relatedEntryCount} linked entries` : ''
        }. Are you 100% sure you want to permanently delete this?`
      : message;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
      onClick={() => {
        if (!isSubmitting) onClose();
      }}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className={`flex items-center justify-between px-5 py-4 border-b ${
            isBlocked
              ? 'bg-amber-50 border-amber-200'
              : 'bg-red-50 border-red-200'
          }`}
        >
          <div className="flex items-center gap-3">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                isBlocked
                  ? 'bg-amber-100 text-amber-700'
                  : 'bg-red-100 text-red-600'
              }`}
            >
              {isBlocked ? (
                <ShieldAlert className="w-5 h-5" />
              ) : (
                <AlertTriangle className="w-5 h-5" />
              )}
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 leading-tight">
                {activeTitle}
              </h3>
              <p className="text-[11px] font-medium text-slate-500 mt-0.5">
                {isBlocked
                  ? 'Action Blocked — Dependency Exists'
                  : step === 2
                    ? 'Final Verification (Step 2 of 2)'
                    : 'Confirm Deletion'}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-white/70 transition-colors disabled:opacity-50"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <p className="text-sm text-slate-700 leading-relaxed font-medium">
            {activeMessage}
          </p>

          {itemLabel && (
            <div className="px-3.5 py-2.5 rounded-xl bg-blue-50/70 border border-blue-100 text-xs font-semibold text-blue-900 break-words">
              {itemLabel}
            </div>
          )}

          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pt-2">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl text-sm font-semibold border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 transition-colors disabled:opacity-50"
            >
              {cancelText}
            </button>
            {!isBlocked && onConfirm && (
              <button
                type="button"
                disabled={isSubmitting}
                onClick={handleConfirm}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold bg-red-600 text-white hover:bg-red-700 transition-colors shadow-sm disabled:opacity-60"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Deleting...
                  </>
                ) : (
                  <>
                    <Trash2 className="w-4 h-4" />
                    {step === 2 ? 'Yes, Confirm Delete' : confirmText}
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
