import React, { useMemo, useState } from 'react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { ArrowLeft, Download, Printer, Search, Users } from 'lucide-react';
import { openPdfInViewer } from '../../utils/pdfViewerBus';
import { getExportSellerName } from '../../utils/exportLedgerPdf';

export interface DigiKhataPartyRow {
  id: string;
  scope: 'local' | 'export' | 'advance';
  name: string;
  phone?: string;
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

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rows
      .filter(r => {
        if (filterKind !== 'all' && r.entityKind !== filterKind) return false;
        if (!q) return true;
        return (
          r.name.toLowerCase().includes(q) ||
          (r.phone || '').toLowerCase().includes(q) ||
          (r.entityKind === 'banda' ? 'banda' : 'party').includes(q)
        );
      })
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  }, [rows, filterKind, searchQuery]);

  const totals = useMemo(() => {
    let totalGive = 0;
    let totalGet = 0;
    filteredRows.forEach(r => {
      const bal = Math.abs(r.balance) < 0.005 ? 0 : r.balance;
      if (bal < 0) totalGive += Math.abs(bal);
      else if (bal > 0) totalGet += bal;
    });
    return { totalGive, totalGet };
  }, [filteredRows]);

  const sellerName = getExportSellerName(companyName || 'HIGH AIMS ENTERPRISES');

  const handleDownloadPdf = () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pageWidth = doc.internal.pageSize.getWidth();

    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(15, 23, 42);
    doc.rect(14, 12, pageWidth - 28, 22, 'S');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(15, 23, 42);
    doc.text(`${sellerName} - All Parties List`, 18, 20);
    doc.setFontSize(9.5);
    doc.setTextColor(51, 65, 85);
    doc.text(
      `No. of Parties: ${filteredRows.length}   |   You Will Give: ${currency} ${Math.round(totals.totalGive).toLocaleString('en-US')}   |   You Will Get: ${currency} ${Math.round(totals.totalGet).toLocaleString('en-US')}`,
      18,
      29
    );

    autoTable(doc, {
      startY: 38,
      margin: { left: 14, right: 14, bottom: 16 },
      theme: 'grid',
      head: [['Party / Banda Name', 'Type', 'You Will Give', 'You Will Get']],
      body:
        filteredRows.length > 0
          ? filteredRows.map(r => {
              const bal = Math.abs(r.balance) < 0.005 ? 0 : r.balance;
              const give = bal < 0 ? Math.abs(bal) : 0;
              const get = bal > 0 ? bal : 0;
              return [
                r.name,
                r.entityKind === 'banda' ? 'Banda' : 'Party',
                give > 0 ? `${currency} ${Math.round(give).toLocaleString('en-US')}` : '0',
                get > 0 ? `${currency} ${Math.round(get).toLocaleString('en-US')}` : '0'
              ];
            })
          : [['No parties found', '-', '0', '0']],
      foot: [
        [
          `TOTAL (${filteredRows.length})`,
          filterKind === 'all' ? 'All' : filterKind === 'banda' ? 'Sirf Bande' : 'Sirf Parties',
          `${currency} ${Math.round(totals.totalGive).toLocaleString('en-US')}`,
          `${currency} ${Math.round(totals.totalGet).toLocaleString('en-US')}`
        ]
      ],
      styles: { fontSize: 8.5, cellPadding: 2.5, textColor: [15, 23, 42] },
      headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontStyle: 'bold' },
      footStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
      columnStyles: {
        1: { halign: 'center', cellWidth: 26 },
        2: { halign: 'right', cellWidth: 40, fontStyle: 'bold', textColor: [220, 38, 38] },
        3: { halign: 'right', cellWidth: 40, fontStyle: 'bold', textColor: [22, 163, 74] }
      }
    });

    openPdfInViewer(doc, 'all-parties-list.pdf', {
      title: `${sellerName} - All Parties List`
    });
  };

  return (
    <div className="space-y-4 w-full min-w-0">
      {/* Top DigiKhata-style Header Card */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="bg-slate-900 text-white px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-xs font-black text-white cursor-pointer shrink-0 print:hidden"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back</span>
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-emerald-400 shrink-0" />
                <h1 className="text-base sm:text-xl font-black tracking-tight truncate">
                  {sellerName} - All Parties List
                </h1>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1 text-xs sm:text-sm font-bold">
                <span className="text-slate-300">
                  No. of Parties: <strong className="text-white font-mono">{filteredRows.length}</strong>
                </span>
                <span className="text-red-400">
                  You Will Give:{' '}
                  <strong className="font-mono">
                    {currency} {Math.round(totals.totalGive).toLocaleString('en-US')}
                  </strong>
                </span>
                <span className="text-emerald-400">
                  You Will Get:{' '}
                  <strong className="font-mono">
                    {currency} {Math.round(totals.totalGet).toLocaleString('en-US')}
                  </strong>
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 print:hidden">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-xs font-bold text-white cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadPdf}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-xs font-black text-white shadow-xs cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download PDF</span>
            </button>
          </div>
        </div>

        {/* Filter Chips & Search */}
        <div className="px-4 sm:px-6 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 print:hidden">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { key: 'all', label: 'Sab' },
                { key: 'party', label: 'Sirf Parties' },
                { key: 'banda', label: 'Sirf Bande' }
              ] as const
            ).map(chip => (
              <button
                key={chip.key}
                type="button"
                onClick={() => setFilterKind(chip.key)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-black transition cursor-pointer border ${
                  filterKind === chip.key
                    ? 'bg-slate-900 text-white border-slate-900 shadow-2xs'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search Party or Banda..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-slate-900"
            />
          </div>
        </div>

        {/* Clean 4-Column DigiKhata Table ONLY */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-100 border-b border-slate-200 text-xs font-black uppercase tracking-wider text-slate-600">
                <th className="px-4 sm:px-6 py-3">Party / Banda Name</th>
                <th className="px-4 py-3 text-center">Type [ Party / Banda ]</th>
                <th className="px-4 py-3 text-right text-red-700">You Will Give</th>
                <th className="px-4 sm:px-6 py-3 text-right text-green-700">You Will Get</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-6 py-10 text-center text-slate-400 font-semibold">
                    No parties matched your filter.
                  </td>
                </tr>
              ) : (
                filteredRows.map(row => {
                  const cleanBal = Math.abs(row.balance) < 0.005 ? 0 : row.balance;
                  const giveAmt = cleanBal < 0 ? Math.abs(cleanBal) : 0;
                  const getAmt = cleanBal > 0 ? cleanBal : 0;
                  return (
                    <tr
                      key={`${row.scope}-${row.id}`}
                      onClick={() => onOpenParty(row)}
                      className="hover:bg-blue-50/60 cursor-pointer transition-colors"
                    >
                      <td className="px-4 sm:px-6 py-3.5 font-extrabold text-slate-900 text-sm sm:text-base">
                        {row.name}
                      </td>
                      <td className="px-4 py-3.5 text-center">
                        <span
                          className={`inline-block px-2.5 py-0.5 rounded-md text-xs font-black ${
                            row.entityKind === 'banda'
                              ? 'bg-purple-100 text-purple-800 border border-purple-200'
                              : 'bg-blue-100 text-blue-800 border border-blue-200'
                          }`}
                        >
                          {row.entityKind === 'banda' ? 'Banda' : 'Party'}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono tabular-nums font-black text-sm sm:text-base text-red-600">
                        {giveAmt > 0 ? fmtAmt(giveAmt, currency) : <span className="text-slate-300">0</span>}
                      </td>
                      <td className="px-4 sm:px-6 py-3.5 text-right font-mono tabular-nums font-black text-sm sm:text-base text-green-600">
                        {getAmt > 0 ? fmtAmt(getAmt, currency) : <span className="text-slate-300">0</span>}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
