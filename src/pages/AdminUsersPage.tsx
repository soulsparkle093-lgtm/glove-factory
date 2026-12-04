import React, { useMemo, useState } from 'react';
import {
  Users,
  Check,
  XCircle,
  Ban,
  ShieldCheck,
  Building2,
  KeyRound,
  Plus,
  Copy,
  Search,
  Lock,
  Clock,
  CheckCircle2
} from 'lucide-react';
import { useFactory } from '../context/FactoryContext';
import { ErpApprovalStatus, ErpStaffPermissions } from '../types/factory';

export const AdminUsersPage: React.FC = () => {
  const {
    currentUser,
    activeCompanyId,
    activeCompany,
    companies,
    erpUsers,
    approveManagerUser,
    rejectManagerUser,
    blockManagerUser,
    updateManagerPermissions,
    createErpCompany,
    setActiveModule,
    showToast
  } = useFactory();

  const [statusFilter, setStatusFilter] = useState<'all' | ErpApprovalStatus>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [busyUserId, setBusyUserId] = useState<string | null>(null);

  // Create New Company (Company B, Company C...) Form
  const [newCompanyName, setNewCompanyName] = useState('');
  const [newCompanyKey, setNewCompanyKey] = useState('');
  const [newAdminName, setNewAdminName] = useState('');
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminPhone, setNewAdminPhone] = useState('');
  const [newAdminPassword, setNewAdminPassword] = useState('');
  const [isCreatingCompany, setIsCreatingCompany] = useState(false);

  if (currentUser && currentUser.role !== 'admin') {
    return (
      <div className="max-w-xl mx-auto mt-10 rounded-2xl border-2 border-rose-200 bg-white p-6 sm:p-8 text-center shadow-sm space-y-3">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 border border-rose-200">
          <Lock className="h-7 w-7" />
        </div>
        <h2 className="text-xl font-black text-rose-700">Access Denied - Admin Only</h2>
        <p className="text-xs text-slate-600">
          Only the Company Admin can approve, reject, block users, or manage Company Keys.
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
          (u.fullName || '').toLowerCase().includes(q) ||
          (u.email || '').toLowerCase().includes(q) ||
          (u.phone || '').toLowerCase().includes(q) ||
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

  const counts = useMemo(() => {
    return {
      all: erpUsers.length,
      pending: erpUsers.filter(u => u.status === 'pending').length,
      approved: erpUsers.filter(u => u.status === 'approved').length,
      blocked: erpUsers.filter(u => u.status === 'blocked').length,
      rejected: erpUsers.filter(u => u.status === 'rejected').length
    };
  }, [erpUsers]);

  const copyKey = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast(`Copied Company Key: ${text}`, 'info');
    } catch {
      showToast(`Company Key: ${text}`, 'info');
    }
  };

  const handleCreateCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isCreatingCompany) return;
    setIsCreatingCompany(true);
    try {
      await createErpCompany({
        name: newCompanyName,
        companyKey: newCompanyKey,
        adminFullName: newAdminName,
        adminEmail: newAdminEmail,
        adminPhone: newAdminPhone,
        adminPassword: newAdminPassword
      });
      setNewCompanyName('');
      setNewCompanyKey('');
      setNewAdminName('');
      setNewAdminEmail('');
      setNewAdminPhone('');
      setNewAdminPassword('');
    } catch (err: any) {
      showToast(err?.message || 'Could not create company.', 'error');
    } finally {
      setIsCreatingCompany(false);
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

  return (
    <div className="space-y-4 sm:space-y-6 max-w-6xl mx-auto">
      {/* Top Active Company & Summary Banner */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-blue-100 text-blue-800 text-[11px] font-black uppercase">
                <Building2 className="w-3.5 h-3.5" />
                <span>{activeCompany?.name || 'Company A (Step Highaims)'}</span>
              </span>
              {activeCompany?.companyKey && (
                <button
                  type="button"
                  onClick={() => void copyKey(activeCompany.companyKey)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-mono font-bold hover:bg-emerald-100 cursor-pointer"
                  title="Click to copy Company Key"
                >
                  <KeyRound className="w-3 h-3" />
                  <span>Key: {activeCompany.companyKey}</span>
                  <Copy className="w-3 h-3" />
                </button>
              )}
            </div>
            <h2 className="text-lg sm:text-xl font-black text-slate-900 mt-2">
              Admin Users &amp; Approval Control
            </h2>
            <p className="text-xs text-slate-500">
              Only users linked to your Company ({activeCompanyId}) appear here. Approve, Reject, or Block/Unblock accounts anytime.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 shrink-0">
            <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-center">
              <div className="text-[10px] font-bold uppercase text-amber-800">Pending</div>
              <div className="text-base font-black text-amber-900">{counts.pending}</div>
            </div>
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-center">
              <div className="text-[10px] font-bold uppercase text-emerald-800">Approved</div>
              <div className="text-base font-black text-emerald-900">{counts.approved}</div>
            </div>
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-center">
              <div className="text-[10px] font-bold uppercase text-rose-800">Blocked</div>
              <div className="text-base font-black text-rose-900">{counts.blocked}</div>
            </div>
            <div className="rounded-xl bg-slate-100 border border-slate-200 px-3 py-2 text-center">
              <div className="text-[10px] font-bold uppercase text-slate-600">Total Users</div>
              <div className="text-base font-black text-slate-900">{counts.all}</div>
            </div>
          </div>
        </div>
      </div>

      {/* Company Users List */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {([
              { id: 'all', label: `All (${counts.all})` },
              { id: 'pending', label: `Pending (${counts.pending})` },
              { id: 'approved', label: `Approved (${counts.approved})` },
              { id: 'blocked', label: `Blocked (${counts.blocked})` },
              { id: 'rejected', label: `Rejected (${counts.rejected})` }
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

              const togglePerm = (key: keyof ErpStaffPermissions) => {
                if (key === 'canOpenSystemSettings' || key === 'canEmptyRecycleBin') return;
                const nextVal = !(u.permissions?.[key] ?? false);
                void updateManagerPermissions(u.id, { [key]: nextVal });
              };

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
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-black text-sm sm:text-base text-slate-900 erp-wrap-text">
                          {u.fullName}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-blue-100 text-blue-800 text-[10px] font-black uppercase">
                          {u.role === 'admin' ? 'Owner / Admin' : u.role === 'manager' ? 'Manager' : 'Staff'}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                            u.status === 'approved'
                              ? 'bg-emerald-100 text-emerald-800'
                              : u.status === 'pending'
                                ? 'bg-amber-200 text-amber-950'
                                : 'bg-rose-100 text-rose-800'
                          }`}
                        >
                          {u.status === 'pending' && <Clock className="w-3 h-3" />}
                          {u.status === 'approved' && <CheckCircle2 className="w-3 h-3" />}
                          {u.status === 'blocked' && <Ban className="w-3 h-3" />}
                          <span>{u.status}</span>
                        </span>
                        {isSelf && (
                          <span className="px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 text-[10px] font-bold">
                            You (Active)
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-600 erp-wrap-text">
                        {u.email} {u.phone ? `• ${u.phone}` : ''}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {u.role === 'admin'
                          ? 'Permissions: Full Access (Approve, Block, Edit, Delete, Settings)'
                          : u.role === 'manager'
                            ? 'Permissions: View, Data Entry & Delete (Cannot Approve/Block users or open Settings)'
                            : 'Permissions: View & Data Entry Only (Delete is Blocked)'}
                      </div>
                    </div>

                    {/* Explicit 3 Action Buttons per User: APPROVE / REJECT / BLOCK - UNBLOCK */}
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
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
                    </div>
                  </div>

                  {/* Granular Module Access for Manager / Staff */}
                  {u.role !== 'admin' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 pt-2 border-t border-slate-200/80 text-xs">
                      {([
                        { key: 'canViewOrders', label: 'View Orders' },
                        { key: 'canAddDelivery', label: 'Add Delivery / Return' },
                        { key: 'canViewBills', label: 'View Ledger & Bills' },
                        { key: 'canViewStaff', label: 'View Staff & Wages' }
                      ] as const).map(item => (
                        <label
                          key={item.key}
                          className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 cursor-pointer"
                        >
                          <span className="font-semibold text-slate-700 text-[11px]">{item.label}</span>
                          <input
                            type="checkbox"
                            checked={Boolean(u.permissions?.[item.key])}
                            onChange={() => togglePerm(item.key)}
                            className="rounded border-slate-300 w-4 h-4"
                          />
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Multi-Company Keys Management (Company A, Company B, ...) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-6 space-y-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-blue-600" />
            <div>
              <h3 className="font-black text-slate-900 text-sm">Registered Companies &amp; Keys</h3>
              <p className="text-[11px] text-slate-500">
                Every company uses a unique key and isolated database workspace.
              </p>
            </div>
          </div>

          <div className="space-y-2.5">
            {companies.map(comp => {
              const isCurrent = comp.id === activeCompanyId;
              return (
                <div
                  key={comp.id}
                  className={`rounded-xl border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                    isCurrent ? 'border-blue-300 bg-blue-50/60' : 'border-slate-200 bg-slate-50'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-black text-sm text-slate-900 truncate">{comp.name}</span>
                      {isCurrent && (
                        <span className="px-2 py-0.5 rounded-full bg-blue-600 text-white text-[10px] font-black">
                          Current
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono">
                      ID: {comp.id}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void copyKey(comp.companyKey)}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-xs font-mono font-bold text-slate-800 cursor-pointer shrink-0"
                  >
                    <KeyRound className="w-3.5 h-3.5 text-blue-600" />
                    <span>{comp.companyKey}</span>
                    <Copy className="w-3 h-3 text-slate-400" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {/* Create New Company (Company B, C, etc.) */}
        <form
          onSubmit={handleCreateCompany}
          className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-6 space-y-4"
        >
          <div className="flex items-center gap-2">
            <Plus className="w-5 h-5 text-emerald-600" />
            <div>
              <h3 className="font-black text-slate-900 text-sm">Add New Company (Company B / Branch)</h3>
              <p className="text-[11px] text-slate-500">
                Create an isolated company workspace with its own Company Key and optional initial Admin login.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Company Name *</label>
              <input
                type="text"
                required
                value={newCompanyName}
                onChange={e => setNewCompanyName(e.target.value)}
                placeholder="e.g. Company B"
                className="w-full px-3 py-2 min-h-[42px] rounded-xl border border-slate-300 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Unique Company Key *</label>
              <input
                type="text"
                required
                value={newCompanyKey}
                onChange={e => setNewCompanyKey(e.target.value)}
                placeholder="e.g. company_b/786"
                className="w-full px-3 py-2 min-h-[42px] rounded-xl border border-slate-300 text-xs font-mono"
              />
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100 space-y-2.5">
            <p className="text-[11px] font-bold text-slate-600">
              Initial Approved Admin for this Company (Optional)
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                value={newAdminName}
                onChange={e => setNewAdminName(e.target.value)}
                placeholder="Admin Full Name"
                className="px-3 py-2 min-h-[40px] rounded-xl border border-slate-300 text-xs"
              />
              <input
                type="tel"
                value={newAdminPhone}
                onChange={e => setNewAdminPhone(e.target.value)}
                placeholder="Admin Phone"
                className="px-3 py-2 min-h-[40px] rounded-xl border border-slate-300 text-xs"
              />
              <input
                type="email"
                value={newAdminEmail}
                onChange={e => setNewAdminEmail(e.target.value)}
                placeholder="Admin Email (optional)"
                className="px-3 py-2 min-h-[40px] rounded-xl border border-slate-300 text-xs"
              />
              <input
                type="password"
                value={newAdminPassword}
                onChange={e => setNewAdminPassword(e.target.value)}
                placeholder="Admin Password (min 6 chars)"
                className="px-3 py-2 min-h-[40px] rounded-xl border border-slate-300 text-xs"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={isCreatingCompany}
            className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black cursor-pointer disabled:opacity-50"
          >
            {isCreatingCompany ? 'Creating Company...' : 'Create Isolated Company'}
          </button>
        </form>
      </div>
    </div>
  );
};
