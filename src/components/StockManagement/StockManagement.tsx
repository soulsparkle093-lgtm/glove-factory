import React, { useState, useMemo, useEffect, useRef } from 'react';
import { 
  Boxes, 
  Search, 
  ArrowDownLeft, 
  ArrowUpRight, 
  ArrowLeft,
  X, 
  Pencil, 
  Trash2, 
  Plus,
  RotateCcw,
  CheckCircle2,
  Calendar, 
  Clock, 
  User, 
  FileText,
  AlertCircle,
  Loader2,
  Truck,
  ChevronDown,
  ChevronUp,
  ChevronRight,
  Layers,
  PackageCheck,
  Check,
  AlertTriangle,
  RefreshCw,
  ArrowRightLeft,
  Download,
  Printer
} from 'lucide-react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { useFactory } from '../../context/FactoryContext';
import { DistinctArticleStock, StockInHistoryItem, StockOutHistoryItem } from '../../types/factory';
import { formatCurrency, formatDate, getTodayKarachiDate, isOrderInactiveStatus, safeStringCompare, toPlainDateYMD } from '../../utils/factoryFormatters';
import { AdminDeleteCodeModal } from '../common/AdminDeleteCodeModal';
import { BulkDeleteBar } from '../common/BulkDeleteControls';
import { ActionConfirmModal } from '../common/ActionConfirmModal';
import { DuplicateConfirmModal } from '../common/DuplicateConfirmModal';
import { ExtraDeliveryConfirmModal, ExtraDeliveryLineBreakdown } from '../common/ExtraDeliveryConfirmModal';
import { buildSameEntryMessage, useSubmitLock } from '../../utils/formHelpers';
import { DragScrollDiv } from '../../hooks/useDragToScroll';
import { openPdfInViewer } from '../../utils/pdfViewerBus';
import { canonicalSizeKey, isReturnInwardEntry, normalizeTextKey } from '../../utils/deliveryCalculations';
import { isNonStockLedgerEntryName } from '../../utils/stockFilters';
import { 
  db, 
  collection, 
  doc, 
  setDoc, 
  updateDoc, 
  increment, 
  arrayUnion 
} from '../../firebase';

const normalizeStockSize = (rawSize?: string): string => {
  const key = canonicalSizeKey(rawSize);
  return !key || key === 'std' || key === 'standard' || key === 'unspecified' || key === '-' ? 'standard' : key;
};

export const StockManagement: React.FC = () => {
  const { 
    orders = [],
    stitchingOrders = [],
    stockManagement = [],
    articleStock = [],
    deliveryHistory = [],
    exportBills = [],
    cuttingEntries = [],
    cuttingTransactions = [],
    stockLedger = [],
    settings,
    resyncStockFromHistory,
    getDistinctArticles, 
    getStockInHistory, 
    getStockOutHistory,
    getArticleSizeBreakdown,
    getSizeDetailHistory,
    getOrderDerivedMetrics,
    addStockReceipt,
    deliverFromStock,
    updateCuttingEntry,
    deleteCuttingEntry,
    deleteStockInEntry,
    updateArticleName,
    deleteWholeArticle,
    restoreArticle,
    deletedProductsList = [],
    deletedCuttingIdsList = [],
    deletedDeliveryIdsList = [],
    updateCuttingReturn,
    deleteCuttingReturn,
    updateStockDelivery,
    deleteStockDelivery,
    deleteBulkDeliveryPass,
    clearAllStockOutData,
    invoices = [],
    extraCuttingTransfers = [],
    showToast,
    activeCompanyId,
    canDeleteRecords
  } = useFactory();

  // State for renaming article across stock and cutting entries
  const [editingArticleName, setEditingArticleName] = useState<string | null>(null);
  const [editArticleNewName, setEditArticleNewName] = useState('');
  const [isSavingArticleRename, setIsSavingArticleRename] = useState(false);
  const { isLocked: isSaveLocked, runWithLock: runSaveWithLock } = useSubmitLock(2000);

  // State for deleting entire article
  const [deletingArticleName, setDeletingArticleName] = useState<string | null>(null);
  const [showDeletedArticles, setShowDeletedArticles] = useState(false);
  const [restoringArticleName, setRestoringArticleName] = useState<string | null>(null);

  // Delivery Edit & Delete states for Stock OUT
  interface DeliveryEditTarget {
    id: string;
    groupId?: string;
    customerName: string;
    orderId?: string;
    orderNo?: string;
    referenceNo?: string;
    date: string;
    article: string;
    size: string;
    quantity: number;
    rawDelivery?: any;
  }
  const [editingDelivery, setEditingDelivery] = useState<DeliveryEditTarget | null>(null);
  const [editDeliveryForm, setEditDeliveryForm] = useState({
    customerName: '',
    orderId: '',
    date: '',
    article: '',
    size: '',
    quantity: ''
  });
  const [isSavingDeliveryEdit, setIsSavingDeliveryEdit] = useState(false);

  interface DeliveryDeleteTarget {
    id: string;
    customerName: string;
    orderId?: string;
    orderNo?: string;
    referenceNo?: string;
    date?: string;
    billNo?: string;
    gatePassNo?: string;
    totalPairs: number;
    items: Array<{ id: string; article: string; size: string; quantity: number; orderNo?: string; orderId?: string }>;
  }
  const [deletingDelivery, setDeletingDelivery] = useState<DeliveryDeleteTarget | null>(null);
  const [isRebuildingStock, setIsRebuildingStock] = useState(false);
  const [resyncingArticleName, setResyncingArticleName] = useState<string | null>(null);
  const [isClearAllStockOutOpen, setIsClearAllStockOutOpen] = useState(false);
  const [isSyncCheckModalOpen, setIsSyncCheckModalOpen] = useState(false);
  const [pendingDuplicateDeliveryConfirm, setPendingDuplicateDeliveryConfirm] = useState<{
    title: string;
    message: string;
    onSaveNew: () => Promise<void>;
  } | null>(null);
  const [isSubmittingDuplicateDelivery, setIsSubmittingDuplicateDelivery] = useState(false);

  // Active Tab in Directory: Stock IN Report vs Stock OUT Report vs Extra Cutting Report
  const [activeTab, setActiveTab] = useState<'IN' | 'OUT' | 'EXTRA'>('IN');
  const [stockBoxFilter, setStockBoxFilter] = useState<'all' | 'in_hand' | 'in_factory' | 'factory_baqi' | 'sent_to_customer'>('all');

  // Search query for article directory
  const [searchQuery, setSearchQuery] = useState('');

  // Level 2 & Level 3 navigation: Selected article -> Selected size
  const [selectedArticleName, setSelectedArticleName] = useState<string | null>(null);
  const [selectedSizeName, setSelectedSizeName] = useState<string | null>(null);
  const [expandedSizeLedgerKey, setExpandedSizeLedgerKey] = useState<string | null>(null);

  // History filter on article full page: ALL | IN | OUT
  const [historyFilter, setHistoryFilter] = useState<'ALL' | 'IN' | 'OUT'>('ALL');

  // Rebuild Stock confirmation & Stock OUT sub-view state
  const [isRebuildConfirmOpen, setIsRebuildConfirmOpen] = useState(false);
  const [stockOutSubView, setStockOutSubView] = useState<'articles' | 'shipments'>('articles');
  const [selectedOutArticle, setSelectedOutArticle] = useState<string | null>(null);
  const [expandedOutSizeKey, setExpandedOutSizeKey] = useState<string | null>(null);
  const [activeStockReport, setActiveStockReport] = useState<'available' | 'all' | 'in' | 'out' | null>(null);
  const [isReportDropdownOpen, setIsReportDropdownOpen] = useState(false);
  const reportDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutsideDropdown = (e: MouseEvent) => {
      if (reportDropdownRef.current && !reportDropdownRef.current.contains(e.target as Node)) {
        setIsReportDropdownOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsReportDropdownOpen(false);
        setActiveStockReport(null);
      }
    };
    document.addEventListener('mousedown', handleOutsideDropdown);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutsideDropdown);
      window.removeEventListener('keydown', handleEsc);
    };
  }, []);

  useEffect(() => {
    if (!activeStockReport) return;
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
    };
  }, [activeStockReport]);

  useEffect(() => {
    const hasDetail = Boolean(selectedArticleName);
    window.dispatchEvent(new CustomEvent('factory:auto-shrink-sidebar', { detail: { collapsed: hasDetail } }));
    return () => {
      if (hasDetail) {
        window.dispatchEvent(new CustomEvent('factory:auto-shrink-sidebar', { detail: { collapsed: false } }));
      }
    };
  }, [selectedArticleName]);

  // Action modals on the article full page
  const [isInModalOpen, setIsInModalOpen] = useState(false);
  const [inFormDate, setInFormDate] = useState(getTodayKarachiDate);
  const [inFormSize, setInFormSize] = useState('Standard');
  const [inFormCustomSize, setInFormCustomSize] = useState('');
  const [inFormSource, setInFormSource] = useState('Cutting Master (Manik)');
  const [inFormQty, setInFormQty] = useState('');
  const [inFormRate, setInFormRate] = useState('');
  const [inFormBillNo, setInFormBillNo] = useState('');
  const [isSavingIn, setIsSavingIn] = useState(false);

  const [isOutModalOpen, setIsOutModalOpen] = useState(false);
  const [outFormDate, setOutFormDate] = useState(getTodayKarachiDate);
  const [outFormSize, setOutFormSize] = useState('Standard');
  const [outFormCustomSize, setOutFormCustomSize] = useState('');
  const [outFormCustomer, setOutFormCustomer] = useState('');
  const [outFormQty, setOutFormQty] = useState('');
  const [outFormOrderId, setOutFormOrderId] = useState('');
  const [outFormNotes, setOutFormNotes] = useState('');
  const [isSavingOut, setIsSavingOut] = useState(false);

  const [isAllocateModalOpen, setIsAllocateModalOpen] = useState(false);
  const [allocateOrderId, setAllocateOrderId] = useState('');
  const [allocateQty, setAllocateQty] = useState('');
  const [allocateDate, setAllocateDate] = useState(getTodayKarachiDate);
  const [isSavingAllocate, setIsSavingAllocate] = useState(false);

  const [isWapsiModalOpen, setIsWapsiModalOpen] = useState(false);
  const [wapsiDate, setWapsiDate] = useState(getTodayKarachiDate);
  const [wapsiSize, setWapsiSize] = useState('Standard');
  const [wapsiCustomSize, setWapsiCustomSize] = useState('');
  const [wapsiSource, setWapsiSource] = useState('Customer Return');
  const [wapsiQty, setWapsiQty] = useState('');
  const [wapsiReason, setWapsiReason] = useState('Quality Defect');
  const [wapsiNotes, setWapsiNotes] = useState('');
  const [isSavingWapsi, setIsSavingWapsi] = useState(false);

  // Edit / Delete modals for history rows
  const [editingInItem, setEditingInItem] = useState<StockInHistoryItem | null>(null);
  const [editInQty, setEditInQty] = useState('');
  const [editInDate, setEditInDate] = useState('');
  const [isSavingInEdit, setIsSavingInEdit] = useState(false);

  const [editingOutItem, setEditingOutItem] = useState<StockOutHistoryItem | null>(null);
  const [editOutQty, setEditOutQty] = useState('');
  const [editOutDate, setEditOutDate] = useState('');
  const [editOutCustomer, setEditOutCustomer] = useState('');
  const [isSavingOutEdit, setIsSavingOutEdit] = useState(false);

  const [deletingItem, setDeletingItem] = useState<{
    type: 'IN' | 'OUT' | 'RETURN';
    id: string;
    label: string;
    quantity?: number;
    date?: string;
    billNo?: string;
    gatePassNo?: string;
    customerName?: string;
    article?: string;
    size?: string;
  } | null>(null);

  // Deliver modal state (opened from Deliver button in front of article in directory list)
  const [deliverTarget, setDeliverTarget] = useState<{ articleName: string; availableStock: number } | null>(null);
  const [deliverOrderId, setDeliverOrderId] = useState('');
  const [deliverDate, setDeliverDate] = useState(getTodayKarachiDate);
  const [deliverQty, setDeliverQty] = useState('');
  const [isSavingDeliver, setIsSavingDeliver] = useState(false);

  // Over-delivery YES / NO confirmation state
  const [pendingExtraDeliveryConfirm, setPendingExtraDeliveryConfirm] = useState<{
    mode: 'single' | 'bulk';
    orderedQty: number;
    deliveringQty: number;
    extraQty: number;
    breakdown: ExtraDeliveryLineBreakdown[];
  } | null>(null);
  const [isSubmittingExtraConfirm, setIsSubmittingExtraConfirm] = useState(false);

  // Bulk Delivery modal state (New Delivery / Deliver Stock button)
  const [isBulkDeliveryOpen, setIsBulkDeliveryOpen] = useState(false);
  const [bulkBillNo, setBulkBillNo] = useState('Bill No. 19');
  const [bulkDeliveryDate, setBulkDeliveryDate] = useState(getTodayKarachiDate);
  const [bulkReferenceNo, setBulkReferenceNo] = useState('');
  const [bulkCustomerType, setBulkCustomerType] = useState<'existing' | 'new'>('existing');
  const [bulkSelectedOrderId, setBulkSelectedOrderId] = useState('');
  const [bulkCustomerName, setBulkCustomerName] = useState('');
  const [deliveredItems, setDeliveredItems] = useState<Array<{
    id: string;
    articleName: string;
    size: string;
    availableStock: number;
    qty: number;
    rate: number;
    detail: string;
    amount: number;
  }>>([]);
  const [bulkArticleRows, setBulkArticleRows] = useState<Array<{
    articleName: string;
    availableStock: number;
    size: string;
    selected: boolean;
    deliverQty: string;
  }>>([]);
  const [isSavingBulkDelivery, setIsSavingBulkDelivery] = useState(false);

  // "Add Items" modal state inside Deliver Stock
  const [isDeliverItemPickerOpen, setIsDeliverItemPickerOpen] = useState(false);
  const [pickerSearch, setPickerSearch] = useState('');
  const [pickerNewItemOpen, setPickerNewItemOpen] = useState(false);
  const [pickerNewItemName, setPickerNewItemName] = useState('');
  const [pickerNewItemSize, setPickerNewItemSize] = useState('Standard');
  const [pickerNewItemStock, setPickerNewItemStock] = useState('');
  const [pickerArticleRows, setPickerArticleRows] = useState<Array<{
    articleName: string;
    size: string;
    availableStock: number;
    selected: boolean;
    qty: string;
    rate: string;
    detail: string;
  }>>([]);

  // Add Item / New Stock Entry modal state (+ Add Item / + New Stock Entry button)
  const [isAddItemModalOpen, setIsAddItemModalOpen] = useState(false);
  const [addItemDate, setAddItemDate] = useState(getTodayKarachiDate);
  const [addItemSource, setAddItemSource] = useState('Factory Workshop / Direct Stock');
  const [addItemBillNo, setAddItemBillNo] = useState('');
  const [addItemSearch, setAddItemSearch] = useState('');
  const [isAddingNewCustomArticle, setIsAddingNewCustomArticle] = useState(false);
  const [newCustomArticleInput, setNewCustomArticleInput] = useState('');
  const [addItemEntries, setAddItemEntries] = useState<Array<{
    articleName: string;
    size: string;
    qty: string;
    rate: string;
    selected: boolean;
  }>>([]);
  const [isSavingAddItem, setIsSavingAddItem] = useState(false);

  // Transfer to Order modal state (from Transaction History)
  const [transferTargetRow, setTransferTargetRow] = useState<any | null>(null);
  const [transferOrderId, setTransferOrderId] = useState('');
  const [transferQty, setTransferQty] = useState('');
  const [transferDate, setTransferDate] = useState(getTodayKarachiDate);
  const [transferNote, setTransferNote] = useState('');
  const [isSavingTransfer, setIsSavingTransfer] = useState(false);

  // Expanded deliveries in Stock OUT Report
  const [expandedDeliveries, setExpandedDeliveries] = useState<Set<string>>(new Set());

  // Edit return / wapsi state
  const [editingReturnItem, setEditingReturnItem] = useState<{ id: string; date: string; qty: number; remarks: string; rate?: number } | null>(null);
  const [editReturnDate, setEditReturnDate] = useState('');
  const [editReturnQty, setEditReturnQty] = useState('');
  const [editReturnRemarks, setEditReturnRemarks] = useState('');
  const [isSavingReturnEdit, setIsSavingReturnEdit] = useState(false);

  // Bulk delete selection states (Private Delete Key Protected)
  const [selectedArticleNames, setSelectedArticleNames] = useState<string[]>([]);
  const [isBulkArticleDeleteOpen, setIsBulkArticleDeleteOpen] = useState(false);
  const [selectedDeliveryGroupIds, setSelectedDeliveryGroupIds] = useState<string[]>([]);
  const [isBulkDeliveryGroupDeleteOpen, setIsBulkDeliveryGroupDeleteOpen] = useState(false);
  const [selectedLedgerRowIds, setSelectedLedgerRowIds] = useState<string[]>([]);
  const [isBulkLedgerRowDeleteOpen, setIsBulkLedgerRowDeleteOpen] = useState(false);
  const [selectedSizeInIds, setSelectedSizeInIds] = useState<string[]>([]);
  const [isBulkSizeInDeleteOpen, setIsBulkSizeInDeleteOpen] = useState(false);
  const [selectedSizeOutIds, setSelectedSizeOutIds] = useState<string[]>([]);
  const [isBulkSizeOutDeleteOpen, setIsBulkSizeOutDeleteOpen] = useState(false);

  // Global ESC key listener to dismiss any active modal and prevent screen freeze
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (pendingExtraDeliveryConfirm) setPendingExtraDeliveryConfirm(null);
        else if (isRebuildConfirmOpen) setIsRebuildConfirmOpen(false);
        else if (isSyncCheckModalOpen) setIsSyncCheckModalOpen(false);
        else if (isDeliverItemPickerOpen) setIsDeliverItemPickerOpen(false);
        else if (isBulkDeliveryOpen) setIsBulkDeliveryOpen(false);
        else if (isAddItemModalOpen) setIsAddItemModalOpen(false);
        else if (transferTargetRow) setTransferTargetRow(null);
        else if (deliverTarget) setDeliverTarget(null);
        else if (isAllocateModalOpen) setIsAllocateModalOpen(false);
        else if (isInModalOpen) setIsInModalOpen(false);
        else if (isOutModalOpen) setIsOutModalOpen(false);
        else if (isWapsiModalOpen) setIsWapsiModalOpen(false);
        else if (editingInItem) setEditingInItem(null);
        else if (editingOutItem) setEditingOutItem(null);
        else if (editingReturnItem) setEditingReturnItem(null);
        else if (deletingArticleName) setDeletingArticleName(null);
        else if (editingArticleName) setEditingArticleName(null);
        else if (deletingItem) setDeletingItem(null);
        else if (deletingDelivery) setDeletingDelivery(null);
        else if (isClearAllStockOutOpen) setIsClearAllStockOutOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    pendingExtraDeliveryConfirm,
    isRebuildConfirmOpen,
    isSyncCheckModalOpen,
    isDeliverItemPickerOpen,
    isBulkDeliveryOpen,
    isAddItemModalOpen,
    transferTargetRow,
    deliverTarget,
    isAllocateModalOpen,
    isInModalOpen,
    isOutModalOpen,
    isWapsiModalOpen,
    editingInItem,
    editingOutItem,
    editingReturnItem,
    deletingArticleName,
    editingArticleName,
    deletingItem,
    deletingDelivery,
    isClearAllStockOutOpen
  ]);

  // Debug Console Log: inspect where Stock Out data is coming from
  useEffect(() => {
    const articleStockDeliveryCount = (articleStock || []).reduce(
      (sum, a) => sum + (Array.isArray(a.deliveryHistory) ? a.deliveryHistory.length : 0),
      0
    );
    console.log('[StockManagement Debug] Stock Out Data Sources:', {
      firestore_stock_delivery_history_count: (deliveryHistory || []).length,
      firestore_article_stock_deliveryHistory_count: articleStockDeliveryCount,
      sampleEntries: (deliveryHistory || []).slice(0, 5).map(d => ({
        id: d.id,
        customer: d.customerName,
        article: d.article,
        qty: d.quantity,
        orderId: d.orderId
      }))
    });
  }, [deliveryHistory, articleStock]);

  // Sync URL hash with selected article & size (/stock-management/[article_name]/[size])
  useEffect(() => {
    const handleHashChange = () => {
      const hash = window.location.hash;
      const prefix = '#/stock-management/';
      if (hash.startsWith(prefix)) {
        const rest = hash.slice(prefix.length).trim();
        const parts = rest.split('/').filter(Boolean);
        const decodedArt = parts[0] ? decodeURIComponent(parts[0]).trim() : '';
        const decodedSize = parts[1] ? decodeURIComponent(parts[1]).trim() : '';
        if (decodedArt) {
          setSelectedArticleName(decodedArt);
          setSelectedSizeName(decodedSize || null);
        }
      } else if (hash === '' || hash === '#/stock-management') {
        setSelectedArticleName(null);
        setSelectedSizeName(null);
      }
    };
    handleHashChange();
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  const handleSelectArticle = (articleName: string) => {
    setSelectedArticleName(articleName);
    setSelectedSizeName(null);
    setExpandedSizeLedgerKey(null);
    window.location.hash = `#/stock-management/${encodeURIComponent(articleName)}`;
  };

  const handleSelectSize = (sizeName: string) => {
    if (!selectedArticleName) return;
    setSelectedSizeName(sizeName);
    window.location.hash = `#/stock-management/${encodeURIComponent(selectedArticleName)}/${encodeURIComponent(sizeName)}`;
  };

  const handleBackToSizeList = () => {
    setSelectedSizeName(null);
    if (selectedArticleName) {
      window.location.hash = `#/stock-management/${encodeURIComponent(selectedArticleName)}`;
    }
  };

  const handleBackToDirectory = () => {
    setSelectedSizeName(null);
    setSelectedArticleName(null);
    setExpandedSizeLedgerKey(null);
    if (window.location.hash.startsWith('#/stock-management')) {
      window.location.hash = '';
    }
  };

  // Distinct articles list computed dynamically
  const distinctArticles: DistinctArticleStock[] = useMemo(() => {
    try {
      return getDistinctArticles();
    } catch (e) {
      console.error('Error fetching distinct articles:', e);
      return [];
    }
  }, [getDistinctArticles]);

  // Overall Totals for Top Report Card
  const totalArticlesCount = distinctArticles.length;
  const totalStockPairs = useMemo(() => {
    return distinctArticles.reduce((sum, item) => sum + item.availableStock, 0);
  }, [distinctArticles]);
  const totalStockValue = useMemo(() => {
    return distinctArticles.reduce((sum, item) => sum + item.stockValue, 0);
  }, [distinctArticles]);

  // Filtered distinct articles based on search query
  const filteredArticles = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return distinctArticles;
    return distinctArticles.filter(item => item.articleName.toLowerCase().includes(q));
  }, [distinctArticles, searchQuery]);

  // 5-Box Breakdown Metrics per Article: In Hand | In Factory (Stitching) | Factory Baqi (Pending Cutting) | Sent to Customer | Total
  const stockBreakdownByArticle = useMemo(() => {
    const norm = (s?: string) => (s || '').trim().toLowerCase();
    const inFactoryMap = new Map<string, number>();
    const factoryBaqiMap = new Map<string, number>();

    (stitchingOrders || []).forEach(so => {
      if ((so as any).isDeleted || so.status === 'Cancelled') return;
      const artKey = norm(so.article);
      if (!artKey) return;
      const issued = Number(so.qty) || 0;
      const settled = (Number(so.receivedQuantity) || 0) + (Number(so.returnedQuantity) || 0) + (Number(so.lossQuantity) || 0);
      const pending = Math.max(0, issued - settled);
      if (pending > 0) {
        inFactoryMap.set(artKey, (inFactoryMap.get(artKey) || 0) + pending);
      }
    });

    (orders || []).forEach(ord => {
      if ((ord as any).isDeleted || isOrderInactiveStatus(ord.status)) return;
      if (!getOrderDerivedMetrics) return;
      const derived = getOrderDerivedMetrics(ord);
      if (!derived) return;
      const byArt = new Map<string, { ordered: number; cuttingReceived: number }>();
      derived.sizeRows.forEach(sr => {
        const k = norm(sr.article);
        if (!k) return;
        const prev = byArt.get(k) || { ordered: 0, cuttingReceived: 0 };
        prev.ordered += sr.ordered;
        prev.cuttingReceived += sr.cuttingReceived;
        byArt.set(k, prev);
      });
      byArt.forEach((val, k) => {
        const rem = Math.max(0, val.ordered - val.cuttingReceived);
        if (rem > 0) {
          factoryBaqiMap.set(k, (factoryBaqiMap.get(k) || 0) + rem);
        }
      });
    });

    const rowMap = new Map<string, {
      inHand: number;
      inFactory: number;
      factoryBaqi: number;
      sentToCustomer: number;
      total: number;
    }>();

    distinctArticles.forEach(art => {
      const k = norm(art.articleName);
      const inHand = art.availableStock;
      const inFactory = inFactoryMap.get(k) || 0;
      const factoryBaqi = factoryBaqiMap.get(k) || 0;
      const sentToCustomer = art.totalOut;
      const total = inHand + inFactory + factoryBaqi;
      rowMap.set(k, { inHand, inFactory, factoryBaqi, sentToCustomer, total });
    });

    return rowMap;
  }, [distinctArticles, stitchingOrders, orders, getOrderDerivedMetrics]);

  const stockBoxTotals = useMemo(() => {
    let totalStock = 0;
    let inHand = 0;
    let inFactory = 0;
    let factoryBaqi = 0;
    let sentToCustomer = 0;
    distinctArticles.forEach(art => {
      const m = stockBreakdownByArticle.get(art.articleName.trim().toLowerCase());
      const h = m ? m.inHand : art.availableStock;
      const f = m ? m.inFactory : 0;
      const b = m ? m.factoryBaqi : 0;
      const s = m ? m.sentToCustomer : art.totalOut;
      inHand += h;
      inFactory += f;
      factoryBaqi += b;
      sentToCustomer += s;
      totalStock += h + f + b;
    });
    return { totalStock, inHand, inFactory, factoryBaqi, sentToCustomer };
  }, [distinctArticles, stockBreakdownByArticle]);

  const displayedArticles = useMemo(() => {
    if (stockBoxFilter === 'all') return filteredArticles;
    return filteredArticles.filter(art => {
      const m = stockBreakdownByArticle.get(art.articleName.trim().toLowerCase());
      const inHand = m ? m.inHand : art.availableStock;
      const inFactory = m ? m.inFactory : 0;
      const factoryBaqi = m ? m.factoryBaqi : 0;
      const sentToCustomer = m ? m.sentToCustomer : art.totalOut;
      if (stockBoxFilter === 'in_hand') return inHand !== 0;
      if (stockBoxFilter === 'in_factory') return inFactory > 0;
      if (stockBoxFilter === 'factory_baqi') return factoryBaqi > 0;
      if (stockBoxFilter === 'sent_to_customer') return sentToCustomer !== 0;
      return true;
    });
  }, [filteredArticles, stockBoxFilter, stockBreakdownByArticle]);

  // Per-article Out-of-Sync detection (compares live Stock vs historical Cutting/Delivery & Orders)
  const stockSyncDiagnostics = useMemo(() => {
    const norm = (s: string) => (s || '').trim().toLowerCase();
    const mismatchMap = new Map<string, {
      articleName: string;
      orderExpected: number;
      stockAvailable: number;
      expectedIn: number;
      expectedOut: number;
      liveIn: number;
      liveOut: number;
      diff: number;
      reason: string;
    }>();

    // Expected historical IN & OUT by article
    const deletedCuttingSet = new Set(deletedCuttingIdsList);
    const histInByArt = new Map<string, number>();
    const cuttingRefIds = new Set<string>();
    (cuttingEntries || []).forEach(c => {
      if (c.isDeleted || deletedCuttingSet.has(c.id)) return;
      cuttingRefIds.add(c.id);
      const art = (c.articleTitle || c.article || '').trim();
      const key = norm(art);
      if (!key) return;
      const qty = Math.abs(Number(c.pairs ?? (c as any).totalQty ?? (c as any).quantity ?? 0));
      if (qty <= 0) return;
      if (c.type === 'RECEIVE') {
        histInByArt.set(key, (histInByArt.get(key) || 0) + qty);
      } else if (c.type === 'RETURN') {
        histInByArt.set(key, (histInByArt.get(key) || 0) - qty);
      }
    });

    (cuttingTransactions || []).forEach(t => {
      if (t.isDeleted || deletedCuttingSet.has(t.id) || cuttingRefIds.has(t.id)) return;
      cuttingRefIds.add(t.id);
      const art = (t.articleTitle || t.article || '').trim();
      const key = norm(art);
      if (!key) return;
      const qty = Math.abs(Number(t.totalQty ?? t.qty ?? 0));
      if (qty <= 0) return;
      if (t.type === 'RECEIVE') {
        histInByArt.set(key, (histInByArt.get(key) || 0) + qty);
      }
    });

    (stockLedger || []).forEach(s => {
      if ((s as any).isDeleted || s.type !== 'in') return;
      const strippedId = s.id.replace(/^stk-/, '');
      if (deletedCuttingSet.has(s.id) || deletedCuttingSet.has(strippedId) || (s.referenceId && (cuttingRefIds.has(s.referenceId) || deletedCuttingSet.has(s.referenceId)))) return;
      if (s.id.startsWith('stk-')) return;
      if ((s.notes || '').toLowerCase().includes('cutting')) return;
      const art = (s.productName || (s as any).article || '').trim();
      const key = norm(art);
      if (!key) return;
      histInByArt.set(key, (histInByArt.get(key) || 0) + Math.abs(Number(s.qty) || 0));
    });

    const deletedDeliverySet = new Set(deletedDeliveryIdsList);
    const histOutByArt = new Map<string, number>();
    (deliveryHistory || []).forEach(d => {
      if ((d as any).isDeleted || deletedDeliverySet.has(d.id)) return;
      const art = (d.article || '').trim();
      if (!art || isNonStockLedgerEntryName(art)) return;
      const key = norm(art);
      const absQty = Math.abs(Number(d.quantity) || 0);
      const signedQty = isReturnInwardEntry(d) ? -absQty : absQty;
      histOutByArt.set(key, (histOutByArt.get(key) || 0) + signedQty);
    });

    (exportBills || []).forEach(b => {
      if (b.isCancelled || b.ledgerScope === 'local' || b.entryType === 'give') return;
      const bBillNoLow = norm(b.billNo || '');
      const linkedSet = new Set(b.linkedDeliveryIds || []);
      (b.items || []).forEach((itm, idx) => {
        const art = (itm.article || '').trim();
        if (!art || isNonStockLedgerEntryName(art)) return;
        const key = norm(art);
        const alreadyInDel = (deliveryHistory || []).some(
          d =>
            !deletedDeliverySet.has(d.id) &&
            d.entryType !== 'return_inward' &&
            norm(d.article || '') === key &&
            (linkedSet.has(d.id) ||
              (bBillNoLow && norm(d.billNo || '') === bBillNoLow) ||
              (b.orderId && (d.orderId === b.orderId || d.customerOrderId === b.orderId)))
        );
        if (alreadyInDel) return;
        const expId = `expbill-${b.id}-${idx}`;
        if (deletedDeliverySet.has(expId)) return;
        const qty = Math.abs(Number(itm.qty) || 0);
        if (qty > 0) {
          histOutByArt.set(key, (histOutByArt.get(key) || 0) + qty);
        }
      });
    });

    // Order totals per article (cutting received & delivered linked to customer orders)
    const orderDisplayNameByArt = new Map<string, string>();
    (orders || []).forEach(ord => {
      (ord.items || []).forEach(itm => {
        const art = (itm.title || itm.gloveType || itm.article || '').trim();
        const key = norm(art);
        if (!key) return;
        if (!orderDisplayNameByArt.has(key)) orderDisplayNameByArt.set(key, art);
      });
    });

    distinctArticles.forEach(artItem => {
      const key = norm(artItem.articleName);
      const expectedIn = histInByArt.get(key) || 0;
      const expectedOut = histOutByArt.get(key) || 0;
      const docsForArt = (stockManagement || []).filter(
        s => !(s as any).isDeleted && norm(s.article || s.articleName || '') === key
      );
      const docPairsSum = docsForArt.reduce((s, d) => s + (Number(d.qty ?? d.balance) || 0), 0);

      const inMismatch = expectedIn !== artItem.totalIn;
      const outMismatch = expectedOut !== artItem.totalOut;
      const sizeDocMismatch = docsForArt.length === 0 && (artItem.totalIn !== 0 || artItem.totalOut !== 0);
      const sizeSumMismatch = docsForArt.length > 0 && docPairsSum !== artItem.availableStock;

      if (inMismatch || outMismatch || sizeDocMismatch || sizeSumMismatch) {
        const expectedNet = expectedIn - expectedOut;
        const diff = Math.max(
          Math.abs(expectedIn - artItem.totalIn),
          Math.abs(expectedOut - artItem.totalOut),
          Math.abs(artItem.availableStock - docPairsSum),
          Math.abs(expectedNet - artItem.availableStock)
        );
        const reasons: string[] = [];
        if (inMismatch) reasons.push(`History IN ${expectedIn.toLocaleString()} vs Stock IN ${artItem.totalIn.toLocaleString()}`);
        if (outMismatch) reasons.push(`Delivered ${expectedOut.toLocaleString()} vs Stock OUT ${artItem.totalOut.toLocaleString()}`);
        if (sizeDocMismatch || sizeSumMismatch) reasons.push(`Size stock doc mismatch (${docPairsSum.toLocaleString()} vs ${artItem.availableStock.toLocaleString()})`);

        mismatchMap.set(key, {
          articleName: artItem.articleName,
          orderExpected: Math.max(Math.abs(expectedIn), Math.abs(expectedOut)),
          stockAvailable: artItem.availableStock,
          expectedIn,
          expectedOut,
          liveIn: artItem.totalIn,
          liveOut: artItem.totalOut,
          diff,
          reason: reasons.join(' • ')
        });
      }
    });

    // Check deleted articles that still have active Order history (Cutting Received or Delivered)
    const deletedWithOrders: Array<{
      articleName: string;
      cuttingIn: number;
      deliveredOut: number;
    }> = [];
    const activeArtSet = new Set(distinctArticles.map(a => norm(a.articleName)));
    (deletedProductsList || []).forEach(delItem => {
      const displayName = (delItem.displayName || delItem.name || delItem.id).trim();
      const key = norm(displayName);
      if (!key || activeArtSet.has(key)) return;
      const cutIn = histInByArt.get(key) || 0;
      const delOut = histOutByArt.get(key) || 0;
      if (cutIn !== 0 || delOut !== 0 || orderDisplayNameByArt.has(key)) {
        deletedWithOrders.push({
          articleName: orderDisplayNameByArt.get(key) || displayName,
          cuttingIn: cutIn,
          deliveredOut: delOut
        });
      }
    });

    return {
      mismatchMap,
      deletedWithOrders
    };
  }, [distinctArticles, cuttingEntries, cuttingTransactions, stockLedger, deliveryHistory, exportBills, orders, stockManagement, deletedProductsList, deletedCuttingIdsList, deletedDeliveryIdsList]);

  const handleRebuildAllStock = async () => {
    if (!resyncStockFromHistory || isRebuildingStock) return;
    setIsRebuildingStock(true);
    try {
      await resyncStockFromHistory(undefined, { silent: true });
      showToast('Full Detail Updated Successfully - Stock Now Shows Correct Qty');
    } catch (err) {
      console.error('Error rebuilding stock:', err);
      showToast(err instanceof Error ? err.message : 'Could not rebuild stock.', 'error');
    } finally {
      setIsRebuildingStock(false);
    }
  };

  const handleResyncSingleArticle = async (articleName: string) => {
    if (!resyncStockFromHistory || resyncingArticleName) return;
    setResyncingArticleName(articleName);
    try {
      await resyncStockFromHistory([articleName], { silent: true });
      showToast('Full Detail Updated Successfully - Stock Now Shows Correct Qty');
    } catch (err) {
      console.error('Error re-syncing article stock:', err);
      showToast(err instanceof Error ? err.message : 'Could not re-sync article stock.', 'error');
    } finally {
      setResyncingArticleName(null);
    }
  };

  // History for selected article
  const selectedArticleInHistory = useMemo(() => {
    if (!selectedArticleName) return [];
    return getStockInHistory(selectedArticleName);
  }, [selectedArticleName, getStockInHistory]);

  const selectedArticleOutHistory = useMemo(() => {
    if (!selectedArticleName) return [];
    return getStockOutHistory(selectedArticleName);
  }, [selectedArticleName, getStockOutHistory]);

  // Summary numbers for the selected article (consistent positive IN vs positive OUT across cards and matrix)
  const selectedArticleSummary = useMemo(() => {
    if (!selectedArticleName) return null;
    const found = distinctArticles.find(
      a => normalizeTextKey(a.articleName) === normalizeTextKey(selectedArticleName)
    );
    let totalIn = 0;
    let totalOut = 0;

    selectedArticleInHistory.forEach(item => {
      const raw = item.rawEntry as Record<string, any> | undefined;
      const qty = Number(item.quantity) || 0;
      if (raw?.type === 'RETURN' || qty < 0) {
        totalOut += Math.abs(qty);
      } else {
        totalIn += qty;
      }
    });

    selectedArticleOutHistory.forEach(item => {
      const raw = item.rawEntry as Record<string, any> | undefined;
      const qty = Number(item.quantity) || 0;
      if (qty < 0 || item.entryType === 'return_inward' || isReturnInwardEntry(raw)) {
        totalIn += Math.abs(qty);
      } else {
        totalOut += Math.abs(qty);
      }
    });

    const available = totalIn - totalOut;
    return {
      articleName: found?.articleName || selectedArticleName,
      totalIn,
      totalOut,
      availableStock: available,
      lastReceivedDate: found?.lastReceivedDate || selectedArticleInHistory[0]?.date,
      lastDeliveredDate: found?.lastDeliveredDate || selectedArticleOutHistory[0]?.date,
      lastOrderNo: found?.lastOrderNo,
      lastCustomerName: found?.lastCustomerName,
      lastUsedSource: found?.lastUsedSource
    };
  }, [selectedArticleName, distinctArticles, selectedArticleInHistory, selectedArticleOutHistory]);

  // Estimated article stock value
  const articleStockValue = useMemo(() => {
    if (!selectedArticleSummary) return 0;
    const found = distinctArticles.find(
      a => a.articleName.trim().toLowerCase() === selectedArticleSummary.articleName.trim().toLowerCase()
    );
    if (found?.stockValue) return found.stockValue;
    return selectedArticleSummary.availableStock * 450;
  }, [selectedArticleSummary, distinctArticles]);

  // Size-wise breakdown for Level 2 & Level 3 drilldown
  const articleSizeBreakdown = useMemo(() => {
    if (!selectedArticleName) return [];
    return getArticleSizeBreakdown(selectedArticleName);
  }, [selectedArticleName, getArticleSizeBreakdown]);

  // Allowed Size dropdown options for IN / OUT / Return modals
  const articleSizeOptions = useMemo(() => {
    const base = ['7', '8', '9', '10', '11', '12', 'Standard'];
    const seen = new Set(base.map(s => s.toLowerCase()));
    const merged = [...base];
    articleSizeBreakdown.forEach(sz => {
      const clean = (sz.size || '').trim();
      if (clean && !seen.has(clean.toLowerCase())) {
        seen.add(clean.toLowerCase());
        merged.push(clean);
      }
    });
    return merged;
  }, [articleSizeBreakdown]);

  const localTodayIso = useMemo(() => getTodayKarachiDate(), []);

  const sizeDetailData = useMemo(() => {
    if (!selectedArticleName || !selectedSizeName) return null;
    return getSizeDetailHistory(selectedArticleName, selectedSizeName);
  }, [selectedArticleName, selectedSizeName, getSizeDetailHistory]);

  // Combined History List for Full Page Table (computed chronologically for accurate running balance, displayed newest first)
  const combinedArticleHistory = useMemo(() => {
    const articleLabel = selectedArticleSummary?.articleName || selectedArticleName || 'Unspecified';
    const rawList: Array<{
      id: string;
      date: string;
      createdAt?: string;
      transferDate?: string;
      formattedDateTime: string;
      source: string;
      cutter: string;
      customer: string;
      orderNo: string;
      article: string;
      size: string;
      orderLink: string;
      qtyIn?: number;
      qtyOut?: number;
      transferQty?: number;
      type: 'IN' | 'OUT' | 'RETURN' | 'EXTRA_TRANSFER';
      isReturnInward?: boolean;
      typeLabel: string;
      balance: number;
      billNo?: string;
      canTransfer?: boolean;
      isDirectNoOrder?: boolean;
      isCompanyStockFromCutterDelete?: boolean;
      deletedCutterDisplay?: string;
      raw: any;
    }> = [];

    const extractCutter = (raw: Record<string, any> | undefined, fallbackSource?: string): string => {
      if (raw?.cutterName && String(raw.cutterName).trim()) return String(raw.cutterName).trim();
      const src = (fallbackSource || '').trim();
      const match = src.match(/\(([^)]+)\)/);
      if (match?.[1]) return match[1].trim();
      if (src && !src.toLowerCase().includes('from cutting master')) return src;
      return 'Cutting Master';
    };

    // 1. IN / Receipts
    selectedArticleInHistory.forEach(item => {
      const raw = item.rawEntry as Record<string, any> | undefined;
      const isReturn = raw?.type === 'RETURN' || Number(item.quantity) < 0;
      const transferDate = raw?.transferDate || '';
      const isCompanyFromCutterDel = Boolean(item.isCompanyStockFromCutterDelete || raw?.isCompanyStockFromCutterDelete);
      const deletedCutterLabel = item.deletedCutterDisplay || raw?.deletedCutterDisplay;
      const rawCustomer = (item.customerName || raw?.customerName || '').trim();
      const rawOrderNo = isCompanyFromCutterDel ? '' : (item.orderNo && item.orderNo !== '-' ? item.orderNo : raw?.orderNo || '').trim();
      const hasOrder = !isCompanyFromCutterDel && (Boolean(rawOrderNo) || Boolean(item.orderId || raw?.orderId));
      const customer = isCompanyFromCutterDel
        ? 'Factory Stock - Not Linked to Any Customer Order'
        : rawCustomer && !rawCustomer.toLowerCase().includes('stock')
          ? rawCustomer
          : (hasOrder ? (rawCustomer || 'Customer Order') : 'Direct Stock IN - No Order');
      const orderNo = rawOrderNo || '-';
      const cutter = (deletedCutterLabel || item.cutterName || extractCutter(raw, item.source)).trim();
      const article = (item.article || raw?.articleTitle || raw?.article || articleLabel).trim();
      const size = (item.size || raw?.sizeName || raw?.size || 'Standard').trim() || 'Standard';

      const orderLink = isCompanyFromCutterDel
        ? 'Factory Stock - Not Linked to Any Customer Order'
        : rawOrderNo
          ? `Against Order: ${customer !== 'Direct Stock IN - No Order' ? `${customer} ` : ''}(${rawOrderNo})`
          : (raw?.customerOrder ? `Against Order: ${raw.customerOrder}` : 'Direct Stock IN - No Order');
      const isDirectNoOrder = !isCompanyFromCutterDel && !hasOrder;
      const isUnlinked = !isCompanyFromCutterDel && !raw?.orderId && !rawOrderNo && (!raw?.customerOrder || raw?.customerOrder.toLowerCase().includes('direct') || raw?.customerOrder.toLowerCase().includes('stock'));
      const canTransfer = !isReturn && isUnlinked;

      rawList.push({
        id: item.id,
        date: item.date,
        createdAt: raw?.createdAt,
        transferDate,
        formattedDateTime: item.formattedDateTime || `${formatDate(item.date)} ${item.time || ''}`.trim(),
        source: item.source || 'From Cutting Master',
        cutter,
        customer,
        orderNo,
        article,
        size,
        orderLink,
        qtyIn: isReturn ? undefined : item.quantity,
        qtyOut: isReturn ? Math.abs(item.quantity) : undefined,
        type: isReturn ? 'RETURN' : 'IN',
        typeLabel: isCompanyFromCutterDel
          ? 'IN - Factory Stock'
          : isReturn
            ? 'RETURN - Cutting'
            : (raw?.cutterName || (item.source || '').toLowerCase().includes('cutting') ? 'IN - Cutting Received' : 'IN - Stock Receipt'),
        balance: 0,
        billNo: item.billNo || (raw?.billNo ? `Bill ${raw.billNo}` : '—'),
        canTransfer,
        isDirectNoOrder,
        isCompanyStockFromCutterDelete: isCompanyFromCutterDel,
        deletedCutterDisplay: deletedCutterLabel,
        raw: item
      });
    });

    // 2. OUT / Deliveries (plus Return Inward credits back to Stock)
    selectedArticleOutHistory.forEach(item => {
      const raw = item.rawEntry as Record<string, any> | undefined;
      const rawQty = Number(item.quantity) || 0;
      const isReturnInward = rawQty < 0 || item.entryType === 'return_inward' || isReturnInwardEntry(raw);
      const absQty = Math.abs(rawQty);
      const customer = (item.customerName || raw?.customerName || 'Direct Dispatch').trim();
      const orderNo = (item.orderNo || raw?.orderNo || '-').trim() || '-';
      const article = (raw?.article || articleLabel).trim();
      const size = (item.size || raw?.size || 'Standard').trim() || 'Standard';
      const orderLink = orderNo !== '-'
        ? `${isReturnInward ? 'Return from' : 'To Order'}: ${customer ? `${customer} ` : ''}(${orderNo})`
        : (item.orderName || 'Direct Customer Dispatch');

      rawList.push({
        id: item.id,
        date: item.date,
        createdAt: raw?.createdAt,
        transferDate: raw?.transferDate || '',
        formattedDateTime: formatDate(item.date),
        source: isReturnInward
          ? `Returned from ${customer || 'Customer'} (+Stock)`
          : (customer ? `Dispatched to ${customer}` : 'Dispatched to Customer'),
        cutter: '-',
        customer,
        orderNo,
        article,
        size,
        orderLink,
        qtyIn: isReturnInward ? absQty : undefined,
        qtyOut: isReturnInward ? undefined : absQty,
        type: isReturnInward ? 'IN' : 'OUT',
        isReturnInward,
        typeLabel: isReturnInward ? 'RETURN (+Stock)' : 'OUT - Dispatched',
        balance: 0,
        billNo: raw?.returnNo || raw?.gatePassNo || raw?.billNo || '—',
        canTransfer: false,
        raw: item
      });
    });

    // 3. Extra Cutting Transfers (informational audit trail; physical stock balance stays unchanged)
    extraCuttingTransfers
      .filter(t => t.article.trim().toLowerCase() === articleLabel.trim().toLowerCase())
      .forEach(t => {
        rawList.push({
          id: `xtra-row-${t.id}`,
          date: t.date,
          createdAt: t.createdAt,
          transferDate: t.date,
          formattedDateTime: formatDate(t.date),
          source: `Extra Cutting Transferred - ${t.date} - From ${t.sourceOrderNo} To ${t.targetOrderNo} - Article ${t.article} - Size ${t.size} - Qty ${t.qty}`,
          cutter: 'Extra Transfer',
          customer: `${t.sourceCustomerName || '-'} → ${t.targetCustomerName || '-'}`,
          orderNo: `${t.sourceOrderNo} → ${t.targetOrderNo}`,
          article: t.article,
          size: t.size,
          orderLink: `Extra Cutting Transferred - ${t.date} - From ${t.sourceOrderNo} To ${t.targetOrderNo} - Article ${t.article} - Size ${t.size} - Qty ${t.qty}`,
          transferQty: t.qty,
          type: 'EXTRA_TRANSFER',
          typeLabel: 'EXTRA TRANSFER',
          balance: 0,
          billNo: '—',
          canTransfer: false,
          raw: t
        });
      });

    // Sort oldest -> newest to compute chronological running balance
    rawList.sort((a, b) =>
      safeStringCompare(a.date, b.date) ||
      safeStringCompare(a.createdAt, b.createdAt) ||
      safeStringCompare(a.id, b.id)
    );

    let running = 0;
    const withBalance = rawList.map(row => {
      running += (row.qtyIn || 0) - (row.qtyOut || 0);
      return {
        ...row,
        balance: running
      };
    });

    // Display newest first while preserving chronological running balance
    return withBalance.reverse();
  }, [selectedArticleInHistory, selectedArticleOutHistory, extraCuttingTransfers, selectedArticleSummary?.articleName, selectedArticleName]);

  const filteredCombinedHistory = useMemo(() => {
    if (historyFilter === 'ALL') return combinedArticleHistory;
    if (historyFilter === 'IN') return combinedArticleHistory.filter(item => item.type === 'IN' || item.type === 'RETURN');
    return combinedArticleHistory.filter(item => item.type === 'OUT');
  }, [combinedArticleHistory, historyFilter]);

  // Submit Handler: Add Stock IN
  const executeSaveStockIn = async (resolvedSize: string, qty: number, resolvedSource: string) => {
    if (!selectedArticleName || isSavingIn || isSaveLocked) return;
    await runSaveWithLock(async () => {
      setIsSavingIn(true);
      try {
        await addStockReceipt({
          article: selectedArticleName,
          size: resolvedSize,
          quantity: qty,
          date: inFormDate,
          source: resolvedSource
        });
        setIsInModalOpen(false);
        setInFormQty('');
        setInFormCustomSize('');
        showToast(`Stock IN added: ${qty} pairs of ${selectedArticleName} (Size ${resolvedSize})`);
      } catch (err) {
        console.error('Error adding stock in:', err);
        showToast(err instanceof Error ? err.message : 'Could not add stock in receipt.', 'error');
      } finally {
        setIsSavingIn(false);
      }
    });
  };

  const handleSaveStockIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedArticleName || isSavingIn || isSaveLocked) return;
    const qty = Number(inFormQty);
    const resolvedSize = (inFormSize === '__CUSTOM__' ? inFormCustomSize : inFormSize).trim();
    if (!resolvedSize) {
      showToast('Please select or enter a valid size.', 'error');
      return;
    }
    if (!Number.isFinite(qty) || qty <= 0 || !inFormDate) {
      showToast('Enter a valid date and positive quantity.', 'error');
      return;
    }
    const resolvedSource = inFormSource.trim() || 'Cutting Master (Manik)';
    const norm = (v?: string) => normalizeTextKey(v);
    const normSz = (v?: string) => normalizeStockSize(v);
    const targetDate = (inFormDate || '').slice(0, 10);
    const dupInMatch = (selectedArticleInHistory || []).find(item => {
      if (Number(item.quantity) <= 0) return false;
      if ((item.date || '').slice(0, 10) !== targetDate) return false;
      if (normSz(item.size) !== normSz(resolvedSize)) return false;
      if (Math.abs((Number(item.quantity) || 0) - qty) >= 0.01) return false;
      const itemSrc = norm(item.cutterName || item.source);
      const targetSrc = norm(resolvedSource);
      return !targetSrc || itemSrc === targetSrc || itemSrc.includes(targetSrc) || targetSrc.includes(itemSrc);
    });
    if (dupInMatch) {
      setPendingDuplicateDeliveryConfirm({
        title: 'Duplicate Entry?',
        message: buildSameEntryMessage({
          date: inFormDate,
          actor: resolvedSource,
          article: selectedArticleName,
          size: resolvedSize,
          qty
        }),
        onSaveNew: async () => {
          await executeSaveStockIn(resolvedSize, qty, resolvedSource);
        }
      });
      return;
    }
    await executeSaveStockIn(resolvedSize, qty, resolvedSource);
  };

  const findDuplicateDeliveryMatch = (params: {
    date: string;
    customerName: string;
    orderId?: string;
    article: string;
    size: string;
    quantity: number;
    billNo?: string;
  }) => {
    const norm = (v?: string) => normalizeTextKey(v);
    const normSz = (v?: string) => normalizeStockSize(v);
    const targetDate = (params.date || '').slice(0, 10);
    const targetArt = norm(params.article);
    const targetSz = normSz(params.size);
    const targetCust = norm(params.customerName);

    return (deliveryHistory || []).find(d => {
      if ((d as any).isDeleted || d.entryType === 'return_inward') return false;
      const dDate = (d.date || d.deliveryDate || '').slice(0, 10);
      if (dDate !== targetDate) return false;
      if (norm(d.article) !== targetArt) return false;
      if (normSz(d.size) !== targetSz) return false;
      const sameParty =
        (params.orderId && (d.orderId === params.orderId || d.customerOrderId === params.orderId)) ||
        (targetCust && norm(d.customerName || d.partyName) === targetCust);
      if (!sameParty) return false;
      return Math.abs(Math.abs(Number(d.quantity) || 0) - params.quantity) < 0.01;
    });
  };

  const executeSaveStockOut = async (resolvedSize: string, qty: number) => {
    if (!selectedArticleName || isSavingOut || isSaveLocked) return;
    await runSaveWithLock(async () => {
      setIsSavingOut(true);
      try {
        const targetArtKey = normalizeTextKey(selectedArticleName);
        const targetSizeKey = normalizeStockSize(resolvedSize);
        const matched = stockManagement.find(s =>
          normalizeTextKey(s.article || s.articleName) === targetArtKey &&
          normalizeStockSize(s.size) === targetSizeKey
        );
        const chosenOrder = outFormOrderId ? orders.find(o => o.id === outFormOrderId) : undefined;
        await deliverFromStock({
          stockId: matched?.id,
          orderId: chosenOrder?.id,
          customerName: outFormCustomer.trim(),
          quantity: qty,
          date: outFormDate,
          article: selectedArticleName,
          size: resolvedSize,
          allowDuplicate: true
        });
        setIsOutModalOpen(false);
        setOutFormQty('');
        setOutFormCustomer('');
        setOutFormCustomSize('');
        showToast(`Stock OUT recorded: ${qty} pairs (Size ${resolvedSize}) dispatched.`);
      } catch (err) {
        console.error('Error delivering stock out:', err);
        showToast(err instanceof Error ? err.message : 'Could not process stock out.', 'error');
      } finally {
        setIsSavingOut(false);
      }
    });
  };

  // Submit Handler: Stock OUT / Delivery
  const handleSaveStockOut = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedArticleName || isSavingOut || isSaveLocked) return;
    const qty = Number(outFormQty);
    const resolvedSize = (outFormSize === '__CUSTOM__' ? outFormCustomSize : outFormSize).trim();
    if (!resolvedSize) {
      showToast('Please select or enter a valid size.', 'error');
      return;
    }
    if (!Number.isFinite(qty) || qty <= 0 || !outFormDate || !outFormCustomer.trim()) {
      showToast('Enter customer name, valid date, and quantity.', 'error');
      return;
    }
    const chosenOrder = outFormOrderId ? orders.find(o => o.id === outFormOrderId) : undefined;
    const dupMatch = findDuplicateDeliveryMatch({
      date: outFormDate,
      customerName: outFormCustomer.trim(),
      orderId: chosenOrder?.id,
      article: selectedArticleName,
      size: resolvedSize,
      quantity: qty
    });
    if (dupMatch) {
      setPendingDuplicateDeliveryConfirm({
        title: 'Duplicate Entry?',
        message: buildSameEntryMessage({
          date: outFormDate,
          actor: outFormCustomer.trim(),
          article: selectedArticleName,
          size: resolvedSize,
          qty,
          orderNo: chosenOrder?.orderNo
        }),
        onSaveNew: async () => {
          await executeSaveStockOut(resolvedSize, qty);
        }
      });
      return;
    }
    await executeSaveStockOut(resolvedSize, qty);
  };

  // Submit Handler: Allocate to Order
  const handleSaveAllocateToOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedArticleName || isSavingAllocate || isSaveLocked) return;
    const qty = Number(allocateQty);
    if (!allocateOrderId) {
      showToast('Please select a customer order to allocate to.', 'error');
      return;
    }
    if (!Number.isFinite(qty) || qty <= 0) {
      showToast('Enter a valid positive pair quantity.', 'error');
      return;
    }
    const order = orders.find(o => o.id === allocateOrderId);
    if (!order) {
      showToast('Selected order not found.', 'error');
      return;
    }
    await runSaveWithLock(async () => {
      setIsSavingAllocate(true);
      try {
        const targetArtKey = normalizeTextKey(selectedArticleName);
        const matched = stockManagement.find(s =>
          normalizeTextKey(s.article || s.articleName) === targetArtKey &&
          normalizeStockSize(s.size) === 'standard'
        );
        await deliverFromStock({
          stockId: matched?.id,
          orderId: order.id,
          customerName: order.customerName || 'Customer',
          quantity: qty,
          date: allocateDate,
          article: selectedArticleName,
          size: 'Standard',
          allowDuplicate: true
        });
        setIsAllocateModalOpen(false);
        setAllocateQty('');
        showToast(`Allocated ${qty} pairs to Order #${order.orderNo}`);
      } catch (err) {
        console.error('Error allocating stock:', err);
        showToast(err instanceof Error ? err.message : 'Could not allocate to order.', 'error');
      } finally {
        setIsSavingAllocate(false);
      }
    });
  };

  // Submit Handler: Wapsi / Return
  const handleSaveWapsi = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedArticleName || isSavingWapsi || isSaveLocked) return;
    const qty = Number(wapsiQty);
    const resolvedSize = (wapsiSize === '__CUSTOM__' ? wapsiCustomSize : wapsiSize).trim();
    if (!resolvedSize) {
      showToast('Please select or enter a valid size.', 'error');
      return;
    }
    if (!Number.isFinite(qty) || qty <= 0 || !wapsiDate) {
      showToast('Enter valid date and quantity.', 'error');
      return;
    }
    await runSaveWithLock(async () => {
      setIsSavingWapsi(true);
      try {
        await addStockReceipt({
          article: selectedArticleName,
          size: resolvedSize,
          quantity: qty,
          date: wapsiDate,
          source: `${wapsiSource} - ${wapsiReason}${wapsiNotes ? ` (${wapsiNotes})` : ''}`
        });
        setIsWapsiModalOpen(false);
        setWapsiQty('');
        setWapsiNotes('');
        setWapsiCustomSize('');
        showToast(`Stock Return recorded: ${qty} pairs of ${selectedArticleName} (Size ${resolvedSize})`);
      } catch (err) {
        console.error('Error recording stock return:', err);
        showToast(err instanceof Error ? err.message : 'Could not record stock return.', 'error');
      } finally {
        setIsSavingWapsi(false);
      }
    });
  };

  // Handle Editing Stock IN Item
  const handleSaveInEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingInItem || isSavingInEdit || isSaveLocked) return;
    const qty = Number(editInQty);
    if (!Number.isFinite(qty) || qty <= 0 || !editInDate) {
      showToast('Enter a valid date and positive pair quantity.', 'error');
      return;
    }
    await runSaveWithLock(async () => {
      setIsSavingInEdit(true);
      try {
        if (updateCuttingEntry) {
          const raw = editingInItem.rawEntry as Record<string, any> | undefined;
          await updateCuttingEntry(editingInItem.id, {
            date: editInDate,
            customerName: raw?.customerName || 'Stock',
            article: raw?.article || raw?.articleTitle || selectedArticleName || '',
            size: raw?.size || raw?.sizeName || '',
            average: raw?.average || '',
            remarks: raw?.remarks || '',
            pairs: qty,
            rate: Number(raw?.rate) || 0,
            billNo: raw?.billNo || ''
          });
          showToast('Stock In entry updated successfully.');
        }
        setEditingInItem(null);
      } catch (err) {
        console.error('Error updating stock in entry:', err);
        showToast('Could not update entry. Please try again.', 'error');
      } finally {
        setIsSavingInEdit(false);
      }
    });
  };

  // Handle Editing Stock OUT Item
  const handleSaveOutEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingOutItem || isSavingOutEdit || isSaveLocked) return;
    const qty = Number(editOutQty);
    if (!Number.isFinite(qty) || qty <= 0 || !editOutDate) {
      showToast('Enter a valid date and positive pair quantity.', 'error');
      return;
    }
    await runSaveWithLock(async () => {
      setIsSavingOutEdit(true);
      try {
        if (updateStockDelivery) {
          await updateStockDelivery(editingOutItem.id, {
            date: editOutDate,
            quantity: qty,
            customerName: editOutCustomer.trim() || editingOutItem.customerName || 'Customer'
          });
          showToast('Delivery entry updated successfully.');
        }
        setEditingOutItem(null);
      } catch (err) {
        console.error('Error updating delivery entry:', err);
        showToast('Could not update delivery. Please try again.', 'error');
      } finally {
        setIsSavingOutEdit(false);
      }
    });
  };

  // Handle Deliver button clicked in Directory list
  const handleOpenDeliverModal = (article: DistinctArticleStock) => {
    setDeliverTarget({
      articleName: article.articleName,
      availableStock: article.availableStock
    });
    setDeliverOrderId(orders.length > 0 ? orders[0].id : '');
    setDeliverDate(getTodayKarachiDate());
    setDeliverQty('');
  };

  const getOrderArticleRemaining = (orderId: string, articleName: string, sizeName?: string) => {
    const ord = orders.find(o => o.id === orderId);
    if (!ord) return { ordered: 0, delivered: 0, remaining: 0 };
    const artKey = normalizeTextKey(articleName);
    const normSz = (s?: string) => normalizeStockSize(s);
    const targetSz = sizeName ? normSz(sizeName) : null;

    let ordered = 0;
    (ord.items || []).forEach(itm => {
      const itmArt = (itm.title || itm.gloveType || itm.article || '').trim().toLowerCase();
      if (itmArt !== artKey) return;
      if (targetSz && targetSz !== 'standard') {
        if (Array.isArray(itm.customSizes) && itm.customSizes.length > 0) {
          const matchedSz = itm.customSizes.filter(cs => normSz(cs.size) === targetSz);
          if (matchedSz.length > 0) {
            ordered += matchedSz.reduce((s, cs) => s + (Number(cs.quantity) || 0), 0);
            return;
          }
        }
        if (itm.size && normSz(itm.size) === targetSz) {
          ordered += Number(itm.originalQty ?? itm.totalPairs ?? itm.qty ?? 0) || 0;
          return;
        }
      }
      ordered += Number(itm.originalQty ?? itm.totalPairs ?? itm.qty ?? 0) || 0;
    });

    const deletedDeliverySet = new Set(deletedDeliveryIdsList);
    const delivered = (deliveryHistory || [])
      .filter(d => !deletedDeliverySet.has(d.id) && (d.orderId === ord.id || d.customerOrderId === ord.id) && (d.article || '').trim().toLowerCase() === artKey && (!targetSz || targetSz === 'standard' || normSz(d.size) === targetSz))
      .reduce((s, d) => s + (isReturnInwardEntry(d) ? -Math.abs(Number(d.quantity) || 0) : Math.abs(Number(d.quantity) || 0)), 0);

    return {
      ordered,
      delivered,
      remaining: Math.max(0, ordered - delivered)
    };
  };

  const executeSingleOrderDelivery = async (extraMeta?: { isExtraDeliveryConfirmed?: boolean; extraDeliveredQty?: number }) => {
    if (!deliverTarget || isSavingDeliver || isSaveLocked) return;
    const qty = Number(deliverQty);
    const order = orders.find(o => o.id === deliverOrderId);
    if (!order || !Number.isFinite(qty) || qty <= 0) return;
    await runSaveWithLock(async () => {
      setIsSavingDeliver(true);
      try {
        const orderItem = order.items?.find(i => normalizeTextKey(i.title || i.gloveType || i.article) === normalizeTextKey(deliverTarget.articleName));
        const resolvedSize = orderItem?.size || 'Standard';
        const matched = stockManagement.find(s =>
          normalizeTextKey(s.article || s.articleName) === normalizeTextKey(deliverTarget.articleName) &&
          normalizeStockSize(s.size) === normalizeStockSize(resolvedSize)
        );
        const rate = orderItem?.rate || 0;
        await deliverFromStock({
          stockId: matched?.id,
          orderId: order.id,
          customerName: order.customerName || 'Customer',
          quantity: qty,
          date: deliverDate,
          article: deliverTarget.articleName,
          size: orderItem?.size || 'Standard',
          rate,
          amount: qty * rate,
          isExtraDeliveryConfirmed: extraMeta?.isExtraDeliveryConfirmed,
          extraDeliveredQty: extraMeta?.extraDeliveredQty,
          allowDuplicate: true
        });
        const beforeStock = deliverTarget.availableStock;
        const afterStock = beforeStock - qty;
        showToast(
          extraMeta?.isExtraDeliveryConfirmed
            ? `Delivered ${qty.toLocaleString()} pairs (${(extraMeta.extraDeliveredQty || 0).toLocaleString()} Extra Delivered confirmed). Stock remaining: ${afterStock.toLocaleString()}.`
            : `${deliverTarget.articleName} Total was ${beforeStock.toLocaleString()} - Delivered ${qty.toLocaleString()} = Remaining ${afterStock.toLocaleString()} pairs to Order #${order.orderNo}.`
        );
        setDeliverTarget(null);
        setDeliverQty('');
      } catch (err) {
        console.error('Error delivering stock:', err);
        showToast(err instanceof Error ? err.message : 'Could not confirm delivery.', 'error');
      } finally {
        setIsSavingDeliver(false);
      }
    });
  };

  const proceedSingleDeliveryWithExtraCheck = async (order: (typeof orders)[number], qty: number, sizeLabel: string) => {
    if (!deliverTarget) return;
    const stats = getOrderArticleRemaining(order.id, deliverTarget.articleName, sizeLabel);
    if (qty > stats.remaining) {
      const extraQty = qty - stats.remaining;
      setPendingExtraDeliveryConfirm({
        mode: 'single',
        orderedQty: stats.ordered,
        deliveringQty: stats.delivered + qty,
        extraQty,
        breakdown: [{
          article: deliverTarget.articleName,
          size: sizeLabel,
          orderedQty: stats.ordered,
          deliveringTotalQty: stats.delivered + qty,
          thisDeliveryQty: qty,
          extraQty
        }]
      });
      return;
    }
    await executeSingleOrderDelivery();
  };

  const handleConfirmDelivery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deliverTarget || isSavingDeliver || isSaveLocked) return;
    const qty = Number(deliverQty);
    if (!deliverOrderId) {
      showToast('Please select a customer order to deliver to.', 'error');
      return;
    }
    if (!Number.isFinite(qty) || qty <= 0) {
      showToast('Enter a valid positive pair quantity.', 'error');
      return;
    }
    const order = orders.find(o => o.id === deliverOrderId);
    if (!order) {
      showToast('Selected customer order not found.', 'error');
      return;
    }
    const orderItem = order.items?.find(i => (i.title || i.gloveType || '').toLowerCase() === deliverTarget.articleName.toLowerCase());
    const sizeLabel = orderItem?.size || 'Standard';

    const dupMatch = findDuplicateDeliveryMatch({
      date: deliverDate,
      customerName: order.customerName || 'Customer',
      orderId: order.id,
      article: deliverTarget.articleName,
      size: sizeLabel,
      quantity: qty
    });

    if (dupMatch) {
      setPendingDuplicateDeliveryConfirm({
        title: 'Duplicate Entry?',
        message: buildSameEntryMessage({
          date: deliverDate,
          actor: order.customerName || 'Customer',
          article: deliverTarget.articleName,
          size: sizeLabel,
          qty,
          orderNo: order.orderNo
        }),
        onSaveNew: async () => {
          await proceedSingleDeliveryWithExtraCheck(order, qty, sizeLabel);
        }
      });
      return;
    }

    await proceedSingleDeliveryWithExtraCheck(order, qty, sizeLabel);
  };

  // Article Edit & Delete Handlers
  const handleOpenEditArticle = (articleName: string) => {
    setEditingArticleName(articleName);
    setEditArticleNewName(articleName);
  };

  const handleSaveArticleRename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingArticleName || !editArticleNewName.trim() || isSavingArticleRename || isSaveLocked) return;
    if (editingArticleName.trim().toLowerCase() === editArticleNewName.trim().toLowerCase()) {
      setEditingArticleName(null);
      return;
    }
    await runSaveWithLock(async () => {
      setIsSavingArticleRename(true);
      try {
        if (updateArticleName) {
          await updateArticleName(editingArticleName, editArticleNewName.trim());
        }
        if (selectedArticleName && selectedArticleName.trim().toLowerCase() === editingArticleName.trim().toLowerCase()) {
          setSelectedArticleName(editArticleNewName.trim());
        }
        showToast('Article Renamed Successfully.');
        setEditingArticleName(null);
      } catch (err) {
        console.error('Error renaming article:', err);
        showToast(err instanceof Error ? err.message : 'Could not rename article.', 'error');
      } finally {
        setIsSavingArticleRename(false);
      }
    });
  };

  const handleOpenDeleteArticle = (articleName: string) => {
    setDeletingArticleName(articleName);
  };

  const handleConfirmDeleteArticle = async (reason?: string) => {
    if (!deletingArticleName) return;
    const nameToDelete = deletingArticleName;
    if (deleteWholeArticle) {
      await deleteWholeArticle(nameToDelete, { reason });
    }
    if (selectedArticleName && selectedArticleName.trim().toLowerCase() === nameToDelete.trim().toLowerCase()) {
      setSelectedSizeName(null);
      setSelectedArticleName(null);
    }
    showToast('Article Deleted & Moved to Recycle Bin');
    setDeletingArticleName(null);
  };

  // Handle Editing Return / Wapsi Item
  const handleSaveReturnEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingReturnItem || isSavingReturnEdit || isSaveLocked) return;
    const qty = Number(editReturnQty);
    if (!Number.isFinite(qty) || qty <= 0 || !editReturnDate) {
      showToast('Enter a valid return date and quantity.', 'error');
      return;
    }
    await runSaveWithLock(async () => {
      setIsSavingReturnEdit(true);
      try {
        if (updateCuttingReturn) {
          await updateCuttingReturn(editingReturnItem.id, {
            date: editReturnDate,
            remarks: editReturnRemarks,
            pairs: qty,
            rate: editingReturnItem.rate || 0
          });
          showToast('Return record updated successfully.');
        }
        setEditingReturnItem(null);
      } catch (err) {
        console.error('Error updating return record:', err);
        showToast(err instanceof Error ? err.message : 'Could not update return record.', 'error');
      } finally {
        setIsSavingReturnEdit(false);
      }
    });
  };

  // Handle Deleting History Item (Private Key verified via PrivateKeyDeleteModal)
  const handleConfirmDelete = async (reason?: string) => {
    if (!deletingItem) return;
    if (deletingItem.type === 'RETURN') {
      if (deleteCuttingReturn) {
        await deleteCuttingReturn(deletingItem.id, { reason });
        showToast('Return record deleted & moved to Recycle Bin.');
      }
    } else if (deletingItem.type === 'IN') {
      if (deleteStockInEntry) {
        await deleteStockInEntry(deletingItem.id, { reason });
      } else if (deleteCuttingEntry) {
        await deleteCuttingEntry(deletingItem.id, { reason });
      }
      showToast('Stock In receipt deleted & moved to Recycle Bin.');
    } else {
      if (deleteStockDelivery) {
        await deleteStockDelivery(
          deletingItem.id,
          {
            article: deletingItem.article || selectedArticleSummary?.articleName,
            quantity: deletingItem.quantity
          },
          { reason }
        );
      }
      showToast('Stock delivery deleted & moved to Recycle Bin.');
    }
    setDeletingItem(null);
  };

  const handleOpenEditDelivery = (group: { id: string; customerName: string; referenceNo: string; date: string; items: any[] }) => {
    const firstItem = group.items[0];
    const raw = deliveryHistory.find(d => d.id === firstItem?.id);
    const targetOrder = orders.find(o => o.orderNo === firstItem?.orderNo || (raw && o.id === raw.orderId));
    setEditingDelivery({
      id: firstItem?.id || group.id,
      groupId: group.id,
      customerName: group.customerName,
      orderId: targetOrder?.id || raw?.orderId || '',
      orderNo: firstItem?.orderNo || targetOrder?.orderNo || '',
      referenceNo: group.referenceNo,
      date: group.date,
      article: firstItem?.article || '',
      size: firstItem?.size || 'Standard',
      quantity: Number(firstItem?.quantity || group.items.reduce((s, i) => s + (Number(i.quantity) || 0), 0)),
      rawDelivery: raw
    });
    setEditDeliveryForm({
      customerName: group.customerName,
      orderId: targetOrder?.id || raw?.orderId || '',
      date: group.date,
      article: firstItem?.article || '',
      size: firstItem?.size || 'Standard',
      quantity: String(firstItem?.quantity || group.items.reduce((s, i) => s + (Number(i.quantity) || 0), 0))
    });
  };

  const handleOpenEditItemDelivery = (item: any, group: any) => {
    const raw = deliveryHistory.find(d => d.id === item.id);
    const targetOrder = orders.find(o => o.orderNo === item.orderNo || (raw && o.id === raw.orderId));
    setEditingDelivery({
      id: item.id,
      groupId: group.id,
      customerName: group.customerName,
      orderId: targetOrder?.id || raw?.orderId || '',
      orderNo: item.orderNo || targetOrder?.orderNo || '',
      referenceNo: group.referenceNo,
      date: group.date,
      article: item.article,
      size: item.size || 'Standard',
      quantity: Number(item.quantity),
      rawDelivery: raw
    });
    setEditDeliveryForm({
      customerName: group.customerName,
      orderId: targetOrder?.id || raw?.orderId || '',
      date: group.date,
      article: item.article,
      size: item.size || 'Standard',
      quantity: String(item.quantity)
    });
  };

  const handleSaveDeliveryEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDelivery || isSavingDeliveryEdit || isSaveLocked) return;
    const qty = Number(editDeliveryForm.quantity);
    if (!editDeliveryForm.date || !editDeliveryForm.customerName.trim() || !editDeliveryForm.article.trim() || !Number.isFinite(qty) || qty <= 0) {
      showToast('Date, customer, article, and valid positive quantity are required.', 'error');
      return;
    }
    await runSaveWithLock(async () => {
      setIsSavingDeliveryEdit(true);
      try {
        const targetOrder = editDeliveryForm.orderId ? orders.find(o => o.id === editDeliveryForm.orderId) : undefined;
        await updateStockDelivery(editingDelivery.id, {
          date: editDeliveryForm.date,
          customerName: targetOrder?.customerName || editDeliveryForm.customerName.trim(),
          orderId: editDeliveryForm.orderId || undefined,
          orderNo: targetOrder?.orderNo || undefined,
          article: editDeliveryForm.article.trim(),
          size: editDeliveryForm.size.trim() || 'Standard',
          quantity: qty
        });
        showToast('Stock Delivery updated successfully.');
        setEditingDelivery(null);
      } catch (err) {
        console.error('Error updating delivery:', err);
        showToast(err instanceof Error ? err.message : 'Could not update delivery.', 'error');
      } finally {
        setIsSavingDeliveryEdit(false);
      }
    });
  };

  const handleOpenDeleteDelivery = (group: { id: string; customerName: string; referenceNo: string; date?: string; totalPairs: number; items: any[] }) => {
    const firstRaw = group.items?.[0]?.id ? deliveryHistory.find(d => d.id === group.items[0].id) : undefined;
    setDeletingDelivery({
      id: group.id,
      customerName: group.customerName,
      referenceNo: group.referenceNo,
      date: group.date || firstRaw?.date || '',
      billNo: firstRaw?.billNo || '',
      gatePassNo: firstRaw?.gatePassNo || '',
      totalPairs: group.totalPairs,
      items: group.items
    });
  };

  const handleOpenDeleteItemDelivery = (item: any, group: any) => {
    const raw = deliveryHistory.find(d => d.id === item.id);
    setDeletingDelivery({
      id: item.id,
      customerName: group.customerName,
      orderId: item.orderId,
      orderNo: item.orderNo,
      referenceNo: group.referenceNo,
      date: group.date || raw?.date || '',
      billNo: raw?.billNo || '',
      gatePassNo: raw?.gatePassNo || '',
      totalPairs: Number(item.quantity),
      items: [item]
    });
  };

  const handleConfirmDeleteDelivery = async (reason?: string) => {
    if (!deletingDelivery) return;
    const itemIds = deletingDelivery.items.map(i => i.id).filter(Boolean);
    if (deleteBulkDeliveryPass && itemIds.length > 0) {
      await deleteBulkDeliveryPass(itemIds, deletingDelivery.orderId, { reason });
    } else {
      for (const itm of deletingDelivery.items) {
        if (itm.id) {
          await deleteStockDelivery(
            itm.id,
            {
              article: itm.article,
              quantity: Number(itm.quantity) || 0,
              orderId: itm.orderId || deletingDelivery.orderId
            },
            { reason }
          );
        }
      }
    }
    showToast(`Delivery deleted & moved to Recycle Bin. ${deletingDelivery.totalPairs.toLocaleString()} pairs returned to stock.`);
    setDeletingDelivery(null);
  };

  const handleConfirmClearAllStockOut = async (reason?: string) => {
    await clearAllStockOutData({ reason });
    setIsClearAllStockOutOpen(false);
  };

  // Handle Opening Bulk Delivery Modal
  const handleOpenBulkDelivery = () => {
    const nextBillNo = `Bill No. ${deliveryHistory.length + 19}`;
    setBulkBillNo(nextBillNo);
    setBulkDeliveryDate(getTodayKarachiDate());
    setBulkReferenceNo('');
    const firstOrder = orders.length > 0 ? orders[0] : null;
    setBulkSelectedOrderId(firstOrder ? firstOrder.id : '');
    setBulkCustomerName(firstOrder?.customerName || '');
    setBulkCustomerType('existing');
    setDeliveredItems([]);
    setIsDeliverItemPickerOpen(false);
    setIsBulkDeliveryOpen(true);
  };

  const handleOpenDeliverItemPicker = () => {
    setPickerSearch('');
    setPickerNewItemOpen(false);
    setPickerNewItemName('');
    const existingMap = new Map(deliveredItems.map(item => [item.articleName, item]));
    const available = distinctArticles;
    setPickerArticleRows(
      available.map(a => {
        const existing = existingMap.get(a.articleName);
        return {
          articleName: a.articleName,
          size: (a.sizes && a.sizes.length > 0) ? a.sizes.join(', ') : 'Standard',
          availableStock: a.availableStock,
          selected: !!existing,
          qty: existing ? String(existing.qty) : '',
          rate: existing && existing.rate > 0 ? String(existing.rate) : '',
          detail: existing ? existing.detail : ''
        };
      })
    );
    setIsDeliverItemPickerOpen(true);
  };

  const handleTogglePickerRow = (articleName: string) => {
    setPickerArticleRows(prev => prev.map(row => {
      if (row.articleName === articleName) {
        const nextSel = !row.selected;
        return {
          ...row,
          selected: nextSel,
          qty: nextSel && !row.qty ? (row.availableStock > 0 ? String(row.availableStock) : '') : row.qty
        };
      }
      return row;
    }));
  };

  const handlePickerFieldChange = (articleName: string, field: 'qty' | 'rate' | 'detail', value: string) => {
    setPickerArticleRows(prev => prev.map(row => {
      if (row.articleName === articleName) {
        return { ...row, [field]: value };
      }
      return row;
    }));
  };

  const handleAddPickerCustomItem = () => {
    const name = pickerNewItemName.trim();
    if (!name) {
      showToast('Enter article name', 'error');
      return;
    }
    const stock = Number(pickerNewItemStock) || 0;
    const newRow = {
      articleName: name,
      size: pickerNewItemSize.trim() || 'Standard',
      availableStock: stock,
      selected: true,
      qty: stock > 0 ? String(stock) : '',
      rate: '',
      detail: ''
    };
    setPickerArticleRows(prev => [newRow, ...prev]);
    setPickerNewItemName('');
    setPickerNewItemOpen(false);
    showToast(`Added ${name} to article list${stock > 0 ? ` with ${stock.toLocaleString()} pairs stock` : ''}.`);
  };

  const handleDonePicker = () => {
    const selected = pickerArticleRows.filter(r => r.selected && Number(r.qty) > 0);
    if (selected.length === 0) {
      showToast('Select at least one article and enter quantity.', 'error');
      return;
    }
    const newDelivered = selected.map(r => {
      const q = Number(r.qty);
      const rateVal = Number(r.rate) || 0;
      return {
        id: `${r.articleName}-${Date.now()}`,
        articleName: r.articleName,
        size: r.size,
        availableStock: r.availableStock,
        qty: q,
        rate: rateVal,
        detail: r.detail.trim(),
        amount: q * rateVal
      };
    });
    setDeliveredItems(newDelivered);
    setIsDeliverItemPickerOpen(false);
    showToast(`Added ${newDelivered.length} article(s) to delivery bill.`);
  };

  const handleRemoveDeliveredItem = (articleName: string) => {
    setDeliveredItems(prev => prev.filter(i => i.articleName !== articleName));
  };

  const executeBulkOrderDelivery = async (extraMeta?: { isExtraDeliveryConfirmed?: boolean; breakdownMap?: Map<string, number> }) => {
    if (isSavingBulkDelivery || isSaveLocked) return;
    const customer = bulkCustomerName.trim() || (bulkCustomerType === 'existing' && bulkSelectedOrderId ? (orders.find(o => o.id === bulkSelectedOrderId)?.customerName || 'Customer') : 'Direct Customer');
    await runSaveWithLock(async () => {
      setIsSavingBulkDelivery(true);
      try {
      const targetOrder = bulkCustomerType === 'existing' ? orders.find(o => o.id === bulkSelectedOrderId) : undefined;
      const now = new Date().toISOString();
      const batchId = `DEL-${Date.now()}`;
      const totalDelivered = deliveredItems.reduce((sum, item) => sum + item.qty, 0);

      for (const item of deliveredItems) {
        const qty = item.qty;
        const targetArtKey = normalizeTextKey(item.articleName);
        const targetSizeKey = normalizeStockSize(item.size || 'Standard');
        const matched = stockManagement.find(s =>
          normalizeTextKey(s.article || s.articleName) === targetArtKey &&
          normalizeStockSize(s.size) === targetSizeKey
        );
        const itemExtraQty = extraMeta?.breakdownMap?.get(item.articleName.trim().toLowerCase()) || 0;

        if (matched && targetOrder && deliverFromStock) {
          await deliverFromStock({
            stockId: matched.id,
            orderId: targetOrder.id,
            customerName: customer,
            quantity: qty,
            date: bulkDeliveryDate,
            billNo: bulkBillNo,
            biltyNo: bulkReferenceNo.trim(),
            rate: item.rate || 0,
            amount: item.amount || (qty * (item.rate || 0)),
            article: item.articleName,
            size: item.size || 'Standard',
            isExtraDeliveryConfirmed: itemExtraQty > 0 ? true : extraMeta?.isExtraDeliveryConfirmed,
            extraDeliveredQty: itemExtraQty,
            allowDuplicate: true
          });
        } else if (db) {
          const normId = item.articleName.replace(/[^a-zA-Z0-9_-]/g, '_');
          const scopedArtId = activeCompanyId === 'company-a' ? normId : `${activeCompanyId}__${normId}`;
          const deliveryRef = doc(collection(db, 'stock_delivery_history'));
          const articleRef = doc(db, 'article_stock', scopedArtId);
          const extraNote = itemExtraQty > 0 ? `${qty} Delivered (${itemExtraQty} Extra Delivered - Confirmed by User)` : '';

          const deliveryDoc = {
            id: deliveryRef.id,
            companyId: activeCompanyId,
            deliveryGroupId: batchId,
            billNo: bulkBillNo,
            referenceNo: bulkReferenceNo.trim(),
            biltyNo: bulkReferenceNo.trim(),
            orderId: targetOrder?.id || '',
            orderNo: targetOrder?.orderNo || '',
            date: bulkDeliveryDate,
            deliveryDate: bulkDeliveryDate,
            customerName: customer,
            partyName: customer,
            article: item.articleName,
            size: item.size || 'Standard',
            quantity: qty,
            rate: item.rate || 0,
            amount: item.amount || 0,
            detail: item.detail || '',
            ...(itemExtraQty > 0 ? { isExtraDeliveryConfirmed: true, extraDeliveredQty: itemExtraQty, notes: extraNote } : {}),
            createdAt: now
          };

          await setDoc(deliveryRef, deliveryDoc);
          await updateDoc(articleRef, {
            companyId: activeCompanyId,
            totalAvailable: increment(-qty),
            totalDelivered: increment(qty),
            deliveryHistory: arrayUnion({
              date: bulkDeliveryDate,
              orderNo: targetOrder?.orderNo || (bulkReferenceNo ? `Receipt: ${bulkReferenceNo}` : bulkBillNo),
              customerName: customer,
              pairs: qty,
              remainingAfter: item.availableStock - qty,
              deliveryId: deliveryRef.id,
              billNo: bulkBillNo,
              rate: item.rate || 0,
              amount: item.amount || 0,
              detail: item.detail || ''
            })
          }).catch(async () => {
            await setDoc(articleRef, {
              companyId: activeCompanyId,
              articleName: item.articleName,
              totalAvailable: item.availableStock - qty,
              totalDelivered: qty,
              deliveryHistory: [{
                date: bulkDeliveryDate,
                orderNo: targetOrder?.orderNo || (bulkReferenceNo ? `Receipt: ${bulkReferenceNo}` : bulkBillNo),
                customerName: customer,
                pairs: qty,
                remainingAfter: item.availableStock - qty,
                deliveryId: deliveryRef.id,
                billNo: bulkBillNo,
                rate: item.rate || 0,
                amount: item.amount || 0,
                detail: item.detail || ''
              }]
            }, { merge: true });
          });

          if (targetOrder) {
            const subHistoryRef = doc(collection(db, 'customer_orders', targetOrder.id, 'order_history'));
            await setDoc(subHistoryRef, {
              date: bulkDeliveryDate,
              actionType: 'dispatched_to_customer',
              quantity: qty,
              article: item.articleName,
              size: item.size || 'Standard',
              notes: extraNote || (bulkReferenceNo ? `Receipt Ref: ${bulkReferenceNo}` : `${bulkBillNo} from Stock Management`),
              ...(itemExtraQty > 0 ? { isExtraDeliveryConfirmed: true, extraDeliveredQty: itemExtraQty } : {}),
              createdAt: now
            });
          }
        }
      }

      showToast(`Delivery recorded (${bulkBillNo}): ${totalDelivered.toLocaleString()} pairs across ${deliveredItems.length} article(s).`);
      setIsBulkDeliveryOpen(false);
      setDeliveredItems([]);
    } catch (err) {
      console.error('Error processing bulk delivery:', err);
      showToast(err instanceof Error ? err.message : 'Could not process bulk delivery.', 'error');
    } finally {
      setIsSavingBulkDelivery(false);
    }
    });
  };

  const proceedBulkDeliveryWithExtraCheck = async () => {
    const targetOrder = bulkCustomerType === 'existing' ? orders.find(o => o.id === bulkSelectedOrderId) : undefined;
    if (targetOrder) {
      const breakdown: ExtraDeliveryLineBreakdown[] = [];
      let totalOrdered = 0;
      let totalDelivering = 0;
      let totalExtra = 0;
      const byArtQty = new Map<string, { articleName: string; size: string; qty: number }>();
      deliveredItems.forEach(item => {
        const k = item.articleName.trim().toLowerCase();
        const cur = byArtQty.get(k) || { articleName: item.articleName, size: item.size || 'Standard', qty: 0 };
        cur.qty += item.qty;
        byArtQty.set(k, cur);
      });
      byArtQty.forEach(agg => {
        const stats = getOrderArticleRemaining(targetOrder.id, agg.articleName);
        if (agg.qty > stats.remaining) {
          const extra = agg.qty - stats.remaining;
          totalOrdered += stats.ordered;
          totalDelivering += stats.delivered + agg.qty;
          totalExtra += extra;
          breakdown.push({
            article: agg.articleName,
            size: agg.size,
            orderedQty: stats.ordered,
            deliveringTotalQty: stats.delivered + agg.qty,
            thisDeliveryQty: agg.qty,
            extraQty: extra
          });
        }
      });
      if (breakdown.length > 0) {
        setPendingExtraDeliveryConfirm({
          mode: 'bulk',
          orderedQty: totalOrdered,
          deliveringQty: totalDelivering,
          extraQty: totalExtra,
          breakdown
        });
        return;
      }
    }

    await executeBulkOrderDelivery();
  };

  const handleSaveBulkDelivery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingBulkDelivery || isSaveLocked) return;
    if (deliveredItems.length === 0) {
      showToast('Please add at least one article to deliver using [+ Add Item].', 'error');
      return;
    }
    if (!bulkDeliveryDate) {
      showToast('Please select a delivery date.', 'error');
      return;
    }

    const targetOrder = bulkCustomerType === 'existing' ? orders.find(o => o.id === bulkSelectedOrderId) : undefined;
    const customer = bulkCustomerName.trim() || (targetOrder?.customerName || 'Direct Customer');
    const matchedPairs = deliveredItems
      .map(item => ({
        item,
        existing: findDuplicateDeliveryMatch({
          date: bulkDeliveryDate,
          customerName: customer,
          orderId: targetOrder?.id,
          article: item.articleName,
          size: item.size || 'Standard',
          quantity: item.qty,
          billNo: bulkBillNo
        })
      }))
      .filter((x): x is { item: typeof deliveredItems[number]; existing: NonNullable<typeof x.existing> } => Boolean(x.existing));

    if (matchedPairs.length > 0) {
      const first = matchedPairs[0];
      setPendingDuplicateDeliveryConfirm({
        title: 'Duplicate Entry?',
        message: buildSameEntryMessage({
          date: bulkDeliveryDate,
          actor: customer,
          article: first.item.articleName,
          size: first.item.size || 'Standard',
          qty: first.item.qty,
          orderNo: targetOrder?.orderNo
        }),
        onSaveNew: async () => {
          await proceedBulkDeliveryWithExtraCheck();
        }
      });
      return;
    }

    await proceedBulkDeliveryWithExtraCheck();
  };

  const handleConfirmExtraDeliveryYes = async () => {
    if (!pendingExtraDeliveryConfirm) return;
    setIsSubmittingExtraConfirm(true);
    try {
      if (pendingExtraDeliveryConfirm.mode === 'single') {
        await executeSingleOrderDelivery({
          isExtraDeliveryConfirmed: true,
          extraDeliveredQty: pendingExtraDeliveryConfirm.extraQty
        });
      } else {
        const breakdownMap = new Map<string, number>();
        pendingExtraDeliveryConfirm.breakdown.forEach(b => {
          breakdownMap.set(b.article.trim().toLowerCase(), (breakdownMap.get(b.article.trim().toLowerCase()) || 0) + b.extraQty);
        });
        await executeBulkOrderDelivery({
          isExtraDeliveryConfirmed: true,
          breakdownMap
        });
      }
      setPendingExtraDeliveryConfirm(null);
    } finally {
      setIsSubmittingExtraConfirm(false);
    }
  };

  const handleCancelExtraDeliveryNo = () => {
    setPendingExtraDeliveryConfirm(null);
    showToast('Extra Delivery Cancelled', 'info');
  };

  // Handle Opening Add Item Modal
  const handleOpenAddItemModal = () => {
    setAddItemDate(getTodayKarachiDate());
    setAddItemSource('Factory Workshop / Direct Stock');
    setAddItemBillNo('');
    setAddItemSearch('');
    setIsAddingNewCustomArticle(false);
    setNewCustomArticleInput('');
    setAddItemEntries(
      distinctArticles.map(a => ({
        articleName: a.articleName,
        size: (a.sizes && a.sizes.length > 0) ? a.sizes[0] : 'Standard',
        qty: '',
        rate: a.unitRate ? String(a.unitRate) : '',
        selected: false
      }))
    );
    setIsAddItemModalOpen(true);
  };

  const handleAddCustomArticleEntry = () => {
    const trimmed = newCustomArticleInput.trim();
    if (!trimmed) {
      showToast('Enter article name first.', 'error');
      return;
    }
    const already = addItemEntries.find(e => e.articleName.toLowerCase() === trimmed.toLowerCase());
    if (already) {
      showToast('Article already exists in list.', 'error');
      return;
    }
    setAddItemEntries(prev => [
      {
        articleName: trimmed,
        size: 'Standard',
        qty: '',
        rate: '',
        selected: true
      },
      ...prev
    ]);
    setNewCustomArticleInput('');
    setIsAddingNewCustomArticle(false);
    showToast(`Added ${trimmed} to stock entry list.`);
  };

  const handleToggleAddItem = (articleName: string) => {
    setAddItemEntries(prev => prev.map(entry => {
      if (entry.articleName === articleName) {
        return { ...entry, selected: !entry.selected };
      }
      return entry;
    }));
  };

  const handleAddItemFieldChange = (articleName: string, field: 'size' | 'qty' | 'rate', val: string) => {
    setAddItemEntries(prev => prev.map(entry => {
      if (entry.articleName === articleName) {
        return { ...entry, [field]: val };
      }
      return entry;
    }));
  };

  const handleSaveAddItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingAddItem || isSaveLocked) return;
    const selected = addItemEntries.filter(e => e.selected && Number(e.qty) > 0);
    if (selected.length === 0) {
      showToast('Select at least one item with a valid positive quantity.', 'error');
      return;
    }
    if (!addItemDate) {
      showToast('Please select a date.', 'error');
      return;
    }
    await runSaveWithLock(async () => {
      setIsSavingAddItem(true);
      try {
        for (const item of selected) {
          const qty = Number(item.qty);
          const rate = Number(item.rate) || 0;
          await addStockReceipt({
            article: item.articleName,
            size: item.size || 'Standard',
            quantity: qty,
            date: addItemDate,
            source: addItemSource.trim() || 'Factory Workshop / Direct Stock',
            totalBalance: qty * rate
          });
        }
        const totalPairs = selected.reduce((sum, i) => sum + Number(i.qty), 0);
        showToast(`Stock IN recorded: ${totalPairs.toLocaleString()} pairs added across ${selected.length} items.`);
        setIsAddItemModalOpen(false);
      } catch (err) {
        console.error('Error adding stock items:', err);
        showToast(err instanceof Error ? err.message : 'Could not add stock items.', 'error');
      } finally {
        setIsSavingAddItem(false);
      }
    });
  };

  // Handle Transfer to Order Modal
  const handleOpenTransferModal = (row: any) => {
    setTransferTargetRow(row);
    setTransferOrderId(orders.length > 0 ? orders[0].id : '');
    setTransferQty(String(row.qtyIn || ''));
    setTransferDate(getTodayKarachiDate());
    setTransferNote(`Transferred to Order (Original Received: ${formatDate(row.date)})`);
  };

  const handleSaveTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transferTargetRow || !selectedArticleName || isSavingTransfer || isSaveLocked) return;
    const qty = Number(transferQty);
    if (!transferOrderId) {
      showToast('Please select a customer order to transfer to.', 'error');
      return;
    }
    if (!Number.isFinite(qty) || qty <= 0) {
      showToast('Enter a valid positive transfer quantity.', 'error');
      return;
    }
    const chosenOrder = orders.find(o => o.id === transferOrderId);
    if (!chosenOrder) {
      showToast('Selected customer order not found.', 'error');
      return;
    }
    await runSaveWithLock(async () => {
      setIsSavingTransfer(true);
      try {
        const now = new Date().toISOString();
        const matchedCutting =
          cuttingEntries.find(c => c.id === transferTargetRow.id) ||
          cuttingTransactions.find(t => t.id === transferTargetRow.id);

        if (matchedCutting && updateCuttingEntry) {
          const transferNotes = transferNote?.trim() || `Transferred from Stock (Received: ${formatDate(transferTargetRow.date)})`;
          await updateCuttingEntry(matchedCutting.id, {
            orderId: chosenOrder.id,
            orderNo: chosenOrder.orderNo,
            customerName: chosenOrder.customerName,
            customerOrder: `${chosenOrder.customerName} - ${chosenOrder.orderNo}`,
            isDirectStock: false,
            transferDate,
            remarks: matchedCutting.remarks
              ? matchedCutting.remarks
              : transferNotes
          });
        } else if (db) {
          // Standalone article_stock / manual receipt without a cuttingEntries doc
          const subHistoryRef = doc(collection(db, 'customer_orders', chosenOrder.id, 'order_history'));
          await setDoc(subHistoryRef, {
            date: transferDate,
            actionType: 'stock_received',
            quantity: qty,
            personName: transferTargetRow.source || 'Stock Transfer',
            article: selectedArticleName,
            notes: transferNote || `Transferred from Stock (Received: ${formatDate(transferTargetRow.date)})`,
            createdAt: now
          });

          const topHistoryRef = doc(collection(db, 'order_dispatch_history'));
          await setDoc(topHistoryRef, {
            companyId: activeCompanyId,
            orderId: chosenOrder.id,
            orderNo: chosenOrder.orderNo,
            date: transferDate,
            actionType: 'stock_received',
            quantity: qty,
            personName: transferTargetRow.source || 'Stock Transfer',
            article: selectedArticleName,
            notes: transferNote || `Transferred from Stock (Received: ${formatDate(transferTargetRow.date)})`,
            createdAt: now
          });
        }

        showToast(`Transferred ${qty.toLocaleString()} pairs of ${selectedArticleName} to Order #${chosenOrder.orderNo} (${chosenOrder.customerName}).`);
        setTransferTargetRow(null);
      } catch (err) {
        console.error('Error transferring stock to order:', err);
        showToast(err instanceof Error ? err.message : 'Could not transfer stock to order.', 'error');
      } finally {
        setIsSavingTransfer(false);
      }
    });
  };

  // Toggle delivery expansion in Stock OUT report
  const toggleDeliveryExpand = (id: string) => {
    setExpandedDeliveries(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // Grouped deliveries for Stock OUT Report tab
  const groupedDeliveries = useMemo(() => {
    const groupMap = new Map<string, {
      id: string;
      date: string;
      customerName: string;
      referenceNo: string;
      entryType: 'delivery' | 'return_inward';
      gatePassNo: string;
      totalPairs: number;
      items: Array<{
        id: string;
        article: string;
        size: string;
        quantity: number;
        orderNo?: string;
        orderId?: string;
      }>;
    }>();

    (deliveryHistory || []).forEach(d => {
      if (isNonStockLedgerEntryName(d.article)) return;
      const date = d.date || (d as any).deliveryDate || '';
      const customer = d.customerName || (d as any).partyName || 'Customer';
      const isReturn = isReturnInwardEntry(d);
      const passTok = String(
        isReturn ? (d.returnNo || d.gatePassNo || '') : (d.gatePassNo || '')
      ).trim();
      const ref = passTok || (d as any).referenceNo || (d as any).biltyNo || d.orderNo || '';
      const passKey = passTok ? passTok.toLowerCase() : '';
      const groupId =
        (d as any).deliveryGroupId ||
        (passKey
          ? `${isReturn ? 'ret' : 'out'}__${customer.toLowerCase()}__${passKey}`
          : `${isReturn ? 'ret' : 'out'}__${customer.toLowerCase()}__${date}__${ref || d.id}`);

      if (!groupMap.has(groupId)) {
        groupMap.set(groupId, {
          id: groupId,
          date,
          customerName: customer,
          referenceNo: passTok ? `${isReturn ? 'Return' : 'GP'} #${passTok}` : (ref || (d.orderNo ? `Order #${d.orderNo}` : '—')),
          entryType: isReturn ? 'return_inward' : 'delivery',
          gatePassNo: passTok,
          totalPairs: 0,
          items: []
        });
      }

      const g = groupMap.get(groupId)!;
      const absQty = Math.abs(Number(d.quantity) || 0);
      g.totalPairs += absQty;
      g.items.push({
        id: d.id,
        article: d.article || 'Article',
        size: d.size || 'Standard',
        quantity: absQty,
        orderNo: d.orderNo,
        orderId: d.orderId || d.customerOrderId
      });
    });

    const list = Array.from(groupMap.values());
    return list.sort((a, b) => safeStringCompare(b.date, a.date));
  }, [deliveryHistory]);

  const filteredGroupedDeliveries = useMemo(() => {
    if (!searchQuery.trim()) return groupedDeliveries;
    const q = searchQuery.toLowerCase().trim();
    return groupedDeliveries.filter(g => 
      g.customerName.toLowerCase().includes(q) ||
      g.referenceNo.toLowerCase().includes(q) ||
      g.items.some(i => i.article.toLowerCase().includes(q))
    );
  }, [groupedDeliveries, searchQuery]);

  // Stock OUT By-Articles Summary (for Stock OUT -> By Articles view)
  const stockOutArticlesSummary = useMemo(() => {
    const norm = (s?: string) => (s || '').trim().toLowerCase();
    const map = new Map<string, {
      articleName: string;
      totalOut: number;
      deliveriesCount: number;
      lastDispatchDate: string;
      sizes: Set<string>;
    }>();

    const deletedDeliverySet = new Set(deletedDeliveryIdsList);
    distinctArticles.forEach(a => {
      if (a.totalOut !== 0) {
        const key = norm(a.articleName);
        map.set(key, {
          articleName: a.articleName,
          totalOut: a.totalOut,
          deliveriesCount: 0,
          lastDispatchDate: a.lastDeliveredDate || '',
          sizes: new Set(a.sizes || [])
        });
      }
    });

    (deliveryHistory || []).forEach(d => {
      if ((d as any).isDeleted || deletedDeliverySet.has(d.id)) return;
      const art = (d.article || '').trim();
      if (!art || isNonStockLedgerEntryName(art)) return;
      const key = norm(art);
      const isRet = isReturnInwardEntry(d);
      const absQty = Math.abs(Number(d.quantity) || 0);
      const signedQty = isRet ? -absQty : absQty;
      const existing = map.get(key);
      if (existing) {
        existing.deliveriesCount += 1;
        if (d.size) existing.sizes.add(d.size);
        if (d.date && (!existing.lastDispatchDate || d.date > existing.lastDispatchDate)) {
          existing.lastDispatchDate = d.date;
        }
      } else {
        map.set(key, {
          articleName: art,
          totalOut: signedQty,
          deliveriesCount: 1,
          lastDispatchDate: d.date || '',
          sizes: new Set(d.size ? [d.size] : ['Standard'])
        });
      }
    });

    (exportBills || []).forEach(b => {
      if (b.isCancelled || b.ledgerScope === 'local' || b.entryType === 'give') return;
      const bBillNoLow = norm(b.billNo || '');
      const linkedSet = new Set(b.linkedDeliveryIds || []);
      (b.items || []).forEach((itm, idx) => {
        const art = (itm.article || '').trim();
        if (!art || isNonStockLedgerEntryName(art)) return;
        const key = norm(art);
        const alreadyInDel = (deliveryHistory || []).some(
          d =>
            !deletedDeliverySet.has(d.id) &&
            d.entryType !== 'return_inward' &&
            norm(d.article || '') === key &&
            (linkedSet.has(d.id) ||
              (bBillNoLow && norm(d.billNo || '') === bBillNoLow) ||
              (b.orderId && (d.orderId === b.orderId || d.customerOrderId === b.orderId)))
        );
        if (alreadyInDel) return;
        const expId = `expbill-${b.id}-${idx}`;
        if (deletedDeliverySet.has(expId)) return;
        const qty = Math.abs(Number(itm.qty) || 0);
        if (qty <= 0) return;
        const existing = map.get(key);
        if (existing) {
          existing.deliveriesCount += 1;
          if (itm.size) existing.sizes.add(itm.size);
          if (b.date && (!existing.lastDispatchDate || b.date > existing.lastDispatchDate)) {
            existing.lastDispatchDate = b.date;
          }
        } else {
          map.set(key, {
            articleName: art,
            totalOut: qty,
            deliveriesCount: 1,
            lastDispatchDate: b.date || '',
            sizes: new Set(itm.size ? [itm.size] : ['Standard'])
          });
        }
      });
    });

    const q = searchQuery.trim().toLowerCase();
    return Array.from(map.values())
      .filter(a => !q || a.articleName.toLowerCase().includes(q))
      .sort((a, b) => safeStringCompare(b.lastDispatchDate, a.lastDispatchDate) || safeStringCompare(a.articleName, b.articleName));
  }, [distinctArticles, deliveryHistory, exportBills, deletedDeliveryIdsList, searchQuery]);

  const stockReportsData = useMemo(() => {
    const rateByKey = new Map<string, number>();
    distinctArticles.forEach(a => {
      rateByKey.set(a.articleName.trim().toLowerCase(), Number(a.unitRate) || 0);
    });

    // 1. Available Stock Report — STRICT: exclude availableStock === 0
    const availableRows = distinctArticles.filter(a => a.availableStock !== 0);
    const availTotalIn = availableRows.reduce((s, a) => s + a.totalIn, 0);
    const availTotalOut = availableRows.reduce((s, a) => s + a.totalOut, 0);
    const availTotalPlus = availableRows.filter(a => a.availableStock > 0).reduce((s, a) => s + a.availableStock, 0);
    const availTotalMinus = availableRows.filter(a => a.availableStock < 0).reduce((s, a) => s + Math.abs(a.availableStock), 0);
    const availNetPairs = availTotalPlus - availTotalMinus;
    const availTotalVal = availableRows.reduce((s, a) => s + a.stockValue, 0);

    // 2. All Stock Report — ALL articles (Plus, Minus & Zero)
    const allTotalIn = distinctArticles.reduce((s, a) => s + a.totalIn, 0);
    const allTotalOut = distinctArticles.reduce((s, a) => s + a.totalOut, 0);
    const allTotalPlus = distinctArticles.filter(a => a.availableStock > 0).reduce((s, a) => s + a.availableStock, 0);
    const allTotalMinus = distinctArticles.filter(a => a.availableStock < 0).reduce((s, a) => s + Math.abs(a.availableStock), 0);
    const allNetPairs = allTotalPlus - allTotalMinus;
    const allTotalVal = distinctArticles.reduce((s, a) => s + a.stockValue, 0);

    // 3. Stock In Report — ONLY IN entries (newest first)
    const seenInIds = new Set<string>();
    const inRows: Array<{
      id: string;
      date: string;
      articleName: string;
      qty: number;
      rate: number;
      totalValue: number;
      detail: string;
    }> = [];
    distinctArticles.forEach(art => {
      const history = getStockInHistory(art.articleName);
      history.forEach(item => {
        if (seenInIds.has(item.id)) return;
        const qty = Number(item.quantity) || 0;
        if (qty <= 0) return;
        seenInIds.add(item.id);
        const artName = item.article || art.articleName;
        const rate = Number(item.rate) || rateByKey.get(artName.trim().toLowerCase()) || 0;
        const detailParts = [
          item.source || 'Cutting / Stock Entry',
          item.size && item.size !== 'Standard' ? `Size ${item.size}` : '',
          item.orderNo && item.orderNo !== '-' ? `Order #${item.orderNo}` : '',
          item.customerName && !item.customerName.includes('Direct Stock IN') ? item.customerName : ''
        ].filter(Boolean);
        inRows.push({
          id: item.id,
          date: item.date || '',
          articleName: artName,
          qty,
          rate,
          totalValue: qty * rate,
          detail: detailParts.join(' • ')
        });
      });
    });
    inRows.sort((a, b) => safeStringCompare(b.date, a.date) || safeStringCompare(b.id, a.id));
    const totalInQty = inRows.reduce((s, r) => s + r.qty, 0);
    const totalInValue = inRows.reduce((s, r) => s + r.totalValue, 0);

    // 4. Stock Out Report — ONLY OUT entries (exclude return inward, newest first)
    const seenOutIds = new Set<string>();
    const outRows: Array<{
      id: string;
      date: string;
      articleName: string;
      qty: number;
      rate: number;
      totalValue: number;
      detail: string;
    }> = [];
    distinctArticles.forEach(art => {
      const history = getStockOutHistory(art.articleName);
      history.forEach(item => {
        if (seenOutIds.has(item.id)) return;
        if (item.entryType === 'return_inward') return;
        const qty = Number(item.quantity) || 0;
        if (qty <= 0) return;
        seenOutIds.add(item.id);
        const raw = item.rawEntry as any;
        const artName = (raw?.article as string) || art.articleName;
        const rate = Number(raw?.rate) || rateByKey.get(artName.trim().toLowerCase()) || 0;
        const detailParts = [
          item.destination || item.orderName || item.customerName || 'Delivered',
          item.size && item.size !== 'Standard' ? `Size ${item.size}` : '',
          item.orderNo ? `Order #${item.orderNo}` : '',
          raw?.gatePassNo ? `GP #${raw.gatePassNo}` : ''
        ].filter(Boolean);
        outRows.push({
          id: item.id,
          date: item.date || '',
          articleName: artName,
          qty,
          rate,
          totalValue: qty * rate,
          detail: detailParts.join(' • ')
        });
      });
    });
    outRows.sort((a, b) => safeStringCompare(b.date, a.date) || safeStringCompare(b.id, a.id));
    const totalOutQty = outRows.reduce((s, r) => s + r.qty, 0);
    const totalOutValue = outRows.reduce((s, r) => s + r.totalValue, 0);

    return {
      available: {
        rows: availableRows,
        totalIn: availTotalIn,
        totalOut: availTotalOut,
        totalPlus: availTotalPlus,
        totalMinus: availTotalMinus,
        netPairs: availNetPairs,
        totalVal: availTotalVal
      },
      all: {
        rows: distinctArticles,
        totalIn: allTotalIn,
        totalOut: allTotalOut,
        totalPlus: allTotalPlus,
        totalMinus: allTotalMinus,
        netPairs: allNetPairs,
        totalVal: allTotalVal
      },
      in: {
        rows: inRows,
        totalQty: totalInQty,
        totalValue: totalInValue
      },
      out: {
        rows: outRows,
        totalQty: totalOutQty,
        totalValue: totalOutValue
      }
    };
  }, [distinctArticles, getStockInHistory, getStockOutHistory]);

  const handleDownloadActiveStockReportPdf = (reportType: 'available' | 'all' | 'in' | 'out') => {
    try {
      const factoryTitle = settings.factoryName || 'HIGH AIMS ENTERPRISES';
      const docPdf = new jsPDF({ orientation: reportType === 'available' ? 'landscape' : 'portrait', unit: 'mm', format: 'a4' });
      const pageW = docPdf.internal.pageSize.getWidth();
      const titleMap = {
        available: 'Available Stock Report',
        all: 'All Stock Report',
        in: 'Stock In Report',
        out: 'Stock Out Report'
      } as const;
      const reportTitle = titleMap[reportType];

      docPdf.setFillColor(29, 78, 216);
      docPdf.rect(0, 0, pageW, 27, 'F');
      docPdf.setTextColor(255, 255, 255);
      docPdf.setFont('helvetica', 'bold');
      docPdf.setFontSize(13.5);
      docPdf.text(`${factoryTitle} - ${reportTitle}`, 14, 12);
      docPdf.setFont('helvetica', 'normal');
      docPdf.setFontSize(8.5);
      docPdf.text(`Generated: ${formatDate(getTodayKarachiDate())}`, pageW - 14, 12, { align: 'right' });

      if (reportType === 'available') {
        const d = stockReportsData.available;
        const netPrefix = d.netPairs > 0 ? '+ ' : d.netPairs < 0 ? '- ' : '';
        docPdf.setFontSize(9);
        docPdf.text(
          `Available Articles: ${d.rows.length}   |   Plus Stock: +${d.totalPlus.toLocaleString()}   |   Minus Stock: -${d.totalMinus.toLocaleString()}   |   Net Available: ${netPrefix}${Math.abs(d.netPairs).toLocaleString()} Pairs`,
          14,
          20
        );

        autoTable(docPdf, {
          head: [['#', 'Article Name', 'Stock In', 'Stock Out', 'Plus (+)', 'Minus (-)', 'Available Stock', 'Rate / Pair', 'Total Value']],
          body:
            d.rows.length > 0
              ? d.rows.map((art, i) => [
                  String(i + 1),
                  art.articleName,
                  art.totalIn.toLocaleString(),
                  art.totalOut.toLocaleString(),
                  art.availableStock > 0 ? `+ ${art.availableStock.toLocaleString()} Pairs` : '-',
                  art.availableStock < 0 ? `- ${Math.abs(art.availableStock).toLocaleString()} Pairs` : '-',
                  `${art.availableStock > 0 ? '+ ' : '- '}${Math.abs(art.availableStock).toLocaleString()} Pairs`,
                  art.unitRate > 0 ? formatCurrency(art.unitRate, settings.currency) : '-',
                  formatCurrency(art.stockValue, settings.currency)
                ])
              : [['-', 'No available stock articles', '0', '0', '-', '-', '0 Pairs', '-', formatCurrency(0, settings.currency)]],
          foot: [
            [
              '',
              `TOTAL (${d.rows.length} Available Articles)`,
              d.totalIn.toLocaleString(),
              d.totalOut.toLocaleString(),
              `+ ${d.totalPlus.toLocaleString()}`,
              `- ${d.totalMinus.toLocaleString()}`,
              `${netPrefix}${Math.abs(d.netPairs).toLocaleString()} Pairs`,
              '',
              formatCurrency(d.totalVal, settings.currency)
            ]
          ],
          startY: 33,
          styles: { fontSize: 8.2, cellPadding: 2.3 },
          headStyles: { fillColor: [29, 78, 216], textColor: [255, 255, 255], fontStyle: 'bold' },
          footStyles: { fillColor: [239, 246, 255], textColor: [30, 58, 138], fontStyle: 'bold' },
          columnStyles: {
            0: { halign: 'center', cellWidth: 10 },
            2: { halign: 'right' },
            3: { halign: 'right' },
            4: { halign: 'right', textColor: [4, 120, 87], fontStyle: 'bold' },
            5: { halign: 'right', textColor: [220, 38, 38], fontStyle: 'bold' },
            6: { halign: 'right', fontStyle: 'bold' },
            7: { halign: 'right' },
            8: { halign: 'right', fontStyle: 'bold' }
          },
          didParseCell: data => {
            if (data.section === 'body' && data.column.index === 6) {
              const rowItem = d.rows[data.row.index];
              if (rowItem) {
                data.cell.styles.textColor = rowItem.availableStock > 0 ? [4, 120, 87] : [220, 38, 38];
              }
            }
          }
        });
      } else if (reportType === 'all') {
        const d = stockReportsData.all;
        const netPrefix = d.netPairs > 0 ? '+ ' : d.netPairs < 0 ? '- ' : '';
        docPdf.setFontSize(9);
        docPdf.text(
          `Total Articles: ${d.rows.length}   |   Net Stock Pairs: ${netPrefix}${Math.abs(d.netPairs).toLocaleString()} Pairs   |   Total Value: ${formatCurrency(d.totalVal, settings.currency)}`,
          14,
          20
        );

        autoTable(docPdf, {
          head: [['#', 'Article Name', 'Stock In', 'Stock Out', 'Available Stock', 'Rate / Pair', 'Value']],
          body:
            d.rows.length > 0
              ? d.rows.map((art, i) => [
                  String(i + 1),
                  art.articleName,
                  art.totalIn.toLocaleString(),
                  art.totalOut.toLocaleString(),
                  art.availableStock === 0
                    ? '0 - Out of Stock'
                    : `${art.availableStock > 0 ? '+ ' : '- '}${Math.abs(art.availableStock).toLocaleString()} Pairs`,
                  art.unitRate > 0 ? formatCurrency(art.unitRate, settings.currency) : '-',
                  formatCurrency(art.stockValue, settings.currency)
                ])
              : [['-', 'No articles found', '0', '0', '0 - Out of Stock', '-', formatCurrency(0, settings.currency)]],
          foot: [
            [
              '',
              `GRAND TOTAL (${d.rows.length} Articles)`,
              d.totalIn.toLocaleString(),
              d.totalOut.toLocaleString(),
              `${netPrefix}${Math.abs(d.netPairs).toLocaleString()} Pairs`,
              '',
              formatCurrency(d.totalVal, settings.currency)
            ]
          ],
          startY: 33,
          styles: { fontSize: 8.5, cellPadding: 2.4 },
          headStyles: { fillColor: [29, 78, 216], textColor: [255, 255, 255], fontStyle: 'bold' },
          footStyles: { fillColor: [239, 246, 255], textColor: [30, 58, 138], fontStyle: 'bold' },
          columnStyles: {
            0: { halign: 'center', cellWidth: 10 },
            2: { halign: 'right', textColor: [4, 120, 87], fontStyle: 'bold' },
            3: { halign: 'right', textColor: [220, 38, 38], fontStyle: 'bold' },
            4: { halign: 'right', fontStyle: 'bold' },
            5: { halign: 'right' },
            6: { halign: 'right', fontStyle: 'bold' }
          },
          didParseCell: data => {
            if (data.section === 'body' && data.column.index === 4) {
              const rowItem = d.rows[data.row.index];
              if (rowItem) {
                if (rowItem.availableStock === 0) data.cell.styles.textColor = [100, 116, 139];
                else if (rowItem.availableStock > 0) data.cell.styles.textColor = [4, 120, 87];
                else data.cell.styles.textColor = [220, 38, 38];
              }
            }
          }
        });
      } else if (reportType === 'in') {
        const d = stockReportsData.in;
        docPdf.setFontSize(9);
        docPdf.text(
          `Entries: ${d.rows.length}   |   Total Stock In: ${d.totalQty.toLocaleString()} Pairs   |   Total Value: ${formatCurrency(d.totalValue, settings.currency)}`,
          14,
          20
        );

        autoTable(docPdf, {
          head: [['Date', 'Article Name', 'Stock In Qty', 'Rate', 'Total Value', 'Supplier / Detail']],
          body:
            d.rows.length > 0
              ? d.rows.map(r => [
                  r.date ? formatDate(r.date) : '-',
                  r.articleName,
                  `+ ${r.qty.toLocaleString()} Pairs`,
                  r.rate > 0 ? formatCurrency(r.rate, settings.currency) : '-',
                  r.totalValue > 0 ? formatCurrency(r.totalValue, settings.currency) : '-',
                  r.detail || '-'
                ])
              : [['-', 'No Stock In entries found', '0 Pairs', '-', '-', '-']],
          foot: [
            [
              'TOTAL Stock In',
              `${d.rows.length} Entries`,
              `+ ${d.totalQty.toLocaleString()} Pairs`,
              '',
              formatCurrency(d.totalValue, settings.currency),
              ''
            ]
          ],
          startY: 33,
          styles: { fontSize: 8.2, cellPadding: 2.3 },
          headStyles: { fillColor: [29, 78, 216], textColor: [255, 255, 255], fontStyle: 'bold' },
          footStyles: { fillColor: [239, 246, 255], textColor: [30, 58, 138], fontStyle: 'bold' },
          columnStyles: {
            0: { cellWidth: 24 },
            2: { halign: 'right', textColor: [4, 120, 87], fontStyle: 'bold' },
            3: { halign: 'right' },
            4: { halign: 'right', fontStyle: 'bold' }
          }
        });
      } else {
        const d = stockReportsData.out;
        docPdf.setFontSize(9);
        docPdf.text(
          `Entries: ${d.rows.length}   |   Total Stock Out: ${d.totalQty.toLocaleString()} Pairs   |   Total Value: ${formatCurrency(d.totalValue, settings.currency)}`,
          14,
          20
        );

        autoTable(docPdf, {
          head: [['Date', 'Article Name', 'Stock Out Qty', 'Rate', 'Total Value', 'Detail']],
          body:
            d.rows.length > 0
              ? d.rows.map(r => [
                  r.date ? formatDate(r.date) : '-',
                  r.articleName,
                  `- ${r.qty.toLocaleString()} Pairs`,
                  r.rate > 0 ? formatCurrency(r.rate, settings.currency) : '-',
                  r.totalValue > 0 ? formatCurrency(r.totalValue, settings.currency) : '-',
                  r.detail || '-'
                ])
              : [['-', 'No Stock Out entries found', '0 Pairs', '-', '-', '-']],
          foot: [
            [
              'TOTAL Stock Out',
              `${d.rows.length} Entries`,
              `- ${d.totalQty.toLocaleString()} Pairs`,
              '',
              formatCurrency(d.totalValue, settings.currency),
              ''
            ]
          ],
          startY: 33,
          styles: { fontSize: 8.2, cellPadding: 2.3 },
          headStyles: { fillColor: [29, 78, 216], textColor: [255, 255, 255], fontStyle: 'bold' },
          footStyles: { fillColor: [239, 246, 255], textColor: [30, 58, 138], fontStyle: 'bold' },
          columnStyles: {
            0: { cellWidth: 24 },
            2: { halign: 'right', textColor: [220, 38, 38], fontStyle: 'bold' },
            3: { halign: 'right' },
            4: { halign: 'right', fontStyle: 'bold' }
          }
        });
      }

      const fileSlug = reportTitle.replace(/\s+/g, '_');
      openPdfInViewer(docPdf, `${fileSlug}_${getTodayKarachiDate()}.pdf`, {
        title: `${factoryTitle} - ${reportTitle}`
      });
    } catch (err) {
      console.error('Stock report PDF error:', err);
      showToast('Could not generate Stock Report PDF.', 'error');
    }
  };

  const sharedModalsJSX = (
    <>
      {/* Unified Blue Stock Reports Modal (Available | All | Stock In | Stock Out) */}
      {activeStockReport && (() => {
        const factoryTitle = settings.factoryName || 'HIGH AIMS ENTERPRISES';
        const reportMeta = {
          available: {
            title: `${factoryTitle} - Available Stock Report`,
            subtitle: 'Only articles with active positive or negative stock balance (0 balance hidden)'
          },
          all: {
            title: `${factoryTitle} - All Stock Report`,
            subtitle: 'Complete inventory listing including Plus, Minus and Out of Stock (0) articles'
          },
          in: {
            title: `${factoryTitle} - Stock In Report`,
            subtitle: 'All Stock In entries sorted newest first'
          },
          out: {
            title: `${factoryTitle} - Stock Out Report`,
            subtitle: 'All Stock Out dispatches sorted newest first'
          }
        }[activeStockReport];

        const fmtSignedPairs = (val: number) =>
          val > 0
            ? `+ ${val.toLocaleString()} Pairs`
            : val < 0
              ? `- ${Math.abs(val).toLocaleString()} Pairs`
              : '0 Pairs';

        const reportScrollClass =
          'flex-1 min-h-0 h-full overflow-y-scroll overflow-x-auto overscroll-contain touch-pan-x touch-pan-y [-webkit-overflow-scrolling:touch] px-3 sm:px-6 pb-8 pt-0 bg-white [&::-webkit-scrollbar]:w-2.5 [&::-webkit-scrollbar]:h-2.5 [&::-webkit-scrollbar-track]:bg-slate-100 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-400 hover:[&::-webkit-scrollbar-thumb]:bg-slate-600';

        return (
          <div
            onClick={e => {
              if (e.target === e.currentTarget) setActiveStockReport(null);
            }}
            className="fixed inset-0 z-[95] bg-slate-900/60 backdrop-blur-xs flex flex-col overflow-hidden p-0 print:static print:inset-auto print:bg-white print:p-0 print:block"
          >
            <div
              onClick={e => e.stopPropagation()}
              className="bg-white w-full h-full flex-1 min-h-0 flex flex-col overflow-hidden shadow-2xl print:h-auto print:max-h-none print:shadow-none print:border-0 print:rounded-none"
            >
              {/* Blue Header Bar (Fixed at top) */}
              <div className="bg-blue-700 text-white px-3 sm:px-6 py-3 sm:py-3.5 flex flex-wrap items-center justify-between gap-2 sm:gap-3 shrink-0">
                <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => setActiveStockReport(null)}
                    title="Back"
                    aria-label="Back"
                    className="inline-flex items-center justify-center w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer transition print:hidden shrink-0"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <div className="min-w-0">
                    <h3 className="text-sm sm:text-xl font-black tracking-tight truncate">
                      {reportMeta.title}
                    </h3>
                    <p className="text-[11px] sm:text-xs text-blue-100 truncate">
                      {reportMeta.subtitle} • {formatDate(getTodayKarachiDate())}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 print:hidden shrink-0">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    title="Print"
                    aria-label="Print"
                    className="inline-flex items-center justify-center w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer transition"
                  >
                    <Printer className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadActiveStockReportPdf(activeStockReport)}
                    title="Download PDF"
                    aria-label="Download PDF"
                    className="inline-flex items-center justify-center w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-white text-blue-800 hover:bg-blue-50 shadow-xs cursor-pointer transition"
                  >
                    <Download className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveStockReport(null)}
                    className="inline-flex items-center justify-center w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer transition"
                    title="Close"
                    aria-label="Close stock report"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Report 1: AVAILABLE STOCK REPORT (Strict zero-stock exclusion + Plus/Minus columns + 3 totals) */}
              {activeStockReport === 'available' && (() => {
                const d = stockReportsData.available;
                return (
                  <>
                    <div className="grid grid-cols-3 gap-2 sm:gap-3 p-2.5 sm:px-6 sm:py-3.5 bg-slate-50 border-b border-slate-200 shrink-0">
                      <div className="rounded-xl border border-slate-200 bg-white p-2 sm:p-3.5 shadow-2xs min-w-0">
                        <span className="text-[10px] sm:text-xs font-black uppercase tracking-wider text-slate-500 block truncate">
                          Total Available Articles
                        </span>
                        <div className="mt-0.5 sm:mt-1 font-mono text-sm sm:text-2xl font-black text-blue-800">
                          {d.rows.length}
                        </div>
                      </div>
                      <div className="rounded-xl border border-slate-200 bg-white p-2 sm:p-3.5 shadow-2xs min-w-0">
                        <span className="text-[10px] sm:text-xs font-black uppercase tracking-wider text-slate-500 block truncate">
                          Total Available Pairs
                        </span>
                        <div className={`mt-0.5 sm:mt-1 font-mono text-sm sm:text-2xl font-black break-words ${d.netPairs >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                          {fmtSignedPairs(d.netPairs)}
                        </div>
                        <div className="mt-0.5 hidden sm:flex flex-wrap items-center gap-2 text-xs font-bold">
                          <span className="text-emerald-700">Plus: + {d.totalPlus.toLocaleString()}</span>
                          <span className="text-slate-300">|</span>
                          <span className="text-rose-600">Minus: - {d.totalMinus.toLocaleString()}</span>
                        </div>
                      </div>
                      <div className="rounded-xl border border-slate-200 bg-white p-2 sm:p-3.5 shadow-2xs min-w-0">
                        <span className="text-[10px] sm:text-xs font-black uppercase tracking-wider text-slate-500 block truncate">
                          Total Available Value
                        </span>
                        <div className="mt-0.5 sm:mt-1 font-mono text-sm sm:text-2xl font-black text-slate-900 break-words">
                          {formatCurrency(d.totalVal, settings.currency)}
                        </div>
                      </div>
                    </div>

                    <DragScrollDiv className={reportScrollClass}>
                      <table className="w-full min-w-[1040px] text-left text-xs sm:text-sm border-collapse border border-slate-200">
                        <thead className="bg-blue-700 text-white text-xs font-black uppercase tracking-wider sticky top-0 z-20 shadow-xs">
                          <tr>
                            <th className="py-3 px-3 text-center w-12 bg-blue-700 sticky top-0 z-20">#</th>
                            <th className="py-3 px-4 min-w-[200px] bg-blue-700 sticky top-0 z-20">Article Name</th>
                            <th className="py-3 px-4 text-right whitespace-nowrap min-w-[110px] bg-blue-700 sticky top-0 z-20">Stock In</th>
                            <th className="py-3 px-4 text-right whitespace-nowrap min-w-[110px] bg-blue-700 sticky top-0 z-20">Stock Out</th>
                            <th className="py-3 px-4 text-right whitespace-nowrap min-w-[125px] bg-blue-700 sticky top-0 z-20">Plus (+)</th>
                            <th className="py-3 px-4 text-right whitespace-nowrap min-w-[125px] bg-blue-700 sticky top-0 z-20">Minus (-)</th>
                            <th className="py-3 px-4 text-right whitespace-nowrap min-w-[155px] bg-blue-700 sticky top-0 z-20">Available Stock</th>
                            <th className="py-3 px-4 text-right whitespace-nowrap min-w-[115px] bg-blue-700 sticky top-0 z-20">Rate / Pair</th>
                            <th className="py-3 px-4 text-right whitespace-nowrap min-w-[135px] bg-blue-700 sticky top-0 z-20">Total Value</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 bg-white">
                          {d.rows.length === 0 ? (
                            <tr>
                              <td colSpan={9} className="py-10 text-center text-slate-400">
                                No non-zero available stock articles found.
                              </td>
                            </tr>
                          ) : (
                            d.rows.map((art, idx) => {
                              const isPlus = art.availableStock > 0;
                              return (
                                <tr key={art.articleName} className="hover:bg-blue-50/40">
                                  <td className="py-3 px-3 text-center font-mono font-bold text-slate-500 whitespace-nowrap">{idx + 1}</td>
                                  <td className="py-3 px-4 font-bold text-slate-900 whitespace-normal break-words">{art.articleName}</td>
                                  <td className="py-3 px-4 text-right font-mono font-bold text-slate-700 whitespace-nowrap">
                                    {art.totalIn.toLocaleString()}
                                  </td>
                                  <td className="py-3 px-4 text-right font-mono font-bold text-slate-700 whitespace-nowrap">
                                    {art.totalOut.toLocaleString()}
                                  </td>
                                  <td className="py-3 px-4 text-right font-mono font-black text-emerald-700 whitespace-nowrap">
                                    {isPlus ? `+ ${art.availableStock.toLocaleString()} Pairs` : '—'}
                                  </td>
                                  <td className="py-3 px-4 text-right font-mono font-black text-rose-600 whitespace-nowrap">
                                    {!isPlus ? `- ${Math.abs(art.availableStock).toLocaleString()} Pairs` : '—'}
                                  </td>
                                  <td className={`py-3 px-4 text-right font-mono font-black whitespace-nowrap ${isPlus ? 'text-emerald-700' : 'text-rose-600'}`}>
                                    {fmtSignedPairs(art.availableStock)}
                                  </td>
                                  <td className="py-3 px-4 text-right font-mono text-slate-700 whitespace-nowrap">
                                    {art.unitRate > 0 ? formatCurrency(art.unitRate, settings.currency) : '—'}
                                  </td>
                                  <td className="py-3 px-4 text-right font-mono font-black text-slate-900 whitespace-nowrap">
                                    {formatCurrency(art.stockValue, settings.currency)}
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                        <tfoot className="bg-blue-50 border-t-2 border-blue-200 text-xs sm:text-sm font-black text-blue-950">
                          <tr>
                            <td className="py-3.5 px-3 text-center">—</td>
                            <td className="py-3.5 px-4 uppercase tracking-wider">
                              TOTAL ({d.rows.length} Available Articles)
                            </td>
                            <td className="py-3.5 px-4 text-right font-mono whitespace-nowrap">{d.totalIn.toLocaleString()}</td>
                            <td className="py-3.5 px-4 text-right font-mono whitespace-nowrap">{d.totalOut.toLocaleString()}</td>
                            <td className="py-3.5 px-4 text-right font-mono text-emerald-700 whitespace-nowrap">
                              + {d.totalPlus.toLocaleString()} Pairs
                            </td>
                            <td className="py-3.5 px-4 text-right font-mono text-rose-600 whitespace-nowrap">
                              - {d.totalMinus.toLocaleString()} Pairs
                            </td>
                            <td className={`py-3.5 px-4 text-right font-mono whitespace-nowrap ${d.netPairs >= 0 ? 'text-blue-900' : 'text-rose-700'}`}>
                              {fmtSignedPairs(d.netPairs)}
                            </td>
                            <td className="py-3.5 px-4 text-right">—</td>
                            <td className="py-3.5 px-4 text-right font-mono whitespace-nowrap">
                              {formatCurrency(d.totalVal, settings.currency)}
                            </td>
                          </tr>
                        </tfoot>
                      </table>

                      {/* Explicit 3-Total Summary Bar */}
                      <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 flex items-center justify-between">
                          <span className="text-xs font-black uppercase text-emerald-800">Total Plus Stock</span>
                          <span className="font-mono text-base font-black text-emerald-700">
                            + {d.totalPlus.toLocaleString()} Pairs
                          </span>
                        </div>
                        <div className="rounded-xl border border-rose-200 bg-rose-50/70 px-4 py-3 flex items-center justify-between">
                          <span className="text-xs font-black uppercase text-rose-800">Total Minus Stock</span>
                          <span className="font-mono text-base font-black text-rose-600">
                            - {d.totalMinus.toLocaleString()} Pairs
                          </span>
                        </div>
                        <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 flex items-center justify-between">
                          <span className="text-xs font-black uppercase text-blue-900">Net Available Stock</span>
                          <span className={`font-mono text-base font-black ${d.netPairs >= 0 ? 'text-blue-800' : 'text-rose-700'}`}>
                            {fmtSignedPairs(d.netPairs)}
                          </span>
                        </div>
                      </div>
                    </DragScrollDiv>
                  </>
                );
              })()}

              {/* Report 2: ALL STOCK REPORT (Plus, Minus, AND 0 - Out of Stock) */}
              {activeStockReport === 'all' && (() => {
                const d = stockReportsData.all;
                return (
                  <>
                    <div className="grid grid-cols-3 gap-2 sm:gap-3 p-2.5 sm:px-6 sm:py-3.5 bg-slate-50 border-b border-slate-200 shrink-0">
                      <div className="rounded-xl border border-slate-200 bg-white p-2 sm:p-3.5 shadow-2xs min-w-0">
                        <span className="text-[10px] sm:text-xs font-black uppercase tracking-wider text-slate-500 block truncate">
                          Total Articles
                        </span>
                        <div className="mt-0.5 sm:mt-1 font-mono text-sm sm:text-2xl font-black text-blue-800">
                          {d.rows.length}
                        </div>
                      </div>
                      <div className="rounded-xl border border-slate-200 bg-white p-2 sm:p-3.5 shadow-2xs min-w-0">
                        <span className="text-[10px] sm:text-xs font-black uppercase tracking-wider text-slate-500 block truncate">
                          Net Stock Pairs
                        </span>
                        <div className={`mt-0.5 sm:mt-1 font-mono text-sm sm:text-2xl font-black break-words ${d.netPairs < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                          {fmtSignedPairs(d.netPairs)}
                        </div>
                      </div>
                      <div className="rounded-xl border border-slate-200 bg-white p-2 sm:p-3.5 shadow-2xs min-w-0">
                        <span className="text-[10px] sm:text-xs font-black uppercase tracking-wider text-slate-500 block truncate">
                          Total Stock Value
                        </span>
                        <div className="mt-0.5 sm:mt-1 font-mono text-sm sm:text-2xl font-black text-slate-900 break-words">
                          {formatCurrency(d.totalVal, settings.currency)}
                        </div>
                      </div>
                    </div>

                    <DragScrollDiv className={reportScrollClass}>
                      <table className="w-full min-w-[920px] text-left text-xs sm:text-sm border-collapse border border-slate-200">
                        <thead className="bg-blue-700 text-white text-xs font-black uppercase tracking-wider sticky top-0 z-20 shadow-xs">
                          <tr>
                            <th className="py-3 px-3 text-center w-12 bg-blue-700 sticky top-0 z-20">#</th>
                            <th className="py-3 px-4 min-w-[220px] bg-blue-700 sticky top-0 z-20">Article Name</th>
                            <th className="py-3 px-4 text-right whitespace-nowrap min-w-[115px] bg-blue-700 sticky top-0 z-20">Stock In</th>
                            <th className="py-3 px-4 text-right whitespace-nowrap min-w-[115px] bg-blue-700 sticky top-0 z-20">Stock Out</th>
                            <th className="py-3 px-4 text-right whitespace-nowrap min-w-[170px] bg-blue-700 sticky top-0 z-20">Available Stock</th>
                            <th className="py-3 px-4 text-right whitespace-nowrap min-w-[115px] bg-blue-700 sticky top-0 z-20">Rate / Pair</th>
                            <th className="py-3 px-4 text-right whitespace-nowrap min-w-[140px] bg-blue-700 sticky top-0 z-20">Value</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 bg-white">
                          {d.rows.length === 0 ? (
                            <tr>
                              <td colSpan={7} className="py-10 text-center text-slate-400">
                                No stock articles found.
                              </td>
                            </tr>
                          ) : (
                            d.rows.map((art, idx) => {
                              const isZero = art.availableStock === 0;
                              const isPlus = art.availableStock > 0;
                              return (
                                <tr key={art.articleName} className="hover:bg-blue-50/40">
                                  <td className="py-3 px-3 text-center font-mono font-bold text-slate-500 whitespace-nowrap">{idx + 1}</td>
                                  <td className="py-3 px-4 font-bold text-slate-900 whitespace-normal break-words">{art.articleName}</td>
                                  <td className="py-3 px-4 text-right font-mono font-bold text-emerald-700 whitespace-nowrap">
                                    {art.totalIn.toLocaleString()}
                                  </td>
                                  <td className="py-3 px-4 text-right font-mono font-bold text-rose-700 whitespace-nowrap">
                                    {art.totalOut.toLocaleString()}
                                  </td>
                                  <td className="py-3 px-4 text-right font-mono font-black whitespace-nowrap">
                                    {isZero ? (
                                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-md bg-slate-100 border border-slate-300 text-slate-500 text-xs font-bold whitespace-nowrap">
                                        0 - Out of Stock
                                      </span>
                                    ) : (
                                      <span className={isPlus ? 'text-emerald-700' : 'text-rose-600'}>
                                        {fmtSignedPairs(art.availableStock)}
                                      </span>
                                    )}
                                  </td>
                                  <td className="py-3 px-4 text-right font-mono text-slate-700 whitespace-nowrap">
                                    {art.unitRate > 0 ? formatCurrency(art.unitRate, settings.currency) : '—'}
                                  </td>
                                  <td className="py-3 px-4 text-right font-mono font-black text-slate-900 whitespace-nowrap">
                                    {formatCurrency(art.stockValue, settings.currency)}
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                        <tfoot className="bg-blue-50 border-t-2 border-blue-200 text-xs sm:text-sm font-black text-blue-950">
                          <tr>
                            <td className="py-3.5 px-3 text-center">—</td>
                            <td className="py-3.5 px-4 uppercase tracking-wider">
                              GRAND TOTAL ({d.rows.length} Articles)
                            </td>
                            <td className="py-3.5 px-4 text-right font-mono text-emerald-800 whitespace-nowrap">
                              {d.totalIn.toLocaleString()}
                            </td>
                            <td className="py-3.5 px-4 text-right font-mono text-rose-800 whitespace-nowrap">
                              {d.totalOut.toLocaleString()}
                            </td>
                            <td className="py-3.5 px-4 text-right font-mono text-blue-900 whitespace-nowrap">
                              {fmtSignedPairs(d.netPairs)}
                            </td>
                            <td className="py-3.5 px-4 text-right">—</td>
                            <td className="py-3.5 px-4 text-right font-mono whitespace-nowrap">
                              {formatCurrency(d.totalVal, settings.currency)}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </DragScrollDiv>
                  </>
                );
              })()}

              {/* Report 3: STOCK IN REPORT (Only Stock In entries, newest first) */}
              {activeStockReport === 'in' && (() => {
                const d = stockReportsData.in;
                return (
                  <>
                    <div className="grid grid-cols-3 gap-2 sm:gap-3 p-2.5 sm:px-6 sm:py-3.5 bg-slate-50 border-b border-slate-200 shrink-0">
                      <div className="rounded-xl border border-slate-200 bg-white p-2 sm:p-3.5 shadow-2xs min-w-0">
                        <span className="text-[10px] sm:text-xs font-black uppercase tracking-wider text-slate-500 block truncate">
                          Stock In Entries
                        </span>
                        <div className="mt-0.5 sm:mt-1 font-mono text-sm sm:text-2xl font-black text-blue-800">
                          {d.rows.length}
                        </div>
                      </div>
                      <div className="rounded-xl border border-slate-200 bg-white p-2 sm:p-3.5 shadow-2xs min-w-0">
                        <span className="text-[10px] sm:text-xs font-black uppercase tracking-wider text-slate-500 block truncate">
                          Total Stock In Qty
                        </span>
                        <div className="mt-0.5 sm:mt-1 font-mono text-sm sm:text-2xl font-black text-emerald-700 break-words">
                          + {d.totalQty.toLocaleString()} Pairs
                        </div>
                      </div>
                      <div className="rounded-xl border border-slate-200 bg-white p-2 sm:p-3.5 shadow-2xs min-w-0">
                        <span className="text-[10px] sm:text-xs font-black uppercase tracking-wider text-slate-500 block truncate">
                          Total Stock In Value
                        </span>
                        <div className="mt-0.5 sm:mt-1 font-mono text-sm sm:text-2xl font-black text-slate-900 break-words">
                          {formatCurrency(d.totalValue, settings.currency)}
                        </div>
                      </div>
                    </div>

                    <DragScrollDiv className={reportScrollClass}>
                      <table className="w-full min-w-[900px] text-left text-xs sm:text-sm border-collapse border border-slate-200">
                        <thead className="bg-blue-700 text-white text-xs font-black uppercase tracking-wider sticky top-0 z-20 shadow-xs">
                          <tr>
                            <th className="py-3 px-4 whitespace-nowrap min-w-[110px] bg-blue-700 sticky top-0 z-20">Date</th>
                            <th className="py-3 px-4 min-w-[190px] bg-blue-700 sticky top-0 z-20">Article Name</th>
                            <th className="py-3 px-4 text-right whitespace-nowrap min-w-[130px] bg-blue-700 sticky top-0 z-20">Stock In Qty</th>
                            <th className="py-3 px-4 text-right whitespace-nowrap min-w-[110px] bg-blue-700 sticky top-0 z-20">Rate</th>
                            <th className="py-3 px-4 text-right whitespace-nowrap min-w-[130px] bg-blue-700 sticky top-0 z-20">Total Value</th>
                            <th className="py-3 px-4 min-w-[200px] bg-blue-700 sticky top-0 z-20">Supplier / Detail</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 bg-white">
                          {d.rows.length === 0 ? (
                            <tr>
                              <td colSpan={6} className="py-10 text-center text-slate-400">
                                No Stock In entries found.
                              </td>
                            </tr>
                          ) : (
                            d.rows.map(row => (
                              <tr key={row.id} className="hover:bg-blue-50/40">
                                <td className="py-3 px-4 font-mono text-slate-700 whitespace-nowrap">
                                  {row.date ? formatDate(row.date) : '—'}
                                </td>
                                <td className="py-3 px-4 font-bold text-slate-900 whitespace-normal break-words">{row.articleName}</td>
                                <td className="py-3 px-4 text-right font-mono font-black text-emerald-700 whitespace-nowrap">
                                  + {row.qty.toLocaleString()} Pairs
                                </td>
                                <td className="py-3 px-4 text-right font-mono text-slate-700 whitespace-nowrap">
                                  {row.rate > 0 ? formatCurrency(row.rate, settings.currency) : '—'}
                                </td>
                                <td className="py-3 px-4 text-right font-mono font-bold text-slate-900 whitespace-nowrap">
                                  {row.totalValue > 0 ? formatCurrency(row.totalValue, settings.currency) : '—'}
                                </td>
                                <td className="py-3 px-4 text-slate-700">{row.detail}</td>
                              </tr>
                            ))
                          )}
                        </tbody>
                        <tfoot className="bg-blue-50 border-t-2 border-blue-200 text-xs sm:text-sm font-black text-blue-950">
                          <tr>
                            <td className="py-3.5 px-4 uppercase tracking-wider">TOTAL Stock In</td>
                            <td className="py-3.5 px-4 font-mono">{d.rows.length} Entries</td>
                            <td className="py-3.5 px-4 text-right font-mono text-emerald-800 whitespace-nowrap">
                              + {d.totalQty.toLocaleString()} Pairs
                            </td>
                            <td className="py-3.5 px-4 text-right">—</td>
                            <td className="py-3.5 px-4 text-right font-mono whitespace-nowrap">
                              {formatCurrency(d.totalValue, settings.currency)}
                            </td>
                            <td className="py-3.5 px-4">—</td>
                          </tr>
                        </tfoot>
                      </table>
                    </DragScrollDiv>
                  </>
                );
              })()}

              {/* Report 4: STOCK OUT REPORT (Only Stock Out entries, newest first) */}
              {activeStockReport === 'out' && (() => {
                const d = stockReportsData.out;
                return (
                  <>
                    <div className="grid grid-cols-3 gap-2 sm:gap-3 p-2.5 sm:px-6 sm:py-3.5 bg-slate-50 border-b border-slate-200 shrink-0">
                      <div className="rounded-xl border border-slate-200 bg-white p-2 sm:p-3.5 shadow-2xs min-w-0">
                        <span className="text-[10px] sm:text-xs font-black uppercase tracking-wider text-slate-500 block truncate">
                          Stock Out Entries
                        </span>
                        <div className="mt-0.5 sm:mt-1 font-mono text-sm sm:text-2xl font-black text-blue-800">
                          {d.rows.length}
                        </div>
                      </div>
                      <div className="rounded-xl border border-slate-200 bg-white p-2 sm:p-3.5 shadow-2xs min-w-0">
                        <span className="text-[10px] sm:text-xs font-black uppercase tracking-wider text-slate-500 block truncate">
                          Total Stock Out Qty
                        </span>
                        <div className="mt-0.5 sm:mt-1 font-mono text-sm sm:text-2xl font-black text-rose-600 break-words">
                          - {d.totalQty.toLocaleString()} Pairs
                        </div>
                      </div>
                      <div className="rounded-xl border border-slate-200 bg-white p-2 sm:p-3.5 shadow-2xs min-w-0">
                        <span className="text-[10px] sm:text-xs font-black uppercase tracking-wider text-slate-500 block truncate">
                          Total Stock Out Value
                        </span>
                        <div className="mt-0.5 sm:mt-1 font-mono text-sm sm:text-2xl font-black text-slate-900 break-words">
                          {formatCurrency(d.totalValue, settings.currency)}
                        </div>
                      </div>
                    </div>

                    <DragScrollDiv className={reportScrollClass}>
                      <table className="w-full min-w-[900px] text-left text-xs sm:text-sm border-collapse border border-slate-200">
                        <thead className="bg-blue-700 text-white text-xs font-black uppercase tracking-wider sticky top-0 z-20 shadow-xs">
                          <tr>
                            <th className="py-3 px-4 whitespace-nowrap min-w-[110px] bg-blue-700 sticky top-0 z-20">Date</th>
                            <th className="py-3 px-4 min-w-[190px] bg-blue-700 sticky top-0 z-20">Article Name</th>
                            <th className="py-3 px-4 text-right whitespace-nowrap min-w-[130px] bg-blue-700 sticky top-0 z-20">Stock Out Qty</th>
                            <th className="py-3 px-4 text-right whitespace-nowrap min-w-[110px] bg-blue-700 sticky top-0 z-20">Rate</th>
                            <th className="py-3 px-4 text-right whitespace-nowrap min-w-[130px] bg-blue-700 sticky top-0 z-20">Total Value</th>
                            <th className="py-3 px-4 min-w-[200px] bg-blue-700 sticky top-0 z-20">Detail</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 bg-white">
                          {d.rows.length === 0 ? (
                            <tr>
                              <td colSpan={6} className="py-10 text-center text-slate-400">
                                No Stock Out entries found.
                              </td>
                            </tr>
                          ) : (
                            d.rows.map(row => (
                              <tr key={row.id} className="hover:bg-blue-50/40">
                                <td className="py-3 px-4 font-mono text-slate-700 whitespace-nowrap">
                                  {row.date ? formatDate(row.date) : '—'}
                                </td>
                                <td className="py-3 px-4 font-bold text-slate-900 whitespace-normal break-words">{row.articleName}</td>
                                <td className="py-3 px-4 text-right font-mono font-black text-rose-600 whitespace-nowrap">
                                  - {row.qty.toLocaleString()} Pairs
                                </td>
                                <td className="py-3 px-4 text-right font-mono text-slate-700 whitespace-nowrap">
                                  {row.rate > 0 ? formatCurrency(row.rate, settings.currency) : '—'}
                                </td>
                                <td className="py-3 px-4 text-right font-mono font-bold text-slate-900 whitespace-nowrap">
                                  {row.totalValue > 0 ? formatCurrency(row.totalValue, settings.currency) : '—'}
                                </td>
                                <td className="py-3 px-4 text-slate-700">{row.detail}</td>
                              </tr>
                            ))
                          )}
                        </tbody>
                        <tfoot className="bg-blue-50 border-t-2 border-blue-200 text-xs sm:text-sm font-black text-blue-950">
                          <tr>
                            <td className="py-3.5 px-4 uppercase tracking-wider">TOTAL Stock Out</td>
                            <td className="py-3.5 px-4 font-mono">{d.rows.length} Entries</td>
                            <td className="py-3.5 px-4 text-right font-mono text-rose-700 whitespace-nowrap">
                              - {d.totalQty.toLocaleString()} Pairs
                            </td>
                            <td className="py-3.5 px-4 text-right">—</td>
                            <td className="py-3.5 px-4 text-right font-mono whitespace-nowrap">
                              {formatCurrency(d.totalValue, settings.currency)}
                            </td>
                            <td className="py-3.5 px-4">—</td>
                          </tr>
                        </tfoot>
                      </table>
                    </DragScrollDiv>
                  </>
                );
              })()}
            </div>
          </div>
        );
      })()}

      <AdminDeleteCodeModal
        isOpen={Boolean(deletingArticleName)}
        title="Delete Entire Article?"
        itemLabel={deletingArticleName ? `Article: ${deletingArticleName}` : undefined}
        description="This article and its stock balances will be moved to the Recycle Bin. You can restore it anytime from Recycle Bin."
        confirmButtonLabel="Delete Article"
        onClose={() => setDeletingArticleName(null)}
        onConfirm={handleConfirmDeleteArticle}
      />

      <ActionConfirmModal
        isOpen={Boolean(deletingItem)}
        mode="confirm"
        title={deletingItem?.type === 'OUT' ? 'Delete Delivery Entry?' : 'Delete Cutting Entry?'}
        message={
          deletingItem?.type === 'OUT'
            ? 'Are you sure you want to delete this Stock Entry?'
            : 'Are you sure you want to delete this Cutting? It will be deleted from Stock, Order and Ledger also.'
        }
        itemLabel={deletingItem ? `${deletingItem.article || selectedArticleName || 'Stock'} · ${deletingItem.label}` : undefined}
        onClose={() => setDeletingItem(null)}
        onConfirm={async () => {
          await handleConfirmDelete();
        }}
      />

      <AdminDeleteCodeModal
        isOpen={Boolean(deletingDelivery)}
        title="Delete Delivery Entry?"
        itemLabel={
          deletingDelivery
            ? `${deletingDelivery.customerName} · ${deletingDelivery.totalPairs.toLocaleString()} Pairs (${deletingDelivery.items.map(i => `${i.article} Size ${i.size}`).join(', ')})`
            : undefined
        }
        description="Deleting returns dispatched pairs back to Stock and moves this delivery pass to Recycle Bin."
        confirmButtonLabel={deletingDelivery ? `Delete & Return ${deletingDelivery.totalPairs.toLocaleString()} Pairs` : 'Delete Delivery'}
        onClose={() => setDeletingDelivery(null)}
        onConfirm={handleConfirmDeleteDelivery}
      />

      <AdminDeleteCodeModal
        isOpen={isClearAllStockOutOpen}
        title="Clear All Stock Out Data?"
        itemLabel="All Stock Out Deliveries & Dispatches"
        description="Clears all Stock Out shipments permanently and archives a snapshot in Recycle Bin before restoring balances."
        requireReason
        confirmButtonLabel="Clear All Stock Out"
        onClose={() => setIsClearAllStockOutOpen(false)}
        onConfirm={handleConfirmClearAllStockOut}
      />

      <AdminDeleteCodeModal
        isOpen={isBulkArticleDeleteOpen}
        title="Delete Selected Items?"
        itemLabel={`${selectedArticleNames.length} Article(s)`}
        description="Selected articles and their stock balances will be moved to the Recycle Bin."
        confirmButtonLabel={`Delete Selected (${selectedArticleNames.length})`}
        onClose={() => setIsBulkArticleDeleteOpen(false)}
        onConfirm={async reason => {
          const targets = [...selectedArticleNames];
          let count = 0;
          for (const name of targets) {
            if (deleteWholeArticle) {
              await deleteWholeArticle(name, { reason });
            }
            if (selectedArticleName && selectedArticleName.trim().toLowerCase() === name.trim().toLowerCase()) {
              setSelectedSizeName(null);
              setSelectedArticleName(null);
            }
            count++;
          }
          setSelectedArticleNames([]);
          setIsBulkArticleDeleteOpen(false);
          showToast(`${count} Items Deleted Successfully`);
        }}
      />

      <AdminDeleteCodeModal
        isOpen={isBulkDeliveryGroupDeleteOpen}
        title="Delete Selected Items?"
        itemLabel={`${selectedDeliveryGroupIds.length} Stock Out Delivery Pass(es)`}
        description="Deleting selected deliveries returns dispatched pairs back to Stock and moves them to Recycle Bin."
        confirmButtonLabel={`Delete Selected (${selectedDeliveryGroupIds.length})`}
        onClose={() => setIsBulkDeliveryGroupDeleteOpen(false)}
        onConfirm={async reason => {
          const targets = filteredGroupedDeliveries.filter(d => selectedDeliveryGroupIds.includes(d.id));
          let count = 0;
          for (const grp of targets) {
            const itemIds = grp.items.map((i: any) => i.id).filter(Boolean);
            const firstRaw = itemIds[0] ? deliveryHistory.find(d => d.id === itemIds[0]) : undefined;
            if (deleteBulkDeliveryPass && itemIds.length > 0) {
              await deleteBulkDeliveryPass(itemIds, firstRaw?.orderId, { reason });
            } else if (deleteStockDelivery) {
              for (const itm of grp.items) {
                if (itm.id) {
                  await deleteStockDelivery(
                    itm.id,
                    { article: itm.article, quantity: Number(itm.quantity) || 0, orderId: itm.orderId || firstRaw?.orderId },
                    { reason }
                  );
                }
              }
            }
            count++;
          }
          setSelectedDeliveryGroupIds([]);
          setIsBulkDeliveryGroupDeleteOpen(false);
          showToast(`${count} Items Deleted Successfully`);
        }}
      />

      <AdminDeleteCodeModal
        isOpen={isBulkLedgerRowDeleteOpen}
        title="Delete Selected Items?"
        itemLabel={`${selectedLedgerRowIds.length} Stock Ledger Entry(s)`}
        description="Selected Stock IN, Return, and Stock OUT entries will be moved to Recycle Bin and Stock / Order / Ledger balances will update automatically."
        confirmButtonLabel={`Delete Selected (${selectedLedgerRowIds.length})`}
        onClose={() => setIsBulkLedgerRowDeleteOpen(false)}
        onConfirm={async reason => {
          const seen = new Set<string>();
          const targets = combinedArticleHistory.filter(r => {
            if (r.type === 'EXTRA_TRANSFER' || !selectedLedgerRowIds.includes(r.id) || seen.has(r.id)) return false;
            seen.add(r.id);
            return true;
          });
          let count = 0;
          for (const row of targets) {
            if (row.type === 'RETURN') {
              await deleteCuttingReturn?.(row.id, { reason });
            } else if (row.type === 'IN') {
              if (deleteStockInEntry) await deleteStockInEntry(row.id, { reason });
              else await deleteCuttingEntry?.(row.id, { reason });
            } else {
              await deleteStockDelivery?.(
                row.id,
                { article: row.article || selectedArticleSummary?.articleName, quantity: Number(row.qtyOut || 0) },
                { reason }
              );
            }
            count++;
          }
          setSelectedLedgerRowIds([]);
          setIsBulkLedgerRowDeleteOpen(false);
          showToast(`${count} Items Deleted Successfully`);
        }}
      />

      <AdminDeleteCodeModal
        isOpen={isBulkSizeInDeleteOpen}
        title="Delete Selected Items?"
        itemLabel={`${selectedSizeInIds.length} Stock IN Entry(s)`}
        description="Selected Stock IN entries will be moved to Recycle Bin and Stock / Order / Ledger balances will update."
        confirmButtonLabel={`Delete Selected (${selectedSizeInIds.length})`}
        onClose={() => setIsBulkSizeInDeleteOpen(false)}
        onConfirm={async reason => {
          const targets = (sizeDetailData?.inEntries || []).filter(e => selectedSizeInIds.includes(e.id));
          let count = 0;
          for (const entry of targets) {
            if (deleteStockInEntry) await deleteStockInEntry(entry.id, { reason });
            else await deleteCuttingEntry?.(entry.id, { reason });
            count++;
          }
          setSelectedSizeInIds([]);
          setIsBulkSizeInDeleteOpen(false);
          showToast(`${count} Items Deleted Successfully`);
        }}
      />

      <AdminDeleteCodeModal
        isOpen={isBulkSizeOutDeleteOpen}
        title="Delete Selected Items?"
        itemLabel={`${selectedSizeOutIds.length} Stock OUT Entry(s)`}
        description="Selected Stock OUT deliveries will be moved to Recycle Bin and pairs returned to Stock."
        confirmButtonLabel={`Delete Selected (${selectedSizeOutIds.length})`}
        onClose={() => setIsBulkSizeOutDeleteOpen(false)}
        onConfirm={async reason => {
          const targets = (sizeDetailData?.outEntries || []).filter(e => selectedSizeOutIds.includes(e.id));
          let count = 0;
          for (const entry of targets) {
            await deleteStockDelivery?.(
              entry.id,
              { article: selectedArticleName || undefined, quantity: entry.qty },
              { reason }
            );
            count++;
          }
          setSelectedSizeOutIds([]);
          setIsBulkSizeOutDeleteOpen(false);
          showToast(`${count} Items Deleted Successfully`);
        }}
      />

      <ExtraDeliveryConfirmModal
        isOpen={Boolean(pendingExtraDeliveryConfirm)}
        orderedQty={pendingExtraDeliveryConfirm?.orderedQty || 0}
        deliveringQty={pendingExtraDeliveryConfirm?.deliveringQty || 0}
        extraQty={pendingExtraDeliveryConfirm?.extraQty || 0}
        breakdown={pendingExtraDeliveryConfirm?.breakdown}
        isSubmitting={isSubmittingExtraConfirm || isSaveLocked}
        onConfirmYes={handleConfirmExtraDeliveryYes}
        onCancelNo={handleCancelExtraDeliveryNo}
      />

      <DuplicateConfirmModal
        isOpen={Boolean(pendingDuplicateDeliveryConfirm)}
        title={pendingDuplicateDeliveryConfirm?.title || 'Duplicate Entry?'}
        message={pendingDuplicateDeliveryConfirm?.message || ''}
        confirmLabel="Yes, Add Entry"
        cancelLabel="No, Cancel"
        isBusy={isSubmittingDuplicateDelivery || isSaveLocked}
        onConfirmYes={async () => {
          if (!pendingDuplicateDeliveryConfirm) return;
          const fn = pendingDuplicateDeliveryConfirm.onSaveNew;
          setIsSubmittingDuplicateDelivery(true);
          setPendingDuplicateDeliveryConfirm(null);
          try {
            await fn();
          } finally {
            setIsSubmittingDuplicateDelivery(false);
          }
        }}
        onCancelNo={() => setPendingDuplicateDeliveryConfirm(null)}
      />

      {isSyncCheckModalOpen && (
        <div
          className="fixed inset-0 z-[85] flex items-center justify-center bg-slate-900/60 p-3 sm:p-4 backdrop-blur-xs overflow-y-auto"
          onClick={e => {
            if (e.target === e.currentTarget) setIsSyncCheckModalOpen(false);
          }}
        >
          <div
            className="w-full max-w-2xl rounded-2xl bg-white p-5 sm:p-6 shadow-2xl my-auto max-h-[88vh] flex flex-col"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <RefreshCw className="h-5 w-5 text-blue-600" />
                <div>
                  <h3 className="text-base font-black text-slate-900">Stock &amp; Order Sync Diagnostic</h3>
                  <p className="text-xs text-slate-500">Manual check comparing Order / Cutting history against live Stock Ledger</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsSyncCheckModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 flex-1 overflow-y-auto space-y-3">
              {stockSyncDiagnostics.mismatchMap.size === 0 && stockSyncDiagnostics.deletedWithOrders.length === 0 ? (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 text-center">
                  <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-600 mb-2" />
                  <p className="text-sm font-black text-emerald-900">All Articles Are 100% In Sync</p>
                  <p className="text-xs text-emerald-700 mt-1">Stock IN, Stock OUT, and Balances match Cutting &amp; Delivery history.</p>
                </div>
              ) : (
                <>
                  {Array.from(stockSyncDiagnostics.mismatchMap.values()).map(m => (
                    <div key={m.articleName} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs">
                      <div>
                        <span className="font-black text-slate-900">{m.articleName}</span>
                        <span className="ml-2 text-amber-800 font-semibold">{m.reason}</span>
                      </div>
                      <button
                        type="button"
                        disabled={resyncingArticleName === m.articleName}
                        onClick={() => handleResyncSingleArticle(m.articleName)}
                        className="inline-flex items-center gap-1 rounded-lg bg-amber-600 hover:bg-amber-700 px-3 py-1.5 text-xs font-bold text-white cursor-pointer disabled:opacity-50 shrink-0"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${resyncingArticleName === m.articleName ? 'animate-spin' : ''}`} />
                        <span>Re-Sync</span>
                      </button>
                    </div>
                  ))}
                  {stockSyncDiagnostics.deletedWithOrders.map(delArt => (
                    <div key={delArt.articleName} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
                      <div>
                        <span className="font-black text-slate-900">{delArt.articleName}</span>
                        <span className="ml-2 text-slate-600">
                          Deleted article referenced in orders (Cut: {delArt.cuttingIn.toLocaleString()}, Del: {delArt.deliveredOut.toLocaleString()})
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={resyncingArticleName === delArt.articleName}
                        onClick={async () => {
                          setResyncingArticleName(delArt.articleName);
                          try {
                            await restoreArticle(delArt.articleName);
                            showToast('Article restored & synced.');
                          } finally {
                            setResyncingArticleName(null);
                          }
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-blue-600 hover:bg-blue-700 px-3 py-1.5 text-xs font-bold text-white cursor-pointer disabled:opacity-50 shrink-0"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>Restore &amp; Sync</span>
                      </button>
                    </div>
                  ))}
                </>
              )}
            </div>

            <div className="mt-4 flex justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => setIsSyncCheckModalOpen(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={async () => {
                  await handleRebuildAllStock();
                  setIsSyncCheckModalOpen(false);
                }}
                disabled={isRebuildingStock}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-bold text-white cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isRebuildingStock ? 'animate-spin' : ''}`} />
                <span>{isRebuildingStock ? 'Rebuilding...' : 'Rebuild & Re-Sync All'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal: Rebuild Stock - Dobara Hisab Banayein */}
      {isRebuildConfirmOpen && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/65 p-4 backdrop-blur-xs"
          onClick={e => {
            if (e.target === e.currentTarget && !isRebuildingStock) setIsRebuildConfirmOpen(false);
          }}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white p-5 sm:p-6 shadow-2xl border border-amber-200 animate-in fade-in zoom-in-95 duration-150"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
                <RefreshCw className={`h-5 w-5 ${isRebuildingStock ? 'animate-spin' : ''}`} />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900">
                  Rebuild Stock - Recalculate All Balances?
                </h3>
                <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">
                  Are you sure you want to run Rebuild Stock? This will recalculate stock balances from Cutting and Delivery history.
                </p>
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2.5 border-t border-slate-100 pt-4">
              <button
                type="button"
                disabled={isRebuildingStock}
                onClick={() => setIsRebuildConfirmOpen(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isRebuildingStock}
                onClick={async () => {
                  await handleRebuildAllStock();
                  setIsRebuildConfirmOpen(false);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 px-4 py-2 text-xs font-black text-white shadow-sm cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isRebuildingStock ? 'animate-spin' : ''}`} />
                <span>{isRebuildingStock ? 'Rebuilding...' : 'YES - Rebuild Stock'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: IN / BUY */}
      {isInModalOpen && selectedArticleName && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-4 backdrop-blur-xs overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsInModalOpen(false);
          }}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white p-5 sm:p-6 shadow-2xl my-auto animate-in fade-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-lg font-black text-emerald-800">Add Stock IN / Buy</h3>
              <button
                type="button"
                onClick={() => setIsInModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition cursor-pointer"
                aria-label="Close / Back"
                title="Close / Back (Esc)"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSaveStockIn} className="mt-4 space-y-3.5">
              <div>
                <label className="text-xs font-bold uppercase tracking-wider text-slate-600">Article</label>
                <input readOnly value={selectedArticleName} className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-100 p-2.5 text-xs font-bold text-slate-800" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-slate-700">Date *</label>
                  <input type="date" required value={inFormDate} onChange={e => setInFormDate(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 p-2.5 text-xs" />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700">Quantity (Pairs) *</label>
                  <input type="number" required min="1" placeholder="e.g. 500" value={inFormQty} onFocus={e => e.target.select()} onChange={e => setInFormQty(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 p-2.5 text-xs font-mono font-bold" />
                </div>
              </div>
              <div>
                <label className="text-xs font-bold text-slate-700">Source / Cutting Master</label>
                <input type="text" placeholder="e.g. Cutting Master (Manik) or Supplier" value={inFormSource} onChange={e => setInFormSource(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 p-2.5 text-xs" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-slate-700">Size *</label>
                  <select
                    required
                    value={inFormSize}
                    onChange={e => setInFormSize(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white p-2.5 text-xs font-bold"
                  >
                    {articleSizeOptions.map(sz => (
                      <option key={sz} value={sz}>
                        {sz === 'Standard' ? 'Standard' : `Size ${sz}`}
                      </option>
                    ))}
                    <option value="__CUSTOM__">Custom Size...</option>
                  </select>
                  {inFormSize === '__CUSTOM__' && (
                    <input
                      type="text"
                      required
                      placeholder="Enter custom size..."
                      value={inFormCustomSize}
                      onChange={e => setInFormCustomSize(e.target.value)}
                      className="mt-1.5 w-full rounded-xl border border-blue-300 p-2 text-xs font-bold"
                    />
                  )}
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700">Bill No</label>
                  <input type="text" placeholder="e.g. Bill 04" value={inFormBillNo} onChange={e => setInFormBillNo(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 p-2.5 text-xs font-mono" />
                </div>
              </div>
              <div className="mt-5 flex justify-end gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsInModalOpen(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 transition cursor-pointer flex items-center gap-1.5"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Cancel / Back</span>
                </button>
                <button type="submit" disabled={isSavingIn || isSaveLocked} className="rounded-xl bg-emerald-600 px-5 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50 transition cursor-pointer">
                  {(isSavingIn || isSaveLocked) ? 'Saving...' : 'Add Stock IN'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: OUT / SELL */}
      {isOutModalOpen && selectedArticleName && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-4 backdrop-blur-xs overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsOutModalOpen(false);
          }}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white p-5 sm:p-6 shadow-2xl my-auto animate-in fade-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-lg font-black text-purple-800">Dispatch Stock OUT / Sell</h3>
              <button
                type="button"
                onClick={() => setIsOutModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition cursor-pointer"
                aria-label="Close / Back"
                title="Close / Back (Esc)"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSaveStockOut} className="mt-4 space-y-3.5">
              <div>
                <label className="text-xs font-bold uppercase tracking-wider text-slate-600">Article</label>
                <input
                  readOnly
                  value={`${selectedArticleName} (${selectedArticleSummary ? selectedArticleSummary.availableStock : 0} available)`}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-100 p-2.5 text-xs font-bold text-slate-800"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-slate-700">Date *</label>
                  <input type="date" required value={outFormDate} onChange={e => setOutFormDate(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 p-2.5 text-xs" />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700">Size *</label>
                  <select
                    required
                    value={outFormSize}
                    onChange={e => setOutFormSize(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white p-2.5 text-xs font-bold"
                  >
                    {articleSizeOptions.map(sz => (
                      <option key={sz} value={sz}>
                        {sz === 'Standard' ? 'Standard' : `Size ${sz}`}
                      </option>
                    ))}
                    <option value="__CUSTOM__">Custom Size...</option>
                  </select>
                  {outFormSize === '__CUSTOM__' && (
                    <input
                      type="text"
                      required
                      placeholder="Enter custom size..."
                      value={outFormCustomSize}
                      onChange={e => setOutFormCustomSize(e.target.value)}
                      className="mt-1.5 w-full rounded-xl border border-purple-300 p-2 text-xs font-bold"
                    />
                  )}
                </div>
              </div>
              <div>
                <label className="text-xs font-bold text-slate-700">Quantity (Pairs) *</label>
                <input type="number" required min="1" placeholder="e.g. 200" value={outFormQty} onFocus={e => e.target.select()} onChange={e => setOutFormQty(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 p-2.5 text-xs font-mono font-bold" />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-700">Customer / Destination *</label>
                <input type="text" required placeholder="e.g. BESTWAY / Walk-in Customer" value={outFormCustomer} onChange={e => setOutFormCustomer(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 p-2.5 text-xs" />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-700">Link to Customer Order (Optional)</label>
                <select value={outFormOrderId} onChange={e => setOutFormOrderId(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 bg-white p-2.5 text-xs">
                  <option value="">-- Direct Delivery (No Order Link) --</option>
                  {orders.map(o => (
                    <option key={o.id} value={o.id}>Order #{o.orderNo} - {o.customerName} ({o.totalPairs} pairs)</option>
                  ))}
                </select>
              </div>
              <div className="mt-5 flex justify-end gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsOutModalOpen(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 transition cursor-pointer flex items-center gap-1.5"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Cancel / Back</span>
                </button>
                <button type="submit" disabled={isSavingOut || isSaveLocked} className="rounded-xl bg-purple-600 px-5 py-2 text-xs font-bold text-white hover:bg-purple-700 disabled:opacity-50 transition cursor-pointer">
                  {(isSavingOut || isSaveLocked) ? 'Saving...' : 'Dispatch OUT'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );

  // =========================================================================
  // LEVEL 3: SIZE DETAIL PAGE (Article + Size Ledger with SECTION IN & SECTION OUT)
  // =========================================================================
  if (selectedArticleName && selectedSizeName && sizeDetailData) {
    return (
      <div className="space-y-6 animate-in fade-in duration-200">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleBackToSizeList}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs sm:text-sm font-bold text-slate-700 shadow-xs hover:bg-slate-50 hover:text-blue-600 transition cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>&larr; Back to Size List</span>
            </button>
            <button
              type="button"
              onClick={handleBackToDirectory}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 transition cursor-pointer"
            >
              <span>All Articles</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-lg bg-blue-100 px-3 py-1 font-mono text-xs font-black text-blue-800 uppercase">
              {selectedArticleName}
            </span>
            <span className="rounded-lg bg-slate-900 px-3 py-1 font-mono text-xs font-black text-white">
              Size {selectedSizeName}
            </span>
            <button
              type="button"
              onClick={() => {
                setInFormSize(selectedSizeName);
                setIsInModalOpen(true);
              }}
              className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-3 py-2 text-xs font-bold text-white cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>+ IN ({selectedSizeName})</span>
            </button>
            <button
              type="button"
              onClick={() => setIsOutModalOpen(true)}
              className="inline-flex items-center gap-1 rounded-xl bg-purple-600 hover:bg-purple-700 px-3 py-2 text-xs font-bold text-white cursor-pointer"
            >
              <ArrowUpRight className="h-3.5 w-3.5" />
              <span>OUT / Deliver</span>
            </button>
          </div>
        </div>

        {/* Top 3 Metric Cards for Selected Size */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-5 shadow-xs">
            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-800 block">
              Total Stock IN ({selectedSizeName})
            </span>
            <div className="mt-2 font-mono text-2xl sm:text-3xl font-black text-emerald-800">
              +{sizeDetailData.totalIn.toLocaleString()} <span className="text-sm font-semibold">Pairs</span>
            </div>
            <p className="mt-1 text-[11px] text-emerald-700">{sizeDetailData.inEntries.length} IN entries</p>
          </div>

          <div className="rounded-2xl border border-purple-200 bg-purple-50/70 p-5 shadow-xs">
            <span className="text-[11px] font-bold uppercase tracking-wider text-purple-800 block">
              Total Stock OUT ({selectedSizeName})
            </span>
            <div className="mt-2 font-mono text-2xl sm:text-3xl font-black text-purple-900">
              {sizeDetailData.totalOut === 0 ? '0' : `-${sizeDetailData.totalOut.toLocaleString()}`} <span className="text-sm font-semibold">Pairs</span>
            </div>
            <p className="mt-1 text-[11px] text-purple-700">{sizeDetailData.outEntries.length} OUT entries</p>
          </div>

          <div className={`rounded-2xl border p-5 shadow-xs ${
            sizeDetailData.balance < 0
              ? 'border-rose-300 bg-rose-50'
              : sizeDetailData.balance === 0
                ? 'border-slate-300 bg-slate-50'
                : 'border-blue-200 bg-blue-50/70'
          }`}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
                Balance (Total IN - Total OUT)
              </span>
              {sizeDetailData.balance < 0 ? (
                <span className="rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white">MINUS</span>
              ) : sizeDetailData.balance === 0 ? (
                <span className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700">Out of Stock - 0</span>
              ) : (
                <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white">In Stock</span>
              )}
            </div>
            <div className={`mt-2 font-mono text-2xl sm:text-3xl font-black ${
              sizeDetailData.balance < 0 ? 'text-rose-700' : sizeDetailData.balance === 0 ? 'text-slate-700' : 'text-blue-900'
            }`}>
              {sizeDetailData.balance.toLocaleString()} <span className="text-sm font-semibold">Pairs</span>
            </div>
            <p className="mt-1 text-[11px] font-mono text-slate-600">
              {sizeDetailData.totalIn.toLocaleString()} - {sizeDetailData.totalOut.toLocaleString()} = {sizeDetailData.balance.toLocaleString()}
            </p>
          </div>
        </div>

        {/* SECTION IN */}
        <div className="rounded-2xl border border-emerald-200 bg-white shadow-xs overflow-hidden">
          <div className="border-b border-emerald-200 bg-emerald-50/70 p-4 sm:px-6 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ArrowDownLeft className="h-4 w-4 text-emerald-700" />
                <h3 className="text-sm font-black text-emerald-900 uppercase tracking-wider">
                  SECTION IN &mdash; Received &amp; Added ({sizeDetailData.inEntries.length})
                </h3>
              </div>
              <span className="font-mono text-xs font-black text-emerald-800">
                +{sizeDetailData.totalIn.toLocaleString()} Pairs
              </span>
            </div>
            {sizeDetailData.inEntries.length > 0 && (() => {
              const allIds = sizeDetailData.inEntries.map(e => e.id);
              const activeSelected = selectedSizeInIds.filter(id => allIds.includes(id));
              return (
                <BulkDeleteBar
                  selectedCount={activeSelected.length}
                  totalCount={allIds.length}
                  itemLabel="Stock IN entries"
                  onToggleSelectAll={() =>
                    setSelectedSizeInIds(activeSelected.length === allIds.length && allIds.length > 0 ? [] : allIds)
                  }
                  onClearSelection={() => setSelectedSizeInIds([])}
                  onDeleteSelected={() => setIsBulkSizeInDeleteOpen(true)}
                />
              );
            })()}
          </div>
          <div className="erp-mobile-only divide-y divide-slate-100">
            {sizeDetailData.inEntries.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">No Stock IN entries for Size {selectedSizeName} yet.</div>
            ) : (
              sizeDetailData.inEntries.map(entry => (
                <div key={`mobile-in-${entry.id}`} className="p-3 space-y-1.5 bg-white">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={selectedSizeInIds.includes(entry.id)}
                        onChange={() =>
                          setSelectedSizeInIds(prev =>
                            prev.includes(entry.id) ? prev.filter(id => id !== entry.id) : [...prev, entry.id]
                          )
                        }
                        className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                        aria-label={`Select IN entry ${entry.date}`}
                      />
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span className="font-mono font-semibold text-slate-800">{formatDate(entry.date)}</span>
                          <span className="inline-flex rounded-md border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
                            {entry.typeLabel}
                          </span>
                        </div>
                        <div className="text-xs font-semibold text-slate-800 erp-wrap-text">
                          {entry.isCompanyStockFromCutterDelete ? (
                            <span className="text-rose-700 font-bold">Factory Stock - Not Linked to Any Customer Order</span>
                          ) : entry.isDirectNoOrder ? (
                            <span className="text-slate-600">Direct Stock IN - No Order</span>
                          ) : (
                            <>
                              <span className="mr-1.5 rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-blue-800">
                                {entry.orderNo}
                              </span>
                              <span>{entry.customerName}</span>
                            </>
                          )}
                        </div>
                        <div className="text-[11px] erp-wrap-text">
                          {entry.deletedCutterDisplay ? (
                            <span className="font-black text-amber-600">{entry.deletedCutterDisplay}</span>
                          ) : (
                            <span className="text-slate-600">{entry.cutterOrSender}</span>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0 space-y-1">
                      <div className="font-mono text-xs font-bold text-emerald-700">+{entry.qty.toLocaleString()}</div>
                      <div className={`font-mono text-[11px] font-black ${entry.balanceAfter < 0 ? 'text-rose-600' : 'text-slate-900'}`}>
                        Bal: {entry.balanceAfter.toLocaleString()}
                      </div>
                      {canDeleteRecords && (
                        <button
                          type="button"
                          onClick={() =>
                            setDeletingItem({
                              type: 'IN',
                              id: entry.id,
                              quantity: entry.qty,
                              label: `IN (${entry.qty} pairs · Size ${selectedSizeName})`,
                              date: entry.date,
                              customerName: entry.customerName,
                              article: selectedArticleName,
                              size: selectedSizeName
                            })
                          }
                          className="inline-flex p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                          title="Delete Stock IN entry"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
          <div className="erp-desktop-only">
            <DragScrollDiv className="overflow-x-auto">
              <table className="w-full min-w-[840px] text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-600">
                  <tr>
                    <th className="px-3 py-3 text-center w-9">
                      <input
                        type="checkbox"
                        checked={
                          sizeDetailData.inEntries.length > 0 &&
                          sizeDetailData.inEntries.every(e => selectedSizeInIds.includes(e.id))
                        }
                        onChange={() => {
                          const allIds = sizeDetailData.inEntries.map(e => e.id);
                          const allSel = allIds.length > 0 && allIds.every(id => selectedSizeInIds.includes(id));
                          setSelectedSizeInIds(allSel ? [] : allIds);
                        }}
                        className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                        aria-label="Select all Stock IN entries"
                      />
                    </th>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Type IN</th>
                    <th className="px-4 py-3">Order No.</th>
                    <th className="px-4 py-3">Customer</th>
                    <th className="px-4 py-3">Cutter / Sender</th>
                    <th className="px-4 py-3 text-right">Qty</th>
                    <th className="px-4 py-3 text-right">Balance After Entry</th>
                    <th className="px-4 py-3 text-center">Act</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {sizeDetailData.inEntries.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-slate-400">No Stock IN entries for Size {selectedSizeName} yet.</td>
                    </tr>
                  ) : (
                    sizeDetailData.inEntries.map(entry => (
                      <tr key={entry.id} className="hover:bg-emerald-50/30">
                        <td className="px-3 py-3 text-center">
                          <input
                            type="checkbox"
                            checked={selectedSizeInIds.includes(entry.id)}
                            onChange={() =>
                              setSelectedSizeInIds(prev =>
                                prev.includes(entry.id) ? prev.filter(id => id !== entry.id) : [...prev, entry.id]
                              )
                            }
                            className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                            aria-label={`Select IN entry ${entry.date}`}
                          />
                        </td>
                        <td className="px-4 py-3 font-mono font-semibold text-slate-800 whitespace-nowrap">{formatDate(entry.date)}</td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className="inline-flex rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
                            {entry.typeLabel}
                          </span>
                        </td>
                        <td className="px-4 py-3 font-mono whitespace-nowrap">
                          {entry.isCompanyStockFromCutterDelete ? (
                            <span className="inline-flex rounded-md border border-rose-300 bg-rose-50 px-2 py-0.5 text-[11px] font-bold text-rose-700">
                              Factory Stock - Not Linked to Any Customer Order
                            </span>
                          ) : entry.isDirectNoOrder ? (
                            <span className="inline-flex rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                              Direct Stock IN - No Order
                            </span>
                          ) : (
                            <span className="rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-bold text-blue-800">
                              {entry.orderNo}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 font-semibold text-slate-800">
                          {entry.isCompanyStockFromCutterDelete ? (
                            <span className="text-rose-700 font-bold">Factory Stock - Not Linked to Any Customer Order</span>
                          ) : entry.isDirectNoOrder ? (
                            <span className="text-slate-500">Direct Stock IN - No Order</span>
                          ) : (
                            entry.customerName
                          )}
                        </td>
                        <td className="px-4 py-3 font-semibold whitespace-nowrap">
                          {entry.deletedCutterDisplay ? (
                            <span className="font-black text-amber-600">{entry.deletedCutterDisplay}</span>
                          ) : (
                            <span className="text-slate-800">{entry.cutterOrSender}</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-emerald-700 whitespace-nowrap">
                          +{entry.qty.toLocaleString()}
                        </td>
                        <td className={`px-4 py-3 text-right font-mono font-black whitespace-nowrap ${entry.balanceAfter < 0 ? 'text-rose-600' : 'text-slate-900'}`}>
                          {entry.balanceAfter.toLocaleString()}
                        </td>
                        <td className="px-4 py-3 text-center">
                          {canDeleteRecords && (
                            <button
                              type="button"
                              onClick={() =>
                                setDeletingItem({
                                  type: 'IN',
                                  id: entry.id,
                                  quantity: entry.qty,
                                  label: `IN (${entry.qty} pairs · Size ${selectedSizeName})`,
                                  date: entry.date,
                                  customerName: entry.customerName,
                                  article: selectedArticleName,
                                  size: selectedSizeName
                                })
                              }
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                              title="Delete Stock IN entry"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </DragScrollDiv>
          </div>
        </div>

        {/* SECTION OUT */}
        <div className="rounded-2xl border border-purple-200 bg-white shadow-xs overflow-hidden">
          <div className="border-b border-purple-200 bg-purple-50/70 p-4 sm:px-6 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ArrowUpRight className="h-4 w-4 text-purple-700" />
                <h3 className="text-sm font-black text-purple-900 uppercase tracking-wider">
                  SECTION OUT &mdash; Delivered &amp; Sold ({sizeDetailData.outEntries.length})
                </h3>
              </div>
              <span className="font-mono text-xs font-black text-purple-900">
                {sizeDetailData.totalOut === 0 ? '0 Pairs' : `-${sizeDetailData.totalOut.toLocaleString()} Pairs`}
              </span>
            </div>
            {sizeDetailData.outEntries.length > 0 && (() => {
              const allIds = sizeDetailData.outEntries.map(e => e.id);
              const activeSelected = selectedSizeOutIds.filter(id => allIds.includes(id));
              return (
                <BulkDeleteBar
                  selectedCount={activeSelected.length}
                  totalCount={allIds.length}
                  itemLabel="Stock OUT entries"
                  onToggleSelectAll={() =>
                    setSelectedSizeOutIds(activeSelected.length === allIds.length && allIds.length > 0 ? [] : allIds)
                  }
                  onClearSelection={() => setSelectedSizeOutIds([])}
                  onDeleteSelected={() => setIsBulkSizeOutDeleteOpen(true)}
                />
              );
            })()}
          </div>
          <div className="erp-mobile-only divide-y divide-slate-100">
            {sizeDetailData.outEntries.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">No Stock OUT entries for Size {selectedSizeName} yet.</div>
            ) : (
              sizeDetailData.outEntries.map(entry => (
                <div key={`mobile-out-${entry.id}`} className="p-3 space-y-1.5 bg-white">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={selectedSizeOutIds.includes(entry.id)}
                        onChange={() =>
                          setSelectedSizeOutIds(prev =>
                            prev.includes(entry.id) ? prev.filter(id => id !== entry.id) : [...prev, entry.id]
                          )
                        }
                        className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                        aria-label={`Select OUT entry ${entry.date}`}
                      />
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span className="font-mono font-semibold text-slate-800">{formatDate(entry.date)}</span>
                          <span className="inline-flex rounded-md border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">
                            {entry.typeLabel}
                          </span>
                        </div>
                        <div className="text-xs font-semibold text-slate-800 erp-wrap-text">
                          {entry.orderNo && entry.orderNo !== '-' ? (
                            <span className="mr-1.5 rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-blue-800">
                              {entry.orderNo}
                            </span>
                          ) : (
                            <span className="mr-1.5 text-slate-500">Direct Dispatch ·</span>
                          )}
                          <span>{entry.customerName}</span>
                        </div>
                        <div className="text-[11px] font-mono text-slate-600 erp-wrap-text">{entry.cutterOrSender}</div>
                      </div>
                    </div>
                    <div className="text-right shrink-0 space-y-1">
                      <div className="font-mono text-xs font-bold text-rose-700">-{entry.qty.toLocaleString()}</div>
                      <div className={`font-mono text-[11px] font-black ${entry.balanceAfter < 0 ? 'text-rose-600' : 'text-slate-900'}`}>
                        Bal: {entry.balanceAfter.toLocaleString()}
                      </div>
                      {canDeleteRecords && (
                        <button
                          type="button"
                          onClick={() =>
                            setDeletingItem({
                              type: 'OUT',
                              id: entry.id,
                              quantity: entry.qty,
                              label: `OUT (${entry.qty} pairs · Size ${selectedSizeName})`,
                              date: entry.date,
                              customerName: entry.customerName,
                              article: selectedArticleName,
                              size: selectedSizeName
                            })
                          }
                          className="inline-flex p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                          title="Delete Stock OUT entry"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
          <div className="erp-desktop-only">
            <DragScrollDiv className="overflow-x-auto">
              <table className="w-full min-w-[840px] text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-600">
                  <tr>
                    <th className="px-3 py-3 text-center w-9">
                      <input
                        type="checkbox"
                        checked={
                          sizeDetailData.outEntries.length > 0 &&
                          sizeDetailData.outEntries.every(e => selectedSizeOutIds.includes(e.id))
                        }
                        onChange={() => {
                          const allIds = sizeDetailData.outEntries.map(e => e.id);
                          const allSel = allIds.length > 0 && allIds.every(id => selectedSizeOutIds.includes(id));
                          setSelectedSizeOutIds(allSel ? [] : allIds);
                        }}
                        className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                        aria-label="Select all Stock OUT entries"
                      />
                    </th>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Type OUT</th>
                    <th className="px-4 py-3">Order No.</th>
                    <th className="px-4 py-3">Customer</th>
                    <th className="px-4 py-3">Gate Pass / Ref</th>
                    <th className="px-4 py-3 text-right">Qty</th>
                    <th className="px-4 py-3 text-right">Balance After Entry</th>
                    <th className="px-4 py-3 text-center">Act</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {sizeDetailData.outEntries.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-slate-400">No Stock OUT entries for Size {selectedSizeName} yet.</td>
                    </tr>
                  ) : (
                    sizeDetailData.outEntries.map(entry => (
                      <tr key={entry.id} className="hover:bg-purple-50/30">
                        <td className="px-3 py-3 text-center">
                          <input
                            type="checkbox"
                            checked={selectedSizeOutIds.includes(entry.id)}
                            onChange={() =>
                              setSelectedSizeOutIds(prev =>
                                prev.includes(entry.id) ? prev.filter(id => id !== entry.id) : [...prev, entry.id]
                              )
                            }
                            className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                            aria-label={`Select OUT entry ${entry.date}`}
                          />
                        </td>
                        <td className="px-4 py-3 font-mono font-semibold text-slate-800 whitespace-nowrap">{formatDate(entry.date)}</td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className="inline-flex rounded-md border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-bold text-rose-700">
                            {entry.typeLabel}
                          </span>
                        </td>
                        <td className="px-4 py-3 font-mono whitespace-nowrap">
                          {entry.orderNo && entry.orderNo !== '-' ? (
                            <span className="rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-bold text-blue-800">
                              {entry.orderNo}
                            </span>
                          ) : (
                            <span className="text-slate-500">Direct Dispatch</span>
                          )}
                        </td>
                        <td className="px-4 py-3 font-semibold text-slate-800">{entry.customerName}</td>
                        <td className="px-4 py-3 font-mono text-slate-700 whitespace-nowrap">{entry.cutterOrSender}</td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-rose-700 whitespace-nowrap">
                          -{entry.qty.toLocaleString()}
                        </td>
                        <td className={`px-4 py-3 text-right font-mono font-black whitespace-nowrap ${entry.balanceAfter < 0 ? 'text-rose-600' : 'text-slate-900'}`}>
                          {entry.balanceAfter.toLocaleString()}
                        </td>
                        <td className="px-4 py-3 text-center">
                          {canDeleteRecords && (
                            <button
                              type="button"
                              onClick={() =>
                                setDeletingItem({
                                  type: 'OUT',
                                  id: entry.id,
                                  quantity: entry.qty,
                                  label: `OUT (${entry.qty} pairs · Size ${selectedSizeName})`,
                                  date: entry.date,
                                  customerName: entry.customerName,
                                  article: selectedArticleName,
                                  size: selectedSizeName
                                })
                              }
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                              title="Delete Stock OUT entry"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </DragScrollDiv>
          </div>
        </div>

        {sharedModalsJSX}
      </div>
    );
  }

  // =========================================================================
  // LEVEL 2: FULL PAGE VIEW (Transposed Size Matrix + A4 PDF + Inline History)
  // =========================================================================
  if (selectedArticleName && selectedArticleSummary) {
    const todayRows = combinedArticleHistory.filter(r => r.date === localTodayIso);
    const todayIn = todayRows.reduce((s, r) => s + (r.qtyIn || 0), 0);
    const todayOut = todayRows.reduce((s, r) => s + (r.qtyOut || 0), 0);
    const matrixTotalIn = articleSizeBreakdown.reduce((s, sz) => s + sz.totalIn, 0);
    const matrixTotalOut = articleSizeBreakdown.reduce((s, sz) => s + sz.totalOut, 0);
    const matrixTotalBal = articleSizeBreakdown.reduce((s, sz) => s + sz.balance, 0);

    const getStockStatusMeta = (bal: number) => {
      if (bal < 0) return { label: 'Minus Stock', cls: 'bg-rose-100 text-rose-700 border-rose-300' };
      if (bal === 0) return { label: 'Out of Stock', cls: 'bg-rose-50 text-rose-700 border-rose-200' };
      if (bal <= 100) return { label: 'Low Stock', cls: 'bg-amber-100 text-amber-800 border-amber-300' };
      return { label: 'In Stock', cls: 'bg-emerald-100 text-emerald-800 border-emerald-300' };
    };

    const handleExportArticleMatrixPdf = () => {
      try {
        const isWide = articleSizeBreakdown.length > 5;
        const docPdf = new jsPDF({
          orientation: isWide ? 'landscape' : 'portrait',
          unit: 'mm',
          format: 'a4'
        });
        const pageW = docPdf.internal.pageSize.getWidth();
        docPdf.setFontSize(14);
        docPdf.setFont('helvetica', 'bold');
        docPdf.text(settings.factoryName || 'Gloves Factory ERP', 14, 15);
        docPdf.setFontSize(11);
        docPdf.setTextColor(30, 64, 175);
        docPdf.text(`Stock Size Matrix Report — Article: ${selectedArticleSummary.articleName}`, 14, 22);
        docPdf.setFontSize(9);
        docPdf.setFont('helvetica', 'normal');
        docPdf.setTextColor(71, 85, 105);
        docPdf.text(
          `Today: ${formatDate(localTodayIso)}   |   Total IN: ${matrixTotalIn.toLocaleString()}   |   Total OUT: ${matrixTotalOut.toLocaleString()}   |   Balance: ${matrixTotalBal.toLocaleString()} Pairs`,
          14,
          28
        );

        const headRow = [
          'METRIC',
          ...articleSizeBreakdown.map(sz => (sz.size === 'Standard' ? 'Standard' : `Size ${sz.size}`)),
          'TOTAL'
        ];
        const bodyRows = [
          [
            'STOCK IN',
            ...articleSizeBreakdown.map(sz => `+${sz.totalIn.toLocaleString()}`),
            `+${matrixTotalIn.toLocaleString()}`
          ],
          [
            'STOCK OUT',
            ...articleSizeBreakdown.map(sz => (sz.totalOut === 0 ? '0' : `-${sz.totalOut.toLocaleString()}`)),
            matrixTotalOut === 0 ? '0' : `-${matrixTotalOut.toLocaleString()}`
          ],
          [
            'BALANCE',
            ...articleSizeBreakdown.map(sz => sz.balance.toLocaleString()),
            matrixTotalBal.toLocaleString()
          ],
          [
            'STATUS',
            ...articleSizeBreakdown.map(sz => getStockStatusMeta(sz.balance).label),
            getStockStatusMeta(matrixTotalBal).label
          ]
        ];

        autoTable(docPdf, {
          startY: 34,
          head: [headRow],
          body: bodyRows,
          theme: 'grid',
          styles: { fontSize: 9, cellPadding: 3, halign: 'center', valign: 'middle' },
          headStyles: { fillColor: [30, 64, 175], textColor: 255, fontStyle: 'bold' },
          columnStyles: {
            0: { halign: 'left', fontStyle: 'bold', fillColor: [241, 245, 249] },
            [headRow.length - 1]: { fontStyle: 'bold', fillColor: [239, 246, 255] }
          },
          didParseCell: (data) => {
            if (data.section === 'body' && data.row.index === 3 && data.column.index > 0) {
              const txt = String(data.cell.raw || '');
              if (txt.includes('Minus') || txt.includes('Out')) {
                data.cell.styles.textColor = [185, 28, 28];
                data.cell.styles.fontStyle = 'bold';
              } else if (txt.includes('Low')) {
                data.cell.styles.textColor = [180, 83, 9];
                data.cell.styles.fontStyle = 'bold';
              } else {
                data.cell.styles.textColor = [4, 120, 87];
                data.cell.styles.fontStyle = 'bold';
              }
            }
          }
        });

        const safeFile = selectedArticleSummary.articleName.replace(/[^a-zA-Z0-9_-]+/g, '_');
        openPdfInViewer(docPdf, `${safeFile}_Stock_Matrix_${localTodayIso}.pdf`, {
          title: `Stock Matrix — ${selectedArticleSummary.articleName}`
        });
        showToast(`Opened PDF for ${selectedArticleSummary.articleName}`);
      } catch (err) {
        console.error('Error exporting article stock matrix PDF:', err);
        showToast('Could not generate PDF.', 'error');
      }
    };

    return (
      <>
      <div className={`space-y-5 animate-in fade-in duration-200 ${activeStockReport ? 'print:hidden' : ''}`}>
        {/* Header: View All Stock Button, Article Name & Actions */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleBackToDirectory}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs sm:text-sm font-bold text-slate-700 shadow-xs hover:bg-slate-50 hover:text-blue-600 transition cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>View All Stock</span>
            </button>
            <button
              type="button"
              onClick={handleExportArticleMatrixPdf}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 px-3.5 py-2.5 text-xs sm:text-sm font-bold text-white shadow-xs transition cursor-pointer"
              title="Export A4 Size Matrix PDF"
            >
              <Download className="h-4 w-4" />
              <span>PDF</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
            <span className="rounded-lg bg-blue-100 px-3 py-1 font-mono text-xs font-bold text-blue-800 uppercase tracking-wider">
              Article Ledger
            </span>
            <h1 className="text-lg sm:text-2xl font-black text-slate-900">
              Article: {selectedArticleSummary.articleName}
            </h1>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setIsSyncCheckModalOpen(true)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-50 shadow-2xs transition cursor-pointer"
                title="Check if Stock IN/OUT matches Cutting and Delivery history"
              >
                <RefreshCw className="h-3.5 w-3.5 text-blue-600" />
                <span>Check Sync</span>
              </button>
              <button
                type="button"
                onClick={() => handleResyncSingleArticle(selectedArticleSummary.articleName)}
                disabled={resyncingArticleName === selectedArticleSummary.articleName}
                className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-bold text-blue-700 hover:bg-blue-100 shadow-2xs transition cursor-pointer disabled:opacity-50"
                title="Rebuilds stock balances cleanly from raw Cutting & Delivery history"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${resyncingArticleName === selectedArticleSummary.articleName ? 'animate-spin' : ''}`} />
                <span>Re-Sync</span>
              </button>
              <button
                type="button"
                onClick={() => handleOpenEditArticle(selectedArticleSummary.articleName)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-50 shadow-2xs transition cursor-pointer"
                title="Edit Article Name"
              >
                <Pencil className="h-3.5 w-3.5 text-blue-600" />
                <span>Edit</span>
              </button>
              {canDeleteRecords && (
                <button
                  type="button"
                  onClick={() => handleOpenDeleteArticle(selectedArticleSummary.articleName)}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-bold text-rose-700 hover:bg-rose-100 shadow-2xs transition cursor-pointer"
                  title="Delete Entire Article"
                >
                  <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                  <span>Delete</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Today's Strip */}
        <div className="rounded-xl border border-blue-200 bg-blue-50/70 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 font-black text-blue-900">
            <Calendar className="h-4 w-4 text-blue-600" />
            <span>Today - {formatDate(localTodayIso)}</span>
          </div>
          <div className="flex flex-wrap items-center gap-3 font-mono font-bold">
            <span className="text-emerald-700">Today IN: +{todayIn.toLocaleString()}</span>
            <span className="text-slate-300">|</span>
            <span className="text-purple-700">Today OUT: {todayOut === 0 ? '0' : `-${todayOut.toLocaleString()}`}</span>
            <span className="text-slate-300">|</span>
            <span className="text-blue-900">Net Today: {(todayIn - todayOut) >= 0 ? '+' : ''}{(todayIn - todayOut).toLocaleString()} Pairs</span>
          </div>
        </div>

        {/* Top Cards Row (Like NAEM Ledger Rs.193,460 / Rs.59,000 / Rs.134,460) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Card 1: TOTAL RECEIVED ON: 361 Pairs */}
          <div className="rounded-2xl border border-blue-200 bg-blue-50/80 p-5 shadow-xs">
            <span className="text-[11px] font-bold uppercase tracking-wider text-blue-800 block">
              TOTAL RECEIVED ON
            </span>
            <div className="mt-2 font-mono text-2xl sm:text-3xl font-black text-blue-900">
              {selectedArticleSummary.totalIn.toLocaleString()} <span className="text-sm font-semibold text-blue-700">Pairs</span>
            </div>
            <p className="mt-1 text-[11px] text-blue-700/80">From cutting master & stock receipts</p>
          </div>

          {/* Card 2: TOTAL DISPATCHED / USED: 233 Pairs */}
          <div className="rounded-2xl border border-purple-200 bg-purple-50/80 p-5 shadow-xs">
            <span className="text-[11px] font-bold uppercase tracking-wider text-purple-800 block">
              TOTAL DISPATCHED / USED
            </span>
            <div className="mt-2 font-mono text-2xl sm:text-3xl font-black text-purple-900">
              {selectedArticleSummary.totalOut.toLocaleString()} <span className="text-sm font-semibold text-purple-700">Pairs</span>
            </div>
            <p className="mt-1 text-[11px] text-purple-700/80">Delivered to customers & order dispatches</p>
          </div>

          {/* Card 3: AVAILABLE STOCK (Green if positive, Grey/Red if zero, Red if negative) */}
          <div className={`rounded-2xl border p-5 shadow-xs ${
            selectedArticleSummary.availableStock < 0
              ? 'border-rose-300 bg-rose-50 text-rose-700'
              : selectedArticleSummary.availableStock === 0
                ? 'border-slate-300 bg-slate-50 text-slate-800'
                : 'border-emerald-300 bg-emerald-50 text-emerald-800'
          }`}>
            <div className="flex items-center justify-between gap-2">
              <span className={`text-[11px] font-bold uppercase tracking-wider block ${
                selectedArticleSummary.availableStock < 0
                  ? 'text-rose-800'
                  : selectedArticleSummary.availableStock === 0
                    ? 'text-slate-700'
                    : 'text-emerald-800'
              }`}>
                CURRENT BALANCE
              </span>
              {selectedArticleSummary.availableStock < 0 && (
                <span className="rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white tracking-wide">
                  MINUS STOCK
                </span>
              )}
              {selectedArticleSummary.availableStock === 0 && (
                <span className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700 tracking-wide">
                  Out of Stock - 0
                </span>
              )}
            </div>
            <div className={`mt-2 font-mono text-2xl sm:text-3xl font-black ${
              selectedArticleSummary.availableStock < 0
                ? 'text-rose-700'
                : selectedArticleSummary.availableStock === 0
                  ? 'text-slate-700'
                  : 'text-emerald-700'
            }`}>
              {selectedArticleSummary.availableStock.toLocaleString()} <span className={`text-sm font-semibold ${
                selectedArticleSummary.availableStock < 0
                  ? 'text-rose-600'
                  : selectedArticleSummary.availableStock === 0
                    ? 'text-slate-500'
                    : 'text-emerald-600'
              }`}>Pairs</span>
            </div>
            <p className={`mt-1 text-[11px] font-semibold ${
              selectedArticleSummary.availableStock < 0
                ? 'text-rose-700'
                : selectedArticleSummary.availableStock === 0
                  ? 'text-slate-600'
                  : 'text-emerald-800'
            }`}>
              {selectedArticleSummary.totalIn} - {selectedArticleSummary.totalOut} = {selectedArticleSummary.availableStock} in hand
              {selectedArticleSummary.availableStock < 0 && (
                <span className="block text-rose-600 font-normal">Stock is in MINUS - You sold before receiving</span>
              )}
            </p>
          </div>

          {/* Card 4: Stock Value (Optional / estimated) */}
          <div className="rounded-2xl border border-amber-200 bg-amber-50/80 p-5 shadow-xs">
            <span className="text-[11px] font-bold uppercase tracking-wider text-amber-800 block">
              ESTIMATED STOCK VALUE
            </span>
            <div className="mt-2 font-mono text-2xl sm:text-3xl font-black text-amber-900">
              Rs. {articleStockValue.toLocaleString()}
            </div>
            <p className="mt-1 text-[11px] text-amber-800/80">Based on manufacturing product value</p>
          </div>
        </div>

        {/* Last Activity & Usage Metadata Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-2xl border border-slate-200 bg-slate-50/90 p-4 shadow-2xs">
          <div className="flex items-center gap-3 rounded-xl bg-white border border-slate-200/80 px-3.5 py-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700">
              <Calendar className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                Last In Date
              </span>
              <span className="text-xs font-bold text-slate-900 font-mono truncate block">
                {selectedArticleSummary.lastReceivedDate ? formatDate(selectedArticleSummary.lastReceivedDate) : 'No Stock IN yet'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 rounded-xl bg-white border border-slate-200/80 px-3.5 py-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-purple-100 text-purple-700">
              <Truck className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                Last Out Date
              </span>
              <span className="text-xs font-bold text-slate-900 font-mono truncate block">
                {selectedArticleSummary.lastDeliveredDate ? formatDate(selectedArticleSummary.lastDeliveredDate) : 'No Stock OUT yet'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 rounded-xl bg-white border border-slate-200/80 px-3.5 py-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-100 text-blue-700">
              <User className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                Last Order / Customer Used
              </span>
              <span className="text-xs font-bold text-slate-900 truncate block">
                {selectedArticleSummary.lastOrderNo || selectedArticleSummary.lastCustomerName
                  ? `${selectedArticleSummary.lastOrderNo ? `Order #${selectedArticleSummary.lastOrderNo}` : ''}${selectedArticleSummary.lastOrderNo && selectedArticleSummary.lastCustomerName ? ' · ' : ''}${selectedArticleSummary.lastCustomerName || ''}`
                  : (selectedArticleSummary.lastUsedSource || 'Registered in Catalog')}
              </span>
            </div>
          </div>
        </div>

        {/* Second Row - Action Buttons */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => {
                setInFormSize(expandedSizeLedgerKey || articleSizeBreakdown[0]?.size || 'Standard');
                setInFormCustomSize('');
                setIsInModalOpen(true);
              }}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 py-2.5 text-xs sm:text-sm font-bold text-white shadow-md shadow-emerald-600/25 transition active:scale-95 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>IN / BUY</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setOutFormSize(expandedSizeLedgerKey || articleSizeBreakdown[0]?.size || 'Standard');
                setOutFormCustomSize('');
                setIsOutModalOpen(true);
              }}
              className="inline-flex items-center gap-2 rounded-xl bg-purple-600 hover:bg-purple-700 px-4 py-2.5 text-xs sm:text-sm font-bold text-white shadow-md shadow-purple-600/25 transition active:scale-95 cursor-pointer"
            >
              <ArrowUpRight className="h-4 w-4" />
              <span>OUT / SELL</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setWapsiSize(expandedSizeLedgerKey || articleSizeBreakdown[0]?.size || 'Standard');
                setWapsiCustomSize('');
                setIsWapsiModalOpen(true);
              }}
              className="inline-flex items-center gap-2 rounded-xl bg-rose-600 hover:bg-rose-700 px-4 py-2.5 text-xs sm:text-sm font-bold text-white shadow-md shadow-rose-600/20 transition active:scale-95 cursor-pointer"
            >
              <RotateCcw className="h-4 w-4" />
              <span>ADD STOCK RETURN</span>
            </button>
          </div>

          {/* Filter View History: All | IN | OUT */}
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
            <button
              type="button"
              onClick={() => setHistoryFilter('ALL')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${historyFilter === 'ALL' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}
            >
              View History ({filteredCombinedHistory.length})
            </button>
            <button
              type="button"
              onClick={() => setHistoryFilter('IN')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${historyFilter === 'IN' ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}
            >
              IN ({selectedArticleInHistory.length})
            </button>
            <button
              type="button"
              onClick={() => setHistoryFilter('OUT')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${historyFilter === 'OUT' ? 'bg-purple-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}
            >
              OUT ({selectedArticleOutHistory.length})
            </button>
          </div>
        </div>

        {/* Transposed Size Matrix Table (Sizes across Top, Metrics down Left, TOTAL Right) */}
        <div className="rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden">
          <div className="border-b border-slate-200 bg-slate-50/80 p-4 sm:px-6 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-blue-600" />
              <h3 className="text-sm font-black text-slate-800 uppercase tracking-wider">
                Size Matrix Breakdown &mdash; Click Any Size Column for Detail History
              </h3>
            </div>
            <span className="font-mono text-xs font-bold text-slate-500">
              {articleSizeBreakdown.length} Size(s)
            </span>
          </div>

          {articleSizeBreakdown.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">
              No size records found for this article yet.
            </div>
          ) : (
            <DragScrollDiv className="overflow-x-auto">
              <table className="w-full text-center text-xs border-collapse">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-black uppercase tracking-wider text-slate-700">
                  <tr>
                    <th className="px-4 py-3 text-left bg-slate-100/90 border-r border-slate-200 min-w-[125px]">
                      METRIC
                    </th>
                    {articleSizeBreakdown.map(sz => {
                      const isActive = expandedSizeLedgerKey === sz.size;
                      return (
                        <th
                          key={sz.size}
                          onClick={() =>
                            setExpandedSizeLedgerKey(prev => (prev === sz.size ? null : sz.size))
                          }
                          className={`px-4 py-3 min-w-[115px] cursor-pointer transition select-none border-r border-slate-200 ${
                            isActive
                              ? 'bg-blue-600 text-white'
                              : 'hover:bg-blue-50 text-slate-800'
                          }`}
                          title={`Click to view Size ${sz.size} Detail History`}
                        >
                          <div className="inline-flex items-center justify-center gap-1 font-mono font-black">
                            <span>{sz.size === 'Standard' ? 'Standard' : `Size ${sz.size}`}</span>
                            {isActive ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5 opacity-60" />}
                          </div>
                        </th>
                      );
                    })}
                    <th className="px-4 py-3 min-w-[130px] bg-blue-50 text-blue-900 font-black">
                      TOTAL
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 font-mono">
                  {/* Row 1: STOCK IN */}
                  <tr>
                    <td className="px-4 py-3 text-left font-sans text-xs font-black uppercase tracking-wider text-emerald-800 bg-slate-50 border-r border-slate-200">
                      STOCK IN
                    </td>
                    {articleSizeBreakdown.map(sz => {
                      const isActive = expandedSizeLedgerKey === sz.size;
                      return (
                        <td
                          key={`in-${sz.size}`}
                          onClick={() =>
                            setExpandedSizeLedgerKey(prev => (prev === sz.size ? null : sz.size))
                          }
                          className={`px-4 py-3 font-bold text-emerald-700 cursor-pointer border-r border-slate-100 ${
                            isActive ? 'bg-blue-50/70' : 'hover:bg-blue-50/40'
                          }`}
                        >
                          +{sz.totalIn.toLocaleString()}
                        </td>
                      );
                    })}
                    <td className="px-4 py-3 font-black text-emerald-800 bg-blue-50/50">
                      +{matrixTotalIn.toLocaleString()}
                    </td>
                  </tr>

                  {/* Row 2: STOCK OUT */}
                  <tr>
                    <td className="px-4 py-3 text-left font-sans text-xs font-black uppercase tracking-wider text-purple-800 bg-slate-50 border-r border-slate-200">
                      STOCK OUT
                    </td>
                    {articleSizeBreakdown.map(sz => {
                      const isActive = expandedSizeLedgerKey === sz.size;
                      return (
                        <td
                          key={`out-${sz.size}`}
                          onClick={() =>
                            setExpandedSizeLedgerKey(prev => (prev === sz.size ? null : sz.size))
                          }
                          className={`px-4 py-3 font-bold text-purple-700 cursor-pointer border-r border-slate-100 ${
                            isActive ? 'bg-blue-50/70' : 'hover:bg-blue-50/40'
                          }`}
                        >
                          {sz.totalOut === 0 ? '0' : `-${sz.totalOut.toLocaleString()}`}
                        </td>
                      );
                    })}
                    <td className="px-4 py-3 font-black text-purple-900 bg-blue-50/50">
                      {matrixTotalOut === 0 ? '0' : `-${matrixTotalOut.toLocaleString()}`}
                    </td>
                  </tr>

                  {/* Row 3: BALANCE */}
                  <tr>
                    <td className="px-4 py-3 text-left font-sans text-xs font-black uppercase tracking-wider text-slate-800 bg-slate-50 border-r border-slate-200">
                      BALANCE
                    </td>
                    {articleSizeBreakdown.map(sz => {
                      const isActive = expandedSizeLedgerKey === sz.size;
                      return (
                        <td
                          key={`bal-${sz.size}`}
                          onClick={() =>
                            setExpandedSizeLedgerKey(prev => (prev === sz.size ? null : sz.size))
                          }
                          className={`px-4 py-3 font-black cursor-pointer border-r border-slate-100 ${
                            sz.balance < 0
                              ? 'text-rose-600'
                              : sz.balance === 0
                                ? 'text-slate-500'
                                : 'text-slate-900'
                          } ${isActive ? 'bg-blue-50/70' : 'hover:bg-blue-50/40'}`}
                        >
                          {sz.balance.toLocaleString()}
                        </td>
                      );
                    })}
                    <td
                      className={`px-4 py-3 font-black bg-blue-50/70 ${
                        matrixTotalBal < 0
                          ? 'text-rose-700'
                          : matrixTotalBal === 0
                            ? 'text-slate-600'
                            : 'text-blue-900'
                      }`}
                    >
                      {matrixTotalBal.toLocaleString()} Pairs
                    </td>
                  </tr>

                  {/* Row 4: STATUS */}
                  <tr>
                    <td className="px-4 py-3 text-left font-sans text-xs font-black uppercase tracking-wider text-slate-700 bg-slate-50 border-r border-slate-200">
                      STATUS
                    </td>
                    {articleSizeBreakdown.map(sz => {
                      const isActive = expandedSizeLedgerKey === sz.size;
                      const st = getStockStatusMeta(sz.balance);
                      return (
                        <td
                          key={`st-${sz.size}`}
                          onClick={() =>
                            setExpandedSizeLedgerKey(prev => (prev === sz.size ? null : sz.size))
                          }
                          className={`px-3 py-3 cursor-pointer border-r border-slate-100 ${
                            isActive ? 'bg-blue-50/70' : 'hover:bg-blue-50/40'
                          }`}
                        >
                          <span className={`inline-block rounded-full border px-2.5 py-0.5 font-sans text-[10px] font-bold whitespace-nowrap ${st.cls}`}>
                            {st.label}
                          </span>
                        </td>
                      );
                    })}
                    <td className="px-3 py-3 bg-blue-50/50">
                      {(() => {
                        const totSt = getStockStatusMeta(matrixTotalBal);
                        return (
                          <span className={`inline-block rounded-full border px-2.5 py-0.5 font-sans text-[10px] font-bold whitespace-nowrap ${totSt.cls}`}>
                            {totSt.label}
                          </span>
                        );
                      })()}
                    </td>
                  </tr>
                </tbody>
              </table>
            </DragScrollDiv>
          )}
        </div>

        {/* Exclusive Inline Size Detail History (Opens below Matrix when a Size Column is clicked) */}
        {expandedSizeLedgerKey && (() => {
          const targetSzKey = normalizeStockSize(expandedSizeLedgerKey);
          const sizeChronoRows = combinedArticleHistory
            .filter(r => normalizeStockSize(r.size) === targetSzKey)
            .slice()
            .reverse();
          let sizeBal = 0;
          const sizeRowsWithBal = sizeChronoRows
            .map(r => {
              sizeBal += (r.qtyIn || 0) - (r.qtyOut || 0);
              return { ...r, sizeBalance: sizeBal };
            })
            .reverse();
          const visibleSizeRows =
            historyFilter === 'ALL'
              ? sizeRowsWithBal
              : historyFilter === 'IN'
                ? sizeRowsWithBal.filter(r => r.type === 'IN' || r.type === 'RETURN')
                : sizeRowsWithBal.filter(r => r.type === 'OUT');

          return (
            <div className="rounded-2xl border border-blue-300 bg-white shadow-sm overflow-hidden animate-in fade-in duration-150">
              <div className="border-b border-blue-200 bg-blue-700 text-white px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Layers className="h-4 w-4 text-blue-200" />
                  <span className="text-xs sm:text-sm font-black tracking-wide">
                    {selectedArticleSummary.articleName} &mdash; {expandedSizeLedgerKey === 'Standard' ? 'Standard' : `Size ${expandedSizeLedgerKey}`} Detail History
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="rounded bg-white/15 px-2.5 py-1 font-mono font-bold">
                    {visibleSizeRows.length} Record(s) ({historyFilter})
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setInFormSize(expandedSizeLedgerKey);
                      setInFormCustomSize('');
                      setIsInModalOpen(true);
                    }}
                    className="rounded-lg bg-emerald-500 hover:bg-emerald-600 px-2.5 py-1 font-bold text-white cursor-pointer"
                  >
                    + IN ({expandedSizeLedgerKey})
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectSize(expandedSizeLedgerKey)}
                    className="rounded-lg bg-white text-blue-800 hover:bg-blue-50 px-2.5 py-1 font-bold cursor-pointer inline-flex items-center gap-1"
                  >
                    <span>Full Size Page</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setExpandedSizeLedgerKey(null)}
                    className="rounded-lg bg-white/15 hover:bg-white/25 p-1 text-white cursor-pointer"
                    title="Close Detail History"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {(() => {
                const selectableIds = visibleSizeRows.filter(r => r.type !== 'EXTRA_TRANSFER').map(r => r.id);
                const activeSelected = selectedLedgerRowIds.filter(id => selectableIds.includes(id));
                return selectableIds.length > 0 ? (
                  <div className="px-4 py-2 border-b border-slate-200 bg-white">
                    <BulkDeleteBar
                      selectedCount={activeSelected.length}
                      totalCount={selectableIds.length}
                      itemLabel="ledger entries"
                      onToggleSelectAll={() =>
                        setSelectedLedgerRowIds(
                          activeSelected.length === selectableIds.length && selectableIds.length > 0 ? [] : selectableIds
                        )
                      }
                      onClearSelection={() => setSelectedLedgerRowIds([])}
                      onDeleteSelected={() => setIsBulkLedgerRowDeleteOpen(true)}
                    />
                  </div>
                ) : null;
              })()}

              <DragScrollDiv className="overflow-x-auto">
                <table className="w-full min-w-[940px] text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-600">
                    <tr>
                      <th className="px-3 py-2.5 text-center w-9">
                        {(() => {
                          const selectableIds = visibleSizeRows.filter(r => r.type !== 'EXTRA_TRANSFER').map(r => r.id);
                          const allSel = selectableIds.length > 0 && selectableIds.every(id => selectedLedgerRowIds.includes(id));
                          return (
                            <input
                              type="checkbox"
                              checked={allSel}
                              disabled={selectableIds.length === 0}
                              onChange={() => setSelectedLedgerRowIds(allSel ? [] : selectableIds)}
                              className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                              aria-label="Select all ledger rows"
                            />
                          );
                        })()}
                      </th>
                      <th className="px-3.5 py-2.5">Date</th>
                      <th className="px-3.5 py-2.5">Type</th>
                      <th className="px-3.5 py-2.5">Cutter / Customer</th>
                      <th className="px-3.5 py-2.5">Order No</th>
                      <th className="px-3.5 py-2.5 text-right">IN Qty</th>
                      <th className="px-3.5 py-2.5 text-right">OUT Qty</th>
                      <th className="px-3.5 py-2.5 text-right">Balance</th>
                      <th className="px-3.5 py-2.5 text-center">Edit</th>
                      <th className="px-3.5 py-2.5 text-center">Delete</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visibleSizeRows.length === 0 ? (
                      <tr>
                        <td colSpan={10} className="py-8 text-center text-slate-400">
                          No {historyFilter !== 'ALL' ? historyFilter : ''} movement records for Size {expandedSizeLedgerKey}.
                        </td>
                      </tr>
                    ) : (
                      visibleSizeRows.map(row => (
                        <tr key={row.id} className="hover:bg-slate-50 transition">
                          <td className="px-3 py-2.5 text-center">
                            {row.type !== 'EXTRA_TRANSFER' && (
                              <input
                                type="checkbox"
                                checked={selectedLedgerRowIds.includes(row.id)}
                                onChange={() =>
                                  setSelectedLedgerRowIds(prev =>
                                    prev.includes(row.id) ? prev.filter(id => id !== row.id) : [...prev, row.id]
                                  )
                                }
                                className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                                aria-label={`Select row ${row.date}`}
                              />
                            )}
                          </td>
                          <td className="px-3.5 py-2.5 font-mono text-slate-800 whitespace-nowrap">
                            <div>{formatDate(row.date)}</div>
                            {row.transferDate && (
                              <div className="text-[10px] text-blue-600">Transfer: {formatDate(row.transferDate)}</div>
                            )}
                          </td>
                          <td className="px-3.5 py-2.5 whitespace-nowrap">
                            <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-bold border ${
                              row.type === 'IN'
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : row.type === 'OUT'
                                  ? 'bg-rose-50 text-rose-700 border-rose-200'
                                  : row.type === 'EXTRA_TRANSFER'
                                    ? 'bg-teal-50 text-teal-800 border-teal-300'
                                    : 'bg-amber-50 text-amber-800 border-amber-200'
                            }`}>
                              {row.typeLabel}
                            </span>
                          </td>
                          <td className="px-3.5 py-2.5">
                            <div className="font-semibold text-slate-900">
                              {row.deletedCutterDisplay ? (
                                <span className="font-black text-amber-600">{row.deletedCutterDisplay}</span>
                              ) : row.type === 'OUT' ? (
                                row.customer
                              ) : (
                                row.cutter
                              )}
                            </div>
                            {row.type !== 'OUT' && (
                              <div className="text-[11px] text-slate-500">
                                {row.isCompanyStockFromCutterDelete ? (
                                  <span className="text-rose-700 font-bold">Factory Stock - Not Linked to Any Customer Order</span>
                                ) : row.isDirectNoOrder ? (
                                  <span>Direct Stock IN - No Order</span>
                                ) : (
                                  row.customer
                                )}
                              </div>
                            )}
                          </td>
                          <td className="px-3.5 py-2.5 font-mono">
                            {row.type === 'EXTRA_TRANSFER' ? (
                              <span className="rounded bg-teal-50 text-teal-800 border border-teal-200 px-2 py-0.5 text-[11px] font-bold">
                                {row.orderNo}
                              </span>
                            ) : row.orderNo !== '-' && row.orderNo !== 'Direct Stock IN - No Order' ? (
                              <span className="rounded bg-blue-50 text-blue-800 border border-blue-200 px-2 py-0.5 text-[11px] font-bold">
                                {row.orderNo}
                              </span>
                            ) : (
                              <span className="text-slate-400 font-sans text-[11px]">
                                {row.type === 'IN' ? 'Direct Stock IN' : 'Direct Dispatch'}
                              </span>
                            )}
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-mono font-bold whitespace-nowrap">
                            {row.qtyIn !== undefined ? (
                              <span className="text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                                +{row.qtyIn.toLocaleString()}
                              </span>
                            ) : '—'}
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-mono font-bold whitespace-nowrap">
                            {row.qtyOut !== undefined ? (
                              <span className="text-rose-700 bg-rose-50 px-2 py-0.5 rounded border border-rose-200">
                                -{row.qtyOut.toLocaleString()}
                              </span>
                            ) : row.transferQty !== undefined ? (
                              <span className="text-teal-800 bg-teal-50 px-2 py-0.5 rounded border border-teal-200">
                                {row.transferQty.toLocaleString()}
                              </span>
                            ) : '—'}
                          </td>
                          <td className={`px-3.5 py-2.5 text-right font-mono font-black whitespace-nowrap ${
                            row.sizeBalance < 0 ? 'text-rose-600' : 'text-slate-900'
                          }`}>
                            {row.sizeBalance.toLocaleString()}
                          </td>
                          <td className="px-3.5 py-2.5 text-center">
                            {row.type === 'EXTRA_TRANSFER' ? (
                              <span className="text-[10px] font-bold text-teal-700">—</span>
                            ) : (
                              <div className="inline-flex items-center justify-center gap-1">
                                {row.canTransfer && (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenTransferModal(row)}
                                    className="inline-flex items-center gap-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-2 py-1 text-[10px] font-bold cursor-pointer"
                                    title="Add to Order"
                                  >
                                    <Plus className="h-3 w-3" />
                                  </button>
                                )}
                                {row.type === 'RETURN' ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingReturnItem({
                                        id: row.id,
                                        date: row.date,
                                        qty: row.qtyOut || row.qtyIn || 0,
                                        remarks: row.raw?.remarks || row.source || '',
                                        rate: row.raw?.rate || 0
                                      });
                                      setEditReturnDate(toPlainDateYMD(row.date) || getTodayKarachiDate());
                                      setEditReturnQty(String(row.qtyOut || row.qtyIn || ''));
                                      setEditReturnRemarks(row.raw?.remarks || row.source || '');
                                    }}
                                    className="p-1.5 rounded-lg text-slate-500 hover:text-amber-600 hover:bg-amber-50 cursor-pointer"
                                    title="Edit Return Entry"
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </button>
                                ) : row.type === 'IN' ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingInItem(row.raw);
                                      setEditInQty(String(row.qtyIn || ''));
                                      setEditInDate(toPlainDateYMD(row.date) || getTodayKarachiDate());
                                    }}
                                    className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50 cursor-pointer"
                                    title="Edit Stock In"
                                    hidden={Boolean(row.isReturnInward)}
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingOutItem(row.raw);
                                      setEditOutQty(String(row.qtyOut || ''));
                                      setEditOutDate(toPlainDateYMD(row.date) || getTodayKarachiDate());
                                      setEditOutCustomer(row.raw?.customerName || '');
                                    }}
                                    className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50 cursor-pointer"
                                    title="Edit Stock Out"
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="px-3.5 py-2.5 text-center">
                            {row.type === 'EXTRA_TRANSFER' ? (
                              <span className="text-[10px] font-bold text-teal-700">Audit</span>
                            ) : canDeleteRecords ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setDeletingItem({
                                    type: row.isReturnInward ? 'OUT' : row.type === 'RETURN' ? 'RETURN' : row.type === 'IN' ? 'IN' : 'OUT',
                                    id: row.id,
                                    quantity: Number(row.qtyIn || row.qtyOut || 0),
                                    label: `${row.isReturnInward ? 'RETURN INWARD' : row.type} (${row.qtyIn || row.qtyOut} pairs · Size ${row.size})`,
                                    date: row.date,
                                    billNo: row.billNo,
                                    gatePassNo: row.raw?.rawEntry?.gatePassNo || row.raw?.gatePassNo || '',
                                    customerName: row.customer,
                                    article: row.article,
                                    size: row.size
                                  });
                                }}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                title="Delete record"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            ) : (
                              <span className="text-[10px] text-slate-300">—</span>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </DragScrollDiv>
            </div>
          );
        })()}

        {/* Bottom TOTAL STOCK Strip */}
        <div className="rounded-2xl border border-blue-200 bg-blue-50/80 px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-black uppercase tracking-wider text-blue-900 mr-1">
              TOTAL STOCK:
            </span>
            {articleSizeBreakdown.map(sz => (
              <span
                key={`strip-${sz.size}`}
                className="rounded-lg border border-blue-200 bg-white px-2.5 py-1 font-mono font-bold text-slate-800"
              >
                {sz.size === 'Standard' ? 'Std' : `Size ${sz.size}`}:{' '}
                <span className={sz.balance < 0 ? 'text-rose-600' : sz.balance === 0 ? 'text-slate-500' : 'text-blue-700'}>
                  {sz.balance.toLocaleString()}
                </span>
              </span>
            ))}
          </div>
          <div className="font-mono text-sm sm:text-base font-black text-blue-900 whitespace-nowrap shrink-0">
            GRAND TOTAL: {matrixTotalBal.toLocaleString()} Pairs
          </div>
        </div>

        {/* Modal: ALLOCATE TO ORDER */}
        {isAllocateModalOpen && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-4 backdrop-blur-xs overflow-y-auto"
            onClick={(e) => {
              if (e.target === e.currentTarget) setIsAllocateModalOpen(false);
            }}
          >
            <div
              className="w-full max-w-md rounded-2xl bg-white p-5 sm:p-6 shadow-2xl my-auto animate-in fade-in zoom-in-95 duration-150"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h3 className="text-lg font-black text-blue-800">Allocate Stock to Order</h3>
                <button
                  type="button"
                  onClick={() => setIsAllocateModalOpen(false)}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition cursor-pointer"
                  aria-label="Close / Back"
                  title="Close / Back (Esc)"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <form onSubmit={handleSaveAllocateToOrder} className="mt-4 space-y-3.5">
                <div>
                  <label className="text-xs font-bold text-slate-700">Select Customer Order *</label>
                  <select required value={allocateOrderId} onChange={e => setAllocateOrderId(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 bg-white p-2.5 text-xs">
                    <option value="" disabled>-- Select Order --</option>
                    {orders.map(o => (
                      <option key={o.id} value={o.id}>Order #{o.orderNo} - {o.customerName} (Total: {o.totalPairs} pairs)</option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-bold text-slate-700">Date *</label>
                    <input type="date" required value={allocateDate} onChange={e => setAllocateDate(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 p-2.5 text-xs" />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-700">Pairs to Allocate *</label>
                    <input type="number" required min="1" placeholder="e.g. 100" value={allocateQty} onFocus={e => e.target.select()} onChange={e => setAllocateQty(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 p-2.5 text-xs font-mono font-bold" />
                  </div>
                </div>
                <div className="rounded-xl bg-blue-50 border border-blue-200 p-3 text-xs text-blue-800">
                  Available in physical stock: <span className="font-bold">{selectedArticleSummary.availableStock} pairs</span>
                </div>
                <div className="mt-5 flex justify-end gap-2.5 pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setIsAllocateModalOpen(false)}
                    className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 transition cursor-pointer flex items-center gap-1.5"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Cancel / Back</span>
                  </button>
                  <button type="submit" disabled={isSavingAllocate || isSaveLocked} className="rounded-xl bg-blue-600 px-5 py-2 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-50 transition cursor-pointer">
                    {(isSavingAllocate || isSaveLocked) ? 'Saving...' : 'Confirm Allocation'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Modal: RETURN / WAPSI ADD */}
        {isWapsiModalOpen && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-4 backdrop-blur-xs overflow-y-auto"
            onClick={(e) => {
              if (e.target === e.currentTarget) setIsWapsiModalOpen(false);
            }}
          >
            <div
              className="w-full max-w-md rounded-2xl bg-white p-5 sm:p-6 shadow-2xl my-auto animate-in fade-in zoom-in-95 duration-150"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h3 className="text-lg font-black text-rose-800">Add Stock Return</h3>
                <button
                  type="button"
                  onClick={() => setIsWapsiModalOpen(false)}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition cursor-pointer"
                  aria-label="Close / Back"
                  title="Close / Back (Esc)"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <form onSubmit={handleSaveWapsi} className="mt-4 space-y-3.5">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-bold text-slate-700">Date *</label>
                    <input type="date" required value={wapsiDate} onChange={e => setWapsiDate(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 p-2.5 text-xs" />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-700">Size *</label>
                    <select
                      required
                      value={wapsiSize}
                      onChange={e => setWapsiSize(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white p-2.5 text-xs font-bold"
                    >
                      {articleSizeOptions.map(sz => (
                        <option key={sz} value={sz}>
                          {sz === 'Standard' ? 'Standard' : `Size ${sz}`}
                        </option>
                      ))}
                      <option value="__CUSTOM__">Custom Size...</option>
                    </select>
                    {wapsiSize === '__CUSTOM__' && (
                      <input
                        type="text"
                        required
                        placeholder="Enter custom size..."
                        value={wapsiCustomSize}
                        onChange={e => setWapsiCustomSize(e.target.value)}
                        className="mt-1.5 w-full rounded-xl border border-rose-300 p-2 text-xs font-bold"
                      />
                    )}
                  </div>
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700">Quantity (Pairs) *</label>
                  <input type="number" required min="1" placeholder="e.g. 50" value={wapsiQty} onFocus={e => e.target.select()} onChange={e => setWapsiQty(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 p-2.5 text-xs font-mono font-bold" />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700">Return Source / Party</label>
                  <input type="text" placeholder="e.g. Customer Return / Cutting Return" value={wapsiSource} onChange={e => setWapsiSource(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 p-2.5 text-xs" />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700">Reason</label>
                  <select value={wapsiReason} onChange={e => setWapsiReason(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 bg-white p-2.5 text-xs">
                    <option value="Quality Defect">Quality Defect</option>
                    <option value="Customer Return">Customer Return</option>
                    <option value="Wrong Size">Wrong Size</option>
                    <option value="Damaged Leather">Damaged Leather</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700">Remarks / Notes</label>
                  <input type="text" placeholder="Optional notes" value={wapsiNotes} onChange={e => setWapsiNotes(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 p-2.5 text-xs" />
                </div>
                <div className="mt-5 flex justify-end gap-2.5 pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setIsWapsiModalOpen(false)}
                    className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 transition cursor-pointer flex items-center gap-1.5"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Cancel / Back</span>
                  </button>
                  <button type="submit" disabled={isSavingWapsi || isSaveLocked} className="rounded-xl bg-rose-600 px-5 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50 transition cursor-pointer">
                    {(isSavingWapsi || isSaveLocked) ? 'Saving...' : 'Add Return'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Edit Stock IN Entry Modal */}
        {editingInItem && (
          <div
            className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/60 p-3 sm:p-4 backdrop-blur-xs overflow-y-auto"
            onClick={(e) => {
              if (e.target === e.currentTarget) setEditingInItem(null);
            }}
          >
            <div
              className="w-full max-w-md rounded-2xl bg-white p-5 sm:p-6 shadow-2xl my-auto animate-in fade-in zoom-in-95 duration-150"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                <div>
                  <h3 className="text-base font-bold text-slate-900">Edit Stock In Receipt</h3>
                  <p className="mt-0.5 text-xs text-slate-500">{editingInItem.source}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingInItem(null)}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition cursor-pointer"
                  aria-label="Close / Back"
                  title="Close / Back (Esc)"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <form onSubmit={handleSaveInEdit} className="mt-4 space-y-3">
                <div>
                  <label className="text-xs font-bold text-slate-700">Date</label>
                  <input
                    type="date"
                    value={editInDate}
                    onChange={e => setEditInDate(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 p-2 text-xs"
                    required
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700">Quantity (Pairs Received)</label>
                  <input
                    type="number"
                    min="1"
                    placeholder="Pairs"
                    value={editInQty}
                    onFocus={e => e.target.select()}
                    onChange={e => setEditInQty(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 p-2 text-xs"
                    required
                  />
                </div>
                <div className="mt-5 flex justify-end gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setEditingInItem(null)}
                    className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 transition cursor-pointer flex items-center gap-1.5"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Cancel / Back</span>
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingInEdit || isSaveLocked}
                    className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-50 transition cursor-pointer"
                  >
                    {(isSavingInEdit || isSaveLocked) ? 'Saving...' : 'Save Changes'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Edit Stock OUT Delivery Modal */}
        {editingOutItem && (
          <div
            className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/60 p-3 sm:p-4 backdrop-blur-xs overflow-y-auto"
            onClick={(e) => {
              if (e.target === e.currentTarget) setEditingOutItem(null);
            }}
          >
            <div
              className="w-full max-w-md rounded-2xl bg-white p-5 sm:p-6 shadow-2xl my-auto animate-in fade-in zoom-in-95 duration-150"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                <div>
                  <h3 className="text-base font-bold text-slate-900">Edit Stock Delivery</h3>
                  <p className="mt-0.5 text-xs text-slate-500">{editingOutItem.orderName}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingOutItem(null)}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition cursor-pointer"
                  aria-label="Close / Back"
                  title="Close / Back (Esc)"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <form onSubmit={handleSaveOutEdit} className="mt-4 space-y-3">
                <div>
                  <label className="text-xs font-bold text-slate-700">Date</label>
                  <input
                    type="date"
                    value={editOutDate}
                    onChange={e => setEditOutDate(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 p-2 text-xs"
                    required
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700">Customer / Party Name</label>
                  <input
                    type="text"
                    value={editOutCustomer}
                    onChange={e => setEditOutCustomer(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 p-2 text-xs"
                    required
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700">Quantity (Pairs Delivered)</label>
                  <input
                    type="number"
                    min="1"
                    placeholder="Pairs"
                    value={editOutQty}
                    onFocus={e => e.target.select()}
                    onChange={e => setEditOutQty(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 p-2 text-xs"
                    required
                  />
                </div>
                <div className="mt-5 flex justify-end gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setEditingOutItem(null)}
                    className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 transition cursor-pointer flex items-center gap-1.5"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Cancel / Back</span>
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingOutEdit || isSaveLocked}
                    className="rounded-xl bg-purple-600 px-4 py-2 text-xs font-bold text-white hover:bg-purple-700 disabled:opacity-50 transition cursor-pointer"
                  >
                    {(isSavingOutEdit || isSaveLocked) ? 'Saving...' : 'Save Changes'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Edit Return / Wapsi Modal */}
        {editingReturnItem && (
          <div
            className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/60 p-3 sm:p-4 backdrop-blur-xs overflow-y-auto"
            onClick={(e) => {
              if (e.target === e.currentTarget) setEditingReturnItem(null);
            }}
          >
            <div
              className="w-full max-w-md rounded-2xl bg-white p-5 sm:p-6 shadow-2xl my-auto animate-in fade-in zoom-in-95 duration-150"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h3 className="text-base font-bold text-slate-900">Edit Stock Return Entry</h3>
                <button
                  type="button"
                  onClick={() => setEditingReturnItem(null)}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition cursor-pointer"
                  aria-label="Close / Back"
                  title="Close / Back (Esc)"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <form onSubmit={handleSaveReturnEdit} className="mt-4 space-y-3.5">
                <div>
                  <label className="text-xs font-bold text-slate-700">Return Date *</label>
                  <input
                    type="date"
                    value={editReturnDate}
                    onChange={e => setEditReturnDate(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 p-2.5 text-xs focus:border-amber-500 focus:outline-none"
                    required
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700">Return Quantity (Pairs) *</label>
                  <input
                    type="number"
                    min="1"
                    placeholder="Pairs"
                    value={editReturnQty}
                    onFocus={e => e.target.select()}
                    onChange={e => setEditReturnQty(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 p-2.5 text-xs font-mono font-bold focus:border-amber-500 focus:outline-none"
                    required
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700">Remarks / Reason</label>
                  <input
                    type="text"
                    value={editReturnRemarks}
                    onChange={e => setEditReturnRemarks(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 p-2.5 text-xs focus:border-amber-500 focus:outline-none"
                    required
                  />
                </div>
                <div className="mt-5 flex justify-end gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setEditingReturnItem(null)}
                    className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 transition cursor-pointer flex items-center gap-1.5"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Cancel / Back</span>
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingReturnEdit || isSaveLocked}
                    className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-50 cursor-pointer shadow-xs transition"
                  >
                    {(isSavingReturnEdit || isSaveLocked) ? 'Saving...' : 'Save Return'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
        {/* Edit Return / Wapsi Modal */}

        {/* Modal: Edit Article Name */}
        {editingArticleName && (
          <div
            className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/60 p-3 sm:p-4 backdrop-blur-xs overflow-y-auto"
            onClick={(e) => {
              if (e.target === e.currentTarget) setEditingArticleName(null);
            }}
          >
            <div
              className="w-full max-w-md rounded-2xl bg-white p-5 sm:p-6 shadow-2xl my-auto animate-in fade-in zoom-in-95 duration-150"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <Pencil className="h-4 w-4 text-blue-600" />
                  <h3 className="text-base font-black text-slate-900">Edit Article Name</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingArticleName(null)}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition cursor-pointer"
                  title="Close (Esc)"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <form onSubmit={handleSaveArticleRename} className="mt-4 space-y-4">
                <div>
                  <label className="text-xs font-bold uppercase tracking-wider text-slate-600 block mb-1">
                    Current Article Name
                  </label>
                  <input
                    readOnly
                    value={editingArticleName}
                    className="w-full rounded-xl border border-slate-200 bg-slate-100 p-2.5 text-xs font-mono font-bold text-slate-700"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold uppercase tracking-wider text-slate-700 block mb-1">
                    New Article Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={editArticleNewName}
                    onChange={(e) => setEditArticleNewName(e.target.value)}
                    placeholder="Enter updated article name"
                    className="w-full rounded-xl border border-slate-300 p-2.5 text-xs font-bold text-slate-900 focus:border-blue-500 focus:outline-none"
                    autoFocus
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    Renaming updates all stock records, cutting entries, and delivery history for this article.
                  </p>
                </div>

                <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setEditingArticleName(null)}
                    className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 transition cursor-pointer"
                  >
                    Cancel / Back
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingArticleRename || isSaveLocked || !editArticleNewName.trim()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-bold text-white shadow-md shadow-blue-600/20 disabled:opacity-50 transition cursor-pointer"
                  >
                    {(isSavingArticleRename || isSaveLocked) ? 'Saving...' : 'Save Changes'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
      {sharedModalsJSX}
      </>
    );
  }

  // =========================================================================
  // MAIN DIRECTORY VIEW (When No Article is Selected)
  // =========================================================================
  return (
    <>
    <div className={`space-y-6 ${activeStockReport ? 'print:hidden' : ''}`}>
      {/* Top Section - Total Stock Report Card (Light Theme) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-100 pb-5">
          <div>
            <div className="flex items-center gap-2">
              <span className="rounded-md bg-blue-100 p-1.5 text-blue-700">
                <Boxes className="h-5 w-5" />
              </span>
              <h1 className="text-xl font-black text-slate-900 sm:text-2xl">
                Stock Management System
              </h1>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Automated glove stock tracking, receive cutting synchronization, and delivery management.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 self-start sm:self-center">
            <div className="relative" ref={reportDropdownRef}>
              <button
                type="button"
                onClick={() => setIsReportDropdownOpen(prev => !prev)}
                className="inline-flex items-center justify-center gap-1 rounded-xl bg-blue-700 hover:bg-blue-800 px-3 py-2.5 text-white shadow-md shadow-blue-700/20 transition active:scale-95 cursor-pointer whitespace-nowrap"
                title="Open Stock Report Menu"
                aria-label="Open Stock Report Menu"
                aria-expanded={isReportDropdownOpen}
              >
                <FileText className="h-4 w-4 shrink-0" />
                <ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${isReportDropdownOpen ? 'rotate-180' : ''}`} />
              </button>

              {isReportDropdownOpen && (
                <div className="absolute left-0 sm:right-0 sm:left-auto mt-2 w-64 rounded-2xl border border-blue-200 bg-white shadow-2xl py-1.5 z-50 overflow-hidden">
                  {(
                    [
                      {
                        key: 'available',
                        label: 'Available Stock Report',
                        desc: 'Only non-zero available articles'
                      },
                      {
                        key: 'all',
                        label: 'All Stock Report',
                        desc: 'All articles including 0 - Out of Stock'
                      },
                      {
                        key: 'in',
                        label: 'Stock In Report',
                        desc: 'All Stock In entries (newest first)'
                      },
                      {
                        key: 'out',
                        label: 'Stock Out Report',
                        desc: 'All Stock Out dispatches (newest first)'
                      }
                    ] as const
                  ).map(opt => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => {
                        setActiveStockReport(opt.key);
                        setIsReportDropdownOpen(false);
                      }}
                      className="w-full px-4 py-2.5 text-left hover:bg-blue-50 transition cursor-pointer border-b border-slate-100 last:border-b-0 flex flex-col"
                    >
                      <span className="text-xs sm:text-sm font-black text-blue-800">{opt.label}</span>
                      <span className="text-[11px] text-slate-500 font-medium">{opt.desc}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => setIsSyncCheckModalOpen(true)}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-4 py-2.5 text-xs font-black text-slate-700 shadow-xs transition active:scale-95 cursor-pointer whitespace-nowrap"
              title="Check if Stock IN/OUT matches Cutting and Delivery history"
            >
              <RefreshCw className="h-4 w-4 text-blue-600" />
              <span>Check Sync</span>
            </button>
            <button
              type="button"
              onClick={() => setIsRebuildConfirmOpen(true)}
              disabled={isRebuildingStock}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 px-4 py-2.5 text-xs font-black text-blue-800 shadow-xs transition active:scale-95 cursor-pointer whitespace-nowrap disabled:opacity-50"
              title="Rebuilds stock balances cleanly from raw Cutting & Delivery history"
            >
              <RefreshCw className={`h-4 w-4 ${isRebuildingStock ? 'animate-spin' : ''}`} />
              <span>{isRebuildingStock ? 'Rebuilding Stock...' : 'Rebuild Stock - Recalculate'}</span>
            </button>
            <button
              type="button"
              onClick={handleOpenBulkDelivery}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2.5 text-xs font-bold text-white shadow-md shadow-blue-600/20 transition active:scale-95 cursor-pointer whitespace-nowrap"
              title="Deliver Stock / New Delivery"
            >
              <Truck className="h-4 w-4" />
              <span>Deliver Stock</span>
            </button>
          </div>
        </div>

        {/* 5 Large Clickable Summary Boxes */}
        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {/* 1. TOTAL STOCK */}
          <button
            type="button"
            onClick={() => {
              setActiveTab('IN');
              setStockBoxFilter('all');
            }}
            className={`text-left rounded-xl border p-4 transition-all cursor-pointer ${
              stockBoxFilter === 'all'
                ? 'border-blue-500 bg-blue-50 ring-2 ring-blue-500/30 shadow-xs'
                : 'border-blue-100 bg-blue-50/60 hover:bg-blue-50'
            }`}
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] font-black uppercase tracking-wider text-blue-800">
                TOTAL STOCK
              </span>
              {stockBoxFilter === 'all' && (
                <span className="text-[10px] font-bold text-blue-700">Active</span>
              )}
            </div>
            <div className="mt-2 font-mono text-2xl sm:text-3xl font-black text-blue-950 whitespace-nowrap">
              {stockBoxTotals.totalStock.toLocaleString()} <span className="text-xs font-bold text-blue-700">Pairs</span>
            </div>
            <p className="mt-1 text-[11px] text-blue-700/80">
              In Hand + In Factory + Pending ({totalArticlesCount} Articles)
            </p>
          </button>

          {/* 2. STOCK IN HAND */}
          <button
            type="button"
            onClick={() => {
              setActiveTab('IN');
              setStockBoxFilter(prev => (prev === 'in_hand' ? 'all' : 'in_hand'));
            }}
            className={`text-left rounded-xl border p-4 transition-all cursor-pointer ${
              stockBoxFilter === 'in_hand'
                ? 'border-emerald-500 bg-emerald-50 ring-2 ring-emerald-500/30 shadow-xs'
                : 'border-emerald-100 bg-emerald-50/60 hover:bg-emerald-50'
            }`}
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] font-black uppercase tracking-wider text-emerald-800">
                STOCK IN HAND
              </span>
              {stockBoxFilter === 'in_hand' && (
                <span className="text-[10px] font-bold text-emerald-700">Filtered</span>
              )}
            </div>
            <div className={`mt-2 font-mono text-2xl sm:text-3xl font-black whitespace-nowrap ${stockBoxTotals.inHand < 0 ? 'text-rose-700' : 'text-emerald-900'}`}>
              {stockBoxTotals.inHand.toLocaleString()} <span className="text-xs font-bold text-emerald-700">Pairs</span>
            </div>
            <p className="mt-1 text-[11px] text-emerald-700/80">
              Physical ready stock ({formatCurrency(totalStockValue)})
            </p>
          </button>

          {/* 3. STOCK IN FACTORY */}
          <button
            type="button"
            onClick={() => {
              setActiveTab('IN');
              setStockBoxFilter(prev => (prev === 'in_factory' ? 'all' : 'in_factory'));
            }}
            className={`text-left rounded-xl border p-4 transition-all cursor-pointer ${
              stockBoxFilter === 'in_factory'
                ? 'border-amber-500 bg-amber-50 ring-2 ring-amber-500/30 shadow-xs'
                : 'border-amber-100 bg-amber-50/60 hover:bg-amber-50'
            }`}
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] font-black uppercase tracking-wider text-amber-800">
                STOCK IN FACTORY
              </span>
              {stockBoxFilter === 'in_factory' && (
                <span className="text-[10px] font-bold text-amber-700">Filtered</span>
              )}
            </div>
            <div className="mt-2 font-mono text-2xl sm:text-3xl font-black text-amber-900 whitespace-nowrap">
              {stockBoxTotals.inFactory.toLocaleString()} <span className="text-xs font-bold text-amber-700">Pairs</span>
            </div>
            <p className="mt-1 text-[11px] text-amber-700/80">
              Running in stitching / workshop
            </p>
          </button>

          {/* 4. STOCK IN FACTORY PENDING */}
          <button
            type="button"
            onClick={() => {
              setActiveTab('IN');
              setStockBoxFilter(prev => (prev === 'factory_baqi' ? 'all' : 'factory_baqi'));
            }}
            className={`text-left rounded-xl border p-4 transition-all cursor-pointer ${
              stockBoxFilter === 'factory_baqi'
                ? 'border-rose-500 bg-rose-50 ring-2 ring-rose-500/30 shadow-xs'
                : 'border-rose-100 bg-rose-50/60 hover:bg-rose-50'
            }`}
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] font-black uppercase tracking-wider text-rose-800">
                FACTORY PENDING CUTTING
              </span>
              {stockBoxFilter === 'factory_baqi' && (
                <span className="text-[10px] font-bold text-rose-700">Filtered</span>
              )}
            </div>
            <div className="mt-2 font-mono text-2xl sm:text-3xl font-black text-rose-900 whitespace-nowrap">
              {stockBoxTotals.factoryBaqi.toLocaleString()} <span className="text-xs font-bold text-rose-700">Pairs</span>
            </div>
            <p className="mt-1 text-[11px] text-rose-700/80">
              Active order cutting pending
            </p>
          </button>

          {/* 5. STOCK SENT TO CUSTOMER */}
          <button
            type="button"
            onClick={() => {
              setActiveTab('IN');
              setStockBoxFilter(prev => (prev === 'sent_to_customer' ? 'all' : 'sent_to_customer'));
            }}
            className={`text-left rounded-xl border p-4 transition-all cursor-pointer ${
              stockBoxFilter === 'sent_to_customer'
                ? 'border-purple-500 bg-purple-50 ring-2 ring-purple-500/30 shadow-xs'
                : 'border-purple-100 bg-purple-50/60 hover:bg-purple-50'
            }`}
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] font-black uppercase tracking-wider text-purple-800">
                STOCK SENT TO CUSTOMER
              </span>
              {stockBoxFilter === 'sent_to_customer' && (
                <span className="text-[10px] font-bold text-purple-700">Filtered</span>
              )}
            </div>
            <div className={`mt-2 font-mono text-2xl sm:text-3xl font-black whitespace-nowrap ${
              stockBoxTotals.sentToCustomer < 0 ? 'text-emerald-800' : 'text-purple-950'
            }`}>
              {stockBoxTotals.sentToCustomer < 0
                ? `+${Math.abs(stockBoxTotals.sentToCustomer).toLocaleString()} `
                : `${stockBoxTotals.sentToCustomer.toLocaleString()} `}
              <span className={`text-xs font-bold ${stockBoxTotals.sentToCustomer < 0 ? 'text-emerald-700' : 'text-purple-700'}`}>
                {stockBoxTotals.sentToCustomer < 0 ? 'Pairs (Return)' : 'Pairs'}
              </span>
            </div>
            <p className="mt-1 text-[11px] text-purple-700/80">
              Net dispatched (Gross - Return)
            </p>
          </button>
        </div>

        {/* Tabs and Action Buttons Header Bar - single row on mobile (< sm) and flex on desktop */}
        <div className="mt-6 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-4 border-t border-slate-100">
          <div className="grid grid-cols-3 gap-1 sm:flex sm:flex-wrap sm:items-center sm:gap-2 p-1 bg-slate-100 rounded-xl shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('IN')}
              className={`flex items-center justify-center gap-1.5 sm:gap-2 px-2 py-2 sm:px-4 sm:py-2.5 rounded-lg text-[11px] sm:text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                activeTab === 'IN'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
              }`}
            >
              <ArrowDownLeft className="h-3.5 w-3.5 sm:h-4 sm:w-4 hidden sm:inline" />
              <span>Stock IN<span className="hidden sm:inline"> Report</span></span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('OUT')}
              className={`flex items-center justify-center gap-1.5 sm:gap-2 px-2 py-2 sm:px-4 sm:py-2.5 rounded-lg text-[11px] sm:text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                activeTab === 'OUT'
                  ? 'bg-purple-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
              }`}
            >
              <ArrowUpRight className="h-3.5 w-3.5 sm:h-4 sm:w-4 hidden sm:inline" />
              <span>Stock OUT<span className="hidden sm:inline"> Report</span></span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('EXTRA')}
              className={`flex items-center justify-center gap-1 sm:gap-2 px-2 py-2 sm:px-4 sm:py-2.5 rounded-lg text-[11px] sm:text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                activeTab === 'EXTRA'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
              }`}
            >
              <ArrowRightLeft className="h-3.5 w-3.5 sm:h-4 sm:w-4 hidden sm:inline" />
              <span>Extra Cutting<span className="hidden sm:inline"> Report</span></span>
              <span className={`hidden sm:inline-flex rounded-full px-1.5 py-0.5 text-[10px] font-mono font-black ${
                activeTab === 'EXTRA' ? 'bg-white/20 text-white' : 'bg-emerald-100 text-emerald-800'
              }`}>
                {extraCuttingTransfers.length}
              </span>
            </button>
          </div>

          {/* Search Bar - small (w-52), clean right aligned */}
          <div className="relative w-full sm:w-56 shrink-0">
            <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder={
                activeTab === 'IN'
                  ? 'Search article...'
                  : activeTab === 'OUT'
                    ? 'Search delivery...'
                    : 'Search extra transfer...'
              }
              className="w-full rounded-xl border border-slate-300 py-2 pl-9 pr-3 text-xs bg-white text-slate-800 focus:border-blue-500 focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Directory / Reports Section */}
      {activeTab === 'IN' ? (
        /* ================= STOCK IN ARTICLES DIRECTORY & BREAKDOWN TABLE ================= */
        <div className="rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden">
          <div className="border-b border-slate-200 bg-slate-50/70 p-4 sm:px-6 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full bg-blue-600" />
                <h2 className="text-sm font-black text-slate-800 uppercase tracking-wider">
                  Stock Breakdown Directory
                </h2>
                {stockBoxFilter !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setStockBoxFilter('all')}
                    className="inline-flex items-center gap-1 rounded-md border border-blue-300 bg-blue-50 px-2 py-0.5 text-[11px] font-bold text-blue-800 hover:bg-blue-100 cursor-pointer"
                  >
                    <span>Show All Articles</span>
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
              <span className="rounded-full bg-white border border-slate-200 px-3 py-1 font-mono text-xs font-bold text-slate-600">
                {displayedArticles.length} Distinct Articles
              </span>
            </div>
            {displayedArticles.length > 0 && (() => {
              const allNames = displayedArticles.map(a => a.articleName);
              const activeSelected = selectedArticleNames.filter(n => allNames.includes(n));
              return (
                <BulkDeleteBar
                  selectedCount={activeSelected.length}
                  totalCount={allNames.length}
                  itemLabel="articles"
                  onToggleSelectAll={() =>
                    setSelectedArticleNames(
                      activeSelected.length === allNames.length && allNames.length > 0 ? [] : allNames
                    )
                  }
                  onClearSelection={() => setSelectedArticleNames([])}
                  onDeleteSelected={() => setIsBulkArticleDeleteOpen(true)}
                />
              );
            })()}
          </div>

          {displayedArticles.length === 0 ? (
            <div className="p-12 text-center text-slate-400">
              <Boxes className="mx-auto mb-2 h-10 w-10 opacity-30" />
              <p className="text-sm font-semibold text-slate-600">No articles found</p>
              <p className="mt-1 text-xs text-slate-400">
                {searchQuery
                  ? `No matching article for "${searchQuery}".`
                  : 'Click a summary box or clear search to view articles.'}
              </p>
            </div>
          ) : (
            <DragScrollDiv className="overflow-x-auto">
              <table className="w-full min-w-[960px] text-left text-xs border-collapse">
                <thead className="border-b border-slate-200 bg-slate-100/80 text-[11px] font-black uppercase tracking-wider text-slate-700">
                  <tr>
                    <th className="px-3 py-3 w-10 text-center">
                      <input
                        type="checkbox"
                        checked={
                          displayedArticles.length > 0 &&
                          displayedArticles.every(a => selectedArticleNames.includes(a.articleName))
                        }
                        onChange={() => {
                          const allNames = displayedArticles.map(a => a.articleName);
                          const allSelected = allNames.every(n => selectedArticleNames.includes(n));
                          setSelectedArticleNames(allSelected ? [] : allNames);
                        }}
                        className="h-4 w-4 rounded border-slate-300 text-blue-600 cursor-pointer"
                        aria-label="Select all articles"
                      />
                    </th>
                    <th className="px-3 py-3 w-12">#</th>
                    <th className="px-4 py-3">Article</th>
                    <th className="px-4 py-3 text-right">In Hand</th>
                    <th className="px-4 py-3 text-right">In Factory</th>
                    <th className="px-4 py-3 text-right">Factory Pending</th>
                    <th className="px-4 py-3 text-right">Sent to Customer</th>
                    <th className="px-4 py-3 text-right">Total</th>
                    <th className="px-4 py-3 text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {displayedArticles.map((article, index) => {
                    const m = stockBreakdownByArticle.get(article.articleName.trim().toLowerCase());
                    const inHand = m ? m.inHand : article.availableStock;
                    const inFactory = m ? m.inFactory : 0;
                    const factoryBaqi = m ? m.factoryBaqi : 0;
                    const sentToCustomer = m ? m.sentToCustomer : article.totalOut;
                    const rowTotal = m ? m.total : inHand;

                    return (
                      <tr
                        key={article.articleName}
                        onClick={() => handleSelectArticle(article.articleName)}
                        className="cursor-pointer transition hover:bg-blue-50/40 group"
                      >
                        <td className="px-3 py-3 text-center" onClick={e => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={selectedArticleNames.includes(article.articleName)}
                            onChange={() =>
                              setSelectedArticleNames(prev =>
                                prev.includes(article.articleName)
                                  ? prev.filter(n => n !== article.articleName)
                                  : [...prev, article.articleName]
                              )
                            }
                            className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                            aria-label={`Select article ${article.articleName}`}
                          />
                        </td>
                        <td className="px-3 py-3 font-mono font-bold text-slate-500">
                          {index + 1}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-black text-sm text-slate-900 group-hover:text-blue-700 transition">
                              {article.articleName}
                            </span>
                            {inHand === 0 && (
                              <span className="rounded border border-rose-200 bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">
                                0 Hand
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                            <span className="font-mono">
                              Sizes: {article.sizes && article.sizes.length > 0 ? article.sizes.join(', ') : 'Standard'}
                            </span>
                            <span>&bull;</span>
                            <span className="text-emerald-700 font-mono">IN: {article.totalIn.toLocaleString()}</span>
                            {(article.lastOrderNo || article.lastCustomerName) && (
                              <>
                                <span>&bull;</span>
                                <span className="truncate max-w-[200px]">
                                  {article.lastOrderNo ? `#${article.lastOrderNo}` : ''}{article.lastOrderNo && article.lastCustomerName ? ' - ' : ''}{article.lastCustomerName || ''}
                                </span>
                              </>
                            )}
                          </div>
                        </td>
                        <td className={`px-4 py-3 text-right font-mono font-black text-sm whitespace-nowrap ${
                          inHand < 0 ? 'text-rose-600' : inHand === 0 ? 'text-slate-400' : 'text-emerald-700'
                        }`}>
                          {inHand.toLocaleString()}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-amber-700 whitespace-nowrap">
                          {inFactory.toLocaleString()}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-rose-700 whitespace-nowrap">
                          {factoryBaqi.toLocaleString()}
                        </td>
                        <td className={`px-4 py-3 text-right font-mono font-bold whitespace-nowrap ${
                          sentToCustomer < 0 ? 'text-emerald-700' : 'text-purple-700'
                        }`}>
                          {sentToCustomer < 0
                            ? `+${Math.abs(sentToCustomer).toLocaleString()} (Return)`
                            : sentToCustomer.toLocaleString()}
                        </td>
                        <td className={`px-4 py-3 text-right font-mono font-black text-sm whitespace-nowrap ${
                          rowTotal < 0 ? 'text-rose-700' : 'text-blue-900'
                        }`}>
                          {rowTotal.toLocaleString()}
                        </td>
                        <td className="px-4 py-3 text-center whitespace-nowrap" onClick={e => e.stopPropagation()}>
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              title="Deliver Article Stock"
                              onClick={() => {
                                setDeliverTarget({ articleName: article.articleName, availableStock: inHand });
                                setDeliverOrderId('');
                                setDeliverQty('');
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-bold text-emerald-700 hover:bg-emerald-100 transition cursor-pointer"
                            >
                              <Truck className="h-3 w-3" />
                              <span>Deliver</span>
                            </button>
                            <button
                              type="button"
                              title="Edit Article Name"
                              onClick={() => handleOpenEditArticle(article.articleName)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold text-slate-700 hover:border-blue-400 hover:bg-blue-50 hover:text-blue-700 transition cursor-pointer"
                            >
                              <Pencil className="h-3 w-3 text-blue-600" />
                              <span>Edit</span>
                            </button>
                            {canDeleteRecords && (
                              <button
                                type="button"
                                title="Delete Entire Article"
                                onClick={() => handleOpenDeleteArticle(article.articleName)}
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2 py-1 text-[11px] font-bold text-rose-600 hover:border-rose-400 hover:bg-rose-50 hover:text-rose-700 transition cursor-pointer"
                              >
                                <Trash2 className="h-3 w-3 text-rose-600" />
                                <span>Delete</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                {(() => {
                  const dirTotals = displayedArticles.reduce(
                    (acc, article) => {
                      const m = stockBreakdownByArticle.get(article.articleName.trim().toLowerCase());
                      const h = m ? m.inHand : article.availableStock;
                      const f = m ? m.inFactory : 0;
                      const b = m ? m.factoryBaqi : 0;
                      const s = m ? m.sentToCustomer : article.totalOut;
                      acc.inHand += h;
                      acc.inFactory += f;
                      acc.factoryBaqi += b;
                      acc.sentToCustomer += s;
                      acc.total += h + f + b;
                      return acc;
                    },
                    { inHand: 0, inFactory: 0, factoryBaqi: 0, sentToCustomer: 0, total: 0 }
                  );
                  return (
                    <tfoot className="border-t-2 border-slate-300 bg-slate-100/90 text-xs font-black">
                      <tr>
                        <td className="px-3 py-3" />
                        <td className="px-3 py-3 font-mono text-slate-500">—</td>
                        <td className="px-4 py-3 text-slate-900 uppercase tracking-wider">
                          Total ({displayedArticles.length} Articles)
                        </td>
                        <td className={`px-4 py-3 text-right font-mono whitespace-nowrap ${
                          dirTotals.inHand < 0 ? 'text-rose-700' : 'text-emerald-800'
                        }`}>
                          {dirTotals.inHand.toLocaleString()}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-amber-800 whitespace-nowrap">
                          {dirTotals.inFactory.toLocaleString()}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-rose-800 whitespace-nowrap">
                          {dirTotals.factoryBaqi.toLocaleString()}
                        </td>
                        <td className={`px-4 py-3 text-right font-mono whitespace-nowrap ${
                          dirTotals.sentToCustomer < 0 ? 'text-emerald-800' : 'text-purple-800'
                        }`}>
                          {dirTotals.sentToCustomer < 0
                            ? `+${Math.abs(dirTotals.sentToCustomer).toLocaleString()} (Return)`
                            : dirTotals.sentToCustomer.toLocaleString()}
                        </td>
                        <td className={`px-4 py-3 text-right font-mono text-sm whitespace-nowrap ${
                          dirTotals.total < 0 ? 'text-rose-700' : 'text-blue-950'
                        }`}>
                          {dirTotals.total.toLocaleString()}
                        </td>
                        <td className="px-4 py-3 text-center text-[10px] text-slate-500">Pairs</td>
                      </tr>
                    </tfoot>
                  );
                })()}
              </table>
            </DragScrollDiv>
          )}

          {/* Collapsible Deleted Articles Archive & Restore */}
          {deletedProductsList && deletedProductsList.length > 0 && (
            <div className="border-t border-slate-200 bg-slate-50/70 p-4 sm:p-5">
              <button
                type="button"
                onClick={() => setShowDeletedArticles(!showDeletedArticles)}
                className="flex w-full items-center justify-between text-left text-xs font-bold text-slate-700 hover:text-slate-900 transition cursor-pointer"
              >
                <div className="flex items-center gap-2">
                  <Trash2 className="h-4 w-4 text-slate-400" />
                  <span>Deleted Articles Archive ({deletedProductsList.length}) - View & Restore</span>
                </div>
                {showDeletedArticles ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              </button>

              {showDeletedArticles && (
                <div className="mt-3 space-y-2">
                  <p className="text-[11px] text-slate-500">
                    Permanently deleted articles are blocked from auto-recreating on page refresh. Click "Restore" to unblock and re-add an article to your active directory.
                  </p>
                  <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white shadow-2xs overflow-hidden">
                    {deletedProductsList.map((item) => (
                      <div key={item.id} className="flex items-center justify-between p-3 text-xs">
                        <div>
                          <span className="font-bold text-slate-800">{item.displayName || item.name}</span>
                          <span className="ml-2 text-[10px] text-slate-400">
                            Deleted on {new Date(item.deletedAt).toLocaleDateString()}
                          </span>
                        </div>
                        <button
                          type="button"
                          disabled={restoringArticleName === item.name}
                          onClick={async () => {
                            try {
                              setRestoringArticleName(item.name);
                              await restoreArticle(item.displayName || item.name);
                            } catch (err) {
                              console.error('Error restoring article:', err);
                            } finally {
                              setRestoringArticleName(null);
                            }
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-bold text-blue-700 hover:bg-blue-100 transition cursor-pointer disabled:opacity-50"
                        >
                          <RotateCcw className="h-3.5 w-3.5 text-blue-600" />
                          <span>{restoringArticleName === item.name ? 'Restoring...' : 'Restore'}</span>
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      ) : activeTab === 'OUT' ? (
        /* ================= STOCK OUT DELIVERIES REPORT ================= */
        <div className="rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden">
          <div className="border-b border-slate-200 bg-purple-50/70 p-4 sm:px-6 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-purple-600" />
              <div>
                <h2 className="text-sm font-black text-slate-800 uppercase tracking-wider">
                  Stock OUT Deliveries &amp; Dispatches
                </h2>
                <p className="text-[11px] text-slate-500">
                  View Stock OUT by Articles &rarr; Size breakdown or by Customer Shipments
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-1 rounded-xl bg-white border border-purple-200 p-1">
                <button
                  type="button"
                  onClick={() => setStockOutSubView('articles')}
                  className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                    stockOutSubView === 'articles'
                      ? 'bg-purple-600 text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  By Articles
                </button>
                <button
                  type="button"
                  onClick={() => setStockOutSubView('shipments')}
                  className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                    stockOutSubView === 'shipments'
                      ? 'bg-purple-600 text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  By Shipments
                </button>
              </div>
              <button
                type="button"
                onClick={handleOpenBulkDelivery}
                title="Add Stock OUT"
                aria-label="Add Stock OUT"
                className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-blue-600 hover:bg-blue-700 text-white shadow-xs transition cursor-pointer"
              >
                <Plus className="w-4 h-4" />
              </button>
              <span className="rounded-full bg-white border border-purple-200 px-3 py-1 font-mono text-xs font-bold text-purple-700">
                {(() => {
                  const netShipOut = groupedDeliveries.reduce((s, g) => s + (g.entryType === 'return_inward' ? -g.totalPairs : g.totalPairs), 0);
                  return netShipOut < 0
                    ? `${filteredGroupedDeliveries.length} Shipments • +${Math.abs(netShipOut).toLocaleString()} Pairs (Net Return)`
                    : `${filteredGroupedDeliveries.length} Shipments • ${netShipOut.toLocaleString()} Pairs Out`;
                })()}
              </span>
              {canDeleteRecords && stockOutSubView === 'shipments' && (
                <button
                  type="button"
                  onClick={() => setIsClearAllStockOutOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 hover:bg-rose-600 hover:text-white px-3 py-1.5 text-xs font-bold text-rose-700 transition cursor-pointer"
                  title="Remove all old/stale Stock Out records permanently"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Clear All Stock Out Data</span>
                </button>
              )}
            </div>
          </div>

          {stockOutSubView === 'articles' ? (
            selectedOutArticle ? (
              (() => {
                const outSizes = getArticleSizeBreakdown(selectedOutArticle).filter(
                  s => (s.netCustomerOut ?? s.totalOut) !== 0
                );
                const outEntries = getStockOutHistory(selectedOutArticle);
                const totalOutForArt = outEntries.reduce((s, e) => s + (Number(e.quantity) || 0), 0);
                const normSz = (s?: string) => normalizeStockSize(s);

                return (
                  <div className="p-4 sm:p-6 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedOutArticle(null);
                            setExpandedOutSizeKey(null);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          <ArrowLeft className="h-3.5 w-3.5" />
                          <span>All OUT Articles</span>
                        </button>
                        <h3 className="text-base font-black text-slate-900">
                          {selectedOutArticle} &mdash; Size-Wise Stock OUT
                        </h3>
                      </div>
                      <span className={`rounded-full border px-3 py-1 font-mono text-xs font-black ${
                        totalOutForArt < 0
                          ? 'bg-emerald-100 border-emerald-200 text-emerald-900'
                          : 'bg-purple-100 border-purple-200 text-purple-900'
                      }`}>
                        {totalOutForArt < 0
                          ? `Net Return: +${Math.abs(totalOutForArt).toLocaleString()} Pairs`
                          : `Total OUT: ${totalOutForArt.toLocaleString()} Pairs`}
                      </span>
                    </div>

                    <DragScrollDiv className="overflow-x-auto rounded-xl border border-slate-200">
                      <table className="w-full min-w-[680px] text-left text-xs">
                        <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-600">
                          <tr>
                            <th className="px-4 py-3">Size</th>
                            <th className="px-4 py-3 text-right">Total OUT</th>
                            <th className="px-4 py-3 text-center">Deliveries Count</th>
                            <th className="px-4 py-3">Last Dispatch</th>
                            <th className="px-4 py-3 text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {outSizes.length === 0 ? (
                            <tr>
                              <td colSpan={5} className="py-8 text-center text-slate-400">
                                No Size-Wise OUT dispatches found for {selectedOutArticle}.
                              </td>
                            </tr>
                          ) : (
                            outSizes.map(sz => {
                              const szEntries = outEntries.filter(e => normSz(e.size) === normSz(sz.size));
                              const lastDate = szEntries[0]?.date || '';
                              const isExpanded = expandedOutSizeKey === sz.size;
                              const netSzOut = sz.netCustomerOut ?? sz.totalOut;
                              return (
                                <React.Fragment key={sz.size}>
                                  <tr
                                    onClick={() => setExpandedOutSizeKey(prev => (prev === sz.size ? null : sz.size))}
                                    className={`cursor-pointer transition ${isExpanded ? 'bg-purple-50/70' : 'hover:bg-purple-50/40'}`}
                                  >
                                    <td className="px-4 py-3 font-mono font-black text-slate-900">
                                      <span className="inline-flex items-center gap-1.5">
                                        {isExpanded ? <ChevronUp className="h-3.5 w-3.5 text-purple-700" /> : <ChevronDown className="h-3.5 w-3.5 text-slate-400" />}
                                        <span>Size {sz.size}</span>
                                      </span>
                                    </td>
                                    <td className={`px-4 py-3 text-right font-mono font-black ${netSzOut < 0 ? 'text-emerald-700' : 'text-purple-800'}`}>
                                      {netSzOut < 0
                                        ? `+${Math.abs(netSzOut).toLocaleString()} Pairs (Return)`
                                        : netSzOut === 0
                                          ? '0 Pairs'
                                          : `-${netSzOut.toLocaleString()} Pairs`}
                                    </td>
                                    <td className="px-4 py-3 text-center font-mono font-bold text-slate-700">
                                      {szEntries.length}
                                    </td>
                                    <td className="px-4 py-3 font-mono text-slate-600">
                                      {lastDate ? formatDate(lastDate) : '—'}
                                    </td>
                                    <td className="px-4 py-3 text-right">
                                      <span className="inline-flex items-center gap-1 rounded-lg bg-purple-50 border border-purple-200 px-2.5 py-1 text-[11px] font-bold text-purple-700">
                                        {isExpanded ? 'Hide Dispatch History' : 'Dispatch History'}
                                      </span>
                                    </td>
                                  </tr>
                                  {isExpanded && (
                                    <tr className="bg-slate-50/90">
                                      <td colSpan={5} className="p-4 border-b border-purple-200">
                                        <DragScrollDiv className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
                                          <table className="w-full min-w-[680px] text-left text-xs">
                                            <thead className="border-b border-slate-200 bg-purple-50/70 text-[10px] font-bold uppercase tracking-wider text-purple-900">
                                              <tr>
                                                <th className="px-3.5 py-2.5">Date</th>
                                                <th className="px-3.5 py-2.5">Customer</th>
                                                <th className="px-3.5 py-2.5">Order No</th>
                                                <th className="px-3.5 py-2.5">Ref / Gate Pass</th>
                                                <th className="px-3.5 py-2.5 text-right">Qty</th>
                                                <th className="px-3.5 py-2.5 text-center">Actions</th>
                                              </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-100">
                                              {szEntries.length === 0 ? (
                                                <tr>
                                                  <td colSpan={6} className="py-6 text-center text-slate-400">No dispatches for Size {sz.size}.</td>
                                                </tr>
                                              ) : (
                                                szEntries.map(entry => {
                                                  const raw = deliveryHistory.find(d => d.id === entry.id);
                                                  const isRetEntry = entry.quantity < 0 || entry.entryType === 'return_inward' || isReturnInwardEntry(raw);
                                                  return (
                                                    <tr key={entry.id} className="hover:bg-slate-50">
                                                      <td className="px-3.5 py-2.5 font-mono text-slate-800">{formatDate(entry.date)}</td>
                                                      <td className="px-3.5 py-2.5 font-bold text-slate-900">{entry.customerName || 'Direct Dispatch'}</td>
                                                      <td className="px-3.5 py-2.5 font-mono text-blue-700 font-bold">
                                                        {entry.orderNo && entry.orderNo !== '-' ? `#${entry.orderNo}` : 'Direct'}
                                                      </td>
                                                      <td className="px-3.5 py-2.5 font-mono text-slate-500">
                                                        {raw?.returnNo || raw?.gatePassNo || raw?.billNo || (raw as any)?.referenceNo || '—'}
                                                      </td>
                                                      <td className={`px-3.5 py-2.5 text-right font-mono font-black ${isRetEntry ? 'text-emerald-700' : 'text-rose-700'}`}>
                                                        {isRetEntry
                                                          ? `${Math.abs(entry.quantity).toLocaleString()} Pairs (Return)`
                                                          : `-${Math.abs(entry.quantity).toLocaleString()} Pairs`}
                                                      </td>
                                                      <td className="px-3.5 py-2.5 text-center">
                                                        <div className="inline-flex items-center gap-1.5">
                                                          <button
                                                            type="button"
                                                            onClick={() => {
                                                              const resolvedOrderId = (entry.rawEntry as any)?.orderId || raw?.orderId || '';
                                                              setEditingDelivery({
                                                                id: entry.id,
                                                                customerName: entry.customerName || 'Customer',
                                                                orderId: resolvedOrderId,
                                                                orderNo: entry.orderNo || raw?.orderNo || '',
                                                                referenceNo: (raw as any)?.referenceNo || '',
                                                                date: entry.date,
                                                                article: selectedOutArticle,
                                                                size: entry.size || sz.size,
                                                                quantity: entry.quantity,
                                                                rawDelivery: raw
                                                              });
                                                              setEditDeliveryForm({
                                                                customerName: entry.customerName || 'Customer',
                                                                orderId: resolvedOrderId,
                                                                date: entry.date,
                                                                article: selectedOutArticle,
                                                                size: entry.size || sz.size,
                                                                quantity: String(entry.quantity)
                                                              });
                                                            }}
                                                            className="p-1.5 rounded-lg text-amber-600 hover:bg-amber-50 cursor-pointer"
                                                            title="Edit Stock OUT"
                                                          >
                                                            <Pencil className="w-3.5 h-3.5" />
                                                          </button>
                                                          {canDeleteRecords && (
                                                            <button
                                                              type="button"
                                                              onClick={() => {
                                                                setDeletingItem({
                                                                  type: 'OUT',
                                                                  id: entry.id,
                                                                  quantity: entry.quantity,
                                                                  label: `OUT (${entry.quantity} pairs · Size ${entry.size || sz.size})`,
                                                                  date: entry.date,
                                                                  customerName: entry.customerName,
                                                                  article: selectedOutArticle,
                                                                  size: entry.size || sz.size
                                                                });
                                                              }}
                                                              className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                                                              title="Delete Stock OUT"
                                                            >
                                                              <Trash2 className="w-3.5 h-3.5" />
                                                            </button>
                                                          )}
                                                        </div>
                                                      </td>
                                                    </tr>
                                                  );
                                                })
                                              )}
                                            </tbody>
                                          </table>
                                        </DragScrollDiv>
                                      </td>
                                    </tr>
                                  )}
                                </React.Fragment>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </DragScrollDiv>
                  </div>
                );
              })()
            ) : (
              <div className="divide-y divide-slate-100">
                {stockOutArticlesSummary.length === 0 ? (
                  <div className="p-12 text-center text-slate-400">
                    <Truck className="mx-auto mb-2 h-10 w-10 opacity-30 text-purple-600" />
                    <p className="text-sm font-semibold text-slate-600">No Stock OUT articles found</p>
                    <p className="mt-1 text-xs text-slate-400">
                      Click [+ Add Stock OUT] to record a customer dispatch.
                    </p>
                  </div>
                ) : (
                  stockOutArticlesSummary.map((art, idx) => (
                    <div
                      key={art.articleName}
                      onClick={() => {
                        setSelectedOutArticle(art.articleName);
                        setExpandedOutSizeKey(null);
                      }}
                      className="flex items-center justify-between p-4 sm:px-6 hover:bg-purple-50/40 transition cursor-pointer group"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-purple-200 bg-purple-50 font-mono text-xs font-black text-purple-700 group-hover:bg-purple-600 group-hover:text-white transition-colors">
                          {idx + 1}
                        </div>
                        <div className="min-w-0">
                          <h3 className="font-bold text-slate-900 text-sm sm:text-base group-hover:text-purple-700 truncate">
                            {art.articleName}
                          </h3>
                          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-mono font-semibold text-slate-700">
                              Sizes: {Array.from(art.sizes).join(', ') || 'Standard'}
                            </span>
                            <span>&bull;</span>
                            <span>{art.deliveriesCount} Delivery {art.deliveriesCount === 1 ? 'Entry' : 'Entries'}</span>
                            {art.lastDispatchDate && (
                              <>
                                <span>&bull;</span>
                                <span className="font-mono">Last: {formatDate(art.lastDispatchDate)}</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <div className="text-right">
                          <span className={`text-[10px] font-bold uppercase block ${
                            art.totalOut < 0 ? 'text-emerald-700' : 'text-purple-700'
                          }`}>
                            {art.totalOut < 0 ? 'Net Return' : 'Total OUT'}
                          </span>
                          <span className={`font-mono text-base font-black ${
                            art.totalOut < 0 ? 'text-emerald-800' : 'text-purple-900'
                          }`}>
                            {art.totalOut < 0
                              ? `+${Math.abs(art.totalOut).toLocaleString()} Pairs (Return)`
                              : art.totalOut === 0
                                ? '0 Pairs'
                                : `-${art.totalOut.toLocaleString()} Pairs`}
                          </span>
                        </div>
                        <span className="inline-flex items-center gap-1 rounded-lg bg-purple-50 border border-purple-200 px-2.5 py-1 text-xs font-bold text-purple-700 group-hover:bg-purple-600 group-hover:text-white transition">
                          <span>Sizes</span>
                          <ChevronRight className="h-3.5 w-3.5" />
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )
          ) : (
          <div className="divide-y divide-slate-100">
            {filteredGroupedDeliveries.length > 0 && (() => {
              const allIds = filteredGroupedDeliveries.map(d => d.id);
              const activeSelected = selectedDeliveryGroupIds.filter(id => allIds.includes(id));
              return (
                <div className="px-4 sm:px-6 py-2.5 bg-white">
                  <BulkDeleteBar
                    selectedCount={activeSelected.length}
                    totalCount={allIds.length}
                    itemLabel="deliveries"
                    onToggleSelectAll={() =>
                      setSelectedDeliveryGroupIds(
                        activeSelected.length === allIds.length && allIds.length > 0 ? [] : allIds
                      )
                    }
                    onClearSelection={() => setSelectedDeliveryGroupIds([])}
                    onDeleteSelected={() => setIsBulkDeliveryGroupDeleteOpen(true)}
                  />
                </div>
              );
            })()}
            {filteredGroupedDeliveries.length === 0 ? (
              <div className="p-12 text-center text-slate-400">
                <Truck className="mx-auto mb-2 h-10 w-10 opacity-30 text-purple-600" />
                <p className="text-sm font-semibold text-slate-600">No stock deliveries recorded</p>
                <p className="mt-1 text-xs text-slate-400">
                  {searchQuery
                    ? `No deliveries matching "${searchQuery}".`
                    : 'Click [+ New Delivery / Deliver Stock] on top to dispatch stock to customers.'}
                </p>
              </div>
            ) : (
              filteredGroupedDeliveries.map((delivery) => {
                const isExpanded = expandedDeliveries.has(delivery.id);
                return (
                  <div key={delivery.id} className="transition-colors hover:bg-slate-50/60">
                    {/* Header Row for Delivery */}
                    <div
                      onClick={() => toggleDeliveryExpand(delivery.id)}
                      className="flex flex-col sm:flex-row sm:items-center justify-between p-4 sm:px-6 gap-3 cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <input
                          type="checkbox"
                          checked={selectedDeliveryGroupIds.includes(delivery.id)}
                          onChange={e => {
                            e.stopPropagation();
                            setSelectedDeliveryGroupIds(prev =>
                              prev.includes(delivery.id) ? prev.filter(id => id !== delivery.id) : [...prev, delivery.id]
                            );
                          }}
                          onClick={e => e.stopPropagation()}
                          className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer shrink-0"
                          aria-label={`Select delivery ${delivery.customerName}`}
                        />
                        <button
                          type="button"
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-200 transition"
                          title={isExpanded ? 'Collapse articles' : 'Expand articles'}
                        >
                          {isExpanded ? (
                            <ChevronUp className="h-4 w-4" />
                          ) : (
                            <ChevronDown className="h-4 w-4" />
                          )}
                        </button>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-slate-900 text-sm sm:text-base">
                              {delivery.customerName}
                            </span>
                            {delivery.entryType === 'return_inward' && (
                              <span className="rounded-md bg-emerald-600 px-2 py-0.5 text-[10px] font-black uppercase text-white">
                                RETURN INWARD
                              </span>
                            )}
                            {delivery.referenceNo && delivery.referenceNo !== '—' && (
                              <span className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-bold border ${delivery.entryType === 'return_inward' ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-purple-50 text-purple-700 border-purple-200'}`}>
                                {delivery.referenceNo}
                              </span>
                            )}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-2.5 text-xs text-slate-500">
                            <span className="inline-flex items-center gap-1 font-mono">
                              <Calendar className="h-3 w-3 text-slate-400" />
                              {formatDate(delivery.date)}
                            </span>
                            <span className="text-slate-300">·</span>
                            <span className="font-semibold text-slate-700">
                              {delivery.items.length} Article{delivery.items.length === 1 ? '' : 's'}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between sm:justify-end gap-3 shrink-0 pl-11 sm:pl-0">
                        <div className="text-left sm:text-right mr-1">
                          <span className={`text-[10px] uppercase tracking-wider font-bold block ${delivery.entryType === 'return_inward' ? 'text-emerald-700' : 'text-purple-700'}`}>
                            {delivery.entryType === 'return_inward' ? 'Returned Quantity' : 'Delivered Quantity'}
                          </span>
                          <span className={`font-mono text-base sm:text-lg font-black ${delivery.entryType === 'return_inward' ? 'text-emerald-700' : 'text-purple-900'}`}>
                            {delivery.totalPairs.toLocaleString()} <span className={`text-xs font-normal ${delivery.entryType === 'return_inward' ? 'text-emerald-600' : 'text-purple-700'}`}>Pairs</span>
                          </span>
                        </div>
                        {/* 3 Action Buttons requested: [ View Items ], [ Edit ], [ Delete ] */}
                        <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => toggleDeliveryExpand(delivery.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-purple-200 bg-purple-50 hover:bg-purple-100 px-3 py-1.5 text-xs font-bold text-purple-700 transition cursor-pointer"
                          >
                            <span>{isExpanded ? 'Hide Items ↑' : 'View Items ↓'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenEditDelivery(delivery)}
                            className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-500 hover:bg-amber-600 px-3 py-1.5 text-xs font-bold text-white shadow-2xs transition cursor-pointer"
                            title="Edit Delivery"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>Edit</span>
                          </button>
                          {canDeleteRecords && (
                            <button
                              type="button"
                              onClick={() => handleOpenDeleteDelivery(delivery)}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-rose-600 hover:bg-rose-700 px-3 py-1.5 text-xs font-bold text-white shadow-2xs transition cursor-pointer"
                              title="Delete Delivery"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Delete</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Expandable Articles Table */}
                    {isExpanded && (
                      <div className="bg-slate-50/80 px-4 sm:px-12 py-3 border-t border-slate-100">
                        <DragScrollDiv className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                          <table className="w-full text-left text-xs">
                            <thead className="border-b border-slate-200 bg-slate-100/70 text-[10px] font-bold uppercase tracking-wider text-slate-600">
                              <tr>
                                <th className="px-4 py-2.5">#</th>
                                <th className="px-4 py-2.5">ARTICLE NAME</th>
                                <th className="px-4 py-2.5">SIZE</th>
                                <th className="px-4 py-2.5 text-right">DISPATCHED QTY</th>
                                <th className="px-4 py-2.5">ORDER REFERENCE</th>
                                <th className="px-4 py-2.5 text-center">ACTION</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                              {delivery.items.map((item, i) => (
                                <tr key={item.id || `${item.article}-${i}`} className="hover:bg-slate-50/60">
                                  <td className="px-4 py-2.5 font-mono text-slate-400">{i + 1}</td>
                                  <td className="px-4 py-2.5 font-bold text-slate-900">{item.article}</td>
                                  <td className="px-4 py-2.5 text-slate-600 font-mono text-[11px]">{item.size || 'Standard'}</td>
                                  <td className="px-4 py-2.5 text-right font-mono font-bold text-purple-700">
                                    {item.quantity.toLocaleString()} Pairs
                                  </td>
                                  <td className="px-4 py-2.5 text-slate-500 font-mono text-[11px]">
                                    {item.orderNo ? `Order #${item.orderNo}` : (delivery.referenceNo || 'Direct Dispatch')}
                                  </td>
                                  <td className="px-4 py-2.5 text-center">
                                    <div className="flex items-center justify-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleSelectArticle(item.article);
                                        }}
                                        className="inline-flex items-center gap-1 rounded-md bg-blue-50 hover:bg-blue-100 px-2 py-1 text-[11px] font-bold text-blue-700 transition cursor-pointer"
                                        title="View Article Ledger"
                                      >
                                        <span>Ledger &rarr;</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleOpenEditItemDelivery(item, delivery);
                                        }}
                                        className="p-1 rounded text-amber-600 hover:bg-amber-50 transition cursor-pointer"
                                        title="Edit this item"
                                      >
                                        <Pencil className="w-3.5 h-3.5" />
                                      </button>
                                      {canDeleteRecords && (
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            handleOpenDeleteItemDelivery(item, delivery);
                                          }}
                                          className="p-1 rounded text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                                          title="Delete this item"
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      )}
                                    </div>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </DragScrollDiv>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
          )}
        </div>
      ) : (
        /* ================= EXTRA CUTTING REPORT (TRANSFERS) ================= */
        <div className="rounded-2xl border border-emerald-200 bg-white shadow-xs overflow-hidden">
          <div className="border-b border-emerald-200 bg-emerald-50/70 p-4 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" />
              <div>
                <h2 className="text-sm font-black text-slate-800 uppercase tracking-wider">
                  Extra Cutting Report
                </h2>
                <p className="text-[11px] text-slate-500">
                  All extra cutting transfers between orders &mdash; tracked without duplicating physical Stock IN
                </p>
              </div>
            </div>
            <span className="rounded-full bg-white border border-emerald-200 px-3 py-1 font-mono text-xs font-bold text-emerald-700">
              {extraCuttingTransfers.length} Transfers &bull;{' '}
              {extraCuttingTransfers.reduce((s, t) => s + (Number(t.qty) || 0), 0).toLocaleString()} Pairs Transferred
            </span>
          </div>

          {(() => {
            const q = searchQuery.trim().toLowerCase();
            const filteredTransfers = [...extraCuttingTransfers]
              .filter(t => {
                if (!q) return true;
                return (
                  t.article.toLowerCase().includes(q) ||
                  t.sourceOrderNo.toLowerCase().includes(q) ||
                  t.targetOrderNo.toLowerCase().includes(q) ||
                  (t.sourceCustomerName || '').toLowerCase().includes(q) ||
                  (t.targetCustomerName || '').toLowerCase().includes(q) ||
                  (t.logMessage || '').toLowerCase().includes(q)
                );
              })
              .sort((a, b) => (b.date || b.createdAt).localeCompare(a.date || a.createdAt));

            return filteredTransfers.length === 0 ? (
              <div className="p-12 text-center text-slate-400">
                <ArrowRightLeft className="mx-auto mb-2 h-10 w-10 opacity-30 text-emerald-600" />
                <p className="text-sm font-semibold text-slate-600">No extra cutting transfers recorded</p>
                <p className="mt-1 text-xs text-slate-400">
                  {searchQuery
                    ? `No extra transfers matching "${searchQuery}".`
                    : 'Use "Transfer Extra To New Order" inside Customer Order Detail to transfer extra pairs.'}
                </p>
              </div>
            ) : (
              <DragScrollDiv className="overflow-x-auto">
                <table className="w-full min-w-[820px] text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-600">
                    <tr>
                      <th className="px-4 py-3">Date</th>
                      <th className="px-4 py-3">From Order</th>
                      <th className="px-4 py-3">To Order</th>
                      <th className="px-4 py-3">Target Customer</th>
                      <th className="px-4 py-3">Article</th>
                      <th className="px-4 py-3">Size</th>
                      <th className="px-4 py-3 text-right">Qty</th>
                      <th className="px-4 py-3">Description</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredTransfers.map(t => (
                      <tr key={t.id} className="hover:bg-emerald-50/40 transition">
                        <td className="px-4 py-3 font-mono font-bold text-slate-800 whitespace-nowrap">
                          {formatDate(t.date)}
                        </td>
                        <td className="px-4 py-3 font-mono font-bold text-slate-700 whitespace-nowrap">
                          {t.sourceOrderNo}
                        </td>
                        <td className="px-4 py-3 font-mono font-bold text-emerald-700 whitespace-nowrap">
                          {t.targetOrderNo}
                          {t.targetIsNewOrder && (
                            <span className="ml-1.5 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-black text-emerald-800">
                              NEW
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 font-semibold text-slate-900">
                          {t.targetCustomerName || '-'}
                        </td>
                        <td className="px-4 py-3 font-bold text-slate-900">
                          {t.article}
                        </td>
                        <td className="px-4 py-3 font-mono text-slate-700">
                          Size {t.size}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-black text-emerald-700 whitespace-nowrap">
                          {t.qty.toLocaleString()} Pairs
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          Extra Cutting Transferred - {t.date} - From {t.sourceOrderNo} To {t.targetOrderNo} - Article {t.article} - Size {t.size} - Qty {t.qty}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </DragScrollDiv>
            );
          })()}
        </div>
      )}

      {/* Deliver Modal (Opened from Deliver button in front of each Article in list) */}
      {deliverTarget && (
        <div 
          onClick={(e) => {
            if (e.target === e.currentTarget) setDeliverTarget(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs overflow-y-auto"
        >
          <div 
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl animate-in fade-in zoom-in-95 duration-150 my-auto max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-lg font-black text-blue-900 flex items-center gap-2">
                  <Truck className="h-5 w-5 text-blue-600" />
                  <span>Deliver Stock to Order</span>
                </h3>
                <p className="text-xs text-slate-500 font-medium mt-0.5">
                  Deliver <span className="font-bold text-blue-700">{deliverTarget.articleName}</span> against customer order
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDeliverTarget(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 cursor-pointer"
                title="Close / Back (Esc)"
                aria-label="Close / Back"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmDelivery} className="mt-4 space-y-3.5">
              {/* Article fixed - not editable */}
              <div>
                <label className="text-xs font-bold uppercase tracking-wider text-slate-600">Selected Article</label>
                <div className="mt-1 flex items-center justify-between rounded-xl border border-blue-200 bg-blue-50/70 p-3">
                  <span className="font-black text-slate-900 text-sm">{deliverTarget.articleName}</span>
                  <span className="text-xs font-bold text-blue-800 bg-white px-2.5 py-1 rounded-md border border-blue-200 shadow-2xs font-mono">
                    Stock: {deliverTarget.availableStock.toLocaleString()} Pairs
                  </span>
                </div>
              </div>

              {/* Select Customer Order */}
              <div>
                <label className="text-xs font-bold text-slate-700">Select Customer Order *</label>
                <select
                  required
                  value={deliverOrderId}
                  onChange={e => setDeliverOrderId(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white p-2.5 text-xs font-medium focus:border-blue-500 focus:outline-none"
                >
                  <option value="" disabled>-- Select Customer Order --</option>
                  {orders.map(o => (
                    <option key={o.id} value={o.id}>
                      Order #{o.orderNo} - {o.customerName} (Total: {Number(o.totalPairs || 0).toLocaleString()} pairs)
                    </option>
                  ))}
                </select>
              </div>

              {/* Date and Pairs to Deliver */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-slate-700">Date *</label>
                  <input
                    type="date"
                    required
                    value={deliverDate}
                    onChange={e => setDeliverDate(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 p-2.5 text-xs focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700">Pairs to Deliver *</label>
                  <input
                    type="number"
                    required
                    min="1"
                    placeholder="e.g. 200"
                    value={deliverQty}
                    onFocus={e => e.target.select()}
                    onChange={e => setDeliverQty(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 p-2.5 text-xs font-mono font-bold focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              {/* Available Stock Indicator */}
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 font-medium">
                Available <span className="font-bold">{deliverTarget.articleName}</span> Stock: <span className="font-mono font-bold text-amber-800">{deliverTarget.availableStock.toLocaleString()} Pairs</span>
              </div>

              {/* Action Buttons */}
              <div className="mt-5 flex justify-end gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setDeliverTarget(null)}
                  className="flex items-center gap-1 rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Cancel / Back
                </button>
                <button
                  type="submit"
                  disabled={isSavingDeliver || isSaveLocked}
                  className="rounded-xl bg-blue-600 hover:bg-blue-700 px-5 py-2 text-xs font-bold text-white shadow-md shadow-blue-600/25 transition active:scale-95 disabled:opacity-50 cursor-pointer"
                >
                  {(isSavingDeliver || isSaveLocked) ? 'Saving...' : 'Confirm Delivery'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 1: DELIVER STOCK (Deliver Stock / Bulk Delivery with Add Items Flow)  */}
      {/* ========================================================================= */}
      {isBulkDeliveryOpen && (
        <div 
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsBulkDeliveryOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs overflow-y-auto"
        >
          <div 
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-4xl rounded-2xl bg-white p-6 shadow-2xl animate-in fade-in zoom-in-95 duration-150 my-auto max-h-[92vh] flex flex-col"
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 shrink-0">
              <div className="flex items-center gap-3">
                <div className="rounded-xl bg-blue-100 p-2 text-blue-700">
                  <Truck className="h-6 w-6" />
                </div>
                <div>
                  <h3 className="text-lg font-black text-slate-900">
                    Deliver Stock
                  </h3>
                  <p className="text-xs text-slate-500 font-medium">
                    Dispatch finished goods inventory to customer orders or generate delivery challan
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsBulkDeliveryOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer transition"
                title="Close / Back (Esc)"
                aria-label="Close / Back"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Modal Form */}
            <form onSubmit={handleSaveBulkDelivery} className="mt-4 flex-1 flex flex-col min-h-0 space-y-4">
              {/* Customer & Shipment Details Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3.5 shrink-0 bg-slate-50 p-4 rounded-xl border border-slate-200">
                {/* 1. Bill Number (Auto) */}
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    Bill Number
                  </label>
                  <input
                    type="text"
                    value={bulkBillNo}
                    onChange={e => setBulkBillNo(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white p-2 text-xs font-mono font-bold text-blue-900 focus:border-blue-500 focus:outline-none"
                    placeholder="e.g. Bill No. 19"
                  />
                </div>

                {/* 2. Delivery Date */}
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={bulkDeliveryDate}
                    onChange={e => setBulkDeliveryDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white p-2 text-xs focus:border-blue-500 focus:outline-none"
                  />
                </div>

                {/* 3. Customer / Company Selection */}
                <div className="sm:col-span-1">
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    Party / Customer *
                  </label>
                  <div className="flex items-center gap-2 mb-1.5 text-[11px] font-semibold text-slate-600">
                    <label className="inline-flex items-center gap-1 cursor-pointer">
                      <input
                        type="radio"
                        name="customerType"
                        checked={bulkCustomerType === 'existing'}
                        onChange={() => setBulkCustomerType('existing')}
                        className="text-blue-600"
                      />
                      <span>From Order</span>
                    </label>
                    <label className="inline-flex items-center gap-1 cursor-pointer">
                      <input
                        type="radio"
                        name="customerType"
                        checked={bulkCustomerType === 'new'}
                        onChange={() => setBulkCustomerType('new')}
                        className="text-blue-600"
                      />
                      <span>Direct Factory</span>
                    </label>
                  </div>
                  {bulkCustomerType === 'existing' ? (
                    <select
                      value={bulkSelectedOrderId}
                      onChange={e => {
                        setBulkSelectedOrderId(e.target.value);
                        const ord = orders.find(o => o.id === e.target.value);
                        if (ord) setBulkCustomerName(ord.customerName || '');
                      }}
                      className="w-full rounded-xl border border-slate-300 bg-white p-2 text-xs font-medium focus:border-blue-500 focus:outline-none"
                    >
                      <option value="">-- Select Customer Order --</option>
                      {orders.map(o => (
                        <option key={o.id} value={o.id}>
                          Order #{o.orderNo} - {o.customerName}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      required
                      placeholder="e.g. BESTWAY, Abdullah Sports, BARLAS"
                      value={bulkCustomerName}
                      onChange={e => setBulkCustomerName(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white p-2 text-xs focus:border-blue-500 focus:outline-none"
                    />
                  )}
                </div>

                {/* 4. Reference / Bilty No */}
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    Transport Receipt / Reference No.
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. BL-1092, Challan 42"
                    value={bulkReferenceNo}
                    onChange={e => setBulkReferenceNo(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white p-2 text-xs focus:border-blue-500 focus:outline-none font-mono"
                  />
                </div>
              </div>

              {/* Items Section: [+ Add Item] and Selected Items Table */}
              <div className="flex-1 flex flex-col min-h-0">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
                    Articles to Deliver
                  </span>
                  {deliveredItems.length > 0 && (
                    <button
                      type="button"
                      onClick={handleOpenDeliverItemPicker}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800 transition cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>+ Add More Items</span>
                    </button>
                  )}
                </div>

                {deliveredItems.length === 0 ? (
                  <div className="flex-1 flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-200 bg-slate-50/60 p-8 text-center min-h-[180px]">
                    <div className="rounded-full bg-blue-50 p-3 text-blue-600 mb-2">
                      <Boxes className="h-8 w-8" />
                    </div>
                    <p className="text-sm font-bold text-slate-700">
                      No articles selected for delivery yet
                    </p>
                    <p className="text-xs text-slate-500 mt-1 mb-4 max-w-sm">
                      Click "+ Add Item" below to browse available articles from stock, select quantities, and optional rates.
                    </p>
                    <button
                      type="button"
                      onClick={handleOpenDeliverItemPicker}
                      className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-5 py-2.5 text-xs font-bold text-white shadow-md shadow-emerald-600/20 transition active:scale-95 cursor-pointer"
                    >
                      <Plus className="h-4 w-4" />
                      <span>+ Add Item</span>
                    </button>
                  </div>
                ) : (
                  <div className="flex-1 flex flex-col min-h-0 overflow-hidden rounded-xl border border-slate-200">
                    <div className="flex-1 overflow-y-auto">
                      <table className="w-full text-left text-xs min-w-[600px]">
                        <thead className="sticky top-0 bg-slate-100 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-600">
                          <tr>
                            <th className="px-3.5 py-2.5">ITEM / ARTICLE</th>
                            <th className="px-3 py-2.5 text-right font-mono">QTY</th>
                            <th className="px-3 py-2.5 text-right font-mono">RATE</th>
                            <th className="px-3 py-2.5 text-right font-mono">AMOUNT</th>
                            <th className="px-3 py-2.5 text-center w-16">ACTION</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                          {deliveredItems.map((item) => (
                            <tr key={item.articleName} className="hover:bg-slate-50/80 transition">
                              <td className="px-3.5 py-3">
                                <div className="font-bold text-slate-900">{item.articleName}</div>
                                <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                                  Size: {item.size} &bull; Available: {item.availableStock.toLocaleString()} Pairs
                                  {item.detail && <span className="ml-2 font-normal text-slate-600 italic">({item.detail})</span>}
                                </div>
                              </td>
                              <td className="px-3 py-3 text-right font-mono font-bold text-slate-900">
                                {item.qty.toLocaleString()} <span className="text-[10px] text-slate-500 font-normal">Pairs</span>
                              </td>
                              <td className="px-3 py-3 text-right font-mono text-slate-600">
                                {item.rate > 0 ? `Rs. ${item.rate.toLocaleString()}` : '—'}
                              </td>
                              <td className="px-3 py-3 text-right font-mono font-bold text-blue-900">
                                {item.amount > 0 ? `Rs. ${item.amount.toLocaleString()}` : '—'}
                              </td>
                              <td className="px-3 py-3 text-center">
                                <button
                                  type="button"
                                  onClick={() => handleRemoveDeliveredItem(item.articleName)}
                                  className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                                  title="Remove Article"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>

              {/* Bottom Summary Bar and Actions */}
              <div className="shrink-0 flex flex-col sm:flex-row items-center justify-between gap-3 pt-3 border-t border-slate-200 bg-slate-50 p-4 rounded-xl">
                <div className="flex flex-wrap items-center gap-4 text-xs font-semibold text-slate-700">
                  <span>
                    Total Items: <strong className="text-slate-900 font-mono">{deliveredItems.length}</strong>
                  </span>
                  <span className="text-slate-300">|</span>
                  <span>
                    Total Qty: <strong className="text-blue-700 font-mono text-sm">
                      {deliveredItems.reduce((sum, item) => sum + item.qty, 0).toLocaleString()}
                    </strong> Pairs
                  </span>
                  <span className="text-slate-300">|</span>
                  <span>
                    Total Amount: <strong className="text-emerald-700 font-mono text-sm">
                      Rs. {deliveredItems.reduce((sum, item) => sum + item.amount, 0).toLocaleString()}
                    </strong>
                  </span>
                </div>

                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setIsBulkDeliveryOpen(false)}
                    className="flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Cancel / Back
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingBulkDelivery || isSaveLocked || deliveredItems.length === 0}
                    className="inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 px-5 py-2 text-xs font-bold text-white shadow-md shadow-blue-600/25 transition active:scale-95 disabled:opacity-40 cursor-pointer"
                  >
                    {(isSavingBulkDelivery || isSaveLocked) ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>Saving...</span>
                      </>
                    ) : (
                      <>
                        <Truck className="h-4 w-4" />
                        <span>Deliver / Confirm Delivery</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SUB-MODAL: "ADD ITEMS" FROM STOCK POPUP (Exact flow as requested)          */}
      {/* ========================================================================= */}
      {isDeliverItemPickerOpen && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsDeliverItemPickerOpen(false);
          }}
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs overflow-y-auto"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-3xl rounded-2xl bg-white p-5 sm:p-6 shadow-2xl animate-in fade-in zoom-in-95 duration-150 my-auto max-h-[90vh] flex flex-col"
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 shrink-0">
              <div>
                <h3 className="text-lg font-black text-slate-900">
                  Add Items from Stock
                </h3>
                <p className="text-xs text-slate-500 font-medium">
                  Tick articles to deliver, enter quantity and optional rate or detail notes
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsDeliverItemPickerOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer transition"
                title="Close / Back (Esc)"
                aria-label="Close / Back"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Search Bar + Add New Item Button */}
            <div className="mt-3 shrink-0 flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={pickerSearch}
                  onChange={e => setPickerSearch(e.target.value)}
                  placeholder="Search article e.g. MG, CE, Driver..."
                  className="w-full rounded-xl border border-slate-300 py-2 pl-9 pr-3 text-xs bg-white text-slate-800 focus:border-blue-500 focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => setPickerNewItemOpen(prev => !prev)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-blue-300 bg-blue-50 hover:bg-blue-100 px-3 py-2 text-xs font-bold text-blue-700 transition cursor-pointer whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>+ ADD NEW ITEM</span>
              </button>
            </div>

            {/* Inline Add New Custom Item Form */}
            {pickerNewItemOpen && (
              <div className="mt-2.5 p-3.5 bg-blue-50/70 border border-blue-200 rounded-xl shrink-0 flex flex-wrap items-end gap-2.5">
                <div className="flex-1 min-w-[140px]">
                  <label className="text-[11px] font-bold text-blue-900 block mb-1">Article Name *</label>
                  <input
                    type="text"
                    value={pickerNewItemName}
                    onChange={e => setPickerNewItemName(e.target.value)}
                    placeholder="e.g. Driver Gloves tig short"
                    className="w-full rounded-lg border border-blue-300 bg-white p-1.5 text-xs focus:outline-none"
                  />
                </div>
                <div className="w-24">
                  <label className="text-[11px] font-bold text-blue-900 block mb-1">Size</label>
                  <input
                    type="text"
                    value={pickerNewItemSize}
                    onChange={e => setPickerNewItemSize(e.target.value)}
                    placeholder="e.g. 10"
                    className="w-full rounded-lg border border-blue-300 bg-white p-1.5 text-xs focus:outline-none"
                  />
                </div>
                <div className="w-28">
                  <label className="text-[11px] font-bold text-blue-900 block mb-1">Stock Pairs</label>
                  <input
                    type="number"
                    value={pickerNewItemStock}
                    onFocus={e => e.target.select()}
                    onChange={e => setPickerNewItemStock(e.target.value)}
                    placeholder="Pairs"
                    className="w-full rounded-lg border border-blue-300 bg-white p-1.5 text-xs focus:outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleAddPickerCustomItem}
                  className="rounded-lg bg-blue-600 hover:bg-blue-700 px-3.5 py-1.5 text-xs font-bold text-white transition cursor-pointer"
                >
                  Add to List
                </button>
                <button
                  type="button"
                  onClick={() => setPickerNewItemOpen(false)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100 transition cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}

            {/* Full List of Articles in Stock */}
            <div className="mt-3 flex-1 min-h-0 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100">
              {pickerArticleRows
                .filter(row => {
                  if (!pickerSearch.trim()) return true;
                  const q = pickerSearch.toLowerCase();
                  return row.articleName.toLowerCase().includes(q) || row.size.toLowerCase().includes(q);
                })
                .map(row => {
                  const qVal = Number(row.qty) || 0;
                  const rVal = Number(row.rate) || 0;
                  const rowAmount = qVal * rVal;
                  const isOver = qVal > row.availableStock;

                  return (
                    <div
                      key={row.articleName}
                      className={`p-3.5 transition ${row.selected ? 'bg-blue-50/40' : 'hover:bg-slate-50'}`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <label className="flex items-center gap-3 cursor-pointer flex-1">
                          <input
                            type="checkbox"
                            checked={row.selected}
                            onChange={() => handleTogglePickerRow(row.articleName)}
                            className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                          />
                          <div>
                            <span className="font-bold text-xs text-slate-900 block">
                              {row.articleName}
                            </span>
                            <span className="text-[11px] text-slate-500 font-mono">
                              Size: {row.size}
                            </span>
                          </div>
                        </label>
                        <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold font-mono bg-emerald-100 text-emerald-800">
                          Stock: {row.availableStock.toLocaleString()} Pairs
                        </span>
                      </div>

                      {/* Expand row when ticked with 3 fields: Qty (required), Rate (optional), Detail (optional) */}
                      {row.selected && (
                        <div className="mt-3 pl-7 pt-2.5 border-t border-blue-100 grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end">
                          <div>
                            <label className="text-[10px] font-bold text-slate-700 block mb-1">
                              Qty * <span className="text-slate-400 font-normal">(Stock: {row.availableStock})</span>
                            </label>
                            <input
                              type="number"
                              min="1"
                              value={row.qty}
                              onFocus={e => e.target.select()}
                              onChange={e => handlePickerFieldChange(row.articleName, 'qty', e.target.value)}
                              placeholder="Required"
                              className={`w-full rounded-lg border p-1.5 text-xs font-mono font-bold focus:outline-none ${
                                isOver
                                  ? 'border-amber-500 bg-amber-50 text-amber-800'
                                  : 'border-blue-400 bg-white text-blue-900'
                              }`}
                            />
                            {isOver && (
                              <span className="text-[10px] text-amber-700 font-semibold block mt-0.5">
                                Exceeds physical stock (balance goes minus)
                              </span>
                            )}
                          </div>

                          <div>
                            <label className="text-[10px] font-bold text-slate-700 block mb-1">
                              Rate <span className="text-slate-400 font-normal">(Optional)</span>
                            </label>
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={row.rate}
                              onFocus={e => e.target.select()}
                              onChange={e => handlePickerFieldChange(row.articleName, 'rate', e.target.value)}
                              placeholder="e.g. 235"
                              className="w-full rounded-lg border border-slate-300 bg-white p-1.5 text-xs font-mono focus:border-blue-500 focus:outline-none"
                            />
                          </div>

                          <div>
                            <label className="text-[10px] font-bold text-slate-700 block mb-1">
                              Detail <span className="text-slate-400 font-normal">(Optional)</span>
                            </label>
                            <input
                              type="text"
                              value={row.detail}
                              onChange={e => handlePickerFieldChange(row.articleName, 'detail', e.target.value)}
                              placeholder="e.g. colour, size note"
                              className="w-full rounded-lg border border-slate-300 bg-white p-1.5 text-xs focus:border-blue-500 focus:outline-none"
                            />
                          </div>

                          <div>
                            <span className="text-[10px] font-bold text-slate-500 block mb-1">
                              Amount = Qty &times; Rate
                            </span>
                            <div className="rounded-lg bg-slate-100 p-1.5 text-xs font-mono font-bold text-slate-800 text-right">
                              {rowAmount > 0 ? `Rs. ${rowAmount.toLocaleString()}` : 'Rs. 0'}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
            </div>

            {/* Bottom Total Bar & Done Button */}
            <div className="mt-3 pt-3 border-t border-slate-200 shrink-0 flex flex-col sm:flex-row items-center justify-between gap-3 bg-slate-50 p-3.5 rounded-xl">
              <div className="flex items-center gap-4 text-xs font-semibold text-slate-700">
                <span>
                  Ticked: <strong className="text-slate-900 font-mono">{pickerArticleRows.filter(r => r.selected).length}</strong> Articles
                </span>
                <span className="text-slate-300">|</span>
                <span>
                  Total Qty: <strong className="text-blue-700 font-mono text-sm">
                    {pickerArticleRows
                      .filter(r => r.selected)
                      .reduce((sum, r) => sum + (Number(r.qty) || 0), 0)
                      .toLocaleString()}
                  </strong> Pairs
                </span>
                <span className="text-slate-300">|</span>
                <span>
                  Total Amount: <strong className="text-emerald-700 font-mono text-sm">
                    Rs. {pickerArticleRows
                      .filter(r => r.selected)
                      .reduce((sum, r) => sum + ((Number(r.qty) || 0) * (Number(r.rate) || 0)), 0)
                      .toLocaleString()}
                  </strong>
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsDeliverItemPickerOpen(false)}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Cancel / Back
                </button>
                <button
                  type="button"
                  onClick={handleDonePicker}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-5 py-2 text-xs font-bold text-white shadow-md shadow-emerald-600/25 transition active:scale-95 cursor-pointer"
                >
                  <Check className="h-4 w-4" />
                  <span>Done / Add Selected</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 2: ADD ITEM / NEW STOCK ENTRY (+ Add Item / + New Stock Entry)       */}
      {/* ========================================================================= */}
      {isAddItemModalOpen && (
        <div 
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsAddItemModalOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs overflow-y-auto"
        >
          <div 
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-4xl rounded-2xl bg-white p-6 shadow-2xl animate-in fade-in zoom-in-95 duration-150 my-auto max-h-[92vh] flex flex-col"
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 shrink-0">
              <div className="flex items-center gap-3">
                <div className="rounded-xl bg-emerald-100 p-2 text-emerald-700">
                  <Plus className="h-6 w-6" />
                </div>
                <div>
                  <h3 className="text-lg font-black text-slate-900">
                    Add Items / New Stock Entry (Stock IN)
                  </h3>
                  <p className="text-xs text-slate-500 font-medium">
                    Add physical stock pairs directly into finished goods inventory with rate and sizes
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsAddItemModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer transition"
                title="Close / Back (Esc)"
                aria-label="Close / Back"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Modal Form */}
            <form onSubmit={handleSaveAddItem} className="mt-4 flex-1 flex flex-col min-h-0 space-y-4">
              {/* Receipt Metadata Bar */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 shrink-0 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">Stock IN Date *</label>
                  <input
                    type="date"
                    required
                    value={addItemDate}
                    onChange={e => setAddItemDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white p-2 text-xs focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">Source / Cutting Master</label>
                  <input
                    type="text"
                    value={addItemSource}
                    onChange={e => setAddItemSource(e.target.value)}
                    placeholder="e.g. Factory Workshop, Cutter NAEM"
                    className="w-full rounded-xl border border-slate-300 bg-white p-2 text-xs focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">Bill / Lot Reference</label>
                  <input
                    type="text"
                    value={addItemBillNo}
                    onChange={e => setAddItemBillNo(e.target.value)}
                    placeholder="e.g. LOT-42, Rec-10"
                    className="w-full rounded-xl border border-slate-300 bg-white p-2 text-xs font-mono focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              {/* Search & Add New Article Bar */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 shrink-0">
                <div className="relative flex-1">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="search"
                    value={addItemSearch}
                    onChange={e => setAddItemSearch(e.target.value)}
                    placeholder="Filter articles list..."
                    className="w-full rounded-xl border border-slate-300 py-1.5 pl-9 pr-3 text-xs bg-white text-slate-800 focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                {!isAddingNewCustomArticle ? (
                  <button
                    type="button"
                    onClick={() => setIsAddingNewCustomArticle(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 px-3 py-1.5 text-xs font-bold transition cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>+ Add New Article / Item</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      placeholder="New article name..."
                      value={newCustomArticleInput}
                      onChange={e => setNewCustomArticleInput(e.target.value)}
                      className="rounded-xl border border-emerald-400 px-3 py-1.5 text-xs font-bold focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleAddCustomArticleEntry}
                      className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 text-xs font-bold transition cursor-pointer"
                    >
                      Add
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsAddingNewCustomArticle(false)}
                      className="rounded-xl border border-slate-300 px-2 py-1.5 text-xs font-bold text-slate-500 hover:bg-slate-100 cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>

              {/* Items Table with Checkboxes */}
              <div className="flex-1 overflow-y-auto rounded-xl border border-slate-200">
                <table className="w-full text-left text-xs min-w-[650px]">
                  <thead className="sticky top-0 bg-slate-100 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-600">
                    <tr>
                      <th className="px-3 py-2.5 text-center w-12">SELECT</th>
                      <th className="px-3 py-2.5">ARTICLE NAME</th>
                      <th className="px-3 py-2.5 w-32">SIZE</th>
                      <th className="px-3 py-2.5 text-right w-32">QTY TO ADD *</th>
                      <th className="px-3 py-2.5 text-right w-28">RATE (RS.)</th>
                      <th className="px-3 py-2.5 text-right font-mono">TOTAL (RS.)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                    {addItemEntries
                      .filter(e => !addItemSearch || e.articleName.toLowerCase().includes(addItemSearch.toLowerCase()))
                      .map(item => {
                        const total = (Number(item.qty) || 0) * (Number(item.rate) || 0);
                        return (
                          <tr key={item.articleName} className={item.selected ? "bg-emerald-50/50" : "hover:bg-slate-50"}>
                            <td className="px-3 py-2.5 text-center">
                              <input
                                type="checkbox"
                                checked={item.selected}
                                onChange={() => handleToggleAddItem(item.articleName)}
                                className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                              />
                            </td>
                            <td className="px-3 py-2.5 font-bold text-slate-900">
                              {item.articleName}
                            </td>
                            <td className="px-3 py-2.5">
                              <input
                                type="text"
                                placeholder="Size (e.g. 8, L)"
                                disabled={!item.selected}
                                value={item.size}
                                onChange={e => handleAddItemFieldChange(item.articleName, 'size', e.target.value)}
                                className="w-full rounded-lg border border-slate-300 px-2 py-1 text-xs focus:outline-none focus:border-emerald-500 disabled:bg-slate-100 disabled:text-slate-400"
                              />
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              <input
                                type="number"
                                min="1"
                                placeholder="Pairs"
                                disabled={!item.selected}
                                value={item.qty}
                                onFocus={e => e.target.select()}
                                onChange={e => handleAddItemFieldChange(item.articleName, 'qty', e.target.value)}
                                className="w-24 rounded-lg border border-slate-300 px-2 py-1 text-right text-xs font-mono font-bold focus:outline-none focus:border-emerald-500 disabled:bg-slate-100 disabled:text-slate-400"
                              />
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              <input
                                type="number"
                                min="0"
                                placeholder="Rate"
                                disabled={!item.selected}
                                value={item.rate}
                                onFocus={e => e.target.select()}
                                onChange={e => handleAddItemFieldChange(item.articleName, 'rate', e.target.value)}
                                className="w-20 rounded-lg border border-slate-300 px-2 py-1 text-right text-xs font-mono focus:outline-none focus:border-emerald-500 disabled:bg-slate-100 disabled:text-slate-400"
                              />
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono font-bold text-emerald-800">
                              Rs. {total.toLocaleString()}
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>

              {/* Bottom Summary Bar and Actions */}
              <div className="shrink-0 flex flex-col sm:flex-row items-center justify-between gap-3 pt-3 border-t border-slate-200 bg-slate-50 p-4 rounded-xl">
                <div className="flex items-center gap-4 text-xs font-semibold text-slate-700">
                  <span>
                    Selected: <strong className="text-slate-900 font-mono">{addItemEntries.filter(i => i.selected).length}</strong> Items
                  </span>
                  <span className="text-slate-300">|</span>
                  <span>
                    Total Pairs: <strong className="text-emerald-700 font-mono text-sm">
                      {addItemEntries.filter(i => i.selected).reduce((sum, i) => sum + (Number(i.qty) || 0), 0).toLocaleString()}
                    </strong> Pairs
                  </span>
                  <span className="text-slate-300">|</span>
                  <span>
                    Total Value: <strong className="text-emerald-800 font-mono">
                      Rs. {addItemEntries.filter(i => i.selected).reduce((sum, i) => sum + ((Number(i.qty) || 0) * (Number(i.rate) || 0)), 0).toLocaleString()}
                    </strong>
                  </span>
                </div>

                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setIsAddItemModalOpen(false)}
                    className="flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Cancel / Back
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingAddItem || isSaveLocked || addItemEntries.filter(i => i.selected && Number(i.qty) > 0).length === 0}
                    className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-5 py-2 text-xs font-bold text-white shadow-md shadow-emerald-600/25 transition active:scale-95 disabled:opacity-40 cursor-pointer"
                  >
                    {(isSavingAddItem || isSaveLocked) ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>Saving...</span>
                      </>
                    ) : (
                      <>
                        <Plus className="h-4 w-4" />
                        <span>Save Stock IN Entries</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 3: TRANSFER TO ORDER MODAL (From Transaction History)               */}
      {/* ========================================================================= */}
      {transferTargetRow && selectedArticleName && (
        <div 
          onClick={(e) => {
            if (e.target === e.currentTarget) setTransferTargetRow(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs overflow-y-auto"
        >
          <div 
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl animate-in fade-in zoom-in-95 duration-150 my-auto max-h-[92vh] overflow-y-auto"
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-lg font-black text-slate-900 flex items-center gap-2">
                  <Plus className="h-5 w-5 text-blue-600" />
                  <span>Transfer Stock to Customer Order</span>
                </h3>
                <p className="text-xs text-slate-500 font-medium mt-0.5">
                  Link this unallocated stock entry directly to a customer purchase order
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTransferTargetRow(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer transition"
                title="Close / Back (Esc)"
                aria-label="Close / Back"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveTransfer} className="mt-4 space-y-4">
              {/* Locked Article Info */}
              <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3.5 flex items-center justify-between">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-blue-700 block">Selected Article</span>
                  <span className="text-base font-black text-blue-950">{selectedArticleName}</span>
                  <span className="text-xs text-slate-500 block mt-0.5">
                    Original Received: {formatDate(transferTargetRow.date)}
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-blue-700 block">Available Stock</span>
                  <span className="text-sm font-mono font-bold text-blue-900 bg-white px-2.5 py-1 rounded-md border border-blue-200 inline-block mt-0.5">
                    {selectedArticleSummary?.availableStock.toLocaleString()} Pairs
                  </span>
                </div>
              </div>

              {/* Order Selection */}
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  Select Customer Order *
                </label>
                <select
                  required
                  value={transferOrderId}
                  onChange={e => setTransferOrderId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white p-2.5 text-xs font-medium focus:border-blue-500 focus:outline-none"
                >
                  <option value="" disabled>-- Select Customer Order (PO) --</option>
                  {orders.map(o => (
                    <option key={o.id} value={o.id}>
                      Order #{o.orderNo} - {o.customerName} (Total: {Number(o.totalPairs || 0).toLocaleString()} pairs)
                    </option>
                  ))}
                </select>
              </div>

              {/* Quantity and Transfer Date Grid */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    Qty to Transfer *
                  </label>
                  <input
                    type="number"
                    required
                    min="1"
                    placeholder="Pairs"
                    max={selectedArticleSummary?.availableStock || transferTargetRow.qtyIn}
                    value={transferQty}
                    onFocus={e => e.target.select()}
                    onChange={e => setTransferQty(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 p-2.5 text-xs font-mono font-bold focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    Transfer Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={transferDate}
                    onChange={e => setTransferDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 p-2.5 text-xs focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              {/* Transfer Note */}
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  Reference Note
                </label>
                <input
                  type="text"
                  value={transferNote}
                  onChange={e => setTransferNote(e.target.value)}
                  placeholder="e.g. Transferred from direct cutting stock"
                  className="w-full rounded-xl border border-slate-300 p-2.5 text-xs focus:border-blue-500 focus:outline-none"
                />
              </div>

              {/* Date Comparison Banner */}
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-600 flex items-center justify-between">
                <span>Received Date: <strong className="font-mono text-slate-800">{formatDate(transferTargetRow.date)}</strong></span>
                <span className="text-slate-400">&rarr;</span>
                <span>Transfer Date: <strong className="font-mono text-blue-700">{formatDate(transferDate)}</strong></span>
              </div>

              {/* Modal Actions */}
              <div className="mt-5 flex justify-end gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setTransferTargetRow(null)}
                  className="flex items-center gap-1 rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Cancel / Back
                </button>
                <button
                  type="submit"
                  disabled={isSavingTransfer || isSaveLocked}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 px-5 py-2 text-xs font-bold text-white shadow-md shadow-blue-600/25 transition active:scale-95 disabled:opacity-50 cursor-pointer"
                >
                  {(isSavingTransfer || isSaveLocked) ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>Confirm Transfer to Order</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Edit Article Name */}
      {editingArticleName && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/60 p-3 sm:p-4 backdrop-blur-xs overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditingArticleName(null);
          }}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white p-5 sm:p-6 shadow-2xl my-auto animate-in fade-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Pencil className="h-4 w-4 text-blue-600" />
                <h3 className="text-base font-black text-slate-900">Edit Article Name</h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingArticleName(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition cursor-pointer"
                title="Close (Esc)"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveArticleRename} className="mt-4 space-y-4">
              <div>
                <label className="text-xs font-bold uppercase tracking-wider text-slate-600 block mb-1">
                  Current Article Name
                </label>
                <input
                  readOnly
                  value={editingArticleName}
                  className="w-full rounded-xl border border-slate-200 bg-slate-100 p-2.5 text-xs font-mono font-bold text-slate-700"
                />
              </div>

              <div>
                <label className="text-xs font-bold uppercase tracking-wider text-slate-700 block mb-1">
                  New Article Name *
                </label>
                <input
                  type="text"
                  required
                  value={editArticleNewName}
                  onChange={(e) => setEditArticleNewName(e.target.value)}
                  placeholder="Enter updated article name"
                  className="w-full rounded-xl border border-slate-300 p-2.5 text-xs font-bold text-slate-900 focus:border-blue-500 focus:outline-none"
                  autoFocus
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Renaming updates all stock records, cutting entries, and delivery history for this article.
                </p>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingArticleName(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 transition cursor-pointer"
                >
                  Cancel / Back
                </button>
                <button
                  type="submit"
                  disabled={isSavingArticleRename || !editArticleNewName.trim()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-bold text-white shadow-md shadow-blue-600/20 disabled:opacity-50 transition cursor-pointer"
                >
                  {isSavingArticleRename ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Edit Stock Delivery (Stock OUT) */}
      {editingDelivery && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/60 p-3 sm:p-4 backdrop-blur-xs overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditingDelivery(null);
          }}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-white shadow-2xl my-auto animate-in fade-in zoom-in-95 duration-150 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between bg-amber-500 px-5 py-4 text-white">
              <div>
                <h3 className="font-bold text-base flex items-center gap-2">
                  <Pencil className="h-5 w-5" />
                  <span>Edit Stock Delivery &bull; Dispatched Out</span>
                </h3>
                <p className="text-xs text-amber-100">Adjust quantity, customer, article, or linked order. Stock inventory updates automatically.</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingDelivery(null)}
                className="rounded-lg p-1 hover:bg-white/20 transition cursor-pointer"
                title="Close (Esc)"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveDeliveryEdit} className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    Delivery Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={editDeliveryForm.date}
                    onChange={e => setEditDeliveryForm(prev => ({ ...prev, date: e.target.value }))}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold bg-white text-slate-900"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    Customer Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={editDeliveryForm.customerName}
                    onChange={e => setEditDeliveryForm(prev => ({ ...prev, customerName: e.target.value }))}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold bg-white text-slate-900"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  Linked Customer Order (PO)
                </label>
                <select
                  value={editDeliveryForm.orderId}
                  onChange={e => {
                    const oId = e.target.value;
                    const ord = orders.find(o => o.id === oId);
                    setEditDeliveryForm(prev => ({
                      ...prev,
                      orderId: oId,
                      customerName: ord?.customerName || prev.customerName
                    }));
                  }}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold bg-white text-slate-900"
                >
                  <option value="">-- Direct Dispatch / No Linked Order --</option>
                  {orders.map(o => (
                    <option key={o.id} value={o.id}>
                      {o.customerName} - {formatDate(o.orderDate)} - {o.orderNo}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    Article *
                  </label>
                  <select
                    required
                    value={editDeliveryForm.article}
                    onChange={e => setEditDeliveryForm(prev => ({ ...prev, article: e.target.value }))}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold bg-white text-slate-900"
                  >
                    <option value="">-- Select Article --</option>
                    {distinctArticles.map(a => (
                      <option key={a.articleName} value={a.articleName}>
                        {a.articleName} ({a.availableStock} in stock)
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    Size *
                  </label>
                  <select
                    value={editDeliveryForm.size || 'Standard'}
                    onChange={e => setEditDeliveryForm(prev => ({ ...prev, size: e.target.value }))}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold bg-white text-slate-900"
                  >
                    <option value="7">Size 7</option>
                    <option value="8">Size 8</option>
                    <option value="9">Size 9</option>
                    <option value="10">Size 10</option>
                    <option value="11">Size 11</option>
                    <option value="12">Size 12</option>
                    <option value="Standard">Standard</option>
                    <option value="Matrix">Matrix</option>
                    {editDeliveryForm.size && !['7', '8', '9', '10', '11', '12', 'Standard', 'Matrix'].includes(editDeliveryForm.size) && (
                      <option value={editDeliveryForm.size}>{editDeliveryForm.size} (Custom)</option>
                    )}
                  </select>
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  Dispatched Quantity (Pairs) *
                </label>
                <input
                  type="number"
                  min="1"
                  required
                  placeholder="Pairs"
                  value={editDeliveryForm.quantity}
                  onFocus={e => e.target.select()}
                  onChange={e => setEditDeliveryForm(prev => ({ ...prev, quantity: e.target.value }))}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono font-bold bg-white text-slate-900"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Original: {editingDelivery.quantity.toLocaleString()} Pairs. Decreasing quantity automatically returns pairs back to stock; increasing deducts stock.
                </p>
              </div>

              <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingDelivery(null)}
                  disabled={isSavingDeliveryEdit}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 transition cursor-pointer"
                >
                  Cancel / Back
                </button>
                <button
                  type="submit"
                  disabled={isSavingDeliveryEdit || isSaveLocked}
                  className="rounded-xl bg-amber-500 hover:bg-amber-600 px-5 py-2 text-xs font-bold text-white shadow-md shadow-amber-500/20 disabled:opacity-50 transition cursor-pointer"
                >
                  {(isSavingDeliveryEdit || isSaveLocked) ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
    {sharedModalsJSX}
    </>
  );
};
