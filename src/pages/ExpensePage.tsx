import React, { useState, useEffect } from 'react';
import { TrendingDown, Search, Plus, Trash2, Edit, X, ArrowLeft } from 'lucide-react';
import { useFactory } from '../context/FactoryContext';
import { formatCurrency, formatDate, getTodayKarachiDate, toPlainDateYMD } from '../utils/factoryFormatters';
import { Expense } from '../types/factory';
import { ActionConfirmModal } from '../components/common/ActionConfirmModal';
import { DuplicateConfirmModal } from '../components/common/DuplicateConfirmModal';
import { DragScrollDiv } from '../hooks/useDragToScroll';
import { findRecentDuplicateEntry, useSubmitLock } from '../utils/formHelpers';
import { DateInputDMY } from '../components/common/DateInputDMY';

const FACTORY_EXPENSE_CATEGORIES = [
  'Factory Commercial Rent',
  'Electricity & Power (WAPDA / Generator)',
  'Cutting Blades & Machine Oil',
  'Packing Boxes & Poly Bags',
  'Staff Tea & Refreshments',
  'Local Van Transport & Courier',
  'Machinery Maintenance & Repairs',
  'Misc Overheads'
];

export const ExpensePage: React.FC = () => {
  const { expenses, addExpense, updateExpense, deleteExpense, settings, canDeleteRecords } = useFactory();

  const [search, setSearch] = useState('');
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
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

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState(FACTORY_EXPENSE_CATEGORIES[0]);
  const [isCustomCategory, setIsCustomCategory] = useState(false);
  const [customCategoryText, setCustomCategoryText] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(getTodayKarachiDate);
  const [paymentMode, setPaymentMode] = useState<'cash' | 'bank'>('cash');
  const [notes, setNotes] = useState('');

  const totalExpense = expenses.reduce((s, e) => s + e.amount, 0);

  const filteredExpenses = expenses.filter(e => {
    if (search.trim()) {
      const q = search.toLowerCase();
      return e.title.toLowerCase().includes(q) || e.category.toLowerCase().includes(q);
    }
    return true;
  });

  const handleOpenAdd = () => {
    setEditingExpense(null);
    setTitle('');
    setCategory(FACTORY_EXPENSE_CATEGORIES[0]);
    setIsCustomCategory(false);
    setCustomCategoryText('');
    setAmount('');
    setDate(getTodayKarachiDate());
    setPaymentMode('cash');
    setNotes('');
    setIsAddOpen(true);
  };

  const handleOpenEdit = (exp: Expense) => {
    setEditingExpense(exp);
    setTitle(exp.title);
    if (FACTORY_EXPENSE_CATEGORIES.includes(exp.category)) {
      setIsCustomCategory(false);
      setCategory(exp.category);
      setCustomCategoryText('');
    } else {
      setIsCustomCategory(true);
      setCategory('__custom__');
      setCustomCategoryText(exp.category);
    }
    setAmount(exp.amount ? exp.amount.toString() : '');
    setDate(toPlainDateYMD(exp.date) || getTodayKarachiDate());
    setPaymentMode(exp.paymentMode);
    setNotes(exp.notes || '');
    setIsAddOpen(true);
  };

  const handleRequestDelete = (exp: Expense) => {
    setConfirmModal({
      mode: 'confirm',
      title: 'Delete Expense?',
      message: 'Are you sure you want to delete this expense?',
      itemLabel: `${exp.title} (${formatCurrency(exp.amount, settings.currency)})`,
      onConfirm: async () => {
        await deleteExpense(exp.id);
      }
    });
  };

  const effectiveCategory = isCustomCategory
    ? customCategoryText.trim() || 'Misc Overheads'
    : category;

  const executeSaveExpense = (numAmount: number) => {
    void runSaveWithLock(() => {
      if (editingExpense) {
        updateExpense(editingExpense.id, {
          title: title.trim(),
          category: effectiveCategory,
          amount: numAmount,
          date,
          paymentMode,
          notes: notes.trim() || undefined
        });
      } else {
        addExpense({
          title: title.trim(),
          category: effectiveCategory,
          amount: numAmount,
          date,
          paymentMode,
          notes: notes.trim() || undefined
        });
      }

      setTitle('');
      setAmount('');
      setEditingExpense(null);
      setIsAddOpen(false);
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaveLocked) return;
    const numAmount = parseFloat(amount);
    if (!title.trim() || isNaN(numAmount) || numAmount <= 0) return;

    if (!editingExpense) {
      const recentDup = findRecentDuplicateEntry(
        expenses,
        (exp) =>
          exp.category === effectiveCategory &&
          exp.date === date &&
          Math.abs((exp.amount || 0) - numAmount) < 0.01
      );
      if (recentDup) {
        setDuplicatePrompt({
          message: `This expense (${effectiveCategory} · ${formatCurrency(numAmount, settings.currency)}) was just entered. Do you want to add it again?`,
          onConfirm: () => {
            setDuplicatePrompt(null);
            executeSaveExpense(numAmount);
          }
        });
        return;
      }
    }

    executeSaveExpense(numAmount);
  };

  return (
    <div className="space-y-4 sm:space-y-6 w-full min-w-0">
      {/* Top Banner */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
        <div className="bg-white rounded-2xl p-4 sm:p-5 border border-rose-100 shadow-xs min-w-0">
          <span className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-rose-700 block truncate">Total Factory Overheads</span>
          <div className="text-xl sm:text-2xl font-black text-rose-700 mt-1 truncate">{formatCurrency(totalExpense, settings.currency)}</div>
          <p className="text-xs text-slate-500 mt-1">{expenses.length} overhead transactions recorded</p>
        </div>

        <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200 shadow-xs col-span-1 sm:col-span-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <h4 className="text-sm font-bold text-slate-900">Overheads Debit Cashbook Directly</h4>
            <p className="text-xs text-slate-500 mt-0.5">Every expense automatically logs a Cash Out in your factory Cashbook.</p>
          </div>
          <button
            onClick={handleOpenAdd}
            className="w-full sm:w-auto px-4 py-2 rounded-xl text-xs sm:text-sm font-bold bg-rose-600 hover:bg-rose-700 text-white shadow-sm transition active:scale-95 flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Log Expense</span>
          </button>
        </div>
      </div>

      {/* Main Expenses Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-3.5 sm:p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h3 className="font-bold text-slate-900 text-base sm:text-lg">Factory Expenses Register</h3>
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Search expense description..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 text-xs rounded-xl border border-slate-300"
            />
          </div>
        </div>

        {filteredExpenses.length === 0 ? (
          <div className="py-16 text-center text-slate-400 text-sm">
            <TrendingDown className="w-10 h-10 text-slate-300 mx-auto mb-2" />
            <p>No factory expenses logged yet.</p>
          </div>
        ) : (
          <>
            {/* Mobile Card List (<= 768px) */}
            <div className="erp-mobile-only divide-y divide-slate-200 bg-white">
              {filteredExpenses.map(exp => (
                <div key={`${exp.id}-mob`} className="p-3.5 bg-white space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[14px] font-bold text-slate-900 erp-wrap-text">{exp.title}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {formatDate(exp.date)} &bull; <span className="capitalize">{exp.paymentMode}</span>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-[15px] font-black text-rose-600">
                        {formatCurrency(exp.amount, settings.currency)}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 erp-wrap-text">
                      {exp.category}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleOpenEdit(exp)}
                        className="p-1.5 rounded-lg bg-slate-100 text-slate-700 hover:bg-blue-50 hover:text-blue-700 cursor-pointer"
                        title="Edit Expense"
                      >
                        <Edit className="w-3.5 h-3.5" />
                      </button>
                      {canDeleteRecords && (
                        <button
                          type="button"
                          onClick={() => handleRequestDelete(exp)}
                          className="p-1.5 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100 cursor-pointer"
                          title="Delete Expense"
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
                    <th className="py-3 px-4">Title / Description</th>
                    <th className="py-3 px-4">Category</th>
                    <th className="py-3 px-4">Channel</th>
                    <th className="py-3 px-4 text-right">Amount</th>
                    <th className="py-3 px-4 text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredExpenses.map(exp => (
                    <tr key={exp.id} className="hover:bg-slate-50/70 transition">
                      <td className="py-3.5 px-4 text-slate-600 whitespace-nowrap">{formatDate(exp.date)}</td>
                      <td className="py-3.5 px-4 font-bold text-slate-900">{exp.title}</td>
                      <td className="py-3.5 px-4">
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">
                          {exp.category}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 capitalize text-slate-600 font-medium">{exp.paymentMode}</td>
                      <td className="py-3.5 px-4 text-right font-black text-rose-600 whitespace-nowrap">
                        {formatCurrency(exp.amount, settings.currency)}
                      </td>
                      <td className="py-3.5 px-4 text-center whitespace-nowrap">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(exp)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-blue-700 hover:bg-blue-50 transition cursor-pointer"
                            title="Edit Expense"
                          >
                            <Edit className="w-3.5 h-3.5" />
                          </button>
                          {canDeleteRecords && (
                            <button
                              type="button"
                              onClick={() => handleRequestDelete(exp)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                              title="Delete Expense"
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

      {/* Add Expense Modal */}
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
            <div className="px-6 py-4 bg-rose-600 text-white flex items-center justify-between shrink-0">
              <h3 className="font-bold text-lg">{editingExpense ? 'Edit Factory Expense' : 'Log Factory Expense'}</h3>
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
                <label className="block text-xs font-bold text-slate-700 mb-1">Expense Title / Description *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. 50 Cutting Machine Blades, Monthly WAPDA Bill"
                  value={title}
                  onChange={e => setTitle(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Expense Category</label>
                <select
                  value={isCustomCategory ? '__custom__' : category}
                  onChange={e => {
                    const val = e.target.value;
                    if (val === '__custom__') {
                      setIsCustomCategory(true);
                      setCategory('__custom__');
                    } else {
                      setIsCustomCategory(false);
                      setCategory(val);
                    }
                  }}
                  className="w-full px-3 py-2 text-xs font-bold rounded-xl border border-slate-300 bg-white"
                >
                  {FACTORY_EXPENSE_CATEGORIES.map(c => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                  <option value="__custom__">+ Other / Custom Category...</option>
                </select>
                {isCustomCategory && (
                  <input
                    type="text"
                    required
                    placeholder="Enter custom category..."
                    value={customCategoryText}
                    onChange={e => setCustomCategoryText(e.target.value)}
                    className="mt-2 w-full px-3 py-2 text-xs font-semibold rounded-xl border border-blue-300 bg-blue-50/40"
                  />
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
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
                    className="w-full px-3 py-2 text-base font-black text-center text-rose-700 rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Date</label>
                  <DateInputDMY
                    required
                    value={date}
                    onChange={setDate}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Payment Method</label>
                <select
                  value={paymentMode}
                  onChange={e => setPaymentMode(e.target.value as any)}
                  className="w-full px-3 py-2 text-xs font-semibold rounded-xl border border-slate-300 bg-white"
                >
                  <option value="cash">Cash in Hand</option>
                  <option value="bank">Bank Account</option>
                </select>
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
                  className="px-5 py-2 rounded-xl text-sm font-bold bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white shadow-sm cursor-pointer"
                >
                  {isSaveLocked ? 'Saving...' : editingExpense ? 'Update Expense' : 'Save Expense'}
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
        title="Duplicate Expense Warning"
        message={duplicatePrompt?.message || ''}
        isBusy={isSaveLocked}
        onCancelNo={() => setDuplicatePrompt(null)}
        onConfirmYes={() => duplicatePrompt?.onConfirm()}
      />
    </div>
  );
};
