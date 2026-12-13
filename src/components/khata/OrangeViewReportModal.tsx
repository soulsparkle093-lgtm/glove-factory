import React, { useEffect, useMemo } from 'react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { ArrowLeft, Download, Printer } from 'lucide-react';
import { openPdfInViewer } from '../../utils/pdfViewerBus';
import { getExportSellerName } from '../../utils/exportLedgerPdf';
import { DragScrollDiv } from '../../hooks/useDragToScroll';
import { formatJobHolderDateNoTime } from '../../utils/advanceLedger';

export interface OrangeReportInputRow {
  id: string;
  partyName: string;
  category?: string;
  lastActivity?: string;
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
    const unifiedRows: Array<{
      id: string;
      index: number;
      partyName: string;
      category: string;
      lastActivity: string;
      youGave: number;
      youGot: number;
      net: number;
      absBalance: number;
      direction: 'get' | 'give' | 'settled';
    }> = [];

    let totalGet = 0;
    let totalGive = 0;
    let grandYouGave = 0;
    let grandYouGot = 0;
    let getCount = 0;
    let giveCount = 0;

    const prepared = rows.map(r => {
      const gave = Number(r.youGave) || 0;
      const got = Number(r.youGot) || 0;
      // Balance = You Got - You Gave
      // + => You Will GIVE (Red), - => You Will GET (Green), 0 => Settled (Grey)
      const rawNet = got - gave;
      const net = Math.abs(rawNet) < 0.005 ? 0 : rawNet;
      const absBalance = Math.abs(net);
      const direction: 'get' | 'give' | 'settled' =
        net < 0 ? 'get' : net > 0 ? 'give' : 'settled';

      grandYouGave += gave;
      grandYouGot += got;
      if (direction === 'get') {
        totalGet += absBalance;
        getCount += 1;
      } else if (direction === 'give') {
        totalGive += absBalance;
        giveCount += 1;
      }

      return {
        id: r.id,
        partyName: r.partyName || '-',
        category: r.category || 'Party',
        lastActivity: r.lastActivity ? formatJobHolderDateNoTime(r.lastActivity, r.lastActivity) : '-',
        youGave: gave,
        youGot: got,
        net,
        absBalance,
        direction
      };
    });

    // Sort active non-zero balances first (highest magnitude first), then settled alphabetically
    prepared.sort((a, b) => {
      if (a.absBalance > 0 && b.absBalance === 0) return -1;
      if (a.absBalance === 0 && b.absBalance > 0) return 1;
      if (b.absBalance !== a.absBalance) return b.absBalance - a.absBalance;
      return a.partyName.localeCompare(b.partyName);
    });

    prepared.forEach((item, idx) => {
      unifiedRows.push({ ...item, index: idx + 1 });
    });

    const netBalance = totalGet - totalGive;

    return {
      unifiedRows,
      totalGet,
      totalGive,
      netBalance,
      grandYouGave,
      grandYouGot,
      getCount,
      giveCount
    };
  }, [rows]);

  if (!isOpen) return null;

  const sellerName = getExportSellerName(companyName || 'HIGH AIMS ENTERPRISES');
  const reportTitle = title || 'Parties List Report';

  const handleDownloadPdf = () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pageWidth = doc.internal.pageSize.getWidth();

    // Clean Blue Header Banner
    doc.setFillColor(29, 78, 216); // Blue-700
    doc.rect(0, 0, pageWidth, 26, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.text(sellerName, 14, 11.5);
    doc.setFontSize(10.5);
    doc.text(reportTitle, 14, 19.5);
    doc.setFontSize(9);
    doc.text(
      new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
      pageWidth - 14,
      19.5,
      { align: 'right' }
    );

    // 4 Summary Boxes
    const boxY = 31;
    const gap = 3;
    const boxW = (pageWidth - 28 - gap * 3) / 4;

    // 1: Total Parties
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(14, boxY, boxW, 19, 2, 2, 'FD');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text('TOTAL PARTIES', 16.5, boxY + 6.5);
    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    doc.text(String(computed.unifiedRows.length), 16.5, boxY + 14.5);

    // 2: Total You Will Give
    doc.setFillColor(254, 242, 242);
    doc.setDrawColor(220, 38, 38);
    doc.roundedRect(14 + (boxW + gap), boxY, boxW, 19, 2, 2, 'FD');
    doc.setFontSize(7.5);
    doc.setTextColor(185, 28, 28);
    doc.text('YOU WILL GIVE', 16.5 + (boxW + gap), boxY + 6.5);
    doc.setFontSize(10.5);
    doc.text(fmtAmt(computed.totalGive, currency), 16.5 + (boxW + gap), boxY + 14.5);

    // 3: Total You Will Get
    doc.setFillColor(240, 253, 244);
    doc.setDrawColor(22, 163, 74);
    doc.roundedRect(14 + (boxW + gap) * 2, boxY, boxW, 19, 2, 2, 'FD');
    doc.setFontSize(7.5);
    doc.setTextColor(21, 128, 61);
    doc.text('YOU WILL GET', 16.5 + (boxW + gap) * 2, boxY + 6.5);
    doc.setFontSize(10.5);
    doc.text(fmtAmt(computed.totalGet, currency), 16.5 + (boxW + gap) * 2, boxY + 14.5);

    // 4: Net Balance
    const isNetGet = computed.netBalance > 0;
    const isNetZero = Math.abs(computed.netBalance) < 0.005;
    doc.setFillColor(239, 246, 255);
    doc.setDrawColor(37, 99, 235);
    doc.roundedRect(14 + (boxW + gap) * 3, boxY, boxW, 19, 2, 2, 'FD');
    doc.setFontSize(7.5);
    doc.setTextColor(29, 78, 216);
    doc.text('NET BALANCE', 16.5 + (boxW + gap) * 3, boxY + 6.5);
    doc.setFontSize(10);
    doc.setTextColor(isNetZero ? 71 : isNetGet ? 21 : 185, isNetZero ? 85 : isNetGet ? 128 : 28, isNetZero ? 105 : isNetGet ? 61 : 28);
    const netDirLabel = isNetZero ? 'Settled' : isNetGet ? 'You Will Get' : 'You Will Give';
    doc.text(`${fmtAmt(computed.netBalance, currency)} (${netDirLabel})`, 16.5 + (boxW + gap) * 3, boxY + 14.5);

    // Single Unified Table
    autoTable(doc, {
      startY: 55,
      margin: { left: 14, right: 14, bottom: 16 },
      theme: 'grid',
      head: [['#', 'Party Name', 'Category', 'Last Activity', 'You Give', 'You Got', 'Balance']],
      body:
        computed.unifiedRows.length > 0
          ? computed.unifiedRows.map(r => [
              r.index,
              r.partyName,
              r.category,
              r.lastActivity,
              fmtAmt(r.youGave, currency),
              fmtAmt(r.youGot, currency),
              r.direction === 'settled'
                ? `${currency} 0 (Settled)`
                : `${fmtAmt(r.absBalance, currency)} (${r.direction === 'get' ? 'You Will Get' : 'You Will Give'})`
            ])
          : [['-', 'No parties found in this view', '-', '-', `${currency} 0`, `${currency} 0`, `${currency} 0 (Settled)`]],
      foot: [
        [
          '',
          `GRAND TOTAL (${computed.unifiedRows.length} Parties)`,
          '',
          '',
          fmtAmt(computed.grandYouGave, currency),
          fmtAmt(computed.grandYouGot, currency),
          `${fmtAmt(computed.netBalance, currency)} (${netDirLabel})`
        ]
      ],
      headStyles: { fillColor: [29, 78, 216], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8.5 },
      footStyles: { fillColor: [239, 246, 255], textColor: [15, 23, 42], fontStyle: 'bold', fontSize: 8.5 },
      styles: { fontSize: 8.2, cellPadding: 2.5, textColor: [15, 23, 42] },
      columnStyles: {
        0: { halign: 'center', cellWidth: 9 },
        2: { cellWidth: 26 },
        3: { cellWidth: 25 },
        4: { halign: 'right', cellWidth: 26 },
        5: { halign: 'right', cellWidth: 26 },
        6: { halign: 'right', fontStyle: 'bold', cellWidth: 38 }
      },
      didParseCell: data => {
        if (data.section === 'body' && data.column.index === 6) {
          const rowItem = computed.unifiedRows[data.row.index];
          if (rowItem?.direction === 'get') {
            data.cell.styles.textColor = [22, 163, 74];
          } else if (rowItem?.direction === 'give') {
            data.cell.styles.textColor = [220, 38, 38];
          } else {
            data.cell.styles.textColor = [100, 116, 139];
          }
        }
      }
    });

    openPdfInViewer(doc, `${reportTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.pdf`, {
      title: `${sellerName} — ${reportTitle}`
    });
  };

  const isNetZero = Math.abs(computed.netBalance) < 0.005;
  const isNetGet = computed.netBalance > 0;

  return (
    <div
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[95] bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-2 sm:p-3 overflow-y-auto"
    >
      <div
        onClick={e => e.stopPropagation()}
        className="bg-white w-full max-w-[98vw] xl:max-w-[1440px] rounded-2xl shadow-2xl border border-slate-200 overflow-hidden my-auto flex flex-col max-h-[95vh]"
      >
        {/* Clean Blue Theme Header */}
        <div className="bg-blue-700 text-white px-5 py-4 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div>
            <p className="text-xs font-black uppercase tracking-widest text-blue-100">
              {sellerName}
            </p>
            <h2 className="text-xl sm:text-2xl font-black tracking-tight mt-0.5">
              {reportTitle}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 border border-white/30 text-xs sm:text-sm font-bold text-white cursor-pointer"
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
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900/80 hover:bg-slate-900 text-white text-xs sm:text-sm font-black cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4 flex-1 bg-slate-50">
          {/* 4 Summary Boxes */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-2xl bg-white border border-slate-200 p-4 shadow-2xs">
              <div className="text-xs font-black uppercase tracking-wide text-slate-500">
                Total Parties
              </div>
              <div className="text-2xl font-black font-mono tabular-nums text-slate-900 mt-1">
                {computed.unifiedRows.length}
              </div>
              <div className="text-xs font-semibold text-slate-500 mt-0.5">
                {computed.getCount} Receivable · {computed.giveCount} Payable
              </div>
            </div>

            <div className="rounded-2xl bg-white border border-red-200 p-4 shadow-2xs">
              <div className="text-xs font-black uppercase tracking-wide text-red-700">
                Total You Will Give
              </div>
              <div className="text-2xl font-black font-mono tabular-nums text-red-600 mt-1">
                {fmtAmt(computed.totalGive, currency)}
              </div>
              <div className="text-xs font-semibold text-red-600/80 mt-0.5">
                {computed.giveCount} Parties Payable
              </div>
            </div>

            <div className="rounded-2xl bg-white border border-green-200 p-4 shadow-2xs">
              <div className="text-xs font-black uppercase tracking-wide text-green-700">
                Total You Will Get
              </div>
              <div className="text-2xl font-black font-mono tabular-nums text-green-600 mt-1">
                {fmtAmt(computed.totalGet, currency)}
              </div>
              <div className="text-xs font-semibold text-green-600/80 mt-0.5">
                {computed.getCount} Parties Receivable
              </div>
            </div>

            <div className="rounded-2xl bg-white border border-blue-200 p-4 shadow-2xs">
              <div className="text-xs font-black uppercase tracking-wide text-blue-700">
                Net Balance
              </div>
              <div
                className={`text-2xl font-black font-mono tabular-nums mt-1 ${
                  isNetZero ? 'text-slate-600' : isNetGet ? 'text-green-600' : 'text-red-600'
                }`}
              >
                {fmtAmt(computed.netBalance, currency)}
              </div>
              <div
                className={`text-xs font-black mt-0.5 ${
                  isNetZero ? 'text-slate-500' : isNetGet ? 'text-green-600' : 'text-red-600'
                }`}
              >
                {isNetZero ? 'Settled' : isNetGet ? 'Net Receivable (You Will Get)' : 'Net Payable (You Will Give)'}
              </div>
            </div>
          </div>

          {/* Single Unified Clean Table */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
            <DragScrollDiv className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left border-collapse">
                <thead>
                  <tr className="bg-blue-700 text-white text-xs sm:text-sm font-black uppercase tracking-wide">
                    <th className="px-4 py-3.5 text-center w-12">#</th>
                    <th className="px-4 py-3.5">Party Name</th>
                    <th className="px-4 py-3.5">Category</th>
                    <th className="px-4 py-3.5 whitespace-nowrap">Last Activity</th>
                    <th className="px-4 py-3.5 text-right">You Give</th>
                    <th className="px-4 py-3.5 text-right">You Got</th>
                    <th className="px-4 py-3.5 text-right">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm sm:text-[15px]">
                  {computed.unifiedRows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-6 py-10 text-center text-slate-400 font-semibold">
                        No parties found in this report.
                      </td>
                    </tr>
                  ) : (
                    computed.unifiedRows.map(r => (
                      <tr key={r.id} className="hover:bg-blue-50/40 transition-colors">
                        <td className="px-4 py-3 text-center font-mono font-bold text-slate-500">
                          {r.index}
                        </td>
                        <td className="px-4 py-3 font-extrabold text-slate-900">
                          {r.partyName}
                        </td>
                        <td className="px-4 py-3 text-xs sm:text-sm font-semibold text-blue-700">
                          {r.category}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs sm:text-sm font-semibold text-slate-600 whitespace-nowrap">
                          {r.lastActivity}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-slate-800 whitespace-nowrap">
                          {fmtAmt(r.youGave, currency)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-slate-800 whitespace-nowrap">
                          {fmtAmt(r.youGot, currency)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                          {r.direction === 'settled' ? (
                            <span className="font-bold text-slate-500">{currency} 0 (Settled)</span>
                          ) : r.direction === 'get' ? (
                            <div className="inline-flex flex-col items-end">
                              <span className="font-black text-green-600">
                                {fmtAmt(r.absBalance, currency)}
                              </span>
                              <span className="text-[11px] font-bold text-green-700">You Will Get</span>
                            </div>
                          ) : (
                            <div className="inline-flex flex-col items-end">
                              <span className="font-black text-red-600">
                                {fmtAmt(r.absBalance, currency)}
                              </span>
                              <span className="text-[11px] font-bold text-red-700">You Will Give</span>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                <tfoot>
                  <tr className="bg-blue-50 border-t-2 border-blue-300 font-black text-sm sm:text-base text-slate-900">
                    <td className="px-4 py-3.5"></td>
                    <td className="px-4 py-3.5">GRAND TOTAL</td>
                    <td className="px-4 py-3.5 text-xs sm:text-sm text-blue-800">
                      {computed.unifiedRows.length} Parties
                    </td>
                    <td className="px-4 py-3.5"></td>
                    <td className="px-4 py-3.5 text-right font-mono tabular-nums">
                      {fmtAmt(computed.grandYouGave, currency)}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono tabular-nums">
                      {fmtAmt(computed.grandYouGot, currency)}
                    </td>
                    <td
                      className={`px-4 py-3.5 text-right font-mono tabular-nums whitespace-nowrap ${
                        isNetZero ? 'text-slate-600' : isNetGet ? 'text-green-700' : 'text-red-700'
                      }`}
                    >
                      {fmtAmt(computed.netBalance, currency)} ({isNetZero ? 'Settled' : isNetGet ? 'You Will Get' : 'You Will Give'})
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
