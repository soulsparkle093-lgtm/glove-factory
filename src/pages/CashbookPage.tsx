import React, { useState, useEffect } from 'react';
import { Wallet, ArrowDownLeft, ArrowUpRight, Search, Plus, Trash2, X, ArrowLeft } from 'lucide-react';
import { useFactory } from '../context/FactoryContext';
import { formatCurrency, formatDate } from '../utils/factoryFormatters';
import { CashbookEntry } from '../types/factory';
import { PrivateKeyDeleteModal } from '../components/common/PrivateKeyDeleteModal';

export const CashbookPage: React.FC = () => {
  const { cashbook, addCashbookEntry, deleteCashbookEntry, settings } = useFactory();

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'in' | 'out'>('all');
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [entryType, setEntryType] = useState<'in' | 'out'>('in');
  const [entryToDelete, setEntryToDelete] = useState<CashbookEntry | null>(null);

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
  const [date, setDate] = useState(new Date().toISOString().split('T')[0]);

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
        return c.description.toLowerCase().includes(q) || c.category.toLowerCase().includes(q);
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
    setEntryType(type);
    setAmount('');
    setDescription('');
    setCategory(type === 'in' ? 'Factory Capital' : 'Cash Withdrawal');
    setDate(new Date().toISOString().split('T')[0]);
    setIsAddOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const numAmount = parseFloat(amount);
    if (!description.trim() || isNaN(numAmount) || numAmount <= 0) return;

    addCashbookEntry({
      type: entryType,
      amount: numAmount,
      date,
      category,
      paymentMode,
      description
    });

    setIsAddOpen(false);
  };

  return (
    <div className="space-y-4 sm:space-y-6 max-w-7xl mx-auto">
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
        <div className="p-3.5 sm:p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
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
                      <div className="text-[14px] font-bold text-slate-900 erp-wrap-text">{entry.description}</div>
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
                    <button
                      onClick={() => setEntryToDelete(entry)}
                      className="p-1.5 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100 cursor-pointer shrink-0"
                      title="Delete Entry Permanently"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Table (>= 769px) */}
            <div className="erp-desktop-only overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                  <tr>
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Description / Details</th>
                    <th className="py-3 px-4">Category</th>
                    <th className="py-3 px-4">Channel</th>
                    <th className="py-3 px-4 text-right text-emerald-600 font-bold">Cash In (+)</th>
                    <th className="py-3 px-4 text-right text-rose-600 font-bold">Cash Out (-)</th>
                    <th className="py-3 px-4 text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredEntries.map(entry => (
                    <tr key={entry.id} className="hover:bg-slate-50/70 transition">
                      <td className="py-3.5 px-4 text-slate-600 whitespace-nowrap">{formatDate(entry.date)}</td>
                      <td className="py-3.5 px-4 font-bold text-slate-900">{entry.description}</td>
                      <td className="py-3.5 px-4">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">
                          {entry.category}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 capitalize text-slate-600 font-medium">{entry.paymentMode}</td>
                      <td className="py-3.5 px-4 text-right font-black text-emerald-600">
                        {entry.type === 'in' ? formatCurrency(entry.amount, settings.currency) : '-'}
                      </td>
                      <td className="py-3.5 px-4 text-right font-black text-rose-600">
                        {entry.type === 'out' ? formatCurrency(entry.amount, settings.currency) : '-'}
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        <button
                          onClick={() => setEntryToDelete(entry)}
                          className="p-1 rounded text-slate-400 hover:text-rose-600 cursor-pointer"
                          title="Delete Entry Permanently"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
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
                {entryType === 'in' ? 'Record Cash In' : 'Record Cash Out'}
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
                  value={amount}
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
                <label className="block text-xs font-bold text-slate-700 mb-1">Date</label>
                <input
                  type="date"
                  required
                  value={date}
                  onChange={e => setDate(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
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
                  className={`px-5 py-2 rounded-xl text-sm font-bold text-white shadow-sm cursor-pointer ${
                    entryType === 'in' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-rose-600 hover:bg-rose-700'
                  }`}
                >
                  Confirm Entry
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <PrivateKeyDeleteModal
        isOpen={Boolean(entryToDelete)}
        title="Delete Cashbook Entry?"
        itemLabel={entryToDelete ? `${entryToDelete.description} (${formatCurrency(entryToDelete.amount, settings.currency)})` : ''}
        description="This Cashbook entry will be archived safely in Recycle Bin and can be restored anytime."
        confirmButtonLabel="Delete Entry"
        onClose={() => setEntryToDelete(null)}
        onConfirm={async (reason) => {
          if (!entryToDelete) return;
          await deleteCashbookEntry(entryToDelete.id, { reason });
          setEntryToDelete(null);
        }}
      />
    </div>
  );
};
