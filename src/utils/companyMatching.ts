import { CustomSizeQty, CustomerOrder, ExportBill, OrderItem, Party } from '../types/factory';
import { normalizePartyName, partySimilarityScore } from './partySimilarity';
import { isNonStockLedgerEntryName } from './stockFilters';

function singularizeTokens(normalized: string): string {
  return normalized
    .split(' ')
    .filter(Boolean)
    .map(tok => (tok.length > 3 && tok.endsWith('s') && !tok.endsWith('ss') ? tok.slice(0, -1) : tok))
    .join(' ');
}

export function areCompanyNamesEquivalent(a?: string | null, b?: string | null): boolean {
  const normA = normalizePartyName(a || '');
  const normB = normalizePartyName(b || '');
  if (!normA || !normB) return false;
  if (normA === normB) return true;

  const singA = singularizeTokens(normA);
  const singB = singularizeTokens(normB);
  if (singA && singA === singB && Math.min(singA.length, singB.length) >= 4) {
    return true;
  }

  if (Math.min(normA.length, normB.length) >= 6) {
    return partySimilarityScore(normA, normB) >= 0.9;
  }
  return false;
}

export function resolveCanonicalCompanyName(
  rawName?: string | null,
  candidates: Iterable<string> = []
): string | null {
  const trimmed = (rawName || '').trim();
  if (!trimmed) return null;
  const candidateList = Array.from(candidates).map(c => (c || '').trim()).filter(Boolean);
  if (candidateList.length === 0) return null;

  const exactLower = trimmed.toLowerCase();
  const exactMatch = candidateList.find(c => c.toLowerCase() === exactLower);
  if (exactMatch) return exactMatch;

  const normRaw = normalizePartyName(trimmed);
  const normMatch = candidateList.find(c => normalizePartyName(c) === normRaw);
  if (normMatch) return normMatch;

  let bestName: string | null = null;
  let bestScore = 0;
  for (const cand of candidateList) {
    if (!areCompanyNamesEquivalent(trimmed, cand)) continue;
    const score = partySimilarityScore(trimmed, cand);
    if (score > bestScore) {
      bestScore = score;
      bestName = cand;
    }
  }
  return bestName;
}

export interface CompanyVariantStats {
  name: string;
  manualOrderCount: number;
  orderCount: number;
  totalPairs: number;
  hasCompanyDoc: boolean;
}

export function selectCanonicalCompanyName(entries: CompanyVariantStats[]): string {
  if (!entries.length) return '';
  const sorted = [...entries].sort((a, b) => {
    if (b.manualOrderCount !== a.manualOrderCount) return b.manualOrderCount - a.manualOrderCount;
    if (b.orderCount !== a.orderCount) return b.orderCount - a.orderCount;
    if (b.totalPairs !== a.totalPairs) return b.totalPairs - a.totalPairs;
    if (Number(b.hasCompanyDoc) !== Number(a.hasCompanyDoc)) {
      return Number(b.hasCompanyDoc) - Number(a.hasCompanyDoc);
    }
    if (b.name.length !== a.name.length) return b.name.length - a.name.length;
    return a.name.localeCompare(b.name);
  });
  return sorted[0].name;
}

export function isQualifyingExportAutoOrderBill(
  bill: ExportBill,
  partyById: Map<string, Party>,
  exportPartyByNorm: Map<string, Party>
): boolean {
  if (!bill || bill.isCancelled) return false;
  if (bill.ledgerScope === 'local') return false;
  if (bill.billCategory === 'material_receipt') return false;
  if (bill.entryKind === 'random_entry') return false;

  const cleanName = (bill.companyName || '').trim();
  if (!cleanName || cleanName.toLowerCase() === 'unassigned') return false;

  const norm = normalizePartyName(cleanName);
  const linkedParty =
    (bill.partyId ? partyById.get(bill.partyId) : undefined) ||
    (norm ? exportPartyByNorm.get(norm) : undefined);

  if (linkedParty) {
    if (linkedParty.ledgerScope === 'local') return false;
    if (
      linkedParty.exportCategory === 'supplier' ||
      linkedParty.exportCategory === 'bank' ||
      linkedParty.type === 'supplier'
    ) {
      return false;
    }
  } else if (bill.entryType === 'give') {
    return false;
  }

  const hasValidGloveItems = Array.isArray(bill.items) && bill.items.some(item => {
    if (!item || item.rowType === 'minus') return false;
    const qty = Number(item.qty) || 0;
    if (qty <= 0) return false;
    return !isNonStockLedgerEntryName(item.article || '');
  });

  if (hasValidGloveItems) return true;
  return (Number(bill.totalPairs) || 0) > 0;
}

export function buildAutoOrderFromExportBill(params: {
  bill: ExportBill;
  canonicalCompanyName: string;
}): CustomerOrder {
  const { bill, canonicalCompanyName } = params;
  const now = new Date().toISOString();
  const billDate = bill.date || now.split('T')[0];

  const validItems = (bill.items || []).filter(item => {
    if (!item || item.rowType === 'minus') return false;
    const qty = Number(item.qty) || 0;
    if (qty <= 0) return false;
    return !isNonStockLedgerEntryName(item.article || '');
  });

  const groupedByArticle = new Map<string, Map<string, number>>();
  validItems.forEach(item => {
    const articleName = (item.article || '').trim() || 'Gloves';
    const sizeName = (item.size || '').trim() || 'Standard';
    const qty = Number(item.qty) || 0;
    if (qty <= 0) return;
    if (!groupedByArticle.has(articleName)) {
      groupedByArticle.set(articleName, new Map<string, number>());
    }
    const sizeMap = groupedByArticle.get(articleName)!;
    sizeMap.set(sizeName, (sizeMap.get(sizeName) || 0) + qty);
  });

  const orderItems: OrderItem[] = [];
  if (groupedByArticle.size > 0) {
    let idx = 0;
    groupedByArticle.forEach((sizeMap, articleName) => {
      const customSizes: CustomSizeQty[] = [];
      let itemTotal = 0;
      const sizeLabels: string[] = [];
      let sIdx = 0;
      sizeMap.forEach((qty, sizeName) => {
        itemTotal += qty;
        sizeLabels.push(`${sizeName}: ${qty}`);
        customSizes.push({
          id: `auto-sz-${bill.id}-${idx}-${sIdx}`,
          size: sizeName,
          quantity: qty
        });
        sIdx += 1;
      });
      orderItems.push({
        id: `auto-item-${bill.id}-${idx}`,
        article: articleName,
        articleName,
        title: articleName,
        gloveType: articleName,
        size: sizeLabels.join(', '),
        sizes: { small: 0, medium: 0, large: 0, xl: 0, xxl: 0 },
        customSizes,
        totalPairs: itemTotal,
        originalQty: itemTotal,
        qty: itemTotal,
        rate: 0,
        manualUnitRate: null,
        amount: 0,
        cuttingGivenQty: itemTotal,
        stockReceivedQty: itemTotal,
        billedQty: itemTotal,
        pendingQty: 0
      });
      idx += 1;
    });
  } else {
    const fallbackPairs = Math.max(0, Number(bill.totalPairs) || 0);
    const articleName = 'Gloves';
    orderItems.push({
      id: `auto-item-${bill.id}-0`,
      article: articleName,
      articleName,
      title: articleName,
      gloveType: articleName,
      size: `Standard: ${fallbackPairs}`,
      sizes: { small: 0, medium: 0, large: 0, xl: 0, xxl: 0 },
      customSizes: [{ id: `auto-sz-${bill.id}-0-0`, size: 'Standard', quantity: fallbackPairs }],
      totalPairs: fallbackPairs,
      originalQty: fallbackPairs,
      qty: fallbackPairs,
      rate: 0,
      manualUnitRate: null,
      amount: 0,
      cuttingGivenQty: fallbackPairs,
      stockReceivedQty: fallbackPairs,
      billedQty: fallbackPairs,
      pendingQty: 0
    });
  }

  const totalPairs = orderItems.reduce((sum, item) => sum + (Number(item.totalPairs) || 0), 0);
  const existingBillOrderNo = (bill.orderNo || '').trim();
  const autoOrderNo =
    existingBillOrderNo && !/^unassigned$/i.test(existingBillOrderNo)
      ? existingBillOrderNo
      : `Auto - ${(bill.billNo || bill.id).trim()}`;

  return {
    id: `autoord-${bill.id}`,
    orderNo: autoOrderNo,
    article: orderItems[0]?.title || 'Gloves',
    articleName: orderItems[0]?.title || 'Gloves',
    customerId: bill.partyId || undefined,
    customerName: canonicalCompanyName,
    ledgerScope: 'export',
    orderDate: billDate,
    deliveryDate: billDate,
    totalPairs,
    originalTotalPairs: totalPairs,
    totalQty: totalPairs,
    totalOrder: totalPairs,
    totalCuttingReceived: totalPairs,
    totalDelivered: totalPairs,
    dispatchedPairs: totalPairs,
    stockBalance: 0,
    remaining: 0,
    totalAmount: 0,
    status: 'Completed',
    isAutoOrder: true,
    sourceBillId: bill.id,
    items: orderItems,
    notes: `Auto Order from Bill #${bill.billNo || bill.id}`,
    createdAt: bill.createdAt || now,
    updatedAt: now
  };
}
