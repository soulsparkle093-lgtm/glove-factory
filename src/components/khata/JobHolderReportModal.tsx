import React, { useEffect, useMemo } from 'react';
import { Download, Printer, Share2, X } from 'lucide-react';
import { AdvanceParty } from '../../types/factory';
import { FactorySettings } from '../../data/initialFactoryData';
import {
  downloadAdvancePartyListPdf,
  formatJobHolderDateNoTime,
  resolveJobHolderAdvanceAmounts,
  shareAdvancePartyListPdf
} from '../../utils/advanceLedger';
import { getExportSellerName } from '../../utils/exportLedgerPdf';
import { DragScrollDiv } from '../../hooks/useDragToScroll';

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
  `${currency} ${Math.round(Math.abs(val)).toLocaleString('en-IN')}`;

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
      const { advanceGiven, advanceReceived, balance } = resolveJobHolderAdvanceAmounts(r);
      return {
        index: idx + 1,
        id: r.party.id,
        partyName: r.party.name || '-',
        category: r.categoryLabel || 'JOB HOLDER ADV',
        dateText: formatJobHolderDateNoTime(r.lastActivityDate, r.lastActivityTs),
        advanceGiven,
        advanceReceived,
        balance
      };
    });
  }, [rows]);

  const totalAdvanceGiven = useMemo(
    () => computedRows.reduce((s, r) => s + r.advanceGiven, 0),
    [computedRows]
  );
  const totalAdvanceReceived = useMemo(
    () => computedRows.reduce((s, r) => s + r.advanceReceived, 0),
    [computedRows]
  );
  const totalBalance = useMemo(
    () => computedRows.reduce((s, r) => s + r.balance, 0),
    [computedRows]
  );

  if (!isOpen) return null;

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
        <div className="bg-blue-700 text-white px-5 py-4 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div>
            <p className="text-xs font-black uppercase tracking-widest text-blue-100">
              {sellerName}
            </p>
            <h2 className="text-xl sm:text-2xl font-black tracking-tight mt-0.5">
              {sellerName} - {tabLabel || 'JOB HOLDER ADV'} - Advance Report
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2 print:hidden">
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
              onClick={() =>
                downloadAdvancePartyListPdf({
                  tabLabel: tabLabel || 'JOB HOLDER ADV',
                  categoryKey: 'job_holder',
                  rows,
                  totalBalance,
                  settings
                })
              }
              title="Download PDF"
              aria-label="Download PDF"
              className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-white text-blue-800 hover:bg-blue-50 shadow-xs cursor-pointer transition"
            >
              <Download className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() =>
                void shareAdvancePartyListPdf({
                  tabLabel: tabLabel || 'JOB HOLDER ADV',
                  categoryKey: 'job_holder',
                  rows,
                  totalBalance,
                  settings
                })
              }
              title="Share PDF"
              aria-label="Share PDF"
              className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white shadow-xs cursor-pointer transition"
            >
              <Share2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              title="Close"
              aria-label="Close"
              className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-white/15 hover:bg-white/25 border border-white/30 text-white cursor-pointer transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto space-y-4 flex-1 bg-slate-50">
          {/* 4 Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-2xl bg-white border border-slate-200 p-4 shadow-2xs">
              <div className="text-xs font-black uppercase tracking-wide text-slate-500">
                Total Parties
              </div>
              <div className="text-2xl font-black font-mono tabular-nums text-slate-900 mt-1">
                {computedRows.length}
              </div>
            </div>

            <div className="rounded-2xl bg-white border border-red-200 p-4 shadow-2xs">
              <div className="text-xs font-black uppercase tracking-wide text-red-700">
                Total Advance Given
              </div>
              <div className="text-2xl font-black font-mono tabular-nums text-red-600 mt-1">
                {fmtAmt(totalAdvanceGiven, currency)}
              </div>
            </div>

            <div className="rounded-2xl bg-white border border-green-200 p-4 shadow-2xs">
              <div className="text-xs font-black uppercase tracking-wide text-green-700">
                Total Advance Received
              </div>
              <div className="text-2xl font-black font-mono tabular-nums text-green-600 mt-1">
                {fmtAmt(totalAdvanceReceived, currency)}
              </div>
            </div>

            <div className="rounded-2xl bg-white border border-blue-200 p-4 shadow-2xs">
              <div className="text-xs font-black uppercase tracking-wide text-blue-700">
                Total Balance
              </div>
              <div
                className={`text-2xl font-black font-mono tabular-nums mt-1 ${
                  totalBalance === 0
                    ? 'text-slate-600'
                    : totalBalance > 0
                      ? 'text-green-600'
                      : 'text-red-600'
                }`}
              >
                {fmtAmt(totalBalance, currency)}
              </div>
            </div>
          </div>

          {/* 7-Column Clean Table */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
            <DragScrollDiv className="overflow-x-auto">
              <table className="w-full min-w-[860px] text-left border-collapse">
                <thead>
                  <tr className="bg-blue-700 text-white text-xs sm:text-sm font-black uppercase tracking-wide">
                    <th className="px-4 py-3.5 text-center w-12">#</th>
                    <th className="px-4 py-3.5">Party Name</th>
                    <th className="px-4 py-3.5">Category</th>
                    <th className="px-4 py-3.5">Date</th>
                    <th className="px-4 py-3.5 text-right">Advance Given</th>
                    <th className="px-4 py-3.5 text-right">Advance Received</th>
                    <th className="px-4 py-3.5 text-right">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm sm:text-[15px]">
                  {computedRows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-6 py-10 text-center text-slate-400 font-semibold">
                        No Advance parties found in this category.
                      </td>
                    </tr>
                  ) : (
                    computedRows.map(row => {
                      const isZero = Math.abs(row.balance) < 0.005;
                      const isGet = row.balance > 0;
                      return (
                        <tr key={row.id} className="hover:bg-blue-50/40 transition-colors">
                          <td className="px-4 py-3 text-center font-mono font-bold text-slate-500">
                            {row.index}
                          </td>
                          <td className="px-4 py-3 font-extrabold text-slate-900">{row.partyName}</td>
                          <td className="px-4 py-3 font-bold text-blue-700 text-xs sm:text-sm">{row.category}</td>
                          <td className="px-4 py-3 font-mono text-xs sm:text-sm font-semibold text-slate-600 whitespace-nowrap">
                            {row.dateText}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                            <div className="inline-flex flex-col items-end">
                              <span className="font-black text-red-600">{fmtAmt(row.advanceGiven, currency)}</span>
                              <span className="text-[11px] font-bold text-red-500 uppercase">[ Debit ]</span>
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                            <div className="inline-flex flex-col items-end">
                              <span className="font-black text-green-600">{fmtAmt(row.advanceReceived, currency)}</span>
                              <span className="text-[11px] font-bold text-green-600 uppercase">[ Credit ]</span>
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                            {isZero ? (
                              <span className="font-bold text-slate-500">{currency} 0 (Settled)</span>
                            ) : (
                              <div className="inline-flex flex-col items-end">
                                <span className={`font-black ${isGet ? 'text-[#DC2626]' : 'text-[#16A34A]'}`}>
                                  {fmtAmt(row.balance, currency)}
                                </span>
                                <span className={`text-[11px] font-bold ${isGet ? 'text-[#DC2626]' : 'text-[#16A34A]'}`}>
                                  {isGet ? 'You Will Get' : 'You Will Give'}
                                </span>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
                <tfoot>
                  <tr className="bg-blue-50 border-t-2 border-blue-300 font-black text-sm sm:text-base text-slate-900">
                    <td className="px-4 py-3.5"></td>
                    <td className="px-4 py-3.5">GRAND TOTAL</td>
                    <td className="px-4 py-3.5 text-xs sm:text-sm text-blue-800">{computedRows.length} Parties</td>
                    <td className="px-4 py-3.5"></td>
                    <td className="px-4 py-3.5 text-right font-mono tabular-nums text-red-700">
                      {fmtAmt(totalAdvanceGiven, currency)}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono tabular-nums text-green-700">
                      {fmtAmt(totalAdvanceReceived, currency)}
                    </td>
                    <td
                      className={`px-4 py-3.5 text-right font-mono tabular-nums whitespace-nowrap ${
                        Math.abs(totalBalance) < 0.005
                          ? 'text-slate-600'
                          : totalBalance > 0
                            ? 'text-[#DC2626]'
                            : 'text-[#16A34A]'
                      }`}
                    >
                      {fmtAmt(totalBalance, currency)}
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
