import React, { useEffect, useMemo } from 'react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { ArrowLeft, Download, Printer, X } from 'lucide-react';
import { openPdfInViewer } from '../../utils/pdfViewerBus';
import { getExportSellerName } from '../../utils/exportLedgerPdf';
import { formatJobHolderDateNoTime } from '../../utils/advanceLedger';
import { getBalanceColor } from '../../utils/ledgerBalanceColor';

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
  /** Rows in ANY order; modal reverses or keeps oldest->newest cleanly */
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
    ? `${partyName} - ${categoryLabel.toUpperCase()}`
    : partyName;

  const handleDownloadPdf = () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pageWidth = doc.internal.pageSize.getWidth();

    doc.setFillColor(30, 41, 59);
    doc.rect(0, 0, pageWidth, 26, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text(sellerName, 14, 10);
    doc.setFontSize(11);
    doc.text(fullPartyHeading, 14, 18);
    doc.text(
      `Total Balance: ${fmtAmt(currentBalance, currency)} (${balColor.englishFull})`,
      pageWidth - 14,
      18,
      { align: 'right' }
    );

    autoTable(doc, {
      startY: 32,
      margin: { left: 14, right: 14, bottom: 16 },
      theme: 'grid',
      head: [['Date', 'Detail / Wajah', 'Debit (Diya)', 'Credit (Liya / Cut)', 'Balance']],
      body:
        chronologicalRows.length > 0
          ? chronologicalRows.map(r => {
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
      headStyles: { fillColor: [37, 99, 235], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8.5 },
      footStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold', fontSize: 8.5 },
      styles: { fontSize: 8, cellPadding: 2.3, textColor: [15, 23, 42] },
      columnStyles: {
        0: { cellWidth: 28 },
        2: { halign: 'right', cellWidth: 28, textColor: [220, 38, 38], fontStyle: 'bold' },
        3: { halign: 'right', cellWidth: 30, textColor: [22, 163, 74], fontStyle: 'bold' },
        4: { halign: 'right', cellWidth: 40, fontStyle: 'bold' }
      }
    });

    openPdfInViewer(doc, `${partyName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-statement.pdf`, {
      title: `${fullPartyHeading} — Full Statement`
    });
  };

  return (
    <div className="fixed inset-0 z-[98] bg-white flex flex-col">
      {/* Top Bar */}
      <div className="bg-slate-900 text-white px-4 sm:px-8 py-4 flex flex-wrap items-center justify-between gap-4 shrink-0 border-b border-slate-700">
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
            <h1 className="text-xl sm:text-3xl font-black tracking-tight truncate text-white">
              {fullPartyHeading}
            </h1>
            <div className="mt-1 flex flex-wrap items-center gap-3">
              <span className="text-lg sm:text-2xl font-black font-mono tabular-nums text-amber-300">
                Total Balance: {fmtAmt(currentBalance, currency)}
              </span>
              <span className={`px-2.5 py-0.5 rounded-lg bg-white text-xs font-black ${balColor.textClass}`}>
                {balColor.englishFull}
              </span>
              <span className="text-xs text-slate-300">{sellerName}</span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/25 text-xs font-bold text-white cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>Print</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadPdf}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-xs font-black text-white shadow-xs cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Download PDF</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1 px-3 py-2.5 rounded-xl bg-rose-600/90 hover:bg-rose-600 text-xs font-black text-white cursor-pointer"
            title="Close Full Screen (Esc)"
            aria-label="Close Full Screen"
          >
            <X className="w-4 h-4" />
            <span>Close</span>
          </button>
        </div>
      </div>

      {/* Full Screen Chronological Table */}
      <div className="flex-1 overflow-auto p-3 sm:p-6 bg-slate-50">
        <div className="max-w-6xl mx-auto bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-100 border-b border-slate-200 text-xs sm:text-sm font-black uppercase text-slate-700">
                  <th className="px-4 py-3.5 w-36">Date</th>
                  <th className="px-4 py-3.5">Detail / Wajah</th>
                  <th className="px-4 py-3.5 text-right text-red-700 w-40">Debit (Diya)</th>
                  <th className="px-4 py-3.5 text-right text-green-700 w-44">Credit (Liya / Cut)</th>
                  <th className="px-4 py-3.5 text-right w-52">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm sm:text-base">
                {chronologicalRows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-6 py-12 text-center text-slate-400 font-semibold">
                      No ledger entries yet.
                    </td>
                  </tr>
                ) : (
                  chronologicalRows.map(row => {
                    const rowColor = getBalanceColor(row.balance);
                    return (
                      <tr key={row.id} className={`hover:bg-slate-50 ${row.isCancelled ? 'opacity-60 line-through' : ''}`}>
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
                <tr className="bg-slate-900 text-white font-black text-base sm:text-lg">
                  <td className="px-4 py-4">FINAL BALANCE</td>
                  <td className="px-4 py-4 text-slate-300 text-xs sm:text-sm font-bold">
                    {chronologicalRows.length} Entries
                  </td>
                  <td className="px-4 py-4 text-right font-mono tabular-nums text-red-300">
                    {fmtAmt(totals.totalDebit, currency)}
                  </td>
                  <td className="px-4 py-4 text-right font-mono tabular-nums text-emerald-300">
                    {fmtAmt(totals.totalCredit, currency)}
                  </td>
                  <td className="px-4 py-4 text-right font-mono tabular-nums whitespace-nowrap">
                    {fmtAmt(currentBalance, currency)} ({balColor.englishFull})
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
