import React, { useEffect, useMemo } from 'react';
import { ArrowLeft, Download, Printer } from 'lucide-react';
import { AdvanceParty } from '../../types/factory';
import { FactorySettings } from '../../data/initialFactoryData';
import { downloadAdvancePartyListPdf, formatJobHolderDateNoTime, resolveJobHolderAdvanceAmounts } from '../../utils/advanceLedger';
import { getExportSellerName } from '../../utils/exportLedgerPdf';

export interface JobHolderReportRowInput {
  party: AdvanceParty;
  categoryLabel: string;
  totalGiven: number;
  totalRecovered: number;
  balance: number;
  lastActivityDate: string;
  lastActivityTs: string;
}

interface JobHolderReportModalProps {
  isOpen: boolean;
  tabLabel: string;
  rows: JobHolderReportRowInput[];
  settings: FactorySettings;
  onClose: () => void;
}

const fmtAmt = (val: number, currency = 'Rs.') =>
  `${currency} ${Math.round(Math.max(0, val)).toLocaleString('en-US')}`;

export const JobHolderReportModal: React.FC<JobHolderReportModalProps> = ({
  isOpen,
  tabLabel,
  rows,
  settings,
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

  const currency = settings.currency || 'Rs.';
  const sellerName = getExportSellerName(settings.factoryName || 'HIGH AIMS ENTERPRISES');

  const computedRows = useMemo(() => {
    return rows.map((r, idx) => {
      const { advanceDiya, balance } = resolveJobHolderAdvanceAmounts(r);
      return {
        index: idx + 1,
        id: r.party.id,
        partyName: r.party.name || '-',
        category: 'JOB HOLDER ADV',
        dateText: formatJobHolderDateNoTime(r.lastActivityDate, r.lastActivityTs),
        advanceDiya,
        balance
      };
    });
  }, [rows]);

  const totalAdvanceDiya = useMemo(
    () => computedRows.reduce((s, r) => s + r.advanceDiya, 0),
    [computedRows]
  );
  const totalBalance = totalAdvanceDiya;

  if (!isOpen) return null;

  return (
    <div
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[95] bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto"
    >
      <div
        onClick={e => e.stopPropagation()}
        className="bg-white w-full max-w-5xl rounded-2xl shadow-2xl border-2 border-teal-600 overflow-hidden my-auto flex flex-col max-h-[94vh]"
      >
        <div className="bg-teal-700 text-white px-5 py-4 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div>
            <p className="text-[11px] font-black uppercase tracking-widest text-teal-100">
              {sellerName}
            </p>
            <h2 className="text-lg sm:text-2xl font-black tracking-tight">
              JOB HOLDER ADV — Advance Report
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
              onClick={() =>
                downloadAdvancePartyListPdf({
                  tabLabel: tabLabel || 'JOB HOLDER ADV',
                  categoryKey: 'job_holder',
                  rows,
                  totalBalance,
                  settings
                })
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white text-teal-800 hover:bg-teal-50 text-xs font-black shadow-xs cursor-pointer"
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

        <div className="p-4 sm:p-6 overflow-y-auto space-y-5 flex-1 bg-slate-50">
          {/* Top Summary: ONLY Total Parties | Total Advance Diya | Total Balance */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-2xl bg-white border border-slate-200 p-4 shadow-2xs">
              <div className="text-xs font-black uppercase tracking-wide text-slate-500">
                Total Parties
              </div>
              <div className="text-2xl font-black font-mono tabular-nums text-slate-900 mt-1">
                {computedRows.length}
              </div>
            </div>

            <div className="rounded-2xl bg-white border border-teal-200 p-4 shadow-2xs">
              <div className="text-xs font-black uppercase tracking-wide text-teal-700">
                Total Advance Diya
              </div>
              <div className="text-2xl font-black font-mono tabular-nums text-teal-700 mt-1">
                {fmtAmt(totalAdvanceDiya, currency)}
              </div>
            </div>

            <div className="rounded-2xl bg-white border border-slate-300 p-4 shadow-2xs">
              <div className="text-xs font-black uppercase tracking-wide text-slate-600">
                Total Balance
              </div>
              <div className="text-2xl font-black font-mono tabular-nums text-slate-900 mt-1">
                {fmtAmt(totalBalance, currency)}
              </div>
            </div>
          </div>

          {/* 6-Column Clean Table */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-900 text-white text-xs font-black uppercase">
                    <th className="px-4 py-3 text-center w-12">#</th>
                    <th className="px-4 py-3">Party Name</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3 text-right">Advance Diya</th>
                    <th className="px-4 py-3 text-right">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {computedRows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-6 py-8 text-center text-slate-400 font-semibold">
                        No Job Holder Advance parties found.
                      </td>
                    </tr>
                  ) : (
                    computedRows.map(row => (
                      <tr key={row.id} className="hover:bg-teal-50/40">
                        <td className="px-4 py-3 text-center font-mono font-bold text-slate-500">
                          {row.index}
                        </td>
                        <td className="px-4 py-3 font-extrabold text-slate-900">{row.partyName}</td>
                        <td className="px-4 py-3 font-bold text-teal-700 text-xs">{row.category}</td>
                        <td className="px-4 py-3 font-mono text-xs sm:text-sm font-semibold text-slate-700 whitespace-nowrap">
                          {row.dateText}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums font-black text-slate-900">
                          {fmtAmt(row.advanceDiya, currency)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums font-black text-teal-700">
                          {fmtAmt(row.balance, currency)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-100 border-t-2 border-slate-300 font-black text-sm text-slate-900">
                    <td className="px-4 py-3"></td>
                    <td className="px-4 py-3">GRAND TOTAL</td>
                    <td className="px-4 py-3 text-xs text-slate-600">{computedRows.length} Parties</td>
                    <td className="px-4 py-3"></td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">
                      {fmtAmt(totalAdvanceDiya, currency)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-teal-700">
                      {fmtAmt(totalBalance, currency)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
