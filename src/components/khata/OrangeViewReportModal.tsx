import React, { useEffect, useMemo, useState } from 'react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { ArrowLeft, Download, Printer, Share2 } from 'lucide-react';
import { openPdfInViewer, sharePdfDocument } from '../../utils/pdfViewerBus';
import { formatDDMMYYYY, getExportSellerName } from '../../utils/exportLedgerPdf';
import { DragScrollDiv } from '../../hooks/useDragToScroll';
import { getBalanceColor, getBalancePdfColors, LedgerBalanceScope } from '../../utils/ledgerBalanceColor';

export interface OrangeReportInputRow {
  id: string;
  partyName: string;
  category?: string;
  lastActivity?: string;
  youGave: number;
  youGot: number;
  /** Canonical signed remaining balance: > 0 => You Will Get (Receivable), < 0 => You Will Give (Payable), 0 => Settled */
  balance?: number;
}

export type OrangeReportFilterMode = 'without_zero' | 'with_zero' | 'only_get' | 'only_give';

interface OrangeViewReportModalProps {
  isOpen: boolean;
  title: string;
  rows: OrangeReportInputRow[];
  currency?: string;
  companyName?: string;
  initialIncludeZeroBalance?: boolean;
  initialFilterMode?: OrangeReportFilterMode;
  ledgerScope?: LedgerBalanceScope;
  onClose: () => void;
}

const fmtAmt = (val: number, currency = 'Rs.') =>
  `${currency} ${Math.round(Math.abs(val)).toLocaleString('en-IN')}`;

export const OrangeViewReportModal: React.FC<OrangeViewReportModalProps> = ({
  isOpen,
  title,
  rows,
  currency = 'Rs.',
  companyName,
  initialIncludeZeroBalance = false,
  initialFilterMode,
  ledgerScope,
  onClose
}) => {
  const [filterMode, setFilterMode] = useState<OrangeReportFilterMode>(
    initialFilterMode || (initialIncludeZeroBalance ? 'with_zero' : 'without_zero')
  );

  useEffect(() => {
    if (isOpen) {
      setFilterMode(initialFilterMode || (initialIncludeZeroBalance ? 'with_zero' : 'without_zero'));
    }
  }, [isOpen, initialIncludeZeroBalance, initialFilterMode]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const computed = useMemo(() => {
    const allPrepared = rows.map(r => {
      const gaveRaw = Number(r.youGave) || 0;
      const gotRaw = Number(r.youGot) || 0;
      const rawBal = typeof r.balance === 'number' ? r.balance : gaveRaw - gotRaw;
      const cleanBal = Math.abs(rawBal) < 0.005 ? 0 : rawBal;
      const absBalance = Math.abs(cleanBal);
      const direction: 'get' | 'give' | 'settled' =
        cleanBal > 0 ? 'get' : cleanBal < 0 ? 'give' : 'settled';

      // Remaining-only display:
      // You Gave = remaining payable (Dena Baqi)
      // You Got  = remaining receivable (Lena Baqi)
      const youGaveRemaining = direction === 'give' ? absBalance : 0;
      const youGotRemaining = direction === 'get' ? absBalance : 0;

      return {
        id: r.id,
        partyName: r.partyName || '-',
        category: r.category || 'Party',
        youGave: youGaveRemaining,
        youGot: youGotRemaining,
        net: cleanBal,
        absBalance,
        direction
      };
    });

    // Sort active non-zero balances first (highest magnitude first), then settled alphabetically
    allPrepared.sort((a, b) => {
      if (a.absBalance > 0 && b.absBalance === 0) return -1;
      if (a.absBalance === 0 && b.absBalance > 0) return 1;
      if (b.absBalance !== a.absBalance) return b.absBalance - a.absBalance;
      return a.partyName.localeCompare(b.partyName);
    });

    const visibleRows =
      filterMode === 'with_zero'
        ? allPrepared
        : filterMode === 'only_get'
          ? allPrepared.filter(r => r.direction === 'get')
          : filterMode === 'only_give'
            ? allPrepared.filter(r => r.direction === 'give')
            : allPrepared.filter(r => r.absBalance > 0);

    let totalGive = 0;
    let totalGet = 0;
    let giveCount = 0;
    let getCount = 0;
    visibleRows.forEach(item => {
      if (item.direction === 'give') {
        totalGive += item.absBalance;
        giveCount += 1;
      } else if (item.direction === 'get') {
        totalGet += item.absBalance;
        getCount += 1;
      }
    });

    const zeroCount = allPrepared.filter(r => r.absBalance === 0).length;
    const netBalance = totalGet - totalGive;

    return {
      allCount: allPrepared.length,
      zeroCount,
      visibleRows,
      totalGive,
      totalGet,
      netBalance,
      giveCount,
      getCount
    };
  }, [rows, filterMode]);

  if (!isOpen) return null;

  const sellerName = getExportSellerName(companyName || 'HIGH AIMS ENTERPRISES');
  const baseReportTitle = title || 'Parties List Report';
  const reportTitle =
    filterMode === 'only_get'
      ? `${baseReportTitle} (YOU WILL GET)`
      : filterMode === 'only_give'
        ? `${baseReportTitle} (YOU WILL GIVE)`
        : baseReportTitle;
  const effectiveScope: LedgerBalanceScope =
    ledgerScope || (baseReportTitle.toLowerCase().includes('local') ? 'local' : baseReportTitle.toLowerCase().includes('advance') ? 'advance' : 'export');
  const netBalColor = getBalanceColor(computed.netBalance, effectiveScope);
  const netBalPdf = getBalancePdfColors(computed.netBalance, effectiveScope);
  const isNetZero = Math.abs(computed.netBalance) < 0.005;
  const isNetGet = computed.netBalance > 0;
  const netDirLabel = isNetZero ? 'Settled' : isNetGet ? 'You Will Get' : 'You Will Give';

  const buildPdfDoc = () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pageWidth = doc.internal.pageSize.getWidth();

    // Clean Receipt Header (White background, Crisp Dark Ink)
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.45);
    doc.rect(10, 10, pageWidth - 20, 17, 'S');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.setTextColor(0, 0, 0);
    doc.text(sellerName, 14, 17.5);
    doc.setFontSize(10.5);
    doc.setTextColor(30, 64, 175);
    doc.text(reportTitle, 14, 24);
    doc.setFontSize(9);
    doc.setTextColor(51, 65, 85);
    doc.text(
      formatDDMMYYYY(new Date().toISOString()),
      pageWidth - 14,
      24,
      { align: 'right' }
    );

    // 3 Summary Boxes: Total You Will Give | Total You Will Get | Net Balance
    const boxY = 30.5;
    if (filterMode === 'only_get') {
      doc.setFillColor(254, 242, 242);
      doc.setDrawColor(220, 38, 38);
      doc.roundedRect(10, boxY, pageWidth - 20, 17, 1.5, 1.5, 'FD');
      doc.setFontSize(8.5);
      doc.setTextColor(185, 28, 28);
      doc.text('TOTAL YOU WILL GET', 14, boxY + 6);
      doc.setFontSize(12);
      doc.text(`${fmtAmt(computed.totalGet, currency)}  (${computed.visibleRows.length} Parties)`, 14, boxY + 13);
    } else if (filterMode === 'only_give') {
      doc.setFillColor(240, 253, 244);
      doc.setDrawColor(22, 163, 74);
      doc.roundedRect(10, boxY, pageWidth - 20, 17, 1.5, 1.5, 'FD');
      doc.setFontSize(8.5);
      doc.setTextColor(21, 128, 61);
      doc.text('TOTAL YOU WILL GIVE', 14, boxY + 6);
      doc.setFontSize(12);
      doc.text(`${fmtAmt(computed.totalGive, currency)}  (${computed.visibleRows.length} Parties)`, 14, boxY + 13);
    } else {
      const gap = 3.5;
      const boxW = (pageWidth - 20 - gap * 2) / 3;

      // Box 1: Total You Will Give
      doc.setFillColor(240, 253, 244);
      doc.setDrawColor(22, 163, 74);
      doc.roundedRect(10, boxY, boxW, 17, 1.5, 1.5, 'FD');
      doc.setFontSize(8);
      doc.setTextColor(21, 128, 61);
      doc.text('TOTAL YOU WILL GIVE', 13, boxY + 6);
      doc.setFontSize(11);
      doc.text(fmtAmt(computed.totalGive, currency), 13, boxY + 13);

      // Box 2: Total You Will Get
      doc.setFillColor(254, 242, 242);
      doc.setDrawColor(220, 38, 38);
      doc.roundedRect(10 + boxW + gap, boxY, boxW, 17, 1.5, 1.5, 'FD');
      doc.setFontSize(8);
      doc.setTextColor(185, 28, 28);
      doc.text('TOTAL YOU WILL GET', 13 + boxW + gap, boxY + 6);
      doc.setFontSize(11);
      doc.text(fmtAmt(computed.totalGet, currency), 13 + boxW + gap, boxY + 13);

      // Box 3: Net Balance
      doc.setFillColor(239, 246, 255);
      doc.setDrawColor(37, 99, 235);
      doc.roundedRect(10 + (boxW + gap) * 2, boxY, boxW, 17, 1.5, 1.5, 'FD');
      doc.setFontSize(8);
      doc.setTextColor(29, 78, 216);
      doc.text('NET BALANCE', 13 + (boxW + gap) * 2, boxY + 6);
      doc.setFontSize(10.5);
      doc.setTextColor(...netBalPdf.textRgb);
      doc.text(`${fmtAmt(computed.netBalance, currency)} (${netDirLabel})`, 13 + (boxW + gap) * 2, boxY + 13);
    }

    // Strict 5-Column Receipt Table: Party Name | Category | You Will Get | You Will Give | Total Balance
    autoTable(doc, {
      startY: 51,
      margin: { left: 10, right: 10, bottom: 14 },
      theme: 'grid',
      head: [['Party Name', 'Category', 'You Will Get', 'You Will Give', 'Total Balance']],
      body:
        computed.visibleRows.length > 0
          ? computed.visibleRows.map(r => [
              r.partyName,
              r.category,
              fmtAmt(r.youGot, currency),
              fmtAmt(r.youGave, currency),
              r.direction === 'settled'
                ? `${currency} 0 (Settled)`
                : `${fmtAmt(r.absBalance, currency)} (${r.direction === 'get' ? 'You Will Get' : 'You Will Give'})`
            ])
          : [['No parties found in this report', '-', `${currency} 0`, `${currency} 0`, `${currency} 0 (Settled)`]],
      foot: [
        [
          'GRAND TOTAL',
          `${computed.visibleRows.length} Parties`,
          fmtAmt(computed.totalGet, currency),
          fmtAmt(computed.totalGive, currency),
          `${fmtAmt(computed.netBalance, currency)} (${netDirLabel})`
        ]
      ],
      headStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold', fontSize: 9.5, lineColor: [30, 41, 59] },
      footStyles: { fillColor: [239, 246, 255], textColor: [15, 23, 42], fontStyle: 'bold', fontSize: 9.5, lineColor: [30, 41, 59] },
      styles: { fontSize: 9.5, cellPadding: 2.5, textColor: [0, 0, 0], lineColor: [71, 85, 105], fontStyle: 'bold' },
      columnStyles: {
        1: { cellWidth: 28 },
        2: { halign: 'right', cellWidth: 32, textColor: [220, 38, 38], fontStyle: 'bold' },
        3: { halign: 'right', cellWidth: 32, textColor: [22, 163, 74], fontStyle: 'bold' },
        4: { halign: 'right', fontStyle: 'bold', cellWidth: 46 }
      },
      didParseCell: data => {
        if (data.section === 'body' && data.column.index === 4) {
          const rowItem = computed.visibleRows[data.row.index];
          if (rowItem) {
            data.cell.styles.textColor = getBalancePdfColors(rowItem.net, effectiveScope).textRgb;
          }
        }
        if (data.section === 'foot') {
          if (data.column.index === 2) data.cell.styles.textColor = [220, 38, 38];
          if (data.column.index === 3) data.cell.styles.textColor = [22, 163, 74];
          if (data.column.index === 4) {
            data.cell.styles.textColor = netBalPdf.textRgb;
          }
        }
      }
    });

    const fileName = `${reportTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.pdf`;
    return { doc, fileName, docTitle: `${sellerName} — ${reportTitle}` };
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
    <div
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[95] bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-2 sm:p-3 overflow-y-auto"
    >
      <div
        onClick={e => e.stopPropagation()}
        className="bg-white w-full max-w-[98vw] xl:max-w-[1360px] rounded-2xl shadow-2xl border border-slate-200 overflow-hidden my-auto flex flex-col max-h-[95vh]"
      >
        {/* Clean Blue Theme Header */}
        <div className="bg-blue-700 text-white px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <p className="text-[11px] font-black uppercase tracking-widest text-blue-100 truncate">
              {sellerName}
            </p>
            <h2 className="text-lg sm:text-xl font-black tracking-tight mt-0.5 truncate">
              {reportTitle}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2 print:hidden">
            {/* 4-Option Filter Strip */}
            <div className="inline-flex flex-wrap items-center rounded-xl bg-white/15 border border-white/25 p-0.5 text-[11px] font-bold gap-0.5">
              <button
                type="button"
                onClick={() => setFilterMode('without_zero')}
                className={`px-2 py-1 rounded-lg transition cursor-pointer ${
                  filterMode === 'without_zero' ? 'bg-white text-blue-800 shadow-2xs' : 'text-white hover:bg-white/15'
                }`}
              >
                WITHOUT ZERO
              </button>
              <button
                type="button"
                onClick={() => setFilterMode('with_zero')}
                className={`px-2 py-1 rounded-lg transition cursor-pointer ${
                  filterMode === 'with_zero' ? 'bg-white text-blue-800 shadow-2xs' : 'text-white hover:bg-white/15'
                }`}
              >
                WITH ZERO
              </button>
              <button
                type="button"
                onClick={() => setFilterMode('only_get')}
                className={`px-2 py-1 rounded-lg transition cursor-pointer ${
                  filterMode === 'only_get' ? 'bg-red-600 text-white shadow-2xs' : 'text-white hover:bg-white/15'
                }`}
              >
                YOU WILL GET
              </button>
              <button
                type="button"
                onClick={() => setFilterMode('only_give')}
                className={`px-2 py-1 rounded-lg transition cursor-pointer ${
                  filterMode === 'only_give' ? 'bg-green-600 text-white shadow-2xs' : 'text-white hover:bg-white/15'
                }`}
              >
                YOU WILL GIVE
              </button>
            </div>

            <button
              type="button"
              onClick={() => window.print()}
              title="Print"
              aria-label="Print"
              className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-white/15 hover:bg-white/25 border border-white/30 text-white cursor-pointer transition"
            >
              <Printer className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleDownloadPdf}
              title="Download PDF"
              aria-label="Download PDF"
              className="inline-flex items-center gap-1.5 px-3 h-9 rounded-xl bg-white text-blue-800 hover:bg-blue-50 text-xs font-black shadow-xs cursor-pointer transition"
            >
              <Download className="w-4 h-4" />
              <span>Download</span>
            </button>
            <button
              type="button"
              onClick={handleSharePdf}
              title="Share PDF"
              aria-label="Share PDF"
              className="inline-flex items-center gap-1.5 px-3 h-9 rounded-xl bg-emerald-600 text-white hover:bg-emerald-700 text-xs font-black shadow-xs cursor-pointer transition"
            >
              <Share2 className="w-4 h-4" />
              <span>Share</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              title="Back"
              aria-label="Back"
              className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-white/15 hover:bg-white/25 border border-white/30 text-white cursor-pointer transition"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-3 sm:p-5 flex-1 min-h-0 flex flex-col gap-4 bg-slate-50 overflow-hidden">
          {/* Summary Area: Prominent single total for Only You Will Get / Only You Will Give, otherwise 3 boxes */}
          {filterMode === 'only_get' ? (
            <div className="rounded-2xl bg-red-50 border border-red-300 p-4 shadow-2xs shrink-0 flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-black uppercase tracking-wide text-red-700">
                  TOTAL YOU WILL GET
                </div>
                <div className="text-2xl sm:text-3xl font-black font-mono tabular-nums text-[#DC2626] mt-0.5">
                  {fmtAmt(computed.totalGet, currency)}
                </div>
              </div>
              <div className="text-right">
                <div className="text-sm font-black text-red-700">
                  {computed.visibleRows.length} Parties
                </div>
                <div className="text-xs font-semibold text-red-600/80">
                  Only You Will Get
                </div>
              </div>
            </div>
          ) : filterMode === 'only_give' ? (
            <div className="rounded-2xl bg-green-50 border border-green-300 p-4 shadow-2xs shrink-0 flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-black uppercase tracking-wide text-green-700">
                  TOTAL YOU WILL GIVE
                </div>
                <div className="text-2xl sm:text-3xl font-black font-mono tabular-nums text-[#16A34A] mt-0.5">
                  {fmtAmt(computed.totalGive, currency)}
                </div>
              </div>
              <div className="text-right">
                <div className="text-sm font-black text-green-700">
                  {computed.visibleRows.length} Parties
                </div>
                <div className="text-xs font-semibold text-green-600/80">
                  Only You Will Give
                </div>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 shrink-0">
              <div className="rounded-2xl bg-white border border-green-200 p-4 shadow-2xs">
                <div className="text-xs font-black uppercase tracking-wide text-green-700">
                  Total You Will Give
                </div>
                <div className="text-xl sm:text-2xl font-black font-mono tabular-nums text-[#16A34A] mt-1">
                  {fmtAmt(computed.totalGive, currency)}
                </div>
                <div className="text-xs font-semibold text-green-600/80 mt-0.5">
                  {computed.giveCount} Parties Payable
                </div>
              </div>

              <div className="rounded-2xl bg-white border border-red-200 p-4 shadow-2xs">
                <div className="text-xs font-black uppercase tracking-wide text-red-700">
                  Total You Will Get
                </div>
                <div className="text-xl sm:text-2xl font-black font-mono tabular-nums text-[#DC2626] mt-1">
                  {fmtAmt(computed.totalGet, currency)}
                </div>
                <div className="text-xs font-semibold text-red-600/80 mt-0.5">
                  {computed.getCount} Parties Receivable
                </div>
              </div>

              <div className="rounded-2xl bg-white border border-blue-200 p-4 shadow-2xs">
                <div className="text-xs font-black uppercase tracking-wide text-blue-700">
                  Net Balance
                </div>
                <div
                  className={`text-xl sm:text-2xl font-black font-mono tabular-nums mt-1 ${netBalColor.textClass}`}
                >
                  {fmtAmt(computed.netBalance, currency)}
                </div>
                <div
                  className={`text-xs font-black mt-0.5 ${netBalColor.textClass}`}
                >
                  {isNetZero ? 'Settled' : isNetGet ? 'You Will Get' : 'You Will Give'} · {computed.visibleRows.length} Parties
                </div>
              </div>
            </div>
          )}

          {/* Strict 5-Column Clean Table: Party Name | Category | You Gave | You Got | Total Balance */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs flex-1 min-h-0 flex flex-col">
            <DragScrollDiv className="flex-1 min-h-0 overflow-y-scroll overflow-x-auto">
              <table className="w-full min-w-[680px] text-left border-collapse">
                <thead className="sticky top-0 z-10">
                  <tr className="bg-blue-700 text-white text-xs sm:text-sm font-black uppercase tracking-wide">
                    <th className="px-4 py-3.5">Party Name</th>
                    <th className="px-4 py-3.5">Category</th>
                    <th className="px-4 py-3.5 text-right">You Will Get</th>
                    <th className="px-4 py-3.5 text-right">You Will Give</th>
                    <th className="px-4 py-3.5 text-right">Total Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm sm:text-[15px]">
                  {computed.visibleRows.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-6 py-10 text-center text-slate-400 font-semibold">
                        No parties found in this report.
                      </td>
                    </tr>
                  ) : (
                    computed.visibleRows.map(r => (
                      <tr key={r.id} className="hover:bg-blue-50/40 transition-colors">
                        <td className="px-4 py-3 font-extrabold text-slate-900">
                          {r.partyName}
                        </td>
                        <td className="px-4 py-3 text-xs sm:text-sm font-semibold text-blue-700">
                          {r.category}
                        </td>
                        <td className={`px-4 py-3 text-right font-mono tabular-nums font-bold whitespace-nowrap ${r.youGot > 0 ? 'text-[#DC2626] bg-red-50/70' : 'text-slate-400'}`}>
                          {fmtAmt(r.youGot, currency)}
                        </td>
                        <td className={`px-4 py-3 text-right font-mono tabular-nums font-bold whitespace-nowrap ${r.youGave > 0 ? 'text-[#16A34A] bg-green-50/70' : 'text-slate-400'}`}>
                          {fmtAmt(r.youGave, currency)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                          {r.direction === 'settled' ? (
                            <span className="font-bold text-slate-500">{currency} 0 (Settled)</span>
                          ) : (() => {
                            const rowSpec = getBalanceColor(r.net, effectiveScope);
                            return (
                              <div className="inline-flex flex-col items-end">
                                <span className={`font-black ${rowSpec.textClass}`}>
                                  {fmtAmt(r.absBalance, currency)}
                                </span>
                                <span className={`text-[11px] font-bold ${rowSpec.textClass}`}>
                                  {r.direction === 'get' ? 'You Will Get' : 'You Will Give'}
                                </span>
                              </div>
                            );
                          })()}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                <tfoot>
                  <tr className="bg-blue-50 border-t-2 border-blue-300 font-black text-sm sm:text-base text-slate-900">
                    <td className="px-4 py-3.5">GRAND TOTAL</td>
                    <td className="px-4 py-3.5 text-xs sm:text-sm text-blue-800">
                      {computed.visibleRows.length} Parties
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[#DC2626] whitespace-nowrap">
                      {fmtAmt(computed.totalGet, currency)}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[#16A34A] whitespace-nowrap">
                      {fmtAmt(computed.totalGive, currency)}
                    </td>
                    <td
                      className={`px-4 py-3.5 text-right font-mono tabular-nums whitespace-nowrap ${netBalColor.textClass}`}
                    >
                      {fmtAmt(computed.netBalance, currency)} ({netDirLabel})
                    </td>
                  </tr>
                </tfoot>
              </table>
            </DragScrollDiv>
          </div>
        </div>
      </div>
    </div>
  );
};
