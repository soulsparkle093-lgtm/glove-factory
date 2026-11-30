import React, { useEffect } from 'react';
import { AlertTriangle, CheckCircle2, XCircle, X } from 'lucide-react';

export interface ExtraDeliveryLineBreakdown {
  article: string;
  size: string;
  orderedQty: number;
  deliveringTotalQty: number;
  thisDeliveryQty: number;
  extraQty: number;
}

interface ExtraDeliveryConfirmModalProps {
  isOpen: boolean;
  orderedQty: number;
  deliveringQty: number;
  extraQty: number;
  breakdown?: ExtraDeliveryLineBreakdown[];
  isSubmitting?: boolean;
  onConfirmYes: () => void;
  onCancelNo: () => void;
}

export const ExtraDeliveryConfirmModal: React.FC<ExtraDeliveryConfirmModalProps> = ({
  isOpen,
  orderedQty,
  deliveringQty,
  extraQty,
  breakdown = [],
  isSubmitting = false,
  onConfirmYes,
  onCancelNo
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) onCancelNo();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isOpen, isSubmitting, onCancelNo]);

  if (!isOpen) return null;

  return (
    <div
      onClick={e => {
        if (e.target === e.currentTarget && !isSubmitting) onCancelNo();
      }}
      className="fixed inset-0 z-[125] flex items-center justify-center bg-slate-900/65 p-4 backdrop-blur-xs"
    >
      <div
        onClick={e => e.stopPropagation()}
        className="w-full max-w-lg rounded-2xl border border-amber-300 bg-white shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150"
      >
        <div className="flex items-center justify-between border-b border-amber-200 bg-amber-50 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700 border border-amber-300">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-black text-amber-950">Extra Deliver Kar Rahi Hain?</h3>
              <p className="text-xs font-semibold text-amber-800">
                Delivery quantity order limit se zyada hai
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onCancelNo}
            className="rounded-lg p-1.5 text-amber-700 hover:bg-amber-100 cursor-pointer disabled:opacity-50"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="grid grid-cols-3 gap-2.5 text-center">
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Ordered
              </span>
              <span className="mt-1 block font-mono text-base font-black text-slate-900 tabular-nums">
                {orderedQty.toLocaleString()}
              </span>
            </div>
            <div className="rounded-xl border border-blue-200 bg-blue-50 px-3 py-2.5">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-blue-700">
                Deliver Kar Rahi Hain
              </span>
              <span className="mt-1 block font-mono text-base font-black text-blue-900 tabular-nums">
                {deliveringQty.toLocaleString()}
              </span>
            </div>
            <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-amber-800">
                Extra
              </span>
              <span className="mt-1 block font-mono text-base font-black text-amber-900 tabular-nums">
                +{extraQty.toLocaleString()}
              </span>
            </div>
          </div>

          {breakdown.length > 0 && (
            <div className="max-h-40 overflow-y-auto rounded-xl border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-100 text-[10px] font-black uppercase text-slate-600">
                  <tr>
                    <th className="px-3 py-2">Article / Size</th>
                    <th className="px-3 py-2 text-right">Ordered</th>
                    <th className="px-3 py-2 text-right">Total Del</th>
                    <th className="px-3 py-2 text-right text-amber-800">Extra</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {breakdown.map((line, i) => (
                    <tr key={`${line.article}-${line.size}-${i}`} className="bg-white">
                      <td className="px-3 py-1.5 font-bold text-slate-800">
                        {line.article} · Size {line.size}
                      </td>
                      <td className="px-3 py-1.5 text-right font-mono tabular-nums text-slate-600">
                        {line.orderedQty.toLocaleString()}
                      </td>
                      <td className="px-3 py-1.5 text-right font-mono tabular-nums font-bold text-blue-700">
                        {line.deliveringTotalQty.toLocaleString()}
                      </td>
                      <td className="px-3 py-1.5 text-right font-mono tabular-nums font-black text-amber-800">
                        +{line.extraQty.toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <p className="text-xs text-slate-600 leading-relaxed">
            Agar aap <strong>YES</strong> karein gi to Extra Pairs Stock me se minus hon ge aur Order ki <strong>Ordered Qty</strong> change nahi hogi. Agar <strong>NO</strong> karein gi to aap wapis entry change kar sakti hain.
          </p>

          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pt-2 border-t border-slate-100">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onCancelNo}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-black text-rose-700 hover:bg-rose-100 cursor-pointer disabled:opacity-50"
            >
              <XCircle className="h-4 w-4" />
              <span>NO - Extra Deliver Nahi Karna</span>
            </button>
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onConfirmYes}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-black text-white shadow-sm hover:bg-emerald-700 cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>{isSubmitting ? 'Delivering...' : 'YES - Extra Deliver Karein'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
