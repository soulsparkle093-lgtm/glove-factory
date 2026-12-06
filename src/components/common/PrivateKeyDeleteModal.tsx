import React, { useState, useEffect } from 'react';
import { Lock, AlertCircle, X, Eye, EyeOff, ShieldAlert } from 'lucide-react';
import { useFactory } from '../../context/FactoryContext';

interface PrivateKeyDeleteModalProps {
  isOpen: boolean;
  title?: string;
  itemLabel?: string;
  description?: string;
  requireReason?: boolean;
  confirmButtonLabel?: string;
  wrongKeyMessage?: string;
  inputLabel?: string;
  placeholder?: string;
  acceptAdminKey?: boolean;
  onClose: () => void;
  onConfirm: (reason?: string) => Promise<void> | void;
}

export const PrivateKeyDeleteModal: React.FC<PrivateKeyDeleteModalProps> = ({
  isOpen,
  title = 'Enter Private Key To Delete',
  itemLabel,
  description,
  requireReason = false,
  confirmButtonLabel = 'OK - Delete',
  wrongKeyMessage = 'Incorrect Private Key. Deletion cancelled.',
  inputLabel = 'Private Key *',
  placeholder = 'Enter Private Key...',
  acceptAdminKey = false,
  onClose,
  onConfirm
}) => {
  const { settings, canDeleteRecords } = useFactory();
  const [enteredKey, setEnteredKey] = useState('');
  const [reason, setReason] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);

  const rawKey = (settings.deleteKey || 'junnaid34').trim();
  const expectedDeleteKey = rawKey === 'JUNAID34' ? 'junnaid34' : rawKey;
  const expectedAdminKey = (settings.settingsAdminKey || '1234').trim();

  useEffect(() => {
    if (isOpen) {
      setEnteredKey('');
      setReason('');
      setShowKey(false);
      setErrorMsg('');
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
        className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-900/65 p-4 backdrop-blur-xs"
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = enteredKey.trim();
    const isValid = acceptAdminKey
      ? trimmed === expectedAdminKey || trimmed === expectedDeleteKey
      : trimmed === expectedDeleteKey;
    if (!isValid) {
      setErrorMsg(wrongKeyMessage);
      return;
    }
    setErrorMsg('');
    setIsProcessing(true);
    try {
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
      className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-900/65 p-4 backdrop-blur-xs"
    >
      <div
        onClick={e => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl border border-rose-200 bg-white shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150"
      >
        <div className="flex items-center justify-between border-b border-rose-100 bg-rose-50 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-700 border border-rose-200">
              <ShieldAlert className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-black text-rose-950 leading-tight">{title}</h3>
              {itemLabel && (
                <p className="text-xs font-bold text-rose-700 mt-0.5 truncate max-w-[260px]">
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

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {description && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700 leading-relaxed">
              {description}
            </div>
          )}

          <div>
            <label className="block text-xs font-black uppercase tracking-wider text-slate-700 mb-1.5">
              {inputLabel}
            </label>
            <div className="relative">
              <Lock className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type={showKey ? 'text' : 'password'}
                autoFocus
                value={enteredKey}
                onChange={e => {
                  setEnteredKey(e.target.value);
                  if (errorMsg) setErrorMsg('');
                }}
                placeholder={placeholder}
                className="w-full pl-9 pr-10 py-2.5 rounded-xl border border-slate-300 text-sm font-mono font-bold text-slate-900 focus:border-rose-500 focus:outline-hidden focus:ring-2 focus:ring-rose-500/20"
              />
              <button
                type="button"
                onClick={() => setShowKey(prev => !prev)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                tabIndex={-1}
                aria-label={showKey ? 'Hide Key' : 'Show Key'}
              >
                {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {requireReason && (
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Reason (Optional)
              </label>
              <input
                type="text"
                value={reason}
                onChange={e => setReason(e.target.value)}
                placeholder="e.g. Wrong entry / duplicate / test cleanup"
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
        </form>
      </div>
    </div>
  );
};
