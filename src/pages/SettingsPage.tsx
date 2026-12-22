import React, { useState, useEffect } from 'react';
import {
  Building2,
  Save,
  CheckCircle2,
  RotateCcw,
  ShieldCheck,
  Eye,
  EyeOff,
  AlertTriangle,
  Lock,
  KeyRound,
  Users,
  CloudUpload,
  History,
  Shield,
  X
} from 'lucide-react';
import { useFactory } from '../context/FactoryContext';
import { SecurityKeyId } from '../types/factory';
import { changeUserAppPassword, getUserAppLockState, hasCustomAppPassword } from '../utils/appLock';
import { DragScrollDiv } from '../hooks/useDragToScroll';
import { formatDate } from '../utils/factoryFormatters';
import { FullJsonBackupCard } from '../components/settings/FullJsonBackupCard';
import { LocalSignRuleMigrationCard } from '../components/settings/LocalSignRuleMigrationCard';

interface SecurityKeyDefinition {
  id: SecurityKeyId;
  title: string;
  subtitle: string;
  usedIn: string[];
}

const ADMIN_ACCESS_KEY_DEF: SecurityKeyDefinition = {
  id: 'adminAccessKey',
  title: 'Admin Access Key',
  subtitle: 'Used ONLY for Owner / Admin Login and Admin Account creation. Only Admin can change this.',
  usedIn: [
    'Admin Login',
    'Admin Create Account'
  ]
};

const MANAGER_ACCESS_KEY_DEF: SecurityKeyDefinition = {
  id: 'managerAccessKey',
  title: 'Manager Access Key',
  subtitle: 'Used ONLY for Manager / Staff Login and Account creation. Admin gives this key to managers. Only Admin can change this.',
  usedIn: [
    'Manager / Staff Login',
    'Manager / Staff Create Account'
  ]
};

const SECURITY_KEY_DEFINITIONS: SecurityKeyDefinition[] = [
  {
    id: 'exportLedgerKey',
    title: 'Export Ledger Key',
    subtitle: 'Separate privacy key required to open Export Ledger and protected export bills.',
    usedIn: [
      'Open Export Ledger Page',
      'Open Export Ledger Bills & Statements',
      'Unlock Customer Order Export Bills',
      'Unlock Sales Invoice Print / Preview'
    ]
  },
  {
    id: 'settingsAdminKey',
    title: 'System Settings & Recycle Bin Key',
    subtitle: 'Admin security key required to unlock System Settings and empty the Recycle Bin.',
    usedIn: [
      'Unlock System Settings Lock Screen',
      'Empty Recycle Bin Permanently',
      'Restore Deleted Records in Recycle Bin'
    ]
  },
  {
    id: 'dashboardAdminKey',
    title: 'Dashboard Lock Key',
    subtitle: 'Admin-only key required to unlock the Factory Dashboard for Admin and Managers.',
    usedIn: [
      'Unlock Factory Dashboard Lock Screen'
    ]
  },
  {
    id: 'deletePin',
    title: 'Delivery Delete PIN',
    subtitle: 'Privacy PIN configured for delivery entry deletion verification.',
    usedIn: [
      'Delivery Entry Deletion Verification'
    ]
  },
  {
    id: 'localManagerKey',
    title: 'Local Ledger Manager Key',
    subtitle: 'Privacy key for Local Ledger bill unlock and manager verification.',
    usedIn: [
      'Unlock Local Ledger Bills',
      'Local Manager Verification Gate'
    ]
  }
];

export const SettingsPage: React.FC = () => {
  const {
    settings,
    updateSettings,
    clearAllFactoryData,
    showToast,
    currentUser,
    setActiveModule,
    backupFactoryDataNow,
    isManagerKeyValue,
    keysHistory,
    verifySecurityKey,
    updateSecurityKey,
    revealSecurityKeyForAdmin,
    adminDeleteCodeConfigured,
    changeAdminDeleteCode
  } = useFactory();

  const [factoryName, setFactoryName] = useState(settings.factoryName);
  const [tagline, setTagline] = useState(settings.tagline);
  const [ownerName, setOwnerName] = useState(settings.ownerName);
  const [phone, setPhone] = useState(settings.phone);
  const [email, setEmail] = useState(settings.email);
  const [address, setAddress] = useState(settings.address);
  const [city, setCity] = useState(settings.city);
  const [currency, setCurrency] = useState(settings.currency);
  const [orderPrefix, setOrderPrefix] = useState(settings.orderPrefix);
  const [invoicePrefix, setInvoicePrefix] = useState(settings.invoicePrefix);
  const [isBackingUpNow, setIsBackingUpNow] = useState(false);

  // Security & Keys - Admin Only Modal State
  const [activeKeyModal, setActiveKeyModal] = useState<SecurityKeyDefinition | null>(null);
  const [modalStep, setModalStep] = useState<'form' | 'confirm'>('form');
  const [oldKeyInput, setOldKeyInput] = useState('');
  const [newKeyInput, setNewKeyInput] = useState('');
  const [confirmKeyInput, setConfirmKeyInput] = useState('');
  const [showOldInput, setShowOldInput] = useState(false);
  const [showNewInput, setShowNewInput] = useState(false);
  const [showConfirmInput, setShowConfirmInput] = useState(false);
  const [keyModalError, setKeyModalError] = useState('');
  const [isUpdatingKey, setIsUpdatingKey] = useState(false);
  const [keyChangeSuccessMsg, setKeyChangeSuccessMsg] = useState('');
  const [revealedKeys, setRevealedKeys] = useState<Partial<Record<SecurityKeyId, string>>>({});
  const [revealingKeyId, setRevealingKeyId] = useState<SecurityKeyId | null>(null);

  // Admin Delete Code Modal (strictly masked, never reveals plaintext or eye button)
  const [isDeleteCodeModalOpen, setIsDeleteCodeModalOpen] = useState(false);
  const [oldDeleteCode, setOldDeleteCode] = useState('');
  const [newDeleteCode, setNewDeleteCode] = useState('');
  const [confirmDeleteCode, setConfirmDeleteCode] = useState('');
  const [deleteCodeError, setDeleteCodeError] = useState('');
  const [isSavingDeleteCode, setIsSavingDeleteCode] = useState(false);
  const [showForgotDeleteCodeHelp, setShowForgotDeleteCodeHelp] = useState(false);

  // App Password / App Privacy state (strictly masked inputs)
  const [oldAppPassword, setOldAppPassword] = useState('');
  const [newAppPassword, setNewAppPassword] = useState('');
  const [confirmAppPassword, setConfirmAppPassword] = useState('');
  const [appPasswordError, setAppPasswordError] = useState('');
  const [appPasswordSuccess, setAppPasswordSuccess] = useState('');
  const [isChangingAppPassword, setIsChangingAppPassword] = useState(false);
  const [customAppPwdConfigured, setCustomAppPwdConfigured] = useState(() => hasCustomAppPassword(currentUser));
  const currentUserLockState = getUserAppLockState(currentUser);

  // Hidden JSON Backup & One-Time Migration unlock (memory-only, resets on refresh/logout/lock)
  const [isJsonBackupUnlocked, setIsJsonBackupUnlocked] = useState(false);
  const [isJsonUnlockModalOpen, setIsJsonUnlockModalOpen] = useState(false);
  const [jsonUnlockKeyInput, setJsonUnlockKeyInput] = useState('');
  const [jsonUnlockError, setJsonUnlockError] = useState('');
  const [isVerifyingJsonKey, setIsVerifyingJsonKey] = useState(false);

  useEffect(() => {
    if (currentUser?.role !== 'admin') {
      setRevealedKeys({});
      setIsJsonBackupUnlocked(false);
      setIsJsonUnlockModalOpen(false);
      setJsonUnlockKeyInput('');
      setJsonUnlockError('');
    }
  }, [currentUser?.role]);

  useEffect(() => {
    setIsJsonBackupUnlocked(false);
    setIsJsonUnlockModalOpen(false);
    setJsonUnlockKeyInput('');
    setJsonUnlockError('');
  }, [currentUser?.id]);

  useEffect(() => {
    return () => {
      setRevealedKeys({});
      setIsJsonBackupUnlocked(false);
    };
  }, []);

  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [isClearing, setIsClearing] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    updateSettings({
      factoryName,
      tagline,
      ownerName,
      phone,
      email,
      address,
      city,
      currency,
      orderPrefix,
      invoicePrefix,
      moduleVisibility: settings.moduleVisibility
    });
    showToast('Factory profile & system settings saved successfully');
  };

  const handleChangeAppPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isChangingAppPassword) return;
    setAppPasswordError('');
    setAppPasswordSuccess('');
    setIsChangingAppPassword(true);
    try {
      const res = await changeUserAppPassword(currentUser, {
        oldPassword: oldAppPassword,
        newPassword: newAppPassword,
        confirmPassword: confirmAppPassword
      });
      if (!res.ok) {
        setAppPasswordError(res.message);
        return;
      }
      setCustomAppPwdConfigured(hasCustomAppPassword(currentUser));
      setOldAppPassword('');
      setNewAppPassword('');
      setConfirmAppPassword('');
      setAppPasswordSuccess(res.message);
      showToast(res.message);
    } finally {
      setIsChangingAppPassword(false);
    }
  };

  const openChangeKeyModal = (def: SecurityKeyDefinition) => {
    setActiveKeyModal(def);
    setModalStep('form');
    setOldKeyInput('');
    setNewKeyInput('');
    setConfirmKeyInput('');
    setShowOldInput(false);
    setShowNewInput(false);
    setShowConfirmInput(false);
    setKeyModalError('');
    setIsUpdatingKey(false);
  };

  const closeChangeKeyModal = () => {
    if (isUpdatingKey) return;
    setActiveKeyModal(null);
    setModalStep('form');
    setOldKeyInput('');
    setNewKeyInput('');
    setConfirmKeyInput('');
    setKeyModalError('');
  };

  const handleValidateKeyForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeKeyModal || isUpdatingKey) return;
    setKeyModalError('');

    const oldCheck = await verifySecurityKey(activeKeyModal.id, oldKeyInput);
    if (!oldCheck.ok) {
      setKeyModalError(oldCheck.error || 'Old Key is incorrect.');
      return;
    }
    const trimmedNew = newKeyInput.trim();
    const trimmedConfirm = confirmKeyInput.trim();
    if (!trimmedNew || trimmedNew.length < 4) {
      setKeyModalError('New Key must be at least 4 characters long.');
      return;
    }
    if (trimmedNew !== trimmedConfirm) {
      setKeyModalError('New Key and Confirm New Key do not match.');
      return;
    }
    if (activeKeyModal.id === 'exportLedgerKey' || activeKeyModal.id === 'settingsAdminKey') {
      if (await isManagerKeyValue(trimmedNew)) {
        setKeyModalError('Admin Key must be different from the Local Manager Key.');
        return;
      }
    }
    setModalStep('confirm');
  };

  const handleConfirmKeyChange = async () => {
    if (!activeKeyModal || isUpdatingKey) return;
    setIsUpdatingKey(true);
    setKeyModalError('');
    try {
      await updateSecurityKey({
        keyId: activeKeyModal.id,
        keyLabel: activeKeyModal.title,
        oldKey: oldKeyInput,
        newKey: newKeyInput,
        confirmKey: confirmKeyInput
      });
      setKeyChangeSuccessMsg('Key Changed Successfully');
      setRevealedKeys(prev => {
        const next = { ...prev };
        delete next[activeKeyModal.id];
        return next;
      });
      setActiveKeyModal(null);
      setModalStep('form');
      setOldKeyInput('');
      setNewKeyInput('');
      setConfirmKeyInput('');
    } catch (err: any) {
      setKeyModalError(err?.message || 'Could not change key.');
      setModalStep('form');
    } finally {
      setIsUpdatingKey(false);
    }
  };

  const handleToggleRevealKey = async (keyId: SecurityKeyId) => {
    if (!currentUser || currentUser.role !== 'admin') return;
    if (revealedKeys[keyId] !== undefined) {
      setRevealedKeys(prev => {
        const next = { ...prev };
        delete next[keyId];
        return next;
      });
      return;
    }
    setRevealingKeyId(keyId);
    try {
      const value = await revealSecurityKeyForAdmin(keyId);
      setRevealedKeys(prev => ({ ...prev, [keyId]: value }));
    } catch (err: any) {
      showToast(err?.message || 'Unable to reveal key.', 'error');
    } finally {
      setRevealingKeyId(null);
    }
  };

  const formatDateOnly = (iso?: string) => {
    if (!iso) return 'Not changed yet';
    return formatDate(iso) || '—';
  };

  const formatTimeOnly = (iso?: string) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true
    });
  };

  const formatDateTime = (iso?: string) => {
    if (!iso) return 'Not changed yet';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return `${formatDateOnly(iso)}, ${formatTimeOnly(iso)}`;
  };

  const getLastChangedForKey = (keyId: SecurityKeyId) => {
    const match = (keysHistory || []).find(h => h.keyId === keyId);
    return match ? formatDateTime(match.changedAt) : 'Not changed yet';
  };

  if (!currentUser || currentUser.role !== 'admin') {
    return (
      <div className="max-w-xl mx-auto mt-10 rounded-2xl border-2 border-rose-200 bg-white p-8 text-center shadow-sm space-y-3">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 border border-rose-200">
          <Lock className="h-7 w-7" />
        </div>
        <h2 className="text-xl font-black text-rose-700">Access Denied - Admin Only</h2>
        <p className="text-xs text-slate-600">
          Only the Factory Admin can open System Settings.
        </p>
        <button
          type="button"
          onClick={() => setActiveModule('dashboard')}
          className="mt-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
        >
          Back to Dashboard
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4 sm:space-y-6 max-w-5xl mx-auto">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-3 sm:gap-4">
        <p className="text-xs text-slate-500 min-w-0">
          Configure Gloves Factory legal details, invoice prefixes, and currency preferences.
        </p>
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setActiveModule('users')}
            className="w-full sm:w-auto px-5 py-2.5 rounded-xl text-sm font-black bg-blue-600 hover:bg-blue-700 text-white shadow-md shadow-blue-500/20 transition active:scale-95 flex items-center justify-center gap-2 cursor-pointer"
          >
            <Users className="w-4 h-4" />
            <span>Admin Users &amp; Approval</span>
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="w-full sm:w-auto px-5 py-2.5 rounded-xl text-sm font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-sm transition active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Save className="w-4 h-4" />
            <span>Save Changes</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setJsonUnlockKeyInput('');
              setJsonUnlockError('');
              setIsJsonUnlockModalOpen(true);
            }}
            aria-label="J"
            className="self-end sm:self-center w-6 h-6 rounded border border-slate-200 text-[10px] font-semibold text-slate-400 hover:text-slate-600 hover:border-slate-300 bg-white flex items-center justify-center cursor-pointer"
          >
            J
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-6">
        {/* Left Form */}
        <div className="lg:col-span-2 space-y-4 sm:space-y-6">
          <form onSubmit={handleSave} className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-6 space-y-4">
            <h3 className="font-bold text-slate-900 text-sm uppercase tracking-wider text-blue-700 flex items-center gap-2">
              <Building2 className="w-4 h-4" /> Factory Details & Location
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Factory Name *</label>
                <input
                  type="text"
                  required
                  value={factoryName}
                  onChange={e => setFactoryName(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Industry / Specialty</label>
                <input
                  type="text"
                  placeholder="e.g. Leather Gloves & Safety Wear"
                  value={tagline}
                  onChange={e => setTagline(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Tagline / Business Line</label>
                <input
                  type="text"
                  value={tagline}
                  onChange={e => setTagline(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Factory Owner / CEO Name</label>
                <input
                  type="text"
                  value={ownerName}
                  onChange={e => setOwnerName(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Phone / WhatsApp *</label>
                <input
                  type="text"
                  required
                  value={phone}
                  onChange={e => setPhone(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Official Email</label>
                <input
                  type="email"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">City & Hub</label>
                <input
                  type="text"
                  value={city}
                  onChange={e => setCity(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Currency Symbol *</label>
                <select
                  value={currency}
                  onChange={e => setCurrency(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-bold rounded-xl border border-slate-300 bg-white"
                >
                  <option value="Rs.">Rs. (Pakistani Rupee)</option>
                  <option value="$">$ (US Dollar - Export)</option>
                  <option value="€">€ (Euro - Export)</option>
                  <option value="£">£ (British Pound)</option>
                  <option value="AED">AED (UAE Dirham)</option>
                  <option value="SAR">SAR (Saudi Riyal)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Industrial Address / Plot #</label>
              <input
                type="text"
                value={address}
                onChange={e => setAddress(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-slate-100">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Order No Prefix</label>
                <input
                  type="text"
                  value={orderPrefix}
                  onChange={e => setOrderPrefix(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono rounded-xl border border-slate-300"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Invoice No Prefix</label>
                <input
                  type="text"
                  value={invoicePrefix}
                  onChange={e => setInvoicePrefix(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono rounded-xl border border-slate-300"
                />
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="submit"
                className="px-6 py-2 rounded-xl text-sm font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-sm cursor-pointer"
              >
                Save Factory Profile
              </button>
            </div>
          </form>

          {/* App Password / App Privacy */}
          <section className="bg-white rounded-2xl border-2 border-slate-200 shadow-xs p-4 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
                  <Lock className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-black text-slate-900 text-base">
                    Change App Lock Password
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {customAppPwdConfigured
                      ? `Personal App Lock active (${currentUserLockState.lockMode === 'lock' ? 'Lock Mood' : 'Unlock Mood'}).`
                      : 'Default password is active for your account. Change it below to set your private app lock password.'}
                  </p>
                </div>
              </div>
              <span className="self-start sm:self-center inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-100 border border-slate-200 text-slate-700 text-[11px] font-black uppercase shrink-0">
                <Shield className="w-3 h-3" />
                <span>App Lock</span>
              </span>
            </div>

            <form onSubmit={handleChangeAppPasswordSubmit} className="space-y-3">
              {appPasswordError && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs font-black text-rose-700">
                  {appPasswordError}
                </div>
              )}
              {appPasswordSuccess && (
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs font-black text-emerald-700 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{appPasswordSuccess}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Old Password *</label>
                  <input
                    type="password"
                    required={currentUserLockState.hasPassword}
                    autoComplete="off"
                    value={oldAppPassword}
                    onChange={e => {
                      setOldAppPassword(e.target.value);
                      if (appPasswordError) setAppPasswordError('');
                      if (appPasswordSuccess) setAppPasswordSuccess('');
                    }}
                    placeholder={currentUserLockState.hasPassword ? 'Enter Old Password' : 'Optional (Not set yet)'}
                    className="w-full px-3 py-2 text-sm font-mono rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">New Password *</label>
                  <input
                    type="password"
                    required
                    autoComplete="new-password"
                    value={newAppPassword}
                    onChange={e => {
                      setNewAppPassword(e.target.value);
                      if (appPasswordError) setAppPasswordError('');
                      if (appPasswordSuccess) setAppPasswordSuccess('');
                    }}
                    placeholder="Enter New Password"
                    className="w-full px-3 py-2 text-sm font-mono rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Confirm New Password *</label>
                  <input
                    type="password"
                    required
                    autoComplete="new-password"
                    value={confirmAppPassword}
                    onChange={e => {
                      setConfirmAppPassword(e.target.value);
                      if (appPasswordError) setAppPasswordError('');
                      if (appPasswordSuccess) setAppPasswordSuccess('');
                    }}
                    placeholder="Confirm New Password"
                    className="w-full px-3 py-2 text-sm font-mono rounded-xl border border-slate-300"
                  />
                </div>
              </div>

              <div className="pt-1 flex justify-end">
                <button
                  type="submit"
                  disabled={isChangingAppPassword}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-black shadow-xs cursor-pointer disabled:opacity-50"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>{isChangingAppPassword ? 'Saving...' : 'Change App Lock Password'}</span>
                </button>
              </div>
            </form>
          </section>

          {/* 2 Separate Admin-Only Sections: Change Admin Access Key & Change Manager Access Key */}
          {currentUser.role === 'admin' && (
            <div className="space-y-4">
              {/* Section 1: Change Admin Access Key */}
              <section className="bg-white rounded-2xl border-2 border-blue-200 shadow-xs p-4 sm:p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-4">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
                      <ShieldCheck className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="font-black text-slate-900 text-base">
                        Change Admin Access Key
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {ADMIN_ACCESS_KEY_DEF.subtitle}
                      </p>
                    </div>
                  </div>
                  <span className="self-start sm:self-center inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-black uppercase shrink-0">
                    <Lock className="w-3 h-3" />
                    <span>Admin Only</span>
                  </span>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1 text-xs">
                    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 inline-flex items-center gap-2">
                      <span className="text-slate-500 font-semibold">Current Admin Key:</span>
                      <span
                        className={`font-mono font-black ${
                          revealedKeys.adminAccessKey !== undefined
                            ? 'text-blue-900 select-all'
                            : 'tracking-widest text-slate-900'
                        }`}
                      >
                        {revealedKeys.adminAccessKey !== undefined ? revealedKeys.adminAccessKey : '******'}
                      </span>
                      <button
                        type="button"
                        disabled={revealingKeyId === 'adminAccessKey'}
                        onClick={() => void handleToggleRevealKey('adminAccessKey')}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold cursor-pointer transition disabled:opacity-50"
                        title={revealedKeys.adminAccessKey !== undefined ? 'Hide Key' : 'Show Key'}
                      >
                        {revealedKeys.adminAccessKey !== undefined ? (
                          <>
                            <EyeOff className="w-3.5 h-3.5" />
                            <span>Hide</span>
                          </>
                        ) : (
                          <>
                            <Eye className="w-3.5 h-3.5" />
                            <span>Show</span>
                          </>
                        )}
                      </button>
                    </div>
                    <div className="text-[11px] text-slate-500 font-semibold">
                      Last Changed: <strong className="text-slate-800">{getLastChangedForKey('adminAccessKey')}</strong>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => openChangeKeyModal(ADMIN_ACCESS_KEY_DEF)}
                    className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black shadow-xs cursor-pointer transition active:scale-95 shrink-0"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>Change Admin Access Key</span>
                  </button>
                </div>
              </section>

              {/* Section 2: Change Manager Access Key */}
              <section className="bg-white rounded-2xl border-2 border-indigo-200 shadow-xs p-4 sm:p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-4">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0">
                      <Users className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="font-black text-slate-900 text-base">
                        Change Manager Access Key
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {MANAGER_ACCESS_KEY_DEF.subtitle}
                      </p>
                    </div>
                  </div>
                  <span className="self-start sm:self-center inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-black uppercase shrink-0">
                    <Lock className="w-3 h-3" />
                    <span>Admin Only</span>
                  </span>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1 text-xs">
                    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 inline-flex items-center gap-2">
                      <span className="text-slate-500 font-semibold">Current Manager Key:</span>
                      <span
                        className={`font-mono font-black ${
                          revealedKeys.managerAccessKey !== undefined
                            ? 'text-indigo-900 select-all'
                            : 'tracking-widest text-slate-900'
                        }`}
                      >
                        {revealedKeys.managerAccessKey !== undefined ? revealedKeys.managerAccessKey : '******'}
                      </span>
                      <button
                        type="button"
                        disabled={revealingKeyId === 'managerAccessKey'}
                        onClick={() => void handleToggleRevealKey('managerAccessKey')}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold cursor-pointer transition disabled:opacity-50"
                        title={revealedKeys.managerAccessKey !== undefined ? 'Hide Key' : 'Show Key'}
                      >
                        {revealedKeys.managerAccessKey !== undefined ? (
                          <>
                            <EyeOff className="w-3.5 h-3.5" />
                            <span>Hide</span>
                          </>
                        ) : (
                          <>
                            <Eye className="w-3.5 h-3.5" />
                            <span>Show</span>
                          </>
                        )}
                      </button>
                    </div>
                    <div className="text-[11px] text-slate-500 font-semibold">
                      Last Changed: <strong className="text-slate-800">{getLastChangedForKey('managerAccessKey')}</strong>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => openChangeKeyModal(MANAGER_ACCESS_KEY_DEF)}
                    className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black shadow-xs cursor-pointer transition active:scale-95 shrink-0"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>Change Manager Access Key</span>
                  </button>
                </div>
              </section>
            </div>
          )}

          {/* Security & Keys - Admin Only Section */}
          {currentUser.role === 'admin' && (
            <section className="bg-white rounded-2xl border-2 border-slate-900/15 shadow-xs p-4 sm:p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-4">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
                    <Shield className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-black text-slate-900 text-base">
                      Security &amp; Keys - Admin Only
                    </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Manage Export Ledger Key, Delete Key, System Settings Key, and all Privacy Keys. All keys are hidden by default — only Admin can click Show to review a key.
                      </p>
                    </div>
                  </div>
                  <span className="self-start sm:self-center inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-black uppercase shrink-0">
                    <Lock className="w-3 h-3" />
                    <span>Admin Only</span>
                  </span>
                </div>

                {keyChangeSuccessMsg && (
                  <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 flex items-center justify-between gap-2 text-xs font-black text-emerald-900">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>{keyChangeSuccessMsg}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setKeyChangeSuccessMsg('')}
                      className="p-1 rounded-lg hover:bg-emerald-100 text-emerald-700 cursor-pointer"
                      aria-label="Dismiss"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {/* Admin Delete Code Section (Strictly Masked - Zero Plaintext / Zero Show Icon) */}
                <div className="rounded-xl border-2 border-rose-200 bg-rose-50/50 p-4 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Lock className="w-4 h-4 text-rose-700 shrink-0" />
                        <span className="font-black text-sm text-slate-900">Admin Delete Code</span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                            adminDeleteCodeConfigured
                              ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                              : 'bg-amber-100 text-amber-800 border border-amber-200'
                          }`}
                        >
                          {adminDeleteCodeConfigured ? 'Configured' : 'Not Set Yet'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600">
                        Required on Step 2 of every deletion across Ledger, Categories, Bills, Orders, and Purchases. Stored securely as an irreversible cryptographic hash.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs flex items-center gap-2">
                        <span className="text-slate-500 font-semibold">Status:</span>
                        <span className="font-mono font-black tracking-widest text-slate-900">
                          {adminDeleteCodeConfigured ? '••••••' : 'Not Set'}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setOldDeleteCode('');
                          setNewDeleteCode('');
                          setConfirmDeleteCode('');
                          setDeleteCodeError('');
                          setShowForgotDeleteCodeHelp(false);
                          setIsDeleteCodeModalOpen(true);
                        }}
                        className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black shadow-xs cursor-pointer transition active:scale-95"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        <span>{adminDeleteCodeConfigured ? 'Change Admin Code' : 'Set Admin Code'}</span>
                      </button>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-rose-200/60 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setShowForgotDeleteCodeHelp(prev => !prev)}
                        className="font-bold text-rose-700 hover:underline cursor-pointer"
                      >
                        Forgot Admin Code?
                      </button>
                      {showForgotDeleteCodeHelp && (
                        <span className="text-slate-700 font-semibold">
                          Contact App Admin / Owner to reset.
                        </span>
                      )}
                    </div>
                    <span className="text-slate-500 font-semibold">
                      Last Changed: <strong className="text-slate-800">{getLastChangedForKey('deleteKey')}</strong>
                    </span>
                  </div>
                </div>

                {/* Keys List */}
                <div className="space-y-3">
                  {SECURITY_KEY_DEFINITIONS.map(def => {
                    const revealedValue = revealedKeys[def.id];
                    const isRevealed = revealedValue !== undefined;
                    const isLoadingReveal = revealingKeyId === def.id;
                    return (
                      <div
                        key={def.id}
                        className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <KeyRound className="w-4 h-4 text-blue-700 shrink-0" />
                              <span className="font-black text-sm text-slate-900">{def.title}</span>
                            </div>
                            <p className="text-xs text-slate-600">{def.subtitle}</p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs flex items-center gap-2">
                              <span className="text-slate-500 font-semibold">Current Key:</span>
                              <span
                                className={`font-mono font-black ${
                                  isRevealed ? 'text-blue-900 select-all' : 'tracking-widest text-slate-900'
                                }`}
                              >
                                {isRevealed ? revealedValue : '******'}
                              </span>
                              {currentUser.role === 'admin' && (
                                <button
                                  type="button"
                                  disabled={isLoadingReveal}
                                  onClick={() => void handleToggleRevealKey(def.id)}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold cursor-pointer transition disabled:opacity-50"
                                  title={isRevealed ? 'Hide Key' : 'Show Key'}
                                  aria-label={isRevealed ? `Hide ${def.title}` : `Show ${def.title}`}
                                >
                                  {isRevealed ? (
                                    <>
                                      <EyeOff className="w-3.5 h-3.5" />
                                      <span>Hide</span>
                                    </>
                                  ) : (
                                    <>
                                      <Eye className="w-3.5 h-3.5" />
                                      <span>Show</span>
                                    </>
                                  )}
                                </button>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => openChangeKeyModal(def)}
                              className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black shadow-xs cursor-pointer transition active:scale-95"
                            >
                              <KeyRound className="w-3.5 h-3.5" />
                              <span>Change Key</span>
                            </button>
                          </div>
                        </div>

                    <div className="pt-2 border-t border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px]">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-bold text-slate-500 uppercase tracking-wide mr-1">
                          Used In:
                        </span>
                        {def.usedIn.map(place => (
                          <span
                            key={place}
                            className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-700 font-semibold"
                          >
                            {place}
                          </span>
                        ))}
                      </div>
                      <span className="text-slate-500 font-semibold shrink-0">
                        Last Changed: <strong className="text-slate-800">{getLastChangedForKey(def.id)}</strong>
                      </span>
                    </div>
                    </div>
                    );
                  })}
                </div>

              {/* Keys History (Date and Time ONLY - never shows old or new keys) */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <History className="w-4 h-4 text-blue-700" />
                    <h4 className="font-black text-sm text-slate-900">Keys History</h4>
                  </div>
                  <span className="text-[11px] font-semibold text-slate-500">
                    Date &amp; Time Only (Old Keys Hidden)
                  </span>
                </div>

                {keysHistory.length === 0 ? (
                  <div className="rounded-xl border border-slate-200 bg-white p-4 text-center text-xs text-slate-500">
                    No key changes recorded yet. Date and time will appear here whenever Admin updates a key.
                  </div>
                ) : (
                  <DragScrollDiv className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-100 text-[11px] font-black uppercase text-slate-600">
                        <tr>
                          <th className="px-3.5 py-2.5">Key Name</th>
                          <th className="px-3.5 py-2.5">Date</th>
                          <th className="px-3.5 py-2.5">Time</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {keysHistory.slice(0, 25).map(entry => (
                          <tr key={entry.id} className="hover:bg-slate-50">
                            <td className="px-3.5 py-2.5 font-bold text-slate-900">
                              {entry.keyLabel}
                            </td>
                            <td className="px-3.5 py-2.5 font-mono text-slate-700">
                              {formatDateOnly(entry.changedAt)}
                            </td>
                            <td className="px-3.5 py-2.5 font-mono text-slate-700">
                              {formatTimeOnly(entry.changedAt)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </DragScrollDiv>
                )}
              </div>
            </section>
          )}
        </div>

        {/* Right Column: Database & Clear Data */}
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-6 space-y-4">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-blue-600" />
              <h3 className="font-bold text-slate-900 text-base">System &amp; Database Status</h3>
            </div>

            <div className="p-3.5 rounded-xl border border-blue-200 bg-blue-50/50 space-y-3 text-xs">
              <div className="font-bold text-blue-900 flex items-center gap-1.5">
                <CloudUpload className="w-4 h-4 text-blue-600" />
                <span>Cloud Backup &amp; Auto-Backup</span>
              </div>
              <button
                type="button"
                disabled={isBackingUpNow}
                onClick={async () => {
                  setIsBackingUpNow(true);
                  try {
                    await backupFactoryDataNow();
                  } finally {
                    setIsBackingUpNow(false);
                  }
                }}
                className="w-full py-2 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs cursor-pointer disabled:opacity-50 flex items-center justify-center gap-1.5"
              >
                <CloudUpload className="w-3.5 h-3.5" />
                <span>{isBackingUpNow ? 'Backing Up...' : 'Backup Now'}</span>
              </button>
            </div>

            {isJsonBackupUnlocked && (
              <>
                <FullJsonBackupCard currency={settings.currency || 'Rs.'} />
                <LocalSignRuleMigrationCard currency={settings.currency || 'Rs.'} />
              </>
            )}
          </div>

          {/* Delete All Data / Clean Reset */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-6 space-y-3">
            <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
              <RotateCcw className="w-4 h-4 text-slate-500" />
              <span>Clear / Reset Factory Records</span>
            </h3>
            <p className="text-xs text-slate-500">
              Clear all orders, cuttings, stock ledger, bills, and start fresh with empty database.
            </p>

            {showClearConfirm ? (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl space-y-2 text-xs text-rose-900">
                <p className="font-bold">Are you sure you want to permanently delete this? This cannot be undone.</p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={isClearing}
                    onClick={() => setShowClearConfirm(false)}
                    className="px-3 py-1 rounded bg-white border border-slate-300 font-semibold cursor-pointer"
                  >
                    No
                  </button>
                  <button
                    type="button"
                    disabled={isClearing}
                    onClick={async () => {
                      setIsClearing(true);
                      try {
                        await clearAllFactoryData();
                        setShowClearConfirm(false);
                      } finally {
                        setIsClearing(false);
                      }
                    }}
                    className="px-3 py-1 rounded bg-rose-600 text-white font-bold hover:bg-rose-700 cursor-pointer disabled:opacity-50"
                  >
                    {isClearing ? 'Deleting...' : 'Yes'}
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setShowClearConfirm(true)}
                className="w-full py-2 rounded-xl text-xs font-bold border border-rose-200 text-rose-700 hover:bg-rose-50 transition"
              >
                Clear All Factory Data
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Admin-Only Change Key Modal */}
      {activeKeyModal && currentUser.role === 'admin' && (
        <div
          onClick={e => {
            if (e.target === e.currentTarget) closeChangeKeyModal();
          }}
          className="fixed inset-0 z-[150] flex items-center justify-center bg-slate-900/65 p-4 backdrop-blur-xs"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <KeyRound className="w-4 h-4 text-blue-300 shrink-0" />
                <h3 className="font-black text-sm truncate">Change {activeKeyModal.title}</h3>
              </div>
              <button
                type="button"
                disabled={isUpdatingKey}
                onClick={closeChangeKeyModal}
                className="p-1 rounded-lg hover:bg-white/15 text-slate-200 cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {modalStep === 'form' ? (
              <form onSubmit={handleValidateKeyForm} className="p-5 space-y-3.5 text-xs">
                {keyModalError && (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-rose-800 font-bold">
                    {keyModalError}
                  </div>
                )}

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Old Key *</label>
                  <div className="relative">
                    <input
                      type={showOldInput ? 'text' : 'password'}
                      required
                      autoFocus
                      autoComplete="off"
                      value={oldKeyInput}
                      onChange={e => {
                        setOldKeyInput(e.target.value);
                        if (keyModalError) setKeyModalError('');
                      }}
                      placeholder="Enter current key"
                      className="w-full pl-3 pr-9 py-2.5 rounded-xl border border-slate-300 text-sm font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => setShowOldInput(prev => !prev)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      {showOldInput ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">New Key *</label>
                  <div className="relative">
                    <input
                      type={showNewInput ? 'text' : 'password'}
                      required
                      autoComplete="off"
                      value={newKeyInput}
                      onChange={e => {
                        setNewKeyInput(e.target.value);
                        if (keyModalError) setKeyModalError('');
                      }}
                      placeholder="Minimum 4 characters"
                      className="w-full pl-3 pr-9 py-2.5 rounded-xl border border-slate-300 text-sm font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewInput(prev => !prev)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      {showNewInput ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Confirm New Key *</label>
                  <div className="relative">
                    <input
                      type={showConfirmInput ? 'text' : 'password'}
                      required
                      autoComplete="off"
                      value={confirmKeyInput}
                      onChange={e => {
                        setConfirmKeyInput(e.target.value);
                        if (keyModalError) setKeyModalError('');
                      }}
                      placeholder="Re-enter new key"
                      className="w-full pl-3 pr-9 py-2.5 rounded-xl border border-slate-300 text-sm font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmInput(prev => !prev)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      {showConfirmInput ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className="pt-2 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={closeChangeKeyModal}
                    className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 font-bold text-slate-700 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 font-black text-white cursor-pointer"
                  >
                    Continue
                  </button>
                </div>
              </form>
            ) : (
              <div className="p-5 space-y-4 text-xs">
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 space-y-1.5 text-amber-950">
                  <div className="flex items-center gap-2 font-black text-sm">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>Are you sure you want to change this key?</span>
                  </div>
                  <p className="text-slate-700 leading-relaxed">
                    You are updating <strong>{activeKeyModal.title}</strong>. Immediately after confirmation, the old key will stop working across all protected modules.
                  </p>
                </div>

                {keyModalError && (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-rose-800 font-bold">
                    {keyModalError}
                  </div>
                )}

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={isUpdatingKey}
                    onClick={() => setModalStep('form')}
                    className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 font-bold text-slate-700 cursor-pointer disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={isUpdatingKey}
                    onClick={() => void handleConfirmKeyChange()}
                    className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 font-black text-white cursor-pointer disabled:opacity-50"
                  >
                    {isUpdatingKey ? 'Updating...' : 'Yes, Change Key'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Admin Delete Code Change Modal (No show/eye button, masked inputs only) */}
      {isDeleteCodeModalOpen && currentUser.role === 'admin' && (
        <div
          onClick={e => {
            if (e.target === e.currentTarget && !isSavingDeleteCode) setIsDeleteCodeModalOpen(false);
          }}
          className="fixed inset-0 z-[150] flex items-center justify-center bg-slate-900/65 p-4 backdrop-blur-xs"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-rose-200 bg-white shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 bg-rose-700 text-white flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Lock className="w-4 h-4 text-rose-200 shrink-0" />
                <h3 className="font-black text-sm truncate">
                  {adminDeleteCodeConfigured ? 'Change Admin Delete Code' : 'Set Admin Delete Code'}
                </h3>
              </div>
              <button
                type="button"
                disabled={isSavingDeleteCode}
                onClick={() => setIsDeleteCodeModalOpen(false)}
                className="p-1 rounded-lg hover:bg-white/15 text-rose-100 cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={async e => {
                e.preventDefault();
                if (isSavingDeleteCode) return;
                setDeleteCodeError('');
                const n1 = newDeleteCode.trim();
                const n2 = confirmDeleteCode.trim();
                if (!/^\d{4,6}$/.test(n1)) {
                  setDeleteCodeError('New Admin Code must be 4 to 6 digits (numbers only).');
                  return;
                }
                if (n1 !== n2) {
                  setDeleteCodeError('New Admin Code and Confirm Code do not match.');
                  return;
                }
                setIsSavingDeleteCode(true);
                try {
                  await changeAdminDeleteCode(oldDeleteCode, n1);
                  setIsDeleteCodeModalOpen(false);
                  setOldDeleteCode('');
                  setNewDeleteCode('');
                  setConfirmDeleteCode('');
                } catch (err: any) {
                  setDeleteCodeError(err?.message || 'Could not update Admin Delete Code.');
                } finally {
                  setIsSavingDeleteCode(false);
                }
              }}
              className="p-5 space-y-3.5 text-xs"
            >
              {deleteCodeError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-rose-800 font-bold">
                  {deleteCodeError}
                </div>
              )}

              {adminDeleteCodeConfigured && (
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Old Admin Code *</label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    autoFocus
                    autoComplete="off"
                    value={oldDeleteCode}
                    onChange={e => {
                      setOldDeleteCode(e.target.value);
                      if (deleteCodeError) setDeleteCodeError('');
                    }}
                    placeholder="••••"
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm font-mono tracking-widest"
                  />
                </div>
              )}

              <div>
                <label className="block font-bold text-slate-700 mb-1">New Admin Code (4–6 digits) *</label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  autoFocus={!adminDeleteCodeConfigured}
                  autoComplete="new-password"
                  value={newDeleteCode}
                  onChange={e => {
                    setNewDeleteCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                    if (deleteCodeError) setDeleteCodeError('');
                  }}
                  placeholder="••••"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm font-mono tracking-widest"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Confirm New Admin Code *</label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  autoComplete="new-password"
                  value={confirmDeleteCode}
                  onChange={e => {
                    setConfirmDeleteCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                    if (deleteCodeError) setDeleteCodeError('');
                  }}
                  placeholder="••••"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm font-mono tracking-widest"
                />
              </div>

              <div className="pt-1 text-[11px] text-slate-600">
                Forgot Admin Code? <strong className="text-slate-800">Contact App Admin / Owner to reset.</strong>
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  disabled={isSavingDeleteCode}
                  onClick={() => setIsDeleteCodeModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 font-bold text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingDeleteCode}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 font-black text-white cursor-pointer disabled:opacity-50"
                >
                  {isSavingDeleteCode ? 'Saving...' : 'Save Admin Code'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {isJsonUnlockModalOpen && (
        <div
          onClick={e => {
            if (e.target === e.currentTarget && !isVerifyingJsonKey) {
              setIsJsonUnlockModalOpen(false);
              setJsonUnlockKeyInput('');
              setJsonUnlockError('');
            }
          }}
          className="fixed inset-0 z-[160] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
        >
          <form
            onSubmit={async e => {
              e.preventDefault();
              if (isVerifyingJsonKey) return;
              setJsonUnlockError('');
              setIsVerifyingJsonKey(true);
              try {
                const res = await verifySecurityKey('adminAccessKey', jsonUnlockKeyInput);
                if (!res.ok) {
                  setJsonUnlockError('Wrong key');
                  setIsJsonBackupUnlocked(false);
                  return;
                }
                setIsJsonBackupUnlocked(true);
                setJsonUnlockKeyInput('');
                setJsonUnlockError('');
                setIsJsonUnlockModalOpen(false);
              } catch {
                setJsonUnlockError('Wrong key');
                setIsJsonBackupUnlocked(false);
              } finally {
                setIsVerifyingJsonKey(false);
              }
            }}
            onClick={e => e.stopPropagation()}
            className="w-full max-w-xs rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden"
          >
            <div className="px-4 py-3 bg-slate-900 text-white flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Lock className="w-4 h-4 text-slate-300 shrink-0" />
                <h3 className="font-bold text-sm">Enter Admin Access Key</h3>
              </div>
              <button
                type="button"
                disabled={isVerifyingJsonKey}
                onClick={() => {
                  setIsJsonUnlockModalOpen(false);
                  setJsonUnlockKeyInput('');
                  setJsonUnlockError('');
                }}
                className="p-1 rounded-lg hover:bg-white/15 text-slate-200 cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs">
              {jsonUnlockError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-700 font-bold">
                  {jsonUnlockError}
                </div>
              )}
              <div>
                <label className="block font-bold text-slate-700 mb-1">Admin Access Key</label>
                <input
                  type="password"
                  autoFocus
                  autoComplete="off"
                  value={jsonUnlockKeyInput}
                  onChange={e => {
                    setJsonUnlockKeyInput(e.target.value);
                    if (jsonUnlockError) setJsonUnlockError('');
                  }}
                  placeholder="Enter key"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={isVerifyingJsonKey}
                  onClick={() => {
                    setIsJsonUnlockModalOpen(false);
                    setJsonUnlockKeyInput('');
                    setJsonUnlockError('');
                  }}
                  className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 font-bold text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isVerifyingJsonKey}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 font-bold text-white cursor-pointer disabled:opacity-50"
                >
                  {isVerifyingJsonKey ? 'Checking...' : 'Unlock'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
