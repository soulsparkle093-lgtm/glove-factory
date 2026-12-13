import React, { useEffect, useMemo } from 'react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { ArrowLeft, Download, Printer, X } from 'lucide-react';
import { openPdfInViewer } from '../../utils/pdfViewerBus';
import { getExportSellerName } from '../../utils/exportLedgerPdf';
import { formatJobHolderDateNoTime } from '../../utils/advanceLedger';
import { getBalanceColor } from '../../utils/ledgerBalanceColor';
import { DragScrollDiv } from '../../hooks/useDragToScroll';

export interface FullScreenLedgerRow {
  id: string;
  date: string;
  detail: string;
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

  const handleDownloadPdf = () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pageWidth = doc.internal.pageSize.getWidth();

    doc.setFillColor(29, 78, 216);
    doc.rect(0, 0, pageWidth, 26, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text(sellerName, 14, 10.5);
    doc.setFontSize(11);
    doc.text(fullPartyHeading, 14, 18.5);
    doc.text(
      `Net Balance: ${fmtAmt(currentBalance, currency)} (${balColor.englishFull})`,
      pageWidth - 14,
      18.5,
      { align: 'right' }
    );

    autoTable(doc, {
      startY: 32,
      margin: { left: 14, right: 14, bottom: 16 },
      theme: 'grid',
      head: [['Date', 'Detail / Description', 'You Give (Debit)', 'You Got (Credit)', 'Balance']],
      body:
        displayRows.length > 0
          ? displayRows.map(r => {
              const rowBalColor = getBalanceColor(r.balance);
              return [
                r.date && r.date !== '-' ? formatJobHolderDateNoTime(r.date) : '-',
                r.detail || '-',
                fmtZeroOrAmt(r.debit, currency),
                fmtZeroOrAmt(r.credit, currency),
                `${fmtAmt(r.balance, currency)} (${rowBalColor.shortHint})`
              ];
            })
          : [['-', 'No entries found', `${currency} 0`, `${currency} 0`, `${currency} 0 (Settled)`]],
      foot: [
        [
          'FINAL BALANCE',
          `${chronologicalRows.length} Entries`,
          fmtAmt(totals.totalDebit, currency),
          fmtAmt(totals.totalCredit, currency),
          `${fmtAmt(currentBalance, currency)} (${balColor.englishFull})`
        ]
      ],
      headStyles: { fillColor: [29, 78, 216], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8.5 },
      footStyles: { fillColor: [239, 246, 255], textColor: [15, 23, 42], fontStyle: 'bold', fontSize: 8.5 },
      styles: { fontSize: 8.2, cellPadding: 2.3, textColor: [15, 23, 42] },
      columnStyles: {
        0: { cellWidth: 28 },
        2: { halign: 'right', cellWidth: 28, textColor: [220, 38, 38], fontStyle: 'bold' },
        3: { halign: 'right', cellWidth: 30, textColor: [22, 163, 74], fontStyle: 'bold' },
        4: { halign: 'right', cellWidth: 40, fontStyle: 'bold' }
      }
    });

    openPdfInViewer(doc, `${partyName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-statement.pdf`, {
      title: `${fullPartyHeading} — Statement`
    });
  };

  return (
    <div className="fixed inset-0 z-[98] bg-white flex flex-col">
      {/* Top Blue Bar */}
      <div className="bg-blue-700 text-white px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-4 shrink-0 border-b border-blue-800">
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-xs sm:text-sm font-black text-white cursor-pointer shrink-0 print:hidden"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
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
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-xs sm:text-sm font-bold text-white cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>Print</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadPdf}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white text-blue-800 hover:bg-blue-50 text-xs sm:text-sm font-black shadow-xs cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Download PDF</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900/85 hover:bg-slate-900 text-xs sm:text-sm font-black text-white cursor-pointer"
            title="Close Full Screen (Esc)"
            aria-label="Close Full Screen"
          >
            <X className="w-4 h-4" />
            <span>Close</span>
          </button>
        </div>
      </div>

      {/* Full Width Body with 3 Summary Boxes + Full-Width Table */}
      <div className="flex-1 overflow-auto p-3 sm:p-5 bg-slate-50 space-y-4">
        {/* 3 Summary Boxes */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-2xl bg-white border border-red-200 p-4 shadow-2xs">
            <div className="text-xs font-black uppercase tracking-wide text-red-700">
              Total You Give
            </div>
            <div className="text-2xl font-black font-mono tabular-nums text-red-600 mt-1">
              {fmtAmt(totals.totalDebit, currency)}
            </div>
          </div>

          <div className="rounded-2xl bg-white border border-green-200 p-4 shadow-2xs">
            <div className="text-xs font-black uppercase tracking-wide text-green-700">
              Total You Got
            </div>
            <div className="text-2xl font-black font-mono tabular-nums text-green-600 mt-1">
              {fmtAmt(totals.totalCredit, currency)}
            </div>
          </div>

          <div className="rounded-2xl bg-white border border-blue-200 p-4 shadow-2xs">
            <div className="text-xs font-black uppercase tracking-wide text-blue-700">
              Net Balance
            </div>
            <div className={`text-2xl font-black font-mono tabular-nums mt-1 ${balColor.textClass}`}>
              {fmtAmt(currentBalance, currency)}
            </div>
            <div className={`text-xs font-bold mt-0.5 ${balColor.textClass}`}>
              {balColor.englishFull}
            </div>
          </div>
        </div>

        {/* Full-Width Statement Table */}
        <div className="w-full bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <DragScrollDiv className="overflow-x-auto">
            <table className="w-full min-w-[780px] text-left border-collapse">
              <thead>
                <tr className="bg-blue-700 text-white text-xs sm:text-sm font-black uppercase tracking-wide">
                  <th className="px-4 py-3.5 w-36">Date</th>
                  <th className="px-4 py-3.5">Detail / Description</th>
                  <th className="px-4 py-3.5 text-right w-44">You Give (Debit)</th>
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
                    return (
                      <tr key={row.id} className={`hover:bg-blue-50/40 ${row.isCancelled ? 'opacity-60 line-through' : ''}`}>
                        <td className="px-4 py-3 font-mono text-xs sm:text-sm font-bold text-slate-700 whitespace-nowrap">
                          {row.date && row.date !== '-' ? formatJobHolderDateNoTime(row.date) : '-'}
                        </td>
                        <td className="px-4 py-3 font-semibold text-slate-900">
                          {row.detail || '-'}
                        </td>
                        <td className={`px-4 py-3 text-right font-mono tabular-nums font-black ${row.debit > 0 ? 'text-red-600' : 'text-slate-400'}`}>
                          {fmtZeroOrAmt(row.debit, currency)}
                        </td>
                        <td className={`px-4 py-3 text-right font-mono tabular-nums font-black ${row.credit > 0 ? 'text-green-600' : 'text-slate-400'}`}>
                          {fmtZeroOrAmt(row.credit, currency)}
                        </td>
                        <td className={`px-4 py-3 text-right font-mono tabular-nums font-black whitespace-nowrap ${rowColor.textClass}`}>
                          {fmtAmt(row.balance, currency)}{' '}
                          <span className="text-xs font-bold">({rowColor.shortHint})</span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              <tfoot>
                <tr className="bg-blue-50 border-t-2 border-blue-300 text-slate-900 font-black text-sm sm:text-base">
                  <td className="px-4 py-4">FINAL BALANCE</td>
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
    </div>
  );
};
