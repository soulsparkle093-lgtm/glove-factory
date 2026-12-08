import React, { useMemo } from 'react';
import { ArrowRightLeft, FileText } from 'lucide-react';
import { useFactory } from '../../context/FactoryContext';
import { DragScrollDiv } from '../../hooks/useDragToScroll';
import { computeOrderBillSummary, doesBillBelongToOrder } from '../../utils/orderBillCalculations';
import { getOrderDeliveryBreakdown } from '../../utils/deliveryCalculations';

interface OrderSummaryRow {
  key: string;
  article: string;
  size: string;
  rawCutting: number;
  cutting: number;
  totalOrder: number;
  delivered: number;
  transferredFromSources: string[];
}

interface OrderHistoryDetailReportProps {
  orderId: string;
  articleName: string;
  totalOrder: number;
  onOpenBillsModal?: (article?: string) => void;
  onOpenBillDetail?: (billId: string) => void;
  onTransferBalanceRow?: (row: {
    article: string;
    size: string;
    ordered: number;
    delivered: number;
    availableBalance: number;
  }) => void;
  onTransferExtraRow?: (row: {
    article: string;
    size: string;
    availableExtra: number;
  }) => void;
  onTransferCuttingStockRow?: (row: {
    article: string;
    size: string;
    cuttingReceived: number;
    delivered: number;
    availableStock: number;
  }) => void;
  isOrderClosed?: boolean;
  onExportSummaryPdf?: () => void;
}

const normalize = (value: string): string => value.trim().toLocaleLowerCase();
const normalizeSize = (value: string): string =>
  value.trim().replace(/^size\s*/i, '').trim().toLocaleLowerCase();

const formatSize = (value: string): string => {
  return value.trim() || '-';
};

export const OrderHistoryDetailReport: React.FC<OrderHistoryDetailReportProps> = ({
  orderId,
  articleName,
  totalOrder,
  onOpenBillsModal,
  onOpenBillDetail,
  onTransferBalanceRow,
  onTransferExtraRow,
  onTransferCuttingStockRow,
  isOrderClosed = false,
  onExportSummaryPdf
}) => {
  const {
    orders,
    cuttingTransactions,
    cuttingEntries,
    cuttings,
    deletedCuttingIdsList = [],
    deletedDeliveryIdsList = [],
    deliveryHistory,
    orderDispatchHistory,
    extraCuttingTransfers = [],
    cuttingStockTransfers = [],
    extraCuttingSales = [],
    exportBills = [],
    balanceTransfers = []
  } = useFactory();
  const order = orders.find(item => item.id === orderId);

  const rows = useMemo(() => {
    const groups = new Map<string, OrderSummaryRow>();
    const getGroup = (articleValue: string, sizeValue: string): OrderSummaryRow => {
      const rawArt = (articleValue || '').trim();
      const article =
        rawArt && !rawArt.includes(',')
          ? rawArt
          : articleName && !articleName.includes(',')
            ? articleName
            : 'Article';
      const size = formatSize(sizeValue);
      const key = `${normalize(article)}___${normalizeSize(size)}`;
      const existing = groups.get(key);
      if (existing) return existing;
      const created: OrderSummaryRow = {
        key,
        article,
        size,
        rawCutting: 0,
        cutting: 0,
        totalOrder: 0,
        delivered: 0,
        transferredFromSources: []
      };
      groups.set(key, created);
      return created;
    };

    // 1. Seed strictly from customer order items and their sizes
    (order?.items || []).forEach(item => {
      const art = item.title || item.gloveType || item.article || 'Article';
      if (item.customSizes && item.customSizes.length > 0) {
        item.customSizes
          .filter(cs => Number(cs.quantity) > 0 || (cs.size && cs.size.trim().length > 0))
          .forEach(cs => {
            getGroup(art, cs.size || '-').totalOrder += Number(cs.quantity) || 0;
          });
      } else {
        const sizes = Object.entries(item.sizes || {}).filter(([, quantity]) => Number(quantity) > 0);
        if (sizes.length) {
          sizes.forEach(([size, quantity]) => {
            getGroup(art, size).totalOrder += Number(quantity) || 0;
          });
        } else {
          const quantity = Number(item.originalQty) || Number(item.totalPairs) || Number(item.qty) || 0;
          getGroup(art, item.size || '-').totalOrder += quantity;
        }
      }
    });

    (order?.cuttingArticleSizes || []).forEach(item => getGroup(item.article, item.size));

    // 2. DEDUPLICATED CUTTING RECEIVED (NO DOUBLE COUNTING)
    const deletedEntryIds = new Set<string>([
      ...deletedCuttingIdsList,
      ...cuttingEntries.filter(e => e.isDeleted).map(e => e.id)
    ]);
    const dedupedCuttingById = new Map<
      string,
      {
        id: string;
        type: 'GIVE' | 'RECEIVE' | 'RETURN';
        article: string;
        size: string;
        qty: number;
        transferredFromOrderNo?: string;
      }
    >();

    const orderCustNorm = normalize(order?.customerName || '');
    cuttingEntries.forEach(entry => {
      if (entry.isDeleted || entry.isDirectStock || entry.hideInOrder || deletedEntryIds.has(entry.id)) return;
      const eCustNorm = normalize(entry.customerName || '');
      const matchesOrder =
        entry.orderId
          ? entry.orderId === orderId
          : (Boolean(order?.orderNo && entry.orderNo === order.orderNo) && (!eCustNorm || !orderCustNorm || eCustNorm === orderCustNorm));
      if (!matchesOrder) return;
      if (entry.type !== 'RECEIVE' && entry.type !== 'RETURN') return;
      const art = (entry.articleTitle || entry.article || '').trim();
      if (!art || art.includes(',')) return;
      const qtyVal = Math.abs(Number(entry.pairs ?? entry.totalQty ?? entry.quantity ?? 0));
      if (qtyVal <= 0) return;
      if (!dedupedCuttingById.has(entry.id)) {
        dedupedCuttingById.set(entry.id, {
          id: entry.id,
          type: entry.type,
          article: art,
          size: entry.sizeName || entry.size || '-',
          qty: qtyVal,
          transferredFromOrderNo: entry.isExtraTransferCredit
            ? entry.transferredFromOrderNo || entry.cutterName
            : undefined
        });
      }
    });

    cuttingTransactions.forEach(tx => {
      if (
        tx.isDeleted ||
        tx.isDirectStock ||
        tx.hideInOrder ||
        deletedEntryIds.has(tx.id) ||
        dedupedCuttingById.has(tx.id)
      )
        return;
      const txCustNorm = normalize(tx.customerName || '');
      const matchesOrder =
        tx.orderId
          ? tx.orderId === orderId
          : (Boolean(order?.orderNo && tx.orderNo === order.orderNo) && (!txCustNorm || !orderCustNorm || txCustNorm === orderCustNorm));
      if (!matchesOrder) return;
      if (tx.type !== 'RECEIVE' && tx.type !== 'RETURN') return;
      const art = (tx.articleTitle || tx.article || '').trim();
      if (!art || art.includes(',')) return;
      const qtyVal = Math.abs(Number(tx.totalQty ?? tx.qty ?? 0));
      if (qtyVal <= 0) return;
      dedupedCuttingById.set(tx.id, {
        id: tx.id,
        type: tx.type,
        article: art,
        size: tx.sizeName || tx.size || '-',
        qty: qtyVal,
        transferredFromOrderNo: tx.isExtraTransferCredit ? tx.transferredFromOrderNo : undefined
      });
    });

    if (dedupedCuttingById.size === 0) {
      cuttings
        .filter(
          cutting => {
            if ((cutting as any).isDeleted || cutting.status !== 'Received' || deletedEntryIds.has(cutting.id)) return false;
            if (cutting.orderId) return cutting.orderId === orderId;
            if (!order?.orderNo || cutting.orderNo !== order.orderNo) return false;
            const cCustNorm = normalize((cutting as any).customerName || '');
            return !cCustNorm || !orderCustNorm || cCustNorm === orderCustNorm;
          }
        )
        .forEach(cutting => {
          const art = (cutting.gloveType || (cutting as any).article || '').trim();
          if (!art || art.includes(',')) return;
          const qtyVal = Math.abs(Number(cutting.qty) || 0);
          if (qtyVal <= 0 || dedupedCuttingById.has(cutting.id)) return;
          dedupedCuttingById.set(cutting.id, {
            id: cutting.id,
            type: 'RECEIVE',
            article: art,
            size: cutting.size || '-',
            qty: qtyVal
          });
        });
    }

    dedupedCuttingById.forEach(entry => {
      const group = getGroup(entry.article, entry.size);
      if (entry.type === 'RECEIVE') {
        group.rawCutting += entry.qty;
        if (
          entry.transferredFromOrderNo &&
          !group.transferredFromSources.includes(entry.transferredFromOrderNo)
        ) {
          group.transferredFromSources.push(entry.transferredFromOrderNo);
        }
      } else if (entry.type === 'RETURN') {
        group.rawCutting -= entry.qty;
      }
    });

    groups.forEach(group => {
      const transferredOut = extraCuttingTransfers
        .filter(
          t =>
            t.sourceOrderId === orderId &&
            normalize(t.article) === normalize(group.article) &&
            normalizeSize(t.size) === normalizeSize(group.size)
        )
        .reduce((s, t) => s + (Number((t as any).qty ?? (t as any).transferQty) || 0), 0);
      const cuttingStockOut = cuttingStockTransfers
        .filter(
          t =>
            t.sourceOrderId === orderId &&
            normalize(t.sourceArticle) === normalize(group.article) &&
            normalizeSize(t.sourceSize) === normalizeSize(group.size)
        )
        .reduce((s, t) => s + (Number(t.qty) || 0), 0);
      group.cutting = Math.max(0, group.rawCutting - transferredOut - cuttingStockOut);
    });

    // 3. Deliveries (Single Source of Truth: deduplicated Net Delivered = Gross - Return Inward, no Size-10 guessing)
    if (order) {
      const breakdown = getOrderDeliveryBreakdown({
        order,
        deliveryHistory,
        orderDispatchHistory,
        deletedDeliveryIds: deletedDeliveryIdsList
      });
      breakdown.entries.forEach(entry => {
        const sign = entry.entryType === 'return_inward' ? -1 : 1;
        const sz = entry.hasExplicitSize ? entry.size : '-';
        const grp = getGroup(entry.article, sz);
        grp.delivered = Math.max(0, grp.delivered + sign * entry.qty);
      });
    }

    if (groups.size === 0 && totalOrder) {
      getGroup(articleName || 'Article', '-').totalOrder = totalOrder;
    }

    const allRows = [...groups.values()];

    const filteredRows = allRows.filter(row => {
      const cleanSize = row.size.trim().toLowerCase();
      const isPhantom = cleanSize === '-' || cleanSize === 'matrix' || cleanSize === 'unspecified';
      if (!isPhantom) return true;
      const siblingsWithRealSizes = allRows.filter(
        r =>
          normalize(r.article) === normalize(row.article) &&
          r.size.trim().toLowerCase() !== '-' &&
          r.size.trim().toLowerCase() !== 'matrix' &&
          r.size.trim().toLowerCase() !== 'unspecified'
      );
      if (siblingsWithRealSizes.length > 0) {
        if (row.totalOrder === 0 && row.delivered === 0 && row.cutting === 0) return false;
      }
      return true;
    });

    return filteredRows.sort((a, b) => {
      const artCmp = a.article.localeCompare(b.article);
      if (artCmp !== 0) return artCmp;
      const numA = parseFloat(a.size);
      const numB = parseFloat(b.size);
      if (!isNaN(numA) && !isNaN(numB)) return numA - numB;
      return a.size.localeCompare(b.size, undefined, { numeric: true });
    });
  }, [
    articleName,
    cuttingEntries,
    cuttingTransactions,
    cuttings,
    deletedCuttingIdsList,
    deletedDeliveryIdsList,
    deliveryHistory,
    extraCuttingTransfers,
    cuttingStockTransfers,
    order,
    orderDispatchHistory,
    orderId,
    totalOrder
  ]);

  // Formula 2: Extra Cutting = max(0, Cutting Received - Ordered Qty)
  const computeDisplayExtraCutting = (row: OrderSummaryRow) =>
    Math.max(0, row.cutting - row.totalOrder);

  // Transferable stock remaining in Section D (Raw Extra - Extra Delivered - Transferred - Sold)
  const computeTransferableExtra = (row: OrderSummaryRow) => {
    const rawExtra = Math.max(0, row.rawCutting - row.totalOrder);
    const extraDelivered = Math.max(0, row.delivered - row.totalOrder);
    const transferredOut = extraCuttingTransfers
      .filter(
        t =>
          t.sourceOrderId === orderId &&
          normalize(t.article) === normalize(row.article) &&
          normalizeSize(t.size) === normalizeSize(row.size)
      )
      .reduce((s, t) => s + (Number((t as any).qty ?? (t as any).transferQty) || 0), 0);
    const soldOut = extraCuttingSales
      .filter(
        sale =>
          sale.sourceOrderId === orderId &&
          normalize(sale.article) === normalize(row.article) &&
          normalizeSize(sale.size) === normalizeSize(row.size)
      )
      .reduce((s, sale) => s + (Number(sale.qty) || 0), 0);
    return Math.max(0, rawExtra - extraDelivered - transferredOut - soldOut);
  };

  // Linked Export Bills & Synchronized Size-wise Bill Calculation
  const orderExportBills = useMemo(() => {
    if (!order) return [];
    return exportBills
      .filter(b => doesBillBelongToOrder(b, order))
      .sort((a, b) => (b.date || b.createdAt || '').localeCompare(a.date || a.createdAt || ''));
  }, [exportBills, order]);

  const billSummary = useMemo(() => {
    const orderedSum = rows.reduce((s, r) => s + r.totalOrder, 0);
    const deliveredSum = rows.reduce((s, r) => s + r.delivered, 0);
    return computeOrderBillSummary({
      orderExportBills,
      sizeCatalog: rows.map(r => ({
        article: r.article,
        size: r.size,
        ordered: r.totalOrder,
        delivered: r.delivered
      })),
      validOrderItems: (order?.items || []).filter(
        item => (Number(item.totalPairs) || Number(item.qty) || Number(item.originalQty) || 0) >= 0
      ),
      totalOriginalPairs: orderedSum,
      totalDeliveredPairs: deliveredSum
    });
  }, [orderExportBills, rows, order?.items]);

  const billRowLookup = useMemo(() => {
    const m = new Map<string, (typeof billSummary.sizeRows)[number]>();
    billSummary.sizeRows.forEach(sr => m.set(sr.key, sr));
    return m;
  }, [billSummary.sizeRows]);

  const outgoingBalanceTransfers = useMemo(
    () => balanceTransfers.filter(bt => bt.sourceOrderId === orderId),
    [balanceTransfers, orderId]
  );

  // Group by Article with sizes below it
  const groupedArticles = useMemo(() => {
    const articleMap = new Map<string, OrderSummaryRow[]>();
    rows.forEach(r => {
      const art = r.article || 'Article';
      if (!articleMap.has(art)) articleMap.set(art, []);
      articleMap.get(art)!.push(r);
    });
    return Array.from(articleMap.entries()).map(([artName, sizeRows]) => {
      const sortedSizes = [...sizeRows].sort((a, b) => {
        const numA = parseFloat(a.size);
        const numB = parseFloat(b.size);
        if (!isNaN(numA) && !isNaN(numB)) return numA - numB;
        return a.size.localeCompare(b.size, undefined, { numeric: true });
      });
      const artTotalOrder = sortedSizes.reduce((sum, r) => sum + r.totalOrder, 0);
      const artCutting = sortedSizes.reduce((sum, r) => sum + r.cutting, 0);
      const artDelivered = sortedSizes.reduce((sum, r) => sum + r.delivered, 0);
      const artCuttingStock = sortedSizes.reduce((sum, r) => sum + Math.max(0, r.cutting - r.delivered), 0);
      const artExtra = sortedSizes.reduce((sum, r) => sum + computeDisplayExtraCutting(r), 0);
      const artBalance = artTotalOrder - artDelivered;
      return {
        article: artName,
        sizeRows: sortedSizes,
        totalOrder: artTotalOrder,
        cutting: artCutting,
        delivered: artDelivered,
        cuttingStock: artCuttingStock,
        balance: artBalance,
        extraCutting: artExtra
      };
    });
  }, [rows]);

  // Formula 4: Grand Total = Exact Sum of All Size Rows
  const totals = groupedArticles.reduce(
    (summary, group) => ({
      cutting: summary.cutting + group.cutting,
      totalOrder: summary.totalOrder + group.totalOrder,
      delivered: summary.delivered + group.delivered,
      cuttingStock: summary.cuttingStock + group.cuttingStock,
      extraCutting: summary.extraCutting + group.extraCutting
    }),
    { cutting: 0, totalOrder: 0, delivered: 0, cuttingStock: 0, extraCutting: 0 }
  );

  const grandOrderBalance = totals.totalOrder - totals.delivered;
  const grandCuttingDone = totals.totalOrder > 0 && totals.cutting >= totals.totalOrder;
  const isOrderCompleted =
    order?.status === 'Completed' ||
    (totals.totalOrder > 0 && totals.delivered >= totals.totalOrder && grandCuttingDone);

  const formatBalanceBillAmount = (amountVal: number) => {
    if (!amountVal) return '';
    return amountVal < 0
      ? ` • -Rs. ${Math.abs(amountVal).toLocaleString()}`
      : ` • Rs. ${amountVal.toLocaleString()}`;
  };

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <header className="border-b border-slate-200 px-4 py-4 sm:px-5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-black text-slate-900">
                Customer Order: {order?.orderNo || orderId}{' '}
                <span className="font-medium text-slate-500">
                  {articleName ? `· Article: ${articleName}` : ''}
                </span>
              </h2>
              <span
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                  isOrderCompleted
                    ? 'border-emerald-300 bg-emerald-100 text-emerald-800'
                    : grandCuttingDone
                      ? 'border-amber-300 bg-amber-100 text-amber-900'
                      : 'border-slate-300 bg-slate-100 text-slate-700'
                }`}
              >
                {isOrderCompleted ? 'Completed' : grandCuttingDone ? 'Cutting Done' : 'In Progress'}
              </span>
              {totals.extraCutting > 0 && (
                <span className="rounded-md border border-emerald-300 bg-emerald-100 px-2.5 py-0.5 font-mono text-[11px] font-black text-emerald-800">
                  Extra Cutting: {totals.extraCutting.toLocaleString()} Pairs
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Article-wise &amp; size-wise cutting, delivery, and billing status. Click BILL column to view linked invoices.
            </p>
          </div>
          {onExportSummaryPdf && (
            <button
              type="button"
              onClick={onExportSummaryPdf}
              className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 px-3 py-1.5 text-xs font-bold text-blue-800 shadow-2xs cursor-pointer self-start sm:self-center shrink-0"
            >
              <FileText className="w-3.5 h-3.5 text-blue-600" />
              <span>PDF - Summary</span>
            </button>
          )}
        </div>
      </header>

      {/* Mobile Card List (<= 768px) */}
      <div className="erp-mobile-only divide-y divide-slate-200 bg-white">
        {groupedArticles.length === 0 ? (
          <div className="px-4 py-8 text-center text-sm text-slate-500">
            No order summary details are available yet.
          </div>
        ) : (
          <>
            {groupedArticles.map(group => {
              const groupBilled = group.sizeRows.reduce((s, r) => s + (billRowLookup.get(r.key)?.billedQty || 0), 0);
              const groupRemainingBill = group.sizeRows.reduce((s, r) => {
                const br = billRowLookup.get(r.key);
                return s + (br?.pendingBillQty ?? Math.max(0, r.delivered - (br?.billedQty || 0)));
              }, 0);
              return (
                <React.Fragment key={group.article}>
                  {group.sizeRows.map(row => {
                    const extraCutting = computeDisplayExtraCutting(row);
                    const transferableExtra = computeTransferableExtra(row);
                    const orderBalance = row.totalOrder - row.delivered;
                    const billRow = billRowLookup.get(row.key);
                    const billedQty = billRow?.billedQty || 0;
                    const pendingBillQty = billRow?.pendingBillQty ?? Math.max(0, row.delivered - billedQty);
                    const rowBalTransfers = outgoingBalanceTransfers.filter(
                      bt =>
                        normalize(bt.sourceArticle) === normalize(row.article) &&
                        normalizeSize(bt.sourceSize) === normalizeSize(row.size)
                    );

                    return (
                      <div key={row.key} className="p-3.5 bg-white space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-[14px] font-bold text-slate-900 erp-wrap-text">
                              {row.article}
                            </div>
                            <div className="text-[11px] font-mono font-semibold text-slate-500 mt-0.5">
                              Size {row.size}
                            </div>
                            {rowBalTransfers.map(bt => (
                              <div
                                key={bt.id}
                                className="mt-1 text-[10px] font-bold text-blue-700 font-mono"
                              >
                                Transferred: {bt.qty.toLocaleString()} Pairs &rarr; #{bt.targetOrderNo} - {bt.targetCustomerName}
                              </div>
                            ))}
                            {row.transferredFromSources.length > 0 && (
                              <div className="flex flex-wrap gap-1 mt-1">
                                {row.transferredFromSources.map(src => (
                                  <span
                                    key={src}
                                    className="inline-flex items-center rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] font-bold text-slate-700"
                                  >
                                    {src.startsWith('From Extra Cutting') ? src : `From Extra Cutting - ${src}`}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                          <div className="text-right shrink-0">
                            <div className="text-[11px] text-slate-500">Ordered</div>
                            <div className="text-[15px] font-bold font-mono tabular-nums text-black">
                              {row.totalOrder.toLocaleString()}
                            </div>
                          </div>
                        </div>

                        <div className="grid grid-cols-3 gap-2 pt-1 text-xs">
                          <div>
                            <span className="text-[11px] text-slate-500 block">Cutting Rec.</span>
                            <span className="font-mono font-bold text-black block">{row.cutting.toLocaleString()}</span>
                            {row.totalOrder - row.cutting > 0 ? (
                              <span className="text-[11px] font-mono font-bold text-red-600 block">
                                Rem: {(row.totalOrder - row.cutting).toLocaleString()}
                              </span>
                            ) : (
                              <span className="text-[11px] font-bold text-emerald-600 block">
                                Complete
                              </span>
                            )}
                            {extraCutting > 0 && (
                              <span className="text-[10px] font-bold text-emerald-700 block">
                                Extra Cut: {extraCutting.toLocaleString()}
                              </span>
                            )}
                            {transferableExtra > 0 && onTransferExtraRow && (
                              <button
                                type="button"
                                onClick={() =>
                                  onTransferExtraRow({
                                    article: row.article,
                                    size: row.size,
                                    availableExtra: transferableExtra
                                  })
                                }
                                className="mt-1 inline-flex items-center gap-1 rounded bg-orange-600 px-1.5 py-0.5 text-[10px] font-bold text-white cursor-pointer"
                              >
                                <ArrowRightLeft className="w-2.5 h-2.5" />
                                <span>Transfer Extra ({transferableExtra})</span>
                              </button>
                            )}
                          </div>

                          <div className="text-center">
                            <span className="text-[11px] text-slate-500 block">Delivered</span>
                            <span className="font-mono font-bold text-black block">
                              {row.delivered.toLocaleString()}
                            </span>
                            {orderBalance > 0 ? (
                              <span className="text-[11px] font-mono font-bold text-red-600 block">
                                Rem: {orderBalance.toLocaleString()}
                              </span>
                            ) : (
                              <span className="text-[11px] font-bold text-emerald-600 block">
                                Complete
                              </span>
                            )}
                            {orderBalance < 0 && (
                              <span className="text-[10px] font-mono font-bold text-rose-600 block">
                                -{Math.abs(orderBalance).toLocaleString()} (Extra Delivered)
                              </span>
                            )}
                            <div className="mt-1 pt-1 border-t border-slate-100">
                              <span className="text-[10px] text-slate-500 block">Cutting Stock</span>
                              {(() => {
                                const cuttingStock = Math.max(0, row.cutting - row.delivered);
                                return (
                                  <>
                                    <span className={`font-mono font-black block ${cuttingStock > 0 ? 'text-emerald-700' : 'text-slate-400'}`}>
                                      {cuttingStock > 0 ? `${cuttingStock.toLocaleString()} Pairs` : '0'}
                                    </span>
                                    {cuttingStock > 0 && !isOrderClosed && onTransferCuttingStockRow && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          onTransferCuttingStockRow({
                                            article: row.article,
                                            size: row.size,
                                            cuttingReceived: row.cutting,
                                            delivered: row.delivered,
                                            availableStock: cuttingStock
                                          })
                                        }
                                        className="mt-1 inline-flex items-center gap-1 rounded bg-emerald-600 hover:bg-emerald-700 px-1.5 py-0.5 text-[10px] font-bold text-white cursor-pointer"
                                      >
                                        <ArrowRightLeft className="w-2.5 h-2.5" />
                                        <span>Transfer Stock</span>
                                      </button>
                                    )}
                                  </>
                                );
                              })()}
                            </div>
                          </div>

                          <div className="text-right">
                            <span className="text-[11px] text-slate-500 block">BILL</span>
                            <div className="text-right font-mono space-y-0.5">
                              {(billRow?.billEntries && billRow.billEntries.length > 0) ? (
                                billRow.billEntries.map((be, biIdx) => (
                                  <div key={`${be.billId}-${biIdx}`} className="text-[11px] font-bold text-emerald-700 leading-snug">
                                    Billed: <span className="text-slate-900">{be.qty.toLocaleString()} Pairs</span>{' '}
                                    <button
                                      type="button"
                                      onClick={() => onOpenBillDetail ? onOpenBillDetail(be.billId) : onOpenBillsModal?.(row.article)}
                                      className="text-blue-700 hover:text-blue-900 hover:underline font-bold cursor-pointer"
                                    >
                                      (Bill No: {be.billNo})
                                    </button>
                                  </div>
                                ))
                              ) : (
                                <div className="text-[11px] font-bold text-emerald-700 leading-snug">
                                  Billed: <span className="text-slate-900">{billedQty.toLocaleString()} Pairs</span>
                                </div>
                              )}
                              <div className="text-[11px] font-bold text-rose-600 leading-snug">
                                Pending: <span className="text-slate-900">{pendingBillQty.toLocaleString()} Pairs</span>
                                {billedQty === 0 && row.delivered === 0 && (!billRow?.billEntries || billRow.billEntries.length === 0) ? (
                                  <span className="ml-1 inline-block px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[9px] font-bold">
                                    No Bill Yet
                                  </span>
                                ) : pendingBillQty === 0 ? (
                                  <span className="ml-1 inline-block px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9px] font-black">
                                    Fully Billed
                                  </span>
                                ) : null}
                              </div>
                            </div>
                            {orderBalance > 0 && onTransferBalanceRow && (
                              <button
                                type="button"
                                onClick={() =>
                                  onTransferBalanceRow({
                                    article: row.article,
                                    size: row.size,
                                    ordered: row.totalOrder,
                                    delivered: row.delivered,
                                    availableBalance: orderBalance
                                  })
                                }
                                className="mt-1 inline-flex items-center gap-1 rounded bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white cursor-pointer"
                              >
                                <ArrowRightLeft className="w-2.5 h-2.5" />
                                <span>Transfer</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                  {/* Highlighted Article Subtotal Card on Mobile */}
                  <div className="bg-blue-50/90 border-t border-b border-blue-200 px-3.5 py-2.5 text-blue-950">
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <span className="text-xs font-black uppercase tracking-wide text-blue-900">
                        TOTAL - {group.article}
                      </span>
                      <span className="text-[10px] font-bold text-blue-700">
                        {group.sizeRows.length} Size{group.sizeRows.length > 1 ? 's' : ''}
                      </span>
                    </div>
                    <div className="grid grid-cols-4 gap-2 text-[11px] font-mono">
                      <div>
                        <span className="text-[10px] text-blue-700 block font-sans">Ordered</span>
                        <strong className="text-blue-950">{group.totalOrder.toLocaleString()}</strong>
                      </div>
                      <div>
                        <span className="text-[10px] text-blue-700 block font-sans">Cutting</span>
                        <strong className="text-blue-950 block">{group.cutting.toLocaleString()}</strong>
                        {group.totalOrder - group.cutting > 0 ? (
                          <span className="text-[10px] font-bold text-red-600 block">
                            Rem: {(group.totalOrder - group.cutting).toLocaleString()}
                          </span>
                        ) : (
                          <span className="text-[10px] font-bold text-emerald-600 block">Complete</span>
                        )}
                      </div>
                      <div>
                        <span className="text-[10px] text-blue-700 block font-sans">Delivered</span>
                        <strong className="text-blue-950 block">{group.delivered.toLocaleString()}</strong>
                        {group.balance > 0 ? (
                          <span className="text-[10px] font-bold text-red-600 block">
                            Rem: {group.balance.toLocaleString()}
                          </span>
                        ) : (
                          <span className="text-[10px] font-bold text-emerald-600 block">Complete</span>
                        )}
                      </div>
                      <div className="text-right">
                        <span className="text-[10px] text-blue-700 block font-sans">Billed / Rem</span>
                        <strong className="text-blue-950 block">
                          {groupBilled.toLocaleString()} / {groupRemainingBill.toLocaleString()}
                        </strong>
                        <span className="text-[10px] font-bold text-emerald-700 block">
                          Stock: {group.cuttingStock.toLocaleString()}
                        </span>
                      </div>
                    </div>
                  </div>
                </React.Fragment>
              );
            })}

            {/* Clean White GRAND TOTAL Card on Mobile */}
            <div className="bg-white border-t border-b border-[#D0D0D0] p-3.5 text-black">
              <div className="flex items-center justify-between gap-2 mb-2">
                <div className="text-[14px] font-bold uppercase tracking-wider text-black">
                  GRAND TOTAL
                </div>
                <div className="text-xs font-mono font-black text-emerald-700">
                  Cutting Stock: {totals.cuttingStock > 0 ? `${totals.cuttingStock.toLocaleString()} Pairs` : '0'}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div>
                  <span className="text-[11px] text-slate-500 block">Ordered Qty</span>
                  <span className="text-[14px] font-bold font-mono tabular-nums text-black">
                    {totals.totalOrder.toLocaleString()}
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-[11px] text-slate-500 block">Cutting Received</span>
                  <span className="text-[14px] font-bold font-mono tabular-nums text-black block">
                    {totals.cutting.toLocaleString()}
                  </span>
                  {totals.totalOrder - totals.cutting > 0 ? (
                    <span className="block text-[11px] font-mono font-bold text-red-600">
                      Rem: {(totals.totalOrder - totals.cutting).toLocaleString()}
                    </span>
                  ) : (
                    <span className="block text-[11px] font-bold text-emerald-600">
                      Complete
                    </span>
                  )}
                  {totals.extraCutting > 0 && (
                    <span className="block text-[10px] font-mono font-bold text-emerald-700">
                      Extra Cut: {totals.extraCutting.toLocaleString()}
                    </span>
                  )}
                </div>
                <div>
                  <span className="text-[11px] text-slate-500 block">Delivered</span>
                  <span className="text-[14px] font-bold font-mono tabular-nums text-black block">
                    {totals.delivered.toLocaleString()}
                  </span>
                  {grandOrderBalance > 0 ? (
                    <span className="block text-[11px] font-mono font-bold text-red-600">
                      Rem: {grandOrderBalance.toLocaleString()}
                    </span>
                  ) : (
                    <span className="block text-[11px] font-bold text-emerald-600">
                      Complete
                    </span>
                  )}
                  {grandOrderBalance < 0 && (
                    <span className="block text-[10px] font-mono font-bold text-rose-600">
                      -{Math.abs(grandOrderBalance).toLocaleString()} (Extra Delivered)
                    </span>
                  )}
                </div>
                <div className="text-right">
                  <span className="text-[11px] text-slate-500 block">BILL</span>
                  <div className="text-right font-mono space-y-0.5">
                    <div className="text-[12px] font-bold text-emerald-700">
                      Billed: <span className="text-slate-900">{billSummary.billedPairs.toLocaleString()} Pairs</span>
                      {billSummary.billSummaries.length > 0 && (
                        <span className="text-blue-700 ml-1">
                          (Bill No:{' '}
                          {billSummary.billSummaries.map((bs, idx) => (
                            <React.Fragment key={bs.billId}>
                              {idx > 0 && ', '}
                              <button
                                type="button"
                                onClick={() => onOpenBillDetail ? onOpenBillDetail(bs.billId) : onOpenBillsModal?.()}
                                className="hover:underline cursor-pointer font-bold text-blue-700"
                              >
                                {bs.billNo}
                              </button>
                            </React.Fragment>
                          ))}
                          )
                        </span>
                      )}
                    </div>
                    <div className="text-[12px] font-bold text-rose-600">
                      Pending:{' '}
                      <span className="text-slate-900">
                        {billSummary.netBalanceBillPairs < 0
                          ? `${billSummary.netBalanceBillPairs.toLocaleString()} Pairs (Extra)`
                          : `${billSummary.netBalanceBillPairs.toLocaleString()} Pairs`}
                      </span>
                      {billSummary.billedPairs === 0 && totals.delivered === 0 && billSummary.cancelledBills.length === 0 ? (
                        <span className="ml-1 inline-block px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[9px] font-bold">
                          No Bill Yet
                        </span>
                      ) : billSummary.netBalanceBillPairs === 0 ? (
                        <span className="ml-1 inline-block px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9px] font-black">
                          Fully Billed
                        </span>
                      ) : null}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Desktop Table (>= 769px) — Clean White & Light Grey Design with BILL Column */}
      <DragScrollDiv className="erp-desktop-only overflow-x-auto">
        <table className="w-full min-w-[780px] border-collapse text-left text-sm bg-white">
          <thead>
            <tr className="bg-[#F2F2F2] text-xs font-bold uppercase tracking-wide text-black border-b border-[#D0D0D0]">
              <th className="border border-slate-200 px-3 py-2.5 bg-[#F2F2F2] text-black">Article</th>
              <th className="border border-slate-200 px-3 py-2.5 bg-[#F2F2F2] text-black">Size</th>
              <th className="border border-slate-200 px-3 py-2.5 text-right bg-[#F2F2F2] text-black">
                Ordered Qty
              </th>
              <th className="border border-slate-200 px-3 py-2.5 text-right bg-[#F2F2F2] text-black">
                Cutting Received
              </th>
              <th className="border border-slate-200 px-3 py-2.5 text-right bg-[#F2F2F2] text-black">
                Delivered
              </th>
              <th className="border border-slate-200 px-3 py-2.5 text-right bg-[#F2F2F2] text-emerald-900">
                Cutting Stock <span className="block text-[10px] font-semibold normal-case text-slate-600">(Cut - Del)</span>
              </th>
              <th className="border border-slate-200 px-3 py-2.5 text-right bg-[#F2F2F2] text-black">
                BILL <span className="block text-[10px] font-semibold normal-case text-slate-600">(Billed | Remaining)</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 bg-white">
            {groupedArticles.map(group => {
              const groupBilled = group.sizeRows.reduce((s, r) => s + (billRowLookup.get(r.key)?.billedQty || 0), 0);
              const groupRemainingBill = group.sizeRows.reduce((s, r) => {
                const br = billRowLookup.get(r.key);
                return s + (br?.pendingBillQty ?? Math.max(0, r.delivered - (br?.billedQty || 0)));
              }, 0);
              return (
              <React.Fragment key={group.article}>
                {group.sizeRows.map(row => {
                  const extraCutting = computeDisplayExtraCutting(row);
                  const transferableExtra = computeTransferableExtra(row);
                  const orderBalance = row.totalOrder - row.delivered;
                  const billRow = billRowLookup.get(row.key);
                  const billedQty = billRow?.billedQty || 0;
                  const pendingBillQty =
                    billRow?.pendingBillQty ??
                    Math.max(0, row.delivered - billedQty);
                  const rowBalTransfers = outgoingBalanceTransfers.filter(
                    bt =>
                      normalize(bt.sourceArticle) === normalize(row.article) &&
                      normalizeSize(bt.sourceSize) === normalizeSize(row.size)
                  );

                  return (
                    <tr key={row.key} className="bg-white text-black hover:bg-[#F8F9FA] transition">
                      <td className="border border-slate-200 px-3 py-2.5 text-xs font-semibold text-black pl-6 bg-white">
                        {row.article}
                      </td>
                      <td className="border border-slate-200 px-3 py-2.5 font-mono font-bold text-xs text-black bg-white">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span>Size {row.size}</span>
                          {row.transferredFromSources.map(src => (
                            <span
                              key={src}
                              className="inline-flex items-center rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] font-bold text-slate-700"
                            >
                              {src.startsWith('From Extra Cutting') ? src : `From Extra Cutting - ${src}`}
                            </span>
                          ))}
                        </div>
                        {rowBalTransfers.map(bt => (
                          <div
                            key={bt.id}
                            className="mt-1 text-[10px] font-bold text-blue-700"
                          >
                            Transferred: {bt.qty.toLocaleString()} Pairs &rarr; #{bt.targetOrderNo} - {bt.targetCustomerName}
                          </div>
                        ))}
                      </td>
                      <td className="border border-slate-200 px-3 py-2.5 text-right font-mono tabular-nums text-xs font-bold text-black bg-white">
                        {row.totalOrder.toLocaleString()}
                      </td>
                      <td className="border border-slate-200 px-3 py-2.5 text-right font-mono tabular-nums text-xs bg-white">
                        <span className="font-bold text-black block">{row.cutting.toLocaleString()}</span>
                        {row.totalOrder - row.cutting > 0 ? (
                          <span className="block text-[11px] font-bold text-red-600 mt-0.5">
                            Rem: {(row.totalOrder - row.cutting).toLocaleString()}
                          </span>
                        ) : (
                          <span className="block text-[11px] font-bold text-emerald-600 mt-0.5">
                            Complete
                          </span>
                        )}
                        {extraCutting > 0 && (
                          <span className="block text-[10px] font-bold text-emerald-700 mt-0.5">
                            Extra Cut: {extraCutting.toLocaleString()}
                          </span>
                        )}
                        {transferableExtra > 0 && onTransferExtraRow && (
                          <button
                            type="button"
                            onClick={() =>
                              onTransferExtraRow({
                                article: row.article,
                                size: row.size,
                                availableExtra: transferableExtra
                              })
                            }
                            className="mt-1 inline-flex items-center gap-1 rounded border border-orange-300 bg-orange-50 hover:bg-orange-100 px-2 py-0.5 text-[10px] font-bold text-orange-800 cursor-pointer"
                            title={`Transfer ${transferableExtra} Pairs of Extra Cutting`}
                          >
                            <ArrowRightLeft className="w-2.5 h-2.5" />
                            <span>Transfer Extra ({transferableExtra})</span>
                          </button>
                        )}
                      </td>
                      <td className="border border-slate-200 px-3 py-2.5 text-right font-mono tabular-nums text-xs bg-white">
                        <span className="font-bold text-black block">{row.delivered.toLocaleString()}</span>
                        {orderBalance > 0 ? (
                          <span className="block text-[11px] font-bold text-red-600 mt-0.5">
                            Rem: {orderBalance.toLocaleString()}
                          </span>
                        ) : (
                          <span className="block text-[11px] font-bold text-emerald-600 mt-0.5">
                            Complete
                          </span>
                        )}
                        {orderBalance < 0 && (
                          <span className="block text-[10px] font-bold text-rose-600 mt-0.5">
                            -{Math.abs(orderBalance).toLocaleString()} (Extra Delivered)
                          </span>
                        )}
                      </td>
                      <td className="border border-slate-200 px-3 py-2.5 text-right font-mono tabular-nums text-xs bg-white">
                        {(() => {
                          const cuttingStock = Math.max(0, row.cutting - row.delivered);
                          return (
                            <>
                              <span className={`block font-black ${cuttingStock > 0 ? 'text-emerald-700' : 'text-slate-400'}`}>
                                {cuttingStock > 0 ? `${cuttingStock.toLocaleString()} Pairs` : '0'}
                              </span>
                              {cuttingStock > 0 && !isOrderClosed && onTransferCuttingStockRow && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onTransferCuttingStockRow({
                                      article: row.article,
                                      size: row.size,
                                      cuttingReceived: row.cutting,
                                      delivered: row.delivered,
                                      availableStock: cuttingStock
                                    })
                                  }
                                  className="mt-1 inline-flex items-center gap-1 rounded bg-emerald-600 hover:bg-emerald-700 px-2 py-0.5 text-[10px] font-bold text-white shadow-2xs cursor-pointer"
                                  title={`Transfer ${cuttingStock} pairs cutting stock to another order`}
                                >
                                  <ArrowRightLeft className="w-2.5 h-2.5" />
                                  <span>Transfer Stock</span>
                                </button>
                              )}
                            </>
                          );
                        })()}
                      </td>
                      <td className="border border-slate-200 px-3 py-2.5 text-right font-mono tabular-nums text-xs bg-white">
                        <div className="text-right space-y-0.5">
                          {(billRow?.billEntries && billRow.billEntries.length > 0) ? (
                            billRow.billEntries.map((be, biIdx) => (
                              <div key={`${be.billId}-${biIdx}`} className="font-bold text-emerald-700 leading-snug">
                                Billed: <span className="text-slate-900">{be.qty.toLocaleString()} Pairs</span>{' '}
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (onOpenBillDetail) onOpenBillDetail(be.billId);
                                    else onOpenBillsModal?.(row.article);
                                  }}
                                  className="text-blue-700 hover:text-blue-900 hover:underline font-bold cursor-pointer"
                                  title={`Open Bill ${be.billNo}`}
                                >
                                  (Bill No: {be.billNo})
                                </button>
                              </div>
                            ))
                          ) : (
                            <div className="font-bold text-emerald-700 leading-snug">
                              Billed: <span className="text-slate-900">{billedQty.toLocaleString()} Pairs</span>
                            </div>
                          )}
                          <div className="font-bold text-rose-600 mt-0.5 leading-snug">
                            Pending: <span className="text-slate-900">{pendingBillQty.toLocaleString()} Pairs</span>
                            {billedQty === 0 && row.delivered === 0 && (!billRow?.billEntries || billRow.billEntries.length === 0) ? (
                              <span className="ml-1.5 inline-block px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[9px] font-bold">
                                No Bill Yet
                              </span>
                            ) : pendingBillQty === 0 ? (
                              <span className="ml-1.5 inline-block px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9px] font-black">
                                Fully Billed
                              </span>
                            ) : null}
                          </div>
                        </div>
                        {orderBalance > 0 && onTransferBalanceRow && (
                          <div className="mt-1">
                            <button
                              type="button"
                              onClick={() =>
                                onTransferBalanceRow({
                                  article: row.article,
                                  size: row.size,
                                  ordered: row.totalOrder,
                                  delivered: row.delivered,
                                  availableBalance: orderBalance
                                })
                              }
                              className="inline-flex items-center gap-1 rounded bg-emerald-600 hover:bg-emerald-700 px-2.5 py-0.5 text-[10px] font-bold text-white shadow-2xs cursor-pointer"
                              title={`Transfer ${orderBalance} remaining pairs to New or Existing Order`}
                            >
                              <ArrowRightLeft className="w-2.5 h-2.5" />
                              <span>Transfer</span>
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {/* Article Subtotal Row */}
                <tr className="bg-blue-50/90 text-blue-950 font-black border-t border-b border-blue-200">
                  <td className="border border-blue-200 px-3 py-2 text-xs font-black uppercase tracking-wide text-blue-900">
                    TOTAL - {group.article}
                  </td>
                  <td className="border border-blue-200 px-3 py-2 font-mono text-[11px] font-bold text-blue-800">
                    {group.sizeRows.length} Size{group.sizeRows.length > 1 ? 's' : ''}
                  </td>
                  <td className="border border-blue-200 px-3 py-2 text-right font-mono tabular-nums text-xs font-black text-blue-950">
                    {group.totalOrder.toLocaleString()}
                  </td>
                  <td className="border border-blue-200 px-3 py-2 text-right font-mono tabular-nums text-xs font-black text-blue-950">
                    <span className="block">{group.cutting.toLocaleString()}</span>
                    {group.totalOrder - group.cutting > 0 ? (
                      <span className="block text-[11px] font-bold text-red-600 mt-0.5">
                        Rem: {(group.totalOrder - group.cutting).toLocaleString()}
                      </span>
                    ) : (
                      <span className="block text-[11px] font-bold text-emerald-600 mt-0.5">
                        Complete
                      </span>
                    )}
                    {group.extraCutting > 0 && (
                      <span className="block text-[10px] font-bold text-emerald-700 mt-0.5">
                        Extra Cut: {group.extraCutting.toLocaleString()}
                      </span>
                    )}
                  </td>
                  <td className="border border-blue-200 px-3 py-2 text-right font-mono tabular-nums text-xs font-black text-blue-950">
                    <span className="block">{group.delivered.toLocaleString()}</span>
                    {group.balance > 0 ? (
                      <span className="block text-[11px] font-bold text-red-600 mt-0.5">
                        Rem: {group.balance.toLocaleString()}
                      </span>
                    ) : (
                      <span className="block text-[11px] font-bold text-emerald-600 mt-0.5">
                        Complete
                      </span>
                    )}
                    {group.balance < 0 && (
                      <span className="block text-[10px] font-bold text-rose-600 mt-0.5">
                        -{Math.abs(group.balance).toLocaleString()} (Extra)
                      </span>
                    )}
                  </td>
                  <td className="border border-blue-200 px-3 py-2 text-right font-mono tabular-nums text-xs font-black text-emerald-800">
                    {group.cuttingStock > 0 ? `${group.cuttingStock.toLocaleString()} Pairs` : '0'}
                  </td>
                  <td className="border border-blue-200 px-3 py-2 text-right font-mono tabular-nums text-[11px] font-bold text-blue-950">
                    <div>
                      <span className="text-emerald-700">Billed: {groupBilled.toLocaleString()}</span>
                      <span className="mx-1 text-slate-400">|</span>
                      <span className="text-rose-700">Rem: {groupRemainingBill.toLocaleString()}</span>
                    </div>
                  </td>
                </tr>
              </React.Fragment>
              );
            })}
            {groupedArticles.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-slate-500 bg-white">
                  No order summary details are available yet.
                </td>
              </tr>
            )}
          </tbody>
          {groupedArticles.length > 0 && (
            <tfoot>
              <tr className="bg-white text-black text-[13px] font-bold border-t border-b border-[#D0D0D0]">
                <td
                  colSpan={2}
                  className="border-t border-b border-[#D0D0D0] bg-white px-3.5 py-3 uppercase tracking-wider text-[13px] font-bold text-black"
                >
                  GRAND TOTAL
                </td>
                <td className="border-t border-b border-[#D0D0D0] bg-white px-3.5 py-3 text-right font-mono tabular-nums text-[13px] font-bold text-black">
                  {totals.totalOrder.toLocaleString()}
                </td>
                <td className="border-t border-b border-[#D0D0D0] bg-white px-3.5 py-3 text-right font-mono tabular-nums text-[13px] font-bold text-black">
                  <span className="block">{totals.cutting.toLocaleString()}</span>
                  {totals.totalOrder - totals.cutting > 0 ? (
                    <span className="block text-[11px] font-bold text-red-600 mt-0.5">
                      Rem: {(totals.totalOrder - totals.cutting).toLocaleString()}
                    </span>
                  ) : (
                    <span className="block text-[11px] font-bold text-emerald-600 mt-0.5">
                      Complete
                    </span>
                  )}
                  {totals.extraCutting > 0 && (
                    <span className="block text-[11px] font-bold text-emerald-700 mt-0.5">
                      Extra Cutting: {totals.extraCutting.toLocaleString()}
                    </span>
                  )}
                </td>
                <td className="border-t border-b border-[#D0D0D0] bg-white px-3.5 py-3 text-right font-mono tabular-nums text-[13px] font-bold text-black">
                  <span className="block">{totals.delivered.toLocaleString()}</span>
                  {grandOrderBalance > 0 ? (
                    <span className="block text-[11px] font-bold text-red-600 mt-0.5">
                      Rem: {grandOrderBalance.toLocaleString()}
                    </span>
                  ) : (
                    <span className="block text-[11px] font-bold text-emerald-600 mt-0.5">
                      Complete
                    </span>
                  )}
                  {grandOrderBalance < 0 && (
                    <span className="block text-[11px] font-bold text-rose-600 mt-0.5">
                      -{Math.abs(grandOrderBalance).toLocaleString()} (Extra Delivered)
                    </span>
                  )}
                </td>
                <td className="border-t border-b border-[#D0D0D0] bg-white px-3.5 py-3 text-right font-mono tabular-nums text-[13px] font-black text-emerald-700">
                  {totals.cuttingStock > 0 ? `${totals.cuttingStock.toLocaleString()} Pairs` : '0'}
                </td>
                <td className="border-t border-b border-[#D0D0D0] bg-white px-3.5 py-3 text-right font-mono tabular-nums text-[12px] font-bold text-black">
                  <div className="text-right space-y-0.5">
                    <div className="text-emerald-700 font-bold">
                      Billed: <span className="text-slate-900">{billSummary.billedPairs.toLocaleString()} Pairs</span>
                      {billSummary.billSummaries.length > 0 && (
                        <span className="text-blue-700 ml-1">
                          (Bill No:{' '}
                          {billSummary.billSummaries.map((bs, idx) => (
                            <React.Fragment key={bs.billId}>
                              {idx > 0 && ', '}
                              <button
                                type="button"
                                onClick={() => onOpenBillDetail ? onOpenBillDetail(bs.billId) : onOpenBillsModal?.()}
                                className="hover:underline cursor-pointer font-bold text-blue-700"
                              >
                                {bs.billNo}
                              </button>
                            </React.Fragment>
                          ))}
                          )
                        </span>
                      )}
                    </div>
                    <div className="font-bold text-rose-600 mt-0.5">
                      Pending:{' '}
                      <span className="text-slate-900">
                        {billSummary.netBalanceBillPairs < 0
                          ? `${billSummary.netBalanceBillPairs.toLocaleString()} Pairs (Extra)`
                          : `${billSummary.netBalanceBillPairs.toLocaleString()} Pairs`}
                      </span>
                      {billSummary.billedPairs === 0 && totals.delivered === 0 && billSummary.cancelledBills.length === 0 ? (
                        <span className="ml-1.5 inline-block px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[9px] font-bold">
                          No Bill Yet
                        </span>
                      ) : billSummary.netBalanceBillPairs === 0 ? (
                        <span className="ml-1.5 inline-block px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9px] font-black">
                          {billSummary.billedPairs > 0 ? 'All Delivered Qty Billed' : 'Fully Billed'}
                        </span>
                      ) : null}
                    </div>
                    {billSummary.cancelledBills.length > 0 && (
                      <div className="text-[10px] font-bold text-rose-700 mt-0.5">
                        <span className="line-through">{billSummary.cancelledBills.map(cb => cb.billNo).join(', ')}</span>{' '}
                        <span className="px-1 py-0.5 rounded bg-rose-600 text-white text-[9px] font-black">
                          NOT DELIVERED - BILL CANCELLED
                        </span>
                      </div>
                    )}
                  </div>
                </td>
              </tr>
            </tfoot>
          )}
        </table>
      </DragScrollDiv>
    </section>
  );
};
