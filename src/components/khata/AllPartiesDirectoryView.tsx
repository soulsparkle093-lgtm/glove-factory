import React, { useMemo, useState } from 'react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { ArrowLeft, ChevronRight, Download, Printer, Search, Users } from 'lucide-react';
import { openPdfInViewer } from '../../utils/pdfViewerBus';
import { getExportSellerName } from '../../utils/exportLedgerPdf';
import { DragScrollDiv } from '../../hooks/useDragToScroll';
import { formatJobHolderDateNoTime } from '../../utils/advanceLedger';

export interface DigiKhataPartyRow {
  id: string;
  scope: 'local' | 'export' | 'advance';
  name: string;
  phone?: string;
  category?: string;
  lastActivity?: string;
  entityKind: 'party' | 'banda';
  /** Positive => You Will Get (Green), Negative => You Will Give (Red), 0 => Settled */
  balance: number;
}

interface AllPartiesDirectoryViewProps {
  rows: DigiKhataPartyRow[];
  currency?: string;
  companyName?: string;
  onOpenParty: (row: DigiKhataPartyRow) => void;
  onBack: () => void;
}

const fmtAmt = (val: number, currency = 'Rs.') =>
  Math.round(Math.abs(val)) === 0
    ? '0'
    : `${currency} ${Math.round(Math.abs(val)).toLocaleString('en-US')}`;

export const AllPartiesDirectoryView: React.FC<AllPartiesDirectoryViewProps> = ({
  rows,
  currency = 'Rs.',
  companyName,
  onOpenParty,
  onBack
}) => {
  const [filterKind, setFilterKind] = useState<'all' | 'party' | 'banda'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [includeZeroBalance, setIncludeZeroBalance] = useState<boolean>(false);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rows
      .filter(r => {
        if (filterKind !== 'all' && r.entityKind !== filterKind) return false;
        if (!includeZeroBalance && Math.abs(r.balance) < 0.005) return false;
        if (!q) return true;
        return (
          r.name.toLowerCase().includes(q) ||
          (r.phone || '').toLowerCase().includes(q) ||
          (r.category || '').toLowerCase().includes(q) ||
          (r.entityKind === 'banda' ? 'individual' : 'party').includes(q)
        );
      })
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  }, [rows, filterKind, searchQuery, includeZeroBalance]);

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

  const handleDownloadPdf = () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pageWidth = doc.internal.pageSize.getWidth();

    doc.setDrawColor(15, 23, 42);
    doc.rect(14, 10, pageWidth - 28, 16, 'S');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13.5);
    doc.setTextColor(15, 23, 42);
    doc.text(`${sellerName} — All Parties List`, 18, 17.5);
    doc.setFontSize(9);
    doc.text(
      `Parties: ${filteredRows.length}   |   You Will Give: ${currency} ${Math.round(totals.totalGive).toLocaleString('en-US')}   |   You Will Get: ${currency} ${Math.round(totals.totalGet).toLocaleString('en-US')}`,
      18,
      23
    );

    autoTable(doc, {
      startY: 31,
      margin: { left: 14, right: 14, bottom: 16 },
      theme: 'grid',
      head: [['Party Name', 'Category', 'You Gave', 'You Got', 'Total Balance']],
      body:
        filteredRows.length > 0
          ? filteredRows.map(r => {
              const bal = Math.abs(r.balance) < 0.005 ? 0 : r.balance;
              const give = bal < 0 ? Math.abs(bal) : 0;
              const get = bal > 0 ? bal : 0;
              const typeStr = r.category || (r.entityKind === 'banda' ? 'Individual' : 'Party');
              const balLabel = bal === 0 ? `${currency} 0 (Settled)` : `${fmtAmt(bal, currency)} (${bal > 0 ? 'You Will Get' : 'You Will Give'})`;
              return [
                r.name,
                typeStr,
                give > 0 ? `${currency} ${Math.round(give).toLocaleString('en-US')}` : `${currency} 0`,
                get > 0 ? `${currency} ${Math.round(get).toLocaleString('en-US')}` : `${currency} 0`,
                balLabel
              ];
            })
          : [['No parties found', '-', `${currency} 0`, `${currency} 0`, `${currency} 0 (Settled)`]],
      foot: [
        [
          'GRAND TOTAL',
          `${filteredRows.length} Parties`,
          `${currency} ${Math.round(totals.totalGive).toLocaleString('en-US')}`,
          `${currency} ${Math.round(totals.totalGet).toLocaleString('en-US')}`,
          `${fmtAmt(totals.netBalance, currency)} (${totals.netBalance >= 0 ? 'You Will Get' : 'You Will Give'})`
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
      }
    });

    openPdfInViewer(doc, 'all-parties-list.pdf', {
      title: `${sellerName} — All Parties List`
    });
  };

  return (
    <div className="space-y-4 w-full min-w-0">
      {/* Top Blue Header Card */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="bg-blue-700 text-white px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBack}
              title="Back"
              aria-label="Back"
              className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-white cursor-pointer shrink-0 print:hidden"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-blue-200 shrink-0" />
                <h1 className="text-[18px] font-bold tracking-tight truncate">
                  {sellerName} — All Parties List
                </h1>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1 text-xs sm:text-sm font-bold">
                <span className="text-blue-100">
                  Total Parties: <strong className="text-white font-mono">{filteredRows.length}</strong>
                </span>
                <span className="bg-white/95 text-red-600 px-2 py-0.5 rounded-md">
                  You Will Give:{' '}
                  <strong className="font-mono">
                    {currency} {Math.round(totals.totalGive).toLocaleString('en-US')}
                  </strong>
                </span>
                <span className="bg-white/95 text-green-700 px-2 py-0.5 rounded-md">
                  You Will Get:{' '}
                  <strong className="font-mono">
                    {currency} {Math.round(totals.totalGet).toLocaleString('en-US')}
                  </strong>
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <div className="inline-flex items-center rounded-xl bg-white/15 border border-white/25 p-0.5 text-[11px] font-bold">
              <span className="px-2 text-blue-100 whitespace-nowrap">Zero Bal:</span>
              <button
                type="button"
                onClick={() => setIncludeZeroBalance(false)}
                className={`px-2 py-1 rounded-lg transition cursor-pointer ${
                  !includeZeroBalance ? 'bg-white text-blue-800 shadow-2xs' : 'text-white hover:bg-white/15'
                }`}
              >
                NO
              </button>
              <button
                type="button"
                onClick={() => setIncludeZeroBalance(true)}
                className={`px-2 py-1 rounded-lg transition cursor-pointer ${
                  includeZeroBalance ? 'bg-white text-blue-800 shadow-2xs' : 'text-white hover:bg-white/15'
                }`}
              >
                YES
              </button>
            </div>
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
              className="inline-flex items-center gap-1.5 px-3 h-9 rounded-xl bg-white text-blue-800 hover:bg-blue-50 text-xs font-black shadow-xs cursor-pointer transition"
            >
              <Download className="w-4 h-4" />
              <span>PDF</span>
            </button>
          </div>
        </div>

        {/* Filter Chips & Search */}
        <div className="px-4 sm:px-6 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 print:hidden">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { key: 'all', label: 'All' },
                { key: 'party', label: 'Parties Only' },
                { key: 'banda', label: 'Individuals Only' }
              ] as const
            ).map(chip => (
              <button
                key={chip.key}
                type="button"
                onClick={() => setFilterKind(chip.key)}
                className={`px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-black transition cursor-pointer border ${
                  filterKind === chip.key
                    ? 'bg-blue-700 text-white border-blue-700 shadow-2xs'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-blue-50'
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-80">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search Party or Individual..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
        </div>

        {/* Unified Clean Table with DragScrollDiv */}
        <DragScrollDiv className="overflow-x-auto">
          <table className="w-full min-w-[780px] text-left border-collapse text-[14px]">
            <thead>
              <tr className="bg-blue-700 text-white text-[13px] font-bold uppercase tracking-wider">
                <th className="px-4 sm:px-6 py-3.5">Party / Individual Name</th>
                <th className="px-4 py-3.5">Category / Type</th>
                <th className="px-4 py-3.5 whitespace-nowrap">Last Activity</th>
                <th className="px-4 py-3.5 text-right">You Will Give</th>
                <th className="px-4 py-3.5 text-right">You Will Get</th>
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
                filteredRows.map(row => {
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
                      <td className="px-4 py-3.5 text-right font-mono tabular-nums font-black text-sm sm:text-base text-red-600 whitespace-nowrap">
                        {giveAmt > 0 ? fmtAmt(giveAmt, currency) : <span className="text-slate-300">0</span>}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono tabular-nums font-black text-sm sm:text-base text-green-600 whitespace-nowrap">
                        {getAmt > 0 ? fmtAmt(getAmt, currency) : <span className="text-slate-300">0</span>}
                      </td>
                      <td className="px-4 sm:px-6 py-3.5 text-right font-mono tabular-nums font-black text-[14px] whitespace-nowrap">
                        {cleanBal === 0 ? (
                          <span className="text-slate-500 font-bold">0 (Settled)</span>
                        ) : cleanBal > 0 ? (
                          <span className="text-green-600">{fmtAmt(cleanBal, currency)}</span>
                        ) : (
                          <span className="text-red-600">{fmtAmt(cleanBal, currency)}</span>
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
            </tbody>
            <tfoot>
              <tr className="bg-blue-50 border-t-2 border-blue-300 font-black text-[14px] text-slate-900">
                <td className="px-4 sm:px-6 py-3.5">GRAND TOTAL ({filteredRows.length})</td>
                <td className="px-4 py-3.5 text-[13px] text-blue-800">
                  {filterKind === 'all' ? 'All Accounts' : filterKind === 'banda' ? 'Individuals Only' : 'Parties Only'}
                </td>
                <td className="px-4 py-3.5"></td>
                <td className="px-4 py-3.5 text-right font-mono tabular-nums text-red-700 whitespace-nowrap">
                  {currency} {Math.round(totals.totalGive).toLocaleString('en-US')}
                </td>
                <td className="px-4 py-3.5 text-right font-mono tabular-nums text-green-700 whitespace-nowrap">
                  {currency} {Math.round(totals.totalGet).toLocaleString('en-US')}
                </td>
                <td
                  className={`px-4 sm:px-6 py-3.5 text-right font-mono tabular-nums whitespace-nowrap ${
                    Math.abs(totals.netBalance) < 0.005
                      ? 'text-slate-600'
                      : totals.netBalance > 0
                        ? 'text-green-700'
                        : 'text-red-700'
                  }`}
                >
                  {fmtAmt(totals.netBalance, currency)} ({Math.abs(totals.netBalance) < 0.005 ? 'Settled' : totals.netBalance > 0 ? 'You Will Get' : 'You Will Give'})
                </td>
                <td className="px-3 py-3.5"></td>
              </tr>
            </tfoot>
          </table>
        </DragScrollDiv>
      </div>
    </div>
  );
};
