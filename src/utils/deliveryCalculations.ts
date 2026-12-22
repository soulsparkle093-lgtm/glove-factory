import {
  AdvanceEntry,
  CustomerOrder,
  CuttingEntry,
  CuttingStockTransfer,
  CuttingTransaction,
  Cutting,
  DeliveryHistoryEntry,
  ExportBill,
  ExtraCuttingSale,
  ExtraCuttingTransfer,
  OrderDispatchHistory
} from '../types/factory';
import { getTodayKarachiDate, toPlainDateYMD } from './factoryFormatters';
import { computeOrderBillSummary, doesBillBelongToOrder } from './orderBillCalculations';
import { isNonStockLedgerEntryName } from './stockFilters';

export const normalizeTextKey = (value?: string | null): string =>
  (value || '').trim().toLowerCase();

export const normalizeSizeKey = (value?: string | null): string => {
  const raw = (value || '').trim().replace(/^size\s*/i, '').trim().toLowerCase();
  if (!raw || raw === '-' || raw === 'n/a' || raw === 'none') return '';
  return raw;
};

export const normalizeStrictSize = (value?: string | null): string => {
  const cleaned = (value || '')
    .trim()
    .replace(/^size\s*/i, '')
    .replace(/\s+/g, '')
    .toLowerCase();
  if (!cleaned || cleaned === '-' || cleaned === 'n/a' || cleaned === 'none') return '';
  const digitsMatch = cleaned.match(/^(\d+)(?:\"|in|inch|inches)?$/i);
  if (digitsMatch) return String(Number(digitsMatch[1]));
  return cleaned;
};

export const isStrictSizeMatch = (a?: string | null, b?: string | null): boolean => {
  const na = normalizeStrictSize(a);
  const nb = normalizeStrictSize(b);
  if (!na || !nb) return false;
  return na === nb;
};

export const canonicalSizeKey = (value?: string | null): string =>
  normalizeStrictSize(value) || normalizeSizeKey(value);

export interface DeduplicatedOrderDeliveryEntry {
  id: string;
  deliveryGroupId?: string;
  orderId: string;
  date: string;
  gatePassNo: string;
  returnNo?: string;
  hasExplicitPassNo?: boolean;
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
  source: 'delivery_history' | 'dispatch_fallback' | 'export_bill_fallback';
}

export const isReturnInwardEntry = (d: any): boolean => {
  if (!d) return false;
  const entryType = normalizeTextKey(d.entryType);
  if (entryType === 'return_inward' || entryType === 'return' || entryType === 'return_in') {
    return true;
  }
  const actionType = normalizeTextKey(d.actionType);
  if (actionType === 'returned_to_factory' || actionType === 'return_inward' || actionType === 'return') {
    return true;
  }
  if (d.isReturn === true) return true;
  const statusNorm = normalizeTextKey(d.status);
  if (statusNorm.includes('return')) return true;
  if (Number(d.quantity) < 0) return true;
  if (d.returnNo && String(d.returnNo).trim().length > 0 && entryType !== 'delivery') {
    return true;
  }
  if ((d.returnNote && String(d.returnNote).trim().length > 0) || (d.returnReason && String(d.returnReason).trim().length > 0)) {
    if (entryType !== 'delivery') return true;
  }
  const notesNorm = normalizeTextKey(d.notes);
  if (notesNorm.startsWith('return inward') && entryType !== 'delivery') {
    return true;
  }
  return false;
};

export interface OrderDeliveryBreakdownResult {
  entries: DeduplicatedOrderDeliveryEntry[];
  outwardEntries: DeduplicatedOrderDeliveryEntry[];
  returnInwardEntries: DeduplicatedOrderDeliveryEntry[];
  grossDeliveredPairs: number;
  returnInwardPairs: number;
  /** Signed Net delivered pairs = grossDelivered - returnInward (negative only when genuine return > delivered) */
  netDeliveredPairs: number;
  /** Map keyed by `${normArt}___${normSize}` for rows with explicit size */
  deliveredByArtSize: Map<string, number>;
  /** Map keyed by `${normArt}` for total net delivered per article (including unspecified size) */
  deliveredByArticle: Map<string, number>;
  /** Map keyed by `${normArt}` for deliveries that had NO explicit size */
  unspecifiedSizeByArticle: Map<string, number>;
  hasUnspecifiedSizeEntries: boolean;
}

export interface UnlinkedExportBillOutEntry {
  id: string;
  billId: string;
  billNo: string;
  date: string;
  orderId: string;
  orderNo: string;
  companyName: string;
  article: string;
  size: string;
  qty: number;
  rate: number;
  amount: number;
  description?: string;
  isReturn?: boolean;
  sourceScope?: 'export' | 'local' | 'advance';
}

/**
 * Computes Export, Local, and Advance Bill items that represent direct/extra Stock OUT
 * (Plus rows -> positive qty) or Stock Return/IN (Minus rows -> negative qty)
 * (not already backed by a matching deliveryHistory row).
 * Pass 1 claims explicit links (linkedDeliveryIds / billNo) with remaining available quantity.
 * Pass 2 claims remaining unclaimed deliveries for non-manual order-linked bills without linkedDeliveryIds.
 * Any remaining bill item qty >= 1 is emitted deterministically as `expbill-${b.id}-${idx}` or `advbill-${ae.id}-${idx}`.
 */
export function computeUnlinkedExportBillOutEntries(params: {
  exportBills?: ExportBill[];
  advanceEntries?: AdvanceEntry[];
  deliveryHistory?: DeliveryHistoryEntry[];
  deletedDeliveryIds?: Set<string> | string[];
  deletedOrderIds?: Set<string> | string[];
  targetArticle?: string;
}): UnlinkedExportBillOutEntry[] {
  const {
    exportBills = [],
    advanceEntries = [],
    deliveryHistory = [],
    deletedDeliveryIds,
    deletedOrderIds,
    targetArticle
  } = params;

  const deletedDelSet =
    deletedDeliveryIds instanceof Set
      ? deletedDeliveryIds
      : new Set(deletedDeliveryIds || []);
  const deletedOrdSet =
    deletedOrderIds instanceof Set
      ? deletedOrderIds
      : new Set(deletedOrderIds || []);
  const targetArtNorm = targetArticle ? normalizeTextKey(targetArticle) : '';

  const activeDeliveries = (deliveryHistory || []).filter(d => {
    if (!d || deletedDelSet.has(d.id) || (d as any).isDeleted) return false;
    if (d.article && (d.article.includes(',') || isNonStockLedgerEntryName(d.article))) return false;
    if (d.orderId && deletedOrdSet.has(d.orderId)) return false;
    if (d.customerOrderId && deletedOrdSet.has(d.customerOrderId)) return false;
    if (isReturnInwardEntry(d)) return false;
    return Math.abs(Number(d.quantity) || 0) > 0;
  });

  const availByDelId = new Map<string, number>();
  activeDeliveries.forEach(d => {
    availByDelId.set(d.id, Math.abs(Number(d.quantity) || 0));
  });

  interface PendingBillLine {
    id: string;
    bill: ExportBill;
    article: string;
    artNorm: string;
    size: string;
    szCanon: string;
    origQty: number;
    remainingQty: number;
    rate: number;
    amount: number;
    date: string;
  }

  const pendingLines: PendingBillLine[] = [];
  const returnEntries: UnlinkedExportBillOutEntry[] = [];

  (exportBills || []).forEach(b => {
    if (!b || b.isCancelled || b.entryKind === 'random_entry' || b.billCategory === 'material_receipt') return;
    if (b.orderId && deletedOrdSet.has(b.orderId)) return;
    const dateStr = toPlainDateYMD(b.date || b.createdAt) || getTodayKarachiDate();
    const scope: 'export' | 'local' = b.ledgerScope === 'local' ? 'local' : 'export';
    (b.items || []).forEach((itm, idx) => {
      const art = (itm.article || '').trim();
      if (!art || isNonStockLedgerEntryName(art)) return;
      const artNorm = normalizeTextKey(art);
      const expId = `expbill-${b.id}-${idx}`;
      if (deletedDelSet.has(expId)) return;
      const qty = Math.abs(Number(itm.qty) || 0);
      if (qty <= 0) return;
      const cleanSize = (itm.size || 'Standard').trim() || 'Standard';
      const rate = Number(itm.rate) || 0;
      const lineAmt = Math.abs(Number(itm.amount)) || qty * rate;

      if (itm.rowType === 'minus') {
        if (!targetArtNorm || artNorm === targetArtNorm) {
          returnEntries.push({
            id: expId,
            billId: b.id,
            billNo: (b.billNo || '').trim() || '-',
            date: dateStr,
            orderId: b.orderId || '',
            orderNo: b.orderNo || '',
            companyName: b.companyName || (scope === 'local' ? 'Local Party' : 'Export Customer'),
            article: art,
            size: cleanSize,
            qty: -qty,
            rate,
            amount: -lineAmt,
            description: b.description,
            isReturn: true,
            sourceScope: scope
          });
        }
        return;
      }

      pendingLines.push({
        id: expId,
        bill: b,
        article: art,
        artNorm,
        size: cleanSize,
        szCanon: canonicalSizeKey(cleanSize),
        origQty: qty,
        remainingQty: qty,
        rate,
        amount: lineAmt,
        date: dateStr
      });
    });
  });

  const consumeFromDeliveries = (
    line: PendingBillLine,
    matcher: (d: DeliveryHistoryEntry) => boolean
  ) => {
    for (const d of activeDeliveries) {
      if (line.remainingQty <= 0) break;
      const avail = availByDelId.get(d.id) || 0;
      if (avail <= 0) continue;
      if (!matcher(d)) continue;
      const take = Math.min(line.remainingQty, avail);
      availByDelId.set(d.id, avail - take);
      line.remainingQty -= take;
    }
  };

  const normalizeBillNoKey = (raw?: string | null): string =>
    (raw || '')
      .toLowerCase()
      .replace(/\b(bill|inv|invoice|no|exp|export)\b\.?/gi, '')
      .replace(/[^a-z0-9]/g, '')
      .replace(/^0+/, '') || '';

  // Pass 1: Explicit links (linkedDeliveryIds or normalized billNo match — prevents "bill #18" vs "18" double-counting)
  pendingLines.forEach(line => {
    const linkedIds = new Set(line.bill.linkedDeliveryIds || []);
    const bBillNoLow = normalizeTextKey(line.bill.billNo);
    const bBillNoClean = normalizeBillNoKey(line.bill.billNo);
    const hasExplicitLink = (d: DeliveryHistoryEntry) => {
      if (linkedIds.has(d.id)) return true;
      if (!bBillNoLow && !bBillNoClean) return false;
      const dBillNoLow = normalizeTextKey(d.billNo);
      if (bBillNoLow && dBillNoLow === bBillNoLow) return true;
      const dBillNoClean = normalizeBillNoKey(d.billNo);
      return Boolean(bBillNoClean && dBillNoClean && dBillNoClean === bBillNoClean);
    };

    if (linkedIds.size === 0 && !bBillNoLow && !bBillNoClean) return;

    consumeFromDeliveries(line, d => {
      if (normalizeTextKey(d.article) !== line.artNorm) return false;
      if (!hasExplicitLink(d)) return false;
      const dSz = canonicalSizeKey(d.size);
      if (!line.szCanon || line.szCanon === 'standard' || !dSz || dSz === 'standard') return true;
      return dSz === line.szCanon;
    });

    if (line.remainingQty > 0 && linkedIds.size > 0) {
      consumeFromDeliveries(line, d => normalizeTextKey(d.article) === line.artNorm && linkedIds.has(d.id));
    }
  });

  // Pass 2: Automatic bills linked only via orderId (without linkedDeliveryIds) consume unclaimed order deliveries
  pendingLines.forEach(line => {
    if (line.remainingQty <= 0) return;
    if (!line.bill.orderId) return;
    if (line.bill.entryMode === 'manual' || line.bill.entryMode === 'without_delivery') return;
    if ((line.bill.linkedDeliveryIds || []).length > 0) return;
    const ordId = line.bill.orderId;
    consumeFromDeliveries(line, d => {
      if (normalizeTextKey(d.article) !== line.artNorm) return false;
      if (d.orderId !== ordId && d.customerOrderId !== ordId) return false;
      const dSz = canonicalSizeKey(d.size);
      if (!line.szCanon || line.szCanon === 'standard' || !dSz || dSz === 'standard') return true;
      return dSz === line.szCanon;
    });
    if (line.remainingQty > 0) {
      consumeFromDeliveries(
        line,
        d => normalizeTextKey(d.article) === line.artNorm && (d.orderId === ordId || d.customerOrderId === ordId)
      );
    }
  });

  const advanceBillEntries: UnlinkedExportBillOutEntry[] = [];
  (advanceEntries || []).forEach(ae => {
    if (!ae || ae.entryKind === 'random_entry' || !Array.isArray(ae.items) || ae.items.length === 0) return;
    const dateStr = toPlainDateYMD(ae.date || ae.createdAt) || getTodayKarachiDate();
    ae.items.forEach((itm, idx) => {
      const art = (itm.article || '').trim();
      if (!art || isNonStockLedgerEntryName(art)) return;
      const artNorm = normalizeTextKey(art);
      if (targetArtNorm && artNorm !== targetArtNorm) return;
      const advId = `advbill-${ae.id}-${idx}`;
      if (deletedDelSet.has(advId)) return;
      const qty = Math.abs(Number(itm.qty) || 0);
      if (qty <= 0) return;
      const cleanSize = (itm.size || 'Standard').trim() || 'Standard';
      const rate = Number(itm.rate) || 0;
      const lineAmt = Math.abs(Number(itm.amount)) || qty * rate;
      const isMinus = itm.rowType === 'minus';
      advanceBillEntries.push({
        id: advId,
        billId: ae.id,
        billNo: (ae.billNo || ae.refNo || '').trim() || '-',
        date: dateStr,
        orderId: '',
        orderNo: '',
        companyName: ae.partyName || 'Advance Party',
        article: art,
        size: cleanSize,
        qty: isMinus ? -qty : qty,
        rate,
        amount: isMinus ? -lineAmt : lineAmt,
        description: ae.detail || ae.note,
        isReturn: isMinus,
        sourceScope: 'advance'
      });
    });
  });

  const outLines: UnlinkedExportBillOutEntry[] = pendingLines
    .filter(line => line.remainingQty > 0 && (!targetArtNorm || line.artNorm === targetArtNorm))
    .map(line => {
      const rate = line.rate;
      const amount = line.remainingQty === line.origQty ? line.amount : line.remainingQty * rate;
      const scope: 'export' | 'local' = line.bill.ledgerScope === 'local' ? 'local' : 'export';
      return {
        id: line.id,
        billId: line.bill.id,
        billNo: (line.bill.billNo || '').trim() || '-',
        date: line.date,
        orderId: line.bill.orderId || '',
        orderNo: line.bill.orderNo || '',
        companyName: line.bill.companyName || (scope === 'local' ? 'Local Party' : 'Export Customer'),
        article: line.article,
        size: line.size,
        qty: line.remainingQty,
        rate,
        amount,
        description: line.bill.description,
        isReturn: false,
        sourceScope: scope
      };
    });

  return [...outLines, ...returnEntries, ...advanceBillEntries];
}

/**
 * Single Source of Truth for an order's Delivery History + Return Inward calculation.
 * Never guesses Size 10 when size is blank/missing, deduplicates strictly by doc ID
 * (so confirmed separate deliveries sum accurately), and never reads cached `order.totalDelivered`.
 */
export function getOrderDeliveryBreakdown(params: {
  order: CustomerOrder;
  deliveryHistory: DeliveryHistoryEntry[];
  orderDispatchHistory?: OrderDispatchHistory[];
  deletedDeliveryIds?: Set<string> | string[];
  exportBills?: ExportBill[];
}): OrderDeliveryBreakdownResult {
  const { order, deliveryHistory, orderDispatchHistory = [], deletedDeliveryIds, exportBills = [] } = params;
  const deletedSet =
    deletedDeliveryIds instanceof Set
      ? deletedDeliveryIds
      : new Set(deletedDeliveryIds || []);

  const orderId = order.id;
  const orderNo = order.orderNo;
  const orderCustNorm = normalizeTextKey(order.customerName);

  const seenIds = new Set<string>();
  const entries: DeduplicatedOrderDeliveryEntry[] = [];

  const orderMatchedRaw = (deliveryHistory || []).filter(d => {
    if (!d || deletedSet.has(d.id) || (d as any).isDeleted) return false;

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

  // Skip legacy comma-joined summary docs ONLY when individual child rows exist for the same pass/group
  const matchingStock = orderMatchedRaw.filter(d => {
    if (!d.article || !d.article.includes(',')) return true;
    const dGp = normalizeTextKey(d.returnNo || d.gatePassNo);
    const hasChild = orderMatchedRaw.some(other => {
      if (other.id === d.id || (other.article && other.article.includes(','))) return false;
      if (d.deliveryGroupId && other.deliveryGroupId === d.deliveryGroupId) return true;
      const oGp = normalizeTextKey(other.returnNo || other.gatePassNo);
      return Boolean(dGp && oGp && dGp === oGp);
    });
    return !hasChild;
  });

  if (matchingStock.length > 0) {
    // Propagate return_inward across sibling lines of the exact same return batch (deliveryGroupId or return pass)
    const outwardExplicitPasses = new Set<string>();
    matchingStock.forEach(d => {
      if (normalizeTextKey(d.entryType) === 'delivery' && !d.returnNo && !isReturnInwardEntry(d)) {
        const gpTok = normalizeTextKey(d.gatePassNo);
        if (gpTok && gpTok !== '-') outwardExplicitPasses.add(gpTok);
      }
    });

    const returnGroupIds = new Set<string>();
    const returnPassDateTokens = new Set<string>();
    const returnUnambiguousPassTokens = new Set<string>();
    matchingStock.forEach(d => {
      if (!isReturnInwardEntry(d)) return;
      if (d.deliveryGroupId) returnGroupIds.add(d.deliveryGroupId);
      const tok = normalizeTextKey(d.returnNo || d.gatePassNo);
      const dt = toPlainDateYMD(d.date || d.deliveryDate || d.createdAt) || '';
      if (tok && tok !== '-') {
        if (dt) returnPassDateTokens.add(`${tok}___${dt}`);
        if (!outwardExplicitPasses.has(tok) || Boolean(d.returnNo)) {
          returnUnambiguousPassTokens.add(tok);
        }
      }
    });

    matchingStock.forEach((d, idx) => {
      if (seenIds.has(d.id)) return;
      const qty = Math.abs(Number(d.quantity) || 0);
      if (qty <= 0) return;

      const explicitDelivery = normalizeTextKey(d.entryType) === 'delivery' && !d.returnNo;
      const tok = normalizeTextKey(d.returnNo || d.gatePassNo);
      const dt = toPlainDateYMD(d.date || d.deliveryDate || d.createdAt) || '';
      const hasNoBill = !d.billNo || d.billNo === '-' || normalizeTextKey(d.billNo) === 'n/a';
      const matchesReturnSibling =
        !explicitDelivery &&
        ((d.deliveryGroupId && returnGroupIds.has(d.deliveryGroupId)) ||
          (!d.entryType &&
            hasNoBill &&
            ((Boolean(tok && dt && returnPassDateTokens.has(`${tok}___${dt}`))) ||
              (Boolean(tok && returnUnambiguousPassTokens.has(tok))))));

      const entryType: 'delivery' | 'return_inward' =
        isReturnInwardEntry(d) || matchesReturnSibling ? 'return_inward' : 'delivery';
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
      const rawExplicitPass = String(
        entryType === 'return_inward' ? (d.returnNo || d.gatePassNo || '') : (d.gatePassNo || '')
      ).trim();
      const hasExplicitPassNo = rawExplicitPass.length > 0 && rawExplicitPass !== '-';
      const gatePassNo =
        entryType === 'return_inward'
          ? (d.returnNo || d.gatePassNo || `RT-${String(idx + 1).padStart(2, '0')}`)
          : (d.gatePassNo || `GP-${String(idx + 1).padStart(3, '0')}`);
      const billNo = (d.billNo || '').trim() || '-';
      const article = (d.article || order.items?.[0]?.title || order.items?.[0]?.article || 'Glove Article').trim();

      seenIds.add(d.id);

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
        returnNo: entryType === 'return_inward' ? (d.returnNo || d.gatePassNo || gatePassNo) : d.returnNo,
        hasExplicitPassNo,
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
      .filter(entry => {
        if (entry.orderId !== orderId) return false;
        const act = normalizeTextKey(entry.actionType);
        return act === 'dispatched_to_customer' || act === 'returned_to_factory' || isReturnInwardEntry(entry);
      })
      .forEach((entry, idx) => {
        if (seenIds.has(entry.id)) return;
        const qty = Math.abs(Number(entry.quantity) || 0);
        if (qty <= 0) return;

        const isReturnFallback = normalizeTextKey(entry.actionType) === 'returned_to_factory' || isReturnInwardEntry(entry);
        const sizeFromSizes = entry.sizes
          ? Object.entries(entry.sizes).find(([, q]) => Number(q) > 0)?.[0] || ''
          : (entry.size || '');
        const normSz = normalizeSizeKey(sizeFromSizes);
        const hasExplicitSize = normSz.length > 0 && normSz !== 'standard' && normSz !== 'all';
        const article = (entry.article || order.items?.[0]?.title || order.items?.[0]?.article || 'Glove Article').trim();
        const dateStr = toPlainDateYMD(entry.date || entry.createdAt) || getTodayKarachiDate();
        const rawExplicitPass = String((entry as any).returnNo || (entry as any).gatePassNo || '').trim();
        const hasExplicitPassNo = rawExplicitPass.length > 0 && rawExplicitPass !== '-';
        const gatePassNo = (entry as any).gatePassNo || (isReturnFallback ? `RT-${String(idx + 1).padStart(2, '0')}` : `GP-${String(idx + 1).padStart(3, '0')}`);
        const billNo = (entry as any).billNo || '-';

        seenIds.add(entry.id);

        const rate = Number(order.items?.[0]?.rate) || 0;
        entries.push({
          id: entry.id,
          deliveryGroupId: (entry as any).deliveryGroupId,
          orderId,
          date: dateStr,
          gatePassNo,
          returnNo: isReturnFallback ? gatePassNo : undefined,
          hasExplicitPassNo,
          billNo,
          article,
          size: sizeFromSizes || 'Not Size-wise',
          hasExplicitSize,
          qty,
          entryType: isReturnFallback ? 'return_inward' : 'delivery',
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

  // Merge unlinked active Export Bill items belonging to this order so direct/manual bills
  // immediately reflect in Delivered & Cutting Stock (-50 before cutting) without double-counting deliveryHistory
  const orderExportBills = (exportBills || []).filter(b => b && doesBillBelongToOrder(b, order));
  const unlinkedBillEntries = computeUnlinkedExportBillOutEntries({
    exportBills: orderExportBills,
    deliveryHistory: matchingStock,
    deletedDeliveryIds: deletedSet
  });
  unlinkedBillEntries.forEach(eb => {
    if (seenIds.has(eb.id)) return;
    seenIds.add(eb.id);
    const normSz = normalizeSizeKey(eb.size);
    const hasExplicitSize = normSz.length > 0 && normSz !== 'all';
    entries.push({
      id: eb.id,
      orderId,
      date: eb.date,
      gatePassNo: 'Direct Bill',
      billNo: eb.billNo || '-',
      article: eb.article,
      size: eb.size,
      hasExplicitSize,
      qty: eb.qty,
      entryType: 'delivery',
      customerName: eb.companyName || order.customerName || '',
      vehicleNo: '',
      driverName: '',
      biltyNo: '',
      rate: eb.rate,
      amount: eb.amount,
      notes: eb.description || `Direct Export Bill #${eb.billNo || ''}`,
      source: 'export_bill_fallback'
    });
  });

  if (order.isAutoOrder && unlinkedBillEntries.length === 0 && matchingStock.length === 0) {
    orderExportBills
      .filter(b => b && !b.isCancelled && (Number(b.totalPairs) || 0) > 0)
      .forEach(b => {
        const fbId = `expbill-${b.id}-fallback`;
        if (seenIds.has(fbId) || deletedSet.has(fbId)) return;
        seenIds.add(fbId);
        const firstItem = order.items?.[0];
        const firstSize = firstItem?.customSizes?.[0]?.size || 'Standard';
        const normSz = normalizeSizeKey(firstSize);
        const hasExplicitSize = normSz.length > 0 && normSz !== 'all';
        const qty = Number(b.totalPairs) || 0;
        entries.push({
          id: fbId,
          orderId,
          date: b.date || order.orderDate || '',
          gatePassNo: 'Direct Bill',
          billNo: b.billNo || '-',
          article: firstItem?.title || firstItem?.article || order.article || 'Gloves',
          size: firstSize,
          hasExplicitSize,
          qty,
          entryType: 'delivery',
          customerName: b.companyName || order.customerName || '',
          vehicleNo: '',
          driverName: '',
          biltyNo: '',
          rate: 0,
          amount: 0,
          notes: b.description || `Auto Order from Bill #${b.billNo || ''}`,
          source: 'export_bill_fallback'
        });
      });
  }

  const outwardEntries = entries.filter(e => e.entryType === 'delivery');
  const returnInwardEntries = entries.filter(e => e.entryType === 'return_inward');

  const grossDeliveredPairs = outwardEntries.reduce((s, e) => s + e.qty, 0);
  const returnInwardPairs = returnInwardEntries.reduce((s, e) => s + e.qty, 0);
  const netDeliveredPairs = grossDeliveredPairs - returnInwardPairs;

  const deliveredByArtSize = new Map<string, number>();
  const deliveredByArticle = new Map<string, number>();
  const unspecifiedSizeByArticle = new Map<string, number>();
  let hasUnspecifiedSizeEntries = false;

  entries.forEach(e => {
    const sign = e.entryType === 'return_inward' ? -1 : 1;
    const artK = normalizeTextKey(e.article);
    deliveredByArticle.set(artK, (deliveredByArticle.get(artK) || 0) + sign * e.qty);
    if (e.hasExplicitSize) {
      const szK = canonicalSizeKey(e.size);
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
  exportBills?: ExportBill[];
}): number {
  return getOrderDeliveryBreakdown(params).netDeliveredPairs;
}

export interface OrderDerivedSizeRow {
  key: string;
  article: string;
  size: string;
  ordered: number;
  normalCutting: number;
  transferredIn: number;
  transferredOut: number;
  rawCutting: number;
  /** Net cutting available on this article+size = Math.max(0, normalCutting + transferredIn - transferredOut) */
  cuttingReceived: number;
  delivered: number;
  billed: number;
  cuttingStock: number;
  cuttingBalance: number;
  remainingToDeliver: number;
  /** Canonical size formula: Original Order + Normal Cutting + Transferred Cutting (net) - Delivered */
  totalSizeQty: number;
  extraCutting: number;
  transferableExtra: number;
  soldOut: number;
  transferredFromSources: string[];
}

export interface OrderDerivedMetrics {
  orderId: string;
  orderNo: string;
  orderedQty: number;
  normalCutting: number;
  transferredIn: number;
  transferredOut: number;
  cuttingReceived: number;
  grossDelivered: number;
  returnInward: number;
  delivered: number;
  billCompleted: number;
  billRemaining: number;
  remainingToDeliver: number;
  fulfilledPct: number;
  extraDelivered: number;
  sizeRows: OrderDerivedSizeRow[];
  sizeRowMap: Map<string, OrderDerivedSizeRow>;
  getSizeMetrics: (article: string, size: string) => OrderDerivedSizeRow | undefined;
}

/**
 * Computes ALL order & per-(article, size) metrics using ONE single authoritative formula.
 * Transferred Cutting (In and Out) is handled uniformly across Article Wise, Cutting History,
 * Summary (`OrderHistoryDetailReport`), and PDF exports — never added in one place and skipped in another.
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
  cuttingStockTransfers?: CuttingStockTransfer[];
  extraCuttingSales?: ExtraCuttingSale[];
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
    cuttingStockTransfers = [],
    extraCuttingSales = [],
    exportBills = []
  } = params;

  const deletedCutSet =
    deletedCuttingIds instanceof Set ? deletedCuttingIds : new Set(deletedCuttingIds || []);
  const ordCustNorm = normalizeTextKey(order.customerName);

  const sizeMap = new Map<string, OrderDerivedSizeRow>();
  const ensureRow = (articleValue: string, sizeValue: string): OrderDerivedSizeRow => {
    const rawArt = (articleValue || '').trim();
    const article = rawArt && !rawArt.includes(',') ? rawArt : (order.items?.[0]?.title || order.items?.[0]?.article || 'Article').trim();
    const size = (sizeValue || '').trim() || '-';
    const key = `${normalizeTextKey(article)}___${canonicalSizeKey(size)}`;
    const existing = sizeMap.get(key);
    if (existing) return existing;
    const created: OrderDerivedSizeRow = {
      key,
      article,
      size,
      ordered: 0,
      normalCutting: 0,
      transferredIn: 0,
      transferredOut: 0,
      rawCutting: 0,
      cuttingReceived: 0,
      delivered: 0,
      billed: 0,
      cuttingStock: 0,
      cuttingBalance: 0,
      remainingToDeliver: 0,
      totalSizeQty: 0,
      extraCutting: 0,
      transferableExtra: 0,
      soldOut: 0,
      transferredFromSources: []
    };
    sizeMap.set(key, created);
    return created;
  };

  // 1. Ordered Qty from Original Order items (Immutable)
  const validItems = (order.items || []).filter(i => {
    const qty = Number(i.originalQty) || Number(i.totalPairs) || Number(i.qty) || 0;
    const title = (i.title || i.gloveType || i.article || '').trim().toLowerCase();
    return (qty > 0 || (i.customSizes && i.customSizes.length > 0)) && !title.includes('size matrix') && !title.includes('/ matrix') && title !== 'unspecified article';
  });

  validItems.forEach(item => {
    const art = (item.title || item.gloveType || item.article || 'Article').trim();
    if (item.customSizes && item.customSizes.length > 0) {
      item.customSizes
        .filter(cs => Number(cs.quantity) > 0 || (cs.size && cs.size.trim().length > 0))
        .forEach(cs => {
          ensureRow(art, cs.size || '-').ordered += Number(cs.quantity) || 0;
        });
    } else {
      const sizes = Object.entries(item.sizes || {}).filter(([, quantity]) => Number(quantity) > 0);
      if (sizes.length > 0) {
        sizes.forEach(([size, quantity]) => {
          ensureRow(art, size).ordered += Number(quantity) || 0;
        });
      } else {
        const origQty = Number(item.originalQty) || Number(item.totalPairs) || Number(item.qty) || 0;
        const rawSz = (item.size || '').trim();
        const cleanSz = rawSz === '10000' || rawSz === '10,000' || rawSz === String(origQty) ? 'Standard' : rawSz || '-';
        ensureRow(art, cleanSz).ordered += origQty;
      }
    }
  });

  (order.cuttingArticleSizes || []).forEach(cas => {
    if (cas?.article) ensureRow(cas.article, cas.size || '-');
  });

  // 2. Cutting Received: Deduplicated Normal Cutting + Deduplicated Transferred In - Deduplicated Transferred Out
  const deletedEntryIds = new Set<string>([
    ...deletedCutSet,
    ...cuttingEntries.filter(e => e.isDeleted).map(e => e.id),
    ...cuttingTransactions.filter(t => t.isDeleted).map(t => t.id)
  ]);

  const seenNormalIds = new Set<string>();
  const creditEntriesPool: Array<{
    id: string;
    extraTransferId?: string;
    article: string;
    size: string;
    qty: number;
    sourceLabel?: string;
  }> = [];

  const matchesThisOrder = (c: {
    orderId?: string;
    customerOrder?: string;
    orderNo?: string;
    customerName?: string;
  }) => {
    const cCustNorm = normalizeTextKey(c.customerName);
    const hasExplicitId = Boolean(c.orderId || c.customerOrder);
    if (hasExplicitId) {
      return c.orderId === order.id || c.customerOrder === order.id;
    }
    const orderNoNorm = normalizeTextKey(c.orderNo);
    if (
      cCustNorm === 'direct stock (no order)' ||
      orderNoNorm === 'no order' ||
      orderNoNorm === 'direct to stock'
    ) {
      return false;
    }
    return Boolean(order.orderNo && c.orderNo === order.orderNo) && (!cCustNorm || !ordCustNorm || cCustNorm === ordCustNorm);
  };

  cuttingEntries.forEach(entry => {
    if (!entry || entry.isDeleted || entry.isDirectStock || entry.hideInOrder || deletedEntryIds.has(entry.id)) return;
    if (!matchesThisOrder(entry)) return;
    if (entry.type !== 'RECEIVE' && entry.type !== 'RETURN') return;
    const art = (entry.articleTitle || entry.article || '').trim();
    if (!art || art.includes(',')) return;
    const qtyVal = Math.abs(Number(entry.pairs ?? entry.totalQty ?? entry.quantity ?? 0));
    if (qtyVal <= 0) return;

    if (entry.isExtraTransferCredit) {
      creditEntriesPool.push({
        id: entry.id,
        extraTransferId: entry.extraTransferId,
        article: art,
        size: entry.sizeName || entry.size || '-',
        qty: qtyVal,
        sourceLabel: entry.transferredFromOrderNo || entry.cutterName
      });
      return;
    }

    if (seenNormalIds.has(entry.id)) return;
    seenNormalIds.add(entry.id);
    const row = ensureRow(art, entry.sizeName || entry.size || '-');
    row.normalCutting += entry.type === 'RETURN' ? -qtyVal : qtyVal;
  });

  // Fallback for cuttingTransactions not already represented by cuttingEntries
  if (seenNormalIds.size === 0) {
    cuttingTransactions.forEach(tx => {
      if (!tx || tx.isDeleted || tx.isDirectStock || tx.hideInOrder || deletedEntryIds.has(tx.id) || seenNormalIds.has(tx.id)) return;
      if (!matchesThisOrder(tx)) return;
      if (tx.type !== 'RECEIVE' && tx.type !== 'RETURN') return;
      const art = (tx.articleTitle || tx.article || '').trim();
      if (!art || art.includes(',')) return;
      const qtyVal = Math.abs(Number(tx.totalQty ?? tx.qty ?? 0));
      if (qtyVal <= 0) return;

      if (tx.isExtraTransferCredit) {
        if (!creditEntriesPool.some(ce => ce.id === tx.id)) {
          creditEntriesPool.push({
            id: tx.id,
            extraTransferId: tx.extraTransferId,
            article: art,
            size: tx.sizeName || tx.size || '-',
            qty: qtyVal,
            sourceLabel: tx.transferredFromOrderNo
          });
        }
        return;
      }

      seenNormalIds.add(tx.id);
      const row = ensureRow(art, tx.sizeName || tx.size || '-');
      row.normalCutting += tx.type === 'RETURN' ? -qtyVal : qtyVal;
    });

    if (seenNormalIds.size === 0) {
      cuttings.forEach(c => {
        if (!c || (c as any).isDeleted || c.status !== 'Received' || deletedEntryIds.has(c.id)) return;
        const cCustNorm = normalizeTextKey((c as any).customerName);
        const ok = c.orderId
          ? c.orderId === order.id
          : Boolean(order.orderNo && c.orderNo === order.orderNo) && (!cCustNorm || !ordCustNorm || cCustNorm === ordCustNorm);
        if (!ok || seenNormalIds.has(c.id)) return;
        const art = (c.gloveType || (c as any).article || '').trim();
        if (!art || art.includes(',')) return;
        const qtyVal = Math.abs(Number(c.qty) || 0);
        if (qtyVal <= 0) return;
        seenNormalIds.add(c.id);
        ensureRow(art, c.size || '-').normalCutting += qtyVal;
      });
    }
  } else {
    // Also capture any extra transfer credit entries stored only in cuttingTransactions
    cuttingTransactions.forEach(tx => {
      if (!tx || tx.isDeleted || tx.isDirectStock || tx.hideInOrder || deletedEntryIds.has(tx.id)) return;
      if (!tx.isExtraTransferCredit || !matchesThisOrder(tx)) return;
      if (creditEntriesPool.some(ce => ce.id === tx.id)) return;
      const art = (tx.articleTitle || tx.article || '').trim();
      const qtyVal = Math.abs(Number(tx.totalQty ?? tx.qty ?? 0));
      if (!art || qtyVal <= 0) return;
      creditEntriesPool.push({
        id: tx.id,
        extraTransferId: tx.extraTransferId,
        article: art,
        size: tx.sizeName || tx.size || '-',
        qty: qtyVal,
        sourceLabel: tx.transferredFromOrderNo
      });
    });
  }

  // Transfers IN & OUT (deduplicated by transfer ID across cuttingStockTransfers & extraCuttingTransfers)
  const seenTransferInIds = new Set<string>();
  const seenTransferOutIds = new Set<string>();
  const seenCreditEntryIds = new Set<string>();

  (cuttingStockTransfers || []).forEach(tr => {
    const qty = Math.abs(Number(tr.qty) || 0);
    if (qty <= 0) return;
    if (tr.sourceOrderId === order.id && !seenTransferOutIds.has(tr.id)) {
      seenTransferOutIds.add(tr.id);
      ensureRow(tr.sourceArticle, tr.sourceSize || '-').transferredOut += qty;
    }
    if (tr.targetOrderId === order.id && !seenTransferInIds.has(tr.id)) {
      seenTransferInIds.add(tr.id);
      if (tr.creditedCuttingEntryId) seenCreditEntryIds.add(tr.creditedCuttingEntryId);
      const row = ensureRow(tr.targetArticle || tr.sourceArticle, tr.targetSize || tr.sourceSize || '-');
      row.transferredIn += qty;
      const src = tr.sourceOrderNo ? `#${tr.sourceOrderNo}` : tr.sourceCustomerName || 'Other Order';
      if (src && !row.transferredFromSources.includes(src)) {
        row.transferredFromSources.push(src);
      }
    }
  });

  (extraCuttingTransfers || []).forEach(tr => {
    const qty = Math.abs(Number((tr as any).qty ?? (tr as any).transferQty ?? 0));
    if (qty <= 0) return;
    if (tr.sourceOrderId === order.id && !seenTransferOutIds.has(tr.id)) {
      seenTransferOutIds.add(tr.id);
      ensureRow(tr.article, tr.size || '-').transferredOut += qty;
    }
    if (tr.targetOrderId === order.id && !seenTransferInIds.has(tr.id)) {
      seenTransferInIds.add(tr.id);
      if (tr.creditedCuttingEntryId) seenCreditEntryIds.add(tr.creditedCuttingEntryId);
      const row = ensureRow(tr.article, tr.size || '-');
      row.transferredIn += qty;
      const src = tr.sourceOrderNo ? `#${tr.sourceOrderNo}` : tr.sourceCustomerName || 'Other Order';
      if (src && !row.transferredFromSources.includes(src)) {
        row.transferredFromSources.push(src);
      }
    }
  });

  // Fallback for any legacy credited entry without a matching transfer record in memory
  creditEntriesPool.forEach(ce => {
    if (seenCreditEntryIds.has(ce.id)) return;
    if (ce.extraTransferId && seenTransferInIds.has(ce.extraTransferId)) return;
    seenCreditEntryIds.add(ce.id);
    const row = ensureRow(ce.article, ce.size || '-');
    row.transferredIn += ce.qty;
    if (ce.sourceLabel && !row.transferredFromSources.includes(ce.sourceLabel)) {
      row.transferredFromSources.push(ce.sourceLabel);
    }
  });

  // 3. Delivered Qty (Single Source of Truth from Delivery History - never clamp mid-loop so newest-first returns always subtract!)
  const delBreakdown = getOrderDeliveryBreakdown({
    order,
    deliveryHistory,
    orderDispatchHistory,
    deletedDeliveryIds,
    exportBills
  });
  delBreakdown.entries.forEach(entry => {
    const sign = entry.entryType === 'return_inward' ? -1 : 1;
    const sz = entry.hasExplicitSize ? entry.size : '-';
    const row = ensureRow(entry.article, sz);
    row.delivered += sign * entry.qty;
  });

  // 4. Bills linked strictly to this Order
  const matchingBills = (exportBills || []).filter(b => {
    if (b.isCancelled) return false;
    return doesBillBelongToOrder(b, order);
  });
  const billCompleted = matchingBills.reduce((s, b) => s + (Number(b.totalPairs) || 0), 0);

  // Extra sales per row
  (extraCuttingSales || []).forEach(sale => {
    if (sale.sourceOrderId !== order.id) return;
    const qty = Math.abs(Number(sale.qty) || 0);
    if (qty <= 0) return;
    ensureRow(sale.article, sale.size || '-').soldOut += qty;
  });

  const allRawRows = [...sizeMap.values()];
  const filteredSizeRows = allRawRows.filter(row => {
    const cleanSz = row.size.trim().toLowerCase();
    const isPhantom = cleanSz === '-' || cleanSz === 'matrix' || cleanSz === 'unspecified';
    if (!isPhantom) return true;
    const hasRealSibling = allRawRows.some(
      r =>
        normalizeTextKey(r.article) === normalizeTextKey(row.article) &&
        r.size.trim().toLowerCase() !== '-' &&
        r.size.trim().toLowerCase() !== 'matrix' &&
        r.size.trim().toLowerCase() !== 'unspecified'
    );
    if (hasRealSibling && row.ordered === 0 && row.normalCutting === 0 && row.transferredIn === 0 && row.transferredOut === 0 && row.delivered === 0) {
      return false;
    }
    return true;
  });

  const billSummary = computeOrderBillSummary({
    orderExportBills: matchingBills,
    sizeCatalog: filteredSizeRows.map(r => ({
      article: r.article,
      size: r.size,
      ordered: r.ordered,
      delivered: r.delivered
    })),
    validOrderItems: validItems,
    totalOriginalPairs: filteredSizeRows.reduce((s, r) => s + r.ordered, 0),
    totalDeliveredPairs: delBreakdown.netDeliveredPairs
  });

  const finalSizeRows: OrderDerivedSizeRow[] = filteredSizeRows
    .map(r => {
      const billMatch = billSummary.sizeRows.find(b => b.key === r.key);
      const billed = billMatch?.billedQty || 0;
      const rawCutting = Math.max(0, r.normalCutting + r.transferredIn);
      const cuttingReceived = Math.max(0, r.normalCutting + r.transferredIn - r.transferredOut);
      const cuttingStock = cuttingReceived - r.delivered;
      const cuttingBalance = Math.max(0, r.ordered - cuttingReceived);
      const remainingToDeliver = r.ordered - r.delivered;
      const extraDeliveredRow = Math.max(0, r.delivered - r.ordered);
      const rawExtra = Math.max(0, rawCutting - r.ordered);
      const extraCutting = Math.max(0, cuttingReceived - r.ordered);
      const transferableExtra = Math.max(0, rawExtra - extraDeliveredRow - r.transferredOut - r.soldOut);
      const totalSizeQty = r.ordered + r.normalCutting + r.transferredIn - r.transferredOut - r.delivered;

      return {
        ...r,
        rawCutting,
        cuttingReceived,
        billed,
        cuttingStock,
        cuttingBalance,
        remainingToDeliver,
        totalSizeQty,
        extraCutting,
        transferableExtra
      };
    })
    .sort((a, b) => {
      const artCmp = a.article.localeCompare(b.article);
      if (artCmp !== 0) return artCmp;
      const numA = parseFloat(a.size);
      const numB = parseFloat(b.size);
      if (!isNaN(numA) && !isNaN(numB)) return numA - numB;
      return a.size.localeCompare(b.size, undefined, { numeric: true });
    });

  const finalSizeMap = new Map<string, OrderDerivedSizeRow>();
  finalSizeRows.forEach(r => finalSizeMap.set(r.key, r));

  const orderedFromItems = finalSizeRows.reduce((s, r) => s + r.ordered, 0);
  const orderedQty =
    orderedFromItems > 0
      ? orderedFromItems
      : Number(order.originalTotalPairs) || Number(order.totalPairs) || Number(order.totalQty) || 0;

  const normalCutting = finalSizeRows.reduce((s, r) => s + r.normalCutting, 0);
  const transferredIn = finalSizeRows.reduce((s, r) => s + r.transferredIn, 0);
  const transferredOut = finalSizeRows.reduce((s, r) => s + r.transferredOut, 0);
  const cuttingReceived = finalSizeRows.reduce((s, r) => s + r.cuttingReceived, 0);

  const delivered = delBreakdown.netDeliveredPairs;
  const billRemaining = Math.max(0, delivered - billCompleted);
  const remainingToDeliver = orderedQty - delivered;
  const fulfilledPct =
    orderedQty > 0 ? Math.max(0, Math.min(100, Math.round((delivered / orderedQty) * 100))) : 0;
  const extraDelivered = Math.max(0, delivered - orderedQty);

  return {
    orderId: order.id,
    orderNo: order.orderNo,
    orderedQty,
    normalCutting,
    transferredIn,
    transferredOut,
    cuttingReceived,
    grossDelivered: delBreakdown.grossDeliveredPairs,
    returnInward: delBreakdown.returnInwardPairs,
    delivered,
    billCompleted,
    billRemaining,
    remainingToDeliver,
    fulfilledPct,
    extraDelivered,
    sizeRows: finalSizeRows,
    sizeRowMap: finalSizeMap,
    getSizeMetrics: (article: string, size: string) =>
      finalSizeMap.get(`${normalizeTextKey(article)}___${canonicalSizeKey(size)}`)
  };
}

export function verifyOrderSyncConsistency(
  metrics: OrderDerivedMetrics,
  views: {
    topDelivered: number;
    historyDelivered: number;
    sectionADelivered: number;
    articleWiseCutting?: number;
    cuttingHistoryCutting?: number;
    summaryCutting?: number;
  }
): { isSynced: boolean; message: string } {
  const {
    topDelivered,
    historyDelivered,
    sectionADelivered,
    articleWiseCutting,
    cuttingHistoryCutting,
    summaryCutting
  } = views;
  const deliverySynced = topDelivered === historyDelivered && historyDelivered === sectionADelivered;
  const cuttingVals = [articleWiseCutting, cuttingHistoryCutting, summaryCutting].filter(
    (v): v is number => typeof v === 'number'
  );
  const cuttingSynced =
    cuttingVals.length === 0 || cuttingVals.every(v => v === cuttingVals[0] && v === metrics.cuttingReceived);

  const isSynced = deliverySynced && cuttingSynced;
  if (isSynced) {
    return {
      isSynced: true,
      message: `${metrics.orderNo} - Ordered ${metrics.orderedQty} - Cutting ${metrics.cuttingReceived} - Delivered ${metrics.delivered} - Remaining ${Math.max(0, metrics.remainingToDeliver)} - Check PASSED`
    };
  }
  if (!cuttingSynced) {
    return {
      isSynced: false,
      message: `SYNC MISMATCH - Please refresh (Article Wise ${articleWiseCutting ?? '-'} != Cutting History ${cuttingHistoryCutting ?? '-'} != Summary ${summaryCutting ?? metrics.cuttingReceived})`
    };
  }
  return {
    isSynced: false,
    message: `SYNC MISMATCH - Please refresh (Top ${topDelivered} != History ${historyDelivered} != Section A ${sectionADelivered})`
  };
}

