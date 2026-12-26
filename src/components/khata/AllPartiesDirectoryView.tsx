import React, { useDeferredValue, useMemo, useState } from 'react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { ArrowLeft, ChevronRight, Download, Eye, EyeOff, History, Printer, Search, Share2, SlidersHorizontal, Users } from 'lucide-react';
import { openPdfInViewer, sharePdfDocument } from '../../utils/pdfViewerBus';
import { formatDDMMYYYY, getExportSellerName } from '../../utils/exportLedgerPdf';
import { DragScrollDiv } from '../../hooks/useDragToScroll';
import { LazyLoadFooter, useLazyVisibleCount } from '../../hooks/useLazyVisibleCount';
import { formatJobHolderDateNoTime } from '../../utils/advanceLedger';
import { getBalanceColor, getBalancePdfColors } from '../../utils/ledgerBalanceColor';

export interface DigiKhataPartyRow {
  id: string;
  scope: 'local' | 'export' | 'advance';
  name: string;
  phone?: string;
  category?: string;
  lastActivity?: string;
  entityKind: 'party' | 'banda';
  /** Positive => You Will Get (Red), Negative => You Will Give (Green), 0 => Settled */
  balance: number;
}

interface AllPartiesDirectoryViewProps {
  rows: DigiKhataPartyRow[];
  currency?: string;
  companyName?: string;
  onOpenParty: (row: DigiKhataPartyRow) => void;
  onOpenAllTransactions?: () => void;
  onBack: () => void;
}

const fmtAmt = (val: number, currency = 'Rs.') =>
  Math.round(Math.abs(val)) === 0
    ? '0'
    : `${currency} ${Math.round(Math.abs(val)).toLocaleString('en-IN')}`;

const getMonogram = (name: string) => {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'PT';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
};

export const AllPartiesDirectoryView: React.FC<AllPartiesDirectoryViewProps> = ({
  rows,
  currency = 'Rs.',
  companyName,
  onOpenParty,
  onOpenAllTransactions,
  onBack
}) => {
  const [filterKind, setFilterKind] = useState<'all' | 'party' | 'banda'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [includeZeroBalance, setIncludeZeroBalance] = useState<boolean>(false);
  const [hideBalances, setHideBalances] = useState(false);

  const filteredRows = useMemo(() => {
    const q = deferredSearchQuery.trim().toLowerCase();
    return (rows || [])
      .filter(r => {
        if (filterKind !== 'all' && r.entityKind !== filterKind) return false;
        if (!includeZeroBalance && Math.abs(Number(r.balance) || 0) < 0.005) return false;
        if (!q) return true;
        return (
          String(r.name || '').toLowerCase().includes(q) ||
          String(r.phone || '').toLowerCase().includes(q) ||
          String(r.category || '').toLowerCase().includes(q) ||
          (r.entityKind === 'banda' ? 'individual' : 'party').includes(q)
        );
      })
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base' }));
  }, [rows, filterKind, deferredSearchQuery, includeZeroBalance]);

  const lazyRows = useLazyVisibleCount(filteredRows.length, {
    initialCount: 40,
    step: 40,
    resetKey: `${filterKind}|${deferredSearchQuery}|${includeZeroBalance}`
  });

  const totals = useMemo(() => {
    let totalGive = 0;
    let totalGet = 0;
    filteredRows.forEach(r => {
      const bal = Math.abs(r.balance) < 0.005 ? 0 : r.balance;
      if (bal < 0) totalGive += Math.abs(bal);
      else if (bal > 0) totalGet += bal;
    });
    const netBalance = totalGet - totalGive;
    return { totalGive, totalGet, netBalance };
  }, [filteredRows]);

  const sellerName = getExportSellerName(companyName || 'HIGH AIMS ENTERPRISES');

  const buildPdfDoc = () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pageWidth = doc.internal.pageSize.getWidth();

    doc.setDrawColor(15, 23, 42);
    doc.rect(14, 10, pageWidth - 28, 16, 'S');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13.5);
    doc.setTextColor(15, 23, 42);
    doc.text(`${sellerName} — All Parties List`, 18, 17.5);
    doc.setFontSize(9);
    let sx = 18;
    const prefixSeg = `Date: ${formatDDMMYYYY(new Date().toISOString())}   |   Parties: ${filteredRows.length}   |   `;
    doc.setTextColor(51, 65, 85);
    doc.text(prefixSeg, sx, 23);
    sx += doc.getTextWidth(prefixSeg);
    const giveSeg = `You Will Give: ${currency} ${Math.round(totals.totalGive).toLocaleString('en-IN')}`;
    doc.setTextColor(22, 163, 74);
    doc.text(giveSeg, sx, 23);
    sx += doc.getTextWidth(giveSeg);
    doc.setTextColor(51, 65, 85);
    doc.text('   |   ', sx, 23);
    sx += doc.getTextWidth('   |   ');
    const getSeg = `You Will Get: ${currency} ${Math.round(totals.totalGet).toLocaleString('en-IN')}`;
    doc.setTextColor(220, 38, 38);
    doc.text(getSeg, sx, 23);

    autoTable(doc, {
      startY: 31,
      margin: { left: 14, right: 14, bottom: 16 },
      theme: 'grid',
      head: [['Party Name', 'Category', 'You Will Get', 'You Will Give', 'Total Balance']],
      body:
        filteredRows.length > 0
          ? filteredRows.map(r => {
              const bal = Math.abs(r.balance) < 0.005 ? 0 : r.balance;
              const get = bal > 0 ? bal : 0;
              const give = bal < 0 ? Math.abs(bal) : 0;
              const typeStr = r.category || (r.entityKind === 'banda' ? 'Individual' : 'Party');
              const balLabel = bal === 0 ? `${currency} 0 (Settled)` : `${fmtAmt(bal, currency)} (${bal > 0 ? 'You Will Get' : 'You Will Give'})`;
              return [
                r.name,
                typeStr,
                get > 0 ? `${currency} ${Math.round(get).toLocaleString('en-IN')}` : `${currency} 0`,
                give > 0 ? `${currency} ${Math.round(give).toLocaleString('en-IN')}` : `${currency} 0`,
                balLabel
              ];
            })
          : [['No parties found', '-', `${currency} 0`, `${currency} 0`, `${currency} 0 (Settled)`]],
      foot: [
        [
          'GRAND TOTAL',
          `${filteredRows.length} Parties`,
          `${currency} ${Math.round(totals.totalGet).toLocaleString('en-IN')}`,
          `${currency} ${Math.round(totals.totalGive).toLocaleString('en-IN')}`,
          `${fmtAmt(totals.netBalance, currency)} (${Math.abs(totals.netBalance) < 0.005 ? 'Settled' : totals.netBalance > 0 ? 'You Will Get' : 'You Will Give'})`
        ]
      ],
      styles: { fontSize: 8.2, cellPadding: 2.2, textColor: [15, 23, 42], lineColor: [71, 85, 105] },
      headStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold', lineColor: [30, 41, 59] },
      footStyles: { fillColor: [239, 246, 255], textColor: [15, 23, 42], fontStyle: 'bold', lineColor: [30, 41, 59] },
      columnStyles: {
        1: { cellWidth: 28 },
        2: { halign: 'right', cellWidth: 28, fontStyle: 'bold', textColor: [220, 38, 38] },
        3: { halign: 'right', cellWidth: 28, fontStyle: 'bold', textColor: [22, 163, 74] },
        4: { halign: 'right', cellWidth: 42, fontStyle: 'bold' }
      },
      didParseCell: data => {
        if (data.section === 'head') {
          if (data.column.index === 2) {
            data.cell.styles.textColor = [220, 38, 38];
            data.cell.styles.fillColor = [254, 242, 242];
          }
          if (data.column.index === 3) {
            data.cell.styles.textColor = [22, 163, 74];
            data.cell.styles.fillColor = [240, 253, 244];
          }
        }
        if (data.section === 'body') {
          if (data.column.index === 2) {
            data.cell.styles.fillColor = [254, 242, 242];
            data.cell.styles.textColor = [220, 38, 38];
          }
          if (data.column.index === 3) {
            data.cell.styles.fillColor = [240, 253, 244];
            data.cell.styles.textColor = [22, 163, 74];
          }
          if (data.column.index === 4) {
            const r = filteredRows[data.row.index];
            if (r) {
              const pdfColors = getBalancePdfColors(Number(r.balance) || 0, r.scope);
              data.cell.styles.textColor = pdfColors.textRgb;
              data.cell.styles.fillColor = pdfColors.fillRgb;
            }
          }
        }
        if (data.section === 'foot') {
          if (data.column.index === 2) {
            data.cell.styles.textColor = [220, 38, 38];
            data.cell.styles.fillColor = [254, 242, 242];
          }
          if (data.column.index === 3) {
            data.cell.styles.textColor = [22, 163, 74];
            data.cell.styles.fillColor = [240, 253, 244];
          }
          if (data.column.index === 4) {
            const nb = Math.abs(totals.netBalance) < 0.005 ? 0 : totals.netBalance;
            data.cell.styles.textColor = nb > 0 ? [220, 38, 38] : nb < 0 ? [22, 163, 74] : [100, 116, 139];
            data.cell.styles.fillColor = nb > 0 ? [254, 242, 242] : nb < 0 ? [240, 253, 244] : [248, 250, 252];
          }
        }
      }
    });

    const fileName = 'all-parties-list.pdf';
    const docTitle = `${sellerName} — All Parties List`;
    return { doc, fileName, docTitle };
  };

  const handleDownloadPdf = () => {
    const { doc, fileName, docTitle } = buildPdfDoc();
    openPdfInViewer(doc, fileName, { title: docTitle });
  };

  const handleSharePdf = async () => {
    const { doc, fileName, docTitle } = buildPdfDoc();
    await sharePdfDocument(doc, fileName, docTitle);
  };

  return (
    <div className="w-full min-w-0 bg-white">
      <div className="bg-white rounded-none sm:rounded-2xl border-0 sm:border border-slate-200 shadow-xs overflow-hidden flex flex-col h-[calc(100dvh-4rem)] sm:h-auto lg:min-h-[calc(100dvh-6rem)]">
        {/* 1. Compact Blue Header */}
        <div className="bg-blue-700 text-white px-4 py-3 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onBack}
              title="Back"
              aria-label="Back"
              className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 text-white cursor-pointer shrink-0 print:hidden transition"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-[18px] font-black tracking-tight truncate">
                  All Parties
                </h1>
                <span className="px-2 py-0.5 rounded-md bg-white/20 text-[11px] font-extrabold uppercase tracking-wider text-white shrink-0">
                  {filteredRows.length}
                </span>
              </div>
              <p className="hidden sm:block text-[11px] font-semibold text-blue-100 truncate">
                {sellerName} &mdash; Unified Directory
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 print:hidden shrink-0">
            <div className="inline-flex items-center rounded-lg bg-white/15 border border-white/25 p-0.5 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => setIncludeZeroBalance(false)}
                className={`px-2 py-1 rounded-md transition cursor-pointer ${
                  !includeZeroBalance ? 'bg-white text-blue-800 shadow-2xs' : 'text-white hover:bg-white/15'
                }`}
              >
                No 0
              </button>
              <button
                type="button"
                onClick={() => setIncludeZeroBalance(true)}
                className={`px-2 py-1 rounded-md transition cursor-pointer ${
                  includeZeroBalance ? 'bg-white text-blue-800 shadow-2xs' : 'text-white hover:bg-white/15'
                }`}
              >
                With 0
              </button>
            </div>
            <button
              type="button"
              onClick={() => window.print()}
              title="Print"
              aria-label="Print"
              className="hidden sm:inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 text-white cursor-pointer transition"
            >
              <Printer className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleDownloadPdf}
              title="Download PDF"
              aria-label="Download PDF"
              className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg bg-white text-blue-800 hover:bg-blue-50 text-[12px] font-black shadow-xs cursor-pointer transition"
            >
              <Download className="w-3.5 h-3.5" />
              <span>PDF</span>
            </button>
            {onOpenAllTransactions && (
              <button
                type="button"
                onClick={onOpenAllTransactions}
                title="All Transactions"
                aria-label="All Transactions"
                className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 text-white text-[12px] font-black cursor-pointer transition whitespace-nowrap"
              >
                <History className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">All Transactions</span>
                <span className="sm:hidden">All Tx</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleSharePdf}
              title="Share PDF"
              aria-label="Share PDF"
              className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 text-[12px] font-black shadow-xs cursor-pointer transition"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>Share</span>
            </button>
          </div>
        </div>

        {/* 2. Tabs Strip */}
        <div className="bg-white border-b border-slate-200 px-3 flex items-center gap-1 overflow-x-auto no-scrollbar shrink-0 print:hidden">
          {(
            [
              { key: 'all', label: 'All' },
              { key: 'party', label: 'Parties' },
              { key: 'banda', label: 'Individuals' }
            ] as const
          ).map(chip => {
            const active = filterKind === chip.key;
            return (
              <button
                key={chip.key}
                type="button"
                onClick={() => setFilterKind(chip.key)}
                className={`relative px-3.5 py-2.5 text-[14px] font-bold transition cursor-pointer whitespace-nowrap shrink-0 ${
                  active ? 'text-blue-700' : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <span>{chip.label}</span>
                {active && (
                  <span className="absolute left-2 right-2 bottom-0 h-[3px] rounded-t-full bg-blue-700" />
                )}
              </button>
            );
          })}
        </div>

        {/* 3. Hide Balance Toggle + 2 Summary Cards */}
        <div className="bg-white px-4 pt-3 pb-2.5 border-b border-slate-100 shrink-0 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setHideBalances(prev => !prev)}
              className="inline-flex items-center gap-1.5 text-[13px] font-bold text-slate-600 hover:text-blue-700 cursor-pointer"
            >
              {hideBalances ? (
                <Eye className="w-4 h-4 text-slate-500" />
              ) : (
                <EyeOff className="w-4 h-4 text-slate-500" />
              )}
              <span>{hideBalances ? 'Show Balance' : 'Hide Balance'}</span>
            </button>
            <span className="text-[12px] font-bold text-slate-400">
              {filteredRows.length} Accounts
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => onOpenAllTransactions?.()}
              className={`rounded-xl bg-green-50/75 border border-green-200/80 px-3.5 py-2.5 text-left transition ${
                onOpenAllTransactions ? 'hover:bg-green-100/70 cursor-pointer' : 'cursor-default'
              }`}
            >
              <div className="text-[12px] font-bold text-[#16A34A]">You will give</div>
              <div className="mt-0.5 text-[16px] sm:text-[18px] font-black font-mono tabular-nums text-[#16A34A] whitespace-nowrap truncate">
                {hideBalances ? '•••••' : `${currency} ${Math.round(totals.totalGive).toLocaleString('en-IN')}`}
              </div>
            </button>
            <button
              type="button"
              onClick={() => onOpenAllTransactions?.()}
              className={`rounded-xl bg-red-50/75 border border-red-200/80 px-3.5 py-2.5 text-left transition ${
                onOpenAllTransactions ? 'hover:bg-red-100/70 cursor-pointer' : 'cursor-default'
              }`}
            >
              <div className="text-[12px] font-bold text-[#DC2626]">You will get</div>
              <div className="mt-0.5 text-[16px] sm:text-[18px] font-black font-mono tabular-nums text-[#DC2626] whitespace-nowrap truncate">
                {hideBalances ? '•••••' : `${currency} ${Math.round(totals.totalGet).toLocaleString('en-IN')}`}
              </div>
            </button>
          </div>
        </div>

        {/* 4. Search & Action Bar */}
        <div className="px-4 py-2.5 bg-white border-b border-slate-100 shrink-0 print:hidden">
          <div className="flex items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder={`Search ${filteredRows.length} Parties or Individuals...`}
                className="w-full pl-9 pr-3 py-2 text-[14px] rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-blue-600 focus:outline-none text-slate-900 placeholder:text-slate-400"
              />
            </div>
            <button
              type="button"
              onClick={() => setIncludeZeroBalance(prev => !prev)}
              title={includeZeroBalance ? 'Showing 0 Balances' : 'Hiding 0 Balances'}
              className={`h-10 px-2.5 rounded-xl border text-[12px] font-bold inline-flex items-center gap-1 cursor-pointer shrink-0 transition ${
                includeZeroBalance
                  ? 'bg-blue-50 border-blue-400 text-blue-700'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{includeZeroBalance ? 'With 0' : 'No 0'}</span>
            </button>
          </div>
        </div>

        {/* 5. Mobile Spacious App-Grade List (< 768px) */}
        <div
          onScroll={lazyRows.onScroll}
          className="erp-mobile-only erp-scroll-list flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y bg-white"
        >
          {filteredRows.length === 0 ? (
            <div className="py-16 px-4 text-center text-slate-400 text-[15px]">
              <Users className="w-10 h-10 text-slate-300 mx-auto mb-2" />
              <p>No parties matched your filter.</p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredRows.slice(0, lazyRows.visibleCount).map(row => {
                const cleanBal = Math.abs(row.balance) < 0.005 ? 0 : row.balance;
                const balSpec = getBalanceColor(cleanBal, row.scope);
                const balTextColor = cleanBal === 0 ? 'text-slate-500' : balSpec.textClass;
                const balHint = balSpec.shortHint;
                const lastAct = row.lastActivity
                  ? formatJobHolderDateNoTime(row.lastActivity, row.lastActivity)
                  : '-';
                const typeTag = row.category || (row.entityKind === 'banda' ? 'Individual' : 'Party');

                return (
                  <div
                    key={`mob-${row.scope}-${row.id}`}
                    onClick={() => onOpenParty(row)}
                    className="erp-list-row px-4 py-3.5 bg-white active:bg-blue-50/70 cursor-pointer flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="w-11 h-11 rounded-full font-black text-[13px] flex items-center justify-center shrink-0 border bg-blue-50 text-blue-700 border-blue-200">
                        {getMonogram(row.name)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-[15.5px] text-slate-900 truncate leading-snug">
                          {row.name}
                        </div>
                        <div className="text-[12px] text-slate-500 font-medium mt-0.5 truncate">
                          {typeTag} &middot; {lastAct}
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0 whitespace-nowrap">
                      <div className={`font-mono font-black text-[15.5px] tabular-nums ${balTextColor}`}>
                        {hideBalances ? '•••••' : fmtAmt(cleanBal, currency)}
                      </div>
                      <div className={`text-[12px] font-bold mt-0.5 ${balTextColor}`}>
                        {balHint}
                      </div>
                    </div>
                  </div>
                );
              })}
              <LazyLoadFooter
                visibleCount={lazyRows.visibleCount}
                totalCount={filteredRows.length}
                hasMore={lazyRows.hasMore}
                onLoadMore={lazyRows.loadMore}
                label="parties"
              />
            </div>
          )}
        </div>

        {/* 6. Desktop Table (>= 768px) */}
        <div className="erp-desktop-only flex-1 min-h-0">
          <DragScrollDiv className="overflow-x-auto">
            <table className="w-full min-w-[780px] text-left border-collapse text-[14px]">
              <thead>
                <tr className="bg-blue-700 text-white text-[13px] font-bold uppercase tracking-wider">
                  <th className="px-4 sm:px-6 py-3.5">Party / Individual Name</th>
                  <th className="px-4 py-3.5">Category / Type</th>
                  <th className="px-4 py-3.5 whitespace-nowrap">Last Activity</th>
                  <th className="px-4 py-3.5 text-right bg-green-50/95 text-[#16A34A]">You Will Give</th>
                  <th className="px-4 py-3.5 text-right bg-red-50/95 text-[#DC2626]">You Will Get</th>
                  <th className="px-4 sm:px-6 py-3.5 text-right">Balance</th>
                  <th className="px-3 py-3.5 w-14 text-center"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[14px]">
                {filteredRows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-6 py-10 text-center text-slate-400 font-semibold">
                      No parties matched your filter.
                    </td>
                  </tr>
                ) : (
                  filteredRows.slice(0, lazyRows.visibleCount).map(row => {
                    const cleanBal = Math.abs(row.balance) < 0.005 ? 0 : row.balance;
                    const giveAmt = cleanBal < 0 ? Math.abs(cleanBal) : 0;
                    const getAmt = cleanBal > 0 ? cleanBal : 0;
                    const lastAct = row.lastActivity
                      ? formatJobHolderDateNoTime(row.lastActivity, row.lastActivity)
                      : '-';
                    return (
                      <tr
                        key={`${row.scope}-${row.id}`}
                        onClick={() => onOpenParty(row)}
                        className="hover:bg-blue-50/60 cursor-pointer transition-colors"
                      >
                        <td className="px-4 sm:px-6 py-3.5 font-extrabold text-slate-900 text-sm sm:text-base">
                          {row.name}
                        </td>
                        <td className="px-4 py-3.5">
                          <span
                            className={`inline-block px-2.5 py-0.5 rounded-md text-xs font-black ${
                              row.entityKind === 'banda'
                                ? 'bg-indigo-50 text-indigo-800 border border-indigo-200'
                                : 'bg-blue-50 text-blue-800 border border-blue-200'
                            }`}
                          >
                            {row.category || (row.entityKind === 'banda' ? 'Individual' : 'Party')}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 font-mono text-xs sm:text-sm font-semibold text-slate-600 whitespace-nowrap">
                          {lastAct}
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono tabular-nums font-black text-sm sm:text-base text-[#16A34A] whitespace-nowrap">
                          {hideBalances ? '•••••' : giveAmt > 0 ? fmtAmt(giveAmt, currency) : <span className="text-slate-300">0</span>}
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono tabular-nums font-black text-sm sm:text-base text-[#DC2626] whitespace-nowrap">
                          {hideBalances ? '•••••' : getAmt > 0 ? fmtAmt(getAmt, currency) : <span className="text-slate-300">0</span>}
                        </td>
                        <td className="px-4 sm:px-6 py-3.5 text-right font-mono tabular-nums font-black text-[14px] whitespace-nowrap">
                          {hideBalances ? (
                            <span className="text-slate-500">•••••</span>
                          ) : cleanBal === 0 ? (
                            <span className="text-slate-500 font-bold">0 (Settled)</span>
                          ) : (
                            <span className={getBalanceColor(cleanBal, row.scope).textClass}>{fmtAmt(cleanBal, currency)}</span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-center">
                          <span
                            aria-label={`Open ${row.name}`}
                            className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-blue-200 bg-blue-50 text-blue-700"
                          >
                            <ChevronRight className="w-4 h-4" />
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
                <LazyLoadFooter
                  visibleCount={lazyRows.visibleCount}
                  totalCount={filteredRows.length}
                  hasMore={lazyRows.hasMore}
                  onLoadMore={lazyRows.loadMore}
                  label="parties"
                  asTableRow
                  colSpan={7}
                />
              </tbody>
              <tfoot>
                <tr className="bg-blue-50 border-t-2 border-blue-300 font-black text-[14px] text-slate-900">
                  <td className="px-4 sm:px-6 py-3.5">GRAND TOTAL ({filteredRows.length})</td>
                  <td className="px-4 py-3.5 text-[13px] text-blue-800">
                    {filterKind === 'all' ? 'All Accounts' : filterKind === 'banda' ? 'Individuals Only' : 'Parties Only'}
                  </td>
                  <td className="px-4 py-3.5"></td>
                  <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[#16A34A] whitespace-nowrap">
                    {hideBalances ? '•••••' : `${currency} ${Math.round(totals.totalGive).toLocaleString('en-IN')}`}
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[#DC2626] whitespace-nowrap">
                    {hideBalances ? '•••••' : `${currency} ${Math.round(totals.totalGet).toLocaleString('en-IN')}`}
                  </td>
                  <td
                    className={`px-4 sm:px-6 py-3.5 text-right font-mono tabular-nums whitespace-nowrap ${
                      Math.abs(totals.netBalance) < 0.005
                        ? 'text-slate-600'
                        : totals.netBalance > 0
                          ? 'text-[#DC2626]'
                          : 'text-[#16A34A]'
                    }`}
                  >
                    {hideBalances ? '•••••' : `${fmtAmt(totals.netBalance, currency)} (${Math.abs(totals.netBalance) < 0.005 ? 'Settled' : totals.netBalance > 0 ? 'You Will Get' : 'You Will Give'})`}
                  </td>
                  <td className="px-3 py-3.5"></td>
                </tr>
              </tfoot>
            </table>
          </DragScrollDiv>
        </div>
      </div>
    </div>
  );
};
