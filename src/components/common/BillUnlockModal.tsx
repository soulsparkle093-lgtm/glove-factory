import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, Lock, Unlock, X } from 'lucide-react';

interface BillUnlockModalProps {
  isOpen: boolean;
  onCancel: () => void;
  onUnlock: (enteredCode: string) => boolean;
}

export const BillUnlockModal: React.FC<BillUnlockModalProps> = ({
  isOpen,
  onCancel,
  onUnlock
}) => {
  const [codeInput, setCodeInput] = useState('');
  const [showCode, setShowCode] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (isOpen) {
      setCodeInput('');
      setShowCode(false);
      setErrorMsg('');
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onCancel]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const ok = onUnlock(codeInput);
    if (!ok) {
      setErrorMsg('Wrong Code');
    } else {
      setErrorMsg('');
      setCodeInput('');
    }
  };

  return (
    <div
      onClick={e => {
        if (e.target === e.currentTarget) onCancel();
      }}
      className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
    >
      <form
        onSubmit={handleSubmit}
        onClick={e => e.stopPropagation()}
        className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden border border-slate-200 animate-in fade-in zoom-in-95 duration-150"
      >
        <div className="px-6 py-4 bg-blue-600 text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Lock className="w-5 h-5 text-blue-100 shrink-0" />
            <h3 className="font-black text-sm sm:text-base">
              Enter Admin Code To Open Bill
            </h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="p-1 rounded-lg hover:bg-white/15 text-white cursor-pointer"
            aria-label="Cancel"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <div>
            <label className="block text-xs font-black text-slate-800 mb-1.5">
              Admin Code / Password *
            </label>
            <div className="relative">
              <input
                type={showCode ? 'text' : 'password'}
                autoFocus
                autoComplete="off"
                value={codeInput}
                onChange={e => {
                  setCodeInput(e.target.value);
                  if (errorMsg) setErrorMsg('');
                }}
                placeholder="Enter Admin Code"
                className={`w-full px-3.5 py-2.5 pr-10 rounded-xl border text-sm font-mono font-bold tracking-widest focus:outline-none ${
                  errorMsg
                    ? 'border-rose-500 bg-rose-50 text-rose-700'
                    : 'border-slate-300 bg-white text-slate-900 focus:border-blue-600'
                }`}
              />
              <button
                type="button"
                onClick={() => setShowCode(prev => !prev)}
                className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                aria-label={showCode ? 'Hide code' : 'Show code'}
              >
                {showCode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {errorMsg && (
              <p className="mt-2 rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-black text-rose-700">
                {errorMsg}
              </p>
            )}
          </div>
        </div>

        <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="px-5 py-2 rounded-xl text-xs font-black bg-blue-600 hover:bg-blue-700 text-white shadow-sm cursor-pointer flex items-center gap-1.5"
          >
            <Unlock className="w-3.5 h-3.5" />
            <span>Unlock</span>
          </button>
        </div>
      </form>
    </div>
  );
};
