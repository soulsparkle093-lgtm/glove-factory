import React, { useMemo, useRef, useState } from 'react';
import {
  CloudUpload,
  Download,
  MoreHorizontal,
  Pencil,
  Printer,
  Share2,
  X,
  ZoomIn
} from 'lucide-react';
import { CustomerOrder, DeliveryHistoryEntry, OrderDispatchHistory } from '../../types/factory';
import { formatDate, getTodayKarachiDate } from '../../utils/factoryFormatters';
import {
  buildCompanyActiveOrdersPreviewRows,
  generateCompanyActiveOrdersPdf
} from '../../utils/orderPdfExport';
import { DragScrollDiv } from '../../hooks/useDragToScroll';
import { openPdfInViewer } from '../../utils/pdfViewerBus';
import { db, doc, serverTimestamp, setDoc } from '../../firebase';

interface CompanyActiveOrdersPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  companyName: string;
  companyAddress?: string;
  factoryName?: string;
  orders: CustomerOrder[];
  deliveryHistory: DeliveryHistoryEntry[];
  orderDispatchHistory?: OrderDispatchHistory[];
  deletedDeliveryIds?: Set<string> | string[];
  onEditOrder?: (order: CustomerOrder) => void;
  onShowToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
  onDownloaded?: () => void;
}

const fmtNum = (val: number): string =>
  (Number(val) || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });

export const CompanyActiveOrdersPreviewModal: React.FC<CompanyActiveOrdersPreviewModalProps> = ({
  isOpen,
  onClose,
  companyName,
  companyAddress,
  factoryName,
  orders,
  deliveryHistory,
  orderDispatchHistory = [],
  deletedDeliveryIds,
  onEditOrder,
  onShowToast,
  onDownloaded
}) => {
  const [reportMode, setReportMode] = useState<'active' | 'pending'>('active');
  const [isUploadingCloud, setIsUploadingCloud] = useState(false);
  const [isMoreOpen, setIsMoreOpen] = useState(false);
  const [isEditPickerOpen, setIsEditPickerOpen] = useState(false);
  const printFrameRef = useRef<HTMLIFrameElement | null>(null);

  const activeRows = useMemo(
    () =>
      buildCompanyActiveOrdersPreviewRows({
        orders,
        deliveryHistory,
        orderDispatchHistory,
        deletedDeliveryIds,
        mode: 'active'
      }),
    [orders, deliveryHistory, orderDispatchHistory, deletedDeliveryIds]
  );

  const pendingRows = useMemo(
    () =>
      buildCompanyActiveOrdersPreviewRows({
        orders,
        deliveryHistory,
        orderDispatchHistory,
        deletedDeliveryIds,
        mode: 'pending'
      }),
    [orders, deliveryHistory, orderDispatchHistory, deletedDeliveryIds]
  );

  const activeOrderCount = useMemo(() => new Set(activeRows.map(r => r.orderId)).size, [activeRows]);
  const pendingOrderCount = useMemo(() => new Set(pendingRows.map(r => r.orderId)).size, [pendingRows]);

  const previewRows = reportMode === 'pending' ? pendingRows : activeRows;

  const ordersInReport = useMemo(() => {
    const orderIds = new Set(previewRows.map(r => r.orderId));
    return (orders || []).filter(o => orderIds.has(o.id));
  }, [orders, previewRows]);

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

  const buildPdfResult = () =>
    generateCompanyActiveOrdersPdf({
      companyName,
      companyAddress,
      factoryName,
      reportMode,
      rows: previewRows
    });

  const handleDownloadPdf = () => {
    if (previewRows.length === 0) return;
    const result = buildPdfResult();
    result.doc.save(result.fileName);
    window.setTimeout(() => {
      try {
        URL.revokeObjectURL(result.blobUrl);
      } catch {
        // ignore cleanup errors
      }
    }, 5000);
    setIsMoreOpen(false);
    onDownloaded?.();
  };

  const handleOpenZoomViewer = () => {
    if (previewRows.length === 0) return;
    const result = buildPdfResult();
    try {
      URL.revokeObjectURL(result.blobUrl);
    } catch {
      // ignore
    }
    setIsMoreOpen(false);
    openPdfInViewer(result.doc, result.fileName, {
      title: `${companyName.toUpperCase()} — PURCHASE ORDER STATUS`,
      subtitle: `${reportMode === 'pending' ? 'Pending Orders' : 'Active Orders'} • Date: ${todayStr}`
    });
  };

  const handlePrintPdf = () => {
    if (previewRows.length === 0) return;
    const result = buildPdfResult();
    const frame = printFrameRef.current;
    if (frame) {
      frame.src = result.blobUrl;
      frame.onload = () => {
        try {
          frame.contentWindow?.focus();
          frame.contentWindow?.print();
        } catch {
          handleOpenZoomViewer();
        }
        window.setTimeout(() => {
          try {
            URL.revokeObjectURL(result.blobUrl);
          } catch {
            // ignore
          }
        }, 15000);
      };
    } else {
      handleOpenZoomViewer();
    }
  };

  const handleUploadToCloud = async () => {
    if (previewRows.length === 0 || isUploadingCloud) return;
    setIsUploadingCloud(true);
    try {
      const safeKey = companyName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_');
      const reportId = `po_status_${safeKey}_${reportMode}_${getTodayKarachiDate()}`;
      await setDoc(
        doc(db, 'purchase_order_reports', reportId),
        {
          id: reportId,
          companyName,
          companyAddress: companyAddress || '',
          reportMode,
          reportDate: getTodayKarachiDate(),
          rowCount: previewRows.length,
          totals,
          rows: previewRows,
          updatedAt: serverTimestamp()
        },
        { merge: true }
      );
      onShowToast?.('Purchase Order Status Report uploaded to Cloud!', 'success');
    } catch (err) {
      console.error('Upload to Cloud failed:', err);
      onShowToast?.('Could not upload report to Cloud. Please try again.', 'error');
    } finally {
      setIsUploadingCloud(false);
    }
  };

  const handleShare = async () => {
    if (previewRows.length === 0) return;
    const result = buildPdfResult();
    const summaryText = [
      `${companyName.toUpperCase()} - PURCHASE ORDER STATUS (${reportMode.toUpperCase()})`,
      `Date: ${todayStr}`,
      `Order Qty: ${fmtNum(totals.orderQty)} | Rcv Qty: ${fmtNum(totals.recQty)} | Balance Qty: ${fmtNum(totals.balanceQty)}`,
      `Order Amount: ${fmtNum(totals.orderAmount)} | Balance Amount: ${fmtNum(totals.balanceAmount)}`
    ].join('\n');

    try {
      const pdfFile = new File([result.blob], result.fileName, { type: 'application/pdf' });
      const nav = navigator as Navigator & {
        canShare?: (data: ShareData) => boolean;
      };
      if (typeof nav.share === 'function' && nav.canShare?.({ files: [pdfFile] })) {
        await nav.share({
          title: `${companyName} - Purchase Order Status`,
          text: summaryText,
          files: [pdfFile]
        });
        URL.revokeObjectURL(result.blobUrl);
        return;
      }
      if (typeof nav.share === 'function') {
        await nav.share({
          title: `${companyName} - Purchase Order Status`,
          text: summaryText
        });
        URL.revokeObjectURL(result.blobUrl);
        return;
      }
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(summaryText);
        onShowToast?.('Report summary copied for sharing!', 'success');
      }
    } catch {
      if (navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(summaryText);
          onShowToast?.('Report summary copied for sharing!', 'success');
        } catch {
          // ignore user cancel
        }
      }
    } finally {
      window.setTimeout(() => {
        try {
          URL.revokeObjectURL(result.blobUrl);
        } catch {
          // ignore
        }
      }, 4000);
    }
  };

  const handleEditClick = () => {
    if (!onEditOrder || ordersInReport.length === 0) {
      onShowToast?.('No active order available to edit.', 'info');
      return;
    }
    if (ordersInReport.length === 1) {
      onClose();
      onEditOrder(ordersInReport[0]);
      return;
    }
    setIsEditPickerOpen(prev => !prev);
    setIsMoreOpen(false);
  };

  return (
    <div
      className="fixed inset-0 z-[110] bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-0 sm:p-4 overflow-y-auto"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white rounded-none sm:rounded-2xl w-full sm:max-w-[97vw] border-0 sm:border border-slate-300 shadow-2xl overflow-hidden flex flex-col h-[100dvh] sm:h-auto sm:max-h-[94dvh] relative">
        <iframe ref={printFrameRef} title="Print Purchase Order Status" className="hidden" />

        {/* Top Modal Bar: [ ACTIVE ORDERS (X) ] [ PENDING ORDERS (Y) ] in 1 line + Close */}
        <div className="px-3 sm:px-5 py-2.5 bg-slate-900 text-white flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => setReportMode('active')}
              className={`px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-black uppercase tracking-wide whitespace-nowrap transition cursor-pointer ${
                reportMode === 'active'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'bg-white/10 text-slate-300 hover:bg-white/20 hover:text-white'
              }`}
            >
              ACTIVE ORDERS ({activeOrderCount})
            </button>
            <button
              type="button"
              onClick={() => setReportMode('pending')}
              className={`px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-black uppercase tracking-wide whitespace-nowrap transition cursor-pointer ${
                reportMode === 'pending'
                  ? 'bg-amber-500 text-slate-950 shadow-xs'
                  : 'bg-white/10 text-slate-300 hover:bg-white/20 hover:text-white'
              }`}
            >
              PENDING ORDERS ({pendingOrderCount})
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition cursor-pointer shrink-0"
            aria-label="Close Preview"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* White Paper Report Area */}
        <div className="flex-1 overflow-auto bg-white">
          {/* Bold Company Name ONLY (Left/Center) | Black PURCHASE ORDER STATUS + Date (Right) */}
          <div className="px-4 sm:px-6 pt-4 pb-3 border-b-2 border-slate-300 bg-white">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              {/* Left Block: Company Name Only (No SAWANS badge, No VENDOR NAME prefix, No Address) */}
              <div className="min-w-0 flex-1 flex items-center justify-center sm:justify-start">
                <h3 className="text-xl sm:text-2xl font-black text-slate-950 uppercase tracking-tight leading-snug text-center sm:text-left">
                  {companyName}
                </h3>
              </div>

              {/* Right Block: Solid Black PURCHASE ORDER STATUS Box + Date */}
              <div className="flex flex-col sm:items-end gap-1.5 shrink-0">
                <div className="bg-slate-950 text-white px-5 py-2 font-black text-xs sm:text-sm tracking-wider uppercase text-center">
                  PURCHASE ORDER STATUS
                </div>
                <div className="text-xs font-bold text-slate-900 sm:text-right">
                  Date : <span className="font-mono">{todayStr}</span>
                </div>
                <div className="text-[11px] font-bold text-slate-500 uppercase sm:text-right">
                  {reportMode === 'pending' ? 'PENDING ORDERS' : 'ACTIVE ORDERS'} &bull; {previewRows.length} Lines
                </div>
              </div>
            </div>
          </div>

          {/* 12-Column Crisp White Table */}
          <div className="p-3 sm:p-5 bg-white">
            {previewRows.length === 0 ? (
              <div className="py-16 text-center text-slate-500 text-sm border border-dashed border-slate-300 rounded-xl">
                {reportMode === 'pending'
                  ? `No pending orders with remaining balance (> 0) for ${companyName}.`
                  : `No active orders found for ${companyName}.`}
              </div>
            ) : (
              <DragScrollDiv className="border border-slate-300 rounded-xl overflow-x-auto bg-white">
                <table className="w-full min-w-[1140px] border-collapse text-left text-xs bg-white">
                  <thead className="bg-slate-50 text-slate-900 uppercase tracking-wider text-[11px] border-b-2 border-slate-400">
                    <tr>
                      <th className="px-2.5 py-2.5 font-black border-b border-slate-300">PO #</th>
                      <th className="px-2.5 py-2.5 font-black border-b border-slate-300">PO Date</th>
                      <th className="px-2.5 py-2.5 font-black border-b border-slate-300">Delivery Date</th>
                      <th className="px-2.5 py-2.5 font-black border-b border-slate-300">Item Code</th>
                      <th className="px-2.5 py-2.5 font-black border-b border-slate-300">Item Name</th>
                      <th className="px-2.5 py-2.5 font-black text-right border-b border-slate-300">Order Qty</th>
                      <th className="px-2.5 py-2.5 font-black text-right border-b border-slate-300">Rate</th>
                      <th className="px-2.5 py-2.5 font-black text-right border-b border-slate-300">Order Amount</th>
                      <th className="px-2.5 py-2.5 font-black text-right border-b border-slate-300">Rcv. Qty</th>
                      <th className="px-2.5 py-2.5 font-black text-right border-b border-slate-300">Amount</th>
                      <th className="px-2.5 py-2.5 font-black text-right border-b border-slate-300">Balance Qty</th>
                      <th className="px-2.5 py-2.5 font-black text-right border-b border-slate-300">Balance Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 bg-white">
                    {previewRows.map(row => (
                      <tr key={row.key} className="hover:bg-blue-50/40 bg-white">
                        <td className="px-2.5 py-2 font-mono font-black text-slate-900 whitespace-nowrap">
                          {row.orderNo}
                        </td>
                        <td className="px-2.5 py-2 font-mono text-slate-700 whitespace-nowrap">
                          {formatDate(row.orderDate) || '-'}
                        </td>
                        <td className="px-2.5 py-2 font-mono text-slate-700 whitespace-nowrap">
                          {formatDate(row.deliveryDate) || '-'}
                        </td>
                        <td className="px-2.5 py-2 font-bold text-slate-900">
                          {row.article}
                        </td>
                        <td className="px-2.5 py-2 text-slate-800">
                          {row.articleName || row.article}
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono font-bold text-slate-900">
                          {fmtNum(row.totalOrdered)}
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono text-slate-800">
                          {fmtNum(row.rate)}
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono text-slate-900">
                          {fmtNum(row.orderAmount)}
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono text-emerald-700 font-semibold">
                          {fmtNum(row.delivered)}
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono text-emerald-800">
                          {fmtNum(row.recAmount)}
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono font-black text-red-700">
                          {fmtNum(row.balance)}
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono font-bold text-slate-900">
                          {fmtNum(row.balanceAmount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="border-t-2 border-slate-400">
                    {/* Vendor Total Row (Bold Black) */}
                    <tr className="bg-slate-50 font-black text-slate-950 border-b border-slate-300">
                      <td className="px-2.5 py-2.5" colSpan={5}>
                        Vendor Total
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-mono">
                        {fmtNum(totals.orderQty)}
                      </td>
                      <td className="px-2.5 py-2.5" />
                      <td className="px-2.5 py-2.5 text-right font-mono">
                        {fmtNum(totals.orderAmount)}
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-mono">
                        {fmtNum(totals.recQty)}
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-mono">
                        {fmtNum(totals.recAmount)}
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-mono text-red-700">
                        {fmtNum(totals.balanceQty)}
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-mono">
                        {fmtNum(totals.balanceAmount)}
                      </td>
                    </tr>
                    {/* Grand Total Row (Bold Blue) */}
                    <tr className="bg-blue-50/90 font-black text-blue-700">
                      <td className="px-2.5 py-2.5" colSpan={5}>
                        Grand Total
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-mono">
                        {fmtNum(totals.orderQty)}
                      </td>
                      <td className="px-2.5 py-2.5" />
                      <td className="px-2.5 py-2.5 text-right font-mono">
                        {fmtNum(totals.orderAmount)}
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-mono">
                        {fmtNum(totals.recQty)}
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-mono">
                        {fmtNum(totals.recAmount)}
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-mono">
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

        {/* Upward Popover: Edit PO Picker (when multiple orders) */}
        {isEditPickerOpen && ordersInReport.length > 1 && (
          <div className="absolute bottom-14 left-3 z-30 w-64 max-h-56 overflow-y-auto rounded-xl border border-slate-300 bg-white shadow-2xl p-2 space-y-1">
            <div className="px-2 py-1 text-[10px] font-black uppercase tracking-wider text-slate-500 border-b border-slate-100">
              Select Order to Edit
            </div>
            {ordersInReport.map(ord => (
              <button
                key={ord.id}
                type="button"
                onClick={() => {
                  setIsEditPickerOpen(false);
                  onClose();
                  onEditOrder?.(ord);
                }}
                className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-blue-50 text-xs font-bold text-slate-800 flex items-center justify-between cursor-pointer"
              >
                <span className="font-mono text-blue-700">{ord.orderNo}</span>
                <span className="text-[10px] text-slate-500">{formatDate(ord.orderDate)}</span>
              </button>
            ))}
          </div>
        )}

        {/* Upward Popover: More Options (Pinch-Zoom PDF View / Download PDF) */}
        {isMoreOpen && (
          <div className="absolute bottom-14 right-3 z-30 w-52 rounded-xl border border-slate-300 bg-white shadow-2xl p-1.5 space-y-1">
            <button
              type="button"
              onClick={handleOpenZoomViewer}
              disabled={previewRows.length === 0}
              className="w-full flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-blue-50 text-xs font-bold text-slate-800 disabled:opacity-40 cursor-pointer"
            >
              <ZoomIn className="w-4 h-4 text-blue-600" />
              <span>Pinch-Zoom PDF Preview</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={previewRows.length === 0}
              className="w-full flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-blue-50 text-xs font-bold text-slate-800 disabled:opacity-40 cursor-pointer"
            >
              <Download className="w-4 h-4 text-emerald-600" />
              <span>Download PDF</span>
            </button>
          </div>
        )}

        {/* Fixed Bottom 1-Line 5-Action Bar: [ Edit ] [ Print ] [ Upload to Cloud ] [ Share ] [ More ] */}
        <div className="px-2 sm:px-4 py-2.5 bg-slate-900 text-white border-t border-slate-800 shrink-0 grid grid-cols-5 gap-1.5">
          <button
            type="button"
            onClick={handleEditClick}
            disabled={ordersInReport.length === 0}
            className="inline-flex items-center justify-center gap-1.5 px-2 py-2 rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-40 text-[11px] sm:text-xs font-bold whitespace-nowrap transition cursor-pointer"
          >
            <Pencil className="w-3.5 h-3.5 shrink-0" />
            <span>Edit</span>
          </button>

          <button
            type="button"
            onClick={handlePrintPdf}
            disabled={previewRows.length === 0}
            className="inline-flex items-center justify-center gap-1.5 px-2 py-2 rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-40 text-[11px] sm:text-xs font-bold whitespace-nowrap transition cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5 shrink-0" />
            <span>Print</span>
          </button>

          <button
            type="button"
            onClick={handleUploadToCloud}
            disabled={previewRows.length === 0 || isUploadingCloud}
            className="inline-flex items-center justify-center gap-1.5 px-2 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-[11px] sm:text-xs font-bold whitespace-nowrap transition cursor-pointer"
          >
            <CloudUpload className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{isUploadingCloud ? 'Uploading...' : 'Upload to Cloud'}</span>
          </button>

          <button
            type="button"
            onClick={handleShare}
            disabled={previewRows.length === 0}
            className="inline-flex items-center justify-center gap-1.5 px-2 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-[11px] sm:text-xs font-bold whitespace-nowrap transition cursor-pointer"
          >
            <Share2 className="w-3.5 h-3.5 shrink-0" />
            <span>Share</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setIsMoreOpen(prev => !prev);
              setIsEditPickerOpen(false);
            }}
            className="inline-flex items-center justify-center gap-1.5 px-2 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-[11px] sm:text-xs font-bold whitespace-nowrap transition cursor-pointer"
          >
            <MoreHorizontal className="w-3.5 h-3.5 shrink-0" />
            <span>More</span>
          </button>
        </div>
      </div>
    </div>
  );
};
