import React, { useState } from 'react';
import { Receipt, Search, Plus, Printer, Trash2, ArrowDownLeft, Clock, AlertCircle } from 'lucide-react';
import { useFactory } from '../context/FactoryContext';
import { formatCurrency, formatDate } from '../utils/factoryFormatters';
import { SaleInvoice } from '../types/factory';
import { PrintInvoiceModal } from '../components/sales/PrintInvoiceModal';
import { DragScrollDiv } from '../hooks/useDragToScroll';
import { BulkDeleteBar } from '../components/common/BulkDeleteControls';
import { AdminDeleteCodeModal } from '../components/common/AdminDeleteCodeModal';

interface SalesPageProps {
  onOpenCreateInvoice: () => void;
}

export const SalesPage: React.FC<SalesPageProps> = ({ onOpenCreateInvoice }) => {
  const { 
    invoices, 
    deleteSaleInvoice, 
    selectedInvoiceId, 
    setSelectedInvoiceId, 
    requestBillUnlock,
    settings,
    canDeleteRecords,
    showToast
  } = useFactory();

  const [search, setSearch] = useState('');
  const [invoiceToDelete, setInvoiceToDelete] = useState<SaleInvoice | null>(null);
  const [selectedInvoiceIds, setSelectedInvoiceIds] = useState<string[]>([]);
  const [isBulkDeleteOpen, setIsBulkDeleteOpen] = useState(false);

  const [isDeleting, setIsDeleting] = useState(false);

  const totalSales = invoices.reduce((s, i) => s + i.grandTotal, 0);
  const totalPaid = invoices.reduce((s, i) => s + i.paidAmount, 0);
  const totalPending = invoices.reduce((s, i) => s + i.remaining, 0);

  const filteredInvoices = invoices.filter(inv => {
    if (search.trim()) {
      const q = search.toLowerCase();
      return inv.invoiceNo.toLowerCase().includes(q) || 
             inv.customerName.toLowerCase().includes(q) || 
             inv.orderNo.toLowerCase().includes(q);
    }
    return true;
  });

  const activeInvoiceForPrint = invoices.find(i => i.id === selectedInvoiceId);

  const handleDelete = async () => {
    if (!invoiceToDelete || isDeleting) return;
    setIsDeleting(true);
    try {
      await deleteSaleInvoice(invoiceToDelete.id);
      setInvoiceToDelete(null);
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-4 sm:space-y-6 w-full min-w-0">
      {/* Top Metrics Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-4">
        <div className="bg-white rounded-2xl p-3.5 sm:p-5 border border-blue-100 shadow-xs min-w-0">
          <span className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-blue-700 block truncate">Total Invoiced Sales</span>
          <div className="text-lg sm:text-2xl font-black text-slate-900 mt-1 truncate">{formatCurrency(totalSales, settings.currency)}</div>
          <p className="text-[11px] sm:text-xs text-slate-500 mt-1 truncate">{invoices.length} invoices</p>
        </div>

        <div className="bg-white rounded-2xl p-3.5 sm:p-5 border border-emerald-100 shadow-xs min-w-0">
          <span className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-emerald-700 block truncate">Cash &amp; Bank Received</span>
          <div className="text-lg sm:text-2xl font-black text-emerald-600 mt-1 truncate">{formatCurrency(totalPaid, settings.currency)}</div>
          <p className="text-[11px] sm:text-xs text-slate-500 mt-1 truncate">Cleared revenue</p>
        </div>

        <div className="col-span-2 sm:col-span-1 bg-white rounded-2xl p-3.5 sm:p-5 border border-rose-100 shadow-xs min-w-0">
          <span className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-rose-700 block truncate">Outstanding Credit Due</span>
          <div className="text-lg sm:text-2xl font-black text-rose-600 mt-1 truncate">{formatCurrency(totalPending, settings.currency)}</div>
          <p className="text-[11px] sm:text-xs text-slate-500 mt-1 truncate">Customer ledger balance</p>
        </div>
      </div>

      {/* Main Table Card */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-3.5 sm:p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="font-bold text-slate-900 text-base sm:text-lg">Sale Bills &amp; Invoices</h3>
            <p className="text-xs text-slate-500">Auto stock deduction on every bill with customer ledger posting</p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 sm:gap-3">
            <div className="relative w-full sm:w-56">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Search invoice #, customer..."
                value={search}
                onChange={e => setSearch(e.target.value)}
                className="w-full pl-9 pr-3 py-1.5 text-xs sm:text-sm rounded-xl border border-slate-300"
              />
            </div>

            <button
              onClick={onOpenCreateInvoice}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs sm:text-sm font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-sm transition active:scale-95 cursor-pointer shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Create Sale Bill</span>
            </button>
          </div>
        </div>

        {/* Delete Confirmation */}
        {invoiceToDelete && (
          <div className="p-3.5 sm:p-4 bg-rose-50 border-b border-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-rose-900">
            <div className="flex items-start sm:items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5 sm:mt-0" />
              <span>
                Invoice #{invoiceToDelete.invoiceNo}: Are you sure you want to permanently delete this? Sold pairs will return to inventory stock automatically.
              </span>
            </div>
            <div className="flex items-center justify-end gap-2 shrink-0">
              <button
                onClick={() => setInvoiceToDelete(null)}
                disabled={isDeleting}
                className="px-3 py-1.5 rounded bg-white border border-slate-300 font-semibold cursor-pointer"
              >
                No
              </button>
              <button
                onClick={handleDelete}
                disabled={isDeleting}
                className="px-3 py-1.5 rounded bg-rose-600 text-white font-semibold hover:bg-rose-700 cursor-pointer disabled:opacity-50"
              >
                {isDeleting ? 'Deleting...' : 'Yes'}
              </button>
            </div>
          </div>
        )}

        {filteredInvoices.length === 0 ? (
          <div className="py-16 text-center text-slate-400 text-sm">
            <Receipt className="w-10 h-10 text-slate-300 mx-auto mb-2" />
            <p>No sale invoices found.</p>
            <button
              onClick={onOpenCreateInvoice}
              className="mt-3 text-xs font-bold text-blue-600 hover:underline cursor-pointer"
            >
              + Generate your first sale bill
            </button>
          </div>
        ) : (
          <>
            <div className="p-3 sm:px-5 border-b border-slate-100">
              <BulkDeleteBar
                selectedCount={filteredInvoices.filter(i => selectedInvoiceIds.includes(i.id)).length}
                totalCount={filteredInvoices.length}
                allSelected={
                  filteredInvoices.length > 0 &&
                  filteredInvoices.every(i => selectedInvoiceIds.includes(i.id))
                }
                onToggleSelectAll={() => {
                  const ids = filteredInvoices.map(i => i.id);
                  const allSel = ids.every(id => selectedInvoiceIds.includes(id));
                  setSelectedInvoiceIds(allSel ? [] : ids);
                }}
                onClearSelection={() => setSelectedInvoiceIds([])}
                onDeleteSelected={() => setIsBulkDeleteOpen(true)}
                itemLabel="invoices"
              />
            </div>
            {/* Mobile Card List (<= 768px) */}
            <div className="erp-mobile-only divide-y divide-slate-200 bg-white">
              {filteredInvoices.map(inv => {
                const totalPairs = inv.items.reduce((s, i) => s + i.qty, 0);
                return (
                  <div key={`${inv.id}-mob`} className="p-3.5 bg-white space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <input
                            type="checkbox"
                            checked={selectedInvoiceIds.includes(inv.id)}
                            onChange={() =>
                              setSelectedInvoiceIds(prev =>
                                prev.includes(inv.id) ? prev.filter(x => x !== inv.id) : [...prev, inv.id]
                              )
                            }
                            aria-label={`Select invoice ${inv.invoiceNo}`}
                            className="h-4 w-4 rounded border-slate-300 text-rose-600 focus:ring-rose-500 cursor-pointer"
                          />
                          <span className="font-mono font-bold text-blue-700 text-xs">{inv.invoiceNo}</span>
                          <span className="text-[11px] font-mono text-slate-500">&bull; #{inv.orderNo}</span>
                        </div>
                        <div className="text-[14px] font-bold text-slate-900 mt-0.5 erp-wrap-text">{inv.customerName}</div>
                        <div className="text-[11px] text-slate-500">{formatDate(inv.date)} &bull; {totalPairs} pairs</div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-[15px] font-black text-slate-900">
                          {formatCurrency(inv.grandTotal, settings.currency)}
                        </div>
                        <span className={`inline-block mt-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          inv.paymentStatus === 'paid' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                        }`}>
                          {inv.paymentStatus}
                        </span>
                      </div>
                    </div>

                    <div className="text-[11px] text-slate-500 erp-wrap-text">
                      {inv.items.map(i => `${i.qty}x ${i.gloveType}`).join(', ')}
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-100">
                      <div className="text-[11px] font-bold space-x-2">
                        <span className="text-emerald-600">Paid: {formatCurrency(inv.paidAmount, settings.currency)}</span>
                        {inv.remaining > 0 && (
                          <span className="text-rose-600">Due: {formatCurrency(inv.remaining, settings.currency)}</span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          onClick={() => requestBillUnlock(() => setSelectedInvoiceId(inv.id))}
                          title="Print Invoice"
                          aria-label="Print Invoice"
                          className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 cursor-pointer"
                        >
                          <Printer className="w-4 h-4" />
                        </button>
                        {canDeleteRecords && (
                          <button
                            onClick={() => setInvoiceToDelete(inv)}
                            className="p-1.5 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100 cursor-pointer"
                            title="Delete Invoice"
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
                    <th className="py-3 px-3 text-center w-10">
                      <input
                        type="checkbox"
                        checked={
                          filteredInvoices.length > 0 &&
                          filteredInvoices.every(i => selectedInvoiceIds.includes(i.id))
                        }
                        onChange={() => {
                          const ids = filteredInvoices.map(i => i.id);
                          const allSel = ids.every(id => selectedInvoiceIds.includes(id));
                          setSelectedInvoiceIds(allSel ? [] : ids);
                        }}
                        aria-label="Select all invoices"
                        className="h-4 w-4 rounded border-slate-300 text-rose-600 focus:ring-rose-500 cursor-pointer"
                      />
                    </th>
                    <th className="py-3 px-4">Invoice #</th>
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Customer</th>
                    <th className="py-3 px-4">Order Ref</th>
                    <th className="py-3 px-4">Items Summary</th>
                    <th className="py-3 px-4 text-right">Grand Total</th>
                    <th className="py-3 px-4 text-right">Paid / Due</th>
                    <th className="py-3 px-4 text-center">Status</th>
                    <th className="py-3 px-4 text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredInvoices.map(inv => (
                    <tr key={inv.id} className="hover:bg-slate-50/70 transition">
                      <td className="py-3.5 px-3 text-center">
                        <input
                          type="checkbox"
                          checked={selectedInvoiceIds.includes(inv.id)}
                          onChange={() =>
                            setSelectedInvoiceIds(prev =>
                              prev.includes(inv.id) ? prev.filter(x => x !== inv.id) : [...prev, inv.id]
                            )
                          }
                          aria-label={`Select invoice ${inv.invoiceNo}`}
                          className="h-4 w-4 rounded border-slate-300 text-rose-600 focus:ring-rose-500 cursor-pointer"
                        />
                      </td>
                      <td className="py-3.5 px-4 font-mono font-bold text-blue-700">
                        {inv.invoiceNo}
                      </td>
                      <td className="py-3.5 px-4 text-slate-600 whitespace-nowrap">
                        {formatDate(inv.date)}
                      </td>
                      <td className="py-3.5 px-4 font-bold text-slate-900">
                        {inv.customerName}
                      </td>
                      <td className="py-3.5 px-4 font-mono font-semibold text-slate-600">
                        #{inv.orderNo}
                      </td>
                      <td className="py-3.5 px-4 text-slate-600">
                        <span className="font-bold text-slate-800">{inv.items.reduce((s, i) => s + i.qty, 0)} pairs</span>
                        <div className="text-[10px] text-slate-400 truncate max-w-xs">
                          {inv.items.map(i => `${i.qty}x ${i.gloveType}`).join(', ')}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-right font-black text-slate-900">
                        {formatCurrency(inv.grandTotal, settings.currency)}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="text-emerald-600 font-bold text-xs">
                          Paid: {formatCurrency(inv.paidAmount, settings.currency)}
                        </div>
                        {inv.remaining > 0 && (
                          <div className="text-rose-600 font-bold text-xs mt-0.5">
                            Due: {formatCurrency(inv.remaining, settings.currency)}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          inv.paymentStatus === 'paid' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                        }`}>
                          {inv.paymentStatus}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            onClick={() => requestBillUnlock(() => setSelectedInvoiceId(inv.id))}
                            title="Print Invoice"
                            aria-label="Print Invoice"
                            className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 transition cursor-pointer"
                          >
                            <Printer className="w-4 h-4" />
                          </button>
                          {canDeleteRecords && (
                            <button
                              onClick={() => setInvoiceToDelete(inv)}
                              className="p-1 rounded text-slate-400 hover:text-rose-600 cursor-pointer"
                              title="Delete Invoice"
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

      {activeInvoiceForPrint && (
        <PrintInvoiceModal
          invoice={activeInvoiceForPrint}
          onClose={() => setSelectedInvoiceId(null)}
        />
      )}

      <AdminDeleteCodeModal
        isOpen={isBulkDeleteOpen}
        title="Delete Selected Items?"
        itemLabel={`${selectedInvoiceIds.length} Selected Invoice${selectedInvoiceIds.length === 1 ? '' : 's'}`}
        description={`You have selected ${selectedInvoiceIds.length} items. Are you sure you want to delete them?`}
        confirmButtonLabel={`Delete Selected (${selectedInvoiceIds.length})`}
        onClose={() => setIsBulkDeleteOpen(false)}
        onConfirm={async () => {
          const toDelete = [...selectedInvoiceIds];
          for (const id of toDelete) {
            await deleteSaleInvoice(id);
          }
          setSelectedInvoiceIds([]);
          setIsBulkDeleteOpen(false);
          showToast(`${toDelete.length} Items Deleted Successfully`);
        }}
      />
    </div>
  );
};
