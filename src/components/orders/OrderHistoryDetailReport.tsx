import React, { useMemo } from 'react';
import { useFactory } from '../../context/FactoryContext';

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
}

const normalize = (value: string): string => value.trim().toLocaleLowerCase();
const normalizeSize = (value: string): string => value.trim().replace(/^size\s*/i, '').trim().toLocaleLowerCase();

const formatSize = (value: string): string => {
  return value.trim() || '-';
};

export const OrderHistoryDetailReport: React.FC<OrderHistoryDetailReportProps> = ({
  orderId,
  articleName,
  totalOrder
}) => {
  const { orders, cuttingTransactions, cuttingEntries, cuttings, deliveryHistory, orderDispatchHistory, extraCuttingTransfers = [], extraCuttingSales = [] } = useFactory();
  const order = orders.find(item => item.id === orderId);

  const rows = useMemo(() => {
    const groups = new Map<string, OrderSummaryRow>();
    const getGroup = (articleValue: string, sizeValue: string): OrderSummaryRow => {
      const rawArt = (articleValue || '').trim();
      const article = (rawArt && !rawArt.includes(',')) ? rawArt : (articleName && !articleName.includes(',') ? articleName : 'Article');
      const size = formatSize(sizeValue);
      const key = `${normalize(article)}___${normalizeSize(size)}`;
      const existing = groups.get(key);
      if (existing) return existing;
      const created: OrderSummaryRow = { key, article, size, rawCutting: 0, cutting: 0, totalOrder: 0, delivered: 0, transferredFromSources: [] };
      groups.set(key, created);
      return created;
    };

    // 1. Seed strictly from customer order items and their custom sizes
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
    const deletedEntryIds = new Set<string>(
      cuttingEntries.filter(e => e.isDeleted).map(e => e.id)
    );
    const dedupedCuttingById = new Map<string, {
      id: string;
      type: 'GIVE' | 'RECEIVE' | 'RETURN';
      article: string;
      size: string;
      qty: number;
      transferredFromOrderNo?: string;
    }>();

    cuttingEntries.forEach(entry => {
      if (entry.isDeleted || entry.isDirectStock || entry.hideInOrder) return;
      const matchesOrder = entry.orderId === orderId || Boolean(order?.orderNo && entry.orderNo === order.orderNo);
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
          transferredFromOrderNo: entry.isExtraTransferCredit ? (entry.transferredFromOrderNo || entry.cutterName) : undefined
        });
      }
    });

    cuttingTransactions.forEach(tx => {
      if (tx.isDeleted || tx.isDirectStock || tx.hideInOrder || deletedEntryIds.has(tx.id) || dedupedCuttingById.has(tx.id)) return;
      const matchesOrder = tx.orderId === orderId || Boolean(order?.orderNo && tx.orderNo === order.orderNo);
      if (!matchesOrder) return;
      if (tx.type !== 'RECEIVE') return;
      const art = (tx.articleTitle || tx.article || '').trim();
      if (!art || art.includes(',')) return;
      const qtyVal = Math.abs(Number(tx.totalQty ?? tx.qty ?? 0));
      if (qtyVal <= 0) return;
      dedupedCuttingById.set(tx.id, {
        id: tx.id,
        type: 'RECEIVE',
        article: art,
        size: tx.sizeName || tx.size || '-',
        qty: qtyVal,
        transferredFromOrderNo: tx.isExtraTransferCredit ? tx.transferredFromOrderNo : undefined
      });
    });

    if (dedupedCuttingById.size === 0) {
      cuttings
        .filter(cutting =>
          (cutting.orderId === orderId || Boolean(order?.orderNo && cutting.orderNo === order.orderNo)) &&
          cutting.status === 'Received' &&
          !deletedEntryIds.has(cutting.id)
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
        if (entry.transferredFromOrderNo && !group.transferredFromSources.includes(entry.transferredFromOrderNo)) {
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
      group.cutting = Math.max(0, group.rawCutting - transferredOut);
    });

    // 3. Deliveries
    const orderDeliveries = (deliveryHistory || []).filter(delivery =>
      (delivery.orderId === orderId || delivery.customerOrderId === orderId) &&
      (!order?.orderNo || !delivery.orderNo || delivery.orderNo === order.orderNo)
    );

    if (orderDeliveries.length > 0) {
      orderDeliveries.forEach(delivery => {
        const art = delivery.article;
        if (!art || art.includes(',')) return;
        const sz = delivery.size || '-';
        getGroup(art, sz).delivered += Number(delivery.quantity) || 0;
      });
    } else {
      orderDispatchHistory
        .filter(entry => entry.orderId === orderId && entry.actionType === 'dispatched_to_customer')
        .forEach(entry => {
          const art = entry.article;
          if (!art || art.includes(',')) return;
          const sz = (entry as any).size || '-';
          getGroup(art, sz).delivered += Number(entry.quantity) || 0;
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
      const siblingsWithRealSizes = allRows.filter(r =>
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
  }, [articleName, cuttingEntries, cuttingTransactions, cuttings, deliveryHistory, extraCuttingTransfers, order, orderDispatchHistory, orderId, totalOrder]);

  const computeRowExtra = (row: OrderSummaryRow) => {
    const rawExtra = Math.max(0, row.rawCutting - row.totalOrder);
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
    return Math.max(0, rawExtra - transferredOut - soldOut);
  };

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
      const artExtra = sortedSizes.reduce((sum, r) => sum + computeRowExtra(r), 0);
      const artBalance = artTotalOrder - artDelivered;
      return {
        article: artName,
        sizeRows: sortedSizes,
        totalOrder: artTotalOrder,
        cutting: artCutting,
        delivered: artDelivered,
        balance: artBalance,
        extraCutting: artExtra
      };
    });
  }, [rows, extraCuttingTransfers, extraCuttingSales, orderId]);

  const totals = groupedArticles.reduce((summary, group) => ({
    cutting: summary.cutting + group.cutting,
    totalOrder: summary.totalOrder + group.totalOrder,
    delivered: summary.delivered + group.delivered,
    extraCutting: summary.extraCutting + group.extraCutting
  }), { cutting: 0, totalOrder: 0, delivered: 0, extraCutting: 0 });

  const grandDeliveryBalance = totals.totalOrder - totals.delivered;
  const grandCuttingDone = totals.totalOrder > 0 && totals.cutting >= totals.totalOrder;
  const isOrderCompleted =
    order?.status === 'Completed' ||
    (totals.totalOrder > 0 && totals.delivered >= totals.totalOrder && grandCuttingDone);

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
              Article-wise &amp; size-wise cutting and delivery summary. Balance tracks Ordered minus Delivered; over-cut pairs accumulate separately in EXTRA CUTTING.
            </p>
          </div>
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
            {groupedArticles.map((group) =>
              group.sizeRows.map((row) => {
                const extraCutting = computeRowExtra(row);
                const rawRemaining = row.totalOrder - row.delivered;
                const extraDeliveredQty = rawRemaining < 0 ? Math.abs(rawRemaining) : 0;
                const hasExtra = extraCutting > 0;
                const cuttingRemaining = Math.max(0, row.totalOrder - row.cutting);
                return (
                  <div key={row.key} className="p-3.5 bg-white space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[14px] font-bold text-slate-900 erp-wrap-text">
                          {row.article}
                        </div>
                        <div className="text-[11px] font-mono font-semibold text-slate-500 mt-0.5">
                          Size {row.size}
                        </div>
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

                    <div className="grid grid-cols-2 gap-2 pt-1 text-xs">
                      <div>
                        <span className="text-[11px] text-slate-500 block">Cutting Received</span>
                        <span className="font-mono font-bold text-amber-800">{row.cutting.toLocaleString()}</span>
                        {cuttingRemaining > 0 && (
                          <span className="text-[10px] text-slate-400 block">Bal: {cuttingRemaining.toLocaleString()}</span>
                        )}
                      </div>
                      <div className="text-right">
                        <span className="text-[11px] text-slate-500 block">Delivered</span>
                        <span className="font-mono font-bold text-slate-900">{row.delivered.toLocaleString()}</span>
                      </div>
                      <div>
                        <span className="text-[11px] text-slate-500 block">Balance</span>
                        <span className={`font-mono font-bold ${extraDeliveredQty > 0 ? 'text-amber-700' : rawRemaining === 0 ? 'text-emerald-700' : 'text-black'}`}>
                          {extraDeliveredQty > 0
                            ? `-${extraDeliveredQty.toLocaleString()} (Extra Del)`
                            : rawRemaining.toLocaleString()}
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="text-[11px] text-slate-500 block">Extra Cutting</span>
                        <span className={`font-mono font-bold ${hasExtra ? 'text-emerald-700' : 'text-slate-500'}`}>
                          {hasExtra ? extraCutting.toLocaleString() : '0'}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })
            )}

            {/* Clean White GRAND TOTAL Card on Mobile */}
            <div className="bg-white border-t border-b border-[#D0D0D0] p-3.5 text-black">
              <div className="text-[14px] font-bold uppercase tracking-wider text-black mb-2">
                GRAND TOTAL
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <span className="text-[11px] text-slate-500 block">Ordered Qty</span>
                  <span className="text-[14px] font-bold font-mono tabular-nums text-black">{totals.totalOrder.toLocaleString()}</span>
                </div>
                <div className="text-right">
                  <span className="text-[11px] text-slate-500 block">Cutting Received</span>
                  <span className="text-[14px] font-bold font-mono tabular-nums text-black">{totals.cutting.toLocaleString()}</span>
                </div>
                <div>
                  <span className="text-[11px] text-slate-500 block">Delivered</span>
                  <span className="text-[14px] font-bold font-mono tabular-nums text-black">{totals.delivered.toLocaleString()}</span>
                </div>
                <div className="text-right">
                  <span className="text-[11px] text-slate-500 block">Balance</span>
                  <span className="text-[14px] font-bold font-mono tabular-nums text-black">
                    {grandDeliveryBalance < 0
                      ? `-${Math.abs(grandDeliveryBalance).toLocaleString()} (Extra)`
                      : grandDeliveryBalance.toLocaleString()}
                  </span>
                </div>
                <div className="col-span-2 flex items-center justify-between pt-1 border-t border-[#E5E7EB]">
                  <span className="text-[11px] font-semibold text-slate-600">EXTRA CUTTING</span>
                  <span className="text-[14px] font-bold font-mono tabular-nums text-black">
                    {totals.extraCutting > 0 ? totals.extraCutting.toLocaleString() : '0'}
                  </span>
                </div>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Desktop Table (>= 769px) — Clean White & Light Grey Design */}
      <div className="erp-desktop-only overflow-x-auto">
        <table className="w-full min-w-[780px] border-collapse text-left text-sm bg-white">
          <thead>
            <tr className="bg-[#F2F2F2] text-xs font-bold uppercase tracking-wide text-black border-b border-[#D0D0D0]">
              <th className="border border-slate-200 px-3 py-2.5 bg-[#F2F2F2] text-black">Article</th>
              <th className="border border-slate-200 px-3 py-2.5 bg-[#F2F2F2] text-black">Size</th>
              <th className="border border-slate-200 px-3 py-2.5 text-right bg-[#F2F2F2] text-black">Ordered Qty</th>
              <th className="border border-slate-200 px-3 py-2.5 text-right bg-[#F2F2F2] text-black">Cutting Received</th>
              <th className="border border-slate-200 px-3 py-2.5 text-right bg-[#F2F2F2] text-black">Delivered</th>
              <th className="border border-slate-200 px-3 py-2.5 text-right bg-[#F2F2F2] text-black">Balance</th>
              <th className="border border-slate-200 px-3 py-2.5 text-right bg-[#F2F2F2] text-black">EXTRA CUTTING</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 bg-white">
            {groupedArticles.map((group) => (
                <React.Fragment key={group.article}>
                  {/* Sub-rows for each size */}
                  {group.sizeRows.map((row) => {
                    const extraCutting = computeRowExtra(row);
                    const rawRemaining = row.totalOrder - row.delivered;
                    const extraDeliveredQty = rawRemaining < 0 ? Math.abs(rawRemaining) : 0;
                    const hasExtra = extraCutting > 0;
                    const cuttingRemaining = Math.max(0, row.totalOrder - row.cutting);
                    return (
                      <tr key={row.key} className="bg-white text-black hover:bg-[#F8F9FA] transition">
                        <td className="border border-slate-200 px-3 py-2 text-xs font-semibold text-black pl-6 bg-white">
                          {row.article}
                        </td>
                        <td className="border border-slate-200 px-3 py-2 font-mono font-bold text-xs text-black bg-white">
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
                        </td>
                        <td className="border border-slate-200 px-3 py-2 text-right font-mono tabular-nums text-xs font-bold text-black bg-white">
                          {row.totalOrder.toLocaleString()}
                        </td>
                        <td className="border border-slate-200 px-3 py-2 text-right font-mono tabular-nums text-xs bg-white">
                          <span className="font-bold text-black">{row.cutting.toLocaleString()}</span>
                          {cuttingRemaining > 0 && (
                            <span className="block text-[10px] text-slate-500">
                              Cut Bal: {cuttingRemaining.toLocaleString()}
                            </span>
                          )}
                        </td>
                        <td className="border border-slate-200 px-3 py-2 text-right font-mono tabular-nums text-xs text-black bg-white">
                          {row.delivered.toLocaleString()}
                        </td>
                        <td className={`border border-slate-200 px-3 py-2 text-right font-bold font-mono tabular-nums text-xs bg-white ${
                          extraDeliveredQty > 0
                            ? 'text-amber-700'
                            : rawRemaining === 0
                              ? 'text-emerald-700'
                              : 'text-black'
                        }`}>
                          {extraDeliveredQty > 0
                            ? `-${extraDeliveredQty.toLocaleString()} (Extra Del)`
                            : rawRemaining.toLocaleString()}
                        </td>
                        <td className={`border border-slate-200 px-3 py-2 text-right font-mono tabular-nums text-xs bg-white ${
                          hasExtra
                            ? 'text-emerald-700 font-bold'
                            : 'text-slate-500 font-medium'
                        }`}>
                          {hasExtra ? extraCutting.toLocaleString() : '0'}
                        </td>
                      </tr>
                    );
                  })}
                </React.Fragment>
            ))}
            {groupedArticles.length === 0 && (
              <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-500 bg-white">No order summary details are available yet.</td></tr>
            )}
          </tbody>
          {groupedArticles.length > 0 && (
            <tfoot>
              <tr className="bg-white text-black text-[14px] font-bold border-t border-b border-[#D0D0D0]">
                <td colSpan={2} className="border-t border-b border-[#D0D0D0] bg-white px-3.5 py-3 uppercase tracking-wider text-[14px] font-bold text-black">
                  GRAND TOTAL
                </td>
                <td className="border-t border-b border-[#D0D0D0] bg-white px-3.5 py-3 text-right font-mono tabular-nums text-[14px] font-bold text-black">
                  {totals.totalOrder.toLocaleString()}
                </td>
                <td className="border-t border-b border-[#D0D0D0] bg-white px-3.5 py-3 text-right font-mono tabular-nums text-[14px] font-bold text-black">
                  {totals.cutting.toLocaleString()}
                </td>
                <td className="border-t border-b border-[#D0D0D0] bg-white px-3.5 py-3 text-right font-mono tabular-nums text-[14px] font-bold text-black">
                  {totals.delivered.toLocaleString()}
                </td>
                <td className="border-t border-b border-[#D0D0D0] bg-white px-3.5 py-3 text-right font-mono tabular-nums text-[14px] font-bold text-black">
                  {grandDeliveryBalance < 0
                    ? `-${Math.abs(grandDeliveryBalance).toLocaleString()} (Extra)`
                    : grandDeliveryBalance.toLocaleString()}
                </td>
                <td className="border-t border-b border-[#D0D0D0] bg-white px-3.5 py-3 text-right font-mono tabular-nums text-[14px] font-bold text-black">
                  {totals.extraCutting > 0 ? totals.extraCutting.toLocaleString() : '0'}
                </td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </section>
  );
};
