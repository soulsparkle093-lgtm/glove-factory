import React, { useEffect, useMemo, useRef, useState } from 'react';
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
import {
  CustomerOrder,
  Cutting,
  CuttingEntry,
  CuttingStockTransfer,
  CuttingTransaction,
  DeliveryHistoryEntry,
  ExportBill,
  ExtraCuttingSale,
  ExtraCuttingTransfer,
  OrderDispatchHistory
} from '../../types/factory';
import { formatDate, getTodayKarachiDate } from '../../utils/factoryFormatters';
import {
  buildCompanyActiveOrdersPreviewRows,
  formatCompactReportDate,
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
  isAllCompanies?: boolean;
  orders: CustomerOrder[];
  deliveryHistory: DeliveryHistoryEntry[];
  orderDispatchHistory?: OrderDispatchHistory[];
  deletedDeliveryIds?: Set<string> | string[];
  cuttingEntries?: CuttingEntry[];
  cuttingTransactions?: CuttingTransaction[];
  cuttings?: Cutting[];
  deletedCuttingIds?: Set<string> | string[];
  extraCuttingTransfers?: ExtraCuttingTransfer[];
  cuttingStockTransfers?: CuttingStockTransfer[];
  extraCuttingSales?: ExtraCuttingSale[];
  exportBills?: ExportBill[];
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
  isAllCompanies = false,
  orders,
  deliveryHistory,
  orderDispatchHistory = [],
  deletedDeliveryIds,
  cuttingEntries = [],
  cuttingTransactions = [],
  cuttings = [],
  deletedCuttingIds,
  extraCuttingTransfers = [],
  cuttingStockTransfers = [],
  extraCuttingSales = [],
  exportBills = [],
  onEditOrder,
  onShowToast,
  onDownloaded
}) => {
  const [reportMode, setReportMode] = useState<'active' | 'complete'>('active');
  const [isUploadingCloud, setIsUploadingCloud] = useState(false);
  const [isMoreOpen, setIsMoreOpen] = useState(false);
  const [isEditPickerOpen, setIsEditPickerOpen] = useState(false);
  const printFrameRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    if (isOpen && isAllCompanies) {
      setReportMode('active');
    }
  }, [isOpen, isAllCompanies]);

  const activeRows = useMemo(
    () =>
      buildCompanyActiveOrdersPreviewRows({
        orders,
        deliveryHistory,
        orderDispatchHistory,
        deletedDeliveryIds,
        cuttingEntries,
        cuttingTransactions,
        cuttings,
        deletedCuttingIds,
        extraCuttingTransfers,
        cuttingStockTransfers,
        extraCuttingSales,
        exportBills,
        mode: 'active'
      }),
    [
      orders,
      deliveryHistory,
      orderDispatchHistory,
      deletedDeliveryIds,
      cuttingEntries,
      cuttingTransactions,
      cuttings,
      deletedCuttingIds,
      extraCuttingTransfers,
      cuttingStockTransfers,
      extraCuttingSales,
      exportBills
    ]
  );

  const completeRows = useMemo(
    () =>
      buildCompanyActiveOrdersPreviewRows({
        orders,
        deliveryHistory,
        orderDispatchHistory,
        deletedDeliveryIds,
        cuttingEntries,
        cuttingTransactions,
        cuttings,
        deletedCuttingIds,
        extraCuttingTransfers,
        cuttingStockTransfers,
        extraCuttingSales,
        exportBills,
        mode: 'complete'
      }),
    [
      orders,
      deliveryHistory,
      orderDispatchHistory,
      deletedDeliveryIds,
      cuttingEntries,
      cuttingTransactions,
      cuttings,
      deletedCuttingIds,
      extraCuttingTransfers,
      cuttingStockTransfers,
      extraCuttingSales,
      exportBills
    ]
  );

  const activeOrderCount = useMemo(() => new Set(activeRows.map(r => r.orderId)).size, [activeRows]);
  const completeOrderCount = useMemo(() => new Set(completeRows.map(r => r.orderId)).size, [completeRows]);

  const effectiveMode: 'active' | 'complete' = isAllCompanies ? 'active' : reportMode;
  const previewRows = effectiveMode === 'complete' ? completeRows : activeRows;

  const ordersInReport = useMemo(() => {
    const orderIds = new Set(previewRows.map(r => r.orderId));
    return (orders || []).filter(o => orderIds.has(o.id));
  }, [orders, previewRows]);

  const totals = useMemo(() => {
    return previewRows.reduce(
      (acc, r) => ({
        orderQty: acc.orderQty + r.orderQty,
        cuttingReceiveQty: acc.cuttingReceiveQty + r.cuttingReceiveQty,
        cuttingBalance: acc.cuttingBalance + r.cuttingBalance,
        deliveryQty: acc.deliveryQty + r.deliveryQty,
        deliveryBalance: acc.deliveryBalance + r.deliveryBalance
      }),
      {
        orderQty: 0,
        cuttingReceiveQty: 0,
        cuttingBalance: 0,
        deliveryQty: 0,
        deliveryBalance: 0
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
      reportMode: effectiveMode,
      isAllCompanies,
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
      subtitle: `${effectiveMode === 'complete' ? 'Complete Orders' : 'Active Orders'} • Date: ${todayStr}`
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
      const reportId = `po_status_${safeKey}_${effectiveMode}_${getTodayKarachiDate()}`;
      await setDoc(
        doc(db, 'purchase_order_reports', reportId),
        {
          id: reportId,
          companyName,
          companyAddress: companyAddress || '',
          reportMode: effectiveMode,
          isAllCompanies,
          reportDate: getTodayKarachiDate(),
          totalOrders: ordersInReport.length,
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
      `${companyName.toUpperCase()} - PURCHASE ORDER STATUS (${effectiveMode.toUpperCase()})`,
      `Date: ${todayStr} | Orders: ${ordersInReport.length}`,
      `Order Qty: ${fmtNum(totals.orderQty)} | Cutting Receive: ${fmtNum(totals.cuttingReceiveQty)} | Cutting Bal: ${fmtNum(totals.cuttingBalance)}`,
      `Delivery Qty: ${fmtNum(totals.deliveryQty)} | Delivery Bal: ${fmtNum(totals.deliveryBalance)}`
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
      onShowToast?.('No order available to edit.', 'info');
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
      className="fixed inset-0 z-[110] bg-slate-900/75 backdrop-blur-xs flex items-center justify-center p-0 sm:p-3 overflow-y-auto"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white rounded-none sm:rounded-2xl w-full sm:max-w-[97vw] border-0 sm:border border-slate-300 shadow-2xl overflow-hidden flex flex-col h-[100dvh] sm:h-auto sm:max-h-[95dvh] relative">
        <iframe ref={printFrameRef} title="Print Purchase Order Status" className="hidden" />

        {/* Light Picture-Style Top Header */}
        <div className="bg-white text-slate-900 px-4 sm:px-6 pt-3.5 pb-3 border-b border-slate-200 shrink-0">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <h2 className="text-xl sm:text-3xl font-black uppercase tracking-tight text-blue-700 leading-tight truncate">
                {companyName}
              </h2>
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <span className="inline-block bg-slate-900 text-white px-3.5 py-1 rounded text-[11px] sm:text-xs font-black uppercase tracking-wider">
                  PURCHASE ORDER STATUS
                </span>
                <span className="text-xs font-bold text-slate-600 font-mono">
                  Date: {todayStr}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 transition cursor-pointer shrink-0 print:hidden"
              aria-label="Close Report"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Mode Buttons: ACTIVE ORDERS (X) | COMPLETE ORDERS (Y) */}
          <div className="mt-3 flex flex-wrap items-center gap-2 print:hidden">
            <button
              type="button"
              onClick={() => setReportMode('active')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-black uppercase tracking-wide whitespace-nowrap transition cursor-pointer ${
                effectiveMode === 'active'
                  ? 'bg-blue-600 text-white border border-blue-600 shadow-xs'
                  : 'bg-white text-blue-700 border border-blue-500 hover:bg-blue-50'
              }`}
            >
              ACTIVE ORDERS ({activeOrderCount})
            </button>
            {!isAllCompanies && (
              <button
                type="button"
                onClick={() => setReportMode('complete')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-black uppercase tracking-wide whitespace-nowrap transition cursor-pointer ${
                  effectiveMode === 'complete'
                    ? 'bg-blue-600 text-white border border-blue-600 shadow-xs'
                    : 'bg-white text-blue-700 border border-blue-500 hover:bg-blue-50'
                }`}
              >
                COMPLETE ORDERS ({completeOrderCount})
              </button>
            )}
          </div>
        </div>

        {/* Report Body: Full-Fit Responsive Table (All columns visible without clipping) */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden bg-white p-2 sm:p-3 print:overflow-visible print:p-0">
          {previewRows.length === 0 ? (
            <div className="py-16 text-center text-slate-500 text-sm border border-dashed border-slate-300 rounded-xl">
              {effectiveMode === 'complete'
                ? `No complete orders found for ${companyName}.`
                : isAllCompanies
                  ? 'No active orders found across any company.'
                  : `No active orders found for ${companyName}.`}
            </div>
          ) : (
            <DragScrollDiv className="border border-slate-300 rounded-xl overflow-x-auto bg-white shadow-2xs print:overflow-visible print:border-slate-400">
              <table className="w-full table-auto border-collapse text-left text-[10.5px] sm:text-[11.5px] bg-white">
                <thead>
                  <tr className="bg-[#1e3a8a] text-white uppercase tracking-wide text-[9.5px] sm:text-[10.5px] leading-tight">
                    <th className="px-1.5 sm:px-2 py-2.5 font-black border-r border-blue-700/80">
                      Order No
                    </th>
                    {isAllCompanies && (
                      <th className="px-1.5 sm:px-2 py-2.5 font-black border-r border-blue-700/80">
                        Company Name
                      </th>
                    )}
                    <th className="px-1.5 sm:px-2 py-2.5 font-black border-r border-blue-700/80">
                      Issue Date
                    </th>
                    <th className="px-1.5 sm:px-2 py-2.5 font-black border-r border-blue-700/80">
                      Close Date
                    </th>
                    <th className="px-1.5 sm:px-2 py-2.5 font-black border-r border-blue-700/80">
                      Article
                    </th>
                    <th className="px-1.5 sm:px-2 py-2.5 font-black text-center border-r border-blue-700/80">
                      Size
                    </th>
                    <th className="px-1.5 sm:px-2 py-2.5 font-black text-right border-r border-blue-700/80">
                      Order Qty
                    </th>
                    <th className="px-1.5 sm:px-2 py-2.5 font-black text-right border-r border-blue-700/80">
                      Cutting Receive Qty
                    </th>
                    <th className="px-1.5 sm:px-2 py-2.5 font-black text-right border-r border-blue-700/80">
                      Cutting Balance
                    </th>
                    <th className="px-1.5 sm:px-2 py-2.5 font-black text-right border-r border-blue-700/80">
                      Delivery Qty
                    </th>
                    <th className="px-1.5 sm:px-2 py-2.5 font-black text-right">
                      Delivery Balance
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {previewRows.map((row, idx) => {
                    const isSkyOrder = (row.orderGroupIndex ?? 0) % 2 === 1;
                    return (
                      <tr
                        key={row.key}
                        className={`${
                          isSkyOrder ? 'bg-sky-50' : 'bg-white'
                        } ${row.isFirstInOrder && idx > 0 ? 'border-t-2 border-t-blue-200' : ''} hover:bg-blue-100/60 transition-colors`}
                      >
                        <td className="px-1.5 sm:px-2 py-2 font-mono font-black text-slate-900 border-r border-slate-200 whitespace-nowrap">
                          {row.isFirstInOrder ? row.orderNo : ''}
                        </td>
                        {isAllCompanies && (
                          <td className="px-1.5 sm:px-2 py-2 font-black text-blue-900 border-r border-slate-200 break-words">
                            {row.isFirstInOrder ? row.companyName || '-' : ''}
                          </td>
                        )}
                        <td className="px-1.5 sm:px-2 py-2 font-mono text-slate-700 border-r border-slate-200 whitespace-nowrap">
                          {row.isFirstInOrder ? formatCompactReportDate(row.issueDate) : ''}
                        </td>
                        <td className="px-1.5 sm:px-2 py-2 font-mono text-slate-700 border-r border-slate-200 whitespace-nowrap">
                          {row.isFirstInOrder ? formatCompactReportDate(row.closeDate) : ''}
                        </td>
                        <td className="px-1.5 sm:px-2 py-2 font-black text-slate-900 border-r border-slate-200 break-words">
                          {row.isFirstInArticle ? row.article : ''}
                        </td>
                        <td className="px-1.5 sm:px-2 py-2 text-center font-mono font-bold text-slate-800 border-r border-slate-200 whitespace-nowrap">
                          {row.size || '-'}
                        </td>
                        <td className="px-1.5 sm:px-2 py-2 text-right font-mono font-bold text-slate-900 border-r border-slate-200 tabular-nums whitespace-nowrap">
                          {fmtNum(row.orderQty)}
                        </td>
                        <td className="px-1.5 sm:px-2 py-2 text-right font-mono font-bold text-blue-800 border-r border-slate-200 tabular-nums whitespace-nowrap">
                          {fmtNum(row.cuttingReceiveQty)}
                        </td>
                        <td
                          className={`px-1.5 sm:px-2 py-2 text-right font-mono font-black border-r border-slate-200 tabular-nums whitespace-nowrap ${
                            row.cuttingBalance < 0 ? 'text-rose-700' : 'text-emerald-800'
                          }`}
                        >
                          {fmtNum(row.cuttingBalance)}
                        </td>
                        <td className="px-1.5 sm:px-2 py-2 text-right font-mono font-bold text-slate-900 border-r border-slate-200 tabular-nums whitespace-nowrap">
                          {fmtNum(row.deliveryQty)}
                        </td>
                        <td
                          className={`px-1.5 sm:px-2 py-2 text-right font-mono font-black tabular-nums whitespace-nowrap ${
                            row.deliveryBalance < 0 ? 'text-rose-700' : 'text-emerald-800'
                          }`}
                        >
                          {fmtNum(row.deliveryBalance)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="border-t-2 border-blue-300">
                  <tr className="bg-blue-100 text-blue-950 font-black text-[10.5px] sm:text-xs">
                    <td className="px-1.5 sm:px-2 py-2.5 border-r border-blue-200 whitespace-nowrap">
                      TOTAL
                    </td>
                    <td
                      className="px-1.5 sm:px-2 py-2.5 border-r border-blue-200 whitespace-nowrap"
                      colSpan={isAllCompanies ? 5 : 4}
                    >
                      TOTAL ORDERS: {ordersInReport.length}
                    </td>
                    <td className="px-1.5 sm:px-2 py-2.5 text-right font-mono border-r border-blue-200 tabular-nums whitespace-nowrap">
                      {fmtNum(totals.orderQty)}
                    </td>
                    <td className="px-1.5 sm:px-2 py-2.5 text-right font-mono border-r border-blue-200 tabular-nums whitespace-nowrap">
                      {fmtNum(totals.cuttingReceiveQty)}
                    </td>
                    <td
                      className={`px-1.5 sm:px-2 py-2.5 text-right font-mono border-r border-blue-200 tabular-nums whitespace-nowrap ${
                        totals.cuttingBalance < 0 ? 'text-rose-700' : 'text-emerald-900'
                      }`}
                    >
                      {fmtNum(totals.cuttingBalance)}
                    </td>
                    <td className="px-1.5 sm:px-2 py-2.5 text-right font-mono border-r border-blue-200 tabular-nums whitespace-nowrap">
                      {fmtNum(totals.deliveryQty)}
                    </td>
                    <td
                      className={`px-1.5 sm:px-2 py-2.5 text-right font-mono tabular-nums whitespace-nowrap ${
                        totals.deliveryBalance < 0 ? 'text-rose-700' : 'text-emerald-900'
                      }`}
                    >
                      {fmtNum(totals.deliveryBalance)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </DragScrollDiv>
          )}
        </div>

        {/* Upward Popover: Edit PO Picker (when multiple orders) */}
        {isEditPickerOpen && ordersInReport.length > 1 && (
          <div className="absolute bottom-14 left-3 z-30 w-64 max-h-56 overflow-y-auto rounded-xl border border-slate-300 bg-white shadow-2xl p-2 space-y-1 print:hidden">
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
          <div className="absolute bottom-14 right-3 z-30 w-52 rounded-xl border border-slate-300 bg-white shadow-2xl p-1.5 space-y-1 print:hidden">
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
        <div className="px-2 sm:px-4 py-2.5 bg-slate-100 text-slate-800 border-t border-slate-200 shrink-0 grid grid-cols-5 gap-1.5 print:hidden">
          <button
            type="button"
            onClick={handleEditClick}
            disabled={ordersInReport.length === 0}
            className="inline-flex items-center justify-center gap-1.5 px-2 py-2 rounded-xl bg-white border border-slate-300 hover:bg-blue-50 text-slate-800 disabled:opacity-40 text-[11px] sm:text-xs font-bold whitespace-nowrap transition cursor-pointer shadow-2xs"
          >
            <Pencil className="w-3.5 h-3.5 shrink-0 text-blue-600" />
            <span>Edit</span>
          </button>

          <button
            type="button"
            onClick={handlePrintPdf}
            disabled={previewRows.length === 0}
            className="inline-flex items-center justify-center gap-1.5 px-2 py-2 rounded-xl bg-white border border-slate-300 hover:bg-blue-50 text-slate-800 disabled:opacity-40 text-[11px] sm:text-xs font-bold whitespace-nowrap transition cursor-pointer shadow-2xs"
          >
            <Printer className="w-3.5 h-3.5 shrink-0 text-blue-600" />
            <span>Print</span>
          </button>

          <button
            type="button"
            onClick={handleUploadToCloud}
            disabled={previewRows.length === 0 || isUploadingCloud}
            className="inline-flex items-center justify-center gap-1.5 px-2 py-2 rounded-xl bg-white border border-slate-300 hover:bg-blue-50 text-slate-800 disabled:opacity-40 text-[11px] sm:text-xs font-bold whitespace-nowrap transition cursor-pointer shadow-2xs"
          >
            <CloudUpload className="w-3.5 h-3.5 shrink-0 text-blue-600" />
            <span className="truncate">{isUploadingCloud ? 'Uploading...' : 'Upload to Cloud'}</span>
          </button>

          <button
            type="button"
            onClick={handleShare}
            disabled={previewRows.length === 0}
            className="inline-flex items-center justify-center gap-1.5 px-2 py-2 rounded-xl bg-white border border-slate-300 hover:bg-blue-50 text-slate-800 disabled:opacity-40 text-[11px] sm:text-xs font-bold whitespace-nowrap transition cursor-pointer shadow-2xs"
          >
            <Share2 className="w-3.5 h-3.5 shrink-0 text-blue-600" />
            <span>Share</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setIsMoreOpen(prev => !prev);
              setIsEditPickerOpen(false);
            }}
            className="inline-flex items-center justify-center gap-1.5 px-2 py-2 rounded-xl bg-white border border-slate-300 hover:bg-blue-50 text-slate-800 text-[11px] sm:text-xs font-bold whitespace-nowrap transition cursor-pointer shadow-2xs"
          >
            <MoreHorizontal className="w-3.5 h-3.5 shrink-0 text-slate-600" />
            <span>More</span>
          </button>
        </div>
      </div>
    </div>
  );
};
