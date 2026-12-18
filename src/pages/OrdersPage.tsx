import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  FileText,
  Search,
  Plus,
  Filter,
  ChevronDown,
  ChevronRight,
  ArrowLeft,
  Scissors,
  Pencil,
  Trash2,
  Building2,
  CheckCircle2,
  Clock,
  RotateCcw,
  Phone,
  MapPin,
  User,
  X,
  ExternalLink,
  PackageCheck,
  Lock,
  MoreVertical,
  Eye,
  ClipboardList,
  Receipt
} from 'lucide-react';
import { DragScrollDiv } from '../hooks/useDragToScroll';
import { useFactory } from '../context/FactoryContext';
import { formatCurrency, formatDate, getOrderStatusBadge, isOrderClosedStatus, isOrderInactiveStatus, safeStringCompare } from '../utils/factoryFormatters';
import { CustomerOrder, CompanyOrderStats, OrderCompany, CuttingEntry } from '../types/factory';
import { OrderDetailPage } from './OrderDetailPage';
import { AdminDeleteCodeModal } from '../components/common/AdminDeleteCodeModal';
import { BulkDeleteBar } from '../components/common/BulkDeleteControls';
import { ActionConfirmModal } from '../components/common/ActionConfirmModal';
import { ForceCloseOrderModal } from '../components/orders/ForceCloseOrderModal';
import { useSubmitLock } from '../utils/formHelpers';
import { getOrderDeliveryBreakdown, normalizeSizeKey, isReturnInwardEntry } from '../utils/deliveryCalculations';
import { computeOrderBillSummary, doesBillBelongToOrder } from '../utils/orderBillCalculations';
import { isNonStockLedgerEntryName } from '../utils/stockFilters';
import { CompanyActiveOrdersPreviewModal } from '../components/orders/CompanyActiveOrdersPreviewModal';

interface OrdersPageProps {
  initialCompanyName?: string;
  onOpenCreateOrder: (initialCustomer?: string) => void;
  onEditOrder?: (order: CustomerOrder) => void;
  onOpenCuttingForOrder: (orderId: string, itemId?: string) => void;
  onOpenInvoiceForOrder?: (orderId: string) => void;
}

interface OrderSizeRow {
  article: string;
  size: string;
  ordered: number;
}

const normalizeKey = (v: string | undefined | null) => (v || '').trim().toLowerCase();

const extractOrderSizeRows = (order: CustomerOrder): OrderSizeRow[] => {
  const rows: OrderSizeRow[] = [];
  (order.items || []).forEach(item => {
    const article = (item.title || item.gloveType || item.article || 'Glove Article').trim();
    const origQty = Number(item.originalQty) || Number(item.totalPairs) || Number(item.qty) || 0;
    if ((article.includes('Size Matrix') || article.includes('/ Matrix')) && origQty <= 0) {
      return;
    }

    if (item.customSizes && item.customSizes.length > 0) {
      const validCustom = item.customSizes.filter(
        cs => Number(cs.quantity) > 0 || (cs.size && cs.size.trim().length > 0)
      );
      if (validCustom.length > 0) {
        validCustom.forEach(cs => {
          rows.push({
            article,
            size: cs.size?.trim() || 'Standard',
            ordered: Number(cs.quantity) || 0
          });
        });
        return;
      }
    }

    if (item.size) {
      const rawSize = item.size.trim();
      const cleanSize =
        rawSize === '10000' || rawSize === '10,000' || rawSize === String(origQty)
          ? '10'
          : rawSize;
      rows.push({ article, size: cleanSize || 'Standard', ordered: origQty });
      return;
    }

    const szEntries = Object.entries(item.sizes || {}).filter(([, q]) => Number(q) > 0);
    if (szEntries.length > 0) {
      szEntries.forEach(([s, q]) => {
        rows.push({ article, size: s.toUpperCase(), ordered: Number(q) || 0 });
      });
      return;
    }

    rows.push({ article, size: 'Standard', ordered: origQty });
  });
  return rows;
};

export const OrdersPage: React.FC<OrdersPageProps> = ({
  initialCompanyName,
  onOpenCreateOrder,
  onEditOrder,
  onOpenCuttingForOrder,
  onOpenInvoiceForOrder
}) => {
  const {
    orders,
    cuttings = [],
    cuttingEntries,
    cuttingTransactions = [],
    deliveryHistory,
    stitchingHistory,
    stitchingOrders,
    stockLedger,
    extraCuttingTransfers,
    cuttingStockTransfers = [],
    balanceTransfers = [],
    exportBills = [],
    extraCuttingSales = [],
    deletedCuttingIdsList = [],
    deletedDeliveryIdsList = [],
    getCompanyStats,
    upsertOrderCompany,
    updateCompanyAndSyncOrders,
    toggleCompanyComplete,
    deleteOrderCompany,
    deleteCustomerOrder,
    closeCustomerOrder,
    forceCloseCustomerOrder,
    reopenCustomerOrder,
    selectedOrderId,
    setSelectedOrderId,
    selectedCompanyName,
    setSelectedCompanyName,
    setSelectedExportBillId,
    activeModule,
    setActiveModule,
    showToast,
    currentUser,
    canDeleteRecords,
    settings,
    orderDispatchHistory = [],
    getOrderDerivedMetrics
  } = useFactory();

  const canReopenClosedOrder = !currentUser || currentUser.role === 'admin';

  // Dual View Mode: Default is 'by_companies' (2-Column Company Cards); can toggle to 'all_orders'
  const [ordersViewMode, setOrdersViewMode] = useState<'all_orders' | 'by_companies'>('by_companies');
  const [allOrdersSearch, setAllOrdersSearch] = useState('');
  const [allOrdersFilterTab, setAllOrdersFilterTab] = useState<'all' | 'active' | 'completed'>('all');
  const [showAllOrdersList, setShowAllOrdersList] = useState(false);

  // Step 1 & 2 search / filters
  const [companySearch, setCompanySearch] = useState('');
  const [companyFilterTab, setCompanyFilterTab] = useState<'all' | 'active' | 'completed'>('all');
  const [, setIsCompanyListFullScreen] = useState(false);

  const [orderSearch, setOrderSearch] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] = useState<string>('all');
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
  const [orderToDelete, setOrderToDelete] = useState<CustomerOrder | null>(null);
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);
  const [isBulkOrderDeleteOpen, setIsBulkOrderDeleteOpen] = useState(false);
  const [pendingCloseOrder, setPendingCloseOrder] = useState<CustomerOrder | null>(null);
  const [forceCloseSummary, setForceCloseSummary] = useState<{
    order: CustomerOrder;
    orderedPairs: number;
    cuttingReceivedPairs: number;
    deliveredPairs: number;
    billedPairs: number;
    cuttingStockPairs: number;
    isCuttingDone: boolean;
    isDeliveredDone: boolean;
    isBillDone: boolean;
  } | null>(null);
  const [pendingReopenOrder, setPendingReopenOrder] = useState<CustomerOrder | null>(null);
  const { isLocked: isClosingOrder, runWithLock: runWithCloseLock } = useSubmitLock(2000);
  const [openOrderMenu, setOpenOrderMenu] = useState<{
    order: CustomerOrder;
    top?: number;
    bottom?: number;
    right: number;
  } | null>(null);
  const orderMenuRef = useRef<HTMLDivElement | null>(null);

  // Company Delete confirmation state
  const [companyToDelete, setCompanyToDelete] = useState<CompanyOrderStats | null>(null);

  // Add / Edit Company Modals
  const [isAddCompanyOpen, setIsAddCompanyOpen] = useState(false);
  const [isCompanyActivePreviewOpen, setIsCompanyActivePreviewOpen] = useState(false);
  const [isAllCompaniesReportOpen, setIsAllCompaniesReportOpen] = useState(false);
  const [addCompanyForm, setAddCompanyForm] = useState({
    name: '',
    contactPerson: '',
    phone: '',
    address: '',
    notes: ''
  });
  const { isLocked: isSavingAddCompany, runWithLock: runWithAddCompanyLock } = useSubmitLock(2000);

  const [editingCompany, setEditingCompany] = useState<OrderCompany | null>(null);
  const [editCompanyForm, setEditCompanyForm] = useState({
    name: '',
    contactPerson: '',
    phone: '',
    address: '',
    notes: ''
  });
  const { isLocked: isSavingEditCompany, runWithLock: runWithEditCompanyLock } = useSubmitLock(2000);

  // Close 3-dots dropdown menu on outside click, Escape, or page scroll
  useEffect(() => {
    if (!openOrderMenu) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (orderMenuRef.current && orderMenuRef.current.contains(e.target as Node)) return;
      setOpenOrderMenu(null);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenOrderMenu(null);
    };
    const handleScrollClose = () => setOpenOrderMenu(null);

    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleScrollClose, { passive: true, capture: true });
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleScrollClose, true);
    };
  }, [openOrderMenu]);

  // Sync initialCompanyName prop if provided
  useEffect(() => {
    if (initialCompanyName && !selectedCompanyName) {
      setSelectedCompanyName(initialCompanyName);
      setOrdersViewMode('by_companies');
    }
  }, [initialCompanyName, selectedCompanyName, setSelectedCompanyName]);

  // Listen for sidebar reset event -> go back to Default View (All Orders Mixed)
  useEffect(() => {
    const handleReset = () => {
      setOrdersViewMode('all_orders');
      setExpandedOrderId(null);
      setOrderSearch('');
      setOrderStatusFilter('all');
      setAllOrdersSearch('');
      setAllOrdersFilterTab('all');
      setOpenOrderMenu(null);
    };
    window.addEventListener('factory:reset-orders-view', handleReset);
    return () => window.removeEventListener('factory:reset-orders-view', handleReset);
  }, []);

  useEffect(() => {
    const isDetailOpen = Boolean(selectedOrderId && (activeModule === 'order_detail' || activeModule === 'orders'));
    window.dispatchEvent(
      new CustomEvent('factory:auto-shrink-sidebar', {
        detail: { collapsed: isDetailOpen }
      })
    );
    return () => {
      window.dispatchEvent(
        new CustomEvent('factory:auto-shrink-sidebar', {
          detail: { collapsed: false }
        })
      );
    };
  }, [selectedOrderId, activeModule]);

  // Helper: Live deduplicated cutting entries per order (Single Source of Truth)
  const liveCuttingByOrderId = useMemo(() => {
    const map = new Map<string, CuttingEntry[]>();
    const seenIds = new Set<string>();
    const deletedSet = new Set(deletedCuttingIdsList);

    (cuttingEntries || []).forEach(entry => {
      if (entry.isDeleted || entry.isDirectStock || entry.hideInOrder || deletedSet.has(entry.id)) return;
      if (seenIds.has(entry.id)) return;
      seenIds.add(entry.id);

      const entryCustNorm = (entry.customerName || '').trim().toLowerCase();
      if (!entry.orderId && !entry.orderNo) return;
      if (entryCustNorm.includes('no order') || entryCustNorm.includes('direct to stock') || entryCustNorm.includes('direct stock')) return;

      const matchedOrder =
        (entry.orderId ? orders.find(o => o.id === entry.orderId) : undefined) ||
        (!entry.orderId && entry.orderNo
          ? orders.find(o => o.orderNo === entry.orderNo && (!entryCustNorm || o.customerName.trim().toLowerCase() === entryCustNorm))
          : undefined);

      if (!matchedOrder) return;
      const list = map.get(matchedOrder.id) || [];
      list.push(entry);
      map.set(matchedOrder.id, list);
    });

    return map;
  }, [cuttingEntries, orders, deletedCuttingIdsList]);

  const deletedDeliveryIdSet = useMemo(() => new Set(deletedDeliveryIdsList), [deletedDeliveryIdsList]);
  const deletedCuttingIdSet = useMemo(() => new Set(deletedCuttingIdsList), [deletedCuttingIdsList]);

  // Single Source of Truth: deduplicated Net Delivered (Gross Delivered - Return Inward) per order
  const deliveryBreakdownByOrderId = useMemo(() => {
    const map = new Map<string, ReturnType<typeof getOrderDeliveryBreakdown>>();
    orders.forEach(order => {
      map.set(
        order.id,
        getOrderDeliveryBreakdown({
          order,
          deliveryHistory,
          orderDispatchHistory,
          deletedDeliveryIds: deletedDeliveryIdSet,
          exportBills
        })
      );
    });
    return map;
  }, [deliveryHistory, orderDispatchHistory, exportBills, orders, deletedDeliveryIdSet]);

  const liveDeliveriesByOrderId = useMemo(() => {
    const map = new Map<string, number>();
    deliveryBreakdownByOrderId.forEach((bd, ordId) => {
      map.set(ordId, bd.netDeliveredPairs);
    });
    return map;
  }, [deliveryBreakdownByOrderId]);

  // Compute live summary metrics for a single order (Zero double counting)
  // Exact Formulas:
  // Remaining = Total Order Qty - Total Cutting Received (negative when Cutting > Order)
  // Stock Received = Stitching / non-cutting Stock ONLY (0 if none; NEVER copies cutting)
  // Pending = Total Order Qty - Dispatched
  const getOrderLiveMetrics = (order: CustomerOrder) => {
    const derived = getOrderDerivedMetrics?.(order) ?? null;
    const totalOriginal = derived
      ? derived.orderedQty
      : Number(order.originalTotalPairs) || Number(order.totalPairs) || Number(order.totalQty) || 0;
    const entries = liveCuttingByOrderId.get(order.id) || [];

    let rawGiven = 0;
    let totalReceive = 0;
    let returnedCutting = 0;
    const seen = new Set<string>();
    const cuttingRefIds = new Set<string>();
    entries.forEach(e => {
      if (seen.has(e.id)) return;
      seen.add(e.id);
      cuttingRefIds.add(e.id);
      const qty = Math.abs(Number(e.pairs ?? e.totalQty ?? 0));
      if (e.type === 'GIVE') rawGiven += qty;
      else if (e.type === 'RECEIVE') {
        totalReceive += qty;
      } else if (e.type === 'RETURN') {
        returnedCutting += qty;
      }
    });

    const transferredOutTotal = (extraCuttingTransfers || [])
      .filter(t => t.sourceOrderId === order.id)
      .reduce((s, t) => s + (Number((t as any).qty ?? (t as any).transferQty) || 0), 0);
    const cuttingStockOutTotal = (cuttingStockTransfers || [])
      .filter(t => t.sourceOrderId === order.id)
      .reduce((s, t) => s + (Number(t.qty) || 0), 0);
    const rawCuttingReceived = totalReceive - returnedCutting;
    const cuttingReceived = derived
      ? derived.cuttingReceived
      : Math.max(0, rawCuttingReceived - transferredOutTotal - cuttingStockOutTotal);
    const cuttingGiven = rawGiven > 0 ? rawGiven : cuttingReceived;
    // Counted Cutting caps at Total Order Quantity; Balance >= 0; Extra Cutting = excess pairs
    const cuttingRemaining = Math.max(0, totalOriginal - cuttingReceived);
    const rawExtraCutting = Math.max(0, cuttingReceived - totalOriginal);

    // Stock Received: strictly from Stitching / non-cutting Stock IN (never copies cutting)
    const custNorm = (order.customerName || '').trim().toLowerCase();
    const matchesOrderLoose = (rec: { orderId?: string; customerOrderId?: string; orderNo?: string; customerName?: string }) => {
      if (rec.orderId) return rec.orderId === order.id;
      if (rec.customerOrderId) return rec.customerOrderId === order.id;
      if (!order.orderNo || rec.orderNo !== order.orderNo) return false;
      if (rec.customerName && custNorm && rec.customerName.trim().toLowerCase() !== custNorm) return false;
      return true;
    };

    const stitchHistReceive = (stitchingHistory || [])
      .filter(h => matchesOrderLoose(h) && h.type === 'RECEIVE')
      .reduce((sum, h) => sum + (Number(h.quantity) || 0), 0);
    const stitchOrderReceive = (stitchingOrders || [])
      .filter(so => matchesOrderLoose(so))
      .reduce((sum, so) => sum + (Number(so.receivedQuantity) || 0), 0);
    const nonCuttingStockIn = (stockLedger || [])
      .filter(s => {
        if ((s as any).isDeleted) return false;
        const match = matchesOrderLoose(s);
        if (!match || s.type !== 'in') return false;
        if (s.id.startsWith('stk-') || (s.referenceId && cuttingRefIds.has(s.referenceId))) return false;
        if ((s.notes || '').toLowerCase().includes('cutting')) return false;
        return true;
      })
      .reduce((sum, s) => sum + (Number(s.qty) || 0), 0);
    const stockReceived = (stitchHistReceive > 0 ? stitchHistReceive : stitchOrderReceive) + nonCuttingStockIn;

    const dispatched = derived ? derived.delivered : (liveDeliveriesByOrderId.get(order.id) || 0);
    const inStock = Math.max(0, stockReceived - dispatched);
    const remaining = Math.max(0, totalOriginal - dispatched);

    // Per-(Article, Size) check for Yellow (Cutting Done) vs Green (Order Complete)
    const sizeRows = extractOrderSizeRows(order);
    const normSz = (s: string) => (s || '').trim().toLowerCase().replace(/^size\s*/i, '');
    const cutByArtSz = new Map<string, number>();
    const seenCutIds = new Set<string>();
    entries.forEach(e => {
      if (seenCutIds.has(e.id)) return;
      seenCutIds.add(e.id);
      const artK = normalizeKey(e.articleTitle || e.article || 'Glove Article');
      const szK = normSz(e.sizeName || e.size || 'Standard') || 'standard';
      const key = `${artK}___${szK}`;
      const q = Math.abs(Number(e.pairs ?? e.totalQty ?? 0));
      if (e.type === 'RECEIVE') cutByArtSz.set(key, (cutByArtSz.get(key) || 0) + q);
      else if (e.type === 'RETURN') cutByArtSz.set(key, (cutByArtSz.get(key) || 0) - q);
    });

    const orderBreakdown = deliveryBreakdownByOrderId.get(order.id);
    const delByArtSz = new Map<string, number>();
    if (orderBreakdown) {
      orderBreakdown.deliveredByArtSize.forEach((v, k) => delByArtSz.set(k, v));
      orderBreakdown.unspecifiedSizeByArticle.forEach((v, artK) => {
        delByArtSz.set(`${artK}___standard`, (delByArtSz.get(`${artK}___standard`) || 0) + v);
      });
    }

    const concreteRows = sizeRows.filter(sr => sr.ordered > 0);
    const allSizesCuttingDone =
      concreteRows.length > 0
        ? concreteRows.every(sr => {
            const artK = normalizeKey(sr.article);
            const szK = normSz(sr.size) || 'standard';
            const sameArtCount = concreteRows.filter(r => normalizeKey(r.article) === artK).length;
            const exactCut = cutByArtSz.get(`${artK}___${szK}`) || 0;
            const fallbackCut = sameArtCount === 1 ? (cutByArtSz.get(`${artK}___standard`) || cutByArtSz.get(`${artK}___-`) || 0) : 0;
            return exactCut + fallbackCut >= sr.ordered;
          })
        : cuttingReceived >= totalOriginal;

    const allSizesDeliveredDone =
      concreteRows.length > 0
        ? concreteRows.every(sr => {
            const artK = normalizeKey(sr.article);
            const szK = normSz(sr.size) || 'standard';
            const sameArtCount = concreteRows.filter(r => normalizeKey(r.article) === artK).length;
            const exactDel = delByArtSz.get(`${artK}___${szK}`) || 0;
            const fallbackDel = sameArtCount === 1 ? (delByArtSz.get(`${artK}___standard`) || delByArtSz.get(`${artK}___-`) || 0) : 0;
            return exactDel + fallbackDel >= sr.ordered;
          })
        : dispatched >= totalOriginal;

    const extraDeliveredTotal =
      concreteRows.length > 0
        ? concreteRows.reduce((sum, sr) => {
            const artK = normalizeKey(sr.article);
            const szK = normSz(sr.size) || 'standard';
            const sameArtCount = concreteRows.filter(r => normalizeKey(r.article) === artK).length;
            const exactDel = delByArtSz.get(`${artK}___${szK}`) || 0;
            const fallbackDel = sameArtCount === 1 ? (delByArtSz.get(`${artK}___standard`) || delByArtSz.get(`${artK}___-`) || 0) : 0;
            return sum + Math.max(0, exactDel + fallbackDel - sr.ordered);
          }, 0)
        : Math.max(0, dispatched - totalOriginal);

    const soldOutTotal = (extraCuttingSales || [])
      .filter(s => s.sourceOrderId === order.id)
      .reduce((sum, s) => sum + (Number(s.qty) || 0), 0);

    const netExtraCutting = derived
      ? derived.sizeRows.reduce((sum, sr) => sum + (Number(sr.extraCutting) || 0), 0)
      : Math.max(0, rawExtraCutting - extraDeliveredTotal - transferredOutTotal - soldOutTotal);

    const isCuttingDone = totalOriginal > 0 && cuttingReceived >= totalOriginal && allSizesCuttingDone;
    const isDeliveredDone = totalOriginal > 0 && dispatched >= totalOriginal && allSizesDeliveredDone;
    const isClosed = isOrderClosedStatus(order.status);
    // Extra cutting alone NEVER makes row green; both Delivered >= Ordered AND Cutting Received >= Ordered required
    const rowStage: 'closed' | 'completed' | 'cutting_done' | 'normal' = isClosed
      ? 'closed'
      : isDeliveredDone && isCuttingDone
        ? 'completed'
        : isCuttingDone
          ? 'cutting_done'
          : 'normal';

    return {
      totalOriginal,
      cuttingGiven,
      cuttingReceived,
      cuttingRemaining,
      extraCutting: netExtraCutting,
      stockReceived,
      inStock,
      dispatched,
      remaining,
      remainingToSend: totalOriginal - dispatched,
      entries,
      isCuttingDone,
      isDeliveredDone,
      allSizesCuttingDone,
      allSizesDeliveredDone,
      rowStage
    };
  };

  // 4-Step Order Workflow Status (Cutting / Delivery / Bill / Stock Transfer to Other)
  const getOrderWorkflowStatus = (ord: CustomerOrder, live: ReturnType<typeof getOrderLiveMetrics>) => {
    const isCuttingDone = live.isCuttingDone;
    const isDeliveredDone = live.isDeliveredDone;
    const linkedBills = (exportBills || []).filter(
      b => !b.isCancelled && doesBillBelongToOrder(b, ord)
    );
    const isBillDone = linkedBills.length > 0;
    const billNos = linkedBills.map(b => b.billNo).filter(Boolean).join(', ');

    const extraOut = (extraCuttingTransfers || []).filter(t => t.sourceOrderId === ord.id);
    const balOut = (balanceTransfers || []).filter(t => t.sourceOrderId === ord.id);
    const isStockTransferDone = extraOut.length + balOut.length > 0;
    const transferPairs =
      extraOut.reduce((s, t) => s + (Number((t as any).qty ?? (t as any).transferQty) || 0), 0) +
      balOut.reduce((s, t) => s + (Number(t.qty) || 0), 0);
    const targetOrderLabels = Array.from(
      new Set(
        [...extraOut.map(t => t.targetOrderNo), ...balOut.map(t => t.targetOrderNo)]
          .filter(Boolean)
          .map(no => `Order ${no}`)
      )
    ).join(', ');

    const canClose = isCuttingDone && isDeliveredDone && isBillDone;
    return {
      isCuttingDone,
      isDeliveredDone,
      isBillDone,
      billNos,
      isStockTransferDone,
      transferPairs,
      targetOrderLabels,
      canClose
    };
  };

  const handleRequestCloseOrder = (ord: CustomerOrder) => {
    const live = getOrderLiveMetrics(ord);
    const wf = getOrderWorkflowStatus(ord, live);
    if (!wf.canClose) {
      const linkedBills = (exportBills || []).filter(
        b => !b.isCancelled && doesBillBelongToOrder(b, ord)
      );
      const validOrderItems = (ord.items || []).filter(i => (Number(i.originalQty) || Number(i.totalPairs) || Number(i.qty) || 0) >= 0);
      const sizeCatalog = extractOrderSizeRows(ord).map(r => ({
        article: r.article,
        size: r.size,
        ordered: r.ordered,
        delivered: 0
      }));
      const billSummary = computeOrderBillSummary({
        orderExportBills: linkedBills,
        sizeCatalog,
        validOrderItems,
        totalOriginalPairs: live.totalOriginal,
        totalDeliveredPairs: live.dispatched
      });
      setForceCloseSummary({
        order: ord,
        orderedPairs: live.totalOriginal,
        cuttingReceivedPairs: live.cuttingReceived,
        deliveredPairs: live.dispatched,
        billedPairs: billSummary.billedPairs,
        cuttingStockPairs: Math.max(0, live.cuttingReceived - live.dispatched),
        isCuttingDone: wf.isCuttingDone,
        isDeliveredDone: wf.isDeliveredDone,
        isBillDone: wf.isBillDone
      });
      return;
    }
    setPendingCloseOrder(ord);
  };

  const renderOrder4Chips = (
    ord: CustomerOrder,
    live: ReturnType<typeof getOrderLiveMetrics>,
    isDarkBg = false
  ) => {
    const wf = getOrderWorkflowStatus(ord, live);
    const pendingCls = isDarkBg
      ? 'bg-slate-800 text-slate-300 border-slate-700'
      : 'bg-slate-100 text-slate-500 border-slate-200';
    return (
      <div className="flex flex-col items-start gap-1">
        <span
          className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-bold leading-tight whitespace-nowrap ${
            wf.isCuttingDone
              ? 'bg-amber-100 text-amber-900 border-amber-300'
              : pendingCls
          }`}
        >
          {wf.isCuttingDone ? 'Cutting Done' : 'Cutting Pending'}
        </span>
        <span
          className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-bold leading-tight whitespace-nowrap ${
            wf.isDeliveredDone
              ? 'bg-blue-100 text-blue-900 border-blue-300'
              : pendingCls
          }`}
        >
          {wf.isDeliveredDone
            ? `Delivery Done (${live.dispatched.toLocaleString()} / ${live.totalOriginal.toLocaleString()})`
            : 'Delivery Pending'}
        </span>
        <span
          className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-bold leading-tight whitespace-nowrap ${
            wf.isBillDone
              ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
              : pendingCls
          }`}
        >
          {wf.isBillDone ? `Bill Done (${wf.billNos})` : 'Bill Pending'}
        </span>
        <span
          className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-bold leading-tight whitespace-nowrap ${
            wf.isStockTransferDone
              ? 'bg-indigo-100 text-indigo-900 border-indigo-300'
              : pendingCls
          }`}
        >
          {wf.isStockTransferDone
            ? `Stock Transfer to Other (${wf.transferPairs.toLocaleString()} -> ${wf.targetOrderLabels || 'Other'})`
            : 'Stock Transfer Pending'}
        </span>
      </div>
    );
  };

  // Companies stats enriched with live Active Stock Ban Gaya / Rehta Hai & Order counts
  const allCompanyStats = useMemo(() => {
    const stats = getCompanyStats();
    return stats.map((comp: CompanyOrderStats) => {
      let companyCuttingReceived = 0;
      let companyDispatched = 0;
      let activeStockBanGaya = 0;

      comp.allOrders.forEach(ord => {
        const m = getOrderLiveMetrics(ord);
        companyCuttingReceived += m.cuttingReceived;
        companyDispatched += m.dispatched;
        if (!isOrderInactiveStatus(ord.status)) {
          activeStockBanGaya += m.cuttingReceived;
        }
      });

      const companyInStock = Math.max(0, companyCuttingReceived - companyDispatched);
      const activeStockRehtaHai = Math.max(0, comp.activeOrderedPairs - activeStockBanGaya);
      const activeOrderNosText =
        comp.activeOrders
          .map(o => o.orderNo || o.poNo || '')
          .filter(Boolean)
          .join(', ') || 'None';
      const derivedActiveCount = Math.max(0, comp.totalOrdersCount - comp.completedOrdersCount);

      return {
        ...comp,
        companyCuttingReceived,
        companyInStock,
        activeStockBanGaya,
        activeStockRehtaHai,
        activeOrderNosText,
        derivedActiveCount
      };
    });
  }, [getCompanyStats, exportBills, liveCuttingByOrderId, liveDeliveriesByOrderId, stitchingHistory, stitchingOrders, stockLedger]);

  // Filtered companies (supports searching by Company Name, Order No, or Export Bill No)
  const filteredCompanies = useMemo(() => {
    const q = companySearch.trim().toLowerCase();
    return allCompanyStats.filter(comp => {
      if (companyFilterTab === 'active' && comp.isCompleted) return false;
      if (companyFilterTab === 'completed' && !comp.isCompleted) return false;
      if (!q) return true;

      const matchName = comp.name.toLowerCase().includes(q);
      const matchContact = comp.company.contactPerson?.toLowerCase().includes(q);
      const matchPhone = comp.company.phone?.toLowerCase().includes(q);
      const matchOrderNo = comp.allOrders.some(
        o =>
          o.orderNo?.toLowerCase().includes(q) ||
          o.items?.some(i => i.title?.toLowerCase().includes(q) || i.gloveType?.toLowerCase().includes(q))
      );
      const matchExportBill = (comp.exportBills || []).some(
        b =>
          b.billNo?.toLowerCase().includes(q) ||
          b.orderNo?.toLowerCase().includes(q) ||
          b.description?.toLowerCase().includes(q) ||
          b.items?.some(it => it.article?.toLowerCase().includes(q))
      );
      return matchName || matchContact || matchPhone || matchOrderNo || matchExportBill;
    });
  }, [allCompanyStats, companyFilterTab, companySearch]);

  // Matching orders quick-results when searching by Order No on Step 1
  const matchingOrdersFromSearch = useMemo(() => {
    const q = companySearch.trim().toLowerCase();
    if (!q) return [];
    return orders.filter(
      o =>
        o.orderNo?.toLowerCase().includes(q) ||
        o.items?.some(i => i.title?.toLowerCase().includes(q) || i.gloveType?.toLowerCase().includes(q))
    );
  }, [orders, companySearch]);

  // Order Completion Helper: Closed / Completed / Delivered orders go to bottom; Active/Cutting-Done/Pending stay on top
  const isOrderDone = (ord: CustomerOrder, live?: ReturnType<typeof getOrderLiveMetrics>) => {
    const metrics = live || getOrderLiveMetrics(ord);
    return isOrderInactiveStatus(ord.status) || metrics.rowStage === 'closed' || metrics.rowStage === 'completed';
  };

  // Mixed All Orders sorted: Active on TOP, Completed next, Closed strictly at VERY BOTTOM
  const sortedAllOrders = useMemo(() => {
    return [...orders].sort((a, b) => {
      const aClosed = isOrderClosedStatus(a.status) ? 1 : 0;
      const bClosed = isOrderClosedStatus(b.status) ? 1 : 0;
      if (aClosed !== bClosed) return aClosed - bClosed;
      const aDone = isOrderDone(a) ? 1 : 0;
      const bDone = isOrderDone(b) ? 1 : 0;
      if (aDone !== bDone) return aDone - bDone;
      const dateCmp = safeStringCompare(b.orderDate || b.createdAt, a.orderDate || a.createdAt);
      if (dateCmp !== 0) return dateCmp;
      const createdCmp = safeStringCompare(b.createdAt, a.createdAt);
      if (createdCmp !== 0) return createdCmp;
      return safeStringCompare(b.orderNo, a.orderNo);
    });
  }, [orders, liveCuttingByOrderId, liveDeliveriesByOrderId, stitchingHistory, stitchingOrders, stockLedger, extraCuttingTransfers, cuttingStockTransfers]);

  const activeOrdersTotalCount = useMemo(
    () => sortedAllOrders.filter(o => !isOrderDone(o)).length,
    [sortedAllOrders]
  );

  const closedOrdersTotalCount = useMemo(
    () => sortedAllOrders.filter(o => isOrderClosedStatus(o.status)).length,
    [sortedAllOrders]
  );

  const allCompaniesActiveOrdersSorted = useMemo(() => {
    return [...orders]
      .filter(o => !isOrderInactiveStatus(o.status))
      .sort((a, b) => {
        const compCmp = String(a.customerName || '').localeCompare(String(b.customerName || ''), undefined, {
          sensitivity: 'base'
        });
        if (compCmp !== 0) return compCmp;
        const dateCmp = safeStringCompare(b.orderDate || b.createdAt, a.orderDate || a.createdAt);
        if (dateCmp !== 0) return dateCmp;
        const createdCmp = safeStringCompare(b.createdAt, a.createdAt);
        if (createdCmp !== 0) return createdCmp;
        return safeStringCompare(b.orderNo, a.orderNo);
      });
  }, [orders]);

  const filteredAllOrders = useMemo(() => {
    const q = allOrdersSearch.trim().toLowerCase();
    return sortedAllOrders.filter(ord => {
      const done = isOrderDone(ord);
      if (allOrdersFilterTab === 'active' && done) return false;
      if (allOrdersFilterTab === 'completed' && !done) return false;
      if (!q) return true;
      const matchOrderNo = ord.orderNo?.toLowerCase().includes(q);
      const matchCompany = ord.customerName?.toLowerCase().includes(q);
      const matchArticles = ord.items?.some(
        i =>
          i.title?.toLowerCase().includes(q) ||
          i.gloveType?.toLowerCase().includes(q) ||
          i.article?.toLowerCase().includes(q)
      );
      return matchOrderNo || matchCompany || matchArticles;
    });
  }, [sortedAllOrders, allOrdersSearch, allOrdersFilterTab]);

  // Aggregate KPI totals (ACTIVE ONLY — Closed and Completed orders automatically excluded)
  const totalCompaniesCount = allCompanyStats.length;
  const activeCompaniesCount = allCompanyStats.filter(c => !c.isCompleted).length;
  const grandTotalPairs = allCompanyStats.reduce((s, c) => s + (c.activeOrderedPairs || 0), 0);
  const grandDispatchedPairs = allCompanyStats.reduce((s, c) => s + (c.activeDeliveredPairs || 0), 0);
  const grandPendingPairs = Math.max(0, grandTotalPairs - grandDispatchedPairs);

  // Handlers for navigation
  const handleSelectCompany = (name: string) => {
    setSelectedOrderId(null);
    setSelectedCompanyName(name);
    setOrdersViewMode('by_companies');
    setIsCompanyListFullScreen(false);
    setExpandedOrderId(null);
    setOrderSearch('');
    setOrderStatusFilter('all');
    if (activeModule !== 'orders') setActiveModule('orders');
  };

  const handleOpenFullOrder = (order: CustomerOrder) => {
    setSelectedCompanyName(order.customerName);
    setSelectedOrderId(order.id);
    setActiveModule('order_detail');
  };

  const handleBackToCompanies = () => {
    setSelectedOrderId(null);
    setSelectedCompanyName(null);
    setIsCompanyListFullScreen(false);
    setOrdersViewMode('by_companies');
    setExpandedOrderId(null);
    setActiveModule('orders');
  };

  const handleBackToAllOrders = () => {
    setSelectedOrderId(null);
    setSelectedCompanyName(null);
    setIsCompanyListFullScreen(false);
    setOrdersViewMode('all_orders');
    setExpandedOrderId(null);
    setActiveModule('orders');
  };

  const handleBackToCompanyOrders = () => {
    setSelectedOrderId(null);
    setActiveModule('orders');
  };

  // Company Add / Edit Handlers
  const handleSaveAddCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addCompanyForm.name.trim()) return;
    await runWithAddCompanyLock(async () => {
      try {
        await upsertOrderCompany({
          name: addCompanyForm.name.trim(),
          contactPerson: addCompanyForm.contactPerson.trim(),
          phone: addCompanyForm.phone.trim(),
          address: addCompanyForm.address.trim(),
          notes: addCompanyForm.notes.trim(),
          ledgerScope: 'export',
          status: 'active',
          isCompleted: false
        });
        setIsAddCompanyOpen(false);
        setAddCompanyForm({ name: '', contactPerson: '', phone: '', address: '', notes: '' });
      } catch (err) {
        console.error('Failed to add company:', err);
      }
    });
  };

  const handleOpenEditCompany = (comp: OrderCompany) => {
    setEditingCompany(comp);
    setEditCompanyForm({
      name: comp.name || '',
      contactPerson: comp.contactPerson || '',
      phone: comp.phone || '',
      address: comp.address || '',
      notes: comp.notes || ''
    });
  };

  const handleSaveEditCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCompany || !editCompanyForm.name.trim()) return;
    await runWithEditCompanyLock(async () => {
      try {
        const oldName = editingCompany.name;
        const newName = editCompanyForm.name.trim();
        await updateCompanyAndSyncOrders(oldName, {
          name: newName,
          contactPerson: editCompanyForm.contactPerson.trim(),
          phone: editCompanyForm.phone.trim(),
          address: editCompanyForm.address.trim(),
          notes: editCompanyForm.notes.trim()
        });
        if (selectedCompanyName && normalizeKey(selectedCompanyName) === normalizeKey(oldName)) {
          setSelectedCompanyName(newName);
        }
        setEditingCompany(null);
      } catch (err) {
        console.error('Failed to update company:', err);
      }
    });
  };

  const handleConfirmDeleteOrder = async (reason?: string) => {
    if (!orderToDelete) return;
    await deleteCustomerOrder(orderToDelete.id, { reason });
    if (expandedOrderId === orderToDelete.id) setExpandedOrderId(null);
    setOrderToDelete(null);
  };

  const handleRequestDeleteCompany = (comp: CompanyOrderStats) => {
    setCompanyToDelete(comp);
  };

  const handleConfirmDeleteCompany = async (reason?: string) => {
    if (!companyToDelete) return;
    const ordersCount = companyToDelete.totalOrdersCount;
    const targetName = companyToDelete.name;
    await deleteOrderCompany(targetName, ordersCount > 0, { reason });
    if (selectedCompanyName && normalizeKey(selectedCompanyName) === normalizeKey(targetName)) {
      setSelectedCompanyName(null);
    }
    setCompanyToDelete(null);
  };

  const sharedDeleteModalsJSX = (
    <>
      <AdminDeleteCodeModal
        isOpen={Boolean(orderToDelete)}
        title="Delete Customer Order?"
        itemLabel={orderToDelete ? `Order #${orderToDelete.orderNo} (${orderToDelete.customerName})` : ''}
        description={
          orderToDelete
            ? `This order and its linked cutting, stitching, and delivery entries (${(orderToDelete.totalPairs || orderToDelete.totalQty || 0).toLocaleString()} pairs) will be archived safely in Recycle Bin.`
            : undefined
        }
        confirmButtonLabel="Delete Order"
        onClose={() => setOrderToDelete(null)}
        onConfirm={handleConfirmDeleteOrder}
      />

      <AdminDeleteCodeModal
        isOpen={Boolean(companyToDelete)}
        title={`Delete Customer: ${companyToDelete?.name || ''}?`}
        itemLabel={companyToDelete ? `${companyToDelete.name} (${companyToDelete.totalOrdersCount} orders)` : ''}
        description={
          companyToDelete && companyToDelete.totalOrdersCount > 0
            ? `Warning: This customer has ${companyToDelete.totalOrdersCount} orders. Deleting this customer will also delete all its orders & linked records and archive everything safely in Recycle Bin.`
            : 'This customer will be removed from the Customers directory and archived safely in Recycle Bin.'
        }
        confirmButtonLabel={
          companyToDelete && companyToDelete.totalOrdersCount > 0
            ? `Delete Customer + ${companyToDelete.totalOrdersCount} Orders`
            : 'Delete Customer'
        }
        onClose={() => setCompanyToDelete(null)}
        onConfirm={handleConfirmDeleteCompany}
      />

      <AdminDeleteCodeModal
        isOpen={isBulkOrderDeleteOpen}
        title="Delete Selected Items?"
        itemLabel={`${selectedOrderIds.length} Selected Order${selectedOrderIds.length === 1 ? '' : 's'}`}
        description={`You have selected ${selectedOrderIds.length} items. Are you sure you want to delete them?`}
        confirmButtonLabel={`Delete Selected (${selectedOrderIds.length})`}
        onClose={() => setIsBulkOrderDeleteOpen(false)}
        onConfirm={async reason => {
          const toDelete = [...selectedOrderIds];
          for (const id of toDelete) {
            await deleteCustomerOrder(id, { reason });
          }
          if (expandedOrderId && toDelete.includes(expandedOrderId)) {
            setExpandedOrderId(null);
          }
          setSelectedOrderIds([]);
          setIsBulkOrderDeleteOpen(false);
          showToast(`${toDelete.length} Items Deleted Successfully`);
        }}
      />

      {pendingCloseOrder && (
        <div
          onClick={e => {
            if (e.target === e.currentTarget && !isClosingOrder) setPendingCloseOrder(null);
          }}
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white shadow-2xl border border-blue-200 overflow-hidden">
            <div className="px-5 py-3.5 bg-blue-50 border-b border-blue-100 text-blue-950 flex items-center justify-between">
              <h3 className="font-bold text-sm flex items-center gap-2">
                <Lock className="w-4 h-4 text-blue-600" />
                <span>Close Order #{pendingCloseOrder.orderNo}?</span>
              </h3>
              <button
                type="button"
                disabled={isClosingOrder}
                onClick={() => setPendingCloseOrder(null)}
                className="p-1 rounded-lg text-slate-500 hover:bg-blue-100 cursor-pointer disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 text-xs text-slate-700 space-y-2">
              <p className="font-bold text-sm text-slate-900 leading-relaxed">
                Are you sure you want to close Order {pendingCloseOrder.orderNo} - {pendingCloseOrder.customerName} -{' '}
                {(
                  Number(pendingCloseOrder.originalTotalPairs) ||
                  Number(pendingCloseOrder.totalPairs) ||
                  Number(pendingCloseOrder.totalQty) ||
                  0
                ).toLocaleString()}{' '}
                Pairs? Once closed, this order will appear dark and move to the bottom.
              </p>
            </div>
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isClosingOrder}
                onClick={() => setPendingCloseOrder(null)}
                className="min-w-[80px] px-4 py-2 rounded-xl text-xs font-bold border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isClosingOrder}
                onClick={async () => {
                  const targetId = pendingCloseOrder.id;
                  await runWithCloseLock(async () => {
                    await closeCustomerOrder(targetId);
                    setPendingCloseOrder(null);
                  });
                }}
                className="min-w-[110px] px-4 py-2 rounded-xl text-xs font-bold bg-slate-900 hover:bg-slate-800 text-white cursor-pointer disabled:opacity-50"
              >
                {isClosingOrder ? 'Saving...' : 'Yes, Close Order'}
              </button>
            </div>
          </div>
        </div>
      )}

      {forceCloseSummary && (
        <ForceCloseOrderModal
          isOpen={Boolean(forceCloseSummary)}
          orderNo={forceCloseSummary.order.orderNo}
          customerName={forceCloseSummary.order.customerName}
          orderedPairs={forceCloseSummary.orderedPairs}
          cuttingReceivedPairs={forceCloseSummary.cuttingReceivedPairs}
          deliveredPairs={forceCloseSummary.deliveredPairs}
          billedPairs={forceCloseSummary.billedPairs}
          cuttingStockPairs={forceCloseSummary.cuttingStockPairs}
          isCuttingDone={forceCloseSummary.isCuttingDone}
          isDeliveredDone={forceCloseSummary.isDeliveredDone}
          isBillDone={forceCloseSummary.isBillDone}
          isBusy={isClosingOrder}
          onClose={() => setForceCloseSummary(null)}
          onConfirmForceClose={async (reason, closedRemainingPairs) => {
            const targetId = forceCloseSummary.order.id;
            await runWithCloseLock(async () => {
              await forceCloseCustomerOrder(targetId, reason, closedRemainingPairs);
              setForceCloseSummary(null);
            });
          }}
        />
      )}

      <ActionConfirmModal
        isOpen={Boolean(pendingReopenOrder)}
        mode="confirm"
        title={`Re-Open Order #${pendingReopenOrder?.orderNo || ''}?`}
        message={`Are you sure you want to Re-Open Order #${pendingReopenOrder?.orderNo || ''} (${pendingReopenOrder?.customerName || ''})? This will move the order back to Active and allow Cutting, Delivery, Gate Pass, and Bill entries again.`}
        confirmText="Yes, Re-Open Order"
        cancelText="Cancel"
        onClose={() => setPendingReopenOrder(null)}
        onConfirm={async () => {
          if (!pendingReopenOrder) return;
          const targetId = pendingReopenOrder.id;
          setPendingReopenOrder(null);
          await reopenCustomerOrder(targetId);
        }}
      />
    </>
  );

  // =========================================================================
  // STEP 4: FULL ORDER DETAIL VIEW (inside Customer Orders)
  // =========================================================================
  if (selectedOrderId && (activeModule === 'order_detail' || activeModule === 'orders')) {
    const activeOrder = orders.find(o => o.id === selectedOrderId);
    const activeCompanyLabel = selectedCompanyName || activeOrder?.customerName || 'Customer';

    return (
      <div className="space-y-4 w-full min-w-0">
        {/* Clean Step 4 Breadcrumb Bar */}
        <div className="bg-white rounded-xl border border-slate-200 px-4 py-3 flex flex-wrap items-center justify-between gap-2 shadow-2xs">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleBackToAllOrders}
              title="All Orders"
              aria-label="All Orders"
              className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 transition cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleBackToCompanies}
              title="By Companies"
              aria-label="By Companies"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 transition cursor-pointer"
            >
              <Building2 className="w-3.5 h-3.5 text-blue-600" />
              <span>By Companies</span>
            </button>
            <ChevronRight className="w-4 h-4 text-slate-300" />
            <button
              type="button"
              onClick={() => {
                setSelectedCompanyName(activeCompanyLabel);
                handleBackToCompanyOrders();
              }}
              title={`Return to ${activeCompanyLabel} Orders`}
              aria-label={`Return to ${activeCompanyLabel} Orders`}
              className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-800 transition cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          </div>
          <span className="text-xs font-semibold text-slate-500">
            Customer Orders &rsaquo; {activeCompanyLabel} &rsaquo; {activeOrder?.orderNo || selectedOrderId}
          </span>
        </div>

        <OrderDetailPage
          orderId={selectedOrderId}
          onBack={() => {
            setSelectedCompanyName(activeCompanyLabel);
            handleBackToCompanyOrders();
          }}
          onOpenNewOrder={cust => onOpenCreateOrder(cust)}
          onEditOrder={onEditOrder}
          onRequestDeleteOrder={ord => setOrderToDelete(ord)}
          onOpenCuttingModalForOrder={(ordId, itemId) => onOpenCuttingForOrder(ordId, itemId)}
          onOpenInvoiceModalForOrder={(ordId) => onOpenInvoiceForOrder?.(ordId)}
        />
        {sharedDeleteModalsJSX}
      </div>
    );
  }

  const isCompanySplitView = ordersViewMode === 'by_companies' || Boolean(selectedCompanyName);

  // =========================================================================
  // DUAL VIEW: ALL ORDERS MIXED (DEFAULT) OR BY COMPANIES
  // =========================================================================
  return (
    <div className="space-y-4 sm:space-y-5 w-full min-w-0 pb-16">
      {/* Shaded Top Header Banner */}
      <div className="rounded-2xl border border-slate-200 bg-gradient-to-r from-slate-100 via-blue-50/80 to-slate-100 px-4 py-3.5 sm:px-5 sm:py-4 shadow-2xs flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-blue-700 text-white flex items-center justify-center shadow-xs shrink-0">
            <Building2 className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-base sm:text-xl font-black text-slate-900 tracking-tight uppercase truncate">
              CUSTOMER ORDERS
            </h1>
            <p className="text-[11px] sm:text-xs text-slate-600 font-medium truncate">
              Buyer companies, active order pipelines, cutting &amp; dispatch status
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="rounded-xl bg-white border border-slate-200 px-3 py-1.5 text-xs font-black font-mono text-slate-800 shadow-2xs">
            Active: {sortedAllOrders.length - closedOrdersTotalCount} &bull; Closed: {closedOrdersTotalCount}
          </span>
        </div>
      </div>

      {/* Top KPI Summary — 2x2 on Mobile/Tablet, 4 Columns on Laptop */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
        <div className="bg-white rounded-2xl p-3.5 sm:p-5 border border-slate-200 shadow-xs min-w-0">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block erp-wrap-text">
            Total Orders / Active
          </span>
          <div className="text-lg sm:text-2xl font-black text-slate-900 mt-1 font-mono tabular-nums">
            {sortedAllOrders.length}{' '}
            <span className="text-xs sm:text-sm font-bold text-blue-700">/ {activeOrdersTotalCount} Active</span>
          </div>
        </div>
        <div className="bg-white rounded-2xl p-3.5 sm:p-5 border border-emerald-200 shadow-xs min-w-0">
          <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 block erp-wrap-text">
            Active Companies
          </span>
          <div className="text-lg sm:text-2xl font-black text-emerald-700 mt-1 font-mono tabular-nums">
            {activeCompaniesCount} <span className="text-xs sm:text-sm font-bold text-slate-500">/ {totalCompaniesCount}</span>
          </div>
        </div>
        <div className="bg-white rounded-2xl p-3.5 sm:p-5 border border-blue-200 shadow-xs min-w-0">
          <span className="text-[11px] font-bold uppercase tracking-wider text-blue-700 block erp-wrap-text">
            Total Ordered Pairs
          </span>
          <div className="text-lg sm:text-2xl font-black text-blue-800 mt-1 font-mono tabular-nums">
            {grandTotalPairs.toLocaleString()}
          </div>
          <span className="text-[10px] font-semibold text-blue-600 block mt-0.5">Active Orders Only</span>
        </div>
        <div className="bg-white rounded-2xl p-3.5 sm:p-5 border border-slate-200 shadow-xs min-w-0">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600 block erp-wrap-text">
            Fulfilled / Pending
          </span>
          <div className="text-lg sm:text-2xl font-black text-slate-900 mt-1 font-mono tabular-nums">
            {grandDispatchedPairs.toLocaleString()}
          </div>
          <span className="inline-block mt-1 px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-[11px] font-black text-amber-800 font-mono">
            Pending: {grandPendingPairs.toLocaleString()} Pairs
          </span>
        </div>
      </div>

      {/* Main Container Card */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-3.5 sm:p-6 space-y-4 sm:space-y-5">
        {/* Top Header + Clear Action Buttons */}
        <div className="relative space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg sm:text-2xl font-black text-slate-900 tracking-tight erp-wrap-text">
                {ordersViewMode === 'all_orders'
                  ? 'Customer Orders — All Orders'
                  : 'Customer Orders — By Companies'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 erp-wrap-text">
                {ordersViewMode === 'all_orders'
                  ? 'Active orders appear at the top (newest first); completed & closed orders appear at the bottom. Click any order for full details.'
                  : 'Click any company card to open its orders & generate its Purchase Order Status Report.'}
              </p>
            </div>
          </div>

          {/* Static 2-Line Button Layout for Both Laptop & Mobile */}
          <div className="relative flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pt-1">
            {/* View Mode Toggle: [ All Orders ] [ By Company ] */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setOrdersViewMode('all_orders');
                  setSelectedCompanyName(null);
                  setIsCompanyListFullScreen(false);
                  setExpandedOrderId(null);
                  setOpenOrderMenu(null);
                }}
                className={`inline-flex w-auto min-w-[116px] items-center justify-center gap-1.5 px-3.5 py-2 text-[13px] rounded-xl font-bold border transition cursor-pointer ${
                  !isCompanySplitView
                    ? 'bg-blue-600 border-blue-600 text-white shadow-sm'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-white hover:text-blue-700'
                }`}
              >
                <FileText className="w-4 h-4 shrink-0" />
                <span>All Orders</span>
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${
                    !isCompanySplitView
                      ? 'bg-white/20 text-white'
                      : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  {sortedAllOrders.length}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setOrdersViewMode('by_companies');
                  setSelectedCompanyName(null);
                  setIsCompanyListFullScreen(false);
                  setExpandedOrderId(null);
                  setOpenOrderMenu(null);
                }}
                className={`inline-flex w-auto min-w-[116px] items-center justify-center gap-1.5 px-3.5 py-2 text-[13px] rounded-xl font-bold border transition cursor-pointer ${
                  isCompanySplitView
                    ? 'bg-blue-600 border-blue-600 text-white shadow-sm'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-white hover:text-blue-700'
                }`}
              >
                <Building2 className="w-4 h-4 shrink-0" />
                <span>By Company</span>
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${
                    isCompanySplitView
                      ? 'bg-white/20 text-white'
                      : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  {allCompanyStats.length}
                </span>
              </button>
            </div>

            {/* Action Buttons: [ REPORT ] [ + Add Company ] [ PO Order ] [ + New Order ] */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setIsAllCompaniesReportOpen(true)}
                title="All Companies Active Orders Report"
                aria-label="REPORT"
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs sm:text-[13px] rounded-xl font-black border border-emerald-600 bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm transition active:scale-95 cursor-pointer"
              >
                <FileText className="w-4 h-4 shrink-0" />
                <span>REPORT</span>
              </button>
              <button
                type="button"
                onClick={() => setIsAddCompanyOpen(true)}
                title="Add Company"
                aria-label="Add Company"
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs sm:text-[13px] rounded-xl font-bold border border-slate-300 bg-white hover:bg-slate-50 text-blue-700 transition cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" />
                <span>Add Company</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveModule('po_orders')}
                title="PO Order"
                aria-label="PO Order"
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs sm:text-[13px] rounded-xl font-bold border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 transition cursor-pointer"
              >
                <ClipboardList className="w-4 h-4 text-indigo-600 shrink-0" />
                <span>PO Order</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenCreateOrder(selectedCompanyName || undefined)}
                title="New Order"
                aria-label="New Order"
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs sm:text-[13px] rounded-xl font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-md shadow-blue-500/25 transition active:scale-95 cursor-pointer"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>New Order</span>
              </button>
            </div>
          </div>
        </div>

        {/* =============================================================== */}
        {/* VIEW 1 (DEFAULT): ALL ORDERS MIXED                              */}
        {/* =============================================================== */}
        {!isCompanySplitView ? (
          <div className="space-y-4">
            {/* Search Bar — Full Width on Separate Line Below Buttons */}
            <div className="flex flex-col gap-3 pt-3 border-t border-slate-100">
              <div className="relative w-full">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                <input
                  type="text"
                  placeholder="Search Order No, Customer Name, Article..."
                  value={allOrdersSearch}
                  onChange={e => setAllOrdersSearch(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 text-xs sm:text-sm rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500/20 bg-white"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl w-full sm:w-fit">
                {(
                  [
                    ['all', `All (${sortedAllOrders.length})`],
                    ['active', `Active (${activeOrdersTotalCount})`],
                    ['completed', `Completed (${sortedAllOrders.length - activeOrdersTotalCount})`]
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setAllOrdersFilterTab(key)}
                    className={`flex-1 sm:flex-none px-3.5 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
                      allOrdersFilterTab === key
                        ? 'bg-white text-blue-700 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Status Dot Legend */}
            <div className="flex flex-wrap items-center gap-4 text-[11px] font-bold text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-full border border-slate-400 bg-white inline-block" />
                In Progress
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-full border border-amber-500 bg-amber-400 inline-block" />
                Cutting Done
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-full border border-emerald-600 bg-emerald-500 inline-block" />
                Order Completed
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-full border border-slate-500 bg-slate-400 inline-block" />
                Closed
              </span>
            </div>

            {/* Mixed Orders List */}
            {(() => {
              const isInitialActiveOnly = !allOrdersSearch.trim() && allOrdersFilterTab === 'all' && !showAllOrdersList;
              const visibleAllOrders = isInitialActiveOnly
                ? filteredAllOrders.filter(o => !isOrderDone(o))
                : filteredAllOrders;

              const openMenuForOrder = (ord: CustomerOrder, buttonEl: HTMLButtonElement) => {
                if (openOrderMenu?.order.id === ord.id) {
                  setOpenOrderMenu(null);
                  return;
                }
                const rect = buttonEl.getBoundingClientRect();
                const viewportH = window.innerHeight || 800;
                const openUpward = rect.bottom + 185 > viewportH;
                const right = Math.max(12, (window.innerWidth || 1024) - rect.right);
                setOpenOrderMenu({
                  order: ord,
                  top: openUpward ? undefined : rect.bottom + 6,
                  bottom: openUpward ? viewportH - rect.top + 6 : undefined,
                  right
                });
              };

              return (
                <div className="space-y-3">
                  {visibleAllOrders.length === 0 ? (
                    <div className="py-14 text-center text-slate-400 text-sm border border-dashed border-slate-200 rounded-xl">
                      <FileText className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                      <p>
                        {isInitialActiveOnly && filteredAllOrders.length > 0
                          ? 'No active orders currently. Click "View All Orders ↓" below to view completed & closed orders.'
                          : 'No customer orders found matching your criteria.'}
                      </p>
                      <button
                        type="button"
                        onClick={() => onOpenCreateOrder()}
                        className="mt-3 text-xs font-bold text-blue-600 hover:underline cursor-pointer"
                      >
                        + Create New Customer Order
                      </button>
                    </div>
                  ) : (
                    <>
                      <BulkDeleteBar
                        selectedCount={visibleAllOrders.filter(o => selectedOrderIds.includes(o.id)).length}
                        totalCount={visibleAllOrders.length}
                        allSelected={
                          visibleAllOrders.length > 0 &&
                          visibleAllOrders.every(o => selectedOrderIds.includes(o.id))
                        }
                        onToggleSelectAll={() => {
                          const visibleIds = visibleAllOrders.map(o => o.id);
                          const allSelected = visibleIds.every(id => selectedOrderIds.includes(id));
                          if (allSelected) {
                            setSelectedOrderIds(prev => prev.filter(id => !visibleIds.includes(id)));
                          } else {
                            setSelectedOrderIds(prev => Array.from(new Set([...prev, ...visibleIds])));
                          }
                        }}
                        onClearSelection={() => setSelectedOrderIds([])}
                        onDeleteSelected={() => setIsBulkOrderDeleteOpen(true)}
                        itemLabel="orders"
                      />
                      {/* MOBILE CARD LIST (<= 768px) — Zero Horizontal Scroll */}
                      <div className="erp-mobile-only space-y-2.5">
                        {visibleAllOrders.map(ord => {
                          const live = getOrderLiveMetrics(ord);
                          const isClosed = live.rowStage === 'closed';
                          const isCompleted = live.rowStage === 'completed';
                          const isCuttingDone = live.rowStage === 'cutting_done';
                          const dotColorClass = isClosed
                            ? 'bg-slate-400 border-slate-500'
                            : isCompleted
                              ? 'bg-emerald-500 border-emerald-600'
                              : isCuttingDone
                                ? 'bg-amber-400 border-amber-500'
                                : 'bg-white border-slate-400';
                          const badge = isClosed
                            ? { label: 'Closed', bg: 'bg-slate-200 text-slate-800 border-slate-300' }
                            : isCompleted
                              ? { label: 'Completed', bg: 'bg-emerald-100 text-emerald-900 border-emerald-300' }
                              : isCuttingDone
                                ? { label: 'Cutting Done', bg: 'bg-amber-100 text-amber-900 border-amber-300' }
                                : getOrderStatusBadge(ord.status);
                          const dispatchedPct =
                            live.totalOriginal > 0
                              ? Math.max(0, Math.min(100, Math.round((live.dispatched / live.totalOriginal) * 100)))
                              : 0;
                          const cuttingPct =
                            live.totalOriginal > 0
                              ? Math.max(0, Math.min(100, Math.round((live.cuttingReceived / live.totalOriginal) * 100)))
                              : 0;
                          const sizeRows = extractOrderSizeRows(ord);
                          const uniqueArticles = Array.from(new Set(sizeRows.map(r => r.article)));

                          return (
                            <div
                              key={`${ord.id}-mob`}
                              onClick={() => handleOpenFullOrder(ord)}
                              className={`relative overflow-hidden rounded-xl border p-3.5 shadow-2xs space-y-2.5 cursor-pointer transition ${
                                isClosed
                                  ? 'bg-slate-900 text-slate-100 border-slate-800 hover:border-slate-600'
                                  : 'bg-white border-slate-200 hover:border-blue-300'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <input
                                      type="checkbox"
                                      checked={selectedOrderIds.includes(ord.id)}
                                      onClick={e => e.stopPropagation()}
                                      onChange={() =>
                                        setSelectedOrderIds(prev =>
                                          prev.includes(ord.id) ? prev.filter(x => x !== ord.id) : [...prev, ord.id]
                                        )
                                      }
                                      aria-label={`Select order ${ord.orderNo}`}
                                      className="h-4 w-4 rounded border-slate-300 text-rose-600 focus:ring-rose-500 cursor-pointer shrink-0"
                                    />
                                    <span className={`w-2.5 h-2.5 rounded-full border shrink-0 ${dotColorClass}`} />
                                    <h3 className={`text-[14px] font-bold erp-wrap-text ${isClosed ? 'text-white' : 'text-slate-900'}`}>
                                      {ord.customerName}
                                      {ord.customerName === 'Unassigned' && (
                                        <span className="ml-1.5 inline-block rounded border border-slate-300 bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-slate-600">
                                          Unassigned
                                        </span>
                                      )}
                                    </h3>
                                  </div>
                                  <div className={`text-[11px] font-mono mt-0.5 flex flex-wrap items-center gap-x-2 ${isClosed ? 'text-slate-300' : 'text-slate-500'}`}>
                                    <span className={`font-bold ${isClosed ? 'text-blue-300' : 'text-blue-700'}`}>{ord.orderNo}</span>
                                    <span>&bull;</span>
                                    <span>{formatDate(ord.orderDate)}</span>
                                  </div>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0" onClick={e => e.stopPropagation()}>
                                  {isClosed && canReopenClosedOrder && (
                                    <button
                                      type="button"
                                      onClick={() => setPendingReopenOrder(ord)}
                                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-2 py-1 text-[10px] font-bold text-white cursor-pointer"
                                    >
                                      <RotateCcw className="w-3 h-3" />
                                      <span>Re-Open Order</span>
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={e => openMenuForOrder(ord, e.currentTarget)}
                                    className={`w-8 h-8 flex items-center justify-center rounded-lg border transition cursor-pointer ${
                                      isClosed
                                        ? 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-blue-50 hover:text-blue-700'
                                    }`}
                                    aria-label={`Options for Order #${ord.orderNo}`}
                                    title="Order Options"
                                  >
                                    <MoreVertical className="w-4 h-4" />
                                  </button>
                                </div>
                              </div>

                              <div className="flex items-center justify-between gap-2 text-xs">
                                <span className={`text-[11px] erp-wrap-text flex-1 min-w-0 ${isClosed ? 'text-slate-300' : 'text-slate-600'}`}>
                                  {uniqueArticles.length > 0 ? uniqueArticles.join(', ') : 'Customer Order'}
                                </span>
                                <span className={`font-mono tabular-nums font-black text-[15px] shrink-0 ${isClosed ? 'text-white' : 'text-slate-900'}`}>
                                  {live.totalOriginal.toLocaleString()} Pairs
                                </span>
                              </div>

                              {renderOrder4Chips(ord, live, isClosed)}

                              {live.extraCutting > 0 && (
                                <div>
                                  <span className="inline-block rounded border border-rose-300 bg-rose-50 px-2 py-0.5 font-mono text-[10px] font-bold text-rose-700">
                                    Extra Cutting: {live.extraCutting.toLocaleString()} Pairs
                                  </span>
                                </div>
                              )}

                              <div className="space-y-1">
                                <div className="flex items-center justify-between text-[11px] font-mono font-bold">
                                  <span className={isClosed ? 'text-slate-300' : 'text-slate-600'}>
                                    Delivered: {live.dispatched.toLocaleString()} / {live.totalOriginal.toLocaleString()}
                                  </span>
                                  <span className={isClosed ? 'text-emerald-300' : 'text-emerald-700'}>
                                    {dispatchedPct}%
                                  </span>
                                </div>
                                <div
                                  className={`text-[11px] font-bold leading-tight ${
                                    live.remainingToSend > 0
                                      ? isClosed
                                        ? 'text-amber-300'
                                        : 'text-amber-700'
                                      : live.remainingToSend === 0
                                        ? isClosed
                                          ? 'text-emerald-300'
                                          : 'text-emerald-600'
                                        : isClosed
                                          ? 'text-red-300'
                                          : 'text-red-600'
                                  }`}
                                >
                                  {live.remainingToSend > 0
                                    ? `Remaining To Send: ${live.remainingToSend.toLocaleString()} Pairs`
                                    : live.remainingToSend === 0
                                      ? 'Remaining: 0 - Complete'
                                      : `Extra Delivered: ${Math.abs(live.remainingToSend).toLocaleString()} Pairs`}
                                </div>
                                <div className={`w-full h-[8px] rounded-full overflow-hidden ${isClosed ? 'bg-slate-700' : 'bg-[#E0E0E0]'}`}>
                                  <div
                                    style={{ width: `${dispatchedPct}%` }}
                                    className="h-full rounded-full bg-emerald-500"
                                  />
                                </div>
                                <div className={`text-[10px] font-mono ${isClosed ? 'text-slate-400' : 'text-slate-500'}`}>
                                  Cutting: {cuttingPct}% ({live.cuttingReceived.toLocaleString()} Pairs)
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* DESKTOP TABLE (>= 769px) — Non-Sticky Clean Scroll */}
                      <DragScrollDiv className="erp-desktop-only border border-slate-200 rounded-xl overflow-x-auto bg-white">
                        <table className="w-full min-w-[1098px] table-fixed border-collapse text-left">
                          <colgroup>
                            <col className="w-[38px]" />
                            <col className="w-[115px]" />
                            <col className="w-[195px]" />
                            <col className="w-[105px]" />
                            <col className="w-[110px]" />
                            <col className="w-[245px]" />
                            <col className="w-[200px]" />
                            <col className="w-[90px]" />
                          </colgroup>
                          <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
                            <tr className="h-11 bg-slate-50">
                              <th className="px-2.5 py-2.5 bg-slate-50 border-b border-slate-200 text-center">
                                <input
                                  type="checkbox"
                                  checked={
                                    visibleAllOrders.length > 0 &&
                                    visibleAllOrders.every(o => selectedOrderIds.includes(o.id))
                                  }
                                  onChange={() => {
                                    const visibleIds = visibleAllOrders.map(o => o.id);
                                    const allSelected = visibleIds.every(id => selectedOrderIds.includes(id));
                                    if (allSelected) {
                                      setSelectedOrderIds(prev => prev.filter(id => !visibleIds.includes(id)));
                                    } else {
                                      setSelectedOrderIds(prev => Array.from(new Set([...prev, ...visibleIds])));
                                    }
                                  }}
                                  aria-label="Select all orders"
                                  className="h-4 w-4 rounded border-slate-300 text-rose-600 focus:ring-rose-500 cursor-pointer"
                                />
                              </th>
                              <th className="px-3 py-2.5 bg-slate-50 border-b border-slate-200 whitespace-nowrap overflow-hidden">Order No</th>
                              <th className="px-3 py-2.5 bg-slate-50 border-b border-slate-200 whitespace-nowrap overflow-hidden">Customer Name</th>
                              <th className="px-3 py-2.5 bg-slate-50 border-b border-slate-200 whitespace-nowrap overflow-hidden">Order Date</th>
                              <th className="px-3 py-2.5 bg-slate-50 border-b border-slate-200 text-right whitespace-nowrap overflow-hidden">Total Pairs</th>
                              <th className="px-3 py-2.5 bg-slate-50 border-b border-slate-200 whitespace-nowrap overflow-hidden">Status (4 Steps)</th>
                              <th className="px-3 py-2.5 bg-slate-50 border-b border-slate-200 whitespace-nowrap overflow-hidden text-xs font-black tracking-wider text-slate-700">Progress</th>
                              <th className="px-3 py-2.5 bg-slate-50 border-b border-slate-200 text-center whitespace-nowrap overflow-hidden text-xs font-black tracking-wider text-slate-700">Options</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 bg-white">
                            {visibleAllOrders.map(ord => {
                              const live = getOrderLiveMetrics(ord);
                              const isClosed = live.rowStage === 'closed';
                              const isCompleted = live.rowStage === 'completed';
                              const isCuttingDone = live.rowStage === 'cutting_done';
                              const dotColorClass = isClosed
                                ? 'bg-slate-400 border-slate-500'
                                : isCompleted
                                  ? 'bg-emerald-500 border-emerald-600'
                                  : isCuttingDone
                                    ? 'bg-amber-400 border-amber-500'
                                    : 'bg-white border-slate-400';
                              const dispatchedPct =
                                live.totalOriginal > 0
                                  ? Math.max(0, Math.min(100, Math.round((live.dispatched / live.totalOriginal) * 100)))
                                  : 0;
                              const cuttingPct =
                                live.totalOriginal > 0
                                  ? Math.max(0, Math.min(100, Math.round((live.cuttingReceived / live.totalOriginal) * 100)))
                                  : 0;
                              const sizeRows = extractOrderSizeRows(ord);
                              const uniqueArticles = Array.from(new Set(sizeRows.map(r => r.article)));

                              return (
                                <tr
                                  key={ord.id}
                                  onClick={() => handleOpenFullOrder(ord)}
                                  className={`relative z-0 cursor-pointer transition group ${
                                    isClosed
                                      ? 'bg-slate-900 text-slate-100 hover:bg-slate-800 border-b border-slate-800'
                                      : selectedOrderIds.includes(ord.id)
                                        ? 'bg-rose-50/50 hover:bg-rose-50/70'
                                        : 'bg-white hover:bg-blue-50/40'
                                  }`}
                                >
                                  <td
                                    className="px-2.5 py-2.5 text-center align-middle"
                                    onClick={e => e.stopPropagation()}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={selectedOrderIds.includes(ord.id)}
                                      onChange={() =>
                                        setSelectedOrderIds(prev =>
                                          prev.includes(ord.id) ? prev.filter(x => x !== ord.id) : [...prev, ord.id]
                                        )
                                      }
                                      aria-label={`Select order ${ord.orderNo}`}
                                      className="h-4 w-4 rounded border-slate-300 text-rose-600 focus:ring-rose-500 cursor-pointer"
                                    />
                                  </td>
                                  {/* Order No */}
                                  <td className="px-3 py-2.5 overflow-hidden whitespace-nowrap align-middle">
                                    <div className="flex items-center gap-2 min-w-0">
                                      <span className={`w-2.5 h-2.5 rounded-full border shrink-0 ${dotColorClass}`} />
                                      <span className={`font-mono font-black text-xs sm:text-sm truncate ${isClosed ? 'text-white' : 'text-blue-700'}`}>
                                        {ord.orderNo}
                                      </span>
                                    </div>
                                    {isClosed && (
                                      <div className="mt-1 space-y-0.5">
                                        <span className={`inline-block rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                                          ord.status === 'Closed - Force Closed'
                                            ? 'bg-rose-900/80 border border-rose-500/60 text-rose-200'
                                            : 'bg-slate-800 border border-slate-700 text-slate-300'
                                        }`}>
                                          {getOrderStatusBadge(ord.status).label}
                                        </span>
                                        {ord.status === 'Closed - Force Closed' && (ord.closedRemainingPairs ?? Math.max(0, live.totalOriginal - live.dispatched)) > 0 && (
                                          <div className="text-[9px] font-mono font-bold text-rose-300 whitespace-normal leading-tight">
                                            Closed Remaining: {(ord.closedRemainingPairs ?? Math.max(0, live.totalOriginal - live.dispatched)).toLocaleString()} Pairs - Not Delivered
                                          </div>
                                        )}
                                      </div>
                                    )}
                                  </td>

                                  {/* Company Name */}
                                  <td className="px-3 py-2.5 overflow-hidden whitespace-nowrap align-middle">
                                    <div className="min-w-0">
                                      <div className={`font-black text-xs sm:text-sm truncate flex items-center gap-1.5 ${isClosed ? 'text-white' : 'text-slate-900'}`}>
                                        <Building2 className={`w-3.5 h-3.5 shrink-0 ${isClosed ? 'text-blue-300' : 'text-blue-600'}`} />
                                        <span className="truncate">{ord.customerName}</span>
                                        {ord.customerName === 'Unassigned' && (
                                          <span className="shrink-0 rounded border border-slate-300 bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-slate-600">
                                            Unassigned
                                          </span>
                                        )}
                                      </div>
                                      <div className={`text-[10px] truncate leading-tight ${isClosed ? 'text-slate-300' : 'text-slate-500'}`}>
                                        {uniqueArticles.length > 0
                                          ? uniqueArticles.join(', ')
                                          : 'Customer Order'}
                                      </div>
                                    </div>
                                  </td>

                                  {/* Order Date */}
                                  <td className={`px-3 py-2.5 overflow-hidden whitespace-nowrap align-middle text-xs font-mono tabular-nums ${isClosed ? 'text-slate-300' : 'text-slate-600'}`}>
                                    {formatDate(ord.orderDate)}
                                  </td>

                                  {/* Total Pairs */}
                                  <td className="px-3 py-2.5 overflow-hidden whitespace-nowrap align-middle text-right">
                                    <span className={`font-mono tabular-nums font-black text-xs sm:text-sm ${isClosed ? 'text-white' : 'text-slate-900'}`}>
                                      {live.totalOriginal.toLocaleString()}{' '}
                                      <span className={`text-[10px] font-semibold ${isClosed ? 'text-slate-400' : 'text-slate-500'}`}>Pairs</span>
                                    </span>
                                  </td>

                                  {/* Status (4 Vertical Chips) */}
                                  <td className="px-3 py-2.5 overflow-hidden align-middle">
                                    <div className="flex flex-col items-start gap-1 min-w-0">
                                      {renderOrder4Chips(ord, live, isClosed)}
                                      {live.extraCutting > 0 && (
                                        <span className="rounded border border-rose-300 bg-rose-100 px-1.5 py-0.5 font-mono text-[9px] font-black text-rose-700 leading-none truncate max-w-full">
                                          Extra: {live.extraCutting.toLocaleString()}
                                        </span>
                                      )}
                                    </div>
                                  </td>

                                  {/* Progress — Fixed 8px Height */}
                                  <td className="px-3 py-2.5 overflow-hidden whitespace-nowrap align-middle">
                                    <div className="w-full flex flex-col justify-center gap-1 overflow-hidden">
                                      <div className="flex items-center justify-between text-[11px] font-mono font-bold leading-none gap-1">
                                        <span className={`truncate ${isClosed ? 'text-slate-200' : 'text-slate-700'}`}>
                                          {live.dispatched.toLocaleString()} / {live.totalOriginal.toLocaleString()}
                                        </span>
                                        <span className={`shrink-0 ${isClosed ? 'text-emerald-300' : 'text-emerald-700'}`}>
                                          {dispatchedPct}% Delivered
                                        </span>
                                      </div>
                                      {(() => {
                                        const remDiff = live.totalOriginal - live.dispatched;
                                        return (
                                          <div
                                            className={`text-[11px] font-bold leading-none truncate ${
                                              remDiff > 0
                                                ? 'text-amber-700'
                                                : remDiff === 0
                                                  ? 'text-emerald-600'
                                                  : 'text-rose-600'
                                            }`}
                                          >
                                            {remDiff > 0
                                              ? `Remaining To Send: ${remDiff.toLocaleString()} Pairs`
                                              : remDiff === 0
                                                ? 'Remaining: 0 - Complete'
                                                : `Extra Delivered: ${Math.abs(remDiff).toLocaleString()}`}
                                          </div>
                                        );
                                      })()}
                                      <div className={`relative z-0 w-full h-[8px] rounded-full overflow-hidden ${isClosed ? 'bg-slate-700' : 'bg-[#E0E0E0]'}`}>
                                        <div
                                          style={{ width: `${dispatchedPct}%` }}
                                          className="h-full rounded-full bg-emerald-500 transition-all"
                                        />
                                      </div>
                                      <div className={`text-[10px] font-mono leading-none truncate ${isClosed ? 'text-slate-400' : 'text-slate-500'}`}>
                                        Cutting: {cuttingPct}% ({live.cuttingReceived.toLocaleString()})
                                      </div>
                                    </div>
                                  </td>

                                  {/* Options */}
                                  <td
                                    className="px-3 py-2.5 overflow-hidden whitespace-nowrap align-middle text-center"
                                    onClick={e => e.stopPropagation()}
                                  >
                                    <div className="flex flex-col items-center gap-1">
                                      {isClosed && canReopenClosedOrder && (
                                        <button
                                          type="button"
                                          onClick={() => setPendingReopenOrder(ord)}
                                          className="inline-flex items-center gap-1 rounded-md bg-emerald-600 hover:bg-emerald-700 px-2 py-0.5 text-[10px] font-bold text-white cursor-pointer"
                                          title="Re-Open Order"
                                        >
                                          <RotateCcw className="w-2.5 h-2.5" />
                                          <span>Re-Open</span>
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        onClick={e => openMenuForOrder(ord, e.currentTarget)}
                                        className={`inline-flex w-8 h-8 items-center justify-center rounded-lg border transition cursor-pointer ${
                                          isClosed
                                            ? 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                                            : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-blue-50 hover:border-blue-300 hover:text-blue-700'
                                        }`}
                                        title={`Options for Order #${ord.orderNo}`}
                                        aria-label={`Options for Order #${ord.orderNo}`}
                                      >
                                        <MoreVertical className="w-4 h-4" />
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                          {visibleAllOrders.length > 0 && (() => {
                            let sumOriginal = 0;
                            let sumDispatched = 0;
                            let sumCutting = 0;
                            let activeCount = 0;
                            let closedCount = 0;
                            visibleAllOrders.forEach(o => {
                              const m = getOrderLiveMetrics(o);
                              sumOriginal += m.totalOriginal;
                              sumDispatched += m.dispatched;
                              sumCutting += m.cuttingReceived;
                              if (m.rowStage === 'closed') closedCount += 1;
                              else activeCount += 1;
                            });
                            const sumRemaining = sumOriginal - sumDispatched;
                            return (
                              <tfoot>
                                <tr className="bg-blue-50/90 border-t-2 border-blue-200 text-xs font-black text-blue-950">
                                  <td className="px-2.5 py-3 text-center">&Sigma;</td>
                                  <td className="px-3 py-3 whitespace-nowrap">TOTAL ({visibleAllOrders.length} Orders)</td>
                                  <td className="px-3 py-3 text-blue-800">&mdash;</td>
                                  <td className="px-3 py-3 text-blue-800">&mdash;</td>
                                  <td className="px-3 py-3 text-right font-mono whitespace-nowrap">
                                    {sumOriginal.toLocaleString()} Pairs
                                  </td>
                                  <td className="px-3 py-3 whitespace-nowrap">
                                    Active: {activeCount} / Closed: {closedCount}
                                  </td>
                                  <td className="px-3 py-3 font-mono whitespace-nowrap">
                                    Del: {sumDispatched.toLocaleString()} | Cut: {sumCutting.toLocaleString()} | Rem: {sumRemaining.toLocaleString()}
                                  </td>
                                  <td className="px-3 py-3 text-center">&mdash;</td>
                                </tr>
                              </tfoot>
                            );
                          })()}
                        </table>
                      </DragScrollDiv>
                    </>
                  )}

                  {/* Always-Visible View All Orders / Show Less Button */}
                  {!allOrdersSearch.trim() && allOrdersFilterTab === 'all' && (
                    <div className="flex justify-center pt-2">
                      <button
                        type="button"
                        onClick={() => setShowAllOrdersList(prev => !prev)}
                        className="px-5 py-2.5 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-xs font-bold text-blue-800 transition cursor-pointer shadow-2xs"
                      >
                        {showAllOrdersList ? 'Show Less ↑' : 'View All Orders ↓'}
                      </button>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        ) : (() => {
          /* =============================================================== */
          /* VIEW 2: BY COMPANIES — 2-COLUMN CARDS GRID & COMPANY DETAIL     */
          /* =============================================================== */
          const compStats = selectedCompanyName
            ? allCompanyStats.find(c => c.normalizedName === normalizeKey(selectedCompanyName))
            : undefined;
          const companyOrdersRaw = selectedCompanyName
            ? compStats?.allOrders || orders.filter(o => normalizeKey(o.customerName) === normalizeKey(selectedCompanyName))
            : [];
          const companyOrdersSorted = [...companyOrdersRaw].sort((a, b) => {
            const aClosed = isOrderClosedStatus(a.status) ? 1 : 0;
            const bClosed = isOrderClosedStatus(b.status) ? 1 : 0;
            if (aClosed !== bClosed) return aClosed - bClosed;
            const aDone = isOrderDone(a) ? 1 : 0;
            const bDone = isOrderDone(b) ? 1 : 0;
            if (aDone !== bDone) return aDone - bDone;
            const dateCmp = safeStringCompare(b.orderDate || b.createdAt, a.orderDate || a.createdAt);
            if (dateCmp !== 0) return dateCmp;
            const createdCmp = safeStringCompare(b.createdAt, a.createdAt);
            if (createdCmp !== 0) return createdCmp;
            return safeStringCompare(b.orderNo, a.orderNo);
          });
          const filteredCompanyOrders = companyOrdersSorted.filter(ord => {
            if (orderStatusFilter !== 'all' && ord.status !== orderStatusFilter) return false;
            if (orderSearch.trim()) {
              const q = orderSearch.trim().toLowerCase();
              const matchNo = ord.orderNo?.toLowerCase().includes(q);
              const matchItems = ord.items?.some(
                i => i.title?.toLowerCase().includes(q) || i.gloveType?.toLowerCase().includes(q)
              );
              return matchNo || matchItems;
            }
            return true;
          });

          if (selectedCompanyName) {
            const companyLabel = compStats?.name || selectedCompanyName;
            const companyAddress = compStats?.company?.address || '';
            const companyInStock = compStats?.companyInStock ?? 0;

            return (
              <div className="space-y-4 pt-2 border-t border-slate-100">
                {/* Company Top Header Bar with [ < Back ], Company Info, [ + New Order ], [ Report ] */}
                <div className="rounded-2xl bg-slate-900 text-white p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 shadow-sm">
                  <div className="flex items-start sm:items-center gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCompanyName(null);
                        setExpandedOrderId(null);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold cursor-pointer shrink-0 transition"
                    >
                      <ArrowLeft className="w-4 h-4" />
                      <span>Back</span>
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base sm:text-xl font-black text-white truncate">
                          {companyLabel}
                        </h3>
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                            compStats?.isCompleted
                              ? 'bg-slate-700 text-slate-200'
                              : 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                          }`}
                        >
                          {compStats?.isCompleted ? 'Completed' : 'Active'}
                        </span>
                      </div>
                      <div className="text-xs text-slate-300 mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                        <span className="font-mono">
                          {compStats?.activeOrdersCount ?? 0} Active &bull; {compStats?.completedOrdersCount ?? 0} Done
                        </span>
                        {companyAddress && (
                          <span className="inline-flex items-center gap-1 text-slate-300 truncate max-w-md">
                            <MapPin className="w-3 h-3 shrink-0 text-slate-400" />
                            <span className="truncate">{companyAddress}</span>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Action Buttons: [ + New Order ] [ Report ] + Edit / Complete / Delete */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onOpenCreateOrder(companyLabel)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-black shadow-xs transition cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      <span>New Order</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsCompanyActivePreviewOpen(true)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black shadow-xs transition cursor-pointer"
                    >
                      <ClipboardList className="w-4 h-4" />
                      <span>REPORT</span>
                    </button>
                    {compStats && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleOpenEditCompany(compStats.company)}
                          className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold transition cursor-pointer"
                          title="Edit Company"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleCompanyComplete(compStats.name, !compStats.isCompleted)}
                          className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold transition cursor-pointer"
                          title={compStats.isCompleted ? 'Re-Open Company' : 'Complete Company'}
                        >
                          {compStats.isCompleted ? <RotateCcw className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                          <span className="hidden sm:inline">{compStats.isCompleted ? 'Re-Open' : 'Complete'}</span>
                        </button>
                        {canDeleteRecords && (
                          <button
                            type="button"
                            onClick={() => handleRequestDeleteCompany(compStats)}
                            className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/35 text-rose-200 text-xs font-bold transition cursor-pointer"
                            title="Delete Company"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {/* Company KPI Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                  <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2.5">
                    <div className="text-[10px] font-bold uppercase text-slate-500">Total Orders</div>
                    <div className="text-base font-black font-mono text-slate-900 mt-0.5">
                      {compStats?.totalOrdersCount ?? companyOrdersRaw.length}
                    </div>
                  </div>
                  <div className="rounded-xl bg-blue-50/70 border border-blue-200 px-3 py-2.5">
                    <div className="text-[10px] font-bold uppercase text-blue-700">Total Ordered</div>
                    <div className="text-base font-black font-mono text-blue-800 mt-0.5">
                      {(compStats?.activeOrderedPairs ?? 0).toLocaleString()}
                    </div>
                  </div>
                  <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 px-3 py-2.5">
                    <div className="text-[10px] font-bold uppercase text-emerald-700">Delivered</div>
                    <div className="text-base font-black font-mono text-emerald-800 mt-0.5">
                      {(compStats?.activeDeliveredPairs ?? 0).toLocaleString()}
                    </div>
                  </div>
                  <div className="rounded-xl bg-amber-50/80 border border-amber-200 px-3 py-2.5">
                    <div className="text-[10px] font-bold uppercase text-amber-800">Pending</div>
                    <div className="text-base font-black font-mono text-red-700 mt-0.5">
                      {(compStats?.activePendingPairs ?? 0).toLocaleString()}
                    </div>
                  </div>
                  <div className="rounded-xl bg-indigo-50/70 border border-indigo-200 px-3 py-2.5 col-span-2 sm:col-span-1">
                    <div className="text-[10px] font-bold uppercase text-indigo-700">In Stock</div>
                    <div className="text-base font-black font-mono text-indigo-900 mt-0.5">
                      {companyInStock.toLocaleString()}
                    </div>
                  </div>
                </div>

                {/* Search & Stage Filter inside Company Orders List */}
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                  <div className="relative flex-1 min-w-0">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      placeholder="Search PO # or article inside company..."
                      value={orderSearch}
                      onChange={e => setOrderSearch(e.target.value)}
                      className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-300 bg-white focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                  <select
                    value={orderStatusFilter}
                    onChange={e => setOrderStatusFilter(e.target.value)}
                    className="px-3 py-2 text-xs font-bold rounded-xl border border-slate-300 bg-white"
                  >
                    <option value="all">All Stages ({companyOrdersSorted.length})</option>
                    <option value="Pending">Pending</option>
                    <option value="In-Production">In-Production</option>
                    <option value="Stock-Ready">Stock-Ready</option>
                    <option value="Partial-Billed">Partial-Billed</option>
                    <option value="Completed">Completed</option>
                    <option value="Closed">Closed</option>
                  </select>
                </div>

                {/* Company Orders List */}
                <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden divide-y divide-slate-200">
                  {filteredCompanyOrders.length === 0 ? (
                    <div className="py-10 px-4 text-center text-slate-400 text-xs space-y-2">
                      <FileText className="w-8 h-8 text-slate-300 mx-auto" />
                      <p>
                        {(compStats?.exportDeliveriesCount ?? 0) > 0
                          ? `No purchase orders yet for ${companyLabel} — Export Ledger deliveries are shown below.`
                          : `No orders found for ${companyLabel}.`}
                      </p>
                      <button
                        type="button"
                        onClick={() => onOpenCreateOrder(companyLabel)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                        <span>New Order</span>
                      </button>
                    </div>
                  ) : (
                    filteredCompanyOrders.map(ord => {
                      const isExpanded = expandedOrderId === ord.id;
                      const live = getOrderLiveMetrics(ord);
                      const isOrdClosed = live.rowStage === 'closed';
                      const isOrdCompleted = live.rowStage === 'completed';
                      const isOrdCuttingDone = live.rowStage === 'cutting_done';
                      const dotColorClass = isOrdClosed
                        ? 'bg-slate-400 border-slate-500'
                        : isOrdCompleted
                          ? 'bg-emerald-500 border-emerald-600'
                          : isOrdCuttingDone
                            ? 'bg-amber-400 border-amber-500'
                            : 'bg-white border-slate-400';
                      const dispatchedPct =
                        live.totalOriginal > 0
                          ? Math.max(0, Math.min(100, Math.round((live.dispatched / live.totalOriginal) * 100)))
                          : 0;
                      const sizeRows = extractOrderSizeRows(ord);
                      const uniqueArticles = Array.from(new Set(sizeRows.map(r => r.article)));

                      return (
                        <div key={ord.id} className={isOrdClosed ? 'bg-slate-900 text-slate-100' : 'bg-white'}>
                          <div
                            onClick={() => setExpandedOrderId(isExpanded ? null : ord.id)}
                            className={`px-4 py-3 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 cursor-pointer transition ${
                              isOrdClosed
                                ? 'hover:bg-slate-800/90'
                                : isExpanded
                                  ? 'bg-blue-50/80'
                                  : 'hover:bg-blue-50/40'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className={`w-2.5 h-2.5 rounded-full border shrink-0 ${dotColorClass}`} />
                                <span className={`font-mono font-black text-xs sm:text-sm ${isOrdClosed ? 'text-white' : 'text-blue-700'}`}>
                                  {ord.orderNo}
                                </span>
                                <span className={`text-[11px] font-mono ${isOrdClosed ? 'text-slate-300' : 'text-slate-500'}`}>
                                  {formatDate(ord.orderDate)}
                                </span>
                                {ord.deliveryDate && (
                                  <span className={`text-[11px] font-mono ${isOrdClosed ? 'text-slate-400' : 'text-slate-400'}`}>
                                    &bull; Del: {formatDate(ord.deliveryDate)}
                                  </span>
                                )}
                              </div>
                              <div className={`text-xs truncate mt-0.5 ${isOrdClosed ? 'text-slate-300' : 'text-slate-600'}`}>
                                {uniqueArticles.length > 0 ? uniqueArticles.join(', ') : 'Customer Order'}
                              </div>
                            </div>
                            <div className="flex items-center gap-2.5 shrink-0">
                              <div className="text-right">
                                <div className={`font-mono font-black text-xs sm:text-sm ${isOrdClosed ? 'text-white' : 'text-slate-900'}`}>
                                  {live.totalOriginal.toLocaleString()} Pairs
                                </div>
                                <div className={`text-[11px] font-mono font-bold ${isOrdClosed ? 'text-emerald-300' : 'text-emerald-700'}`}>
                                  {dispatchedPct}% ({live.dispatched.toLocaleString()} Del)
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={e => {
                                  e.stopPropagation();
                                  handleOpenFullOrder(ord);
                                }}
                                title="Open Full Order"
                                aria-label="Open Full Order"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold cursor-pointer"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                                <span className="hidden sm:inline">Open</span>
                              </button>
                              {isExpanded ? <ChevronDown className="w-4 h-4 text-slate-400" /> : <ChevronRight className="w-4 h-4 text-slate-400" />}
                            </div>
                          </div>

                          {isExpanded && (
                            <div className="bg-slate-50 px-4 py-3 border-t border-slate-200 space-y-2.5 text-xs text-slate-800">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => onEditOrder?.(ord)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold cursor-pointer"
                                  >
                                    <Pencil className="w-3 h-3" />
                                    <span>Edit</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onOpenCuttingForOrder(ord.id)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-900 text-[11px] font-bold cursor-pointer"
                                  >
                                    <Scissors className="w-3 h-3" />
                                    <span>Cutting</span>
                                  </button>
                                  {isOrdClosed ? (
                                    canReopenClosedOrder && (
                                      <button
                                        type="button"
                                        onClick={() => setPendingReopenOrder(ord)}
                                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                                      >
                                        <RotateCcw className="w-3 h-3" />
                                        <span>Re-Open</span>
                                      </button>
                                    )
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => handleRequestCloseOrder(ord)}
                                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-[11px] font-bold cursor-pointer"
                                    >
                                      <Lock className="w-3 h-3" />
                                      <span>Close</span>
                                    </button>
                                  )}
                                  {canDeleteRecords && (
                                    <button
                                      type="button"
                                      onClick={() => setOrderToDelete(ord)}
                                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-bold cursor-pointer"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                      <span>Delete</span>
                                    </button>
                                  )}
                                </div>
                                <span className="font-mono text-[11px] font-bold text-slate-600">
                                  Cut: {live.cuttingReceived.toLocaleString()} &middot; Del: {live.dispatched.toLocaleString()} &middot; Rem: {live.remaining.toLocaleString()}
                                </span>
                              </div>

                              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                                <table className="w-full text-left text-[11px]">
                                  <thead className="bg-slate-100 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-600">
                                    <tr>
                                      <th className="px-3 py-1.5">Article</th>
                                      <th className="px-3 py-1.5">Size</th>
                                      <th className="px-3 py-1.5 text-right">Pairs</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {sizeRows.length === 0 ? (
                                      <tr>
                                        <td colSpan={3} className="px-3 py-2 text-center text-slate-400">
                                          No article rows.
                                        </td>
                                      </tr>
                                    ) : (
                                      sizeRows.map((sr, idx) => (
                                        <tr key={idx}>
                                          <td className="px-3 py-1.5 font-bold text-slate-900">{sr.article}</td>
                                          <td className="px-3 py-1.5 font-mono text-slate-700">{sr.size}</td>
                                          <td className="px-3 py-1.5 text-right font-mono font-bold text-slate-900">
                                            {sr.ordered.toLocaleString()}
                                          </td>
                                        </tr>
                                      ))
                                    )}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Export Ledger Deliveries Section (Auto-Synced Read-Only from Export Bills) */}
                {(compStats?.exportBills?.length ?? 0) > 0 && (() => {
                  const companyExportBills = compStats!.exportBills!;
                  const qExp = orderSearch.trim().toLowerCase();
                  const visibleExportBills = qExp
                    ? companyExportBills.filter(
                        b =>
                          (b.billNo || '').toLowerCase().includes(qExp) ||
                          (b.orderNo || '').toLowerCase().includes(qExp) ||
                          (b.description || '').toLowerCase().includes(qExp) ||
                          (b.items || []).some(it => (it.article || '').toLowerCase().includes(qExp))
                      )
                    : companyExportBills;

                  return (
                    <div className="rounded-2xl border border-indigo-200 bg-white overflow-hidden shadow-2xs">
                      <div className="px-4 py-3 bg-indigo-50/80 border-b border-indigo-200 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="w-7 h-7 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0">
                            <Receipt className="w-4 h-4" />
                          </span>
                          <div>
                            <h4 className="text-xs sm:text-sm font-black text-indigo-950">
                              Export Ledger Deliveries ({visibleExportBills.length})
                            </h4>
                            <p className="text-[11px] text-indigo-700">
                              Auto-synced from Export Bills &bull; {(compStats?.exportDeliveredPairs ?? 0).toLocaleString()} Pairs Exported &bull;{' '}
                              <span className="font-mono font-bold">
                                {formatCurrency(compStats?.exportDeliveredAmount ?? 0, settings.currency)}
                              </span>
                            </p>
                          </div>
                        </div>
                      </div>

                      {visibleExportBills.length === 0 ? (
                        <div className="p-6 text-center text-xs text-slate-400">
                          No export bills match your search filter.
                        </div>
                      ) : (
                        <>
                          {/* Mobile Export Deliveries Cards */}
                          <div className="md:hidden divide-y divide-slate-100">
                            {visibleExportBills.map(b => {
                              const gloveItems = (b.items || []).filter(
                                it => !isNonStockLedgerEntryName(it.article) && (Number(it.qty) || 0) > 0
                              );
                              return (
                                <div key={`mob-exp-del-${b.id}`} className="p-3.5 space-y-2">
                                  <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2 min-w-0">
                                      <span className="font-mono font-black text-xs text-blue-700">
                                        Bill No. {b.billNo}
                                      </span>
                                      {b.orderNo && (
                                        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-[10px] font-mono font-bold text-slate-700">
                                          #{b.orderNo}
                                        </span>
                                      )}
                                    </div>
                                    <span className="text-[11px] font-mono text-slate-500">
                                      {formatDate(b.date)}
                                    </span>
                                  </div>
                                  <div className="text-xs text-slate-800 space-y-0.5">
                                    {gloveItems.length > 0 ? (
                                      gloveItems.map((it, idx) => (
                                        <div key={it.id || idx} className="flex items-center justify-between gap-2">
                                          <span className="font-semibold truncate">
                                            {it.article}{it.size && it.size !== 'Standard' ? ` (${it.size})` : ''}
                                          </span>
                                          <span className="font-mono font-bold text-slate-700 shrink-0">
                                            {it.rowType === 'minus' ? '-' : ''}{(Number(it.qty) || 0).toLocaleString()} Pairs
                                          </span>
                                        </div>
                                      ))
                                    ) : (
                                      <span className="text-slate-600">{b.description || 'Export Gloves'}</span>
                                    )}
                                  </div>
                                  <div className="flex items-center justify-between pt-1.5 border-t border-slate-100 text-xs">
                                    <div className="font-mono font-bold text-emerald-700">
                                      {(Number(b.totalPairs) || 0).toLocaleString()} Pairs &bull;{' '}
                                      <span className="text-slate-900">
                                        {formatCurrency(b.billAmount, settings.currency)}
                                      </span>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setSelectedExportBillId(b.id);
                                        setActiveModule('export_ledger');
                                      }}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[11px] font-bold cursor-pointer"
                                    >
                                      <Eye className="w-3 h-3" />
                                      <span>Open Bill</span>
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>

                          {/* Desktop Export Deliveries Table */}
                          <DragScrollDiv className="hidden md:block overflow-x-auto">
                            <table className="w-full text-left text-xs">
                              <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-600">
                                <tr>
                                  <th className="px-4 py-2.5 whitespace-nowrap">Date</th>
                                  <th className="px-4 py-2.5 whitespace-nowrap">Bill No.</th>
                                  <th className="px-4 py-2.5">Article / Items</th>
                                  <th className="px-4 py-2.5 text-right whitespace-nowrap">Qty (Pairs)</th>
                                  <th className="px-4 py-2.5 text-right whitespace-nowrap">Amount</th>
                                  <th className="px-4 py-2.5 text-center whitespace-nowrap">Action</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {visibleExportBills.map(b => {
                                  const gloveItems = (b.items || []).filter(
                                    it => !isNonStockLedgerEntryName(it.article) && (Number(it.qty) || 0) > 0
                                  );
                                  return (
                                    <tr key={`desk-exp-del-${b.id}`} className="hover:bg-indigo-50/30 transition">
                                      <td className="px-4 py-2.5 font-mono text-slate-600 whitespace-nowrap">
                                        {formatDate(b.date)}
                                      </td>
                                      <td className="px-4 py-2.5 font-mono font-black text-blue-700 whitespace-nowrap">
                                        <span>Bill No. {b.billNo}</span>
                                        {b.orderNo && (
                                          <span className="ml-1.5 px-1.5 py-0.5 rounded bg-slate-100 text-[10px] font-bold text-slate-700">
                                            #{b.orderNo}
                                          </span>
                                        )}
                                      </td>
                                      <td className="px-4 py-2.5 text-slate-800">
                                        {gloveItems.length > 0 ? (
                                          <div className="space-y-0.5">
                                            {gloveItems.map((it, idx) => (
                                              <div key={it.id || idx} className="font-semibold">
                                                {it.article}
                                                {it.size && it.size !== 'Standard' ? ` (${it.size})` : ''}{' '}
                                                <span className="font-mono text-slate-500">
                                                  &times; {it.rowType === 'minus' ? '-' : ''}{(Number(it.qty) || 0).toLocaleString()}
                                                </span>
                                              </div>
                                            ))}
                                          </div>
                                        ) : (
                                          <span className="font-semibold text-slate-600">{b.description || 'Export Gloves'}</span>
                                        )}
                                      </td>
                                      <td className="px-4 py-2.5 text-right font-mono font-black text-emerald-700 whitespace-nowrap">
                                        {(Number(b.totalPairs) || 0).toLocaleString()} Pairs
                                      </td>
                                      <td className="px-4 py-2.5 text-right font-mono font-black text-slate-900 whitespace-nowrap">
                                        {formatCurrency(b.billAmount, settings.currency)}
                                      </td>
                                      <td className="px-4 py-2.5 text-center whitespace-nowrap">
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setSelectedExportBillId(b.id);
                                            setActiveModule('export_ledger');
                                          }}
                                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[11px] font-bold cursor-pointer"
                                        >
                                          <Eye className="w-3.5 h-3.5" />
                                          <span>View</span>
                                        </button>
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </DragScrollDiv>
                        </>
                      )}
                    </div>
                  );
                })()}

                <CompanyActiveOrdersPreviewModal
                  isOpen={isCompanyActivePreviewOpen}
                  onClose={() => setIsCompanyActivePreviewOpen(false)}
                  companyName={companyLabel}
                  companyAddress={companyAddress}
                  factoryName={settings.factoryName}
                  orders={companyOrdersRaw}
                  deliveryHistory={deliveryHistory}
                  orderDispatchHistory={orderDispatchHistory}
                  deletedDeliveryIds={deletedDeliveryIdSet}
                  cuttingEntries={cuttingEntries}
                  cuttingTransactions={cuttingTransactions}
                  cuttings={cuttings}
                  deletedCuttingIds={deletedCuttingIdSet}
                  extraCuttingTransfers={extraCuttingTransfers}
                  cuttingStockTransfers={cuttingStockTransfers}
                  extraCuttingSales={extraCuttingSales}
                  exportBills={exportBills}
                  onEditOrder={onEditOrder}
                  onShowToast={showToast}
                  onDownloaded={() => showToast('Purchase Order Status PDF downloaded!')}
                />
              </div>
            );
          }

          return (
            <div className="space-y-4 pt-3 border-t border-slate-100">
              {/* Search + Filter Strip */}
              <div className="flex flex-col sm:flex-row items-center gap-2.5">
                <div className="relative flex-1 w-full">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="Search Company or Order No e.g. OSAKA TRADER..."
                    value={companySearch}
                    onChange={e => setCompanySearch(e.target.value)}
                    className="w-full pl-9 pr-3 py-2.5 text-xs sm:text-sm rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500/20 bg-white"
                  />
                </div>
                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl w-full sm:w-auto shrink-0">
                  {(
                    [
                      ['all', `All (${allCompanyStats.length})`],
                      ['active', `Active (${activeCompaniesCount})`],
                      ['completed', `Done (${allCompanyStats.length - activeCompaniesCount})`]
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setCompanyFilterTab(key)}
                      className={`flex-1 sm:flex-none px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                        companyFilterTab === key
                          ? 'bg-white text-blue-700 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Quick Order Matches when searching by Order No */}
              {companySearch.trim() && matchingOrdersFromSearch.length > 0 && (
                <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-3 space-y-1.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-blue-800 block">
                    Matching Orders ({matchingOrdersFromSearch.length})
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {matchingOrdersFromSearch.slice(0, 8).map(ord => (
                      <button
                        key={ord.id}
                        type="button"
                        onClick={() => handleOpenFullOrder(ord)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-blue-200 hover:border-blue-400 text-xs font-bold text-slate-800 transition cursor-pointer"
                      >
                        <span className="font-mono text-blue-700">{ord.orderNo}</span>
                        <span className="text-slate-400">&middot;</span>
                        <span>{ord.customerName}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* 2-Column Company Cards Grid (grid-cols-1 md:grid-cols-2) */}
              {filteredCompanies.length === 0 ? (
                <div className="py-14 px-4 text-center text-slate-400 text-sm border border-dashed border-slate-200 rounded-2xl">
                  <Building2 className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                  <p>No companies found matching your search.</p>
                  <button
                    type="button"
                    onClick={e => {
                      e.stopPropagation();
                      setIsAddCompanyOpen(true);
                    }}
                    className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Add Company</span>
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {filteredCompanies.map(comp => (
                    <div
                      key={comp.normalizedName}
                      onClick={() => handleSelectCompany(comp.name)}
                      className={`rounded-2xl border p-4 sm:p-5 transition cursor-pointer flex flex-col justify-between gap-4 shadow-2xs hover:shadow-md ${
                        comp.isCompleted
                          ? 'bg-slate-50/90 border-slate-200 hover:border-slate-300'
                          : 'bg-white border-slate-200 hover:border-blue-400'
                      }`}
                    >
                      {/* Top Row: Company Name + Active/Done Badge */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="text-base sm:text-lg font-black text-slate-900 truncate">
                              {comp.name}
                            </h3>
                            <span
                              className={`shrink-0 px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                                comp.isCompleted
                                  ? 'bg-slate-200 text-slate-700'
                                  : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              }`}
                            >
                              {comp.isCompleted ? 'Done' : 'Active'}
                            </span>
                          </div>
                          {(comp.company.contactPerson || comp.company.phone || comp.company.address) && (
                            <p className="text-[11px] text-slate-500 truncate mt-1">
                              {[comp.company.contactPerson, comp.company.phone, comp.company.address]
                                .filter(Boolean)
                                .join(' · ')}
                            </p>
                          )}
                        </div>
                        <ChevronRight className="w-5 h-5 text-slate-400 shrink-0 mt-0.5" />
                      </div>

                      {/* 4 Active-Only Stat Boxes: ACTIVE ORDERS | TOTAL PAIRS | STOCK COMPLETE | PENDING PAIRS */}
                      <div className="grid grid-cols-2 gap-2">
                        <div className="rounded-xl bg-slate-50 border border-slate-200 px-2.5 py-2 min-w-0">
                          <span className="text-[9px] sm:text-[10px] font-bold uppercase tracking-wider text-slate-500 block truncate">
                            ACTIVE ORDERS
                          </span>
                          <div className="text-sm sm:text-base font-black font-mono text-slate-900 mt-0.5 leading-tight">
                            {comp.activeOrders.length}
                          </div>
                          <div
                            className="text-[10px] font-mono font-bold text-slate-500 mt-0.5 truncate"
                            title={comp.activeOrderNosText}
                          >
                            {comp.activeOrderNosText}
                          </div>
                        </div>
                        <div className="rounded-xl bg-blue-50/70 border border-blue-200 px-2.5 py-2 min-w-0">
                          <span className="text-[9px] sm:text-[10px] font-bold uppercase tracking-wider text-blue-700 block truncate">
                            TOTAL PAIRS
                          </span>
                          <div className="text-sm sm:text-base font-black font-mono text-blue-800 mt-0.5 truncate">
                            {comp.activeOrderedPairs.toLocaleString()}
                          </div>
                        </div>
                        <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 px-2.5 py-2 min-w-0">
                          <span className="text-[9px] sm:text-[10px] font-bold uppercase tracking-wider text-emerald-700 block truncate">
                            STOCK COMPLETE
                          </span>
                          <div className="text-sm sm:text-base font-black font-mono text-emerald-800 mt-0.5 truncate">
                            {comp.activeStockBanGaya.toLocaleString()}
                          </div>
                        </div>
                        <div className="rounded-xl bg-amber-50/80 border border-amber-200 px-2.5 py-2 min-w-0">
                          <span className="text-[9px] sm:text-[10px] font-bold uppercase tracking-wider text-amber-800 block truncate">
                            PENDING PAIRS
                          </span>
                          <div className="text-sm sm:text-base font-black font-mono text-amber-800 mt-0.5 truncate">
                            {comp.activeStockRehtaHai.toLocaleString()}
                          </div>
                        </div>
                      </div>

                      {!comp.isCompleted && (comp.exportDeliveriesCount ?? 0) > 0 && (
                        <div className="rounded-xl bg-indigo-50/80 border border-indigo-200 px-3 py-2 flex items-center justify-between gap-2 text-[11px]">
                          <span className="inline-flex items-center gap-1.5 font-bold text-indigo-900">
                            <Receipt className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                            <span>
                              Export Bills: {comp.exportDeliveriesCount}
                            </span>
                          </span>
                          <span className="font-mono font-black text-indigo-800">
                            {(comp.exportDeliveredPairs ?? 0).toLocaleString()} Pairs &bull;{' '}
                            {formatCurrency(comp.exportDeliveredAmount ?? 0, settings.currency)}
                          </span>
                        </div>
                      )}

                      {/* Bottom Row: 4 Action Buttons [ Edit ] [ Delete ] [ Complete ] [ New Order ] */}
                      <div
                        className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100"
                        onClick={e => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => handleOpenEditCompany(comp.company)}
                          className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-bold text-slate-700 transition cursor-pointer"
                        >
                          <Pencil className="w-3 h-3 text-slate-500" />
                          <span>Edit</span>
                        </button>
                        {canDeleteRecords && (
                          <button
                            type="button"
                            onClick={() => handleRequestDeleteCompany(comp)}
                            className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-[11px] font-bold text-rose-700 transition cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Delete</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => toggleCompanyComplete(comp.name, !comp.isCompleted)}
                          className={`inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-bold transition cursor-pointer ${
                            comp.isCompleted
                              ? 'border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700'
                              : 'border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700'
                          }`}
                        >
                          {comp.isCompleted ? <RotateCcw className="w-3 h-3" /> : <CheckCircle2 className="w-3 h-3" />}
                          <span>{comp.isCompleted ? 'Re-Open' : 'Complete'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenCreateOrder(comp.name)}
                          className="ml-auto inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold shadow-2xs transition cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>New Order</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })()}
      </div>

      {/* Add Company Modal */}
      {isAddCompanyOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
          onClick={e => {
            if (e.target === e.currentTarget) setIsAddCompanyOpen(false);
          }}
        >
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 bg-blue-700 text-white flex items-center justify-between">
              <h3 className="font-bold text-sm">Add New Company</h3>
              <button type="button" onClick={() => setIsAddCompanyOpen(false)} className="p-1 rounded-lg hover:bg-white/10">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveAddCompany} className="p-5 space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Company Name *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. BESTWAY, Traders, Burlas"
                  value={addCompanyForm.name}
                  onChange={e => setAddCompanyForm(prev => ({ ...prev, name: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Contact Person</label>
                  <input
                    type="text"
                    value={addCompanyForm.contactPerson}
                    onChange={e => setAddCompanyForm(prev => ({ ...prev, contactPerson: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Phone</label>
                  <input
                    type="text"
                    value={addCompanyForm.phone}
                    onChange={e => setAddCompanyForm(prev => ({ ...prev, phone: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Address</label>
                <input
                  type="text"
                  value={addCompanyForm.address}
                  onChange={e => setAddCompanyForm(prev => ({ ...prev, address: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsAddCompanyOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 font-semibold text-slate-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingAddCompany}
                  className="px-4 py-2 rounded-xl bg-blue-600 text-white font-bold hover:bg-blue-700 disabled:opacity-50"
                >
                  {isSavingAddCompany ? 'Saving...' : 'Add Customer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Company Modal */}
      {editingCompany && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
          onClick={e => {
            if (e.target === e.currentTarget) setEditingCompany(null);
          }}
        >
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between">
              <h3 className="font-bold text-sm">Edit Customer: {editingCompany.name}</h3>
              <button type="button" onClick={() => setEditingCompany(null)} className="p-1 rounded-lg hover:bg-white/10">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveEditCompany} className="p-5 space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Customer Name *</label>
                <input
                  type="text"
                  required
                  value={editCompanyForm.name}
                  onChange={e => setEditCompanyForm(prev => ({ ...prev, name: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Contact Person</label>
                  <input
                    type="text"
                    value={editCompanyForm.contactPerson}
                    onChange={e => setEditCompanyForm(prev => ({ ...prev, contactPerson: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Phone</label>
                  <input
                    type="text"
                    value={editCompanyForm.phone}
                    onChange={e => setEditCompanyForm(prev => ({ ...prev, phone: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Address</label>
                <input
                  type="text"
                  value={editCompanyForm.address}
                  onChange={e => setEditCompanyForm(prev => ({ ...prev, address: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingCompany(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 font-semibold text-slate-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingEditCompany}
                  className="px-4 py-2 rounded-xl bg-blue-600 text-white font-bold hover:bg-blue-700 disabled:opacity-50"
                >
                  {isSavingEditCompany ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Floating 3-Dots Order Options Menu */}
      {openOrderMenu && (
        <div
          ref={orderMenuRef}
          style={{
            top: openOrderMenu.top !== undefined ? `${openOrderMenu.top}px` : undefined,
            bottom: openOrderMenu.bottom !== undefined ? `${openOrderMenu.bottom}px` : undefined,
            right: `${openOrderMenu.right}px`
          }}
          className="fixed z-[90] w-44 rounded-xl border border-blue-200 bg-white py-1.5 shadow-xl"
          onClick={e => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => {
              const ord = openOrderMenu.order;
              setOpenOrderMenu(null);
              handleOpenFullOrder(ord);
            }}
            className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs font-bold text-slate-700 hover:bg-blue-50 hover:text-blue-700 cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5 text-blue-600" />
            <span>View</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const ord = openOrderMenu.order;
              setOpenOrderMenu(null);
              onEditOrder?.(ord);
            }}
            className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs font-bold text-slate-700 hover:bg-blue-50 hover:text-blue-700 cursor-pointer"
          >
            <Pencil className="w-3.5 h-3.5 text-blue-600" />
            <span>Edit</span>
          </button>

          {isOrderClosedStatus(openOrderMenu.order.status) ? (
            canReopenClosedOrder && (
              <button
                type="button"
                onClick={() => {
                  const ord = openOrderMenu.order;
                  setOpenOrderMenu(null);
                  setPendingReopenOrder(ord);
                }}
                className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs font-bold text-emerald-700 hover:bg-emerald-50 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5 text-emerald-600" />
                <span>Re-Open Order</span>
              </button>
            )
          ) : (
            <button
              type="button"
              onClick={() => {
                const ord = openOrderMenu.order;
                setOpenOrderMenu(null);
                handleRequestCloseOrder(ord);
              }}
              className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5 text-slate-600" />
              <span>Close Order</span>
            </button>
          )}

          {canDeleteRecords && (
            <>
              <div className="my-1 border-t border-slate-100" />
              <button
                type="button"
                onClick={() => {
                  const ord = openOrderMenu.order;
                  setOpenOrderMenu(null);
                  setOrderToDelete(ord);
                }}
                className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs font-bold text-rose-600 hover:bg-rose-50 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                <span>Delete</span>
              </button>
            </>
          )}
        </div>
      )}

      <CompanyActiveOrdersPreviewModal
        isOpen={isAllCompaniesReportOpen}
        onClose={() => setIsAllCompaniesReportOpen(false)}
        isAllCompanies={true}
        companyName="ALL COMPANIES - ACTIVE ORDERS REPORT"
        factoryName={settings.factoryName}
        orders={allCompaniesActiveOrdersSorted}
        deliveryHistory={deliveryHistory}
        orderDispatchHistory={orderDispatchHistory}
        deletedDeliveryIds={deletedDeliveryIdSet}
        cuttingEntries={cuttingEntries}
        cuttingTransactions={cuttingTransactions}
        cuttings={cuttings}
        deletedCuttingIds={deletedCuttingIdSet}
        extraCuttingTransfers={extraCuttingTransfers}
        cuttingStockTransfers={cuttingStockTransfers}
        extraCuttingSales={extraCuttingSales}
        exportBills={exportBills}
        onEditOrder={onEditOrder}
        onShowToast={showToast}
        onDownloaded={() => showToast('All Companies Active Orders PDF downloaded!')}
      />

      {sharedDeleteModalsJSX}
    </div>
  );
};
