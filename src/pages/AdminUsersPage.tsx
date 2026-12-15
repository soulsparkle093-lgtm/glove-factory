import React, { useMemo, useState, useEffect } from 'react';
import {
  Users,
  Check,
  XCircle,
  Ban,
  Search,
  Lock,
  Trash2,
  ArrowLeft,
  CheckSquare,
  Square,
  ChevronDown,
  ChevronUp,
  Save,
  RotateCcw,
  Copy,
  ShieldCheck
} from 'lucide-react';
import { useFactory } from '../context/FactoryContext';
import {
  ErpApprovalStatus,
  ErpStaffPermissions,
  ErpUserAccount
} from '../types/factory';
import { PrivateKeyDeleteModal } from '../components/common/PrivateKeyDeleteModal';
import {
  ALL_OFF_PERMISSIONS,
  PERMISSION_GROUPS,
  PermissionKey,
  resolveUserPermissions
} from '../utils/permissions';

export const AdminUsersPage: React.FC = () => {
  const {
    currentUser,
    erpUsers,
    approveManagerUser,
    rejectManagerUser,
    blockManagerUser,
    updateManagerPermissions,
    deleteErpUser,
    setActiveModule,
    showToast
  } = useFactory();

  const [statusFilter, setStatusFilter] = useState<'all' | ErpApprovalStatus>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [userToDelete, setUserToDelete] = useState<ErpUserAccount | null>(null);
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [isBulkDeleteOpen, setIsBulkDeleteOpen] = useState(false);
  const [isEmptyAllOpen, setIsEmptyAllOpen] = useState(false);

  // Collapsed expandable permissions state per user (all collapsed by default)
  const [expandedUserIds, setExpandedUserIds] = useState<Record<string, boolean>>({});
  const [draftPermissionsByUser, setDraftPermissionsByUser] = useState<Record<string, ErpStaffPermissions>>({});
  const [copySourceByUser, setCopySourceByUser] = useState<Record<string, string>>({});
  const [savingPermUserId, setSavingPermUserId] = useState<string | null>(null);

  if (currentUser && currentUser.role !== 'admin') {
    return (
      <div className="max-w-xl mx-auto mt-10 rounded-2xl border-2 border-rose-200 bg-white p-6 sm:p-8 text-center shadow-sm space-y-3">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 border border-rose-200">
          <Lock className="h-7 w-7" />
        </div>
        <h2 className="text-xl font-black text-rose-700">Access Denied - Admin Only</h2>
        <p className="text-xs text-slate-600">
          Only the Admin can approve, reject, block users, or manage Keys.
        </p>
        <button
          type="button"
          onClick={() => setActiveModule('dashboard')}
          className="mt-2 px-5 py-2.5 min-h-[44px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
        >
          Back to Dashboard
        </button>
      </div>
    );
  }

  const companyUsers = useMemo(() => {
    const orderWeight: Record<string, number> = {
      pending: 0,
      approved: 1,
      blocked: 2,
      rejected: 3,
      needs_company_key: 4
    };
    const q = searchTerm.trim().toLowerCase();
    return [...erpUsers]
      .filter(u => {
        if (statusFilter !== 'all' && u.status !== statusFilter) return false;
        if (!q) return true;
        return (
          (u.name || u.fullName || '').toLowerCase().includes(q) ||
          (u.email || '').toLowerCase().includes(q) ||
          (u.phone || '').toLowerCase().includes(q) ||
          (u.category || '').toLowerCase().includes(q) ||
          (u.profession || '').toLowerCase().includes(q) ||
          (u.address || '').toLowerCase().includes(q) ||
          (u.role || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const wa = orderWeight[a.status] ?? 9;
        const wb = orderWeight[b.status] ?? 9;
        if (wa !== wb) return wa - wb;
        return (b.createdAt || '').localeCompare(a.createdAt || '');
      });
  }, [erpUsers, statusFilter, searchTerm]);

  const deletableVisibleUsers = useMemo(
    () => companyUsers.filter(u => u.id !== currentUser?.id),
    [companyUsers, currentUser?.id]
  );

  const selectedDeletableIds = useMemo(
    () =>
      selectedUserIds.filter(id =>
        deletableVisibleUsers.some(u => u.id === id)
      ),
    [selectedUserIds, deletableVisibleUsers]
  );

  useEffect(() => {
    const validIds = new Set(erpUsers.map(u => u.id));
    setSelectedUserIds(prev => prev.filter(id => validIds.has(id) && id !== currentUser?.id));
  }, [erpUsers, currentUser?.id]);

  const allVisibleSelected =
    deletableVisibleUsers.length > 0 &&
    selectedDeletableIds.length === deletableVisibleUsers.length;

  const handleToggleSelectAll = () => {
    if (deletableVisibleUsers.length === 0) return;
    if (allVisibleSelected) {
      const visibleSet = new Set(deletableVisibleUsers.map(u => u.id));
      setSelectedUserIds(prev => prev.filter(id => !visibleSet.has(id)));
    } else {
      setSelectedUserIds(prev =>
        Array.from(new Set([...prev, ...deletableVisibleUsers.map(u => u.id)]))
      );
    }
  };

  const runUserAction = async (userId: string, fn: () => Promise<void>) => {
    if (busyUserId) return;
    setBusyUserId(userId);
    try {
      await fn();
    } catch (err: any) {
      showToast(err?.message || 'Action failed.', 'error');
    } finally {
      setBusyUserId(null);
    }
  };

  const handleToggleExpandPermissions = (u: ErpUserAccount) => {
    const nextOpen = !expandedUserIds[u.id];
    setExpandedUserIds(prev => ({ ...prev, [u.id]: nextOpen }));
    if (nextOpen && !draftPermissionsByUser[u.id]) {
      setDraftPermissionsByUser(prev => ({
        ...prev,
        [u.id]: resolveUserPermissions(u)
      }));
    }
  };

  const getDraftPerms = (u: ErpUserAccount): ErpStaffPermissions =>
    draftPermissionsByUser[u.id] || resolveUserPermissions(u);

  const handleDraftToggle = (u: ErpUserAccount, key: PermissionKey, adminOnly?: boolean) => {
    if (adminOnly) return;
    const current = getDraftPerms(u);
    setDraftPermissionsByUser(prev => ({
      ...prev,
      [u.id]: {
        ...current,
        [key]: !current[key]
      }
    }));
  };

  const handleGroupSelectToggle = (u: ErpUserAccount, keys: PermissionKey[], value: boolean) => {
    const current = getDraftPerms(u);
    const updated: ErpStaffPermissions = { ...current };
    keys.forEach(k => {
      updated[k] = value;
    });
    setDraftPermissionsByUser(prev => ({
      ...prev,
      [u.id]: updated
    }));
  };

  const handleSavePermissions = async (u: ErpUserAccount) => {
    if (savingPermUserId) return;
    setSavingPermUserId(u.id);
    try {
      const permsToSave = getDraftPerms(u);
      await updateManagerPermissions(u.id, permsToSave);
      showToast(`Permissions saved for ${u.name || u.fullName || 'staff'}.`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Could not save permissions.', 'error');
    } finally {
      setSavingPermUserId(null);
    }
  };

  const handleResetPermissionsToDefault = (u: ErpUserAccount) => {
    setDraftPermissionsByUser(prev => ({
      ...prev,
      [u.id]: { ...ALL_OFF_PERMISSIONS }
    }));
    showToast('Draft reset to all OFF. Click Save Permissions to apply.', 'info');
  };

  const handleCopyPermissionsFromStaff = (targetUser: ErpUserAccount) => {
    const sourceId = copySourceByUser[targetUser.id];
    if (!sourceId) {
      showToast('Select a staff member to copy permissions from.', 'error');
      return;
    }
    const sourceUser = erpUsers.find(x => x.id === sourceId);
    if (!sourceUser) return;
    const copied = resolveUserPermissions(sourceUser);
    setDraftPermissionsByUser(prev => ({
      ...prev,
      [targetUser.id]: {
        ...copied,
        canOpenSystemSettings: false,
        canManageUsers: false
      }
    }));
    showToast(`Copied permissions from ${sourceUser.name || sourceUser.fullName}. Click Save Permissions to apply.`, 'info');
  };

  const nonAdminUsers = useMemo(
    () => erpUsers.filter(x => x.role !== 'admin'),
    [erpUsers]
  );

  return (
    <div className="space-y-4 sm:space-y-5 max-w-6xl mx-auto">
      {/* Heading with Back button to System Settings */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-5 flex items-center gap-3">
        <button
          type="button"
          onClick={() => setActiveModule('settings')}
          className="rounded-xl border border-slate-200 bg-white w-9 h-9 text-slate-700 transition hover:bg-slate-100 inline-flex items-center justify-center cursor-pointer shrink-0"
          title="Back to System Settings"
          aria-label="Back to System Settings"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        <div>
          <h2 className="text-lg sm:text-xl font-black text-slate-900">
            Admin Users &amp; Staff Permissions
          </h2>
          <p className="text-xs text-slate-500">
            Approve users and expand any staff card to configure granular module &amp; action permissions.
          </p>
        </div>
      </div>

      {/* Users List */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {([
              { id: 'all', label: 'All' },
              { id: 'pending', label: 'Pending' },
              { id: 'approved', label: 'Approved' },
              { id: 'blocked', label: 'Blocked' },
              { id: 'rejected', label: 'Rejected' }
            ] as const).map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                  statusFilter === tab.id
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              placeholder="Search name, email, role..."
              className="w-full pl-9 pr-3 py-2 min-h-[40px] rounded-xl border border-slate-300 text-xs"
            />
          </div>
        </div>

        {/* Select All, Delete Selected & Empty All Toolbar */}
        {companyUsers.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleToggleSelectAll}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-bold text-slate-800 cursor-pointer transition"
              >
                {allVisibleSelected ? (
                  <CheckSquare className="w-4 h-4 text-blue-600" />
                ) : (
                  <Square className="w-4 h-4 text-slate-400" />
                )}
                <span>{allVisibleSelected ? 'Unselect All' : 'Select All'}</span>
              </button>

              {selectedDeletableIds.length > 0 && (
                <span className="text-xs font-bold text-blue-700 px-2">
                  {selectedDeletableIds.length} selected
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (selectedDeletableIds.length === 0) {
                    showToast('Please select at least one user first.', 'error');
                    return;
                  }
                  setIsBulkDeleteOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-black shadow-xs cursor-pointer transition"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>
                  {selectedDeletableIds.length > 0
                    ? `Delete Selected (${selectedDeletableIds.length})`
                    : 'Delete Selected'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (deletableVisibleUsers.length === 0) {
                    showToast('No other users available to delete.', 'error');
                    return;
                  }
                  setIsEmptyAllOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-black cursor-pointer transition"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Empty All</span>
              </button>
            </div>
          </div>
        )}

        {companyUsers.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
            <Users className="w-8 h-8 text-slate-300 mx-auto mb-2" />
            No users match this filter yet.
          </div>
        ) : (
          <div className="space-y-3">
            {companyUsers.map(u => {
              const isSelf = currentUser?.id === u.id;
              const isBusy = busyUserId === u.id;
              const isBlocked = u.status === 'blocked';
              const isApproved = u.status === 'approved';
              const isPending = u.status === 'pending';
              const isExpanded = Boolean(expandedUserIds[u.id]);

              const roleLabel =
                u.role === 'admin'
                  ? 'ADMIN'
                  : u.role === 'manager'
                    ? 'MANAGER'
                    : 'STAFF';
              const displayName = (u.name || u.fullName || 'User').trim();
              const draftPerms = getDraftPerms(u);
              const enabledCount = Object.entries(draftPerms).filter(
                ([k, v]) => k !== 'canOpenSystemSettings' && k !== 'canManageUsers' && Boolean(v)
              ).length;
              const copyCandidates = nonAdminUsers.filter(other => other.id !== u.id);

              return (
                <div
                  key={u.id}
                  className={`rounded-2xl border p-4 space-y-3 transition ${
                    isPending
                      ? 'border-amber-300 bg-amber-50/40'
                      : isBlocked
                        ? 'border-rose-200 bg-rose-50/30'
                        : 'border-slate-200 bg-slate-50/60'
                  }`}
                >
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <input
                        type="checkbox"
                        checked={selectedUserIds.includes(u.id)}
                        disabled={isSelf || isBusy}
                        onChange={() =>
                          setSelectedUserIds(prev =>
                            prev.includes(u.id) ? prev.filter(id => id !== u.id) : [...prev, u.id]
                          )
                        }
                        title={isSelf ? 'Cannot delete your own active account' : `Select ${displayName}`}
                        aria-label={`Select ${displayName}`}
                        className="mt-1 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer disabled:opacity-40 shrink-0"
                      />
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-black text-sm sm:text-base text-slate-900 erp-wrap-text">
                            {displayName} - {roleLabel}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                              isApproved
                                ? 'bg-emerald-100 text-emerald-800'
                                : isPending
                                  ? 'bg-amber-200 text-amber-900'
                                  : isBlocked
                                    ? 'bg-rose-100 text-rose-800'
                                    : 'bg-slate-200 text-slate-700'
                            }`}
                          >
                            {u.status}
                          </span>
                          {u.role !== 'admin' && (
                            <span className="px-2 py-0.5 rounded-full bg-blue-50 border border-blue-200 text-blue-800 text-[10px] font-bold">
                              {enabledCount} / 19 permissions
                            </span>
                          )}
                        </div>

                        {u.role !== 'admin' && (
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                            {u.profession && (
                              <span>
                                <strong className="text-slate-700">Profession:</strong> {u.profession}
                              </span>
                            )}
                            {u.phone && (
                              <span>
                                <strong className="text-slate-700">Phone:</strong> {u.phone}
                              </span>
                            )}
                            {u.email && (
                              <span>
                                <strong className="text-slate-700">Email:</strong> {u.email}
                              </span>
                            )}
                            {u.address && (
                              <span className="erp-wrap-text">
                                <strong className="text-slate-700">Address:</strong> {u.address}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Action Buttons per User */}
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {u.role !== 'admin' && (
                        <button
                          type="button"
                          onClick={() => handleToggleExpandPermissions(u)}
                          className={`min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-black shadow-xs cursor-pointer transition ${
                            isExpanded
                              ? 'bg-blue-600 text-white border-blue-600'
                              : 'bg-white text-blue-700 border-blue-200 hover:bg-blue-50'
                          }`}
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>{isExpanded ? 'Hide Permissions' : 'Expand Permissions'}</span>
                          {isExpanded ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={isBusy || isApproved || isSelf}
                        onClick={() => void runUserAction(u.id, () => approveManagerUser(u.id))}
                        className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black shadow-xs cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>APPROVE</span>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy || u.status === 'rejected' || isSelf}
                        onClick={() => void runUserAction(u.id, () => rejectManagerUser(u.id))}
                        className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black shadow-xs cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>REJECT</span>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy || isSelf}
                        onClick={() => void runUserAction(u.id, () => blockManagerUser(u.id, !isBlocked))}
                        className={`min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black shadow-xs cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                          isBlocked
                            ? 'bg-blue-600 hover:bg-blue-700 text-white'
                            : 'bg-rose-600 hover:bg-rose-700 text-white'
                        }`}
                      >
                        <Ban className="w-3.5 h-3.5" />
                        <span>{isBlocked ? 'UNBLOCK' : 'BLOCK'}</span>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy || isSelf}
                        onClick={() => setUserToDelete(u)}
                        className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center p-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 shadow-xs cursor-pointer transition disabled:opacity-45 disabled:cursor-not-allowed"
                        title={isSelf ? 'Cannot delete your own active account' : 'Move to Recycle Bin'}
                        aria-label={`Delete ${displayName}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Collapsed Expandable Granular Permissions Panel (5 Groups) */}
                  {u.role !== 'admin' && isExpanded && (
                    <div className="pt-3 border-t border-slate-200 space-y-4">
                      {/* Controls Bar: Copy From Another Staff + Reset + Save */}
                      <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
                        <div className="flex flex-wrap items-center gap-2">
                          {copyCandidates.length > 0 && (
                            <>
                              <select
                                value={copySourceByUser[u.id] || ''}
                                onChange={e =>
                                  setCopySourceByUser(prev => ({ ...prev, [u.id]: e.target.value }))
                                }
                                className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700"
                              >
                                <option value="">Copy Permissions From Another Staff...</option>
                                {copyCandidates.map(cand => (
                                  <option key={cand.id} value={cand.id}>
                                    {cand.name || cand.fullName} ({cand.role.toUpperCase()})
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                onClick={() => handleCopyPermissionsFromStaff(u)}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-blue-300 bg-white hover:bg-blue-50 text-xs font-bold text-blue-800 cursor-pointer"
                              >
                                <Copy className="w-3.5 h-3.5" />
                                <span>Copy</span>
                              </button>
                            </>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleResetPermissionsToDefault(u)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Reset to Default</span>
                          </button>
                          <button
                            type="button"
                            disabled={savingPermUserId === u.id}
                            onClick={() => void handleSavePermissions(u)}
                            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-black shadow-xs cursor-pointer disabled:opacity-50"
                          >
                            <Save className="w-3.5 h-3.5" />
                            <span>{savingPermUserId === u.id ? 'Saving...' : 'Save Permissions'}</span>
                          </button>
                        </div>
                      </div>

                      {/* 5 Permission Groups */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {PERMISSION_GROUPS.map(group => {
                          const toggleableKeys = group.items
                            .filter(it => !it.adminOnly)
                            .map(it => it.key);

                          return (
                            <div
                              key={group.id}
                              className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5"
                            >
                              <div className="flex items-start justify-between gap-2 pb-2 border-b border-slate-100">
                                <div>
                                  <h4 className="text-xs font-black text-slate-900 uppercase tracking-wide">
                                    {group.title}
                                  </h4>
                                  <p className="text-[11px] text-slate-500">{group.subtitle}</p>
                                </div>
                                {toggleableKeys.length > 0 && (
                                  <div className="flex items-center gap-1 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => handleGroupSelectToggle(u, toggleableKeys, true)}
                                      className="px-2 py-1 rounded-md bg-blue-50 hover:bg-blue-100 text-blue-700 text-[10px] font-black cursor-pointer"
                                    >
                                      Select All
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleGroupSelectToggle(u, toggleableKeys, false)}
                                      className="px-2 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-black cursor-pointer"
                                    >
                                      Unselect All
                                    </button>
                                  </div>
                                )}
                              </div>

                              <div className="space-y-1.5">
                                {group.items.map(item => {
                                  const checked = item.adminOnly ? false : Boolean(draftPerms[item.key]);
                                  return (
                                    <label
                                      key={item.key}
                                      className={`flex items-start justify-between gap-2.5 rounded-lg border px-2.5 py-2 text-xs transition ${
                                        item.adminOnly
                                          ? 'border-slate-100 bg-slate-50/70 opacity-65 cursor-not-allowed'
                                          : checked
                                            ? 'border-blue-200 bg-blue-50/40 cursor-pointer'
                                            : 'border-slate-200 bg-white hover:bg-slate-50 cursor-pointer'
                                      }`}
                                    >
                                      <div className="min-w-0">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                          <span className="font-bold text-slate-800 text-[11px]">
                                            {item.label}
                                          </span>
                                          {item.adminOnly && (
                                            <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[9px] font-black uppercase">
                                              Admin Only
                                            </span>
                                          )}
                                        </div>
                                        <p className="text-[10px] text-slate-500 mt-0.5">
                                          {item.description}
                                        </p>
                                      </div>
                                      <input
                                        type="checkbox"
                                        disabled={item.adminOnly}
                                        checked={checked}
                                        onChange={() => handleDraftToggle(u, item.key, item.adminOnly)}
                                        className="mt-0.5 rounded border-slate-300 w-4 h-4 text-blue-600 focus:ring-blue-500 shrink-0 disabled:cursor-not-allowed"
                                      />
                                    </label>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Enter Admin Key To Delete User -> Move to Recycle Bin */}
      <PrivateKeyDeleteModal
        isOpen={Boolean(userToDelete)}
        title="Enter Admin Key To Delete"
        itemLabel={
          userToDelete
            ? `${userToDelete.name || userToDelete.fullName} - ${userToDelete.role === 'admin' ? 'ADMIN' : userToDelete.role.toUpperCase()}`
            : undefined
        }
        description="Enter your Admin Key to move this user account to the Recycle Bin."
        inputLabel="Admin Key *"
        placeholder="Enter Admin Key..."
        acceptAdminKey={true}
        confirmButtonLabel="Delete User"
        wrongKeyMessage="Wrong Key"
        onClose={() => setUserToDelete(null)}
        onConfirm={async () => {
          if (!userToDelete) return;
          await deleteErpUser(userToDelete.id);
        }}
      />

      {/* Enter Admin Key To Delete Selected Users -> Move to Recycle Bin */}
      <PrivateKeyDeleteModal
        isOpen={isBulkDeleteOpen}
        title="Enter Admin Key To Delete"
        itemLabel={`${selectedDeletableIds.length} selected user(s)`}
        description="Enter your Admin Key to move all selected users to the Recycle Bin."
        inputLabel="Admin Key *"
        placeholder="Enter Admin Key..."
        acceptAdminKey={true}
        confirmButtonLabel="Delete Selected"
        wrongKeyMessage="Wrong Key"
        onClose={() => setIsBulkDeleteOpen(false)}
        onConfirm={async () => {
          const ids = [...selectedDeletableIds];
          for (const id of ids) {
            await deleteErpUser(id);
          }
          setSelectedUserIds([]);
        }}
      />

      {/* Enter Admin Key To Empty All Users -> Move all deletable users to Recycle Bin */}
      <PrivateKeyDeleteModal
        isOpen={isEmptyAllOpen}
        title="Enter Admin Key"
        itemLabel={`All ${deletableVisibleUsers.length} user(s)`}
        description="Enter your Admin Key to delete all users in this list and move them to the Recycle Bin."
        inputLabel="Admin Key *"
        placeholder="Enter Admin Key..."
        acceptAdminKey={true}
        confirmButtonLabel="Empty All"
        wrongKeyMessage="Wrong Key"
        onClose={() => setIsEmptyAllOpen(false)}
        onConfirm={async () => {
          const ids = deletableVisibleUsers.map(u => u.id);
          for (const id of ids) {
            await deleteErpUser(id);
          }
          setSelectedUserIds([]);
        }}
      />
    </div>
  );
};
