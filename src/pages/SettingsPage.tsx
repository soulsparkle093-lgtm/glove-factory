import React, { useState, useEffect } from 'react';
import {
  Building2,
  Save,
  CheckCircle2,
  RotateCcw,
  ShieldCheck,
  Sliders,
  Eye,
  EyeOff,
  Search,
  Trash2,
  AlertTriangle,
  Lock,
  KeyRound,
  Users,
  CloudUpload,
  Check,
  XCircle,
  Ban
} from 'lucide-react';
import { useFactory, DuplicateGroupPreview } from '../context/FactoryContext';
import { ErpStaffPermissions } from '../types/factory';

export const SettingsPage: React.FC = () => {
  const {
    settings,
    updateSettings,
    clearAllFactoryData,
    scanDuplicateRecords,
    cleanupDuplicateRecords,
    showToast,
    currentUser,
    setActiveModule,
    erpUsers,
    approveManagerUser,
    rejectManagerUser,
    blockManagerUser,
    updateManagerPermissions,
    backupFactoryDataNow,
    lastCloudBackupAt,
    isManagerKeyValue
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
  const [deletePin, setDeletePin] = useState(settings.deletePin || '1234');
  const [showDeletePin, setShowDeletePin] = useState(false);
  const [exportLedgerKey, setExportLedgerKey] = useState(settings.exportLedgerKey || '1234');
  const [showExportLedgerKey, setShowExportLedgerKey] = useState(false);
  const [deleteKey, setDeleteKey] = useState(
    settings.deleteKey && settings.deleteKey !== 'JUNAID34' ? settings.deleteKey : 'junnaid34'
  );
  const [showDeleteKey, setShowDeleteKey] = useState(false);

  const [settingsAdminKey, setSettingsAdminKey] = useState(settings.settingsAdminKey || '1234');
  const [isChangeKeyOpen, setIsChangeKeyOpen] = useState(false);
  const [currAdminKeyInput, setCurrAdminKeyInput] = useState('');
  const [newAdminKeyInput, setNewAdminKeyInput] = useState('');
  const [confirmAdminKeyInput, setConfirmAdminKeyInput] = useState('');
  const [changeKeyError, setChangeKeyError] = useState('');
  const [isBackingUpNow, setIsBackingUpNow] = useState(false);

  useEffect(() => {
    setDeletePin(settings.deletePin || '1234');
    setExportLedgerKey(settings.exportLedgerKey || '1234');
    setDeleteKey(settings.deleteKey && settings.deleteKey !== 'JUNAID34' ? settings.deleteKey : 'junnaid34');
    setSettingsAdminKey(settings.settingsAdminKey || '1234');
  }, [settings.deletePin, settings.exportLedgerKey, settings.deleteKey, settings.settingsAdminKey]);

  const [moduleVisibility, setModuleVisibility] = useState({
    stitching: settings.moduleVisibility?.stitching !== false,
    finishedGoods: false,
    cutting: settings.moduleVisibility?.cutting !== false
  });

  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [isClearing, setIsClearing] = useState(false);

  const [dupGroups, setDupGroups] = useState<DuplicateGroupPreview[] | null>(null);
  const [showDupConfirm, setShowDupConfirm] = useState(false);
  const [isCleaningDups, setIsCleaningDups] = useState(false);

  const handleScanDuplicates = () => {
    const found = scanDuplicateRecords();
    setDupGroups(found);
    setShowDupConfirm(false);
    if (found.length === 0) {
      showToast('No duplicate entries found — your data is completely clean.');
    }
  };

  const totalDuplicatesCount = (dupGroups || []).reduce((s, g) => s + g.duplicates.length, 0);

  const handleConfirmCleanDuplicates = async () => {
    if (!dupGroups || dupGroups.length === 0 || isCleaningDups) return;
    setIsCleaningDups(true);
    try {
      await cleanupDuplicateRecords(dupGroups);
      setDupGroups([]);
      setShowDupConfirm(false);
    } finally {
      setIsCleaningDups(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedExportKey = exportLedgerKey.trim() || '1234';
    const trimmedSettingsKey = settingsAdminKey.trim() || '1234';
    if (await isManagerKeyValue(trimmedExportKey)) {
      showToast('Export Ledger Admin Key must be different from the Manager Key.', 'error');
      return;
    }
    if (await isManagerKeyValue(trimmedSettingsKey)) {
      showToast('Admin Key must be different from the Manager Key.', 'error');
      return;
    }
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
      deletePin: deletePin.trim() || '1234',
      exportLedgerKey: trimmedExportKey,
      deleteKey: deleteKey.trim() || 'junnaid34',
      settingsAdminKey: trimmedSettingsKey,
      moduleVisibility
    });
    showToast('Factory profile & system settings saved successfully');
  };

  const handleSaveNewAdminKey = async (e: React.FormEvent) => {
    e.preventDefault();
    const expected = (settings.settingsAdminKey || '1234').trim();
    if (currAdminKeyInput.trim() !== expected) {
      setChangeKeyError('Current Admin Key is incorrect.');
      return;
    }
    if (!newAdminKeyInput.trim() || newAdminKeyInput.trim().length < 4) {
      setChangeKeyError('New Admin Key must be at least 4 characters.');
      return;
    }
    if (await isManagerKeyValue(newAdminKeyInput.trim())) {
      setChangeKeyError('Admin Key must be different from the Manager Key.');
      return;
    }
    if (newAdminKeyInput.trim() !== confirmAdminKeyInput.trim()) {
      setChangeKeyError('New Key and Confirm Key do not match.');
      return;
    }
    const nextKey = newAdminKeyInput.trim();
    setSettingsAdminKey(nextKey);
    updateSettings({ settingsAdminKey: nextKey });
    setChangeKeyError('');
    setCurrAdminKeyInput('');
    setNewAdminKeyInput('');
    setConfirmAdminKeyInput('');
    setIsChangeKeyOpen(false);
    showToast('Admin Key updated successfully.');
  };

  if (currentUser && currentUser.role !== 'admin') {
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

  const staffUsers = erpUsers.filter(u => u.id !== currentUser?.id);

  return (
    <div className="space-y-4 sm:space-y-6 max-w-5xl mx-auto">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-3 sm:gap-4">
        <div className="min-w-0">
          <h2 className="text-lg sm:text-xl font-bold text-slate-900">Factory Profile &amp; System Settings</h2>
          <p className="text-xs text-slate-500 mt-1">
            Configure Gloves Factory legal details, invoice prefixes, and currency preferences.
          </p>
        </div>
        <button
          onClick={handleSave}
          className="w-full sm:w-auto px-5 py-2.5 rounded-xl text-sm font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-sm transition active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
        >
          <Save className="w-4 h-4" />
          <span>Save Changes</span>
        </button>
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

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-3 border-t border-slate-100">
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
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Delivery Delete PIN
                </label>
                <div className="relative">
                  <input
                    type={showDeletePin ? 'text' : 'password'}
                    value={deletePin}
                    onChange={e => setDeletePin(e.target.value)}
                    placeholder="••••"
                    className="w-full pl-3 pr-9 py-2 text-sm font-mono rounded-xl border border-slate-300"
                  />
                  <button
                    type="button"
                    onClick={() => setShowDeletePin(prev => !prev)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    title={showDeletePin ? 'Hide PIN' : 'Show PIN'}
                  >
                    {showDeletePin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <p className="text-[10px] text-slate-500 mt-1">Required before deleting any delivery entry</p>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Export Ledger Key
                </label>
                <div className="relative">
                  <input
                    type={showExportLedgerKey ? 'text' : 'password'}
                    value={exportLedgerKey}
                    onChange={e => setExportLedgerKey(e.target.value)}
                    placeholder="••••"
                    className="w-full pl-3 pr-9 py-2 text-sm font-mono rounded-xl border border-slate-300"
                  />
                  <button
                    type="button"
                    onClick={() => setShowExportLedgerKey(prev => !prev)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    title={showExportLedgerKey ? 'Hide Key' : 'Show Key'}
                  >
                    {showExportLedgerKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <p className="text-[10px] text-slate-500 mt-1">Admin key required to unlock Export Ledger (kept separate from Local Manager Key)</p>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100">
              <div className="max-w-sm">
                <label className="block text-xs font-bold text-rose-700 mb-1">
                  Global Delete Private Key (All Modules)
                </label>
                <div className="relative">
                  <input
                    type={showDeleteKey ? 'text' : 'password'}
                    value={deleteKey}
                    onChange={e => setDeleteKey(e.target.value)}
                    placeholder="••••••••"
                    className="w-full pl-3 pr-9 py-2 text-sm font-mono font-bold rounded-xl border border-rose-300 bg-rose-50/40"
                  />
                  <button
                    type="button"
                    onClick={() => setShowDeleteKey(prev => !prev)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    title={showDeleteKey ? 'Hide Private Key' : 'Show Private Key'}
                  >
                    {showDeleteKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <p className="text-[10px] text-slate-500 mt-1">
                  Required key for all permanent deletions and Recycle Bin Delete Forever actions.
                </p>
              </div>
              <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5 text-blue-600" />
                    <span>System Settings &amp; Empty Recycle Bin Admin Key</span>
                  </div>
                  <p className="text-[10px] text-slate-500 mt-0.5">
                    Required whenever opening System Settings or emptying the Recycle Bin.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setChangeKeyError('');
                    setCurrAdminKeyInput('');
                    setNewAdminKeyInput('');
                    setConfirmAdminKeyInput('');
                    setIsChangeKeyOpen(prev => !prev);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-xs font-bold text-blue-700 cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Change Admin Key</span>
                </button>
              </div>
              {isChangeKeyOpen && (
                <div className="mt-3 rounded-xl border border-blue-200 bg-blue-50/50 p-4 space-y-3">
                  <div className="text-xs font-black text-blue-900">Change System Settings Admin Key</div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <input
                      type="password"
                      value={currAdminKeyInput}
                      onChange={e => setCurrAdminKeyInput(e.target.value)}
                      placeholder="Current Admin Key"
                      className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono"
                    />
                    <input
                      type="password"
                      value={newAdminKeyInput}
                      onChange={e => setNewAdminKeyInput(e.target.value)}
                      placeholder="New Admin Key"
                      className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono"
                    />
                    <input
                      type="password"
                      value={confirmAdminKeyInput}
                      onChange={e => setConfirmAdminKeyInput(e.target.value)}
                      placeholder="Confirm New Key"
                      className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono"
                    />
                  </div>
                  {changeKeyError && (
                    <p className="text-xs font-bold text-rose-700">{changeKeyError}</p>
                  )}
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setIsChangeKeyOpen(false)}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-600 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveNewAdminKey}
                      className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-xs font-black text-white cursor-pointer"
                    >
                      Update Admin Key
                    </button>
                  </div>
                </div>
              )}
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

          {/* Module Workflow Visibility Card */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-bold text-slate-900 text-sm uppercase tracking-wider text-blue-700 flex items-center gap-2">
                  <Sliders className="w-4 h-4" /> Module Workflow Visibility
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  Turn modules ON or OFF based on your factory's current workflow requirements.
                </p>
              </div>
            </div>

            <div className="divide-y divide-slate-100">
              {/* Stitching Module Toggle */}
              <div className="py-3 flex items-center justify-between gap-4">
                <div>
                  <span className="text-sm font-bold text-slate-900 block">Stitching Management</span>
                  <span className="text-xs text-slate-500">
                    Stitching orders, worker wages, and stitcher ledger.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setModuleVisibility(prev => ({ ...prev, stitching: !prev.stitching }))}
                  className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-hidden ${
                    moduleVisibility.stitching ? 'bg-blue-600' : 'bg-slate-200'
                  }`}
                >
                  <span
                    className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                      moduleVisibility.stitching ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {/* Cutting Management Toggle */}
              <div className="py-3 flex items-center justify-between gap-4">
                <div>
                  <span className="text-sm font-bold text-slate-900 block">Cutting Management</span>
                  <span className="text-xs text-slate-500">
                    Cutting batches, worker logs, and notebook ledger.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setModuleVisibility(prev => ({ ...prev, cutting: !prev.cutting }))}
                  className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-hidden ${
                    moduleVisibility.cutting ? 'bg-blue-600' : 'bg-slate-200'
                  }`}
                >
                  <span
                    className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                      moduleVisibility.cutting ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={handleSave}
                className="px-5 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-xs transition active:scale-95 cursor-pointer flex items-center gap-1.5"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save Visibility Settings</span>
              </button>
            </div>
          </div>

          {/* Staff Permissions & User Access Panel */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="font-bold text-slate-900 text-sm uppercase tracking-wider text-blue-700 flex items-center gap-2">
                  <Users className="w-4 h-4" /> Staff Permissions &amp; Access Control
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  Control module access for approved Managers &amp; Staff. System Settings and Empty Recycle Bin are always locked for Staff.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setActiveModule('users')}
                  className="text-xs font-bold text-blue-600 hover:underline cursor-pointer"
                >
                  Open Users &amp; Company Keys &rarr;
                </button>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-700">
                  {staffUsers.length} Users
                </span>
              </div>
            </div>

            {staffUsers.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-center text-xs text-slate-500">
                No Manager / Staff accounts have registered yet.
              </div>
            ) : (
              <div className="space-y-3">
                {staffUsers.map(u => {
                  const togglePerm = (key: keyof ErpStaffPermissions) => {
                    if (key === 'canOpenSystemSettings' || key === 'canEmptyRecycleBin') return;
                    const nextVal = !(u.permissions?.[key] ?? false);
                    void updateManagerPermissions(u.id, { [key]: nextVal });
                  };
                  return (
                    <div key={u.id} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="font-bold text-sm text-slate-900">
                            {u.fullName}{' '}
                            <span className="text-[11px] font-semibold uppercase text-blue-700">
                              ({u.role.replace(/_/g, ' ')})
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {u.email} • {u.phone}
                            {u.profession ? ` • ${u.profession}` : ''}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-black uppercase ${
                              u.status === 'approved'
                                ? 'bg-emerald-100 text-emerald-800'
                                : u.status === 'pending'
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-rose-100 text-rose-800'
                            }`}
                          >
                            {u.status}
                          </span>
                          {u.status === 'pending' && (
                            <>
                              <button
                                type="button"
                                onClick={() => void approveManagerUser(u.id)}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                              >
                                <Check className="w-3 h-3" /> Accept
                              </button>
                              <button
                                type="button"
                                onClick={() => void rejectManagerUser(u.id)}
                                className="inline-flex items-center gap-1 rounded-lg bg-rose-600 hover:bg-rose-700 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                              >
                                <XCircle className="w-3 h-3" /> Reject
                              </button>
                            </>
                          )}
                          {(u.status === 'approved' || u.status === 'blocked') && (
                            <button
                              type="button"
                              onClick={() => void blockManagerUser(u.id, u.status !== 'blocked')}
                              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                                u.status === 'blocked'
                                  ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                                  : 'bg-rose-100 text-rose-800 hover:bg-rose-200'
                              }`}
                            >
                              <Ban className="w-3 h-3" />
                              <span>{u.status === 'blocked' ? 'Unblock' : 'Block'}</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {u.role !== 'admin' && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-2 border-t border-slate-200 text-xs">
                          {([
                            { key: 'canViewOrders', label: 'View Orders' },
                            { key: 'canAddDelivery', label: 'Add Delivery / Return' },
                            { key: 'canViewBills', label: 'View Ledger & Bills' },
                            { key: 'canViewStaff', label: 'View Staff & Wages' }
                          ] as const).map(item => {
                            const enabled = Boolean(u.permissions?.[item.key]);
                            return (
                              <label
                                key={item.key}
                                className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 cursor-pointer"
                              >
                                <span className="font-semibold text-slate-700 text-[11px]">{item.label}</span>
                                <input
                                  type="checkbox"
                                  checked={enabled}
                                  onChange={() => togglePerm(item.key)}
                                  className="rounded border-slate-300"
                                />
                              </label>
                            );
                          })}
                          <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-1.5 opacity-75">
                            <span className="font-semibold text-slate-500 text-[11px]">System Settings</span>
                            <span className="text-[10px] font-black text-rose-600">LOCKED</span>
                          </div>
                          <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-1.5 opacity-75">
                            <span className="font-semibold text-slate-500 text-[11px]">Empty Recycle Bin</span>
                            <span className="text-[10px] font-black text-rose-600">LOCKED</span>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Database & Clear Data */}
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-6 space-y-4">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-blue-600" />
              <h3 className="font-bold text-slate-900 text-base">System & Database Status</h3>
            </div>

            <div className="p-3.5 rounded-xl border text-xs bg-emerald-50 border-emerald-200 text-emerald-900 space-y-1.5">
              <div className="font-bold flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                <span>Real-time Sync Active</span>
              </div>
              <p className="text-[11px] text-slate-600 leading-relaxed">
                Factory orders, cutting logs, stock ledger, and customer accounts synchronize automatically across all your devices in real-time.
              </p>
            </div>

            <div className="p-3.5 rounded-xl border border-blue-200 bg-blue-50/50 space-y-2.5 text-xs">
              <div className="font-bold text-blue-900 flex items-center gap-1.5">
                <CloudUpload className="w-4 h-4 text-blue-600" />
                <span>Cloud Backup &amp; Auto-Backup</span>
              </div>
              <p className="text-[11px] text-slate-600">
                Automatic cloud backup runs daily at 11:00 PM. Last backup:{' '}
                <strong>
                  {lastCloudBackupAt
                    ? new Date(lastCloudBackupAt).toLocaleString()
                    : 'Not backed up yet'}
                </strong>
              </p>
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
          </div>

          {/* Duplicate Scanner & Cleanup Tool */}
          <div className="bg-white rounded-2xl border border-amber-200 shadow-xs p-5 space-y-3.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                  <Search className="w-4 h-4 text-amber-600" />
                  <span>Duplicate Scanner &amp; Cleanup</span>
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Safely scan and remove duplicate rows across Deliveries, Cutting, Purchases, Expenses, and Bills while preserving original entries.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleScanDuplicates}
              className="w-full py-2.5 px-3 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-600 text-white shadow-xs transition cursor-pointer flex items-center justify-center gap-1.5"
            >
              <Search className="w-3.5 h-3.5" />
              <span>Scan All Modules for Duplicates</span>
            </button>

            {dupGroups !== null && (
              <div className="space-y-2.5 pt-1">
                {dupGroups.length === 0 ? (
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>Zero duplicates found. All ledgers and entries are clean.</span>
                  </div>
                ) : (
                  <>
                    <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs space-y-2">
                      <div className="flex items-center justify-between gap-2 font-black">
                        <span className="flex items-center gap-1.5">
                          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                          {totalDuplicatesCount} Duplicate {totalDuplicatesCount === 1 ? 'Entry' : 'Entries'} Found
                        </span>
                        <span className="text-[10px] font-bold bg-white px-2 py-0.5 rounded border border-amber-200">
                          {dupGroups.length} Groups
                        </span>
                      </div>

                      <div className="max-h-64 overflow-y-auto space-y-2 pr-1">
                        {dupGroups.map(grp => (
                          <div key={grp.key} className="bg-white rounded-lg border border-amber-200 p-2 text-[11px] space-y-1">
                            <div className="font-black text-slate-800 flex items-center justify-between gap-1">
                              <span>{grp.moduleLabel}</span>
                              <span className="text-rose-600 font-bold">+{grp.duplicates.length} Dup</span>
                            </div>
                            <div className="px-2 py-1 rounded bg-emerald-50 border border-emerald-200 text-emerald-900">
                              <span className="font-black text-[10px] uppercase mr-1">Keep Original:</span>
                              <span>{grp.original.details}</span>
                            </div>
                            {grp.duplicates.map(dup => (
                              <div key={dup.id} className="px-2 py-1 rounded bg-rose-50 border border-rose-200 text-rose-900">
                                <span className="font-black text-[10px] uppercase mr-1">Duplicate:</span>
                                <span>{dup.details}</span>
                              </div>
                            ))}
                          </div>
                        ))}
                      </div>
                    </div>

                    {showDupConfirm ? (
                      <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 space-y-2 text-xs text-rose-950">
                        <p className="font-black">Confirm removing these duplicate entries?</p>
                        <p className="text-[11px] text-rose-700">Original records and stock will remain intact; only duplicate copies will be removed and balances recalculated.</p>
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            disabled={isCleaningDups}
                            onClick={() => setShowDupConfirm(false)}
                            className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 font-bold text-slate-700 cursor-pointer"
                          >
                            No
                          </button>
                          <button
                            type="button"
                            disabled={isCleaningDups}
                            onClick={handleConfirmCleanDuplicates}
                            className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-black cursor-pointer disabled:opacity-60"
                          >
                            {isCleaningDups ? 'Cleaning...' : 'Yes - Remove Duplicates'}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setShowDupConfirm(true)}
                        className="w-full py-2 px-3 rounded-xl text-xs font-black bg-rose-600 hover:bg-rose-700 text-white cursor-pointer flex items-center justify-center gap-1.5"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Clean Duplicate Entries ({totalDuplicatesCount})</span>
                      </button>
                    )}
                  </>
                )}
              </div>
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
    </div>
  );
};
