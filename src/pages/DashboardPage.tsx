import React from 'react';
import { 
  FileText, 
  ArrowDownLeft, 
  ArrowUpRight, 
  TrendingUp, 
  AlertTriangle, 
  Plus, 
  ChevronRight, 
  Receipt,
  PackageCheck
} from 'lucide-react';
import { useFactory } from '../context/FactoryContext';
import { formatCurrency, formatDate, getOrderStatusBadge } from '../utils/factoryFormatters';

interface DashboardPageProps {
  onOpenNewOrder: () => void;
  onOpenNewCutting: () => void;
  onOpenSaleModal: () => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  onOpenNewOrder
}) => {
  const { 
    orders, 
    products, 
    parties, 
    partyTransactions = [],
    deliveryHistory = [],
    stitchingHistory = [],
    stitchingOrders = [],
    stockLedger = [],
    cuttingEntries = [],
    cuttingTransactions = [],
    cuttings = [],
    deletedDeliveryIdsList = [],
    deletedCuttingIdsList = [],
    invoices, 
    purchases, 
    expenses, 
    staffLedger, 
    settings, 
    setActiveModule, 
    setSelectedOrderId,
    setSelectedCompanyName
  } = useFactory();

  const todayStr = new Date().toISOString().split('T')[0];

  // 1. Today Orders
  const todayOrders = orders.filter(o => o.orderDate === todayStr);
  const activeOrders = orders.filter(o => o.status !== 'Completed');

  // 2. Low Stock: filter products where currentStock < lowStockLimit
  const lowStockProducts = products.filter(p => p.currentStock < p.lowStockLimit);

  // Live Party Balances from deduplicated partyTransactions (never cached currentBalance)
  const liveBalanceByPartyId = React.useMemo(() => {
    const dedupedTx = Array.from(new Map(partyTransactions.map(t => [t.id, t])).values());
    const map = new Map<string, number>();
    parties.forEach(p => {
      const opening = Number(p.openingBalance) || 0;
      const bal = dedupedTx
        .filter(t => t.partyId === p.id)
        .reduce((acc, tx) => {
          const amt = Number(tx.amount) || 0;
          return tx.type === 'debit' ? acc + amt : acc - amt;
        }, opening);
      map.set(p.id, bal);
    });
    return map;
  }, [parties, partyTransactions]);

  // 4. Total Receivable (customers owe us)
  const totalReceivable = parties.reduce((sum, p) => {
    const bal = liveBalanceByPartyId.get(p.id) ?? (Number(p.openingBalance) || 0);
    return bal > 0 ? sum + bal : sum;
  }, 0);

  // 5. Total Payable (we owe leather suppliers & cutter makers)
  const totalPayable = parties.reduce((sum, p) => {
    const bal = liveBalanceByPartyId.get(p.id) ?? (Number(p.openingBalance) || 0);
    return bal < 0 ? sum + Math.abs(bal) : sum;
  }, 0);

  // Live Deliveries per Order (single source of truth matching OrdersPage & OrderDetailPage)
  const deletedDeliveryIdSet = React.useMemo(() => new Set(deletedDeliveryIdsList), [deletedDeliveryIdsList]);
  const deletedCuttingIdSet = React.useMemo(() => new Set(deletedCuttingIdsList), [deletedCuttingIdsList]);
  const liveDeliveriesByOrderId = React.useMemo(() => {
    const norm = (v?: string | null) => (v || '').trim().toLowerCase();
    const map = new Map<string, number>();
    const seenIds = new Set<string>();
    deliveryHistory.forEach(d => {
      if (deletedDeliveryIdSet.has(d.id)) return;
      if (d.article && d.article.includes(',')) return;
      const qty = Math.abs(Number(d.quantity) || 0);
      const rawSize = d.size || '10';
      const cleanSize =
        rawSize === '10000' || rawSize === '10,000' || (Number(rawSize) > 50 && Number(rawSize) === qty)
          ? '10'
          : rawSize;
      const signature = `${(d.gatePassNo || d.billNo || d.id)}_${d.article || ''}_${cleanSize}_${qty}_${d.date || d.deliveryDate || ''}`;
      if (seenIds.has(d.id) || seenIds.has(signature)) return;
      const delCustNorm = norm(d.customerName || d.partyName);
      const matchedOrder =
        (d.orderId ? orders.find(o => o.id === d.orderId) : undefined) ||
        (d.customerOrderId ? orders.find(o => o.id === d.customerOrderId) : undefined) ||
        (!d.orderId && !d.customerOrderId && d.orderNo
          ? orders.find(o => o.orderNo === d.orderNo && (!delCustNorm || norm(o.customerName) === delCustNorm))
          : undefined);
      if (!matchedOrder) return;
      if (matchedOrder.customerName && delCustNorm && norm(matchedOrder.customerName) !== delCustNorm) return;
      seenIds.add(d.id);
      seenIds.add(signature);
      map.set(matchedOrder.id, (map.get(matchedOrder.id) || 0) + qty);
    });
    return map;
  }, [deliveryHistory, orders, deletedDeliveryIdSet]);

  // 6. Today Profit = sales - purchase - expenses - cutting payments
  const todaySales = invoices
    .filter(i => i.date === todayStr)
    .reduce((sum, i) => sum + i.grandTotal, 0);

  const todayPurchases = purchases
    .filter(p => p.date === todayStr)
    .reduce((sum, p) => sum + p.total, 0);

  const todayExpenses = expenses
    .filter(e => e.date === todayStr)
    .reduce((sum, e) => sum + e.amount, 0);

  const todayCuttingWages = staffLedger
    .filter(s => s.date === todayStr && s.type === 'credit')
    .reduce((sum, s) => sum + s.amount, 0);

  const todayProfit = todaySales - todayPurchases - todayExpenses - todayCuttingWages;

  // Total ready stock pairs
  const totalReadyStockPairs = products.reduce((sum, p) => sum + p.currentStock, 0);

  return (
    <div className="space-y-4 sm:space-y-6 max-w-7xl mx-auto">
      {/* Top Banner */}
      <div className="bg-gradient-to-r from-blue-700 via-blue-800 to-indigo-900 rounded-2xl p-4 sm:p-6 text-white shadow-md relative overflow-hidden">
        <div className="absolute right-0 top-0 translate-x-12 -translate-y-12 w-64 h-64 bg-white/10 rounded-full blur-3xl pointer-events-none" />
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-3 sm:gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 mb-2">
              <span className="px-2.5 py-0.5 rounded-full bg-white/15 text-blue-200 text-[10px] sm:text-xs font-bold uppercase tracking-wider">
                Industrial Safety &amp; Leather Gloves ERP
              </span>
              <span className="text-[10px] sm:text-xs bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 px-2 py-0.5 rounded-full font-semibold">
                Auto Stock Sync
              </span>
            </div>
            <h1 className="text-xl sm:text-3xl font-black tracking-tight erp-wrap-text">
              {settings.factoryName}
            </h1>
            <p className="text-blue-100 text-xs sm:text-sm mt-1 max-w-2xl">
              Automated cutting records, live order production tracking, and integrated financial ledgers.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              onClick={onOpenNewOrder}
              className="w-full sm:w-auto px-4 py-2.5 rounded-xl font-bold text-xs sm:text-sm bg-white text-blue-800 hover:bg-blue-50 shadow-md transition active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>New Order</span>
            </button>
          </div>
        </div>
      </div>

      {/* Real-Time Cards (2x2 on mobile, up to 5 on desktop) */}
      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-2.5 sm:gap-3.5">
        {/* 1. Today Orders */}
        <div
          onClick={() => setActiveModule('orders')}
          className="bg-white rounded-2xl p-3 sm:p-4 border border-blue-100 shadow-xs hover:shadow-md transition cursor-pointer group min-w-0"
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-blue-700 truncate">
              Today Orders
            </span>
            <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center group-hover:scale-110 transition shrink-0">
              <FileText className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </div>
          </div>
          <div className="mt-1.5 sm:mt-2">
            <div className="text-xl sm:text-2xl font-black text-slate-900 group-hover:text-blue-700 transition">
              {todayOrders.length}
            </div>
            <p className="text-[10px] sm:text-[11px] text-slate-500 mt-0.5 truncate">
              {activeOrders.length} active in production
            </p>
          </div>
        </div>

        {/* 2. Low Stock */}
        {settings.moduleVisibility?.finishedGoods !== false && (
          <div
            onClick={() => setActiveModule('stock')}
            className="bg-white rounded-2xl p-3 sm:p-4 border border-rose-200 shadow-xs hover:shadow-md transition cursor-pointer group min-w-0"
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-rose-700 truncate">
                Low Stock Alert
              </span>
              <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center group-hover:scale-110 transition shrink-0">
                <AlertTriangle className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </div>
            </div>
            <div className="mt-1.5 sm:mt-2">
              <div className="text-xl sm:text-2xl font-black text-rose-600">
                {lowStockProducts.length}
              </div>
              <p className="text-[10px] sm:text-[11px] text-slate-500 mt-0.5 truncate">
                {totalReadyStockPairs} pairs ready
              </p>
            </div>
          </div>
        )}

        {/* 4. Total Receivable */}
        <div
          onClick={() => setActiveModule('khata')}
          className="bg-white rounded-2xl p-3 sm:p-4 border border-emerald-100 shadow-xs hover:shadow-md transition cursor-pointer group min-w-0"
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-emerald-700 truncate">
              Receivable
            </span>
            <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center group-hover:scale-110 transition shrink-0">
              <ArrowDownLeft className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </div>
          </div>
          <div className="mt-1.5 sm:mt-2">
            <div className="text-base sm:text-lg font-black text-emerald-700 truncate">
              {formatCurrency(totalReceivable, settings.currency)}
            </div>
            <p className="text-[10px] sm:text-[11px] text-slate-500 mt-0.5 truncate">
              From Customers
            </p>
          </div>
        </div>

        {/* 5. Total Payable */}
        <div
          onClick={() => setActiveModule('khata')}
          className="bg-white rounded-2xl p-3 sm:p-4 border border-purple-100 shadow-xs hover:shadow-md transition cursor-pointer group min-w-0"
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-purple-700 truncate">
              Payable
            </span>
            <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-lg bg-purple-50 text-purple-600 flex items-center justify-center group-hover:scale-110 transition shrink-0">
              <ArrowUpRight className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </div>
          </div>
          <div className="mt-1.5 sm:mt-2">
            <div className="text-base sm:text-lg font-black text-purple-700 truncate">
              {formatCurrency(totalPayable, settings.currency)}
            </div>
            <p className="text-[10px] sm:text-[11px] text-slate-500 mt-0.5 truncate">
              Suppliers &amp; Cutters
            </p>
          </div>
        </div>

        {/* 6. Today Profit */}
        <div className={`col-span-2 xl:col-span-1 rounded-2xl p-3 sm:p-4 border shadow-xs transition min-w-0 ${
          todayProfit >= 0 ? 'bg-emerald-50/50 border-emerald-200' : 'bg-rose-50/50 border-rose-200'
        }`}>
          <div className="flex items-center justify-between gap-1">
            <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-700 truncate">
              Today Profit
            </span>
            <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-lg bg-white flex items-center justify-center shadow-xs shrink-0">
              <TrendingUp className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-600" />
            </div>
          </div>
          <div className="mt-1.5 sm:mt-2">
            <div className={`text-base sm:text-lg font-black truncate ${
              todayProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'
            }`}>
              {formatCurrency(todayProfit, settings.currency)}
            </div>
            <p className="text-[10px] text-slate-500 mt-0.5 truncate">
              Sales - Purchases - Wages
            </p>
          </div>
        </div>
      </div>

      {/* Main Active Production Orders */}
      <div className="grid grid-cols-1 gap-6">
        {/* Active Customer Orders with Progress */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center font-bold shrink-0">
                  <FileText className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-bold text-slate-900 text-sm truncate">Active Customer Orders</h3>
                  <p className="text-[11px] sm:text-xs text-slate-500 truncate">Live production stages &amp; delivery schedule</p>
                </div>
              </div>
              <button
                onClick={() => setActiveModule('orders')}
                className="text-xs font-bold text-blue-600 hover:text-blue-700 flex items-center gap-0.5 shrink-0 cursor-pointer"
              >
                <span>View All ({orders.length})</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="divide-y divide-slate-100 mt-2">
              {activeOrders.length === 0 ? (
                <div className="py-12 text-center text-slate-400 text-xs">
                  <PackageCheck className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                  <p>No active customer orders currently.</p>
                  <button
                    onClick={onOpenNewOrder}
                    className="mt-2 font-bold text-blue-600 hover:underline"
                  >
                    + Create First Customer Order
                  </button>
                </div>
              ) : (
                activeOrders.slice(0, 4).map(ord => {
                  const badge = getOrderStatusBadge(ord.status);
                  const custNorm = (ord.customerName || '').trim().toLowerCase();
                  const matchesOrdLoose = (rec: { orderId?: string; customerOrderId?: string; orderNo?: string; customerName?: string }) => {
                    if (rec.orderId) return rec.orderId === ord.id;
                    if (rec.customerOrderId) return rec.customerOrderId === ord.id;
                    if (!ord.orderNo || rec.orderNo !== ord.orderNo) return false;
                    if (rec.customerName && custNorm && rec.customerName.trim().toLowerCase() !== custNorm) return false;
                    return true;
                  };
                  const ordCuttingRefIds = new Set<string>([
                    ...cuttingEntries.filter(e => !e.isDeleted && !deletedCuttingIdSet.has(e.id) && matchesOrdLoose(e)).map(e => e.id),
                    ...cuttingTransactions.filter(t => !t.isDeleted && !deletedCuttingIdSet.has(t.id) && matchesOrdLoose(t)).map(t => t.id),
                    ...cuttings.filter(c => !(c as any).isDeleted && !deletedCuttingIdSet.has(c.id) && matchesOrdLoose(c)).map(c => c.id)
                  ]);
                  const stitchHistRcv = stitchingHistory
                    .filter(h => matchesOrdLoose(h) && h.type === 'RECEIVE')
                    .reduce((s, h) => s + (Number(h.quantity) || 0), 0);
                  const stitchOrderRcv = stitchingOrders
                    .filter(so => matchesOrdLoose(so))
                    .reduce((s, so) => s + (Number(so.receivedQuantity) || 0), 0);
                  const nonCuttingStockIn = stockLedger
                    .filter(s => {
                      if ((s as any).isDeleted) return false;
                      if (!matchesOrdLoose(s) || s.type !== 'in') return false;
                      if (s.id.startsWith('stk-') || (s.referenceId && ordCuttingRefIds.has(s.referenceId))) return false;
                      if ((s.notes || '').toLowerCase().includes('cutting')) return false;
                      return true;
                    })
                    .reduce((s, sl) => s + (Number(sl.qty) || 0), 0);
                  const totalRcvd = (stitchHistRcv > 0 ? stitchHistRcv : stitchOrderRcv) + nonCuttingStockIn;
                  const deliveredQty = liveDeliveriesByOrderId.get(ord.id) || 0;
                  const invoicedQty = invoices
                    .filter(inv => inv.orderId === ord.id)
                    .reduce((s, inv) => s + (inv.items || []).reduce((iSum, itm) => iSum + (Number(itm.qty) || 0), 0), 0);
                  const totalBilled = deliveredQty > 0 ? deliveredQty : invoicedQty;
                  const totalOrdQty = Number(ord.originalTotalPairs) || Number(ord.totalPairs) || Number(ord.totalQty) || 0;
                  const stockPct = totalOrdQty > 0 ? Math.min(100, Math.round((totalRcvd / totalOrdQty) * 100)) : 0;

                  return (
                    <div
                      key={ord.id}
                      onClick={() => {
                        setSelectedCompanyName(ord.customerName);
                        setSelectedOrderId(ord.id);
                        setActiveModule('order_detail');
                      }}
                      className="py-3 hover:bg-slate-50/70 p-2 rounded-xl transition cursor-pointer"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <span className="font-mono font-bold text-blue-700 text-xs mr-1.5">
                            #{ord.orderNo}
                          </span>
                          <span className="font-bold text-slate-900 text-sm erp-wrap-text">
                            {ord.customerName}
                          </span>
                        </div>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border shrink-0 ${badge.bg}`}>
                          {badge.label}
                        </span>
                      </div>

                      {/* Item Details */}
                      <div className="text-[11px] sm:text-xs text-slate-500 mt-1 flex flex-wrap items-center justify-between gap-1">
                        <span>{(ord.totalPairs || ord.totalQty || 0).toLocaleString()} Pairs &bull; Due: {formatDate(ord.deliveryDate)}</span>
                        <span className="font-bold text-blue-700 font-mono">{ord.items?.length || 1} Models</span>
                      </div>

                      {/* Progress Bar */}
                      <div className="mt-2 space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] text-slate-500 font-medium">
                          <span>Billed: {totalBilled.toLocaleString()} / {ord.totalQty.toLocaleString()}</span>
                          <span>Stock Ready: {totalRcvd.toLocaleString()} ({stockPct}%)</span>
                        </div>
                        <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden flex">
                          <div
                            style={{ width: `${stockPct}%` }}
                            className="bg-emerald-500 h-full transition-all"
                            title={`Stock Ready: ${stockPct}%`}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
            <span className="text-slate-500">Auto workflow active</span>
            <button
              onClick={() => setActiveModule('orders')}
              className="text-blue-600 font-bold hover:underline cursor-pointer"
            >
              Open Orders Hub &rarr;
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
