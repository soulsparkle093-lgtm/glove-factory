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
  ClipboardList
} from 'lucide-react';
import { DragScrollDiv } from '../hooks/useDragToScroll';
import { useFactory } from '../context/FactoryContext';
import { formatDate, getOrderStatusBadge, isOrderClosedStatus, isOrderInactiveStatus, safeStringCompare } from '../utils/factoryFormatters';
import { CustomerOrder, CompanyOrderStats, OrderCompany, CuttingEntry } from '../types/factory';
import { OrderDetailPage } from './OrderDetailPage';
import { AdminDeleteCodeModal } from '../components/common/AdminDeleteCodeModal';
import { BulkDeleteBar } from '../components/common/BulkDeleteControls';
import { ActionConfirmModal } from '../components/common/ActionConfirmModal';
import { ForceCloseOrderModal } from '../components/orders/ForceCloseOrderModal';
import { useSubmitLock } from '../utils/formHelpers';
import { getOrderDeliveryBreakdown, normalizeSizeKey, isReturnInwardEntry } from '../utils/deliveryCalculations';
import { computeOrderBillSummary, doesBillBelongToOrder } from '../utils/orderBillCalculations';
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
    cuttingEntries,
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

  // Dual View Mode: Default is 'all_orders' (Mixed All Orders); can toggle to 'by_companies'
  const [ordersViewMode, setOrdersViewMode] = useState<'all_orders' | 'by_companies'>('all_orders');
  const [allOrdersSearch, setAllOrdersSearch] = useState('');
  const [allOrdersFilterTab, setAllOrdersFilterTab] = useState<'all' | 'active' | 'completed'>('all');
  const [showAllOrdersList, setShowAllOrdersList] = useState(false);

  // Step 1 & 2 search / filters
  const [companySearch, setCompanySearch] = useState('');
  const [companyFilterTab, setCompanyFilterTab] = useState<'all' | 'active' | 'completed'>('all');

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
          deletedDeliveryIds: deletedDeliveryIdSet
        })
      );
    });
    return map;
  }, [deliveryHistory, orderDispatchHistory, orders, deletedDeliveryIdSet]);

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

  // Companies stats enriched with live Stock & Cutting counts
  const allCompanyStats = useMemo(() => {
    const stats = getCompanyStats();
    return stats.map((comp: CompanyOrderStats) => {
      let companyCuttingReceived = 0;
      let companyDispatched = 0;

      comp.allOrders.forEach(ord => {
        const m = getOrderLiveMetrics(ord);
        companyCuttingReceived += m.cuttingReceived;
        companyDispatched += m.dispatched;
      });

      const companyInStock = Math.max(0, companyCuttingReceived - companyDispatched);
      return {
        ...comp,
        companyCuttingReceived,
        companyInStock
      };
    });
  }, [getCompanyStats, liveCuttingByOrderId, liveDeliveriesByOrderId, stitchingHistory, stitchingOrders, stockLedger]);

  // Filtered companies (supports searching by Company Name OR Order No)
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
      return matchName || matchContact || matchPhone || matchOrderNo;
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
    setOrdersViewMode('by_companies');
    setExpandedOrderId(null);
    setActiveModule('orders');
  };

  const handleBackToAllOrders = () => {
    setSelectedOrderId(null);
    setSelectedCompanyName(null);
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
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 transition cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>All Orders</span>
            </button>
            <button
              type="button"
              onClick={handleBackToCompanies}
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
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-xs font-bold text-blue-800 transition cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to {activeCompanyLabel} Orders</span>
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

  // =========================================================================
  // STEP 2 & STEP 3: SELECTED COMPANY — ALL ORDERS + EXPANDABLE ORDER DETAIL
  // =========================================================================
  if (selectedCompanyName) {
    const compStats = allCompanyStats.find(
      c => c.normalizedName === normalizeKey(selectedCompanyName)
    );
    const companyOrdersRaw = compStats?.allOrders || orders.filter(
      o => normalizeKey(o.customerName) === normalizeKey(selectedCompanyName)
    );

    // Sort Active on top, Completed next, Closed strictly at VERY BOTTOM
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

    return (
      <div className="space-y-5 w-full min-w-0 pb-16">
        {/* Step 2 Header Bar */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleBackToCompanies}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs sm:text-sm font-bold text-slate-800 transition cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Back to Companies</span>
                </button>
                <button
                  type="button"
                  onClick={handleBackToAllOrders}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-xs sm:text-sm font-bold text-blue-700 transition cursor-pointer"
                >
                  <FileText className="w-4 h-4" />
                  <span>All Orders</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
                  {compStats?.name || selectedCompanyName} &mdash; Orders List
                </h1>
                {compStats?.isCompleted ? (
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-200 text-slate-700">
                    Completed
                  </span>
                ) : (
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                    Active Company
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-medium text-slate-600 font-mono tabular-nums">
                <span><strong className="text-slate-900">{compStats?.activeOrdersCount ?? 0}</strong> Active Orders</span>
                <span className="text-slate-300">&middot;</span>
                <span className="rounded-md bg-slate-100 border border-slate-200 px-2 py-0.5 text-[11px] font-bold text-slate-700">
                  Active: {compStats?.activeOrdersCount ?? 0} - Closed/Completed: {compStats?.completedOrdersCount ?? 0}
                </span>
                <span className="text-slate-300">&middot;</span>
                <span><strong className="text-blue-700">{(compStats?.activeOrderedPairs ?? 0).toLocaleString()}</strong> Active Pairs</span>
                <span className="text-slate-300">&middot;</span>
                <span><strong className="text-emerald-700">{(compStats?.activeDeliveredPairs ?? 0).toLocaleString()}</strong> Fulfilled</span>
                <span className="text-slate-300">&middot;</span>
                <span><strong className="text-amber-700">{(compStats?.activePendingPairs ?? 0).toLocaleString()}</strong> Pending</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setIsCompanyActivePreviewOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-bold bg-slate-900 hover:bg-slate-800 text-white shadow-xs transition cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Preview Active Orders</span>
              </button>
              {compStats && (
                <>
                  <button
                    type="button"
                    onClick={() => handleOpenEditCompany(compStats.company)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-bold border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 transition cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>Edit Company</span>
                  </button>
                  {canDeleteRecords && (
                    <button
                      type="button"
                      onClick={() => handleRequestDeleteCompany(compStats)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-bold border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 transition cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                      <span>Delete</span>
                    </button>
                  )}
                </>
              )}
              <button
                type="button"
                onClick={() => onOpenCreateOrder(compStats?.name || selectedCompanyName)}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-md shadow-blue-500/25 transition active:scale-95 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>+ New Order for {compStats?.name || selectedCompanyName}</span>
              </button>
            </div>
          </div>

          <CompanyActiveOrdersPreviewModal
            isOpen={isCompanyActivePreviewOpen}
            onClose={() => setIsCompanyActivePreviewOpen(false)}
            companyName={compStats?.name || selectedCompanyName}
            factoryName={settings.factoryName}
            orders={companyOrdersRaw}
            deliveryHistory={deliveryHistory}
            orderDispatchHistory={orderDispatchHistory}
            deletedDeliveryIds={deletedDeliveryIdSet}
            onDownloaded={() => showToast('Active Orders PDF downloaded!')}
          />

          {/* Search & Stage Filter inside Company */}
          <div className="mt-5 pt-4 border-t border-slate-100 flex flex-col sm:flex-row items-center gap-3">
            <div className="relative flex-1 w-full">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Search order # or article inside this customer..."
                value={orderSearch}
                onChange={e => setOrderSearch(e.target.value)}
                className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500/20 bg-white"
              />
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <Filter className="w-4 h-4 text-slate-400 shrink-0" />
              <select
                value={orderStatusFilter}
                onChange={e => setOrderStatusFilter(e.target.value)}
                className="w-full sm:w-auto px-3 py-2 text-xs font-semibold rounded-xl border border-slate-300 bg-white"
              >
                <option value="all">All Stages</option>
                <option value="Pending">Pending</option>
                <option value="In-Production">In-Production</option>
                <option value="Stock-Ready">Stock-Ready</option>
                <option value="Partial-Billed">Partial-Billed</option>
                <option value="Completed">Completed</option>
                <option value="Closed">Closed</option>
              </select>
            </div>
          </div>
        </div>

        {/* Step 2 Orders List (Collapsed initially; Step 3 expands directly below clicked row) */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          {filteredCompanyOrders.length > 0 && (
            <div className="p-3 sm:px-6 border-b border-slate-200 bg-slate-50/70">
              <BulkDeleteBar
                selectedCount={filteredCompanyOrders.filter(o => selectedOrderIds.includes(o.id)).length}
                totalCount={filteredCompanyOrders.length}
                allSelected={
                  filteredCompanyOrders.length > 0 &&
                  filteredCompanyOrders.every(o => selectedOrderIds.includes(o.id))
                }
                onToggleSelectAll={() => {
                  const visibleIds = filteredCompanyOrders.map(o => o.id);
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
            </div>
          )}
          {filteredCompanyOrders.length === 0 ? (
            <div className="py-16 text-center text-slate-400 text-sm">
              <FileText className="w-10 h-10 text-slate-300 mx-auto mb-2" />
              <p>No orders found for {compStats?.name || selectedCompanyName}.</p>
              <button
                type="button"
                onClick={() => onOpenCreateOrder(compStats?.name || selectedCompanyName)}
                className="mt-3 text-xs font-bold text-blue-600 hover:underline cursor-pointer"
              >
                + Create first order for {compStats?.name || selectedCompanyName}
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {filteredCompanyOrders.map(ord => {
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
                const badge = isOrdClosed
                  ? { label: 'Closed', bg: 'bg-slate-200 text-slate-800 border-slate-300' }
                  : isOrdCompleted
                    ? { label: 'Completed', bg: 'bg-emerald-100 text-emerald-900 border-emerald-300' }
                    : isOrdCuttingDone
                      ? { label: 'Cutting Done', bg: 'bg-amber-100 text-amber-900 border-amber-300' }
                      : getOrderStatusBadge(ord.status);
                const sizeRows = extractOrderSizeRows(ord);
                const uniqueArticles = Array.from(new Set(sizeRows.map(r => r.article)));
                const articleCount = uniqueArticles.length || ord.items?.length || 0;

                // Chronological cutting entries for this order (Section C - Cutting History)
                const sortedCuttingEntries = [...live.entries].sort(
                  (a, b) => safeStringCompare(b.date, a.date) || safeStringCompare(b.id, a.id)
                );

                // Section C - Total History grouped by Article + Size
                const summaryMap = new Map<
                  string,
                  {
                    article: string;
                    size: string;
                    ordered: number;
                    given: number;
                    received: number;
                    extraCutting: number;
                    dispatched: number;
                  }
                >();

                sizeRows.forEach(sr => {
                  const key = `${normalizeKey(sr.article)}___${normalizeKey(sr.size)}`;
                  const existing = summaryMap.get(key);
                  if (existing) {
                    existing.ordered += sr.ordered;
                  } else {
                    summaryMap.set(key, {
                      article: sr.article,
                      size: sr.size,
                      ordered: sr.ordered,
                      given: 0,
                      received: 0,
                      extraCutting: 0,
                      dispatched: 0
                    });
                  }
                });

                live.entries.forEach(entry => {
                  const art = (entry.articleTitle || entry.article || 'Glove Article').trim();
                  const sz = (entry.sizeName || entry.size || 'Standard').trim() || 'Standard';
                  const key = `${normalizeKey(art)}___${normalizeKey(sz)}`;
                  const existing = summaryMap.get(key) || {
                    article: art,
                    size: sz,
                    ordered: 0,
                    given: 0,
                    received: 0,
                    extraCutting: 0,
                    dispatched: 0
                  };
                  const qty = Math.abs(Number(entry.pairs ?? entry.totalQty ?? 0));
                  if (entry.type === 'GIVE') existing.given += qty;
                  else if (entry.type === 'RECEIVE') {
                    existing.received += qty;
                  } else if (entry.type === 'RETURN') {
                    existing.received -= qty;
                  }
                  summaryMap.set(key, existing);
                });

                const orderBreakdown = deliveryBreakdownByOrderId.get(ord.id);
                if (orderBreakdown) {
                  orderBreakdown.entries.forEach(del => {
                    const art = (del.article || 'Glove Article').trim();
                    const sz = (del.hasExplicitSize ? del.size : 'Standard').trim() || 'Standard';
                    const key = `${normalizeKey(art)}___${normalizeKey(sz)}`;
                    const existing = summaryMap.get(key) || {
                      article: art,
                      size: sz,
                      ordered: 0,
                      given: 0,
                      received: 0,
                      extraCutting: 0,
                      dispatched: 0
                    };
                    const qty = Math.abs(Number(del.qty) || 0);
                    existing.dispatched += del.entryType === 'return_inward' ? -qty : qty;
                    summaryMap.set(key, existing);
                  });
                } else {
                  (deliveryHistory || []).forEach(del => {
                    if (deletedDeliveryIdSet.has(del.id)) return;
                    if (del.article && del.article.includes(',')) return;
                    const ordCustNorm = (ord.customerName || '').trim().toLowerCase();
                    const delCustNorm = (del.customerName || del.partyName || '').trim().toLowerCase();
                    const matchOrd =
                      del.orderId === ord.id ||
                      del.customerOrderId === ord.id ||
                      (!del.orderId && !del.customerOrderId && Boolean(ord.orderNo && del.orderNo === ord.orderNo) && (!delCustNorm || !ordCustNorm || delCustNorm === ordCustNorm));
                    if (!matchOrd) return;

                    const art = (del.article || 'Glove Article').trim();
                    const sz = (del.size || 'Standard').trim() || 'Standard';
                    const key = `${normalizeKey(art)}___${normalizeKey(sz)}`;
                    const existing = summaryMap.get(key) || {
                      article: art,
                      size: sz,
                      ordered: 0,
                      given: 0,
                      received: 0,
                      extraCutting: 0,
                      dispatched: 0
                    };
                    const qty = Math.abs(Number(del.quantity) || 0);
                    existing.dispatched += isReturnInwardEntry(del) ? -qty : qty;
                    summaryMap.set(key, existing);
                  });
                }

                const totalHistoryRows = Array.from(summaryMap.values()).map(row => ({
                  ...row,
                  extraCutting: Math.max(0, row.received - row.ordered)
                }));
                const receivedPct =
                  live.totalOriginal > 0 ? Math.max(0, Math.min(100, Math.round((live.cuttingReceived / live.totalOriginal) * 100))) : 0;
                const stockPct =
                  live.totalOriginal > 0 ? Math.max(0, Math.min(100, Math.round((live.stockReceived / live.totalOriginal) * 100))) : 0;
                const dispatchedPct =
                  live.totalOriginal > 0 ? Math.max(0, Math.min(100, Math.round((live.dispatched / live.totalOriginal) * 100))) : 0;
                const pendingPct =
                  live.totalOriginal > 0 ? Math.max(0, Math.min(100, Math.round((live.remaining / live.totalOriginal) * 100))) : 0;

                const rowWrapperBg = isOrdClosed ? 'bg-slate-900 text-slate-100 border-b border-slate-800' : 'bg-white';
                const rowHoverBg = isOrdClosed
                  ? 'hover:bg-slate-800/90'
                  : isExpanded
                    ? 'bg-blue-50/60 border-b border-blue-100'
                    : 'hover:bg-blue-50/40';

                return (
                  <div key={ord.id} className={rowWrapperBg}>
                    {/* Order Summary Row — Clicking opens Full Order Details */}
                    <div
                      onClick={() => handleOpenFullOrder(ord)}
                      className={`px-4 sm:px-6 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 cursor-pointer transition ${rowHoverBg}`}
                    >
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 min-w-0">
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
                        <span className="inline-flex items-center gap-2 shrink-0">
                          <span className={`w-3 h-3 rounded-full border ${dotColorClass}`} />
                          <span className={`font-mono font-black text-sm sm:text-base ${isOrdClosed ? 'text-white' : 'text-blue-700'}`}>
                            {ord.orderNo}
                          </span>
                        </span>
                        <span className={`text-xs font-mono tabular-nums shrink-0 ${isOrdClosed ? 'text-slate-300' : 'text-slate-500'}`}>
                          {formatDate(ord.orderDate)}
                        </span>
                        <span className={`text-xs font-semibold truncate max-w-[320px] ${isOrdClosed ? 'text-slate-200' : 'text-slate-700'}`}>
                          {articleCount} {articleCount === 1 ? 'Article' : 'Articles'}
                          {uniqueArticles.length > 0 ? ` (${uniqueArticles.join(', ')})` : ''}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-between lg:justify-end gap-3 shrink-0">
                        <div className="flex items-center gap-2.5">
                          <span className={`font-mono tabular-nums font-black text-sm ${isOrdClosed ? 'text-white' : 'text-slate-900'}`}>
                            {live.totalOriginal.toLocaleString()} Pairs
                          </span>
                          <div className="hidden sm:flex items-center gap-1.5 min-w-[100px]">
                            <div className={`w-16 h-2 rounded-full overflow-hidden ${isOrdClosed ? 'bg-slate-700' : 'bg-slate-200'}`}>
                              <div
                                style={{ width: `${dispatchedPct}%` }}
                                className={`h-full rounded-full ${isOrdCompleted ? 'bg-emerald-600' : 'bg-blue-600'}`}
                              />
                            </div>
                            <span className={`text-[11px] font-mono font-bold ${isOrdClosed ? 'text-slate-300' : 'text-slate-600'}`}>{dispatchedPct}%</span>
                          </div>
                        </div>

                        {renderOrder4Chips(ord, live, isOrdClosed)}

                        {live.extraCutting > 0 && (
                          <span className="inline-flex items-center gap-1 rounded-md border border-rose-300 bg-rose-100 px-2 py-0.5 font-mono tabular-nums text-[11px] font-black text-rose-700">
                            <span className="rounded bg-rose-600 px-1 py-0.5 text-[9px] font-black uppercase text-white">Extra</span>
                            Extra Cutting: {live.extraCutting.toLocaleString()} Pairs
                          </span>
                        )}

                        <div
                          className="flex flex-wrap items-center gap-1.5"
                          onClick={e => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => handleOpenFullOrder(ord)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white transition cursor-pointer"
                          >
                            <span>View</span>
                          </button>
                          {isOrdClosed ? (
                            canReopenClosedOrder && (
                              <button
                                type="button"
                                onClick={() => setPendingReopenOrder(ord)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white transition cursor-pointer"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                <span>Re-Open Order</span>
                              </button>
                            )
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleRequestCloseOrder(ord)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold bg-slate-800 hover:bg-slate-900 text-white transition cursor-pointer"
                            >
                              <Lock className="w-3.5 h-3.5" />
                              <span>Close Order</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onEditOrder?.(ord)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white transition cursor-pointer"
                            title="Edit Order"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenCuttingForOrder(ord.id)}
                            className={`p-1.5 rounded-lg transition cursor-pointer ${isOrdClosed ? 'text-amber-300 hover:bg-slate-800' : 'text-amber-700 hover:bg-amber-100'}`}
                            title="Receive Cutting"
                          >
                            <Scissors className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setExpandedOrderId(isExpanded ? null : ord.id)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                              isExpanded
                                ? 'bg-slate-800 text-white'
                                : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                            }`}
                            title="Toggle Quick Summary"
                          >
                            <span>{isExpanded ? 'Hide' : 'Summary'}</span>
                            {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                          </button>
                          {canDeleteRecords && (
                            <button
                              type="button"
                              onClick={() => setOrderToDelete(ord)}
                              className={`p-1.5 rounded-lg transition cursor-pointer ${isOrdClosed ? 'text-rose-400 hover:bg-slate-800' : 'text-rose-600 hover:bg-rose-100'}`}
                              title="Delete Order"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* =========================================================
                        STEP 3: EXPANDED ORDER DETAIL DIRECTLY BELOW ORDER ROW
                       ========================================================= */}
                    {isExpanded && (
                      <div className="bg-slate-50/80 px-4 sm:px-6 py-5 space-y-5 border-t border-slate-200">
                        {/* a) Order Header */}
                        <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div>
                            <h3 className="text-sm sm:text-base font-black text-slate-900">
                              {ord.customerName} &mdash; {ord.orderNo} &mdash; {formatDate(ord.orderDate)} &mdash;{' '}
                              <span className="font-mono text-blue-700">{live.totalOriginal.toLocaleString()} Pairs</span>
                              {live.extraCutting > 0 && (
                                <span className="ml-2 inline-flex items-center gap-1 rounded-md border border-rose-300 bg-rose-100 px-2 py-0.5 font-mono text-xs font-black text-rose-700">
                                  <span className="rounded bg-rose-600 px-1 py-0.5 text-[9px] font-black uppercase text-white">Extra</span>
                                  Extra Cutting: {live.extraCutting.toLocaleString()} Pairs
                                </span>
                              )}
                            </h3>
                            <p className="text-xs text-slate-500 mt-0.5">
                              Target Delivery: {formatDate(ord.deliveryDate)}
                              {ord.customerPhone ? ` · ${ord.customerPhone}` : ''}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleOpenFullOrder(ord)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-xs transition cursor-pointer"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              <span>Open Full Order</span>
                            </button>
                          </div>
                        </div>

                        {/* b) Section A: CUTTING DETAIL (Article | Size | Pairs) */}
                        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                          <div className="px-4 py-2.5 bg-slate-100 border-b border-slate-200 flex items-center justify-between">
                            <span className="text-xs font-black uppercase tracking-wider text-slate-800">
                              Section A: Cutting Detail (Original Order)
                            </span>
                            <span className="font-mono text-xs font-bold text-blue-700">
                              {live.totalOriginal.toLocaleString()} Total Pairs
                            </span>
                          </div>
                          <DragScrollDiv className="overflow-x-auto">
                            <table className="w-full text-left text-xs">
                              <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-600">
                                <tr>
                                  <th className="px-4 py-2">Article</th>
                                  <th className="px-4 py-2">Size</th>
                                  <th className="px-4 py-2 text-right">Pairs</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {sizeRows.length === 0 ? (
                                  <tr>
                                    <td colSpan={3} className="px-4 py-4 text-center text-slate-400">
                                      No article rows found.
                                    </td>
                                  </tr>
                                ) : (
                                  sizeRows.map((sr, idx) => (
                                    <tr key={idx} className="hover:bg-slate-50">
                                      <td className="px-4 py-2 font-bold text-slate-900">{sr.article}</td>
                                      <td className="px-4 py-2 font-mono text-slate-700">{sr.size}</td>
                                      <td className="px-4 py-2 text-right font-mono tabular-nums font-bold text-slate-900">
                                        {sr.ordered.toLocaleString()}
                                      </td>
                                    </tr>
                                  ))
                                )}
                              </tbody>
                            </table>
                          </DragScrollDiv>
                        </div>

                        {/* c) Section B: Live Order Progress */}
                        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-black uppercase tracking-wider text-slate-800">
                              Section B: Live Order Progress
                            </span>
                            <span className="text-[11px] font-semibold text-slate-500">
                              Calculated live from cutting &amp; dispatch entries
                            </span>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            {[
                              {
                                label: '1. Cutting Received',
                                qty: live.cuttingReceived,
                                pct: receivedPct,
                                barClass: 'bg-amber-500'
                              },
                              {
                                label: '2. Billed / Dispatched',
                                qty: live.dispatched,
                                pct: dispatchedPct,
                                barClass: 'bg-emerald-600'
                              },
                              {
                                label: '3. Pending',
                                qty: live.remaining,
                                pct: pendingPct,
                                barClass: 'bg-slate-600'
                              }
                            ].map(metric => (
                              <div key={metric.label} className="rounded-lg bg-slate-50 border border-slate-200/80 p-3">
                                <div className="flex items-center justify-between text-xs mb-1.5">
                                  <span className="font-semibold text-slate-700">{metric.label}</span>
                                  <span className="font-mono tabular-nums font-bold text-slate-900">
                                    {metric.qty.toLocaleString()} / {live.totalOriginal.toLocaleString()}
                                  </span>
                                </div>
                                <div className="h-2 rounded-full bg-slate-200 overflow-hidden">
                                  <div style={{ width: `${metric.pct}%` }} className={`h-full rounded-full ${metric.barClass}`} />
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>

                        {/* d) Section C: Order History (Cutting History + Total History + Grand Total) */}
                        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden space-y-0">
                          <div className="px-4 py-2.5 bg-slate-100 border-b border-slate-200">
                            <span className="text-xs font-black uppercase tracking-wider text-slate-800">
                              Section C: Order History
                            </span>
                          </div>

                          {/* 1. Cutting History */}
                          <div className="p-4 border-b border-slate-200 space-y-2">
                            <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wide">
                              Cutting History ({sortedCuttingEntries.length} Live Entries)
                            </h4>
                            <DragScrollDiv className="overflow-x-auto rounded-lg border border-slate-200">
                              <table className="w-full text-left text-xs">
                                <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-600">
                                  <tr>
                                    <th className="px-3 py-2">Date</th>
                                    <th className="px-3 py-2">Type</th>
                                    <th className="px-3 py-2">Cutter</th>
                                    <th className="px-3 py-2">Article</th>
                                    <th className="px-3 py-2">Size</th>
                                    <th className="px-3 py-2 text-right">Pairs</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {sortedCuttingEntries.length === 0 ? (
                                    <tr>
                                      <td colSpan={6} className="px-3 py-4 text-center text-slate-400">
                                        No live cutting entries linked to this order yet.
                                      </td>
                                    </tr>
                                  ) : (
                                    sortedCuttingEntries.map(entry => {
                                      const pairsVal = Math.abs(Number(entry.pairs ?? entry.totalQty ?? 0));
                                      const isExtra = entry.type === 'RECEIVE' && Boolean(entry.isExtraCutting);
                                      return (
                                        <tr key={entry.id} className={isExtra ? 'bg-rose-50 hover:bg-rose-100/70 text-rose-900 font-semibold' : 'hover:bg-slate-50'}>
                                          <td className="px-3 py-2 font-mono whitespace-nowrap">{formatDate(entry.date)}</td>
                                          <td className="px-3 py-2 whitespace-nowrap">
                                            <span
                                              className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                                isExtra
                                                  ? 'bg-rose-100 text-rose-800 border border-rose-300'
                                                  : entry.type === 'RECEIVE'
                                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                                    : entry.type === 'RETURN'
                                                      ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                                      : 'bg-amber-50 text-amber-800 border border-amber-200'
                                              }`}
                                            >
                                              {isExtra ? 'EXTRA CUTTING' : entry.type}
                                            </span>
                                          </td>
                                          <td className={`px-3 py-2 font-semibold ${isExtra ? 'text-rose-900' : 'text-slate-800'}`}>{entry.cutterName}</td>
                                          <td className={`px-3 py-2 font-bold ${isExtra ? 'text-rose-900' : 'text-slate-900'}`}>{entry.articleTitle || entry.article}</td>
                                          <td className={`px-3 py-2 font-mono ${isExtra ? 'text-rose-800' : 'text-slate-600'}`}>{entry.sizeName || entry.size || 'Standard'}</td>
                                          <td className={`px-3 py-2 text-right font-mono tabular-nums font-bold ${isExtra ? 'text-rose-700' : 'text-slate-900'}`}>
                                            {isExtra
                                              ? `${pairsVal.toLocaleString()} Pairs (Extra)`
                                              : entry.type === 'RETURN'
                                                ? `-${pairsVal.toLocaleString()}`
                                                : pairsVal.toLocaleString()}
                                          </td>
                                        </tr>
                                      );
                                    })
                                  )}
                                </tbody>
                              </table>
                            </DragScrollDiv>
                          </div>

                          {/* 2. Total History + Grand Total */}
                          <div className="p-4 space-y-2">
                            <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wide">
                              Total History &amp; Grand Total
                            </h4>
                            <DragScrollDiv className="overflow-x-auto rounded-lg border border-slate-200">
                              <table className="w-full text-left text-xs">
                                <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-600">
                                  <tr>
                                    <th className="px-3 py-2">Article</th>
                                    <th className="px-3 py-2">Size</th>
                                    <th className="px-3 py-2 text-right">Total Order Quantity</th>
                                    <th className="px-3 py-2 text-right">Cutting Received</th>
                                    <th className="px-3 py-2 text-right">Dispatched</th>
                                    <th className="px-3 py-2 text-right">Balance</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {totalHistoryRows.map((row, idx) => {
                                    const rowCuttingBalance = Math.max(0, row.ordered - row.received);
                                    const rowExtraCutting = row.received <= 0 ? 0 : Math.max(0, row.received - row.ordered);
                                    const isExtraRow = rowExtraCutting > 0;
                                    return (
                                    <tr key={idx} className={isExtraRow ? 'bg-rose-50/70 hover:bg-rose-50' : 'hover:bg-slate-50'}>
                                      <td className="px-3 py-2 font-bold text-slate-900">{row.article}</td>
                                      <td className="px-3 py-2 font-mono text-slate-600">{row.size}</td>
                                      <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold">
                                        {row.ordered.toLocaleString()}
                                      </td>
                                      <td className="px-3 py-2 text-right font-mono tabular-nums text-emerald-700 font-semibold">
                                        <span>{row.received.toLocaleString()}</span>
                                      </td>
                                      <td className="px-3 py-2 text-right font-mono tabular-nums text-blue-700 font-semibold">
                                        {row.dispatched.toLocaleString()}
                                      </td>
                                      <td className={`px-3 py-2 text-right font-mono tabular-nums font-bold ${isExtraRow ? 'text-rose-700' : 'text-slate-900'}`}>
                                        <span>{rowCuttingBalance.toLocaleString()} Pairs</span>
                                        {isExtraRow && (
                                          <span className="block text-[10px] font-black text-rose-700">
                                            Extra Cutting: {rowExtraCutting.toLocaleString()} Pairs
                                          </span>
                                        )}
                                      </td>
                                    </tr>
                                    );
                                  })}
                                </tbody>
                                <tfoot className="bg-slate-100 border-t-2 border-slate-300 font-black text-slate-900">
                                  <tr>
                                    <td className="px-3 py-2.5 uppercase" colSpan={2}>
                                      Grand Total (Sum of Article Totals)
                                    </td>
                                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                                      {live.totalOriginal.toLocaleString()}
                                    </td>
                                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-emerald-800">
                                      <span>{live.cuttingReceived.toLocaleString()}</span>
                                    </td>
                                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-blue-800">
                                      {live.dispatched.toLocaleString()}
                                    </td>
                                    <td className={`px-3 py-2.5 text-right font-mono tabular-nums ${live.extraCutting > 0 ? 'text-rose-700' : ''}`}>
                                      <span>{live.cuttingRemaining.toLocaleString()} Pairs</span>
                                      {live.extraCutting > 0 && (
                                        <span className="block text-[10px] font-black text-rose-700">
                                          Extra Cutting: {live.extraCutting.toLocaleString()} Pairs
                                        </span>
                                      )}
                                    </td>
                                  </tr>
                                </tfoot>
                              </table>
                            </DragScrollDiv>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Edit Company Modal (also accessible from Step 2) */}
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

        {sharedDeleteModalsJSX}
      </div>
    );
  }

  // =========================================================================
  // DUAL VIEW: ALL ORDERS MIXED (DEFAULT) OR BY COMPANIES
  // =========================================================================
  return (
    <div className="space-y-6 w-full min-w-0 pb-16">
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
        {/* Top Header + Static/Relative 2-Line Non-Overlapping Action Buttons */}
        <div className="relative space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h1 className="text-lg sm:text-2xl font-black text-slate-900 tracking-tight erp-wrap-text">
                {ordersViewMode === 'all_orders'
                  ? 'Customer Orders — All Orders'
                  : 'Customer Orders - By Companies'}
              </h1>
              <p className="text-xs text-slate-500 mt-0.5 erp-wrap-text">
                {ordersViewMode === 'all_orders'
                  ? 'Active orders appear at the top (newest first); completed & closed orders appear at the bottom. Click any order for full details.'
                  : 'Click any company card to open its dedicated orders list. Totals show Active Orders only.'}
              </p>
            </div>
            <span className="rounded-xl bg-slate-100 border border-slate-200 px-3 py-1.5 text-xs font-black font-mono text-slate-800">
              Active: {sortedAllOrders.length - closedOrdersTotalCount} - Closed: {closedOrdersTotalCount}
            </span>
          </div>

          {/* Static 2-Line Button Layout for Both Laptop & Mobile */}
          <div className="relative flex flex-col gap-2 pt-1">
            {/* Line 1: [ All Orders ] [ By Companies ] */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setOrdersViewMode('all_orders');
                  setSelectedCompanyName(null);
                  setExpandedOrderId(null);
                  setOpenOrderMenu(null);
                }}
                className={`inline-flex w-auto min-w-[120px] items-center justify-center gap-1.5 px-[14px] py-[8px] text-[13px] rounded-xl font-bold border transition cursor-pointer ${
                  ordersViewMode === 'all_orders'
                    ? 'bg-blue-600 border-blue-600 text-white shadow-sm'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-white hover:text-blue-700'
                }`}
              >
                <FileText className="w-4 h-4 shrink-0" />
                <span>All Orders</span>
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${
                    ordersViewMode === 'all_orders'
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
                  setExpandedOrderId(null);
                  setOpenOrderMenu(null);
                }}
                className={`inline-flex w-auto min-w-[120px] items-center justify-center gap-1.5 px-[14px] py-[8px] text-[13px] rounded-xl font-bold border transition cursor-pointer ${
                  ordersViewMode === 'by_companies'
                    ? 'bg-blue-600 border-blue-600 text-white shadow-sm'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-white hover:text-blue-700'
                }`}
              >
                <Building2 className="w-4 h-4 shrink-0" />
                <span>By Companies</span>
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${
                    ordersViewMode === 'by_companies'
                      ? 'bg-white/20 text-white'
                      : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  {allCompanyStats.length}
                </span>
              </button>
            </div>

            {/* Line 2: [ + Add Company ] [ + PO Order ] [ + New Order ] */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setIsAddCompanyOpen(true)}
                className="inline-flex w-auto min-w-[120px] items-center justify-center gap-1.5 px-[14px] py-[8px] text-[13px] rounded-xl font-bold border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 transition cursor-pointer"
              >
                <Building2 className="w-4 h-4 text-blue-600 shrink-0" />
                <span>+ Add Company</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveModule('po_orders')}
                className="inline-flex w-auto min-w-[120px] items-center justify-center gap-1.5 px-[14px] py-[8px] text-[13px] rounded-xl font-bold border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 transition cursor-pointer"
              >
                <ClipboardList className="w-4 h-4 text-indigo-600 shrink-0" />
                <span>+ PO Order</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenCreateOrder()}
                className="inline-flex w-auto min-w-[120px] items-center justify-center gap-1.5 px-[14px] py-[8px] text-[13px] rounded-xl font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-md shadow-blue-500/25 transition active:scale-95 cursor-pointer"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>+ New Order</span>
              </button>
            </div>
          </div>
        </div>

        {/* =============================================================== */}
        {/* VIEW 1 (DEFAULT): ALL ORDERS MIXED                              */}
        {/* =============================================================== */}
        {ordersViewMode === 'all_orders' ? (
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
        ) : (
          /* =============================================================== */
          /* VIEW 2: BY COMPANIES CARDS VIEW                                 */
          /* =============================================================== */
          <div className="space-y-5">
            {/* Search & Filter Bar */}
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2 border-t border-slate-100">
              <div className="relative flex-1 w-full">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                <input
                  type="text"
                  placeholder="Search Company or Search by Order No e.g. BESTWAY ORD-006"
                  value={companySearch}
                  onChange={e => setCompanySearch(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 text-xs sm:text-sm rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500/20 bg-white"
                />
              </div>

              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl w-full sm:w-auto">
                {(
                  [
                    ['all', `All (${allCompanyStats.length})`],
                    ['active', `Active (${activeCompaniesCount})`],
                    ['completed', `Completed (${allCompanyStats.length - activeCompaniesCount})`]
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setCompanyFilterTab(key)}
                    className={`flex-1 sm:flex-none px-3.5 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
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
              <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3 space-y-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-blue-800 block">
                  Matching Orders ({matchingOrdersFromSearch.length})
                </span>
                <div className="flex flex-wrap gap-2">
                  {matchingOrdersFromSearch.slice(0, 8).map(ord => (
                    <button
                      key={ord.id}
                      type="button"
                      onClick={() => handleOpenFullOrder(ord)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-blue-200 hover:border-blue-400 text-xs font-bold text-slate-800 shadow-2xs transition cursor-pointer"
                    >
                      <span className="font-mono text-blue-700">{ord.orderNo}</span>
                      <span className="text-slate-400">&middot;</span>
                      <span>{ord.customerName}</span>
                      <span className="text-slate-400">&middot;</span>
                      <span className="font-mono text-slate-600">{(ord.totalPairs || ord.totalQty || 0).toLocaleString()} Pairs</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Company Cards Grid */}
            {filteredCompanies.length === 0 ? (
              <div className="py-16 text-center text-slate-400 text-sm">
                <Building2 className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                <p>No companies found matching your search.</p>
                <button
                  type="button"
                  onClick={() => onOpenCreateOrder()}
                  className="mt-3 text-xs font-bold text-blue-600 hover:underline cursor-pointer"
                >
                  + Create Customer Order
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {filteredCompanies.map(comp => (
                  <div
                    key={comp.normalizedName}
                    onClick={() => handleSelectCompany(comp.name)}
                    className={`rounded-xl border p-4 sm:p-5 transition cursor-pointer flex flex-col justify-between gap-4 ${
                      comp.isCompleted
                        ? 'border-slate-200 bg-slate-50/70 hover:border-slate-300'
                        : 'border-slate-200 bg-white hover:border-blue-400 hover:shadow-sm'
                    }`}
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h2 className="text-base sm:text-lg font-black text-slate-900 truncate">
                            {comp.name}
                          </h2>
                          {(comp.company.contactPerson || comp.company.phone) && (
                            <p className="text-xs text-slate-500 mt-0.5 truncate">
                              {[comp.company.contactPerson, comp.company.phone].filter(Boolean).join(' · ')}
                            </p>
                          )}
                        </div>

                        <span
                          className={`shrink-0 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                            comp.isCompleted
                              ? 'bg-slate-200 text-slate-700'
                              : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          }`}
                        >
                          {comp.isCompleted ? 'Completed' : 'Active'}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 text-xs">
                        <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2">
                          <span className="text-[10px] font-bold uppercase text-slate-500 block">Active Orders</span>
                          <span className="font-mono font-black text-sm text-slate-900">
                            {comp.activeOrdersCount} {comp.activeOrdersCount === 1 ? 'Active Order' : 'Active Orders'}
                          </span>
                        </div>
                        <div className="rounded-lg bg-blue-50 border border-blue-200 px-3 py-2">
                          <span className="text-[10px] font-bold uppercase text-blue-700 block">Total Active Ordered</span>
                          <span className="font-mono font-black text-sm text-blue-800">
                            {comp.activeOrderedPairs.toLocaleString()} Pairs
                          </span>
                        </div>
                        <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2">
                          <span className="text-[10px] font-bold uppercase text-emerald-700 block">Fulfilled / Delivered</span>
                          <span className="font-mono font-black text-sm text-emerald-800">
                            {comp.activeDeliveredPairs.toLocaleString()} Pairs
                          </span>
                        </div>
                        <div className="rounded-lg bg-amber-50 border border-amber-300 px-3 py-2">
                          <span className="text-[10px] font-bold uppercase text-amber-800 block">Pending</span>
                          <span className="font-mono font-black text-sm text-red-700">
                            Pending: {comp.activePendingPairs.toLocaleString()} Pairs
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Card Actions */}
                    <div
                      className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2"
                      onClick={e => e.stopPropagation()}
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleOpenEditCompany(comp.company)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                          title="Edit Customer"
                        >
                          <Pencil className="w-3.5 h-3.5 text-slate-500" />
                          <span>Edit</span>
                        </button>
                        {canDeleteRecords && (
                          <button
                            type="button"
                            onClick={() => handleRequestDeleteCompany(comp)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-xs font-bold text-rose-700 cursor-pointer"
                            title="Delete Customer"
                          >
                            <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                            <span>Delete</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => toggleCompanyComplete(comp.name, !comp.isCompleted)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                          title={comp.isCompleted ? 'Reopen Customer' : 'Mark Customer Complete'}
                        >
                          {comp.isCompleted ? (
                            <>
                              <RotateCcw className="w-3.5 h-3.5 text-blue-600" />
                              <span>Reopen</span>
                            </>
                          ) : (
                            <>
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                              <span>Complete</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenCreateOrder(comp.name)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-xs font-bold text-blue-700 cursor-pointer"
                          title={`New Order for ${comp.name}`}
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>New Order</span>
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleSelectCompany(comp.name)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-2xs transition cursor-pointer"
                      >
                        <span>View Orders</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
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

      {sharedDeleteModalsJSX}
    </div>
  );
};
