import React, { useEffect, useMemo } from 'react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { ArrowLeft, Download, Paperclip, Printer, Share2, X } from 'lucide-react';
import { openPdfInViewer, sharePdfDocument } from '../../utils/pdfViewerBus';
import { getExportSellerName } from '../../utils/exportLedgerPdf';
import { formatJobHolderDateNoTime } from '../../utils/advanceLedger';
import {
  getBalanceColor,
  getLedgerRowBalanceClass,
  getLedgerRowBalanceRgb,
  SETTLED_RGB,
  YOU_GAVE_RGB,
  YOU_GOT_RGB
} from '../../utils/ledgerBalanceColor';
import { DragScrollDiv } from '../../hooks/useDragToScroll';

export interface FullScreenLedgerRow {
  id: string;
  date: string;
  detail: string;
  isRealBill?: boolean;
  billNoLabel?: string | null;
  detailText?: string;
  itemsLabel?: string | null;
  hasAttachments?: boolean;
  debit: number;
  credit: number;
  balance: number;
  isCancelled?: boolean;
}

interface PartyFullScreenLedgerModalProps {
  isOpen: boolean;
  partyName: string;
  categoryLabel: string;
  currentBalance: number;
  /** Rows in ANY order; displayed newest-first for quick statement review */
  chronologicalRows: FullScreenLedgerRow[];
  currency?: string;
  companyName?: string;
  onYouGave?: () => void;
  onYouGot?: () => void;
  onClose: () => void;
}

const fmtAmt = (val: number, currency = 'Rs.') =>
  `${currency} ${Math.round(Math.abs(val)).toLocaleString('en-US')}`;

const fmtZeroOrAmt = (val: number, currency = 'Rs.') =>
  val > 0 ? fmtAmt(val, currency) : `${currency} 0`;

export const PartyFullScreenLedgerModal: React.FC<PartyFullScreenLedgerModalProps> = ({
  isOpen,
  partyName,
  categoryLabel,
  currentBalance,
  chronologicalRows,
  currency = 'Rs.',
  companyName,
  onYouGave,
  onYouGot,
  onClose
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const displayRows = useMemo(() => [...chronologicalRows].reverse(), [chronologicalRows]);

  const totals = useMemo(() => {
    let totalDebit = 0;
    let totalCredit = 0;
    chronologicalRows.forEach(r => {
      if (r.isCancelled) return;
      totalDebit += Number(r.debit) || 0;
      totalCredit += Number(r.credit) || 0;
    });
    return { totalDebit, totalCredit };
  }, [chronologicalRows]);

  if (!isOpen) return null;

  const balColor = getBalanceColor(currentBalance);
  const sellerName = getExportSellerName(companyName || 'HIGH AIMS ENTERPRISES');
  const fullPartyHeading = categoryLabel
    ? `${partyName} — ${categoryLabel.toUpperCase()}`
    : partyName;

  const buildPdfDoc = () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pageWidth = doc.internal.pageSize.getWidth();

    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.45);
    doc.rect(10, 10, pageWidth - 20, 22, 'S');
    doc.setTextColor(0, 0, 0);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.text(sellerName, 14, 18);
    doc.setFontSize(11);
    doc.setTextColor(30, 64, 175);
    doc.text(fullPartyHeading, 14, 26);
    doc.setTextColor(0, 0, 0);
    doc.setFontSize(10.5);
    doc.text(
      `Total Balance: ${fmtAmt(currentBalance, currency)} (${balColor.englishFull})`,
      pageWidth - 14,
      26,
      { align: 'right' }
    );

    autoTable(doc, {
      startY: 36,
      margin: { left: 10, right: 10, bottom: 14 },
      theme: 'grid',
      head: [['Date', 'Detail / Description', 'You Gave', 'You Got', 'Balance']],
      body:
        displayRows.length > 0
          ? displayRows.map(r => {
              const rowBalColor = getBalanceColor(r.balance);
              const detailStr =
                r.isRealBill && r.billNoLabel
                  ? [r.billNoLabel, r.detailText].filter(Boolean).join(' - ')
                  : r.detail || '-';
              return [
                r.date && r.date !== '-' ? formatJobHolderDateNoTime(r.date) : '-',
                detailStr,
                fmtZeroOrAmt(r.debit, currency),
                fmtZeroOrAmt(r.credit, currency),
                `${fmtAmt(r.balance, currency)} (${rowBalColor.shortHint})`
              ];
            })
          : [['-', 'No entries found', `${currency} 0`, `${currency} 0`, `${currency} 0 (Settled)`]],
      foot: [
        [
          'GRAND TOTAL',
          `${chronologicalRows.length} Entries`,
          fmtAmt(totals.totalDebit, currency),
          fmtAmt(totals.totalCredit, currency),
          `${fmtAmt(currentBalance, currency)} (${balColor.englishFull})`
        ]
      ],
      headStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold', fontSize: 9.5, lineColor: [30, 41, 59] },
      footStyles: { fillColor: [239, 246, 255], textColor: [15, 23, 42], fontStyle: 'bold', fontSize: 9.5, lineColor: [30, 41, 59] },
      styles: { fontSize: 9.5, cellPadding: 2.5, textColor: [0, 0, 0], lineColor: [71, 85, 105], fontStyle: 'bold' },
      columnStyles: {
        0: { cellWidth: 26 },
        2: { halign: 'right', cellWidth: 31, textColor: [220, 38, 38], fontStyle: 'bold' },
        3: { halign: 'right', cellWidth: 31, textColor: [22, 163, 74], fontStyle: 'bold' },
        4: { halign: 'right', cellWidth: 42, fontStyle: 'bold' }
      },
      didParseCell: data => {
        if (data.section === 'body') {
          const rowItem = displayRows[data.row.index];
          if (data.column.index === 1 && rowItem?.isRealBill) {
            data.cell.styles.textColor = [6, 95, 70];
          }
          if (data.column.index === 4 && rowItem) {
            data.cell.styles.textColor = getLedgerRowBalanceRgb({
              gave: rowItem.debit,
              got: rowItem.credit,
              balance: rowItem.balance
            });
          }
        }
        if (data.section === 'foot') {
          if (data.column.index === 2) data.cell.styles.textColor = YOU_GAVE_RGB;
          if (data.column.index === 3) data.cell.styles.textColor = YOU_GOT_RGB;
          if (data.column.index === 4) {
            const cb = Math.abs(currentBalance) < 0.005 ? 0 : currentBalance;
            data.cell.styles.textColor = cb > 0 ? YOU_GOT_RGB : cb < 0 ? YOU_GAVE_RGB : SETTLED_RGB;
          }
        }
      }
    });

    const fileName = `${partyName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-statement.pdf`;
    const docTitle = `${fullPartyHeading} — Statement`;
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
    <div className="fixed inset-0 z-[70] bg-white flex flex-col">
      {/* Top Blue Bar */}
      <div className="bg-blue-700 text-white px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-4 shrink-0 border-b border-blue-800">
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onClose}
            title="Back"
            aria-label="Back"
            className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-white cursor-pointer shrink-0 print:hidden"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <div className="text-xs font-black uppercase tracking-widest text-blue-100">
              {sellerName}
            </div>
            <h1 className="text-xl sm:text-2xl font-black tracking-tight truncate text-white">
              {fullPartyHeading}
            </h1>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <button
            type="button"
            onClick={() => window.print()}
            title="Print"
            aria-label="Print"
            className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-white cursor-pointer transition"
          >
            <Printer className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleDownloadPdf}
            title="Download PDF"
            aria-label="Download PDF"
            className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-white text-blue-800 hover:bg-blue-50 shadow-xs cursor-pointer transition"
          >
            <Download className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleSharePdf}
            title="Share PDF"
            aria-label="Share PDF"
            className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-emerald-600 text-white hover:bg-emerald-700 shadow-xs cursor-pointer transition"
          >
            <Share2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-white cursor-pointer transition"
            title="Close Full Screen (Esc)"
            aria-label="Close Full Screen"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Top Balance Strip Only (V30: No You Gave / You Got boxes at top) + Full-Width Scrollable Table */}
      <div className="flex-1 min-h-0 flex flex-col p-3 sm:p-5 bg-slate-50 gap-3 overflow-hidden">
        <div className="rounded-2xl bg-white border border-blue-200 px-4 py-3 shadow-2xs flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div>
            <div className="text-xs font-bold uppercase tracking-wide text-blue-700">
              Total Balance
            </div>
            <div className={`text-xl sm:text-2xl font-black font-mono tabular-nums mt-0.5 ${balColor.textClass}`}>
              {fmtAmt(currentBalance, currency)}
            </div>
          </div>
          <div className={`text-xs sm:text-sm font-black uppercase tracking-wide ${balColor.textClass}`}>
            {balColor.englishFull}
          </div>
        </div>

        {/* Full-Width Statement Table */}
        <div className="w-full flex-1 min-h-0 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden flex flex-col">
          <DragScrollDiv className="flex-1 min-h-0 overflow-auto">
            <table className="w-full min-w-[780px] text-left border-collapse">
              <thead className="sticky top-0 z-10">
                <tr className="bg-blue-700 text-white text-xs sm:text-sm font-black uppercase tracking-wide">
                  <th className="px-4 py-3.5 w-36">Date</th>
                  <th className="px-4 py-3.5">Detail / Description</th>
                  <th className="px-4 py-3.5 text-right w-44">You Gave (Debit)</th>
                  <th className="px-4 py-3.5 text-right w-44">You Got (Credit)</th>
                  <th className="px-4 py-3.5 text-right w-52">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm sm:text-[15px]">
                {displayRows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-6 py-12 text-center text-slate-400 font-semibold">
                      No ledger entries yet.
                    </td>
                  </tr>
                ) : (
                  displayRows.map(row => {
                    const rowColor = getBalanceColor(row.balance);
                    const rowBalClass = getLedgerRowBalanceClass({
                      gave: row.debit,
                      got: row.credit,
                      balance: row.balance
                    });
                    return (
                      <tr key={row.id} className={`hover:bg-blue-50/40 ${row.isCancelled ? 'opacity-60 line-through' : ''}`}>
                        <td className="px-4 py-3 font-mono text-xs sm:text-sm font-bold text-slate-700 whitespace-nowrap">
                          {row.date && row.date !== '-' ? formatJobHolderDateNoTime(row.date) : '-'}
                        </td>
                        <td className="px-4 py-3 font-semibold text-slate-900">
                          {row.isRealBill && row.billNoLabel ? (
                            <div className="inline-flex flex-wrap items-center gap-1.5">
                              <span className="font-black text-slate-900">{row.billNoLabel}</span>
                              {row.hasAttachments && (
                                <span title="Has attachment">
                                  <Paperclip className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                                </span>
                              )}
                              {row.detailText && (
                                <span className="text-slate-700">- {row.detailText}</span>
                              )}
                            </div>
                          ) : (
                            <span className="inline-flex items-center gap-1.5">
                              <span>{row.detail || '-'}</span>
                              {row.hasAttachments && (
                                <span title="Has attachment">
                                  <Paperclip className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                                </span>
                              )}
                            </span>
                          )}
                        </td>
                        <td className={`px-4 py-3 text-right font-mono tabular-nums font-black ${row.debit > 0 ? 'text-red-600' : 'text-slate-400'}`}>
                          {fmtZeroOrAmt(row.debit, currency)}
                        </td>
                        <td className={`px-4 py-3 text-right font-mono tabular-nums font-black ${row.credit > 0 ? 'text-green-600' : 'text-slate-400'}`}>
                          {fmtZeroOrAmt(row.credit, currency)}
                        </td>
                        <td className={`px-4 py-3 text-right font-mono tabular-nums font-black whitespace-nowrap ${rowBalClass}`}>
                          {fmtAmt(row.balance, currency)}{' '}
                          <span className="text-xs font-bold">({rowColor.shortHint})</span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              <tfoot className="sticky bottom-0 z-10">
                <tr className="bg-blue-50 border-t-2 border-blue-300 text-slate-900 font-black text-sm sm:text-base">
                  <td className="px-4 py-4">TOTAL BALANCE</td>
                  <td className="px-4 py-4 text-blue-800 text-xs sm:text-sm font-bold">
                    {chronologicalRows.length} Entries
                  </td>
                  <td className="px-4 py-4 text-right font-mono tabular-nums text-red-700">
                    {fmtAmt(totals.totalDebit, currency)}
                  </td>
                  <td className="px-4 py-4 text-right font-mono tabular-nums text-green-700">
                    {fmtAmt(totals.totalCredit, currency)}
                  </td>
                  <td className={`px-4 py-4 text-right font-mono tabular-nums whitespace-nowrap ${balColor.textClass}`}>
                    {fmtAmt(currentBalance, currency)} ({balColor.englishFull})
                  </td>
                </tr>
              </tfoot>
            </table>
          </DragScrollDiv>
        </div>
      </div>

      {/* Bottom Fixed Action Buttons (V30: YOU GAVE Rs. Red + YOU GOT Rs. Green) */}
      {(onYouGave || onYouGot) && (
        <div className="shrink-0 bg-white border-t border-slate-200 px-3 sm:px-5 py-3 grid grid-cols-2 gap-3 print:hidden">
          <button
            type="button"
            onClick={onYouGave}
            disabled={!onYouGave}
            className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-sm sm:text-base font-black tracking-wide shadow-xs cursor-pointer transition disabled:opacity-50"
          >
            YOU GAVE {currency}
          </button>
          <button
            type="button"
            onClick={onYouGot}
            disabled={!onYouGot}
            className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-sm sm:text-base font-black tracking-wide shadow-xs cursor-pointer transition disabled:opacity-50"
          >
            YOU GOT {currency}
          </button>
        </div>
      )}
    </div>
  );
};
