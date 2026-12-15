import React, { useMemo } from 'react';
import { Download, X } from 'lucide-react';
import { CustomerOrder, DeliveryHistoryEntry, OrderDispatchHistory } from '../../types/factory';
import { formatDate, getTodayKarachiDate } from '../../utils/factoryFormatters';
import {
  buildCompanyActiveOrdersPreviewRows,
  generateCompanyActiveOrdersPdf
} from '../../utils/orderPdfExport';
import { DragScrollDiv } from '../../hooks/useDragToScroll';

interface CompanyActiveOrdersPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  companyName: string;
  factoryName?: string;
  orders: CustomerOrder[];
  deliveryHistory: DeliveryHistoryEntry[];
  orderDispatchHistory?: OrderDispatchHistory[];
  deletedDeliveryIds?: Set<string> | string[];
  onDownloaded?: () => void;
}

const fmtNum = (val: number): string =>
  (Number(val) || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });

export const CompanyActiveOrdersPreviewModal: React.FC<CompanyActiveOrdersPreviewModalProps> = ({
  isOpen,
  onClose,
  companyName,
  factoryName,
  orders,
  deliveryHistory,
  orderDispatchHistory = [],
  deletedDeliveryIds,
  onDownloaded
}) => {
  const previewRows = useMemo(
    () =>
      buildCompanyActiveOrdersPreviewRows({
        orders,
        deliveryHistory,
        orderDispatchHistory,
        deletedDeliveryIds
      }),
    [orders, deliveryHistory, orderDispatchHistory, deletedDeliveryIds]
  );

  const totals = useMemo(() => {
    return previewRows.reduce(
      (acc, r) => ({
        orderQty: acc.orderQty + r.totalOrdered,
        orderAmount: acc.orderAmount + r.orderAmount,
        recQty: acc.recQty + r.delivered,
        recAmount: acc.recAmount + r.recAmount,
        balanceQty: acc.balanceQty + r.balance,
        balanceAmount: acc.balanceAmount + r.balanceAmount
      }),
      {
        orderQty: 0,
        orderAmount: 0,
        recQty: 0,
        recAmount: 0,
        balanceQty: 0,
        balanceAmount: 0
      }
    );
  }, [previewRows]);

  if (!isOpen) return null;

  const todayStr = formatDate(getTodayKarachiDate()) || getTodayKarachiDate();

  const handleDownloadPdf = () => {
    const result = generateCompanyActiveOrdersPdf({
      companyName,
      factoryName,
      rows: previewRows
    });
    result.doc.save(result.fileName);
    window.setTimeout(() => {
      try {
        URL.revokeObjectURL(result.blobUrl);
      } catch {
        // ignore cleanup errors
      }
    }, 5000);
    onDownloaded?.();
  };

  return (
    <div
      className="fixed inset-0 z-[110] bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-2 sm:p-5 overflow-y-auto"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white rounded-2xl w-full max-w-[96vw] border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Top Action Bar */}
        <div className="px-4 sm:px-5 py-3 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="text-xs sm:text-sm font-black tracking-tight">
            {companyName.toUpperCase()} &bull; PURCHASE ORDER STATUS PREVIEW
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={previewRows.length === 0}
              title="Download PDF"
              aria-label="Download PDF"
              className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white shadow-xs transition cursor-pointer"
            >
              <Download className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition cursor-pointer"
              aria-label="Close Preview"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Report Header (Matches PDF Header Exactly) */}
        <div className="px-4 sm:px-6 pt-4 pb-3 border-b border-slate-200 bg-white shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base sm:text-xl font-black text-slate-900 uppercase tracking-tight">
                {companyName}
              </h3>
              {factoryName &&
                factoryName.trim() &&
                factoryName.trim().toLowerCase() !== 'glove factory erp' && (
                  <p className="text-xs text-slate-500 font-semibold">{factoryName}</p>
                )}
            </div>
            <div className="border-2 border-slate-900 bg-slate-50 px-4 py-1.5 font-black text-xs sm:text-sm tracking-wider text-slate-900 uppercase">
              PURCHASE ORDER STATUS
            </div>
          </div>
          <div className="mt-2 pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between text-xs font-bold text-slate-800">
            <span>Date: {todayStr}</span>
            <span className="text-slate-500 font-semibold">
              Active Lines (Balance &gt; 0): {previewRows.length}
            </span>
          </div>
        </div>

        {/* 12-Column Table (Same Columns & Totals as PDF) */}
        <div className="flex-1 overflow-auto p-4 sm:p-5">
          {previewRows.length === 0 ? (
            <div className="py-16 text-center text-slate-500 text-sm">
              No active orders with pending balance (&gt; 0) for {companyName}.
            </div>
          ) : (
            <DragScrollDiv className="border border-slate-300 rounded-xl overflow-x-auto">
              <table className="w-full min-w-[1140px] border-collapse text-left text-xs">
                <thead className="bg-slate-100 text-slate-900 uppercase tracking-wider text-[11px] border-b border-slate-400">
                  <tr>
                    <th className="px-2.5 py-2.5 font-black border-r border-slate-300">PO #</th>
                    <th className="px-2.5 py-2.5 font-black border-r border-slate-300">PO Date</th>
                    <th className="px-2.5 py-2.5 font-black border-r border-slate-300">Delivery Date</th>
                    <th className="px-2.5 py-2.5 font-black border-r border-slate-300">Article</th>
                    <th className="px-2.5 py-2.5 font-black border-r border-slate-300">Article Name</th>
                    <th className="px-2.5 py-2.5 font-black text-right border-r border-slate-300">Order Qty</th>
                    <th className="px-2.5 py-2.5 font-black text-right border-r border-slate-300">Rate</th>
                    <th className="px-2.5 py-2.5 font-black text-right border-r border-slate-300">Order Amount</th>
                    <th className="px-2.5 py-2.5 font-black text-right border-r border-slate-300">Rec. Qty</th>
                    <th className="px-2.5 py-2.5 font-black text-right border-r border-slate-300">Amount</th>
                    <th className="px-2.5 py-2.5 font-black text-right border-r border-slate-300">Balance Qty</th>
                    <th className="px-2.5 py-2.5 font-black text-right">Balance Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 bg-white">
                  {previewRows.map(row => (
                    <tr key={row.key} className="hover:bg-blue-50/40">
                      <td className="px-2.5 py-2 font-mono font-black text-slate-900 whitespace-nowrap border-r border-slate-200">
                        {row.orderNo}
                      </td>
                      <td className="px-2.5 py-2 font-mono text-slate-700 whitespace-nowrap border-r border-slate-200">
                        {formatDate(row.orderDate) || '-'}
                      </td>
                      <td className="px-2.5 py-2 font-mono text-slate-700 whitespace-nowrap border-r border-slate-200">
                        {formatDate(row.deliveryDate) || '-'}
                      </td>
                      <td className="px-2.5 py-2 font-bold text-slate-900 border-r border-slate-200">
                        {row.article}
                      </td>
                      <td className="px-2.5 py-2 text-slate-800 border-r border-slate-200">
                        {row.articleName || row.article}
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono font-bold text-slate-900 border-r border-slate-200">
                        {fmtNum(row.totalOrdered)}
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono text-slate-800 border-r border-slate-200">
                        {fmtNum(row.rate)}
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono text-slate-900 border-r border-slate-200">
                        {fmtNum(row.orderAmount)}
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono text-emerald-700 font-semibold border-r border-slate-200">
                        {fmtNum(row.delivered)}
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono text-emerald-800 border-r border-slate-200">
                        {fmtNum(row.recAmount)}
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono font-black text-red-700 border-r border-slate-200">
                        {fmtNum(row.balance)}
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono font-bold text-slate-900">
                        {fmtNum(row.balanceAmount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="border-t-2 border-slate-400">
                  <tr className="bg-slate-50 font-black text-slate-900 border-b border-slate-300">
                    <td className="px-2.5 py-2.5 border-r border-slate-300" colSpan={5}>
                      Vendor Total
                    </td>
                    <td className="px-2.5 py-2.5 text-right font-mono border-r border-slate-300">
                      {fmtNum(totals.orderQty)}
                    </td>
                    <td className="px-2.5 py-2.5 border-r border-slate-300" />
                    <td className="px-2.5 py-2.5 text-right font-mono border-r border-slate-300">
                      {fmtNum(totals.orderAmount)}
                    </td>
                    <td className="px-2.5 py-2.5 text-right font-mono border-r border-slate-300">
                      {fmtNum(totals.recQty)}
                    </td>
                    <td className="px-2.5 py-2.5 text-right font-mono border-r border-slate-300">
                      {fmtNum(totals.recAmount)}
                    </td>
                    <td className="px-2.5 py-2.5 text-right font-mono text-red-700 border-r border-slate-300">
                      {fmtNum(totals.balanceQty)}
                    </td>
                    <td className="px-2.5 py-2.5 text-right font-mono">
                      {fmtNum(totals.balanceAmount)}
                    </td>
                  </tr>
                  <tr className="bg-slate-200 font-black text-slate-900">
                    <td className="px-2.5 py-2.5 border-r border-slate-300" colSpan={5}>
                      Grand Total
                    </td>
                    <td className="px-2.5 py-2.5 text-right font-mono border-r border-slate-300">
                      {fmtNum(totals.orderQty)}
                    </td>
                    <td className="px-2.5 py-2.5 border-r border-slate-300" />
                    <td className="px-2.5 py-2.5 text-right font-mono border-r border-slate-300">
                      {fmtNum(totals.orderAmount)}
                    </td>
                    <td className="px-2.5 py-2.5 text-right font-mono border-r border-slate-300">
                      {fmtNum(totals.recQty)}
                    </td>
                    <td className="px-2.5 py-2.5 text-right font-mono border-r border-slate-300">
                      {fmtNum(totals.recAmount)}
                    </td>
                    <td className="px-2.5 py-2.5 text-right font-mono text-red-700 border-r border-slate-300">
                      {fmtNum(totals.balanceQty)}
                    </td>
                    <td className="px-2.5 py-2.5 text-right font-mono">
                      {fmtNum(totals.balanceAmount)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </DragScrollDiv>
          )}
        </div>
      </div>
    </div>
  );
};
