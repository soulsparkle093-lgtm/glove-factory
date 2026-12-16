import { ExportBill, ExportBillAdjustment, ExportBillAdjustmentCategory, ExportBillItem } from '../types/factory';
import { isNonStockLedgerEntryName } from './stockFilters';

export const BILL_ADJUSTMENT_CATEGORIES: ExportBillAdjustmentCategory[] = [
  'Expense',
  'Freight',
  'Tax',
  'Discount',
  'Depreciation',
  'Other',
];

export const inferAdjustmentCategoryFromName = (name?: string | null): ExportBillAdjustmentCategory => {
  const s = (name || '').trim();
  if (/freight|bilty|shipping|transport|courier|kiraya|bhara|loading|unloading/i.test(s)) return 'Freight';
  if (/discount|\bdisc\b/i.test(s)) return 'Discount';
  if (/\btax\b|\bgst\b|\bvat\b/i.test(s)) return 'Tax';
  if (/depreciat/i.test(s)) return 'Depreciation';
  return 'Expense';
};

export interface SplitBillBreakdown {
  glovesItems: ExportBillItem[];
  adjustments: ExportBillAdjustment[];
  glovesTotalPairs: number;
  glovesAmount: number;
  totalExpensePlus: number;
  totalFreightPlus: number;
  totalOtherPlus: number;
  totalAdjustmentsPlus: number;
  totalAdjustmentsMinus: number;
  hasAnyAdjustments: boolean;
}

export const splitBillItemsAndAdjustments = (
  bill: Pick<
    ExportBill,
    | 'items'
    | 'adjustments'
    | 'billAmount'
    | 'totalPairs'
    | 'glovesAmount'
    | 'totalExpensePlus'
    | 'totalFreightPlus'
    | 'totalOtherPlus'
    | 'totalAdjustmentsMinus'
  >
): SplitBillBreakdown => {
  const rawItems = Array.isArray(bill.items) ? bill.items : [];
  const explicitAdjustments = Array.isArray(bill.adjustments)
    ? bill.adjustments.filter(a => a && (Boolean((a.description || '').trim()) || (Number(a.amount) || 0) > 0))
    : [];

  const glovesItems: ExportBillItem[] = [];
  const legacyNonStockAdjustments: ExportBillAdjustment[] = [];

  for (const it of rawItems) {
    if (!it) continue;
    if (isNonStockLedgerEntryName(it.article)) {
      if (explicitAdjustments.length === 0) {
        legacyNonStockAdjustments.push({
          id: it.id || `legacy-adj-${legacyNonStockAdjustments.length}`,
          category: inferAdjustmentCategoryFromName(it.article),
          description: it.article.trim(),
          ...(Number(it.qty) > 0 ? { qty: Number(it.qty) } : {}),
          ...(it.size && it.size.toLowerCase() !== 'standard' ? { size: it.size } : {}),
          amount: Math.abs(Number(it.amount) || Number(it.qty || 0) * Number(it.rate || 0) || 0),
          sign: it.rowType === 'minus' ? 'minus' : 'plus',
        });
      }
    } else {
      glovesItems.push(it);
    }
  }

  const adjustments = explicitAdjustments.length > 0 ? explicitAdjustments : legacyNonStockAdjustments;

  const plusGlovePairs = glovesItems
    .filter(it => it.rowType !== 'minus')
    .reduce((s, it) => s + (Number(it.qty) || 0), 0);
  const minusGlovePairs = glovesItems
    .filter(it => it.rowType === 'minus')
    .reduce((s, it) => s + (Number(it.qty) || 0), 0);
  const hasMinusGloves = glovesItems.some(it => it.rowType === 'minus');

  const glovesTotalPairs =
    glovesItems.length > 0
      ? hasMinusGloves
        ? Math.max(0, plusGlovePairs - minusGlovePairs)
        : plusGlovePairs
      : adjustments.length > 0
        ? 0
        : Number(bill.totalPairs) || 0;

  let totalExpensePlus = 0;
  let totalFreightPlus = 0;
  let totalOtherPlus = 0;
  let totalAdjustmentsMinus = 0;

  for (const adj of adjustments) {
    const amt = Math.max(0, Number(adj.amount) || 0);
    if (adj.sign === 'minus') {
      totalAdjustmentsMinus += amt;
    } else if (adj.category === 'Freight') {
      totalFreightPlus += amt;
    } else if (adj.category === 'Expense') {
      totalExpensePlus += amt;
    } else {
      totalOtherPlus += amt;
    }
  }

  totalExpensePlus = Number(totalExpensePlus.toFixed(2));
  totalFreightPlus = Number(totalFreightPlus.toFixed(2));
  totalOtherPlus = Number(totalOtherPlus.toFixed(2));
  const totalAdjustmentsPlus = Number((totalExpensePlus + totalFreightPlus + totalOtherPlus).toFixed(2));
  totalAdjustmentsMinus = Number(totalAdjustmentsMinus.toFixed(2));

  const glovesAmount =
    glovesItems.length > 0
      ? Number(
          glovesItems
            .reduce(
              (s, it) => s + (it.rowType === 'minus' ? -(Number(it.amount) || 0) : Number(it.amount) || 0),
              0
            )
            .toFixed(2)
        )
      : bill.glovesAmount !== undefined
        ? Number(bill.glovesAmount) || 0
        : adjustments.length > 0
          ? Number(((Number(bill.billAmount) || 0) - totalAdjustmentsPlus + totalAdjustmentsMinus).toFixed(2))
          : Number(bill.billAmount) || 0;

  return {
    glovesItems,
    adjustments,
    glovesTotalPairs,
    glovesAmount,
    totalExpensePlus,
    totalFreightPlus,
    totalOtherPlus,
    totalAdjustmentsPlus,
    totalAdjustmentsMinus,
    hasAnyAdjustments: adjustments.length > 0,
  };
};
