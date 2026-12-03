import {
  CustomerOrder,
  CuttingEntry,
  CuttingTransaction,
  Cutting,
  DeliveryHistoryEntry,
  ExportBill,
  ExtraCuttingTransfer,
  OrderDispatchHistory
} from '../types/factory';
import { getTodayKarachiDate, toPlainDateYMD } from './factoryFormatters';

export const normalizeTextKey = (value?: string | null): string =>
  (value || '').trim().toLowerCase();

export const normalizeSizeKey = (value?: string | null): string => {
  const raw = (value || '').trim().replace(/^size\s*/i, '').trim().toLowerCase();
  if (!raw || raw === '-' || raw === 'n/a' || raw === 'none') return '';
  return raw;
};

export interface DeduplicatedOrderDeliveryEntry {
  id: string;
  deliveryGroupId?: string;
  orderId: string;
  date: string;
  gatePassNo: string;
  returnNo?: string;
  billNo: string;
  article: string;
  /** Raw trimmed size; empty string means unspecified (never guessed as '10') */
  size: string;
  hasExplicitSize: boolean;
  qty: number;
  entryType: 'delivery' | 'return_inward';
  returnReason?: string;
  returnNote?: string;
  customerName: string;
  vehicleNo: string;
  driverName: string;
  biltyNo: string;
  rate: number;
  amount: number;
  notes?: string;
  source: 'delivery_history' | 'dispatch_fallback';
}

export interface OrderDeliveryBreakdownResult {
  entries: DeduplicatedOrderDeliveryEntry[];
  outwardEntries: DeduplicatedOrderDeliveryEntry[];
  returnInwardEntries: DeduplicatedOrderDeliveryEntry[];
  grossDeliveredPairs: number;
  returnInwardPairs: number;
  /** Net delivered pairs = grossDelivered - returnInward (can never count duplicates) */
  netDeliveredPairs: number;
  /** Map keyed by `${normArt}___${normSize}` for rows with explicit size */
  deliveredByArtSize: Map<string, number>;
  /** Map keyed by `${normArt}` for total net delivered per article (including unspecified size) */
  deliveredByArticle: Map<string, number>;
  /** Map keyed by `${normArt}` for deliveries that had NO explicit size */
  unspecifiedSizeByArticle: Map<string, number>;
  hasUnspecifiedSizeEntries: boolean;
}

const buildDeliverySignature = (d: {
  orderId: string;
  entryType: 'delivery' | 'return_inward';
  gatePassNo: string;
  returnNo?: string;
  billNo: string;
  article: string;
  size: string;
  qty: number;
  date: string;
}): string => {
  const passToken = normalizeTextKey(d.returnNo || d.gatePassNo || d.billNo);
  return [
    d.orderId,
    d.entryType,
    passToken,
    normalizeTextKey(d.article),
    normalizeSizeKey(d.size) || '__unspecified__',
    Math.round(Number(d.qty) || 0),
    (d.date || '').slice(0, 10)
  ].join('__');
};

/**
 * Single Source of Truth for an order's Delivery History + Return Inward calculation.
 * Never guesses Size 10 when size is blank/missing, never double-counts duplicate GPs,
 * and never reads cached `order.totalDelivered`.
 */
export function getOrderDeliveryBreakdown(params: {
  order: CustomerOrder;
  deliveryHistory: DeliveryHistoryEntry[];
  orderDispatchHistory?: OrderDispatchHistory[];
  deletedDeliveryIds?: Set<string> | string[];
}): OrderDeliveryBreakdownResult {
  const { order, deliveryHistory, orderDispatchHistory = [], deletedDeliveryIds } = params;
  const deletedSet =
    deletedDeliveryIds instanceof Set
      ? deletedDeliveryIds
      : new Set(deletedDeliveryIds || []);

  const orderId = order.id;
  const orderNo = order.orderNo;
  const orderCustNorm = normalizeTextKey(order.customerName);

  const seenIds = new Set<string>();
  const seenSignatures = new Set<string>();
  const entries: DeduplicatedOrderDeliveryEntry[] = [];

  const matchingStock = (deliveryHistory || []).filter(d => {
    if (!d || deletedSet.has(d.id)) return false;
    // Legacy multi-article summary strings belong to individual child rows, skip comma-joined summary duplicates
    if (d.article && d.article.includes(',')) return false;

    const hasExplicitOrderId = Boolean(d.orderId || d.customerOrderId);
    const idMatch = d.orderId === orderId || d.customerOrderId === orderId;
    const noMatch = !hasExplicitOrderId && Boolean(orderNo && d.orderNo === orderNo);
    if (!idMatch && !noMatch) return false;

    const dCustNorm = normalizeTextKey(d.customerName || d.partyName);
    if (orderCustNorm && dCustNorm && orderCustNorm !== dCustNorm) {
      return false;
    }
    return true;
  });

  if (matchingStock.length > 0) {
    matchingStock.forEach((d, idx) => {
      if (seenIds.has(d.id)) return;
      const qty = Math.abs(Number(d.quantity) || 0);
      if (qty <= 0) return;

      const entryType: 'delivery' | 'return_inward' =
        d.entryType === 'return_inward' ? 'return_inward' : 'delivery';
      const rawSize = (d.size || '').trim();
      const isCorruptQtySize =
        rawSize === '10000' ||
        rawSize === '10,000' ||
        (Number(rawSize) > 50 && Number(rawSize) === qty);
      const cleanSize = isCorruptQtySize ? '' : rawSize;
      const normSz = normalizeSizeKey(cleanSize);
      const hasExplicitSize = normSz.length > 0 && normSz !== 'standard' && normSz !== 'all';

      const dateStr =
        toPlainDateYMD(d.date || d.deliveryDate || d.createdAt) || getTodayKarachiDate();
      const gatePassNo =
        entryType === 'return_inward'
          ? (d.returnNo || d.gatePassNo || `RT-${String(idx + 1).padStart(2, '0')}`)
          : (d.gatePassNo || `GP-${String(idx + 1).padStart(3, '0')}`);
      const billNo = (d.billNo || '').trim() || '-';
      const article = (d.article || order.items?.[0]?.title || order.items?.[0]?.article || 'Glove Article').trim();

      const sig = buildDeliverySignature({
        orderId,
        entryType,
        gatePassNo,
        returnNo: d.returnNo,
        billNo,
        article,
        size: cleanSize,
        qty,
        date: dateStr
      });
      if (seenSignatures.has(sig)) return;
      seenIds.add(d.id);
      seenSignatures.add(sig);

      const matchingItem = (order.items || []).find(
        i => normalizeTextKey(i.title || i.gloveType || i.article) === normalizeTextKey(article)
      );
      const rate = d.rate !== undefined && d.rate !== null ? Number(d.rate) : Number(matchingItem?.rate) || 0;
      const amount = Number(d.amount) || qty * rate;

      entries.push({
        id: d.id,
        deliveryGroupId: d.deliveryGroupId,
        orderId,
        date: dateStr,
        gatePassNo,
        returnNo: d.returnNo,
        billNo,
        article,
        size: cleanSize || 'Not Size-wise',
        hasExplicitSize,
        qty,
        entryType,
        returnReason: d.returnReason,
        returnNote: d.returnNote,
        customerName: d.customerName || d.partyName || order.customerName || '',
        vehicleNo: d.vehicleNo || '',
        driverName: d.driverName || '',
        biltyNo: d.biltyNo || '',
        rate,
        amount,
        notes: d.notes,
        source: 'delivery_history'
      });
    });
  } else {
    // Fallback ONLY when deliveryHistory has zero rows for this order
    (orderDispatchHistory || [])
      .filter(entry => entry.orderId === orderId && entry.actionType === 'dispatched_to_customer')
      .forEach((entry, idx) => {
        if (seenIds.has(entry.id)) return;
        const qty = Math.abs(Number(entry.quantity) || 0);
        if (qty <= 0) return;

        const sizeFromSizes = entry.sizes
          ? Object.entries(entry.sizes).find(([, q]) => Number(q) > 0)?.[0] || ''
          : (entry.size || '');
        const normSz = normalizeSizeKey(sizeFromSizes);
        const hasExplicitSize = normSz.length > 0 && normSz !== 'standard' && normSz !== 'all';
        const article = (entry.article || order.items?.[0]?.title || order.items?.[0]?.article || 'Glove Article').trim();
        const dateStr = toPlainDateYMD(entry.date || entry.createdAt) || getTodayKarachiDate();
        const gatePassNo = (entry as any).gatePassNo || `GP-${String(idx + 1).padStart(3, '0')}`;
        const billNo = (entry as any).billNo || '-';

        const sig = buildDeliverySignature({
          orderId,
          entryType: 'delivery',
          gatePassNo,
          billNo,
          article,
          size: sizeFromSizes,
          qty,
          date: dateStr
        });
        if (seenSignatures.has(sig)) return;
        seenIds.add(entry.id);
        seenSignatures.add(sig);

        const rate = Number(order.items?.[0]?.rate) || 0;
        entries.push({
          id: entry.id,
          orderId,
          date: dateStr,
          gatePassNo,
          billNo,
          article,
          size: sizeFromSizes || 'Not Size-wise',
          hasExplicitSize,
          qty,
          entryType: 'delivery',
          customerName: order.customerName || '',
          vehicleNo: (entry as any).vehicleNo || '',
          driverName: (entry as any).driverName || '',
          biltyNo: (entry as any).biltyNo || '',
          rate,
          amount: qty * rate,
          notes: entry.notes,
          source: 'dispatch_fallback'
        });
      });
  }

  const outwardEntries = entries.filter(e => e.entryType === 'delivery');
  const returnInwardEntries = entries.filter(e => e.entryType === 'return_inward');

  const grossDeliveredPairs = outwardEntries.reduce((s, e) => s + e.qty, 0);
  const returnInwardPairs = returnInwardEntries.reduce((s, e) => s + e.qty, 0);
  const netDeliveredPairs = Math.max(0, grossDeliveredPairs - returnInwardPairs);

  const deliveredByArtSize = new Map<string, number>();
  const deliveredByArticle = new Map<string, number>();
  const unspecifiedSizeByArticle = new Map<string, number>();
  let hasUnspecifiedSizeEntries = false;

  entries.forEach(e => {
    const sign = e.entryType === 'return_inward' ? -1 : 1;
    const artK = normalizeTextKey(e.article);
    deliveredByArticle.set(artK, (deliveredByArticle.get(artK) || 0) + sign * e.qty);
    if (e.hasExplicitSize) {
      const szK = normalizeSizeKey(e.size);
      const key = `${artK}___${szK}`;
      deliveredByArtSize.set(key, (deliveredByArtSize.get(key) || 0) + sign * e.qty);
    } else {
      hasUnspecifiedSizeEntries = true;
      unspecifiedSizeByArticle.set(artK, (unspecifiedSizeByArticle.get(artK) || 0) + sign * e.qty);
    }
  });

  return {
    entries,
    outwardEntries,
    returnInwardEntries,
    grossDeliveredPairs,
    returnInwardPairs,
    netDeliveredPairs,
    deliveredByArtSize,
    deliveredByArticle,
    unspecifiedSizeByArticle,
    hasUnspecifiedSizeEntries
  };
}

/**
 * Single entry point function: getDeliveredQty(orderId, ...)
 * Returns exact live Net Delivered Qty = Gross Delivered - Return Inward.
 */
export function getDeliveredQty(params: {
  order: CustomerOrder;
  deliveryHistory: DeliveryHistoryEntry[];
  orderDispatchHistory?: OrderDispatchHistory[];
  deletedDeliveryIds?: Set<string> | string[];
}): number {
  return getOrderDeliveryBreakdown(params).netDeliveredPairs;
}

export interface OrderDerivedMetrics {
  orderId: string;
  orderNo: string;
  orderedQty: number;
  cuttingReceived: number;
  grossDelivered: number;
  returnInward: number;
  delivered: number;
  billCompleted: number;
  billRemaining: number;
  remainingToDeliver: number;
  fulfilledPct: number;
  extraDelivered: number;
}

/**
 * Computes ALL 7+ core metrics for ANY order using a single authoritative formula.
 * Never returns negative Extra Delivered (always Math.max(0, delivered - ordered)).
 * Remaining To Deliver = Ordered - Delivered (never uses Cutting).
 */
export function getOrderDerivedMetrics(params: {
  order: CustomerOrder;
  deliveryHistory: DeliveryHistoryEntry[];
  orderDispatchHistory?: OrderDispatchHistory[];
  deletedDeliveryIds?: Set<string> | string[];
  cuttingEntries?: CuttingEntry[];
  cuttingTransactions?: CuttingTransaction[];
  cuttings?: Cutting[];
  deletedCuttingIds?: Set<string> | string[];
  extraCuttingTransfers?: ExtraCuttingTransfer[];
  exportBills?: ExportBill[];
}): OrderDerivedMetrics {
  const {
    order,
    deliveryHistory,
    orderDispatchHistory = [],
    deletedDeliveryIds,
    cuttingEntries = [],
    cuttingTransactions = [],
    cuttings = [],
    deletedCuttingIds,
    extraCuttingTransfers = [],
    exportBills = []
  } = params;

  const deletedCutSet =
    deletedCuttingIds instanceof Set ? deletedCuttingIds : new Set(deletedCuttingIds || []);

  // 1. Ordered Qty from Original Order items (Immutable)
  const validItems = (order.items || []).filter(i => {
    const qty = Number(i.originalQty) || Number(i.totalPairs) || Number(i.qty) || 0;
    const title = (i.title || i.gloveType || i.article || '').trim().toLowerCase();
    return qty > 0 && title !== 'unspecified article';
  });
  const orderedFromItems = validItems.reduce(
    (s, i) => s + (Number(i.originalQty) || Number(i.totalPairs) || Number(i.qty) || 0),
    0
  );
  const orderedQty =
    orderedFromItems > 0
      ? orderedFromItems
      : Number(order.originalTotalPairs) || Number(order.totalPairs) || Number(order.totalQty) || 0;

  // 2. Cutting Received (deduplicated from Cutting History ONLY)
  const ordCustNorm = normalizeTextKey(order.customerName);
  const seenCutIds = new Set<string>();
  let cutRecv = 0;
  let cutRet = 0;
  const allCutRecords: Array<{
    id: string;
    type: string;
    orderId?: string;
    customerOrder?: string;
    orderNo?: string;
    customerName?: string;
    isDeleted?: boolean;
    isDirectStock?: boolean;
    hideInOrder?: boolean;
    pairs?: number;
    totalQty?: number;
    qty?: number;
  }> = [
    ...cuttingEntries,
    ...cuttingTransactions.filter(tx => !cuttingEntries.some(e => e.id === tx.id)),
    ...cuttings.map(c => ({
      id: c.id,
      type: c.status === 'Received' ? 'RECEIVE' : 'GIVE',
      orderId: c.orderId,
      orderNo: c.orderNo,
      qty: c.qty,
      pairs: c.qty
    }))
  ];

  allCutRecords.forEach(c => {
    if (!c || c.isDeleted || c.isDirectStock || c.hideInOrder || deletedCutSet.has(c.id)) return;
    if (seenCutIds.has(c.id)) return;
    const hasExplicitId = Boolean(c.orderId || c.customerOrder);
    const idMatch = c.orderId === order.id || c.customerOrder === order.id;
    const noMatch =
      !hasExplicitId &&
      Boolean(order.orderNo && c.orderNo === order.orderNo) &&
      (!c.customerName || !ordCustNorm || normalizeTextKey(c.customerName) === ordCustNorm);
    if (!idMatch && !noMatch) return;
    seenCutIds.add(c.id);
    const q = Math.abs(Number(c.pairs ?? c.totalQty ?? c.qty ?? 0));
    if (c.type === 'RECEIVE') cutRecv += q;
    else if (c.type === 'RETURN') cutRet += q;
  });

  const transferredOut = (extraCuttingTransfers || [])
    .filter(t => t.sourceOrderId === order.id)
    .reduce((s, t) => s + (Number(t.qty) || 0), 0);
  const cuttingReceived = Math.max(0, cutRecv - cutRet - transferredOut);

  // 3. Delivered Qty (Single Source of Truth from Delivery History)
  const delBreakdown = getOrderDeliveryBreakdown({
    order,
    deliveryHistory,
    orderDispatchHistory,
    deletedDeliveryIds
  });
  const delivered = delBreakdown.netDeliveredPairs;

  // 4. Bills linked strictly to this Order + Party
  const matchingBills = (exportBills || []).filter(b => {
    if (b.isCancelled) return false;
    const orderMatches =
      b.orderId === order.id || (!b.orderId && order.orderNo && b.orderNo === order.orderNo);
    if (!orderMatches) return false;
    if (ordCustNorm && b.companyName) {
      return normalizeTextKey(b.companyName) === ordCustNorm;
    }
    return true;
  });
  const billCompleted = matchingBills.reduce((s, b) => s + (Number(b.totalPairs) || 0), 0);
  const billRemaining = Math.max(0, delivered - billCompleted);

  // 5. Remaining, Fulfilled %, Extra Delivered (never negative!)
  const remainingToDeliver = orderedQty - delivered;
  const fulfilledPct =
    orderedQty > 0 ? Math.min(100, Math.round((delivered / orderedQty) * 100)) : 0;
  const extraDelivered = Math.max(0, delivered - orderedQty);

  return {
    orderId: order.id,
    orderNo: order.orderNo,
    orderedQty,
    cuttingReceived,
    grossDelivered: delBreakdown.grossDeliveredPairs,
    returnInward: delBreakdown.returnInwardPairs,
    delivered,
    billCompleted,
    billRemaining,
    remainingToDeliver,
    fulfilledPct,
    extraDelivered
  };
}

export function verifyOrderSyncConsistency(metrics: OrderDerivedMetrics, views: {
  topDelivered: number;
  historyDelivered: number;
  sectionADelivered: number;
}): { isSynced: boolean; message: string } {
  const { topDelivered, historyDelivered, sectionADelivered } = views;
  const isSynced = topDelivered === historyDelivered && historyDelivered === sectionADelivered;
  if (isSynced) {
    return {
      isSynced: true,
      message: `${metrics.orderNo} - Ordered ${metrics.orderedQty} - Cutting ${metrics.cuttingReceived} - Delivered ${metrics.delivered} - Remaining ${Math.max(0, metrics.remainingToDeliver)} - Check PASSED`
    };
  }
  return {
    isSynced: false,
    message: `SYNC ERROR - Top ${topDelivered} != History ${historyDelivered} != Section A ${sectionADelivered} - Recalculating`
  };
}
