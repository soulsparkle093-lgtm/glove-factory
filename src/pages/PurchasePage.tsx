import React, { useState, useEffect } from 'react';
import { ShoppingBag, Search, Plus, Layers, X, ArrowLeft, Pencil, Trash2 } from 'lucide-react';
import { useFactory } from '../context/FactoryContext';
import { formatCurrency, formatDate, getTodayKarachiDate, toPlainDateYMD } from '../utils/factoryFormatters';
import { Purchase } from '../types/factory';
import { DuplicateConfirmModal } from '../components/common/DuplicateConfirmModal';
import { ActionConfirmModal } from '../components/common/ActionConfirmModal';
import { AdminDeleteCodeModal } from '../components/common/AdminDeleteCodeModal';
import { DragScrollDiv } from '../hooks/useDragToScroll';
import { findRecentDuplicateEntry, useSubmitLock } from '../utils/formHelpers';
import { SearchablePartyDropdown } from '../components/common/SearchablePartyDropdown';
import { normalizePartyName } from '../utils/partySimilarity';
import { DateInputDMY } from '../components/common/DateInputDMY';

const RAW_MATERIAL_PRESETS = [
  'Goatskin Leather (Grade A)',
  'Cowhide Split Leather (Heavy Duty)',
  'Sheep Nappa Leather (Soft)',
  'Buffalo Grain Leather',
  'Yellow Kevlar Thread Spool',
  'Cotton Fleece Lining Fabric',
  'Elastic Wrist Band Rolls'
];

export const PurchasePage: React.FC = () => {
  const { purchases, rawMaterials, parties, addParty, createPurchase, updatePurchase, deletePurchase, settings, canDeleteRecords } = useFactory();

  const suppliers = parties.filter(p => p.type === 'supplier');

  const [search, setSearch] = useState('');
  const [leatherScopeFilter, setLeatherScopeFilter] = useState<'all' | 'local' | 'export'>('all');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingPurchase, setEditingPurchase] = useState<Purchase | null>(null);
  const [blockedModal, setBlockedModal] = useState<{
    title: string;
    message: string;
    itemLabel?: string;
  } | null>(null);
  const [purchasePendingDelete, setPurchasePendingDelete] = useState<Purchase | null>(null);

  // Close on Escape key
  useEffect(() => {
    if (!isModalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isModalOpen]);

  const { isLocked: isSaveLocked, runWithLock: runSaveWithLock } = useSubmitLock(2000);
  const [duplicatePrompt, setDuplicatePrompt] = useState<{
    message: string;
    onConfirm: () => void;
    onUpdateExisting?: () => void;
  } | null>(null);

  // Form
  const [leatherScope, setLeatherScope] = useState<'local' | 'export'>('local');
  const [supplierId, setSupplierId] = useState('');
  const [supplierName, setSupplierName] = useState('');
  const [date, setDate] = useState(getTodayKarachiDate);
  const [material, setMaterial] = useState(RAW_MATERIAL_PRESETS[0]);
  const [isCustomMaterial, setIsCustomMaterial] = useState(false);
  const [customMaterialText, setCustomMaterialText] = useState('');
  const [qty, setQty] = useState('');
  const [unit, setUnit] = useState('sqft');
  const [rate, setRate] = useState('');
  const [paid, setPaid] = useState('');
  const [paymentMode, setPaymentMode] = useState<'cash' | 'bank' | 'credit'>('credit');
  const [notes, setNotes] = useState('');

  const totalPurchasedValue = purchases.reduce((s, p) => s + p.total, 0);
  const totalPaidValue = purchases.reduce((s, p) => s + p.paid, 0);
  const totalPayableValue = purchases.reduce((s, p) => s + p.remaining, 0);

  const getPurchaseScope = (p: Purchase): 'local' | 'export' => {
    if (p.leatherScope === 'local' || p.leatherScope === 'export') return p.leatherScope;
    const matchedSup =
      (p.supplierId ? parties.find(x => x.id === p.supplierId) : undefined) ||
      parties.find(x => normalizePartyName(x.name) === normalizePartyName(p.supplierName));
    return matchedSup?.ledgerScope === 'export' ? 'export' : 'local';
  };

  const filteredPurchases = purchases.filter(p => {
    if (leatherScopeFilter !== 'all' && getPurchaseScope(p) !== leatherScopeFilter) {
      return false;
    }
    if (search.trim()) {
      const q = search.toLowerCase();
      return p.material.toLowerCase().includes(q) || p.supplierName.toLowerCase().includes(q);
    }
    return true;
  });

  const handleOpenAdd = () => {
    setEditingPurchase(null);
    setDate(getTodayKarachiDate());
    const initScope: 'local' | 'export' = leatherScopeFilter === 'export' ? 'export' : 'local';
    setLeatherScope(initScope);
    const scopedSuppliers = suppliers.filter(s => (initScope === 'local' ? s.ledgerScope === 'local' : s.ledgerScope !== 'local'));
    if (scopedSuppliers.length > 0) {
      setSupplierId(scopedSuppliers[0].id);
      setSupplierName(scopedSuppliers[0].name);
    } else {
      setSupplierId('');
      setSupplierName('');
    }
    setMaterial(RAW_MATERIAL_PRESETS[0]);
    setIsCustomMaterial(false);
    setCustomMaterialText('');
    setQty('');
    setUnit('sqft');
    setRate('');
    setPaid('');
    setPaymentMode('credit');
    setNotes('');
    setIsModalOpen(true);
  };

  const handleOpenEdit = (pur: Purchase) => {
    setEditingPurchase(pur);
    setDate(toPlainDateYMD(pur.date) || getTodayKarachiDate());
    setLeatherScope(getPurchaseScope(pur));
    setSupplierId(pur.supplierId || '');
    setSupplierName(pur.supplierName || '');
    if (RAW_MATERIAL_PRESETS.includes(pur.material)) {
      setIsCustomMaterial(false);
      setMaterial(pur.material);
      setCustomMaterialText('');
    } else {
      setIsCustomMaterial(true);
      setMaterial('__custom__');
      setCustomMaterialText(pur.material);
    }
    setQty(pur.qty ? pur.qty.toString() : '');
    setUnit(pur.unit || 'sqft');
    setRate(pur.rate ? pur.rate.toString() : '');
    setPaid(pur.paid ? pur.paid.toString() : '');
    setPaymentMode(pur.paymentMode || 'credit');
    setNotes(pur.notes || '');
    setIsModalOpen(true);
  };

  const handleRequestDelete = (pur: Purchase) => {
    const existingRaw = rawMaterials.find(
      rm => rm.material.trim().toLowerCase() === pur.material.trim().toLowerCase()
    );
    if (existingRaw && existingRaw.currentStock < pur.qty) {
      setBlockedModal({
        title: 'Cannot Delete',
        message: 'This material has already been used and cannot be deleted until its usage entries are removed.',
        itemLabel: `${pur.material} — ${pur.qty} ${pur.unit} (Current Stock: ${existingRaw.currentStock} ${existingRaw.unit})`
      });
      return;
    }

    setPurchasePendingDelete(pur);
  };

  const handleSupplierChange = (id: string) => {
    setSupplierId(id);
    const sup = suppliers.find(s => s.id === id);
    if (sup) setSupplierName(sup.name);
  };

  const effectiveMaterial = isCustomMaterial ? customMaterialText.trim() : material.trim();
  const numQty = parseFloat(qty) || 0;
  const numRate = parseFloat(rate) || 0;
  const total = numQty * numRate;
  const numPaid = parseFloat(paid) || 0;
  const dueToSupplier = Math.max(0, total - numPaid);

  const executeSavePurchase = () => {
    void runSaveWithLock(() => {
      if (editingPurchase) {
        updatePurchase(editingPurchase.id, {
          supplierId: supplierId || 'generic-supplier',
          supplierName: supplierName || 'Leather Supplier',
          leatherScope,
          date,
          material: effectiveMaterial,
          qty: numQty,
          unit,
          rate: numRate,
          paid: numPaid,
          paymentMode,
          notes
        });
      } else {
        createPurchase({
          supplierId: supplierId || 'generic-supplier',
          supplierName: supplierName || 'Leather Supplier',
          leatherScope,
          date,
          material: effectiveMaterial,
          qty: numQty,
          unit,
          rate: numRate,
          paid: numPaid,
          paymentMode,
          notes
        });
      }
      setIsModalOpen(false);
      setEditingPurchase(null);
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaveLocked || !effectiveMaterial || numQty <= 0) return;

    if (!editingPurchase) {
      const targetSup = (supplierId || supplierName || '').trim().toLowerCase();
      const targetMat = effectiveMaterial.trim().toLowerCase();
      const targetDate = (date || '').slice(0, 10);

      const exactKeyDup = purchases.find(
        p =>
          (p.date || '').slice(0, 10) === targetDate &&
          (p.supplierId || p.supplierName || '').trim().toLowerCase() === targetSup &&
          (p.material || '').trim().toLowerCase() === targetMat &&
          Math.abs((p.qty || 0) - numQty) < 0.01
      );
      if (exactKeyDup) {
        setDuplicatePrompt({
          message: `This entry already exists (${effectiveMaterial} · ${numQty} ${unit} · ${date}). Do you want to update it?`,
          onUpdateExisting: () => {
            setDuplicatePrompt(null);
            void runSaveWithLock(() => {
              updatePurchase(exactKeyDup.id, {
                supplierId: supplierId || 'generic-supplier',
                supplierName: supplierName || 'Leather Supplier',
                leatherScope,
                date,
                material: effectiveMaterial,
                qty: numQty,
                unit,
                rate: numRate,
                paid: numPaid,
                paymentMode,
                notes
              });
              setIsModalOpen(false);
              setEditingPurchase(null);
            });
          },
          onConfirm: () => {
            setDuplicatePrompt(null);
            executeSavePurchase();
          }
        });
        return;
      }

      const recentDup = findRecentDuplicateEntry(
        purchases,
        (p) =>
          p.material.trim().toLowerCase() === targetMat &&
          Math.abs((p.qty || 0) - numQty) < 0.01 &&
          Math.abs((p.rate || 0) - numRate) < 0.01 &&
          p.date === date
      );
      if (recentDup) {
        setDuplicatePrompt({
          message: `This purchase (${effectiveMaterial} · ${numQty} ${unit}) was just entered. Do you want to add it again?`,
          onConfirm: () => {
            setDuplicatePrompt(null);
            executeSavePurchase();
          }
        });
        return;
      }
    }

    executeSavePurchase();
  };

  return (
    <div className="space-y-4 sm:space-y-6 w-full min-w-0">
      {/* Top Metrics Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-4">
        <div className="bg-white rounded-2xl p-3.5 sm:p-5 border border-blue-100 shadow-xs min-w-0">
          <span className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-blue-700 block truncate">Total Leather Purchases</span>
          <div className="text-lg sm:text-2xl font-black text-slate-900 mt-1 truncate">{formatCurrency(totalPurchasedValue, settings.currency)}</div>
          <p className="text-[11px] sm:text-xs text-slate-500 mt-1 truncate">{purchases.length} shipments</p>
        </div>

        <div className="bg-white rounded-2xl p-3.5 sm:p-5 border border-emerald-100 shadow-xs min-w-0">
          <span className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-emerald-700 block truncate">Payments Cleared</span>
          <div className="text-lg sm:text-2xl font-black text-emerald-600 mt-1 truncate">{formatCurrency(totalPaidValue, settings.currency)}</div>
          <p className="text-[11px] sm:text-xs text-slate-500 mt-1 truncate">Paid via Cash &amp; Bank</p>
        </div>

        <div className="col-span-2 sm:col-span-1 bg-white rounded-2xl p-3.5 sm:p-5 border border-rose-100 shadow-xs min-w-0">
          <span className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-rose-700 block truncate">Supplier Payables Due</span>
          <div className="text-lg sm:text-2xl font-black text-rose-600 mt-1 truncate">{formatCurrency(totalPayableValue, settings.currency)}</div>
          <p className="text-[11px] sm:text-xs text-slate-500 mt-1 truncate">Tracked in supplier ledger</p>
        </div>
      </div>

      {/* Raw Materials Inventory Cards */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-3.5 sm:p-5">
        <div className="flex items-center justify-between gap-2 mb-3 border-b border-slate-100 pb-2">
          <h4 className="font-bold text-slate-900 text-sm flex items-center gap-2 min-w-0">
            <Layers className="w-4 h-4 text-blue-600 shrink-0" />
            <span className="truncate">Raw Materials Stock Level</span>
          </h4>
          <span className="text-xs text-slate-500 shrink-0">{rawMaterials.length} tracked</span>
        </div>

        {rawMaterials.length === 0 ? (
          <p className="text-xs text-slate-400 py-3">No raw materials recorded yet. Purchases will automatically add stock here.</p>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
            {rawMaterials.map(rm => (
              <div key={rm.id} className="p-2.5 sm:p-3 rounded-xl bg-slate-50 border border-slate-200 min-w-0">
                <span className="text-xs font-bold text-slate-800 block truncate">{rm.material}</span>
                <span className="text-base sm:text-lg font-black text-blue-700 block mt-1">
                  {rm.currentStock} <span className="text-xs font-normal text-slate-500">{rm.unit}</span>
                </span>
                <span className="text-[10px] text-slate-400">Rate: {settings.currency} {rm.lastPurchaseRate}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Purchase Bills Table Card */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-3.5 sm:p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="font-bold text-slate-900 text-base sm:text-lg">Leather &amp; Materials Purchase Log</h3>
            <p className="text-xs text-slate-500">Automatically updates the supplier payable ledger and raw material inventory</p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 sm:gap-3">
            <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl shrink-0">
              <button
                type="button"
                onClick={() => setLeatherScopeFilter('all')}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                  leatherScopeFilter === 'all' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                All
              </button>
              <button
                type="button"
                onClick={() => setLeatherScopeFilter('local')}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                  leatherScopeFilter === 'local' ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-600'
                }`}
              >
                Local Leather
              </button>
              <button
                type="button"
                onClick={() => setLeatherScopeFilter('export')}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                  leatherScopeFilter === 'export' ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-600'
                }`}
              >
                Export Leather
              </button>
            </div>
            <div className="relative w-full sm:w-56">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Search material or supplier..."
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
              <span>Record Purchase</span>
            </button>
          </div>
        </div>

        {filteredPurchases.length === 0 ? (
          <div className="py-16 text-center text-slate-400 text-sm">
            <ShoppingBag className="w-10 h-10 text-slate-300 mx-auto mb-2" />
            <p>No leather purchases recorded yet.</p>
            <button
              onClick={handleOpenAdd}
              className="mt-3 text-xs font-bold text-blue-600 hover:underline cursor-pointer"
            >
              + Record your first leather purchase
            </button>
          </div>
        ) : (
          <>
            {/* Mobile Card List (<= 768px) */}
            <div className="erp-mobile-only divide-y divide-slate-200 bg-white">
              {filteredPurchases.map(pur => (
                <div key={`${pur.id}-mob`} className="p-3.5 bg-white space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[14px] font-bold text-slate-900 erp-wrap-text">{pur.material}</div>
                      <div className="text-[11px] font-semibold text-slate-600 erp-wrap-text">
                        {pur.supplierName} &bull; {formatDate(pur.date)}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-[15px] font-black text-slate-900">
                        {formatCurrency(pur.total, settings.currency)}
                      </div>
                      <div className="text-[11px] font-bold text-blue-700">
                        {pur.qty} {pur.unit} @ {formatCurrency(pur.rate, settings.currency)}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[11px] pt-1.5 border-t border-slate-100">
                    <div className="min-w-0 space-x-2 font-bold">
                      <span className="capitalize text-slate-500 font-medium">{pur.paymentMode}</span>
                      <span className="text-emerald-600">Paid: {formatCurrency(pur.paid, settings.currency)}</span>
                      {pur.remaining > 0 && (
                        <span className="text-rose-600">Due: {formatCurrency(pur.remaining, settings.currency)}</span>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleOpenEdit(pur)}
                        className="p-1.5 rounded-lg bg-slate-100 text-slate-700 hover:bg-blue-50 hover:text-blue-700 cursor-pointer"
                        title="Edit Purchase"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      {canDeleteRecords && (
                        <button
                          type="button"
                          onClick={() => handleRequestDelete(pur)}
                          className="p-1.5 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100 cursor-pointer"
                          title="Delete Purchase"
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
                    <th className="py-3 px-4">Raw Material / Leather</th>
                    <th className="py-3 px-4">Tannery Supplier</th>
                    <th className="py-3 px-4 text-center">Quantity</th>
                    <th className="py-3 px-4 text-right">Unit Rate</th>
                    <th className="py-3 px-4 text-right">Total Amount</th>
                    <th className="py-3 px-4 text-right">Paid / Due</th>
                    <th className="py-3 px-4 text-center">Payment Channel</th>
                    <th className="py-3 px-4 text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredPurchases.map(pur => (
                    <tr key={pur.id} className="hover:bg-slate-50/70 transition">
                      <td className="py-3.5 px-4 text-slate-600 whitespace-nowrap">
                        {formatDate(pur.date)}
                      </td>
                      <td className="py-3.5 px-4 font-bold text-slate-900">
                        {pur.material}
                      </td>
                      <td className="py-3.5 px-4 text-slate-800 font-semibold">
                        {pur.supplierName}
                      </td>
                      <td className="py-3.5 px-4 text-center font-bold text-blue-700 whitespace-nowrap">
                        {pur.qty} {pur.unit}
                      </td>
                      <td className="py-3.5 px-4 text-right text-slate-600 whitespace-nowrap">
                        {formatCurrency(pur.rate, settings.currency)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-black text-slate-900 whitespace-nowrap">
                        {formatCurrency(pur.total, settings.currency)}
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="text-emerald-600 font-bold text-xs">
                          Paid: {formatCurrency(pur.paid, settings.currency)}
                        </div>
                        {pur.remaining > 0 && (
                          <div className="text-rose-600 font-bold text-xs mt-0.5">
                            Due: {formatCurrency(pur.remaining, settings.currency)}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-center capitalize text-slate-600 font-medium">
                        {pur.paymentMode}
                      </td>
                      <td className="py-3.5 px-4 text-center whitespace-nowrap">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(pur)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-blue-700 hover:bg-blue-50 transition cursor-pointer"
                            title="Edit Purchase"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          {canDeleteRecords && (
                            <button
                              type="button"
                              onClick={() => handleRequestDelete(pur)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                              title="Delete Purchase"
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

      {/* Add Purchase Modal */}
      {isModalOpen && (
        <div 
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsModalOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto"
        >
          <div 
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-xl w-full max-w-lg overflow-hidden animate-in fade-in zoom-in-95 duration-150 my-auto max-h-[92vh] flex flex-col"
          >
            <div className="px-6 py-4 bg-blue-700 text-white flex items-center justify-between shrink-0">
              <h3 className="font-bold text-lg">
                {editingPurchase ? 'Edit Material Purchase' : 'Record Leather / Raw Material Purchase'}
              </h3>
              <button 
                onClick={() => setIsModalOpen(false)} 
                className="p-1 text-white hover:bg-white/20 rounded-lg cursor-pointer"
                title="Close / Back (Esc)"
                aria-label="Close / Back"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto flex-1">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Leather Scope *</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (leatherScope !== 'local') {
                        setLeatherScope('local');
                        setSupplierId('');
                        setSupplierName('');
                      }
                    }}
                    className={`py-2 px-3 rounded-xl text-xs font-black border transition cursor-pointer ${
                      leatherScope === 'local'
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    Local Leather
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (leatherScope !== 'export') {
                        setLeatherScope('export');
                        setSupplierId('');
                        setSupplierName('');
                      }
                    }}
                    className={`py-2 px-3 rounded-xl text-xs font-black border transition cursor-pointer ${
                      leatherScope === 'export'
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    Export Leather
                  </button>
                </div>
              </div>
              <div>
                <SearchablePartyDropdown
                  label="Select Supplier"
                  required
                  strictSelectOnly
                  ledgerFilter={leatherScope}
                  defaultCreateScope={leatherScope}
                  lockCreateScope={true}
                  defaultCreateCategory="supplier"
                  value={supplierName}
                  placeholder={
                    leatherScope === 'local'
                      ? 'Search Local Supplier A–Z...'
                      : 'Search Export Supplier A–Z...'
                  }
                  onClearSelection={() => {
                    setSupplierId('');
                    setSupplierName('');
                  }}
                  onSelectParty={res => {
                    const existing =
                      res.party ||
                      (res.partyId ? parties.find(p => p.id === res.partyId) : undefined) ||
                      parties.find(p => normalizePartyName(p.name) === normalizePartyName(res.name));
                    if (existing) {
                      setSupplierId(existing.id);
                      setSupplierName(existing.name);
                    } else {
                      const created = addParty({
                        name: res.name.trim(),
                        phone: (res.phone || '').trim(),
                        address: res.address?.trim() || undefined,
                        type: 'supplier',
                        ledgerScope: leatherScope,
                        ...(leatherScope === 'export' ? { exportCategory: 'supplier' as const } : {}),
                        openingBalance: 0
                      });
                      setSupplierId(created.id);
                      setSupplierName(created.name);
                    }
                  }}
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Material Description *</label>
                <select
                  value={isCustomMaterial ? '__custom__' : material}
                  onChange={e => {
                    const val = e.target.value;
                    if (val === '__custom__') {
                      setIsCustomMaterial(true);
                      setMaterial('__custom__');
                    } else {
                      setIsCustomMaterial(false);
                      setMaterial(val);
                    }
                  }}
                  className="w-full px-3 py-2 text-xs font-semibold rounded-lg border border-slate-300 bg-white"
                >
                  {RAW_MATERIAL_PRESETS.map(m => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                  <option value="__custom__">+ Other / Custom Material...</option>
                </select>
                {isCustomMaterial && (
                  <input
                    type="text"
                    required
                    placeholder="Enter custom material name..."
                    value={customMaterialText}
                    onChange={e => setCustomMaterialText(e.target.value)}
                    className="mt-2 w-full px-3 py-2 text-xs font-semibold rounded-lg border border-blue-300 bg-blue-50/40"
                  />
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Quantity *</label>
                  <input
                    type="number"
                    required
                    min="1"
                    placeholder="Qty"
                    value={qty}
                    onFocus={e => e.target.select()}
                    onChange={e => setQty(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-black text-center rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Unit of Measure</label>
                  <select
                    value={unit}
                    onChange={e => setUnit(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 bg-white"
                  >
                    <option value="sqft">Sq. Ft</option>
                    <option value="skins">Skins</option>
                    <option value="kg">Kilograms</option>
                    <option value="rolls">Rolls</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Rate per Unit ({settings.currency}) *</label>
                  <input
                    type="number"
                    required
                    min="0"
                    step="any"
                    placeholder="Rate"
                    value={rate}
                    onFocus={e => e.target.select()}
                    onChange={e => setRate(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-bold text-right rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Purchase Date</label>
                  <DateInputDMY
                    required
                    value={date}
                    onChange={setDate}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Payment Channel</label>
                <select
                  value={paymentMode}
                  onChange={e => setPaymentMode(e.target.value as 'cash' | 'bank' | 'credit')}
                  className="w-full px-3 py-2 text-xs font-semibold rounded-lg border border-slate-300 bg-white"
                >
                  <option value="credit">Credit</option>
                  <option value="cash">Cash in Hand</option>
                  <option value="bank">Bank Transfer</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3 p-3 bg-slate-50 rounded-xl border border-slate-200">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Paid Amount</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    placeholder="Paid amount"
                    value={paid}
                    onFocus={e => e.target.select()}
                    onChange={e => setPaid(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs font-bold rounded-lg border border-slate-300 bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Due to Supplier</label>
                  <div className="px-3 py-1.5 text-xs font-black text-rose-700 bg-rose-50 border border-rose-200 rounded-lg">
                    {formatCurrency(dueToSupplier, settings.currency)}
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="flex items-center gap-1 px-4 py-2 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-100 transition cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Cancel / Back
                </button>
                <button
                  type="submit"
                  disabled={isSaveLocked}
                  className="px-5 py-2 rounded-xl text-sm font-bold bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white shadow-sm transition active:scale-95 cursor-pointer"
                >
                  {isSaveLocked ? 'Saving...' : editingPurchase ? 'Update Purchase' : 'Save Leather Purchase'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <ActionConfirmModal
        isOpen={Boolean(blockedModal)}
        mode="blocked"
        title={blockedModal?.title || ''}
        message={blockedModal?.message || ''}
        itemLabel={blockedModal?.itemLabel}
        onClose={() => setBlockedModal(null)}
      />
      <AdminDeleteCodeModal
        isOpen={Boolean(purchasePendingDelete)}
        title="Delete Purchase?"
        itemLabel={
          purchasePendingDelete
            ? `${purchasePendingDelete.material} · ${purchasePendingDelete.qty} ${purchasePendingDelete.unit} (${purchasePendingDelete.supplierName})`
            : undefined
        }
        description="Are you sure you want to delete this purchase? Stock and supplier ledger balances will adjust automatically."
        requireReason
        onClose={() => setPurchasePendingDelete(null)}
        onConfirm={async reason => {
          if (!purchasePendingDelete) return;
          await deletePurchase(purchasePendingDelete.id, { reason });
          setPurchasePendingDelete(null);
        }}
      />
      <DuplicateConfirmModal
        isOpen={Boolean(duplicatePrompt)}
        title="Duplicate Purchase Warning"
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
