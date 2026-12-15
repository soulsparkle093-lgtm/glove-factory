import React, { useEffect, useState } from 'react';
import { AlertCircle, ArrowLeft, HelpCircle, Lock, ShieldAlert, X } from 'lucide-react';
import { useFactory } from '../../context/FactoryContext';

interface AdminDeleteCodeModalProps {
  isOpen: boolean;
  title?: string;
  itemLabel?: string;
  description?: string;
  requireReason?: boolean;
  confirmButtonLabel?: string;
  step1ConfirmLabel?: string;
  wrongKeyMessage?: string;
  extraConfirmContent?: React.ReactNode;
  canProceedStep1?: boolean;
  step1BlockedMessage?: string;
  onClose: () => void;
  onConfirm: (reason?: string) => Promise<void> | void;
}

export const AdminDeleteCodeModal: React.FC<AdminDeleteCodeModalProps> = ({
  isOpen,
  title = 'Confirm Delete',
  itemLabel,
  description,
  requireReason = false,
  confirmButtonLabel = 'Verify & Delete',
  step1ConfirmLabel = 'Yes, Continue',
  wrongKeyMessage = 'Wrong Admin Code. Delete cancelled.',
  extraConfirmContent,
  canProceedStep1 = true,
  step1BlockedMessage,
  onClose,
  onConfirm
}) => {
  const {
    canDeleteRecords,
    adminDeleteCodeConfigured,
    setAdminDeleteCode,
    verifyAdminDeleteCode
  } = useFactory();

  const [step, setStep] = useState<'confirm' | 'code'>('confirm');
  const [enteredCode, setEnteredCode] = useState('');
  const [newCode, setNewCode] = useState('');
  const [confirmNewCode, setConfirmNewCode] = useState('');
  const [reason, setReason] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [showForgotInfo, setShowForgotInfo] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setStep('confirm');
      setEnteredCode('');
      setNewCode('');
      setConfirmNewCode('');
      setReason('');
      setErrorMsg('');
      setShowForgotInfo(false);
      setIsProcessing(false);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isProcessing) onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isOpen, isProcessing, onClose]);

  if (!isOpen) return null;

  if (!canDeleteRecords) {
    return (
      <div
        onClick={onClose}
        className="fixed inset-0 z-[140] flex items-center justify-center bg-slate-900/65 p-4 backdrop-blur-xs"
      >
        <div
          onClick={e => e.stopPropagation()}
          className="w-full max-w-md rounded-2xl border border-rose-200 bg-white shadow-2xl p-6 text-center space-y-3"
        >
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-rose-100 text-rose-700">
            <ShieldAlert className="h-6 w-6" />
          </div>
          <h3 className="text-base font-black text-rose-800">Delete Not Allowed for Staff</h3>
          <p className="text-xs text-slate-600">
            Staff accounts can view and enter data only. Contact a Manager or Admin to delete records.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    );
  }

  const handleProceedStep1 = () => {
    if (!canProceedStep1) {
      setErrorMsg(step1BlockedMessage || 'Please select a valid option before continuing.');
      return;
    }
    setErrorMsg('');
    setStep('code');
  };

  const handleSubmitCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isProcessing) return;
    setErrorMsg('');

    if (!adminDeleteCodeConfigured) {
      const c1 = newCode.trim();
      const c2 = confirmNewCode.trim();
      if (!/^\d{4,6}$/.test(c1)) {
        setErrorMsg('Admin Delete Code must be 4 to 6 digits (numbers only).');
        return;
      }
      if (c1 !== c2) {
        setErrorMsg('New Admin Delete Code and Confirm Code do not match.');
        return;
      }
      setIsProcessing(true);
      try {
        await setAdminDeleteCode(c1);
        await onConfirm(reason.trim() || undefined);
        onClose();
      } catch (err: any) {
        setErrorMsg(err?.message || 'Failed to save Admin Delete Code or delete item.');
      } finally {
        setIsProcessing(false);
      }
      return;
    }

    const candidate = enteredCode.trim();
    if (!candidate) {
      setErrorMsg('Please enter Admin Delete Code.');
      return;
    }

    setIsProcessing(true);
    try {
      const ok = await verifyAdminDeleteCode(candidate);
      if (!ok) {
        setErrorMsg(wrongKeyMessage || 'Wrong Admin Code. Delete cancelled.');
        setIsProcessing(false);
        return;
      }
      await onConfirm(reason.trim() || undefined);
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Delete failed. Please try again.');
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div
      onClick={e => {
        if (e.target === e.currentTarget && !isProcessing) onClose();
      }}
      className="fixed inset-0 z-[140] flex items-center justify-center bg-slate-900/65 p-4 backdrop-blur-xs"
    >
      <div
        onClick={e => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl border border-rose-200 bg-white shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150"
      >
        <div className="flex items-center justify-between border-b border-rose-100 bg-rose-50 px-5 py-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-700 border border-rose-200">
              <ShieldAlert className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-black text-rose-950 leading-tight truncate">
                {step === 'confirm'
                  ? title
                  : !adminDeleteCodeConfigured
                    ? 'Set Admin Delete Code'
                    : 'Enter Admin Delete Code'}
              </h3>
              {itemLabel && (
                <p className="text-xs font-bold text-rose-700 mt-0.5 truncate max-w-[270px]">
                  {itemLabel}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            disabled={isProcessing}
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-100 hover:text-rose-700 transition cursor-pointer disabled:opacity-50"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Step Indicator */}
        <div className="px-5 pt-3 flex items-center gap-2 text-[10px] font-black uppercase tracking-wider text-slate-500">
          <span
            className={`px-2 py-0.5 rounded-md ${
              step === 'confirm'
                ? 'bg-rose-600 text-white'
                : 'bg-emerald-100 text-emerald-800'
            }`}
          >
            Step 1: Confirm
          </span>
          <span className="text-slate-300">→</span>
          <span
            className={`px-2 py-0.5 rounded-md ${
              step === 'code'
                ? 'bg-rose-600 text-white'
                : 'bg-slate-100 text-slate-500'
            }`}
          >
            Step 2: Admin Delete Code
          </span>
        </div>

        {step === 'confirm' ? (
          <div className="p-5 space-y-4">
            {description && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700 leading-relaxed">
                {description}
              </div>
            )}

            {extraConfirmContent}

            {requireReason && (
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Reason (Optional)
                </label>
                <input
                  type="text"
                  value={reason}
                  onChange={e => setReason(e.target.value)}
                  placeholder="e.g. Wrong entry / duplicate / cleanup"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs text-slate-800 focus:border-blue-500 focus:outline-hidden"
                />
              </div>
            )}

            {errorMsg && (
              <div className="flex items-center gap-2 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-black text-rose-700">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleProceedStep1}
                className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-black text-white shadow-sm hover:bg-rose-700 cursor-pointer"
              >
                {step1ConfirmLabel}
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmitCode} className="p-5 space-y-4">
            {!adminDeleteCodeConfigured ? (
              <>
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-semibold text-amber-900">
                  No Admin Delete Code is set yet. Create a 4–6 digit Admin Delete Code now to authorize this deletion and protect future deletes.
                </div>
                <div>
                  <label className="block text-xs font-black uppercase tracking-wider text-slate-700 mb-1.5">
                    New Admin Delete Code (4–6 digits) *
                  </label>
                  <div className="relative">
                    <Lock className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="password"
                      inputMode="numeric"
                      maxLength={6}
                      autoFocus
                      autoComplete="new-password"
                      value={newCode}
                      onChange={e => {
                        setNewCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                        if (errorMsg) setErrorMsg('');
                      }}
                      placeholder="••••"
                      className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-300 text-sm font-mono font-bold tracking-widest text-slate-900 focus:border-rose-500 focus:outline-hidden focus:ring-2 focus:ring-rose-500/20"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-black uppercase tracking-wider text-slate-700 mb-1.5">
                    Confirm Admin Delete Code *
                  </label>
                  <div className="relative">
                    <Lock className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="password"
                      inputMode="numeric"
                      maxLength={6}
                      autoComplete="new-password"
                      value={confirmNewCode}
                      onChange={e => {
                        setConfirmNewCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                        if (errorMsg) setErrorMsg('');
                      }}
                      placeholder="••••"
                      className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-300 text-sm font-mono font-bold tracking-widest text-slate-900 focus:border-rose-500 focus:outline-hidden focus:ring-2 focus:ring-rose-500/20"
                    />
                  </div>
                </div>
              </>
            ) : (
              <div>
                <label className="block text-xs font-black uppercase tracking-wider text-slate-700 mb-1.5">
                  Admin Delete Code *
                </label>
                <div className="relative">
                  <Lock className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    autoFocus
                    autoComplete="off"
                    value={enteredCode}
                    onChange={e => {
                      setEnteredCode(e.target.value);
                      if (errorMsg) setErrorMsg('');
                    }}
                    placeholder="••••"
                    className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-300 text-sm font-mono font-bold tracking-widest text-slate-900 focus:border-rose-500 focus:outline-hidden focus:ring-2 focus:ring-rose-500/20"
                  />
                </div>
                <div className="mt-2 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => setShowForgotInfo(prev => !prev)}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    <HelpCircle className="w-3.5 h-3.5" />
                    <span>Forgot Admin Code?</span>
                  </button>
                </div>
                {showForgotInfo && (
                  <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] font-semibold text-slate-700">
                    Contact App Admin / Owner to reset.
                  </div>
                )}
              </div>
            )}

            {errorMsg && (
              <div className="flex items-center gap-2 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-black text-rose-700">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="flex items-center justify-between gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={isProcessing}
                onClick={() => {
                  setErrorMsg('');
                  setStep('confirm');
                }}
                title="Back"
                aria-label="Back"
                className="inline-flex items-center justify-center w-9 h-9 rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={onClose}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isProcessing}
                  className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-black text-white shadow-sm hover:bg-rose-700 cursor-pointer disabled:opacity-50"
                >
                  {isProcessing ? 'Deleting...' : confirmButtonLabel}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
