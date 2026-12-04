import React, { useState, useEffect } from 'react';
import { Users, Search, Plus, Trash2, Edit, X, Wallet, ArrowLeft } from 'lucide-react';
import { useFactory } from '../context/FactoryContext';
import { formatCurrency, getTodayKarachiDate } from '../utils/factoryFormatters';
import { Staff } from '../types/factory';
import { ActionConfirmModal } from '../components/common/ActionConfirmModal';
import { DuplicateConfirmModal } from '../components/common/DuplicateConfirmModal';
import { DragScrollDiv } from '../hooks/useDragToScroll';
import { findRecentDuplicateEntry, useSubmitLock } from '../utils/formHelpers';

export const StaffPage: React.FC = () => {
  const { 
    staff, 
    staffLedger, 
    cuttingEntries,
    cuttingTransactions,
    cuttings,
    attendance, 
    addStaff, 
    updateStaff, 
    deleteStaff, 
    payStaffWage, 
    markAttendance, 
    settings,
    canDeleteRecords
  } = useFactory();

  const [search, setSearch] = useState('');
  const [isAddStaffOpen, setIsAddStaffOpen] = useState(false);
  const [editingStaff, setEditingStaff] = useState<Staff | null>(null);
  const [isPayWageOpen, setIsPayWageOpen] = useState(false);
  const [selectedStaffForPay, setSelectedStaffForPay] = useState<Staff | null>(null);
  const [confirmModal, setConfirmModal] = useState<{
    mode: 'confirm' | 'blocked';
    title: string;
    message: string;
    itemLabel?: string;
    onConfirm?: () => Promise<void> | void;
  } | null>(null);

  // Close on Escape key
  useEffect(() => {
    if (!isAddStaffOpen && !isPayWageOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsAddStaffOpen(false);
        setIsPayWageOpen(false);
        setSelectedStaffForPay(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isAddStaffOpen, isPayWageOpen]);

  const { isLocked: isSaveStaffLocked, runWithLock: runSaveStaffWithLock } = useSubmitLock(2000);
  const { isLocked: isPayLocked, runWithLock: runPayWithLock } = useSubmitLock(2000);
  const [duplicatePayPrompt, setDuplicatePayPrompt] = useState<{
    message: string;
    onConfirm: () => void;
  } | null>(null);

  // Form states for staff
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<'cutter' | 'stitcher' | 'finisher'>('cutter');
  const [perPairRate, setPerPairRate] = useState('');

  // Form states for paying wage
  const [payAmount, setPayAmount] = useState('');
  const [paymentMode, setPaymentMode] = useState<'cash' | 'bank'>('cash');
  const [payNote, setPayNote] = useState('');

  const liveBalanceByStaffId = React.useMemo(() => {
    const dedupedLedger = Array.from(new Map(staffLedger.map(l => [l.id, l])).values());
    const map = new Map<string, number>();
    staff.forEach(st => {
      const bal = dedupedLedger
        .filter(l => l.staffId === st.id)
        .reduce((sum, l) => sum + (l.type === 'credit' ? (Number(l.amount) || 0) : -(Number(l.amount) || 0)), 0);
      map.set(st.id, Math.max(0, bal));
    });
    return map;
  }, [staff, staffLedger]);

  const getLiveStaffBal = (st: Staff | null | undefined): number => {
    if (!st) return 0;
    return liveBalanceByStaffId.get(st.id) ?? 0;
  };

  const totalUnpaidWages = staff.reduce((s, st) => s + getLiveStaffBal(st), 0);

  const filteredStaff = staff.filter(s => {
    if (search.trim()) {
      const q = search.toLowerCase();
      return s.name.toLowerCase().includes(q) || s.role.toLowerCase().includes(q);
    }
    return true;
  });

  const handleOpenAdd = () => {
    setEditingStaff(null);
    setName('');
    setPhone('');
    setRole('cutter');
    setPerPairRate('');
    setIsAddStaffOpen(true);
  };

  const handleOpenEdit = (st: Staff) => {
    setEditingStaff(st);
    setName(st.name);
    setPhone(st.phone || '');
    setRole(st.role);
    setPerPairRate(st.perPairRate ? st.perPairRate.toString() : '');
    setIsAddStaffOpen(true);
  };

  const handleRequestDelete = (st: Staff) => {
    const stNameNorm = st.name.trim().toLowerCase();
    const isUsed =
      cuttingEntries.some(e => (e.cutterName || '').trim().toLowerCase() === stNameNorm) ||
      cuttingTransactions.some(t => t.cutterId === st.id || (t.cutterName || '').trim().toLowerCase() === stNameNorm) ||
      cuttings.some(c => c.personId === st.id || (c.personName || '').trim().toLowerCase() === stNameNorm) ||
      staffLedger.some(l => l.staffId === st.id);

    if (isUsed) {
      setConfirmModal({
        mode: 'blocked',
        title: 'Cannot Delete',
        message: 'This staff member already has recorded entries and cannot be deleted.',
        itemLabel: `${st.name} (${st.role})`
      });
      return;
    }

    setConfirmModal({
      mode: 'confirm',
      title: 'Delete Staff Member?',
      message: 'Are you sure you want to delete this staff member?',
      itemLabel: `${st.name} (${st.role})`,
      onConfirm: async () => {
        await deleteStaff(st.id);
        if (selectedStaffForPay?.id === st.id) {
          setIsPayWageOpen(false);
          setSelectedStaffForPay(null);
        }
      }
    });
  };

  const handleOpenPay = (st: Staff) => {
    setSelectedStaffForPay(st);
    const liveBal = getLiveStaffBal(st);
    setPayAmount(liveBal > 0 ? liveBal.toString() : '');
    setPaymentMode('cash');
    setPayNote(`Weekly cutting wage payment to ${st.name}`);
    setIsPayWageOpen(true);
  };

  const handleSaveStaff = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaveStaffLocked || !name.trim()) return;

    void runSaveStaffWithLock(() => {
      if (editingStaff) {
        updateStaff(editingStaff.id, {
          name: name.trim(),
          phone: phone.trim() || undefined,
          role,
          perPairRate: parseFloat(perPairRate) || 0
        });
      } else {
        addStaff({
          name: name.trim(),
          phone: phone.trim() || undefined,
          role,
          perPairRate: parseFloat(perPairRate) || 0
        });
      }

      setIsAddStaffOpen(false);
      setEditingStaff(null);
    });
  };

  const executePayWage = (amount: number) => {
    if (!selectedStaffForPay) return;
    void runPayWithLock(() => {
      payStaffWage(selectedStaffForPay.id, amount, paymentMode, payNote);
      setIsPayWageOpen(false);
    });
  };

  const handleConfirmPay = (e: React.FormEvent) => {
    e.preventDefault();
    if (isPayLocked || !selectedStaffForPay) return;
    const amount = parseFloat(payAmount) || 0;
    if (amount <= 0) return;

    const recentDup = findRecentDuplicateEntry(
      staffLedger,
      (tx) =>
        tx.staffId === selectedStaffForPay.id &&
        tx.type === 'debit' &&
        Math.abs((tx.amount || 0) - amount) < 0.01
    );
    if (recentDup) {
      setDuplicatePayPrompt({
        message: `This payment (${selectedStaffForPay.name} · ${formatCurrency(amount, settings.currency)}) was just entered. Do you want to add it again?`,
        onConfirm: () => {
          setDuplicatePayPrompt(null);
          executePayWage(amount);
        }
      });
      return;
    }

    executePayWage(amount);
  };

  const todayStr = getTodayKarachiDate();

  return (
    <div className="space-y-4 sm:space-y-6 max-w-7xl mx-auto">
      {/* Top Metrics Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-4">
        <div className="bg-white rounded-2xl p-3.5 sm:p-5 border border-blue-100 shadow-xs min-w-0">
          <span className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-blue-700 block truncate">Total Factory Staff</span>
          <div className="text-lg sm:text-2xl font-black text-slate-900 mt-1 truncate">{staff.length} Workers</div>
          <p className="text-[11px] sm:text-xs text-slate-500 mt-1 truncate">Cutters, stitchers &amp; finishers</p>
        </div>

        <div className="bg-white rounded-2xl p-3.5 sm:p-5 border border-amber-200 shadow-xs min-w-0">
          <span className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-amber-700 block truncate">Unpaid Wages</span>
          <div className="text-lg sm:text-2xl font-black text-amber-700 mt-1 truncate">{formatCurrency(totalUnpaidWages, settings.currency)}</div>
          <p className="text-[11px] sm:text-xs text-slate-500 mt-1 truncate">Earned from batches</p>
        </div>

        <div className="col-span-2 sm:col-span-1 bg-white rounded-2xl p-3.5 sm:p-5 border border-emerald-100 shadow-xs min-w-0">
          <span className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-emerald-700 block truncate">Today&apos;s Attendance</span>
          <div className="text-lg sm:text-2xl font-black text-emerald-600 mt-1 truncate">
            {attendance.filter(a => a.date === todayStr && a.status === 'present').length} Present
          </div>
          <p className="text-[11px] sm:text-xs text-slate-500 mt-1 truncate">Factory workforce status</p>
        </div>
      </div>

      {/* Main Staff Card */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-3.5 sm:p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="font-bold text-slate-900 text-base sm:text-lg">Factory Staff &amp; Cutters</h3>
            <p className="text-xs text-slate-500">Manage piece-rate cutters, track accumulated wages, and disburse cash payroll</p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 sm:gap-3">
            <div className="relative w-full sm:w-52">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Search staff..."
                value={search}
                onChange={e => setSearch(e.target.value)}
                className="w-full pl-9 pr-3 py-1.5 text-xs sm:text-sm rounded-xl border border-slate-300"
              />
            </div>

            <button
              onClick={handleOpenAdd}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs sm:text-sm font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-sm transition active:scale-95 cursor-pointer shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Register Staff</span>
            </button>
          </div>
        </div>

        {filteredStaff.length === 0 ? (
          <div className="py-16 text-center text-slate-400 text-sm">
            <Users className="w-10 h-10 text-slate-300 mx-auto mb-2" />
            <p>No factory staff members added yet.</p>
            <button onClick={handleOpenAdd} className="mt-3 text-xs font-bold text-blue-600 hover:underline cursor-pointer">
              + Register your first cutting man or worker
            </button>
          </div>
        ) : (
          <>
            {/* Mobile Card List (<= 768px) */}
            <div className="erp-mobile-only divide-y divide-slate-200 bg-white">
              {filteredStaff.map(st => {
                const todayAtt = attendance.find(a => a.staffId === st.id && a.date === todayStr);
                return (
                  <div key={`${st.id}-mob`} className="p-3.5 bg-white space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[14px] font-bold text-slate-900 erp-wrap-text">{st.name}</span>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-blue-50 text-blue-800 border border-blue-200">
                            {st.role}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {st.phone ? `${st.phone} • ` : ''}{settings.currency} {st.perPairRate} / pair
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-[15px] font-black text-amber-700">
                          {formatCurrency(getLiveStaffBal(st), settings.currency)}
                        </div>
                        <div className="text-[10px] text-slate-400">Unpaid wages</div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-100">
                      <div>
                        {todayAtt ? (
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                            todayAtt.status === 'present' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                          }`}>
                            {todayAtt.status}
                          </span>
                        ) : (
                          <div className="flex items-center gap-1">
                            <button
                              onClick={() => markAttendance({ staffId: st.id, staffName: st.name, date: todayStr, status: 'present' })}
                              className="px-2 py-1 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold cursor-pointer"
                            >
                              Present
                            </button>
                            <button
                              onClick={() => markAttendance({ staffId: st.id, staffName: st.name, date: todayStr, status: 'absent' })}
                              className="px-2 py-1 rounded bg-rose-50 text-rose-700 border border-rose-200 text-[11px] font-bold cursor-pointer"
                            >
                              Absent
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => handleOpenPay(st)}
                          disabled={getLiveStaffBal(st) <= 0}
                          className={`px-2.5 py-1 rounded-lg text-xs font-bold inline-flex items-center gap-1 ${
                            getLiveStaffBal(st) > 0
                              ? 'bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer'
                              : 'bg-slate-100 text-slate-400 cursor-not-allowed'
                          }`}
                        >
                          <Wallet className="w-3.5 h-3.5" />
                          <span>Pay</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenEdit(st)}
                          className="p-1.5 rounded-lg bg-slate-100 text-slate-700 hover:bg-blue-50 hover:text-blue-700 cursor-pointer"
                          title="Edit Staff"
                        >
                          <Edit className="w-3.5 h-3.5" />
                        </button>
                        {canDeleteRecords && (
                          <button
                            type="button"
                            onClick={() => handleRequestDelete(st)}
                            className="p-1.5 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100 cursor-pointer"
                            title="Delete Staff"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table (>= 769px) */}
            <DragScrollDiv className="erp-desktop-only overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                  <tr>
                    <th className="py-3 px-4">Staff Member</th>
                    <th className="py-3 px-4">Role / Department</th>
                    <th className="py-3 px-4 text-center">Piece Rate / Pair</th>
                    <th className="py-3 px-4 text-right">Earned Unpaid Wages</th>
                    <th className="py-3 px-4 text-center">Quick Attendance</th>
                    <th className="py-3 px-4 text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredStaff.map(st => {
                    const todayAtt = attendance.find(a => a.staffId === st.id && a.date === todayStr);

                    return (
                      <tr key={st.id} className="hover:bg-slate-50/70 transition">
                        <td className="py-3.5 px-4">
                          <div className="font-bold text-slate-900">{st.name}</div>
                          {st.phone && <div className="text-[11px] text-slate-400">{st.phone}</div>}
                        </td>

                        <td className="py-3.5 px-4">
                          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-blue-50 text-blue-800 border border-blue-200">
                            {st.role}
                          </span>
                        </td>

                        <td className="py-3.5 px-4 text-center font-bold text-slate-800">
                          {settings.currency} {st.perPairRate} / pair
                        </td>

                        <td className="py-3.5 px-4 text-right font-black text-amber-700 text-base">
                          {formatCurrency(getLiveStaffBal(st), settings.currency)}
                        </td>

                        <td className="py-3.5 px-4 text-center">
                          {todayAtt ? (
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                              todayAtt.status === 'present' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                            }`}>
                              {todayAtt.status}
                            </span>
                          ) : (
                            <div className="flex items-center justify-center gap-1">
                              <button
                                onClick={() => markAttendance({ staffId: st.id, staffName: st.name, date: todayStr, status: 'present' })}
                                className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold hover:bg-emerald-100 cursor-pointer"
                              >
                                Present
                              </button>
                              <button
                                onClick={() => markAttendance({ staffId: st.id, staffName: st.name, date: todayStr, status: 'absent' })}
                                className="px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold hover:bg-rose-100 cursor-pointer"
                              >
                                Absent
                              </button>
                            </div>
                          )}
                        </td>

                        <td className="py-3.5 px-4 text-center">
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              onClick={() => handleOpenPay(st)}
                              disabled={getLiveStaffBal(st) <= 0}
                              className={`px-3 py-1 rounded-xl text-xs font-bold transition flex items-center gap-1 ${
                                getLiveStaffBal(st) > 0
                                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs cursor-pointer'
                                  : 'bg-slate-100 text-slate-400 cursor-not-allowed'
                              }`}
                            >
                              <Wallet className="w-3.5 h-3.5" />
                              <span>Pay Wages</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleOpenEdit(st)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-blue-700 hover:bg-blue-50 transition cursor-pointer"
                              title="Edit Staff"
                            >
                              <Edit className="w-3.5 h-3.5" />
                            </button>
                            {canDeleteRecords && (
                              <button
                                type="button"
                                onClick={() => handleRequestDelete(st)}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                                title="Delete Staff"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </DragScrollDiv>
          </>
        )}
      </div>

      {/* Register Staff Modal */}
      {isAddStaffOpen && (
        <div 
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsAddStaffOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto"
        >
          <div 
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden animate-in fade-in zoom-in-95 duration-150 my-auto max-h-[92vh] flex flex-col"
          >
            <div className="px-6 py-4 bg-blue-600 text-white flex items-center justify-between shrink-0">
              <h3 className="font-bold text-lg">{editingStaff ? 'Edit Factory Staff' : 'Register Factory Staff'}</h3>
              <button 
                onClick={() => setIsAddStaffOpen(false)} 
                className="p-1 text-white hover:bg-white/20 rounded-lg cursor-pointer"
                title="Close / Back (Esc)"
                aria-label="Close / Back"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveStaff} className="p-6 space-y-4 overflow-y-auto flex-1">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Staff / Worker Name *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Asif Cutter, Imran Stitcher"
                  value={name}
                  onChange={e => setName(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Phone Number (Optional)</label>
                <input
                  type="text"
                  placeholder="0300-1234567"
                  value={phone}
                  onChange={e => setPhone(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Role / Department</label>
                  <select
                    value={role}
                    onChange={e => setRole(e.target.value as any)}
                    className="w-full px-3 py-2 text-xs font-bold rounded-xl border border-slate-300 bg-white"
                  >
                    <option value="cutter">Cutting Man</option>
                    <option value="stitcher">Stitcher</option>
                    <option value="finisher">Finisher / Packing</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Rate per Pair ({settings.currency})</label>
                  <input
                    type="number"
                    required
                    min="1"
                    placeholder="Rate / pair"
                    value={perPairRate}
                    onFocus={e => e.target.select()}
                    onChange={e => setPerPairRate(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-black text-center rounded-xl border border-slate-300"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setIsAddStaffOpen(false)}
                  className="flex items-center gap-1 px-4 py-2 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Cancel / Back
                </button>
                <button
                  type="submit"
                  disabled={isSaveStaffLocked}
                  className="px-5 py-2 rounded-xl text-sm font-bold bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white shadow-sm cursor-pointer"
                >
                  {isSaveStaffLocked ? 'Saving...' : editingStaff ? 'Update Worker' : 'Save Worker'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Pay Wage Modal */}
      {isPayWageOpen && selectedStaffForPay && (
        <div 
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setIsPayWageOpen(false);
              setSelectedStaffForPay(null);
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto"
        >
          <div 
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden animate-in fade-in zoom-in-95 duration-150 my-auto max-h-[92vh] flex flex-col"
          >
            <div className="px-6 py-4 bg-emerald-600 text-white flex items-center justify-between shrink-0">
              <div>
                <h3 className="font-bold text-lg">Pay Cutting Wages</h3>
                <p className="text-xs text-emerald-100">{selectedStaffForPay.name} ({selectedStaffForPay.role})</p>
              </div>
              <button 
                onClick={() => {
                  setIsPayWageOpen(false);
                  setSelectedStaffForPay(null);
                }} 
                className="p-1 text-white hover:bg-white/20 rounded-lg cursor-pointer"
                title="Close / Back (Esc)"
                aria-label="Close / Back"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmPay} className="p-6 space-y-4 overflow-y-auto flex-1">
              <div className="p-3 bg-emerald-50 rounded-xl border border-emerald-200 flex items-center justify-between text-xs">
                <span className="font-bold text-emerald-900">Total Unpaid Accumulated:</span>
                <span className="text-base font-black text-emerald-700">
                  {formatCurrency(getLiveStaffBal(selectedStaffForPay), settings.currency)}
                </span>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Disburse Amount ({settings.currency}) *
                </label>
                <input
                  type="number"
                  required
                  min="1"
                  max={getLiveStaffBal(selectedStaffForPay)}
                  placeholder="Amount"
                  value={payAmount}
                  onFocus={e => e.target.select()}
                  onChange={e => setPayAmount(e.target.value)}
                  className="w-full px-3 py-2 text-base font-black text-center rounded-xl border border-slate-300"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Payment Method</label>
                <select
                  value={paymentMode}
                  onChange={e => setPaymentMode(e.target.value as any)}
                  className="w-full px-3 py-2 text-xs font-bold rounded-xl border border-slate-300 bg-white"
                >
                  <option value="cash">Cash in Hand (Petty Cash)</option>
                  <option value="bank">Bank / Digital Transfer</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Payment Note</label>
                <input
                  type="text"
                  value={payNote}
                  onChange={e => setPayNote(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
                />
              </div>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setIsPayWageOpen(false);
                    setSelectedStaffForPay(null);
                  }}
                  className="flex items-center gap-1 px-4 py-2 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Cancel / Back
                </button>
                <button
                  type="submit"
                  disabled={isPayLocked}
                  className="px-5 py-2 rounded-xl text-sm font-bold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white shadow-sm cursor-pointer"
                >
                  {isPayLocked ? 'Saving...' : 'Confirm & Deduct Cashbook'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <ActionConfirmModal
        isOpen={Boolean(confirmModal)}
        mode={confirmModal?.mode || 'confirm'}
        title={confirmModal?.title || ''}
        message={confirmModal?.message || ''}
        itemLabel={confirmModal?.itemLabel}
        onClose={() => setConfirmModal(null)}
        onConfirm={confirmModal?.onConfirm}
      />
      <DuplicateConfirmModal
        isOpen={Boolean(duplicatePayPrompt)}
        title="Duplicate Payment Warning"
        message={duplicatePayPrompt?.message || ''}
        isBusy={isPayLocked}
        onCancelNo={() => setDuplicatePayPrompt(null)}
        onConfirmYes={() => duplicatePayPrompt?.onConfirm()}
      />
    </div>
  );
};
