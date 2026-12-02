import React, { useState } from 'react';
import { BarChart3, Printer, Download, TrendingUp, TrendingDown, FileText, Boxes, Users } from 'lucide-react';
import { useFactory } from '../context/FactoryContext';
import { formatCurrency, formatDate } from '../utils/factoryFormatters';
import { DragScrollDiv } from '../hooks/useDragToScroll';

export const ReportsPage: React.FC = () => {
  const { 
    orders, 
    cuttingEntries = [], 
    deletedCuttingIdsList = [],
    products, 
    invoices, 
    purchases, 
    expenses, 
    staffLedger, 
    settings 
  } = useFactory();

  const [activeTab, setActiveTab] = useState<'pnl' | 'production' | 'stock' | 'labor'>('pnl');

  // P&L Calculations (Single Source of Truth: earned credit wages only, never debit payments)
  const totalSalesRevenue = invoices.reduce((s, i) => s + i.grandTotal, 0);
  const totalRawLeatherPurchases = purchases.reduce((s, p) => s + p.total, 0);
  const totalCuttingWages = staffLedger
    .filter(sl => sl.type === 'credit')
    .reduce((s, sl) => s + sl.amount, 0);
  const grossProfit = totalSalesRevenue - (totalRawLeatherPurchases + totalCuttingWages);
  const totalOperatingExpenses = expenses.reduce((s, e) => s + e.amount, 0);
  const netProfit = grossProfit - totalOperatingExpenses;

  // Production Metrics
  const totalOrderedPairs = orders.reduce((s, o) => s + o.totalQty, 0);
  const deletedCuttingIdSet = new Set(deletedCuttingIdsList);
  const totalReceivedPairs = cuttingEntries
    .filter(e => !e.isDeleted && !deletedCuttingIdSet.has(e.id) && (e.type === 'RECEIVE' || e.type === 'RETURN'))
    .reduce((s, e) => {
      const q = Math.abs(Number(e.pairs ?? e.totalQty) || 0);
      return s + (e.type === 'RETURN' ? -q : q);
    }, 0);
  const totalBilledPairs = invoices.reduce((s, inv) => s + inv.items.reduce((sum, itm) => sum + itm.qty, 0), 0);

  // Stock
  const totalReadyStock = products.reduce((s, p) => s + p.currentStock, 0);
  const stockCostVal = products.reduce((s, p) => s + (p.currentStock * p.purchasePrice), 0);
  const stockSaleVal = products.reduce((s, p) => s + (p.currentStock * p.salePrice), 0);

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="space-y-4 sm:space-y-6 max-w-7xl mx-auto">
      {/* Top Banner and Navigation */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
        <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl overflow-x-auto max-w-full">
          <button
            onClick={() => setActiveTab('pnl')}
            className={`px-3 sm:px-4 py-2 rounded-lg text-xs font-bold transition whitespace-nowrap cursor-pointer ${
              activeTab === 'pnl' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'
            }`}
          >
            Factory Profit &amp; Loss
          </button>
          <button
            onClick={() => setActiveTab('production')}
            className={`px-3 sm:px-4 py-2 rounded-lg text-xs font-bold transition whitespace-nowrap cursor-pointer ${
              activeTab === 'production' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'
            }`}
          >
            Production Tracker
          </button>
          <button
            onClick={() => setActiveTab('stock')}
            className={`px-3 sm:px-4 py-2 rounded-lg text-xs font-bold transition whitespace-nowrap cursor-pointer ${
              activeTab === 'stock' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'
            }`}
          >
            Finished Stock Valuation
          </button>
          <button
            onClick={() => setActiveTab('labor')}
            className={`px-3 sm:px-4 py-2 rounded-lg text-xs font-bold transition whitespace-nowrap cursor-pointer ${
              activeTab === 'labor' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'
            }`}
          >
            Cutting Labor &amp; Wages
          </button>
        </div>

        <button
          onClick={handlePrint}
          className="w-full sm:w-auto px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm transition active:scale-95 shrink-0 cursor-pointer"
        >
          <Printer className="w-4 h-4" />
          <span>Print Financial Report</span>
        </button>
      </div>

      {/* TAB 1: P&L */}
      {activeTab === 'pnl' && (
        <div className="space-y-4 sm:space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
            <div className="bg-white p-3.5 sm:p-5 rounded-2xl border border-blue-100 shadow-xs min-w-0">
              <span className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-blue-700 block truncate">Gross Sales Turnover</span>
              <div className="text-lg sm:text-2xl font-black text-slate-900 mt-1 truncate">{formatCurrency(totalSalesRevenue, settings.currency)}</div>
              <p className="text-[11px] sm:text-xs text-slate-500 mt-1 truncate">{invoices.length} invoices delivered</p>
            </div>

            <div className="bg-white p-3.5 sm:p-5 rounded-2xl border border-slate-200 shadow-xs min-w-0">
              <span className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-slate-600 block truncate">Direct Materials</span>
              <div className="text-lg sm:text-2xl font-black text-rose-700 mt-1 truncate">{formatCurrency(totalRawLeatherPurchases, settings.currency)}</div>
              <p className="text-[11px] sm:text-xs text-slate-500 mt-1 truncate">Tannery shipments</p>
            </div>

            <div className="bg-white p-3.5 sm:p-5 rounded-2xl border border-amber-200 shadow-xs min-w-0">
              <span className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-amber-700 block truncate">Direct Cutting Wages</span>
              <div className="text-lg sm:text-2xl font-black text-amber-700 mt-1 truncate">{formatCurrency(totalCuttingWages, settings.currency)}</div>
              <p className="text-[11px] sm:text-xs text-slate-500 mt-1 truncate">Piece-rate labor cost</p>
            </div>

            <div className={`p-3.5 sm:p-5 rounded-2xl border shadow-xs min-w-0 ${
              netProfit >= 0 ? 'bg-emerald-50/50 border-emerald-200' : 'bg-rose-50/50 border-rose-200'
            }`}>
              <span className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-slate-700 block truncate">Net Factory Profit</span>
              <div className={`text-lg sm:text-2xl font-black mt-1 truncate ${netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                {formatCurrency(netProfit, settings.currency)}
              </div>
              <p className="text-[11px] sm:text-xs text-slate-600 mt-1 truncate">After factory overheads</p>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-6 space-y-4">
            <h3 className="font-bold text-slate-900 text-base sm:text-lg border-b border-slate-200 pb-3">
              Leather Gloves Factory Income Statement (P&amp;L Breakdown)
            </h3>

            <div className="divide-y divide-slate-100 text-xs sm:text-sm">
              <div className="py-2.5 flex items-center justify-between gap-2 font-bold text-slate-900">
                <span className="erp-wrap-text">1. Operating Revenue (Sales Invoices Turnover)</span>
                <span className="shrink-0">{formatCurrency(totalSalesRevenue, settings.currency)}</span>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-2 text-slate-600 pl-2 sm:pl-4">
                <span className="erp-wrap-text">Less: Raw Leather &amp; Materials Purchases</span>
                <span className="text-rose-600 shrink-0">-{formatCurrency(totalRawLeatherPurchases, settings.currency)}</span>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-2 text-slate-600 pl-2 sm:pl-4">
                <span className="erp-wrap-text">Less: Cutting &amp; Stitching Direct Labor Wages</span>
                <span className="text-rose-600 shrink-0">-{formatCurrency(totalCuttingWages, settings.currency)}</span>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-2 font-bold text-emerald-800 bg-emerald-50/50 px-2 rounded-lg">
                <span className="erp-wrap-text">Gross Factory Manufacturing Margin</span>
                <span className="shrink-0">{formatCurrency(grossProfit, settings.currency)}</span>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-2 text-slate-600 pl-2 sm:pl-4">
                <span className="erp-wrap-text">Less: Operating Factory Overheads (Rent, Power, Tea, Blades, Transport)</span>
                <span className="text-rose-600 shrink-0">-{formatCurrency(totalOperatingExpenses, settings.currency)}</span>
              </div>
              <div className="py-3 flex items-center justify-between gap-2 font-black text-base sm:text-lg text-blue-900 bg-blue-50/70 px-3 rounded-xl border border-blue-200">
                <span>Net Factory Profit</span>
                <span className="shrink-0">{formatCurrency(netProfit, settings.currency)}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: PRODUCTION TRACKER */}
      {activeTab === 'production' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-6 space-y-4 sm:space-y-6">
          <h3 className="font-bold text-slate-900 text-base sm:text-lg border-b border-slate-200 pb-3">
            Overall Factory Production Funnel
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-xs font-bold text-slate-500 uppercase">1. Ordered by Customers</span>
              <div className="text-xl sm:text-2xl font-black text-slate-900 mt-1">{totalOrderedPairs.toLocaleString()} Pairs</div>
            </div>

            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200">
              <span className="text-xs font-bold text-emerald-700 uppercase">2. Cutting Received</span>
              <div className="text-xl sm:text-2xl font-black text-emerald-800 mt-1">{totalReceivedPairs.toLocaleString()} Pairs</div>
              <span className="text-[10px] text-emerald-700">Live received cutting batches</span>
            </div>

            <div className="p-4 rounded-xl bg-blue-50 border border-blue-200">
              <span className="text-xs font-bold text-blue-700 uppercase">3. Billed &amp; Dispatched</span>
              <div className="text-xl sm:text-2xl font-black text-blue-800 mt-1">{totalBilledPairs.toLocaleString()} Pairs</div>
              <span className="text-[10px] text-blue-700">Delivered to buyers</span>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: STOCK VALUATION */}
      {activeTab === 'stock' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-4">
            <div className="bg-white p-3.5 sm:p-5 rounded-2xl border border-slate-200 shadow-xs min-w-0">
              <span className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-slate-500 block truncate">Ready Stock Qty</span>
              <div className="text-lg sm:text-2xl font-black text-slate-900 mt-1 truncate">{totalReadyStock} pairs</div>
            </div>
            <div className="bg-white p-3.5 sm:p-5 rounded-2xl border border-blue-100 shadow-xs min-w-0">
              <span className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-blue-700 block truncate">Cost Value</span>
              <div className="text-lg sm:text-2xl font-black text-blue-700 mt-1 truncate">{formatCurrency(stockCostVal, settings.currency)}</div>
            </div>
            <div className="col-span-2 sm:col-span-1 bg-white p-3.5 sm:p-5 rounded-2xl border border-emerald-100 shadow-xs min-w-0">
              <span className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-emerald-700 block truncate">Wholesale Value</span>
              <div className="text-lg sm:text-2xl font-black text-emerald-600 mt-1 truncate">{formatCurrency(stockSaleVal, settings.currency)}</div>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            {/* Mobile Cards */}
            <div className="erp-mobile-only divide-y divide-slate-200 bg-white">
              {products.map(p => (
                <div key={`${p.id}-mob`} className="p-3.5 bg-white space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[14px] font-bold text-slate-900 erp-wrap-text">{p.gloveName}</div>
                      <div className="text-[11px] text-slate-500 erp-wrap-text">{p.size} &bull; {p.color} &bull; {p.leatherType}</div>
                    </div>
                    <span className="text-[14px] font-black text-blue-700 shrink-0">{p.currentStock} pairs</span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] pt-1 border-t border-slate-100">
                    <span className="text-slate-600">Cost Total: <strong className="text-slate-900">{formatCurrency(p.currentStock * p.purchasePrice, settings.currency)}</strong></span>
                    <span className="text-emerald-700">Sale Total: <strong className="text-slate-900">{formatCurrency(p.currentStock * p.salePrice, settings.currency)}</strong></span>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Table */}
            <DragScrollDiv className="erp-desktop-only overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                  <tr>
                    <th className="py-3 px-4">Glove Type</th>
                    <th className="py-3 px-4">Specs</th>
                    <th className="py-3 px-4 text-center">Stock</th>
                    <th className="py-3 px-4 text-right">Cost Rate</th>
                    <th className="py-3 px-4 text-right">Sale Rate</th>
                    <th className="py-3 px-4 text-right">Cost Total</th>
                    <th className="py-3 px-4 text-right">Sale Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {products.map(p => (
                    <tr key={p.id}>
                      <td className="py-3 px-4 font-bold text-slate-900">{p.gloveName}</td>
                      <td className="py-3 px-4 text-slate-500">{p.size} &bull; {p.color} &bull; {p.leatherType}</td>
                      <td className="py-3 px-4 text-center font-black text-blue-700">{p.currentStock} pairs</td>
                      <td className="py-3 px-4 text-right text-slate-600">{formatCurrency(p.purchasePrice, settings.currency)}</td>
                      <td className="py-3 px-4 text-right text-emerald-600 font-bold">{formatCurrency(p.salePrice, settings.currency)}</td>
                      <td className="py-3 px-4 text-right font-medium text-slate-800">{formatCurrency(p.currentStock * p.purchasePrice, settings.currency)}</td>
                      <td className="py-3 px-4 text-right font-black text-slate-900">{formatCurrency(p.currentStock * p.salePrice, settings.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </DragScrollDiv>
          </div>
        </div>
      )}

      {/* TAB 4: LABOR & WAGES */}
      {activeTab === 'labor' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="p-3.5 sm:p-5 border-b border-slate-200">
            <h4 className="font-bold text-slate-900 text-base">Cutting &amp; Piece-Rate Work Log</h4>
          </div>

          {/* Mobile Cards */}
          <div className="erp-mobile-only divide-y divide-slate-200 bg-white">
            {staffLedger.map(sl => (
              <div key={`${sl.id}-mob`} className="p-3.5 bg-white space-y-1">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[14px] font-bold text-slate-900 erp-wrap-text">{sl.staffName}</div>
                    <div className="text-[11px] text-slate-500">{formatDate(sl.date)} {sl.qty ? `• ${sl.qty} pairs` : ''}</div>
                  </div>
                  <div className="text-[15px] font-black text-amber-700 shrink-0">
                    {formatCurrency(sl.amount, settings.currency)}
                  </div>
                </div>
                <div className="text-[11px] text-slate-600 erp-wrap-text">{sl.description}</div>
              </div>
            ))}
          </div>

          {/* Desktop Table */}
          <DragScrollDiv className="erp-desktop-only overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                <tr>
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Worker</th>
                  <th className="py-3 px-4">Description</th>
                  <th className="py-3 px-4 text-center">Pairs</th>
                  <th className="py-3 px-4 text-center">Type</th>
                  <th className="py-3 px-4 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {staffLedger.map(sl => (
                  <tr key={sl.id}>
                    <td className="py-3 px-4 text-slate-600">{formatDate(sl.date)}</td>
                    <td className="py-3 px-4 font-bold text-slate-900">{sl.staffName}</td>
                    <td className="py-3 px-4 text-slate-700">{sl.description}</td>
                    <td className="py-3 px-4 text-center font-bold text-blue-700">{sl.qty ? `${sl.qty} pairs` : '-'}</td>
                    <td className="py-3 px-4 text-center">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                        sl.type === 'credit' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'
                      }`}>
                        {sl.type === 'credit' ? 'Earned' : 'Paid'}
                      </span>
                    </td>
                    <td className={`py-3 px-4 text-right font-black tabular-nums ${
                      sl.type === 'credit' ? 'text-amber-700' : 'text-emerald-700'
                    }`}>
                      {formatCurrency(sl.amount, settings.currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </DragScrollDiv>
        </div>
      )}
    </div>
  );
};
