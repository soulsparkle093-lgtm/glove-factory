import React, { useState, useMemo } from 'react';
import { 
  ArrowLeft, 
  Phone, 
  Scissors, 
  BookOpen, 
  FileText, 
  Plus, 
  Search, 
  Pencil, 
  Trash2,
  RotateCcw 
} from 'lucide-react';
import { Cutter, CuttingEntry } from '../../types/factory';
import { formatDate, getTodayKarachiDate, safeStringCompare, toPlainDateYMD } from '../../utils/factoryFormatters';
import { useFactory } from '../../context/FactoryContext';
import { DragScrollDiv } from '../../hooks/useDragToScroll';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { openPdfInViewer } from '../../utils/pdfViewerBus';
import { openArticleCuttingPdfPreview } from '../../utils/articlePdfHelper';
import { AdvanceEntry } from '../../types/factory';
import { findAdvancePartiesForCutter, getCutterAdvanceSummary } from '../../utils/advanceLedger';

interface CuttingLedgerProps {
  cutter: Cutter | null | undefined;
  ledgerData: CuttingEntry[] | null | undefined;
  onBack: () => void;
  onOpenIssueCutting?: () => void;
  onOpenReturnCutting?: () => void;
  onOpenReceiveCutting?: () => void;
  onEditEntry?: (entry: CuttingEntry) => void;
  onDeleteEntry?: (entry: CuttingEntry) => void;
  onReturnCutting?: (entry: CuttingEntry) => void;
  onOpenPaymentModal?: (type: 'cash_in' | 'cash_out') => void;
}

type LedgerDateFilter = 'All Time' | 'Today' | 'Last 7 Days' | 'Last 30 Days' | 'This Month' | 'Last Month' | 'Others';

export const CuttingLedger: React.FC<CuttingLedgerProps> = ({
  cutter,
  ledgerData,
  onBack,
  onOpenIssueCutting,
  onOpenReturnCutting,
  onOpenReceiveCutting,
  onEditEntry,
  onDeleteEntry,
  onReturnCutting,
  onOpenPaymentModal
}) => {
  // CRITICAL REQUIREMENT 1: Null checks at the top with fallback UI
  if (!cutter || !ledgerData) {
    console.log('Cutting ledger fallback triggered - cutter or ledgerData is missing:', { cutter, ledgerData });
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-slate-600 shadow-sm my-6">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-blue-100 text-blue-700">
          <BookOpen className="h-6 w-6" />
        </div>
        <p className="text-base font-semibold text-slate-800">
          No data found for this cutter. Please add cutting entries first.
        </p>
        <div className="mt-4 flex items-center justify-center gap-3">
          <button
            type="button"
            onClick={onBack}
            title="Back to Cutters List"
            aria-label="Back to Cutters List"
            className="inline-flex items-center justify-center w-9 h-9 rounded-xl border border-slate-200 bg-slate-100 text-slate-700 hover:bg-slate-200 transition cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          {onOpenIssueCutting && (
            <button
              type="button"
              onClick={onOpenIssueCutting}
              title="Issue Cutting"
              aria-label="Issue Cutting"
              className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700 transition cursor-pointer"
            >
              Issue Cutting
            </button>
          )}
        </div>
      </div>
    );
  }

  // Debugging log for ledger data
  console.log('Rendering CuttingLedger for cutter:', cutter.name, 'with entries count:', ledgerData.length, ledgerData);

  const {
    orders = [],
    cuttingEntries = [],
    cuttingTransactions = [],
    cuttings = [],
    deletedCuttingIdsList = [],
    extraCuttingTransfers = [],
    cuttingStockTransfers = [],
    deliveryHistory = [],
    orderDispatchHistory = [],
    deletedDeliveryIdsList = [],
    getOrderDerivedMetrics,
    settings,
    setSelectedOrderId,
    setSelectedCompanyName,
    setActiveModule,
    canDeleteRecords,
    advanceParties = [],
    advanceEntries = []
  } = useFactory();

  const [searchQuery, setSearchQuery] = useState('');
  const [dateFilter, setDateFilter] = useState<LedgerDateFilter>('All Time');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  // Calculate totals: Net Gaya = Gaya - Wapsi; Baqaya = Net Gaya - Cutting Aayi
  const totalGivenPairs = useMemo(() => {
    return ledgerData
      .filter(entry => entry.type === 'GIVE')
      .reduce((sum, entry) => sum + Math.abs(Number(entry.pairs ?? entry.totalQty) || 0), 0);
  }, [ledgerData]);

  const totalReturnedPairs = useMemo(() => {
    return ledgerData
      .filter(entry => entry.type === 'RETURN')
      .reduce((sum, entry) => sum + Math.abs(Number(entry.pairs ?? entry.totalQty) || 0), 0);
  }, [ledgerData]);

  const totalReceivedPairs = useMemo(() => {
    return ledgerData
      .filter(entry => entry.type === 'RECEIVE')
      .reduce((sum, entry) => sum + Math.abs(Number(entry.pairs ?? entry.totalQty) || 0), 0);
  }, [ledgerData]);

  const netGivenPairs = Math.max(0, totalGivenPairs - totalReturnedPairs);
  const pendingPairs = totalGivenPairs <= 0 ? 0 : Math.max(0, netGivenPairs - totalReceivedPairs);

  const totalCuttingAmount = useMemo(() => {
    return ledgerData.reduce((sum, entry) => {
      const p = Math.abs(Number(entry.pairs ?? entry.totalQty) || 0);
      const r = Number(entry.rate) || 0;
      const rawLot = entry.totalBalance !== undefined && entry.totalBalance !== null
        ? Number(entry.totalBalance)
        : entry.lotTotal !== undefined && entry.lotTotal !== null
          ? Number(entry.lotTotal)
          : p * r;
      const amt = Math.abs(Number.isFinite(rawLot) ? rawLot : 0);
      return sum + (entry.type === 'RETURN' ? -amt : amt);
    }, 0);
  }, [ledgerData]);

  // Filter entries
  const visibleEntries = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    const strippedQ = q.replace(/^(gp[-\s:]*|bill[:#\s-]*)/i, '').trim();
    return ledgerData.filter(entry => {
      const billLow = (entry.billNo || '').toLowerCase();
      const matchSearch = !q || 
        (entry.customerName && entry.customerName.toLowerCase().includes(q)) ||
        (entry.orderNo && entry.orderNo.toLowerCase().includes(q)) ||
        (entry.article && entry.article.toLowerCase().includes(q)) ||
        billLow.includes(q) ||
        (strippedQ.length > 0 && billLow.includes(strippedQ));

      if (!matchSearch) return false;

      if (dateFilter === 'All Time') return true;
      const entryDate = toPlainDateYMD(entry.date);
      const today = getTodayKarachiDate();
      if (dateFilter === 'Today') return entryDate === today;
      if (dateFilter === 'Others') {
        if (fromDate && entryDate < fromDate) return false;
        if (toDate && entryDate > toDate) return false;
        return true;
      }
      return true;
    });
  }, [ledgerData, searchQuery, dateFilter, fromDate, toDate]);

  const advSummary = useMemo(
    () => getCutterAdvanceSummary(cutter, advanceParties, advanceEntries),
    [cutter, advanceParties, advanceEntries]
  );

  const cutterAdvanceLookup = useMemo(() => {
    const matchedParties = findAdvancePartiesForCutter(cutter, advanceParties);
    const hasParty = matchedParties.length > 0;
    const advById = new Map<string, AdvanceEntry>();
    const advByLinkedCuttingId = new Map<string, AdvanceEntry>();
    const balAfterByAdvId = new Map<string, number>();
    const chronologicalPoints: Array<{ date: string; createdAt: string; balance: number }> = [];
    if (!hasParty) {
      return { hasParty, advById, advByLinkedCuttingId, balAfterByAdvId, chronologicalPoints };
    }
    const partyIdSet = new Set(matchedParties.map(p => p.id));
    const partyEntries = advanceEntries.filter(e => partyIdSet.has(e.partyId));
    let missingOpeningSum = 0;
    for (const p of matchedParties) {
      const opening = Math.max(0, Number(p.openingBalance) || 0);
      if (opening <= 0) continue;
      const pEntries = partyEntries.filter(e => e.partyId === p.id);
      const hasOpening = pEntries.some(
        e =>
          (e.refNo || '').trim().toUpperCase() === 'OPENING' ||
          (e.detail || '').trim().toLowerCase().startsWith('opening advance')
      );
      if (!hasOpening) missingOpeningSum += opening;
    }

    const sorted = partyEntries
      .slice()
      .sort((a, b) => {
        const cmpDate = safeStringCompare(a.date || '', b.date || '');
        if (cmpDate !== 0) return cmpDate;
        const cmpCreated = safeStringCompare(a.createdAt || '', b.createdAt || '');
        if (cmpCreated !== 0) return cmpCreated;
        return safeStringCompare(a.id, b.id);
      });
    let running = Number(missingOpeningSum.toFixed(2));
    if (running > 0) {
      chronologicalPoints.push({
        date: '',
        createdAt: '',
        balance: running
      });
    }
    for (const e of sorted) {
      const amt = Number(e.amount) || 0;
      if (amt === 0) continue;
      running = Number((running + amt).toFixed(2));
      advById.set(e.id, e);
      if (amt < 0 && e.linkedBillId && !advByLinkedCuttingId.has(e.linkedBillId)) {
        advByLinkedCuttingId.set(e.linkedBillId, e);
      }
      balAfterByAdvId.set(e.id, running);
      chronologicalPoints.push({
        date: toPlainDateYMD(e.date) || '',
        createdAt: e.createdAt || '',
        balance: running
      });
    }
    return { hasParty, advById, advByLinkedCuttingId, balAfterByAdvId, chronologicalPoints };
  }, [cutter, advanceParties, advanceEntries]);

  const getInlineAdvanceInfo = (entry: CuttingEntry): { deducted: number; advBalanceAfter?: number } => {
    const matchedAdv =
      (entry.advanceEntryId ? cutterAdvanceLookup.advById.get(entry.advanceEntryId) : undefined) ||
      cutterAdvanceLookup.advByLinkedCuttingId.get(entry.id);
    const deducted = matchedAdv
      ? Math.abs(Number(matchedAdv.amount) || 0)
      : !entry.advanceEntryId
        ? Math.max(0, Number(entry.advanceDeductAmount) || 0)
        : 0;
    if (matchedAdv) {
      return { deducted, advBalanceAfter: cutterAdvanceLookup.balAfterByAdvId.get(matchedAdv.id) };
    }
    if (cutterAdvanceLookup.hasParty) {
      const entryDate = toPlainDateYMD(entry.date) || '';
      const entryCreated = entry.createdAt || '';
      let latestBal = 0;
      for (const pt of cutterAdvanceLookup.chronologicalPoints) {
        if (pt.date < entryDate || (pt.date === entryDate && (!entryCreated || pt.createdAt <= entryCreated))) {
          latestBal = pt.balance;
        }
      }
      return { deducted, advBalanceAfter: latestBal };
    }
    return { deducted };
  };

  const handleExportPdf = () => {
    try {
      const doc = new jsPDF({ orientation: 'landscape' });
      const pageWidth = doc.internal.pageSize.getWidth();
      doc.setFontSize(14);
      doc.text(`Cutting Ledger - ${cutter.name}`, 14, 15);
      doc.setFontSize(9);
      doc.text(`Filter: ${dateFilter} | Total Entries: ${visibleEntries.length} | Pending: ${pendingPairs} Pairs`, 14, 21);

      doc.setDrawColor(37, 99, 235);
      doc.setFillColor(239, 246, 255);
      doc.roundedRect(14, 24, pageWidth - 28, 9, 1.5, 1.5, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(30, 58, 138);
      doc.text(
        `Total Advance: Rs. ${advSummary.totalAdvance.toLocaleString()}   |   Total Cutting Deducted: Rs. ${advSummary.used.toLocaleString()}   |   Remaining Advance: Rs. ${advSummary.balance.toLocaleString()}`,
        18,
        29.8
      );
      doc.setTextColor(15, 23, 42);
      doc.setFont('helvetica', 'normal');

      let runningBal = 0;
      let totalPairsCount = 0;
      let totalAmountCount = 0;

      const tableRows = visibleEntries.map(entry => {
        const isReturn = entry.type === 'RETURN';
        const pairs = Number(entry.pairs ?? entry.totalQty) || 0;
        const rate = Number(entry.rate) || 0;
        const amount = isReturn ? -Math.abs(pairs * rate) : (Number(entry.lotTotal) || Math.abs(pairs * rate));
        runningBal += amount;
        totalPairsCount += isReturn ? -Math.abs(pairs) : Math.abs(pairs);
        totalAmountCount += amount;
        const advInfo = getInlineAdvanceInfo(entry);

        return [
          formatDate(entry.date),
          entry.billNo && entry.billNo.trim() ? `Bill: ${entry.billNo.trim()}` : '-',
          entry.customerName || 'Stock - No Order',
          entry.orderNo || 'Stock - No Order',
          entry.article || '-',
          entry.size || '-',
          isReturn ? `-${Math.abs(pairs)}` : String(pairs),
          entry.average || '-',
          rate ? `Rs. ${rate}` : 'Rs. 0',
          isReturn ? `-Rs. ${Math.abs(amount).toLocaleString()}` : `Rs. ${amount.toLocaleString()}`,
          advInfo.deducted > 0 ? `-Rs. ${advInfo.deducted.toLocaleString()}` : '—',
          advInfo.advBalanceAfter !== undefined ? `Rs. ${advInfo.advBalanceAfter.toLocaleString()}` : '—',
          `Rs. ${(entry.runningBalance !== undefined ? entry.runningBalance : runningBal).toLocaleString()}`
        ];
      });

      autoTable(doc, {
        head: [['DATE', 'BILL / GATE PASS NO', 'CUSTOMER', 'ORDER NO / PO NO', 'ARTICLE', 'SIZE', 'PAIRS', 'AVERAGE', 'RATE', 'CUTTING AMOUNT', 'ADVANCE DEDUCTED', 'REMAINING ADVANCE', 'BALANCE']],
        body: tableRows,
        foot: [[
          'TOTAL',
          '',
          '',
          '',
          '',
          '',
          `${totalPairsCount.toLocaleString()} Pairs`,
          '',
          '',
          `Rs. ${totalAmountCount.toLocaleString()}`,
          advSummary.used > 0 ? `-Rs. ${advSummary.used.toLocaleString()}` : 'Rs. 0',
          `Rs. ${advSummary.balance.toLocaleString()}`,
          `Pending: ${pendingPairs.toLocaleString()} Pairs`
        ]],
        startY: 36,
        styles: { fontSize: 7.5 },
        headStyles: { fillColor: [30, 64, 175] },
        footStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' }
      });

      openPdfInViewer(doc, `Cutting_Ledger_${cutter.name.replace(/\s+/g, '_')}.pdf`, {
        title: `Cutting Ledger — ${cutter.name}`
      });
    } catch (err) {
      console.error('Error generating PDF:', err);
    }
  };

  return (
    <div className="space-y-6">
      {/* Cutter Ledger Header Card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              className="rounded-xl border border-slate-200 p-2.5 text-slate-700 hover:bg-slate-100 transition"
              title="Back to Cutters List"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
            <div>
              <div className="flex items-center gap-2">
                <span className="rounded-md bg-amber-100 px-2 py-0.5 text-xs font-bold uppercase text-amber-800">
                  {cutter.cutterType === 'cutting_maker' ? 'Cutting Maker' : 'Cutting Master'}
                </span>
                <span className="font-mono text-xs text-slate-500">
                  ID: #{cutter.id ? cutter.id.slice(-6) : '0000'}
                </span>
              </div>
              <h1 className="mt-0.5 text-xl font-black text-slate-900 sm:text-2xl">
                {cutter.khataName || `${cutter.name} Ledger`}
              </h1>
              {cutter.isActive === false && (
                <span className="mt-1 inline-flex rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-bold text-rose-700">
                  Inactive Cutter
                </span>
              )}
              {cutter.phone && (
                <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-500">
                  <Phone className="h-3.5 w-3.5" />
                  <span>{cutter.phone}</span>
                </p>
              )}
            </div>
          </div>

          {/* Action Buttons: [New Cutting (orange)] [Return Cutting (orange/red)] [Receive Cutting (blue)] */}
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            {onOpenIssueCutting && (
              <button
                type="button"
                onClick={onOpenIssueCutting}
                className="flex items-center gap-2 rounded-xl bg-amber-500 hover:bg-amber-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition active:scale-95"
              >
                <Scissors className="h-4 w-4" />
                New Cutting
              </button>
            )}
            {onOpenReturnCutting && (
              <button
                type="button"
                onClick={onOpenReturnCutting}
                className="flex items-center gap-2 rounded-xl bg-rose-600 hover:bg-rose-700 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition active:scale-95"
              >
                <RotateCcw className="h-4 w-4" />
                Return Cutting
              </button>
            )}
            {onOpenReceiveCutting && (
              <button
                type="button"
                onClick={onOpenReceiveCutting}
                className="flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition active:scale-95"
              >
                <Plus className="h-4 w-4" />
                Receive Cutting
              </button>
            )}
            {onOpenPaymentModal && (
              <>
                <button
                  type="button"
                  onClick={() => onOpenPaymentModal('cash_in')}
                  className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100 transition"
                >
                  Cash In
                </button>
                <button
                  type="button"
                  onClick={() => onOpenPaymentModal('cash_out')}
                  className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-800 hover:bg-rose-100 transition"
                >
                  Cash Out
                </button>
              </>
            )}
          </div>
        </div>

        {/* Metric Cards */}
        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
          <div className="rounded-xl border border-slate-100 bg-slate-50 p-4">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Total Given</span>
            <div className="mt-1 font-mono text-xl font-black text-slate-900 sm:text-2xl">
              {totalGivenPairs.toLocaleString()} <span className="text-xs font-normal text-slate-500">Pairs</span>
            </div>
          </div>
          <div className="rounded-xl border border-emerald-100 bg-emerald-50/60 p-4">
            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">Total Received</span>
            <div className="mt-1 font-mono text-xl font-black text-emerald-700 sm:text-2xl">
              {totalReceivedPairs.toLocaleString()} <span className="text-xs font-normal text-emerald-600">Pairs</span>
            </div>
          </div>
          <div className="rounded-xl border border-amber-100 bg-amber-50/60 p-4">
            <span className="text-[11px] font-bold uppercase tracking-wider text-amber-700">Pending Balance</span>
            <div className="mt-1 font-mono text-xl font-black text-amber-700 sm:text-2xl">
              {pendingPairs.toLocaleString()} <span className="text-xs font-normal text-amber-600">Pairs</span>
            </div>
          </div>
          <div className="rounded-xl border border-blue-100 bg-blue-50/60 p-4">
            <span className="text-[11px] font-bold uppercase tracking-wider text-blue-700">Cutting Total</span>
            <div className="mt-1 font-mono text-xl font-black text-blue-700 sm:text-2xl">
              Rs. {totalCuttingAmount.toLocaleString()}
            </div>
          </div>
        </div>

        <div className="mt-4 rounded-xl border border-blue-200 bg-blue-50/80 px-4 py-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-black">
          <span className="text-blue-900">
            Total Advance: <span className="font-mono text-slate-900">Rs. {advSummary.totalAdvance.toLocaleString()}</span>
          </span>
          <span className="text-blue-300">|</span>
          <span className="text-blue-900">
            Total Cutting Deducted: <span className="font-mono text-emerald-700">Rs. {advSummary.used.toLocaleString()}</span>
          </span>
          <span className="text-blue-300">|</span>
          <span className="text-blue-900">
            Remaining Advance: <span className={`font-mono ${advSummary.balance > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>Rs. {advSummary.balance.toLocaleString()}</span>
          </span>
        </div>
      </div>

      {/* Ledger Table Section */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden">
        <div className="border-b border-slate-200 p-4 sm:p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-base font-bold text-slate-900">Notebook Ledger &bull; {cutter.name}</h3>
              <p className="text-xs text-slate-500">Chronological cutting register with lot totals and running balances.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportPdf}
                className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 transition"
              >
                <FileText className="h-3.5 w-3.5" />
                Export PDF
              </button>
            </div>
          </div>

          {/* Filters & Search */}
          <div className="mt-4 flex flex-wrap items-center gap-2 sm:gap-3">
            <div className="relative min-w-[200px] flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Search by customer name, article, bill..."
                className="w-full rounded-lg border border-slate-300 py-1.5 pl-9 pr-3 text-xs focus:border-blue-500 focus:outline-none"
              />
            </div>
            <select
              value={dateFilter}
              onChange={e => setDateFilter(e.target.value as LedgerDateFilter)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700"
            >
              <option value="All Time">All Time</option>
              <option value="Today">Today</option>
              <option value="Last 7 Days">Last 7 Days</option>
              <option value="Last 30 Days">Last 30 Days</option>
              <option value="This Month">This Month</option>
              <option value="Last Month">Last Month</option>
              <option value="Others">Custom Range</option>
            </select>
            {dateFilter === 'Others' && (
              <div className="flex items-center gap-2 text-xs">
                <input
                  type="date"
                  value={fromDate}
                  onChange={e => setFromDate(e.target.value)}
                  className="rounded-lg border border-slate-300 px-2 py-1 text-xs"
                />
                <span>to</span>
                <input
                  type="date"
                  value={toDate}
                  onChange={e => setToDate(e.target.value)}
                  className="rounded-lg border border-slate-300 px-2 py-1 text-xs"
                />
              </div>
            )}
            <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-600">
              {visibleEntries.length} Entries
            </span>
          </div>
        </div>

        {/* Table Content */}
        {visibleEntries.length === 0 ? (
          <div className="p-12 text-center text-slate-400">
            <BookOpen className="mx-auto mb-2 h-8 w-8 opacity-40" />
            <p className="text-xs font-medium">
              {searchQuery ? 'No matching cutting records.' : `No entries in ${cutter.name}'s notebook yet.`}
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Select &quot;Issue Cutting&quot; or &quot;Receive Cutting&quot; above to record the first lot.
            </p>
          </div>
        ) : (
          <>
            {/* Mobile Card List (<= 768px) */}
            <div className="erp-mobile-only divide-y divide-slate-200 bg-white">
              {visibleEntries.map(entry => {
                const isReceive = entry.type === 'RECEIVE';
                const isReturn = entry.type === 'RETURN';
                const billLabel = entry.billNo && entry.billNo.trim() ? `Bill: ${entry.billNo.trim()}` : '-';
                const linkedOrder =
                  (entry.orderId ? orders.find(o => o.id === entry.orderId) : undefined) ||
                  (entry.orderNo
                    ? orders.find(o => o.orderNo === entry.orderNo && (!entry.customerName || o.customerName.trim().toLowerCase() === entry.customerName.trim().toLowerCase()))
                    : undefined);
                return (
                  <div key={`${entry.id}-mob`} className="p-3.5 bg-white space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[14px] font-bold text-slate-900 erp-wrap-text">
                          {entry.article || '-'} {entry.size ? `(Size ${entry.size})` : ''}
                        </div>
                        <div className="text-[11px] font-semibold text-slate-600 erp-wrap-text">
                          {entry.customerName || 'Stock - No Order'} &bull; {formatDate(entry.date)}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                          {billLabel}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className={`text-[15px] font-mono font-bold ${isReturn ? 'text-rose-600' : isReceive ? 'text-emerald-700' : 'text-slate-900'}`}>
                          {isReturn ? `-${Math.abs(entry.pairs)}` : entry.pairs} Pairs
                        </div>
                        <div className="text-[11px] font-mono font-bold text-blue-700">
                          Bal: Rs. {(entry.runningBalance || 0).toLocaleString()}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-100 text-[11px]">
                      {(() => {
                        const advInfo = getInlineAdvanceInfo(entry);
                        return (
                          <div className="text-slate-600 space-y-0.5">
                            <div>
                              Rate: Rs. {entry.rate || 0} &bull; Cutting Amt: <strong>Rs. {(entry.lotTotal || (entry.pairs * (entry.rate || 0))).toLocaleString()}</strong>
                            </div>
                            {(advInfo.deducted > 0 || advInfo.advBalanceAfter !== undefined) && (
                              <div className="text-[10px] font-mono">
                                {advInfo.deducted > 0 && (
                                  <span className="font-bold text-violet-700">Advance Deducted: -Rs. {advInfo.deducted.toLocaleString()} &bull; </span>
                                )}
                                {advInfo.advBalanceAfter !== undefined && (
                                  <span className="font-bold text-slate-700">Remaining Advance: Rs. {advInfo.advBalanceAfter.toLocaleString()}</span>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })()}
                      <div className="flex items-center gap-1.5">
                        {entry.orderNo && (
                          <button
                            type="button"
                            onClick={() => {
                              const target = orders.find(o => o.orderNo === entry.orderNo || o.id === entry.orderId);
                              if (target) {
                                setSelectedCompanyName(target.customerName);
                                setSelectedOrderId(target.id);
                                setActiveModule('order_detail');
                              } else if (entry.orderId) {
                                setSelectedCompanyName(entry.customerName || null);
                                setSelectedOrderId(entry.orderId);
                                setActiveModule('order_detail');
                              }
                            }}
                            className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 font-bold font-mono border border-blue-200 cursor-pointer"
                          >
                            {entry.orderNo}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            openArticleCuttingPdfPreview({
                              articleName: entry.articleTitle || entry.article || 'Article',
                              order: linkedOrder,
                              derivedMetrics: linkedOrder ? getOrderDerivedMetrics(linkedOrder) : null,
                              cuttingEntries,
                              cuttingTransactions,
                              cuttings,
                              extraCuttingTransfers,
                              cuttingStockTransfers,
                              deletedCuttingIds: deletedCuttingIdsList,
                              deliveryHistory,
                              orderDispatchHistory,
                              deletedDeliveryIds: deletedDeliveryIdsList,
                              factoryName: settings?.factoryName,
                              fallbackCustomerName: entry.customerName || 'Stock',
                              fallbackOrderNo: entry.orderNo || 'DirectStock',
                              fallbackDate: entry.date,
                              fallbackCutterId: cutter.id
                            });
                          }}
                          className="inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 hover:bg-rose-100 px-2 py-1 text-[10px] font-bold text-rose-700 cursor-pointer"
                          title="PDF Preview for this Article"
                        >
                          <FileText className="w-3 h-3 text-rose-600" />
                          <span>PDF</span>
                        </button>
                        {onEditEntry && (
                          <button
                            type="button"
                            onClick={() => onEditEntry(entry)}
                            className="p-1.5 rounded bg-slate-100 text-slate-700 cursor-pointer"
                            title="Edit"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {canDeleteRecords && onDeleteEntry && (
                          <button
                            type="button"
                            onClick={() => onDeleteEntry(entry)}
                            className="p-1.5 rounded bg-rose-50 text-rose-600 cursor-pointer"
                            title="Delete"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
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
              <table className="w-full min-w-[1280px] text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-600">
                  <tr>
                    <th className="px-4 py-3 sticky left-0 z-20 bg-slate-50 w-[108px] min-w-[108px]">1. Date</th>
                    <th className="px-4 py-3 sticky left-[108px] z-20 bg-slate-50 min-w-[132px] shadow-[4px_0_8px_-4px_rgba(15,23,42,0.12)]">Bill / Gate Pass No</th>
                    <th className="px-4 py-3">2. Customer</th>
                    <th className="px-4 py-3">3. Order No / PO No</th>
                    <th className="px-4 py-3">4. Article</th>
                    <th className="px-4 py-3">5. Size</th>
                    <th className="px-4 py-3 text-right">6. Pairs</th>
                    <th className="px-4 py-3 text-right">7. Rate</th>
                    <th className="px-4 py-3 text-right">8. Cutting Amount</th>
                    <th className="px-4 py-3 text-right bg-violet-50/70 text-violet-900">Advance Deducted</th>
                    <th className="px-4 py-3 text-right bg-amber-50/70 text-amber-900">Remaining Advance</th>
                    <th className="px-4 py-3 text-right">9. Running Balance</th>
                    {(onEditEntry || (canDeleteRecords && onDeleteEntry) || onReturnCutting) && (
                      <th className="px-4 py-3 text-center">10. Actions</th>
                    )}
                    <th className="px-3 py-3 text-center">PDF</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                  {visibleEntries.map(entry => {
                    const isReceive = entry.type === 'RECEIVE';
                    const isReturn = entry.type === 'RETURN';
                    const billDisplay = entry.billNo && entry.billNo.trim() ? `Bill: ${entry.billNo.trim()}` : '-';
                    const advInfo = getInlineAdvanceInfo(entry);
                    const linkedOrder =
                      (entry.orderId ? orders.find(o => o.id === entry.orderId) : undefined) ||
                      (entry.orderNo
                        ? orders.find(o => o.orderNo === entry.orderNo && (!entry.customerName || o.customerName.trim().toLowerCase() === entry.customerName.trim().toLowerCase()))
                        : undefined);
                    return (
                      <tr key={entry.id} className="group hover:bg-slate-50 transition-colors">
                        <td className="px-4 py-3 font-mono text-slate-600 whitespace-nowrap sticky left-0 z-10 bg-white group-hover:bg-slate-50 w-[108px] min-w-[108px]">
                          {formatDate(entry.date)}
                        </td>
                        <td className="px-4 py-3 font-mono text-[11px] text-slate-500 whitespace-nowrap sticky left-[108px] z-10 bg-white group-hover:bg-slate-50 min-w-[132px] shadow-[4px_0_8px_-4px_rgba(15,23,42,0.12)]">
                          {billDisplay}
                        </td>
                        <td className="px-4 py-3 font-semibold text-slate-900">
                          {entry.customerName || 'Stock - No Order'}
                        </td>
                        <td className="px-4 py-3">
                          {entry.orderNo ? (
                            <button
                              type="button"
                              onClick={() => {
                                const target = orders.find(o => o.orderNo === entry.orderNo || o.id === entry.orderId);
                                if (target) {
                                  setSelectedCompanyName(target.customerName);
                                  setSelectedOrderId(target.id);
                                  setActiveModule('order_detail');
                                } else if (entry.orderId) {
                                  setSelectedCompanyName(entry.customerName || null);
                                  setSelectedOrderId(entry.orderId);
                                  setActiveModule('order_detail');
                                }
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-blue-50 text-blue-700 font-bold font-mono text-[11px] border border-blue-200 hover:bg-blue-100 hover:text-blue-900 transition cursor-pointer"
                              title={`Click to view Order ${entry.orderNo}`}
                            >
                              <span>{entry.orderNo}</span>
                              <span className="text-[10px]">&rarr;</span>
                            </button>
                          ) : (
                            <span className="text-slate-400 font-mono text-[11px]">Stock - No Order</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <span className="font-semibold text-slate-800">{entry.article || '-'}</span>
                        </td>
                        <td className="px-4 py-3 text-slate-500">{entry.size || '-'}</td>
                        <td className="px-4 py-3 text-right font-mono font-bold">
                          <span className={isReturn ? 'text-rose-600' : isReceive ? 'text-emerald-700' : 'text-slate-900'}>
                            {isReturn ? `-${Math.abs(entry.pairs)}` : entry.pairs}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-slate-600">
                          Rs. {entry.rate || 0}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-slate-900">
                          Rs. {(entry.lotTotal || (entry.pairs * (entry.rate || 0))).toLocaleString()}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-bold bg-violet-50/30 text-violet-800 whitespace-nowrap">
                          {advInfo.deducted > 0 ? `-Rs. ${advInfo.deducted.toLocaleString()}` : <span className="text-slate-300 font-normal">—</span>}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-bold bg-amber-50/30 text-amber-900 whitespace-nowrap">
                          {advInfo.advBalanceAfter !== undefined ? `Rs. ${advInfo.advBalanceAfter.toLocaleString()}` : <span className="text-slate-300 font-normal">—</span>}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-blue-700">
                          Rs. {(entry.runningBalance || 0).toLocaleString()}
                        </td>
                        {(onEditEntry || (canDeleteRecords && onDeleteEntry) || onReturnCutting) && (
                          <td className="px-4 py-3 text-center">
                            <div className="flex items-center justify-center gap-1">
                              {onEditEntry && (
                                <button
                                  type="button"
                                  onClick={() => onEditEntry(entry)}
                                  className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                                  title="Edit"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                              )}
                              {canDeleteRecords && onDeleteEntry && (
                                <button
                                  type="button"
                                  onClick={() => onDeleteEntry(entry)}
                                  className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                                  title="Delete"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        )}
                        <td className="px-3 py-3 text-center">
                          <button
                            type="button"
                            onClick={() => {
                              openArticleCuttingPdfPreview({
                                articleName: entry.articleTitle || entry.article || 'Article',
                                order: linkedOrder,
                                derivedMetrics: linkedOrder ? getOrderDerivedMetrics(linkedOrder) : null,
                                cuttingEntries,
                                cuttingTransactions,
                                cuttings,
                                extraCuttingTransfers,
                                cuttingStockTransfers,
                                deletedCuttingIds: deletedCuttingIdsList,
                                deliveryHistory,
                                orderDispatchHistory,
                                deletedDeliveryIds: deletedDeliveryIdsList,
                                factoryName: settings?.factoryName,
                                fallbackCustomerName: entry.customerName || 'Stock',
                                fallbackOrderNo: entry.orderNo || 'DirectStock',
                                fallbackDate: entry.date,
                                fallbackCutterId: cutter.id
                              });
                            }}
                            className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 hover:bg-rose-100 px-2 py-1 text-[10px] font-bold text-rose-700 cursor-pointer transition"
                            title={`PDF Preview for Article ${entry.articleTitle || entry.article}`}
                          >
                            <FileText className="w-3 h-3 text-rose-600" />
                            <span>PDF</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </DragScrollDiv>
          </>
        )}
      </div>
    </div>
  );
};
