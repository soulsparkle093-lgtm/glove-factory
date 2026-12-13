import { CustomerOrder, ExportBill, OrderItem } from '../types/factory';

/**
 * Strict bill-to-order matcher:
 * - If `bill.orderId` is set, ONLY match that exact `order.id` (never leak via `orderNo` to another order).
 * - Only if `bill.orderId` is missing/empty (legacy records), require BOTH `orderNo` AND `customerName` to match
 *   and exclude local-scope bills.
 */
export function doesBillBelongToOrder(bill: ExportBill, order: CustomerOrder): boolean {
  if (!bill || !order) return false;
  if (bill.orderId) {
    return bill.orderId === order.id;
  }
  if (bill.ledgerScope === 'local') return false;
  const ordNoNorm = (order.orderNo || '').trim().toLowerCase();
  const billNoNorm = (bill.orderNo || '').trim().toLowerCase();
  if (!ordNoNorm || billNoNorm !== ordNoNorm) return false;
  const ordCustNorm = (order.customerName || '').trim().toLowerCase();
  const billCustNorm = (bill.companyName || '').trim().toLowerCase();
  if (!ordCustNorm || !billCustNorm) return false;
  return billCustNorm === ordCustNorm;
}

export interface OrderBillCatalogRow {
  article: string;
  size: string;
  ordered: number;
  delivered: number;
}

export interface OrderBillEntryRef {
  billId: string;
  billNo: string;
  date: string;
  qty: number;
}

export interface CancelledOrderBillEntryRef {
  billId: string;
  billNo: string;
  date: string;
  cancelReason: string;
  cancelledAt: string;
  originalTotalPairs: number;
  originalBillAmount: number;
}

export interface EnrichedOrderBillSizeRow {
  key: string;
  article: string;
  size: string;
  ordered: number;
  delivered: number;
  effectiveTarget: number;
  billedQty: number;
  billedAmount: number;
  pendingBillQty: number;
  pendingAmount: number;
  billEntries: OrderBillEntryRef[];
  cancelledBillEntries: CancelledOrderBillEntryRef[];
}

export interface CancelledOrderBillSummary {
  billId: string;
  billNo: string;
  date: string;
  originalTotalPairs: number;
  originalBillAmount: number;
  cancelReason: string;
  cancelledAt: string;
  cancelledNote: string;
}

export interface OrderBillSummaryResult {
  billedPairs: number;
  billedAmount: number;
  paidAmount: number;
  unpaidAmount: number;
  pendingPairs: number;
  netBalanceBillPairs: number;
  pendingAmount: number;
  netBalanceBillAmount: number;
  avgRate: number;
  pendingBreakdownText: string;
  billSummaries: Array<{ billId: string; billNo: string; date: string; totalPairs: number }>;
  cancelledBills: CancelledOrderBillSummary[];
  sizeRows: EnrichedOrderBillSizeRow[];
}

const normArt = (s: string): string => (s || '').trim().toLowerCase();
const normSz = (s: string): string => {
  const cleaned = (s || '').trim().replace(/^size\s*/i, '').replace(/\s+/g, '').toLowerCase();
  if (!cleaned || cleaned === '-' || cleaned === 'n/a' || cleaned === 'none') return '';
  const digitsMatch = cleaned.match(/^(\d+)(?:\"|in|inch|inches)?$/i);
  if (digitsMatch) return String(Number(digitsMatch[1]));
  return cleaned;
};

export function computeOrderBillSummary(params: {
  orderExportBills: ExportBill[];
  sizeCatalog: OrderBillCatalogRow[];
  validOrderItems: OrderItem[];
  totalOriginalPairs: number;
  totalDeliveredPairs: number;
}): OrderBillSummaryResult {
  const { orderExportBills, sizeCatalog, validOrderItems, totalDeliveredPairs } = params;

  const activeBills = orderExportBills.filter(b => !b.isCancelled);
  const cancelledBillsRaw = orderExportBills.filter(b => Boolean(b.isCancelled));

  const chronologicalBills = activeBills
    .slice()
    .sort((a, b) => {
      const da = `${a.date || ''} ${a.createdAt || ''}`;
      const db = `${b.date || ''} ${b.createdAt || ''}`;
      return da.localeCompare(db) || (a.billNo || '').localeCompare(b.billNo || '');
    });

  const cancelledBills: CancelledOrderBillSummary[] = cancelledBillsRaw
    .slice()
    .sort((a, b) => (b.cancelledAt || b.date || '').localeCompare(a.cancelledAt || a.date || ''))
    .map(b => ({
      billId: b.id,
      billNo: b.billNo || '-',
      date: b.date || '',
      originalTotalPairs: Number(b.originalTotalPairs ?? b.totalPairs) || 0,
      originalBillAmount: Number(b.originalBillAmount ?? b.billAmount) || 0,
      cancelReason: b.cancelReason || 'Delivery Deleted by User - Delivered by Mistake',
      cancelledAt: b.cancelledAt || '',
      cancelledNote: b.cancelledNote || 'DELIVERY CANCELLED - GOODS NOT DELIVERED'
    }));

  const billedPairs = chronologicalBills.reduce((s, b) => s + (Number(b.totalPairs) || 0), 0);
  const billedAmount = chronologicalBills.reduce((s, b) => s + (Number(b.billAmount) || 0), 0);
  const paidAmount = chronologicalBills.reduce(
    (s, b) => s + (b.status === 'paid' ? Number(b.billAmount) || 0 : Number(b.paidAmount) || 0),
    0
  );

  const distinctArticles = Array.from(new Set(sizeCatalog.map(r => normArt(r.article)).filter(Boolean)));
  const singleArticleKey = distinctArticles.length === 1 ? distinctArticles[0] : '';

  const itemizedBilledQtyMap = new Map<string, number>();
  const itemizedBilledAmtMap = new Map<string, number>();
  const itemizedBillEntriesMap = new Map<string, OrderBillEntryRef[]>();
  const itemizedCancelledMap = new Map<string, CancelledOrderBillEntryRef[]>();
  const unitemizedBills: Array<{ billId: string; billNo: string; date: string; qty: number }> = [];

  cancelledBillsRaw.forEach(bill => {
    const ref: CancelledOrderBillEntryRef = {
      billId: bill.id,
      billNo: bill.billNo || '-',
      date: bill.date || '',
      cancelReason: bill.cancelReason || 'Delivery Deleted by User - Delivered by Mistake',
      cancelledAt: bill.cancelledAt || bill.date || '',
      originalTotalPairs: Number(bill.originalTotalPairs ?? bill.totalPairs) || 0,
      originalBillAmount: Number(bill.originalBillAmount ?? bill.billAmount) || 0
    };
    const matchedKeys = new Set<string>();
    if (bill.items && bill.items.length > 0) {
      bill.items.forEach(itm => {
        const rawArtKey = normArt(itm.article || '');
        const resolvedArtKey =
          rawArtKey && sizeCatalog.some(r => normArt(r.article) === rawArtKey)
            ? rawArtKey
            : singleArticleKey || rawArtKey;
        const k = `${resolvedArtKey}___${normSz(itm.size)}`;
        if (sizeCatalog.some(r => `${normArt(r.article)}___${normSz(r.size)}` === k)) {
          matchedKeys.add(k);
        }
      });
    }
    if (matchedKeys.size === 0 && sizeCatalog.length > 0) {
      const first = sizeCatalog[0];
      matchedKeys.add(`${normArt(first.article)}___${normSz(first.size)}`);
    }
    matchedKeys.forEach(k => {
      const arr = itemizedCancelledMap.get(k) || [];
      if (!arr.some(e => e.billId === ref.billId)) {
        arr.push(ref);
      }
      itemizedCancelledMap.set(k, arr);
    });
  });

  chronologicalBills.forEach(bill => {
    if (bill.items && bill.items.length > 0) {
      const perBillSizeQty = new Map<string, number>();
      let billUnmatchedQty = 0;
      bill.items.forEach(itm => {
        const rawArtKey = normArt(itm.article || '');
        const resolvedArtKey =
          rawArtKey && sizeCatalog.some(r => normArt(r.article) === rawArtKey)
            ? rawArtKey
            : singleArticleKey || rawArtKey;
        const k = `${resolvedArtKey}___${normSz(itm.size)}`;
        const qtyVal = Number(itm.qty) || 0;
        const amtVal = Number(itm.amount) || (Number(itm.rate) > 0 ? qtyVal * Number(itm.rate) : 0);
        if (sizeCatalog.some(r => `${normArt(r.article)}___${normSz(r.size)}` === k)) {
          itemizedBilledQtyMap.set(k, (itemizedBilledQtyMap.get(k) || 0) + qtyVal);
          itemizedBilledAmtMap.set(k, (itemizedBilledAmtMap.get(k) || 0) + amtVal);
          if (qtyVal > 0) {
            perBillSizeQty.set(k, (perBillSizeQty.get(k) || 0) + qtyVal);
          }
        } else {
          billUnmatchedQty += qtyVal;
        }
      });
      perBillSizeQty.forEach((qtyVal, k) => {
        const arr = itemizedBillEntriesMap.get(k) || [];
        arr.push({
          billId: bill.id,
          billNo: bill.billNo || '-',
          date: bill.date || '',
          qty: qtyVal
        });
        itemizedBillEntriesMap.set(k, arr);
      });
      if (billUnmatchedQty > 0) {
        unitemizedBills.push({
          billId: bill.id,
          billNo: bill.billNo || '-',
          date: bill.date || '',
          qty: billUnmatchedQty
        });
      }
    } else {
      const tp = Number(bill.totalPairs) || 0;
      if (tp > 0) {
        unitemizedBills.push({
          billId: bill.id,
          billNo: bill.billNo || '-',
          date: bill.date || '',
          qty: tp
        });
      }
    }
  });

  // Rule: Bill Reh Gaya MUST ALWAYS be calculated strictly from DELIVERED Qty - BILLED Qty (never Ordered Qty).
  const sizeRows = sizeCatalog.map(row => {
    const key = `${normArt(row.article)}___${normSz(row.size)}`;
    return {
      key,
      article: row.article,
      size: row.size,
      ordered: row.ordered,
      delivered: row.delivered,
      effectiveTarget: row.delivered,
      billedQty: itemizedBilledQtyMap.get(key) || 0,
      explicitAmount: itemizedBilledAmtMap.get(key) || 0,
      billEntries: [...(itemizedBillEntriesMap.get(key) || [])],
      cancelledBillEntries: [...(itemizedCancelledMap.get(key) || [])]
    };
  });

  if (unitemizedBills.length > 0 && sizeRows.length > 0) {
    unitemizedBills.forEach(ub => {
      let remainingAlloc = ub.qty;
      // Allocate up to delivered Qty per size row
      sizeRows.forEach(row => {
        if (remainingAlloc <= 0) return;
        const cap = Math.max(0, row.delivered - row.billedQty);
        const take = Math.min(remainingAlloc, cap);
        if (take > 0) {
          row.billedQty += take;
          row.billEntries.push({ billId: ub.billId, billNo: ub.billNo, date: ub.date, qty: take });
          remainingAlloc -= take;
        }
      });
      if (remainingAlloc > 0) {
        const targetRow = sizeRows.find(r => r.delivered > 0) || sizeRows[0];
        targetRow.billedQty += remainingAlloc;
        targetRow.billEntries.push({ billId: ub.billId, billNo: ub.billNo, date: ub.date, qty: remainingAlloc });
      }
    });
  }

  const sizeRateMap = new Map<string, number>();
  const artRateMap = new Map<string, number>();
  validOrderItems.forEach(itm => {
    const artKey = normArt(itm.title || itm.gloveType || itm.article || '');
    const itemRate = Number(itm.manualUnitRate ?? itm.rate ?? 0) || 0;
    if (artKey && itemRate > 0) artRateMap.set(artKey, itemRate);
    if (Array.isArray(itm.customSizes)) {
      itm.customSizes.forEach(cs => {
        const r = Number(cs.rate ?? itemRate) || 0;
        if (r > 0) {
          sizeRateMap.set(`${artKey}___${normSz(cs.size || '')}`, r);
        }
      });
    }
  });

  const rateCandidates = validOrderItems
    .flatMap(i => [
      Number(i.manualUnitRate ?? i.rate ?? 0),
      ...(Array.isArray(i.customSizes) ? i.customSizes.map(cs => Number(cs.rate ?? 0)) : [])
    ])
    .filter(r => r > 0);
  const defaultItemRate = rateCandidates.length > 0 ? rateCandidates[0] : 0;
  const avgRate = billedPairs > 0 && billedAmount > 0 ? billedAmount / billedPairs : defaultItemRate;

  const enrichedSizeRows: EnrichedOrderBillSizeRow[] = sizeRows.map(r => {
    const pendingBillQty = Math.max(0, r.delivered - r.billedQty);
    const exactRowRate =
      sizeRateMap.get(r.key) ||
      artRateMap.get(normArt(r.article)) ||
      avgRate;
    const rowBilledAmt = r.explicitAmount > 0 ? r.explicitAmount : Math.round(r.billedQty * exactRowRate);
    const rowPendingAmt = Math.round(pendingBillQty * exactRowRate);
    return {
      key: r.key,
      article: r.article,
      size: r.size,
      ordered: r.ordered,
      delivered: r.delivered,
      effectiveTarget: r.delivered,
      billedQty: r.billedQty,
      billedAmount: rowBilledAmt,
      pendingBillQty,
      pendingAmount: rowPendingAmt,
      billEntries: r.billEntries,
      cancelledBillEntries: r.cancelledBillEntries
    };
  });

  // Strict Formula: Bill Reh Gaya = DELIVERED Qty - BILLED Qty
  const netBalanceBillPairs = totalDeliveredPairs - billedPairs;
  const pendingPairs = Math.max(0, netBalanceBillPairs);

  const rowPendingSum = enrichedSizeRows.reduce((s, r) => s + r.pendingBillQty, 0);
  const rowPendingAmtSum = enrichedSizeRows.reduce((s, r) => s + r.pendingAmount, 0);

  const pendingAmount =
    enrichedSizeRows.length > 0 && rowPendingSum === pendingPairs
      ? rowPendingAmtSum
      : Math.round(pendingPairs * avgRate);
  const netBalanceBillAmount =
    netBalanceBillPairs === 0
      ? 0
      : netBalanceBillPairs < 0
      ? Math.round(netBalanceBillPairs * avgRate)
      : pendingAmount;

  const pendingBreakdownText = enrichedSizeRows
    .filter(r => r.pendingBillQty > 0)
    .map(r => `Size ${r.size}${distinctArticles.length > 1 ? ` (${r.article})` : ''} - ${r.pendingBillQty.toLocaleString()} Pairs`)
    .join(', ');

  const billSummaries = chronologicalBills.map(b => ({
    billId: b.id,
    billNo: b.billNo || '-',
    date: b.date || '',
    totalPairs: Number(b.totalPairs) || 0
  }));

  return {
    billedPairs,
    billedAmount,
    paidAmount,
    unpaidAmount: Math.max(0, billedAmount - paidAmount),
    pendingPairs,
    netBalanceBillPairs,
    pendingAmount,
    netBalanceBillAmount,
    avgRate,
    pendingBreakdownText,
    billSummaries,
    cancelledBills,
    sizeRows: enrichedSizeRows
  };
}
