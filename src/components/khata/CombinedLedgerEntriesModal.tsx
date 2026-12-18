import React, { useEffect, useMemo, useState } from 'react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  ArrowLeft,
  Eye,
  FileText,
  Layers,
  Paperclip,
  Plus,
  Printer,
  Search,
  Share2,
  X
} from 'lucide-react';
import { DragScrollDiv } from '../../hooks/useDragToScroll';
import { formatCurrency } from '../../utils/factoryFormatters';
import {
  formatLedgerEntryDisplay,
  getBalanceColor,
  getBalancePdfColors,
  getLedgerRowBalanceClass,
  getLedgerRowBalanceRgb,
  LedgerBalanceScope,
  SETTLED_RGB,
  YOU_GAVE_RGB,
  YOU_GAVE_TEXT_CLASS,
  YOU_GOT_RGB,
  YOU_GOT_TEXT_CLASS
} from '../../utils/ledgerBalanceColor';
import {
  formatDDMMYYYY,
  formatKhataDateTime,
  getExportSellerName
} from '../../utils/exportLedgerPdf';
import { openPdfInViewer, sharePdfDocument } from '../../utils/pdfViewerBus';

export interface CombinedLedgerEntryItem {
  id: string;
  partyId: string;
  partyName: string;
  categoryLabel?: string;
  date: string;
  createdAt?: string;
  sortKey: string;
  isRealBill: boolean;
  billNo?: string;
  detail: string;
  itemsCount?: number;
  hasAttachments?: boolean;
  youGave: number;
  youGot: number;
  partyBalanceAfter: number;
  isCancelled?: boolean;
  isOpening?: boolean;
  onClick?: () => void;
}

interface CombinedLedgerEntriesModalProps {
  isOpen: boolean;
  ledgerTitle: string;
  ledgerBadge: string;
  entries: CombinedLedgerEntryItem[];
  totalWillGive: number;
  totalWillGet: number;
  netBalance: number;
  currency?: string;
  companyName?: string;
  activeCombineLabel?: string | null;
  onClearCombineCategories?: () => void;
  onOpenCombineCategories?: () => void;
  onOpenAllBills?: () => void;
  onOpenNewParty?: () => void;
  onOpenReport?: () => void;
  onOpenParty?: (partyId: string) => void;
  onClose: () => void;
}

const fmtRs = (val: number, currency = 'Rs.') =>
  `${currency} ${Math.abs(Number(val) || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

export const CombinedLedgerEntriesModal: React.FC<CombinedLedgerEntriesModalProps> = ({
  isOpen,
  ledgerTitle,
  ledgerBadge,
  entries,
  totalWillGive,
  totalWillGet,
  netBalance,
  currency = 'Rs.',
  companyName,
  activeCombineLabel,
  onClearCombineCategories,
  onOpenCombineCategories,
  onOpenAllBills,
  onOpenNewParty,
  onOpenReport,
  onOpenParty,
  onClose
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [entryFilter, setEntryFilter] = useState<'all' | 'bills' | 'payments'>('all');

  useEffect(() => {
    if (!isOpen) return;
    setSearchQuery('');
    setEntryFilter('all');
  }, [isOpen, ledgerBadge]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const sortedNewestFirst = useMemo(() => {
    return [...entries].sort((a, b) => b.sortKey.localeCompare(a.sortKey));
  }, [entries]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sortedNewestFirst.filter(item => {
      if (entryFilter === 'bills' && !item.isRealBill) return false;
      if (entryFilter === 'payments' && item.isRealBill) return false;
      if (!q) return true;
      const disp = formatLedgerEntryDisplay({
        isRealBill: Boolean(item.isRealBill),
        billNo: item.billNo,
        detail: item.detail,
        itemsCount: item.itemsCount,
        fallback: 'Entry'
      });
      return (
        item.partyName.toLowerCase().includes(q) ||
        (item.categoryLabel || '').toLowerCase().includes(q) ||
        (disp.billNoLabel || '').toLowerCase().includes(q) ||
        disp.detailText.toLowerCase().includes(q) ||
        (item.date || '').toLowerCase().includes(q)
      );
    });
  }, [sortedNewestFirst, entryFilter, searchQuery]);

  const visibleTotals = useMemo(() => {
    return filteredEntries.reduce(
      (acc, r) => {
        if (!r.isCancelled) {
          acc.youGave += Number(r.youGave) || 0;
          acc.youGot += Number(r.youGot) || 0;
        }
        return acc;
      },
      { youGave: 0, youGot: 0 }
    );
  }, [filteredEntries]);

  if (!isOpen) return null;

  const effectiveScope: LedgerBalanceScope =
    ledgerBadge.toLowerCase().includes('local')
      ? 'local'
      : ledgerBadge.toLowerCase().includes('advance')
        ? 'advance'
        : 'export';
  const netBalColor = getBalanceColor(netBalance, effectiveScope);
  const netBalPdf = getBalancePdfColors(netBalance, effectiveScope);
  const sellerName = getExportSellerName(companyName || 'HIGH AIMS ENTERPRISES');

  const buildPdfDoc = () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pageWidth = doc.internal.pageSize.getWidth();
    const chronological = [...filteredEntries].reverse();

    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.45);
    doc.rect(10, 10, pageWidth - 20, 17, 'S');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.setTextColor(0, 0, 0);
    doc.text(sellerName, 14, 20.5);
    doc.setFontSize(10.5);
    doc.setTextColor(30, 64, 175);
    doc.text(`${ledgerTitle.toUpperCase()} — COMBINE ENTRIES`, pageWidth - 14, 20.5, { align: 'right' });

    doc.setFontSize(9.5);
    doc.setTextColor(0, 0, 0);
    doc.text(
      `Total You Will Give: ${fmtRs(totalWillGive, currency)}   |   Total You Will Get: ${fmtRs(totalWillGet, currency)}   |   Total Balance: ${fmtRs(netBalance, currency)} (${netBalColor.englishFull})`,
      10,
      34
    );
    doc.setFontSize(8.5);
    doc.setTextColor(51, 65, 85);
    doc.text(
      `Date: ${formatDDMMYYYY(new Date().toISOString())}   |   Entries: ${chronological.length}${activeCombineLabel ? `   |   Filter: ${activeCombineLabel}` : ''}`,
      10,
      39.5
    );

    autoTable(doc, {
      startY: 43.5,
      margin: { left: 10, right: 10, bottom: 14 },
      theme: 'grid',
      showHead: 'everyPage',
      rowPageBreak: 'avoid',
      head: [['Date', 'Party Name', 'Detail', 'You Gave', 'You Got', 'Bal.']],
      body:
        chronological.length > 0
          ? chronological.map(r => {
              const disp = formatLedgerEntryDisplay({
                isRealBill: Boolean(r.isRealBill),
                billNo: r.billNo,
                detail: r.detail,
                itemsCount: r.itemsCount,
                fallback: 'Entry'
              });
              const detailStr = disp.billNoLabel
                ? [disp.billNoLabel, disp.detailText].filter(Boolean).join(' - ')
                : disp.detailText;
              const pBal = Math.abs(r.partyBalanceAfter) < 0.005 ? 0 : r.partyBalanceAfter;
              return [
                r.date && r.date !== '-' ? formatDDMMYYYY(r.date) : 'Opening',
                r.partyName || '-',
                detailStr,
                r.youGave > 0 ? fmtRs(r.youGave, currency) : '-',
                r.youGot > 0 ? fmtRs(r.youGot, currency) : '-',
                pBal === 0 ? `${currency} 0` : `${fmtRs(pBal, currency)} ${pBal > 0 ? 'Get' : 'Give'}`
              ];
            })
          : [['-', '-', 'No entries found', '-', '-', `${currency} 0`]],
      foot: [
        [
          'TOTAL',
          `${chronological.length} Entries`,
          'Combined Entries Summary',
          fmtRs(visibleTotals.youGave, currency),
          fmtRs(visibleTotals.youGot, currency),
          `${fmtRs(netBalance, currency)} (${netBalColor.shortHint})`
        ]
      ],
      styles: {
        fontSize: 8.5,
        cellPadding: 2.2,
        fillColor: [255, 255, 255],
        textColor: [0, 0, 0],
        lineColor: [71, 85, 105],
        fontStyle: 'bold'
      },
      headStyles: {
        fillColor: [241, 245, 249],
        textColor: [15, 23, 42],
        lineColor: [30, 41, 59],
        fontStyle: 'bold',
        fontSize: 8.8
      },
      footStyles: {
        fillColor: [239, 246, 255],
        textColor: [15, 23, 42],
        lineColor: [30, 41, 59],
        fontStyle: 'bold',
        fontSize: 8.8
      },
      columnStyles: {
        0: { cellWidth: 22 },
        1: { cellWidth: 34 },
        3: { halign: 'right', cellWidth: 27, textColor: YOU_GAVE_RGB },
        4: { halign: 'right', cellWidth: 27, textColor: YOU_GOT_RGB },
        5: { halign: 'right', cellWidth: 31 }
      },
      didParseCell: data => {
        if (data.section === 'head') {
          if (data.column.index === 3) {
            data.cell.styles.textColor = YOU_GAVE_RGB;
            data.cell.styles.fillColor = [254, 242, 242];
          }
          if (data.column.index === 4) {
            data.cell.styles.textColor = YOU_GOT_RGB;
            data.cell.styles.fillColor = [240, 253, 244];
          }
        }
        if (data.section === 'body') {
          const rowItem = chronological[data.row.index];
          if (data.column.index === 2 && rowItem?.isRealBill) {
            data.cell.styles.textColor = [6, 95, 70];
          }
          if (data.column.index === 3) {
            data.cell.styles.fillColor = [254, 242, 242];
          }
          if (data.column.index === 4) {
            data.cell.styles.fillColor = [240, 253, 244];
          }
          if (data.column.index === 5 && rowItem) {
            const pdfColors = getBalancePdfColors(rowItem.partyBalanceAfter, effectiveScope);
            data.cell.styles.textColor = getLedgerRowBalanceRgb({
              gave: rowItem.youGave,
              got: rowItem.youGot,
              balance: rowItem.partyBalanceAfter,
              scope: effectiveScope
            });
            data.cell.styles.fillColor = pdfColors.fillRgb;
          }
        }
        if (data.section === 'foot') {
          if (data.column.index === 3) {
            data.cell.styles.textColor = YOU_GAVE_RGB;
            data.cell.styles.fillColor = [254, 242, 242];
          }
          if (data.column.index === 4) {
            data.cell.styles.textColor = YOU_GOT_RGB;
            data.cell.styles.fillColor = [240, 253, 244];
          }
          if (data.column.index === 5) {
            data.cell.styles.textColor = netBalPdf.textRgb;
            data.cell.styles.fillColor = netBalPdf.fillRgb;
          }
        }
      }
    });

    const fileName = `${ledgerBadge.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-combine-entries.pdf`;
    const docTitle = `${ledgerTitle} — Combine Entries`;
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
    <div className="fixed inset-0 z-[72] bg-white flex flex-col overflow-hidden">
      {/* 1. Top Blue Header (Matches Mobile Party View) */}
      <div className="px-3 sm:px-5 py-2.5 bg-blue-700 text-white flex items-center justify-between gap-2 shrink-0 border-b border-blue-800">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onClose}
            title="Back to Parties"
            aria-label="Back to Parties"
            className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-white cursor-pointer shrink-0 transition print:hidden"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <h2 className="text-[16px] sm:text-[18px] font-black tracking-tight text-white truncate">
                Combine Entries
              </h2>
              <span className="px-2 py-0.5 rounded-full bg-white/20 text-[11px] font-bold text-white whitespace-nowrap">
                {ledgerBadge}
              </span>
            </div>
            <p className="text-[11px] text-blue-100 truncate">
              {sellerName} &bull; {filteredEntries.length} Entries
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0 print:hidden">
          {onOpenCombineCategories && (
            <button
              type="button"
              onClick={onOpenCombineCategories}
              title="Filter Categories"
              className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 text-white text-[11.5px] font-bold cursor-pointer whitespace-nowrap transition"
            >
              <Layers className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Categories</span>
            </button>
          )}
          {onOpenAllBills && (
            <button
              type="button"
              onClick={onOpenAllBills}
              title="All Bills"
              className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 text-white text-[12px] font-black tracking-wide cursor-pointer whitespace-nowrap transition"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>BILL</span>
            </button>
          )}
          {onOpenNewParty && (
            <button
              type="button"
              onClick={onOpenNewParty}
              title="New Party"
              className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-white text-blue-800 hover:bg-blue-50 text-[12px] font-black tracking-wide cursor-pointer whitespace-nowrap shadow-xs transition"
            >
              <Plus className="w-3.5 h-3.5 stroke-[2.75]" />
              <span>PARTY</span>
            </button>
          )}
        </div>
      </div>

      {/* 2. Single Top Balance Summary + Controls Strip */}
      <div className="bg-slate-50 border-b border-slate-200 px-3 sm:px-5 py-2.5 space-y-2 shrink-0">
        {activeCombineLabel && (
          <div className="rounded-lg bg-blue-50 border border-blue-200 px-2.5 py-1 flex items-center justify-between gap-2 text-xs">
            <span className="font-bold text-blue-700 truncate">
              Categories: {activeCombineLabel}
            </span>
            {onClearCombineCategories && (
              <button
                type="button"
                onClick={onClearCombineCategories}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white hover:bg-rose-50 text-xs font-bold text-blue-800 hover:text-rose-700 cursor-pointer shrink-0 print:hidden"
              >
                <X className="w-3 h-3" />
                <span>Show All</span>
              </button>
            )}
          </div>
        )}

        {/* Summary Cards: Total Balance (once!) + You Will Give / You Will Get */}
        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-xl border border-green-200 bg-green-50/70 px-2.5 sm:px-3 py-2 min-w-0">
            <span className="text-[10.5px] font-bold text-slate-600 block uppercase">You will give</span>
            <span className="text-[14px] sm:text-[16px] font-black font-mono tabular-nums text-[#16A34A] block truncate whitespace-nowrap mt-0.5">
              {formatCurrency(totalWillGive, currency)}
            </span>
          </div>
          <div className="rounded-xl border border-red-200 bg-red-50/70 px-2.5 sm:px-3 py-2 min-w-0">
            <span className="text-[10.5px] font-bold text-slate-600 block uppercase">You will get</span>
            <span className="text-[14px] sm:text-[16px] font-black font-mono tabular-nums text-[#DC2626] block truncate whitespace-nowrap mt-0.5">
              {formatCurrency(totalWillGet, currency)}
            </span>
          </div>
          <div className={`rounded-xl border px-2.5 sm:px-3 py-2 min-w-0 ${netBalColor.boxClass}`}>
            <span className="text-[10.5px] font-bold text-slate-600 block uppercase">Total Balance</span>
            <span className={`text-[14px] sm:text-[16px] font-black font-mono tabular-nums block truncate whitespace-nowrap mt-0.5 ${netBalColor.textClass}`}>
              {formatCurrency(Math.abs(netBalance), currency)}{' '}
              <span className="text-[10px] font-extrabold">{netBalColor.shortHint}</span>
            </span>
          </div>
        </div>

        {/* Search + Filter Chips + Report / PDF / Print */}
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search party, bill no, detail..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-7 py-1.5 text-[13px] rounded-xl border border-slate-300 bg-white focus:border-blue-600 focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="inline-flex rounded-xl bg-slate-200/80 p-0.5 shrink-0">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'bills', label: 'Bills' },
                { id: 'payments', label: 'Payments' }
              ] as const
            ).map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setEntryFilter(tab.id)}
                className={`px-2.5 py-1 rounded-lg text-[11.5px] font-black cursor-pointer transition ${
                  entryFilter === tab.id ? 'bg-blue-700 text-white shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {onOpenReport && (
              <button
                type="button"
                onClick={onOpenReport}
                className="inline-flex items-center gap-1 h-8 px-2.5 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-800 text-[12px] font-extrabold cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Report</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleDownloadPdf}
              className="inline-flex items-center gap-1 h-8 px-2.5 rounded-xl border border-blue-300 bg-white hover:bg-blue-50 text-blue-800 text-[12px] font-extrabold cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>PDF</span>
            </button>
            <button
              type="button"
              onClick={handleSharePdf}
              className="inline-flex items-center gap-1 h-8 px-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[12px] font-extrabold cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>Share</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              title="Print"
              className="hidden sm:inline-flex items-center gap-1 h-8 px-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-[12px] font-extrabold cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print</span>
            </button>
          </div>
        </div>
      </div>

      {/* 3. Entries List (Mobile Card Rows on <768px, Clean Full Table on >=768px) */}
      <div className="flex-1 min-h-0 overflow-hidden bg-white flex flex-col">
        {/* Mobile Column Header Bar */}
        <div className="erp-mobile-only bg-slate-50 border-b border-slate-200 px-3 py-1.5 shrink-0">
          <div className="flex items-center justify-between text-[10.5px] font-extrabold uppercase tracking-wider text-slate-500">
            <span>ENTRIES ({filteredEntries.length})</span>
            <div className="flex items-center shrink-0">
              <span className="w-[80px] text-right">YOU GAVE</span>
              <span className="w-[80px] text-right">YOU GOT</span>
            </div>
          </div>
        </div>

        {/* Mobile List View */}
        <div className="erp-mobile-only flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y">
          {filteredEntries.length === 0 ? (
            <div className="py-16 px-4 text-center text-slate-400 text-sm">
              No combined entries found.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredEntries.map(item => {
                const dateLabel = item.date && item.date !== '-' ? formatKhataDateTime(item.date, item.createdAt).split(' - ')[0] : 'Opening';
                const disp = formatLedgerEntryDisplay({
                  isRealBill: Boolean(item.isRealBill),
                  billNo: item.billNo,
                  detail: item.detail,
                  itemsCount: item.itemsCount,
                  fallback: 'Entry'
                });
                const rowBalClass = getLedgerRowBalanceClass({
                  gave: item.youGave,
                  got: item.youGot,
                  balance: item.partyBalanceAfter,
                  scope: effectiveScope
                });
                return (
                  <div
                    key={item.id}
                    onClick={item.onClick}
                    className={`px-3 py-2.5 flex items-center justify-between gap-2 transition ${
                      item.isCancelled ? 'bg-rose-50/60 line-through opacity-75' : 'bg-white active:bg-blue-50/70'
                    } ${item.onClick ? 'cursor-pointer' : ''}`}
                  >
                    <div className="flex-1 min-w-0 pr-1.5">
                      <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] font-semibold text-slate-500">
                        <span>{dateLabel}</span>
                        <span>•</span>
                        <button
                          type="button"
                          onClick={e => {
                            if (!onOpenParty) return;
                            e.stopPropagation();
                            onOpenParty(item.partyId);
                          }}
                          className={`font-black text-blue-700 truncate max-w-[160px] ${onOpenParty ? 'hover:underline cursor-pointer' : ''}`}
                        >
                          {item.partyName}
                        </button>
                      </div>

                      {disp.billNoLabel ? (
                        <div className="mt-0.5 space-y-0.5">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-[13.5px] font-black text-slate-900 leading-snug">
                              {disp.billNoLabel}
                            </span>
                            {item.hasAttachments && (
                              <span title="Has attachment">
                                <Paperclip className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                              </span>
                            )}
                          </div>
                          {disp.detailText && (
                            <div className="text-[11px] font-bold text-slate-600 truncate">
                              {disp.detailText}
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="text-[13.5px] font-bold text-slate-900 leading-snug mt-0.5 truncate inline-flex items-center gap-1">
                          <span className="truncate">{disp.detailText}</span>
                          {item.hasAttachments && (
                            <span title="Has attachment">
                              <Paperclip className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                            </span>
                          )}
                        </div>
                      )}

                      <div className="mt-1">
                        <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold font-mono tabular-nums whitespace-nowrap ${getBalanceColor(item.partyBalanceAfter, effectiveScope).badgeClass} ${rowBalClass}`}>
                          Bal. {formatCurrency(Math.abs(item.partyBalanceAfter), currency)}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-stretch shrink-0">
                      <div
                        className={`w-[86px] px-1 flex items-center justify-end text-right font-mono font-extrabold text-[11px] tabular-nums whitespace-nowrap bg-red-50/75 ${
                          item.youGave > 0 ? YOU_GAVE_TEXT_CLASS : 'text-slate-300'
                        }`}
                      >
                        {item.youGave > 0 ? formatCurrency(item.youGave, currency) : '-'}
                      </div>
                      <div
                        className={`w-[86px] px-1 flex items-center justify-end text-right font-mono font-extrabold text-[11px] tabular-nums whitespace-nowrap bg-green-50/75 ${
                          item.youGot > 0 ? YOU_GOT_TEXT_CLASS : 'text-slate-300'
                        }`}
                      >
                        {item.youGot > 0 ? formatCurrency(item.youGot, currency) : '-'}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Desktop Full Table View */}
        <DragScrollDiv className="erp-desktop-only flex-1 min-h-0 overflow-y-auto overflow-x-auto bg-white">
          <table className="w-full text-left border-collapse text-[12.5px]">
            <thead className="sticky top-0 z-10 bg-blue-50 border-b border-blue-200 text-blue-900 font-black uppercase tracking-wide text-[11px]">
              <tr>
                <th className="px-3.5 py-2.5 whitespace-nowrap">Date</th>
                <th className="px-3.5 py-2.5 whitespace-nowrap">Party Name</th>
                <th className="px-3.5 py-2.5">Detail</th>
                <th className="px-3.5 py-2.5 text-right whitespace-nowrap text-[#DC2626] bg-red-50/80">You Gave</th>
                <th className="px-3.5 py-2.5 text-right whitespace-nowrap text-[#16A34A] bg-green-50/80">You Got</th>
                <th className="px-3.5 py-2.5 text-right whitespace-nowrap">Party Bal.</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredEntries.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center text-slate-400 text-sm">
                    No combined entries found.
                  </td>
                </tr>
              ) : (
                filteredEntries.map(item => {
                  const disp = formatLedgerEntryDisplay({
                    isRealBill: Boolean(item.isRealBill),
                    billNo: item.billNo,
                    detail: item.detail,
                    itemsCount: item.itemsCount,
                    fallback: 'Entry'
                  });
                  const rowBalClass = getLedgerRowBalanceClass({
                    gave: item.youGave,
                    got: item.youGot,
                    balance: item.partyBalanceAfter,
                    scope: effectiveScope
                  });
                  return (
                    <tr
                      key={item.id}
                      onClick={item.onClick}
                      className={`transition ${
                        item.isCancelled ? 'bg-rose-50/60 line-through opacity-75' : 'bg-white hover:bg-blue-50/50'
                      } ${item.onClick ? 'cursor-pointer' : ''}`}
                    >
                      <td className="px-3.5 py-2 font-mono text-[11.5px] text-slate-600 whitespace-nowrap">
                        {item.date && item.date !== '-' ? formatDDMMYYYY(item.date) : 'Opening'}
                      </td>
                      <td
                        className="px-3.5 py-2 font-black text-blue-800 whitespace-nowrap"
                        onClick={e => {
                          if (!onOpenParty) return;
                          e.stopPropagation();
                          onOpenParty(item.partyId);
                        }}
                      >
                        <span className={onOpenParty ? 'hover:underline cursor-pointer' : ''}>
                          {item.partyName}
                        </span>
                        {item.categoryLabel && (
                          <span className="ml-1.5 text-[10px] font-bold text-slate-400">
                            ({item.categoryLabel})
                          </span>
                        )}
                      </td>
                      <td className="px-3.5 py-2 font-semibold text-slate-900">
                        {disp.billNoLabel ? (
                          <div className="inline-flex flex-wrap items-center gap-1.5">
                            <span className="font-black text-blue-700">{disp.billNoLabel}</span>
                            {item.hasAttachments && (
                              <span title="Has attachment">
                                <Paperclip className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                              </span>
                            )}
                            {disp.detailText && (
                              <span className="text-slate-700">- {disp.detailText}</span>
                            )}
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1.5">
                            <span>{disp.detailText}</span>
                            {item.hasAttachments && (
                              <span title="Has attachment">
                                <Paperclip className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                              </span>
                            )}
                          </span>
                        )}
                      </td>
                      <td className={`px-3.5 py-2 text-right font-mono font-bold tabular-nums whitespace-nowrap bg-red-50/60 ${item.youGave > 0 ? YOU_GAVE_TEXT_CLASS : 'text-slate-300'}`}>
                        {item.youGave > 0 ? formatCurrency(item.youGave, currency) : '-'}
                      </td>
                      <td className={`px-3.5 py-2 text-right font-mono font-bold tabular-nums whitespace-nowrap bg-green-50/60 ${item.youGot > 0 ? YOU_GOT_TEXT_CLASS : 'text-slate-300'}`}>
                        {item.youGot > 0 ? formatCurrency(item.youGot, currency) : '-'}
                      </td>
                      <td className="px-3.5 py-2 text-right whitespace-nowrap">
                        <span className={`inline-flex items-center px-2 py-0.5 rounded font-mono font-bold text-xs tabular-nums ${getBalanceColor(item.partyBalanceAfter, effectiveScope).badgeClass} ${rowBalClass}`}>
                          {formatCurrency(Math.abs(item.partyBalanceAfter), currency)}
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </DragScrollDiv>
      </div>
    </div>
  );
};
