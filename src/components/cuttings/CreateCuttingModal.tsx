import React, { useState, useEffect } from 'react';
import { X, Scissors, User, Building, AlertCircle, CheckCircle2, ArrowLeft } from 'lucide-react';
import { useFactory } from '../../context/FactoryContext';
import { CuttingType } from '../../types/factory';
import { formatCurrency, getTodayKarachiDate } from '../../utils/factoryFormatters';
import { buildSameEntryMessage, useSubmitLock } from '../../utils/formHelpers';
import { DuplicateConfirmModal } from '../common/DuplicateConfirmModal';
import { DateInputDMY } from '../common/DateInputDMY';

interface CreateCuttingModalProps {
  isOpen: boolean;
  onClose: () => void;
  preselectedOrderId?: string | null;
  preselectedOrderItemId?: string | null;
}

export const CreateCuttingModal: React.FC<CreateCuttingModalProps> = ({
  isOpen,
  onClose,
  preselectedOrderId,
  preselectedOrderItemId
}) => {
  const { orders, staff, parties, cuttings = [], partyTransactions = [], createCutting, settings } = useFactory();
  const { isLocked: isSaveLocked, runWithLock: runSaveWithLock } = useSubmitLock(2000);
  const [duplicatePrompt, setDuplicatePrompt] = useState<{ message: string } | null>(null);

  // Close on Escape key
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const [orderId, setOrderId] = useState('');
  const [orderItemId, setOrderItemId] = useState('');
  // Radio button as required by user:
  const [cuttingType, setCuttingType] = useState<CuttingType>('cutting_man');
  const [personId, setPersonId] = useState('');
  const [qty, setQty] = useState<string>('');
  const [rate, setRate] = useState<string>('');
  const [date, setDate] = useState(getTodayKarachiDate);
  const [notes, setNotes] = useState('');

  // Cutters list
  const factoryCutters = staff.filter(s => s.role === 'cutter' || s.role === 'stitcher');
  const outsideCutterMakers = parties.filter(p => p.type === 'cutter_maker' || p.type === 'supplier');

  // Sync when modal opens
  useEffect(() => {
    if (isOpen) {
      setDate(getTodayKarachiDate());
      setNotes('');

      // Choose order
      const initialOrd = preselectedOrderId 
        ? orders.find(o => o.id === preselectedOrderId) 
        : orders[0];

      if (initialOrd) {
        setOrderId(initialOrd.id);
        const itm = preselectedOrderItemId
          ? initialOrd.items.find(i => i.id === preselectedOrderItemId)
          : initialOrd.items[0];

        if (itm) {
          setOrderItemId(itm.id);
          const remainingToCut = Math.max(0, itm.qty - itm.cuttingGivenQty);
          const nextQty = remainingToCut > 0 ? remainingToCut : itm.qty;
          setQty(nextQty > 0 ? nextQty.toString() : '');
        }
      }

      // Default person
      if (cuttingType === 'cutting_man') {
        if (factoryCutters.length > 0) {
          setPersonId(factoryCutters[0].id);
          setRate(factoryCutters[0].perPairRate ? factoryCutters[0].perPairRate.toString() : '');
        } else {
          setPersonId('');
          setRate('');
        }
      } else {
        if (outsideCutterMakers.length > 0) {
          setPersonId(outsideCutterMakers[0].id);
          setRate('');
        } else {
          setPersonId('');
          setRate('');
        }
      }
    }
  }, [isOpen, preselectedOrderId, preselectedOrderItemId, orders.length]);

  // When cuttingType changes (radio button toggle), update person dropdown options
  const handleCuttingTypeChange = (type: CuttingType) => {
    setCuttingType(type);
    if (type === 'cutting_man') {
      if (factoryCutters.length > 0) {
        setPersonId(factoryCutters[0].id);
        setRate(factoryCutters[0].perPairRate ? factoryCutters[0].perPairRate.toString() : '');
      } else {
        setPersonId('');
        setRate('');
      }
    } else {
      if (outsideCutterMakers.length > 0) {
        setPersonId(outsideCutterMakers[0].id);
        setRate('');
      } else {
        setPersonId('');
        setRate('');
      }
    }
  };

  const handlePersonChange = (id: string) => {
    setPersonId(id);
    if (cuttingType === 'cutting_man') {
      const worker = factoryCutters.find(s => s.id === id);
      if (worker && worker.perPairRate) {
        setRate(worker.perPairRate.toString());
      }
    }
  };

  const selectedOrder = orders.find(o => o.id === orderId);
  const selectedItem = selectedOrder?.items.find(i => i.id === orderItemId);

  if (!isOpen) return null;

  const numQty = parseFloat(qty) || 0;
  const numRate = parseFloat(rate) || 0;
  const totalAmount = numQty * numRate;

  const executeSaveCutting = () => {
    void runSaveWithLock(() => {
      createCutting({
        orderId,
        orderItemId,
        cuttingType,
        personId,
        qty: numQty,
        rate: numRate,
        date,
        notes
      });

      onClose();
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaveLocked || !orderId || !orderItemId || !personId || numQty <= 0) return;

    const cleanDate = (date || '').slice(0, 10);
    const targetArticle = (selectedItem?.title || selectedItem?.gloveType || '').trim().toLowerCase();
    const isDuplicate = cuttings.some(c => {
      if ((c as any).isDeleted) return false;
      if ((c.date || '').slice(0, 10) !== cleanDate) return false;
      if (c.personId !== personId) return false;
      if (c.orderId !== orderId) return false;
      if (Math.abs((Number(c.qty) || 0) - numQty) >= 0.01) return false;
      if (!targetArticle) return c.orderItemId === orderItemId;
      return (c.gloveType || '').trim().toLowerCase() === targetArticle;
    });

    if (isDuplicate) {
      const personName =
        cuttingType === 'cutting_man'
          ? factoryCutters.find(s => s.id === personId)?.name
          : outsideCutterMakers.find(p => p.id === personId)?.name;
      setDuplicatePrompt({
        message: buildSameEntryMessage({
          date,
          actor: personName || 'Cutter',
          article: selectedItem?.title || selectedItem?.gloveType || 'Cutting',
          size: selectedItem?.size || 'Standard',
          qty: numQty,
          orderNo: selectedOrder?.orderNo
        })
      });
      return;
    }

    executeSaveCutting();
  };

  return (
    <div 
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto"
    >
      <div 
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden animate-in fade-in zoom-in-95 duration-150 my-auto max-h-[92vh] flex flex-col"
      >
        {/* Header */}
        <div className="px-6 py-4 bg-amber-500 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <Scissors className="w-5 h-5" />
            <div>
              <h3 className="font-bold text-lg leading-tight">Assign Cutting Job</h3>
              <p className="text-xs text-amber-100">Auto wage calculation and order progress sync</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-white/20 text-white transition cursor-pointer"
            title="Close / Back (Esc)"
            aria-label="Close / Back"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto flex-1">
          {/* Order Selection */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Select Customer Order *
            </label>
            <select
              value={orderId}
              onChange={e => {
                const nextOrdId = e.target.value;
                setOrderId(nextOrdId);
                const ord = orders.find(o => o.id === nextOrdId);
                if (ord && ord.items.length > 0) {
                  setOrderItemId(ord.items[0].id);
                  setQty(ord.items[0].qty.toString());
                }
              }}
              className="w-full px-3 py-2 text-xs font-bold rounded-xl border border-slate-300 bg-white"
            >
              {orders.length === 0 ? (
                <option value="">No customer orders found</option>
              ) : (
                orders.map(o => (
                  <option key={o.id} value={o.id}>
                    #{o.orderNo} - {o.customerName} ({o.totalQty} pairs &bull; {o.status})
                  </option>
                ))
              )}
            </select>
          </div>

          {/* Glove Item within order */}
          {selectedOrder && (
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Select Glove Item to Cut *
              </label>
              <select
                value={orderItemId}
                onChange={e => {
                  setOrderItemId(e.target.value);
                  const itm = selectedOrder.items.find(i => i.id === e.target.value);
                  if (itm) {
                    const rem = Math.max(0, itm.qty - itm.cuttingGivenQty);
                    setQty(rem > 0 ? rem.toString() : itm.qty.toString());
                  }
                }}
                className="w-full px-3 py-2 text-xs font-semibold rounded-xl border border-slate-300 bg-white"
              >
                {selectedOrder.items.map(i => (
                  <option key={i.id} value={i.id}>
                    {i.title || i.gloveType}{i.color ? ` (${i.color})` : ''} &bull; Ordered: {i.totalPairs || i.qty} pairs (Given: {i.cuttingGivenQty})
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* REQUIREMENT: Radio Button: Cutting Man (Factory) vs Cutter Maker (Outside) */}
          <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
            <label className="block text-xs font-black text-slate-800 uppercase tracking-wider">
              Cutter Assignment Type *
            </label>

            <div className="grid grid-cols-2 gap-3">
              {/* Radio 1: Cutting Man (Factory Worker) */}
              <label className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition ${
                cuttingType === 'cutting_man'
                  ? 'bg-blue-50 border-blue-500 shadow-xs'
                  : 'bg-white border-slate-200 hover:bg-slate-100'
              }`}>
                <input
                  type="radio"
                  name="cuttingType"
                  value="cutting_man"
                  checked={cuttingType === 'cutting_man'}
                  onChange={() => handleCuttingTypeChange('cutting_man')}
                  className="mt-0.5 text-blue-600 focus:ring-blue-500"
                />
                <div>
                  <span className="text-xs font-bold text-slate-900 block">
                    Cutting Man
                  </span>
                  <span className="text-[10px] text-blue-700 font-semibold block">
                    Internal Factory Worker
                  </span>
                </div>
              </label>

              {/* Radio 2: Cutter Maker (Outside Contractor) */}
              <label className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition ${
                cuttingType === 'cutter_maker'
                  ? 'bg-purple-50 border-purple-500 shadow-xs'
                  : 'bg-white border-slate-200 hover:bg-slate-100'
              }`}>
                <input
                  type="radio"
                  name="cuttingType"
                  value="cutter_maker"
                  checked={cuttingType === 'cutter_maker'}
                  onChange={() => handleCuttingTypeChange('cutter_maker')}
                  className="mt-0.5 text-purple-600 focus:ring-purple-500"
                />
                <div>
                  <span className="text-xs font-bold text-slate-900 block">
                    Cutter Maker
                  </span>
                  <span className="text-[10px] text-purple-700 font-semibold block">
                    External Contractor
                  </span>
                </div>
              </label>
            </div>
          </div>

          {/* Dynamic Dropdown List based on Radio Selection */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              {cuttingType === 'cutting_man' 
                ? 'Select Factory Cutting Worker *' 
                : 'Select Outside Cutter Maker Party *'}
            </label>

            {cuttingType === 'cutting_man' ? (
              factoryCutters.length > 0 ? (
                <select
                  value={personId}
                  onChange={e => handlePersonChange(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-semibold rounded-xl border border-slate-300 bg-white"
                >
                  {factoryCutters.map(worker => (
                    <option key={worker.id} value={worker.id}>
                      {worker.name} (Role: {worker.role} &bull; Rate: {settings.currency} {worker.perPairRate}/pair)
                    </option>
                  ))}
                </select>
              ) : (
                <div className="p-3 bg-amber-50 rounded-xl border border-amber-200 text-xs text-amber-800 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>No factory staff registered yet. Add staff under Factory Staff module.</span>
                </div>
              )
            ) : (
              outsideCutterMakers.length > 0 ? (
                <select
                  value={personId}
                  onChange={e => handlePersonChange(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-semibold rounded-xl border border-slate-300 bg-white"
                >
                  {outsideCutterMakers.map(party => {
                    const liveBal = Array.from(new Map(partyTransactions.map(t => [t.id, t])).values())
                      .filter(t => t.partyId === party.id)
                      .reduce(
                        (bal, tx) => (tx.type === 'debit' ? bal + (Number(tx.amount) || 0) : bal - (Number(tx.amount) || 0)),
                        Number(party.openingBalance) || 0
                      );
                    return (
                      <option key={party.id} value={party.id}>
                        {party.name} ({party.phone} &bull; Balance: {settings.currency} {liveBal})
                      </option>
                    );
                  })}
                </select>
              ) : (
                <div className="p-3 bg-purple-50 rounded-xl border border-purple-200 text-xs text-purple-800 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>No contract cutters found. Add a party with the type "Cutter Maker".</span>
                </div>
              )
            )}
          </div>

          {/* Qty & Wage Rate */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Cutting Quantity (Pairs) *
              </label>
              <input
                type="number"
                required
                min="1"
                placeholder="Qty"
                value={qty}
                onFocus={e => e.target.select()}
                onChange={e => setQty(e.target.value)}
                className="w-full px-3 py-2 text-sm font-black text-center rounded-xl border border-slate-300 bg-amber-50/50"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Wage Rate / Pair ({settings.currency}) *
              </label>
              <input
                type="number"
                required
                min="0"
                step="any"
                placeholder="Rate"
                value={rate}
                onFocus={e => e.target.select()}
                onChange={e => setRate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-bold text-right rounded-xl border border-slate-300"
              />
            </div>
          </div>

          {/* Date */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Assignment Date
            </label>
            <DateInputDMY
              required
              value={date}
              onChange={setDate}
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
            />
          </div>

          {/* Auto Wage Calculation Preview */}
          <div className="p-3 bg-amber-50/70 rounded-xl border border-amber-200 flex items-center justify-between text-xs">
            <div>
              <span className="font-bold text-amber-900 block">Total Wages Calculated:</span>
              <span className="text-[11px] text-amber-700">
                {cuttingType === 'cutting_man' ? 'Added to staff_ledger (Worker wages)' : 'Added to party_transactions (Payable to Cutter Maker)'}
              </span>
            </div>
            <span className="text-base font-black text-amber-900">
              {formatCurrency(totalAmount, settings.currency)}
            </span>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Instructions / Notes
            </label>
            <input
              type="text"
              placeholder="Pattern details, thread color, leather thickness..."
              value={notes}
              onChange={e => setNotes(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
            />
          </div>

          <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-100 transition cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Cancel / Back</span>
            </button>
            <button
              type="submit"
              disabled={isSaveLocked || !personId || numQty <= 0}
              className="px-5 py-2 rounded-xl text-sm font-bold bg-amber-500 hover:bg-amber-600 disabled:opacity-60 text-white shadow-sm transition active:scale-95 flex items-center gap-1.5 cursor-pointer"
            >
              <Scissors className="w-4 h-4" />
              <span>{isSaveLocked ? 'Saving...' : 'Confirm & Assign Cutting'}</span>
            </button>
          </div>
        </form>
      </div>
      <DuplicateConfirmModal
        isOpen={Boolean(duplicatePrompt)}
        title="Duplicate Entry Warning"
        message={duplicatePrompt?.message || ''}
        confirmLabel="Yes, Add Again"
        cancelLabel="No, Cancel"
        isBusy={isSaveLocked}
        onConfirmYes={() => {
          setDuplicatePrompt(null);
          executeSaveCutting();
        }}
        onCancelNo={() => setDuplicatePrompt(null)}
      />
    </div>
  );
};
