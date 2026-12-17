import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Calendar,
  ChevronRight,
  Download,
  FileText,
  Filter,
  Layers,
  PackageCheck,
  Plus,
  Scissors,
  Search,
  Send,
  Trash2,
  TrendingUp,
  X
} from 'lucide-react';
import { useFactory } from '../context/FactoryContext';
import { addDaysToYMD, formatDate, getTodayKarachiDate, toPlainDateYMD } from '../utils/factoryFormatters';
import { openArticleCuttingPdfPreview } from '../utils/articlePdfHelper';
import { generateDailyActivityClosingPdfDocument } from '../utils/orderPdfExport';
import { openPdfInViewer } from '../utils/pdfViewerBus';
import { CustomerOrder } from '../types/factory';
import { DragScrollDiv } from '../hooks/useDragToScroll';
import { ActionConfirmModal } from '../components/common/ActionConfirmModal';

type ActivityFilterMode = 'all' | 'export' | 'cutting';
type MainTabMode = 'register' | 'closing';
type DiaryDateRangeMode = 'all_time' | 'today' | 'yesterday' | 'custom_date' | 'last_week' | 'last_month';
type BuiltInDiaryModuleKey =
  | 'cutting_in'
  | 'cutting_out'
  | 'stitching_in'
  | 'stitching_out'
  | 'delivery'
  | 'export'
  | 'material_receipt';
type DiaryModuleFilter =
  | 'all'
  | 'cutting_in'
  | 'cutting_out'
  | 'stitching_in'
  | 'stitching_out'
  | 'delivery'
  | 'material_receipt'
  | `custom:${string}`;

interface CustomDiaryModule {
  id: string;
  name: string;
  createdAt: string;
}

interface CustomDiaryEntry {
  id: string;
  moduleId: string;
  moduleName: string;
  date: string;
  actorName: string;
  article: string;
  orderId?: string;
  orderNo: string;
  customerName?: string;
  size: string;
  pairs: number;
  note: string;
  createdAt: string;
}

interface AutoDiaryItem {
  id: string;
  date: string;
  module: BuiltInDiaryModuleKey | `custom:${string}`;
  moduleLabel: string;
  badgeClass: string;
  isCustom?: boolean;
  customEntryId?: string;
  actorName: string;
  article: string;
  orderId?: string;
  orderNo: string;
  customerName?: string;
  size: string;
  pairs: number;
  note: string;
}

const CUSTOM_MODULES_STORAGE_KEY = 'glove_factory_custom_diary_modules_v1';
const CUSTOM_ENTRIES_STORAGE_KEY = 'glove_factory_custom_diary_entries_v1';

const loadStoredJson = <T,>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed as T;
  } catch {
    return fallback;
  }
};

const DIARY_MODULE_META: Record<
  BuiltInDiaryModuleKey,
  { label: string; badgeClass: string; order: number }
> = {
  cutting_in: {
    label: 'Cutting In',
    badgeClass: 'bg-amber-100 text-amber-900 border-amber-300',
    order: 1
  },
  cutting_out: {
    label: 'Cutting Out',
    badgeClass: 'bg-rose-100 text-rose-900 border-rose-300',
    order: 2
  },
  stitching_in: {
    label: 'Stitching In',
    badgeClass: 'bg-indigo-100 text-indigo-900 border-indigo-300',
    order: 3
  },
  stitching_out: {
    label: 'Stitching Out',
    badgeClass: 'bg-purple-100 text-purple-900 border-purple-300',
    order: 4
  },
  delivery: {
    label: 'Delivery',
    badgeClass: 'bg-emerald-100 text-emerald-900 border-emerald-300',
    order: 5
  },
  export: {
    label: 'Export',
    badgeClass: 'bg-blue-100 text-blue-900 border-blue-300',
    order: 6
  },
  material_receipt: {
    label: 'Material Receipt',
    badgeClass: 'bg-violet-100 text-violet-900 border-violet-300',
    order: 7
  }
};

const CUSTOM_MODULE_BADGE_CLASS = 'bg-teal-100 text-teal-900 border-teal-300';

interface CuttingDetailRow {
  key: string;
  date: string;
  orderId?: string;
  orderNo: string;
  customer: string;
  article: string;
  billNo: string;
  sizeCounts: Map<string, number>;
  sizeBreakdown: string;
  totalPairs: number;
}

interface ExportOutDetailRow {
  key: string;
  date: string;
  customerName: string;
  orderId?: string;
  orderNo: string;
  article: string;
  billNos: string[];
  sizeCounts: Map<string, number>;
  sizeBreakdown: string;
  totalPairsOut: number;
}

interface DeliveredDetailRow {
  id: string;
  date: string;
  gatePassNo: string;
  customerName: string;
  orderId?: string;
  orderNo: string;
  article: string;
  size: string;
  pairs: number;
}

interface MaterialReceiptClosingRow {
  key: string;
  date: string;
  billNo: string;
  partyName: string;
  article: string;
  unit: string;
  qty: number;
  amount: number;
}

const formatSizeMap = (map: Map<string, number>): string => {
  const entries = Array.from(map.entries()).filter(([, qty]) => qty !== 0);
  if (entries.length === 0) return '-';
  entries.sort(([a], [b]) => {
    const nA = parseFloat(a);
    const nB = parseFloat(b);
    if (!isNaN(nA) && !isNaN(nB)) return nA - nB;
    return a.localeCompare(b, undefined, { numeric: true });
  });
  return entries.map(([sz, qty]) => `${sz}: ${qty.toLocaleString()}`).join(', ');
};

export const DailyActivityReportPage: React.FC = () => {
  const {
    orders = [],
    cuttingEntries = [],
    cuttingTransactions = [],
    cuttings = [],
    deletedCuttingIdsList = [],
    deliveryHistory = [],
    orderDispatchHistory = [],
    deletedDeliveryIdsList = [],
    extraCuttingTransfers = [],
    cuttingStockTransfers = [],
    exportBills = [],
    invoices = [],
    extraCuttingSales = [],
    stitchingHistory = [],
    receiveBills = [],
    stockLedger = [],
    dailyPages = [],
    getOrderDerivedMetrics,
    settings,
    setSelectedOrderId,
    setSelectedCompanyName,
    setActiveModule
  } = useFactory();

  const todayStr = getTodayKarachiDate();
  const yesterdayStr = addDaysToYMD(todayStr, -1);

  // Main View Toggle (Register Diary default, Closing Summary optional)
  const [mainTab, setMainTab] = useState<MainTabMode>('register');

  // Auto Daily Register Filters (Default: All Time so oldest to newest history always shows)
  const [diaryDateMode, setDiaryDateMode] = useState<DiaryDateRangeMode>('all_time');
  const [diaryCustomDate, setDiaryCustomDate] = useState<string>('');
  const [diaryModuleFilter, setDiaryModuleFilter] = useState<DiaryModuleFilter>('all');
  const [searchText, setSearchText] = useState<string>('');
  const [selectedDiaryDate, setSelectedDiaryDate] = useState<string | null>(null);

  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent('factory:auto-shrink-sidebar', {
        detail: { collapsed: Boolean(mainTab === 'register' && selectedDiaryDate) }
      })
    );
    return () => {
      window.dispatchEvent(
        new CustomEvent('factory:auto-shrink-sidebar', {
          detail: { collapsed: false }
        })
      );
    };
  }, [mainTab, selectedDiaryDate]);
  const [openInlineBoxes, setOpenInlineBoxes] = useState<Record<string, string[]>>({});
  const [customEntryToDelete, setCustomEntryToDelete] = useState<{ id: string; label: string } | null>(null);

  // Custom Modules & Custom Entries (persisted in localStorage — zero Firestore changes)
  const [customModules, setCustomModules] = useState<CustomDiaryModule[]>(() =>
    loadStoredJson<CustomDiaryModule[]>(CUSTOM_MODULES_STORAGE_KEY, [])
  );
  const [customEntries, setCustomEntries] = useState<CustomDiaryEntry[]>(() =>
    loadStoredJson<CustomDiaryEntry[]>(CUSTOM_ENTRIES_STORAGE_KEY, [])
  );

  useEffect(() => {
    try {
      localStorage.setItem(CUSTOM_MODULES_STORAGE_KEY, JSON.stringify(customModules));
    } catch {
      // ignore storage errors
    }
  }, [customModules]);

  useEffect(() => {
    try {
      localStorage.setItem(CUSTOM_ENTRIES_STORAGE_KEY, JSON.stringify(customEntries));
    } catch {
      // ignore storage errors
    }
  }, [customEntries]);

  // Add Custom Module modal
  const [isAddModuleModalOpen, setIsAddModuleModalOpen] = useState(false);
  const [newModuleName, setNewModuleName] = useState('');
  const [moduleFormError, setModuleFormError] = useState('');
  const [moduleToDelete, setModuleToDelete] = useState<CustomDiaryModule | null>(null);

  // Add Custom Module Entry modal
  const [isAddEntryModalOpen, setIsAddEntryModalOpen] = useState(false);
  const [entryForm, setEntryForm] = useState({
    moduleId: '',
    date: todayStr,
    actorName: '',
    article: '',
    orderId: '',
    size: '10',
    pairs: '',
    note: ''
  });
  const [entryFormError, setEntryFormError] = useState('');

  // Closing Summary States
  const [selectedDate, setSelectedDate] = useState<string>(todayStr);
  const [filterMode, setFilterMode] = useState<ActivityFilterMode>('all');

  const deletedCuttingSet = useMemo(() => new Set(deletedCuttingIdsList), [deletedCuttingIdsList]);
  const deletedDeliverySet = useMemo(() => new Set(deletedDeliveryIdsList), [deletedDeliveryIdsList]);

  const findLinkedOrder = (orderId?: string, orderNo?: string, customerName?: string): CustomerOrder | undefined => {
    if (orderId) {
      const byId = orders.find(o => o.id === orderId);
      if (byId) return byId;
    }
    if (orderNo && orderNo !== '-' && orderNo !== 'DirectStock') {
      const custNorm = (customerName || '').trim().toLowerCase();
      return (
        orders.find(
          o =>
            o.orderNo.trim().toLowerCase() === orderNo.trim().toLowerCase() &&
            (!custNorm || o.customerName.trim().toLowerCase() === custNorm)
        ) || orders.find(o => o.orderNo.trim().toLowerCase() === orderNo.trim().toLowerCase())
      );
    }
    return undefined;
  };

  // =========================================================================
  // AUTOMATIC DAILY DIARY AGGREGATION (CUTTING, STITCHING, TRANSFER, DELIVERY, EXPORT)
  // =========================================================================
  const autoDiaryItems = useMemo<AutoDiaryItem[]>(() => {
    const items: AutoDiaryItem[] = [];
    const seenCuttingIds = new Set<string>();

    // 1. Cutting In / Out from cuttingEntries -> cuttingTransactions -> cuttings
    (cuttingEntries || []).forEach(entry => {
      if (!entry || entry.isDeleted || deletedCuttingSet.has(entry.id) || seenCuttingIds.has(entry.id)) return;
      seenCuttingIds.add(entry.id);
      if (entry.isExtraTransferCredit) return; // transfers listed below to avoid double count
      const dStr = toPlainDateYMD(entry.date || entry.createdAt);
      if (!dStr) return;
      const art = (entry.articleTitle || entry.article || '').trim() || '-';
      const qty = Math.abs(Number(entry.pairs ?? entry.totalQty ?? entry.quantity ?? 0));
      if (qty <= 0) return;
      const linkedOrd = findLinkedOrder(entry.orderId || entry.customerOrder, entry.orderNo, entry.customerName);
      const isIn = entry.type === 'RECEIVE';
      const noteParts = [
        entry.type === 'RETURN' ? `Return${entry.returnReason ? ` (${entry.returnReason})` : ''}` : '',
        entry.billNo ? `Bill #${entry.billNo}` : '',
        entry.remarks || (entry as any).notes || ''
      ].filter(Boolean);
      items.push({
        id: `cut-${entry.id}`,
        date: dStr,
        module: isIn ? 'cutting_in' : 'cutting_out',
        moduleLabel: DIARY_MODULE_META[isIn ? 'cutting_in' : 'cutting_out'].label,
        badgeClass: DIARY_MODULE_META[isIn ? 'cutting_in' : 'cutting_out'].badgeClass,
        actorName: (entry.cutterName || 'Cutting Master').trim(),
        article: art,
        orderId: linkedOrd?.id || entry.orderId || undefined,
        orderNo: linkedOrd?.orderNo || entry.orderNo || 'Stock - No Order',
        customerName: linkedOrd?.customerName || entry.customerName || '',
        size: (entry.sizeName || entry.size || 'Standard').trim() || 'Standard',
        pairs: qty,
        note: noteParts.join(' · ') || (isIn ? 'Cutting Received' : 'Cutting Issued')
      });
    });

    (cuttingTransactions || []).forEach(tx => {
      if (!tx || tx.isDeleted || deletedCuttingSet.has(tx.id) || seenCuttingIds.has(tx.id)) return;
      seenCuttingIds.add(tx.id);
      if (tx.isExtraTransferCredit) return;
      const dStr = toPlainDateYMD(tx.date || tx.createdAt);
      if (!dStr) return;
      const art = (tx.articleTitle || tx.article || '').trim() || '-';
      const qty = Math.abs(Number(tx.totalQty ?? tx.qty ?? 0));
      if (qty <= 0) return;
      const linkedOrd = findLinkedOrder(tx.orderId || tx.customerOrder, tx.orderNo, tx.customerName);
      const isIn = tx.type === 'RECEIVE';
      const noteParts = [
        tx.type === 'RETURN' ? 'Return' : '',
        tx.billNo ? `Bill #${tx.billNo}` : '',
        tx.remarks || tx.notes || ''
      ].filter(Boolean);
      items.push({
        id: `ctx-${tx.id}`,
        date: dStr,
        module: isIn ? 'cutting_in' : 'cutting_out',
        moduleLabel: DIARY_MODULE_META[isIn ? 'cutting_in' : 'cutting_out'].label,
        badgeClass: DIARY_MODULE_META[isIn ? 'cutting_in' : 'cutting_out'].badgeClass,
        actorName: (tx.cutterName || 'Cutting Master').trim(),
        article: art,
        orderId: linkedOrd?.id || tx.orderId || undefined,
        orderNo: linkedOrd?.orderNo || tx.orderNo || 'Stock - No Order',
        customerName: linkedOrd?.customerName || tx.customerName || '',
        size: (tx.sizeName || tx.size || 'Standard').trim() || 'Standard',
        pairs: qty,
        note: noteParts.join(' · ') || (isIn ? 'Cutting Received' : 'Cutting Issued')
      });
    });

    (cuttings || []).forEach(c => {
      if (!c || (c as any).isDeleted || deletedCuttingSet.has(c.id) || seenCuttingIds.has(c.id)) return;
      seenCuttingIds.add(c.id);
      const isIn = c.status === 'Received';
      const dStr = toPlainDateYMD(isIn ? (c.receivedDate || c.date || c.createdAt) : (c.date || c.createdAt));
      if (!dStr) return;
      const art = (c.gloveType || (c as any).article || '').trim() || '-';
      const qty = Math.abs(Number(c.qty) || 0);
      if (qty <= 0) return;
      const linkedOrd = findLinkedOrder(c.orderId, c.orderNo);
      items.push({
        id: `legcut-${c.id}`,
        date: dStr,
        module: isIn ? 'cutting_in' : 'cutting_out',
        moduleLabel: DIARY_MODULE_META[isIn ? 'cutting_in' : 'cutting_out'].label,
        badgeClass: DIARY_MODULE_META[isIn ? 'cutting_in' : 'cutting_out'].badgeClass,
        actorName: (c.personName || 'Cutting Master').trim(),
        article: art,
        orderId: linkedOrd?.id || c.orderId || undefined,
        orderNo: linkedOrd?.orderNo || c.orderNo || 'Stock - No Order',
        customerName: linkedOrd?.customerName || '',
        size: (c.size || 'Standard').trim() || 'Standard',
        pairs: qty,
        note: c.notes || (isIn ? 'Cutting Received' : 'Cutting Given')
      });
    });

    // 2. Cutting / Stock Transfers -> Cutting Out
    (cuttingStockTransfers || []).forEach(tr => {
      const dStr = toPlainDateYMD(tr.date || tr.createdAt);
      const qty = Math.abs(Number(tr.qty) || 0);
      if (!dStr || qty <= 0) return;
      items.push({
        id: `cst-${tr.id}`,
        date: dStr,
        module: 'cutting_out',
        moduleLabel: DIARY_MODULE_META.cutting_out.label,
        badgeClass: DIARY_MODULE_META.cutting_out.badgeClass,
        actorName: tr.createdBy || 'Transfer',
        article: (tr.targetArticle || tr.sourceArticle || '-').trim(),
        orderId: tr.targetOrderId || tr.sourceOrderId,
        orderNo: `${tr.sourceOrderNo || '-'} -> ${tr.targetOrderNo || '-'}`,
        customerName: tr.targetCustomerName || tr.sourceCustomerName || '',
        size: (tr.targetSize || tr.sourceSize || 'Standard').trim() || 'Standard',
        pairs: qty,
        note: tr.notes || tr.logMessage || 'Cutting Stock Transfer'
      });
    });

    (extraCuttingTransfers || []).forEach(tr => {
      const dStr = toPlainDateYMD(tr.date || tr.createdAt);
      const qty = Math.abs(Number(tr.qty) || 0);
      if (!dStr || qty <= 0) return;
      items.push({
        id: `ect-${tr.id}`,
        date: dStr,
        module: 'cutting_out',
        moduleLabel: DIARY_MODULE_META.cutting_out.label,
        badgeClass: DIARY_MODULE_META.cutting_out.badgeClass,
        actorName: 'Transfer',
        article: (tr.article || '-').trim(),
        orderId: tr.targetOrderId || tr.sourceOrderId,
        orderNo: `${tr.sourceOrderNo || '-'} -> ${tr.targetOrderNo || '-'}`,
        customerName: tr.targetCustomerName || tr.sourceCustomerName || '',
        size: (tr.size || 'Standard').trim() || 'Standard',
        pairs: qty,
        note: tr.logMessage || 'Extra Cutting Transfer'
      });
    });

    // 3. Stitching In / Out
    (stitchingHistory || []).forEach(sh => {
      if (!sh || (sh as any).isDeleted) return;
      if (sh.type !== 'RECEIVE' && sh.type !== 'ISSUE' && sh.type !== 'RETURN') return;
      const dStr = toPlainDateYMD(sh.date || sh.createdAt);
      const qty = Math.abs(Number(sh.quantity) || 0);
      if (!dStr || qty <= 0) return;
      const linkedOrd = findLinkedOrder(sh.orderId, sh.orderNo, sh.customerName);
      const isIn = sh.type === 'RECEIVE';
      items.push({
        id: `stitch-${sh.id}`,
        date: dStr,
        module: isIn ? 'stitching_in' : 'stitching_out',
        moduleLabel: DIARY_MODULE_META[isIn ? 'stitching_in' : 'stitching_out'].label,
        badgeClass: DIARY_MODULE_META[isIn ? 'stitching_in' : 'stitching_out'].badgeClass,
        actorName: (sh.stitcherName || 'Stitcher').trim(),
        article: (sh.article || '-').trim(),
        orderId: linkedOrd?.id || sh.orderId || undefined,
        orderNo: linkedOrd?.orderNo || sh.orderNo || '-',
        customerName: linkedOrd?.customerName || sh.customerName || '',
        size: (sh.size || 'Standard').trim() || 'Standard',
        pairs: qty,
        note: sh.type === 'RETURN'
          ? `Return${sh.returnReason ? `: ${sh.returnReason}` : ''}`
          : (sh.remarks || (isIn ? 'Stitching Received' : 'Stitching Issued'))
      });
    });

    // 4. Delivery (deliveryHistory -> fallback orderDispatchHistory)
    const seenDeliveryIds = new Set<string>();
    const deliveredOrdersByDate = new Set<string>();
    (deliveryHistory || []).forEach(entry => {
      if (!entry || (entry as any).isDeleted || deletedDeliverySet.has(entry.id) || seenDeliveryIds.has(entry.id)) return;
      const dStr = toPlainDateYMD(entry.date || entry.deliveryDate || entry.createdAt);
      const qty = Math.abs(Number(entry.quantity) || 0);
      if (!dStr || qty <= 0) return;
      seenDeliveryIds.add(entry.id);
      const linkedOrd = findLinkedOrder(entry.orderId, entry.orderNo, entry.customerName);
      const effOrdId = linkedOrd?.id || entry.orderId;
      if (effOrdId) deliveredOrdersByDate.add(`${dStr}___${effOrdId}`);
      const isReturn = entry.entryType === 'return_inward';
      items.push({
        id: `del-${entry.id}`,
        date: dStr,
        module: 'delivery',
        moduleLabel: DIARY_MODULE_META.delivery.label,
        badgeClass: DIARY_MODULE_META.delivery.badgeClass,
        actorName: (linkedOrd?.customerName || entry.customerName || entry.partyName || 'Customer').trim(),
        article: (entry.article || linkedOrd?.items?.[0]?.title || 'Article').trim(),
        orderId: effOrdId,
        orderNo: linkedOrd?.orderNo || entry.orderNo || '-',
        customerName: linkedOrd?.customerName || entry.customerName || '',
        size: (entry.size || 'Standard').trim() || 'Standard',
        pairs: qty,
        note: isReturn
          ? `Return Inward${entry.returnNo ? ` (${entry.returnNo})` : ''}`
          : (entry.gatePassNo ? `GP #${entry.gatePassNo}` : (entry.notes || 'Delivered'))
      });
    });

    (orderDispatchHistory || []).forEach(dh => {
      if (!dh || dh.actionType !== 'dispatched_to_customer' || seenDeliveryIds.has(dh.id)) return;
      const dStr = toPlainDateYMD(dh.date || dh.createdAt);
      const qty = Math.abs(Number(dh.quantity) || 0);
      if (!dStr || qty <= 0) return;
      const linkedOrd = findLinkedOrder(dh.orderId, dh.orderNo, dh.personName);
      const effOrdId = linkedOrd?.id || dh.orderId;
      if (effOrdId && deliveredOrdersByDate.has(`${dStr}___${effOrdId}`)) return;
      seenDeliveryIds.add(dh.id);
      items.push({
        id: `disp-${dh.id}`,
        date: dStr,
        module: 'delivery',
        moduleLabel: DIARY_MODULE_META.delivery.label,
        badgeClass: DIARY_MODULE_META.delivery.badgeClass,
        actorName: (linkedOrd?.customerName || dh.personName || 'Customer').trim(),
        article: (dh.article || linkedOrd?.items?.[0]?.title || 'Article').trim(),
        orderId: effOrdId,
        orderNo: linkedOrd?.orderNo || dh.orderNo || '-',
        customerName: linkedOrd?.customerName || dh.personName || '',
        size: (dh.size || 'Standard').trim() || 'Standard',
        pairs: qty,
        note: dh.notes || 'Dispatched to Customer'
      });
    });

    // 5. Export / Sale Invoices / Extra Cutting Sales & Material Receipts
    (exportBills || []).forEach(bill => {
      if (!bill || bill.isCancelled || (bill as any).isDeleted) return;
      const dStr = toPlainDateYMD(bill.date || bill.createdAt);
      if (!dStr) return;

      if (bill.billCategory === 'material_receipt') {
        const partyName = (bill.companyName || 'Party').trim();
        const billRef = bill.billNo ? `Bill #${bill.billNo}` : '';
        if (bill.items && bill.items.length > 0) {
          bill.items.forEach((itm, idx) => {
            if (itm.rowType === 'minus') return;
            const qty = Math.abs(Number(itm.qty) || 0);
            if (qty <= 0) return;
            const artName = (itm.article || '').trim() || (bill.description || '').trim() || 'Material';
            const unitStr = (itm.unit || itm.size || 'PCS').trim() || 'PCS';
            items.push({
              id: `mat-${bill.id}-${idx}`,
              date: dStr,
              module: 'material_receipt',
              moduleLabel: DIARY_MODULE_META.material_receipt.label,
              badgeClass: DIARY_MODULE_META.material_receipt.badgeClass,
              actorName: partyName,
              article: artName,
              orderNo: billRef || '-',
              customerName: partyName,
              size: unitStr,
              pairs: qty,
              note: `Material Receipt - ${partyName} - ${artName} - Qty ${qty.toLocaleString()}${billRef ? ` (${billRef})` : ''}`
            });
          });
        } else {
          const qty = Math.abs(Number(bill.totalPairs) || 0);
          if (qty > 0) {
            const artName = (bill.description || '').trim() || 'Material';
            items.push({
              id: `mat-${bill.id}`,
              date: dStr,
              module: 'material_receipt',
              moduleLabel: DIARY_MODULE_META.material_receipt.label,
              badgeClass: DIARY_MODULE_META.material_receipt.badgeClass,
              actorName: partyName,
              article: artName,
              orderNo: billRef || '-',
              customerName: partyName,
              size: 'PCS',
              pairs: qty,
              note: `Material Receipt - ${partyName} - ${artName} - Qty ${qty.toLocaleString()}${billRef ? ` (${billRef})` : ''}`
            });
          }
        }
        return;
      }

      if (bill.entryType === 'give') return;
      const linkedOrd = findLinkedOrder(bill.orderId, bill.orderNo, bill.companyName);
      const cust = (bill.companyName || linkedOrd?.customerName || 'Customer').trim();
      const ordNo = bill.orderNo || linkedOrd?.orderNo || '-';
      const billNote = bill.billNo ? `Bill #${bill.billNo}` : (bill.description || bill.advanceNote || 'Export Bill');
      if (bill.items && bill.items.length > 0) {
        bill.items.forEach((itm, idx) => {
          if (itm.rowType === 'minus') return;
          const qty = Math.abs(Number(itm.qty) || 0);
          if (qty <= 0) return;
          items.push({
            id: `exp-${bill.id}-${idx}`,
            date: dStr,
            module: 'export',
            moduleLabel: DIARY_MODULE_META.export.label,
            badgeClass: DIARY_MODULE_META.export.badgeClass,
            actorName: cust,
            article: (itm.article || linkedOrd?.items?.[0]?.title || 'Article').trim(),
            orderId: linkedOrd?.id || bill.orderId,
            orderNo: ordNo,
            customerName: cust,
            size: (itm.size || 'Standard').trim() || 'Standard',
            pairs: qty,
            note: billNote
          });
        });
      } else {
        const qty = Math.abs(Number(bill.totalPairs) || 0);
        if (qty > 0) {
          items.push({
            id: `exp-${bill.id}`,
            date: dStr,
            module: 'export',
            moduleLabel: DIARY_MODULE_META.export.label,
            badgeClass: DIARY_MODULE_META.export.badgeClass,
            actorName: cust,
            article: (linkedOrd?.items?.[0]?.title || 'Assorted').trim(),
            orderId: linkedOrd?.id || bill.orderId,
            orderNo: ordNo,
            customerName: cust,
            size: '-',
            pairs: qty,
            note: billNote
          });
        }
      }
    });

    (invoices || []).forEach(inv => {
      const dStr = toPlainDateYMD(inv.date || inv.createdAt);
      if (!dStr) return;
      const linkedOrd = findLinkedOrder(inv.orderId, inv.orderNo, inv.customerName);
      (inv.items || []).forEach((itm, idx) => {
        const qty = Math.abs(Number(itm.qty) || 0);
        if (qty <= 0) return;
        items.push({
          id: `inv-${inv.id}-${idx}`,
          date: dStr,
          module: 'export',
          moduleLabel: DIARY_MODULE_META.export.label,
          badgeClass: DIARY_MODULE_META.export.badgeClass,
          actorName: (inv.customerName || 'Customer').trim(),
          article: (itm.gloveType || 'Article').trim(),
          orderId: linkedOrd?.id || inv.orderId,
          orderNo: inv.orderNo || linkedOrd?.orderNo || '-',
          customerName: inv.customerName || '',
          size: (itm.size || 'Standard').trim() || 'Standard',
          pairs: qty,
          note: inv.invoiceNo ? `Invoice ${inv.invoiceNo}` : 'Sale Invoice'
        });
      });
    });

    (extraCuttingSales || []).forEach(sale => {
      const dStr = toPlainDateYMD(sale.date || sale.createdAt);
      const qty = Math.abs(Number(sale.qty) || 0);
      if (!dStr || qty <= 0) return;
      const linkedOrd = findLinkedOrder(sale.sourceOrderId, sale.sourceOrderNo, sale.customerName);
      items.push({
        id: `exsale-${sale.id}`,
        date: dStr,
        module: 'export',
        moduleLabel: DIARY_MODULE_META.export.label,
        badgeClass: DIARY_MODULE_META.export.badgeClass,
        actorName: (sale.customerName || 'Extra Cutting Sale').trim(),
        article: (sale.article || 'Article').trim(),
        orderId: linkedOrd?.id || sale.sourceOrderId,
        orderNo: sale.sourceOrderNo || linkedOrd?.orderNo || '-',
        customerName: sale.customerName || '',
        size: (sale.size || 'Standard').trim() || 'Standard',
        pairs: qty,
        note: 'Extra Cutting Sale'
      });
    });

    // 6. Custom Module Entries (Checking, Packing, Press, etc.)
    const modNameMap = new Map<string, string>(customModules.map(m => [m.id, m.name]));
    (customEntries || []).forEach(ce => {
      const dStr = toPlainDateYMD(ce.date || ce.createdAt);
      const qty = Math.abs(Number(ce.pairs) || 0);
      if (!dStr || qty <= 0) return;
      const activeName = modNameMap.get(ce.moduleId);
      if (!activeName) return; // skip orphaned entry if module was deleted
      items.push({
        id: `cust-${ce.id}`,
        date: dStr,
        module: `custom:${ce.moduleId}`,
        moduleLabel: activeName,
        badgeClass: CUSTOM_MODULE_BADGE_CLASS,
        isCustom: true,
        customEntryId: ce.id,
        actorName: (ce.actorName || 'Staff').trim(),
        article: (ce.article || '-').trim(),
        orderId: ce.orderId,
        orderNo: ce.orderNo || '-',
        customerName: ce.customerName || '',
        size: (ce.size || 'Standard').trim() || 'Standard',
        pairs: qty,
        note: ce.note || `${activeName} Entry`
      });
    });

    // 7. Any unlinked legacy dailyPages rows (zero-skip backward compatibility)
    (dailyPages || []).forEach(page => {
      const pDate = toPlainDateYMD(page.date);
      if (!pDate) return;
      (page.rows || []).forEach(row => {
        const qty = Math.abs(Number(row.pairs) || 0);
        if (qty <= 0) return;
        if (page.type === 'cutting') {
          if (row.linkedRecordId && seenCuttingIds.has(row.linkedRecordId)) return;
          const recId = row.linkedRecordId || `dp-cut-${page.id}-${row.id}`;
          if (seenCuttingIds.has(recId)) return;
          seenCuttingIds.add(recId);
          const linkedOrd = findLinkedOrder(row.orderId, row.orderNo, row.customerName);
          items.push({
            id: `dp-c-${recId}`,
            date: pDate,
            module: 'cutting_in',
            moduleLabel: DIARY_MODULE_META.cutting_in.label,
            badgeClass: DIARY_MODULE_META.cutting_in.badgeClass,
            actorName: (row.cutterName || row.partyName || row.customerName || 'Cutting Master').trim(),
            article: (row.article || '-').trim(),
            orderId: linkedOrd?.id || row.orderId,
            orderNo: linkedOrd?.orderNo || row.orderNo || 'Stock - No Order',
            customerName: linkedOrd?.customerName || row.customerName || '',
            size: (row.size || 'Standard').trim() || 'Standard',
            pairs: qty,
            note: [row.billNo ? `Bill #${row.billNo}` : '', row.notes || row.description || ''].filter(Boolean).join(' · ') || 'Cutting Entry'
          });
        } else if (page.type === 'delivered') {
          if (row.linkedRecordId && seenDeliveryIds.has(row.linkedRecordId)) return;
          const recId = row.linkedRecordId || `dp-del-${page.id}-${row.id}`;
          if (seenDeliveryIds.has(recId)) return;
          seenDeliveryIds.add(recId);
          const linkedOrd = findLinkedOrder(row.orderId, row.orderNo, row.customerName);
          items.push({
            id: `dp-d-${recId}`,
            date: pDate,
            module: 'delivery',
            moduleLabel: DIARY_MODULE_META.delivery.label,
            badgeClass: DIARY_MODULE_META.delivery.badgeClass,
            actorName: (linkedOrd?.customerName || row.customerName || row.partyName || 'Customer').trim(),
            article: (row.article || linkedOrd?.items?.[0]?.title || 'Article').trim(),
            orderId: linkedOrd?.id || row.orderId,
            orderNo: linkedOrd?.orderNo || row.orderNo || '-',
            customerName: linkedOrd?.customerName || row.customerName || '',
            size: (row.size || 'Standard').trim() || 'Standard',
            pairs: qty,
            note: row.gatePassNo ? `GP #${row.gatePassNo}` : (row.notes || row.description || 'Delivered')
          });
        }
      });
    });

    return items.sort((a, b) => b.date.localeCompare(a.date));
  }, [
    cuttingEntries,
    cuttingTransactions,
    cuttings,
    cuttingStockTransfers,
    extraCuttingTransfers,
    stitchingHistory,
    deliveryHistory,
    orderDispatchHistory,
    exportBills,
    invoices,
    extraCuttingSales,
    dailyPages,
    customModules,
    customEntries,
    deletedCuttingSet,
    deletedDeliverySet,
    orders
  ]);

  // Top Summary Strip for Today (always reflects live today's figures)
  const todayStripTotals = useMemo(() => {
    let aajCutting = 0;
    let aajDelivery = 0;
    let aajStitching = 0;
    for (const itm of autoDiaryItems) {
      if (itm.date !== todayStr) continue;
      if (itm.module === 'cutting_in') aajCutting += itm.pairs;
      else if (itm.module === 'delivery') aajDelivery += itm.pairs;
      else if (itm.module === 'stitching_in' || itm.module === 'stitching_out') aajStitching += itm.pairs;
    }
    return { aajCutting, aajDelivery, aajStitching };
  }, [autoDiaryItems, todayStr]);

  const filteredDiaryItems = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    const weekStart = addDaysToYMD(todayStr, -6);
    const monthStart = addDaysToYMD(todayStr, -29);

    return autoDiaryItems.filter(itm => {
      if (diaryDateMode === 'today' && itm.date !== todayStr) return false;
      if (diaryDateMode === 'yesterday' && itm.date !== yesterdayStr) return false;
      if (diaryDateMode === 'custom_date' && diaryCustomDate && itm.date !== diaryCustomDate) return false;
      if (diaryDateMode === 'last_week' && (itm.date < weekStart || itm.date > todayStr)) return false;
      if (diaryDateMode === 'last_month' && (itm.date < monthStart || itm.date > todayStr)) return false;

      if (diaryModuleFilter !== 'all' && itm.module !== diaryModuleFilter) return false;

      if (!q) return true;
      return (
        itm.actorName.toLowerCase().includes(q) ||
        itm.article.toLowerCase().includes(q) ||
        itm.orderNo.toLowerCase().includes(q) ||
        itm.size.toLowerCase().includes(q) ||
        itm.note.toLowerCase().includes(q) ||
        itm.moduleLabel.toLowerCase().includes(q) ||
        formatDate(itm.date).toLowerCase().includes(q)
      );
    });
  }, [
    autoDiaryItems,
    diaryDateMode,
    diaryCustomDate,
    diaryModuleFilter,
    searchText,
    todayStr,
    yesterdayStr
  ]);

  // STRICT RULE: ONE ROW PER DATE (Ek date = Ek row)
  const diaryDateRows = useMemo(() => {
    const map = new Map<
      string,
      {
        date: string;
        items: AutoDiaryItem[];
        moduleSummaries: Array<{ module: string; label: string; badgeClass: string; pairs: number }>;
        totalPairs: number;
        totalMaterialQty: number;
      }
    >();

    filteredDiaryItems.forEach(itm => {
      let grp = map.get(itm.date);
      if (!grp) {
        grp = {
          date: itm.date,
          items: [],
          moduleSummaries: [],
          totalPairs: 0,
          totalMaterialQty: 0
        };
        map.set(itm.date, grp);
      }
      grp.items.push(itm);
      if (itm.module === 'material_receipt') {
        grp.totalMaterialQty += itm.pairs;
      } else {
        grp.totalPairs += itm.pairs;
      }
      const existingMod = grp.moduleSummaries.find(m => m.module === itm.module);
      if (existingMod) {
        existingMod.pairs += itm.pairs;
      } else {
        grp.moduleSummaries.push({
          module: itm.module,
          label: itm.moduleLabel,
          badgeClass: itm.badgeClass,
          pairs: itm.pairs
        });
      }
    });

    return Array.from(map.values()).sort((a, b) => b.date.localeCompare(a.date));
  }, [filteredDiaryItems]);

  const activeDiaryDay = useMemo(
    () => (selectedDiaryDate ? diaryDateRows.find(d => d.date === selectedDiaryDate) || null : null),
    [diaryDateRows, selectedDiaryDate]
  );

  const activeCustomModule = useMemo(() => {
    if (!diaryModuleFilter.startsWith('custom:')) return null;
    const id = diaryModuleFilter.slice(7);
    return customModules.find(m => m.id === id) || null;
  }, [diaryModuleFilter, customModules]);

  const activeFilterDisplayLabel = useMemo(() => {
    if (diaryModuleFilter === 'all') return 'All Activity';
    if (diaryModuleFilter.startsWith('custom:')) {
      const m = customModules.find(cm => cm.id === diaryModuleFilter.slice(7));
      return m ? m.name : 'Custom Module';
    }
    return DIARY_MODULE_META[diaryModuleFilter as BuiltInDiaryModuleKey]?.label || 'Activity';
  }, [diaryModuleFilter, customModules]);

  const handleSaveCustomModule = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newModuleName.trim();
    if (!trimmed) {
      setModuleFormError('Enter a module name.');
      return;
    }
    const builtInConflict = Object.values(DIARY_MODULE_META).some(
      m => m.label.toLowerCase() === trimmed.toLowerCase()
    );
    const customConflict = customModules.some(
      m => m.name.toLowerCase() === trimmed.toLowerCase()
    );
    if (builtInConflict || customConflict || trimmed.toLowerCase() === 'all') {
      setModuleFormError('This module name already exists.');
      return;
    }
    const created: CustomDiaryModule = {
      id: `mod_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: trimmed,
      createdAt: new Date().toISOString()
    };
    setCustomModules(prev => [...prev, created]);
    setNewModuleName('');
    setModuleFormError('');
    setIsAddModuleModalOpen(false);
    setDiaryModuleFilter(`custom:${created.id}`);
    setSelectedDiaryDate(null);
  };

  const handleConfirmDeleteCustomModule = () => {
    if (!moduleToDelete) return;
    const targetId = moduleToDelete.id;
    setCustomModules(prev => prev.filter(m => m.id !== targetId));
    setCustomEntries(prev => prev.filter(e => e.moduleId !== targetId));
    if (diaryModuleFilter === `custom:${targetId}`) {
      setDiaryModuleFilter('all');
    }
    setModuleToDelete(null);
  };

  const openAddCustomEntryModal = (preselectedModuleId?: string, preselectedDate?: string) => {
    const modId = preselectedModuleId || activeCustomModule?.id || customModules[0]?.id || '';
    if (!modId) {
      setIsAddModuleModalOpen(true);
      return;
    }
    setEntryForm({
      moduleId: modId,
      date: preselectedDate || (diaryDateMode === 'yesterday' ? yesterdayStr : diaryDateMode === 'custom_date' && diaryCustomDate ? diaryCustomDate : todayStr),
      actorName: '',
      article: '',
      orderId: '',
      size: '10',
      pairs: '',
      note: ''
    });
    setEntryFormError('');
    setIsAddEntryModalOpen(true);
  };

  const handleSaveCustomEntry = (e: React.FormEvent) => {
    e.preventDefault();
    const targetMod = customModules.find(m => m.id === entryForm.moduleId);
    if (!targetMod) {
      setEntryFormError('Select a custom module.');
      return;
    }
    const qty = Math.abs(Number(entryForm.pairs) || 0);
    if (qty <= 0) {
      setEntryFormError('Enter pairs greater than zero.');
      return;
    }
    const linkedOrd = entryForm.orderId ? orders.find(o => o.id === entryForm.orderId) : undefined;
    const newEntry: CustomDiaryEntry = {
      id: `ce_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      moduleId: targetMod.id,
      moduleName: targetMod.name,
      date: entryForm.date || todayStr,
      actorName: entryForm.actorName.trim() || 'Staff',
      article: entryForm.article.trim() || linkedOrd?.items?.[0]?.title || '-',
      orderId: linkedOrd?.id,
      orderNo: linkedOrd?.orderNo || '-',
      customerName: linkedOrd?.customerName || '',
      size: entryForm.size.trim() || 'Standard',
      pairs: qty,
      note: entryForm.note.trim() || `${targetMod.name} Entry`,
      createdAt: new Date().toISOString()
    };
    setCustomEntries(prev => [newEntry, ...prev]);
    setIsAddEntryModalOpen(false);
    setEntryFormError('');
  };

  const toggleInlineBox = (date: string, moduleKey: string) => {
    setOpenInlineBoxes(prev => {
      const current = prev[date] || [];
      const exists = current.includes(moduleKey);
      const nextList = exists ? current.filter(k => k !== moduleKey) : [...current, moduleKey];
      if (nextList.length === 0) {
        const clone = { ...prev };
        delete clone[date];
        return clone;
      }
      return { ...prev, [date]: nextList };
    });
  };

  const handleOpenTodayStripModule = (moduleKeys: string[]) => {
    setMainTab('register');
    setSelectedDiaryDate(null);
    setDiaryDateMode('all_time');
    setDiaryModuleFilter('all');
    const todayModsOnRow = new Set(
      autoDiaryItems.filter(i => i.date === todayStr && moduleKeys.includes(i.module)).map(i => i.module)
    );
    if (todayModsOnRow.size > 0) {
      setOpenInlineBoxes(prev => {
        const current = prev[todayStr] || [];
        const merged = Array.from(new Set([...current, ...Array.from(todayModsOnRow)]));
        return { ...prev, [todayStr]: merged };
      });
    }
    setTimeout(() => {
      const el = document.getElementById(`diary-date-row-${todayStr}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 60);
  };

  const handleConfirmDeleteCustomEntry = () => {
    if (!customEntryToDelete) return;
    setCustomEntries(prev => prev.filter(e => e.id !== customEntryToDelete.id));
    setCustomEntryToDelete(null);
  };

  // =========================================================================
  // CLOSING SUMMARY COMPUTATIONS (PRESERVED EXACTLY AS BEFORE)
  // =========================================================================
  const { cuttingDetailRows, cuttingReceivedToday } = useMemo(() => {
    const groups = new Map<string, CuttingDetailRow>();
    const seenIds = new Set<string>();
    const matchedEntries: Array<{
      id: string;
      date: string;
      orderId?: string;
      orderNo: string;
      customer: string;
      article: string;
      size: string;
      billNo: string;
      signedQty: number;
    }> = [];

    cuttingEntries.forEach(entry => {
      if (!entry || entry.isDeleted || deletedCuttingSet.has(entry.id) || seenIds.has(entry.id)) return;
      if (entry.type !== 'RECEIVE' && entry.type !== 'RETURN') return;
      const dStr = toPlainDateYMD(entry.date || entry.createdAt);
      if (dStr !== selectedDate) return;
      const art = (entry.articleTitle || entry.article || '').trim();
      if (!art || art.includes(',')) return;
      const rawQty = Math.abs(Number(entry.pairs ?? entry.totalQty ?? entry.quantity ?? 0));
      if (rawQty <= 0) return;

      seenIds.add(entry.id);
      const linkedOrd = findLinkedOrder(entry.orderId || entry.customerOrder, entry.orderNo, entry.customerName);
      matchedEntries.push({
        id: entry.id,
        date: dStr,
        orderId: linkedOrd?.id || entry.orderId || entry.customerOrder,
        orderNo: linkedOrd?.orderNo || entry.orderNo || 'Stock - No Order',
        customer: linkedOrd?.customerName || entry.customerName || 'Direct Stock',
        article: art,
        size: (entry.sizeName || entry.size || '-').trim() || '-',
        billNo: (entry.billNo || '').trim(),
        signedQty: entry.type === 'RETURN' ? -rawQty : rawQty
      });
    });

    if (matchedEntries.length === 0) {
      cuttingTransactions.forEach(tx => {
        if (!tx || tx.isDeleted || deletedCuttingSet.has(tx.id) || seenIds.has(tx.id)) return;
        if (tx.type !== 'RECEIVE' && tx.type !== 'RETURN') return;
        const dStr = toPlainDateYMD(tx.date || tx.createdAt);
        if (dStr !== selectedDate) return;
        const art = (tx.articleTitle || tx.article || '').trim();
        if (!art || art.includes(',')) return;
        const rawQty = Math.abs(Number(tx.totalQty ?? tx.qty ?? 0));
        if (rawQty <= 0) return;
        seenIds.add(tx.id);
        const linkedOrd = findLinkedOrder(tx.orderId || tx.customerOrder, tx.orderNo, tx.customerName);
        matchedEntries.push({
          id: tx.id,
          date: dStr,
          orderId: linkedOrd?.id || tx.orderId || tx.customerOrder,
          orderNo: linkedOrd?.orderNo || tx.orderNo || 'Stock - No Order',
          customer: linkedOrd?.customerName || tx.customerName || 'Direct Stock',
          article: art,
          size: (tx.sizeName || tx.size || '-').trim() || '-',
          billNo: (tx.billNo || '').trim(),
          signedQty: tx.type === 'RETURN' ? -rawQty : rawQty
        });
      });
    }

    if (matchedEntries.length === 0) {
      cuttings.forEach(c => {
        if (!c || (c as any).isDeleted || deletedCuttingSet.has(c.id) || seenIds.has(c.id)) return;
        if (c.status !== 'Received') return;
        const dStr = toPlainDateYMD(c.receivedDate || c.date || c.createdAt);
        if (dStr !== selectedDate) return;
        const art = (c.gloveType || (c as any).article || '').trim();
        if (!art) return;
        const qty = Math.abs(Number(c.qty) || 0);
        if (qty <= 0) return;
        seenIds.add(c.id);
        const linkedOrd = findLinkedOrder(c.orderId, c.orderNo);
        matchedEntries.push({
          id: c.id,
          date: dStr,
          orderId: linkedOrd?.id || c.orderId,
          orderNo: linkedOrd?.orderNo || c.orderNo || 'Stock - No Order',
          customer: linkedOrd?.customerName || 'Direct Stock',
          article: art,
          size: (c.size || '-').trim() || '-',
          billNo: '',
          signedQty: qty
        });
      });
    }

    // Include any unlinked Daily Register 'cutting' rows for selectedDate so zero-skip visibility matches Daily Pages
    (dailyPages || []).forEach(page => {
      if (page.type !== 'cutting' || toPlainDateYMD(page.date) !== selectedDate) return;
      (page.rows || []).forEach(row => {
        if (row.linkedRecordId && seenIds.has(row.linkedRecordId)) return;
        const art = (row.article || '').trim();
        const qty = Math.abs(Number(row.pairs) || 0);
        if (!art || qty <= 0) return;
        const recId = row.linkedRecordId || `dp-cut-${page.id}-${row.id}`;
        if (seenIds.has(recId)) return;
        seenIds.add(recId);
        const linkedOrd = findLinkedOrder(row.orderId, row.orderNo, row.customerName);
        matchedEntries.push({
          id: recId,
          date: selectedDate,
          orderId: linkedOrd?.id || row.orderId,
          orderNo: linkedOrd?.orderNo || row.orderNo || 'Stock - No Order',
          customer: linkedOrd?.customerName || row.customerName || 'Direct Stock',
          article: art,
          size: (row.size || '-').trim() || '-',
          billNo: (row.billNo || row.gatePassNo || '').trim(),
          signedQty: qty
        });
      });
    });

    matchedEntries.forEach(item => {
      const billKey = item.billNo.toLowerCase() || '-';
      const key = `${item.orderId || item.orderNo.toLowerCase()}___${item.customer.toLowerCase()}___${item.article.toLowerCase()}___${billKey}`;
      let grp = groups.get(key);
      if (!grp) {
        grp = {
          key,
          date: item.date,
          orderId: item.orderId,
          orderNo: item.orderNo,
          customer: item.customer,
          article: item.article,
          billNo: item.billNo ? `Bill: ${item.billNo}` : '-',
          sizeCounts: new Map<string, number>(),
          sizeBreakdown: '-',
          totalPairs: 0
        };
        groups.set(key, grp);
      }
      grp.totalPairs += item.signedQty;
      grp.sizeCounts.set(item.size, (grp.sizeCounts.get(item.size) || 0) + item.signedQty);
    });

    const rows = Array.from(groups.values())
      .map(g => ({
        ...g,
        sizeBreakdown: formatSizeMap(g.sizeCounts)
      }))
      .sort((a, b) => a.customer.localeCompare(b.customer) || a.article.localeCompare(b.article));

    const total = Math.max(
      0,
      rows.reduce((s, r) => s + r.totalPairs, 0)
    );

    return { cuttingDetailRows: rows, cuttingReceivedToday: total };
  }, [cuttingEntries, cuttingTransactions, cuttings, dailyPages, deletedCuttingSet, selectedDate, orders]);

  const { deliveredRows, deliveredToday } = useMemo(() => {
    const list: DeliveredDetailRow[] = [];
    const seenIds = new Set<string>();

    (deliveryHistory || []).forEach(entry => {
      if (!entry || deletedDeliverySet.has(entry.id) || seenIds.has(entry.id)) return;
      const dStr = toPlainDateYMD(entry.date || entry.deliveryDate || entry.createdAt);
      if (dStr !== selectedDate) return;
      const isReturn = entry.entryType === 'return_inward';
      const qty = Math.abs(Number(entry.quantity) || 0);
      if (qty <= 0) return;
      seenIds.add(entry.id);
      const linkedOrd = findLinkedOrder(entry.orderId, entry.orderNo, entry.customerName);
      list.push({
        id: entry.id,
        date: dStr,
        gatePassNo: isReturn ? entry.returnNo || entry.gatePassNo || 'Return' : entry.gatePassNo || '-',
        customerName: linkedOrd?.customerName || entry.customerName || 'Direct Customer',
        orderId: linkedOrd?.id || entry.orderId,
        orderNo: linkedOrd?.orderNo || entry.orderNo || '-',
        article: (entry.article || linkedOrd?.items?.[0]?.title || 'Article').trim(),
        size: (entry.size || '-').trim() || '-',
        pairs: isReturn ? -qty : qty
      });
    });

    const hasDeliveryForOrder = new Set(list.map(r => r.orderId).filter(Boolean));
    (orderDispatchHistory || []).forEach(dh => {
      if (dh.actionType !== 'dispatched_to_customer' || seenIds.has(dh.id)) return;
      if (dh.orderId && hasDeliveryForOrder.has(dh.orderId)) return;
      const dStr = toPlainDateYMD(dh.date || dh.createdAt);
      if (dStr !== selectedDate) return;
      const qty = Math.abs(Number(dh.quantity) || 0);
      if (qty <= 0) return;
      seenIds.add(dh.id);
      const linkedOrd = findLinkedOrder(dh.orderId, dh.orderNo, dh.personName);
      list.push({
        id: dh.id,
        date: dStr,
        gatePassNo: '-',
        customerName: linkedOrd?.customerName || dh.personName || 'Customer',
        orderId: linkedOrd?.id || dh.orderId,
        orderNo: linkedOrd?.orderNo || dh.orderNo || '-',
        article: (dh.article || linkedOrd?.items?.[0]?.title || 'Article').trim(),
        size: (dh.size || '-').trim() || '-',
        pairs: qty
      });
    });

    // Include any unlinked Daily Register 'delivered' rows on selectedDate
    (dailyPages || []).forEach(page => {
      if (page.type !== 'delivered' || toPlainDateYMD(page.date) !== selectedDate) return;
      (page.rows || []).forEach(row => {
        if (row.linkedRecordId && seenIds.has(row.linkedRecordId)) return;
        const art = (row.article || '').trim();
        const qty = Math.abs(Number(row.pairs) || 0);
        if (!art || qty <= 0) return;
        const recId = row.linkedRecordId || `dp-del-${page.id}-${row.id}`;
        if (seenIds.has(recId)) return;
        seenIds.add(recId);
        const linkedOrd = findLinkedOrder(row.orderId, row.orderNo, row.customerName);
        list.push({
          id: recId,
          date: selectedDate,
          gatePassNo: (row.gatePassNo || row.billNo || '-').trim() || '-',
          customerName: linkedOrd?.customerName || row.customerName || 'Direct Customer',
          orderId: linkedOrd?.id || row.orderId,
          orderNo: linkedOrd?.orderNo || row.orderNo || '-',
          article: art,
          size: (row.size || '-').trim() || '-',
          pairs: qty
        });
      });
    });

    list.sort((a, b) => a.customerName.localeCompare(b.customerName) || a.article.localeCompare(b.article));
    const total = Math.max(
      0,
      list.reduce((s, r) => s + r.pairs, 0)
    );

    return { deliveredRows: list, deliveredToday: total };
  }, [deliveryHistory, orderDispatchHistory, dailyPages, deletedDeliverySet, selectedDate, orders]);

  const { exportRows, exportCustomerTotals, exportOutToday } = useMemo(() => {
    const groups = new Map<string, ExportOutDetailRow>();

    const ensureExportRow = (params: {
      date: string;
      customerName: string;
      orderId?: string;
      orderNo: string;
      article: string;
      billNo?: string;
    }) => {
      const cust = (params.customerName || 'Customer').trim();
      const ordNo = (params.orderNo || '-').trim();
      const art = (params.article || 'Article').trim();
      const key = `${cust.toLowerCase()}___${(params.orderId || ordNo).toLowerCase()}___${art.toLowerCase()}`;
      let grp = groups.get(key);
      if (!grp) {
        grp = {
          key,
          date: params.date,
          customerName: cust,
          orderId: params.orderId,
          orderNo: ordNo,
          article: art,
          billNos: [],
          sizeCounts: new Map<string, number>(),
          sizeBreakdown: '-',
          totalPairsOut: 0
        };
        groups.set(key, grp);
      }
      if (params.billNo && !grp.billNos.includes(params.billNo)) {
        grp.billNos.push(params.billNo);
      }
      return grp;
    };

    (exportBills || []).forEach(bill => {
      if (!bill || bill.isCancelled || (bill as any).isDeleted || bill.entryType === 'give' || bill.billCategory === 'material_receipt') return;
      const dStr = toPlainDateYMD(bill.date || bill.createdAt);
      if (dStr !== selectedDate) return;

      const linkedOrd = findLinkedOrder(bill.orderId, bill.orderNo, bill.companyName);
      const customerName = bill.companyName || linkedOrd?.customerName || 'Customer';
      const orderNo = bill.orderNo || linkedOrd?.orderNo || '-';
      const billLabel = bill.billNo ? `Bill #${bill.billNo}` : undefined;

      if (bill.items && bill.items.length > 0) {
        bill.items.forEach(item => {
          if (item.rowType === 'minus') return;
          const qty = Math.abs(Number(item.qty) || 0);
          if (qty <= 0) return;
          const grp = ensureExportRow({
            date: dStr,
            customerName,
            orderId: linkedOrd?.id || bill.orderId,
            orderNo,
            article: (item.article || linkedOrd?.items?.[0]?.title || 'Article').trim(),
            billNo: billLabel
          });
          const sz = (item.size || '-').trim() || '-';
          grp.totalPairsOut += qty;
          grp.sizeCounts.set(sz, (grp.sizeCounts.get(sz) || 0) + qty);
        });
      } else {
        const pairs = Math.abs(Number(bill.totalPairs) || 0);
        if (pairs > 0) {
          const grp = ensureExportRow({
            date: dStr,
            customerName,
            orderId: linkedOrd?.id || bill.orderId,
            orderNo,
            article: (linkedOrd?.items?.[0]?.title || 'Assorted').trim(),
            billNo: billLabel
          });
          grp.totalPairsOut += pairs;
          grp.sizeCounts.set('-', (grp.sizeCounts.get('-') || 0) + pairs);
        }
      }
    });

    (invoices || []).forEach(inv => {
      const dStr = toPlainDateYMD(inv.date || inv.createdAt);
      if (dStr !== selectedDate) return;
      const linkedOrd = findLinkedOrder(inv.orderId, inv.orderNo, inv.customerName);
      (inv.items || []).forEach(item => {
        const qty = Math.abs(Number(item.qty) || 0);
        if (qty <= 0) return;
        const grp = ensureExportRow({
          date: dStr,
          customerName: inv.customerName || 'Customer',
          orderId: linkedOrd?.id || inv.orderId,
          orderNo: inv.orderNo || linkedOrd?.orderNo || '-',
          article: (item.gloveType || 'Article').trim(),
          billNo: inv.invoiceNo
        });
        const sz = (item.size || '-').trim() || '-';
        grp.totalPairsOut += qty;
        grp.sizeCounts.set(sz, (grp.sizeCounts.get(sz) || 0) + qty);
      });
    });

    (extraCuttingSales || []).forEach(sale => {
      const dStr = toPlainDateYMD(sale.date || sale.createdAt);
      if (dStr !== selectedDate) return;
      const qty = Math.abs(Number(sale.qty) || 0);
      if (qty <= 0) return;
      const linkedOrd = findLinkedOrder(sale.sourceOrderId, sale.sourceOrderNo, sale.customerName);
      const grp = ensureExportRow({
        date: dStr,
        customerName: sale.customerName || 'Extra Cutting Sale',
        orderId: linkedOrd?.id || sale.sourceOrderId,
        orderNo: sale.sourceOrderNo || linkedOrd?.orderNo || '-',
        article: (sale.article || 'Article').trim(),
        billNo: 'Extra Sale'
      });
      const sz = (sale.size || '-').trim() || '-';
      grp.totalPairsOut += qty;
      grp.sizeCounts.set(sz, (grp.sizeCounts.get(sz) || 0) + qty);
    });

    // Include any Daily Register 'export' rows without a linked ExportBill (e.g. rate 0 or offline)
    const linkedExportBillIds = new Set(
      (exportBills || []).filter(b => !b.isCancelled).map(b => b.id)
    );
    (dailyPages || []).forEach(page => {
      if (page.type !== 'export' || toPlainDateYMD(page.date) !== selectedDate) return;
      (page.rows || []).forEach(row => {
        if (row.linkedRecordId && linkedExportBillIds.has(row.linkedRecordId)) return;
        const qty = Math.abs(Number(row.pairs) || 0);
        const art = (row.article || '').trim();
        if (!art || qty <= 0) return;
        const linkedOrd = findLinkedOrder(row.orderId, row.orderNo, row.customerName);
        const billRef = (row.billNo || row.gatePassNo || '').trim();
        const grp = ensureExportRow({
          date: selectedDate,
          customerName: row.customerName || linkedOrd?.customerName || 'Customer',
          orderId: linkedOrd?.id || row.orderId,
          orderNo: row.orderNo || linkedOrd?.orderNo || '-',
          article: art,
          billNo: billRef ? `Bill #${billRef}` : undefined
        });
        const sz = (row.size || '-').trim() || '-';
        grp.totalPairsOut += qty;
        grp.sizeCounts.set(sz, (grp.sizeCounts.get(sz) || 0) + qty);
      });
    });

    const rows = Array.from(groups.values())
      .map(g => ({
        ...g,
        sizeBreakdown: formatSizeMap(g.sizeCounts)
      }))
      .sort((a, b) => a.customerName.localeCompare(b.customerName) || a.article.localeCompare(b.article));

    const custMap = new Map<string, number>();
    rows.forEach(r => {
      custMap.set(r.customerName, (custMap.get(r.customerName) || 0) + r.totalPairsOut);
    });
    const customerTotals = Array.from(custMap.entries())
      .map(([customerName, totalPairsOut]) => ({ customerName, totalPairsOut }))
      .sort((a, b) => b.totalPairsOut - a.totalPairsOut || a.customerName.localeCompare(b.customerName));

    const totalOut = rows.reduce((s, r) => s + r.totalPairsOut, 0);
    return { exportRows: rows, exportCustomerTotals: customerTotals, exportOutToday: totalOut };
  }, [exportBills, invoices, extraCuttingSales, dailyPages, selectedDate, orders]);

  const { materialReceiptClosingRows, materialQtyToday } = useMemo(() => {
    const list: MaterialReceiptClosingRow[] = [];
    (exportBills || []).forEach(bill => {
      if (!bill || bill.isCancelled || (bill as any).isDeleted || bill.billCategory !== 'material_receipt') return;
      const dStr = toPlainDateYMD(bill.date || bill.createdAt);
      if (dStr !== selectedDate) return;
      const partyName = (bill.companyName || 'Party').trim();
      const billNo = bill.billNo ? `Bill #${bill.billNo}` : '-';
      if (bill.items && bill.items.length > 0) {
        bill.items.forEach((item, idx) => {
          if (item.rowType === 'minus') return;
          const qty = Math.abs(Number(item.qty) || 0);
          if (qty <= 0) return;
          list.push({
            key: `mat-close-${bill.id}-${idx}`,
            date: dStr,
            billNo,
            partyName,
            article: (item.article || '').trim() || (bill.description || '').trim() || 'Material',
            unit: (item.unit || item.size || 'PCS').trim() || 'PCS',
            qty,
            amount: Number(item.amount) || 0
          });
        });
      } else {
        const qty = Math.abs(Number(bill.totalPairs) || 0);
        if (qty > 0) {
          list.push({
            key: `mat-close-${bill.id}`,
            date: dStr,
            billNo,
            partyName,
            article: (bill.description || '').trim() || 'Material',
            unit: 'PCS',
            qty,
            amount: Number(bill.billAmount) || 0
          });
        }
      }
    });
    list.sort((a, b) => a.partyName.localeCompare(b.partyName) || a.article.localeCompare(b.article));
    const totalQty = list.reduce((s, r) => s + r.qty, 0);
    return { materialReceiptClosingRows: list, materialQtyToday: totalQty };
  }, [exportBills, selectedDate]);

  const otherReceivingToday = useMemo(() => {
    const cuttingAndStitchIds = new Set<string>();
    cuttingEntries.forEach(e => cuttingAndStitchIds.add(e.id));
    cuttingTransactions.forEach(t => cuttingAndStitchIds.add(t.id));

    let total = 0;

    (stitchingHistory || []).forEach(h => {
      if (h.type !== 'RECEIVE') return;
      const dStr = toPlainDateYMD(h.date || h.createdAt);
      if (dStr !== selectedDate) return;
      cuttingAndStitchIds.add(h.id);
      total += Math.abs(Number(h.quantity) || 0);
    });

    (receiveBills || []).forEach(rb => {
      const dStr = toPlainDateYMD(rb.receiveDate || rb.date || rb.createdAt);
      if (dStr !== selectedDate) return;
      const pairs =
        Number(rb.totalPairs) ||
        Number(rb.qty) ||
        (rb.items || []).reduce((s, i) => s + (Number(i.qty) || 0), 0);
      total += Math.abs(pairs);
    });

    (stockLedger || []).forEach(sl => {
      if (sl.type !== 'in') return;
      if (sl.referenceId && cuttingAndStitchIds.has(sl.referenceId)) return;
      const dStr = toPlainDateYMD(sl.date || sl.createdAt);
      if (dStr !== selectedDate) return;
      total += Math.abs(Number(sl.qty) || 0);
    });

    return total;
  }, [cuttingEntries, cuttingTransactions, stitchingHistory, receiveBills, stockLedger, selectedDate]);

  const totalReceivedToday = cuttingReceivedToday + otherReceivingToday;
  const closingBalance = cuttingReceivedToday - deliveredToday - exportOutToday;

  const hasAnyEntry =
    cuttingDetailRows.length > 0 ||
    exportRows.length > 0 ||
    deliveredRows.length > 0 ||
    materialReceiptClosingRows.length > 0 ||
    otherReceivingToday > 0;

  const exportQuestionHeading =
    selectedDate === todayStr
      ? "Today's Outward / Export"
      : selectedDate === yesterdayStr
        ? "Yesterday's Outward / Export"
        : `Outward / Export on ${formatDate(selectedDate)}`;

  const handleOpenArticlePdf = (params: {
    article: string;
    orderId?: string;
    orderNo: string;
    customerName: string;
    fallbackDate?: string;
  }) => {
    const linkedOrd = findLinkedOrder(params.orderId, params.orderNo, params.customerName);
    openArticleCuttingPdfPreview({
      articleName: params.article,
      order: linkedOrd,
      derivedMetrics: linkedOrd ? getOrderDerivedMetrics(linkedOrd) : null,
      cuttingEntries,
      cuttingTransactions,
      cuttings,
      deletedCuttingIds: deletedCuttingIdsList,
      deliveryHistory,
      orderDispatchHistory,
      deletedDeliveryIds: deletedDeliveryIdsList,
      extraCuttingTransfers,
      cuttingStockTransfers,
      factoryName: settings?.factoryName,
      fallbackCustomerName: params.customerName,
      fallbackOrderNo: params.orderNo,
      fallbackDate: params.fallbackDate || selectedDate
    });
  };

  const handleOpenOrder = (orderId?: string, orderNo?: string, customerName?: string) => {
    const linked = findLinkedOrder(orderId, orderNo, customerName);
    if (!linked) return;
    setSelectedCompanyName(linked.customerName);
    setSelectedOrderId(linked.id);
    setActiveModule('order_detail');
  };

  const handlePrintClosingPdf = () => {
    const filterLabel =
      filterMode === 'all'
        ? 'All Activity'
        : filterMode === 'export'
          ? 'Only Export / Out'
          : 'Only Cutting';
    const res = generateDailyActivityClosingPdfDocument({
      factoryName: settings?.factoryName || 'Glove Factory ERP',
      selectedDate,
      filterLabel,
      showCutting: filterMode === 'all' || filterMode === 'cutting',
      showExport: filterMode === 'all' || filterMode === 'export',
      showDelivered: filterMode === 'all',
      summary: {
        cuttingReceivedToday,
        deliveredToday,
        exportOutToday,
        totalReceivedToday,
        closingBalance
      },
      cuttingRows: cuttingDetailRows.map(r => ({
        date: r.date,
        orderNo: r.orderNo,
        customer: r.customer,
        article: r.article,
        billNo: r.billNo,
        sizeBreakdown: r.sizeBreakdown,
        totalPairs: r.totalPairs
      })),
      exportRows: exportRows.map(r => ({
        date: r.date,
        billNos: r.billNos.join(', '),
        customerName: r.customerName,
        orderNo: r.orderNo,
        article: r.article,
        sizeBreakdown: r.sizeBreakdown,
        totalPairsOut: r.totalPairsOut
      })),
      exportCustomerTotals,
      deliveredRows: deliveredRows.map(r => ({
        date: r.date,
        gatePassNo: r.gatePassNo,
        customerName: r.customerName,
        orderNo: r.orderNo,
        article: r.article,
        size: r.size,
        pairs: r.pairs
      })),
      materialRows: materialReceiptClosingRows.map(r => ({
        date: r.date,
        billNo: r.billNo,
        partyName: r.partyName,
        article: r.article,
        unit: r.unit,
        qty: r.qty
      })),
      materialQtyToday
    });

    try {
      URL.revokeObjectURL(res.blobUrl);
    } catch {
      // ignore cleanup errors
    }

    openPdfInViewer(res.doc, res.fileName, {
      title: `Daily Activity & Closing Report — ${formatDate(selectedDate)}`
    });
  };

  const showCuttingSection = filterMode === 'all' || filterMode === 'cutting';
  const showExportSection = filterMode === 'all' || filterMode === 'export';
  const showDeliveredSection = filterMode === 'all';

  return (
    <div className="space-y-6 pb-8">
      {/* VIEW MODE SWITCHER */}
      <div className="rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-4 shadow-xs flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <p className="text-xs text-slate-500 font-medium">
          Date-wise Daily Register Pages &amp; ERP Auto-Sync + Daily Closing Summary
        </p>

        <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200 self-start md:self-auto">
          <button
            type="button"
            onClick={() => setMainTab('register')}
            className={`px-3.5 py-2 rounded-lg text-xs font-black transition cursor-pointer flex items-center gap-1.5 ${
              mainTab === 'register'
                ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5 text-rose-600" />
            <span>Daily Register (Diary)</span>
          </button>
          <button
            type="button"
            onClick={() => setMainTab('closing')}
            className={`px-3.5 py-2 rounded-lg text-xs font-black transition cursor-pointer flex items-center gap-1.5 ${
              mainTab === 'closing'
                ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <TrendingUp className="w-3.5 h-3.5 text-blue-600" />
            <span>Closing Summary View</span>
          </button>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* TAB 1: DAILY REGISTER / DIARY (FULLY AUTOMATIC LIVE AGGREGATION)      */}
      {/* ===================================================================== */}
      {mainTab === 'register' && (
        <div className="space-y-4">
          {/* Today Live Summary Strip (Pure English, Clickable, Blue/White Theme) */}
          <div className="rounded-2xl border border-blue-500 bg-blue-600 px-4 sm:px-5 py-3 text-white shadow-xs flex flex-wrap items-center gap-x-3 gap-y-2 text-xs sm:text-sm font-black">
            <button
              type="button"
              onClick={() => handleOpenTodayStripModule(['cutting_in', 'cutting_out'])}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white/15 hover:bg-white/25 px-3 py-1 transition cursor-pointer"
            >
              <span className="text-blue-100">Today&apos;s Cutting:</span>
              <span className="font-mono text-white">{todayStripTotals.aajCutting.toLocaleString()}</span>
            </button>
            <button
              type="button"
              onClick={() => handleOpenTodayStripModule(['delivery'])}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white/15 hover:bg-white/25 px-3 py-1 transition cursor-pointer"
            >
              <span className="text-blue-100">Today&apos;s Delivery:</span>
              <span className="font-mono text-white">{todayStripTotals.aajDelivery.toLocaleString()}</span>
            </button>
            <button
              type="button"
              onClick={() => handleOpenTodayStripModule(['stitching_in', 'stitching_out'])}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white/15 hover:bg-white/25 px-3 py-1 transition cursor-pointer"
            >
              <span className="text-blue-100">Today&apos;s Stitching:</span>
              <span className="font-mono text-white">{todayStripTotals.aajStitching.toLocaleString()}</span>
            </button>
          </div>

          {!activeDiaryDay ? (
            <>
              {/* Date & 1-Line Module Filter Controls */}
              <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs space-y-3">
                <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                  {/* Date Filters: [ All Time ] [ Today ] [ Yesterday ] [ Date: __/__/____ ] [ Last Week ] [ Last Month ] */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setDiaryDateMode('all_time');
                        setSelectedDiaryDate(null);
                      }}
                      className={`px-3 py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                        diaryDateMode === 'all_time'
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      All Time
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDiaryDateMode('today');
                        setSelectedDiaryDate(null);
                      }}
                      className={`px-3 py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                        diaryDateMode === 'today'
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      Today
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDiaryDateMode('yesterday');
                        setSelectedDiaryDate(null);
                      }}
                      className={`px-3 py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                        diaryDateMode === 'yesterday'
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      Yesterday
                    </button>

                    <div
                      className={`flex items-center gap-1.5 rounded-xl border px-3 py-1.5 ${
                        diaryDateMode === 'custom_date'
                          ? 'border-blue-600 bg-blue-50'
                          : 'border-slate-300 bg-slate-50'
                      }`}
                    >
                      <Calendar className="w-3.5 h-3.5 text-slate-500" />
                      <span className="text-[11px] font-bold text-slate-700">Date:</span>
                      <input
                        type="date"
                        value={diaryCustomDate}
                        onChange={e => {
                          const val = e.target.value;
                          setDiaryCustomDate(val);
                          setDiaryDateMode(val ? 'custom_date' : 'all_time');
                          setSelectedDiaryDate(null);
                        }}
                        aria-label="Filter Daily Register by Date"
                        className="bg-transparent text-xs font-mono font-bold text-slate-900 outline-none cursor-pointer"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setDiaryDateMode('last_week');
                        setSelectedDiaryDate(null);
                      }}
                      className={`px-3 py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                        diaryDateMode === 'last_week'
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      Last Week
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDiaryDateMode('last_month');
                        setSelectedDiaryDate(null);
                      }}
                      className={`px-3 py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                        diaryDateMode === 'last_month'
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      Last Month
                    </button>
                  </div>

                  <div className="relative min-w-[200px] lg:w-72">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchText}
                      onChange={e => setSearchText(e.target.value)}
                      placeholder="Search cutter, article, order, note..."
                      className="w-full rounded-xl border border-slate-300 bg-white pl-8 pr-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 outline-none"
                    />
                  </div>
                </div>

                {/* 1-line module filters + Custom Modules + [ + Add Module ] */}
                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 whitespace-nowrap">
                  {(
                    [
                      { key: 'all', label: 'All' },
                      { key: 'cutting_in', label: 'Cutting In' },
                      { key: 'cutting_out', label: 'Cutting Out' },
                      { key: 'stitching_in', label: 'Stitching In' },
                      { key: 'stitching_out', label: 'Stitching Out' },
                      { key: 'delivery', label: 'Delivery' },
                      { key: 'material_receipt', label: 'Material Receipt' }
                    ] as const
                  ).map(opt => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => {
                        setDiaryModuleFilter(opt.key);
                        setSelectedDiaryDate(null);
                      }}
                      className={`px-3 py-1.5 rounded-lg text-[11px] font-black border transition cursor-pointer shrink-0 ${
                        diaryModuleFilter === opt.key
                          ? 'bg-slate-900 text-white border-slate-900 shadow-2xs'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}

                  {customModules.map(mod => {
                    const fKey: DiaryModuleFilter = `custom:${mod.id}`;
                    const isActive = diaryModuleFilter === fKey;
                    return (
                      <div
                        key={mod.id}
                        className={`inline-flex items-center rounded-lg border text-[11px] font-black transition shrink-0 ${
                          isActive
                            ? 'bg-teal-700 text-white border-teal-700 shadow-2xs'
                            : 'bg-teal-50 text-teal-900 border-teal-200 hover:bg-teal-100'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setDiaryModuleFilter(fKey);
                            setSelectedDiaryDate(null);
                          }}
                          className="pl-3 pr-1.5 py-1.5 cursor-pointer"
                        >
                          {mod.name}
                        </button>
                        <button
                          type="button"
                          onClick={() => setModuleToDelete(mod)}
                          title={`Delete ${mod.name} Module`}
                          aria-label={`Delete ${mod.name} Module`}
                          className={`pr-2 pl-1 py-1.5 cursor-pointer transition ${
                            isActive ? 'text-teal-200 hover:text-white' : 'text-teal-600 hover:text-rose-600'
                          }`}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    );
                  })}

                  <button
                    type="button"
                    onClick={() => {
                      setNewModuleName('');
                      setModuleFormError('');
                      setIsAddModuleModalOpen(true);
                    }}
                    title="Add Module"
                    aria-label="Add Module"
                    className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-dashed border-blue-400 bg-blue-50 text-blue-700 hover:bg-blue-100 transition cursor-pointer shrink-0"
                  >
                    <Plus className="w-4 h-4" />
                  </button>

                  {activeCustomModule && (
                    <button
                      type="button"
                      onClick={() => openAddCustomEntryModal(activeCustomModule.id)}
                      title={`Add ${activeCustomModule.name} Entry`}
                      aria-label={`Add ${activeCustomModule.name} Entry`}
                      className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition cursor-pointer shrink-0 ml-auto"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              {/* STRICT 1-LINE PER DATE LIST */}
              <div className="rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden">
                <div className="px-4 sm:px-5 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-black uppercase tracking-wider text-slate-600">
                    Daily Activity Register ({diaryDateRows.length} {diaryDateRows.length === 1 ? 'Date' : 'Dates'})
                  </div>
                  <div className="flex items-center gap-3">
                    {customModules.length > 0 && !activeCustomModule && (
                      <button
                        type="button"
                        onClick={() => openAddCustomEntryModal()}
                        title="Add Custom Entry"
                        aria-label="Add Custom Entry"
                        className="inline-flex items-center justify-center w-7 h-7 rounded-lg border border-blue-300 bg-blue-50 hover:bg-blue-100 text-blue-700 cursor-pointer transition"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    )}
                    <div className="text-[11px] font-semibold text-slate-500">
                      Click any date row to open full detail
                    </div>
                  </div>
                </div>

                {diaryDateRows.length === 0 ? (
                  <div className="p-10 sm:p-14 text-center">
                    <BookOpen className="w-10 h-10 mx-auto mb-3 text-slate-300" />
                    <h3 className="text-sm sm:text-base font-black text-slate-700">
                      No entries found for this date or filter
                    </h3>
                    <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                      Cutting, Stitching, Delivery, and Custom Module entries appear here automatically by date.
                    </p>
                    {activeCustomModule && (
                      <button
                        type="button"
                        onClick={() => openAddCustomEntryModal(activeCustomModule.id)}
                        className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 px-4 py-2 text-xs font-black text-white shadow-xs cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add {activeCustomModule.name} Entry</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200">
                    {diaryDateRows.map(dayRow => {
                      const openMods = openInlineBoxes[dayRow.date] || [];
                      return (
                        <div key={dayRow.date} id={`diary-date-row-${dayRow.date}`} className="bg-white">
                          <div
                            onClick={() => setSelectedDiaryDate(dayRow.date)}
                            className="group px-4 sm:px-5 py-3.5 hover:bg-blue-50/50 transition cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3"
                          >
                            <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
                              <span className="font-mono text-xs sm:text-sm font-black text-slate-900 whitespace-nowrap shrink-0">
                                {formatDate(dayRow.date)}
                              </span>
                              <span className="text-slate-300 shrink-0 hidden sm:inline">&mdash;</span>
                              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                                {dayRow.moduleSummaries.map(ms => {
                                  const isBoxOpen = openMods.includes(ms.module);
                                  return (
                                    <button
                                      key={ms.module}
                                      type="button"
                                      onClick={e => {
                                        e.stopPropagation();
                                        toggleInlineBox(dayRow.date, ms.module);
                                      }}
                                      className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[10px] font-black whitespace-nowrap shrink-0 cursor-pointer transition ${
                                        isBoxOpen
                                          ? 'ring-2 ring-blue-500 shadow-xs ' + ms.badgeClass
                                          : ms.badgeClass + ' hover:opacity-85'
                                      }`}
                                      title={`Click to ${isBoxOpen ? 'close' : 'open'} ${ms.label} details`}
                                    >
                                      <span>{ms.label}</span>
                                      <span className="font-mono opacity-80">
                                        ({ms.pairs.toLocaleString()}{ms.module === 'material_receipt' ? ' Qty' : ''})
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>
                              <span className="text-[11px] text-slate-500 whitespace-nowrap shrink-0">
                                ({dayRow.items.length} {dayRow.items.length === 1 ? 'Entry' : 'Entries'})
                              </span>
                            </div>

                            <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 pt-1 sm:pt-0 border-t border-slate-100 sm:border-t-0">
                              {dayRow.totalMaterialQty > 0 && (
                                <span className="font-mono text-xs font-black text-violet-700 whitespace-nowrap">
                                  Material Qty: {dayRow.totalMaterialQty.toLocaleString()}
                                </span>
                              )}
                              <span className="font-mono text-xs sm:text-sm font-black text-slate-900 whitespace-nowrap">
                                Total Pairs: {dayRow.totalPairs.toLocaleString()}
                              </span>
                              <span className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white group-hover:border-blue-400 group-hover:text-blue-700 px-2.5 py-1 text-xs font-bold text-slate-700 transition whitespace-nowrap">
                                <span>View</span>
                                <ChevronRight className="w-3.5 h-3.5" />
                              </span>
                            </div>
                          </div>

                          {/* CLICKABLE INLINE DETAIL BOXES DIRECTLY BENEATH THIS DATE ROW */}
                          {openMods.length > 0 && (
                            <div className="px-4 sm:px-5 pb-4 pt-1 space-y-3 bg-blue-50/30 border-t border-slate-100">
                              {openMods.map(modKey => {
                                const modItems = dayRow.items.filter(i => i.module === modKey);
                                const modMeta = dayRow.moduleSummaries.find(m => m.module === modKey);
                                if (modItems.length === 0) return null;
                                const modTotalPairs = modItems.reduce((sum, i) => sum + i.pairs, 0);
                                const modLabel = modMeta?.label || modItems[0]?.moduleLabel || modKey;
                                const isMaterialBox = modKey === 'material_receipt';
                                return (
                                  <div
                                    key={`${dayRow.date}-${modKey}`}
                                    className="rounded-xl border border-blue-200 bg-white shadow-xs overflow-hidden"
                                  >
                                    <div className={`flex items-center justify-between gap-2 px-3.5 py-2 text-white ${isMaterialBox ? 'bg-violet-700' : 'bg-blue-600'}`}>
                                      <div className="flex flex-wrap items-center gap-2 text-xs font-black">
                                        <span>{modLabel}</span>
                                        <span className="opacity-70">-</span>
                                        <span className="font-mono">{formatDate(dayRow.date)}</span>
                                        <span className="opacity-70">|</span>
                                        <span>
                                          Total {isMaterialBox ? 'Qty' : 'Pairs'}: <span className="font-mono">{modTotalPairs.toLocaleString()}</span>
                                        </span>
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() => toggleInlineBox(dayRow.date, modKey)}
                                        className="rounded-md bg-white/15 hover:bg-white/25 p-1 text-white cursor-pointer"
                                        title="Close inline box"
                                        aria-label={`Close ${modLabel} details`}
                                      >
                                        <X className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                    <DragScrollDiv className="overflow-x-auto">
                                      <table className="w-full min-w-[740px] text-left text-xs border-collapse">
                                        <thead className="bg-slate-50 text-[10px] font-bold uppercase text-slate-600 border-b border-slate-200">
                                          <tr>
                                            <th className="py-2 px-3">Date</th>
                                            <th className="py-2 px-3">Module</th>
                                            <th className="py-2 px-3">Cutter / Worker / Party</th>
                                            <th className="py-2 px-3">Article</th>
                                            <th className="py-2 px-3">Order / Bill</th>
                                            <th className="py-2 px-3">{isMaterialBox ? 'Unit / Size' : 'Size'}</th>
                                            <th className="py-2 px-3 text-right">{isMaterialBox ? 'Qty' : 'Pairs'}</th>
                                            <th className="py-2 px-3">Note</th>
                                            {modItems.some(i => i.isCustom && i.customEntryId) && (
                                              <th className="py-2 px-3 text-center w-12">Del</th>
                                            )}
                                          </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100">
                                          {modItems.map(item => (
                                            <tr key={item.id} className="hover:bg-blue-50/30">
                                              <td className="py-2 px-3 font-mono whitespace-nowrap">{formatDate(item.date)}</td>
                                              <td className="py-2 px-3">
                                                <span className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-bold ${item.badgeClass}`}>
                                                  {item.moduleLabel}
                                                </span>
                                              </td>
                                              <td className="py-2 px-3 font-bold text-slate-900">{item.actorName}</td>
                                              <td className="py-2 px-3 font-semibold text-slate-800">{item.article}</td>
                                              <td className="py-2 px-3">
                                                {item.orderId ? (
                                                  <button
                                                    type="button"
                                                    onClick={() => handleOpenOrder(item.orderId, item.orderNo, item.customerName)}
                                                    className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 font-mono font-bold text-[10px] hover:bg-blue-100 cursor-pointer"
                                                  >
                                                    {item.orderNo}
                                                  </button>
                                                ) : (
                                                  <span className="font-mono text-slate-600">{item.orderNo}</span>
                                                )}
                                              </td>
                                              <td className="py-2 px-3 text-slate-700">{item.size}</td>
                                              <td className="py-2 px-3 text-right font-mono font-black text-blue-800">
                                                {item.pairs.toLocaleString()}
                                              </td>
                                              <td className="py-2 px-3 text-slate-600">{item.note || '-'}</td>
                                              {modItems.some(i => i.isCustom && i.customEntryId) && (
                                                <td className="py-2 px-3 text-center">
                                                  {item.isCustom && item.customEntryId ? (
                                                    <button
                                                      type="button"
                                                      onClick={() => setCustomEntryToDelete({
                                                        id: item.customEntryId!,
                                                        label: `${item.moduleLabel} · ${item.article} (${item.pairs} Pairs)`
                                                      })}
                                                      className="inline-flex items-center justify-center rounded border border-rose-200 bg-rose-50 hover:bg-rose-100 p-1 text-rose-700 cursor-pointer"
                                                      title="Delete Custom Entry"
                                                    >
                                                      <Trash2 className="w-3 h-3" />
                                                    </button>
                                                  ) : (
                                                    <span className="text-slate-300">-</span>
                                                  )}
                                                </td>
                                              )}
                                            </tr>
                                          ))}
                                        </tbody>
                                      </table>
                                    </DragScrollDiv>
                                    <div className="bg-slate-50 border-t border-slate-200 px-3.5 py-2 text-[11px] font-black text-slate-700 flex items-center justify-between">
                                      <span>
                                        Total Rows: {modItems.length} - Total {isMaterialBox ? 'Qty' : 'Pairs'}: {modTotalPairs.toLocaleString()}
                                      </span>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          ) : (
            /* FULL DETAIL VIEW FOR SELECTED DATE (ALL MATCHING MODULES FOR THAT DATE) */
            <div className="space-y-4">
              <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setSelectedDiaryDate(null)}
                    title="Back"
                    aria-label="Back"
                    className="inline-flex items-center justify-center w-8 h-8 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <div className="text-xs sm:text-sm font-black text-slate-900 flex flex-wrap items-center gap-2">
                    <span>Date: <span className="font-mono">{formatDate(activeDiaryDay.date)}</span></span>
                    <span className="text-slate-300">|</span>
                    <span className="inline-flex items-center rounded-lg border border-slate-300 bg-slate-100 px-2.5 py-0.5 text-xs font-black text-slate-800">
                      {activeFilterDisplayLabel}
                    </span>
                    <span className="text-slate-300">|</span>
                    <span>Total Pairs: <span className="font-mono text-blue-800">{activeDiaryDay.totalPairs.toLocaleString()}</span></span>
                    {activeDiaryDay.totalMaterialQty > 0 && (
                      <>
                        <span className="text-slate-300">|</span>
                        <span>Material Qty: <span className="font-mono text-violet-700">{activeDiaryDay.totalMaterialQty.toLocaleString()}</span></span>
                      </>
                    )}
                  </div>
                </div>

                {customModules.length > 0 && (
                  <button
                    type="button"
                    onClick={() => openAddCustomEntryModal(activeCustomModule?.id, activeDiaryDay.date)}
                    title={`Add ${activeCustomModule ? activeCustomModule.name : 'Custom'} Entry`}
                    aria-label={`Add ${activeCustomModule ? activeCustomModule.name : 'Custom'} Entry`}
                    className="inline-flex items-center justify-center w-8 h-8 rounded-xl bg-blue-600 hover:bg-blue-700 text-white shadow-xs cursor-pointer transition"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                )}
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden">
                {/* Mobile Stacked Cards (< 768px) */}
                <div className="erp-mobile-only divide-y divide-slate-200">
                  {activeDiaryDay.items.map(row => (
                    <div key={`m-${row.id}`} className="p-3.5 space-y-2 bg-white">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-mono font-bold text-slate-500">
                          {formatDate(row.date)}
                        </span>
                        <span className={`inline-flex items-center rounded-lg border px-2 py-0.5 text-[10px] font-black ${row.badgeClass}`}>
                          {row.moduleLabel}
                        </span>
                      </div>

                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="text-sm font-black text-slate-900 erp-wrap-text">{row.article}</div>
                          <div className="text-xs font-bold text-slate-700 erp-wrap-text">
                            {row.actorName} &bull; Size: {row.size}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className={`text-base font-mono font-black ${row.module === 'material_receipt' ? 'text-violet-700' : 'text-blue-700'}`}>
                            {row.pairs.toLocaleString()} {row.module === 'material_receipt' ? 'Qty' : 'Pairs'}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                        <div>
                          <span className="text-slate-500 font-bold mr-1">{row.module === 'material_receipt' ? 'Ref:' : 'Order:'}</span>
                          {row.orderId ? (
                            <button
                              type="button"
                              onClick={() => handleOpenOrder(row.orderId, row.orderNo, row.customerName)}
                              className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 font-mono font-bold text-[11px] cursor-pointer"
                            >
                              {row.orderNo}
                            </button>
                          ) : (
                            <span className="font-mono text-slate-600">{row.orderNo}</span>
                          )}
                        </div>
                        {row.isCustom && row.customEntryId && (
                          <button
                            type="button"
                            onClick={() => setCustomEntryToDelete({
                              id: row.customEntryId!,
                              label: `${row.moduleLabel} · ${row.article} (${row.pairs} Pairs)`
                            })}
                            className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-bold text-rose-700 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Delete</span>
                          </button>
                        )}
                      </div>

                      {row.note && (
                        <div className="text-xs text-slate-600 bg-slate-50 rounded-lg px-2.5 py-1.5 border border-slate-200 erp-wrap-text">
                          Note: {row.note}
                        </div>
                      )}
                    </div>
                  ))}
                  <div className="px-4 py-3 bg-blue-50 border-t border-blue-200 flex items-center justify-between text-xs font-black text-blue-950">
                    <span>TOTAL ({activeDiaryDay.items.length} Row(s))</span>
                    <div className="text-right font-mono">
                      <span>{activeDiaryDay.totalPairs.toLocaleString()} Pairs</span>
                      {activeDiaryDay.totalMaterialQty > 0 && (
                        <span className="ml-2 text-violet-700">· {activeDiaryDay.totalMaterialQty.toLocaleString()} Mat. Qty</span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Desktop Table (>= 769px) */}
                <DragScrollDiv className="erp-desktop-only overflow-x-auto">
                  <table className="w-full min-w-[900px] text-left text-xs border-collapse">
                    <thead className="bg-slate-100 text-slate-700 font-bold uppercase text-[10px] tracking-wider border-b border-slate-200">
                      <tr>
                        <th className="py-3 px-4">Date</th>
                        <th className="py-3 px-4">Module</th>
                        <th className="py-3 px-4">Cutter / Worker / Party</th>
                        <th className="py-3 px-4">Article</th>
                        <th className="py-3 px-4">Order / Bill</th>
                        <th className="py-3 px-4">Size / Unit</th>
                        <th className="py-3 px-4 text-right">
                          {diaryModuleFilter === 'material_receipt'
                            ? 'Qty'
                            : activeDiaryDay.totalMaterialQty > 0
                              ? 'Pairs / Qty'
                              : 'Pairs'}
                        </th>
                        <th className="py-3 px-4">Note</th>
                        <th className="py-3 px-3 text-center w-14">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {activeDiaryDay.items.map(row => (
                        <tr key={row.id} className="bg-white hover:bg-slate-50 transition">
                          <td className="py-3 px-4 font-mono text-slate-700 whitespace-nowrap">{formatDate(row.date)}</td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span className={`inline-flex items-center rounded-lg border px-2 py-0.5 text-[10px] font-black ${row.badgeClass}`}>
                              {row.moduleLabel}
                            </span>
                          </td>
                          <td className="py-3 px-4 font-bold text-slate-900">{row.actorName}</td>
                          <td className="py-3 px-4 font-black text-slate-900">{row.article}</td>
                          <td className="py-3 px-4">
                            {row.orderId ? (
                              <button
                                type="button"
                                onClick={() => handleOpenOrder(row.orderId, row.orderNo, row.customerName)}
                                className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 font-mono font-bold text-[11px] hover:bg-blue-100 cursor-pointer"
                              >
                                {row.orderNo}
                              </button>
                            ) : (
                              <span className="font-mono text-slate-600">{row.orderNo}</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-slate-700">{row.size}</td>
                          <td className="py-3 px-4 text-right font-mono font-black text-slate-900">
                            {row.pairs.toLocaleString()}
                          </td>
                          <td className="py-3 px-4 text-slate-600">{row.note || '-'}</td>
                          <td className="py-3 px-3 text-center">
                            {row.isCustom && row.customEntryId ? (
                              <button
                                type="button"
                                onClick={() => setCustomEntryToDelete({
                                  id: row.customEntryId!,
                                  label: `${row.moduleLabel} · ${row.article} (${row.pairs} Pairs)`
                                })}
                                className="inline-flex items-center justify-center rounded-md border border-rose-200 bg-rose-50 hover:bg-rose-100 p-1 text-rose-700 cursor-pointer"
                                title="Delete Custom Entry"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            ) : (
                              <span className="text-slate-300">-</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="bg-blue-50 font-black text-xs border-t border-blue-200 text-blue-950">
                      <tr>
                        <td className="py-3 px-4" colSpan={6}>
                          TOTAL ({activeDiaryDay.items.length} Row(s))
                        </td>
                        <td className="py-3 px-4 text-right font-mono">
                          {activeDiaryDay.totalPairs.toLocaleString()} Pairs
                          {activeDiaryDay.totalMaterialQty > 0 && (
                            <span className="block text-[10px] text-violet-700">
                              + {activeDiaryDay.totalMaterialQty.toLocaleString()} Mat. Qty (Excluded)
                            </span>
                          )}
                        </td>
                        <td colSpan={2} />
                      </tr>
                    </tfoot>
                  </table>
                </DragScrollDiv>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: CLOSING SUMMARY VIEW (ALL EXISTING SECTIONS PRESERVED)         */}
      {/* ===================================================================== */}
      {mainTab === 'closing' && (
        <>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
              <div>
                <h3 className="text-base sm:text-lg font-black text-slate-900 flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-blue-600" />
                  <span>Date Closing Summary</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Daily Cutting Receiving, Cut to Pack Delivery, Export / Out Summary &amp; Closing Balance
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <div className="flex items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-2.5 py-1.5">
                  <span className="text-[11px] font-bold text-slate-600">Date:</span>
                  <input
                    type="date"
                    value={selectedDate}
                    onChange={e => setSelectedDate(e.target.value || todayStr)}
                    className="bg-transparent text-xs sm:text-sm font-mono font-bold text-slate-900 outline-none cursor-pointer"
                    aria-label="Select Activity Date"
                  />
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedDate(todayStr)}
                  className={`px-3 py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                    selectedDate === todayStr
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedDate(yesterdayStr)}
                  className={`px-3 py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                    selectedDate === yesterdayStr
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  Yesterday
                </button>

                <button
                  type="button"
                  onClick={handlePrintClosingPdf}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 px-4 py-2 text-xs font-bold text-white shadow-xs transition cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>Print / PDF Closing Report</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-500 mr-1">
                  <Filter className="w-3.5 h-3.5" />
                  <span>Show:</span>
                </span>
                <button
                  type="button"
                  onClick={() => setFilterMode('all')}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                    filterMode === 'all'
                      ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  All
                </button>
                <button
                  type="button"
                  onClick={() => setFilterMode('export')}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                    filterMode === 'export'
                      ? 'bg-blue-700 text-white border-blue-700 shadow-xs'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-blue-50'
                  }`}
                >
                  Only Export / Out
                </button>
                <button
                  type="button"
                  onClick={() => setFilterMode('cutting')}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                    filterMode === 'cutting'
                      ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-amber-50'
                  }`}
                >
                  Only Cutting
                </button>
              </div>

              <div className="text-xs font-semibold text-slate-500">
                Showing report for <strong className="text-slate-900 font-mono">{formatDate(selectedDate)}</strong>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 shadow-2xs">
              <div className="flex items-center justify-between text-amber-800">
                <span className="text-xs font-bold uppercase tracking-wider">Cutting Received Today</span>
                <Scissors className="w-4 h-4 text-amber-600" />
              </div>
              <div className="mt-2 text-2xl font-black font-mono text-amber-950">
                {cuttingReceivedToday.toLocaleString()} <span className="text-xs font-sans font-bold">Pairs</span>
              </div>
              <p className="text-[11px] text-amber-800/80 mt-1">
                {cuttingDetailRows.length} Article batch row(s) on {formatDate(selectedDate)}
              </p>
            </div>

            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 shadow-2xs">
              <div className="flex items-center justify-between text-emerald-800">
                <span className="text-xs font-bold uppercase tracking-wider">Cut to Pack / Delivered Today</span>
                <PackageCheck className="w-4 h-4 text-emerald-600" />
              </div>
              <div className="mt-2 text-2xl font-black font-mono text-emerald-950">
                {deliveredToday.toLocaleString()} <span className="text-xs font-sans font-bold">Pairs</span>
              </div>
              <p className="text-[11px] text-emerald-800/80 mt-1">
                {deliveredRows.length} Delivery pass entry(s)
              </p>
            </div>

            <div className="rounded-2xl border border-blue-200 bg-blue-50/70 p-4 shadow-2xs">
              <div className="flex items-center justify-between text-blue-800">
                <span className="text-xs font-bold uppercase tracking-wider">Export / Out Today</span>
                <Send className="w-4 h-4 text-blue-600" />
              </div>
              <div className="mt-2 text-2xl font-black font-mono text-blue-950">
                {exportOutToday.toLocaleString()} <span className="text-xs font-sans font-bold">Pairs</span>
              </div>
              <p className="text-[11px] text-blue-800/80 mt-1">
                {exportCustomerTotals.length} Customer(s) billed / out
              </p>
            </div>

            <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4 shadow-2xs">
              <div className="flex items-center justify-between text-indigo-800">
                <span className="text-xs font-bold uppercase tracking-wider">Total Received Today</span>
                <TrendingUp className="w-4 h-4 text-indigo-600" />
              </div>
              <div className="mt-2 text-2xl font-black font-mono text-indigo-950">
                {totalReceivedToday.toLocaleString()} <span className="text-xs font-sans font-bold">Pairs</span>
              </div>
              <p className="text-[11px] text-indigo-800/80 mt-1">
                Cutting ({cuttingReceivedToday.toLocaleString()}) + Other Receiving ({otherReceivingToday.toLocaleString()})
              </p>
            </div>
          </div>

          {!hasAnyEntry ? (
            <div className="rounded-2xl border-2 border-dashed border-slate-300 bg-white p-12 text-center">
              <Layers className="w-10 h-10 mx-auto mb-3 text-slate-300" />
              <h3 className="text-base font-black text-slate-700">No entries recorded for this date</h3>
              <p className="text-xs text-slate-500 mt-1">
                No Cutting, Delivery, or Export records found for {formatDate(selectedDate)}. Select another date above.
              </p>
            </div>
          ) : (
            <div className="space-y-6">
              {showCuttingSection && (
                <section className="rounded-2xl border border-amber-200 bg-white shadow-xs overflow-hidden">
                  <div className="px-5 py-3.5 bg-amber-50 border-b border-amber-200 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm sm:text-base font-black text-amber-950">
                        Section 1 — Cutting Detail
                      </h3>
                      <p className="text-xs text-amber-800">
                        {formatDate(selectedDate)} &bull; Total Cutting Received: <strong className="font-mono">{cuttingReceivedToday.toLocaleString()} Pairs</strong>
                      </p>
                    </div>
                  </div>

                  {cuttingDetailRows.length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-500">
                      No Cutting entries recorded for this date.
                    </div>
                  ) : (
                    <>
                      <div className="erp-mobile-only divide-y divide-slate-200">
                        {cuttingDetailRows.map(row => (
                          <div key={row.key} className="p-3.5 space-y-2 bg-white">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="text-sm font-black text-slate-900">{row.article}</div>
                                <div className="text-xs font-semibold text-slate-700">{row.customer} &bull; {row.orderNo}</div>
                                <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                                  {formatDate(row.date)} &bull; {row.billNo}
                                </div>
                              </div>
                              <div className="text-right shrink-0">
                                <div className="text-sm font-mono font-black text-amber-700">
                                  {row.totalPairs.toLocaleString()} Pairs
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleOpenArticlePdf({
                                    article: row.article,
                                    orderId: row.orderId,
                                    orderNo: row.orderNo,
                                    customerName: row.customer
                                  })}
                                  className="mt-1 inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 hover:bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700 cursor-pointer"
                                >
                                  <FileText className="w-3 h-3 text-rose-600" />
                                  <span>PDF</span>
                                </button>
                              </div>
                            </div>
                            <div className="text-[11px] font-mono text-slate-600 bg-slate-50 rounded-lg px-2.5 py-1.5 border border-slate-200">
                              Sizes: {row.sizeBreakdown}
                            </div>
                          </div>
                        ))}
                      </div>

                      <DragScrollDiv className="erp-desktop-only overflow-x-auto">
                        <table className="w-full min-w-[820px] text-left text-xs border-collapse">
                          <thead className="bg-slate-100 text-slate-700 font-bold uppercase text-[10px] tracking-wider border-b border-slate-200">
                            <tr>
                              <th className="py-3 px-4 sticky left-0 z-10 bg-slate-100 w-[108px] min-w-[108px]">Date</th>
                              <th className="py-3 px-3 sticky left-[108px] z-10 bg-slate-100 w-[135px] min-w-[135px] shadow-[2px_0_4px_-2px_rgba(0,0,0,0.08)]">Bill / Gate Pass No</th>
                              <th className="py-3 px-4">Order No</th>
                              <th className="py-3 px-4">Customer</th>
                              <th className="py-3 px-4">Article</th>
                              <th className="py-3 px-4">Size-wise Cutting Received</th>
                              <th className="py-3 px-4 text-right">Total Pairs</th>
                              <th className="py-3 px-3 text-center">PDF</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {cuttingDetailRows.map(row => (
                              <tr key={row.key} className="group bg-white hover:bg-amber-50/40 transition">
                                <td className="py-3 px-4 font-mono text-slate-700 whitespace-nowrap sticky left-0 z-10 bg-white group-hover:bg-amber-50">{formatDate(row.date)}</td>
                                <td className="py-3 px-3 font-mono text-[11px] text-slate-500 whitespace-nowrap sticky left-[108px] z-10 bg-white group-hover:bg-amber-50 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.06)]">{row.billNo}</td>
                                <td className="py-3 px-4">
                                  {row.orderId ? (
                                    <button
                                      type="button"
                                      onClick={() => handleOpenOrder(row.orderId, row.orderNo, row.customer)}
                                      className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 font-mono font-bold text-[11px] hover:bg-blue-100 cursor-pointer"
                                    >
                                      {row.orderNo}
                                    </button>
                                  ) : (
                                    <span className="font-mono text-slate-500">{row.orderNo}</span>
                                  )}
                                </td>
                                <td className="py-3 px-4 font-semibold text-slate-800">{row.customer}</td>
                                <td className="py-3 px-4 font-black text-slate-900">{row.article}</td>
                                <td className="py-3 px-4 font-mono text-slate-700">{row.sizeBreakdown}</td>
                                <td className="py-3 px-4 text-right font-mono font-black text-amber-700">
                                  {row.totalPairs.toLocaleString()}
                                </td>
                                <td className="py-3 px-3 text-center">
                                  <button
                                    type="button"
                                    onClick={() => handleOpenArticlePdf({
                                      article: row.article,
                                      orderId: row.orderId,
                                      orderNo: row.orderNo,
                                      customerName: row.customer
                                    })}
                                    className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 hover:bg-rose-100 px-2 py-1 text-[10px] font-bold text-rose-700 cursor-pointer"
                                    title={`PDF Preview for ${row.article}`}
                                  >
                                    <FileText className="w-3 h-3 text-rose-600" />
                                    <span>PDF</span>
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                          <tfoot className="bg-amber-50 font-black text-xs border-t border-amber-200 text-amber-950">
                            <tr>
                              <td className="py-3 px-4" colSpan={6}>TOTAL CUTTING RECEIVED ({formatDate(selectedDate)})</td>
                              <td className="py-3 px-4 text-right font-mono">{cuttingReceivedToday.toLocaleString()} Pairs</td>
                              <td />
                            </tr>
                          </tfoot>
                        </table>
                      </DragScrollDiv>
                    </>
                  )}
                </section>
              )}

              {showExportSection && (
                <section className="rounded-2xl border border-blue-200 bg-white shadow-xs overflow-hidden">
                  <div className="px-5 py-3.5 bg-blue-50 border-b border-blue-200 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm sm:text-base font-black text-blue-950">
                        Section 2 — Export / Out Detail ({exportQuestionHeading})
                      </h3>
                      <p className="text-xs text-blue-800">
                        Customers: <strong className="font-mono">{exportCustomerTotals.length}</strong> Customer(s) &bull; Total Export / Out: <strong className="font-mono">{exportOutToday.toLocaleString()} Pairs</strong>
                      </p>
                    </div>
                  </div>

                  {exportRows.length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-500">
                      No Export / Out entries recorded for this date.
                    </div>
                  ) : (
                    <>
                      <div className="erp-mobile-only divide-y divide-slate-200">
                        {exportRows.map(row => (
                          <div key={row.key} className="p-3.5 space-y-2 bg-white">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="text-sm font-black text-slate-900">{row.customerName}</div>
                                <div className="text-xs font-bold text-slate-700">{row.article} &bull; {row.orderNo}</div>
                                <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                                  {formatDate(row.date)}{row.billNos.length > 0 ? ` • ${row.billNos.join(', ')}` : ''}
                                </div>
                              </div>
                              <div className="text-right shrink-0">
                                <div className="text-sm font-mono font-black text-blue-700">
                                  {row.totalPairsOut.toLocaleString()} Pairs
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleOpenArticlePdf({
                                    article: row.article,
                                    orderId: row.orderId,
                                    orderNo: row.orderNo,
                                    customerName: row.customerName
                                  })}
                                  className="mt-1 inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 hover:bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700 cursor-pointer"
                                >
                                  <FileText className="w-3 h-3 text-rose-600" />
                                  <span>PDF</span>
                                </button>
                              </div>
                            </div>
                            <div className="text-[11px] font-mono text-slate-600 bg-slate-50 rounded-lg px-2.5 py-1.5 border border-slate-200">
                              Sizes: {row.sizeBreakdown}
                            </div>
                          </div>
                        ))}
                      </div>

                      <DragScrollDiv className="erp-desktop-only overflow-x-auto">
                        <table className="w-full min-w-[820px] text-left text-xs border-collapse">
                          <thead className="bg-slate-100 text-slate-700 font-bold uppercase text-[10px] tracking-wider border-b border-slate-200">
                            <tr>
                              <th className="py-3 px-4 sticky left-0 z-10 bg-slate-100 w-[108px] min-w-[108px]">Date</th>
                              <th className="py-3 px-4 sticky left-[108px] z-10 bg-slate-100 min-w-[160px] shadow-[2px_0_4px_-2px_rgba(0,0,0,0.08)]">Customer Name</th>
                              <th className="py-3 px-3">Bill / Gate Pass No</th>
                              <th className="py-3 px-4">Order No</th>
                              <th className="py-3 px-4">Article</th>
                              <th className="py-3 px-4">Size-wise Export</th>
                              <th className="py-3 px-4 text-right">Total Pairs Out</th>
                              <th className="py-3 px-3 text-center">PDF</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {exportRows.map(row => (
                              <tr key={row.key} className="group bg-white hover:bg-blue-50/40 transition">
                                <td className="py-3 px-4 font-mono text-slate-700 whitespace-nowrap sticky left-0 z-10 bg-white group-hover:bg-blue-50">{formatDate(row.date)}</td>
                                <td className="py-3 px-4 font-bold text-slate-900 sticky left-[108px] z-10 bg-white group-hover:bg-blue-50 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.06)]">
                                  <div>{row.customerName}</div>
                                </td>
                                <td className="py-3 px-3 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                                  {row.billNos.length > 0 ? row.billNos.join(', ') : '-'}
                                </td>
                                <td className="py-3 px-4">
                                  {row.orderId ? (
                                    <button
                                      type="button"
                                      onClick={() => handleOpenOrder(row.orderId, row.orderNo, row.customerName)}
                                      className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 font-mono font-bold text-[11px] hover:bg-blue-100 cursor-pointer"
                                    >
                                      {row.orderNo}
                                    </button>
                                  ) : (
                                    <span className="font-mono text-slate-500">{row.orderNo}</span>
                                  )}
                                </td>
                                <td className="py-3 px-4 font-black text-slate-900">{row.article}</td>
                                <td className="py-3 px-4 font-mono text-slate-700">{row.sizeBreakdown}</td>
                                <td className="py-3 px-4 text-right font-mono font-black text-blue-700">
                                  {row.totalPairsOut.toLocaleString()}
                                </td>
                                <td className="py-3 px-3 text-center">
                                  <button
                                    type="button"
                                    onClick={() => handleOpenArticlePdf({
                                      article: row.article,
                                      orderId: row.orderId,
                                      orderNo: row.orderNo,
                                      customerName: row.customerName
                                    })}
                                    className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 hover:bg-rose-100 px-2 py-1 text-[10px] font-bold text-rose-700 cursor-pointer"
                                    title={`PDF Preview for ${row.article}`}
                                  >
                                    <FileText className="w-3 h-3 text-rose-600" />
                                    <span>PDF</span>
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                          <tfoot className="bg-blue-50 font-black text-xs border-t border-blue-200 text-blue-950">
                            <tr>
                              <td className="py-3 px-4" colSpan={6}>TOTAL EXPORT / OUT ({formatDate(selectedDate)})</td>
                              <td className="py-3 px-4 text-right font-mono">{exportOutToday.toLocaleString()} Pairs</td>
                              <td />
                            </tr>
                          </tfoot>
                        </table>
                      </DragScrollDiv>

                      {exportCustomerTotals.length > 0 && (
                        <div className="border-t border-blue-100 bg-slate-50 px-5 py-3.5">
                          <div className="text-[11px] font-black uppercase tracking-wider text-slate-600 mb-2">
                            Customer-Wise Export Totals
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                            {exportCustomerTotals.map(c => (
                              <div
                                key={c.customerName}
                                className="flex items-center justify-between rounded-xl border border-blue-200 bg-white px-3.5 py-2 text-xs"
                              >
                                <span className="font-bold text-slate-800 truncate">{c.customerName}</span>
                                <span className="font-mono font-black text-blue-700 shrink-0 ml-2">
                                  {c.totalPairsOut.toLocaleString()} Pairs
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </section>
              )}

              {showDeliveredSection && deliveredRows.length > 0 && (
                <section className="rounded-2xl border border-emerald-200 bg-white shadow-xs overflow-hidden">
                  <div className="px-5 py-3.5 bg-emerald-50 border-b border-emerald-200 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm sm:text-base font-black text-emerald-950">
                        Section 3 — Cut to Pack / Delivered Detail
                      </h3>
                      <p className="text-xs text-emerald-800">
                        {formatDate(selectedDate)} &bull; Total Cut to Pack / Delivered: <strong className="font-mono">{deliveredToday.toLocaleString()} Pairs</strong>
                      </p>
                    </div>
                  </div>
                  <div className="erp-mobile-only divide-y divide-slate-200">
                    {deliveredRows.map(row => (
                      <div key={`m-del-${row.id}`} className="p-3.5 space-y-2 bg-white">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-sm font-black text-slate-900 erp-wrap-text">{row.customerName}</div>
                            <div className="text-xs font-bold text-slate-700 erp-wrap-text">
                              {row.article} &bull; {row.orderNo} &bull; Size: {row.size}
                            </div>
                            <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                              {formatDate(row.date)} &bull; GP: {row.gatePassNo}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className={`text-sm font-mono font-black ${row.pairs < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                              {row.pairs.toLocaleString()} Pairs
                            </div>
                            <button
                              type="button"
                              onClick={() => handleOpenArticlePdf({
                                article: row.article,
                                orderId: row.orderId,
                                orderNo: row.orderNo,
                                customerName: row.customerName
                              })}
                              className="mt-1 inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 hover:bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700 cursor-pointer"
                            >
                              <FileText className="w-3 h-3 text-rose-600" />
                              <span>PDF</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  <DragScrollDiv className="erp-desktop-only overflow-x-auto">
                    <table className="w-full min-w-[820px] text-left text-xs border-collapse">
                      <thead className="bg-slate-100 text-slate-700 font-bold uppercase text-[10px] tracking-wider border-b border-slate-200">
                        <tr>
                          <th className="py-3 px-4 sticky left-0 z-10 bg-slate-100 w-[108px] min-w-[108px]">Date</th>
                          <th className="py-3 px-4 sticky left-[108px] z-10 bg-slate-100 w-[135px] min-w-[135px] shadow-[2px_0_4px_-2px_rgba(0,0,0,0.08)]">Gate Pass No</th>
                          <th className="py-3 px-4">Customer</th>
                          <th className="py-3 px-4">Order No</th>
                          <th className="py-3 px-4">Article</th>
                          <th className="py-3 px-4">Size</th>
                          <th className="py-3 px-4 text-right">Delivered Pairs</th>
                          <th className="py-3 px-3 text-center">PDF</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {deliveredRows.map(row => (
                          <tr key={row.id} className="group bg-white hover:bg-emerald-50/40 transition">
                            <td className="py-3 px-4 font-mono text-slate-700 whitespace-nowrap sticky left-0 z-10 bg-white group-hover:bg-emerald-50">{formatDate(row.date)}</td>
                            <td className="py-3 px-4 font-mono text-slate-600 sticky left-[108px] z-10 bg-white group-hover:bg-emerald-50 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.06)]">{row.gatePassNo}</td>
                            <td className="py-3 px-4 font-semibold text-slate-900">{row.customerName}</td>
                            <td className="py-3 px-4 font-mono text-blue-700 font-bold">{row.orderNo}</td>
                            <td className="py-3 px-4 font-black text-slate-900">{row.article}</td>
                            <td className="py-3 px-4 text-slate-700">{row.size}</td>
                            <td className={`py-3 px-4 text-right font-mono font-black ${row.pairs < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                              {row.pairs.toLocaleString()}
                            </td>
                            <td className="py-3 px-3 text-center">
                              <button
                                type="button"
                                onClick={() => handleOpenArticlePdf({
                                  article: row.article,
                                  orderId: row.orderId,
                                  orderNo: row.orderNo,
                                  customerName: row.customerName
                                })}
                                className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 hover:bg-rose-100 px-2 py-1 text-[10px] font-bold text-rose-700 cursor-pointer"
                                title={`PDF Preview for ${row.article}`}
                              >
                                <FileText className="w-3 h-3 text-rose-600" />
                                <span>PDF</span>
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </DragScrollDiv>
                </section>
              )}

              {showDeliveredSection && materialReceiptClosingRows.length > 0 && (
                <section className="rounded-2xl border border-violet-200 bg-white shadow-xs overflow-hidden">
                  <div className="px-5 py-3.5 bg-violet-50 border-b border-violet-200 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm sm:text-base font-black text-violet-950">
                        Section 4 — Material Receipt Detail
                      </h3>
                      <p className="text-xs text-violet-800">
                        {formatDate(selectedDate)} &bull; Total Material Qty: <strong className="font-mono">{materialQtyToday.toLocaleString()} Qty</strong> &bull; Excluded from Export &amp; Total Pairs
                      </p>
                    </div>
                  </div>
                  <div className="erp-mobile-only divide-y divide-slate-200">
                    {materialReceiptClosingRows.map(row => (
                      <div key={`m-${row.key}`} className="p-3.5 space-y-1.5 bg-white">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-sm font-black text-slate-900 erp-wrap-text">{row.partyName}</div>
                            <div className="text-xs font-bold text-slate-700 erp-wrap-text">
                              {row.article} &bull; {row.unit}
                            </div>
                            <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                              {formatDate(row.date)} &bull; {row.billNo}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="text-sm font-mono font-black text-violet-700">
                              {row.qty.toLocaleString()} Qty
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  <DragScrollDiv className="erp-desktop-only overflow-x-auto">
                    <table className="w-full min-w-[780px] text-left text-xs border-collapse">
                      <thead className="bg-slate-100 text-slate-700 font-bold uppercase text-[10px] tracking-wider border-b border-slate-200">
                        <tr>
                          <th className="py-3 px-4">Date</th>
                          <th className="py-3 px-4">Bill No</th>
                          <th className="py-3 px-4">Party Name</th>
                          <th className="py-3 px-4">Material / Article</th>
                          <th className="py-3 px-4">Unit / Size</th>
                          <th className="py-3 px-4 text-right">Qty Received</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {materialReceiptClosingRows.map(row => (
                          <tr key={row.key} className="bg-white hover:bg-violet-50/40 transition">
                            <td className="py-3 px-4 font-mono text-slate-700 whitespace-nowrap">{formatDate(row.date)}</td>
                            <td className="py-3 px-4 font-mono text-slate-600 whitespace-nowrap">{row.billNo}</td>
                            <td className="py-3 px-4 font-bold text-slate-900">{row.partyName}</td>
                            <td className="py-3 px-4 font-black text-slate-900">{row.article}</td>
                            <td className="py-3 px-4 text-slate-700">{row.unit}</td>
                            <td className="py-3 px-4 text-right font-mono font-black text-violet-700">
                              {row.qty.toLocaleString()} Qty
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot className="bg-violet-50 font-black text-xs border-t border-violet-200 text-violet-950">
                        <tr>
                          <td className="py-3 px-4" colSpan={5}>TOTAL MATERIAL RECEIPT ({formatDate(selectedDate)})</td>
                          <td className="py-3 px-4 text-right font-mono">{materialQtyToday.toLocaleString()} Qty</td>
                        </tr>
                      </tfoot>
                    </table>
                  </DragScrollDiv>
                </section>
              )}
            </div>
          )}

          <div className="rounded-2xl border-2 border-blue-200 bg-gradient-to-r from-slate-900 via-blue-950 to-slate-900 text-white p-5 sm:p-6 shadow-md">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
              <div>
                <h3 className="text-base sm:text-lg font-black tracking-tight">
                  Closing Report - {formatDate(selectedDate)}
                </h3>
                <p className="text-xs sm:text-sm text-blue-200 font-mono mt-1.5">
                  Total Cutting Received ({cuttingReceivedToday.toLocaleString()}) &minus; Total Delivered ({deliveredToday.toLocaleString()}) &minus; Total Export ({exportOutToday.toLocaleString()}) ={' '}
                  <strong className="text-white text-base">
                    Balance: {closingBalance.toLocaleString()} Pairs
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={handlePrintClosingPdf}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-white text-slate-900 hover:bg-blue-50 px-4 py-2.5 text-xs font-black shadow-sm transition cursor-pointer shrink-0"
              >
                <FileText className="w-4 h-4 text-rose-600" />
                <span>View / Download Closing PDF</span>
              </button>
            </div>
          </div>
        </>
      )}

      {/* ADD CUSTOM MODULE MODAL */}
      {isAddModuleModalOpen && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
          onClick={() => setIsAddModuleModalOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white p-5 sm:p-6 shadow-2xl border border-slate-200"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-base font-black text-slate-900">Add New Module</h3>
              <button
                type="button"
                onClick={() => setIsAddModuleModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveCustomModule} className="space-y-4 pt-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Enter Module Name:
                </label>
                <input
                  type="text"
                  autoFocus
                  value={newModuleName}
                  onChange={e => {
                    setNewModuleName(e.target.value);
                    setModuleFormError('');
                  }}
                  placeholder="e.g. Checking, Packing, Press"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-semibold text-slate-900 focus:border-blue-500 outline-none"
                />
                {moduleFormError && (
                  <p className="text-xs font-bold text-rose-600 mt-1.5">{moduleFormError}</p>
                )}
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsAddModuleModalOpen(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-black text-white cursor-pointer"
                >
                  Save Module
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DELETE CUSTOM MODULE CONFIRM MODAL */}
      {moduleToDelete && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
          onClick={() => setModuleToDelete(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white p-5 sm:p-6 shadow-2xl border border-slate-200"
            onClick={e => e.stopPropagation()}
          >
            <h3 className="text-base font-black text-slate-900">Delete Module?</h3>
            <p className="text-xs text-slate-600 mt-2">
              Are you sure you want to delete custom module <strong className="text-slate-900">&quot;{moduleToDelete.name}&quot;</strong> and its local entries?
            </p>
            <div className="flex items-center justify-end gap-2 pt-4">
              <button
                type="button"
                onClick={() => setModuleToDelete(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteCustomModule}
                className="rounded-xl bg-rose-600 hover:bg-rose-700 px-4 py-2 text-xs font-black text-white cursor-pointer"
              >
                Delete Module
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ADD CUSTOM MODULE ENTRY MODAL */}
      {isAddEntryModalOpen && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto"
          onClick={() => setIsAddEntryModalOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-white p-5 sm:p-6 shadow-2xl border border-slate-200 my-auto"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-base font-black text-slate-900">Custom Module Entry</h3>
              <button
                type="button"
                onClick={() => setIsAddEntryModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveCustomEntry} className="space-y-3.5 pt-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Module *</label>
                  <select
                    value={entryForm.moduleId}
                    onChange={e => setEntryForm(f => ({ ...f, moduleId: e.target.value }))}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold text-slate-900 bg-white outline-none focus:border-blue-500"
                  >
                    {customModules.map(m => (
                      <option key={m.id} value={m.id}>{m.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Date *</label>
                  <input
                    type="date"
                    required
                    value={entryForm.date}
                    onChange={e => setEntryForm(f => ({ ...f, date: e.target.value }))}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono font-bold text-slate-900 outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Worker / Party Name *</label>
                  <input
                    type="text"
                    required
                    value={entryForm.actorName}
                    onChange={e => setEntryForm(f => ({ ...f, actorName: e.target.value }))}
                    placeholder="Worker / Master name"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-900 outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Order (Optional)</label>
                  <select
                    value={entryForm.orderId}
                    onChange={e => {
                      const ordId = e.target.value;
                      const ord = orders.find(o => o.id === ordId);
                      setEntryForm(f => ({
                        ...f,
                        orderId: ordId,
                        article: f.article || ord?.items?.[0]?.title || ''
                      }));
                    }}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-900 bg-white outline-none focus:border-blue-500"
                  >
                    <option value="">-- Direct / No Order --</option>
                    {orders.map(o => (
                      <option key={o.id} value={o.id}>
                        {o.orderNo} — {o.customerName}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Article *</label>
                  <input
                    type="text"
                    required
                    value={entryForm.article}
                    onChange={e => setEntryForm(f => ({ ...f, article: e.target.value }))}
                    placeholder="e.g. PRIDE"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-900 outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Size</label>
                  <input
                    type="text"
                    value={entryForm.size}
                    onChange={e => setEntryForm(f => ({ ...f, size: e.target.value }))}
                    placeholder="10"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-900 outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Pairs *</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={entryForm.pairs}
                    onChange={e => {
                      setEntryForm(f => ({ ...f, pairs: e.target.value }));
                      setEntryFormError('');
                    }}
                    placeholder="0"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono font-bold text-slate-900 outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Note</label>
                <input
                  type="text"
                  value={entryForm.note}
                  onChange={e => setEntryForm(f => ({ ...f, note: e.target.value }))}
                  placeholder="Optional remark..."
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-900 outline-none focus:border-blue-500"
                />
              </div>

              {entryFormError && (
                <p className="text-xs font-bold text-rose-600">{entryFormError}</p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsAddEntryModalOpen(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-teal-700 hover:bg-teal-800 px-4 py-2 text-xs font-black text-white cursor-pointer"
                >
                  Save Entry
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <ActionConfirmModal
        isOpen={Boolean(customEntryToDelete)}
        mode="confirm"
        title="Delete Custom Entry?"
        message={`Are you sure you want to delete "${customEntryToDelete?.label || 'this entry'}"?`}
        confirmText="Yes, Delete"
        onClose={() => setCustomEntryToDelete(null)}
        onConfirm={handleConfirmDeleteCustomEntry}
      />
    </div>
  );
};
