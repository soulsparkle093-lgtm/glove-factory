import {
  CustomerOrder,
  Cutting,
  CuttingEntry,
  CuttingStockTransfer,
  CuttingTransaction,
  DeliveryHistoryEntry,
  ExportBill,
  ExtraCuttingTransfer,
  OrderDispatchHistory
} from '../types/factory';
import {
  getOrderDeliveryBreakdown,
  isStrictSizeMatch,
  normalizeSizeKey,
  normalizeStrictSize,
  normalizeTextKey,
  OrderDerivedMetrics
} from './deliveryCalculations';
import {
  ArticlePdfContractRow,
  ArticlePdfCuttingRow,
  ArticlePdfDeliveryRow,
  ArticlePdfTransferRow,
  generateArticleCuttingPdfDocument
} from './orderPdfExport';
import { openPdfInViewer } from './pdfViewerBus';
import { getTodayKarachiDate, safeStringCompare, toPlainDateYMD } from './factoryFormatters';

export interface OpenArticlePdfParams {
  articleName: string;
  size?: string;
  order?: CustomerOrder | null;
  derivedMetrics?: OrderDerivedMetrics | null;
  cuttingEntries: CuttingEntry[];
  cuttingTransactions?: CuttingTransaction[];
  cuttings?: Cutting[];
  extraCuttingTransfers?: ExtraCuttingTransfer[];
  cuttingStockTransfers?: CuttingStockTransfer[];
  deletedCuttingIds?: Set<string> | string[];
  deliveryHistory?: DeliveryHistoryEntry[];
  orderDispatchHistory?: OrderDispatchHistory[];
  deletedDeliveryIds?: Set<string> | string[];
  exportBills?: ExportBill[];
  factoryName?: string;
  fallbackCustomerName?: string;
  fallbackOrderNo?: string;
  fallbackDate?: string;
  fallbackCutterId?: string;
}

export function openArticleCuttingPdfPreview(params: OpenArticlePdfParams) {
  const {
    articleName,
    size: requestedSize,
    order,
    derivedMetrics,
    cuttingEntries = [],
    cuttingTransactions = [],
    cuttings = [],
    extraCuttingTransfers = [],
    cuttingStockTransfers = [],
    deletedCuttingIds,
    deliveryHistory = [],
    orderDispatchHistory = [],
    deletedDeliveryIds,
    exportBills = [],
    factoryName,
    fallbackCustomerName,
    fallbackOrderNo,
    fallbackDate,
    fallbackCutterId
  } = params;

  const cleanArticle = (articleName || 'Article').trim();
  const normArt = normalizeTextKey(cleanArticle);
  const cleanRequestedSize = (requestedSize || '').trim();
  const strictTargetSize = normalizeStrictSize(cleanRequestedSize);
  const hasTargetSize = Boolean(strictTargetSize);
  const matchesTargetSize = (candidateSize?: string | null) =>
    !hasTargetSize || isStrictSizeMatch(candidateSize, cleanRequestedSize);
  const deletedCutSet =
    deletedCuttingIds instanceof Set ? deletedCuttingIds : new Set(deletedCuttingIds || []);
  const deletedDelSet =
    deletedDeliveryIds instanceof Set ? deletedDeliveryIds : new Set(deletedDeliveryIds || []);

  // 1. Size-wise Original Contract (for THIS article only)
  const contractMap = new Map<string, ArticlePdfContractRow>();
  if (order) {
    const matchingItems = (order.items || []).filter(item => {
      const art = (item.title || item.gloveType || item.article || '').trim();
      return normalizeTextKey(art) === normArt;
    });

    matchingItems.forEach(item => {
      const itemRate =
        typeof item.manualUnitRate === 'number' && Number.isFinite(item.manualUnitRate)
          ? item.manualUnitRate
          : Number(item.rate) > 0
            ? Number(item.rate)
            : null;

      if (item.customSizes && item.customSizes.length > 0) {
        item.customSizes
          .filter(cs => Number(cs.quantity) > 0 || (cs.size && cs.size.trim().length > 0))
          .forEach(cs => {
            const sz = (cs.size || 'Standard').trim();
            if (!matchesTargetSize(sz)) return;
            const szK = normalizeSizeKey(sz);
            const existing = contractMap.get(szK);
            if (existing) {
              existing.originalPairs += Number(cs.quantity) || 0;
            } else {
              contractMap.set(szK, {
                size: sz,
                originalPairs: Number(cs.quantity) || 0,
                rate: itemRate
              });
            }
          });
      } else {
        const sizeEntries = Object.entries(item.sizes || {}).filter(([, q]) => Number(q) > 0);
        if (sizeEntries.length > 0) {
          sizeEntries.forEach(([sz, q]) => {
            const szLabel = sz.toUpperCase();
            if (!matchesTargetSize(szLabel)) return;
            const szK = normalizeSizeKey(szLabel);
            const existing = contractMap.get(szK);
            if (existing) {
              existing.originalPairs += Number(q) || 0;
            } else {
              contractMap.set(szK, {
                size: szLabel,
                originalPairs: Number(q) || 0,
                rate: itemRate
              });
            }
          });
        } else {
          const origQty = Number(item.originalQty) || Number(item.totalPairs) || Number(item.qty) || 0;
          const rawSz = (item.size || '').trim();
          const sz =
            rawSz === '10000' || rawSz === '10,000' || rawSz === String(origQty)
              ? 'Standard'
              : rawSz || 'Standard';
          if (matchesTargetSize(sz)) {
            const szK = normalizeSizeKey(sz);
            const existing = contractMap.get(szK);
            if (existing) {
              existing.originalPairs += origQty;
            } else {
              contractMap.set(szK, { size: sz, originalPairs: origQty, rate: itemRate });
            }
          }
        }
      }
    });
  }

  const contractRows = Array.from(contractMap.values()).sort((a, b) => {
    const nA = parseFloat(a.size);
    const nB = parseFloat(b.size);
    if (!isNaN(nA) && !isNaN(nB)) return nA - nB;
    return a.size.localeCompare(b.size, undefined, { numeric: true });
  });

  // 2. Cutting History for THIS Article only (exact screen columns, oldest to newest)
  const rawCuttingItems: Array<{
    id: string;
    date: string;
    billNo: string;
    cutterType: string;
    article: string;
    size: string;
    pairs: number;
    rateTag: string;
    status: string;
    notes?: string;
    isExtraTransferCredit?: boolean;
    extraTransferId?: string;
    transferredFromOrderNo?: string;
  }> = [];

  const seenCutIds = new Set<string>();
  const ordCustNorm = normalizeTextKey(order?.customerName);

  const matchesCuttingEntry = (c: {
    orderId?: string;
    customerOrder?: string;
    orderNo?: string;
    customerName?: string;
    articleTitle?: string;
    article?: string;
    sizeName?: string;
    size?: string;
    cutterId?: string;
    isDirectStock?: boolean;
    hideInOrder?: boolean;
    isDeleted?: boolean;
  }) => {
    const art = (c.articleTitle || c.article || '').trim();
    if (normalizeTextKey(art) !== normArt) return false;
    const rowSize = (c.sizeName || c.size || '').trim();
    if (!matchesTargetSize(rowSize)) return false;
    if (order) {
      if (c.isDirectStock || c.hideInOrder) return false;
      const cCustNorm = normalizeTextKey(c.customerName);
      if (c.orderId || c.customerOrder) {
        return String(c.orderId || c.customerOrder).trim() === String(order.id).trim();
      }
      return (
        Boolean(order.orderNo && c.orderNo === order.orderNo) &&
        (!cCustNorm || !ordCustNorm || cCustNorm === ordCustNorm)
      );
    }
    if (fallbackOrderNo && fallbackOrderNo !== 'DirectStock') {
      if ((c.orderNo || '').trim().toLowerCase() !== fallbackOrderNo.trim().toLowerCase()) {
        return false;
      }
    }
    if (fallbackCutterId && c.cutterId && c.cutterId !== fallbackCutterId) {
      return false;
    }
    return true;
  };

  const formatRateTag = (paramsTag: {
    rate: number;
    isExtra?: boolean;
    isMismatch?: boolean;
    remarks?: string;
    type?: string;
  }): string => {
    const parts: string[] = [];
    if (paramsTag.rate > 0) parts.push(`Rs. ${paramsTag.rate.toLocaleString()}`);
    if (paramsTag.isMismatch) {
      parts.push('MISMATCH');
    } else if (paramsTag.isExtra && paramsTag.type === 'RECEIVE') {
      parts.push('Normal Extra');
    } else if (paramsTag.remarks && paramsTag.remarks.trim()) {
      parts.push(paramsTag.remarks.trim());
    }
    return parts.join(' • ') || '-';
  };

  cuttingEntries.forEach(e => {
    if (!e || e.isDeleted || deletedCutSet.has(e.id) || seenCutIds.has(e.id)) return;
    if (e.type !== 'RECEIVE' && e.type !== 'RETURN') return;
    if (!matchesCuttingEntry(e)) return;
    const qty = Math.abs(Number(e.pairs ?? e.totalQty ?? e.quantity ?? 0));
    if (qty <= 0) return;
    seenCutIds.add(e.id);

    const rateVal = Number(e.rate) || Number((e as any).boxRate) || 0;
    const cutterLabel = e.deletedCutterDisplay || e.cutterName || 'Unknown Cutter';
    const artLabel = (e.articleTitle || e.article || cleanArticle).trim();

    rawCuttingItems.push({
      id: e.id,
      date: e.date,
      billNo: e.billNo && e.billNo.trim() ? `Bill: ${e.billNo.trim()}` : '-',
      cutterType: cutterLabel,
      article: artLabel,
      size: (e.sizeName || e.size || '-').trim() || '-',
      pairs: e.type === 'RETURN' ? -qty : qty,
      rateTag: formatRateTag({
        rate: rateVal,
        isExtra: Boolean(e.isExtraCutting),
        isMismatch: Boolean(e.isMismatch),
        remarks: e.remarks,
        type: e.type
      }),
      status: e.isExtraTransferCredit
        ? `Transfer In (${e.transferredFromOrderNo || 'Other Order'})`
        : e.type === 'RETURN'
          ? 'Cutting Returned'
          : e.isExtraCutting
            ? 'Extra Cutting'
            : 'Cutting Received',
      notes: (e.remarks || (e as any).notes || '').trim(),
      isExtraTransferCredit: Boolean(e.isExtraTransferCredit),
      extraTransferId: e.extraTransferId,
      transferredFromOrderNo: e.transferredFromOrderNo
    });
  });

  if (rawCuttingItems.length === 0) {
    cuttingTransactions.forEach(tx => {
      if (!tx || tx.isDeleted || deletedCutSet.has(tx.id) || seenCutIds.has(tx.id)) return;
      if (tx.type !== 'RECEIVE' && tx.type !== 'RETURN') return;
      if (!matchesCuttingEntry(tx)) return;
      const qty = Math.abs(Number(tx.totalQty ?? tx.qty ?? 0));
      if (qty <= 0) return;
      seenCutIds.add(tx.id);
      const rateVal = Number(tx.rate) || 0;
      rawCuttingItems.push({
        id: tx.id,
        date: tx.date,
        billNo: tx.billNo && tx.billNo.trim() ? `Bill: ${tx.billNo.trim()}` : '-',
        cutterType: tx.deletedCutterDisplay || tx.cutterName || 'Unknown Cutter',
        article: (tx.articleTitle || tx.article || cleanArticle).trim(),
        size: (tx.sizeName || tx.size || '-').trim() || '-',
        pairs: tx.type === 'RETURN' ? -qty : qty,
        rateTag: formatRateTag({
          rate: rateVal,
          isExtra: Boolean(tx.isExtraCutting),
          isMismatch: Boolean(tx.isMismatch),
          remarks: tx.remarks || tx.notes,
          type: tx.type
        }),
        status: tx.type === 'RETURN'
          ? 'Cutting Returned'
          : tx.isExtraCutting
            ? 'Extra Cutting'
            : 'Cutting Received',
        notes: (tx.remarks || tx.notes || '').trim(),
        isExtraTransferCredit: Boolean(tx.isExtraTransferCredit),
        extraTransferId: tx.extraTransferId,
        transferredFromOrderNo: tx.transferredFromOrderNo
      });
    });

    if (rawCuttingItems.length === 0 && order) {
      cuttings.forEach(c => {
        if (!c || (c as any).isDeleted || deletedCutSet.has(c.id) || seenCutIds.has(c.id)) return;
        if (c.status !== 'Received') return;
        const art = (c.gloveType || (c as any).article || '').trim();
        if (normalizeTextKey(art) !== normArt) return;
        if (!matchesTargetSize(c.size)) return;
        const match = c.orderId ? String(c.orderId).trim() === String(order.id).trim() : Boolean(order.orderNo && c.orderNo === order.orderNo);
        if (!match) return;
        const qty = Math.abs(Number(c.qty) || 0);
        if (qty <= 0) return;
        seenCutIds.add(c.id);
        rawCuttingItems.push({
          id: c.id,
          date: c.date,
          billNo: '-',
          cutterType: c.personName || 'Unknown Cutter',
          article: art || cleanArticle,
          size: (c.size || '-').trim() || '-',
          pairs: qty,
          rateTag: formatRateTag({
            rate: Number(c.rate) || 0,
            isExtra: Boolean(c.isExtraCutting),
            isMismatch: Boolean(c.isMismatch),
            remarks: c.notes,
            type: 'RECEIVE'
          }),
          status: c.isExtraCutting ? 'Extra Cutting' : 'Cutting Received',
          notes: (c.notes || '').trim()
        });
      });
    }
  }

  // Sort oldest to newest (exact same order as screen)
  rawCuttingItems.sort((a, b) => safeStringCompare(a.date, b.date) || safeStringCompare(a.id, b.id));

  // Separate Transfer credits from Original Cutting rows when order exists (same as screen)
  const originalCuttingItems = order
    ? rawCuttingItems.filter(r => !r.isExtraTransferCredit)
    : rawCuttingItems;

  const cuttingRows: ArticlePdfCuttingRow[] = originalCuttingItems.map((r, idx) => ({
    srNo: idx + 1,
    date: r.date,
    billNo: r.billNo,
    cutterType: r.cutterType,
    article: r.article,
    size: r.size,
    pairs: r.pairs,
    rateTag: r.rateTag,
    status: r.status,
    notes: r.notes
  }));

  // 2b. Transfer History for THIS Article only (Out & In, deduplicated)
  const transferRows: ArticlePdfTransferRow[] = [];
  if (order) {
    const seenOutIds = new Set<string>();
    const seenInIds = new Set<string>();

    (cuttingStockTransfers || []).forEach(tr => {
      const qty = Math.abs(Number(tr.qty) || 0);
      if (qty <= 0) return;
      const dStr = tr.date || tr.createdAt?.slice(0, 10) || '';
      const fromLabel = tr.sourceOrderNo
        ? `#${tr.sourceOrderNo}${tr.sourceCustomerName ? ` (${tr.sourceCustomerName})` : ''}`
        : tr.sourceCustomerName || '-';
      const toLabel = tr.targetOrderNo
        ? `#${tr.targetOrderNo}${tr.targetCustomerName ? ` (${tr.targetCustomerName})` : ''}`
        : tr.targetCustomerName || '-';

      if (
        String(tr.sourceOrderId).trim() === String(order.id).trim() &&
        normalizeTextKey(tr.sourceArticle) === normArt &&
        matchesTargetSize(tr.sourceSize)
      ) {
        seenOutIds.add(tr.id);
        transferRows.push({
          date: dStr,
          fromOrderLabel: fromLabel,
          toOrderLabel: toLabel,
          size: tr.sourceSize || '-',
          pairs: qty,
          note: tr.notes || tr.logMessage || '',
          direction: 'out'
        });
      }
      if (
        String(tr.targetOrderId).trim() === String(order.id).trim() &&
        normalizeTextKey(tr.targetArticle || tr.sourceArticle) === normArt &&
        matchesTargetSize(tr.targetSize || tr.sourceSize)
      ) {
        seenInIds.add(tr.id);
        transferRows.push({
          date: dStr,
          fromOrderLabel: fromLabel,
          toOrderLabel: toLabel,
          size: tr.targetSize || tr.sourceSize || '-',
          pairs: qty,
          note: tr.notes || tr.logMessage || '',
          direction: 'in'
        });
      }
    });

    (extraCuttingTransfers || []).forEach(tr => {
      const qty = Math.abs(Number((tr as any).qty ?? (tr as any).transferQty ?? 0));
      if (qty <= 0) return;
      if (normalizeTextKey(tr.article) !== normArt) return;
      if (!matchesTargetSize(tr.size)) return;
      const dStr = tr.date || tr.createdAt?.slice(0, 10) || '';
      const fromLabel = tr.sourceOrderNo
        ? `#${tr.sourceOrderNo}${tr.sourceCustomerName ? ` (${tr.sourceCustomerName})` : ''}`
        : tr.sourceCustomerName || '-';
      const toLabel = tr.targetOrderNo
        ? `#${tr.targetOrderNo}${tr.targetCustomerName ? ` (${tr.targetCustomerName})` : ''}`
        : tr.targetCustomerName || '-';

      if (String(tr.sourceOrderId).trim() === String(order.id).trim() && !seenOutIds.has(tr.id)) {
        seenOutIds.add(tr.id);
        transferRows.push({
          date: dStr,
          fromOrderLabel: fromLabel,
          toOrderLabel: toLabel,
          size: tr.size || '-',
          pairs: qty,
          note: tr.logMessage || 'Extra Cutting Transfer',
          direction: 'out'
        });
      }
      if (String(tr.targetOrderId).trim() === String(order.id).trim() && !seenInIds.has(tr.id)) {
        seenInIds.add(tr.id);
        transferRows.push({
          date: dStr,
          fromOrderLabel: fromLabel,
          toOrderLabel: toLabel,
          size: tr.size || '-',
          pairs: qty,
          note: tr.logMessage || 'Extra Cutting Transfer',
          direction: 'in'
        });
      }
    });

    // Fallback for legacy credited entries without a matching transfer doc
    rawCuttingItems.forEach(r => {
      if (!r.isExtraTransferCredit) return;
      if (r.extraTransferId && seenInIds.has(r.extraTransferId)) return;
      if (!matchesTargetSize(r.size)) return;
      transferRows.push({
        date: r.date,
        fromOrderLabel: r.transferredFromOrderNo ? `#${r.transferredFromOrderNo}` : 'Other Order',
        toOrderLabel: order.orderNo ? `#${order.orderNo}` : '-',
        size: r.size || '-',
        pairs: Math.abs(r.pairs),
        note: 'Transferred from previous order',
        direction: 'in'
      });
    });

    transferRows.sort((a, b) => safeStringCompare(a.date, b.date));
  }

  // 3. Delivery / Cut to Pack for THIS Article (and Size if specified) only
  let deliveryRows: ArticlePdfDeliveryRow[] = [];
  if (order) {
    const breakdown = getOrderDeliveryBreakdown({
      order,
      deliveryHistory,
      orderDispatchHistory,
      deletedDeliveryIds: deletedDelSet,
      exportBills
    });
    deliveryRows = breakdown.entries
      .filter(
        e =>
          normalizeTextKey(e.article) === normArt &&
          (!hasTargetSize || (e.hasExplicitSize && isStrictSizeMatch(e.size, cleanRequestedSize)))
      )
      .map(e => ({
        date: e.date,
        size: e.hasExplicitSize ? e.size : '-',
        pairs: e.entryType === 'return_inward' ? -e.qty : e.qty
      }))
      .sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  } else {
    deliveryRows = (deliveryHistory || [])
      .filter(
        d =>
          !deletedDelSet.has(d.id) &&
          normalizeTextKey(d.article) === normArt &&
          matchesTargetSize(d.size) &&
          (!fallbackOrderNo || d.orderNo === fallbackOrderNo)
      )
      .map(d => ({
        date: toPlainDateYMD(d.date || d.deliveryDate || d.createdAt) || getTodayKarachiDate(),
        size: (d.size || '-').trim() || '-',
        pairs: d.entryType === 'return_inward' ? -Math.abs(Number(d.quantity) || 0) : Math.abs(Number(d.quantity) || 0)
      }))
      .filter(d => d.pairs !== 0)
      .sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  }

  // 4. Bottom Summary using Single Source of Truth getOrderDerivedMetrics() when order exists
  let totalOriginal = 0;
  let totalCuttingReceived = 0;
  let totalDelivered = 0;
  if (derivedMetrics) {
    const artRows = derivedMetrics.sizeRows.filter(
      r => normalizeTextKey(r.article) === normArt && matchesTargetSize(r.size)
    );
    totalOriginal = artRows.reduce((s, r) => s + r.ordered, 0);
    totalCuttingReceived = artRows.reduce((s, r) => s + r.cuttingReceived, 0);
    totalDelivered = artRows.reduce((s, r) => s + r.delivered, 0);
  } else {
    totalOriginal = contractRows.reduce((s, r) => s + r.originalPairs, 0);
    const baseCut = cuttingRows.reduce((s, r) => s + r.pairs, 0);
    const trIn = transferRows.filter(t => t.direction === 'in').reduce((s, t) => s + t.pairs, 0);
    const trOut = transferRows.filter(t => t.direction === 'out').reduce((s, t) => s + t.pairs, 0);
    totalCuttingReceived = Math.max(0, baseCut + trIn - trOut);
    totalDelivered = Math.max(0, deliveryRows.reduce((s, r) => s + r.pairs, 0));
  }
  const remainingBalance =
    totalOriginal > 0
      ? totalOriginal - totalDelivered
      : totalCuttingReceived - totalDelivered;

  const customerName = order?.customerName || fallbackCustomerName || 'Stock';
  const orderNo = order?.orderNo || fallbackOrderNo || 'DirectStock';
  const orderDate = order?.orderDate || fallbackDate || getTodayKarachiDate();

  const pdfResult = generateArticleCuttingPdfDocument({
    factoryName: factoryName || 'Glove Factory ERP',
    customerName,
    orderNo,
    orderDate,
    articleName: cleanArticle,
    sizeName: hasTargetSize ? strictTargetSize : undefined,
    contractRows,
    cuttingRows,
    transferRows,
    deliveryRows,
    summary: {
      totalOriginal,
      totalCuttingReceived,
      totalDelivered,
      remainingBalance
    }
  });

  try {
    URL.revokeObjectURL(pdfResult.blobUrl);
  } catch {
    // ignore cleanup error
  }

  openPdfInViewer(pdfResult.doc, pdfResult.fileName, {
    title: hasTargetSize
      ? `${customerName} • ${orderNo} • ${cleanArticle} • Size ${strictTargetSize}`
      : `${customerName} • ${orderNo} • ${cleanArticle}`
  });
}
