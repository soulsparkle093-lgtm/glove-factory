import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRightLeft, X, AlertCircle, PackageCheck } from 'lucide-react';
import { ExportBill } from '../../types/factory';
import { useFactory } from '../../context/FactoryContext';

interface MoveBillToOrderModalProps {
  isOpen: boolean;
  bill: ExportBill | null;
  onClose: () => void;
  onMoved?: (updatedBill: ExportBill) => void;
  hideAmount?: boolean;
}

export const MoveBillToOrderModal: React.FC<MoveBillToOrderModalProps> = ({
  isOpen,
  bill,
  onClose,
  onMoved,
  hideAmount = false
}) => {
  const { orders, parties, moveExportBillToOrder, showToast } = useFactory();
  const [selectedCustomer, setSelectedCustomer] = useState('');
  const [selectedOrderId, setSelectedOrderId] = useState('');
  const [reason, setReason] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const norm = (s: string) => (s || '').trim().toLowerCase();

  const availableOrders = useMemo(() => {
    if (!bill) return [];
    return orders
      .filter(o => o.id !== bill.orderId)
      .sort((a, b) => (b.orderDate || b.createdAt || '').localeCompare(a.orderDate || a.createdAt || ''));
  }, [orders, bill]);

  const customerNames = useMemo(() => {
    const map = new Map<string, string>();
    availableOrders.forEach(o => {
      const c = (o.customerName || '').trim();
      if (c && !map.has(norm(c))) {
        map.set(norm(c), c);
      }
    });
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [availableOrders]);

  const filteredOrders = useMemo(() => {
    if (!selectedCustomer) return [];
    return availableOrders.filter(o => norm(o.customerName) === norm(selectedCustomer));
  }, [availableOrders, selectedCustomer]);

  useEffect(() => {
    if (isOpen && bill) {
      const preferred =
        customerNames.find(c => norm(c) !== norm(bill.companyName || '')) ||
        customerNames[0] ||
        '';
      setSelectedCustomer(preferred);
      setReason('');
    }
  }, [isOpen, bill, customerNames]);

  useEffect(() => {
    if (filteredOrders.length > 0) {
      if (!filteredOrders.some(o => o.id === selectedOrderId)) {
        setSelectedOrderId(filteredOrders[0].id);
      }
    } else {
      setSelectedOrderId('');
    }
  }, [filteredOrders, selectedOrderId]);

  if (!isOpen || !bill) return null;

  const targetOrder = orders.find(o => o.id === selectedOrderId);
  const billScope = bill.ledgerScope === 'local' ? 'local' : 'export';
  const matchedTargetParty = selectedCustomer
    ? parties.find(p => norm(p.name) === norm(selectedCustomer) && (p.ledgerScope || 'export') === billScope) ||
      parties.find(p => norm(p.name) === norm(selectedCustomer))
    : undefined;

  const handleConfirmMove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCustomer || !targetOrder) {
      showToast('Please select a Customer and Target Order.', 'error');
      return;
    }
    setIsSubmitting(true);
    try {
      const updated = await moveExportBillToOrder({
        billId: bill.id,
        targetPartyId: matchedTargetParty?.id,
        targetCustomerName: selectedCustomer,
        targetOrderId: targetOrder.id,
        targetOrderNo: targetOrder.orderNo || '',
        reason: reason.trim()
      });
      if (onMoved) onMoved(updated);
      onClose();
    } catch (err: any) {
      showToast(err?.message || 'Could not move bill.', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        <div className="px-5 py-4 bg-indigo-50 border-b border-indigo-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-sm">
              <ArrowRightLeft className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-black text-slate-900 uppercase tracking-tight">
                Move Bill To Another Order
              </h3>
              <p className="text-[11px] font-bold text-indigo-700">
                Bill {bill.billNo} • {Number(bill.totalPairs || 0).toLocaleString()} Pairs
                {hideAmount ? '' : ` • Rs. ${Number(bill.billAmount || 0).toLocaleString()}`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-white transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleConfirmMove} className="p-5 space-y-4">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs space-y-1">
            <p className="font-bold text-slate-500 uppercase text-[10px]">Current Assignment</p>
            <p className="font-black text-slate-900">
              {bill.companyName || 'Unassigned'}{' '}
              <span className="text-indigo-700 font-bold">
                {bill.orderNo ? `• ${bill.orderNo}` : '• Direct / No Order'}
              </span>
            </p>
          </div>

          {customerNames.length === 0 ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>No other Customer Orders are available to move this bill to.</span>
            </div>
          ) : (
            <>
              <div>
                <label className="block text-[11px] font-black uppercase text-slate-600 mb-1">
                  Select New Customer *
                </label>
                <select
                  value={selectedCustomer}
                  onChange={e => setSelectedCustomer(e.target.value)}
                  required
                  className="w-full px-3 py-2.5 text-sm font-bold text-slate-900 bg-white border border-slate-300 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none"
                >
                  {customerNames.map(c => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-black uppercase text-slate-600 mb-1">
                  Select New Order *
                </label>
                <select
                  value={selectedOrderId}
                  onChange={e => setSelectedOrderId(e.target.value)}
                  required
                  className="w-full px-3 py-2.5 text-sm font-bold text-slate-900 bg-white border border-slate-300 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none"
                >
                  {filteredOrders.map(ord => {
                    const artLabels = Array.from(
                      new Set((ord.items || []).map(i => i.title || i.gloveType || i.article).filter(Boolean))
                    ).join(', ');
                    return (
                      <option key={ord.id} value={ord.id}>
                        {ord.orderNo || ord.id} — {artLabels || 'Order'} ({Number(ord.totalPairs || ord.totalQty || 0).toLocaleString()} Pairs • {ord.orderDate})
                      </option>
                    );
                  })}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-black uppercase text-slate-600 mb-1">
                  Reason (Optional)
                </label>
                <input
                  type="text"
                  value={reason}
                  onChange={e => setReason(e.target.value)}
                  placeholder="e.g. Wrong Customer Entry"
                  className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              </div>

              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-[11px] text-emerald-900 flex items-start gap-2">
                <PackageCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                <span>
                  Bill <strong>{bill.billNo}</strong>, matching delivery pairs, and Ledger account balance will transfer cleanly to{' '}
                  <strong>{selectedCustomer}</strong> ({targetOrder?.orderNo || 'selected order'}) without double-counting stock.
                </span>
              </div>
            </>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-200 bg-slate-100 text-xs font-bold text-slate-700 hover:bg-slate-200 transition"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !targetOrder}
              className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-black hover:bg-indigo-700 disabled:opacity-50 transition flex items-center gap-1.5 shadow-sm"
            >
              <ArrowRightLeft className="w-3.5 h-3.5" />
              {isSubmitting ? 'Moving...' : 'Confirm Move'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
