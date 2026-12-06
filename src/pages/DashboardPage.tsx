import React from 'react';
import {
  FileText,
  ArrowDownLeft,
  ArrowUpRight,
  TrendingUp,
  Plus,
  ChevronRight,
  PackageCheck,
  UserCheck,
  Check,
  XCircle,
  Clock
} from 'lucide-react';
import { useFactory } from '../context/FactoryContext';
import { formatCurrency, formatDate, getOrderStatusBadge, getTodayKarachiDate, toPlainDateYMD } from '../utils/factoryFormatters';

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
    parties,
    partyTransactions = [],
    stitchingHistory = [],
    stitchingOrders = [],
    stockLedger = [],
    cuttingEntries = [],
    cuttingTransactions = [],
    cuttings = [],
    deletedCuttingIdsList = [],
    exportBills = [],
    purchases,
    expenses,
    staffLedger,
    settings,
    setActiveModule,
    setSelectedOrderId,
    setSelectedCompanyName,
    currentUser,
    erpUsers = [],
    approveManagerUser,
    rejectManagerUser
  } = useFactory();

  const todayStr = getTodayKarachiDate();

  // 1. Today Orders
  const todayOrders = orders.filter(o => toPlainDateYMD(o.orderDate) === todayStr);
  const activeOrders = orders.filter(o => o.status !== 'Completed');

  // Pending user approvals (Admin only)
  const isAdmin = !currentUser || currentUser.role === 'admin';
  const pendingApprovalUsers = React.useMemo(
    () => (isAdmin ? erpUsers.filter(u => u.id !== currentUser?.id && u.status === 'pending') : []),
    [erpUsers, isAdmin, currentUser?.id]
  );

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

  // Total Receivable (customers owe us)
  const totalReceivable = parties.reduce((sum, p) => {
    const bal = liveBalanceByPartyId.get(p.id) ?? (Number(p.openingBalance) || 0);
    return bal > 0 ? sum + bal : sum;
  }, 0);

  // Total Payable (we owe suppliers & cutters)
  const totalPayable = parties.reduce((sum, p) => {
    const bal = liveBalanceByPartyId.get(p.id) ?? (Number(p.openingBalance) || 0);
    return bal < 0 ? sum + Math.abs(bal) : sum;
  }, 0);

  const deletedCuttingIdSet = React.useMemo(() => new Set(deletedCuttingIdsList), [deletedCuttingIdsList]);

  // Today Sales & Profit derived from active Export / Local Bills
  const todaySales = exportBills
    .filter(b => !b.isCancelled && b.date === todayStr)
    .reduce((sum, b) => sum + (Number(b.billAmount) || 0), 0);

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

  const canViewBills = !currentUser || currentUser.role === 'admin' || currentUser.permissions?.canViewBills !== false;
  const canViewOrders = !currentUser || currentUser.role === 'admin' || currentUser.permissions?.canViewOrders !== false;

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

          {canViewOrders && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                onClick={onOpenNewOrder}
                className="w-full sm:w-auto px-4 py-2.5 rounded-xl font-bold text-xs sm:text-sm bg-white text-blue-800 hover:bg-blue-50 shadow-md transition active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>New Order</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Admin Pending Approvals Section */}
      {isAdmin && pendingApprovalUsers.length > 0 && (
        <div className="rounded-2xl border-2 border-amber-300 bg-amber-50/90 p-4 sm:p-5 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0">
                <UserCheck className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm sm:text-base font-black text-amber-950 flex items-center gap-2">
                  <span>Pending Approvals - ({pendingApprovalUsers.length})</span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-200 text-amber-950 text-[10px] font-black uppercase">
                    <Clock className="w-3 h-3" /> Action Required
                  </span>
                </h3>
                <p className="text-xs text-amber-800">
                  Review Manager / Staff access requests before granting factory dashboard permissions.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveModule('users')}
              className="text-xs font-bold text-amber-900 hover:underline cursor-pointer"
            >
              Open Admin Users Panel &rarr;
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {pendingApprovalUsers.map(user => (
              <div
                key={user.id}
                className="rounded-xl border border-amber-200 bg-white p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-black text-sm text-slate-900">
                      {user.name || user.fullName}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-blue-100 text-blue-800 text-[10px] font-black uppercase">
                      {user.category || (user.role === 'admin' ? 'Owner / Admin' : user.role === 'manager' ? 'Manager' : 'Staff')}
                    </span>
                    {user.profession && (
                      <span className="px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-800 text-[10px] font-black uppercase">
                        {user.profession}
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-600 erp-wrap-text">
                    <span className="font-semibold">Email:</span> {user.email} &bull; <span className="font-semibold">Phone:</span> {user.phone || '—'}
                  </div>
                  {user.address && (
                    <div className="text-[11px] text-slate-600 erp-wrap-text">
                      <span className="font-semibold">Address:</span> {user.address}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void approveManagerUser(user.id)}
                    className="min-h-[38px] inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Approve</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void rejectManagerUser(user.id)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    <span>Reject</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Real-Time Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {/* 1. Today Orders */}
        <div
          onClick={() => canViewOrders && setActiveModule('orders')}
          className={`bg-white rounded-2xl p-3.5 sm:p-4 border border-blue-100 shadow-xs transition group min-w-0 ${
            canViewOrders ? 'hover:shadow-md cursor-pointer' : 'opacity-80'
          }`}
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-blue-700 truncate">
              Today Orders
            </span>
            <div className="w-7 h-7 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center group-hover:scale-110 transition shrink-0">
              <FileText className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-xl sm:text-2xl font-black text-slate-900 group-hover:text-blue-700 transition">
              {todayOrders.length}
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5 truncate">
              {activeOrders.length} active in production
            </p>
          </div>
        </div>

        {/* 2. Total Receivable */}
        <div
          onClick={() => canViewBills && setActiveModule('khata')}
          className={`bg-white rounded-2xl p-3.5 sm:p-4 border border-emerald-100 shadow-xs transition group min-w-0 ${
            canViewBills ? 'hover:shadow-md cursor-pointer' : 'opacity-80'
          }`}
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-emerald-700 truncate">
              Receivable
            </span>
            <div className="w-7 h-7 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center group-hover:scale-110 transition shrink-0">
              <ArrowDownLeft className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-lg sm:text-xl font-black text-emerald-700 truncate">
              {canViewBills ? formatCurrency(totalReceivable, settings.currency) : 'Restricted'}
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5 truncate">
              From Customers
            </p>
          </div>
        </div>

        {/* 3. Total Payable */}
        <div
          onClick={() => canViewBills && setActiveModule('khata')}
          className={`bg-white rounded-2xl p-3.5 sm:p-4 border border-purple-100 shadow-xs transition group min-w-0 ${
            canViewBills ? 'hover:shadow-md cursor-pointer' : 'opacity-80'
          }`}
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-purple-700 truncate">
              Payable
            </span>
            <div className="w-7 h-7 rounded-lg bg-purple-50 text-purple-600 flex items-center justify-center group-hover:scale-110 transition shrink-0">
              <ArrowUpRight className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-lg sm:text-xl font-black text-purple-700 truncate">
              {canViewBills ? formatCurrency(totalPayable, settings.currency) : 'Restricted'}
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5 truncate">
              Suppliers &amp; Cutters
            </p>
          </div>
        </div>

        {/* 4. Today Net Balance */}
        <div
          className={`rounded-2xl p-3.5 sm:p-4 border shadow-xs transition min-w-0 ${
            todayProfit >= 0 ? 'bg-emerald-50/50 border-emerald-200' : 'bg-rose-50/50 border-rose-200'
          }`}
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-700 truncate">
              Today Net Flow
            </span>
            <div className="w-7 h-7 rounded-lg bg-white flex items-center justify-center shadow-xs shrink-0">
              <TrendingUp className="w-4 h-4 text-emerald-600" />
            </div>
          </div>
          <div className="mt-2">
            <div
              className={`text-lg sm:text-xl font-black truncate ${
                todayProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'
              }`}
            >
              {canViewBills ? formatCurrency(todayProfit, settings.currency) : 'Restricted'}
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5 truncate">
              Bills - Purchases - Wages
            </p>
          </div>
        </div>
      </div>

      {/* Main Active Production Orders */}
      <div className="grid grid-cols-1 gap-6">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center font-bold shrink-0">
                  <FileText className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-bold text-slate-900 text-sm truncate">Active Customer Orders</h3>
                  <p className="text-[11px] sm:text-xs text-slate-500 truncate">
                    Live production stages &amp; delivery schedule
                  </p>
                </div>
              </div>
              {canViewOrders && (
                <button
                  onClick={() => setActiveModule('orders')}
                  className="text-xs font-bold text-blue-600 hover:text-blue-700 flex items-center gap-0.5 shrink-0 cursor-pointer"
                >
                  <span>View All ({orders.length})</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="divide-y divide-slate-100 mt-2">
              {activeOrders.length === 0 ? (
                <div className="py-12 text-center text-slate-400 text-xs">
                  <PackageCheck className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                  <p>No active customer orders currently.</p>
                  {canViewOrders && (
                    <button
                      onClick={onOpenNewOrder}
                      className="mt-2 font-bold text-blue-600 hover:underline cursor-pointer"
                    >
                      + Create First Customer Order
                    </button>
                  )}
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
                  const totalBilled = exportBills
                    .filter(b => !b.isCancelled && (b.orderId === ord.id || (ord.orderNo && b.orderNo === ord.orderNo)))
                    .reduce((s, b) => s + (Number(b.totalPairs) || 0), 0);
                  const totalOrdQty = Number(ord.originalTotalPairs) || Number(ord.totalPairs) || Number(ord.totalQty) || 0;
                  const stockPct = totalOrdQty > 0 ? Math.min(100, Math.round((totalRcvd / totalOrdQty) * 100)) : 0;

                  return (
                    <div
                      key={ord.id}
                      onClick={() => {
                        if (!canViewOrders) return;
                        setSelectedCompanyName(ord.customerName);
                        setSelectedOrderId(ord.id);
                        setActiveModule('order_detail');
                      }}
                      className={`py-3 p-2 rounded-xl transition ${
                        canViewOrders ? 'hover:bg-slate-50/70 cursor-pointer' : 'opacity-80'
                      }`}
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

                      <div className="text-[11px] sm:text-xs text-slate-500 mt-1 flex flex-wrap items-center justify-between gap-1">
                        <span>{(ord.totalPairs || ord.totalQty || 0).toLocaleString()} Pairs &bull; Due: {formatDate(ord.deliveryDate)}</span>
                        <span className="font-bold text-blue-700 font-mono">{ord.items?.length || 1} Models</span>
                      </div>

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
            {canViewOrders && (
              <button
                onClick={() => setActiveModule('orders')}
                className="text-blue-600 font-bold hover:underline cursor-pointer"
              >
                Open Orders Hub &rarr;
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
