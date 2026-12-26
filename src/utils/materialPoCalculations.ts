import {
  MaterialPOCategory,
  MaterialPOItem,
  MaterialPOReceipt,
  MaterialPOStatus,
  MaterialPOUnit,
  MaterialPurchaseOrder
} from '../types/factory';
import { addDaysToYMD, toPlainDateYMD } from './factoryFormatters';

export const MATERIAL_PO_CATEGORIES: MaterialPOCategory[] = [
  'Leather',
  'Thread',
  'Needle',
  'Lining',
  'Foam',
  'Elastic',
  'Velcro',
  'Packing',
  'Label / Tag',
  'Machine Part',
  'Other'
];

export const MATERIAL_PO_UNITS: MaterialPOUnit[] = [
  'Feet',
  'Kg',
  'Piece',
  'Dozen',
  'Cone / Gatti',
  'Roll',
  'Meter',
  'Pair',
  'Carton',
  'Liter'
];

export const roundMoney = (value: number): number => {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Number(n.toFixed(2));
};

export const getNextMaterialPONumber = (existingPOs: MaterialPurchaseOrder[]): string => {
  let maxNum = 0;
  existingPOs.forEach(po => {
    const match = String(po.poNo || '').match(/po[-\s]*(\d+)/i) || String(po.poNo || '').match(/(\d+)$/);
    if (match) {
      const parsed = parseInt(match[1], 10);
      if (Number.isFinite(parsed) && parsed > maxNum) {
        maxNum = parsed;
      }
    }
  });
  const nextNum = Math.max(existingPOs.length, maxNum) + 1;
  return `PO-${String(nextNum).padStart(3, '0')}`;
};

export const createEmptyMaterialPOItem = (): MaterialPOItem => ({
  id: `mpoi-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
  category: 'Thread',
  name: '',
  unit: 'Cone / Gatti',
  qtyOrdered: 0,
  qtyReceived: 0,
  qtyRejected: 0,
  qtyCancelledShort: 0,
  rate: 0,
  amount: 0
});

export const computeItemPendingQty = (item: Pick<MaterialPOItem, 'qtyOrdered' | 'qtyReceived' | 'qtyCancelledShort'>): number => {
  const ordered = Math.max(0, Number(item.qtyOrdered) || 0);
  const received = Math.max(0, Number(item.qtyReceived) || 0);
  const cancelledShort = Math.max(0, Number(item.qtyCancelledShort) || 0);
  return Math.max(0, roundMoney(ordered - received - cancelledShort));
};

export const computePOFormTotals = (
  items: MaterialPOItem[],
  discount: number,
  deliveryCharges: number,
  advancePaid: number
) => {
  const subtotal = roundMoney(
    items.reduce((sum, it) => sum + Math.max(0, Number(it.qtyOrdered) || 0) * Math.max(0, Number(it.rate) || 0), 0)
  );
  const cleanDiscount = Math.max(0, roundMoney(discount));
  const cleanDelivery = Math.max(0, roundMoney(deliveryCharges));
  const cleanAdvance = Math.max(0, roundMoney(advancePaid));
  const grandTotal = Math.max(0, roundMoney(subtotal - cleanDiscount + cleanDelivery));
  const balance = roundMoney(grandTotal - cleanAdvance);
  return {
    subtotal,
    discount: cleanDiscount,
    deliveryCharges: cleanDelivery,
    grandTotal,
    advancePaid: cleanAdvance,
    balance
  };
};

export interface RecalculatedMaterialPOSnapshot {
  items: MaterialPOItem[];
  subtotal: number;
  grandTotal: number;
  receivedValue: number;
  pendingValue: number;
  payableForPO: number;
  totalOrderedQty: number;
  totalReceivedQty: number;
  totalRejectedQty: number;
  totalPendingQty: number;
  status: MaterialPOStatus;
}

export const recalculateMaterialPO = (
  po: MaterialPurchaseOrder,
  receipts: MaterialPOReceipt[]
): RecalculatedMaterialPOSnapshot => {
  const receivedByItem = new Map<string, number>();
  const rejectedByItem = new Map<string, number>();

  for (const receipt of receipts) {
    if (receipt.poId !== po.id) continue;
    for (const rItem of receipt.items || []) {
      receivedByItem.set(
        rItem.itemId,
        roundMoney((receivedByItem.get(rItem.itemId) || 0) + Math.max(0, Number(rItem.receivedQty) || 0))
      );
      rejectedByItem.set(
        rItem.itemId,
        roundMoney((rejectedByItem.get(rItem.itemId) || 0) + Math.max(0, Number(rItem.rejectedQty) || 0))
      );
    }
  }

  const nextItems: MaterialPOItem[] = (po.items || []).map(it => {
    const qtyOrdered = Math.max(0, Number(it.qtyOrdered) || 0);
    const rate = Math.max(0, Number(it.rate) || 0);
    const qtyReceived = receivedByItem.has(it.id) ? receivedByItem.get(it.id)! : 0;
    const qtyRejected = rejectedByItem.has(it.id) ? rejectedByItem.get(it.id)! : 0;
    const qtyCancelledShort = Math.max(0, Number(it.qtyCancelledShort) || 0);
    return {
      ...it,
      qtyOrdered,
      rate,
      amount: roundMoney(qtyOrdered * rate),
      qtyReceived,
      qtyRejected,
      qtyCancelledShort
    };
  });

  const subtotal = roundMoney(nextItems.reduce((sum, it) => sum + it.amount, 0));
  const discount = Math.max(0, Number(po.discount) || 0);
  const deliveryCharges = Math.max(0, Number(po.deliveryCharges) || 0);
  const grandTotal = Math.max(0, roundMoney(subtotal - discount + deliveryCharges));
  const advancePaid = Math.max(0, Number(po.advancePaid) || 0);

  const receivedValue = roundMoney(nextItems.reduce((sum, it) => sum + it.qtyReceived * it.rate, 0));
  const pendingValue = roundMoney(
    nextItems.reduce((sum, it) => sum + computeItemPendingQty(it) * it.rate, 0)
  );
  const payableForPO = roundMoney(receivedValue - advancePaid);

  const totalOrderedQty = roundMoney(nextItems.reduce((sum, it) => sum + it.qtyOrdered, 0));
  const totalReceivedQty = roundMoney(nextItems.reduce((sum, it) => sum + it.qtyReceived, 0));
  const totalRejectedQty = roundMoney(nextItems.reduce((sum, it) => sum + it.qtyRejected, 0));
  const totalPendingQty = roundMoney(nextItems.reduce((sum, it) => sum + computeItemPendingQty(it), 0));

  let status: MaterialPOStatus = po.status;
  if (po.status === 'Cancelled') {
    status = 'Cancelled';
  } else if (totalReceivedQty > 0) {
    status = totalPendingQty <= 0.0001 ? 'Completed' : 'Partially Received';
  } else if (po.isClosedShort && totalPendingQty <= 0.0001) {
    status = 'Cancelled';
  } else if (po.status === 'Draft') {
    status = 'Draft';
  } else {
    status = 'Pending';
  }

  return {
    items: nextItems,
    subtotal,
    grandTotal,
    receivedValue,
    pendingValue,
    payableForPO,
    totalOrderedQty,
    totalReceivedQty,
    totalRejectedQty,
    totalPendingQty,
    status
  };
};

export const isPODueThisWeek = (expectedDeliveryDate: string, todayYmd: string): boolean => {
  const cleanDue = toPlainDateYMD(expectedDeliveryDate);
  if (!cleanDue) return false;
  const weekEnd = addDaysToYMD(todayYmd, 7);
  return cleanDue >= todayYmd && cleanDue <= weekEnd;
};

export const isPOOverdue = (expectedDeliveryDate: string, todayYmd: string): boolean => {
  const cleanDue = toPlainDateYMD(expectedDeliveryDate);
  if (!cleanDue) return false;
  return cleanDue < todayYmd;
};

export const getMaterialPOStatusBadgeClass = (status: MaterialPOStatus): string => {
  switch (status) {
    case 'Draft':
      return 'bg-slate-100 text-slate-700 border-slate-300';
    case 'Pending':
      return 'bg-orange-100 text-orange-800 border-orange-300';
    case 'Partially Received':
      return 'bg-blue-100 text-blue-800 border-blue-300';
    case 'Completed':
      return 'bg-emerald-100 text-emerald-800 border-emerald-300';
    case 'Cancelled':
      return 'bg-rose-100 text-rose-800 border-rose-300';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-300';
  }
};

export const getMaterialPOStatusLabel = (status: MaterialPOStatus): string => {
  if (status === 'Pending') return 'Sent / Pending';
  return status;
};

export interface PendingMaterialGroupRow {
  poId: string;
  poNo: string;
  poDate: string;
  expectedDeliveryDate: string;
  category: MaterialPOCategory;
  itemName: string;
  unit: MaterialPOUnit;
  qtyOrdered: number;
  qtyReceived: number;
  qtyPending: number;
  rate: number;
  pendingValue: number;
}

export interface PendingMaterialSupplierGroup {
  supplierId: string;
  supplierName: string;
  items: PendingMaterialGroupRow[];
  totalPendingValue: number;
}

export const buildPendingMaterialGroups = (
  pos: MaterialPurchaseOrder[],
  receipts: MaterialPOReceipt[]
): PendingMaterialSupplierGroup[] => {
  const groupMap = new Map<string, PendingMaterialSupplierGroup>();

  for (const po of pos) {
    const snap = recalculateMaterialPO(po, receipts);
    if (snap.status !== 'Pending' && snap.status !== 'Partially Received') continue;

    for (const item of snap.items) {
      const pendingQty = computeItemPendingQty(item);
      if (pendingQty <= 0.0001) continue;

      const key = `${po.supplierId || ''}::${(po.supplierName || '').trim().toLowerCase()}`;
      if (!groupMap.has(key)) {
        groupMap.set(key, {
          supplierId: po.supplierId,
          supplierName: po.supplierName || 'Unknown Supplier',
          items: [],
          totalPendingValue: 0
        });
      }
      const group = groupMap.get(key)!;
      const pendingValue = roundMoney(pendingQty * item.rate);
      group.items.push({
        poId: po.id,
        poNo: po.poNo,
        poDate: po.poDate,
        expectedDeliveryDate: po.expectedDeliveryDate,
        category: item.category,
        itemName: item.name,
        unit: item.unit,
        qtyOrdered: item.qtyOrdered,
        qtyReceived: item.qtyReceived,
        qtyPending: pendingQty,
        rate: item.rate,
        pendingValue
      });
      group.totalPendingValue = roundMoney(group.totalPendingValue + pendingValue);
    }
  }

  return Array.from(groupMap.values())
    .map(g => ({
      ...g,
      items: g.items.sort((a, b) => (a.expectedDeliveryDate || '9999').localeCompare(b.expectedDeliveryDate || '9999'))
    }))
    .sort((a, b) => a.supplierName.localeCompare(b.supplierName));
};
