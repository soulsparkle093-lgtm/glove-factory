import React, { useState, useEffect, useMemo } from 'react';
import {
  Users,
  Search,
  Plus,
  Trash2,
  Edit,
  X,
  Wallet,
  ArrowLeft,
  Link2,
  Unlink,
  Minus,
  ChevronRight,
  Banknote
} from 'lucide-react';
import { useFactory } from '../context/FactoryContext';
import { formatCurrency, formatDate, getTodayKarachiDate, safeStringCompare } from '../utils/factoryFormatters';
import { AdvanceEntry, Staff, StaffLedgerEntry } from '../types/factory';
import { ActionConfirmModal } from '../components/common/ActionConfirmModal';
import { DuplicateConfirmModal } from '../components/common/DuplicateConfirmModal';
import { DragScrollDiv } from '../hooks/useDragToScroll';
import { findRecentDuplicateEntry, useSubmitLock } from '../utils/formHelpers';
import { findAdvancePartiesForStaff, getStaffAdvanceSummary } from '../utils/advanceLedger';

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
    addStaffSalaryEntry,
    deleteStaffLedgerEntry,
    markAttendance,
    settings,
    canDeleteRecords,
    advanceParties = [],
    advanceEntries = [],
    addAdvanceParty,
    linkAdvancePartyTarget,
    addAdvanceEntry,
    deleteAdvanceEntry,
    showToast
  } = useFactory();

  const [search, setSearch] = useState('');
  const [activeStaffId, setActiveStaffId] = useState<string | null>(null);
  const [ledgerSearch, setLedgerSearch] = useState('');

  useEffect(() => {
    window.dispatchEvent(new CustomEvent('factory:auto-shrink-sidebar', { detail: { collapsed: Boolean(activeStaffId) } }));
    return () => {
      window.dispatchEvent(new CustomEvent('factory:auto-shrink-sidebar', { detail: { collapsed: false } }));
    };
  }, [activeStaffId]);

  const [isAddStaffOpen, setIsAddStaffOpen] = useState(false);
  const [editingStaff, setEditingStaff] = useState<Staff | null>(null);
  const [isPayWageOpen, setIsPayWageOpen] = useState(false);
  const [selectedStaffForPay, setSelectedStaffForPay] = useState<Staff | null>(null);

  const [isAddSalaryOpen, setIsAddSalaryOpen] = useState(false);
  const [salaryForm, setSalaryForm] = useState({
    date: getTodayKarachiDate(),
    amount: '',
    description: 'Monthly Salary'
  });

  const [isAddAdvanceOpen, setIsAddAdvanceOpen] = useState(false);
  const [addAdvanceForm, setAddAdvanceForm] = useState({
    date: getTodayKarachiDate(),
    amount: '',
    detail: 'Advance Given',
    note: ''
  });

  const [isDeductAdvanceOpen, setIsDeductAdvanceOpen] = useState(false);
  const [deductAdvanceForm, setDeductAdvanceForm] = useState({
    date: getTodayKarachiDate(),
    amount: '',
    detail: 'Advance Deducted from Salary',
    note: ''
  });

  const [isLinkAdvanceOpen, setIsLinkAdvanceOpen] = useState(false);
  const [linkAdvanceSearch, setLinkAdvanceSearch] = useState('');

  const [confirmModal, setConfirmModal] = useState<{
    mode: 'confirm' | 'blocked';
    title: string;
    message: string;
    itemLabel?: string;
    relatedEntryCount?: number;
    onConfirm?: () => Promise<void> | void;
  } | null>(null);

  // Close modals on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isLinkAdvanceOpen) setIsLinkAdvanceOpen(false);
        else if (isDeductAdvanceOpen) setIsDeductAdvanceOpen(false);
        else if (isAddAdvanceOpen) setIsAddAdvanceOpen(false);
        else if (isAddSalaryOpen) setIsAddSalaryOpen(false);
        else if (isPayWageOpen) {
          setIsPayWageOpen(false);
          setSelectedStaffForPay(null);
        } else if (isAddStaffOpen) setIsAddStaffOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isAddStaffOpen, isPayWageOpen, isAddSalaryOpen, isAddAdvanceOpen, isDeductAdvanceOpen, isLinkAdvanceOpen]);

  const { isLocked: isSaveStaffLocked, runWithLock: runSaveStaffWithLock } = useSubmitLock(2000);
  const { isLocked: isPayLocked, runWithLock: runPayWithLock } = useSubmitLock(2000);
  const { isLocked: isActionLocked, runWithLock: runActionWithLock } = useSubmitLock(1500);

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

  const dedupedLedger = useMemo(
    () => Array.from(new Map(staffLedger.map(l => [l.id, l])).values()),
    [staffLedger]
  );

  const getStaffFinancials = (st: Staff | null | undefined) => {
    if (!st) {
      return {
        rawSalaryUnpaid: 0,
        salaryCredited: 0,
        salaryPaidCash: 0,
        advSummary: { party: undefined, totalAdvance: 0, used: 0, balance: 0 },
        remainingSalaryPayable: 0,
        netBalance: 0
      };
    }
    const entries = dedupedLedger.filter(l => l.staffId === st.id);
    const salaryCredited = entries
      .filter(l => l.type === 'credit')
      .reduce((s, l) => s + (Number(l.amount) || 0), 0);
    const salaryPaidCash = entries
      .filter(l => l.type === 'debit')
      .reduce((s, l) => s + (Number(l.amount) || 0), 0);
    const rawSalaryUnpaid = Math.max(0, salaryCredited - salaryPaidCash);
    const advSummary = getStaffAdvanceSummary(st, advanceParties, advanceEntries);
    const remainingSalaryPayable = Math.max(0, rawSalaryUnpaid - advSummary.used);
    const netBalance = remainingSalaryPayable - advSummary.balance;
    return {
      rawSalaryUnpaid,
      salaryCredited,
      salaryPaidCash,
      advSummary,
      remainingSalaryPayable,
      netBalance
    };
  };

  const activeStaff = useMemo(
    () => (activeStaffId ? staff.find(s => s.id === activeStaffId) || null : null),
    [staff, activeStaffId]
  );

  const totalUnpaidWages = useMemo(
    () => staff.reduce((s, st) => s + getStaffFinancials(st).remainingSalaryPayable, 0),
    [staff, dedupedLedger, advanceParties, advanceEntries]
  );

  const totalJobHolderAdvance = useMemo(
    () => staff.reduce((s, st) => s + getStaffAdvanceSummary(st, advanceParties, advanceEntries).balance, 0),
    [staff, advanceParties, advanceEntries]
  );

  const filteredStaff = useMemo(() => {
    if (!search.trim()) return staff;
    const q = search.toLowerCase();
    return staff.filter(
      s => s.name.toLowerCase().includes(q) || s.role.toLowerCase().includes(q) || (s.phone || '').toLowerCase().includes(q)
    );
  }, [staff, search]);

  const activeStaffFinancials = useMemo(
    () => getStaffFinancials(activeStaff),
    [activeStaff, dedupedLedger, advanceParties, advanceEntries]
  );

  // Combined chronological ledger rows for activeStaff (Staff Salary Ledger + Linked Job Holder Advance Ledger)
  const combinedStaffRows = useMemo(() => {
    if (!activeStaff) return [];
    const salaryRows = dedupedLedger
      .filter(l => l.staffId === activeStaff.id)
      .map(entry => ({
        id: entry.id,
        source: 'staff' as const,
        date: (entry.date || '').slice(0, 10),
        createdAt: entry.createdAt || '',
        detail: entry.description || (entry.type === 'credit' ? 'Salary Added' : 'Wage Paid'),
        note: undefined as string | undefined,
        salaryCredit: entry.type === 'credit' ? Number(entry.amount) || 0 : 0,
        wageDebit: entry.type === 'debit' ? Number(entry.amount) || 0 : 0,
        advGiven: 0,
        advDeducted: 0,
        rawStaffEntry: entry as StaffLedgerEntry
      }));

    const matchedParties = findAdvancePartiesForStaff(activeStaff, advanceParties);
    const partyIdSet = new Set(matchedParties.map(p => p.id));
    const advRows = advanceEntries
      .filter(e => partyIdSet.has(e.partyId))
      .map(entry => {
        const amt = Number(entry.amount) || 0;
        const isGiven = amt > 0;
        return {
          id: entry.id,
          source: 'advance' as const,
          date: (entry.date || '').slice(0, 10),
          createdAt: entry.createdAt || '',
          detail: entry.detail || (isGiven ? 'Advance Given' : 'Advance Deducted from Salary'),
          note: entry.note,
          salaryCredit: 0,
          wageDebit: 0,
          advGiven: isGiven ? Math.abs(amt) : 0,
          advDeducted: !isGiven ? Math.abs(amt) : 0,
          rawAdvanceEntry: entry as AdvanceEntry
        };
      });

    const combined = [...salaryRows, ...advRows].sort((a, b) => {
      const cmpD = safeStringCompare(a.date, b.date);
      if (cmpD !== 0) return cmpD;
      const cmpC = safeStringCompare(a.createdAt, b.createdAt);
      if (cmpC !== 0) return cmpC;
      return safeStringCompare(a.id, b.id);
    });

    let runningSalary = 0;
    let runningAdvance = 0;
    const withBalances = combined.map(row => {
      if (row.source === 'staff') {
        runningSalary = Number((runningSalary + row.salaryCredit - row.wageDebit).toFixed(2));
      } else {
        runningAdvance = Number((runningAdvance + row.advGiven - row.advDeducted).toFixed(2));
        if (row.advDeducted > 0) {
          runningSalary = Number((runningSalary - row.advDeducted).toFixed(2));
        }
      }
      const netPayable = Number((runningSalary - runningAdvance).toFixed(2));
      return {
        ...row,
        runningSalary,
        runningAdvance,
        netPayable
      };
    });

    const q = ledgerSearch.trim().toLowerCase();
    const filtered = q
      ? withBalances.filter(
          r =>
            r.detail.toLowerCase().includes(q) ||
            (r.note || '').toLowerCase().includes(q) ||
            r.date.includes(q)
        )
      : withBalances;

    return [...filtered].reverse();
  }, [activeStaff, dedupedLedger, advanceParties, advanceEntries, ledgerSearch]);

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
    const staffEntryCount = staffLedger.filter(l => l.staffId === st.id).length;
    const isUsed =
      cuttingEntries.some(e => (e.cutterName || '').trim().toLowerCase() === stNameNorm) ||
      cuttingTransactions.some(t => t.cutterId === st.id || (t.cutterName || '').trim().toLowerCase() === stNameNorm) ||
      cuttings.some(c => c.personId === st.id || (c.personName || '').trim().toLowerCase() === stNameNorm) ||
      staffEntryCount > 0;

    if (isUsed) {
      setConfirmModal({
        mode: 'blocked',
        title: 'Cannot Delete Staff',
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
        if (activeStaffId === st.id) {
          setActiveStaffId(null);
        }
      }
    });
  };

  const handleOpenPay = (st: Staff) => {
    setSelectedStaffForPay(st);
    const fin = getStaffFinancials(st);
    setPayAmount(fin.remainingSalaryPayable > 0 ? fin.remainingSalaryPayable.toString() : '');
    setPaymentMode('cash');
    setPayNote(`Salary / wage payment to ${st.name}`);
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
      tx =>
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

  const handleSaveSalary = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeStaff || isActionLocked) return;
    const amt = Number(salaryForm.amount);
    if (!salaryForm.date || !Number.isFinite(amt) || amt <= 0) {
      showToast('Please enter a valid date and salary amount.', 'error');
      return;
    }
    await runActionWithLock(async () => {
      addStaffSalaryEntry(activeStaff.id, amt, salaryForm.date, salaryForm.description.trim() || 'Monthly Salary');
      setIsAddSalaryOpen(false);
    });
  };

  const handleSaveAddAdvance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeStaff || isActionLocked) return;
    const amt = Number(addAdvanceForm.amount);
    if (!addAdvanceForm.date || !Number.isFinite(amt) || amt <= 0) {
      showToast('Please enter a valid date and advance amount.', 'error');
      return;
    }
    await runActionWithLock(async () => {
      let targetParty = activeStaffFinancials.advSummary.party;
      if (!targetParty) {
        const created = await addAdvanceParty({
          name: activeStaff.name,
          category: 'job_holder',
          phone: activeStaff.phone || ''
        });
        await linkAdvancePartyTarget(created.id, {
          targetType: 'staff',
          targetId: activeStaff.id,
          targetName: activeStaff.name
        });
        targetParty = created;
      }
      await addAdvanceEntry({
        partyId: targetParty.id,
        type: 'advance_given',
        amount: amt,
        date: addAdvanceForm.date,
        refNo: 'STAFF-ADV-GIVEN',
        detail: addAdvanceForm.detail.trim() || 'Advance Given',
        note: addAdvanceForm.note.trim() || undefined,
        linkedBillScope: 'staff',
        linkedTargetType: 'staff',
        linkedTargetId: activeStaff.id
      });
      setIsAddAdvanceOpen(false);
      showToast('Advance added and synced to Job Holder Advance Ledger.');
    });
  };

  const handleSaveDeductAdvance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeStaff || isActionLocked) return;
    const advParty = activeStaffFinancials.advSummary.party;
    if (!advParty) {
      showToast('No Job Holder Advance account is linked to this staff member.', 'error');
      return;
    }
    const amt = Number(deductAdvanceForm.amount);
    if (!deductAdvanceForm.date || !Number.isFinite(amt) || amt <= 0) {
      showToast('Please enter a valid date and deduction amount.', 'error');
      return;
    }
    if (amt - activeStaffFinancials.advSummary.balance > 0.01) {
      showToast(`Available advance balance is only Rs. ${activeStaffFinancials.advSummary.balance.toLocaleString()}.`, 'error');
      return;
    }
    await runActionWithLock(async () => {
      await addAdvanceEntry({
        partyId: advParty.id,
        type: 'advance_recovered',
        amount: amt,
        date: deductAdvanceForm.date,
        refNo: 'STAFF-ADV-DEDUCT',
        detail: deductAdvanceForm.detail.trim() || 'Advance Deducted from Salary',
        note: deductAdvanceForm.note.trim() || undefined,
        linkedBillScope: 'staff',
        linkedTargetType: 'staff',
        linkedTargetId: activeStaff.id
      });
      setIsDeductAdvanceOpen(false);
      showToast('Advance deducted from salary and synced to Advance Ledger.');
    });
  };

  const todayStr = getTodayKarachiDate();
  const jobHolderParties = useMemo(
    () => advanceParties.filter(p => (p.category || '').toLowerCase() === 'job_holder'),
    [advanceParties]
  );

  // ============================================================================
  // DETAIL VIEW: STAFF LEDGER + SYNCED JOB HOLDER ADVANCE
  // ============================================================================
  if (activeStaff) {
    const { rawSalaryUnpaid, salaryCredited, salaryPaidCash, advSummary, remainingSalaryPayable, netBalance } = activeStaffFinancials;
    return (
      <div className="space-y-4 sm:space-y-6 w-full min-w-0 pb-20">
        {/* Header Card */}
        <div className="bg-white rounded-2xl border border-blue-200 shadow-xs overflow-hidden">
          <div className="bg-blue-600 text-white px-4 py-3.5 sm:px-6 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setActiveStaffId(null)}
                className="p-2 rounded-xl bg-white/15 hover:bg-white/25 text-white transition cursor-pointer shrink-0"
                title="Back to Staff Roster"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <div className="w-10 h-10 rounded-full bg-white text-blue-700 font-black text-sm flex items-center justify-center shrink-0">
                {activeStaff.name.slice(0, 2).toUpperCase()}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-lg sm:text-xl font-black truncate">{activeStaff.name}</h2>
                  <span className="px-2 py-0.5 rounded bg-white/20 text-[10px] font-bold uppercase">
                    {activeStaff.role}
                  </span>
                </div>
                <p className="text-xs text-blue-100 truncate">
                  {activeStaff.phone ? `${activeStaff.phone} · ` : ''}
                  {settings.currency} {activeStaff.perPairRate} / pair
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {advSummary.party ? (
                <div className="flex items-center gap-1.5 bg-white/15 rounded-xl px-2.5 py-1.5 text-xs font-bold">
                  <Link2 className="w-3.5 h-3.5" />
                  <span>Linked: {advSummary.party.name}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setLinkAdvanceSearch('');
                      setIsLinkAdvanceOpen(true);
                    }}
                    className="ml-1 underline text-blue-100 hover:text-white cursor-pointer"
                  >
                    Change
                  </button>
                  {advSummary.party.linkedTargetType === 'staff' && (
                    <button
                      type="button"
                      onClick={() => void linkAdvancePartyTarget(advSummary.party!.id, null)}
                      className="ml-1 text-rose-200 hover:text-white cursor-pointer"
                      title="Unlink Advance Party"
                    >
                      <Unlink className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setLinkAdvanceSearch('');
                    setIsLinkAdvanceOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white text-blue-700 hover:bg-blue-50 text-xs font-black cursor-pointer"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  <span>Link Job Holder Advance</span>
                </button>
              )}
            </div>
          </div>

          {/* 3 Summary Cards */}
          <div className="p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50/60 border-b border-slate-200">
            <div className="bg-white rounded-xl p-3.5 border border-blue-200">
              <span className="text-[11px] font-bold uppercase tracking-wider text-blue-700 block">
                Total Salary (Remaining)
              </span>
              <div className="text-xl font-black font-mono text-slate-900 mt-1">
                {formatCurrency(remainingSalaryPayable, settings.currency)}
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Earned: {formatCurrency(salaryCredited, settings.currency)} &bull; Paid: {formatCurrency(salaryPaidCash, settings.currency)}
              </p>
            </div>

            <div className="bg-white rounded-xl p-3.5 border border-rose-200">
              <span className="text-[11px] font-bold uppercase tracking-wider text-rose-700 block">
                Total Advance (Job Holder)
              </span>
              <div className={`text-xl font-black font-mono mt-1 ${advSummary.balance > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                {formatCurrency(advSummary.balance, settings.currency)}
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Given: {formatCurrency(advSummary.totalAdvance, settings.currency)} &bull; Deducted: {formatCurrency(advSummary.used, settings.currency)}
              </p>
            </div>

            <div className="bg-white rounded-xl p-3.5 border border-emerald-200">
              <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 block">
                Total Balance ({netBalance >= 0 ? 'Net Payable' : 'Advance Receivable'})
              </span>
              <div className={`text-xl font-black font-mono mt-1 ${netBalance >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                {formatCurrency(Math.abs(netBalance), settings.currency)}
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {rawSalaryUnpaid > 0
                  ? 'Remaining Salary minus Advance Balance'
                  : 'Synced live with Advance Ledger'}
              </p>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="p-4 sm:px-5 flex flex-wrap items-center justify-between gap-3 bg-white">
            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={ledgerSearch}
                onChange={e => setLedgerSearch(e.target.value)}
                placeholder="Search ledger entries..."
                className="w-full pl-9 pr-3 py-1.5 text-xs sm:text-sm rounded-xl border border-slate-300"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setSalaryForm({ date: getTodayKarachiDate(), amount: '', description: 'Monthly Salary' });
                  setIsAddSalaryOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Salary</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setAddAdvanceForm({ date: getTodayKarachiDate(), amount: '', detail: 'Advance Given', note: '' });
                  setIsAddAdvanceOpen(true);
                }}
                title="Add Advance"
                aria-label="Add Advance"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Advance</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setDeductAdvanceForm({
                    date: getTodayKarachiDate(),
                    amount: advSummary.balance > 0 ? String(advSummary.balance) : '',
                    detail: 'Advance Deducted from Salary',
                    note: ''
                  });
                  setIsDeductAdvanceOpen(true);
                }}
                disabled={advSummary.balance <= 0}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-violet-600 hover:bg-violet-700 text-white disabled:opacity-50 cursor-pointer"
              >
                <Minus className="w-3.5 h-3.5" />
                <span>Deduct Advance from Salary</span>
              </button>

              <button
                type="button"
                onClick={() => handleOpenPay(activeStaff)}
                disabled={remainingSalaryPayable <= 0}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50 cursor-pointer"
              >
                <Wallet className="w-3.5 h-3.5" />
                <span>Pay Wage</span>
              </button>
            </div>
          </div>
        </div>

        {/* Combined Staff + Synced Advance Ledger */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          {combinedStaffRows.length === 0 ? (
            <div className="py-12 text-center text-slate-400 text-sm">
              No salary or advance entries recorded yet for {activeStaff.name}.
            </div>
          ) : (
            <>
              {/* Mobile Compact Rows (Blue/White) */}
              <div className="erp-mobile-only divide-y divide-slate-200">
                {combinedStaffRows.map(row => (
                  <div key={`${row.source}-${row.id}-mob`} className="p-3.5 bg-white space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-slate-900 truncate">{row.detail}</div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {formatDate(row.date)} &bull; {row.source === 'advance' ? 'Job Holder Advance' : 'Staff Salary'}
                        </div>
                        {row.note && <div className="text-[11px] text-slate-500 mt-0.5">{row.note}</div>}
                      </div>
                      <div className="text-right shrink-0">
                        {row.advGiven > 0 && (
                          <div className="text-sm font-black font-mono text-rose-700">
                            Adv: +{formatCurrency(row.advGiven, settings.currency)}
                          </div>
                        )}
                        {row.advDeducted > 0 && (
                          <div className="text-sm font-black font-mono text-emerald-700">
                            Deduct: -{formatCurrency(row.advDeducted, settings.currency)}
                          </div>
                        )}
                        {row.salaryCredit > 0 && (
                          <div className="text-sm font-black font-mono text-blue-700">
                            Salary: +{formatCurrency(row.salaryCredit, settings.currency)}
                          </div>
                        )}
                        {row.wageDebit > 0 && (
                          <div className="text-sm font-black font-mono text-emerald-700">
                            Paid: -{formatCurrency(row.wageDebit, settings.currency)}
                          </div>
                        )}
                        <div className="text-[11px] font-mono font-bold text-slate-600">
                          Adv Bal: {formatCurrency(row.runningAdvance, settings.currency)}
                        </div>
                      </div>
                    </div>

                    {canDeleteRecords && (
                      <div className="flex justify-end pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmModal({
                              mode: 'confirm',
                              title: row.source === 'advance' ? 'Delete Advance Entry?' : 'Delete Staff Entry?',
                              message:
                                row.source === 'advance'
                                  ? 'Are you sure you want to delete this entry? It will be moved to the Recycle Bin and synced with Advance Ledger.'
                                  : 'Are you sure you want to delete this staff salary/payment entry?',
                              itemLabel: `${row.detail} (${formatDate(row.date)})`,
                              onConfirm: async () => {
                                if (row.source === 'advance') {
                                  await deleteAdvanceEntry(row.id);
                                } else {
                                  await deleteStaffLedgerEntry(row.id);
                                }
                              }
                            });
                          }}
                          className="p-1.5 rounded bg-rose-50 text-rose-600 border border-rose-200 cursor-pointer"
                          title="Delete Entry"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {/* Desktop Table */}
              <DragScrollDiv className="erp-desktop-only overflow-x-auto">
                <table className="w-full text-left text-xs sm:text-sm">
                  <thead className="bg-blue-50/70 border-b border-blue-100 text-blue-900 font-bold uppercase text-[11px]">
                    <tr>
                      <th className="py-3 px-4">Date</th>
                      <th className="py-3 px-4">Detail</th>
                      <th className="py-3 px-4 text-right">Salary / Wage</th>
                      <th className="py-3 px-4 text-right">Advance Given</th>
                      <th className="py-3 px-4 text-right">Advance Deducted</th>
                      <th className="py-3 px-4 text-right">Balance</th>
                      {canDeleteRecords && <th className="py-3 px-3 text-center w-16">Action</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {combinedStaffRows.map(row => (
                      <tr key={`${row.source}-${row.id}`} className="hover:bg-blue-50/30 transition">
                        <td className="py-3 px-4 font-mono text-xs text-slate-700 whitespace-nowrap">
                          {formatDate(row.date)}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-bold text-slate-900">{row.detail}</div>
                          {row.note && <div className="text-[11px] text-slate-500">{row.note}</div>}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-bold">
                          {row.salaryCredit > 0 ? (
                            <span className="text-blue-700">+{formatCurrency(row.salaryCredit, settings.currency)}</span>
                          ) : row.wageDebit > 0 ? (
                            <span className="text-emerald-700">-{formatCurrency(row.wageDebit, settings.currency)} (Paid)</span>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-black text-rose-700">
                          {row.advGiven > 0 ? formatCurrency(row.advGiven, settings.currency) : <span className="text-slate-300">—</span>}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-black text-emerald-700">
                          {row.advDeducted > 0 ? formatCurrency(row.advDeducted, settings.currency) : <span className="text-slate-300">—</span>}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-black">
                          <div className={row.runningAdvance > 0 ? 'text-rose-700' : 'text-emerald-700'}>
                            Adv: {formatCurrency(row.runningAdvance, settings.currency)}
                          </div>
                          {row.runningSalary !== 0 && (
                            <div className="text-[11px] font-bold text-blue-700">
                              Sal: {formatCurrency(Math.max(0, row.runningSalary), settings.currency)}
                            </div>
                          )}
                        </td>
                        {canDeleteRecords && (
                          <td className="py-3 px-3 text-center">
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmModal({
                                  mode: 'confirm',
                                  title: row.source === 'advance' ? 'Delete Advance Entry?' : 'Delete Staff Entry?',
                                  message:
                                    row.source === 'advance'
                                      ? 'Are you sure you want to delete this entry? It will be moved to the Recycle Bin and synced with Advance Ledger.'
                                      : 'Are you sure you want to delete this staff salary/payment entry?',
                                  itemLabel: `${row.detail} (${formatDate(row.date)})`,
                                  onConfirm: async () => {
                                    if (row.source === 'advance') {
                                      await deleteAdvanceEntry(row.id);
                                    } else {
                                      await deleteStaffLedgerEntry(row.id);
                                    }
                                  }
                                });
                              }}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                              title="Delete Entry"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </DragScrollDiv>
            </>
          )}
        </div>

        {/* Sticky Bottom YOU GAVE / YOU GOT Bar on Staff Detail */}
        <div className="sticky bottom-2 z-20 rounded-2xl border border-slate-200 bg-white/95 backdrop-blur-xs p-2.5 shadow-lg grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => {
              setAddAdvanceForm({ date: getTodayKarachiDate(), amount: '', detail: 'Advance Given', note: '' });
              setIsAddAdvanceOpen(true);
            }}
            className="w-full py-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-black text-xs sm:text-sm tracking-wide shadow-sm cursor-pointer"
          >
            YOU GAVE (ADVANCE)
          </button>
          <button
            type="button"
            onClick={() => {
              setDeductAdvanceForm({
                date: getTodayKarachiDate(),
                amount: advSummary.balance > 0 ? String(advSummary.balance) : '',
                detail: 'Advance Deducted from Salary',
                note: ''
              });
              setIsDeductAdvanceOpen(true);
            }}
            disabled={advSummary.balance <= 0}
            className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-black text-xs sm:text-sm tracking-wide shadow-sm cursor-pointer"
          >
            YOU GOT (DEDUCT ADVANCE)
          </button>
        </div>

        {/* Add Salary Modal */}
        {isAddSalaryOpen && (
          <div
            onClick={e => {
              if (e.target === e.currentTarget) setIsAddSalaryOpen(false);
            }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
          >
            <form
              onSubmit={handleSaveSalary}
              onClick={e => e.stopPropagation()}
              className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden"
            >
              <div className="px-6 py-4 bg-blue-600 text-white flex items-center justify-between">
                <h3 className="font-bold text-base">Add Salary &bull; {activeStaff.name}</h3>
                <button type="button" onClick={() => setIsAddSalaryOpen(false)} className="p-1 rounded-lg hover:bg-white/20 cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="p-5 space-y-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Date *</label>
                  <input
                    type="date"
                    required
                    value={salaryForm.date}
                    onChange={e => setSalaryForm(f => ({ ...f, date: e.target.value }))}
                    className="w-full px-3 py-2 text-sm font-mono font-bold rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Salary Amount ({settings.currency}) *</label>
                  <input
                    type="number"
                    required
                    min="1"
                    step="any"
                    placeholder="e.g. 25000"
                    value={salaryForm.amount}
                    onChange={e => setSalaryForm(f => ({ ...f, amount: e.target.value }))}
                    className="w-full px-3 py-2 text-sm font-mono font-black rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Description</label>
                  <input
                    type="text"
                    value={salaryForm.description}
                    onChange={e => setSalaryForm(f => ({ ...f, description: e.target.value }))}
                    placeholder="Monthly Salary"
                    className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                  <button type="button" onClick={() => setIsAddSalaryOpen(false)} className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 border border-slate-200 cursor-pointer">
                    Cancel
                  </button>
                  <button type="submit" disabled={isActionLocked} className="px-4 py-2 rounded-xl text-xs font-black bg-blue-600 hover:bg-blue-700 text-white cursor-pointer">
                    {isActionLocked ? 'Saving...' : 'Save Salary'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        )}

        {/* Add Advance Modal */}
        {isAddAdvanceOpen && (
          <div
            onClick={e => {
              if (e.target === e.currentTarget) setIsAddAdvanceOpen(false);
            }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
          >
            <form
              onSubmit={handleSaveAddAdvance}
              onClick={e => e.stopPropagation()}
              className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden"
            >
              <div className="px-6 py-4 bg-rose-600 text-white flex items-center justify-between">
                <div>
                  <h3 className="font-bold text-base">Add Advance &bull; {activeStaff.name}</h3>
                  <p className="text-[11px] text-rose-100">Automatically synced with Job Holder Advance Ledger</p>
                </div>
                <button type="button" onClick={() => setIsAddAdvanceOpen(false)} className="p-1 rounded-lg hover:bg-white/20 cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="p-5 space-y-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Date *</label>
                  <input
                    type="date"
                    required
                    value={addAdvanceForm.date}
                    onChange={e => setAddAdvanceForm(f => ({ ...f, date: e.target.value }))}
                    className="w-full px-3 py-2 text-sm font-mono font-bold rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Advance Amount ({settings.currency}) *</label>
                  <input
                    type="number"
                    required
                    min="1"
                    step="any"
                    placeholder="e.g. 5000"
                    value={addAdvanceForm.amount}
                    onChange={e => setAddAdvanceForm(f => ({ ...f, amount: e.target.value }))}
                    className="w-full px-3 py-2 text-sm font-mono font-black rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Detail</label>
                  <input
                    type="text"
                    value={addAdvanceForm.detail}
                    onChange={e => setAddAdvanceForm(f => ({ ...f, detail: e.target.value }))}
                    placeholder="Advance Given"
                    className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Note (Optional)</label>
                  <input
                    type="text"
                    value={addAdvanceForm.note}
                    onChange={e => setAddAdvanceForm(f => ({ ...f, note: e.target.value }))}
                    placeholder="Optional note"
                    className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                  <button type="button" onClick={() => setIsAddAdvanceOpen(false)} className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 border border-slate-200 cursor-pointer">
                    Cancel
                  </button>
                  <button type="submit" disabled={isActionLocked} className="px-4 py-2 rounded-xl text-xs font-black bg-rose-600 hover:bg-rose-700 text-white cursor-pointer">
                    {isActionLocked ? 'Saving...' : 'Save Advance'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        )}

        {/* Deduct Advance from Salary Modal */}
        {isDeductAdvanceOpen && (
          <div
            onClick={e => {
              if (e.target === e.currentTarget) setIsDeductAdvanceOpen(false);
            }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
          >
            <form
              onSubmit={handleSaveDeductAdvance}
              onClick={e => e.stopPropagation()}
              className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden"
            >
              <div className="px-6 py-4 bg-violet-600 text-white flex items-center justify-between">
                <div>
                  <h3 className="font-bold text-base">Deduct Advance from Salary &bull; {activeStaff.name}</h3>
                  <p className="text-[11px] text-violet-100">Synced 2-way with Job Holder Advance Ledger</p>
                </div>
                <button type="button" onClick={() => setIsDeductAdvanceOpen(false)} className="p-1 rounded-lg hover:bg-white/20 cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="p-5 space-y-3.5">
                <div className="rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs space-y-1">
                  <div className="flex justify-between font-bold text-blue-900">
                    <span>Available Advance Balance:</span>
                    <span className="font-mono">{formatCurrency(advSummary.balance, settings.currency)}</span>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Date *</label>
                  <input
                    type="date"
                    required
                    value={deductAdvanceForm.date}
                    onChange={e => setDeductAdvanceForm(f => ({ ...f, date: e.target.value }))}
                    className="w-full px-3 py-2 text-sm font-mono font-bold rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Amount to Deduct ({settings.currency}) *</label>
                  <input
                    type="number"
                    required
                    min="1"
                    step="any"
                    value={deductAdvanceForm.amount}
                    onChange={e => setDeductAdvanceForm(f => ({ ...f, amount: e.target.value }))}
                    className="w-full px-3 py-2 text-sm font-mono font-black rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Detail</label>
                  <input
                    type="text"
                    value={deductAdvanceForm.detail}
                    onChange={e => setDeductAdvanceForm(f => ({ ...f, detail: e.target.value }))}
                    placeholder="Advance Deducted from Salary"
                    className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                  <button type="button" onClick={() => setIsDeductAdvanceOpen(false)} className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 border border-slate-200 cursor-pointer">
                    Cancel
                  </button>
                  <button type="submit" disabled={isActionLocked || !advSummary.party} className="px-4 py-2 rounded-xl text-xs font-black bg-violet-600 hover:bg-violet-700 text-white disabled:opacity-50 cursor-pointer">
                    {isActionLocked ? 'Saving...' : 'Save Deduction'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        )}

        {/* Link Job Holder Advance Modal */}
        {isLinkAdvanceOpen && (
          <div
            onClick={e => {
              if (e.target === e.currentTarget) setIsLinkAdvanceOpen(false);
            }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
          >
            <div onClick={e => e.stopPropagation()} className="bg-white rounded-2xl shadow-xl w-full max-w-md p-5 space-y-4">
              <div className="flex items-start justify-between border-b border-slate-100 pb-3">
                <div>
                  <h3 className="font-black text-slate-900 text-base flex items-center gap-2">
                    <Link2 className="w-4 h-4 text-blue-600" />
                    <span>Link Job Holder Advance &bull; {activeStaff.name}</span>
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">Select a Job Holder Advance account to sync 2-way.</p>
                </div>
                <button type="button" onClick={() => setIsLinkAdvanceOpen(false)} className="p-1 text-slate-400 hover:bg-slate-100 rounded-lg cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>

              <input
                type="text"
                value={linkAdvanceSearch}
                onChange={e => setLinkAdvanceSearch(e.target.value)}
                placeholder="Search Job Holder Advance parties..."
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
              />

              <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl">
                {jobHolderParties
                  .filter(p => !linkAdvanceSearch.trim() || p.name.toLowerCase().includes(linkAdvanceSearch.trim().toLowerCase()))
                  .map(party => (
                    <button
                      key={party.id}
                      type="button"
                      onClick={async () => {
                        await linkAdvancePartyTarget(party.id, {
                          targetType: 'staff',
                          targetId: activeStaff.id,
                          targetName: activeStaff.name
                        });
                        setIsLinkAdvanceOpen(false);
                        showToast(`Linked ${activeStaff.name} to ${party.name}.`);
                      }}
                      className="w-full px-3.5 py-2.5 text-left hover:bg-blue-50 flex items-center justify-between cursor-pointer"
                    >
                      <div>
                        <div className="text-sm font-bold text-slate-900">{party.name}</div>
                        {party.linkedTargetName && (
                          <div className="text-[11px] text-blue-600 font-semibold">Linked: {party.linkedTargetName}</div>
                        )}
                      </div>
                      <span className="text-xs font-bold text-blue-600">Select</span>
                    </button>
                  ))}
                {jobHolderParties.length === 0 && (
                  <div className="p-4 text-center text-xs text-slate-500">
                    No Job Holder Advance parties found yet.
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={async () => {
                    const created = await addAdvanceParty({
                      name: activeStaff.name,
                      category: 'job_holder',
                      phone: activeStaff.phone || ''
                    });
                    await linkAdvancePartyTarget(created.id, {
                      targetType: 'staff',
                      targetId: activeStaff.id,
                      targetName: activeStaff.name
                    });
                    setIsLinkAdvanceOpen(false);
                    showToast(`Created and linked Job Holder Advance "${created.name}".`);
                  }}
                  className="inline-flex items-center gap-1 rounded-xl bg-blue-600 hover:bg-blue-700 px-3 py-2 text-xs font-bold text-white cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Create &amp; Link New</span>
                </button>
                <button type="button" onClick={() => setIsLinkAdvanceOpen(false)} className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 border border-slate-200 cursor-pointer">
                  Cancel
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Pay Wage Modal (shared) */}
        {isPayWageOpen && selectedStaffForPay && (
          <div
            onClick={e => {
              if (e.target === e.currentTarget) {
                setIsPayWageOpen(false);
                setSelectedStaffForPay(null);
              }
            }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto"
          >
            <div onClick={e => e.stopPropagation()} className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden my-auto max-h-[92vh] flex flex-col">
              <div className="px-6 py-4 bg-emerald-600 text-white flex items-center justify-between shrink-0">
                <div>
                  <h3 className="font-bold text-lg">Pay Wages</h3>
                  <p className="text-xs text-emerald-100">{selectedStaffForPay.name} ({selectedStaffForPay.role})</p>
                </div>
                <button
                  onClick={() => {
                    setIsPayWageOpen(false);
                    setSelectedStaffForPay(null);
                  }}
                  className="p-1 text-white hover:bg-white/20 rounded-lg cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <form onSubmit={handleConfirmPay} className="p-6 space-y-4 overflow-y-auto flex-1">
                <div className="p-3 bg-emerald-50 rounded-xl border border-emerald-200 flex items-center justify-between text-xs">
                  <span className="font-bold text-emerald-900">Remaining Salary Payable:</span>
                  <span className="text-base font-black text-emerald-700">
                    {formatCurrency(getStaffFinancials(selectedStaffForPay).remainingSalaryPayable, settings.currency)}
                  </span>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Disburse Amount ({settings.currency}) *</label>
                  <input
                    type="number"
                    required
                    min="1"
                    max={getStaffFinancials(selectedStaffForPay).remainingSalaryPayable}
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
                    className="px-4 py-2 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isPayLocked}
                    className="px-5 py-2 rounded-xl text-sm font-bold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white cursor-pointer"
                  >
                    {isPayLocked ? 'Saving...' : 'Confirm & Pay'}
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
          relatedEntryCount={confirmModal?.relatedEntryCount}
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
  }

  // ============================================================================
  // LIST VIEW: BLUE/WHITE COMPACT ROSTER
  // ============================================================================
  return (
    <div className="space-y-4 sm:space-y-6 w-full min-w-0 pb-16">
      {/* Sticky Blue/White Summary Header */}
      <div className="rounded-2xl overflow-hidden border border-blue-200 bg-white shadow-xs">
        <div className="bg-blue-600 text-white px-4 py-3 sm:px-6 grid grid-cols-3 gap-2 text-center sm:text-left">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-blue-100 block">Factory Staff</span>
            <span className="text-base sm:text-xl font-black">{staff.length} Workers</span>
          </div>
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-blue-100 block">Unpaid Salary</span>
            <span className="text-base sm:text-xl font-black font-mono">{formatCurrency(totalUnpaidWages, settings.currency)}</span>
          </div>
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-blue-100 block">Advance Balance</span>
            <span className="text-base sm:text-xl font-black font-mono">{formatCurrency(totalJobHolderAdvance, settings.currency)}</span>
          </div>
        </div>

        <div className="p-3.5 sm:p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="font-bold text-slate-900 text-base sm:text-lg">Factory Staff &amp; Job Holders</h3>
            <p className="text-xs text-slate-500">
              Select any staff member to open their full Salary &amp; Job Holder Advance Ledger (synced 2-way)
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 sm:gap-3">
            <div className="relative w-full sm:w-56">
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
              + Register your first worker
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-200 bg-white">
            {filteredStaff.map(st => {
              const todayAtt = attendance.find(a => a.staffId === st.id && a.date === todayStr);
              const { remainingSalaryPayable, advSummary } = getStaffFinancials(st);
              return (
                <div
                  key={st.id}
                  onClick={() => setActiveStaffId(st.id)}
                  className="px-4 py-3 sm:px-6 flex items-center justify-between gap-3 hover:bg-blue-50/40 transition cursor-pointer group"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-full bg-blue-50 text-blue-700 group-hover:bg-blue-600 group-hover:text-white font-black text-xs flex items-center justify-center shrink-0 border border-blue-200 transition-colors">
                      {st.name.slice(0, 2).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-slate-900 group-hover:text-blue-700 truncate">{st.name}</span>
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-bold uppercase bg-blue-50 text-blue-700 border border-blue-200">
                          {st.role}
                        </span>
                        {advSummary.party && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <Link2 className="w-2.5 h-2.5" />
                            <span>Advance Linked</span>
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-2 flex-wrap">
                        <span>{st.phone || 'No phone'}</span>
                        <span>&bull;</span>
                        <span>{settings.currency} {st.perPairRate} / pair</span>
                        {todayAtt && (
                          <>
                            <span>&bull;</span>
                            <span className={todayAtt.status === 'present' ? 'text-emerald-700 font-bold' : 'text-rose-600 font-bold'}>
                              {todayAtt.status === 'present' ? 'Present' : 'Absent'}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 sm:gap-3 shrink-0" onClick={e => e.stopPropagation()}>
                    {!todayAtt && (
                      <div className="hidden sm:flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => markAttendance({ staffId: st.id, staffName: st.name, date: todayStr, status: 'present' })}
                          className="px-2 py-1 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold hover:bg-emerald-100 cursor-pointer"
                        >
                          Present
                        </button>
                        <button
                          type="button"
                          onClick={() => markAttendance({ staffId: st.id, staffName: st.name, date: todayStr, status: 'absent' })}
                          className="px-2 py-1 rounded bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold hover:bg-rose-100 cursor-pointer"
                        >
                          Absent
                        </button>
                      </div>
                    )}

                    <div className="text-right">
                      <div className={`text-sm font-black font-mono ${advSummary.balance > 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
                        {advSummary.balance > 0
                          ? `Adv: ${formatCurrency(advSummary.balance, settings.currency)}`
                          : formatCurrency(remainingSalaryPayable, settings.currency)}
                      </div>
                      <div className="text-[10px] text-slate-500 font-semibold">
                        {advSummary.balance > 0
                          ? `Salary: ${formatCurrency(remainingSalaryPayable, settings.currency)}`
                          : "Salary Payable"}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleOpenEdit(st)}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50 cursor-pointer"
                      title="Edit Staff"
                    >
                      <Edit className="w-3.5 h-3.5" />
                    </button>
                    {canDeleteRecords && (
                      <button
                        type="button"
                        onClick={() => handleRequestDelete(st)}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                        title="Delete Staff"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setActiveStaffId(st.id)}
                      className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-50 cursor-pointer"
                      title="Open Staff Ledger"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Register Staff Modal */}
      {isAddStaffOpen && (
        <div
          onClick={e => {
            if (e.target === e.currentTarget) setIsAddStaffOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto"
        >
          <div
            onClick={e => e.stopPropagation()}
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
                  placeholder="e.g. Danish, Imran Stitcher"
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
          onClick={e => {
            if (e.target === e.currentTarget) {
              setIsPayWageOpen(false);
              setSelectedStaffForPay(null);
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden animate-in fade-in zoom-in-95 duration-150 my-auto max-h-[92vh] flex flex-col"
          >
            <div className="px-6 py-4 bg-emerald-600 text-white flex items-center justify-between shrink-0">
              <div>
                <h3 className="font-bold text-lg">Pay Wages</h3>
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
                  {formatCurrency(getStaffFinancials(selectedStaffForPay).remainingSalaryPayable, settings.currency)}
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
                  max={getStaffFinancials(selectedStaffForPay).remainingSalaryPayable}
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
        relatedEntryCount={confirmModal?.relatedEntryCount}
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
