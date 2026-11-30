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
  Lock
} from 'lucide-react';
import { useFactory } from '../context/FactoryContext';
import { formatDate, getOrderStatusBadge, safeStringCompare } from '../utils/factoryFormatters';
import { CustomerOrder, CompanyOrderStats, OrderCompany, CuttingEntry } from '../types/factory';
import { OrderDetailPage } from './OrderDetailPage';
import { PrivateKeyDeleteModal } from '../components/common/PrivateKeyDeleteModal';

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
    getCompanyStats,
    upsertOrderCompany,
    updateCompanyAndSyncOrders,
    toggleCompanyComplete,
    deleteOrderCompany,
    deleteCustomerOrder,
    closeCustomerOrder,
    reopenCustomerOrder,
    selectedOrderId,
    setSelectedOrderId,
    selectedCompanyName,
    setSelectedCompanyName,
    activeModule,
    setActiveModule
  } = useFactory();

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
  const [pendingCloseOrder, setPendingCloseOrder] = useState<CustomerOrder | null>(null);
  const [isClosingOrder, setIsClosingOrder] = useState(false);

  // Company Delete confirmation state
  const [companyToDelete, setCompanyToDelete] = useState<CompanyOrderStats | null>(null);

  // Add / Edit Company Modals
  const [isAddCompanyOpen, setIsAddCompanyOpen] = useState(false);
  const [addCompanyForm, setAddCompanyForm] = useState({
    name: '',
    contactPerson: '',
    phone: '',
    address: '',
    notes: ''
  });
  const [isSavingAddCompany, setIsSavingAddCompany] = useState(false);

  const [editingCompany, setEditingCompany] = useState<OrderCompany | null>(null);
  const [editCompanyForm, setEditCompanyForm] = useState({
    name: '',
    contactPerson: '',
    phone: '',
    address: '',
    notes: ''
  });
  const [isSavingEditCompany, setIsSavingEditCompany] = useState(false);

  const [showTopActions, setShowTopActions] = useState(true);
  const lastScrollYRef = useRef(0);

  // Smooth 0.3s Scroll Hide/Show for Top Action Buttons (All Orders / By Companies views only)
  useEffect(() => {
    lastScrollYRef.current = typeof window !== 'undefined' ? window.scrollY : 0;
    const handleScroll = () => {
      const currentY = window.scrollY || 0;
      const delta = currentY - lastScrollYRef.current;
      if (currentY <= 36) {
        setShowTopActions(true);
      } else if (delta > 6 && currentY > 56) {
        setShowTopActions(false);
      } else if (delta < -6) {
        setShowTopActions(true);
      }
      lastScrollYRef.current = currentY;
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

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
      setShowTopActions(true);
    };
    window.addEventListener('factory:reset-orders-view', handleReset);
    return () => window.removeEventListener('factory:reset-orders-view', handleReset);
  }, []);

  // Helper: Live deduplicated cutting entries per order (Single Source of Truth)
  const liveCuttingByOrderId = useMemo(() => {
    const map = new Map<string, CuttingEntry[]>();
    const seenIds = new Set<string>();

    (cuttingEntries || []).forEach(entry => {
      if (entry.isDeleted || entry.isDirectStock) return;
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
  }, [cuttingEntries, orders]);

  // Helper: Live deduplicated delivery history per order
  const liveDeliveriesByOrderId = useMemo(() => {
    const map = new Map<string, number>();
    const seenIds = new Set<string>();

    (deliveryHistory || []).forEach(d => {
      if (seenIds.has(d.id)) return;
      if (d.article && d.article.includes(',')) return;
      seenIds.add(d.id);

      const delCustNorm = (d.customerName || d.partyName || '').trim().toLowerCase();
      const matchedOrder =
        (d.orderId ? orders.find(o => o.id === d.orderId) : undefined) ||
        (d.customerOrderId ? orders.find(o => o.id === d.customerOrderId) : undefined) ||
        (!d.orderId && !d.customerOrderId && d.orderNo
          ? orders.find(o => o.orderNo === d.orderNo && (!delCustNorm || o.customerName.trim().toLowerCase() === delCustNorm))
          : undefined);

      if (!matchedOrder) return;
      map.set(matchedOrder.id, (map.get(matchedOrder.id) || 0) + (Number(d.quantity) || 0));
    });

    return map;
  }, [deliveryHistory, orders]);

  // Compute live summary metrics for a single order (Zero double counting)
  // Exact Formulas:
  // Remaining = Total Order Qty - Total Cutting Received (negative when Cutting > Order)
  // Stock Received = Stitching / non-cutting Stock ONLY (0 if none; NEVER copies cutting)
  // Pending = Total Order Qty - Dispatched
  const getOrderLiveMetrics = (order: CustomerOrder) => {
    const totalOriginal =
      Number(order.originalTotalPairs) || Number(order.totalPairs) || Number(order.totalQty) || 0;
    const entries = liveCuttingByOrderId.get(order.id) || [];

    let rawGiven = 0;
    let totalReceive = 0;
    let returnedCutting = 0;
    let flaggedExtraCutting = 0;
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
        if (e.isExtraCutting) {
          flaggedExtraCutting += Math.abs(Number(e.extraCuttingQty ?? qty) || qty);
        }
      } else if (e.type === 'RETURN') {
        returnedCutting += qty;
      }
    });

    const transferredOutTotal = (extraCuttingTransfers || [])
      .filter(t => t.sourceOrderId === order.id)
      .reduce((s, t) => s + (Number((t as any).qty ?? (t as any).transferQty) || 0), 0);
    const rawCuttingReceived = totalReceive - returnedCutting;
    const cuttingReceived = Math.max(0, rawCuttingReceived - transferredOutTotal);
    const cuttingGiven = rawGiven > 0 ? rawGiven : cuttingReceived;
    // Counted Cutting caps at Total Order Quantity; Balance >= 0; Extra Cutting = excess pairs
    const cuttingRemaining = Math.max(0, totalOriginal - cuttingReceived);
    const rawExtraCutting = rawCuttingReceived > totalOriginal ? (rawCuttingReceived - totalOriginal) : flaggedExtraCutting;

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

    const dispatched = liveDeliveriesByOrderId.get(order.id) || 0;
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

    const delByArtSz = new Map<string, number>();
    const seenDelIds = new Set<string>();
    const ordCustNorm = normalizeKey(order.customerName);
    (deliveryHistory || []).forEach(d => {
      if (seenDelIds.has(d.id)) return;
      if (d.article && d.article.includes(',')) return;
      const dCustNorm = normalizeKey(d.customerName || d.partyName);
      const matchOrd =
        d.orderId === order.id ||
        d.customerOrderId === order.id ||
        (!d.orderId && !d.customerOrderId && Boolean(order.orderNo && d.orderNo === order.orderNo) && (!dCustNorm || !ordCustNorm || dCustNorm === ordCustNorm));
      if (!matchOrd) return;
      seenDelIds.add(d.id);
      const artK = normalizeKey(d.article || 'Glove Article');
      const szK = normSz(d.size || 'Standard') || 'standard';
      const key = `${artK}___${szK}`;
      delByArtSz.set(key, (delByArtSz.get(key) || 0) + Math.abs(Number(d.quantity) || 0));
    });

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

    const netExtraCutting = Math.max(0, rawExtraCutting - transferredOutTotal);

    const isCuttingDone = totalOriginal > 0 && cuttingReceived >= totalOriginal && allSizesCuttingDone;
    const isDeliveredDone = totalOriginal > 0 && dispatched >= totalOriginal && allSizesDeliveredDone;
    const isClosed = order.status === 'Closed';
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
      entries,
      rowStage
    };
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
    return ord.status === 'Closed' || metrics.rowStage === 'closed' || metrics.rowStage === 'completed';
  };

  // Mixed All Orders sorted: Active on TOP (newest first), Completed/Delivered at BOTTOM (newest first)
  const sortedAllOrders = useMemo(() => {
    return [...orders].sort((a, b) => {
      const aDone = isOrderDone(a) ? 1 : 0;
      const bDone = isOrderDone(b) ? 1 : 0;
      if (aDone !== bDone) return aDone - bDone;
      const dateCmp = safeStringCompare(b.orderDate || b.createdAt, a.orderDate || a.createdAt);
      if (dateCmp !== 0) return dateCmp;
      const createdCmp = safeStringCompare(b.createdAt, a.createdAt);
      if (createdCmp !== 0) return createdCmp;
      return safeStringCompare(b.orderNo, a.orderNo);
    });
  }, [orders, liveCuttingByOrderId, liveDeliveriesByOrderId, stitchingHistory, stitchingOrders, stockLedger, extraCuttingTransfers]);

  const activeOrdersTotalCount = useMemo(
    () => sortedAllOrders.filter(o => !isOrderDone(o)).length,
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

  // Aggregate KPI totals
  const totalCompaniesCount = allCompanyStats.length;
  const activeCompaniesCount = allCompanyStats.filter(c => !c.isCompleted).length;
  const grandTotalPairs = allCompanyStats.reduce((s, c) => s + c.totalPairsLifetime, 0);
  const grandDispatchedPairs = allCompanyStats.reduce((s, c) => s + c.totalDeliveredPairs, 0);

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
    setIsSavingAddCompany(true);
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
    } finally {
      setIsSavingAddCompany(false);
    }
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
    setIsSavingEditCompany(true);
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
    } finally {
      setIsSavingEditCompany(false);
    }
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
      <PrivateKeyDeleteModal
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

      <PrivateKeyDeleteModal
        isOpen={Boolean(companyToDelete)}
        title={`Delete Company: ${companyToDelete?.name || ''}?`}
        itemLabel={companyToDelete ? `${companyToDelete.name} (${companyToDelete.totalOrdersCount} orders)` : ''}
        description={
          companyToDelete && companyToDelete.totalOrdersCount > 0
            ? `Warning: This company has ${companyToDelete.totalOrdersCount} orders. Deleting this company will also delete all its orders & linked records and archive everything safely in Recycle Bin.`
            : 'This company will be removed from the Customer Companies directory and archived safely in Recycle Bin.'
        }
        confirmButtonLabel={
          companyToDelete && companyToDelete.totalOrdersCount > 0
            ? `Delete Company + ${companyToDelete.totalOrdersCount} Orders`
            : 'Delete Company'
        }
        onClose={() => setCompanyToDelete(null)}
        onConfirm={handleConfirmDeleteCompany}
      />

      {pendingCloseOrder && (
        <div
          onClick={e => {
            if (e.target === e.currentTarget && !isClosingOrder) setPendingCloseOrder(null);
          }}
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/65 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between">
              <h3 className="font-black text-sm flex items-center gap-2">
                <Lock className="w-4 h-4 text-amber-400" />
                <span>Close Order #{pendingCloseOrder.orderNo}?</span>
              </h3>
              <button
                type="button"
                disabled={isClosingOrder}
                onClick={() => setPendingCloseOrder(null)}
                className="p-1 rounded-lg hover:bg-white/15 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 text-xs text-slate-700 space-y-2">
              <p className="font-semibold">Kya aap is Order ko Close karna chahti hain?</p>
              <p className="text-slate-500">
                Customer: <strong>{pendingCloseOrder.customerName}</strong> &bull; Order Close hone ke baad aap jab chahein Re-Open kar sakti hain.
              </p>
            </div>
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isClosingOrder}
                onClick={() => setPendingCloseOrder(null)}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-200 hover:bg-slate-300 text-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isClosingOrder}
                onClick={async () => {
                  setIsClosingOrder(true);
                  try {
                    await closeCustomerOrder(pendingCloseOrder.id);
                    setPendingCloseOrder(null);
                  } finally {
                    setIsClosingOrder(false);
                  }
                }}
                className="px-4 py-2 rounded-xl text-xs font-black bg-slate-900 hover:bg-slate-800 text-white cursor-pointer disabled:opacity-50"
              >
                {isClosingOrder ? 'Closing...' : 'YES - Close Order'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );

  // =========================================================================
  // STEP 4: FULL ORDER DETAIL VIEW (inside Customer Orders)
  // =========================================================================
  if (selectedOrderId && (activeModule === 'order_detail' || activeModule === 'orders')) {
    const activeOrder = orders.find(o => o.id === selectedOrderId);
    const activeCompanyLabel = selectedCompanyName || activeOrder?.customerName || 'Company';

    return (
      <div className="space-y-4 max-w-7xl mx-auto">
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

    // Sort Active on top, Completed/Delivered at bottom, newest first
    const companyOrdersSorted = [...companyOrdersRaw].sort((a, b) => {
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

    const compTotalOrders = companyOrdersRaw.length;
    const compTotalPairs = compStats?.totalPairsLifetime || companyOrdersRaw.reduce(
      (sum, o) => sum + (Number(o.originalTotalPairs) || Number(o.totalPairs) || Number(o.totalQty) || 0),
      0
    );
    const compInStock = compStats?.companyInStock || 0;
    const compFulfilled = compStats?.totalDeliveredPairs || 0;

    return (
      <div className="space-y-5 max-w-7xl mx-auto pb-16">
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
                <span><strong className="text-slate-900">{compTotalOrders}</strong> Orders</span>
                <span className="text-slate-300">&middot;</span>
                <span><strong className="text-blue-700">{compTotalPairs.toLocaleString()}</strong> Total Pairs</span>
                <span className="text-slate-300">&middot;</span>
                <span><strong className="text-emerald-700">{compInStock.toLocaleString()}</strong> In Stock</span>
                <span className="text-slate-300">&middot;</span>
                <span><strong className="text-slate-900">{compFulfilled.toLocaleString()}</strong> Fulfilled</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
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
                  <button
                    type="button"
                    onClick={() => handleRequestDeleteCompany(compStats)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-bold border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 transition cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                    <span>Delete</span>
                  </button>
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

          {/* Search & Stage Filter inside Company */}
          <div className="mt-5 pt-4 border-t border-slate-100 flex flex-col sm:flex-row items-center gap-3">
            <div className="relative flex-1 w-full">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Search order # or article inside this company..."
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
                    if (entry.isExtraCutting) {
                      existing.extraCutting += Math.abs(Number(entry.extraCuttingQty ?? qty) || qty);
                    }
                  } else if (entry.type === 'RETURN') {
                    existing.received -= qty;
                  }
                  summaryMap.set(key, existing);
                });

                (deliveryHistory || []).forEach(del => {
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
                  existing.dispatched += Math.abs(Number(del.quantity) || 0);
                  summaryMap.set(key, existing);
                });

                const totalHistoryRows = Array.from(summaryMap.values());
                const receivedPct =
                  live.totalOriginal > 0 ? Math.min(100, Math.round((live.cuttingReceived / live.totalOriginal) * 100)) : 0;
                const stockPct =
                  live.totalOriginal > 0 ? Math.min(100, Math.round((live.stockReceived / live.totalOriginal) * 100)) : 0;
                const dispatchedPct =
                  live.totalOriginal > 0 ? Math.min(100, Math.round((live.dispatched / live.totalOriginal) * 100)) : 0;
                const pendingPct =
                  live.totalOriginal > 0 ? Math.min(100, Math.round((live.remaining / live.totalOriginal) * 100)) : 0;

                const rowWrapperBg = 'bg-white';
                const rowHoverBg = isExpanded ? 'bg-blue-50/60 border-b border-blue-100' : 'hover:bg-blue-50/40';

                return (
                  <div key={ord.id} className={rowWrapperBg}>
                    {/* Order Summary Row — Clicking opens Full Order Details */}
                    <div
                      onClick={() => handleOpenFullOrder(ord)}
                      className={`px-4 sm:px-6 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 cursor-pointer transition ${rowHoverBg}`}
                    >
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 min-w-0">
                        <span className="inline-flex items-center gap-2 shrink-0">
                          <span className={`w-3 h-3 rounded-full border ${dotColorClass}`} />
                          <span className="font-mono font-black text-sm sm:text-base text-blue-700">
                            {ord.orderNo}
                          </span>
                        </span>
                        <span className="text-xs text-slate-500 font-mono tabular-nums shrink-0">
                          {formatDate(ord.orderDate)}
                        </span>
                        <span className="text-xs font-semibold text-slate-700 truncate max-w-[320px]">
                          {articleCount} {articleCount === 1 ? 'Article' : 'Articles'}
                          {uniqueArticles.length > 0 ? ` (${uniqueArticles.join(', ')})` : ''}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-between lg:justify-end gap-3 shrink-0">
                        <div className="flex items-center gap-2.5">
                          <span className="font-mono tabular-nums font-black text-sm text-slate-900">
                            {live.totalOriginal.toLocaleString()} Pairs
                          </span>
                          <div className="hidden sm:flex items-center gap-1.5 min-w-[100px]">
                            <div className="w-16 h-2 rounded-full bg-slate-200 overflow-hidden">
                              <div
                                style={{ width: `${dispatchedPct}%` }}
                                className={`h-full rounded-full ${isOrdCompleted ? 'bg-emerald-600' : 'bg-blue-600'}`}
                              />
                            </div>
                            <span className="text-[11px] font-mono font-bold text-slate-600">{dispatchedPct}%</span>
                          </div>
                        </div>

                        {live.extraCutting > 0 && (
                          <span className="inline-flex items-center gap-1 rounded-md border border-rose-300 bg-rose-100 px-2 py-0.5 font-mono tabular-nums text-[11px] font-black text-rose-700">
                            <span className="rounded bg-rose-600 px-1 py-0.5 text-[9px] font-black uppercase text-white">Extra</span>
                            Extra Cutting: {live.extraCutting.toLocaleString()} Pairs
                          </span>
                        )}
                        <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${badge.bg}`}>
                          {badge.label}
                        </span>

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
                          <button
                            type="button"
                            onClick={() => onEditOrder?.(ord)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold bg-orange-500 hover:bg-orange-600 text-white transition cursor-pointer"
                            title="Edit Order"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenCuttingForOrder(ord.id)}
                            className="p-1.5 rounded-lg text-amber-700 hover:bg-amber-100 transition cursor-pointer"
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
                          <button
                            type="button"
                            onClick={() => setOrderToDelete(ord)}
                            className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-100 transition cursor-pointer"
                            title="Delete Order"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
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
                          <div className="overflow-x-auto">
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
                          </div>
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
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                            {[
                              {
                                label: '1. Cutting Received',
                                qty: live.cuttingReceived,
                                pct: receivedPct,
                                barClass: 'bg-amber-500'
                              },
                              {
                                label: '2. Stock Received',
                                qty: live.stockReceived,
                                pct: stockPct,
                                barClass: 'bg-blue-600'
                              },
                              {
                                label: '3. Billed / Dispatched',
                                qty: live.dispatched,
                                pct: dispatchedPct,
                                barClass: 'bg-emerald-600'
                              },
                              {
                                label: '4. Pending',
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
                            <div className="overflow-x-auto rounded-lg border border-slate-200">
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
                            </div>
                          </div>

                          {/* 2. Total History + Grand Total */}
                          <div className="p-4 space-y-2">
                            <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wide">
                              Total History &amp; Grand Total
                            </h4>
                            <div className="overflow-x-auto rounded-lg border border-slate-200">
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
                                    const rowExtraCutting = Math.max(0, row.received - row.ordered) || row.extraCutting;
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
                            </div>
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
                <h3 className="font-bold text-sm">Edit Company: {editingCompany.name}</h3>
                <button type="button" onClick={() => setEditingCompany(null)} className="p-1 rounded-lg hover:bg-white/10">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <form onSubmit={handleSaveEditCompany} className="p-5 space-y-3 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Company Name *</label>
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
    <div className="space-y-6 max-w-7xl mx-auto pb-16">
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
        </div>
        <div className="bg-white rounded-2xl p-3.5 sm:p-5 border border-slate-200 shadow-xs min-w-0">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600 block erp-wrap-text">
            Fulfilled / Dispatched
          </span>
          <div className="text-lg sm:text-2xl font-black text-slate-900 mt-1 font-mono tabular-nums">
            {grandDispatchedPairs.toLocaleString()}
          </div>
        </div>
      </div>

      {/* Main Container Card */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-3.5 sm:p-6 space-y-4 sm:space-y-5">
        {/* Top Header + Clean 2-Line Non-Overlapping Action Buttons with Smooth 0.3s Scroll Hide/Show */}
        <div className="space-y-3">
          <div>
            <h1 className="text-lg sm:text-2xl font-black text-slate-900 tracking-tight erp-wrap-text">
              {ordersViewMode === 'all_orders'
                ? 'Customer Orders — All Orders'
                : 'Customer Orders — By Companies'}
            </h1>
            <p className="text-xs text-slate-500 mt-0.5 erp-wrap-text">
              {ordersViewMode === 'all_orders'
                ? 'Active orders appear at the top (newest first); completed & delivered orders automatically move to the bottom. Click any order for full details.'
                : 'Click any company card to open its dedicated orders list.'}
            </p>
          </div>

          {/* Static/Relative 2-Line Action Buttons — Smooth 0.3s Scroll Hide/Show */}
          <div
            className={`relative overflow-hidden transition-all duration-300 ease-in-out ${
              showTopActions
                ? 'max-h-[240px] opacity-100 translate-y-0 pt-1'
                : 'max-h-0 opacity-0 -translate-y-2 pointer-events-none'
            }`}
          >
            <div className="flex flex-col gap-2.5">
              {/* Line 1: [ All Orders ] [ By Companies ] */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setOrdersViewMode('all_orders');
                    setSelectedCompanyName(null);
                    setExpandedOrderId(null);
                    setShowTopActions(true);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-bold border transition cursor-pointer ${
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
                    setShowTopActions(true);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-bold border transition cursor-pointer ${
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

              {/* Line 2: [ + Add Company ] [ + New Order ] */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsAddCompanyOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-bold border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 transition cursor-pointer"
                >
                  <Building2 className="w-4 h-4 text-blue-600 shrink-0" />
                  <span>+ Add Company</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenCreateOrder()}
                  className="inline-flex items-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-md shadow-blue-500/25 transition active:scale-95 cursor-pointer"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span>+ New Order</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* =============================================================== */}
        {/* VIEW 1 (DEFAULT): ALL ORDERS MIXED                              */}
        {/* =============================================================== */}
        {ordersViewMode === 'all_orders' ? (
          <div className="space-y-4">
            {/* Search & Filter Bar */}
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2 border-t border-slate-100">
              <div className="relative flex-1 w-full">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                <input
                  type="text"
                  placeholder="Search by Order No, Company Name, or Article (e.g. ORD-006, BESTWAY)..."
                  value={allOrdersSearch}
                  onChange={e => setAllOrdersSearch(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 text-xs sm:text-sm rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500/20 bg-white"
                />
              </div>

              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl w-full sm:w-auto">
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
            {filteredAllOrders.length === 0 ? (
              <div className="py-16 text-center text-slate-400 text-sm border border-dashed border-slate-200 rounded-xl">
                <FileText className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                <p>No customer orders found matching your criteria.</p>
                <button
                  type="button"
                  onClick={() => onOpenCreateOrder()}
                  className="mt-3 text-xs font-bold text-blue-600 hover:underline cursor-pointer"
                >
                  + Create New Customer Order
                </button>
              </div>
            ) : (() => {
              const isDefaultTopSlice = !allOrdersSearch.trim() && allOrdersFilterTab === 'all' && !showAllOrdersList;
              const visibleAllOrders = isDefaultTopSlice ? filteredAllOrders.slice(0, 6) : filteredAllOrders;
              return (
                <div className="space-y-3">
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
                          ? Math.min(100, Math.round((live.dispatched / live.totalOriginal) * 100))
                          : 0;
                      const cuttingPct =
                        live.totalOriginal > 0
                          ? Math.min(100, Math.round((live.cuttingReceived / live.totalOriginal) * 100))
                          : 0;
                      const sizeRows = extractOrderSizeRows(ord);
                      const uniqueArticles = Array.from(new Set(sizeRows.map(r => r.article)));

                      return (
                        <div
                          key={`${ord.id}-mob`}
                          onClick={() => handleOpenFullOrder(ord)}
                          className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs space-y-2.5 cursor-pointer hover:border-blue-300 transition"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className={`w-2.5 h-2.5 rounded-full border shrink-0 ${dotColorClass}`} />
                                <h3 className="text-[14px] font-bold text-slate-900 erp-wrap-text">
                                  {ord.customerName}
                                </h3>
                              </div>
                              <div className="text-[11px] font-mono text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2">
                                <span className="font-bold text-blue-700">{ord.orderNo}</span>
                                <span>&bull;</span>
                                <span>{formatDate(ord.orderDate)}</span>
                              </div>
                            </div>
                            <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${badge.bg}`}>
                              {badge.label}
                            </span>
                          </div>

                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="text-[11px] text-slate-600 erp-wrap-text flex-1 min-w-0">
                              {uniqueArticles.length > 0 ? uniqueArticles.join(', ') : 'Customer Order'}
                            </span>
                            <span className="font-mono tabular-nums font-black text-[15px] text-slate-900 shrink-0">
                              {live.totalOriginal.toLocaleString()} Pairs
                            </span>
                          </div>

                          {live.extraCutting > 0 && (
                            <div>
                              <span className="inline-block rounded border border-rose-300 bg-rose-50 px-2 py-0.5 font-mono text-[10px] font-bold text-rose-700">
                                Extra Cutting: {live.extraCutting.toLocaleString()} Pairs
                              </span>
                            </div>
                          )}

                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[11px] font-mono font-bold">
                              <span className="text-slate-600">
                                Delivered: {live.dispatched.toLocaleString()} / {live.totalOriginal.toLocaleString()}
                              </span>
                              <span className={isCompleted ? 'text-emerald-700' : 'text-blue-700'}>
                                {dispatchedPct}%
                              </span>
                            </div>
                            <div className="w-full h-1.5 rounded-full bg-slate-200 overflow-hidden">
                              <div
                                style={{ width: `${dispatchedPct}%` }}
                                className={`h-full rounded-full ${isCompleted ? 'bg-emerald-600' : 'bg-blue-600'}`}
                              />
                            </div>
                            <div className="text-[10px] font-mono text-slate-500">
                              Cutting: {cuttingPct}% ({live.cuttingReceived.toLocaleString()} Pairs)
                            </div>
                          </div>

                          {/* Clean 1-Line Non-Overlapping Card Actions: View (Blue) | Edit (Orange) | Delete (Red Icon) */}
                          <div
                            className="flex items-center gap-2 pt-2 border-t border-slate-100"
                            onClick={e => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              onClick={() => handleOpenFullOrder(ord)}
                              className="flex-1 py-1.5 px-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold text-center transition cursor-pointer"
                            >
                              View
                            </button>
                            <button
                              type="button"
                              onClick={() => onEditOrder?.(ord)}
                              className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 px-3 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold text-center transition cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setOrderToDelete(ord)}
                              className="p-2 rounded-lg border border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100 transition cursor-pointer shrink-0"
                              title={`Delete Order #${ord.orderNo}`}
                              aria-label={`Delete Order #${ord.orderNo}`}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* DESKTOP TABLE (>= 769px) */}
                  <div className="erp-desktop-only border border-slate-200 rounded-xl overflow-x-auto max-h-[680px]">
                    <table className="w-full min-w-[1090px] table-fixed border-collapse text-left">
                      <colgroup>
                        <col className="w-[120px]" />
                        <col className="w-[180px]" />
                        <col className="w-[105px]" />
                        <col className="w-[110px]" />
                        <col className="w-[125px]" />
                        <col className="w-[225px]" />
                        <col className="w-[225px]" />
                      </colgroup>
                      <thead className="sticky top-0 z-20 bg-slate-50 border-b border-slate-200 text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
                        <tr className="h-11 bg-slate-50">
                          <th className="px-3 py-2.5 bg-slate-50 border-b border-slate-200 whitespace-nowrap overflow-hidden">Order No</th>
                          <th className="px-3 py-2.5 bg-slate-50 border-b border-slate-200 whitespace-nowrap overflow-hidden">Company Name</th>
                          <th className="px-3 py-2.5 bg-slate-50 border-b border-slate-200 whitespace-nowrap overflow-hidden">Order Date</th>
                          <th className="px-3 py-2.5 bg-slate-50 border-b border-slate-200 text-right whitespace-nowrap overflow-hidden">Total Pairs</th>
                          <th className="px-3 py-2.5 bg-slate-50 border-b border-slate-200 whitespace-nowrap overflow-hidden">Status</th>
                          <th className="px-3 py-2.5 bg-slate-50 border-b border-slate-200 whitespace-nowrap overflow-hidden text-xs font-black tracking-wider text-slate-700">Progress</th>
                          <th className="sticky right-0 z-30 bg-slate-50 border-b border-slate-200 px-3 py-2.5 text-right whitespace-nowrap text-xs font-black tracking-wider text-slate-700 shadow-[-2px_0_5px_rgba(0,0,0,0.05)]">Actions</th>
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
                          const badge = isClosed
                            ? { label: 'Closed', bg: 'bg-slate-200 text-slate-800 border-slate-300' }
                            : isCompleted
                              ? { label: 'Completed', bg: 'bg-emerald-100 text-emerald-900 border-emerald-300' }
                              : isCuttingDone
                                ? { label: 'Cutting Done', bg: 'bg-amber-100 text-amber-900 border-amber-300' }
                                : getOrderStatusBadge(ord.status);
                          const dispatchedPct =
                            live.totalOriginal > 0
                              ? Math.min(100, Math.round((live.dispatched / live.totalOriginal) * 100))
                              : 0;
                          const cuttingPct =
                            live.totalOriginal > 0
                              ? Math.min(100, Math.round((live.cuttingReceived / live.totalOriginal) * 100))
                              : 0;
                          const sizeRows = extractOrderSizeRows(ord);
                          const uniqueArticles = Array.from(new Set(sizeRows.map(r => r.article)));

                          return (
                            <tr
                              key={ord.id}
                              onClick={() => handleOpenFullOrder(ord)}
                              className="h-14 bg-white hover:bg-blue-50/40 cursor-pointer transition group"
                            >
                              {/* Order No */}
                              <td className="px-3 py-1.5 overflow-hidden whitespace-nowrap align-middle">
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className={`w-2.5 h-2.5 rounded-full border shrink-0 ${dotColorClass}`} />
                                  <span className="font-mono font-black text-xs sm:text-sm text-blue-700 truncate">
                                    {ord.orderNo}
                                  </span>
                                </div>
                              </td>

                              {/* Company Name */}
                              <td className="px-3 py-1.5 overflow-hidden whitespace-nowrap align-middle">
                                <div className="min-w-0">
                                  <div className="font-black text-xs sm:text-sm text-slate-900 truncate flex items-center gap-1.5">
                                    <Building2 className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                                    <span className="truncate">{ord.customerName}</span>
                                  </div>
                                  <div className="text-[10px] text-slate-500 truncate leading-tight">
                                    {uniqueArticles.length > 0
                                      ? uniqueArticles.join(', ')
                                      : 'Customer Order'}
                                  </div>
                                </div>
                              </td>

                              {/* Order Date */}
                              <td className="px-3 py-1.5 overflow-hidden whitespace-nowrap align-middle text-xs font-mono tabular-nums text-slate-600">
                                {formatDate(ord.orderDate)}
                              </td>

                              {/* Total Pairs */}
                              <td className="px-3 py-1.5 overflow-hidden whitespace-nowrap align-middle text-right">
                                <span className="font-mono tabular-nums font-black text-xs sm:text-sm text-slate-900">
                                  {live.totalOriginal.toLocaleString()}{' '}
                                  <span className="text-[10px] font-semibold text-slate-500">Pairs</span>
                                </span>
                              </td>

                              {/* Status */}
                              <td className="px-3 py-1.5 overflow-hidden whitespace-nowrap align-middle">
                                <div className="flex flex-col items-start gap-0.5 min-w-0">
                                  <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold leading-tight truncate max-w-full ${badge.bg}`}>
                                    {badge.label}
                                  </span>
                                  {live.extraCutting > 0 && (
                                    <span className="rounded border border-rose-300 bg-rose-100 px-1.5 py-0.5 font-mono text-[9px] font-black text-rose-700 leading-none truncate max-w-full">
                                      Extra: {live.extraCutting.toLocaleString()}
                                    </span>
                                  )}
                                </div>
                              </td>

                              {/* Progress */}
                              <td className="px-3 py-1.5 overflow-hidden whitespace-nowrap align-middle">
                                <div className="w-full flex flex-col justify-center gap-1">
                                  <div className="flex items-center justify-between text-[11px] font-mono font-bold leading-none gap-1">
                                    <span className="text-slate-700 truncate">
                                      {live.dispatched.toLocaleString()} / {live.totalOriginal.toLocaleString()}
                                    </span>
                                    <span className={`shrink-0 ${isCompleted ? 'text-emerald-700' : 'text-blue-700'}`}>
                                      {dispatchedPct}% Delivered
                                    </span>
                                  </div>
                                  <div className="w-full h-1.5 rounded-full bg-slate-200 overflow-hidden">
                                    <div
                                      style={{ width: `${dispatchedPct}%` }}
                                      className={`h-full rounded-full transition-all ${
                                        isCompleted ? 'bg-emerald-600' : 'bg-blue-600'
                                      }`}
                                    />
                                  </div>
                                  <div className="text-[10px] text-slate-500 font-mono leading-none truncate">
                                    Cutting: {cuttingPct}% ({live.cuttingReceived.toLocaleString()})
                                  </div>
                                </div>
                              </td>

                              {/* Sticky Right Actions — 3 Clean Non-Overlapping Buttons on One Line: [ View ] [ Edit ] [ Delete ] */}
                              <td
                                className="sticky right-0 z-10 bg-white group-hover:bg-blue-50 px-3 py-1.5 whitespace-nowrap align-middle shadow-[-2px_0_5px_rgba(0,0,0,0.05)]"
                                onClick={e => e.stopPropagation()}
                              >
                                <div className="flex items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => handleOpenFullOrder(ord)}
                                    className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold text-center transition cursor-pointer shrink-0"
                                    title="View Full Order"
                                  >
                                    View
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onEditOrder?.(ord)}
                                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-[11px] font-bold text-center transition cursor-pointer shrink-0"
                                    title={`Edit Order #${ord.orderNo}`}
                                  >
                                    <Pencil className="w-3 h-3" />
                                    <span>Edit</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setOrderToDelete(ord)}
                                    className="w-8 h-8 shrink-0 flex items-center justify-center rounded-lg text-rose-600 hover:bg-rose-100 transition cursor-pointer"
                                    title={`Delete Order #${ord.orderNo}`}
                                    aria-label={`Delete Order #${ord.orderNo}`}
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  {!allOrdersSearch.trim() && allOrdersFilterTab === 'all' && filteredAllOrders.length > 6 && (
                    <div className="flex justify-center pt-1">
                      <button
                        type="button"
                        onClick={() => setShowAllOrdersList(prev => !prev)}
                        className="px-4 py-2 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-xs font-bold text-blue-800 transition cursor-pointer"
                      >
                        {showAllOrdersList
                          ? 'Show Less - Sirf Active Dikhao'
                          : `View All Orders (${filteredAllOrders.length})`}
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

                      <div className="grid grid-cols-3 gap-2 pt-1 text-xs">
                        <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2">
                          <span className="text-[10px] font-bold uppercase text-slate-500 block">Total Orders</span>
                          <span className="font-mono font-black text-sm text-slate-900">{comp.totalOrdersCount}</span>
                        </div>
                        <div className="rounded-lg bg-blue-50 border border-blue-200 px-3 py-2">
                          <span className="text-[10px] font-bold uppercase text-blue-700 block">Total Pairs</span>
                          <span className="font-mono font-black text-sm text-blue-800">{comp.totalPairsLifetime.toLocaleString()}</span>
                        </div>
                        <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2">
                          <span className="text-[10px] font-bold uppercase text-emerald-700 block">In Stock</span>
                          <span className="font-mono font-black text-sm text-emerald-800">{comp.companyInStock.toLocaleString()}</span>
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
                          title="Edit Company"
                        >
                          <Pencil className="w-3.5 h-3.5 text-slate-500" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRequestDeleteCompany(comp)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-xs font-bold text-rose-700 cursor-pointer"
                          title="Delete Company"
                        >
                          <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                          <span>Delete</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleCompanyComplete(comp.name, !comp.isCompleted)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                          title={comp.isCompleted ? 'Reopen Company' : 'Mark Company Complete'}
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
                  {isSavingAddCompany ? 'Saving...' : 'Add Company'}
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
              <h3 className="font-bold text-sm">Edit Company: {editingCompany.name}</h3>
              <button type="button" onClick={() => setEditingCompany(null)} className="p-1 rounded-lg hover:bg-white/10">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveEditCompany} className="p-5 space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Company Name *</label>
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
};
