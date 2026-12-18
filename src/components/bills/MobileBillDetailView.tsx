import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Ban,
  ArrowRightLeft,
  Edit,
  Eye,
  FileText,
  MapPin,
  MoreHorizontal,
  Phone,
  Share2,
  Star,
  Trash2,
  X
} from 'lucide-react';
import { BillAttachment, ExportBillAdjustment } from '../../types/factory';
import { formatCurrency } from '../../utils/factoryFormatters';
import { formatGloveItemName } from '../../utils/formHelpers';
import { stripHashes } from '../../utils/ledgerBalanceColor';
import { BillAttachmentsViewer } from './BillAttachmentsViewer';

export interface MobileBillTableItem {
  id?: string;
  article: string;
  subLabel?: string;
  qty: number;
  rate: number;
  amount: number;
  isMinus?: boolean;
}

export interface MobileBillMoreAction {
  id: string;
  label: string;
  tone?: 'default' | 'primary' | 'danger' | 'warning';
  onClick: () => void;
}

interface MobileBillDetailViewProps {
  billKey: string;
  billNo: string;
  dateTimeLabel: string;
  statusLabel: string;
  statusTone: 'paid' | 'unpaid' | 'cancelled';
  orderNo?: string;
  sellerName: string;
  sellerPhone?: string;
  sellerAddress?: string;
  customerName: string;
  customerPhone?: string;
  customerAddress?: string;
  onSaveAddress?: (nextAddress: string) => void;
  items: MobileBillTableItem[];
  adjustments?: ExportBillAdjustment[];
  glovesAmount?: number;
  totalExpensePlus?: number;
  totalFreightPlus?: number;
  totalOtherPlus?: number;
  totalAdjustmentsMinus?: number;
  totalQty: number;
  totalAmount: number;
  currency: string;
  isCancelled?: boolean;
  cancelDateLabel?: string;
  cancelReason?: string;
  originalAmount?: number;
  originalQty?: number;
  moveHistoryLabels?: string[];
  detailsNote?: string;
  paidAmount?: number;
  remainingAmount?: number;
  attachments?: BillAttachment[];
  billCategoryLabel?: string;
  directionLabel?: 'High Aims Got' | 'High Aims Gave';
  directionTone?: 'got' | 'gave';
  preserveRawArticle?: boolean;
  isRandomEntry?: boolean;
  randomDetailText?: string;
  extraSummaryNode?: React.ReactNode;
  onBack: () => void;
  onPdf: () => void;
  onShare: () => void;
  onPreview?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  onMoveDirection?: () => void;
  moreActions?: MobileBillMoreAction[];
}

const FAVORITE_BILLS_STORAGE_KEY = 'erp_favorite_bills_v1';

const readFavoriteBillKeys = (): Record<string, boolean> => {
  try {
    const raw = localStorage.getItem(FAVORITE_BILLS_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
};

export const MobileBillDetailView: React.FC<MobileBillDetailViewProps> = ({
  billKey,
  billNo,
  dateTimeLabel,
  statusLabel,
  statusTone,
  orderNo,
  sellerName,
  sellerPhone,
  sellerAddress,
  customerName,
  customerPhone,
  customerAddress,
  onSaveAddress,
  items,
  adjustments,
  glovesAmount,
  totalExpensePlus = 0,
  totalFreightPlus = 0,
  totalOtherPlus = 0,
  totalAdjustmentsMinus = 0,
  totalQty,
  totalAmount,
  currency,
  isCancelled = false,
  cancelDateLabel,
  cancelReason,
  originalAmount,
  originalQty,
  moveHistoryLabels,
  detailsNote,
  paidAmount,
  remainingAmount,
  attachments,
  billCategoryLabel,
  directionLabel,
  directionTone,
  preserveRawArticle = false,
  isRandomEntry = false,
  randomDetailText,
  extraSummaryNode,
  onBack,
  onPdf,
  onShare,
  onPreview,
  onEdit,
  onDelete,
  onMoveDirection,
  moreActions = []
}) => {
  const [isFavorite, setIsFavorite] = useState<boolean>(() => Boolean(readFavoriteBillKeys()[billKey]));
  const [isMoreOpen, setIsMoreOpen] = useState(false);
  const [isEditingAddress, setIsEditingAddress] = useState(false);
  const [addressDraft, setAddressDraft] = useState(customerAddress || '');

  // Pinch-zoom & Double-tap zoom state (applied cleanly via DOM ref without JSX inline styles)
  const [zoomScale, setZoomScale] = useState(1);
  const zoomTargetRef = useRef<HTMLDivElement | null>(null);
  const pinchStartDistRef = useRef<number | null>(null);
  const pinchStartScaleRef = useRef<number>(1);
  const lastTapAtRef = useRef<number>(0);

  useEffect(() => {
    setIsFavorite(Boolean(readFavoriteBillKeys()[billKey]));
    setZoomScale(1);
    setIsMoreOpen(false);
    setIsEditingAddress(false);
    setAddressDraft(customerAddress || '');
  }, [billKey, customerAddress]);

  useEffect(() => {
    if (zoomTargetRef.current) {
      const target = zoomTargetRef.current as HTMLDivElement & { style: CSSStyleDeclaration & { zoom?: string } };
      target.style.zoom = String(zoomScale);
    }
  }, [zoomScale]);

  const toggleFavorite = () => {
    const current = readFavoriteBillKeys();
    const nextVal = !isFavorite;
    if (nextVal) {
      current[billKey] = true;
    } else {
      delete current[billKey];
    }
    try {
      localStorage.setItem(FAVORITE_BILLS_STORAGE_KEY, JSON.stringify(current));
    } catch {
      // ignore storage errors
    }
    setIsFavorite(nextVal);
  };

  const getTouchDistance = (t1: React.Touch, t2: React.Touch) => {
    const dx = t1.clientX - t2.clientX;
    const dy = t1.clientY - t2.clientY;
    return Math.hypot(dx, dy);
  };

  const handleTableTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2) {
      pinchStartDistRef.current = getTouchDistance(e.touches[0], e.touches[1]);
      pinchStartScaleRef.current = zoomScale;
      return;
    }
    if (e.touches.length === 1) {
      const now = Date.now();
      if (now - lastTapAtRef.current < 280) {
        lastTapAtRef.current = 0;
        setZoomScale(prev => (prev > 1.05 ? 1 : 1.55));
      } else {
        lastTapAtRef.current = now;
      }
    }
  };

  const handleTableTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2 && pinchStartDistRef.current) {
      const dist = getTouchDistance(e.touches[0], e.touches[1]);
      const ratio = dist / pinchStartDistRef.current;
      const next = Math.min(2.2, Math.max(0.85, Number((pinchStartScaleRef.current * ratio).toFixed(2))));
      setZoomScale(next);
    }
  };

  const handleTableTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length < 2) {
      pinchStartDistRef.current = null;
    }
  };

  const statusBadgeCls =
    statusTone === 'cancelled'
      ? 'bg-rose-600 text-white border-rose-700'
      : statusTone === 'paid'
        ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
        : 'bg-rose-100 text-rose-800 border-rose-300';

  const handleCommitAddress = () => {
    if (!onSaveAddress) return;
    const trimmed = addressDraft.trim();
    if (trimmed) {
      onSaveAddress(trimmed);
    }
    setIsEditingAddress(false);
  };

  return (
    <div className="flex flex-col h-full w-full bg-white text-slate-900 overflow-hidden">
      {/* 1. Sticky Top 1-Line App Header: [ < Back ] | [ Bill # ... ] | [ PDF ] [ Share ] */}
      <div className="bg-blue-700 text-white px-2.5 sm:px-3 py-2 flex items-center justify-between gap-1.5 shrink-0 shadow-xs">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1 h-8 px-2 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-black cursor-pointer shrink-0 transition"
          aria-label="Back"
        >
          <ArrowLeft className="w-4 h-4 shrink-0" />
          <span>Back</span>
        </button>

        <div className={`min-w-0 font-mono font-black text-sm truncate text-center flex-1 ${isCancelled ? 'line-through text-rose-200' : 'text-white'}`}>
          Bill # {billNo}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {onMoveDirection && (
            <button
              type="button"
              onClick={onMoveDirection}
              title="Move You Got / You Gave"
              aria-label="Move You Got / You Gave"
              className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer transition"
            >
              <ArrowRightLeft className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onPdf}
            title="Open Bill PDF"
            aria-label="Open Bill PDF"
            className="inline-flex items-center justify-center gap-1 h-8 px-2 rounded-lg bg-white text-blue-800 hover:bg-blue-50 text-[11px] font-black cursor-pointer shadow-xs transition"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>PDF</span>
          </button>
          <button
            type="button"
            onClick={onShare}
            title="Share Bill"
            aria-label="Share Bill"
            className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer transition"
          >
            <Share2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Main Scrollable Content */}
      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain no-scrollbar bg-slate-50/50 pb-4">
        {/* Cancelled Banner */}
        {isCancelled && (
          <div className="px-3.5 py-3 bg-rose-50 border-b-2 border-rose-300 text-xs text-rose-950 space-y-1">
            <div className="font-black uppercase flex items-center gap-1.5 text-rose-700">
              <Ban className="w-4 h-4 shrink-0" />
              <span>DELIVERY CANCELLED - GOODS NOT DELIVERED</span>
            </div>
            {cancelDateLabel && (
              <div className="text-[11px] text-rose-700">
                Cancel Date: <strong>{cancelDateLabel}</strong>
              </div>
            )}
            {cancelReason && (
              <div className="text-[11px] text-rose-800">
                Reason: <strong>{cancelReason}</strong>
              </div>
            )}
            {(originalAmount || 0) > 0 && (
              <div className="text-[11px] text-rose-600 line-through">
                Original: {formatCurrency(originalAmount || 0, currency)} / {(originalQty || 0).toLocaleString()} Pairs
              </div>
            )}
          </div>
        )}

        {/* Move History Banner */}
        {moveHistoryLabels && moveHistoryLabels.length > 0 && (
          <div className="px-3.5 py-2 bg-indigo-50 border-b border-indigo-200 text-[11px] text-indigo-900 space-y-1">
            {moveHistoryLabels.map((lbl, idx) => (
              <div key={idx} className="font-bold flex items-center gap-1.5">
                <ArrowRightLeft className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                <span>{lbl}</span>
              </div>
            ))}
          </div>
        )}

        {/* 2. Seller Company Header */}
        <div className="bg-blue-50/70 border-b border-blue-100 px-3 py-3">
          <h2 className="text-[15px] font-black uppercase tracking-tight text-slate-900 leading-snug break-words">
            {sellerName}
          </h2>
          <div className="text-[11px] font-medium text-slate-600 mt-1 space-y-0.5">
            {sellerPhone && (
              <div className="flex items-start gap-1.5 min-w-0">
                <Phone className="w-3 h-3 text-blue-700 shrink-0 mt-0.5" />
                <span className="break-words min-w-0">{sellerPhone}</span>
              </div>
            )}
            {sellerAddress && (
              <div className="flex items-start gap-1.5 min-w-0">
                <MapPin className="w-3 h-3 text-blue-700 shrink-0 mt-0.5" />
                <span className="break-words min-w-0">{sellerAddress}</span>
              </div>
            )}
          </div>
        </div>

        {/* 3. Bill # + Date/Time + Customer Info */}
        <div className="bg-white border-b border-slate-200 px-3 py-3 space-y-2">
          <div className="flex items-start justify-between gap-2 min-w-0">
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Customer</div>
              <div className="text-[14px] font-black text-slate-900 leading-snug break-words">
                {customerName}
              </div>
              {orderNo && (
                <span className="inline-block mt-1 font-mono text-[10.5px] font-bold text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-md max-w-full break-words">
                  Order #{orderNo}
                </span>
              )}
            </div>
            {directionLabel && (
              <div className="shrink-0 self-center px-1 text-center">
                <span
                  className={`text-[11px] font-black tracking-tight whitespace-nowrap ${
                    directionTone === 'gave' ? 'text-[#DC2626]' : 'text-[#16A34A]'
                  }`}
                >
                  {directionLabel}
                </span>
              </div>
            )}
            <div className="text-right shrink-0 max-w-[44%] space-y-1">
              <div className={`font-mono font-black text-[12.5px] break-words ${isCancelled ? 'line-through text-rose-700' : 'text-blue-700'}`}>
                Bill # {billNo}
              </div>
              <div className="font-mono text-[10.5px] text-slate-500 break-words">
                {dateTimeLabel}
              </div>
              <div className="flex flex-wrap items-center justify-end gap-1">
                {billCategoryLabel && (
                  <span className="inline-flex items-center rounded-full border border-amber-300 bg-amber-100 text-amber-900 px-2 py-0.5 text-[9.5px] font-black uppercase">
                    {billCategoryLabel}
                  </span>
                )}
                <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[9.5px] font-black uppercase ${statusBadgeCls}`}>
                  {statusLabel}
                </span>
              </div>
            </div>
          </div>

          <div className="pt-1.5 border-t border-slate-100 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-slate-600">
            <span className="inline-flex items-center gap-1">
              <Phone className="w-3 h-3 text-slate-400" />
              <span>{customerPhone || 'No phone saved'}</span>
            </span>

            <div className="inline-flex items-center gap-1">
              <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
              {customerAddress && !isEditingAddress ? (
                onSaveAddress ? (
                  <button
                    type="button"
                    onClick={() => {
                      setAddressDraft(customerAddress);
                      setIsEditingAddress(true);
                    }}
                    className="text-slate-700 hover:text-blue-700 underline-offset-2 hover:underline text-left cursor-pointer"
                  >
                    {customerAddress}
                  </button>
                ) : (
                  <span>{customerAddress}</span>
                )
              ) : !isEditingAddress && onSaveAddress ? (
                <button
                  type="button"
                  onClick={() => {
                    setAddressDraft('');
                    setIsEditingAddress(true);
                  }}
                  className="font-bold text-blue-600 hover:underline cursor-pointer"
                >
                  + Add Address
                </button>
              ) : !isEditingAddress ? (
                <span className="text-slate-400">No address saved</span>
              ) : null}
            </div>
          </div>

          {isEditingAddress && onSaveAddress && (
            <div className="flex items-center gap-2 pt-1">
              <input
                type="text"
                autoFocus
                value={addressDraft}
                onChange={e => setAddressDraft(e.target.value)}
                placeholder="Enter customer address..."
                className="flex-1 min-w-0 px-2.5 py-1.5 text-xs rounded-lg border border-blue-300 bg-white focus:outline-none focus:border-blue-600"
              />
              <button
                type="button"
                onClick={handleCommitAddress}
                className="px-2.5 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-bold cursor-pointer shrink-0"
              >
                Save
              </button>
              <button
                type="button"
                onClick={() => setIsEditingAddress(false)}
                className="px-2 py-1.5 rounded-lg text-xs font-bold text-slate-500 hover:bg-slate-100 cursor-pointer shrink-0"
              >
                Cancel
              </button>
            </div>
          )}
        </div>

        {/* 4. Random Entry Clean Card OR Mobile Auto-Fit Zoomable Table */}
        <div className="p-2.5 sm:p-3 space-y-3">
          {isRandomEntry ? (
            <div className="rounded-xl border border-emerald-200 bg-white overflow-hidden shadow-2xs">
              <div className="bg-emerald-50 border-b border-emerald-200 px-3 py-2 flex items-center justify-between gap-2">
                <span className="text-[10.5px] font-black uppercase tracking-wide text-emerald-900">
                  Random Entry (Sirf Party Ledger)
                </span>
                {billNo && (
                  <span className="font-mono text-[11px] font-black text-blue-700">
                    Bill No. {stripHashes(billNo)}
                  </span>
                )}
              </div>
              <div className="p-3 space-y-2.5 text-xs">
                <div className="flex items-start justify-between gap-3">
                  <span className="text-[10.5px] font-bold uppercase text-slate-500 shrink-0">Detail</span>
                  <span className="font-bold text-slate-900 text-right break-words">
                    {randomDetailText || detailsNote || 'Ledger Entry'}
                  </span>
                </div>
                {billNo && (
                  <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100">
                    <span className="text-[10.5px] font-bold uppercase text-slate-500 shrink-0">Bill / Slip No.</span>
                    <span className="font-mono font-black text-slate-800">{stripHashes(billNo)}</span>
                  </div>
                )}
                <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-200">
                  <span className="text-[11px] font-black uppercase text-slate-700 shrink-0">Amount</span>
                  <span
                    className={`font-mono font-black text-base tabular-nums ${
                      isCancelled ? 'text-rose-700 line-through' : 'text-blue-700'
                    }`}
                  >
                    {totalAmount < 0
                      ? `-${formatCurrency(Math.abs(totalAmount), currency)}`
                      : formatCurrency(totalAmount, currency)}
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2 px-0.5">
                <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                  Items ({items.length}) &bull; Pinch or double-tap to zoom
                </span>
                {Math.abs(zoomScale - 1) > 0.04 && (
                  <button
                    type="button"
                    onClick={() => setZoomScale(1)}
                    className="px-2 py-0.5 rounded-md bg-blue-100 text-blue-800 text-[10px] font-black cursor-pointer shrink-0"
                  >
                    Reset Zoom ({Math.round(zoomScale * 100)}%)
                  </button>
                )}
              </div>

              <div
                className={`rounded-xl border border-slate-200 bg-white shadow-2xs ${
                  zoomScale > 1.03 ? 'overflow-x-auto no-scrollbar touch-pan-x touch-pan-y' : 'overflow-x-hidden'
                }`}
              >
                <div
                  ref={zoomTargetRef}
                  onTouchStart={handleTableTouchStart}
                  onTouchMove={handleTableTouchMove}
                  onTouchEnd={handleTableTouchEnd}
                  className="w-full"
                >
                  <table className="w-full table-fixed text-left text-[11px] sm:text-[12px] border-collapse">
                    <thead className="bg-blue-50 border-b border-blue-200 text-blue-900 font-black uppercase text-[9.5px] sm:text-[10.5px]">
                      <tr>
                        <th className="py-2 px-2 w-[37%]">ITEM / SIZE</th>
                        <th className="py-2 px-1 text-right whitespace-nowrap w-[18%]">PAIRS</th>
                        <th className="py-2 px-1 text-right whitespace-nowrap w-[18%]">RATE</th>
                        <th className="py-2 px-2 text-right whitespace-nowrap w-[27%]">AMOUNT</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {items.length > 0 ? (
                        items.map((it, idx) => (
                          <tr
                            key={it.id || idx}
                            className={
                              isCancelled
                                ? 'opacity-60 line-through'
                                : it.isMinus
                                  ? 'bg-rose-50/70'
                                  : 'bg-white'
                            }
                          >
                            <td className="py-2 px-2 font-bold text-slate-900 break-words leading-snug align-top">
                              {preserveRawArticle ? it.article : formatGloveItemName(it.article)}
                              {it.subLabel && (
                                <span className="block text-[9.5px] font-mono font-normal text-slate-500 mt-0.5 break-words">
                                  {it.subLabel}
                                </span>
                              )}
                            </td>
                            <td className="py-2 px-1 text-right font-mono tabular-nums font-semibold text-slate-800 whitespace-nowrap text-[10.5px] sm:text-[12px] align-top">
                              {Number(it.qty || 0) > 0 ? `${Number(it.qty).toLocaleString()} Pr` : '0 Pr'}
                            </td>
                            <td className="py-2 px-1 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap text-[10.5px] sm:text-[12px] align-top">
                              {it.rate > 0 ? formatCurrency(it.rate, currency) : '-'}
                            </td>
                            <td className={`py-2 px-2 text-right font-mono tabular-nums font-black whitespace-nowrap text-[10.5px] sm:text-[12px] align-top ${it.isMinus ? 'text-rose-700' : 'text-slate-900'}`}>
                              {it.isMinus
                                ? `- ${formatCurrency(Math.abs(Number(it.amount) || 0), currency)}`
                                : formatCurrency(Number(it.amount) || 0, currency)}
                            </td>
                          </tr>
                        ))
                      ) : (
                        <tr className="bg-white">
                          <td className="py-2.5 px-2 font-bold text-slate-500 break-words leading-snug align-top">
                            {attachments && attachments.length > 0
                              ? 'Attachment-only Bill (PDF / Picture attached)'
                              : detailsNote || 'Bill Entry'}
                          </td>
                          <td className="py-2.5 px-1 text-right font-mono tabular-nums text-slate-400 align-top">-</td>
                          <td className="py-2.5 px-1 text-right font-mono tabular-nums text-slate-400 align-top">-</td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums font-black text-slate-900 whitespace-nowrap align-top">
                            {totalAmount < 0
                              ? `-${formatCurrency(Math.abs(totalAmount), currency)}`
                              : formatCurrency(totalAmount, currency)}
                          </td>
                        </tr>
                      )}
                    </tbody>
                    <tfoot className={`border-t-2 font-black ${isCancelled ? 'bg-rose-50 border-rose-200' : 'bg-blue-50 border-blue-200'}`}>
                      <tr>
                        <td className="py-2 px-2 text-slate-900 break-words text-[10.5px] sm:text-[12px]">
                          {adjustments && adjustments.length > 0 ? 'Total Gloves' : 'Total'}
                        </td>
                        <td className="py-2 px-1 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap text-[10.5px] sm:text-[12px]">
                          {isCancelled ? '0 Pr' : `${Number(totalQty || 0).toLocaleString()} Pr`}
                        </td>
                        <td className="py-2 px-1 whitespace-nowrap" />
                        <td className={`py-2 px-2 text-right font-mono tabular-nums text-[11px] sm:text-[13px] whitespace-nowrap ${isCancelled ? 'text-rose-700' : 'text-blue-700'}`}>
                          {isCancelled
                            ? formatCurrency(0, currency)
                            : (() => {
                                const gAmt = adjustments && adjustments.length > 0 ? (glovesAmount ?? totalAmount) : totalAmount;
                                return gAmt < 0
                                  ? `-${formatCurrency(Math.abs(gAmt), currency)}`
                                  : formatCurrency(gAmt, currency);
                              })()}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            </>
          )}

          {adjustments && adjustments.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-2xs">
              <div className="bg-slate-100 px-3 py-2 border-b border-slate-200 text-[10px] font-black uppercase tracking-wider text-slate-700 break-words">
                Additional Adjustments (Expense / Freight / Deductions)
              </div>
              <div className="divide-y divide-slate-100">
                {adjustments.map((adj, idx) => {
                  const isMinus = adj.sign === 'minus';
                  const qtySizeText = [
                    adj.qty ? `Qty: ${Number(adj.qty).toLocaleString()}` : '',
                    adj.size ? adj.size : ''
                  ]
                    .filter(Boolean)
                    .join(' • ');
                  return (
                    <div
                      key={adj.id || idx}
                      className={`px-3 py-2.5 flex items-start justify-between gap-2 text-xs min-w-0 ${
                        isMinus ? 'bg-rose-50/70' : 'bg-emerald-50/35'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-800 text-[9.5px] font-black uppercase">
                            {adj.category}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[9.5px] font-black uppercase ${
                              isMinus ? 'bg-rose-600 text-white' : 'bg-emerald-600 text-white'
                            }`}
                          >
                            {isMinus ? '- MINUS' : '+ PLUS'}
                          </span>
                        </div>
                        <div className="font-bold text-slate-900 mt-1 break-words">{adj.description}</div>
                        {qtySizeText && <div className="text-[10.5px] font-mono text-slate-500 mt-0.5 break-words">{qtySizeText}</div>}
                      </div>
                      <div className={`shrink-0 font-mono tabular-nums font-black whitespace-nowrap text-[11px] ${isMinus ? 'text-rose-700' : 'text-emerald-700'}`}>
                        {isMinus ? '-' : '+'} {formatCurrency(Math.abs(Number(adj.amount) || 0), currency)}
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="bg-slate-50 border-t border-slate-200 p-3 space-y-1 text-[11px] sm:text-xs font-mono">
                {Math.abs(glovesAmount ?? 0) >= 0.005 && (
                  <div className="flex items-center justify-between gap-2 text-slate-700 font-bold">
                    <span className="min-w-0 break-words">Total Gloves Amount</span>
                    <span className="shrink-0 tabular-nums font-black text-slate-900 whitespace-nowrap">{formatCurrency(glovesAmount ?? 0, currency)}</span>
                  </div>
                )}
                {totalExpensePlus > 0 && (
                  <div className="flex items-center justify-between gap-2 text-emerald-700 font-bold">
                    <span className="min-w-0 break-words">+ Total Expenses</span>
                    <span className="shrink-0 tabular-nums font-black whitespace-nowrap">+ {formatCurrency(totalExpensePlus, currency)}</span>
                  </div>
                )}
                {totalFreightPlus > 0 && (
                  <div className="flex items-center justify-between gap-2 text-emerald-700 font-bold">
                    <span className="min-w-0 break-words">+ Total Freight</span>
                    <span className="shrink-0 tabular-nums font-black whitespace-nowrap">+ {formatCurrency(totalFreightPlus, currency)}</span>
                  </div>
                )}
                {totalOtherPlus > 0 && (
                  <div className="flex items-center justify-between gap-2 text-emerald-700 font-bold">
                    <span className="min-w-0 break-words">+ Total Tax / Other</span>
                    <span className="shrink-0 tabular-nums font-black whitespace-nowrap">+ {formatCurrency(totalOtherPlus, currency)}</span>
                  </div>
                )}
                {totalAdjustmentsMinus > 0 && (
                  <div className="flex items-center justify-between gap-2 text-rose-700 font-bold">
                    <span className="min-w-0 break-words">- Total Minus</span>
                    <span className="shrink-0 tabular-nums font-black whitespace-nowrap">- {formatCurrency(totalAdjustmentsMinus, currency)}</span>
                  </div>
                )}
                <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-300 text-xs sm:text-sm font-black text-blue-700">
                  <span className="min-w-0 break-words">= TOTAL BALANCE</span>
                  <span className="shrink-0 tabular-nums whitespace-nowrap">
                    {isCancelled
                      ? formatCurrency(0, currency)
                      : totalAmount < 0
                        ? `-${formatCurrency(Math.abs(totalAmount), currency)}`
                        : formatCurrency(totalAmount, currency)}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Details / Paid / Remaining Box */}
          {(detailsNote || (!isCancelled && (paidAmount || 0) > 0)) && (
            <div className="rounded-xl bg-white border border-slate-200 p-3 text-xs space-y-1.5">
              {detailsNote && (
                <div className="text-slate-600">
                  <span className="font-bold text-slate-800">Details: </span>
                  {preserveRawArticle ? detailsNote : formatGloveItemName(detailsNote)}
                </div>
              )}
              {!isCancelled && (paidAmount || 0) > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100">
                  <span className="font-bold text-emerald-700">
                    Paid: {formatCurrency(paidAmount || 0, currency)}
                  </span>
                  <span className="font-black text-rose-600">
                    Remaining: {formatCurrency(remainingAmount ?? Math.max(0, totalAmount - (paidAmount || 0)), currency)}
                  </span>
                </div>
              )}
            </div>
          )}

          {extraSummaryNode}

          {attachments && attachments.length > 0 && (
            <BillAttachmentsViewer
              attachments={attachments}
              billLabel={billNo ? `Bill ${billNo}` : 'Bill Attachments (PDF / Pictures)'}
            />
          )}

          {/* 5. Full-Width Stacked [ Edit Entry ] & [ Delete Entry ] Below Table */}
          {(onEdit && !isCancelled) || onDelete ? (
            <div className="space-y-2 pt-1">
              {onEdit && !isCancelled && (
                <button
                  type="button"
                  onClick={onEdit}
                  className="w-full py-2.5 px-4 rounded-xl border border-blue-200 bg-white hover:bg-blue-50 text-blue-700 text-xs font-black flex items-center justify-center gap-2 shadow-2xs cursor-pointer transition"
                >
                  <Edit className="w-4 h-4" />
                  <span>Edit Entry</span>
                </button>
              )}
              {onDelete && (
                <button
                  type="button"
                  onClick={onDelete}
                  className="w-full py-2.5 px-4 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-black flex items-center justify-center gap-2 shadow-2xs cursor-pointer transition"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Delete Entry</span>
                </button>
              )}
            </div>
          ) : null}

          {/* 6. Big Prominent Full-Width [ PREVIEW ] Button Above Bottom Bar */}
          <button
            type="button"
            onClick={onPreview || onPdf}
            className="w-full py-3 px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-black tracking-wide flex items-center justify-center gap-2 shadow-sm cursor-pointer transition"
          >
            <Eye className="w-4 h-4" />
            <span>PREVIEW</span>
          </button>
        </div>
      </div>

      {/* 7. Bottom Fixed 1-Line 5-Action Bar: [ Share ] [ Favorite ] [ Edit ] [ Delete ] [ More ] */}
      <div className="shrink-0 bg-white border-t border-slate-200 px-1 py-1.5 grid grid-cols-5 items-center">
        <button
          type="button"
          onClick={onShare}
          className="py-1.5 flex flex-col items-center justify-center gap-0.5 text-slate-700 hover:text-blue-700 cursor-pointer"
        >
          <Share2 className="w-4 h-4" />
          <span className="text-[10px] font-bold">Share</span>
        </button>

        <button
          type="button"
          onClick={toggleFavorite}
          className={`py-1.5 flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
            isFavorite ? 'text-amber-500' : 'text-slate-700 hover:text-amber-500'
          }`}
        >
          <Star className={`w-4 h-4 ${isFavorite ? 'fill-amber-400 text-amber-500' : ''}`} />
          <span className="text-[10px] font-bold">Favorite</span>
        </button>

        <button
          type="button"
          disabled={!onEdit || isCancelled}
          onClick={() => onEdit && !isCancelled && onEdit()}
          className="py-1.5 flex flex-col items-center justify-center gap-0.5 text-slate-700 hover:text-blue-700 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
        >
          <Edit className="w-4 h-4" />
          <span className="text-[10px] font-bold">Edit</span>
        </button>

        <button
          type="button"
          disabled={!onDelete}
          onClick={() => onDelete && onDelete()}
          className="py-1.5 flex flex-col items-center justify-center gap-0.5 text-rose-600 hover:text-rose-700 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
        >
          <Trash2 className="w-4 h-4" />
          <span className="text-[10px] font-bold">Delete</span>
        </button>

        <button
          type="button"
          onClick={() => setIsMoreOpen(true)}
          className="py-1.5 flex flex-col items-center justify-center gap-0.5 text-slate-700 hover:text-blue-700 cursor-pointer"
        >
          <MoreHorizontal className="w-4 h-4" />
          <span className="text-[10px] font-bold">More</span>
        </button>
      </div>

      {/* Bottom Sheet for [ More ] */}
      {isMoreOpen && (
        <div
          onClick={() => setIsMoreOpen(false)}
          className="fixed inset-0 z-[95] bg-slate-900/50 backdrop-blur-2xs flex items-end justify-center"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="w-full max-w-md bg-white rounded-t-2xl border-t border-slate-200 p-4 space-y-2 shadow-2xl"
          >
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <span className="text-xs font-black uppercase tracking-wide text-slate-700">
                Bill # {billNo} Options
              </span>
              <button
                type="button"
                onClick={() => setIsMoreOpen(false)}
                className="p-1 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5 max-h-[55vh] overflow-y-auto">
              <button
                type="button"
                onClick={() => {
                  setIsMoreOpen(false);
                  onPdf();
                }}
                className="w-full px-3.5 py-2.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-800 text-xs font-black text-left cursor-pointer"
              >
                Download / View Bill PDF
              </button>
              {moreActions.map(act => (
                <button
                  key={act.id}
                  type="button"
                  onClick={() => {
                    setIsMoreOpen(false);
                    act.onClick();
                  }}
                  className={`w-full px-3.5 py-2.5 rounded-xl text-xs font-bold text-left cursor-pointer transition ${
                    act.tone === 'danger'
                      ? 'bg-rose-50 hover:bg-rose-100 text-rose-700'
                      : act.tone === 'warning'
                        ? 'bg-amber-50 hover:bg-amber-100 text-amber-800'
                        : act.tone === 'primary'
                          ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800'
                          : 'bg-slate-50 hover:bg-slate-100 text-slate-800'
                  }`}
                >
                  {act.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
