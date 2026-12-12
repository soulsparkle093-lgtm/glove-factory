import React, { useEffect, useMemo } from 'react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { ArrowLeft, Download, Printer } from 'lucide-react';
import { openPdfInViewer } from '../../utils/pdfViewerBus';
import { getExportSellerName } from '../../utils/exportLedgerPdf';

export interface OrangeReportInputRow {
  id: string;
  partyName: string;
  youGave: number;
  youGot: number;
}

interface OrangeViewReportModalProps {
  isOpen: boolean;
  title: string;
  rows: OrangeReportInputRow[];
  currency?: string;
  companyName?: string;
  onClose: () => void;
}

const fmtAmt = (val: number, currency = 'Rs.') =>
  `${currency} ${Math.round(Math.abs(val)).toLocaleString('en-US')}`;

export const OrangeViewReportModal: React.FC<OrangeViewReportModalProps> = ({
  isOpen,
  title,
  rows,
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

  const computed = useMemo(() => {
    const getSection: Array<{ id: string; partyName: string; youGave: number; youGot: number; absBalance: number }> = [];
    const giveSection: Array<{ id: string; partyName: string; youGave: number; youGot: number; absBalance: number }> = [];
    const settledSection: Array<{ id: string; partyName: string; youGave: number; youGot: number; absBalance: number }> = [];

    let totalGet = 0;
    let totalGive = 0;
    let grandYouGave = 0;
    let grandYouGot = 0;

    rows.forEach(r => {
      const gave = Number(r.youGave) || 0;
      const got = Number(r.youGot) || 0;
      // Exact required formula: Balance = You Got - You Gave
      // + => You Will GIVE (Red), - => You Will GET (Green), 0 => Settled (Grey)
      const rawNet = got - gave;
      const net = Math.abs(rawNet) < 0.005 ? 0 : rawNet;

      grandYouGave += gave;
      grandYouGot += got;

      if (net < 0) {
        const absBal = Math.abs(net);
        totalGet += absBal;
        getSection.push({
          id: r.id,
          partyName: r.partyName,
          youGave: gave,
          youGot: got,
          absBalance: absBal
        });
      } else if (net > 0) {
        totalGive += net;
        giveSection.push({
          id: r.id,
          partyName: r.partyName,
          youGave: gave,
          youGot: got,
          absBalance: net
        });
      } else {
        settledSection.push({
          id: r.id,
          partyName: r.partyName,
          youGave: gave,
          youGot: got,
          absBalance: 0
        });
      }
    });

    getSection.sort((a, b) => b.absBalance - a.absBalance);
    giveSection.sort((a, b) => b.absBalance - a.absBalance);
    settledSection.sort((a, b) => a.partyName.localeCompare(b.partyName));

    const netBalance = totalGet - totalGive;

    return {
      getSection,
      giveSection,
      settledSection,
      totalGet,
      totalGive,
      netBalance,
      grandYouGave,
      grandYouGot
    };
  }, [rows]);

  if (!isOpen) return null;

  const sellerName = getExportSellerName(companyName || 'HIGH AIMS ENTERPRISES');

  const handleDownloadPdf = () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pageWidth = doc.internal.pageSize.getWidth();

    // Orange Header Banner
    doc.setFillColor(234, 88, 12); // Orange-600
    doc.rect(0, 0, pageWidth, 26, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.text(sellerName, 14, 12);
    doc.setFontSize(10);
    doc.text(title || 'Ledger Summary Report', 14, 20);
    doc.setFontSize(9);
    doc.text(new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }), pageWidth - 14, 20, { align: 'right' });

    // 3 Top Summary Boxes
    const boxY = 32;
    const boxW = (pageWidth - 36) / 3;

    // Box 1: GET (Green)
    doc.setFillColor(240, 253, 244);
    doc.setDrawColor(22, 163, 74);
    doc.roundedRect(14, boxY, boxW, 20, 2, 2, 'FD');
    doc.setFontSize(8);
    doc.setTextColor(21, 128, 61);
    doc.text('TOTAL LENE HAIN (You Will GET)', 17, boxY + 7);
    doc.setFontSize(12);
    doc.text(fmtAmt(computed.totalGet, currency), 17, boxY + 15);

    // Box 2: GIVE (Red)
    doc.setFillColor(254, 242, 242);
    doc.setDrawColor(220, 38, 38);
    doc.roundedRect(14 + boxW + 4, boxY, boxW, 20, 2, 2, 'FD');
    doc.setFontSize(8);
    doc.setTextColor(185, 28, 28);
    doc.text('TOTAL DENE HAIN (You Will GIVE)', 17 + boxW + 4, boxY + 7);
    doc.setFontSize(12);
    doc.text(fmtAmt(computed.totalGive, currency), 17 + boxW + 4, boxY + 15);

    // Box 3: NET BALANCE = GET - GIVE
    const isNetGet = computed.netBalance >= 0;
    doc.setFillColor(255, 247, 237);
    doc.setDrawColor(234, 88, 12);
    doc.roundedRect(14 + (boxW + 4) * 2, boxY, boxW, 20, 2, 2, 'FD');
    doc.setFontSize(8);
    doc.setTextColor(194, 65, 12);
    doc.text('NET BALANCE = GET - GIVE', 17 + (boxW + 4) * 2, boxY + 7);
    doc.setFontSize(11);
    doc.setTextColor(isNetGet ? 21 : 185, isNetGet ? 128 : 28, isNetGet ? 61 : 28);
    const netDirLabel =
      Math.abs(computed.netBalance) < 0.005
        ? 'Settled'
        : isNetGet
          ? 'You Will GET'
          : 'You Will GIVE';
    doc.text(`${fmtAmt(computed.netBalance, currency)} (${netDirLabel})`, 17 + (boxW + 4) * 2, boxY + 15);

    let cursorY = 58;

    // HISSA 1 - JIN SE LENA HAI
    doc.setFillColor(22, 163, 74);
    doc.rect(14, cursorY, pageWidth - 28, 8, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(9.5);
    doc.text(`HISSA 1 - JIN SE LENA HAI (${computed.getSection.length})`, 17, cursorY + 5.5);

    autoTable(doc, {
      startY: cursorY + 9,
      margin: { left: 14, right: 14 },
      theme: 'grid',
      head: [['Party Name', 'You Gave', 'You Got', 'Balance (You Will GET)']],
      body:
        computed.getSection.length > 0
          ? computed.getSection.map(r => [
              r.partyName,
              fmtAmt(r.youGave, currency),
              fmtAmt(r.youGot, currency),
              `${fmtAmt(r.absBalance, currency)} (You Will GET)`
            ])
          : [['No receivable parties', '-', '-', `${currency} 0 (Settled)`]],
      foot: [
        [
          `SUBTOTAL (${computed.getSection.length} Parties)`,
          fmtAmt(computed.getSection.reduce((s, r) => s + r.youGave, 0), currency),
          fmtAmt(computed.getSection.reduce((s, r) => s + r.youGot, 0), currency),
          `${fmtAmt(computed.totalGet, currency)} (You Will GET)`
        ]
      ],
      headStyles: { fillColor: [234, 88, 12], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8.5 },
      footStyles: { fillColor: [220, 252, 231], textColor: [21, 128, 61], fontStyle: 'bold', fontSize: 8.5 },
      styles: { fontSize: 8.5, cellPadding: 2.5, textColor: [15, 23, 42] },
      columnStyles: {
        1: { halign: 'right' },
        2: { halign: 'right' },
        3: { halign: 'right', fontStyle: 'bold', textColor: [22, 163, 74] }
      }
    });

    cursorY = ((doc as any).lastAutoTable?.finalY || cursorY + 30) + 8;

    // HISSA 2 - JIN KO DENA HAI
    if (cursorY > 245) {
      doc.addPage();
      cursorY = 16;
    }
    doc.setFillColor(220, 38, 38);
    doc.rect(14, cursorY, pageWidth - 28, 8, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(9.5);
    doc.text(`HISSA 2 - JIN KO DENA HAI (${computed.giveSection.length})`, 17, cursorY + 5.5);

    autoTable(doc, {
      startY: cursorY + 9,
      margin: { left: 14, right: 14 },
      theme: 'grid',
      head: [['Party Name', 'You Gave', 'You Got', 'Balance (You Will GIVE)']],
      body:
        computed.giveSection.length > 0
          ? computed.giveSection.map(r => [
              r.partyName,
              fmtAmt(r.youGave, currency),
              fmtAmt(r.youGot, currency),
              `${fmtAmt(r.absBalance, currency)} (You Will GIVE)`
            ])
          : [['No payable parties', '-', '-', `${currency} 0 (Settled)`]],
      foot: [
        [
          `SUBTOTAL (${computed.giveSection.length} Parties)`,
          fmtAmt(computed.giveSection.reduce((s, r) => s + r.youGave, 0), currency),
          fmtAmt(computed.giveSection.reduce((s, r) => s + r.youGot, 0), currency),
          `${fmtAmt(computed.totalGive, currency)} (You Will GIVE)`
        ]
      ],
      headStyles: { fillColor: [234, 88, 12], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8.5 },
      footStyles: { fillColor: [254, 226, 226], textColor: [185, 28, 28], fontStyle: 'bold', fontSize: 8.5 },
      styles: { fontSize: 8.5, cellPadding: 2.5, textColor: [15, 23, 42] },
      columnStyles: {
        1: { halign: 'right' },
        2: { halign: 'right' },
        3: { halign: 'right', fontStyle: 'bold', textColor: [220, 38, 38] }
      }
    });

    cursorY = ((doc as any).lastAutoTable?.finalY || cursorY + 30) + 6;

    if (computed.settledSection.length > 0) {
      if (cursorY > 250) {
        doc.addPage();
        cursorY = 16;
      }
      autoTable(doc, {
        startY: cursorY,
        margin: { left: 14, right: 14 },
        theme: 'grid',
        head: [[`SETTLED PARTIES (${computed.settledSection.length})`, 'You Gave', 'You Got', 'Balance']],
        body: computed.settledSection.map(r => [
          r.partyName,
          fmtAmt(r.youGave, currency),
          fmtAmt(r.youGot, currency),
          `${currency} 0 (Settled)`
        ]),
        headStyles: { fillColor: [100, 116, 139], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8 },
        styles: { fontSize: 8, cellPadding: 2, textColor: [71, 85, 105] },
        columnStyles: { 1: { halign: 'right' }, 2: { halign: 'right' }, 3: { halign: 'right' } }
      });
      cursorY = ((doc as any).lastAutoTable?.finalY || cursorY + 20) + 6;
    }

    // Grand Total Footer Box matching top boxes
    if (cursorY > 255) {
      doc.addPage();
      cursorY = 16;
    }
    doc.setFillColor(255, 247, 237);
    doc.setDrawColor(234, 88, 12);
    doc.roundedRect(14, cursorY, pageWidth - 28, 16, 2, 2, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(194, 65, 12);
    doc.text(
      `GRAND TOTAL  |  GET: ${fmtAmt(computed.totalGet, currency)}  |  GIVE: ${fmtAmt(computed.totalGive, currency)}  |  NET: ${fmtAmt(computed.netBalance, currency)} (${netDirLabel})`,
      18,
      cursorY + 10
    );

    openPdfInViewer(doc, `${(title || 'orange-report').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.pdf`, {
      title: `${sellerName} — ${title}`
    });
  };

  return (
    <div
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[95] bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto"
    >
      <div
        onClick={e => e.stopPropagation()}
        className="bg-white w-full max-w-5xl rounded-2xl shadow-2xl border-2 border-orange-500 overflow-hidden my-auto flex flex-col max-h-[94vh]"
      >
        {/* Top Orange Header */}
        <div className="bg-gradient-to-r from-orange-600 via-orange-500 to-red-600 text-white px-5 py-4 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div>
            <p className="text-[11px] font-black uppercase tracking-widest text-orange-100">
              {sellerName}
            </p>
            <h2 className="text-lg sm:text-2xl font-black tracking-tight">
              {title}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/15 hover:bg-white/25 border border-white/30 text-xs font-black text-white cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>Print</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadPdf}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white text-orange-700 hover:bg-orange-50 text-xs font-black shadow-xs cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Download PDF</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900/80 hover:bg-slate-900 text-white text-xs font-black cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-5 flex-1 bg-orange-50/20">
          {/* 3 Summary Boxes */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-2xl bg-green-50 border-2 border-green-300 p-4 shadow-2xs">
              <div className="text-[11px] font-black uppercase tracking-wide text-green-800">
                Total Lene Hain (You Will GET)
              </div>
              <div className="text-xl sm:text-2xl font-black font-mono tabular-nums text-green-700 mt-1">
                {fmtAmt(computed.totalGet, currency)}
              </div>
              <div className="text-[11px] font-bold text-green-700/80 mt-0.5">
                {computed.getSection.length} Parties
              </div>
            </div>

            <div className="rounded-2xl bg-red-50 border-2 border-red-300 p-4 shadow-2xs">
              <div className="text-[11px] font-black uppercase tracking-wide text-red-800">
                Total Dene Hain (You Will GIVE)
              </div>
              <div className="text-xl sm:text-2xl font-black font-mono tabular-nums text-red-700 mt-1">
                {fmtAmt(computed.totalGive, currency)}
              </div>
              <div className="text-[11px] font-bold text-red-700/80 mt-0.5">
                {computed.giveSection.length} Parties
              </div>
            </div>

            <div className="rounded-2xl bg-orange-50 border-2 border-orange-400 p-4 shadow-2xs">
              <div className="text-[11px] font-black uppercase tracking-wide text-orange-900">
                Net Balance = GET - GIVE
              </div>
              <div
                className={`text-xl sm:text-2xl font-black font-mono tabular-nums mt-1 ${
                  Math.abs(computed.netBalance) < 0.005
                    ? 'text-slate-600'
                    : computed.netBalance > 0
                      ? 'text-green-700'
                      : 'text-red-700'
                }`}
              >
                {fmtAmt(computed.netBalance, currency)}
              </div>
              <div
                className={`text-[11px] font-black mt-0.5 ${
                  Math.abs(computed.netBalance) < 0.005
                    ? 'text-slate-600'
                    : computed.netBalance > 0
                      ? 'text-green-700'
                      : 'text-red-700'
                }`}
              >
                {Math.abs(computed.netBalance) < 0.005
                  ? 'Settled'
                  : computed.netBalance > 0
                    ? 'You Will GET'
                    : 'You Will GIVE'}
              </div>
            </div>
          </div>

          {/* HISSA 1 - JIN SE LENA HAI */}
          <div className="bg-white rounded-2xl border-2 border-green-300 overflow-hidden shadow-xs">
            <div className="bg-green-600 text-white px-4 py-2.5 flex items-center justify-between">
              <h3 className="text-sm font-black uppercase tracking-wide">
                HISSA 1 - JIN SE LENA HAI ({computed.getSection.length})
              </h3>
              <span className="text-xs font-black font-mono">
                {fmtAmt(computed.totalGet, currency)} (You Will GET)
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-orange-600 text-white text-xs font-black uppercase">
                    <th className="px-4 py-2.5">Party Name</th>
                    <th className="px-4 py-2.5 text-right">You Gave</th>
                    <th className="px-4 py-2.5 text-right">You Got</th>
                    <th className="px-4 py-2.5 text-right">Balance (You Will GET)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {computed.getSection.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-6 text-center text-slate-400 font-semibold">
                        No receivable parties in this view.
                      </td>
                    </tr>
                  ) : (
                    computed.getSection.map(r => (
                      <tr key={r.id} className="hover:bg-green-50/40">
                        <td className="px-4 py-2.5 font-bold text-slate-900">{r.partyName}</td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                          {fmtAmt(r.youGave, currency)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                          {fmtAmt(r.youGot, currency)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums font-black text-green-700">
                          {fmtAmt(r.absBalance, currency)}{' '}
                          <span className="text-[11px] font-bold">(You Will GET)</span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* HISSA 2 - JIN KO DENA HAI */}
          <div className="bg-white rounded-2xl border-2 border-red-300 overflow-hidden shadow-xs">
            <div className="bg-red-600 text-white px-4 py-2.5 flex items-center justify-between">
              <h3 className="text-sm font-black uppercase tracking-wide">
                HISSA 2 - JIN KO DENA HAI ({computed.giveSection.length})
              </h3>
              <span className="text-xs font-black font-mono">
                {fmtAmt(computed.totalGive, currency)} (You Will GIVE)
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-orange-600 text-white text-xs font-black uppercase">
                    <th className="px-4 py-2.5">Party Name</th>
                    <th className="px-4 py-2.5 text-right">You Gave</th>
                    <th className="px-4 py-2.5 text-right">You Got</th>
                    <th className="px-4 py-2.5 text-right">Balance (You Will GIVE)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {computed.giveSection.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-6 text-center text-slate-400 font-semibold">
                        No payable parties in this view.
                      </td>
                    </tr>
                  ) : (
                    computed.giveSection.map(r => (
                      <tr key={r.id} className="hover:bg-red-50/40">
                        <td className="px-4 py-2.5 font-bold text-slate-900">{r.partyName}</td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                          {fmtAmt(r.youGave, currency)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                          {fmtAmt(r.youGot, currency)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums font-black text-red-600">
                          {fmtAmt(r.absBalance, currency)}{' '}
                          <span className="text-[11px] font-bold">(You Will GIVE)</span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* SETTLED PARTIES (Grey) */}
          {computed.settledSection.length > 0 && (
            <div className="bg-white rounded-2xl border border-slate-300 overflow-hidden shadow-xs">
              <div className="bg-slate-600 text-white px-4 py-2 flex items-center justify-between">
                <h3 className="text-xs font-black uppercase tracking-wide">
                  Settled Parties ({computed.settledSection.length})
                </h3>
                <span className="text-xs font-bold">{currency} 0 (Settled)</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {computed.settledSection.map(r => (
                      <tr key={r.id} className="hover:bg-slate-50">
                        <td className="px-4 py-2 font-bold text-slate-700">{r.partyName}</td>
                        <td className="px-4 py-2 text-right font-mono text-slate-500">
                          Gave: {fmtAmt(r.youGave, currency)}
                        </td>
                        <td className="px-4 py-2 text-right font-mono text-slate-500">
                          Got: {fmtAmt(r.youGot, currency)}
                        </td>
                        <td className="px-4 py-2 text-right font-mono font-bold text-slate-500">
                          Balance {currency} 0 Settled
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* GRAND TOTAL BAR */}
          <div className="rounded-2xl bg-gradient-to-r from-orange-600 to-red-600 text-white px-5 py-4 flex flex-wrap items-center justify-between gap-3 shadow-md">
            <div className="text-sm font-black uppercase tracking-wider">Grand Total</div>
            <div className="flex flex-wrap items-center gap-4 text-xs sm:text-sm font-black font-mono">
              <span className="bg-white text-green-700 px-3 py-1.5 rounded-xl">
                GET: {fmtAmt(computed.totalGet, currency)}
              </span>
              <span className="bg-white text-red-700 px-3 py-1.5 rounded-xl">
                GIVE: {fmtAmt(computed.totalGive, currency)}
              </span>
              <span className="bg-slate-900 text-white px-3.5 py-1.5 rounded-xl">
                NET: {fmtAmt(computed.netBalance, currency)} (
                {Math.abs(computed.netBalance) < 0.005
                  ? 'Settled'
                  : computed.netBalance > 0
                    ? 'You Will GET'
                    : 'You Will GIVE'}
                )
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
