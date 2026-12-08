import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Lock, X } from 'lucide-react';

interface ForceCloseOrderModalProps {
  isOpen: boolean;
  orderNo: string;
  customerName: string;
  orderedPairs: number;
  cuttingReceivedPairs: number;
  deliveredPairs: number;
  billedPairs: number;
  cuttingStockPairs: number;
  isCuttingDone: boolean;
  isDeliveredDone: boolean;
  isBillDone: boolean;
  isBusy?: boolean;
  onClose: () => void;
  onConfirmForceClose: (reason: string, closedRemainingPairs?: number) => Promise<void>;
}

const FORCE_CLOSE_REASONS = [
  'Customer Cancelled',
  'Stock Transferred to New Order',
  'Partial Delivery Accepted',
  'Other'
] as const;

export const ForceCloseOrderModal: React.FC<ForceCloseOrderModalProps> = ({
  isOpen,
  orderNo,
  customerName,
  orderedPairs,
  cuttingReceivedPairs,
  deliveredPairs,
  billedPairs,
  cuttingStockPairs,
  isCuttingDone,
  isDeliveredDone,
  isBillDone,
  isBusy = false,
  onClose,
  onConfirmForceClose
}) => {
  const [step, setStep] = useState<'choice' | 'confirm'>('choice');
  const [reasonSelect, setReasonSelect] = useState<string>('Customer Cancelled');
  const [customReason, setCustomReason] = useState<string>('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setStep('choice');
      setReasonSelect('Customer Cancelled');
      setCustomReason('');
      setIsSaving(false);
    }
  }, [isOpen, orderNo]);

  if (!isOpen) return null;

  const cuttingRemainingPairs = Math.max(0, orderedPairs - cuttingReceivedPairs);
  const deliveryRemainingPairs = Math.max(0, orderedPairs - deliveredPairs);
  const billRemainingPairs = Math.max(0, deliveredPairs - billedPairs);
  const busy = isSaving || isBusy;

  const handleConfirm = async () => {
    if (busy) return;
    const finalReason =
      reasonSelect === 'Other'
        ? customReason.trim() || 'Other'
        : customReason.trim()
          ? `${reasonSelect} - ${customReason.trim()}`
          : reasonSelect;
    setIsSaving(true);
    try {
      await onConfirmForceClose(finalReason, deliveryRemainingPairs);
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      onClick={e => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
      className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
    >
      <div
        onClick={e => e.stopPropagation()}
        className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden border border-slate-200 animate-in fade-in zoom-in-95 duration-150"
      >
        <div className={`px-5 py-4 text-white flex items-center justify-between ${step === 'confirm' ? 'bg-rose-700' : 'bg-amber-600'}`}>
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="w-5 h-5 shrink-0" />
            <h3 className="font-black text-sm sm:text-base">
              {step === 'choice'
                ? 'Order Not Fully Complete - How do you want to Close?'
                : `Confirm Force Close — ${orderNo}`}
            </h3>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-white/20 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {step === 'choice' ? (
          <div className="p-5 space-y-4 text-xs sm:text-sm">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
              <div>
                <div className="font-black text-slate-900">{orderNo}</div>
                <div className="text-xs text-slate-500">{customerName}</div>
              </div>
              <div className="text-right font-mono font-bold text-blue-700">
                Order: {orderedPairs.toLocaleString()} Pairs
              </div>
            </div>

            <div className="space-y-2">
              <div
                className={`p-3 rounded-xl border flex items-center justify-between gap-2 ${
                  isCuttingDone
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-amber-50 border-amber-200 text-amber-950'
                }`}
              >
                <div className="font-bold flex items-center gap-1.5">
                  {isCuttingDone ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-amber-600" />
                  )}
                  <span>Cutting: {isCuttingDone ? 'Done' : 'Pending'}</span>
                </div>
                <span className="font-mono font-bold">
                  Remaining: {cuttingRemainingPairs.toLocaleString()} Pairs
                </span>
              </div>

              <div
                className={`p-3 rounded-xl border flex items-center justify-between gap-2 ${
                  isDeliveredDone
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-amber-50 border-amber-200 text-amber-950'
                }`}
              >
                <div className="font-bold flex items-center gap-1.5">
                  {isDeliveredDone ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-amber-600" />
                  )}
                  <span>Delivery: {isDeliveredDone ? 'Done' : 'Pending'}</span>
                </div>
                <span className="font-mono font-bold">
                  Remaining: {deliveryRemainingPairs.toLocaleString()} Pairs
                </span>
              </div>

              <div
                className={`p-3 rounded-xl border flex items-center justify-between gap-2 ${
                  isBillDone
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-amber-50 border-amber-200 text-amber-950'
                }`}
              >
                <div className="font-bold flex items-center gap-1.5">
                  {isBillDone ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-amber-600" />
                  )}
                  <span>Bill: {isBillDone ? 'Done' : 'Pending'}</span>
                </div>
                <span className="font-mono font-bold">
                  Remaining: {billRemainingPairs.toLocaleString()} Pairs
                </span>
              </div>
            </div>

            {cuttingStockPairs > 0 && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-xs font-bold flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>
                  Cutting Stock {cuttingStockPairs.toLocaleString()} Pairs still remains. Transfer it first or it will be marked as Closed Stock.
                </span>
              </div>
            )}

            <div className="pt-2 border-t border-slate-100 flex flex-wrap justify-end gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 text-xs font-bold cursor-pointer"
              >
                Go Back &amp; Complete Steps
              </button>
              <button
                type="button"
                onClick={() => setStep('confirm')}
                className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black shadow-sm flex items-center gap-1.5 cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Close Anyway - Force Close</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="p-5 space-y-4 text-xs sm:text-sm">
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-950 text-xs leading-relaxed font-semibold">
              Are you sure? You are closing <strong>{orderNo}</strong> without completing Cutting / Delivery / Bill. After this, no more Delivery / Gate Pass / Bill can be made from this Order. This action will be saved in Order History.
            </div>

            {cuttingStockPairs > 0 && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs font-bold">
                Cutting Stock {cuttingStockPairs.toLocaleString()} Pairs still remains. Transfer it first or it will be marked as Closed Stock.
              </div>
            )}

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Force Close Reason *
                </label>
                <select
                  value={reasonSelect}
                  onChange={e => setReasonSelect(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold bg-white"
                >
                  {FORCE_CLOSE_REASONS.map(r => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Note / Remarks {reasonSelect === 'Other' ? '*' : '(Optional)'}
                </label>
                <input
                  type="text"
                  value={customReason}
                  onChange={e => setCustomReason(e.target.value)}
                  placeholder="Enter details for Order History audit log..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                />
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100 flex justify-end gap-2.5">
              <button
                type="button"
                disabled={busy}
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy || (reasonSelect === 'Other' && !customReason.trim())}
                onClick={() => void handleConfirm()}
                className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:bg-slate-300 text-white text-xs font-black cursor-pointer"
              >
                {busy ? 'Closing...' : 'Yes, Force Close'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
