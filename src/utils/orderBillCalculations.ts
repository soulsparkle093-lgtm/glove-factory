import { ExportBill, OrderItem } from '../types/factory';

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
  sizeRows: EnrichedOrderBillSizeRow[];
}

const normArt = (s: string): string => (s || '').trim().toLowerCase();
const normSz = (s: string): string => (s || '').trim().replace(/^size\s*/i, '').trim().toLowerCase();

export function computeOrderBillSummary(params: {
  orderExportBills: ExportBill[];
  sizeCatalog: OrderBillCatalogRow[];
  validOrderItems: OrderItem[];
  totalOriginalPairs: number;
  totalDeliveredPairs: number;
}): OrderBillSummaryResult {
  const { orderExportBills, sizeCatalog, validOrderItems, totalOriginalPairs, totalDeliveredPairs } = params;

  const chronologicalBills = orderExportBills
    .slice()
    .sort((a, b) => {
      const da = `${a.date || ''} ${a.createdAt || ''}`;
      const db = `${b.date || ''} ${b.createdAt || ''}`;
      return da.localeCompare(db) || (a.billNo || '').localeCompare(b.billNo || '');
    });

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
  const unitemizedBills: Array<{ billId: string; billNo: string; date: string; qty: number }> = [];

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

  const sizeRows = sizeCatalog.map(row => {
    const key = `${normArt(row.article)}___${normSz(row.size)}`;
    return {
      key,
      article: row.article,
      size: row.size,
      ordered: row.ordered,
      delivered: row.delivered,
      effectiveTarget: Math.max(row.ordered, row.delivered),
      billedQty: itemizedBilledQtyMap.get(key) || 0,
      explicitAmount: itemizedBilledAmtMap.get(key) || 0,
      billEntries: [...(itemizedBillEntriesMap.get(key) || [])]
    };
  });

  if (unitemizedBills.length > 0 && sizeRows.length > 0) {
    unitemizedBills.forEach(ub => {
      let remainingAlloc = ub.qty;
      // First allocate up to delivered (or ordered when not yet delivered)
      sizeRows.forEach(row => {
        if (remainingAlloc <= 0) return;
        const cap = Math.max(0, (row.delivered > 0 ? row.delivered : row.ordered) - row.billedQty);
        const take = Math.min(remainingAlloc, cap);
        if (take > 0) {
          row.billedQty += take;
          row.billEntries.push({ billId: ub.billId, billNo: ub.billNo, date: ub.date, qty: take });
          remainingAlloc -= take;
        }
      });
      // Second pass up to effectiveTarget
      if (remainingAlloc > 0) {
        sizeRows.forEach(row => {
          if (remainingAlloc <= 0) return;
          const cap = Math.max(0, row.effectiveTarget - row.billedQty);
          const take = Math.min(remainingAlloc, cap);
          if (take > 0) {
            row.billedQty += take;
            row.billEntries.push({ billId: ub.billId, billNo: ub.billNo, date: ub.date, qty: take });
            remainingAlloc -= take;
          }
        });
      }
      if (remainingAlloc > 0) {
        sizeRows[0].billedQty += remainingAlloc;
        sizeRows[0].billEntries.push({ billId: ub.billId, billNo: ub.billNo, date: ub.date, qty: remainingAlloc });
      }
    });
  }

  const rateCandidates = validOrderItems
    .map(i => Number(i.manualUnitRate ?? i.rate ?? 0))
    .filter(r => r > 0);
  const defaultItemRate = rateCandidates.length > 0 ? rateCandidates[0] : 0;
  const avgRate = billedPairs > 0 && billedAmount > 0 ? billedAmount / billedPairs : defaultItemRate;

  const enrichedSizeRows: EnrichedOrderBillSizeRow[] = sizeRows.map(r => {
    const pendingBillQty = Math.max(0, r.effectiveTarget - r.billedQty);
    const rowBilledAmt = r.explicitAmount > 0 ? r.explicitAmount : Math.round(r.billedQty * avgRate);
    const rowPendingAmt = Math.round(pendingBillQty * avgRate);
    return {
      key: r.key,
      article: r.article,
      size: r.size,
      ordered: r.ordered,
      delivered: r.delivered,
      effectiveTarget: r.effectiveTarget,
      billedQty: r.billedQty,
      billedAmount: rowBilledAmt,
      pendingBillQty,
      pendingAmount: rowPendingAmt,
      billEntries: r.billEntries
    };
  });

  const pendingPairs =
    enrichedSizeRows.length > 0
      ? enrichedSizeRows.reduce((s, r) => s + r.pendingBillQty, 0)
      : Math.max(0, Math.max(totalOriginalPairs, totalDeliveredPairs) - billedPairs);

  // Grand Total Bill Reh Gaya: if total billed exceeds Total Ordered Qty (e.g., 5760 > 5600),
  // show exact net difference (-160 Pairs Extra) so Ordered - Billed reconciles cleanly.
  const netBalanceBillPairs =
    billedPairs > totalOriginalPairs ? totalOriginalPairs - billedPairs : pendingPairs;

  const pendingAmount = Math.round(pendingPairs * avgRate);
  const netBalanceBillAmount = Math.round(netBalanceBillPairs * avgRate);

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
    sizeRows: enrichedSizeRows
  };
}
