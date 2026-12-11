import React, { useState } from 'react';
import { Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react';
import {
  AppLockMode,
  disableUserAppLockOnSignup,
  setUserAppLockPassword
} from '../../utils/appLock';

interface AppLockSetupModalProps {
  isOpen: boolean;
  userId: string;
  userLabel?: string;
  initialStep?: 'ask' | 'create_password';
  onComplete: (mode: AppLockMode) => void;
}

export const AppLockSetupModal: React.FC<AppLockSetupModalProps> = ({
  isOpen,
  userId,
  userLabel,
  initialStep = 'ask',
  onComplete
}) => {
  const [step, setStep] = useState<'ask' | 'create_password'>(initialStep);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  if (!isOpen || !userId) return null;

  const handleSkipLock = () => {
    disableUserAppLockOnSignup(userId);
    setNewPassword('');
    setConfirmPassword('');
    setErrorMsg('');
    setStep('ask');
    onComplete('unlock');
  };

  const handleSavePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    setErrorMsg('');

    const pwd = newPassword.trim();
    const confirm = confirmPassword.trim();
    if (!pwd) {
      setErrorMsg('New Password is required.');
      return;
    }
    if (pwd !== confirm) {
      setErrorMsg('Password Match Nahi Ho Raha');
      return;
    }

    setIsSaving(true);
    try {
      await setUserAppLockPassword(userId, pwd, 'lock');
      setNewPassword('');
      setConfirmPassword('');
      setErrorMsg('');
      setStep('ask');
      onComplete('lock');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[180] bg-slate-900/75 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        <div className="bg-gradient-to-r from-blue-700 via-blue-800 to-indigo-900 px-6 py-4 text-white flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
            {step === 'ask' ? <ShieldCheck className="w-5 h-5 text-blue-100" /> : <Lock className="w-5 h-5 text-blue-100" />}
          </div>
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-black leading-tight">
              {step === 'ask' ? 'App Lock Lagana Chahti Hain?' : 'Apna App Lock Password Rakhein'}
            </h2>
            {userLabel && (
              <p className="text-[11px] text-blue-200 truncate mt-0.5">Account: {userLabel}</p>
            )}
          </div>
        </div>

        {step === 'ask' ? (
          <div className="p-6 space-y-5">
            <p className="text-sm text-slate-700 font-semibold leading-relaxed">
              Kya aap apne App ko Password se Lock karna chahti hain?
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setErrorMsg('');
                  setStep('create_password');
                }}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-black shadow-xs cursor-pointer"
              >
                Yes, Lock Lagayen
              </button>
              <button
                type="button"
                onClick={handleSkipLock}
                className="min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs sm:text-sm font-bold cursor-pointer"
              >
                No, Abhi Nahi
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSavePassword} className="p-6 space-y-4">
            {errorMsg && (
              <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs font-black text-rose-700">
                {errorMsg}
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">New Password *</label>
              <div className="relative">
                <input
                  type={showNew ? 'text' : 'password'}
                  required
                  autoFocus
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={e => {
                    setNewPassword(e.target.value);
                    if (errorMsg) setErrorMsg('');
                  }}
                  placeholder="Enter New Password"
                  className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-slate-300 font-mono text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowNew(p => !p)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  aria-label={showNew ? 'Hide password' : 'Show password'}
                >
                  {showNew ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Confirm Password *</label>
              <div className="relative">
                <input
                  type={showConfirm ? 'text' : 'password'}
                  required
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={e => {
                    setConfirmPassword(e.target.value);
                    if (errorMsg) setErrorMsg('');
                  }}
                  placeholder="Confirm Password"
                  className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-slate-300 font-mono text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirm(p => !p)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  aria-label={showConfirm ? 'Hide password' : 'Show password'}
                >
                  {showConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              {initialStep === 'ask' && (
                <button
                  type="button"
                  onClick={handleSkipLock}
                  className="px-4 py-2.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  No, Abhi Nahi
                </button>
              )}
              <button
                type="submit"
                disabled={isSaving}
                className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-black shadow-xs cursor-pointer disabled:opacity-50"
              >
                {isSaving ? 'Saving...' : 'Save Lock'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
