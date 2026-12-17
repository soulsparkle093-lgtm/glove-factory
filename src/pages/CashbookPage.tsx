import React, { useState, useEffect } from 'react';
import { Wallet, ArrowDownLeft, ArrowUpRight, Search, Plus, Trash2, Edit, X, ArrowLeft } from 'lucide-react';
import { useFactory } from '../context/FactoryContext';
import { formatCurrency, formatDate, getTodayKarachiDate, toPlainDateYMD } from '../utils/factoryFormatters';
import { CashbookEntry } from '../types/factory';
import { ActionConfirmModal } from '../components/common/ActionConfirmModal';
import { DuplicateConfirmModal } from '../components/common/DuplicateConfirmModal';
import { DragScrollDiv } from '../hooks/useDragToScroll';
import { findRecentDuplicateEntry, useSubmitLock } from '../utils/formHelpers';
import { DateInputDMY } from '../components/common/DateInputDMY';

export const CashbookPage: React.FC = () => {
  const {
    cashbook,
    purchases,
    expenses,
    invoices,
    staffLedger,
    addCashbookEntry,
    updateCashbookEntry,
    deleteCashbookEntry,
    canDeleteRecords,
    settings
  } = useFactory();

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'in' | 'out'>('all');
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<CashbookEntry | null>(null);
  const [entryType, setEntryType] = useState<'in' | 'out'>('in');
  const [confirmModal, setConfirmModal] = useState<{
    mode: 'confirm' | 'blocked';
    title: string;
    message: string;
    itemLabel?: string;
    onConfirm?: () => Promise<void> | void;
  } | null>(null);
  const { isLocked: isSaveLocked, runWithLock: runSaveWithLock } = useSubmitLock(2000);
  const [duplicatePrompt, setDuplicatePrompt] = useState<{
    message: string;
    onConfirm: () => void;
    onUpdateExisting?: () => void;
  } | null>(null);

  // Close on Escape key
  useEffect(() => {
    if (!isAddOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsAddOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isAddOpen]);

  // Form states
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('');
  const [paymentMode, setPaymentMode] = useState<'cash' | 'bank'>('cash');
  const [date, setDate] = useState(getTodayKarachiDate);
  const [billNo, setBillNo] = useState('');

  const totalIn = cashbook.filter(c => c.type === 'in').reduce((s, c) => s + c.amount, 0);
  const totalOut = cashbook.filter(c => c.type === 'out').reduce((s, c) => s + c.amount, 0);
  const netBalance = totalIn - totalOut;

  const cashInOnly = cashbook.filter(c => c.type === 'in' && c.paymentMode === 'cash').reduce((s, c) => s + c.amount, 0);
  const cashOutOnly = cashbook.filter(c => c.type === 'out' && c.paymentMode === 'cash').reduce((s, c) => s + c.amount, 0);
  const physicalCashInHand = cashInOnly - cashOutOnly;

  const filteredEntries = cashbook
    .filter(c => {
      if (typeFilter !== 'all' && c.type !== typeFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          c.description.toLowerCase().includes(q) ||
          c.category.toLowerCase().includes(q) ||
          (c.billNo || '').toLowerCase().includes(q) ||
          (c.date || '').toLowerCase().includes(q)
        );
      }
      return true;
    })
    .sort((a, b) => {
      const cmpDate = (b.date || '').localeCompare(a.date || '');
      if (cmpDate !== 0) return cmpDate;
      const bCreated = (b as any).createdAt || '';
      const aCreated = (a as any).createdAt || '';
      const cmpCreated = bCreated.localeCompare(aCreated);
      if (cmpCreated !== 0) return cmpCreated;
      return (b.id || '').localeCompare(a.id || '');
    });

  const handleOpenModal = (type: 'in' | 'out') => {
    setEditingEntry(null);
    setEntryType(type);
    setAmount('');
    setDescription('');
    setCategory(type === 'in' ? 'Factory Capital' : 'Cash Withdrawal');
    setPaymentMode('cash');
    setDate(getTodayKarachiDate());
    setBillNo('');
    setIsAddOpen(true);
  };

  const handleOpenEdit = (entry: CashbookEntry) => {
    setEditingEntry(entry);
    setEntryType(entry.type);
    setAmount(entry.amount ? entry.amount.toString() : '');
    setDescription(entry.description || '');
    setCategory(entry.category || '');
    setPaymentMode(entry.paymentMode || 'cash');
    setDate(toPlainDateYMD(entry.date) || getTodayKarachiDate());
    setBillNo(entry.billNo || '');
    setIsAddOpen(true);
  };

  const handleRequestDelete = (entry: CashbookEntry) => {
    const refId = entry.referenceId;
    const isLinked = Boolean(
      refId &&
        (purchases.some(p => p.id === refId) ||
          expenses.some(ex => ex.id === refId) ||
          invoices.some(inv => inv.id === refId) ||
          staffLedger.some(sl => sl.id === refId))
    );

    if (isLinked) {
      setConfirmModal({
        mode: 'blocked',
        title: 'Cannot Delete',
        message: 'This record is already in use and cannot be deleted.',
        itemLabel: `${entry.description} (${formatCurrency(entry.amount, settings.currency)})`
      });
      return;
    }

    setConfirmModal({
      mode: 'confirm',
      title: 'Delete Cash Entry?',
      message: 'Are you sure you want to delete this cash entry?',
      itemLabel: `${entry.description} (${formatCurrency(entry.amount, settings.currency)})`,
      onConfirm: async () => {
        await deleteCashbookEntry(entry.id);
      }
    });
  };

  const executeSaveCashbook = (numAmount: number) => {
    void runSaveWithLock(() => {
      const cleanBillNo = billNo.trim();
      if (editingEntry) {
        updateCashbookEntry(editingEntry.id, {
          type: entryType,
          amount: numAmount,
          date,
          billNo: cleanBillNo || undefined,
          category: category.trim() || 'General',
          paymentMode,
          description: description.trim()
        });
      } else {
        addCashbookEntry({
          type: entryType,
          amount: numAmount,
          date,
          billNo: cleanBillNo || undefined,
          category: category.trim() || 'General',
          paymentMode,
          description: description.trim()
        });
      }
      setEditingEntry(null);
      setIsAddOpen(false);
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaveLocked) return;
    const numAmount = parseFloat(amount);
    if (!description.trim() || isNaN(numAmount) || numAmount <= 0 || !billNo.trim()) return;

    if (!editingEntry) {
      const targetDate = (date || '').slice(0, 10);
      const targetDesc = description.trim().toLowerCase();
      const exactKeyDup = cashbook.find(
        c =>
          c.type === entryType &&
          (c.date || '').slice(0, 10) === targetDate &&
          Math.abs((c.amount || 0) - numAmount) < 0.01 &&
          c.description.trim().toLowerCase() === targetDesc
      );
      if (exactKeyDup) {
        setDuplicatePrompt({
          message: `This entry already exists (${entryType === 'in' ? 'Cash In' : 'Cash Out'} · ${formatCurrency(numAmount, settings.currency)} · ${date}). Do you want to update it?`,
          onUpdateExisting: () => {
            setDuplicatePrompt(null);
            void runSaveWithLock(() => {
              updateCashbookEntry(exactKeyDup.id, {
                type: entryType,
                amount: numAmount,
                date,
                billNo: billNo.trim() || undefined,
                category: category.trim() || 'General',
                paymentMode,
                description: description.trim()
              });
              setEditingEntry(null);
              setIsAddOpen(false);
            });
          },
          onConfirm: () => {
            setDuplicatePrompt(null);
            executeSaveCashbook(numAmount);
          }
        });
        return;
      }

      const recentDup = findRecentDuplicateEntry(
        cashbook,
        (c) =>
          c.type === entryType &&
          c.date === date &&
          Math.abs((c.amount || 0) - numAmount) < 0.01 &&
          c.description.trim().toLowerCase() === targetDesc
      );
      if (recentDup) {
        setDuplicatePrompt({
          message: `This Cashbook Entry (${entryType === 'in' ? 'Cash In' : 'Cash Out'} · ${formatCurrency(numAmount, settings.currency)}) was just entered. Do you want to enter it again?`,
          onConfirm: () => {
            setDuplicatePrompt(null);
            executeSaveCashbook(numAmount);
          }
        });
        return;
      }
    }

    executeSaveCashbook(numAmount);
  };

  return (
    <div className="space-y-4 sm:space-y-6 w-full min-w-0">
      {/* Top Metrics Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-4">
        <div className="bg-white rounded-2xl p-3.5 sm:p-5 border border-emerald-100 shadow-xs min-w-0">
          <span className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-emerald-700 block truncate">Total Cash In</span>
          <div className="text-lg sm:text-2xl font-black text-emerald-600 mt-1 truncate">{formatCurrency(totalIn, settings.currency)}</div>
          <p className="text-[11px] sm:text-xs text-slate-500 mt-1 truncate">Receipts &amp; deposits</p>
        </div>

        <div className="bg-white rounded-2xl p-3.5 sm:p-5 border border-rose-100 shadow-xs min-w-0">
          <span className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-rose-700 block truncate">Total Cash Out</span>
          <div className="text-lg sm:text-2xl font-black text-rose-600 mt-1 truncate">{formatCurrency(totalOut, settings.currency)}</div>
          <p className="text-[11px] sm:text-xs text-slate-500 mt-1 truncate">Leather, wages &amp; bills</p>
        </div>

        <div className="col-span-2 sm:col-span-1 bg-white rounded-2xl p-3.5 sm:p-5 border border-blue-100 shadow-xs min-w-0">
          <span className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-blue-700 block truncate">Net Physical Cash In Hand</span>
          <div className={`text-lg sm:text-2xl font-black mt-1 truncate ${netBalance >= 0 ? 'text-blue-700' : 'text-rose-700'}`}>
            {formatCurrency(physicalCashInHand, settings.currency)}
          </div>
          <p className="text-[11px] sm:text-xs text-slate-500 mt-1 truncate">Running cashbook balance</p>
        </div>
      </div>

      {/* Main Cashbook Table Card */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-3.5 sm:p-5 border-b border-slate-200 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <h3 className="font-bold text-slate-900 text-base sm:text-lg">Daily Cashbook Register</h3>
              <p className="text-xs text-slate-500">Live consolidated cash and bank inflows and outflows</p>
            </div>

            <div className="grid grid-cols-2 sm:flex items-center gap-2 shrink-0">
              <button
                onClick={() => handleOpenModal('out')}
                className="px-3.5 py-2 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white shadow-xs transition active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ArrowUpRight className="w-4 h-4" />
                <span>Cash Out</span>
              </button>
              <button
                onClick={() => handleOpenModal('in')}
                className="px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ArrowDownLeft className="w-4 h-4" />
                <span>Cash In</span>
              </button>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl w-fit">
              {(['all', 'in', 'out'] as const).map(t => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTypeFilter(t)}
                  className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                    typeFilter === t
                      ? 'bg-white text-blue-700 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {t === 'all' ? 'All Entries' : t === 'in' ? 'Cash In (+)' : 'Cash Out (-)'}
                </button>
              ))}
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Search by Bill No., narration or category..."
                value={search}
                onChange={e => setSearch(e.target.value)}
                className="w-full pl-9 pr-3 py-1.5 text-xs rounded-xl border border-slate-300"
              />
            </div>
          </div>
        </div>

        {filteredEntries.length === 0 ? (
          <div className="py-16 text-center text-slate-400 text-sm">
            <Wallet className="w-10 h-10 text-slate-300 mx-auto mb-2" />
            <p>No cashbook entries logged yet.</p>
          </div>
        ) : (
          <>
            {/* Mobile Card List (<= 768px) */}
            <div className="erp-mobile-only divide-y divide-slate-200 bg-white">
              {filteredEntries.map(entry => (
                <div key={`${entry.id}-mob`} className="p-3.5 bg-white space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {entry.billNo && (
                          <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 font-mono text-[10px] font-bold">
                            {entry.billNo}
                          </span>
                        )}
                        <div className="text-[14px] font-bold text-slate-900 erp-wrap-text">{entry.description}</div>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {formatDate(entry.date)} &bull; <span className="capitalize">{entry.paymentMode}</span>
                      </div>
                    </div>
                    <div className={`text-[15px] font-black shrink-0 ${
                      entry.type === 'in' ? 'text-emerald-600' : 'text-rose-600'
                    }`}>
                      {entry.type === 'in' ? '+' : '-'}{formatCurrency(entry.amount, settings.currency)}
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">
                      {entry.category}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleOpenEdit(entry)}
                        className="p-1.5 rounded-lg bg-slate-100 text-slate-700 hover:bg-blue-50 hover:text-blue-700 cursor-pointer"
                        title="Edit Entry"
                      >
                        <Edit className="w-3.5 h-3.5" />
                      </button>
                      {canDeleteRecords && (
                        <button
                          type="button"
                          onClick={() => handleRequestDelete(entry)}
                          className="p-1.5 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100 cursor-pointer"
                          title="Delete Entry"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Table (>= 769px) */}
            <DragScrollDiv className="erp-desktop-only overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                  <tr>
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Bill No.</th>
                    <th className="py-3 px-4">Description / Details</th>
                    <th className="py-3 px-4">Category</th>
                    <th className="py-3 px-4">Channel</th>
                    <th className="py-3 px-4 text-right text-emerald-600 font-bold">Cash In (+)</th>
                    <th className="py-3 px-4 text-right text-rose-600 font-bold">Cash Out (-)</th>
                    <th className="py-3 px-4 text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredEntries.map(entry => (
                    <tr key={entry.id} className="hover:bg-slate-50/70 transition">
                      <td className="py-3.5 px-4 text-slate-600 whitespace-nowrap">{formatDate(entry.date)}</td>
                      <td className="py-3.5 px-4 whitespace-nowrap font-mono text-xs font-bold text-blue-700">
                        {entry.billNo || '-'}
                      </td>
                      <td className="py-3.5 px-4 font-bold text-slate-900">{entry.description}</td>
                      <td className="py-3.5 px-4">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">
                          {entry.category}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 capitalize text-slate-600 font-medium">{entry.paymentMode}</td>
                      <td className="py-3.5 px-4 text-right font-black text-emerald-600 whitespace-nowrap">
                        {entry.type === 'in' ? formatCurrency(entry.amount, settings.currency) : '-'}
                      </td>
                      <td className="py-3.5 px-4 text-right font-black text-rose-600 whitespace-nowrap">
                        {entry.type === 'out' ? formatCurrency(entry.amount, settings.currency) : '-'}
                      </td>
                      <td className="py-3.5 px-4 text-center whitespace-nowrap">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(entry)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-blue-700 hover:bg-blue-50 transition cursor-pointer"
                            title="Edit Entry"
                          >
                            <Edit className="w-3.5 h-3.5" />
                          </button>
                          {canDeleteRecords && (
                            <button
                              type="button"
                              onClick={() => handleRequestDelete(entry)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                              title="Delete Entry"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </DragScrollDiv>
          </>
        )}
      </div>

      {/* Add Modal */}
      {isAddOpen && (
        <div 
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsAddOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto"
        >
          <div 
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden animate-in fade-in zoom-in-95 duration-150 my-auto max-h-[92vh] flex flex-col"
          >
            <div className={`px-6 py-4 text-white flex items-center justify-between shrink-0 ${
              entryType === 'in' ? 'bg-emerald-600' : 'bg-rose-600'
            }`}>
              <h3 className="font-bold text-lg">
                {editingEntry
                  ? entryType === 'in' ? 'Edit Cash In' : 'Edit Cash Out'
                  : entryType === 'in' ? 'Record Cash In' : 'Record Cash Out'}
              </h3>
              <button 
                onClick={() => setIsAddOpen(false)} 
                className="p-1 text-white hover:bg-white/20 rounded-lg cursor-pointer"
                title="Close / Back (Esc)"
                aria-label="Close / Back"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto flex-1">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Amount ({settings.currency}) *</label>
                <input
                  type="number"
                  required
                  min="1"
                  step="any"
                  placeholder="Amount"
                  value={amount}
                  onFocus={e => e.target.select()}
                  onChange={e => setAmount(e.target.value)}
                  className="w-full px-3 py-2 text-base font-black text-center rounded-xl border border-slate-300"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Narration / Description *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Received counter payment, Office tea bill"
                  value={description}
                  onChange={e => setDescription(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Category</label>
                  <input
                    type="text"
                    value={category}
                    onChange={e => setCategory(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Channel</label>
                  <select
                    value={paymentMode}
                    onChange={e => setPaymentMode(e.target.value as any)}
                    className="w-full px-3 py-2 text-xs font-bold rounded-xl border border-slate-300 bg-white"
                  >
                    <option value="cash">Cash in Hand</option>
                    <option value="bank">Bank Account</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Date *</label>
                <DateInputDMY
                  required
                  value={date}
                  onChange={setDate}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Bill No. *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Bill 191, EXP-001, Bill 101"
                  value={billNo}
                  onChange={e => setBillNo(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono font-bold rounded-xl border border-slate-300"
                />
              </div>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setIsAddOpen(false)}
                  className="flex items-center gap-1 px-4 py-2 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Cancel / Back
                </button>
                <button
                  type="submit"
                  disabled={isSaveLocked}
                  className={`px-5 py-2 rounded-xl text-sm font-bold text-white shadow-sm cursor-pointer disabled:opacity-60 ${
                    entryType === 'in' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-rose-600 hover:bg-rose-700'
                  }`}
                >
                  {isSaveLocked ? 'Saving...' : editingEntry ? 'Update Entry' : 'Confirm Entry'}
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
        isOpen={Boolean(duplicatePrompt)}
        title="Duplicate Cashbook Entry"
        message={duplicatePrompt?.message || ''}
        confirmLabel={duplicatePrompt?.onUpdateExisting ? 'Yes - Update Existing' : 'Yes - Save'}
        secondaryLabel={duplicatePrompt?.onUpdateExisting ? 'Create New Entry' : undefined}
        onConfirmSecondary={duplicatePrompt?.onUpdateExisting ? duplicatePrompt.onConfirm : undefined}
        isBusy={isSaveLocked}
        onCancelNo={() => setDuplicatePrompt(null)}
        onConfirmYes={() => (duplicatePrompt?.onUpdateExisting ? duplicatePrompt.onUpdateExisting() : duplicatePrompt?.onConfirm())}
      />
    </div>
  );
};
