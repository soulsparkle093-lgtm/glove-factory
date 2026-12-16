import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  ArrowLeft, 
  FileText, 
  Scissors, 
  Boxes, 
  Receipt, 
  CheckCircle2, 
  Clock, 
  AlertCircle, 
  Calendar, 
  Phone, 
  User,
  ShieldCheck,
  TrendingUp,
  Layers,
  Sparkles,
  PackageCheck,
  ChevronDown,
  ChevronUp,
  ChevronRight,
  Search,
  X,
  Plus,
  Printer,
  Pencil,
  Truck,
  Loader2,
  Download,
  ExternalLink,
  Trash2,
  AlertTriangle,
  RefreshCw,
  Lock,
  ArrowRightLeft,
  Eye,
  Ban,
  RotateCcw
} from 'lucide-react';
import { useFactory } from '../context/FactoryContext';
import { formatCurrency, formatDate, getOrderStatusBadge, isOrderClosedStatus, safeStringCompare, getTodayKarachiDate, toPlainDateYMD } from '../utils/factoryFormatters';
import { db, collection, doc, onSnapshot, updateDoc } from '../firebase';
import { CustomerOrder, ExportBill, OrderItem, SizeMatrix } from '../types/factory';
import { OrderHistoryDetailReport } from '../components/orders/OrderHistoryDetailReport';
import { ForceCloseOrderModal } from '../components/orders/ForceCloseOrderModal';
import { ActionConfirmModal } from '../components/common/ActionConfirmModal';
import { AdminDeleteCodeModal } from '../components/common/AdminDeleteCodeModal';
import { SearchablePartyDropdown } from '../components/common/SearchablePartyDropdown';
import { downloadGatePassPdfSlip } from '../utils/gatePassPdf';
import { openPdfInViewer } from '../utils/pdfViewerBus';
import { resolveUserPermissions } from '../utils/permissions';
import { useDragToScroll, DragScrollDiv } from '../hooks/useDragToScroll';
import {
  generateOrderPdfDocument,
  OrderPdfCuttingGroup,
  OrderPdfCuttingTransferRow,
  OrderPdfOrderCreatedRow,
  OrderPdfSectionKey,
  OrderPdfSizeRow,
  OrderPdfSummaryRow
} from '../utils/orderPdfExport';
import { normalizePartyName } from '../utils/partySimilarity';

import { PrivateKeyDeleteModal } from '../components/common/PrivateKeyDeleteModal';
import { BulkDeleteBar } from '../components/common/BulkDeleteControls';
import { ExtraDeliveryConfirmModal, ExtraDeliveryLineBreakdown } from '../components/common/ExtraDeliveryConfirmModal';
import { DuplicateConfirmModal } from '../components/common/DuplicateConfirmModal';
import { buildSameEntryMessage, useSubmitLock } from '../utils/formHelpers';
import { computeOrderBillSummary, doesBillBelongToOrder } from '../utils/orderBillCalculations';
import { MoveBillToOrderModal } from '../components/bills/MoveBillToOrderModal';
import { LocalBillSummaryBox, computeBillSummaryData } from '../components/bills/LocalBillSummaryBox';
import {
  getOrderDeliveryBreakdown,
  verifyOrderSyncConsistency,
  normalizeTextKey,
  normalizeSizeKey,
  canonicalSizeKey
} from '../utils/deliveryCalculations';
import { openArticleCuttingPdfPreview } from '../utils/articlePdfHelper';

interface OrderDetailPageProps {
  orderId: string;
  onBack: () => void;
  onOpenNewOrder?: (customerName?: string) => void;
  onEditOrder?: (order: CustomerOrder) => void;
  onRequestDeleteOrder?: (order: CustomerOrder) => void;
  onOpenCuttingModalForOrder: (orderId: string, orderItemId?: string) => void;
  onOpenInvoiceModalForOrder: (orderId: string) => void;
}

interface CuttingHistoryRow {
  id: string;
  date: string;
  billNo?: string;
  cutterName: string;
  deletedCutterDisplay?: string;
  article: string;
  size: string;
  qty: number;
  rate: number;
  amount: number;
  type: 'GIVE' | 'RECEIVE' | 'RETURN' | 'TRANSFER_OUT';
  status: string;
  notes: string;
  isLegacyCut?: boolean;
  isExtraCutting?: boolean;
  isExtraTransferCredit?: boolean;
  extraTransferId?: string;
  transferredFromOrderNo?: string;
  transferredFromCustomerName?: string;
  transferredToOrderId?: string;
  transferredToOrderNo?: string;
  transferredToCustomerName?: string;
  isMismatch?: boolean;
  mismatchConfirmed?: boolean;
  orderArticlesAtTime?: string[];
  mismatchNote?: string;
}

interface CuttingTransferHistoryItem {
  id: string;
  sourceType: 'cutting_stock' | 'extra_cutting';
  rawTransferId: string;
  date: string;
  fromOrderId: string;
  fromOrderNo: string;
  fromCustomerName: string;
  fromArticle: string;
  fromSize: string;
  qty: number;
  toOrderId: string;
  toOrderNo: string;
  toCustomerName: string;
  toArticle: string;
  toSize: string;
  note: string;
  transferredBy: string;
}

interface CuttingArticleSizeGroup {
  key: string;
  article: string;
  size: string;
  orderedPairs: number;
  rows: CuttingHistoryRow[];
  transferOutRows: CuttingTransferHistoryItem[];
  transferInRows: CuttingTransferHistoryItem[];
}

export interface OrderDeliveryRow {
  id: string;
  deliveryGroupId?: string;
  entryType: 'delivery' | 'return_inward';
  returnNo?: string;
  hasExplicitPassNo?: boolean;
  returnReason?: string;
  returnNote?: string;
  date: string;
  billNo: string;
  gatePassNo: string;
  article: string;
  size: string;
  qty: number;
  signedQty: number;
  rate: number;
  amount: number;
  deliveredTo: string;
  vehicleNo: string;
  driverName: string;
  biltyNo: string;
  status: 'Delivered' | 'Partial Delivered' | 'Pending' | 'Return Inward';
  balanceRemaining: number;
  notes?: string;
  bulkItems?: Array<{ id: string; article: string; size: string; qty: number }>;
}

interface BulkDeliverySizeRow {
  rowId: string;
  size: string;
  qty: string;
}

interface BulkDeliveryArticleBlock {
  blockId: string;
  article: string;
  rows: BulkDeliverySizeRow[];
}

interface GatePassArticleRow {
  rowId: string;
  article: string;
  sizeQtys: Record<string, string>;
}

const normalizeArticleSize = (value: string) => {
  const canonical = canonicalSizeKey(value);
  const aliases: Record<string, string> = {
    small: 's',
    medium: 'm',
    large: 'l',
    'extra large': 'xl',
    xlarge: 'xl',
    '2xl': 'xxl',
    'xx-large': 'xxl'
  };
  return aliases[canonical] || canonical;
};

export const OrderDetailPage: React.FC<OrderDetailPageProps> = ({
  orderId,
  onBack,
  onOpenNewOrder,
  onEditOrder,
  onRequestDeleteOrder,
  onOpenCuttingModalForOrder,
  onOpenInvoiceModalForOrder
}) => {
  const { 
    orders, 
    cuttings, 
    cuttingEntries,
    stockLedger, 
    stitchingHistory,
    stitchingOrders,
    invoices, 
    orderDispatchHistory,
    cuttingTransactions,
    deliveryHistory,
    stockManagement,
    deletedProductsList,
    deletedCuttingIdsList = [],
    deletedDeliveryIdsList = [],
    getOrderDerivedMetrics: getOrderDerivedMetricsFromContext,
    getDistinctArticles,
    resyncStockFromHistory,
    settings,
    deliverFromStock,
    deliverBulkFromStock,
    updateBulkDeliveryPass,
    updateStockDelivery,
    deleteStockDelivery,
    deleteBulkDeliveryPass,
    addReturnInward,
    updateReturnInward,
    deleteReturnInward,
    updateCustomerOrder,
    updateOrderItemManualRate,
    updateOrderSizeRow,
    deleteOrderSizeRow,
    updateCustomerOrderNo,
    closeCustomerOrder,
    forceCloseCustomerOrder,
    reopenCustomerOrder,
    extraCuttingTransfers = [],
    cuttingStockTransfers = [],
    extraCuttingSales = [],
    balanceTransfers = [],
    transferExtraCutting,
    transferCuttingStockToOrder,
    deleteExtraCuttingTransfer,
    transferOrderBalance,
    deleteBalanceTransfer,
    sellFromExtraCutting,
    deleteCuttingEntry,
    deleteCuttingReturn,
    deleteCutting,
    exportBills = [],
    cancelExportBill,
    updateLocalBillSummaryAdjustments,
    parties = [],
    partyTransactions = [],
    setSelectedExportBillId,
    requestBillUnlock,
    setActiveModule,
    setSelectedOrderId,
    setSelectedCompanyName,
    currentUser,
    canDeleteRecords,
    showToast,
    forceRefetchFromFirebase
  } = useFactory();

  const resolvedPerms = resolveUserPermissions(currentUser);
  const canAddDelivery = resolvedPerms.canAddDelivery;
  const canViewBills = resolvedPerms.canViewBills;
  const canReopenClosedOrder = !currentUser || currentUser.role === 'admin';

  // Tab options: 'all' (Full Journey), 'items' (Order Created), 'cutting' (Cutting History), 'delivery' (Delivery History)
  const [activeTab, setActiveTab] = useState<'all' | 'items' | 'cutting' | 'delivery'>('all');
  const [subHistory, setSubHistory] = useState<any[]>([]);
  const [expandedCuttingGroups, setExpandedCuttingGroups] = useState<Record<string, boolean>>({});
  const [openArticles, setOpenArticles] = useState<Record<string, boolean>>({});
  const [isOrderBillsModalOpen, setIsOrderBillsModalOpen] = useState(false);
  const [billModalArticleFilter, setBillModalArticleFilter] = useState<string | null>(null);
  const [billModalStatusFilter, setBillModalStatusFilter] = useState<'all' | 'active' | 'cancelled'>('all');
  const [selectedOrderBillDetail, setSelectedOrderBillDetail] = useState<ExportBill | null>(null);
  const [cancelReasonPopupBill, setCancelReasonPopupBill] = useState<ExportBill | null>(null);
  const [cancelBillTarget, setCancelBillTarget] = useState<ExportBill | null>(null);
  const [cancelBillReason, setCancelBillReason] = useState('Delivery Deleted by User - Delivered by Mistake');
  const [isCancellingBill, setIsCancellingBill] = useState(false);
  const [moveBillTarget, setMoveBillTarget] = useState<ExportBill | null>(null);
  const [balanceTransferToDelete, setBalanceTransferToDelete] = useState<{ id: string; summary: string } | null>(null);
  const openOrderBillById = (billId: string) => {
    if (!canViewBills) {
      showToast('Permission Denied: You do not have permission to view bills.', 'error');
      return;
    }
    const found = exportBills.find(b => b.id === billId);
    if (found) {
      requestBillUnlock(() => {
        setSelectedOrderBillDetail(found);
      });
    } else {
      setBillModalStatusFilter('all');
      setIsOrderBillsModalOpen(true);
    }
  };
  const openCancelReasonById = (billId: string) => {
    if (!canViewBills) {
      showToast('Permission Denied: You do not have permission to view bills.', 'error');
      return;
    }
    const found = exportBills.find(b => b.id === billId);
    if (found) {
      setCancelReasonPopupBill(found);
    } else {
      setBillModalStatusFilter('cancelled');
      setIsOrderBillsModalOpen(true);
    }
  };
  const [pendingDuplicateDelivery, setPendingDuplicateDelivery] = useState<{
    mode: 'quick' | 'bulk';
    message: string;
    payload: any;
  } | null>(null);
  const [pendingTransferDuplicate, setPendingTransferDuplicate] = useState<{
    message: string;
    onConfirmAdd: () => Promise<void> | void;
  } | null>(null);
  const [balanceTransferModal, setBalanceTransferModal] = useState<{
    article: string;
    targetArticle: string;
    size: string;
    ordered: number;
    delivered: number;
    availableBalance: number;
    targetMode: 'existing' | 'new';
    targetOrderId: string;
    targetSize: string;
    newCustomerName: string;
    newOrderNo: string;
    qty: string;
    date: string;
    notes: string;
  } | null>(null);
  const [isTransferringBalance, setIsTransferringBalance] = useState(false);
  const [cuttingArticleSearch, setCuttingArticleSearch] = useState('');
  const [cuttingTypeFilter, setCuttingTypeFilter] = useState<'all' | 'receive_only' | 'transfer_only' | 'normal_extra' | 'mismatch'>('all');
  const [isCloseConfirmOpen, setIsCloseConfirmOpen] = useState(false);
  const [isForceCloseModalOpen, setIsForceCloseModalOpen] = useState(false);
  const [isReopenConfirmOpen, setIsReopenConfirmOpen] = useState(false);
  const [isClosingOrder, setIsClosingOrder] = useState(false);
  const [cuttingStockTransferModal, setCuttingStockTransferModal] = useState<{
    article: string;
    size: string;
    cuttingReceived: number;
    delivered: number;
    availableStock: number;
    targetMode: 'existing' | 'new';
    targetOrderId: string;
    newCustomerName: string;
    newOrderNo: string;
    targetArticle: string;
    qty: string;
    date: string;
    notes: string;
  } | null>(null);
  const [isTransferringCuttingStock, setIsTransferringCuttingStock] = useState(false);
  const { isLocked: isSaveLocked, runWithLock: runSaveWithLock } = useSubmitLock(2000);
  const [pendingNewOrderTransferConfirm, setPendingNewOrderTransferConfirm] = useState<{
    article: string;
    size: string;
    qty: number;
    customerName: string;
    orderNo: string;
    date: string;
  } | null>(null);
  const [transferCustomerError, setTransferCustomerError] = useState('');
  const [transferOrderNoError, setTransferOrderNoError] = useState('');
  const [selectedCutterHistory, setSelectedCutterHistory] = useState<{ article: string; size: string; cutterName: string; rows: CuttingHistoryRow[] } | null>(null);
  const [pendingDeleteCuttingRow, setPendingDeleteCuttingRow] = useState<CuttingHistoryRow | null>(null);
  const [selectedCuttingRowIds, setSelectedCuttingRowIds] = useState<string[]>([]);
  const [isBulkCuttingDeleteOpen, setIsBulkCuttingDeleteOpen] = useState(false);
  const [isAddArticleSizeOpen, setIsAddArticleSizeOpen] = useState(false);
  const [newCuttingArticle, setNewCuttingArticle] = useState('');
  const [newCuttingSize, setNewCuttingSize] = useState('');
  const [isSavingArticleSize, setIsSavingArticleSize] = useState(false);

  // Manual Unit Rate inputs for Section C -> 1. Order Created (BLANK by default; manual entry only)
  const [manualRateInputs, setManualRateInputs] = useState<Record<string, string>>({});

  // PDF Export Selection modal state
  const [isPdfSelectModalOpen, setIsPdfSelectModalOpen] = useState(false);
  const [selectedPdfSections, setSelectedPdfSections] = useState<OrderPdfSectionKey[]>([]);

  // Split / Fix Size Breakdown Modal state
  const [splitItemIndex, setSplitItemIndex] = useState<number | null>(null);
  const [splitSizes, setSplitSizes] = useState<Array<{ id: string; size: string; quantity: string | number }>>([]);
  const [isSavingSplitSizes, setIsSavingSplitSizes] = useState(false);

  // Single Size Row Edit & Delete Modal state
  const [editingSizeRow, setEditingSizeRow] = useState<{
    itemId?: string;
    itemIndex: number;
    article: string;
    sizeIndex: number;
    oldSizeName: string;
    deliveredQty: number;
  } | null>(null);
  const [editSizeName, setEditSizeName] = useState('');
  const [editSizeQty, setEditSizeQty] = useState('');
  const [isSavingSizeEdit, setIsSavingSizeEdit] = useState(false);

  const [pendingDeleteSizeRow, setPendingDeleteSizeRow] = useState<{
    itemId?: string;
    itemIndex: number;
    article: string;
    sizeIndex: number;
    sizeName: string;
    orderedQty: number;
    deliveredQty: number;
  } | null>(null);

  // Edit Order Number Modal state
  const [isEditOrderNoOpen, setIsEditOrderNoOpen] = useState(false);
  const [editOrderNoValue, setEditOrderNoValue] = useState('');
  const [isSavingOrderNo, setIsSavingOrderNo] = useState(false);

  // Delivery History & Gate Pass state
  const [deliverySearch, setDeliverySearch] = useState('');
  const [deliveryEntryFilter, setDeliveryEntryFilter] = useState<'all' | 'delivery' | 'return_inward'>('all');
  const [deliveryDateFrom, setDeliveryDateFrom] = useState('');
  const [deliveryDateTo, setDeliveryDateTo] = useState('');
  const [deliveryGatePassFilter, setDeliveryGatePassFilter] = useState('');
  const [deliveryArticleFilter, setDeliveryArticleFilter] = useState('all');
  const [selectedGatePass, setSelectedGatePass] = useState<OrderDeliveryRow | null>(null);
  const [expandedDeliveryPassKey, setExpandedDeliveryPassKey] = useState<string | null>(null);

  // Bulk Multi-Article Delivery Modal state
  const [isBulkDeliverOpen, setIsBulkDeliverOpen] = useState(false);
  const [bulkDate, setBulkDate] = useState(getTodayKarachiDate);
  const [bulkGatePassNo, setBulkGatePassNo] = useState('');
  const [bulkBlocks, setBulkBlocks] = useState<BulkDeliveryArticleBlock[]>([]);
  const [isSavingBulkDeliver, setIsSavingBulkDeliver] = useState(false);

  // Unified Edit Gate Pass state (single or bulk pass edited through unified Gate Pass Modal)
  const [editingGatePassMeta, setEditingGatePassMeta] = useState<{
    deliveryIds: string[];
    originalGatePassNo: string;
  } | null>(null);

  // Return Inward Modal state (Pure English — Goods Returned by Customer)
  const [isReturnModalOpen, setIsReturnModalOpen] = useState(false);
  const [isSavingReturn, setIsSavingReturn] = useState(false);
  const [editingReturnMeta, setEditingReturnMeta] = useState<{
    deliveryIds: string[];
    originalReturnNo: string;
  } | null>(null);
  const [returnForm, setReturnForm] = useState({
    date: getTodayKarachiDate(),
    returnNo: '',
    reason: 'Defective / Rejected',
    note: '',
    vehicleNo: '',
    driverName: ''
  });
  const [returnRows, setReturnRows] = useState<GatePassArticleRow[]>([]);

  // Delete Delivery Pass Confirmation Modal state (Global Private Key Protected)
  const [pendingDeletePass, setPendingDeletePass] = useState<{
    isBulk: boolean;
    entryType?: 'delivery' | 'return_inward';
    deliveryIds: string[];
    gatePassNo: string;
    billNo?: string;
    customerName?: string;
    date: string;
    totalQty: number;
    summaryLabel: string;
  } | null>(null);
  const [selectedDeliveryPassKeys, setSelectedDeliveryPassKeys] = useState<string[]>([]);
  const [isBulkDeliveryDeleteOpen, setIsBulkDeliveryDeleteOpen] = useState(false);
  const [isResyncingOrderStock, setIsResyncingOrderStock] = useState(false);
  const [isSyncCheckModalOpen, setIsSyncCheckModalOpen] = useState(false);

  // Extra Delivery YES / NO Confirmation Modal state
  const [pendingExtraDeliveryConfirm, setPendingExtraDeliveryConfirm] = useState<{
    mode: 'quick' | 'bulk';
    orderedQty: number;
    deliveringQty: number;
    extraQty: number;
    breakdown: ExtraDeliveryLineBreakdown[];
    payload: any;
  } | null>(null);

  // Sell From Extra Cutting Stock Modal state
  const [isSellExtraOpen, setIsSellExtraOpen] = useState(false);
  const [sellExtraArticle, setSellExtraArticle] = useState('');
  const [sellExtraSize, setSellExtraSize] = useState('');
  const [sellExtraCustomer, setSellExtraCustomer] = useState('');
  const [sellExtraQty, setSellExtraQty] = useState('');
  const [sellExtraPrice, setSellExtraPrice] = useState('');
  const [sellExtraDate, setSellExtraDate] = useState(getTodayKarachiDate);
  const [sellExtraError, setSellExtraError] = useState('');
  const [isSellingExtra, setIsSellingExtra] = useState(false);

  // Unified Transfer Choice Modal state (Extra Cutting OR Balance Stock)
  const [isTransferExtraOpen, setIsTransferExtraOpen] = useState(false);
  const [unifiedTransferChoice, setUnifiedTransferChoice] = useState<'extra' | 'balance' | null>(null);
  const [transferExtraArticle, setTransferExtraArticle] = useState('');
  const [transferExtraSize, setTransferExtraSize] = useState('');
  const [transferExtraQty, setTransferExtraQty] = useState('');
  const [transferTargetMode, setTransferTargetMode] = useState<'new' | 'existing'>('new');
  const [transferTargetOrderId, setTransferTargetOrderId] = useState('');
  const [transferNewCustomerName, setTransferNewCustomerName] = useState('');
  const [transferNewOrderNo, setTransferNewOrderNo] = useState('');
  const [transferDate, setTransferDate] = useState(getTodayKarachiDate);
  const [transferExtraError, setTransferExtraError] = useState('');
  const [isTransferringExtra, setIsTransferringExtra] = useState(false);

  // Unified Balance Transfer sub-form state
  const [uniBalanceArticle, setUniBalanceArticle] = useState('');
  const [uniBalanceSize, setUniBalanceSize] = useState('');
  const [uniBalanceQty, setUniBalanceQty] = useState('');
  const [uniBalanceTargetMode, setUniBalanceTargetMode] = useState<'existing' | 'new'>('existing');
  const [uniBalanceTargetOrderId, setUniBalanceTargetOrderId] = useState('');
  const [uniBalanceNewCustomerName, setUniBalanceNewCustomerName] = useState('');
  const [uniBalanceNewOrderNo, setUniBalanceNewOrderNo] = useState('');
  const [uniBalanceTargetArticle, setUniBalanceTargetArticle] = useState('');
  const [uniBalanceTargetSize, setUniBalanceTargetSize] = useState('');
  const [uniBalanceDate, setUniBalanceDate] = useState(getTodayKarachiDate);
  const [uniBalanceNotes, setUniBalanceNotes] = useState('');
  const [uniBalanceError, setUniBalanceError] = useState('');

  // Unified Gate Pass Modal state (Supports Single or Multiple Articles & Sizes on ONE Gate Pass)
  const [isDeliverModalOpen, setIsDeliverModalOpen] = useState(false);
  const [isSavingDelivery, setIsSavingDelivery] = useState(false);
  const savingDeliveryLockRef = useRef(false);
  const [deliveryForm, setDeliveryForm] = useState({
    date: getTodayKarachiDate(),
    billNo: '',
    gatePassNo: '',
    vehicleNo: '',
    driverName: '',
    biltyNo: ''
  });
  const [gatePassRows, setGatePassRows] = useState<GatePassArticleRow[]>([]);

  // Delivery Success Dialog state (auto go back to delivery list on OK)
  const [deliverySuccessModal, setDeliverySuccessModal] = useState<{
    isOpen: boolean;
    gatePassNo: string;
    billNo: string;
    article: string;
    size: string;
    qty: number;
    customerName: string;
    remainingAfter: number;
  } | null>(null);

  // Edit Delivery Modal state
  const [editingDelivery, setEditingDelivery] = useState<OrderDeliveryRow | null>(null);
  const [editDeliveryForm, setEditDeliveryForm] = useState({
    date: '',
    billNo: '',
    gatePassNo: '',
    article: '',
    size: '',
    qty: '',
    rate: '',
    vehicleNo: '',
    driverName: '',
    biltyNo: ''
  });
  const [isUpdatingDelivery, setIsUpdatingDelivery] = useState(false);

  // Table scroll refs cleaned up in favor of DragScrollDiv synced top+drag scrollbars
  const [isReviewOrderOpen, setIsReviewOrderOpen] = useState(false);

  // Auto-adjusting top header on scroll (Full Big at top -> <=40px single line on scroll down)
  const [isHeaderCompact, setIsHeaderCompact] = useState(false);
  const isHeaderCompactRef = useRef(false);
  const headerCardRef = useRef<HTMLDivElement>(null);
  const expandedHeaderHeightRef = useRef<number>(180);

  useEffect(() => {
    isHeaderCompactRef.current = isHeaderCompact;
  }, [isHeaderCompact]);

  useEffect(() => {
    isHeaderCompactRef.current = false;
    setIsHeaderCompact(false);
    setExpandedDeliveryPassKey(null);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [orderId]);

  useEffect(() => {
    let rafId: number | null = null;

    const updateHeaderCompactState = () => {
      rafId = null;
      const scrollY = window.scrollY || document.documentElement.scrollTop || 0;

      if (!isHeaderCompactRef.current && headerCardRef.current) {
        const rect = headerCardRef.current.getBoundingClientRect();
        if (rect.height > 60) {
          expandedHeaderHeightRef.current = rect.height;
        }
      }

      if (!isHeaderCompactRef.current) {
        if (scrollY >= 72) {
          const scrollable = document.documentElement.scrollHeight - window.innerHeight;
          const shrinkDelta = Math.max(120, expandedHeaderHeightRef.current - 40);
          if (scrollable > shrinkDelta + 40) {
            isHeaderCompactRef.current = true;
            setIsHeaderCompact(true);
          }
        }
      } else if (scrollY <= 12) {
        isHeaderCompactRef.current = false;
        setIsHeaderCompact(false);
      }
    };

    const handleScroll = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(updateHeaderCompactState);
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('resize', handleScroll, { passive: true });
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('resize', handleScroll);
    };
  }, [orderId]);

  // Close on Escape key
  useEffect(() => {
    if (
      !isAddArticleSizeOpen &&
      !selectedGatePass &&
      !selectedCutterHistory &&
      !isDeliverModalOpen &&
      !isBulkDeliverOpen &&
      !isSyncCheckModalOpen &&
      !isSellExtraOpen &&
      !isTransferExtraOpen &&
      !isPdfSelectModalOpen &&
      splitItemIndex === null &&
      !editingSizeRow &&
      !isEditOrderNoOpen &&
      !isReviewOrderOpen
    ) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsAddArticleSizeOpen(false);
        setSelectedGatePass(null);
        setSelectedCutterHistory(null);
        setIsDeliverModalOpen(false);
        setIsBulkDeliverOpen(false);
        setIsSyncCheckModalOpen(false);
        setIsSellExtraOpen(false);
        setIsTransferExtraOpen(false);
        setIsPdfSelectModalOpen(false);
        setIsReviewOrderOpen(false);
        setSplitItemIndex(null);
        setEditingSizeRow(null);
        setIsEditOrderNoOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isAddArticleSizeOpen,
    selectedGatePass,
    selectedCutterHistory,
    isDeliverModalOpen,
    isBulkDeliverOpen,
    isSyncCheckModalOpen,
    isSellExtraOpen,
    isTransferExtraOpen,
    isPdfSelectModalOpen,
    splitItemIndex,
    editingSizeRow,
    isEditOrderNoOpen
  ]);

  const order = orders.find(o => o.id === orderId);

  const getOrderLedgerScope = (targetOrder?: CustomerOrder | null): 'export' | 'local' => {
    if (!targetOrder) return 'export';
    if (targetOrder.ledgerScope === 'local') return 'local';
    if (targetOrder.ledgerScope === 'export') return 'export';
    const normCust = normalizePartyName(targetOrder.customerName || '');
    const matchedParty =
      parties.find(p => targetOrder.customerId && p.id === targetOrder.customerId) ||
      parties.find(p => normalizePartyName(p.name) === normCust);
    if (matchedParty?.ledgerScope === 'local') return 'local';
    if (matchedParty?.ledgerScope === 'export') return 'export';
    const hasLocalBill = exportBills.some(
      b => !b.isCancelled && doesBillBelongToOrder(b, targetOrder) && b.ledgerScope === 'local'
    );
    if (hasLocalBill) return 'local';
    return 'export';
  };

  const sourceOrderScope: 'export' | 'local' = getOrderLedgerScope(order);

  const scopedActiveTargetOrders = useMemo(
    () =>
      orders.filter(
        o =>
          o.id !== orderId &&
          !isOrderClosedStatus(o.status) &&
          getOrderLedgerScope(o) === sourceOrderScope
      ),
    [orders, orderId, sourceOrderScope, parties, exportBills]
  );

  // Sync manualRateInputs strictly from user-saved `manualUnitRate` (NEVER from legacy auto `rate` or defaults)
  useEffect(() => {
    if (!order) {
      setManualRateInputs({});
      return;
    }
    const next: Record<string, string> = {};
    (order.items || []).forEach((itm, idx) => {
      const key = itm.id || `row-${idx}`;
      if (typeof itm.manualUnitRate === 'number' && Number.isFinite(itm.manualUnitRate)) {
        next[key] = String(itm.manualUnitRate);
      } else {
        next[key] = '';
      }
    });
    setManualRateInputs(next);
  }, [order?.id, order?.items]);

  // Real-time onSnapshot listener for sub-collection customer_orders/{orderId}/order_history
  useEffect(() => {
    if (!db || !orderId) return;
    try {
      const unsub = onSnapshot(collection(db, 'customer_orders', orderId, 'order_history'), snap => {
        const list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        list.sort((a: any, b: any) => safeStringCompare(b.date || b.createdAt, a.date || a.createdAt));
        setSubHistory(list);
      }, err => {
        console.warn('Sub-history onSnapshot notice:', err);
      });
      return () => unsub();
    } catch (e) {
      console.warn('Sub-history listener error:', e);
    }
  }, [orderId]);

  // Filter out any ghost 'Size Matrix' entries with <=0 pairs
  const validOrderItems = useMemo(() => {
    return (order?.items || []).filter(item => {
      const title = (item.title || item.gloveType || '').trim();
      const origQty = Number(item.originalQty) || Number(item.totalPairs) || Number(item.qty) || 0;
      const isGhost = (title.includes('Size Matrix') || title.includes('/ Matrix')) && origQty <= 0;
      return !isGhost;
    });
  }, [order?.items]);

  const deletedCuttingIdSet = useMemo(() => new Set(deletedCuttingIdsList), [deletedCuttingIdsList]);

  const orderDerivedMetrics = useMemo(
    () => (order ? getOrderDerivedMetricsFromContext(order) : null),
    [order, getOrderDerivedMetricsFromContext]
  );

  // --- 1. SECTION A DATA: IMMUTABLE ORIGINAL ORDER VALUES ---
  // Single Source of Truth matching OrdersPage & Company stats
  const totalOriginalPairs =
    orderDerivedMetrics?.orderedQty ??
    (validOrderItems.reduce((sum, item) => {
      const orig = Number(item.originalQty) || Number(item.totalPairs) || Number(item.qty) || 0;
      return sum + orig;
    }, 0) || Number(order?.totalPairs) || 0);

  // --- 2. SECTION B DATA: LIVE CALCULATED FROM LIVE cuttingEntries (Single Source of Truth) ---
  const liveOrderCuttingEntries = useMemo(() => {
    const byId = new Map<string, (typeof cuttingEntries)[number]>();
    const orderCustNorm = (order?.customerName || '').trim().toLowerCase();
    cuttingEntries.forEach(entry => {
      if (entry.isDeleted || entry.isDirectStock || entry.hideInOrder || deletedCuttingIdSet.has(entry.id)) return;
      const entryOrderNoNorm = (entry.orderNo || '').trim().toLowerCase();
      const entryCustNorm = (entry.customerName || '').trim().toLowerCase();
      if (
        !entry.orderId &&
        (entryCustNorm === 'direct stock (no order)' ||
          entryOrderNoNorm === 'no order' ||
          entryOrderNoNorm === 'direct to stock')
      ) {
        return;
      }
      const pairs = Number(entry.pairs ?? (entry as any).totalQty ?? (entry as any).quantity ?? 0);
      if (entry.type !== 'RETURN' ? pairs <= 0 : Math.abs(pairs) <= 0) return;
      const matchesOrder = entry.orderId
        ? entry.orderId === orderId
        : (Boolean(order?.orderNo && entry.orderNo === order.orderNo) && (!entryCustNorm || !orderCustNorm || entryCustNorm === orderCustNorm));
      if (matchesOrder && !byId.has(entry.id)) {
        byId.set(entry.id, entry);
      }
    });
    return [...byId.values()];
  }, [cuttingEntries, deletedCuttingIdSet, orderId, order?.orderNo, order?.customerName]);

  const orderCustLower = (order?.customerName || '').trim().toLowerCase();
  const orderCuttings = cuttings.filter(c => {
    if ((c as any).isDeleted || deletedCuttingIdSet.has(c.id)) return false;
    if (c.orderId) return c.orderId === orderId;
    if (!order?.orderNo || c.orderNo !== order.orderNo) return false;
    const cCust = ((c as any).customerName || '').trim().toLowerCase();
    return !cCust || !orderCustLower || cCust === orderCustLower;
  });
  const orderCuttingTxs = cuttingTransactions.filter(t => {
    if (t.isDeleted || t.isDirectStock || t.hideInOrder || deletedCuttingIdSet.has(t.id)) return false;
    const tCust = (t.customerName || '').trim().toLowerCase();
    return t.orderId
      ? t.orderId === orderId
      : (Boolean(order?.orderNo && t.orderNo === order.orderNo) && (!tCust || !orderCustLower || tCust === orderCustLower));
  });

  const orderCuttingRecords = useMemo(() => {
    const recordsById = new Map<string, CuttingHistoryRow>();

    liveOrderCuttingEntries.forEach(entry => {
      const pairs = Math.abs(Number(entry.pairs ?? (entry as any).totalQty ?? (entry as any).quantity ?? 0));
      const rate = Number(entry.rate) || Number((entry as any).boxRate) || 0;
      const matchedTr = entry.isExtraTransferCredit
        ? extraCuttingTransfers.find(t => t.id === entry.extraTransferId || t.creditedCuttingEntryId === entry.id)
        : undefined;
      recordsById.set(entry.id, {
        id: entry.id,
        date: entry.date,
        billNo: (entry.billNo || '').trim() || undefined,
        cutterName: entry.deletedCutterDisplay || entry.cutterName || 'Unknown Cutter',
        deletedCutterDisplay: entry.deletedCutterDisplay,
        article: entry.articleTitle || entry.article || 'Unspecified Article',
        size: entry.sizeName || entry.size || '-',
        qty: pairs,
        rate,
        amount: Number(entry.totalBalance) || Number(entry.lotTotal) || pairs * rate,
        type: entry.type,
        status: entry.isExtraTransferCredit
          ? 'TRANSFER IN - EXTRA'
          : entry.isExtraCutting
            ? 'Extra Cutting'
            : entry.type === 'GIVE'
              ? 'Cutting Issued'
              : entry.type === 'RETURN'
                ? 'Cutting Returned'
                : 'Cutting Received',
        notes: entry.remarks || (entry.billNo ? `Bill #${entry.billNo}` : ''),
        isExtraCutting: Boolean(entry.isExtraCutting),
        isExtraTransferCredit: Boolean(entry.isExtraTransferCredit),
        extraTransferId: entry.extraTransferId || matchedTr?.id,
        transferredFromOrderNo: entry.transferredFromOrderNo || matchedTr?.sourceOrderNo || '',
        transferredFromCustomerName: matchedTr?.sourceCustomerName || '',
        isMismatch: Boolean(entry.isMismatch),
        mismatchConfirmed: Boolean(entry.mismatchConfirmed),
        orderArticlesAtTime: entry.orderArticlesAtTime,
        mismatchNote: entry.mismatchNote
      });
    });

    // Fallback to legacy only if no live cuttingEntries found
    if (recordsById.size === 0) {
      orderCuttingTxs
        .filter(t => !t.isDeleted && !t.hideInOrder && (Number(t.qty || t.totalQty) > 0))
        .forEach(tx => {
          const qty = Number(tx.totalQty) || Number(tx.qty) || 0;
          const rate = Number(tx.rate) || 0;
          recordsById.set(tx.id, {
            id: tx.id,
            date: tx.date,
            billNo: (tx.billNo || '').trim() || undefined,
            cutterName: tx.deletedCutterDisplay || tx.cutterName || 'Unknown Cutter',
            deletedCutterDisplay: tx.deletedCutterDisplay,
            article: tx.articleTitle || tx.article || 'Unspecified Article',
            size: tx.sizeName || tx.size || '-',
            qty,
            rate,
            amount: Number(tx.totalBalance) || Number(tx.lotTotal) || qty * rate,
            type: tx.type,
            status: tx.isExtraCutting ? 'Extra Cutting' : tx.type === 'GIVE' ? 'Cutting Issued' : tx.type === 'RETURN' ? 'Cutting Returned' : 'Cutting Received',
            notes: tx.notes || tx.remarks || '',
            isExtraCutting: Boolean(tx.isExtraCutting),
            isMismatch: Boolean(tx.isMismatch),
            mismatchConfirmed: Boolean(tx.mismatchConfirmed),
            orderArticlesAtTime: tx.orderArticlesAtTime,
            mismatchNote: tx.mismatchNote
          });
        });

      if (recordsById.size === 0) {
        orderCuttings.forEach(cutting => {
          const qty = Number(cutting.qty) || 0;
          const rate = Number(cutting.rate) || 0;
          recordsById.set(cutting.id, {
            id: cutting.id,
            date: cutting.date,
            cutterName: cutting.personName || 'Unknown Cutter',
            article: cutting.gloveType || 'Unspecified Article',
            size: cutting.size || '-',
            qty,
            rate,
            amount: Number(cutting.totalAmount) || qty * rate,
            type: cutting.status === 'Received' ? 'RECEIVE' : 'GIVE',
            status: cutting.isExtraCutting ? 'Extra Cutting' : cutting.status === 'Received' ? 'Cutting Received' : 'Cutting Issued',
            notes: cutting.notes || '',
            isLegacyCut: true,
            isExtraCutting: Boolean(cutting.isExtraCutting),
            isMismatch: Boolean(cutting.isMismatch),
            mismatchConfirmed: Boolean(cutting.mismatchConfirmed),
            orderArticlesAtTime: cutting.orderArticlesAtTime,
            mismatchNote: cutting.mismatchNote
          });
        });
      }
    }

    return [...recordsById.values()]
      .filter(record => record.qty > 0 && record.type !== 'GIVE')
      .sort((a, b) =>
        safeStringCompare(a.date, b.date) || safeStringCompare(a.id, b.id)
      );
  }, [liveOrderCuttingEntries, orderCuttingTxs, orderCuttings, extraCuttingTransfers]);

  const cuttingArticleGroups = useMemo(() => {
    const groups = new Map<string, CuttingArticleSizeGroup>();
    const normalizeArticle = (value: string) => value.trim().toLocaleLowerCase();
    const normalizeSize = (value: string) => {
      return value.trim() || '-';
    };
    const addGroup = (articleValue: string, sizeValue: string, orderedPairs = 0) => {
      const article = articleValue.trim() || 'Unspecified Article';
      const size = normalizeSize(sizeValue);
      const key = `${normalizeArticle(article)}___${normalizeArticleSize(size)}`;
      const existing = groups.get(key);
      if (existing) {
        existing.orderedPairs += orderedPairs;
        return existing;
      }
      const group: CuttingArticleSizeGroup = {
        key,
        article,
        size,
        orderedPairs,
        rows: [],
        transferOutRows: [],
        transferInRows: []
      };
      groups.set(key, group);
      return group;
    };

    validOrderItems.forEach(item => {
      const article = item.title || item.gloveType || 'Unspecified Article';
      if (item.customSizes && item.customSizes.length > 0) {
        item.customSizes.filter(cs => Number(cs.quantity) > 0 || (cs.size && cs.size.trim().length > 0)).forEach(cs => {
          addGroup(article, cs.size || '-', Number(cs.quantity) || 0);
        });
      } else {
        const sizes = item.sizes || { small: 0, medium: 0, large: 0, xl: 0, xxl: 0 };
        const sizeEntries = Object.entries(sizes).filter(([, quantity]) => Number(quantity) > 0);
        if (sizeEntries.length > 0) {
          sizeEntries.forEach(([size, quantity]) => addGroup(article, size, Number(quantity) || 0));
        } else {
          addGroup(article, item.size || '-', Number(item.originalQty) || Number(item.totalPairs) || Number(item.qty) || 0);
        }
      }
    });

    (order?.cuttingArticleSizes || []).forEach(item => addGroup(item.article, item.size));

    orderCuttingRecords.forEach(record => {
      addGroup(record.article, record.size).rows.push(record);
    });

    // Attach Transfer History per Article + Size cleanly in separate arrays (NEVER mixed into Original Cutting)
    const seenTransferOutIds = new Set<string>();
    const seenTransferInIds = new Set<string>();

    (cuttingStockTransfers || []).forEach(tr => {
      const qty = Math.abs(Number(tr.qty) || 0);
      if (qty <= 0) return;
      const dateStr = tr.date || tr.createdAt?.slice(0, 10) || '';
      const item: CuttingTransferHistoryItem = {
        id: `cst-${tr.id}`,
        sourceType: 'cutting_stock',
        rawTransferId: tr.id,
        date: dateStr,
        fromOrderId: tr.sourceOrderId,
        fromOrderNo: tr.sourceOrderNo || '',
        fromCustomerName: tr.sourceCustomerName || '',
        fromArticle: tr.sourceArticle || '',
        fromSize: tr.sourceSize || '-',
        qty,
        toOrderId: tr.targetOrderId,
        toOrderNo: tr.targetOrderNo || '',
        toCustomerName: tr.targetCustomerName || '',
        toArticle: tr.targetArticle || tr.sourceArticle || '',
        toSize: tr.targetSize || tr.sourceSize || '-',
        note: tr.notes || tr.logMessage || '',
        transferredBy: tr.createdBy || 'Admin'
      };
      if (tr.sourceOrderId === orderId) {
        addGroup(tr.sourceArticle, tr.sourceSize || '-').transferOutRows.push(item);
        seenTransferOutIds.add(tr.id);
      }
      if (tr.targetOrderId === orderId) {
        addGroup(item.toArticle, item.toSize).transferInRows.push(item);
        seenTransferInIds.add(tr.id);
      }
    });

    (extraCuttingTransfers || []).forEach(tr => {
      const qty = Math.abs(Number((tr as any).qty ?? (tr as any).transferQty ?? 0));
      if (qty <= 0) return;
      const dateStr = tr.date || tr.createdAt?.slice(0, 10) || '';
      const item: CuttingTransferHistoryItem = {
        id: `xtr-${tr.id}`,
        sourceType: 'extra_cutting',
        rawTransferId: tr.id,
        date: dateStr,
        fromOrderId: tr.sourceOrderId,
        fromOrderNo: tr.sourceOrderNo || '',
        fromCustomerName: tr.sourceCustomerName || '',
        fromArticle: tr.article || '',
        fromSize: tr.size || '-',
        qty,
        toOrderId: tr.targetOrderId,
        toOrderNo: tr.targetOrderNo || '',
        toCustomerName: tr.targetCustomerName || '',
        toArticle: tr.article || '',
        toSize: tr.size || '-',
        note: tr.logMessage || 'Extra Cutting Transfer',
        transferredBy: (tr as any).createdBy || 'Admin'
      };
      if (tr.sourceOrderId === orderId && !seenTransferOutIds.has(tr.id)) {
        addGroup(tr.article, tr.size || '-').transferOutRows.push(item);
      }
      if (tr.targetOrderId === orderId && !seenTransferInIds.has(tr.id)) {
        addGroup(tr.article, tr.size || '-').transferInRows.push(item);
      }
    });

    // Fallback for any legacy credited entry without matching transfer record
    orderCuttingRecords.forEach(r => {
      if (!r.isExtraTransferCredit) return;
      if (r.extraTransferId && seenTransferInIds.has(r.extraTransferId)) return;
      const alreadyHas = Array.from(groups.values()).some(g =>
        g.transferInRows.some(ti => ti.rawTransferId === r.extraTransferId || ti.id === `credit-${r.id}`)
      );
      if (alreadyHas) return;
      addGroup(r.article, r.size || '-').transferInRows.push({
        id: `credit-${r.id}`,
        sourceType: 'extra_cutting',
        rawTransferId: r.extraTransferId || r.id,
        date: r.date,
        fromOrderId: '',
        fromOrderNo: r.transferredFromOrderNo || '-',
        fromCustomerName: r.transferredFromCustomerName || '',
        fromArticle: r.article,
        fromSize: r.size || '-',
        qty: r.qty,
        toOrderId: orderId,
        toOrderNo: order?.orderNo || '-',
        toCustomerName: order?.customerName || '',
        toArticle: r.article,
        toSize: r.size || '-',
        note: r.notes || 'Transferred from previous order',
        transferredBy: 'Admin'
      });
    });

    return [...groups.values()]
      .map(g => ({
        ...g,
        rows: [...g.rows].sort((a, b) => safeStringCompare(a.date, b.date) || safeStringCompare(a.id, b.id)),
        transferOutRows: [...g.transferOutRows].sort((a, b) => safeStringCompare(a.date, b.date) || safeStringCompare(a.id, b.id)),
        transferInRows: [...g.transferInRows].sort((a, b) => safeStringCompare(a.date, b.date) || safeStringCompare(a.id, b.id))
      }))
      .filter(group => {
        if (
          group.orderedPairs <= 0 &&
          group.rows.length === 0 &&
          group.transferOutRows.length === 0 &&
          group.transferInRows.length === 0
        ) {
          return false;
        }
        const isGhostMatrix = (group.article.includes('Size Matrix') || group.article.includes('/ Matrix')) && group.orderedPairs <= 0;
        return !isGhostMatrix;
      })
      .sort((a, b) =>
        a.article.localeCompare(b.article) || a.size.localeCompare(b.size)
      );
  }, [validOrderItems, order?.cuttingArticleSizes, order?.orderNo, order?.customerName, orderCuttingRecords, extraCuttingTransfers, cuttingStockTransfers, orderId]);

  const orderTransferOutList = useMemo(
    () =>
      cuttingArticleGroups
        .flatMap(g => g.transferOutRows)
        .sort((a, b) => safeStringCompare(b.date, a.date) || safeStringCompare(b.id, a.id)),
    [cuttingArticleGroups]
  );

  const orderTransferInList = useMemo(
    () =>
      cuttingArticleGroups
        .flatMap(g => g.transferInRows)
        .sort((a, b) => safeStringCompare(b.date, a.date) || safeStringCompare(b.id, a.id)),
    [cuttingArticleGroups]
  );

  // Single Source of Truth Delivery Engine (Zero Size-10 guessing, supports Return Inward)
  const orderDeliveryBreakdown = useMemo(() => {
    if (!order) {
      return {
        entries: [],
        outwardEntries: [],
        returnInwardEntries: [],
        grossDeliveredPairs: 0,
        returnInwardPairs: 0,
        netDeliveredPairs: 0,
        deliveredByArtSize: new Map<string, number>(),
        deliveredByArticle: new Map<string, number>(),
        unspecifiedSizeByArticle: new Map<string, number>(),
        hasUnspecifiedSizeEntries: false
      };
    }
    return getOrderDeliveryBreakdown({
      order,
      deliveryHistory: deliveryHistory || [],
      orderDispatchHistory: orderDispatchHistory || [],
      deletedDeliveryIds: deletedDeliveryIdsList,
      exportBills: exportBills || []
    });
  }, [order, deliveryHistory, orderDispatchHistory, deletedDeliveryIdsList, exportBills]);

  const getSizeDelivered = (article: string, size: string) =>
    orderDerivedMetrics?.getSizeMetrics(article, size)?.delivered ??
    (orderDeliveryBreakdown.deliveredByArtSize.get(`${normalizeTextKey(article)}___${canonicalSizeKey(size)}`) || 0);

  const getArticleDelivered = (article: string) => {
    const artKey = normalizeTextKey(article);
    if (orderDerivedMetrics?.sizeRows && orderDerivedMetrics.sizeRows.length > 0) {
      const matched = orderDerivedMetrics.sizeRows.filter(sr => normalizeTextKey(sr.article) === artKey);
      if (matched.length > 0) {
        return matched.reduce((sum, sr) => sum + sr.delivered, 0);
      }
    }
    return orderDeliveryBreakdown.deliveredByArticle.get(artKey) || 0;
  };

  const getSizeCuttingReceived = (article: string, size: string) =>
    orderDerivedMetrics?.getSizeMetrics(article, size)?.cuttingReceived ?? 0;

  const getDeliveryPassGroupKey = (r: {
    id: string;
    deliveryGroupId?: string;
    entryType: 'delivery' | 'return_inward';
    gatePassNo?: string;
    returnNo?: string;
    hasExplicitPassNo?: boolean;
    date?: string;
  }) => {
    const rawToken = (r.entryType === 'return_inward' ? (r.returnNo || r.gatePassNo || '') : (r.gatePassNo || '')).trim().toLowerCase();
    const prefix = r.entryType === 'return_inward' ? 'ret' : 'del';
    if (r.deliveryGroupId) {
      return `${prefix}-grp:${r.deliveryGroupId}`;
    }
    const autoPattern = r.entryType === 'return_inward' ? /^rt-\d+$/i : /^gp-\d+$/i;
    const canGroupByPass = Boolean(r.hasExplicitPassNo ?? (rawToken && rawToken !== '-' && !autoPattern.test(rawToken)));
    if (canGroupByPass && rawToken && rawToken !== '-') {
      return `${prefix}-gp:${rawToken}___${toPlainDateYMD(r.date) || r.date || ''}`;
    }
    return `${prefix}-id:${r.id}`;
  };

  const orderDeliveryRecords = useMemo(() => {
    const normalize = (s: string) => (s || '').trim().toLowerCase();
    const list: OrderDeliveryRow[] = orderDeliveryBreakdown.entries.map((entry, idx) => {
      const isReturn = entry.entryType === 'return_inward';
      const matchingItem = order?.items?.find(
        i => normalize(i.title || i.gloveType || i.article || '') === normalize(entry.article)
      );
      const rate = entry.rate !== undefined && entry.rate !== null
        ? Number(entry.rate)
        : Number(matchingItem?.rate) || 0;
      const amount = Number(entry.amount) || entry.qty * rate;
      const cleanSize = entry.hasExplicitSize ? entry.size : 'Unspecified';
      const billNo = (entry.billNo || '').trim() || '-';
      const gatePassNo = isReturn
        ? (entry.returnNo || entry.gatePassNo || (entry.deliveryGroupId ? `RT-${entry.deliveryGroupId.slice(-4).toUpperCase()}` : `RT-${String(idx + 1).padStart(2, '0')}`))
        : (entry.gatePassNo || (entry.deliveryGroupId ? `GP-${entry.deliveryGroupId.slice(-4).toUpperCase()}` : `GP-${String(idx + 1).padStart(3, '0')}`));
      const signedQty = isReturn ? -entry.qty : entry.qty;

      return {
        id: entry.id,
        deliveryGroupId: entry.deliveryGroupId,
        entryType: entry.entryType,
        returnNo: entry.returnNo,
        hasExplicitPassNo: entry.hasExplicitPassNo,
        returnReason: entry.returnReason,
        returnNote: entry.returnNote,
        date: entry.date,
        billNo,
        gatePassNo,
        article: entry.article || order?.items?.[0]?.title || 'Article',
        size: cleanSize,
        qty: entry.qty,
        signedQty,
        rate,
        amount,
        deliveredTo: entry.customerName || order?.customerName || '',
        vehicleNo: entry.vehicleNo || '',
        driverName: entry.driverName || '',
        biltyNo: entry.biltyNo || '',
        status: isReturn ? 'Return Inward' : 'Delivered',
        balanceRemaining: 0,
        notes: entry.returnNote || entry.notes || ''
      };
    });

    // Sort chronologically ascending to compute exact running Net Remaining Balance
    list.sort((a, b) => safeStringCompare(a.date, b.date) || safeStringCompare(a.id, b.id));

    let runningNetDelivered = 0;
    const computed = list.map(item => {
      runningNetDelivered += item.signedQty;
      return {
        ...item,
        balanceRemaining: totalOriginalPairs - runningNetDelivered
      };
    });

    return [...computed].reverse();
  }, [orderDeliveryBreakdown, order, totalOriginalPairs]);

  const orderSyncCheck = useMemo(() => {
    if (!order || !orderDerivedMetrics) {
      return { isSynced: true, topDelivered: 0, historyDelivered: 0, sectionADelivered: 0, message: '' };
    }
    const topDelivered = orderDeliveryBreakdown.netDeliveredPairs;
    const historyDelivered = orderDeliveryRecords.reduce((s, r) => s + r.signedQty, 0);
    const sectionADelivered = orderDerivedMetrics
      ? orderDerivedMetrics.delivered
      : (validOrderItems.reduce((sum, item) => {
          const art = item.title || item.gloveType || item.article || 'Glove Article';
          return sum + (orderDeliveryBreakdown.deliveredByArticle.get(normalizeTextKey(art)) || 0);
        }, 0) || topDelivered);

    const articleWiseCutting = orderDerivedMetrics.sizeRows.reduce(
      (sum, r) => sum + (orderDerivedMetrics.getSizeMetrics(r.article, r.size)?.cuttingReceived ?? 0),
      0
    );
    const cuttingHistoryCutting = cuttingArticleGroups.reduce(
      (sum, g) => sum + (orderDerivedMetrics.getSizeMetrics(g.article, g.size)?.cuttingReceived ?? 0),
      0
    );
    const summaryCutting = orderDerivedMetrics.cuttingReceived;

    const check = verifyOrderSyncConsistency(orderDerivedMetrics, {
      topDelivered,
      historyDelivered,
      sectionADelivered,
      articleWiseCutting,
      cuttingHistoryCutting,
      summaryCutting
    });
    return {
      ...check,
      topDelivered,
      historyDelivered,
      sectionADelivered
    };
  }, [order, orderDerivedMetrics, orderDeliveryBreakdown, orderDeliveryRecords, validOrderItems, cuttingArticleGroups]);

  const lastMismatchRefetchKeyRef = useRef<string>('');
  useEffect(() => {
    if (order && !orderSyncCheck.isSynced) {
      console.warn('[OrderSyncError]', order.orderNo, orderSyncCheck.message);
      const mismatchKey = `${order.id}::${orderSyncCheck.message}`;
      if (lastMismatchRefetchKeyRef.current !== mismatchKey && forceRefetchFromFirebase) {
        lastMismatchRefetchKeyRef.current = mismatchKey;
        void forceRefetchFromFirebase();
      }
    } else if (order && orderSyncCheck.isSynced) {
      lastMismatchRefetchKeyRef.current = '';
    }
  }, [order, orderSyncCheck, forceRefetchFromFirebase]);

  const totalGrossDeliveredPairs = orderDeliveryBreakdown.grossDeliveredPairs;
  const totalReturnInwardPairs = orderDeliveryBreakdown.returnInwardPairs;
  const totalDeliveredPairs = orderDeliveryBreakdown.netDeliveredPairs;
  const remainingToDeliverPairs = totalOriginalPairs - totalDeliveredPairs;
  const hasUnspecifiedDeliverySizes = orderDeliveryBreakdown.hasUnspecifiedSizeEntries;

  const filteredDeliveryRecords = useMemo(() => {
    const gpFilterNorm = deliveryGatePassFilter.trim().toLowerCase();
    const q = deliverySearch.trim().toLowerCase();
    const filtered = orderDeliveryRecords.filter(r => {
      if (deliveryEntryFilter === 'delivery' && r.entryType !== 'delivery') return false;
      if (deliveryEntryFilter === 'return_inward' && r.entryType !== 'return_inward') return false;
      const rDate = toPlainDateYMD(r.date) || r.date || '';
      if (deliveryDateFrom && rDate && rDate < deliveryDateFrom) return false;
      if (deliveryDateTo && rDate && rDate > deliveryDateTo) return false;
      if (gpFilterNorm) {
        const gpStr = (r.gatePassNo || '').toLowerCase();
        const rtStr = (r.returnNo || '').toLowerCase();
        if (!gpStr.includes(gpFilterNorm) && !rtStr.includes(gpFilterNorm)) return false;
      }
      if (deliveryArticleFilter !== 'all') {
        if ((r.article || '').trim().toLowerCase() !== deliveryArticleFilter.trim().toLowerCase()) return false;
      }
      if (!q) return true;
      return (
        r.gatePassNo.toLowerCase().includes(q) ||
        (r.returnNo || '').toLowerCase().includes(q) ||
        r.billNo.toLowerCase().includes(q) ||
        r.article.toLowerCase().includes(q) ||
        r.size.toLowerCase().includes(q) ||
        r.vehicleNo.toLowerCase().includes(q) ||
        r.driverName.toLowerCase().includes(q) ||
        r.biltyNo.toLowerCase().includes(q) ||
        r.deliveredTo.toLowerCase().includes(q) ||
        (r.returnReason || '').toLowerCase().includes(q)
      );
    });
    // Sort: Newest Date first, then Gate Pass No descending, then Article A-Z
    return [...filtered].sort((a, b) => {
      const dateA = toPlainDateYMD(a.date) || a.date || '';
      const dateB = toPlainDateYMD(b.date) || b.date || '';
      if (dateA !== dateB) return dateB.localeCompare(dateA);
      const gpA = (a.entryType === 'return_inward' ? (a.returnNo || a.gatePassNo) : a.gatePassNo) || '';
      const gpB = (b.entryType === 'return_inward' ? (b.returnNo || b.gatePassNo) : b.gatePassNo) || '';
      const gpCmp = gpB.localeCompare(gpA, undefined, { numeric: true });
      if (gpCmp !== 0) return gpCmp;
      const artCmp = (a.article || '').localeCompare(b.article || '');
      if (artCmp !== 0) return artCmp;
      return (a.size || '').localeCompare(b.size || '', undefined, { numeric: true });
    });
  }, [
    orderDeliveryRecords,
    deliveryEntryFilter,
    deliveryDateFrom,
    deliveryDateTo,
    deliveryGatePassFilter,
    deliveryArticleFilter,
    deliverySearch
  ]);

  const deliveryArticleFilterOptions = useMemo(() => {
    const seen = new Map<string, string>();
    validOrderItems.forEach(itm => {
      const name = (itm.title || itm.gloveType || itm.article || '').trim();
      if (name && !seen.has(name.toLowerCase())) seen.set(name.toLowerCase(), name);
    });
    orderDeliveryRecords.forEach(r => {
      const name = (r.article || '').trim();
      if (name && !seen.has(name.toLowerCase())) seen.set(name.toLowerCase(), name);
    });
    return Array.from(seen.values()).sort((a, b) => a.localeCompare(b));
  }, [validOrderItems, orderDeliveryRecords]);

  const openGatePassSlipForRow = (row: OrderDeliveryRow, explicitGroupItems?: OrderDeliveryRow[]) => {
    let rowsToUse: OrderDeliveryRow[] = [];
    if (explicitGroupItems && explicitGroupItems.length > 0) {
      rowsToUse = explicitGroupItems;
    } else {
      const targetKey = getDeliveryPassGroupKey(row);
      const matchingRows = orderDeliveryRecords.filter(r => getDeliveryPassGroupKey(r) === targetKey);
      rowsToUse = matchingRows.length > 0 ? matchingRows : [row];
    }
    const totalSlipQty = rowsToUse.reduce((s, r) => s + Math.abs(Number(r.qty) || 0), 0);
    const totalSlipAmt = rowsToUse.reduce((s, r) => s + (Number(r.amount) || 0), 0);
    const uniqueArts = Array.from(new Set(rowsToUse.map(r => r.article)));
    setSelectedGatePass({
      ...rowsToUse[0],
      gatePassNo: rowsToUse[0].entryType === 'return_inward' ? (rowsToUse[0].returnNo || rowsToUse[0].gatePassNo) : rowsToUse[0].gatePassNo,
      article: uniqueArts.join(', '),
      size: rowsToUse.length === 1 ? rowsToUse[0].size : `${rowsToUse.length} item(s)`,
      qty: totalSlipQty,
      amount: totalSlipAmt,
      bulkItems: rowsToUse.map(r => ({
        id: r.id,
        article: r.article,
        size: r.size,
        qty: Math.abs(Number(r.qty) || 0)
      }))
    });
  };

  // Catalog of ONLY this order's articles & their live ordered / net delivered / balance per size (No Size-10 guessing)
  const orderArticleCatalog = useMemo(() => {
    const normArt = (s: string) => normalizeTextKey(s);
    const normSize = (s: string) => canonicalSizeKey(s);
    const map = new Map<string, {
      article: string;
      sizes: Array<{ size: string; ordered: number; delivered: number; balance: number }>;
    }>();

    validOrderItems.forEach(item => {
      const article = (item.title || item.gloveType || item.article || 'Unspecified Article').trim();
      const origQty = Number(item.originalQty) || Number(item.totalPairs) || Number(item.qty) || 0;
      let rawSizes: Array<{ size: string; quantity: number }> = [];
      if (item.customSizes && item.customSizes.length > 0) {
        rawSizes = item.customSizes
          .filter(cs => Number(cs.quantity) > 0 || (cs.size && cs.size.trim().length > 0))
          .map(cs => ({ size: (cs.size || 'Standard').trim(), quantity: Number(cs.quantity || 0) }));
      } else if (item.size) {
        const rawSize = item.size;
        const cleanSize = rawSize === '10000' || rawSize === '10,000' || rawSize === String(origQty) ? 'Standard' : rawSize;
        rawSizes = [{ size: cleanSize.trim(), quantity: origQty }];
      } else {
        const sz = Object.entries(item.sizes || {}).filter(([, q]) => Number(q) > 0);
        rawSizes = sz.length
          ? sz.map(([s, q]) => ({ size: s.toUpperCase(), quantity: Number(q || 0) }))
          : [{ size: 'Standard', quantity: origQty }];
      }

      const artKey = normArt(article);
      let entry = map.get(artKey);
      if (!entry) {
        entry = { article, sizes: [] };
        map.set(artKey, entry);
      }

      rawSizes.forEach(sr => {
        const existingSize = entry!.sizes.find(s => normSize(s.size) === normSize(sr.size));
        if (existingSize) {
          existingSize.ordered += sr.quantity;
        } else {
          entry!.sizes.push({ size: sr.size, ordered: sr.quantity, delivered: 0, balance: sr.quantity });
        }
      });
    });

    (order?.cuttingArticleSizes || []).forEach(cas => {
      const art = (cas.article || '').trim();
      const sz = (cas.size || 'Standard').trim() || 'Standard';
      if (!art) return;
      const artKey = normArt(art);
      let entry = map.get(artKey);
      if (!entry) {
        entry = { article: art, sizes: [] };
        map.set(artKey, entry);
      }
      if (!entry.sizes.some(s => normSize(s.size) === normSize(sz))) {
        entry.sizes.push({ size: sz, ordered: 0, delivered: 0, balance: 0 });
      }
    });

    (orderDerivedMetrics?.sizeRows || []).forEach(sr => {
      const art = (sr.article || '').trim();
      const sz = (sr.size || 'Standard').trim() || 'Standard';
      if (!art) return;
      const artKey = normArt(art);
      let entry = map.get(artKey);
      if (!entry) {
        entry = { article: art, sizes: [] };
        map.set(artKey, entry);
      }
      if (!entry.sizes.some(s => normSize(s.size) === normSize(sz))) {
        entry.sizes.push({ size: sz, ordered: 0, delivered: 0, balance: 0 });
      }
    });

    const result = Array.from(map.values()).map(artEntry => {
      const sizeList = artEntry.sizes.map(sz => {
        const delivered = getSizeDelivered(artEntry.article, sz.size);
        return {
          size: sz.size,
          ordered: sz.ordered,
          delivered,
          balance: sz.ordered - delivered
        };
      });
      sizeList.sort((a, b) => {
        const numA = parseFloat(a.size);
        const numB = parseFloat(b.size);
        if (!isNaN(numA) && !isNaN(numB)) return numA - numB;
        return a.size.localeCompare(b.size, undefined, { numeric: true });
      });
      return { article: artEntry.article, sizes: sizeList };
    });

    return result;
  }, [validOrderItems, order?.cuttingArticleSizes, orderDeliveryBreakdown, orderDerivedMetrics]);

  // Group Delivery History strictly by Gate Pass Number (never scattered per article), attaching Return Inward entries to matching Gate Passes when linked
  const allDeliveryPassGroups = useMemo(() => {
    type PassGroup = {
      key: string;
      isBulk: boolean;
      entryType: 'delivery' | 'return_inward';
      gatePassNo: string;
      billNo: string;
      date: string;
      deliveredTo: string;
      totalQty: number;
      totalAmount: number;
      balanceRemaining: number;
      items: OrderDeliveryRow[];
      returnItems: OrderDeliveryRow[];
      primaryRow: OrderDeliveryRow;
    };

    const groups: PassGroup[] = [];
    const outwardByKey = new Map<string, PassGroup>();
    const returnByKey = new Map<string, PassGroup>();

    // 1. Group all Outward Deliveries using the shared pass key helper
    orderDeliveryRecords
      .filter(r => r.entryType === 'delivery')
      .forEach(row => {
        const key = getDeliveryPassGroupKey(row);
        const existing = outwardByKey.get(key);
        if (existing) {
          existing.items.push(row);
          existing.isBulk = existing.items.length > 1 || Boolean(row.deliveryGroupId);
        } else {
          const created: PassGroup = {
            key,
            isBulk: Boolean(row.deliveryGroupId),
            entryType: 'delivery',
            gatePassNo: row.gatePassNo,
            billNo: row.billNo,
            date: row.date,
            deliveredTo: row.deliveredTo,
            totalQty: Math.abs(Number(row.qty) || 0),
            totalAmount: Number(row.amount) || 0,
            balanceRemaining: row.balanceRemaining,
            items: [row],
            returnItems: [],
            primaryRow: row
          };
          outwardByKey.set(key, created);
          groups.push(created);
        }
      });

    // 2. Group all Return Inward Gate Passes using the shared pass key helper
    orderDeliveryRecords
      .filter(r => r.entryType === 'return_inward')
      .forEach(row => {
        const rKey = getDeliveryPassGroupKey(row);
        const existingRet = returnByKey.get(rKey);
        if (existingRet) {
          existingRet.items.push(row);
          existingRet.isBulk = existingRet.items.length > 1 || Boolean(row.deliveryGroupId);
        } else {
          const createdRet: PassGroup = {
            key: rKey,
            isBulk: Boolean(row.deliveryGroupId),
            entryType: 'return_inward',
            gatePassNo: row.returnNo || row.gatePassNo,
            billNo: row.billNo,
            date: row.date,
            deliveredTo: row.deliveredTo,
            totalQty: Math.abs(Number(row.qty) || 0),
            totalAmount: Number(row.amount) || 0,
            balanceRemaining: row.balanceRemaining,
            items: [row],
            returnItems: [],
            primaryRow: row
          };
          returnByKey.set(rKey, createdRet);
          groups.push(createdRet);
        }
      });

    // Always recompute totalQty and totalAmount across ALL lines in each pass group
    groups.forEach(grp => {
      grp.items.sort((a, b) => {
        const artCmp = (a.article || '').localeCompare(b.article || '');
        if (artCmp !== 0) return artCmp;
        return (a.size || '').localeCompare(b.size || '', undefined, { numeric: true });
      });
      grp.totalQty = grp.items.reduce((s, r) => s + Math.abs(Number(r.qty) || 0), 0);
      grp.totalAmount = grp.items.reduce((s, r) => s + (Number(r.amount) || 0), 0);
      grp.isBulk = grp.items.length > 1 || Boolean(grp.primaryRow.deliveryGroupId);
    });

    // Compute exact chronological post-pass Balance Remaining across all grouped passes
    groups.sort((a, b) => {
      const dateA = toPlainDateYMD(a.date) || a.date || '';
      const dateB = toPlainDateYMD(b.date) || b.date || '';
      if (dateA !== dateB) return dateA.localeCompare(dateB);
      const gpCmp = (a.gatePassNo || '').localeCompare(b.gatePassNo || '', undefined, { numeric: true });
      if (gpCmp !== 0) return gpCmp;
      return safeStringCompare(a.primaryRow.id, b.primaryRow.id);
    });
    let runningNet = 0;
    groups.forEach(grp => {
      runningNet += grp.entryType === 'return_inward' ? -grp.totalQty : grp.totalQty;
      grp.balanceRemaining = totalOriginalPairs - runningNet;
    });

    // Keep newest Date first, then Gate Pass No descending
    groups.sort((a, b) => {
      const dateA = toPlainDateYMD(a.date) || a.date || '';
      const dateB = toPlainDateYMD(b.date) || b.date || '';
      if (dateA !== dateB) return dateB.localeCompare(dateA);
      const gpCmp = (b.gatePassNo || '').localeCompare(a.gatePassNo || '', undefined, { numeric: true });
      if (gpCmp !== 0) return gpCmp;
      return safeStringCompare(b.primaryRow.id, a.primaryRow.id);
    });
    return groups;
  }, [orderDeliveryRecords, totalOriginalPairs]);

  const deliveryPassGroups = useMemo(() => {
    const q = deliverySearch.trim().toLowerCase();
    return allDeliveryPassGroups.filter(grp => {
      if (deliveryEntryFilter === 'delivery' && grp.entryType !== 'delivery') return false;
      if (deliveryEntryFilter === 'return_inward') {
        if (grp.entryType !== 'return_inward' && grp.returnItems.length === 0) return false;
      }
      if (!q) return true;
      const allRows = [...grp.items, ...grp.returnItems];
      const formattedDate = (formatDate(grp.date) || '').toLowerCase();
      return (
        grp.gatePassNo.toLowerCase().includes(q) ||
        grp.billNo.toLowerCase().includes(q) ||
        grp.date.toLowerCase().includes(q) ||
        formattedDate.includes(q) ||
        grp.deliveredTo.toLowerCase().includes(q) ||
        allRows.some(
          r =>
            r.article.toLowerCase().includes(q) ||
            r.size.toLowerCase().includes(q) ||
            r.vehicleNo.toLowerCase().includes(q) ||
            r.driverName.toLowerCase().includes(q) ||
            r.biltyNo.toLowerCase().includes(q) ||
            (r.returnNo || '').toLowerCase().includes(q) ||
            (r.returnReason || '').toLowerCase().includes(q)
        )
      );
    });
  }, [allDeliveryPassGroups, deliveryEntryFilter, deliverySearch]);

  // Stock vs Order Sync Verification (Flags 0-0 deleted/re-added or un-synced articles)
  const orderStockSyncInfo = useMemo(() => {
    const liveArticles = getDistinctArticles ? getDistinctArticles() : [];
    const norm = (s: string) => (s || '').trim().toLowerCase();
    const deletedSet = new Set(
      (deletedProductsList || []).map(d => norm(d.name || d.displayName || d.id))
    );

    const articleNames = Array.from(
      new Set([
        ...validOrderItems.map(i => (i.title || i.gloveType || i.article || '').trim()).filter(Boolean),
        ...orderDeliveryRecords.map(d => (d.article || '').trim()).filter(Boolean)
      ])
    );

    const issues: Array<{
      article: string;
      isDeletedInStock: boolean;
      orderCuttingReceived: number;
      orderDelivered: number;
      stockIn: number;
      stockOut: number;
      stockAvailable: number;
      diff: number;
      reason: string;
    }> = [];

    articleNames.forEach(artName => {
      const key = norm(artName);
      if (!key) return;

      const orderCuttingReceived = orderDerivedMetrics
        ? orderDerivedMetrics.sizeRows
            .filter(sr => norm(sr.article) === key)
            .reduce((s, sr) => s + sr.cuttingReceived, 0)
        : Math.max(
            0,
            liveOrderCuttingEntries
              .filter(e => e.type === 'RECEIVE' && !e.isExtraTransferCredit && norm(e.articleTitle || e.article || '') === key)
              .reduce((s, e) => s + Math.abs(Number(e.pairs ?? (e as any).totalQty) || 0), 0) -
              liveOrderCuttingEntries
                .filter(e => e.type === 'RETURN' && !e.isExtraTransferCredit && norm(e.articleTitle || e.article || '') === key)
                .reduce((s, e) => s + Math.abs(Number(e.pairs ?? (e as any).totalQty) || 0), 0)
          );

      const orderDelivered = orderDerivedMetrics
        ? orderDerivedMetrics.sizeRows
            .filter(sr => norm(sr.article) === key)
            .reduce((s, sr) => s + sr.delivered, 0)
        : orderDeliveryRecords
            .filter(d => norm(d.article) === key)
            .reduce((s, d) => s + d.signedQty, 0);

      if (orderCuttingReceived === 0 && orderDelivered === 0) return;

      const liveStock = liveArticles.find(a => norm(a.articleName) === key);
      const isDeletedInStock = deletedSet.has(key);
      const stockIn = liveStock?.totalIn || 0;
      const stockOut = liveStock?.totalOut || 0;
      const stockAvailable = liveStock?.availableStock || 0;

      const stockDocsForArt = (stockManagement || []).filter(
        s => !(s as any).isDeleted && norm(s.article || s.articleName || '') === key
      );
      const stockDocPairs = stockDocsForArt.reduce((s, docItem) => s + (Number(docItem.qty ?? docItem.balance) || 0), 0);

      const missingInStock = isDeletedInStock || !liveStock;
      const cuttingNotSynced = orderCuttingReceived > 0 && stockIn < orderCuttingReceived;
      const deliveryNotSynced = orderDelivered > 0 && stockOut < orderDelivered;
      const sizeDocMismatch = liveStock !== undefined && stockDocsForArt.length === 0 && (stockIn > 0 || stockOut > 0);
      const sizeSumMismatch = liveStock !== undefined && stockDocsForArt.length > 0 && stockDocPairs !== stockAvailable;

      if (missingInStock || cuttingNotSynced || deliveryNotSynced || sizeDocMismatch || sizeSumMismatch) {
        const diff = Math.max(
          Math.abs(orderCuttingReceived - stockIn),
          Math.abs(orderDelivered - stockOut),
          Math.abs(stockAvailable - stockDocPairs)
        );
        const reasons: string[] = [];
        if (isDeletedInStock) reasons.push('Article was deleted in Stock');
        else if (!liveStock) reasons.push('Missing in Stock Directory');
        if (cuttingNotSynced) reasons.push(`Cutting Received (${orderCuttingReceived.toLocaleString()}) > Stock IN (${stockIn.toLocaleString()})`);
        if (deliveryNotSynced) reasons.push(`Delivered (${orderDelivered.toLocaleString()}) > Stock OUT (${stockOut.toLocaleString()})`);
        if (sizeDocMismatch || sizeSumMismatch) reasons.push('Size inventory balance needs rebuild');

        issues.push({
          article: artName,
          isDeletedInStock,
          orderCuttingReceived,
          orderDelivered,
          stockIn,
          stockOut,
          stockAvailable,
          diff,
          reason: reasons.join(' • ')
        });
      }
    });

    return {
      isOutOfSync: issues.length > 0,
      issues,
      articleNames
    };
  }, [getDistinctArticles, deletedProductsList, validOrderItems, orderDerivedMetrics, orderDeliveryRecords, liveOrderCuttingEntries, stockManagement]);

  // Extra Cutting Stock rows & transfer logs for this order (must stay before early return)
  const orderExtraCuttingStockRows = useMemo(() => {
    const normArt = (s: string) => normalizeTextKey(s);
    const normSz = (s: string) => canonicalSizeKey(s);
    const map = new Map<string, {
      key: string;
      article: string;
      size: string;
      ordered: number;
      cuttingReceived: number;
      latestDate: string;
    }>();

    const ensureEntry = (article: string, size: string) => {
      const cleanArt = (article || 'Article').trim();
      const cleanSize = (size || 'Standard').trim() || 'Standard';
      const key = `${normArt(cleanArt)}___${normSz(cleanSize)}`;
      let entry = map.get(key);
      if (!entry) {
        entry = { key, article: cleanArt, size: cleanSize, ordered: 0, cuttingReceived: 0, latestDate: '' };
        map.set(key, entry);
      }
      return entry;
    };

    if (orderDerivedMetrics) {
      orderDerivedMetrics.sizeRows.forEach(sr => {
        const entry = ensureEntry(sr.article, sr.size);
        entry.ordered = sr.ordered;
        entry.cuttingReceived = sr.cuttingReceived;
      });
    } else {
      validOrderItems.forEach(item => {
        const art = (item.title || item.gloveType || item.article || 'Article').trim();
        if (item.customSizes && item.customSizes.length > 0) {
          item.customSizes.forEach(cs => {
            ensureEntry(art, cs.size || 'Standard').ordered += Number(cs.quantity) || 0;
          });
        } else {
          const sizeEntries = Object.entries(item.sizes || {}).filter(([, q]) => Number(q) > 0);
          if (sizeEntries.length > 0) {
            sizeEntries.forEach(([sz, q]) => {
              ensureEntry(art, sz).ordered += Number(q) || 0;
            });
          } else {
            ensureEntry(art, item.size || 'Standard').ordered += Number(item.originalQty) || Number(item.totalPairs) || Number(item.qty) || 0;
          }
        }
      });

      liveOrderCuttingEntries.forEach(e => {
        if (e.isDeleted) return;
        if (e.type !== 'RECEIVE' && e.type !== 'RETURN') return;
        const art = (e.articleTitle || e.article || '').trim();
        if (!art || art.includes(',')) return;
        const sz = (e.sizeName || e.size || 'Standard').trim() || 'Standard';
        const qty = Math.abs(Number(e.pairs ?? (e as any).totalQty ?? e.quantity ?? 0));
        if (qty <= 0) return;
        const entry = ensureEntry(art, sz);
        if (e.type === 'RECEIVE') {
          entry.cuttingReceived += qty;
        } else {
          entry.cuttingReceived -= qty;
        }
      });
    }

    liveOrderCuttingEntries.forEach(e => {
      if (e.isDeleted || e.type !== 'RECEIVE') return;
      const art = (e.articleTitle || e.article || '').trim();
      if (!art || art.includes(',')) return;
      const sz = (e.sizeName || e.size || 'Standard').trim() || 'Standard';
      const entry = map.get(`${normArt(art)}___${normSz(sz)}`);
      if (entry && e.date && (!entry.latestDate || e.date > entry.latestDate)) {
        entry.latestDate = e.date;
      }
    });

    return Array.from(map.values())
      .map(row => {
        const metricsRow = orderDerivedMetrics?.getSizeMetrics(row.article, row.size);
        const rawExtra = Math.max(0, row.cuttingReceived - row.ordered);
        const delivered = metricsRow
          ? metricsRow.delivered
          : orderDeliveryRecords
              .filter(
                d =>
                  normArt(d.article) === normArt(row.article) &&
                  normSz(d.size) === normSz(row.size)
              )
              .reduce((s, d) => s + d.signedQty, 0);
        const extraDelivered = Math.max(0, delivered - row.ordered);
        const transferredOut = extraCuttingTransfers
          .filter(
            t =>
              t.sourceOrderId === orderId &&
              normArt(t.article) === normArt(row.article) &&
              normSz(t.size) === normSz(row.size)
          )
          .reduce((s, t) => s + (Number(t.qty) || 0), 0);
        const soldOut = extraCuttingSales
          .filter(
            s =>
              s.sourceOrderId === orderId &&
              normArt(s.article) === normArt(row.article) &&
              normSz(s.size) === normSz(row.size)
          )
          .reduce((s, rec) => s + (Number(rec.qty) || 0), 0);
        const usedOut = transferredOut + soldOut;
        const available = Math.max(0, rawExtra - extraDelivered - usedOut);
        const status: 'Available' | 'Partially Transferred' | 'Transferred' | 'Sold Out' | 'Transferred / Sold Out' =
          available > 0 && usedOut === 0 && extraDelivered === 0
            ? 'Available'
            : available > 0
              ? 'Partially Transferred'
              : soldOut > 0 && transferredOut === 0
                ? 'Sold Out'
                : soldOut > 0 && transferredOut > 0
                  ? 'Transferred / Sold Out'
                  : 'Transferred';
        return {
          ...row,
          delivered,
          extraDelivered,
          rawExtra,
          transferredOut,
          soldOut,
          usedOut,
          available,
          dateAdded: toPlainDateYMD(row.latestDate || order?.orderDate) || getTodayKarachiDate(),
          status
        };
      })
      .filter(r => r.rawExtra > 0 || (r.usedOut > 0 && r.cuttingReceived > 0));
  }, [validOrderItems, liveOrderCuttingEntries, orderDeliveryRecords, extraCuttingTransfers, extraCuttingSales, orderId, order?.orderDate]);

  const orderExtraTransferLogs = useMemo(() => {
    return extraCuttingTransfers
      .filter(t => t.sourceOrderId === orderId || t.targetOrderId === orderId)
      .sort((a, b) => (b.date || b.createdAt).localeCompare(a.date || a.createdAt));
  }, [extraCuttingTransfers, orderId]);

  const orderBalanceTransferLogs = useMemo(() => {
    return balanceTransfers
      .filter(t => t.sourceOrderId === orderId || t.targetOrderId === orderId)
      .sort((a, b) => (b.date || b.createdAt).localeCompare(a.date || a.createdAt));
  }, [balanceTransfers, orderId]);

  const orderRemainingBalanceSizes = useMemo(() => {
    return orderArticleCatalog.flatMap(art =>
      art.sizes
        .filter(sz => sz.balance > 0)
        .map(sz => ({
          article: art.article,
          size: sz.size,
          ordered: sz.ordered,
          delivered: sz.delivered,
          availableBalance: sz.balance
        }))
    );
  }, [orderArticleCatalog]);

  const totalAvailableBalancePairs = useMemo(
    () => orderRemainingBalanceSizes.reduce((s, r) => s + r.availableBalance, 0),
    [orderRemainingBalanceSizes]
  );

  const totalAvailableExtraPairs = useMemo(
    () => orderExtraCuttingStockRows.reduce((s, r) => s + r.available, 0),
    [orderExtraCuttingStockRows]
  );

  const orderExportBills = useMemo(() => {
    if (!order) return [];
    return exportBills
      .filter(b => doesBillBelongToOrder(b, order))
      .sort((a, b) => (b.date || b.createdAt || '').localeCompare(a.date || a.createdAt || ''));
  }, [exportBills, order]);

  const matchedExportBill = orderExportBills[0] || null;

  const orderBillSummary = useMemo(() => {
    const sizeCatalog = orderArticleCatalog.flatMap(art =>
      art.sizes.map(sz => ({
        article: art.article,
        size: sz.size,
        ordered: sz.ordered,
        delivered: sz.delivered
      }))
    );
    return computeOrderBillSummary({
      orderExportBills,
      sizeCatalog,
      validOrderItems,
      totalOriginalPairs,
      totalDeliveredPairs
    });
  }, [orderExportBills, orderArticleCatalog, totalOriginalPairs, totalDeliveredPairs, validOrderItems]);

  if (!order) {
    return (
      <div className="bg-white rounded-2xl p-8 text-center text-slate-500 max-w-2xl mx-auto border border-slate-200 shadow-sm mt-8">
        <AlertCircle className="w-12 h-12 text-rose-500 mx-auto mb-3" />
        <h3 className="text-lg font-bold text-slate-900">Order Not Found</h3>
        <p className="text-xs text-slate-500 mt-1">The requested order may have been removed or deleted.</p>
        <button
          onClick={onBack}
          className="mt-4 px-4 py-2 rounded-xl bg-blue-600 text-white font-bold text-xs hover:bg-blue-700 transition"
        >
          &larr; Back to Orders List
        </button>
      </div>
    );
  }

  const liveGiven = liveOrderCuttingEntries.filter(e => e.type === 'GIVE');
  const liveReceive = liveOrderCuttingEntries.filter(e => e.type === 'RECEIVE');
  const liveReturn = liveOrderCuttingEntries.filter(e => e.type === 'RETURN');

  // =========================================================================
  // EXACT FORMULAS (Section B - Live Order Progress & Cutting Balance):
  // 1. CUTTING GIVEN = Sum of cutting entries for this orderId (counted ONCE).
  //    Uses GIVE entries if present; otherwise uses RECEIVE cutting entries once.
  // 2. TOTAL CUTTING RECEIVED = Sum of unique RECEIVE entries minus RETURN entries.
  // 3. CUTTING REMAINING = Total Order Qty - Total Cutting Received
  //    (If Cutting Received > Order Qty, Remaining is NEGATIVE e.g. -1,000).
  // 4. STOCK RECEIVED = Sum from Stitching receipts (stitchingHistory / stitchingOrders)
  //    + non-cutting Stock IN entries ONLY. NEVER copies cutting values (0 if none).
  // 5. BILLED / DISPATCHED = Sum of actual sales invoices / deliveries.
  // 6. PENDING = Total Order Qty - Dispatched Qty.
  // =========================================================================
  const cuttingGivenPairs = liveGiven.length > 0
    ? liveGiven.reduce((sum, e) => sum + Math.abs(Number(e.pairs ?? (e as any).totalQty) || 0), 0)
    : (liveReceive.length > 0
        ? liveReceive.reduce((sum, e) => sum + Math.abs(Number(e.pairs ?? (e as any).totalQty) || 0), 0)
        : (orderCuttingTxs.filter(t => !t.isDeleted && t.type === 'GIVE').reduce((sum, t) => sum + Math.abs(Number(t.qty) || 0), 0) ||
           orderCuttingTxs.filter(t => !t.isDeleted && t.type === 'RECEIVE').reduce((sum, t) => sum + Math.abs(Number(t.qty) || 0), 0) ||
           orderCuttings.reduce((sum, c) => sum + Math.abs(Number(c.qty) || 0), 0)));

  // Single Source of Truth for Cutting Received / Balance / Extra across all views (includes Transferred Cutting uniformly)
  const cuttingReceivedPairs = orderDerivedMetrics?.cuttingReceived ?? 0;

  // Formula 2: Per-size Cutting Balance & Extra Cutting synced with OrderHistoryDetailReport
  const cuttingBalancePairs = orderDerivedMetrics?.sizeRows?.length
    ? orderDerivedMetrics.sizeRows.reduce((sum, sr) => sum + (Number(sr.cuttingBalance) || 0), 0)
    : Math.max(0, totalOriginalPairs - cuttingReceivedPairs);
  const extraCuttingPairs = orderDerivedMetrics?.sizeRows?.length
    ? orderDerivedMetrics.sizeRows.reduce((sum, sr) => sum + (Number(sr.extraCutting) || 0), 0)
    : Math.max(0, cuttingReceivedPairs - totalOriginalPairs);
  const isFulfilledByCutting = totalOriginalPairs > 0 && cuttingReceivedPairs >= totalOriginalPairs && cuttingBalancePairs === 0;
  const isOrderClosed = isOrderClosedStatus(order.status);
  const isOrderCompleted = !isOrderClosed && (order.status === 'Completed' || isFulfilledByCutting);

  // STOCK RECEIVED: strictly from Stitching receipts or non-cutting Stock IN entries (never copies cutting!)
  const cuttingRefIds = new Set<string>([
    ...liveOrderCuttingEntries.map(e => e.id),
    ...orderCuttingTxs.map(t => t.id),
    ...orderCuttings.map(c => c.id)
  ]);

  const orderCustNorm = (order.customerName || '').trim().toLowerCase();
  const orderStitchingHistoryReceive = (stitchingHistory || [])
    .filter(h => {
      const hCust = (h.customerName || '').trim().toLowerCase();
      const match = h.orderId ? h.orderId === orderId : (Boolean(order?.orderNo && h.orderNo === order.orderNo) && (!hCust || !orderCustNorm || hCust === orderCustNorm));
      return match && h.type === 'RECEIVE';
    })
    .reduce((sum, h) => sum + (Number(h.quantity) || 0), 0);

  const orderStitchingOrderReceived = (stitchingOrders || [])
    .filter(so => {
      const soCust = (so.customerName || '').trim().toLowerCase();
      return so.orderId ? so.orderId === orderId : (Boolean(order?.orderNo && so.orderNo === order.orderNo) && (!soCust || !orderCustNorm || soCust === orderCustNorm));
    })
    .reduce((sum, so) => sum + (Number(so.receivedQuantity) || 0), 0);

  const stitchingStockReceivedPairs = orderStitchingHistoryReceive > 0
    ? orderStitchingHistoryReceive
    : orderStitchingOrderReceived;

  const nonCuttingStockInPairs = (stockLedger || [])
    .filter(s => {
      if ((s as any).isDeleted) return false;
      const sCust = ((s as any).customerName || '').trim().toLowerCase();
      const matchesOrd = s.orderId
        ? s.orderId === orderId
        : (Boolean(order?.orderNo && s.orderNo === order.orderNo) && (!sCust || !orderCustNorm || sCust === orderCustNorm));
      if (!matchesOrd) return false;
      if (s.type !== 'in') return false;
      // Exclude cutting backfill / cutting receipts so Stock Received never mirrors Cutting
      if (s.id.startsWith('stk-') || (s.referenceId && cuttingRefIds.has(s.referenceId))) return false;
      if ((s.notes || '').toLowerCase().includes('cutting')) return false;
      return true;
    })
    .reduce((sum, s) => sum + (Number(s.qty) || 0), 0);

  const stockReceivedPairs = stitchingStockReceivedPairs + nonCuttingStockInPairs;

  // Billed / Dispatched: sum of sales_invoices / deliveries where orderId matches
  const orderInvoices = invoices.filter(i => i.orderId === orderId);
  const invoiceDispatchedPairs = orderInvoices.reduce((sum, inv) => {
    return sum + (inv.items || []).reduce((iSum, itm) => iSum + (Number(itm.qty) || 0), 0);
  }, 0);

  const orderDispatches = orderDispatchHistory.filter(h => h.orderId === orderId);
  const historyDispatchedPairs = orderDispatches
    .filter(h => h.actionType === 'dispatched_to_customer')
    .reduce((sum, h) => sum + (Number(h.quantity) || 0), 0);

  const dispatchedPairs = totalDeliveredPairs;

  const extraTransferReceivedPairs = liveReceive
    .filter(e => Boolean(e.isExtraTransferCredit))
    .reduce((sum, e) => sum + Math.abs(Number(e.pairs ?? (e as any).totalQty) || 0), 0);

  // Pending Pairs: Total Order Qty - Dispatched Qty (can be negative if Extra Delivered)
  const pendingPairs = totalOriginalPairs - dispatchedPairs;

  // Progress Percentages
  const dispatchedPct = totalOriginalPairs > 0 
    ? Math.max(0, Math.min(100, Math.round((dispatchedPairs / totalOriginalPairs) * 100))) 
    : 0;

  const cuttingPct = totalOriginalPairs > 0 
    ? Math.max(0, Math.min(100, Math.round((cuttingReceivedPairs / totalOriginalPairs) * 100))) 
    : 0;

  const stockPct = totalOriginalPairs > 0 
    ? Math.max(0, Math.min(100, Math.round((stockReceivedPairs / totalOriginalPairs) * 100))) 
    : 0;

  const statusBadge = getOrderStatusBadge(order.status);

  const handleResyncOrderStock = async () => {
    if (!resyncStockFromHistory || isResyncingOrderStock) return;
    setIsResyncingOrderStock(true);
    try {
      await forceRefetchFromFirebase?.();
      const targetArts = orderStockSyncInfo.issues.length > 0
        ? orderStockSyncInfo.issues.map(i => i.article)
        : orderStockSyncInfo.articleNames;
      await resyncStockFromHistory(targetArts, { silent: true });
      showToast('Full Detail Updated Successfully - Stock Now Shows Correct Qty');
    } catch (err: any) {
      console.error('Error resyncing stock from order detail:', err);
      showToast(err?.message || 'Could not re-sync stock.', 'error');
    } finally {
      setIsResyncingOrderStock(false);
    }
  };

  const getNextAutoOrderNo = () => {
    const prefix = (settings.orderPrefix || 'ORD-').trim();
    let maxNum = 0;
    orders.forEach(o => {
      const m = (o.orderNo || '').match(/(\d+)$/);
      if (m) {
        const n = parseInt(m[1], 10);
        if (n > maxNum) maxNum = n;
      }
    });
    return `${prefix}${String(maxNum + 1).padStart(3, '0')}`;
  };

  const handleRequestCloseOrder = () => {
    if (!order) return;
    const isCuttingDone = isFulfilledByCutting;
    const isDeliveredDone = totalOriginalPairs > 0 && dispatchedPairs >= totalOriginalPairs;
    const isBillDone = orderExportBills.some(b => !b.isCancelled);

    if (!isCuttingDone || !isDeliveredDone || !isBillDone) {
      setIsForceCloseModalOpen(true);
      return;
    }
    setIsCloseConfirmOpen(true);
  };

  const handleDownloadGatePassPdf = (gpRow: OrderDeliveryRow, explicitGroupItems?: OrderDeliveryRow[]) => {
    if (!order) return;
    let resolvedRows: Array<{ article: string; size: string; quantity: number }> = [];
    if (explicitGroupItems && explicitGroupItems.length > 0) {
      resolvedRows = explicitGroupItems.map(r => ({
        article: r.article,
        size: r.size,
        quantity: Math.abs(Number(r.qty) || 0)
      }));
    } else if (Array.isArray(gpRow.bulkItems) && gpRow.bulkItems.length > 0) {
      resolvedRows = gpRow.bulkItems.map(bi => ({
        article: bi.article,
        size: bi.size,
        quantity: Math.abs(Number(bi.qty) || 0)
      }));
    } else {
      const targetKey = getDeliveryPassGroupKey(gpRow);
      const matchingRows = orderDeliveryRecords.filter(r => getDeliveryPassGroupKey(r) === targetKey);
      const rowsToUse = matchingRows.length > 0 ? matchingRows : [gpRow];
      resolvedRows = rowsToUse.map(r => ({
        article: r.article,
        size: r.size,
        quantity: Math.abs(Number(r.qty) || 0)
      }));
    }

    const fileName = downloadGatePassPdfSlip({
      passNo:
        gpRow.entryType === 'return_inward'
          ? gpRow.returnNo || gpRow.gatePassNo || 'RT-1'
          : gpRow.gatePassNo || gpRow.billNo || 'GP-1',
      passDate: gpRow.date,
      partyName: gpRow.deliveredTo || order.customerName,
      billNo: gpRow.billNo,
      vehicleNo: gpRow.vehicleNo,
      driverName: gpRow.driverName,
      biltyNo: gpRow.biltyNo,
      notes: gpRow.notes || gpRow.returnNote,
      isReturn: gpRow.entryType === 'return_inward',
      items: resolvedRows,
      order,
      factoryName: settings.factoryName || 'HIGH AIMS ENTERPRISES',
      factoryAddress: settings.address,
      factoryPhone: settings.phone
    });
    showToast(`Opened ${fileName} in PDF Viewer`);
  };

  const handleOpenTransferExtraModal = () => {
    const availableRows = orderExtraCuttingStockRows.filter(r => r.available > 0);
    if (availableRows.length === 0 && orderRemainingBalanceSizes.length === 0) {
      showToast('No Extra Cutting or Balance Stock is available for transfer.', 'error');
      return;
    }
    const todayStr = getTodayKarachiDate();
    const otherOrders = scopedActiveTargetOrders;

    setUnifiedTransferChoice(null);

    if (availableRows.length > 0) {
      const first = availableRows[0];
      setTransferExtraArticle(first.article);
      setTransferExtraSize(first.size);
      setTransferExtraQty(String(first.available));
    } else {
      setTransferExtraArticle('');
      setTransferExtraSize('');
      setTransferExtraQty('');
    }
    setTransferTargetMode(otherOrders.length > 0 ? 'existing' : 'new');
    setTransferTargetOrderId(otherOrders[0]?.id || '');
    setTransferNewCustomerName('');
    setTransferNewOrderNo('');
    setTransferDate(todayStr);
    setTransferExtraError('');
    setTransferCustomerError('');
    setTransferOrderNoError('');
    setPendingNewOrderTransferConfirm(null);

    if (orderRemainingBalanceSizes.length > 0) {
      const firstBal = orderRemainingBalanceSizes[0];
      setUniBalanceArticle(firstBal.article);
      setUniBalanceTargetArticle(firstBal.article);
      setUniBalanceSize(firstBal.size);
      setUniBalanceQty(String(firstBal.availableBalance));
      setUniBalanceTargetSize(firstBal.size);
    } else {
      setUniBalanceArticle('');
      setUniBalanceTargetArticle('');
      setUniBalanceSize('');
      setUniBalanceQty('');
      setUniBalanceTargetSize('');
    }
    setUniBalanceTargetMode(otherOrders.length > 0 ? 'existing' : 'new');
    setUniBalanceTargetOrderId(otherOrders[0]?.id || '');
    setUniBalanceNewCustomerName(order.customerName || '');
    setUniBalanceNewOrderNo('');
    setUniBalanceDate(todayStr);
    setUniBalanceNotes('');
    setUniBalanceError('');

    setIsTransferExtraOpen(true);
  };

  const handleOpenDirectExtraTransfer = (article: string, size: string, availableQty: number) => {
    const todayStr = getTodayKarachiDate();
    const otherOrders = scopedActiveTargetOrders;
    setUnifiedTransferChoice('extra');
    setTransferExtraArticle(article);
    setTransferExtraSize(size);
    setTransferExtraQty(String(availableQty));
    setTransferTargetMode('new');
    setTransferTargetOrderId(otherOrders[0]?.id || '');
    setTransferNewCustomerName('');
    setTransferNewOrderNo('');
    setTransferDate(todayStr);
    setTransferExtraError('');
    setTransferCustomerError('');
    setTransferOrderNoError('');
    setPendingNewOrderTransferConfirm(null);
    setIsTransferExtraOpen(true);
  };

  const handleOpenSellExtraModal = () => {
    const availableRows = orderExtraCuttingStockRows.filter(r => r.available > 0);
    if (availableRows.length === 0) {
      showToast('No available extra cutting to sell for this order.', 'error');
      return;
    }
    const first = availableRows[0];
    setSellExtraArticle(first.article);
    setSellExtraSize(first.size);
    setSellExtraCustomer('');
    setSellExtraQty(String(first.available));
    setSellExtraPrice('');
    setSellExtraDate(getTodayKarachiDate());
    setSellExtraError('');
    setIsSellExtraOpen(true);
  };

  const handleConfirmSellExtra = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSellingExtra || isSaveLocked) return;
    setSellExtraError('');

    const availableRows = orderExtraCuttingStockRows.filter(r => r.available > 0);
    const matchedRow = availableRows.find(
      r =>
        r.article.trim().toLowerCase() === sellExtraArticle.trim().toLowerCase() &&
        r.size.trim().toLowerCase() === sellExtraSize.trim().toLowerCase()
    );
    if (!matchedRow) {
      setSellExtraError('Select an article and size with available extra cutting.');
      return;
    }
    if (!sellExtraCustomer.trim()) {
      setSellExtraError('Enter customer name.');
      return;
    }
    const qtyNum = Math.round(Number(sellExtraQty) || 0);
    if (qtyNum <= 0) {
      setSellExtraError('Enter a positive sale quantity.');
      return;
    }
    if (qtyNum > matchedRow.available) {
      setSellExtraError('Cannot sell more than available extra cutting');
      return;
    }
    const priceNum = Number(sellExtraPrice) || 0;
    if (priceNum < 0) {
      setSellExtraError('Enter a valid price.');
      return;
    }

    await runSaveWithLock(async () => {
      setIsSellingExtra(true);
      try {
        await sellFromExtraCutting({
          sourceOrderId: order.id,
          article: matchedRow.article,
          size: matchedRow.size,
          customerName: sellExtraCustomer.trim(),
          qty: qtyNum,
          price: priceNum,
          date: toPlainDateYMD(sellExtraDate) || getTodayKarachiDate()
        });
        setIsSellExtraOpen(false);
      } catch (err: any) {
        setSellExtraError(err?.message || 'Could not sell from extra cutting.');
      } finally {
        setIsSellingExtra(false);
      }
    });
  };

  const handleConfirmTransferExtra = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isTransferringExtra || isSaveLocked) return;
    setTransferExtraError('');
    setTransferCustomerError('');
    setTransferOrderNoError('');

    const availableRows = orderExtraCuttingStockRows.filter(r => r.available > 0);
    const matchedRow = availableRows.find(
      r =>
        r.article.trim().toLowerCase() === transferExtraArticle.trim().toLowerCase() &&
        r.size.trim().toLowerCase() === transferExtraSize.trim().toLowerCase()
    );
    if (!matchedRow) {
      setTransferExtraError('Select an article and size with available extra cutting.');
      return;
    }

    const qtyNum = Math.round(Number(transferExtraQty) || 0);
    if (qtyNum <= 0) {
      setTransferExtraError('Enter a positive transfer quantity.');
      return;
    }
    if (qtyNum > matchedRow.available) {
      setTransferExtraError('Cannot transfer more than available extra cutting');
      return;
    }

    const cleanTransferDate = toPlainDateYMD(transferDate) || getTodayKarachiDate();
    if (transferTargetMode === 'new') {
      const custName = transferNewCustomerName.trim();
      const newOrdName = transferNewOrderNo.trim();
      let hasErr = false;
      if (!custName) {
        setTransferCustomerError('New Customer Name is required');
        hasErr = true;
      }
      if (!newOrdName) {
        setTransferOrderNoError('New Order Name is required');
        hasErr = true;
      }
      if (hasErr) return;

      const openNewOrderConfirm = () => {
        setPendingNewOrderTransferConfirm({
          article: matchedRow.article,
          size: matchedRow.size,
          qty: qtyNum,
          customerName: custName,
          orderNo: newOrdName,
          date: cleanTransferDate
        });
      };

      const isDupNewTransfer = (extraCuttingTransfers || []).some(t =>
        !(t as any).isDeleted &&
        t.sourceOrderId === order.id &&
        (t.date || '').slice(0, 10) === cleanTransferDate.slice(0, 10) &&
        (t.article || '').trim().toLowerCase() === matchedRow.article.trim().toLowerCase() &&
        normalizeArticleSize(t.size || '') === normalizeArticleSize(matchedRow.size) &&
        Math.abs((Number(t.qty) || 0) - qtyNum) < 0.01 &&
        (t.targetCustomerName || '').trim().toLowerCase() === custName.toLowerCase() &&
        (t.targetOrderNo || '').trim().toLowerCase() === newOrdName.toLowerCase()
      );
      if (isDupNewTransfer) {
        setPendingTransferDuplicate({
          message: buildSameEntryMessage({
            date: cleanTransferDate,
            actor: custName,
            article: matchedRow.article,
            size: matchedRow.size,
            qty: qtyNum,
            orderNo: newOrdName
          }),
          onConfirmAdd: openNewOrderConfirm
        });
        return;
      }

      openNewOrderConfirm();
      return;
    }

    if (transferTargetMode === 'existing' && !transferTargetOrderId) {
      setTransferExtraError('Select an existing target order.');
      return;
    }

    const executeExistingTransfer = async () => {
      await runSaveWithLock(async () => {
        setIsTransferringExtra(true);
        try {
          await transferExtraCutting({
            sourceOrderId: order.id,
            article: matchedRow.article,
            size: matchedRow.size,
            qty: qtyNum,
            date: cleanTransferDate,
            targetMode: 'existing',
            targetOrderId: transferTargetOrderId
          });
          setIsTransferExtraOpen(false);
        } catch (err: any) {
          setTransferExtraError(err?.message || 'Could not transfer extra cutting.');
        } finally {
          setIsTransferringExtra(false);
        }
      });
    };

    const isDupExistingTransfer = (extraCuttingTransfers || []).some(t =>
      !(t as any).isDeleted &&
      t.sourceOrderId === order.id &&
      t.targetOrderId === transferTargetOrderId &&
      (t.date || '').slice(0, 10) === cleanTransferDate.slice(0, 10) &&
      (t.article || '').trim().toLowerCase() === matchedRow.article.trim().toLowerCase() &&
      normalizeArticleSize(t.size || '') === normalizeArticleSize(matchedRow.size) &&
      Math.abs((Number(t.qty) || 0) - qtyNum) < 0.01
    );
    if (isDupExistingTransfer) {
      const targetOrd = orders.find(o => o.id === transferTargetOrderId);
      setPendingTransferDuplicate({
        message: buildSameEntryMessage({
          date: cleanTransferDate,
          actor: targetOrd?.customerName || order.customerName,
          article: matchedRow.article,
          size: matchedRow.size,
          qty: qtyNum,
          orderNo: targetOrd?.orderNo
        }),
        onConfirmAdd: executeExistingTransfer
      });
      return;
    }

    await executeExistingTransfer();
  };

  const handleExecuteNewOrderTransfer = async () => {
    if (!pendingNewOrderTransferConfirm || isTransferringExtra || isSaveLocked) return;
    await runSaveWithLock(async () => {
      setIsTransferringExtra(true);
      try {
        const rec = await transferExtraCutting({
          sourceOrderId: order.id,
          article: pendingNewOrderTransferConfirm.article,
          size: pendingNewOrderTransferConfirm.size,
          qty: pendingNewOrderTransferConfirm.qty,
          date: pendingNewOrderTransferConfirm.date,
          targetMode: 'new',
          newCustomerName: pendingNewOrderTransferConfirm.customerName,
          newOrderNo: pendingNewOrderTransferConfirm.orderNo
        });
        setPendingNewOrderTransferConfirm(null);
        setIsTransferExtraOpen(false);
        setSelectedCompanyName(rec.targetCustomerName);
        setSelectedOrderId(rec.targetOrderId);
      } catch (err: any) {
        setPendingNewOrderTransferConfirm(null);
        setTransferExtraError(err?.message || 'Could not create new order and transfer extra cutting.');
      } finally {
        setIsTransferringExtra(false);
      }
    });
  };

  const handleConfirmUnifiedBalanceTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transferOrderBalance || isTransferringBalance || isSaveLocked) return;
    setUniBalanceError('');

    const matchedBal = orderRemainingBalanceSizes.find(
      r =>
        normalizeTextKey(r.article) === normalizeTextKey(uniBalanceArticle) &&
        canonicalSizeKey(r.size) === canonicalSizeKey(uniBalanceSize)
    );
    if (!matchedBal || matchedBal.availableBalance <= 0) {
      setUniBalanceError('Balance is 0, transfer cannot proceed');
      return;
    }

    const qtyNum = Math.round(Number(uniBalanceQty) || 0);
    if (qtyNum <= 0) {
      setUniBalanceError('Transfer quantity must be greater than 0.');
      return;
    }
    if (qtyNum > matchedBal.availableBalance) {
      setUniBalanceError('Cannot transfer more than available balance');
      return;
    }
    if (uniBalanceTargetMode === 'existing' && !uniBalanceTargetOrderId) {
      setUniBalanceError('Select an existing Target Order.');
      return;
    }
    if (uniBalanceTargetMode === 'new' && !uniBalanceNewCustomerName.trim()) {
      setUniBalanceError('Customer Name is required for the New Order.');
      return;
    }

    await runSaveWithLock(async () => {
      setIsTransferringBalance(true);
      try {
        await transferOrderBalance({
          sourceOrderId: order.id,
          article: matchedBal.article,
          targetArticle: uniBalanceTargetArticle.trim() || matchedBal.article,
          sourceSize: matchedBal.size,
          targetSize: uniBalanceTargetSize.trim() || matchedBal.size,
          qty: qtyNum,
          date: toPlainDateYMD(uniBalanceDate) || getTodayKarachiDate(),
          targetMode: uniBalanceTargetMode,
          targetOrderId: uniBalanceTargetMode === 'existing' ? uniBalanceTargetOrderId : undefined,
          newCustomerName: uniBalanceTargetMode === 'new' ? uniBalanceNewCustomerName.trim() : undefined,
          newOrderNo: uniBalanceTargetMode === 'new' ? (uniBalanceNewOrderNo.trim() || undefined) : undefined,
          notes: uniBalanceNotes.trim() || undefined
        });
        showToast(`Transferred ${qtyNum.toLocaleString()} Pairs balance from ${matchedBal.article} Size ${matchedBal.size}.`);
        setIsTransferExtraOpen(false);
        setUnifiedTransferChoice(null);
      } catch (err: any) {
        setUniBalanceError(err?.message || 'Could not transfer order balance.');
      } finally {
        setIsTransferringBalance(false);
      }
    });
  };

  const handleSaveArticleSize = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isSavingArticleSize || isSaveLocked) return;
    const article = newCuttingArticle.trim();
    const size = newCuttingSize.trim();
    if (!article || !size) {
      showToast('Enter both an article name and size.', 'error');
      return;
    }
    if (!db) {
      showToast('The database is unavailable. The article and size were not saved.', 'error');
      return;
    }
    const exists = (order.cuttingArticleSizes || []).some(item =>
      item.article.trim().toLocaleLowerCase() === article.toLocaleLowerCase() &&
      item.size.trim().toLocaleLowerCase() === size.toLocaleLowerCase()
    );
    if (exists) {
      showToast('This article and size are already listed.', 'error');
      return;
    }
    await runSaveWithLock(async () => {
      setIsSavingArticleSize(true);
      try {
        await updateDoc(doc(db, 'customer_orders', order.id), {
          cuttingArticleSizes: [...(order.cuttingArticleSizes || []), { article, size }]
        });
        setNewCuttingArticle('');
        setNewCuttingSize('');
        setIsAddArticleSizeOpen(false);
        showToast('Article and size added successfully.');
      } catch (error) {
        console.error('Error saving order article and size:', error);
        showToast('The article and size could not be saved. Please try again.', 'error');
      } finally {
        setIsSavingArticleSize(false);
      }
    });
  };

  // Split / Fix Size Breakdown Handlers
  const handleOpenSplitSizes = (itemIdx: number) => {
    const item = (order.items || [])[itemIdx] || validOrderItems[itemIdx];
    if (!item) return;
    setSplitItemIndex(itemIdx);
    if (item.customSizes && item.customSizes.length > 0) {
      setSplitSizes(item.customSizes.map(cs => ({
        id: cs.id || 'sz-' + Math.random().toString(36).slice(2, 6),
        size: cs.size || '',
        quantity: cs.quantity
      })));
    } else {
      const origQty = Number(item.originalQty) || Number(item.totalPairs) || Number(item.qty) || 0;
      const rawSize = item.size || '';
      const isSizeTenK = rawSize === '10000' || rawSize === '10,000' || rawSize === String(origQty);
      
      // If item is MG or has 10,000 pairs, pre-fill Size 8 (3000), Size 9 (3000), Size 10 (4000) as requested by user
      if (origQty === 10000 || (item.title || item.article || '').toUpperCase().includes('MG')) {
        setSplitSizes([
          { id: 'sz-8', size: '8', quantity: 3000 },
          { id: 'sz-9', size: '9', quantity: 3000 },
          { id: 'sz-10', size: '10', quantity: 4000 }
        ]);
      } else {
        const sz = Object.entries(item.sizes || {}).filter(([, q]) => Number(q) > 0);
        if (sz.length > 0) {
          setSplitSizes(sz.map(([s, q], i) => ({ id: `sz-${i}`, size: s.toUpperCase(), quantity: Number(q) })));
        } else {
          setSplitSizes([
            { id: 'sz-1', size: isSizeTenK ? '8' : (rawSize || '8'), quantity: origQty > 0 ? origQty : '' }
          ]);
        }
      }
    }
  };

  const handleSaveSplitSizes = async (e: React.FormEvent) => {
    e.preventDefault();
    if (splitItemIndex === null || !order || isSavingSplitSizes || isSaveLocked) return;
    const itemToUpdate = (order.items || [])[splitItemIndex] || validOrderItems[splitItemIndex];
    if (!itemToUpdate) return;

    const cleaned = splitSizes
      .map(s => ({
        id: s.id,
        size: String(s.size).trim(),
        quantity: Math.max(0, parseInt(String(s.quantity), 10) || 0)
      }))
      .filter(s => s.size.length > 0 && s.quantity > 0);

    if (cleaned.length === 0) {
      showToast('Please enter at least one size with quantity > 0.', 'error');
      return;
    }

    const newTotal = cleaned.reduce((sum, s) => sum + s.quantity, 0);
    await runSaveWithLock(async () => {
      setIsSavingSplitSizes(true);
      try {
        const updatedItems = (order.items || []).map((itm, idx) => {
          const matches = itemToUpdate.id ? itm.id === itemToUpdate.id : idx === splitItemIndex;
          if (!matches) return itm;
          return {
            ...itm,
            customSizes: cleaned,
            totalPairs: newTotal,
            originalQty: newTotal,
            qty: newTotal,
            size: cleaned[0]?.size || ''
          };
        });

        await updateCustomerOrder(order.id, {
          customerName: order.customerName,
          customerPhone: order.customerPhone,
          orderNo: order.orderNo,
          orderDate: order.orderDate,
          deliveryDate: order.deliveryDate,
          items: updatedItems,
          notes: order.notes,
          status: order.status
        });

        showToast(`Size breakdown updated for ${itemToUpdate.title || 'Article'} (${newTotal.toLocaleString()} pairs total).`);
        setSplitItemIndex(null);
      } catch (err: any) {
        console.error('Error updating size breakdown:', err);
        showToast(err?.message || 'Could not update size breakdown.', 'error');
      } finally {
        setIsSavingSplitSizes(false);
      }
    });
  };

  // Single Size Row Edit & Delete Handlers
  const handleOpenEditSizeRow = (params: {
    itemId?: string;
    itemIndex: number;
    article: string;
    sizeIndex: number;
    sizeName: string;
    orderedQty: number;
    deliveredQty: number;
  }) => {
    setEditingSizeRow({
      itemId: params.itemId,
      itemIndex: params.itemIndex,
      article: params.article,
      sizeIndex: params.sizeIndex,
      oldSizeName: params.sizeName,
      deliveredQty: params.deliveredQty
    });
    setEditSizeName(params.sizeName);
    setEditSizeQty(String(params.orderedQty));
  };

  const handleSaveEditSizeRow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSizeRow || !order || isSavingSizeEdit || isSaveLocked) return;
    const cleanSize = editSizeName.trim();
    const parsedQty = parseInt(editSizeQty, 10);
    if (!cleanSize) {
      showToast('Please enter a valid Size Name.', 'error');
      return;
    }
    if (!Number.isFinite(parsedQty) || parsedQty <= 0) {
      showToast('Ordered quantity must be greater than 0.', 'error');
      return;
    }
    await runSaveWithLock(async () => {
      setIsSavingSizeEdit(true);
      try {
        await updateOrderSizeRow(
          order.id,
          { id: editingSizeRow.itemId, index: editingSizeRow.itemIndex },
          { sizeIndex: editingSizeRow.sizeIndex, oldSizeName: editingSizeRow.oldSizeName },
          { newSizeName: cleanSize, newOrderedQty: parsedQty }
        );
        setEditingSizeRow(null);
      } catch (err: any) {
        console.error('Error saving size row:', err);
        showToast(err?.message || 'Could not update size.', 'error');
      } finally {
        setIsSavingSizeEdit(false);
      }
    });
  };

  const handleConfirmDeleteSizeRowWithKey = async (reason?: string) => {
    if (!pendingDeleteSizeRow || !order) return;
    await deleteOrderSizeRow(
      order.id,
      { id: pendingDeleteSizeRow.itemId, index: pendingDeleteSizeRow.itemIndex },
      { sizeIndex: pendingDeleteSizeRow.sizeIndex, sizeName: pendingDeleteSizeRow.sizeName },
      { reason }
    );
    setPendingDeleteSizeRow(null);
  };

  const handleOpenEditOrderNo = () => {
    setEditOrderNoValue(order.orderNo || '');
    setIsEditOrderNoOpen(true);
  };

  const handleSaveOrderNo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingOrderNo || isSaveLocked) return;
    const trimmed = editOrderNoValue.trim();
    if (!trimmed) {
      showToast('Order number cannot be empty.', 'error');
      return;
    }
    await runSaveWithLock(async () => {
      setIsSavingOrderNo(true);
      try {
        await updateCustomerOrderNo(order.id, trimmed);
        setIsEditOrderNoOpen(false);
      } catch (err: any) {
        console.error('Error updating order number:', err);
        showToast(err?.message || 'Could not update order number.', 'error');
      } finally {
        setIsSavingOrderNo(false);
      }
    });
  };

  // Bulk Multi-Article Delivery Handlers
  const getNextBulkPassNo = () => {
    const existingNums = (deliveryHistory || [])
      .map(d => {
        const match = (d.gatePassNo || '').match(/^(?:GP|Pass)-(\d+)$/i);
        return match ? parseInt(match[1], 10) : 0;
      })
      .filter(n => !isNaN(n) && n > 0);
    const maxNum = existingNums.length > 0 ? Math.max(...existingNums) : 0;
    return `Pass-${String(maxNum + 1).padStart(3, '0')}`;
  };

  const makeInitialSizeRowsForArticle = (articleName: string): BulkDeliverySizeRow[] => {
    const artEntry = orderArticleCatalog.find(a => a.article.toLowerCase() === articleName.toLowerCase());
    const firstAvailableSize = artEntry?.sizes.find(s => s.balance > 0)?.size || artEntry?.sizes[0]?.size || '';
    return [{
      rowId: `bsz-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      size: firstAvailableSize,
      qty: ''
    }];
  };

  const handleOpenBulkDeliver = () => {
    if (isOrderClosedStatus(order?.status)) {
      showToast('This order is closed. Re-Open order to create deliveries or gate passes.', 'error');
      return;
    }
    if (orderArticleCatalog.length === 0) {
      showToast('No articles found in this order to deliver.', 'error');
      return;
    }
    const firstArt =
      orderArticleCatalog.find(a => a.sizes.some(s => s.balance > 0))?.article ||
      orderArticleCatalog[0].article;

    setBulkDate(getTodayKarachiDate());
    setBulkGatePassNo(getNextBulkPassNo());
    setBulkBlocks([{
      blockId: `bblk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      article: firstArt,
      rows: makeInitialSizeRowsForArticle(firstArt)
    }]);
    setIsBulkDeliverOpen(true);
  };

  const handleAddBulkArticleBlock = () => {
    const usedArts = new Set(bulkBlocks.map(b => b.article.toLowerCase()));
    const nextArt =
      orderArticleCatalog.find(a => !usedArts.has(a.article.toLowerCase()) && a.sizes.some(s => s.balance > 0))?.article ||
      orderArticleCatalog.find(a => !usedArts.has(a.article.toLowerCase()))?.article ||
      orderArticleCatalog[0]?.article ||
      '';
    if (!nextArt) return;
    setBulkBlocks(prev => [
      ...prev,
      {
        blockId: `bblk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        article: nextArt,
        rows: makeInitialSizeRowsForArticle(nextArt)
      }
    ]);
  };

  const handleRemoveBulkArticleBlock = (blockId: string) => {
    setBulkBlocks(prev => (prev.length <= 1 ? prev : prev.filter(b => b.blockId !== blockId)));
  };

  const handleChangeBulkBlockArticle = (blockId: string, nextArticle: string) => {
    setBulkBlocks(prev =>
      prev.map(b =>
        b.blockId === blockId
          ? { ...b, article: nextArticle, rows: makeInitialSizeRowsForArticle(nextArticle) }
          : b
      )
    );
  };

  const handleAddBulkSizeRow = (blockId: string) => {
    setBulkBlocks(prev =>
      prev.map(b => {
        if (b.blockId !== blockId) return b;
        const artEntry = orderArticleCatalog.find(a => a.article.toLowerCase() === b.article.toLowerCase());
        const usedSizes = new Set(b.rows.map(r => r.size.toLowerCase()));
        const nextSize =
          artEntry?.sizes.find(s => !usedSizes.has(s.size.toLowerCase()) && s.balance > 0)?.size ||
          artEntry?.sizes.find(s => !usedSizes.has(s.size.toLowerCase()))?.size ||
          artEntry?.sizes[0]?.size ||
          '';
        return {
          ...b,
          rows: [
            ...b.rows,
            {
              rowId: `bsz-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              size: nextSize,
              qty: ''
            }
          ]
        };
      })
    );
  };

  const handleRemoveBulkSizeRow = (blockId: string, rowId: string) => {
    setBulkBlocks(prev =>
      prev.map(b =>
        b.blockId === blockId && b.rows.length > 1
          ? { ...b, rows: b.rows.filter(r => r.rowId !== rowId) }
          : b
      )
    );
  };

  const handleChangeBulkSizeRow = (blockId: string, rowId: string, patch: Partial<BulkDeliverySizeRow>) => {
    setBulkBlocks(prev =>
      prev.map(b =>
        b.blockId === blockId
          ? { ...b, rows: b.rows.map(r => (r.rowId === rowId ? { ...r, ...patch } : r)) }
          : b
      )
    );
  };

  const executeBulkDelivery = async (payload: {
    orderId: string;
    customerName: string;
    date: string;
    gatePassNo: string;
    isExtraDeliveryConfirmed?: boolean;
    totalExtraDeliveredQty?: number;
    allowDuplicate?: boolean;
    items: Array<{ article: string; size: string; quantity: number; extraDeliveredQty?: number }>;
  }) => {
    if (isSavingBulkDeliver || isSaveLocked) return;
    await runSaveWithLock(async () => {
      setIsSavingBulkDeliver(true);
      try {
        const result = await deliverBulkFromStock(payload);
        setIsBulkDeliverOpen(false);
        setPendingExtraDeliveryConfirm(null);
        setActiveTab('delivery');
        showToast(
          `Bulk Delivery ${result.gatePassNo} saved: ${result.totalPairs.toLocaleString()} pairs across ${payload.items.length} line(s).`
        );
      } catch (err: any) {
        console.error('Error saving bulk delivery:', err);
        showToast(err?.message || 'Could not save bulk delivery. Please try again.', 'error');
      } finally {
        setIsSavingBulkDeliver(false);
      }
    });
  };

  const findDuplicateDeliveryMatches = (
    _gatePassNo: string,
    date: string,
    items: Array<{ article: string; size: string; quantity: number }>
  ) => {
    const cleanDate = (date || '').slice(0, 10);
    const matches: Array<{ existingId: string; article: string; size: string; quantity: number }> = [];
    items.forEach(itm => {
      const match = (deliveryHistory || []).find(d => {
        if ((d as any).isDeleted || d.entryType === 'return_inward') return false;
        if ((d.date || d.deliveryDate || '').slice(0, 10) !== cleanDate) return false;
        const sameOrder = order
          ? d.orderId === order.id ||
            d.customerOrderId === order.id ||
            (!d.orderId && !d.customerOrderId && Boolean(order.orderNo) && String(d.orderNo || '').trim().toLowerCase() === order.orderNo.trim().toLowerCase())
          : true;
        if (!sameOrder) return false;
        if ((d.article || '').trim().toLowerCase() !== itm.article.trim().toLowerCase()) return false;
        if (normalizeArticleSize(d.size || '') !== normalizeArticleSize(itm.size)) return false;
        return Math.abs(Math.abs(Number(d.quantity) || 0) - itm.quantity) < 0.01;
      });
      if (match) {
        matches.push({
          existingId: match.id,
          article: itm.article,
          size: itm.size,
          quantity: itm.quantity
        });
      }
    });
    return matches;
  };

  const proceedBulkDeliveryAfterDupCheck = async (
    cleanDate: string,
    cleanPass: string,
    itemsToDeliver: Array<{ article: string; size: string; quantity: number }>,
    combinedByArtSize: Map<string, { article: string; size: string; totalQty: number; ordered: number; delivered: number; balance: number }>,
    allowDuplicate = false
  ) => {
    if (!order) return;
    const extraBreakdown: ExtraDeliveryLineBreakdown[] = [];
    const extraByKey = new Map<string, number>();
    let totalOrderedOver = 0;
    let totalDeliveringOver = 0;
    let totalExtraQty = 0;

    for (const [k, check] of combinedByArtSize.entries()) {
      const remBefore = Math.max(0, check.balance);
      if (check.totalQty > remBefore) {
        const extraQty = check.totalQty - remBefore;
        extraByKey.set(k, extraQty);
        totalOrderedOver += check.ordered;
        totalDeliveringOver += check.delivered + check.totalQty;
        totalExtraQty += extraQty;
        extraBreakdown.push({
          article: check.article,
          size: check.size,
          orderedQty: check.ordered,
          deliveringTotalQty: check.delivered + check.totalQty,
          thisDeliveryQty: check.totalQty,
          extraQty
        });
      }
    }

    if (extraBreakdown.length > 0) {
      const itemsWithExtra = itemsToDeliver.map(itm => {
        const k = `${normalizeTextKey(itm.article)}___${canonicalSizeKey(itm.size)}`;
        const remExtra = extraByKey.get(k) || 0;
        const assignExtra = Math.min(itm.quantity, remExtra);
        if (assignExtra > 0) extraByKey.set(k, remExtra - assignExtra);
        return { ...itm, extraDeliveredQty: assignExtra };
      });
      setPendingExtraDeliveryConfirm({
        mode: 'bulk',
        orderedQty: totalOrderedOver,
        deliveringQty: totalDeliveringOver,
        extraQty: totalExtraQty,
        breakdown: extraBreakdown,
        payload: {
          orderId: order.id,
          customerName: order.customerName,
          date: cleanDate,
          gatePassNo: cleanPass,
          isExtraDeliveryConfirmed: true,
          totalExtraDeliveredQty: totalExtraQty,
          allowDuplicate,
          items: itemsWithExtra
        }
      });
      return;
    }

    await executeBulkDelivery({
      orderId: order.id,
      customerName: order.customerName,
      date: cleanDate,
      gatePassNo: cleanPass,
      allowDuplicate,
      items: itemsToDeliver
    });
  };

  const handleSaveBulkDelivery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!order || isSavingBulkDeliver || isSaveLocked) return;

    const cleanDate = bulkDate.trim();
    const cleanPass = bulkGatePassNo.trim() || getNextBulkPassNo();
    if (!cleanDate) {
      showToast('Please select a Delivery Date.', 'error');
      return;
    }

    const itemsToDeliver: Array<{ article: string; size: string; quantity: number; extraDeliveredQty?: number }> = [];
    const combinedByArtSize = new Map<string, { article: string; size: string; totalQty: number; ordered: number; delivered: number; balance: number }>();

    for (const block of bulkBlocks) {
      const artEntry = orderArticleCatalog.find(a => a.article.toLowerCase() === block.article.toLowerCase());
      for (const row of block.rows) {
        const qty = Math.round(Number(row.qty) || 0);
        if (qty <= 0) continue;
        if (!row.size.trim()) {
          showToast(`Select a valid size for Article ${block.article}.`, 'error');
          return;
        }
        const sizeMeta = artEntry?.sizes.find(s => canonicalSizeKey(s.size) === canonicalSizeKey(row.size));
        const ordered = sizeMeta ? sizeMeta.ordered : 0;
        const delivered = sizeMeta ? sizeMeta.delivered : 0;
        const balance = sizeMeta ? sizeMeta.balance : 0;
        const key = `${normalizeTextKey(block.article)}___${canonicalSizeKey(row.size)}`;
        const prevAgg = combinedByArtSize.get(key) || {
          article: block.article.trim(),
          size: row.size.trim(),
          totalQty: 0,
          ordered,
          delivered,
          balance
        };
        prevAgg.totalQty += qty;
        combinedByArtSize.set(key, prevAgg);

        itemsToDeliver.push({
          article: block.article.trim(),
          size: row.size.trim(),
          quantity: qty
        });
      }
    }

    if (itemsToDeliver.length === 0) {
      showToast('Enter This Delivery Qty (> 0) for at least one Article and Size.', 'error');
      return;
    }

    const dupMatches = findDuplicateDeliveryMatches(cleanPass, cleanDate, itemsToDeliver);
    if (dupMatches.length > 0) {
      const first = dupMatches[0];
      setPendingDuplicateDelivery({
        mode: 'bulk',
        message: buildSameEntryMessage({
          date: cleanDate,
          actor: order.customerName,
          article: first.article,
          size: first.size,
          qty: first.quantity,
          orderNo: order.orderNo
        }),
        payload: {
          cleanDate,
          cleanPass,
          itemsToDeliver,
          combinedByArtSize
        }
      });
      return;
    }

    await proceedBulkDeliveryAfterDupCheck(cleanDate, cleanPass, itemsToDeliver, combinedByArtSize);
  };

  const handleConfirmDeletePassWithKey = async (reason?: string) => {
    if (!pendingDeletePass || !order) return;
    if (pendingDeletePass.entryType === 'return_inward' && deleteReturnInward) {
      await deleteReturnInward(pendingDeletePass.deliveryIds, { reason });
      showToast(
        `Deleted Return Inward ${pendingDeletePass.gatePassNo} — Moved to Recycle Bin & Order Balance updated.`
      );
      setPendingDeletePass(null);
      return;
    }
    if (pendingDeletePass.isBulk || pendingDeletePass.deliveryIds.length > 1) {
      await deleteBulkDeliveryPass(pendingDeletePass.deliveryIds, order.id, { reason });
    } else if (pendingDeletePass.deliveryIds[0]) {
      await deleteStockDelivery(
        pendingDeletePass.deliveryIds[0],
        {
          orderId: order.id,
          quantity: pendingDeletePass.totalQty
        },
        { reason }
      );
    }
    showToast(
      `Deleted ${pendingDeletePass.gatePassNo} — Moved to Recycle Bin & Order Balance restored (+${pendingDeletePass.totalQty.toLocaleString()} pairs).`
    );
    setPendingDeletePass(null);
  };

  // Next sequential GP-NNN based on all existing Gate Passes
  const getNextGatePassNo = () => {
    const nums = [...(deliveryHistory || []), ...orderDeliveryRecords]
      .filter(r => (r as any).entryType !== 'return_inward')
      .map(r => {
        const gp = String((r as any).gatePassNo || '');
        const m = gp.match(/GP-(\d+)/i) || gp.match(/(\d+)$/);
        return m ? parseInt(m[1], 10) : 0;
      })
      .filter(n => !isNaN(n) && n > 0);
    const maxNum = nums.length > 0 ? Math.max(...nums) : orderDeliveryRecords.filter(r => r.entryType === 'delivery').length;
    return `GP-${String(maxNum + 1).padStart(3, '0')}`;
  };

  // Next sequential RT-NN for Return Inward
  const getNextReturnNo = () => {
    const nums = [...(deliveryHistory || []), ...orderDeliveryRecords]
      .filter(r => (r as any).entryType === 'return_inward' || String((r as any).returnNo || (r as any).gatePassNo || '').toUpperCase().startsWith('RT-'))
      .map(r => {
        const rt = String((r as any).returnNo || (r as any).gatePassNo || '');
        const m = rt.match(/RT-(\d+)/i) || rt.match(/(\d+)$/);
        return m ? parseInt(m[1], 10) : 0;
      })
      .filter(n => !isNaN(n) && n > 0);
    const maxNum = nums.length > 0 ? Math.max(...nums) : 0;
    return `RT-${String(maxNum + 1).padStart(2, '0')}`;
  };

  // Unified Gate Pass Modal Handler (Supports Single Size pre-fill OR Multiple Articles + Multiple Sizes)
  const handleOpenQuickDeliver = (targetArticle?: any, targetSize?: any, defaultQty?: any) => {
    if (isOrderClosedStatus(order?.status)) {
      showToast('This order is closed. Re-Open order to create deliveries or gate passes.', 'error');
      return;
    }
    if (!canAddDelivery) {
      showToast('Permission Denied: You do not have permission to add deliveries.', 'error');
      return;
    }
    const nextGpNo = getNextGatePassNo();

    const safeArticleArg = (typeof targetArticle === 'string' && targetArticle.trim().length > 0)
      ? targetArticle.trim()
      : undefined;
    const defaultArt =
      safeArticleArg ||
      orderArticleCatalog.find(a => a.sizes.some(s => s.balance > 0))?.article ||
      orderArticleCatalog[0]?.article ||
      order?.items?.[0]?.title ||
      order?.items?.[0]?.article ||
      '';

    const safeSizeArg = (typeof targetSize === 'string' && targetSize.trim().length > 0)
      ? targetSize.trim()
      : undefined;

    const numericDefaultQty = typeof defaultQty === 'number' && Number.isFinite(defaultQty)
      ? defaultQty
      : (typeof defaultQty === 'string' && !isNaN(Number(defaultQty)) ? Number(defaultQty) : undefined);

    const initialSizeQtys: Record<string, string> = {};
    if (safeSizeArg && numericDefaultQty !== undefined && numericDefaultQty > 0) {
      initialSizeQtys[safeSizeArg] = String(Math.round(numericDefaultQty));
    }

    setEditingGatePassMeta(null);
    setDeliveryForm({
      date: getTodayKarachiDate(),
      billNo: '',
      gatePassNo: nextGpNo,
      vehicleNo: '',
      driverName: '',
      biltyNo: ''
    });
    setGatePassRows([
      {
        rowId: `gpr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        article: defaultArt,
        sizeQtys: initialSizeQtys
      }
    ]);
    setIsDeliverModalOpen(true);
  };

  // Open Unified Gate Pass Modal pre-filled for Editing ANY Gate Pass (single or bulk)
  const handleOpenEditGatePassGroup = (items: OrderDeliveryRow[]) => {
    if (!items || items.length === 0) return;
    const primary = items[0];
    const rowsByArticle = new Map<string, Record<string, string>>();
    items.forEach(itm => {
      const artEntry = orderArticleCatalog.find(a => normalizeTextKey(a.article) === normalizeTextKey(itm.article));
      const art = artEntry?.article || (itm.article || '').trim() || orderArticleCatalog[0]?.article || '';
      const rawSz = (itm.size || 'Standard').trim() || 'Standard';
      const matchedCatalogSz = artEntry?.sizes.find(s => canonicalSizeKey(s.size) === canonicalSizeKey(rawSz))?.size;
      const sz = matchedCatalogSz || rawSz;
      const existingMap = rowsByArticle.get(art) || {};
      const prevQty = Number(existingMap[sz]) || 0;
      existingMap[sz] = String(prevQty + itm.qty);
      rowsByArticle.set(art, existingMap);
    });

    const prefilledRows: GatePassArticleRow[] = Array.from(rowsByArticle.entries()).map(([article, sizeQtys], idx) => ({
      rowId: `edit-gpr-${idx}-${Date.now()}`,
      article,
      sizeQtys
    }));

    setEditingGatePassMeta({
      deliveryIds: items.map(i => i.id),
      originalGatePassNo: primary.gatePassNo
    });
    setDeliveryForm({
      date: toPlainDateYMD(primary.date) || getTodayKarachiDate(),
      billNo: primary.billNo === '-' ? '' : primary.billNo,
      gatePassNo: primary.gatePassNo,
      vehicleNo: primary.vehicleNo || '',
      driverName: primary.driverName || '',
      biltyNo: primary.biltyNo || ''
    });
    setGatePassRows(prefilledRows);
    setIsDeliverModalOpen(true);
  };

  const handleOpenReturnModal = (editItems?: OrderDeliveryRow[]) => {
    if (isOrderClosedStatus(order?.status)) {
      showToast('This order is closed. Re-Open order to record returns.', 'error');
      return;
    }
    if (!canAddDelivery) {
      showToast('Permission Denied: You do not have permission to record or edit returns.', 'error');
      return;
    }
    if (editItems && editItems.length > 0) {
      const primary = editItems[0];
      const rowsByArticle = new Map<string, Record<string, string>>();
      editItems.forEach(itm => {
        const artEntry = orderArticleCatalog.find(a => normalizeTextKey(a.article) === normalizeTextKey(itm.article));
        const art = artEntry?.article || (itm.article || '').trim() || orderArticleCatalog[0]?.article || '';
        const rawSz = (itm.size || 'Standard').trim() || 'Standard';
        const matchedCatalogSz = artEntry?.sizes.find(s => canonicalSizeKey(s.size) === canonicalSizeKey(rawSz))?.size;
        const sz = matchedCatalogSz || rawSz;
        const existingMap = rowsByArticle.get(art) || {};
        const prevQty = Number(existingMap[sz]) || 0;
        existingMap[sz] = String(prevQty + itm.qty);
        rowsByArticle.set(art, existingMap);
      });
      setEditingReturnMeta({
        deliveryIds: editItems.map(i => i.id),
        originalReturnNo: primary.returnNo || primary.gatePassNo
      });
      setReturnForm({
        date: toPlainDateYMD(primary.date) || getTodayKarachiDate(),
        returnNo: primary.returnNo || primary.gatePassNo,
        reason: primary.returnReason || 'Defective / Rejected',
        note: primary.returnNote || primary.notes || '',
        vehicleNo: primary.vehicleNo || '',
        driverName: primary.driverName || ''
      });
      setReturnRows(
        Array.from(rowsByArticle.entries()).map(([article, sizeQtys], idx) => ({
          rowId: `ret-edit-${idx}-${Date.now()}`,
          article,
          sizeQtys
        }))
      );
    } else {
      const defaultArt = orderArticleCatalog[0]?.article || order?.items?.[0]?.title || order?.items?.[0]?.article || '';
      setEditingReturnMeta(null);
      setReturnForm({
        date: getTodayKarachiDate(),
        returnNo: getNextReturnNo(),
        reason: 'Defective / Rejected',
        note: '',
        vehicleNo: '',
        driverName: ''
      });
      setReturnRows([
        {
          rowId: `ret-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          article: defaultArt,
          sizeQtys: {}
        }
      ]);
    }
    setIsReturnModalOpen(true);
  };

  const handleAddReturnArticleRow = () => {
    const usedArts = new Set(returnRows.map(r => r.article.toLowerCase()));
    const nextArt =
      orderArticleCatalog.find(a => !usedArts.has(a.article.toLowerCase()))?.article ||
      orderArticleCatalog[0]?.article ||
      '';
    setReturnRows(prev => [
      ...prev,
      { rowId: `ret-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, article: nextArt, sizeQtys: {} }
    ]);
  };

  const handleRemoveReturnArticleRow = (rowId: string) => {
    setReturnRows(prev => (prev.length <= 1 ? prev : prev.filter(r => r.rowId !== rowId)));
  };

  const handleChangeReturnRowArticle = (rowId: string, nextArticle: string) => {
    setReturnRows(prev => prev.map(r => (r.rowId === rowId ? { ...r, article: nextArticle, sizeQtys: {} } : r)));
  };

  const handleChangeReturnSizeQty = (rowId: string, sizeKey: string, val: string) => {
    setReturnRows(prev =>
      prev.map(r => (r.rowId === rowId ? { ...r, sizeQtys: { ...r.sizeQtys, [sizeKey]: val } } : r))
    );
  };

  const handleSaveReturnInward = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!order || isSavingReturn || isSaveLocked) return;
    const cleanDate = returnForm.date.trim();
    if (!cleanDate) {
      showToast('Return Date is required.', 'error');
      return;
    }
    const itemsToReturn: Array<{ article: string; size: string; quantity: number }> = [];
    returnRows.forEach(row => {
      const art = row.article.trim();
      if (!art) return;
      Object.entries(row.sizeQtys).forEach(([szKey, rawVal]) => {
        const qty = Math.round(Number(rawVal) || 0);
        if (qty > 0) {
          itemsToReturn.push({ article: art, size: szKey.trim(), quantity: qty });
        }
      });
    });
    if (itemsToReturn.length === 0) {
      showToast('Enter Returned Quantity (> 0) for at least one Article and Size.', 'error');
      return;
    }

    await runSaveWithLock(async () => {
      setIsSavingReturn(true);
      try {
        const cleanReturnNo = returnForm.returnNo.trim() || getNextReturnNo();
        if (editingReturnMeta && updateReturnInward) {
          await updateReturnInward({
            ids: editingReturnMeta.deliveryIds,
            orderId: order.id,
            customerName: order.customerName,
            date: cleanDate,
            returnNo: cleanReturnNo,
            returnReason: returnForm.reason,
            returnNote: returnForm.note.trim(),
            vehicleNo: returnForm.vehicleNo.trim(),
            driverName: returnForm.driverName.trim(),
            items: itemsToReturn
          });
          showToast(`Return Inward ${cleanReturnNo} updated successfully.`);
        } else if (addReturnInward) {
          await addReturnInward({
            orderId: order.id,
            customerName: order.customerName,
            date: cleanDate,
            returnNo: cleanReturnNo,
            returnReason: returnForm.reason,
            returnNote: returnForm.note.trim(),
            vehicleNo: returnForm.vehicleNo.trim(),
            driverName: returnForm.driverName.trim(),
            items: itemsToReturn
          });
          showToast(`Return Inward ${cleanReturnNo} saved — Stock & Order Balance updated.`);
        }
        setIsReturnModalOpen(false);
        setEditingReturnMeta(null);
        setActiveTab('delivery');
      } catch (err: any) {
        console.error('Error saving Return Inward:', err);
        showToast(err?.message || 'Could not save Return Inward entry.', 'error');
      } finally {
        setIsSavingReturn(false);
      }
    });
  };

  const handleAddGatePassArticleRow = () => {
    const usedArts = new Set(gatePassRows.map(r => r.article.toLowerCase()));
    const nextArt =
      orderArticleCatalog.find(a => !usedArts.has(a.article.toLowerCase()) && a.sizes.some(s => s.balance > 0))?.article ||
      orderArticleCatalog.find(a => !usedArts.has(a.article.toLowerCase()))?.article ||
      orderArticleCatalog[0]?.article ||
      '';
    setGatePassRows(prev => [
      ...prev,
      {
        rowId: `gpr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        article: nextArt,
        sizeQtys: {}
      }
    ]);
  };

  const handleRemoveGatePassArticleRow = (rowId: string) => {
    setGatePassRows(prev => (prev.length <= 1 ? prev : prev.filter(r => r.rowId !== rowId)));
  };

  const handleChangeGatePassRowArticle = (rowId: string, nextArticle: string) => {
    setGatePassRows(prev =>
      prev.map(r => (r.rowId === rowId ? { ...r, article: nextArticle, sizeQtys: {} } : r))
    );
  };

  const handleChangeGatePassSizeQty = (rowId: string, sizeKey: string, val: string) => {
    setGatePassRows(prev =>
      prev.map(r =>
        r.rowId === rowId
          ? { ...r, sizeQtys: { ...r.sizeQtys, [sizeKey]: val } }
          : r
      )
    );
  };

  const handleOpenEditDelivery = (row: OrderDeliveryRow) => {
    if (row.entryType === 'return_inward') {
      handleOpenReturnModal([row]);
      return;
    }
    handleOpenEditGatePassGroup([row]);
  };

  const handleSaveDeliveryUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDelivery || isUpdatingDelivery || isSaveLocked) return;
    const qty = Number(editDeliveryForm.qty);
    if (!Number.isFinite(qty) || qty <= 0) {
      showToast('Enter a valid delivery quantity in pairs.', 'error');
      return;
    }
    const rate = Number(editDeliveryForm.rate) || 0;
    await runSaveWithLock(async () => {
      setIsUpdatingDelivery(true);
      try {
        if (updateStockDelivery) {
          await updateStockDelivery(editingDelivery.id, {
            date: editDeliveryForm.date,
            billNo: String(editDeliveryForm.billNo || '').trim(),
            gatePassNo: String(editDeliveryForm.gatePassNo || '').trim(),
            article: String(editDeliveryForm.article || '').trim(),
            size: String(editDeliveryForm.size || '').trim(),
            quantity: qty,
            rate,
            amount: qty * rate,
            vehicleNo: String(editDeliveryForm.vehicleNo || '').trim(),
            driverName: String(editDeliveryForm.driverName || '').trim(),
            biltyNo: String(editDeliveryForm.biltyNo || '').trim()
          });
        }
        showToast('Delivery updated successfully.');
        setEditingDelivery(null);
      } catch (err: any) {
        console.error('Error updating delivery:', err);
        showToast(err?.message || 'Could not update delivery.', 'error');
      } finally {
        setIsUpdatingDelivery(false);
      }
    });
  };

  const executeQuickDelivery = async (payload: {
    orderId: string;
    customerName: string;
    date: string;
    gatePassNo: string;
    billNo?: string;
    vehicleNo?: string;
    driverName?: string;
    biltyNo?: string;
    isExtraDeliveryConfirmed?: boolean;
    totalExtraDeliveredQty?: number;
    allowDuplicate?: boolean;
    items: Array<{ article: string; size: string; quantity: number; extraDeliveredQty?: number }>;
  }) => {
    if (savingDeliveryLockRef.current || isSavingDelivery || isSaveLocked) return;
    const totalDeliveredNow = payload.items.reduce((s, i) => s + i.quantity, 0);
    const uniqueArts = Array.from(new Set(payload.items.map(i => i.article)));

    await runSaveWithLock(async () => {
      savingDeliveryLockRef.current = true;
      setIsSavingDelivery(true);

      try {
        const result = await deliverBulkFromStock(payload);
        setPendingExtraDeliveryConfirm(null);
        setDeliverySuccessModal({
          isOpen: true,
          gatePassNo: result.gatePassNo,
          billNo: payload.billNo || '-',
          article: uniqueArts.join(', '),
          size:
            payload.items.length === 1
              ? `Size ${payload.items[0].size}`
              : `${payload.items.length} Size Entries`,
          qty: totalDeliveredNow,
          customerName: payload.customerName,
          remainingAfter: Math.max(0, remainingToDeliverPairs - totalDeliveredNow)
        });
      } catch (err: any) {
        console.error('Error saving delivery:', err);
        showToast(err?.message || 'Could not record delivery. Please try again.', 'error');
      } finally {
        setIsSavingDelivery(false);
        setTimeout(() => {
          savingDeliveryLockRef.current = false;
        }, 500);
      }
    });
  };

  const proceedQuickDeliveryAfterDupCheck = async (
    params: {
      customerName: string;
      deliveryDate: string;
      gatePassNo: string;
      billNo: string;
      vehicleNo: string;
      driverName: string;
      biltyNo: string;
      allowDuplicate?: boolean;
      itemsToDeliver: Array<{ article: string; size: string; quantity: number }>;
      combinedByArtSize: Map<string, { article: string; size: string; totalQty: number; ordered: number; delivered: number; balance: number }>;
    }
  ) => {
    if (!order) return;
    const {
      customerName,
      deliveryDate,
      gatePassNo,
      billNo,
      vehicleNo,
      driverName,
      biltyNo,
      allowDuplicate,
      itemsToDeliver,
      combinedByArtSize
    } = params;

    const extraBreakdown: ExtraDeliveryLineBreakdown[] = [];
    const extraByKey = new Map<string, number>();
    let totalOrderedOver = 0;
    let totalDeliveringOver = 0;
    let totalExtraQty = 0;

    for (const [k, check] of combinedByArtSize.entries()) {
      const remBefore = Math.max(0, check.balance);
      if (check.totalQty > remBefore) {
        const extraQty = check.totalQty - remBefore;
        extraByKey.set(k, extraQty);
        totalOrderedOver += check.ordered;
        totalDeliveringOver += check.delivered + check.totalQty;
        totalExtraQty += extraQty;
        extraBreakdown.push({
          article: check.article,
          size: check.size,
          orderedQty: check.ordered,
          deliveringTotalQty: check.delivered + check.totalQty,
          thisDeliveryQty: check.totalQty,
          extraQty
        });
      }
    }

    if (extraBreakdown.length > 0) {
      const itemsWithExtra = itemsToDeliver.map(itm => {
        const k = `${normalizeTextKey(itm.article)}___${canonicalSizeKey(itm.size)}`;
        const remExtra = extraByKey.get(k) || 0;
        const assignExtra = Math.min(itm.quantity, remExtra);
        if (assignExtra > 0) extraByKey.set(k, remExtra - assignExtra);
        return { ...itm, extraDeliveredQty: assignExtra };
      });
      setPendingExtraDeliveryConfirm({
        mode: 'quick',
        orderedQty: totalOrderedOver,
        deliveringQty: totalDeliveringOver,
        extraQty: totalExtraQty,
        breakdown: extraBreakdown,
        payload: {
          orderId: order.id,
          customerName,
          date: deliveryDate,
          gatePassNo,
          billNo,
          vehicleNo,
          driverName,
          biltyNo,
          isExtraDeliveryConfirmed: true,
          totalExtraDeliveredQty: totalExtraQty,
          allowDuplicate,
          items: itemsWithExtra
        }
      });
      return;
    }

    await executeQuickDelivery({
      orderId: order.id,
      customerName,
      date: deliveryDate,
      gatePassNo,
      billNo,
      vehicleNo,
      driverName,
      biltyNo,
      allowDuplicate,
      items: itemsToDeliver
    });
  };

  const handleSaveQuickDelivery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingDeliveryLockRef.current || isSavingDelivery || isSaveLocked) return;

    const deliveryDate = String(deliveryForm.date || '').trim();
    if (!deliveryDate) {
      showToast('Delivery Date is required. Please choose a valid date.', 'error');
      return;
    }

    const customerName = String(order?.customerName || '').trim();
    if (!customerName) {
      showToast('Customer Name is missing for this order.', 'error');
      return;
    }

    const itemsToDeliver: Array<{ article: string; size: string; quantity: number }> = [];
    const combinedByArtSize = new Map<string, { article: string; size: string; totalQty: number; ordered: number; delivered: number; balance: number }>();

    for (const row of gatePassRows) {
      const art = row.article.trim();
      if (!art) continue;
      const artEntry = orderArticleCatalog.find(a => a.article.toLowerCase() === art.toLowerCase());
      Object.entries(row.sizeQtys).forEach(([szKey, rawVal]) => {
        const qty = Math.round(Number(rawVal) || 0);
        if (qty <= 0) return;
        const sizeMeta = artEntry?.sizes.find(s => canonicalSizeKey(s.size) === canonicalSizeKey(szKey));
        const ordered = sizeMeta ? sizeMeta.ordered : totalOriginalPairs;
        const delivered = sizeMeta ? sizeMeta.delivered : totalDeliveredPairs;
        const balance = sizeMeta ? sizeMeta.balance : remainingToDeliverPairs;
        const mapKey = `${normalizeTextKey(art)}___${canonicalSizeKey(szKey)}`;
        const prev = combinedByArtSize.get(mapKey) || {
          article: art,
          size: szKey.trim(),
          totalQty: 0,
          ordered,
          delivered,
          balance
        };
        prev.totalQty += qty;
        combinedByArtSize.set(mapKey, prev);
        itemsToDeliver.push({
          article: art,
          size: szKey.trim(),
          quantity: qty
        });
      });
    }

    if (itemsToDeliver.length === 0) {
      showToast('Enter delivery quantity (> 0) for at least one Article and Size.', 'error');
      return;
    }

    const billNo = String(deliveryForm.billNo || '').trim();
    const gatePassNo = String(deliveryForm.gatePassNo || '').trim() || getNextGatePassNo();
    const vehicleNo = String(deliveryForm.vehicleNo || '').trim();
    const driverName = String(deliveryForm.driverName || '').trim();
    const biltyNo = String(deliveryForm.biltyNo || '').trim();

    // If editing an existing Gate Pass (single or bulk), update via updateBulkDeliveryPass directly
    if (editingGatePassMeta && updateBulkDeliveryPass && order) {
      await runSaveWithLock(async () => {
        savingDeliveryLockRef.current = true;
        setIsSavingDelivery(true);
        try {
          await updateBulkDeliveryPass({
            ids: editingGatePassMeta.deliveryIds,
            orderId: order.id,
            customerName,
            date: deliveryDate,
            gatePassNo,
            billNo,
            vehicleNo,
            driverName,
            biltyNo,
            items: itemsToDeliver
          });
          setEditingGatePassMeta(null);
          setIsDeliverModalOpen(false);
          setActiveTab('delivery');
          showToast(`Gate Pass ${gatePassNo} updated successfully.`);
        } catch (err: any) {
          console.error('Error updating Gate Pass:', err);
          showToast(err?.message || 'Could not update Gate Pass.', 'error');
        } finally {
          setIsSavingDelivery(false);
          setTimeout(() => {
            savingDeliveryLockRef.current = false;
          }, 400);
        }
      });
      return;
    }

    const dupMatches = findDuplicateDeliveryMatches(gatePassNo, deliveryDate, itemsToDeliver);
    if (dupMatches.length > 0) {
      const first = dupMatches[0];
      setPendingDuplicateDelivery({
        mode: 'quick',
        message: buildSameEntryMessage({
          date: deliveryDate,
          actor: customerName,
          article: first.article,
          size: first.size,
          qty: first.quantity,
          orderNo: order?.orderNo
        }),
        payload: {
          customerName,
          deliveryDate,
          gatePassNo,
          billNo,
          vehicleNo,
          driverName,
          biltyNo,
          itemsToDeliver,
          combinedByArtSize
        }
      });
      return;
    }

    await proceedQuickDeliveryAfterDupCheck({
      customerName,
      deliveryDate,
      gatePassNo,
      billNo,
      vehicleNo,
      driverName,
      biltyNo,
      itemsToDeliver,
      combinedByArtSize
    });
  };

  const handleConfirmExtraDeliveryYes = async () => {
    if (!pendingExtraDeliveryConfirm) return;
    if (pendingExtraDeliveryConfirm.mode === 'quick') {
      await executeQuickDelivery(pendingExtraDeliveryConfirm.payload);
    } else {
      await executeBulkDelivery(pendingExtraDeliveryConfirm.payload);
    }
  };

  const handleCancelExtraDeliveryNo = () => {
    setPendingExtraDeliveryConfirm(null);
    showToast('Extra delivery cancelled by user.', 'info');
  };

  const handleAcknowledgeDeliverySuccess = () => {
    const qty = deliverySuccessModal?.qty || 0;
    const gp = deliverySuccessModal?.gatePassNo || '';
    setDeliverySuccessModal(null);
    setIsDeliverModalOpen(false);
    setActiveTab('delivery');
    showToast(`Delivery recorded: ${qty.toLocaleString()} pairs with Gate Pass ${gp}.`);
  };

  // Manual Unit Rate handlers for Section C -> 1. Order Created
  const handleManualRateInputChange = (rowKey: string, value: string) => {
    setManualRateInputs(prev => ({ ...prev, [rowKey]: value }));
  };

  const handleCommitManualRate = async (itm: OrderItem, idx: number, rawValue: string) => {
    const trimmed = rawValue.trim();
    if (!trimmed) {
      if (itm.manualUnitRate !== null && itm.manualUnitRate !== undefined) {
        try {
          await updateOrderItemManualRate(order.id, { id: itm.id, index: idx }, null);
        } catch (err) {
          console.error('Error clearing manual rate:', err);
        }
      }
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed < 0) return;
    if (itm.manualUnitRate === parsed) return;
    try {
      await updateOrderItemManualRate(order.id, { id: itm.id, index: idx }, parsed);
      showToast('Unit rate updated.');
    } catch (err) {
      console.error('Error saving manual unit rate:', err);
      showToast('Could not save unit rate.', 'error');
    }
  };

  // PDF Export handlers (works dynamically for ALL orders)
  const handleTogglePdfSection = (sectionKey: OrderPdfSectionKey) => {
    setSelectedPdfSections(prev =>
      prev.includes(sectionKey) ? prev.filter(s => s !== sectionKey) : [...prev, sectionKey]
    );
  };

  const handleGenerateOrderPdf = (overrideSections?: OrderPdfSectionKey[]) => {
    const sectionsToExport = overrideSections && overrideSections.length > 0 ? overrideSections : selectedPdfSections;
    if (sectionsToExport.length === 0) {
      showToast('Please select at least one PDF section.', 'error');
      return;
    }

    const normArt = (s: string) => normalizeTextKey(s);
    const normSize = (s: string) => normalizeSizeKey(s);

    // 1. Original Customer Order rows (Article, Size, Ordered Qty, Delivered, Remaining Balance)
    const originalSizeRows: OrderPdfSizeRow[] = [];
    validOrderItems.forEach(item => {
      const article = item.title || item.gloveType || item.article || 'Unspecified Article';
      const origQty = Number(item.originalQty) || Number(item.totalPairs) || Number(item.qty) || 0;
      let sizeRows: { size: string; quantity: number }[] = [];
      if (item.customSizes && item.customSizes.length > 0) {
        sizeRows = item.customSizes
          .filter(cs => Number(cs.quantity) > 0 || (cs.size && cs.size.trim().length > 0))
          .map(cs => ({ size: cs.size || 'Standard', quantity: Number(cs.quantity || 0) }));
      } else if (item.size) {
        const rawSize = item.size;
        const cleanSize =
          rawSize === '10000' || rawSize === '10,000' || rawSize === String(origQty) ? 'Standard' : rawSize;
        sizeRows = [{ size: cleanSize, quantity: origQty }];
      } else {
        const sz = Object.entries(item.sizes || {}).filter(([, q]) => Number(q) > 0);
        sizeRows = sz.length
          ? sz.map(([s, q]) => ({ size: s.toUpperCase(), quantity: Number(q || 0) }))
          : [{ size: 'Standard', quantity: origQty }];
      }
      sizeRows.sort((a, b) => {
        const numA = parseFloat(a.size);
        const numB = parseFloat(b.size);
        if (!isNaN(numA) && !isNaN(numB)) return numA - numB;
        return a.size.localeCompare(b.size, undefined, { numeric: true });
      });

      sizeRows.forEach(sr => {
        const delivered = getSizeDelivered(article, sr.size);
        originalSizeRows.push({
          article,
          size: sr.size,
          ordered: sr.quantity,
          delivered,
          remaining: sr.quantity - delivered
        });
      });
    });

    // 2. Summary rows from Single Source of Truth (Article, Size, Ordered, Cutting Received, Cutting Balance, Extra, Delivered, Remaining)
    const derivedForPdf = orderDerivedMetrics || getOrderDerivedMetricsFromContext(order);
    const summaryRows: OrderPdfSummaryRow[] = (derivedForPdf?.sizeRows || []).map(r => ({
      article: r.article,
      size: r.size,
      ordered: r.ordered,
      cuttingReceived: r.cuttingReceived,
      cuttingBalance: r.cuttingBalance,
      extraCutting: r.extraCutting,
      delivered: r.delivered,
      remaining: Math.max(0, r.remainingToDeliver)
    }));

    // 3. Cutting groups for PDF using same Single Source of Truth
    const pdfCuttingGroups: OrderPdfCuttingGroup[] = cuttingArticleGroups.map(g => {
      const issuedPairs = g.rows.reduce((sum, row) => sum + (row.type === 'GIVE' || row.isLegacyCut ? row.qty : 0), 0);
      const dm = derivedForPdf?.getSizeMetrics(g.article, g.size);
      const receivedPairs = dm?.cuttingReceived ?? 0;
      const cuttingBalance = dm?.cuttingBalance ?? Math.max(0, g.orderedPairs - receivedPairs);
      const extraCutting = dm?.extraCutting ?? Math.max(0, receivedPairs - g.orderedPairs);
      const status =
        extraCutting > 0
          ? 'Extra Cutting'
          : g.orderedPairs > 0 && receivedPairs >= g.orderedPairs
            ? 'Completed'
            : receivedPairs > 0 || issuedPairs > 0
              ? 'In Progress'
              : 'Pending';

      return {
        article: g.article,
        size: g.size,
        orderedPairs: g.orderedPairs,
        issuedPairs,
        receivedPairs,
        cuttingBalance,
        extraCutting,
        status,
        rows: g.rows
      };
    });

    const pdfCuttingBatches = cuttingArticleGroups
      .flatMap(g => g.rows.filter(r => r.type !== 'TRANSFER_OUT' && !r.isExtraTransferCredit))
      .map(r => ({
        date: r.date,
        billNo: r.billNo ? `Bill: ${r.billNo}` : '-',
        cutterName: r.deletedCutterDisplay || r.cutterName,
        article: r.article,
        size: r.size,
        qty: r.qty,
        type: r.type,
        status: r.status,
        notes: r.notes
      }))
      .sort((a, b) => safeStringCompare(a.date, b.date) || safeStringCompare(a.article, b.article));

    const pdfCuttingTransferOutRows: OrderPdfCuttingTransferRow[] = orderTransferOutList.map(tr => ({
      date: tr.date,
      fromOrder: `#${tr.fromOrderNo || order.orderNo}`,
      fromArticle: tr.fromArticle,
      fromSize: tr.fromSize,
      qty: tr.qty,
      toOrder: tr.toOrderNo ? `#${tr.toOrderNo}${tr.toCustomerName ? ` (${tr.toCustomerName})` : ''}` : tr.toCustomerName || '-',
      toArticle: tr.toArticle,
      toSize: tr.toSize,
      note: tr.note || '-',
      transferredBy: tr.transferredBy || 'Admin'
    }));

    const pdfCuttingTransferInRows: OrderPdfCuttingTransferRow[] = orderTransferInList.map(tr => ({
      date: tr.date,
      fromOrder: tr.fromOrderNo ? `#${tr.fromOrderNo}${tr.fromCustomerName ? ` (${tr.fromCustomerName})` : ''}` : tr.fromCustomerName || '-',
      fromArticle: tr.fromArticle,
      fromSize: tr.fromSize,
      qty: tr.qty,
      toOrder: `#${tr.toOrderNo || order.orderNo}`,
      toArticle: tr.toArticle,
      toSize: tr.toSize,
      note: tr.note || '-',
      transferredBy: tr.transferredBy || 'Admin'
    }));

    // 4. Stitching records for this order
    const orderStitchOrders = (stitchingOrders || []).filter(
      so => so.orderId === order.id || Boolean(order.orderNo && so.orderNo === order.orderNo)
    );
    const orderStitchHistory = (stitchingHistory || []).filter(
      h => h.orderId === order.id || Boolean(order.orderNo && h.orderNo === order.orderNo)
    );

    // 5. Order Created rows (respecting manual-only rates: blank when not manually entered)
    const orderCreatedRows: OrderPdfOrderCreatedRow[] = validOrderItems.map((itm, idx) => {
      const rawIdx = (order.items || []).indexOf(itm);
      const resolvedIdx = rawIdx >= 0 ? rawIdx : idx;
      const rowKey = itm.id || `row-${resolvedIdx}`;
      const orig = Number(itm.originalQty) || Number(itm.totalPairs) || Number(itm.qty) || 0;
      const sz = itm.sizes || { small: 0, medium: 0, large: 0, xl: 0, xxl: 0 };
      const sizeMatrix =
        itm.customSizes && itm.customSizes.length > 0
          ? itm.customSizes.map(cs => `${cs.size}:${cs.quantity}`).join(', ')
          : Object.entries(sz)
              .filter(([, q]) => Number(q) > 0)
              .map(([k, q]) => `${k.toUpperCase()}:${q}`)
              .join(', ') || itm.size || 'Standard';
      const draftStr = (manualRateInputs[rowKey] ?? '').trim();
      const parsedManual = draftStr !== '' ? Number(draftStr) : null;
      const validRate = parsedManual !== null && Number.isFinite(parsedManual) && parsedManual >= 0 ? parsedManual : null;

      return {
        index: idx + 1,
        orderNo: order.orderNo,
        customer: order.customerName,
        article: itm.title || itm.gloveType || itm.article || '-',
        sizeMatrix,
        unitRate: validRate,
        originalQty: orig,
        totalValue: validRate !== null ? orig * validRate : null
      };
    });

    // Maintain section order cleanly
    const orderedKeys: OrderPdfSectionKey[] = overrideSections && overrideSections.length > 0
      ? overrideSections
      : (
          ['full_order', 'order_status', 'original_order', 'summary', 'cutting_detail', 'delivery_detail', 'order_history'] as OrderPdfSectionKey[]
        ).filter(k => sectionsToExport.includes(k));

    const pdfDeliveryRows = orderDeliveryRecords.map(d => {
      const szKey = `${normalizeTextKey(d.article)}___${normalizeSizeKey(d.size)}`;
      const matchedBillSz = orderBillSummary.sizeRows.find(b => b.key === szKey);
      return {
        date: d.date,
        billNo: d.billNo,
        gatePassNo: d.entryType === 'return_inward' ? (d.returnNo || d.gatePassNo) : d.gatePassNo,
        article: d.article,
        size: d.size,
        qty: d.qty,
        billedQty: d.entryType === 'return_inward' ? 0 : matchedBillSz?.billedQty,
        billRemainingQty: d.entryType === 'return_inward' ? 0 : matchedBillSz?.pendingBillQty,
        entryType: d.entryType,
        returnReason: d.returnReason,
        deliveredTo: d.deliveredTo || order.customerName,
        vehicleNo: d.vehicleNo,
        driverName: d.driverName,
        balanceRemaining: d.balanceRemaining,
        status: d.status
      };
    });

    const result = generateOrderPdfDocument({
      order,
      factoryName: settings.factoryName || 'Glove Factory ERP',
      selectedSections: orderedKeys,
      originalSizeRows,
      summaryRows,
      cuttingGroups: pdfCuttingGroups,
      cuttingBatches: pdfCuttingBatches,
      cuttingTransferOutRows: pdfCuttingTransferOutRows,
      cuttingTransferInRows: pdfCuttingTransferInRows,
      stitchingOrders: orderStitchOrders,
      stitchingHistory: orderStitchHistory,
      deliveryRows: pdfDeliveryRows,
      orderCreatedRows,
      totals: {
        totalOriginalPairs,
        cuttingGivenPairs,
        cuttingReceivedPairs,
        cuttingBalancePairs,
        extraCuttingPairs,
        totalDeliveredPairs,
        returnInwardPairs: totalReturnInwardPairs,
        billedPairs: orderBillSummary.billedPairs,
        remainingToDeliverPairs,
        isOrderCompleted
      }
    });

    try {
      URL.revokeObjectURL(result.blobUrl);
    } catch {
      // ignore revoke error
    }
    openPdfInViewer(result.doc, result.fileName, {
      title: `#${order.orderNo} — ${order.customerName}`
    });
    setIsPdfSelectModalOpen(false);
    showToast('Opened PDF in viewer.');
  };

  return (
    <div className="space-y-6 w-full min-w-0 pb-16">
      {/* =========================================================================
          STICKY TOP HEADER: AUTO-ADJUSTS FROM FULL HEADER TO <=40PX SINGLE LINE ON SCROLL
          ========================================================================= */}
      <div
        ref={headerCardRef}
        className={`sticky top-[var(--erp-header-h,72px)] z-20 bg-white/95 backdrop-blur-md border border-slate-200/90 transition-all duration-200 ease-out ${
          isHeaderCompact
            ? 'rounded-xl shadow-sm px-2.5 sm:px-4 py-0 max-h-[40px]'
            : 'rounded-2xl shadow-md p-4 sm:p-5'
        }`}
      >
        {/* COMPACT SINGLE-LINE MODE (<= 40px HEIGHT) WHEN SCROLLED DOWN */}
        <div
          className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out print:hidden ${
            isHeaderCompact
              ? 'grid-rows-[1fr] opacity-100'
              : 'grid-rows-[0fr] opacity-0 pointer-events-none'
          }`}
        >
          <div className="overflow-hidden">
            <div className="h-[38px] max-h-[38px] flex items-center gap-1.5 sm:gap-2 overflow-x-auto whitespace-nowrap text-[10.5px] sm:text-xs [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <button
                type="button"
                onClick={onBack}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 font-bold transition shrink-0 cursor-pointer"
                title="View All Customer Orders"
              >
                <ArrowLeft className="w-3 h-3" />
                <span>View All Orders</span>
              </button>
              <span className="font-mono font-black text-blue-700 shrink-0">
                #{order.orderNo}
              </span>
              <button
                type="button"
                onClick={handleOpenEditOrderNo}
                className="p-0.5 rounded text-slate-400 hover:text-blue-700 hover:bg-blue-50 transition shrink-0 cursor-pointer"
                title="Edit Order Number"
                aria-label="Edit Order Number"
              >
                <Pencil className="w-3 h-3" />
              </button>
              <span className="text-slate-300 select-none shrink-0">|</span>
              <span className="font-bold text-slate-900 max-w-[100px] sm:max-w-[240px] truncate shrink-0">
                {order.customerName}
              </span>
              {order.poNo && (
                <>
                  <span className="text-slate-300 select-none shrink-0">|</span>
                  <span className="font-mono font-bold text-indigo-700 shrink-0">
                    PO No: {order.poNo}
                  </span>
                </>
              )}
              <span className="text-slate-300 select-none shrink-0">|</span>
              <span
                className={`font-bold shrink-0 ${
                  isOrderClosed ? 'text-slate-600' : isOrderCompleted ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {isOrderClosed ? 'Closed' : isOrderCompleted ? 'Completed' : 'In Progress'}
              </span>
              <span className="text-slate-300 select-none shrink-0">|</span>
              <span className="font-mono font-bold text-blue-700 shrink-0">
                Total: {totalOriginalPairs.toLocaleString()}
              </span>
              <span className="text-slate-300 select-none shrink-0">|</span>
              <span className="font-mono font-bold text-amber-700 shrink-0">
                Cutting: {cuttingReceivedPairs.toLocaleString()}
              </span>
              <span className="text-slate-300 select-none shrink-0">|</span>
              <span className="font-mono font-bold text-emerald-700 shrink-0">
                Dispatched: {dispatchedPairs.toLocaleString()}
              </span>
            </div>
          </div>
        </div>

        {/* FULL BIG HEADER MODE (SHOWN AT TOP OF PAGE) */}
        <div
          className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out print:!grid-rows-[1fr] print:!opacity-100 ${
            isHeaderCompact
              ? 'grid-rows-[0fr] opacity-0 pointer-events-none'
              : 'grid-rows-[1fr] opacity-100'
          }`}
        >
          <div className="overflow-hidden">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              {/* Back & Order Meta */}
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={onBack}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 transition shrink-0 cursor-pointer"
                  title="Back to Customer Orders"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>View All Orders</span>
                </button>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-black text-lg text-blue-700">
                      #{order.orderNo}
                    </span>
                    <button
                      type="button"
                      onClick={handleOpenEditOrderNo}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-blue-200 bg-blue-50 hover:bg-blue-100 text-[11px] font-bold text-blue-700 transition active:scale-95 cursor-pointer"
                      title="Edit Order Number"
                    >
                      <Pencil className="w-3 h-3" />
                      <span>Edit</span>
                    </button>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                        order.status === 'Closed - Force Closed'
                          ? 'bg-rose-100 text-rose-800 border-rose-300'
                          : isOrderClosed
                            ? 'bg-slate-200 text-slate-800 border-slate-300'
                            : isOrderCompleted
                              ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                              : 'bg-amber-100 text-amber-800 border-amber-300'
                      }`}
                    >
                      {isOrderClosed ? getOrderStatusBadge(order.status).label : isOrderCompleted ? 'Completed' : 'In Progress'}
                    </span>
                    {order.poNo && (
                      <button
                        type="button"
                        onClick={() => setActiveModule('po_orders')}
                        className="px-2.5 py-0.5 rounded-md text-xs font-black font-mono bg-indigo-100 text-indigo-800 border border-indigo-300 hover:bg-indigo-200 transition cursor-pointer"
                        title="Converted from Purchase Order"
                      >
                        PO No: {order.poNo}
                      </button>
                    )}
                    {extraCuttingPairs > 0 && (
                      <span className="px-2.5 py-0.5 rounded-md text-xs font-black font-mono tabular-nums bg-emerald-100 text-emerald-800 border border-emerald-300">
                        Extra Cutting: {extraCuttingPairs.toLocaleString()} Pairs
                      </span>
                    )}
                    {matchedExportBill && (
                      <button
                        type="button"
                        onClick={() => {
                          requestBillUnlock(() => {
                            setSelectedExportBillId(matchedExportBill.id);
                            setActiveModule('khata');
                          });
                        }}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-bold border transition cursor-pointer ${
                          matchedExportBill.isDispatched
                            ? 'bg-blue-100 text-blue-900 border-blue-300 hover:bg-blue-200'
                            : 'bg-emerald-100 text-emerald-900 border-emerald-300 hover:bg-emerald-200'
                        }`}
                        title="Click to open Bill in Export Ledger"
                      >
                        <Receipt className="w-3.5 h-3.5" />
                        <span>
                          {matchedExportBill.isDispatched
                            ? `Bill Dispatch - Dispatched on ${formatDate(matchedExportBill.dispatchedOn || matchedExportBill.date)}`
                            : `Bill Attached - Bill No. ${matchedExportBill.billNo} - Date ${formatDate(matchedExportBill.date)}`}
                        </span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setIsSyncCheckModalOpen(true)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 transition cursor-pointer"
                      title="Manually check Stock vs Order sync"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Check Sync</span>
                    </button>
                  </div>
                  <h1 className="text-base sm:text-lg font-black text-slate-900 truncate mt-0.5">
                    {order.customerName}
                  </h1>
                  {validOrderItems.length > 0 && (
                    <p className="text-xs font-semibold text-slate-500 truncate">
                      Articles: {Array.from(new Set(validOrderItems.map(i => i.title || i.gloveType || i.article).filter(Boolean))).join(', ')}
                    </p>
                  )}
                </div>
              </div>

              {/* Clean Header Action Buttons */}
              <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onOpenCuttingModalForOrder(order.id)}
                  className="px-3 py-2 rounded-xl text-xs font-black bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm transition active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span className="truncate">Receive Cutting</span>
                </button>
                {onEditOrder && (
                  <button
                    type="button"
                    onClick={() => onEditOrder(order)}
                    className="px-3 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-sm transition active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Edit Order</span>
                  </button>
                )}
                {canDeleteRecords && onRequestDeleteOrder && (
                  <button
                    type="button"
                    onClick={() => onRequestDeleteOrder(order)}
                    className="px-3 py-2 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white shadow-sm transition active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Delete Order</span>
                  </button>
                )}
                {isOrderClosed ? (
                  canReopenClosedOrder && (
                    <button
                      type="button"
                      disabled={isClosingOrder}
                      onClick={() => setIsReopenConfirmOpen(true)}
                      className="px-3 py-2 rounded-xl text-xs font-bold bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-300 shadow-sm transition active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">Re-Open Order</span>
                    </button>
                  )
                ) : (
                  <button
                    type="button"
                    onClick={handleRequestCloseOrder}
                    className="px-3 py-2 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-900 text-white shadow-sm transition active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Lock className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Close Order</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={isOrderClosed}
                  onClick={handleOpenBulkDeliver}
                  className="col-span-2 sm:col-span-1 px-3.5 py-2 rounded-xl text-xs font-black bg-emerald-700 hover:bg-emerald-800 text-white shadow-sm transition active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                  title={isOrderClosed ? 'Order is Closed' : 'Deliver - Bulk / Multiple Articles'}
                >
                  <Truck className="w-4 h-4 shrink-0" />
                  <span className="truncate">Deliver - Bulk / Multiple Articles</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsReviewOrderOpen(true)}
                  className="px-3 py-2 rounded-xl text-xs font-bold bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-300 shadow-xs transition active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Review Order</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleGenerateOrderPdf(['full_order'])}
                  className="px-3.5 py-2 rounded-xl text-xs font-bold bg-blue-700 hover:bg-blue-800 text-white shadow-sm transition active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">PDF - Full Order</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsPdfSelectModalOpen(true)}
                  title="Download PDF"
                  aria-label="Download PDF"
                  className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm transition active:scale-95 cursor-pointer"
                >
                  <Download className="w-4 h-4 shrink-0" />
                </button>
              </div>
            </div>

            {/* Real-time Order Progress Bar: Dispatched / Original */}
            <div className="mt-3.5 pt-3 border-t border-slate-100">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold mb-1.5">
                <span className="text-slate-700 flex items-center gap-1.5">
                  <PackageCheck className="w-4 h-4 text-emerald-600" />
                  <span>Dispatched to Customer:</span>
                  <span className="text-emerald-700 font-mono font-black">{dispatchedPairs.toLocaleString()} / {totalOriginalPairs.toLocaleString()} Pairs</span>
                </span>
                <span className="text-slate-500 text-[11px] font-mono font-semibold">
                  {dispatchedPct}% Fulfilled &bull; Cutting Balance: {cuttingBalancePairs.toLocaleString()} Pairs &bull;{' '}
                  {pendingPairs > 0
                    ? `Remaining To Send: ${pendingPairs.toLocaleString()} Pairs`
                    : pendingPairs === 0
                      ? 'Remaining: 0 - Complete'
                      : `Extra Delivered: ${Math.abs(pendingPairs).toLocaleString()} Pairs`}
                </span>
              </div>
              <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden flex">
                <div 
                  style={{ width: `${dispatchedPct}%` }}
                  className="h-full bg-emerald-500 transition-all duration-500 rounded-full"
                  title={`Dispatched: ${dispatchedPairs} Pairs (${dispatchedPct}%)`}
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* CLOSED / FORCE CLOSED BANNER */}
      {isOrderClosed && (
        <div className={`rounded-2xl border-2 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs shadow-xs ${
          order.status === 'Closed - Force Closed'
            ? 'border-rose-300 bg-rose-50 text-rose-900'
            : 'border-slate-300 bg-slate-100 text-slate-800'
        }`}>
          <div className="space-y-0.5">
            <div className="font-black flex items-center gap-2">
              <Lock className="w-4 h-4 shrink-0" />
              <span>
                {order.status === 'Closed - Force Closed'
                  ? 'Order Force Closed — Delivery, Gate Pass & New Bills Disabled'
                  : 'Order Closed — Delivery, Gate Pass & New Bills Disabled'}
              </span>
            </div>
            {order.status === 'Closed - Force Closed' && (
              <div className="text-[11px] font-semibold space-x-2">
                <span>Reason: <strong>{order.forceCloseReason || 'Closed Early'}</strong></span>
                <span>&bull;</span>
                <span className="font-mono font-black text-rose-700">
                  Closed Remaining: {(order.closedRemainingPairs ?? Math.max(0, pendingPairs)).toLocaleString()} Pairs - Not Delivered
                </span>
                {order.forceClosedBy && <span>&bull; By: {order.forceClosedBy}</span>}
              </div>
            )}
          </div>
          {canReopenClosedOrder && (
            <button
              type="button"
              onClick={() => setIsReopenConfirmOpen(true)}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs cursor-pointer"
            >
              Re-Open Order
            </button>
          )}
        </div>
      )}

      {/* LIVE ORDER SYNC WARNING BANNER */}
      {!orderSyncCheck.isSynced && (
        <div className="rounded-2xl border-2 border-red-400 bg-red-50 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-red-900 shadow-xs">
          <div className="flex items-center gap-2 font-bold">
            <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
            <span>
              {orderSyncCheck.message}
            </span>
          </div>
          <button
            type="button"
            onClick={handleResyncOrderStock}
            disabled={isResyncingOrderStock}
            className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 hover:bg-red-700 px-3 py-1.5 text-[11px] font-bold text-white cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isResyncingOrderStock ? 'animate-spin' : ''}`} />
            <span>Refresh Sync</span>
          </button>
        </div>
      )}

      {/* ZERO-ORDER & EXTRA TRANSFER INFO BANNERS */}
      {totalOriginalPairs === 0 && cuttingReceivedPairs > 0 && (
        <div className="rounded-2xl border-2 border-amber-300 bg-amber-50 px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <p className="text-xs sm:text-sm font-black text-amber-950">
                Your default Order quantity is ZERO. You have added Cutting: {cuttingReceivedPairs.toLocaleString()} Pairs. Please add customer order items now.
              </p>
              <p className="text-[11px] font-medium text-amber-800 mt-0.5">
                Ordered Qty is 0 until customer PO items/sizes are added. Cutting Transfer never alters Ordered Qty.
              </p>
            </div>
          </div>
        </div>
      )}

      {orderExtraTransferLogs.filter(l => l.targetOrderId === order.id).length > 0 && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 px-4 py-2.5 space-y-1 text-xs font-bold text-emerald-900">
          {orderExtraTransferLogs
            .filter(l => l.targetOrderId === order.id)
            .map(l => (
              <div key={l.id} className="flex items-center gap-2">
                <ArrowRightLeft className="w-4 h-4 text-emerald-700 shrink-0" />
                <span>
                  From Extra Cutting Transfer - {l.article} - {Number((l as any).qty ?? (l as any).transferQty ?? 0).toLocaleString()} Pairs (Order {l.sourceOrderNo})
                </span>
              </div>
            ))}
        </div>
      )}

      {Array.isArray(order.transferLogs) && order.transferLogs.length > 0 && (
        <div className="rounded-xl border border-blue-200 bg-blue-50/70 px-4 py-2.5 text-xs font-bold text-blue-900 space-y-1">
          {order.transferLogs.map(log => (
            <div key={log.id} className="flex items-center gap-2">
              <ArrowRightLeft className="w-4 h-4 text-blue-700 shrink-0" />
              <span>{log.message}</span>
            </div>
          ))}
        </div>
      )}

      {/* ONE UNIFIED SINGLE-PATTI ORDER & BILL SUMMARY BAR */}
      {(() => {
        const totalBalanceTransferredOut = orderBalanceTransferLogs
          .filter(bt => bt.sourceOrderId === order.id)
          .reduce((s, bt) => s + (Number(bt.qty) || 0), 0);
        const orderBalanceNet = totalOriginalPairs - totalDeliveredPairs;
        const billRehGayaQty = orderBillSummary.netBalanceBillPairs;
        const billRehGayaAmt = orderBillSummary.netBalanceBillAmount;
        const itemBase =
          'inline-flex flex-wrap items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-bold font-mono tabular-nums';

        return (
          <div className="rounded-2xl border border-slate-200 bg-white p-3 sm:p-3.5 shadow-2xs">
            <div className="flex flex-wrap items-center gap-2">
              <div className={`${itemBase} border-slate-200 bg-slate-50 text-slate-900`}>
                <span className="text-[11px] font-sans uppercase tracking-wide text-slate-500">Ordered:</span>
                <span>{totalOriginalPairs.toLocaleString()}</span>
              </div>

              <div className={`${itemBase} border-amber-200 bg-amber-50/60 text-amber-900`}>
                <span className="text-[11px] font-sans uppercase tracking-wide text-amber-700">Cutting Received:</span>
                <span>{cuttingReceivedPairs.toLocaleString()}</span>
              </div>

              <div className={`${itemBase} border-emerald-200 bg-emerald-50/60 text-emerald-900`}>
                <span className="text-[11px] font-sans uppercase tracking-wide text-emerald-700">
                  {totalReturnInwardPairs > 0 ? 'Net Delivered:' : 'Delivered:'}
                </span>
                <span className="font-black">{totalDeliveredPairs.toLocaleString()}</span>
                {totalReturnInwardPairs > 0 && (
                  <>
                    <span className="text-slate-300">|</span>
                    <span className="text-[11px] text-slate-600">Gross: {totalGrossDeliveredPairs.toLocaleString()}</span>
                    <span className="text-slate-300">|</span>
                    <span className="text-[11px] text-rose-700">Return: -{totalReturnInwardPairs.toLocaleString()}</span>
                  </>
                )}
              </div>

              <div
                className={`${itemBase} ${
                  orderBalanceNet > 0
                    ? 'border-amber-300 bg-amber-50 text-amber-800'
                    : orderBalanceNet === 0
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                      : 'border-red-300 bg-red-50 text-red-700'
                }`}
              >
                <span className="text-[11px] font-sans uppercase tracking-wide">
                  {orderBalanceNet > 0
                    ? `Total Remaining To Send: ${orderBalanceNet.toLocaleString()} Pairs`
                    : orderBalanceNet === 0
                      ? 'Remaining: 0 - Complete'
                      : `Extra Delivered: ${Math.abs(orderBalanceNet).toLocaleString()} Pairs`}
                </span>
              </div>

              <div className={`${itemBase} border-indigo-200 bg-indigo-50/60 text-indigo-900`}>
                <span className="text-[11px] font-sans uppercase tracking-wide text-indigo-700">Extra Cutting:</span>
                <span>{extraCuttingPairs.toLocaleString()}</span>
              </div>

              <div className={`${itemBase} border-emerald-300 bg-emerald-50 text-emerald-800`}>
                <Receipt className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                <button
                  type="button"
                  onClick={() => {
                    if (!canViewBills) {
                      showToast('Permission Denied: You do not have permission to view bills.', 'error');
                      return;
                    }
                    setBillModalArticleFilter(null);
                    setIsOrderBillsModalOpen(true);
                  }}
                  className="hover:underline cursor-pointer inline-flex items-center gap-1"
                  title="Click to open Bills for this Order"
                >
                  <span className="text-[11px] font-sans uppercase tracking-wide text-emerald-700">Billed:</span>
                  <span className="text-slate-900">{orderBillSummary.billedPairs.toLocaleString()} Pairs</span>
                </button>
                {orderBillSummary.billSummaries.length > 0 ? (
                  <span className="text-[11px] text-blue-700">
                    (Bill No:{' '}
                    {orderBillSummary.billSummaries.map((bs, idx) => (
                      <React.Fragment key={bs.billId}>
                        {idx > 0 && ', '}
                        <button
                          type="button"
                          onClick={() => openOrderBillById(bs.billId)}
                          className="hover:underline cursor-pointer font-bold text-blue-700"
                        >
                          {bs.billNo}
                        </button>
                      </React.Fragment>
                    ))}
                    )
                  </span>
                ) : orderBillSummary.cancelledBills.length === 0 ? (
                  <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-bold">
                    No Bill Yet
                  </span>
                ) : null}
              </div>

              {orderBillSummary.cancelledBills.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    if (!canViewBills) {
                      showToast('Permission Denied: You do not have permission to view bills.', 'error');
                      return;
                    }
                    setBillModalArticleFilter(null);
                    setBillModalStatusFilter('cancelled');
                    setIsOrderBillsModalOpen(true);
                  }}
                  className={`${itemBase} border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100 cursor-pointer`}
                  title="Click to inspect cancelled delivery bills"
                >
                  <Ban className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                  <span className="line-through font-black">
                    {orderBillSummary.cancelledBills.map(cb => cb.billNo).join(', ')}
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9px] font-black uppercase">
                    DELIVERY CANCELLED - GOODS NOT DELIVERED
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  if (!canViewBills) {
                    showToast('Permission Denied: You do not have permission to view bills.', 'error');
                    return;
                  }
                  setBillModalArticleFilter(null);
                  setBillModalStatusFilter('all');
                  setIsOrderBillsModalOpen(true);
                }}
                className={`${itemBase} transition cursor-pointer border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-700`}
                title="Click to open Bills for this Order"
              >
                <span className="text-[11px] font-sans uppercase tracking-wide text-rose-600">Pending:</span>
                <span className="text-slate-900">
                  {billRehGayaQty < 0
                    ? `0 Pairs (Extra Billed: ${Math.abs(billRehGayaQty).toLocaleString()})`
                    : `${billRehGayaQty.toLocaleString()} Pairs`}
                </span>
                {orderBillSummary.billedPairs === 0 && totalDeliveredPairs === 0 && orderBillSummary.cancelledBills.length === 0 ? (
                  <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-bold">
                    No Bill Yet
                  </span>
                ) : billRehGayaQty === 0 ? (
                  <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-black">
                    {orderBillSummary.billedPairs > 0 ? 'All Delivered Qty Billed' : 'Fully Billed'}
                  </span>
                ) : billRehGayaQty > 0 ? (
                  <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px] font-black">
                    {billRehGayaQty.toLocaleString()} Pairs Unbilled
                  </span>
                ) : null}
              </button>

              {totalBalanceTransferredOut > 0 && (
                <div className={`${itemBase} border-blue-300 bg-blue-50 text-blue-900`}>
                  <ArrowRightLeft className="w-3.5 h-3.5 text-blue-700" />
                  <span className="text-[11px] font-sans uppercase tracking-wide text-blue-700">Balance Transfer:</span>
                  <span>{totalBalanceTransferredOut.toLocaleString()} Pairs</span>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* =========================================================================
          SECTION A - LIVE ORDER PROGRESS & PIPELINE STATUS (FIRST ON TOP):
          Calculated by querying history collections, NOT by modifying main order.
          ========================================================================= */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base sm:text-lg font-black text-slate-900 tracking-tight flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-blue-600" />
              <span>Section A: Live Order Progress &amp; Pipeline Status</span>
            </h2>
            <p className="text-xs text-slate-500">
              Live calculated metrics from transaction history collections &bull; Main contract quantity is untouched
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsSyncCheckModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 shadow-2xs cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5 text-blue-600" />
              <span>Check Sync</span>
            </button>
            <button
              type="button"
              onClick={() => handleGenerateOrderPdf(['live_progress'])}
              className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 px-3 py-1.5 text-xs font-bold text-blue-800 shadow-2xs cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5 text-blue-600" />
              <span>PDF - Live Progress</span>
            </button>
          </div>
        </div>

        {/* 3 Progress Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-4">
          {/* Card 1: Cutting Received */}
          <div className="bg-white rounded-2xl p-3.5 sm:p-5 border border-slate-200 shadow-xs relative overflow-hidden">
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-amber-700 erp-wrap-text">
                1. CUTTING RECEIVED
              </span>
              <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl border border-slate-200 bg-white text-amber-600 flex items-center justify-center shrink-0">
                <Scissors className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </div>
            </div>
            <div className="mt-2.5 sm:mt-3">
              <div className="text-lg sm:text-2xl font-black text-amber-700 font-mono">
                {cuttingReceivedPairs.toLocaleString()} <span className="text-[11px] sm:text-xs font-medium text-slate-500">Pairs</span>
              </div>
              <div className="mt-1 text-[11px] sm:text-xs text-slate-600 font-mono erp-wrap-text">
                Order Qty: <strong>{totalOriginalPairs.toLocaleString()} Pairs</strong>
              </div>
              <div className={`mt-1 text-[11px] sm:text-xs font-mono font-bold erp-wrap-text ${cuttingBalancePairs > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                Remaining: {cuttingBalancePairs.toLocaleString()} Pairs
              </div>
              {extraCuttingPairs > 0 && (
                <div className="mt-1 text-[11px] sm:text-xs font-mono font-bold text-rose-700">
                  Extra Cutting: {extraCuttingPairs.toLocaleString()} Pairs
                </div>
              )}
              <div className="mt-2 text-[11px] text-slate-500 flex items-center justify-between gap-1">
                <span>{cuttingPct}% of PO</span>
                <span className="font-semibold text-amber-800">{liveOrderCuttingEntries.length || orderCuttings.length} entries</span>
              </div>
              <div className="w-full h-1.5 bg-slate-100 rounded-full mt-2 overflow-hidden">
                <div style={{ width: `${cuttingPct}%` }} className="h-full bg-amber-500 rounded-full" />
              </div>
              <button
                type="button"
                onClick={() => onOpenCuttingModalForOrder(order.id)}
                className="mt-3 w-full inline-flex items-center justify-center gap-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1.5 text-[11px] sm:text-xs font-black text-white shadow-2xs transition cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Receive Cutting</span>
              </button>
            </div>
          </div>

          {/* Card 2: Billed / Dispatched */}
          <div className="bg-white rounded-2xl p-3.5 sm:p-5 border border-slate-200 shadow-xs relative overflow-hidden">
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-blue-700 erp-wrap-text">
                2. Billed / Dispatched
              </span>
              <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl border border-slate-200 bg-white text-blue-600 flex items-center justify-center shrink-0">
                <Receipt className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </div>
            </div>
            <div className="mt-2.5 sm:mt-3">
              <div className="text-lg sm:text-2xl font-black text-blue-700 font-mono">
                {dispatchedPairs.toLocaleString()} <span className="text-[11px] sm:text-xs font-medium text-slate-500">pairs</span>
              </div>
              {totalReturnInwardPairs > 0 && (
                <div className="mt-0.5 text-[11px] font-mono font-bold text-rose-700">
                  Gross {totalGrossDeliveredPairs.toLocaleString()} &minus; Return {totalReturnInwardPairs.toLocaleString()}
                </div>
              )}
              <div className="mt-2 text-[11px] sm:text-xs text-slate-500 flex flex-wrap items-center justify-between gap-1">
                <span>{dispatchedPct}% delivered</span>
                <span className="font-semibold text-blue-800">{orderInvoices.length} Invoices</span>
              </div>
              <div className="w-full h-1.5 bg-slate-100 rounded-full mt-2 overflow-hidden">
                <div style={{ width: `${dispatchedPct}%` }} className="h-full bg-blue-600 rounded-full" />
              </div>
            </div>
          </div>

          {/* Card 3: Pending Balance */}
          <div className="bg-white rounded-2xl p-3.5 sm:p-5 border border-slate-200 shadow-xs relative overflow-hidden">
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-indigo-700 erp-wrap-text">
                3. Pending to Dispatch
              </span>
              <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl border border-slate-200 bg-white text-indigo-600 flex items-center justify-center shrink-0">
                <Clock className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </div>
            </div>
            <div className="mt-2.5 sm:mt-3">
              <div className={`text-lg sm:text-2xl font-black font-mono ${pendingPairs <= 0 ? 'text-emerald-700' : 'text-indigo-700'}`}>
                {Math.max(0, pendingPairs).toLocaleString()}{' '}
                <span className="text-[11px] sm:text-xs font-medium text-slate-500">pairs</span>
              </div>
              {pendingPairs < 0 && (
                <div className="mt-1 text-[11px] sm:text-xs font-mono font-bold text-amber-700">
                  Extra Delivered: {Math.abs(pendingPairs).toLocaleString()} Pairs
                </div>
              )}
              <div className="mt-2 text-[11px] sm:text-xs text-slate-500 flex flex-wrap items-center justify-between gap-1">
                <span>PO - Dispatched</span>
                <span className={`font-bold ${pendingPairs < 0 ? 'text-amber-700' : pendingPairs === 0 ? 'text-emerald-700' : 'text-indigo-800'}`}>
                  {pendingPairs < 0 ? 'Extra Delivered' : pendingPairs === 0 ? 'Fulfilled' : 'In Pipeline'}
                </span>
              </div>
              <div className="w-full h-1.5 bg-slate-100 rounded-full mt-2 overflow-hidden">
                <div 
                  style={{ width: `${totalOriginalPairs > 0 ? Math.max(0, Math.min(100, (pendingPairs / totalOriginalPairs) * 100)) : 0}%` }} 
                  className="h-full bg-indigo-500 rounded-full" 
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          SECTION B - ORIGINAL CUSTOMER ORDER (SECOND - DIRECTLY BELOW SECTION A):
          "Original Customer Order - Never Changes"
          ========================================================================= */}
      <section className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="px-5 py-4 bg-gradient-to-r from-slate-900 to-slate-800 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-blue-500/20 text-blue-300 border border-blue-400/30 flex items-center justify-center">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm sm:text-base font-black tracking-tight">
                  Section B: Original Customer Order
                </h2>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-400/20 text-emerald-300 border border-emerald-400/30 uppercase tracking-wider">
                  Never Changes &bull; Immutable
                </span>
              </div>
              <p className="text-[11px] text-slate-300">
                Primary contract quantities recorded at PO creation. Cutting or dispatching never alters this data.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="text-left sm:text-right">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Original PO Quantity</span>
              <span className="text-base sm:text-lg font-black text-blue-300 font-mono">{totalOriginalPairs} Pairs</span>
            </div>
            <button
              type="button"
              onClick={() => handleGenerateOrderPdf(['original_order'])}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 px-3 py-1.5 text-xs font-bold text-white transition cursor-pointer shrink-0"
            >
              <FileText className="w-3.5 h-3.5 text-blue-300" />
              <span>PDF - Original Contract</span>
            </button>
          </div>
        </div>

        {/* PO Meta Bar */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 p-5 bg-slate-50/70 border-b border-slate-200 text-xs">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Customer Name</span>
            <span className="font-bold text-slate-800 text-sm mt-0.5 block">{order.customerName}</span>
            {order.poNo && (
              <span className="inline-block mt-1 px-2 py-0.5 rounded bg-indigo-100 text-indigo-800 font-mono font-bold text-[11px]">
                PO No: {order.poNo}
              </span>
            )}
            {order.customerPhone && (
              <span className="text-slate-500 text-[11px] flex items-center gap-1 mt-0.5">
                <Phone className="w-3 h-3 text-slate-400" /> {order.customerPhone}
              </span>
            )}
          </div>
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Order Date</span>
            <span className="font-bold text-slate-800 mt-0.5 block">{formatDate(order.orderDate)}</span>
          </div>
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Delivery Date</span>
            <span className="font-bold text-blue-700 mt-0.5 block">{formatDate(order.deliveryDate)}</span>
          </div>
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Total Original Ordered Pairs</span>
            <span className="font-black text-blue-700 font-mono text-sm mt-0.5 block">{totalOriginalPairs} Pairs</span>
          </div>
        </div>

        {/* Balance Transfer Banner (Source Summary & Incoming Received Highlight) */}
        {orderBalanceTransferLogs.length > 0 && (() => {
          const outgoingBal = orderBalanceTransferLogs.filter(bt => bt.sourceOrderId === order.id);
          const incomingBal = orderBalanceTransferLogs.filter(bt => bt.targetOrderId === order.id);
          const totalTransferredOutBal = outgoingBal.reduce((s, bt) => s + (Number(bt.qty) || 0), 0);
          return (
            <div className="mx-4 sm:mx-5 mt-4 space-y-2.5">
              {outgoingBal.length > 0 && (
                <div className="rounded-xl border border-blue-200 bg-blue-50/75 px-3.5 py-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-[11px] font-black uppercase tracking-wider text-blue-900 flex items-center gap-1.5">
                      <ArrowRightLeft className="w-3.5 h-3.5 text-blue-700" />
                      <span>Balance Stock Transferred Out ({outgoingBal.length})</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono font-bold">
                      <span className="text-slate-700">
                        Previous Balance: <strong>{(totalAvailableBalancePairs + totalTransferredOutBal).toLocaleString()} Pairs</strong>
                      </span>
                      <span className="text-blue-700">
                        Transferred Out: <strong>{totalTransferredOutBal.toLocaleString()} Pairs</strong>
                      </span>
                      <span className="text-emerald-700">
                        Current Balance: <strong>{totalAvailableBalancePairs.toLocaleString()} Pairs</strong>
                      </span>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    {outgoingBal.map(bt => (
                      <div key={bt.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white border border-blue-100 px-2.5 py-1.5 text-xs font-semibold text-slate-800">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedCompanyName(bt.targetCustomerName);
                            setSelectedOrderId(bt.targetOrderId);
                          }}
                          className="text-left hover:text-blue-700 hover:underline cursor-pointer"
                        >
                          <span className="font-mono font-black text-blue-700">{bt.qty.toLocaleString()} Pairs</span> ({bt.sourceArticle} Size {bt.sourceSize}) &rarr; Order #{bt.targetOrderNo} ({bt.targetCustomerName}, Size {bt.targetSize}) &bull; {formatDate(bt.date)}
                        </button>
                        {canDeleteRecords && (
                          <button
                            type="button"
                            onClick={() =>
                              setBalanceTransferToDelete({
                                id: bt.id,
                                summary: `${bt.qty.toLocaleString()} Pairs (${bt.sourceArticle} Size ${bt.sourceSize}) -> Order #${bt.targetOrderNo}`
                              })
                            }
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-rose-200 bg-white hover:bg-rose-50 text-[10px] font-bold text-rose-700 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Undo</span>
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {incomingBal.length > 0 && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/75 px-3.5 py-2.5 space-y-1.5">
                  <div className="text-[11px] font-black uppercase tracking-wider text-emerald-900 flex items-center gap-1.5">
                    <ArrowRightLeft className="w-3.5 h-3.5 text-emerald-700" />
                    <span>Incoming Balance Stock ({incomingBal.length})</span>
                  </div>
                  <div className="space-y-1">
                    {incomingBal.map(bt => (
                      <div key={bt.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white border border-emerald-100 px-2.5 py-1.5 text-xs font-semibold text-emerald-950">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedCompanyName(bt.sourceCustomerName);
                            setSelectedOrderId(bt.sourceOrderId);
                          }}
                          className="text-left hover:text-emerald-700 hover:underline cursor-pointer"
                        >
                          Received from Order #{bt.sourceOrderNo} &minus; {bt.qty.toLocaleString()} Pairs &minus; Size {bt.targetSize} &minus; Balance Transfer &minus; {bt.sourceCustomerName} &bull; {formatDate(bt.date)}
                        </button>
                        {canDeleteRecords && (
                          <button
                            type="button"
                            onClick={() =>
                              setBalanceTransferToDelete({
                                id: bt.id,
                                summary: `${bt.qty.toLocaleString()} Pairs from Order #${bt.sourceOrderNo} (${bt.sourceCustomerName})`
                              })
                            }
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-rose-200 bg-white hover:bg-rose-50 text-[10px] font-bold text-rose-700 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Undo</span>
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {/* Cutting Stock Transfer History (Source & Target) */}
        {(() => {
          const outCuttingTransfers = cuttingStockTransfers.filter(t => t.sourceOrderId === order.id);
          const inCuttingTransfers = cuttingStockTransfers.filter(t => t.targetOrderId === order.id);
          if (outCuttingTransfers.length === 0 && inCuttingTransfers.length === 0) return null;
          return (
            <div className="mx-4 sm:mx-5 mt-4 space-y-2.5">
              {outCuttingTransfers.length > 0 && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/75 px-3.5 py-3 space-y-1.5">
                  <div className="text-[11px] font-black uppercase tracking-wider text-emerald-900 flex items-center gap-1.5">
                    <ArrowRightLeft className="w-3.5 h-3.5 text-emerald-700" />
                    <span>Cutting Stock Transferred Out ({outCuttingTransfers.length})</span>
                  </div>
                  {outCuttingTransfers.map(tr => (
                    <div key={tr.id} className="rounded-lg bg-white border border-emerald-100 px-2.5 py-1.5 text-xs font-semibold text-slate-800 flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCompanyName(tr.targetCustomerName);
                          setSelectedOrderId(tr.targetOrderId);
                        }}
                        className="text-left hover:text-emerald-700 hover:underline cursor-pointer"
                      >
                        <span className="font-mono font-black text-emerald-700">{tr.qty.toLocaleString()} Pairs</span> ({tr.sourceArticle} Size {tr.sourceSize}) &rarr; Order #{tr.targetOrderNo} ({tr.targetCustomerName}, {tr.targetArticle}) &bull; {formatDate(tr.date)}
                      </button>
                      {tr.notes && <span className="text-[11px] text-slate-500">{tr.notes}</span>}
                    </div>
                  ))}
                </div>
              )}
              {inCuttingTransfers.length > 0 && (
                <div className="rounded-xl border border-indigo-200 bg-indigo-50/75 px-3.5 py-3 space-y-1.5">
                  <div className="text-[11px] font-black uppercase tracking-wider text-indigo-900 flex items-center gap-1.5">
                    <ArrowRightLeft className="w-3.5 h-3.5 text-indigo-700" />
                    <span>Cutting Stock Transferred In ({inCuttingTransfers.length})</span>
                  </div>
                  {inCuttingTransfers.map(tr => (
                    <div key={tr.id} className="rounded-lg bg-white border border-indigo-100 px-2.5 py-1.5 text-xs font-semibold text-slate-800 flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCompanyName(tr.sourceCustomerName);
                          setSelectedOrderId(tr.sourceOrderId);
                        }}
                        className="text-left hover:text-indigo-700 hover:underline cursor-pointer"
                      >
                        Received <span className="font-mono font-black text-indigo-700">{tr.qty.toLocaleString()} Pairs</span> ({tr.targetArticle} Size {tr.targetSize}) &larr; Order #{tr.sourceOrderNo} ({tr.sourceCustomerName}) &bull; {formatDate(tr.date)}
                      </button>
                      {tr.notes && <span className="text-[11px] text-slate-500">{tr.notes}</span>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })()}

        {/* Glove Items Grouped by Article (Multi-Open Shortcut Headers: Single-click opens, Double-click closes ONLY that article) */}
        <div className="p-4 sm:p-5 space-y-3">
          {validOrderItems.map((item, idx) => {
            const rawItemIdx = (order.items || []).indexOf(item);
            const resolvedItemIdx = rawItemIdx >= 0 ? rawItemIdx : idx;
            const itemArticle = item.title || item.gloveType || item.article || 'Unspecified Article';
            const artKey = item.id || `${itemArticle}___${idx}`;
            const isArticleOpen = Boolean(openArticles[artKey]);
            const origQty = Number(item.originalQty) || Number(item.totalPairs) || Number(item.qty) || 0;
            let sizeRows: { size: string; quantity: number; origIdx?: number }[] = [];
            if (item.customSizes && item.customSizes.length > 0) {
              sizeRows = item.customSizes
                .map((cs, csIdx) => ({ cs, csIdx }))
                .filter(({ cs }) => Number(cs.quantity) > 0 || (cs.size && cs.size.trim().length > 0))
                .map(({ cs, csIdx }) => ({ size: cs.size || 'Standard', quantity: Number(cs.quantity || 0), origIdx: csIdx }));
            }
            if (sizeRows.length === 0 && item.size) {
              const rawSize = item.size;
              const cleanSize = (rawSize === '10000' || rawSize === '10,000' || rawSize === String(origQty)) ? 'Standard' : rawSize;
              sizeRows = [{ size: cleanSize, quantity: origQty, origIdx: 0 }];
            } else if (sizeRows.length === 0) {
              const sz = Object.entries(item.sizes || {}).filter(([, q]) => Number(q) > 0);
              sizeRows = sz.length
                ? sz.map(([s, q], szIdx) => ({ size: s.toUpperCase(), quantity: Number(q || 0), origIdx: szIdx }))
                : [{ size: 'Standard', quantity: origQty, origIdx: 0 }];
            }

            const normalizeArt = (s: string) => normalizeTextKey(s);
            const normalizeSize = (s: string) => canonicalSizeKey(s);

            // Include any extra sizes present in orderDerivedMetrics.sizeRows for this article so top Section B matches bottom report
            if (orderDerivedMetrics?.sizeRows) {
              const artKeyNorm = normalizeArt(itemArticle);
              orderDerivedMetrics.sizeRows
                .filter(dsr => normalizeArt(dsr.article) === artKeyNorm)
                .forEach(dsr => {
                  const cleanSz = (dsr.size || 'Standard').trim() || 'Standard';
                  const hasActivity = dsr.ordered !== 0 || dsr.delivered !== 0 || dsr.cuttingReceived !== 0;
                  if ((cleanSz === '-' || cleanSz === 'Not Size-wise') && !hasActivity) return;
                  if (!sizeRows.some(sr => normalizeSize(sr.size) === normalizeSize(cleanSz))) {
                    sizeRows.push({ size: cleanSz === '-' ? 'Not Size-wise' : cleanSz, quantity: Number(dsr.ordered) || 0 });
                  }
                });
            }

            // Always sort sizes ascending (7, 8, 9, 10)
            sizeRows.sort((a, b) => {
              const numA = parseFloat(a.size);
              const numB = parseFloat(b.size);
              if (!isNaN(numA) && !isNaN(numB)) return numA - numB;
              return a.size.localeCompare(b.size, undefined, { numeric: true });
            });
            const articleTotalOrdered = sizeRows.reduce((sum, sr) => sum + sr.quantity, 0);
            const articleTotalDelivered = getArticleDelivered(itemArticle);
            const articleTotalRemaining = articleTotalOrdered - articleTotalDelivered;
            const articleFulfilledPct = articleTotalOrdered > 0
              ? Math.max(0, Math.min(100, Math.round((articleTotalDelivered / articleTotalOrdered) * 100)))
              : 0;
            const articleHasUnspecified = (orderDeliveryBreakdown.unspecifiedSizeByArticle.get(normalizeArt(itemArticle)) || 0) !== 0;

            const sizeSummaryText = sizeRows
              .map(sr => `Size ${sr.size} (${sr.quantity.toLocaleString()})`)
              .join(' | ');

            const bakayaSizeList = sizeRows
              .map(sr => {
                const delForSz = getSizeDelivered(itemArticle, sr.size);
                return { size: sr.size, bakaya: sr.quantity - delForSz };
              })
              .filter(x => x.bakaya > 0)
              .map(x => `Size ${x.size} - ${x.bakaya.toLocaleString()} Pairs`)
              .join(', ');

            return (
              <div key={artKey} className="rounded-xl border border-slate-200 overflow-hidden bg-white shadow-2xs">
                {/* Compact 1-Line Multi-Open Article Shortcut Header: Single click opens, Double click closes ONLY this article */}
                <div
                  onClick={() => setOpenArticles(prev => (prev[artKey] ? prev : { ...prev, [artKey]: true }))}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    setOpenArticles(prev => ({ ...prev, [artKey]: false }));
                  }}
                  title={isArticleOpen ? 'Double-click header to close this article' : 'Click to expand article sizes'}
                  className={`px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 cursor-pointer select-none transition ${
                    isArticleOpen ? 'bg-slate-100 border-b border-slate-200' : 'bg-slate-50 hover:bg-blue-50/60'
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
                    {isArticleOpen ? (
                      <ChevronDown className="w-4 h-4 text-blue-700 shrink-0" />
                    ) : (
                      <ChevronRight className="w-4 h-4 text-slate-600 shrink-0" />
                    )}
                    <span className="text-xs sm:text-sm font-black text-slate-900">
                      Article: {itemArticle}
                    </span>
                    <span className="text-xs font-mono text-slate-600 truncate">
                      {sizeSummaryText}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <span className="rounded-lg bg-blue-50 border border-blue-200 px-2.5 py-0.5 font-mono text-xs font-black text-blue-800">
                      Total: {articleTotalOrdered.toLocaleString()} Pairs
                    </span>
                    <span
                      className={`rounded-lg border px-2 py-0.5 font-mono text-[11px] font-bold ${
                        articleTotalRemaining < 0
                          ? 'bg-rose-50 border-rose-200 text-rose-700'
                          : articleTotalRemaining === 0
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                            : 'bg-white border-slate-200 text-slate-700'
                      }`}
                    >
                      {articleFulfilledPct}% Fulfilled
                    </span>
                    {isArticleOpen && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleOpenSplitSizes(resolvedItemIdx);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-blue-300 bg-white hover:bg-blue-50 px-2.5 py-1 text-[11px] font-bold text-blue-800 cursor-pointer"
                        title="Split or fix size breakdown"
                      >
                        <Pencil className="w-3 h-3 text-blue-600" />
                        <span>Split / Edit Sizes</span>
                      </button>
                    )}
                  </div>
                </div>

                {isArticleOpen && (
                  <>
                    {/* Size-Wise Breakdown: Mobile Cards (<=768px) — BILL (Billed | Remaining) & Direct Transfer */}
                    {articleHasUnspecified && sizeRows.length > 1 && (
                      <div className="px-4 py-2 bg-amber-50 border-b border-amber-200 text-[11px] font-bold text-amber-800 flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        <span>Not Size-wise - See Article Total (one or more older deliveries have no size recorded)</span>
                      </div>
                    )}
                    <div className="erp-mobile-only divide-y divide-slate-200 bg-white">
                      {sizeRows.map((sr, sIdx) => {
                        const deliveredForSize = getSizeDelivered(itemArticle, sr.size);
                        const remainingForSize = sr.quantity - deliveredForSize;
                        const billRowKey = `${normalizeArt(itemArticle)}___${normalizeSize(sr.size)}`;
                        const billRow = orderBillSummary.sizeRows.find(b => b.key === billRowKey);
                        const billedQty = billRow?.billedQty || 0;
                        const billedAmt = billRow?.billedAmount || 0;
                        const pendingBillQty = billRow?.pendingBillQty ?? Math.max(0, deliveredForSize - billedQty);
                        const pendingBillAmt = billRow?.pendingAmount || 0;
                        const extraStockRow = orderExtraCuttingStockRows.find(
                          er => normalizeArt(er.article) === normalizeArt(itemArticle) && normalizeSize(er.size) === normalizeSize(sr.size)
                        );
                        const rowBalTransfers = orderBalanceTransferLogs.filter(
                          bt =>
                            bt.sourceOrderId === order.id &&
                            normalizeArt(bt.sourceArticle) === normalizeArt(itemArticle) &&
                            normalizeSize(bt.sourceSize) === normalizeSize(sr.size)
                        );

                        return (
                          <div key={`${sr.origIdx ?? sIdx}-${sr.size}-mob`} className="p-3.5 bg-white space-y-2.5">
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <span className="text-[14px] font-mono font-bold text-slate-900">
                                  Size {sr.size}
                                </span>
                                {rowBalTransfers.map(bt => (
                                  <div key={bt.id} className="text-[10px] font-mono font-bold text-blue-700 mt-0.5">
                                    Transferred: {bt.qty.toLocaleString()} Pairs &rarr; #{bt.targetOrderNo} - {bt.targetCustomerName}
                                  </div>
                                ))}
                              </div>
                              <span className="text-[14px] font-mono font-black text-slate-900">
                                Ordered: {sr.quantity.toLocaleString()} Pairs
                              </span>
                            </div>
                            <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 grid grid-cols-2 gap-2 text-xs font-mono">
                              <div>
                                <span className="text-[10px] font-sans font-bold uppercase text-slate-500 block">Delivered</span>
                                <div className="font-black text-slate-900">{deliveredForSize.toLocaleString()} Pairs</div>
                                <div
                                  className={`text-[11px] font-bold leading-tight mt-0.5 ${
                                    remainingForSize > 0
                                      ? 'text-amber-700'
                                      : remainingForSize === 0
                                        ? 'text-emerald-600'
                                        : 'text-red-600'
                                  }`}
                                >
                                  {remainingForSize > 0
                                    ? `Remaining To Send: ${remainingForSize.toLocaleString()} Pairs`
                                    : remainingForSize === 0
                                      ? 'Remaining: 0 - Complete'
                                      : `Extra Delivered: ${Math.abs(remainingForSize).toLocaleString()} Pairs`}
                                </div>
                                {(() => {
                                  const cutRec = getSizeCuttingReceived(itemArticle, sr.size);
                                  const cutStock = cutRec - deliveredForSize;
                                  return (
                                    <div className="mt-1.5 pt-1 border-t border-slate-200 space-y-1">
                                      <div>
                                        <span className="text-[10px] font-sans font-bold uppercase text-slate-500 block">Cutting Received</span>
                                        <div className="font-black text-amber-700">
                                          {cutRec.toLocaleString()} Pairs
                                        </div>
                                      </div>
                                      <div>
                                        <span className="text-[10px] font-sans font-bold uppercase text-slate-500 block">Cutting Stock</span>
                                        <div className={`font-black ${cutStock < 0 ? 'text-rose-600' : cutStock > 0 ? 'text-emerald-700' : 'text-slate-400'}`}>
                                          {cutStock !== 0 ? `${cutStock.toLocaleString()} Pairs` : '0'}
                                        </div>
                                      </div>
                                    </div>
                                  );
                                })()}
                              </div>
                              <div className="text-right">
                                <span className="text-[10px] font-sans font-bold uppercase text-slate-500 block">BILL</span>
                                <div className="text-right space-y-1">
                                  {(billRow?.billEntries && billRow.billEntries.length > 0) ? (
                                    billRow.billEntries.map((be, biIdx) => (
                                      <div key={`${be.billId}-${biIdx}`} className="text-[11px] font-bold text-emerald-700 leading-snug">
                                        Billed: <span className="text-slate-900">{be.qty.toLocaleString()} Pairs</span>{' '}
                                        <button
                                          type="button"
                                          onClick={() => openOrderBillById(be.billId)}
                                          className="text-blue-700 hover:text-blue-900 hover:underline font-bold cursor-pointer"
                                        >
                                          (Bill No: {be.billNo})
                                        </button>
                                      </div>
                                    ))
                                  ) : (
                                    <div className="text-[11px] font-bold text-emerald-700 leading-snug">
                                      Billed: <span className="text-slate-900">{billedQty.toLocaleString()} Pairs</span>
                                    </div>
                                  )}
                                  {(billRow?.cancelledBillEntries && billRow.cancelledBillEntries.length > 0) && (
                                    <div className="space-y-1 pt-0.5">
                                      {billRow.cancelledBillEntries.map((cbe, cIdx) => (
                                        <div
                                          key={`${cbe.billId}-${cIdx}`}
                                          className="rounded-lg border border-rose-300 bg-rose-50 px-2 py-1.5 text-left space-y-0.5"
                                        >
                                          <div className="flex flex-wrap items-center justify-between gap-1">
                                            <span className="font-mono text-[11px] font-black line-through text-rose-700">
                                              {cbe.billNo}
                                            </span>
                                            <span className="text-[10px] font-bold text-rose-800">
                                              Billed: 0 Pairs
                                            </span>
                                          </div>
                                          <div className="text-[10px] font-black text-rose-700 uppercase leading-tight">
                                            DELIVERY CANCELLED - GOODS NOT DELIVERED
                                          </div>
                                          <div className="text-[10px] text-rose-800 leading-snug">
                                            This bill&apos;s goods were deleted or cancelled. This bill is no longer valid.
                                          </div>
                                          <button
                                            type="button"
                                            onClick={() => openCancelReasonById(cbe.billId)}
                                            className="mt-0.5 inline-flex items-center px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-700 text-white text-[9px] font-bold cursor-pointer"
                                          >
                                            View Cancel Reason
                                          </button>
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                  <div className="text-[11px] font-bold text-rose-600 leading-snug">
                                    Pending: <span className="text-slate-900">{pendingBillQty.toLocaleString()} Pairs</span>
                                    {billedQty === 0 && deliveredForSize === 0 && (!billRow?.billEntries || billRow.billEntries.length === 0) && (!billRow?.cancelledBillEntries || billRow.cancelledBillEntries.length === 0) ? (
                                      <span className="ml-1 inline-block px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[9px] font-bold">
                                        No Bill Yet
                                      </span>
                                    ) : pendingBillQty === 0 ? (
                                      <span className="ml-1 inline-block px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9px] font-black">
                                        Fully Billed
                                      </span>
                                    ) : null}
                                  </div>
                                </div>
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 pt-1">
                              {remainingForSize > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setBalanceTransferModal({
                                    article: itemArticle,
                                    targetArticle: itemArticle,
                                    size: sr.size,
                                    ordered: sr.quantity,
                                    delivered: deliveredForSize,
                                    availableBalance: remainingForSize,
                                    targetMode: 'new',
                                    targetOrderId: '',
                                    targetSize: sr.size,
                                    newCustomerName: order.customerName,
                                    newOrderNo: '',
                                    qty: String(remainingForSize),
                                    date: getTodayKarachiDate(),
                                    notes: ''
                                  })}
                                  className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-emerald-600 text-white cursor-pointer"
                                >
                                  <ArrowRightLeft className="w-3 h-3" />
                                  <span>Transfer</span>
                                </button>
                              )}
                              {(() => {
                                const cutRec = getSizeCuttingReceived(itemArticle, sr.size);
                                const cutStock = Math.max(0, cutRec - deliveredForSize);
                                return cutStock > 0 && !isOrderClosed ? (
                                  <button
                                    type="button"
                                    onClick={() => setCuttingStockTransferModal({
                                      article: itemArticle,
                                      size: sr.size,
                                      cuttingReceived: cutRec,
                                      delivered: deliveredForSize,
                                      availableStock: cutStock,
                                      targetMode: scopedActiveTargetOrders.length > 0 ? 'existing' : 'new',
                                      targetOrderId: scopedActiveTargetOrders[0]?.id || '',
                                      newCustomerName: order.customerName,
                                      newOrderNo: '',
                                      targetArticle: itemArticle,
                                      qty: String(cutStock),
                                      date: getTodayKarachiDate(),
                                      notes: ''
                                    })}
                                    className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-emerald-700 text-white cursor-pointer"
                                  >
                                    <ArrowRightLeft className="w-3 h-3" />
                                    <span>Transfer Stock ({cutStock})</span>
                                  </button>
                                ) : null;
                              })()}
                              {extraStockRow && extraStockRow.available > 0 && (
                                <button
                                  type="button"
                                  onClick={() => handleOpenDirectExtraTransfer(itemArticle, sr.size, extraStockRow.available)}
                                  className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer"
                                >
                                  <ArrowRightLeft className="w-3 h-3" />
                                  <span>Transfer Extra ({extraStockRow.available})</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleOpenEditSizeRow({
                                  itemId: item.id,
                                  itemIndex: resolvedItemIdx,
                                  article: itemArticle,
                                  sizeIndex: sr.origIdx ?? sIdx,
                                  sizeName: sr.size,
                                  orderedQty: sr.quantity,
                                  deliveredQty: deliveredForSize
                                })}
                                className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-200 cursor-pointer"
                              >
                                <Pencil className="w-3 h-3" />
                                <span>Edit</span>
                              </button>
                              {canDeleteRecords && (
                                <button
                                  type="button"
                                  onClick={() => setPendingDeleteSizeRow({
                                    itemId: item.id,
                                    itemIndex: resolvedItemIdx,
                                    article: itemArticle,
                                    sizeIndex: sr.origIdx ?? sIdx,
                                    sizeName: sr.size,
                                    orderedQty: sr.quantity,
                                    deliveredQty: deliveredForSize
                                  })}
                                  className="inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200 cursor-pointer"
                                  title={`Delete Size ${sr.size}`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>Delete</span>
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                      <div className="bg-white border-t border-b border-[#D0D0D0] p-3.5 text-black space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[13px] font-bold uppercase text-black">
                            ARTICLE TOTAL &bull; {itemArticle}
                          </span>
                          <div className="text-right text-xs font-mono font-bold text-black">
                            <span>{articleTotalOrdered.toLocaleString()} Ord</span>
                            <span className="mx-1.5 text-slate-400">|</span>
                            <span>{articleTotalDelivered.toLocaleString()} Del</span>
                          </div>
                        </div>
                        <div
                          className={`text-right font-mono text-[11px] font-bold ${
                            articleTotalRemaining > 0
                              ? 'text-amber-700'
                              : articleTotalRemaining === 0
                                ? 'text-emerald-600'
                                : 'text-red-600'
                          }`}
                        >
                          {articleTotalRemaining > 0
                            ? `Remaining To Send: ${articleTotalRemaining.toLocaleString()} Pairs`
                            : articleTotalRemaining === 0
                              ? 'Remaining: 0 - Complete'
                              : `Extra Delivered: ${Math.abs(articleTotalRemaining).toLocaleString()} Pairs`}
                        </div>
                      </div>
                    </div>

                    {/* Size-Wise Breakdown Table (>= 769px) — BILL (Billed | Remaining) replaces standalone BALANCE column */}
                    <DragScrollDiv className="erp-desktop-only overflow-x-auto">
                      <table className="w-full min-w-[780px] text-left text-xs bg-white">
                        <thead className="bg-[#F2F2F2] text-black font-bold border-b border-[#D0D0D0] uppercase text-[10px] tracking-wider">
                          <tr>
                            <th className="py-2.5 px-4 bg-[#F2F2F2] text-black sticky left-0 z-10 w-[130px] min-w-[130px] border-r border-[#D0D0D0]">Size Name</th>
                            <th className="py-2.5 px-4 text-right font-bold text-black bg-[#F2F2F2] sticky left-[130px] z-10 w-[140px] min-w-[140px] border-r border-[#D0D0D0] shadow-[2px_0_4px_-2px_rgba(0,0,0,0.08)]">Ordered Quantity</th>
                            <th className="py-2.5 px-4 text-right font-bold text-black bg-[#F2F2F2]">Delivered</th>
                            <th className="py-2.5 px-4 text-right font-bold text-emerald-900 bg-[#F2F2F2]">
                              Cutting Stock <span className="block text-[9px] font-semibold normal-case text-slate-600">(Cut - Del)</span>
                            </th>
                            <th className="py-2.5 px-4 text-right font-bold text-black bg-[#F2F2F2]">
                              BILL <span className="block text-[9px] font-semibold normal-case text-slate-600">(Billed | Remaining)</span>
                            </th>
                            <th className="py-2.5 px-4 text-center bg-[#F2F2F2] text-black">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 font-medium bg-white">
                          {sizeRows.map((sr, sIdx) => {
                            const deliveredForSize = getSizeDelivered(itemArticle, sr.size);
                            const remainingForSize = sr.quantity - deliveredForSize;
                            const billRowKey = `${normalizeArt(itemArticle)}___${normalizeSize(sr.size)}`;
                            const billRow = orderBillSummary.sizeRows.find(b => b.key === billRowKey);
                            const billedQty = billRow?.billedQty || 0;
                            const billedAmt = billRow?.billedAmount || 0;
                            const pendingBillQty = billRow?.pendingBillQty ?? Math.max(0, deliveredForSize - billedQty);
                            const pendingBillAmt = billRow?.pendingAmount || 0;
                            const extraStockRow = orderExtraCuttingStockRows.find(
                              er => normalizeArt(er.article) === normalizeArt(itemArticle) && normalizeSize(er.size) === normalizeSize(sr.size)
                            );
                            const rowBalTransfers = orderBalanceTransferLogs.filter(
                              bt =>
                                bt.sourceOrderId === order.id &&
                                normalizeArt(bt.sourceArticle) === normalizeArt(itemArticle) &&
                                normalizeSize(bt.sourceSize) === normalizeSize(sr.size)
                            );

                            return (
                              <tr key={`${sr.origIdx ?? sIdx}-${sr.size}`} className="group bg-white hover:bg-[#F8F9FA] transition">
                                <td className="py-2.5 px-4 font-mono font-bold text-black sticky left-0 z-10 bg-white group-hover:bg-[#F8F9FA] border-r border-slate-200">
                                  <span className="inline-flex items-center gap-1.5">
                                    <span className="w-2 h-2 rounded-full bg-blue-500"></span>
                                    Size {sr.size}
                                  </span>
                                  {rowBalTransfers.map(bt => (
                                    <div key={bt.id} className="text-[10px] font-bold text-blue-700 mt-1">
                                      Transferred: {bt.qty.toLocaleString()} Pairs &rarr; #{bt.targetOrderNo} - {bt.targetCustomerName}
                                    </div>
                                  ))}
                                </td>
                                <td className="py-2.5 px-4 text-right font-mono font-bold text-black sticky left-[130px] z-10 bg-white group-hover:bg-[#F8F9FA] border-r border-slate-200 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.06)]">
                                  {sr.quantity.toLocaleString()} Pairs
                                </td>
                                <td className="py-2.5 px-4 text-right font-mono">
                                  <div className="font-bold text-black">
                                    {deliveredForSize.toLocaleString()} Pairs
                                  </div>
                                  <div
                                    className={`text-[11px] font-bold leading-tight mt-0.5 ${
                                      remainingForSize > 0
                                        ? 'text-amber-700'
                                        : remainingForSize === 0
                                          ? 'text-emerald-600'
                                          : 'text-red-600'
                                    }`}
                                  >
                                    {remainingForSize > 0
                                      ? `Remaining To Send: ${remainingForSize.toLocaleString()} Pairs`
                                      : remainingForSize === 0
                                        ? 'Remaining: 0 - Complete'
                                        : `Extra Delivered: ${Math.abs(remainingForSize).toLocaleString()} Pairs`}
                                  </div>
                                </td>
                                <td className="py-2.5 px-4 text-right font-mono">
                                  {(() => {
                                    const cutRec = getSizeCuttingReceived(itemArticle, sr.size);
                                    const cutStock = cutRec - deliveredForSize;
                                    return (
                                      <div className="space-y-1">
                                        <div className={`font-black ${cutStock < 0 ? 'text-rose-600' : cutStock > 0 ? 'text-emerald-700' : 'text-slate-400'}`}>
                                          {cutStock !== 0 ? `${cutStock.toLocaleString()} Pairs` : '0'}
                                        </div>
                                        <div className="text-[10px] font-semibold text-amber-700">
                                          Cutting Rec: {cutRec.toLocaleString()}
                                        </div>
                                        {cutStock > 0 && !isOrderClosed && (
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              setCuttingStockTransferModal({
                                                article: itemArticle,
                                                size: sr.size,
                                                cuttingReceived: cutRec,
                                                delivered: deliveredForSize,
                                                availableStock: cutStock,
                                                targetMode: scopedActiveTargetOrders.length > 0 ? 'existing' : 'new',
                                                targetOrderId: scopedActiveTargetOrders[0]?.id || '',
                                                newCustomerName: order.customerName,
                                                newOrderNo: '',
                                                targetArticle: itemArticle,
                                                qty: String(cutStock),
                                                date: getTodayKarachiDate(),
                                                notes: ''
                                              });
                                            }}
                                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
                                            title={`Transfer ${cutStock} pairs cutting stock`}
                                          >
                                            <ArrowRightLeft className="w-2.5 h-2.5" />
                                            <span>Transfer Stock</span>
                                          </button>
                                        )}
                                      </div>
                                    );
                                  })()}
                                </td>
                                <td className="py-2.5 px-4 text-right font-mono">
                                  <div className="text-right space-y-1">
                                    {(billRow?.billEntries && billRow.billEntries.length > 0) ? (
                                      billRow.billEntries.map((be, biIdx) => (
                                        <div key={`${be.billId}-${biIdx}`} className="font-bold text-emerald-700 leading-snug">
                                          Billed: <span className="text-slate-900">{be.qty.toLocaleString()} Pairs</span>{' '}
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              openOrderBillById(be.billId);
                                            }}
                                            className="text-blue-700 hover:text-blue-900 hover:underline font-bold cursor-pointer"
                                            title={`Open Bill ${be.billNo}`}
                                          >
                                            (Bill No: {be.billNo})
                                          </button>
                                        </div>
                                      ))
                                    ) : (
                                      <div className="font-bold text-emerald-700 leading-snug">
                                        Billed: <span className="text-slate-900">{billedQty.toLocaleString()} Pairs</span>
                                      </div>
                                    )}
                                    {(billRow?.cancelledBillEntries && billRow.cancelledBillEntries.length > 0) && (
                                      <div className="space-y-1 pt-0.5 flex flex-col items-end">
                                        {billRow.cancelledBillEntries.map((cbe, cIdx) => (
                                          <div
                                            key={`${cbe.billId}-${cIdx}`}
                                            className="max-w-xs rounded-lg border border-rose-300 bg-rose-50 px-2.5 py-1.5 text-right space-y-0.5"
                                          >
                                            <div className="flex flex-wrap items-center justify-end gap-2">
                                              <span className="font-mono text-[11px] font-black line-through text-rose-700">
                                                {cbe.billNo}
                                              </span>
                                              <span className="text-[10px] font-bold text-rose-800">
                                                Billed: 0 Pairs
                                              </span>
                                            </div>
                                            <div className="text-[10px] font-black text-rose-700 uppercase leading-tight">
                                              DELIVERY CANCELLED - GOODS NOT DELIVERED
                                            </div>
                                            <div className="text-[10px] font-sans text-rose-800 leading-snug">
                                              This bill&apos;s goods were deleted or cancelled. This bill is no longer valid.
                                            </div>
                                            <button
                                              type="button"
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                openCancelReasonById(cbe.billId);
                                              }}
                                              className="mt-0.5 inline-flex items-center px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-700 text-white text-[9px] font-sans font-bold cursor-pointer"
                                            >
                                              View Cancel Reason
                                            </button>
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                    <div className="font-bold text-rose-600 mt-0.5 leading-snug">
                                      Pending: <span className="text-slate-900">{pendingBillQty.toLocaleString()} Pairs</span>
                                      {billedQty === 0 && deliveredForSize === 0 && (!billRow?.billEntries || billRow.billEntries.length === 0) && (!billRow?.cancelledBillEntries || billRow.cancelledBillEntries.length === 0) ? (
                                        <span className="ml-1.5 inline-block px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[9px] font-bold">
                                          No Bill Yet
                                        </span>
                                      ) : pendingBillQty === 0 ? (
                                        <span className="ml-1.5 inline-block px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9px] font-black">
                                          Fully Billed
                                        </span>
                                      ) : null}
                                    </div>
                                  </div>
                                  <div className="mt-1 flex items-center justify-end gap-1">
                                    {remainingForSize > 0 && (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setBalanceTransferModal({
                                            article: itemArticle,
                                            targetArticle: itemArticle,
                                            size: sr.size,
                                            ordered: sr.quantity,
                                            delivered: deliveredForSize,
                                            availableBalance: remainingForSize,
                                            targetMode: 'new',
                                            targetOrderId: '',
                                            targetSize: sr.size,
                                            newCustomerName: order.customerName,
                                            newOrderNo: '',
                                            qty: String(remainingForSize),
                                            date: getTodayKarachiDate(),
                                            notes: ''
                                          });
                                        }}
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
                                        title={`Transfer ${remainingForSize} pairs balance to another order`}
                                      >
                                        <ArrowRightLeft className="w-2.5 h-2.5" />
                                        <span>Transfer</span>
                                      </button>
                                    )}
                                    {extraStockRow && extraStockRow.available > 0 && (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleOpenDirectExtraTransfer(itemArticle, sr.size, extraStockRow.available);
                                        }}
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer"
                                        title={`Transfer ${extraStockRow.available} pairs Extra Cutting`}
                                      >
                                        <ArrowRightLeft className="w-2.5 h-2.5" />
                                        <span>Transfer Extra ({extraStockRow.available})</span>
                                      </button>
                                    )}
                                  </div>
                                </td>
                                <td className="py-2.5 px-4 text-center">
                                  <div className="inline-flex items-center justify-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleOpenEditSizeRow({
                                          itemId: item.id,
                                          itemIndex: resolvedItemIdx,
                                          article: itemArticle,
                                          sizeIndex: sr.origIdx ?? sIdx,
                                          sizeName: sr.size,
                                          orderedQty: sr.quantity,
                                          deliveredQty: deliveredForSize
                                        });
                                      }}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-300 hover:bg-blue-100 transition active:scale-95 cursor-pointer"
                                      title={`Edit Size ${sr.size}`}
                                    >
                                      <Pencil className="w-3 h-3 text-blue-600" />
                                      <span>Edit</span>
                                    </button>
                                    {canDeleteRecords && (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setPendingDeleteSizeRow({
                                            itemId: item.id,
                                            itemIndex: resolvedItemIdx,
                                            article: itemArticle,
                                            sizeIndex: sr.origIdx ?? sIdx,
                                            sizeName: sr.size,
                                            orderedQty: sr.quantity,
                                            deliveredQty: deliveredForSize
                                          });
                                        }}
                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-300 hover:bg-rose-100 transition active:scale-95 cursor-pointer"
                                        title={`Delete Size ${sr.size}`}
                                      >
                                        <Trash2 className="w-3 h-3 text-rose-600" />
                                        <span>Delete</span>
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                        <tfoot className="bg-white border-t border-b border-[#D0D0D0] font-bold text-[13px] text-black">
                          {(() => {
                            const artBillRows = orderBillSummary.sizeRows.filter(
                              b => normalizeArt(b.article) === normalizeArt(itemArticle)
                            );
                            const artBilledQty = artBillRows.reduce((s, r) => s + r.billedQty, 0);
                            const artBilledAmt = artBillRows.reduce((s, r) => s + r.billedAmount, 0);
                            const artPendingBillQty = articleTotalDelivered - artBilledQty;
                            const artPendingBillAmt = Math.round(artPendingBillQty * orderBillSummary.avgRate);
                            return (
                              <tr className="bg-white text-black">
                                <td className="py-2.5 px-4 font-bold uppercase text-black border-t border-b border-[#D0D0D0]">
                                  ARTICLE TOTAL &bull; {itemArticle.toUpperCase()}
                                </td>
                                <td className="py-2.5 px-4 text-right font-mono font-bold text-black border-t border-b border-[#D0D0D0]">
                                  {articleTotalOrdered.toLocaleString()} Pairs
                                </td>
                                <td className="py-2.5 px-4 text-right font-mono font-bold text-black border-t border-b border-[#D0D0D0]">
                                  <div>DELIVERED: {articleTotalDelivered.toLocaleString()} Pairs</div>
                                  <div
                                    className={`text-[11px] font-bold mt-0.5 ${
                                      articleTotalRemaining > 0
                                        ? 'text-amber-700'
                                        : articleTotalRemaining === 0
                                          ? 'text-emerald-600'
                                          : 'text-red-600'
                                    }`}
                                  >
                                    {articleTotalRemaining > 0
                                      ? `Remaining To Send: ${articleTotalRemaining.toLocaleString()} Pairs`
                                      : articleTotalRemaining === 0
                                        ? 'Remaining: 0 - Complete'
                                        : `Extra Delivered: ${Math.abs(articleTotalRemaining).toLocaleString()} Pairs`}
                                  </div>
                                </td>
                                <td className="py-2.5 px-4 text-right font-mono font-black border-t border-b border-[#D0D0D0]">
                                  {(() => {
                                    const artCutStock = sizeRows.reduce(
                                      (s, sr) => s + (getSizeCuttingReceived(itemArticle, sr.size) - getSizeDelivered(itemArticle, sr.size)),
                                      0
                                    );
                                    return (
                                      <span className={artCutStock < 0 ? 'text-rose-600' : artCutStock > 0 ? 'text-emerald-700' : 'text-slate-400'}>
                                        {artCutStock !== 0 ? `${artCutStock.toLocaleString()} Pairs` : '0'}
                                      </span>
                                    );
                                  })()}
                                </td>
                                <td className="py-2.5 px-4 text-right font-mono font-bold border-t border-b border-[#D0D0D0]">
                                  {(() => {
                                    const artBillRefsMap = new Map<string, string>();
                                    artBillRows.forEach(r => {
                                      (r.billEntries || []).forEach(be => {
                                        if (!artBillRefsMap.has(be.billId)) artBillRefsMap.set(be.billId, be.billNo);
                                      });
                                    });
                                    const artBillRefs = Array.from(artBillRefsMap.entries());
                                    return (
                                      <div className="text-right space-y-0.5">
                                        <div className="text-xs text-emerald-700">
                                          Billed: <span className="text-slate-900">{artBilledQty.toLocaleString()} Pairs</span>
                                          {artBillRefs.length > 0 && (
                                            <span className="text-blue-700 ml-1">
                                              (Bill No:{' '}
                                              {artBillRefs.map(([bId, bNo], idx) => (
                                                <React.Fragment key={bId}>
                                                  {idx > 0 && ', '}
                                                  <button
                                                    type="button"
                                                    onClick={() => openOrderBillById(bId)}
                                                    className="hover:underline cursor-pointer font-bold text-blue-700"
                                                  >
                                                    {bNo}
                                                  </button>
                                                </React.Fragment>
                                              ))}
                                              )
                                            </span>
                                          )}
                                        </div>
                                        <div className="text-xs text-rose-600 mt-0.5">
                                          Pending:{' '}
                                          <span className="text-slate-900">
                                            {artPendingBillQty < 0
                                              ? `0 Pairs (Extra Billed: ${Math.abs(artPendingBillQty).toLocaleString()})`
                                              : `${artPendingBillQty.toLocaleString()} Pairs`}
                                          </span>
                                          {artBilledQty === 0 && articleTotalDelivered === 0 && artBillRefs.length === 0 ? (
                                            <span className="ml-1.5 inline-block px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[9px] font-bold">
                                              No Bill Yet
                                            </span>
                                          ) : artPendingBillQty === 0 ? (
                                            <span className="ml-1.5 inline-block px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9px] font-black">
                                              Fully Billed
                                            </span>
                                          ) : null}
                                        </div>
                                      </div>
                                    );
                                  })()}
                                </td>
                                <td className="py-2.5 px-4 text-center border-t border-b border-[#D0D0D0]">
                                  <span className="text-[11px] text-slate-600 font-semibold">
                                    {articleTotalRemaining < 0
                                      ? 'Over-Delivered'
                                      : articleTotalRemaining === 0
                                        ? 'Fully Delivered'
                                        : `${articleFulfilledPct}% Fulfilled`}
                                  </span>
                                </td>
                              </tr>
                            );
                          })()}
                        </tfoot>
                      </table>
                    </DragScrollDiv>
                  </>
                )}
              </div>
            );
          })}

          {(() => {
            const orderedRowKeys = new Set<string>();
            validOrderItems.forEach(item => {
              const art = normalizeTextKey(item.title || item.gloveType || item.article || '');
              if (!art) return;
              if (item.customSizes && item.customSizes.length > 0) {
                item.customSizes.forEach(cs => orderedRowKeys.add(`${art}___${canonicalSizeKey(cs.size || 'Standard')}`));
              } else {
                const szKeys = Object.entries(item.sizes || {}).filter(([, q]) => Number(q) > 0).map(([k]) => k);
                if (szKeys.length > 0) {
                  szKeys.forEach(sz => orderedRowKeys.add(`${art}___${canonicalSizeKey(sz)}`));
                } else {
                  const origQty = Number(item.originalQty) || Number(item.totalPairs) || Number(item.qty) || 0;
                  const rawSz = (item.size || '').trim();
                  const cleanSz = rawSz === '10000' || rawSz === '10,000' || rawSz === String(origQty) ? 'Standard' : rawSz || 'Standard';
                  orderedRowKeys.add(`${art}___${canonicalSizeKey(cleanSz)}`);
                }
              }
            });
            const extraDerivedRows = (orderDerivedMetrics?.sizeRows || []).filter(sr => {
              if (orderedRowKeys.has(sr.key)) return false;
              return sr.ordered === 0 && (sr.cuttingReceived !== 0 || sr.delivered !== 0 || sr.billed !== 0);
            });
            if (extraDerivedRows.length === 0 && !(validOrderItems.length === 0 && (order.cuttingArticleSizes?.length || 0) > 0)) {
              return null;
            }
            const displayRows = extraDerivedRows.length > 0
              ? extraDerivedRows.map(sr => ({
                  article: sr.article,
                  size: sr.size,
                  cutting: sr.cuttingReceived,
                  delivered: sr.delivered,
                  cuttingStock: sr.cuttingStock,
                  billed: sr.billed
                }))
              : (order.cuttingArticleSizes || []).map(cas => {
                  const delZ = getSizeDelivered(cas.article, cas.size);
                  const cutZ = getSizeCuttingReceived(cas.article, cas.size);
                  return {
                    article: cas.article,
                    size: cas.size,
                    cutting: cutZ,
                    delivered: delZ,
                    cuttingStock: cutZ - delZ,
                    billed: 0
                  };
                });

            return (
              <div className="rounded-xl border border-amber-200 bg-amber-50/40 overflow-hidden">
                <div className="px-4 py-2.5 bg-amber-100/70 border-b border-amber-200 flex flex-wrap items-center justify-between gap-2 text-xs font-black text-amber-950">
                  <span>Direct Bill / Zero-Order Articles (Ordered Qty: 0)</span>
                  <span className="font-mono">Total Cutting: {cuttingReceivedPairs.toLocaleString()} Pairs</span>
                </div>
                <DragScrollDiv className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-100 text-slate-600 font-bold uppercase text-[10px] border-b border-slate-200">
                      <tr>
                        <th className="py-2 px-4">Article</th>
                        <th className="py-2 px-4">Size</th>
                        <th className="py-2 px-4 text-right">Ordered Qty</th>
                        <th className="py-2 px-4 text-right">Cutting Received</th>
                        <th className="py-2 px-4 text-right">Delivered</th>
                        <th className="py-2 px-4 text-right">Cutting Stock</th>
                        <th className="py-2 px-4 text-right">Billed</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {displayRows.map((dr, idx) => (
                        <tr key={`${dr.article}-${dr.size}-${idx}`}>
                          <td className="py-2.5 px-4 font-bold text-slate-900">{dr.article}</td>
                          <td className="py-2.5 px-4 font-mono font-bold text-slate-700">Size {dr.size}</td>
                          <td className="py-2.5 px-4 text-right font-mono font-bold text-slate-500">0 Pairs</td>
                          <td className="py-2.5 px-4 text-right font-mono font-bold text-amber-700">
                            {dr.cutting.toLocaleString()} Pairs
                          </td>
                          <td className={`py-2.5 px-4 text-right font-mono font-bold ${dr.delivered < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                            {dr.delivered.toLocaleString()} Pairs
                          </td>
                          <td className={`py-2.5 px-4 text-right font-mono font-black ${dr.cuttingStock < 0 ? 'text-rose-600' : dr.cuttingStock > 0 ? 'text-emerald-700' : 'text-slate-400'}`}>
                            {dr.cuttingStock !== 0 ? `${dr.cuttingStock.toLocaleString()} Pairs` : '0'}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono font-bold text-blue-700">
                            {dr.billed.toLocaleString()} Pairs
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </DragScrollDiv>
              </div>
            );
          })()}

        </div>
      </section>

      <OrderHistoryDetailReport
        orderId={order.id}
        articleName=""
        totalOrder={totalOriginalPairs}
        onOpenBillsModal={(art) => {
          setBillModalArticleFilter(art || null);
          setIsOrderBillsModalOpen(true);
        }}
        onOpenBillDetail={openOrderBillById}
        onTransferBalanceRow={(row) => {
          setBalanceTransferModal({
            article: row.article,
            targetArticle: row.article,
            size: row.size,
            ordered: row.ordered,
            delivered: row.delivered,
            availableBalance: row.availableBalance,
            targetMode: 'new',
            targetOrderId: '',
            targetSize: row.size,
            newCustomerName: order.customerName,
            newOrderNo: '',
            qty: String(row.availableBalance),
            date: getTodayKarachiDate(),
            notes: ''
          });
        }}
        onTransferExtraRow={(row) => {
          handleOpenDirectExtraTransfer(row.article, row.size, row.availableExtra);
        }}
        isOrderClosed={isOrderClosed}
        onTransferCuttingStockRow={(row) => {
          setCuttingStockTransferModal({
            article: row.article,
            size: row.size,
            cuttingReceived: row.cuttingReceived,
            delivered: row.delivered,
            availableStock: row.availableStock,
            targetMode: scopedActiveTargetOrders.length > 0 ? 'existing' : 'new',
            targetOrderId: scopedActiveTargetOrders[0]?.id || '',
            newCustomerName: order.customerName,
            newOrderNo: '',
            targetArticle: row.article,
            qty: String(row.availableStock),
            date: getTodayKarachiDate(),
            notes: ''
          });
        }}
        onExportSummaryPdf={() => handleGenerateOrderPdf(['summary'])}
      />

      {/* =========================================================================
          SECTION C - ORDER HISTORY (BOTTOM - TABS):
          Tab 1: 1. Order Created
          Tab 2: 2. Cutting History
          Tab 3: 3. Delivery History (REPLACES STITCHING HISTORY)
          Tab 4: Full Order Journey (All 3 Sections in sequence)
          ========================================================================= */}
      <section className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        {/* Tab Navigation Header */}
        <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50/50">
          <div>
            <h2 className="text-base font-black text-slate-900 tracking-tight flex items-center gap-2">
              <FileText className="w-4 h-4 text-blue-600" />
              <span>Section C: Order History</span>
            </h2>
            <p className="text-xs text-slate-500">
              Chronological journey of this order: Original Contract &rarr; Cutting History &rarr; Delivery History
            </p>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto p-1 bg-slate-100 rounded-xl">
            <button
              onClick={() => setActiveTab('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                activeTab === 'all'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Full Order Journey (All 3)
            </button>
            <button
              onClick={() => setActiveTab('items')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                activeTab === 'items'
                  ? 'bg-white text-blue-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              1. Original Contract
            </button>
            <button
              onClick={() => setActiveTab('cutting')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                activeTab === 'cutting'
                  ? 'bg-white text-blue-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              2. Cutting History ({orderCuttingRecords.length})
            </button>
            <button
              onClick={() => setActiveTab('delivery')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                activeTab === 'delivery'
                  ? 'bg-white text-blue-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              3. Delivery History ({orderDeliveryRecords.length})
            </button>
          </div>
        </div>

        {/* 1. ORIGINAL CONTRACT SPECIFICATION SECTION (Shown in 'all' or 'items') */}
        {(activeTab === 'all' || activeTab === 'items') && (
          <div className="border-b border-slate-200 last:border-b-0">
            <div className="bg-[#F8F9FA] px-4 py-3 sm:px-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-lg border border-slate-300 bg-white text-slate-800 flex items-center justify-center text-xs font-black">1</span>
                <h3 className="text-sm font-black text-slate-900 uppercase tracking-wider">
                  Original Contract Specification
                </h3>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-mono font-bold text-slate-800 bg-white px-2.5 py-1 rounded-md border border-slate-200">
                  Date: {formatDate(order.orderDate)} &bull; Total: {totalOriginalPairs.toLocaleString()} Pairs
                </span>
                <button
                  type="button"
                  onClick={() => handleGenerateOrderPdf(['original_order'])}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 px-3 py-1.5 text-xs font-bold text-blue-800 shadow-2xs cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 text-blue-600" />
                  <span>PDF - Original Contract</span>
                </button>
              </div>
            </div>
            {/* Mobile Cards */}
            <div className="erp-mobile-only divide-y divide-slate-200 bg-white">
              {validOrderItems.map((itm, idx) => {
                const rawIdx = (order.items || []).indexOf(itm);
                const resolvedIdx = rawIdx >= 0 ? rawIdx : idx;
                const orig = Number(itm.originalQty) || Number(itm.totalPairs) || Number(itm.qty) || 0;
                const sz = itm.sizes || { small: 0, medium: 0, large: 0, xl: 0, xxl: 0 };
                const sizeText = itm.customSizes && itm.customSizes.length > 0
                  ? itm.customSizes.map(cs => `${cs.size}:${cs.quantity}`).join(', ')
                  : Object.entries(sz).filter(([, q]) => Number(q) > 0).map(([k, q]) => `${k.toUpperCase()}:${q}`).join(', ') || itm.size || 'Standard';
                return (
                  <div key={itm.id || `${resolvedIdx}-mob`} className="p-3.5 bg-white space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-[14px] font-bold text-slate-900 erp-wrap-text">{itm.title || itm.gloveType}</span>
                      <span className="text-[15px] font-mono font-black text-black shrink-0">{orig.toLocaleString()} Pairs</span>
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 erp-wrap-text">
                      #{order.orderNo} &bull; {order.customerName} &bull; Sizes: {sizeText}
                    </div>
                  </div>
                );
              })}
            </div>
            <DragScrollDiv className="erp-desktop-only overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-xs bg-white">
                <thead>
                  <tr className="bg-[#F2F2F2] text-black font-bold border-b border-[#D0D0D0] uppercase text-[10px] tracking-wider">
                    <th className="py-2.5 px-4 bg-[#F2F2F2] text-black sticky left-0 z-10 w-[52px] min-w-[52px] border-r border-[#D0D0D0]">#</th>
                    <th className="py-2.5 px-4 bg-[#F2F2F2] text-black sticky left-[52px] z-10 w-[120px] min-w-[120px] border-r border-[#D0D0D0] shadow-[2px_0_4px_-2px_rgba(0,0,0,0.08)]">Order No</th>
                    <th className="py-2.5 px-4 bg-[#F2F2F2] text-black">Customer</th>
                    <th className="py-2.5 px-4 bg-[#F2F2F2] text-black">Article / Glove</th>
                    <th className="py-2.5 px-4 bg-[#F2F2F2] text-black">Size Matrix</th>
                    <th className="py-2.5 px-4 text-right font-bold text-black bg-[#F2F2F2]">Original Qty (Pairs)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 font-medium bg-white">
                  {validOrderItems.map((itm, idx) => {
                    const rawIdx = (order.items || []).indexOf(itm);
                    const resolvedIdx = rawIdx >= 0 ? rawIdx : idx;
                    const orig = Number(itm.originalQty) || Number(itm.totalPairs) || Number(itm.qty) || 0;
                    const sz = itm.sizes || { small: 0, medium: 0, large: 0, xl: 0, xxl: 0 };
                    return (
                      <tr key={itm.id || resolvedIdx} className="group bg-white hover:bg-[#F8F9FA] transition">
                        <td className="py-3 px-4 font-mono text-slate-500 sticky left-0 z-10 bg-white group-hover:bg-[#F8F9FA] border-r border-slate-200">{idx + 1}</td>
                        <td className="py-3 px-4 font-mono font-bold text-blue-700 sticky left-[52px] z-10 bg-white group-hover:bg-[#F8F9FA] border-r border-slate-200 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.06)]">#{order.orderNo}</td>
                        <td className="py-3 px-4 font-bold text-black">{order.customerName}</td>
                        <td className="py-3 px-4 font-bold text-black">{itm.title || itm.gloveType}</td>
                        <td className="py-3 px-4 font-mono text-slate-600 text-[11px]">
                          {itm.customSizes && itm.customSizes.length > 0
                            ? itm.customSizes.map(cs => `${cs.size}:${cs.quantity}`).join(', ')
                            : Object.entries(sz).filter(([, q]) => Number(q) > 0).map(([k, q]) => `${k.toUpperCase()}:${q}`).join(', ') || itm.size || 'Standard'}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-black">{orig.toLocaleString()}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </DragScrollDiv>
          </div>
        )}

        {/* 2. CUTTING HISTORY SECTION (Shown in 'all' or 'cutting') */}
        {(activeTab === 'all' || activeTab === 'cutting') && (
          <div className="border-b border-slate-200 last:border-b-0">
            <div className="bg-[#F8F9FA] px-4 py-3 sm:px-5 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-lg border border-slate-300 bg-white text-slate-800 flex items-center justify-center text-xs font-black">2</span>
                <h3 className="text-sm font-black text-slate-900 uppercase tracking-wider">
                  Cutting History — Cutting Received Batches
                </h3>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-white border border-amber-200 p-0.5 text-[11px] font-bold">
                  <button
                    type="button"
                    onClick={() => setCuttingTypeFilter('all')}
                    className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
                      cuttingTypeFilter === 'all' ? 'bg-amber-500 text-white' : 'text-slate-600 hover:bg-amber-50'
                    }`}
                  >
                    Show All
                  </button>
                  <button
                    type="button"
                    onClick={() => setCuttingTypeFilter('receive_only')}
                    className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
                      cuttingTypeFilter === 'receive_only' ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-emerald-50'
                    }`}
                  >
                    Show Original Cutting Only
                  </button>
                  <button
                    type="button"
                    onClick={() => setCuttingTypeFilter('transfer_only')}
                    className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
                      cuttingTypeFilter === 'transfer_only' ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-blue-50'
                    }`}
                  >
                    Show Transfer Only
                  </button>
                  <button
                    type="button"
                    onClick={() => setCuttingTypeFilter('normal_extra')}
                    className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
                      cuttingTypeFilter === 'normal_extra' ? 'bg-rose-600 text-white' : 'text-slate-600 hover:bg-rose-50'
                    }`}
                  >
                    Show Normal Extra
                  </button>
                  <button
                    type="button"
                    onClick={() => setCuttingTypeFilter('mismatch')}
                    className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
                      cuttingTypeFilter === 'mismatch' ? 'bg-amber-600 text-white' : 'text-slate-600 hover:bg-amber-50'
                    }`}
                  >
                    Show Mismatch Cutting
                  </button>
                </div>
                <div className="relative">
                  <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="search"
                    value={cuttingArticleSearch}
                    onChange={e => setCuttingArticleSearch(e.target.value)}
                    placeholder="Search cutter or article..."
                    className="rounded-lg border border-slate-300 py-1 pl-8 pr-2 text-xs bg-white"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => onOpenCuttingModalForOrder(order.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 shadow-xs cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  + Receive Cutting
                </button>
                {totalAvailableExtraPairs > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={handleOpenTransferExtraModal}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-700 shadow-xs cursor-pointer"
                    >
                      <ArrowRightLeft className="h-3.5 w-3.5" />
                      <span>Transfer Extra</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleOpenSellExtraModal}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-700 shadow-xs cursor-pointer"
                    >
                      <Truck className="h-3.5 w-3.5" />
                      <span>Sell Extra</span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => handleGenerateOrderPdf(['cutting_detail'])}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 px-3 py-1.5 text-xs font-bold text-blue-800 shadow-2xs cursor-pointer"
                >
                  <FileText className="h-3.5 w-3.5 text-blue-600" />
                  <span>PDF - Cutting History</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleGenerateOrderPdf(['delivery_detail'])}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 px-3 py-1.5 text-xs font-bold text-emerald-800 shadow-2xs cursor-pointer"
                >
                  <FileText className="h-3.5 w-3.5 text-emerald-600" />
                  <span>PDF - Delivery History</span>
                </button>
              </div>
            </div>

            <div className="p-4 sm:p-5 space-y-3">
              {(() => {
                const q = cuttingArticleSearch.trim().toLowerCase();

                const visibleGroups = cuttingArticleGroups
                  .map(group => {
                    const originalRows = group.rows.filter(
                      row => row.type !== 'TRANSFER_OUT' && !row.isExtraTransferCredit
                    );
                    const filteredOriginalRows = originalRows.filter(row => {
                      if (cuttingTypeFilter === 'transfer_only') return false;
                      if (cuttingTypeFilter === 'receive_only') return row.type === 'RECEIVE';
                      if (cuttingTypeFilter === 'normal_extra') return Boolean(row.isExtraCutting) && !row.isMismatch;
                      if (cuttingTypeFilter === 'mismatch') return Boolean(row.isMismatch);
                      return true;
                    });
                    const showTransferTables =
                      cuttingTypeFilter === 'all' || cuttingTypeFilter === 'transfer_only';
                    const hasTransfers =
                      group.transferOutRows.length > 0 || group.transferInRows.length > 0;
                    return {
                      ...group,
                      filteredRows: filteredOriginalRows,
                      showTransferTables,
                      hasTransfers
                    };
                  })
                  .filter(group => {
                    const matchesTransferSearch =
                      !q ||
                      [...group.transferOutRows, ...group.transferInRows].some(
                        tr =>
                          tr.fromOrderNo.toLowerCase().includes(q) ||
                          tr.fromCustomerName.toLowerCase().includes(q) ||
                          tr.toOrderNo.toLowerCase().includes(q) ||
                          tr.toCustomerName.toLowerCase().includes(q) ||
                          tr.fromArticle.toLowerCase().includes(q) ||
                          tr.toArticle.toLowerCase().includes(q) ||
                          tr.note.toLowerCase().includes(q) ||
                          tr.transferredBy.toLowerCase().includes(q)
                      );
                    const matchesSearch =
                      !q ||
                      group.article.toLowerCase().includes(q) ||
                      group.size.toLowerCase().includes(q) ||
                      group.filteredRows.some(
                        r =>
                          r.cutterName.toLowerCase().includes(q) ||
                          (r.billNo || '').toLowerCase().includes(q) ||
                          (r.notes || '').toLowerCase().includes(q) ||
                          (r.transferredToOrderNo || '').toLowerCase().includes(q) ||
                          (r.transferredFromOrderNo || '').toLowerCase().includes(q)
                      ) ||
                      (group.showTransferTables && matchesTransferSearch);
                    if (!matchesSearch) return false;
                    if (cuttingTypeFilter === 'transfer_only') return group.hasTransfers;
                    if (cuttingTypeFilter === 'receive_only' || cuttingTypeFilter === 'normal_extra' || cuttingTypeFilter === 'mismatch') {
                      return group.filteredRows.length > 0;
                    }
                    return true;
                  });

                if (visibleGroups.length === 0) {
                  return (
                    <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-slate-500">
                      <Scissors className="mx-auto mb-2 h-8 w-8 opacity-40 text-amber-600" />
                      <p className="text-sm font-semibold">
                        {cuttingTypeFilter === 'transfer_only'
                          ? 'No Transfer History - No Cutting Transferred Yet'
                          : 'No cutting or transfer records found for this filter.'}
                      </p>
                    </div>
                  );
                }

                const allSelectableCuttingIds = visibleGroups.flatMap(g =>
                  g.filteredRows.filter(r => r.type !== 'TRANSFER_OUT').map(r => r.id)
                );
                const visibleCuttingIdSet = new Set(allSelectableCuttingIds);
                const activeSelectedCuttingIds = selectedCuttingRowIds.filter(id => visibleCuttingIdSet.has(id));

                return (
                  <div className="space-y-3">
                    {cuttingTypeFilter !== 'transfer_only' && (
                      <BulkDeleteBar
                        selectedCount={activeSelectedCuttingIds.length}
                        totalCount={allSelectableCuttingIds.length}
                        itemLabel="cutting entries"
                        onToggleSelectAll={() =>
                          setSelectedCuttingRowIds(
                            activeSelectedCuttingIds.length === allSelectableCuttingIds.length && allSelectableCuttingIds.length > 0
                              ? []
                              : allSelectableCuttingIds
                          )
                        }
                        onClearSelection={() => setSelectedCuttingRowIds([])}
                        onDeleteSelected={() => setIsBulkCuttingDeleteOpen(true)}
                      />
                    )}
                    <div className="hidden sm:grid sm:grid-cols-[minmax(190px,1.4fr)_minmax(80px,.4fr)_repeat(2,minmax(120px,.75fr))_minmax(95px,.5fr)_64px] items-center gap-2 px-3 py-2 rounded-lg bg-slate-100 border border-slate-200 text-[10px] font-black uppercase tracking-wider text-slate-600">
                      <span>Article</span>
                      <span>Size</span>
                      <span>Cutting Received</span>
                      <span>Remaining Balance</span>
                      <span>Progress</span>
                      <span className="text-center">PDF</span>
                    </div>
                    {visibleGroups.map(group => {
                      const derivedGroupRow = orderDerivedMetrics?.getSizeMetrics(group.article, group.size);
                      const receivedPairs = derivedGroupRow?.cuttingReceived ?? 0;
                      const cuttingBalance = derivedGroupRow?.cuttingBalance ?? Math.max(0, group.orderedPairs - receivedPairs);
                      const extraCutting = derivedGroupRow?.extraCutting ?? Math.max(0, receivedPairs - group.orderedPairs);
                      const totalTransferredOutInGroup = group.transferOutRows.reduce((s, r) => s + r.qty, 0);
                      const totalTransferredInInGroup = group.transferInRows.reduce((s, r) => s + r.qty, 0);
                      const hasMismatch = group.filteredRows.some(r => r.isMismatch);
                      const isOverCut = extraCutting > 0 || hasMismatch;
                      const progress = group.orderedPairs > 0
                        ? Math.min(100, Math.round((Math.max(0, receivedPairs) / group.orderedPairs) * 100))
                        : 0;
                      const expanded =
                        cuttingTypeFilter === 'transfer_only'
                          ? expandedCuttingGroups[group.key] !== false
                          : Boolean(expandedCuttingGroups[group.key]);

                      const handleOpenSingleArticlePdf = (e: React.MouseEvent) => {
                        e.preventDefault();
                        e.stopPropagation();
                        openArticleCuttingPdfPreview({
                          articleName: group.article,
                          size: group.size,
                          order,
                          derivedMetrics: orderDerivedMetrics,
                          cuttingEntries,
                          cuttingTransactions,
                          cuttings,
                          extraCuttingTransfers,
                          cuttingStockTransfers,
                          deletedCuttingIds: deletedCuttingIdsList,
                          deliveryHistory,
                          orderDispatchHistory,
                          deletedDeliveryIds: deletedDeliveryIdsList,
                          exportBills,
                          factoryName: settings?.factoryName
                        });
                      };

                      return (
                        <div key={group.key} className={`overflow-hidden rounded-xl border bg-white ${hasMismatch ? 'border-amber-300' : isOverCut ? 'border-rose-300' : 'border-slate-200'}`}>
                          <div
                            role="button"
                            tabIndex={0}
                            onMouseDown={e => e.stopPropagation()}
                            onClick={e => {
                              e.preventDefault();
                              e.stopPropagation();
                              setExpandedCuttingGroups(prev => ({
                                ...prev,
                                [group.key]: !expanded
                              }));
                            }}
                            onKeyDown={e => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setExpandedCuttingGroups(prev => ({
                                  ...prev,
                                  [group.key]: !expanded
                                }));
                              }
                            }}
                            title={expanded ? 'Click to collapse cutting & transfer details' : 'Click to expand cutting & transfer details'}
                            aria-expanded={expanded}
                            className={`grid w-full grid-cols-1 gap-2 p-3 text-left transition hover:bg-amber-50/50 sm:grid-cols-[minmax(190px,1.4fr)_minmax(80px,.4fr)_repeat(2,minmax(120px,.75fr))_minmax(95px,.5fr)_64px] sm:items-center cursor-pointer ${expanded ? 'bg-amber-50/60' : ''}`}
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              {expanded ? <ChevronDown className="h-4 w-4 shrink-0 text-amber-700" /> : <ChevronRight className="h-4 w-4 shrink-0 text-slate-500" />}
                              <span className="min-w-0">
                                <span className="flex flex-wrap items-center gap-1.5">
                                  <span className="truncate text-sm font-black text-slate-900">{group.article}</span>
                                  {hasMismatch && (
                                    <span className="px-1.5 py-0.5 rounded bg-amber-100 border border-amber-300 text-[10px] font-black text-amber-800">
                                      MISMATCH
                                    </span>
                                  )}
                                  {totalTransferredOutInGroup > 0 && (
                                    <span className="px-1.5 py-0.5 rounded bg-indigo-100 border border-indigo-300 text-[10px] font-black text-indigo-800">
                                      Transferred Out: {totalTransferredOutInGroup.toLocaleString()}
                                    </span>
                                  )}
                                  {totalTransferredInInGroup > 0 && (
                                    <span className="px-1.5 py-0.5 rounded bg-emerald-100 border border-emerald-300 text-[10px] font-black text-emerald-800">
                                      Transferred In: {totalTransferredInInGroup.toLocaleString()}
                                    </span>
                                  )}
                                </span>
                                <span className="block text-[11px] text-slate-500">
                                  Total Ordered: {group.orderedPairs.toLocaleString()} Pairs &bull; Received: {receivedPairs.toLocaleString()} Pairs
                                  {extraCutting > 0 && (
                                    <span className="ml-2 font-mono font-black text-rose-700">
                                      &bull; Extra Cutting: {extraCutting.toLocaleString()} Pairs
                                    </span>
                                  )}
                                </span>
                              </span>
                            </span>
                            <span>
                              <span className="block text-sm font-bold text-slate-800">{group.size}</span>
                              <span className="block text-[11px] text-slate-500">Size</span>
                            </span>
                            <span>
                              <span className="block text-sm font-black text-amber-700 font-mono">{receivedPairs.toLocaleString()} Pairs</span>
                              <span className="block text-[11px] text-slate-500">{group.filteredRows.length} Cutting Entries</span>
                            </span>
                            <span>
                              <span className={`block text-sm font-black font-mono ${isOverCut ? 'text-rose-700' : 'text-blue-800'}`}>
                                {cuttingBalance.toLocaleString()} Pairs
                              </span>
                              {extraCutting > 0 ? (
                                <span className="block text-[11px] text-rose-600 font-black">
                                  Extra Cutting: {extraCutting.toLocaleString()} Pairs
                                </span>
                              ) : (
                                <span className="block text-[11px] text-slate-500">Remaining Balance</span>
                              )}
                            </span>
                            <span className="flex items-center gap-2 sm:min-w-[95px]">
                              <span className="h-2 min-w-14 flex-1 overflow-hidden rounded-full bg-slate-200">
                                <span className={`block h-full rounded-full ${progress === 100 ? 'bg-emerald-500' : 'bg-amber-500'}`} style={{ width: `${progress}%` }} />
                              </span>
                              <span className="text-xs font-bold text-slate-600">{progress}%</span>
                            </span>
                            <span className="flex items-center justify-end sm:justify-center">
                              <button
                                type="button"
                                onMouseDown={e => e.stopPropagation()}
                                onClick={handleOpenSingleArticlePdf}
                                className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 hover:bg-rose-100 px-2 py-1 text-[11px] font-bold text-rose-700 cursor-pointer transition"
                                title={`PDF Preview for ${group.article} (Size ${group.size})`}
                              >
                                <FileText className="w-3.5 h-3.5 text-rose-600" />
                                <span>PDF</span>
                              </button>
                            </span>
                          </div>

                          {expanded && (
                            <div
                              data-no-drag-scroll="true"
                              onMouseDown={e => e.stopPropagation()}
                              onClick={e => e.stopPropagation()}
                              className="border-t border-slate-200 bg-white p-3 sm:p-4 space-y-4 select-text cursor-auto"
                            >
                              {/* PART 1: ORIGINAL CUTTING (TOP PART — STRICTLY CLEAN, NO TRANSFER ROWS MIXED IN) */}
                              {cuttingTypeFilter !== 'transfer_only' && (
                                <div className="space-y-2">
                                  <div className="flex items-center justify-between px-1">
                                    <span className="text-[11px] font-black uppercase tracking-wider text-slate-700">
                                      Original Cutting — Cutting Received Batches ({group.filteredRows.length})
                                    </span>
                                    <span className="text-[11px] font-mono font-bold text-slate-600">
                                      Net Cutting: {receivedPairs.toLocaleString()} Pairs
                                    </span>
                                  </div>

                                  {group.filteredRows.length === 0 ? (
                                    <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50 px-3 py-3 text-center text-xs text-slate-500">
                                      No direct cutting received batches for {group.article} (Size {group.size}).
                                    </div>
                                  ) : (
                                    <>
                                      {/* Mobile Batch Cards */}
                                      <div className="erp-mobile-only divide-y divide-slate-200 border border-slate-200 rounded-lg bg-white">
                                        {group.filteredRows.map((row, rIdx) => {
                                          const isMismatchRow = Boolean(row.isMismatch);
                                          const isExtra = Boolean(row.isExtraCutting) && row.type === 'RECEIVE';
                                          return (
                                            <div key={`${row.id}-mob`} className="p-3 bg-white space-y-1">
                                              <div className="flex items-start justify-between gap-2">
                                                <div className="flex items-start gap-2 min-w-0">
                                                  <input
                                                    type="checkbox"
                                                    checked={selectedCuttingRowIds.includes(row.id)}
                                                    onChange={e => {
                                                      e.stopPropagation();
                                                      setSelectedCuttingRowIds(prev =>
                                                        prev.includes(row.id) ? prev.filter(id => id !== row.id) : [...prev, row.id]
                                                      );
                                                    }}
                                                    onClick={e => e.stopPropagation()}
                                                    className="mt-1 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer shrink-0"
                                                    aria-label={`Select cutting entry ${row.article} ${row.size}`}
                                                  />
                                                  <span className="text-[14px] font-bold erp-wrap-text text-slate-900">
                                                    {rIdx + 1}. {row.deletedCutterDisplay || row.cutterName}
                                                  </span>
                                                </div>
                                                <span className={`text-[15px] font-mono font-bold shrink-0 ${
                                                  isMismatchRow
                                                    ? 'text-amber-700'
                                                    : isExtra
                                                      ? 'text-rose-700'
                                                      : 'text-black'
                                                }`}>
                                                  {`${row.qty.toLocaleString()} Pairs`}
                                                </span>
                                              </div>
                                              <div className="text-[11px] font-mono text-slate-500">
                                                {formatDate(row.date)} &bull; {row.billNo ? `Bill: ${row.billNo}` : '-'} &bull; {row.article} &bull; Size {row.size}
                                              </div>
                                              <div className="flex items-center justify-between gap-2 pt-0.5">
                                                {isMismatchRow ? (
                                                  <div className="text-[11px] font-bold text-amber-700">
                                                    Extra Cutting + MISMATCH - Wrong Article Cutting Added
                                                  </div>
                                                ) : (
                                                  <div className="text-[11px] font-semibold text-slate-600">
                                                    {isExtra ? 'Normal Extra Cutting' : row.status}
                                                  </div>
                                                )}
                                                {canDeleteRecords && (
                                                  <button
                                                    type="button"
                                                    onClick={(e) => {
                                                      e.stopPropagation();
                                                      setPendingDeleteCuttingRow(row);
                                                    }}
                                                    className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2 py-1 text-[10px] font-bold text-rose-700 hover:bg-rose-100 cursor-pointer shrink-0"
                                                    title="Delete Cutting Entry Everywhere"
                                                  >
                                                    <Trash2 className="w-3 h-3" />
                                                    <span>Delete</span>
                                                  </button>
                                                )}
                                              </div>
                                            </div>
                                          );
                                        })}
                                        <div className="p-3 bg-white border-t border-b border-[#D0D0D0] flex items-center justify-between text-[14px] font-bold text-black">
                                          <span>TOTAL CUTTING RECEIVED</span>
                                          <span className="font-mono">{receivedPairs.toLocaleString()} Pairs</span>
                                        </div>
                                      </div>

                                      {/* Desktop Table */}
                                      <DragScrollDiv className="erp-desktop-only overflow-x-auto rounded-lg border border-slate-200 bg-white">
                                        {(() => {
                                          const groupDeletableIds = group.filteredRows.map(r => r.id);
                                          const groupAllSelected =
                                            groupDeletableIds.length > 0 &&
                                            groupDeletableIds.every(id => selectedCuttingRowIds.includes(id));
                                          return (
                                            <table className="w-full min-w-[780px] border-collapse text-left text-xs bg-white">
                                              <thead>
                                                <tr className="bg-[#F2F2F2] font-bold text-black border-b border-[#D0D0D0]">
                                                  <th className="border border-slate-200 px-2.5 py-2 text-center bg-[#F2F2F2] sticky left-0 z-10 w-[40px] min-w-[40px]">
                                                    <input
                                                      type="checkbox"
                                                      checked={groupAllSelected}
                                                      disabled={groupDeletableIds.length === 0}
                                                      onChange={() => {
                                                        if (groupAllSelected) {
                                                          setSelectedCuttingRowIds(prev => prev.filter(id => !groupDeletableIds.includes(id)));
                                                        } else {
                                                          setSelectedCuttingRowIds(prev => Array.from(new Set([...prev, ...groupDeletableIds])));
                                                        }
                                                      }}
                                                      className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                                                      aria-label={`Select all cutting entries in ${group.article} ${group.size}`}
                                                    />
                                                  </th>
                                                  <th className="border border-slate-200 px-3 py-2 bg-[#F2F2F2] text-black sticky left-[40px] z-10 w-[62px] min-w-[62px] shadow-[2px_0_4px_-2px_rgba(0,0,0,0.08)]">Sr #</th>
                                                  <th className="border border-slate-200 px-3 py-2 bg-[#F2F2F2] text-black">Date</th>
                                                  <th className="border border-slate-200 px-3 py-2 bg-[#F2F2F2] text-black">Bill / Gate Pass No</th>
                                                  <th className="border border-slate-200 px-3 py-2 bg-[#F2F2F2] text-black">Cutter / Type</th>
                                                  <th className="border border-slate-200 px-3 py-2 bg-[#F2F2F2] text-black">Article</th>
                                                  <th className="border border-slate-200 px-3 py-2 bg-[#F2F2F2] text-black">Size</th>
                                                  <th className="border border-slate-200 px-3 py-2 text-right bg-[#F2F2F2] text-black">Pairs</th>
                                                  <th className="border border-slate-200 px-3 py-2 bg-[#F2F2F2] text-black">Note / Tag</th>
                                                  <th className="border border-slate-200 px-3 py-2 text-center bg-[#F2F2F2] text-black">Action</th>
                                                </tr>
                                              </thead>
                                              <tbody className="bg-white">
                                                {group.filteredRows.map((row, rIdx) => {
                                                  const isMismatchRow = Boolean(row.isMismatch);
                                                  const isExtra = Boolean(row.isExtraCutting) && row.type === 'RECEIVE';
                                                  return (
                                                    <tr
                                                      key={row.id}
                                                      className="group bg-white hover:bg-[#F8F9FA] text-black"
                                                    >
                                                      <td className="border border-slate-200 px-2.5 py-2 text-center sticky left-0 z-10 bg-white group-hover:bg-[#F8F9FA]">
                                                        <input
                                                          type="checkbox"
                                                          checked={selectedCuttingRowIds.includes(row.id)}
                                                          onChange={() =>
                                                            setSelectedCuttingRowIds(prev =>
                                                              prev.includes(row.id) ? prev.filter(id => id !== row.id) : [...prev, row.id]
                                                            )
                                                          }
                                                          className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                                                          aria-label={`Select cutting entry ${row.article} ${row.size}`}
                                                        />
                                                      </td>
                                                      <td className="border border-slate-200 px-3 py-2 font-mono text-slate-600 sticky left-[40px] z-10 bg-white group-hover:bg-[#F8F9FA] shadow-[2px_0_4px_-2px_rgba(0,0,0,0.06)]">{rIdx + 1}</td>
                                                      <td className="border border-slate-200 px-3 py-2 font-mono text-black">{formatDate(row.date)}</td>
                                                      <td className="border border-slate-200 px-3 py-2 font-mono text-[11px] text-slate-500">
                                                        {row.billNo ? `Bill: ${row.billNo}` : '-'}
                                                      </td>
                                                      <td className={`border border-slate-200 px-3 py-2 font-bold ${
                                                        row.deletedCutterDisplay ? 'text-amber-700 font-black' : 'text-black'
                                                      }`}>
                                                        {row.deletedCutterDisplay || row.cutterName}
                                                      </td>
                                                      <td className="border border-slate-200 px-3 py-2">
                                                        <div className="font-bold text-black">{row.article}</div>
                                                        {isMismatchRow && (
                                                          <div className="text-[11px] font-bold text-amber-700 mt-0.5">
                                                            {row.mismatchNote ||
                                                              `${row.article} - ${row.qty.toLocaleString()} Pairs - This article was not part of this Order - Order required ${row.orderArticlesAtTime?.join(', ') || '-'} - Confirmed and added by user`}
                                                          </div>
                                                        )}
                                                      </td>
                                                      <td className="border border-slate-200 px-3 py-2 text-black">{row.size}</td>
                                                      <td className={`border border-slate-200 px-3 py-2 text-right font-mono font-bold ${
                                                        isMismatchRow
                                                          ? 'text-amber-700'
                                                          : isExtra
                                                            ? 'text-rose-700'
                                                            : 'text-black'
                                                      }`}>
                                                        {row.qty.toLocaleString()}
                                                      </td>
                                                      <td className="border border-slate-200 px-3 py-2">
                                                        {isMismatchRow ? (
                                                          <span className="inline-block px-2 py-0.5 rounded border border-amber-300 bg-white text-[10px] font-bold text-amber-700">
                                                            Extra Cutting + MISMATCH - Wrong Article Cutting Added
                                                          </span>
                                                        ) : (
                                                          <span className={`px-2 py-0.5 rounded border text-[10px] font-bold bg-white ${
                                                            isExtra
                                                              ? 'border-rose-300 text-rose-700'
                                                              : row.type === 'RETURN'
                                                                ? 'border-rose-200 text-rose-700'
                                                                : 'border-emerald-200 text-emerald-700'
                                                          }`}>
                                                            {isExtra ? 'Normal Extra Cutting' : row.status}
                                                          </span>
                                                        )}
                                                      </td>
                                                      <td className="border border-slate-200 px-3 py-2 text-center">
                                                        {canDeleteRecords ? (
                                                          <button
                                                            type="button"
                                                            onClick={(e) => {
                                                              e.stopPropagation();
                                                              setPendingDeleteCuttingRow(row);
                                                            }}
                                                            className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2 py-1 text-[10px] font-bold text-rose-700 hover:bg-rose-100 cursor-pointer"
                                                            title="Delete Cutting Entry Everywhere"
                                                          >
                                                            <Trash2 className="w-3 h-3" />
                                                            <span>Delete</span>
                                                          </button>
                                                        ) : (
                                                          <span className="text-[10px] font-bold text-slate-400">Locked</span>
                                                        )}
                                                      </td>
                                                    </tr>
                                                  );
                                                })}
                                                <tr className="bg-white font-bold text-[14px] text-black border-t border-b border-[#D0D0D0]">
                                                  <td className="border-t border-b border-[#D0D0D0] bg-white px-3 py-2.5 text-black" colSpan={7}>TOTAL CUTTING RECEIVED</td>
                                                  <td className="border-t border-b border-[#D0D0D0] bg-white px-3 py-2.5 text-right font-mono text-black">
                                                    <span>{receivedPairs.toLocaleString()} Pairs</span>
                                                    {extraCutting > 0 && (
                                                      <span className="block text-[10px] font-bold text-rose-700">
                                                        Extra Cutting: {extraCutting.toLocaleString()} Pairs
                                                      </span>
                                                    )}
                                                  </td>
                                                  <td className="border-t border-b border-[#D0D0D0] bg-white px-3 py-2.5" />
                                                  <td className="border-t border-b border-[#D0D0D0] bg-white px-3 py-2.5" />
                                                </tr>
                                              </tbody>
                                            </table>
                                          );
                                        })()}
                                      </DragScrollDiv>
                                    </>
                                  )}
                                </div>
                              )}

                              {/* PART 2: TRANSFER HISTORY INSIDE THIS ARTICLE+SIZE (BOTTOM PART — SEPARATE SUB-TABLES) */}
                              {group.showTransferTables && (
                                <div className="space-y-3">
                                  {/* TRANSFER OUT SUB-TABLE (INDIGO THEME) */}
                                  <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 overflow-hidden">
                                    <div className="px-3.5 py-2 bg-indigo-100/80 border-b border-indigo-200 flex flex-wrap items-center justify-between gap-2">
                                      <span className="text-[11px] font-black uppercase tracking-wider text-indigo-950 flex items-center gap-1.5">
                                        <ArrowRightLeft className="w-3.5 h-3.5 text-indigo-700" />
                                        <span>TRANSFER HISTORY - CUTTING TRANSFERRED TO OTHER ORDERS</span>
                                      </span>
                                      <span className="text-[11px] font-mono font-black text-indigo-900">
                                        Total Transferred Out: {totalTransferredOutInGroup.toLocaleString()} Pairs
                                      </span>
                                    </div>
                                    {group.transferOutRows.length === 0 ? (
                                      <div className="px-3.5 py-3 text-xs font-semibold text-indigo-800/80 text-center bg-indigo-50/40">
                                        No Transfer History - No Cutting Transferred Yet
                                      </div>
                                    ) : (
                                      <DragScrollDiv className="overflow-x-auto">
                                        <table className="w-full min-w-[820px] border-collapse text-left text-[11px] bg-indigo-50/30">
                                          <thead>
                                            <tr className="bg-indigo-100/70 text-indigo-950 font-bold border-b border-indigo-200 uppercase text-[10px]">
                                              <th className="px-3 py-2 border-r border-indigo-200/70 sticky left-0 z-10 bg-indigo-100 w-[100px] min-w-[100px]">Date</th>
                                              <th className="px-3 py-2 border-r border-indigo-200/70 sticky left-[100px] z-10 bg-indigo-100 w-[110px] min-w-[110px] shadow-[2px_0_4px_-2px_rgba(0,0,0,0.08)]">From Order</th>
                                              <th className="px-3 py-2 border-r border-indigo-200/70">From Article</th>
                                              <th className="px-3 py-2 border-r border-indigo-200/70">From Size</th>
                                              <th className="px-3 py-2 border-r border-indigo-200/70 text-right">Transfer Qty</th>
                                              <th className="px-3 py-2 border-r border-indigo-200/70">To Order / To PO</th>
                                              <th className="px-3 py-2 border-r border-indigo-200/70">To Article</th>
                                              <th className="px-3 py-2 border-r border-indigo-200/70">To Size</th>
                                              <th className="px-3 py-2 border-r border-indigo-200/70">Note</th>
                                              <th className="px-3 py-2">Transferred By</th>
                                            </tr>
                                          </thead>
                                          <tbody className="divide-y divide-indigo-200/60">
                                            {group.transferOutRows.map(tr => (
                                              <tr key={tr.id} className="group hover:bg-indigo-100/40 text-slate-900">
                                                <td className="px-3 py-2 font-mono whitespace-nowrap sticky left-0 z-10 bg-indigo-50 group-hover:bg-indigo-100 border-r border-indigo-200/70">{formatDate(tr.date)}</td>
                                                <td className="px-3 py-2 font-mono font-bold text-slate-800 sticky left-[100px] z-10 bg-indigo-50 group-hover:bg-indigo-100 border-r border-indigo-200/70 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.06)]">
                                                  #{tr.fromOrderNo || order.orderNo}
                                                </td>
                                                <td className="px-3 py-2 font-semibold">{tr.fromArticle}</td>
                                                <td className="px-3 py-2 font-mono">{tr.fromSize}</td>
                                                <td className="px-3 py-2 text-right font-mono font-black text-indigo-800">
                                                  {tr.qty.toLocaleString()} Pairs
                                                </td>
                                                <td className="px-3 py-2 font-bold">
                                                  {tr.toOrderId ? (
                                                    <button
                                                      type="button"
                                                      onClick={() => {
                                                        if (tr.toCustomerName) setSelectedCompanyName(tr.toCustomerName);
                                                        setSelectedOrderId(tr.toOrderId!);
                                                      }}
                                                      className="text-left text-blue-700 hover:text-blue-900 hover:underline font-bold cursor-pointer"
                                                    >
                                                      {tr.toOrderNo ? `#${tr.toOrderNo}` : 'Target Order'}
                                                      {tr.toCustomerName ? ` (${tr.toCustomerName})` : ''}
                                                    </button>
                                                  ) : (
                                                    <span>
                                                      {tr.toOrderNo ? `#${tr.toOrderNo}` : '-'}
                                                      {tr.toCustomerName ? ` (${tr.toCustomerName})` : ''}
                                                    </span>
                                                  )}
                                                </td>
                                                <td className="px-3 py-2 font-semibold">{tr.toArticle}</td>
                                                <td className="px-3 py-2 font-mono">{tr.toSize}</td>
                                                <td className="px-3 py-2 text-slate-700">{tr.note || '-'}</td>
                                                <td className="px-3 py-2">
                                                  <div className="flex items-center justify-between gap-2">
                                                    <span className="font-semibold text-slate-700">{tr.transferredBy || 'Admin'}</span>
                                                    {canDeleteRecords && tr.sourceType === 'extra_cutting' && tr.rawTransferId && (
                                                      <button
                                                        type="button"
                                                        onClick={() => deleteExtraCuttingTransfer?.(tr.rawTransferId!)}
                                                        className="inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 hover:bg-rose-100 cursor-pointer"
                                                        title="Undo Extra Cutting Transfer"
                                                      >
                                                        <Trash2 className="w-2.5 h-2.5" />
                                                        <span>Undo</span>
                                                      </button>
                                                    )}
                                                  </div>
                                                </td>
                                              </tr>
                                            ))}
                                          </tbody>
                                          <tfoot>
                                            <tr className="bg-indigo-100/90 border-t border-indigo-300 font-black text-indigo-950">
                                              <td colSpan={4} className="px-3 py-2">Total Transferred Out:</td>
                                              <td className="px-3 py-2 text-right font-mono">{totalTransferredOutInGroup.toLocaleString()} Pairs</td>
                                              <td colSpan={5} className="px-3 py-2" />
                                            </tr>
                                          </tfoot>
                                        </table>
                                      </DragScrollDiv>
                                    )}
                                  </div>

                                  {/* TRANSFER IN SUB-TABLE (LIGHT GREEN) */}
                                  {group.transferInRows.length > 0 && (
                                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 overflow-hidden">
                                      <div className="px-3.5 py-2 bg-emerald-100/80 border-b border-emerald-200 flex flex-wrap items-center justify-between gap-2">
                                        <span className="text-[11px] font-black uppercase tracking-wider text-emerald-950 flex items-center gap-1.5">
                                          <ArrowRightLeft className="w-3.5 h-3.5 text-emerald-700" />
                                          <span>TRANSFER HISTORY - CUTTING RECEIVED FROM OTHER ORDERS</span>
                                        </span>
                                        <span className="text-[11px] font-mono font-black text-emerald-900">
                                          Total Transferred In: {totalTransferredInInGroup.toLocaleString()} Pairs
                                        </span>
                                      </div>
                                      <DragScrollDiv className="overflow-x-auto">
                                        <table className="w-full min-w-[820px] border-collapse text-left text-[11px] bg-emerald-50/30">
                                          <thead>
                                            <tr className="bg-emerald-100/70 text-emerald-950 font-bold border-b border-emerald-200 uppercase text-[10px]">
                                              <th className="px-3 py-2 border-r border-emerald-200/70 sticky left-0 z-10 bg-emerald-100 w-[100px] min-w-[100px]">Date</th>
                                              <th className="px-3 py-2 border-r border-emerald-200/70 sticky left-[100px] z-10 bg-emerald-100 w-[140px] min-w-[140px] shadow-[2px_0_4px_-2px_rgba(0,0,0,0.08)]">From Order</th>
                                              <th className="px-3 py-2 border-r border-emerald-200/70">From Article</th>
                                              <th className="px-3 py-2 border-r border-emerald-200/70">From Size</th>
                                              <th className="px-3 py-2 border-r border-emerald-200/70 text-right">Transfer Qty</th>
                                              <th className="px-3 py-2 border-r border-emerald-200/70">To Order / To PO</th>
                                              <th className="px-3 py-2 border-r border-emerald-200/70">To Article</th>
                                              <th className="px-3 py-2 border-r border-emerald-200/70">To Size</th>
                                              <th className="px-3 py-2 border-r border-emerald-200/70">Note</th>
                                              <th className="px-3 py-2">Transferred By</th>
                                            </tr>
                                          </thead>
                                          <tbody className="divide-y divide-emerald-200/60">
                                            {group.transferInRows.map(tr => (
                                              <tr key={tr.id} className="group hover:bg-emerald-100/40 text-slate-900">
                                                <td className="px-3 py-2 font-mono whitespace-nowrap sticky left-0 z-10 bg-emerald-50 group-hover:bg-emerald-100 border-r border-emerald-200/70">{formatDate(tr.date)}</td>
                                                <td className="px-3 py-2 font-bold sticky left-[100px] z-10 bg-emerald-50 group-hover:bg-emerald-100 border-r border-emerald-200/70 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.06)]">
                                                  {tr.fromOrderId ? (
                                                    <button
                                                      type="button"
                                                      onClick={() => {
                                                        if (tr.fromCustomerName) setSelectedCompanyName(tr.fromCustomerName);
                                                        setSelectedOrderId(tr.fromOrderId!);
                                                      }}
                                                      className="text-left text-blue-700 hover:text-blue-900 hover:underline font-bold cursor-pointer"
                                                    >
                                                      {tr.fromOrderNo ? `#${tr.fromOrderNo}` : 'Source Order'}
                                                      {tr.fromCustomerName ? ` (${tr.fromCustomerName})` : ''}
                                                    </button>
                                                  ) : (
                                                    <span>
                                                      {tr.fromOrderNo ? `#${tr.fromOrderNo}` : '-'}
                                                      {tr.fromCustomerName ? ` (${tr.fromCustomerName})` : ''}
                                                    </span>
                                                  )}
                                                </td>
                                                <td className="px-3 py-2 font-semibold">{tr.fromArticle}</td>
                                                <td className="px-3 py-2 font-mono">{tr.fromSize}</td>
                                                <td className="px-3 py-2 text-right font-mono font-black text-emerald-800">
                                                  +{tr.qty.toLocaleString()} Pairs
                                                </td>
                                                <td className="px-3 py-2 font-mono font-bold text-slate-800">
                                                  #{tr.toOrderNo || order.orderNo}
                                                </td>
                                                <td className="px-3 py-2 font-semibold">{tr.toArticle}</td>
                                                <td className="px-3 py-2 font-mono">{tr.toSize}</td>
                                                <td className="px-3 py-2 text-slate-700">{tr.note || '-'}</td>
                                                <td className="px-3 py-2 font-semibold text-slate-700">{tr.transferredBy || 'Admin'}</td>
                                              </tr>
                                            ))}
                                          </tbody>
                                          <tfoot>
                                            <tr className="bg-emerald-100/90 border-t border-emerald-300 font-black text-emerald-950">
                                              <td colSpan={4} className="px-3 py-2">Total Transferred In:</td>
                                              <td className="px-3 py-2 text-right font-mono">+{totalTransferredInInGroup.toLocaleString()} Pairs</td>
                                              <td colSpan={5} className="px-3 py-2" />
                                            </tr>
                                          </tfoot>
                                        </table>
                                      </DragScrollDiv>
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>
          </div>
        )}

        {/* 3. DELIVERY HISTORY SECTION (ORIGINAL LAYOUT — Shown in 'all' or 'delivery') */}
        {(activeTab === 'all' || activeTab === 'delivery') && (() => {
          const visibleGroupKeys = deliveryPassGroups.map(g => g.key);
          const activeSelectedGroupKeys = selectedDeliveryPassKeys.filter(k => visibleGroupKeys.includes(k));

          return (
            <div>
              {/* Header Bar */}
              <div className="bg-[#F8F9FA] px-4 py-3 sm:px-5 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-lg border border-slate-300 bg-white text-slate-800 flex items-center justify-center text-xs font-black">3</span>
                  <h3 className="text-sm font-black text-slate-900 uppercase tracking-wider flex items-center gap-2">
                    <Truck className="w-4 h-4 text-emerald-600" />
                    <span>DELIVERY HISTORY &mdash; OUTWARD GATE PASSES &amp; RETURN INWARD</span>
                  </h3>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex items-center rounded-lg bg-white border border-slate-200 p-0.5 text-[11px] font-bold">
                    <button
                      type="button"
                      onClick={() => setDeliveryEntryFilter('all')}
                      className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
                        deliveryEntryFilter === 'all' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      All
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeliveryEntryFilter('delivery')}
                      className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
                        deliveryEntryFilter === 'delivery' ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-emerald-50'
                      }`}
                    >
                      Delivered
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeliveryEntryFilter('return_inward')}
                      className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
                        deliveryEntryFilter === 'return_inward' ? 'bg-rose-600 text-white' : 'text-slate-600 hover:bg-rose-50'
                      }`}
                    >
                      Return Inward
                    </button>
                  </div>

                  <div className="relative">
                    <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                    <input
                      type="search"
                      value={deliverySearch}
                      onChange={e => setDeliverySearch(e.target.value)}
                      placeholder="Search GP no, article, party..."
                      className="rounded-lg border border-slate-300 py-1 pl-8 pr-2 text-xs bg-white"
                    />
                  </div>

                  {canAddDelivery && !isOrderClosed && (
                    <>
                      <button
                        type="button"
                        onClick={handleOpenBulkDeliver}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white px-3 py-1.5 text-xs font-bold shadow-xs cursor-pointer transition active:scale-95"
                      >
                        <Truck className="w-3.5 h-3.5" />
                        <span>Bulk Deliver (Multi-Article)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenQuickDeliver()}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 text-xs font-bold shadow-xs cursor-pointer transition active:scale-95"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Deliver Stock / Gate Pass</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenReturnModal()}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white px-3 py-1.5 text-xs font-bold shadow-xs cursor-pointer transition active:scale-95"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Add Return Inward</span>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => handleGenerateOrderPdf(['delivery_detail'])}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 px-3 py-1.5 text-xs font-bold text-emerald-800 shadow-2xs cursor-pointer"
                    title="Download Full Delivery History PDF (All Gate Passes Date Wise)"
                  >
                    <FileText className="w-3.5 h-3.5 text-emerald-600" />
                    <span>PDF - Delivery History</span>
                  </button>
                </div>
              </div>

              {deliveryPassGroups.length > 0 && (
                <div className="px-4 py-2.5 bg-white border-b border-slate-200">
                  <BulkDeleteBar
                    selectedCount={activeSelectedGroupKeys.length}
                    totalCount={visibleGroupKeys.length}
                    itemLabel="gate passes"
                    onToggleSelectAll={() =>
                      setSelectedDeliveryPassKeys(
                        activeSelectedGroupKeys.length === visibleGroupKeys.length && visibleGroupKeys.length > 0
                          ? []
                          : visibleGroupKeys
                      )
                    }
                    onClearSelection={() => setSelectedDeliveryPassKeys([])}
                    onDeleteSelected={() => setIsBulkDeliveryDeleteOpen(true)}
                  />
                </div>
              )}

              {deliveryPassGroups.length === 0 ? (
                <div className="p-8 text-center text-slate-400 bg-white">
                  <Truck className="w-10 h-10 mx-auto mb-2 opacity-30 text-emerald-600" />
                  <p className="text-sm font-semibold text-slate-600">
                    No delivery or return gate passes recorded yet.
                  </p>
                  {canAddDelivery && !isOrderClosed && orderDeliveryRecords.length === 0 && (
                    <button
                      type="button"
                      onClick={() => handleOpenQuickDeliver()}
                      className="mt-3 px-3.5 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white transition cursor-pointer"
                    >
                      + Record First Delivery
                    </button>
                  )}
                </div>
              ) : (
                <>
                  {/* Mobile Cards */}
                  <div className="erp-mobile-only divide-y divide-slate-200 bg-white">
                    {deliveryPassGroups.map(grp => {
                      const isReturn = grp.entryType === 'return_inward';
                      const isExpanded = expandedDeliveryPassKey === grp.key;
                      const uniqueArticles = Array.from(new Set(grp.items.map(i => i.article)));
                      const uniqueSizes = Array.from(new Set(grp.items.map(i => i.size)));
                      const returnedInGrp = grp.returnItems.reduce((s, r) => s + Math.abs(Number(r.qty) || 0), 0);

                      return (
                        <div key={`${grp.key}-mob`} className={`p-3.5 space-y-2.5 ${isReturn ? 'bg-rose-50/50' : 'bg-white'}`}>
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-start gap-2 min-w-0">
                              <input
                                type="checkbox"
                                checked={selectedDeliveryPassKeys.includes(grp.key)}
                                onChange={() =>
                                  setSelectedDeliveryPassKeys(prev =>
                                    prev.includes(grp.key) ? prev.filter(k => k !== grp.key) : [...prev, grp.key]
                                  )
                                }
                                className="mt-1 h-4 w-4 rounded border-slate-300 text-blue-600 cursor-pointer shrink-0"
                              />
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-mono text-xs font-bold text-slate-600">{formatDate(grp.date)}</span>
                                  <span
                                    className={`font-mono font-black text-xs px-2 py-0.5 rounded border ${
                                      isReturn
                                        ? 'bg-rose-100 text-rose-900 border-rose-300'
                                        : 'bg-emerald-100 text-emerald-900 border-emerald-300'
                                    }`}
                                  >
                                    {grp.gatePassNo}
                                  </span>
                                </div>
                                <div className="text-sm font-black text-slate-900 mt-1 erp-wrap-text">
                                  {uniqueArticles.join(', ')} &bull; Size {uniqueSizes.join(', ')}
                                </div>
                              </div>
                            </div>
                            <span className={`font-mono font-black text-sm shrink-0 ${isReturn ? 'text-rose-700' : 'text-emerald-700'}`}>
                              {grp.totalQty.toLocaleString()} Pairs
                            </span>
                          </div>

                          <div className="text-[11px] text-slate-600 flex flex-wrap items-center gap-2">
                            <span>Party: <strong>{grp.deliveredTo || order.customerName}</strong></span>
                            {grp.primaryRow.vehicleNo && <span>&bull; Vehicle: <strong>{grp.primaryRow.vehicleNo}</strong></span>}
                            {grp.primaryRow.driverName && <span>&bull; Driver: <strong>{grp.primaryRow.driverName}</strong></span>}
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${isReturn ? 'bg-rose-600 text-white' : 'bg-emerald-100 text-emerald-800'}`}>
                              {isReturn ? 'RETURN INWARD' : 'DELIVERED'}
                            </span>
                            {returnedInGrp > 0 && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-100 text-rose-800">
                                Returned: {returnedInGrp.toLocaleString()} Pairs
                              </span>
                            )}
                          </div>

                          <div className="text-[11px] font-mono font-bold text-slate-700">
                            Balance Remaining:{' '}
                            <span className={grp.balanceRemaining > 0 ? 'text-amber-700' : grp.balanceRemaining === 0 ? 'text-emerald-700' : 'text-rose-700'}>
                              {grp.balanceRemaining > 0
                                ? `${grp.balanceRemaining.toLocaleString()} Pairs`
                                : grp.balanceRemaining === 0
                                  ? '0 - Complete'
                                  : `Extra ${Math.abs(grp.balanceRemaining).toLocaleString()}`}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 pt-1">
                            <button
                              type="button"
                              aria-expanded={isExpanded}
                              onMouseDown={e => e.stopPropagation()}
                              onClick={e => {
                                e.preventDefault();
                                e.stopPropagation();
                                setExpandedDeliveryPassKey(prev => (prev === grp.key ? null : grp.key));
                              }}
                              className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-bold border cursor-pointer transition ${
                                isExpanded
                                  ? 'border-slate-800 bg-slate-800 text-white'
                                  : 'border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100'
                              }`}
                            >
                              {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                              <span>{isExpanded ? 'Hide Details' : 'Details'}</span>
                            </button>
                            {!grp.items.some(i => i.id.startsWith('expbill-')) && (
                              <>
                                <button
                                  type="button"
                                  onMouseDown={e => e.stopPropagation()}
                                  onClick={e => {
                                    e.stopPropagation();
                                    isReturn ? handleOpenReturnModal(grp.items) : handleOpenEditGatePassGroup(grp.items);
                                  }}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-bold border border-slate-200 bg-white text-slate-700 cursor-pointer"
                                >
                                  <Pencil className="w-3 h-3 text-blue-600" />
                                  <span>Edit</span>
                                </button>
                                {canDeleteRecords && (
                                  <button
                                    type="button"
                                    onMouseDown={e => e.stopPropagation()}
                                    onClick={e => {
                                      e.stopPropagation();
                                      setPendingDeletePass({
                                        isBulk: grp.isBulk || grp.items.length > 1,
                                        entryType: grp.entryType,
                                        deliveryIds: grp.items.map(i => i.id),
                                        gatePassNo: grp.gatePassNo,
                                        billNo: grp.billNo,
                                        customerName: grp.deliveredTo || order.customerName,
                                        date: grp.date,
                                        totalQty: grp.totalQty,
                                        summaryLabel: uniqueArticles.join(', ')
                                      });
                                    }}
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-bold bg-rose-600 text-white cursor-pointer"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                    <span>Delete</span>
                                  </button>
                                )}
                              </>
                            )}
                            <button
                              type="button"
                              onMouseDown={e => e.stopPropagation()}
                              onClick={e => {
                                e.stopPropagation();
                                openGatePassSlipForRow(grp.primaryRow, grp.items);
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-bold border border-blue-200 bg-blue-50 text-blue-700 cursor-pointer"
                            >
                              <Printer className="w-3 h-3" />
                              <span>Print GP</span>
                            </button>
                            <button
                              type="button"
                              onMouseDown={e => e.stopPropagation()}
                              onClick={e => {
                                e.stopPropagation();
                                handleDownloadGatePassPdf(grp.primaryRow, grp.items);
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-bold border border-indigo-200 bg-indigo-50 text-indigo-700 cursor-pointer"
                            >
                              <Download className="w-3 h-3" />
                              <span>PDF</span>
                            </button>
                          </div>

                          {isExpanded && (
                            <div
                              data-no-drag-scroll="true"
                              onMouseDown={e => e.stopPropagation()}
                              onClick={e => e.stopPropagation()}
                              className="rounded-xl border border-slate-300 bg-slate-50 p-3 space-y-2 text-[11px] select-text cursor-auto shadow-2xs"
                            >
                              <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-2">
                                <div className="space-y-0.5">
                                  <div className="font-black text-slate-900">
                                    {isReturn ? 'Return Slip No' : 'Gate Pass No'}: <span className="font-mono">{grp.gatePassNo}</span> &bull; Date:{' '}
                                    <span className="font-mono">{formatDate(grp.date)}</span>
                                  </div>
                                  <div className="font-bold text-slate-700">
                                    Party: {grp.deliveredTo || order.customerName} &minus; {order.orderNo}
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={e => {
                                    e.stopPropagation();
                                    setExpandedDeliveryPassKey(null);
                                  }}
                                  className="inline-flex items-center justify-center w-7 h-7 rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
                                  title="Close Details"
                                  aria-label="Close Details"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                              <div className="text-slate-700 flex flex-wrap gap-x-3 gap-y-1">
                                <span>Vehicle No: <strong className="font-mono">{grp.primaryRow.vehicleNo || '-'}</strong></span>
                                <span>Driver Name: <strong>{grp.primaryRow.driverName || '-'}</strong></span>
                                <span>Status: <strong>{isReturn ? 'RETURN INWARD' : 'DELIVERED'}</strong></span>
                                <span>Bill No: <strong className="font-mono">{grp.billNo || '-'}</strong></span>
                              </div>
                              <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
                                <table className="w-full text-left text-[11px] border-collapse">
                                  <thead>
                                    <tr className="bg-slate-100 border-b border-slate-200 text-slate-700 uppercase text-[10px]">
                                      <th className="py-1.5 px-2.5">Article</th>
                                      <th className="py-1.5 px-2.5">Size</th>
                                      <th className="py-1.5 px-2.5 text-right">Qty (Pairs)</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {grp.items.map(item => (
                                      <tr key={item.id}>
                                        <td className="py-1.5 px-2.5 font-bold text-slate-900">{item.article}</td>
                                        <td className="py-1.5 px-2.5 font-mono text-slate-700">{item.size}</td>
                                        <td className={`py-1.5 px-2.5 text-right font-mono font-bold ${isReturn ? 'text-rose-700' : 'text-emerald-700'}`}>
                                          {Math.abs(item.qty).toLocaleString()} Pairs
                                        </td>
                                      </tr>
                                    ))}
                                    {grp.returnItems.map(ret => (
                                      <tr key={ret.id} className="bg-rose-50/70">
                                        <td className="py-1.5 px-2.5 font-bold text-rose-900">
                                          {ret.article} ({ret.returnNo || ret.gatePassNo})
                                        </td>
                                        <td className="py-1.5 px-2.5 font-mono text-rose-800">{ret.size}</td>
                                        <td className="py-1.5 px-2.5 text-right font-mono font-bold text-rose-700">
                                          {Math.abs(ret.qty).toLocaleString()} Pairs (Return)
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-200 font-mono font-black text-slate-900">
                                <span>Total: {grp.totalQty.toLocaleString()} Pairs</span>
                                <span className={grp.balanceRemaining > 0 ? 'text-amber-700' : grp.balanceRemaining === 0 ? 'text-emerald-700' : 'text-rose-700'}>
                                  Balance Remaining:{' '}
                                  {grp.balanceRemaining >= 0
                                    ? `${grp.balanceRemaining.toLocaleString()} Pairs`
                                    : `Extra ${Math.abs(grp.balanceRemaining).toLocaleString()} Pairs`}
                                </span>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Desktop Original Delivery History Table */}
                  <DragScrollDiv className="erp-desktop-only overflow-x-auto bg-white">
                    <table className="w-full min-w-[1080px] border-collapse text-left text-xs bg-white">
                      <thead>
                        <tr className="bg-[#F2F2F2] font-bold text-black border-b border-[#D0D0D0] uppercase text-[10px]">
                          <th className="py-2.5 px-2.5 text-center w-[40px] min-w-[40px] sticky left-0 z-10 bg-[#F2F2F2]">
                            <input
                              type="checkbox"
                              checked={activeSelectedGroupKeys.length === visibleGroupKeys.length && visibleGroupKeys.length > 0}
                              onChange={() =>
                                setSelectedDeliveryPassKeys(
                                  activeSelectedGroupKeys.length === visibleGroupKeys.length && visibleGroupKeys.length > 0
                                    ? []
                                    : visibleGroupKeys
                                )
                              }
                              className="h-4 w-4 rounded border-slate-300 text-blue-600 cursor-pointer"
                              aria-label="Select all visible gate passes"
                            />
                          </th>
                          <th className="py-2.5 px-3 sticky left-[40px] z-10 bg-[#F2F2F2] w-[108px] min-w-[108px] border-r border-[#D0D0D0] shadow-[2px_0_4px_-2px_rgba(0,0,0,0.08)]">Date</th>
                          <th className="py-2.5 px-3">GP / Return No</th>
                          <th className="py-2.5 px-3">Article</th>
                          <th className="py-2.5 px-3">Size</th>
                          <th className="py-2.5 px-3 text-right">Qty (Pairs)</th>
                          <th className="py-2.5 px-3">Party</th>
                          <th className="py-2.5 px-3">Vehicle No</th>
                          <th className="py-2.5 px-3">Driver Name</th>
                          <th className="py-2.5 px-3">Status</th>
                          <th className="py-2.5 px-3 text-right">Balance Remaining</th>
                          <th className="py-2.5 px-3 text-center">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {deliveryPassGroups.map(grp => {
                          const isReturn = grp.entryType === 'return_inward';
                          const isExpanded = expandedDeliveryPassKey === grp.key;
                          const uniqueArticles = Array.from(new Set(grp.items.map(i => i.article)));
                          const uniqueSizes = Array.from(new Set(grp.items.map(i => i.size)));
                          const returnedInGrp = grp.returnItems.reduce((s, r) => s + Math.abs(Number(r.qty) || 0), 0);

                          return (
                            <React.Fragment key={grp.key}>
                              <tr
                                className={`group transition ${
                                  isExpanded
                                    ? isReturn
                                      ? 'bg-rose-50'
                                      : 'bg-emerald-50/50'
                                    : isReturn
                                      ? 'bg-rose-50/50 hover:bg-rose-50'
                                      : 'bg-white hover:bg-slate-50'
                                }`}
                              >
                                <td className={`py-2.5 px-2.5 text-center sticky left-0 z-10 ${isReturn ? 'bg-rose-50' : 'bg-white group-hover:bg-slate-50'}`}>
                                  <input
                                    type="checkbox"
                                    checked={selectedDeliveryPassKeys.includes(grp.key)}
                                    onChange={() =>
                                      setSelectedDeliveryPassKeys(prev =>
                                        prev.includes(grp.key) ? prev.filter(k => k !== grp.key) : [...prev, grp.key]
                                      )
                                    }
                                    className="h-4 w-4 rounded border-slate-300 text-blue-600 cursor-pointer"
                                    aria-label={`Select gate pass ${grp.gatePassNo}`}
                                  />
                                </td>
                                <td className={`py-2.5 px-3 font-mono font-semibold text-slate-800 whitespace-nowrap sticky left-[40px] z-10 border-r border-slate-200 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.06)] ${isReturn ? 'bg-rose-50' : 'bg-white group-hover:bg-slate-50'}`}>
                                  {formatDate(grp.date)}
                                </td>
                                <td className="py-2.5 px-3 whitespace-nowrap">
                                  <span
                                    className={`inline-flex items-center gap-1 font-mono font-black px-2 py-0.5 rounded border ${
                                      isReturn
                                        ? 'bg-rose-100 text-rose-900 border-rose-300'
                                        : 'bg-emerald-50 text-emerald-800 border-emerald-300'
                                    }`}
                                  >
                                    {grp.gatePassNo}
                                  </span>
                                </td>
                                <td className="py-2.5 px-3 font-bold text-slate-900 max-w-[200px]">
                                  <span>{uniqueArticles.join(', ')}</span>
                                  {grp.items.length > 1 && (
                                    <span className="ml-1.5 inline-block rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                                      {grp.items.length} items
                                    </span>
                                  )}
                                </td>
                                <td className="py-2.5 px-3 font-mono font-semibold text-slate-700">
                                  {uniqueSizes.join(', ')}
                                </td>
                                <td className={`py-2.5 px-3 text-right font-mono font-black whitespace-nowrap ${isReturn ? 'text-rose-700' : 'text-emerald-700'}`}>
                                  <div>{grp.totalQty.toLocaleString()} Pairs</div>
                                  {returnedInGrp > 0 && (
                                    <div className="text-[10px] font-bold text-rose-700">
                                      Returned: {returnedInGrp.toLocaleString()} Pairs
                                    </div>
                                  )}
                                </td>
                                <td className="py-2.5 px-3 font-semibold text-slate-800">{grp.deliveredTo || order.customerName}</td>
                                <td className="py-2.5 px-3 font-mono text-slate-700">{grp.primaryRow.vehicleNo || '-'}</td>
                                <td className="py-2.5 px-3 text-slate-700">{grp.primaryRow.driverName || '-'}</td>
                                <td className="py-2.5 px-3 whitespace-nowrap">
                                  <span
                                    className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                                      isReturn
                                        ? 'bg-rose-600 text-white'
                                        : 'bg-emerald-100 text-emerald-800'
                                    }`}
                                  >
                                    {isReturn ? 'RETURN INWARD' : 'DELIVERED'}
                                  </span>
                                </td>
                                <td
                                  className={`py-2.5 px-3 text-right font-mono font-black whitespace-nowrap ${
                                    grp.balanceRemaining > 0
                                      ? 'text-amber-700'
                                      : grp.balanceRemaining === 0
                                        ? 'text-emerald-700'
                                        : 'text-rose-700'
                                  }`}
                                >
                                  {grp.balanceRemaining > 0
                                    ? `${grp.balanceRemaining.toLocaleString()} Pairs`
                                    : grp.balanceRemaining === 0
                                      ? '0 - Complete'
                                      : `Extra ${Math.abs(grp.balanceRemaining).toLocaleString()}`}
                                </td>
                                <td className="py-2.5 px-3 text-center whitespace-nowrap">
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      aria-expanded={isExpanded}
                                      onMouseDown={e => e.stopPropagation()}
                                      onClick={e => {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        setExpandedDeliveryPassKey(prev => (prev === grp.key ? null : grp.key));
                                      }}
                                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-bold cursor-pointer transition ${
                                        isExpanded
                                          ? 'border-slate-800 bg-slate-800 text-white'
                                          : 'border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100'
                                      }`}
                                      title={isExpanded ? 'Hide Gate Pass Details' : 'Show Gate Pass Details'}
                                    >
                                      {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                                      <span>{isExpanded ? 'Hide Details' : 'Details'}</span>
                                    </button>
                                    {!grp.items.some(i => i.id.startsWith('expbill-')) && (
                                      <>
                                        <button
                                          type="button"
                                          onMouseDown={e => e.stopPropagation()}
                                          onClick={e => {
                                            e.stopPropagation();
                                            isReturn ? handleOpenReturnModal(grp.items) : handleOpenEditGatePassGroup(grp.items);
                                          }}
                                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 bg-white text-slate-700 hover:text-blue-700 hover:bg-blue-50 text-[11px] font-bold cursor-pointer"
                                          title="Edit Gate Pass"
                                        >
                                          <Pencil className="w-3 h-3 text-blue-600" />
                                          <span>Edit</span>
                                        </button>
                                        {canDeleteRecords && (
                                          <button
                                            type="button"
                                            onMouseDown={e => e.stopPropagation()}
                                            onClick={e => {
                                              e.stopPropagation();
                                              setPendingDeletePass({
                                                isBulk: grp.isBulk || grp.items.length > 1,
                                                entryType: grp.entryType,
                                                deliveryIds: grp.items.map(i => i.id),
                                                gatePassNo: grp.gatePassNo,
                                                billNo: grp.billNo,
                                                customerName: grp.deliveredTo || order.customerName,
                                                date: grp.date,
                                                totalQty: grp.totalQty,
                                                summaryLabel: uniqueArticles.join(', ')
                                              });
                                            }}
                                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-rose-600 text-white hover:bg-rose-700 text-[11px] font-bold cursor-pointer"
                                            title="Delete Gate Pass"
                                          >
                                            <Trash2 className="w-3 h-3" />
                                            <span>Delete</span>
                                          </button>
                                        )}
                                      </>
                                    )}
                                    <button
                                      type="button"
                                      onMouseDown={e => e.stopPropagation()}
                                      onClick={e => {
                                        e.stopPropagation();
                                        openGatePassSlipForRow(grp.primaryRow, grp.items);
                                      }}
                                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 text-[11px] font-bold cursor-pointer"
                                      title={`Print Gate Pass ${grp.gatePassNo}`}
                                    >
                                      <Printer className="w-3 h-3" />
                                      <span>Print GP</span>
                                    </button>
                                    <button
                                      type="button"
                                      onMouseDown={e => e.stopPropagation()}
                                      onClick={e => {
                                        e.stopPropagation();
                                        handleDownloadGatePassPdf(grp.primaryRow, grp.items);
                                      }}
                                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 text-[11px] font-bold cursor-pointer"
                                      title={`View PDF for ONLY Gate Pass ${grp.gatePassNo}`}
                                    >
                                      <FileText className="w-3 h-3" />
                                      <span>PDF</span>
                                    </button>
                                  </div>
                                </td>
                              </tr>

                              {isExpanded && (
                                <tr
                                  data-no-drag-scroll="true"
                                  onMouseDown={e => e.stopPropagation()}
                                  onClick={e => e.stopPropagation()}
                                  className="bg-slate-50/95 cursor-auto select-text"
                                >
                                  <td colSpan={12} className="px-6 py-3.5 border-t border-slate-200 select-text">
                                    <div
                                      data-no-drag-scroll="true"
                                      onMouseDown={e => e.stopPropagation()}
                                      onClick={e => e.stopPropagation()}
                                      className="rounded-xl border border-slate-300 bg-white overflow-hidden shadow-xs select-text cursor-auto"
                                    >
                                      <div className="px-4 py-2.5 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-2 text-xs">
                                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-bold">
                                          <span className="font-mono text-emerald-300">
                                            {isReturn ? 'Return Slip No' : 'Gate Pass No'}: {grp.gatePassNo}
                                          </span>
                                          <span className="text-slate-400">|</span>
                                          <span className="font-mono">Date: {formatDate(grp.date)}</span>
                                          <span className="text-slate-400">|</span>
                                          <span>
                                            Party: {grp.deliveredTo || order.customerName} &minus; {order.orderNo}
                                          </span>
                                        </div>
                                        <div className="flex items-center gap-1.5">
                                          <button
                                            type="button"
                                            onClick={e => {
                                              e.stopPropagation();
                                              openGatePassSlipForRow(grp.primaryRow, grp.items);
                                            }}
                                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                                          >
                                            <Printer className="w-3 h-3" />
                                            <span>Print GP</span>
                                          </button>
                                          <button
                                            type="button"
                                            onClick={e => {
                                              e.stopPropagation();
                                              handleDownloadGatePassPdf(grp.primaryRow, grp.items);
                                            }}
                                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold cursor-pointer"
                                          >
                                            <Download className="w-3 h-3" />
                                            <span>PDF</span>
                                          </button>
                                          <button
                                            type="button"
                                            onClick={e => {
                                              e.stopPropagation();
                                              setExpandedDeliveryPassKey(null);
                                            }}
                                            className="inline-flex items-center justify-center w-7 h-7 rounded-md bg-slate-700 hover:bg-slate-600 text-white cursor-pointer"
                                            title="Close Details"
                                            aria-label="Close Details"
                                          >
                                            <X className="w-3.5 h-3.5" />
                                          </button>
                                        </div>
                                      </div>

                                      <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-700">
                                        <span>Vehicle No: <strong className="font-mono text-slate-900">{grp.primaryRow.vehicleNo || '-'}</strong></span>
                                        <span className="text-slate-300">|</span>
                                        <span>Driver Name: <strong className="text-slate-900">{grp.primaryRow.driverName || '-'}</strong></span>
                                        <span className="text-slate-300">|</span>
                                        <span>Status: <strong className={isReturn ? 'text-rose-700' : 'text-emerald-700'}>{isReturn ? 'RETURN INWARD' : 'DELIVERED'}</strong></span>
                                        <span className="text-slate-300">|</span>
                                        <span>Bill No: <strong className="font-mono text-slate-900">{grp.billNo || '-'}</strong></span>
                                        <span className="text-slate-300">|</span>
                                        <span>Bilty No: <strong className="font-mono text-slate-900">{grp.primaryRow.biltyNo || '-'}</strong></span>
                                        {grp.primaryRow.notes && (
                                          <>
                                            <span className="text-slate-300">|</span>
                                            <span>Notes: <strong className="text-slate-900">{grp.primaryRow.notes}</strong></span>
                                          </>
                                        )}
                                      </div>

                                      <table className="w-full text-left text-xs border-collapse">
                                        <thead>
                                          <tr className="bg-slate-100 border-b border-slate-200 text-slate-700 uppercase text-[10px]">
                                            <th className="py-2 px-4 w-10">#</th>
                                            <th className="py-2 px-4">Article</th>
                                            <th className="py-2 px-4">Size</th>
                                            <th className="py-2 px-4 text-right">Qty (Pairs)</th>
                                          </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100">
                                          {grp.items.map((item, idx) => (
                                            <tr key={item.id} className="hover:bg-slate-50/70">
                                              <td className="py-2 px-4 font-mono text-slate-500">{idx + 1}</td>
                                              <td className="py-2 px-4 font-bold text-slate-900">{item.article}</td>
                                              <td className="py-2 px-4 font-mono text-slate-700">{item.size}</td>
                                              <td className={`py-2 px-4 text-right font-mono font-black ${isReturn ? 'text-rose-700' : 'text-emerald-700'}`}>
                                                {Math.abs(item.qty).toLocaleString()} Pairs
                                              </td>
                                            </tr>
                                          ))}
                                          {grp.returnItems.map(ret => (
                                            <tr key={ret.id} className="bg-rose-50/60">
                                              <td className="py-2 px-4 font-mono text-rose-700">RT</td>
                                              <td className="py-2 px-4 font-bold text-rose-900">
                                                {ret.article} ({ret.returnNo || ret.gatePassNo})
                                                {ret.returnReason ? ` — ${ret.returnReason}` : ''}
                                              </td>
                                              <td className="py-2 px-4 font-mono text-rose-800">{ret.size}</td>
                                              <td className="py-2 px-4 text-right font-mono font-bold text-rose-700">
                                                {Math.abs(ret.qty).toLocaleString()} Pairs (Return)
                                              </td>
                                            </tr>
                                          ))}
                                        </tbody>
                                      </table>

                                      <div className="px-4 py-2.5 bg-emerald-50 border-t border-emerald-200 flex flex-wrap items-center justify-between gap-2 text-xs font-mono font-black text-emerald-950">
                                        <span>Total: {grp.totalQty.toLocaleString()} Pairs</span>
                                        <span className={grp.balanceRemaining > 0 ? 'text-amber-700' : grp.balanceRemaining === 0 ? 'text-emerald-700' : 'text-rose-700'}>
                                          Balance Remaining:{' '}
                                          {grp.balanceRemaining >= 0
                                            ? `${grp.balanceRemaining.toLocaleString()} Pairs`
                                            : `Extra ${Math.abs(grp.balanceRemaining).toLocaleString()} Pairs`}
                                        </span>
                                      </div>
                                    </div>
                                  </td>
                                </tr>
                              )}
                            </React.Fragment>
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
      </section>

      {/* SINGLE CONSOLIDATED GRAND TOTAL BAR — Clean White Design */}
      <div className="border-t border-b border-[#D0D0D0] bg-white px-4 sm:px-5 py-4 text-black">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <span className="text-[14px] font-bold uppercase tracking-wider text-black">GRAND TOTAL</span>
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2.5 sm:gap-4 text-[13px] font-mono font-bold text-black">
            <span className="text-black">
              Ordered: <span className="text-black font-bold">{totalOriginalPairs.toLocaleString()}</span>
            </span>
            <span className="hidden sm:inline text-slate-300">|</span>
            <span className="text-black">
              Cutting Received: <span className="text-black font-bold">{cuttingReceivedPairs.toLocaleString()}</span>
            </span>
            <span className="hidden sm:inline text-slate-300">|</span>
            <span className="text-black">
              Net Delivered: <span className="text-black font-bold">{totalDeliveredPairs.toLocaleString()}</span>
              {totalReturnInwardPairs > 0 && (
                <span className="text-rose-700 text-xs ml-1">
                  (Gross {totalGrossDeliveredPairs.toLocaleString()} &minus; Ret {totalReturnInwardPairs.toLocaleString()})
                </span>
              )}
            </span>
            <span className="hidden sm:inline text-slate-300">|</span>
            <span
              className={`font-black ${
                remainingToDeliverPairs > 0
                  ? 'text-amber-700'
                  : remainingToDeliverPairs === 0
                    ? 'text-emerald-600'
                    : 'text-red-600'
              }`}
            >
              {remainingToDeliverPairs > 0
                ? `Total Remaining To Send: ${remainingToDeliverPairs.toLocaleString()} Pairs`
                : remainingToDeliverPairs === 0
                  ? 'Remaining: 0 - Complete'
                  : `Extra Delivered: ${Math.abs(remainingToDeliverPairs).toLocaleString()} Pairs`}
            </span>
            <span className="hidden sm:inline text-slate-300">|</span>
            <span className="text-black">
              Extra Cutting: <span className="text-black font-bold">{extraCuttingPairs.toLocaleString()}</span>
            </span>
            <span className="hidden sm:inline text-slate-300">|</span>
            <span className="text-emerald-700 font-bold">
              Billed:{' '}
              <span className="text-slate-900">{orderBillSummary.billedPairs.toLocaleString()} Pairs</span>
              {orderBillSummary.billSummaries.length > 0 && (
                <span className="text-blue-700 ml-1">
                  (Bill No:{' '}
                  {orderBillSummary.billSummaries.map((bs, idx) => (
                    <React.Fragment key={bs.billId}>
                      {idx > 0 && ', '}
                      <button
                        type="button"
                        onClick={() => openOrderBillById(bs.billId)}
                        className="hover:underline cursor-pointer font-bold text-blue-700"
                      >
                        {bs.billNo}
                      </button>
                    </React.Fragment>
                  ))}
                  )
                </span>
              )}
              {orderBillSummary.cancelledBills.length > 0 && (
                <span className="ml-1.5 inline-flex items-center gap-1 text-rose-700 font-bold">
                  &bull; <span className="line-through">{orderBillSummary.cancelledBills.map(cb => cb.billNo).join(', ')}</span>
                  <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9px] font-black">
                    DELIVERY CANCELLED - GOODS NOT DELIVERED
                  </span>
                </span>
              )}
            </span>
            <span className="hidden sm:inline text-slate-300">|</span>
            <button
              type="button"
              onClick={() => {
                if (!canViewBills) {
                  showToast('Permission Denied: You do not have permission to view bills.', 'error');
                  return;
                }
                setBillModalArticleFilter(null);
                setBillModalStatusFilter('all');
                setIsOrderBillsModalOpen(true);
              }}
              className="font-bold hover:underline cursor-pointer text-left text-rose-600"
            >
              Bill Remaining:{' '}
              <span className="text-slate-900">
                {orderBillSummary.netBalanceBillPairs < 0
                  ? `0 Pairs (Extra Billed: ${Math.abs(orderBillSummary.netBalanceBillPairs).toLocaleString()})`
                  : `${orderBillSummary.netBalanceBillPairs.toLocaleString()} Pairs`}
              </span>
              {orderBillSummary.netBalanceBillPairs === 0 && (
                <span className="ml-1.5 inline-block px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-black">
                  {orderBillSummary.billedPairs > 0 ? 'All Delivered Qty Billed' : 'Fully Billed'}
                </span>
              )}
            </button>
          </div>
        </div>
      </div>

      {isAddArticleSizeOpen && (
        <div 
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsAddArticleSizeOpen(false);
          }}
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs overflow-y-auto"
        >
          <form 
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveArticleSize} 
            className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl my-auto max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-slate-900">Add Article &amp; Size</h3>
                <p className="mt-1 text-xs text-slate-500">This article and size will be saved to this order.</p>
              </div>
              <button
                type="button"
                onClick={() => setIsAddArticleSizeOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 cursor-pointer"
                title="Close / Back (Esc)"
                aria-label="Close / Back"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <label className="mt-4 block text-sm font-semibold text-slate-700">
              Article Name
              <input
                autoFocus
                required
                value={newCuttingArticle}
                onChange={event => setNewCuttingArticle(event.target.value)}
                placeholder="Enter article name"
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2"
              />
            </label>
            <label className="mt-3 block text-sm font-semibold text-slate-700">
              Size
              <input
                required
                value={newCuttingSize}
                onChange={event => setNewCuttingSize(event.target.value)}
                placeholder="Enter size"
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2"
              />
            </label>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsAddArticleSizeOpen(false)}
                disabled={isSavingArticleSize}
                className="flex items-center gap-1 rounded-xl px-4 py-2 text-sm font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Cancel / Back
              </button>
              <button
                type="submit"
                disabled={isSavingArticleSize || isSaveLocked}
                className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
              >
                {(isSavingArticleSize || isSaveLocked) ? 'Saving...' : 'Save Article & Size'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* =========================================================================
          UNIFIED GATE PASS MODAL (MULTI-ARTICLE + MULTI-SIZE SIDE-BY-SIDE)
          ========================================================================= */}
      {isDeliverModalOpen && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget && !isSavingDelivery) {
              setIsDeliverModalOpen(false);
              setEditingGatePassMeta(null);
            }
          }}
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/60 p-3 sm:p-4 backdrop-blur-xs overflow-y-auto"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveQuickDelivery}
            className="w-full max-w-4xl rounded-2xl bg-white shadow-2xl my-auto max-h-[92vh] overflow-hidden flex flex-col border border-slate-200"
          >
            <div className="flex items-start justify-between gap-3 bg-emerald-700 px-5 py-4 text-white shrink-0">
              <div>
                <h3 className="text-base font-black flex items-center gap-2">
                  <Truck className="w-5 h-5" />
                  <span>
                    {editingGatePassMeta
                      ? `Edit Gate Pass (${editingGatePassMeta.originalGatePassNo})`
                      : 'Deliver Stock & Issue Gate Pass'}
                  </span>
                </h3>
                <p className="mt-0.5 text-xs text-emerald-100">
                  {editingGatePassMeta
                    ? `Update delivery quantities or transport details on Gate Pass ${editingGatePassMeta.originalGatePassNo} (#${order.orderNo} • ${order.customerName}).`
                    : `Issue ONE Gate Pass for single or multiple Articles & Sizes together (#${order.orderNo} • ${order.customerName}).`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!isSavingDelivery) {
                    setIsDeliverModalOpen(false);
                    setEditingGatePassMeta(null);
                  }
                }}
                className="rounded-lg p-1 text-white hover:bg-white/20 cursor-pointer"
                title="Close / Back (Esc)"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-5 space-y-5 overflow-y-auto flex-1 text-xs">
              {/* Gate Pass Header (One header for all articles/sizes) */}
              <div className="grid gap-3 sm:grid-cols-4 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
                <label className="font-bold text-slate-700">
                  Gate Pass No. *
                  <input
                    required
                    readOnly={Boolean(editingGatePassMeta)}
                    value={deliveryForm.gatePassNo}
                    onChange={e => setDeliveryForm({ ...deliveryForm, gatePassNo: e.target.value })}
                    className={`mt-1 w-full rounded-xl border border-emerald-300 font-mono font-black text-emerald-800 px-3 py-2 text-xs focus:border-emerald-600 focus:outline-none ${
                      editingGatePassMeta ? 'bg-slate-100 text-slate-700' : 'bg-emerald-50/70'
                    }`}
                    placeholder="GP-001"
                  />
                </label>

                <label className="font-bold text-slate-700">
                  Delivery Date *
                  <input
                    required
                    type="date"
                    value={deliveryForm.date}
                    onChange={e => setDeliveryForm({ ...deliveryForm, date: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-mono font-bold text-slate-900 focus:border-emerald-600 focus:outline-none"
                  />
                </label>

                <label className="font-bold text-slate-700">
                  Bill / Invoice No. (Optional)
                  <input
                    value={deliveryForm.billNo}
                    onChange={e => setDeliveryForm({ ...deliveryForm, billNo: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white font-mono font-bold px-3 py-2 text-xs"
                    placeholder="Optional"
                  />
                </label>

                <label className="font-bold text-slate-700">
                  Customer &amp; Order No.
                  <input
                    readOnly
                    value={`${order.customerName} (#${order.orderNo})`}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 font-bold"
                  />
                </label>

                <label className="font-bold text-slate-700">
                  Vehicle No.
                  <input
                    value={deliveryForm.vehicleNo}
                    onChange={e => setDeliveryForm({ ...deliveryForm, vehicleNo: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-mono uppercase"
                    placeholder="LES-8921"
                  />
                </label>

                <label className="font-bold text-slate-700">
                  Driver Name
                  <input
                    value={deliveryForm.driverName}
                    onChange={e => setDeliveryForm({ ...deliveryForm, driverName: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                    placeholder="Muhammad Akram"
                  />
                </label>

                <label className="font-bold text-slate-700 sm:col-span-2">
                  Transport Receipt / Reference No.
                  <input
                    value={deliveryForm.biltyNo}
                    onChange={e => setDeliveryForm({ ...deliveryForm, biltyNo: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-mono"
                    placeholder="BL-4491"
                  />
                </label>
              </div>

              {/* Multi-Article + Multi-Size Table */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="font-black text-slate-900 text-xs uppercase tracking-wider">
                      Articles &amp; Sizes Included In This Gate Pass
                    </h4>
                    <p className="text-[11px] text-slate-500">
                      Enter delivery quantity side-by-side for any sizes of each article. Click + Add Article to include more articles on this same Gate Pass.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddGatePassArticleRow}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 text-xs font-black cursor-pointer transition shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>+ Add Article</span>
                  </button>
                </div>

                <DragScrollDiv className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-100 text-slate-700 font-black uppercase text-[10px] tracking-wider border-b border-slate-200">
                      <tr>
                        <th className="py-2.5 px-3 w-52">Article *</th>
                        <th className="py-2.5 px-3">Sizes &amp; Delivery Quantities (Pairs)</th>
                        <th className="py-2.5 px-3 text-right w-28">Row Total</th>
                        <th className="py-2.5 px-3 text-center w-12">Del</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 bg-white">
                      {gatePassRows.map((gpRow) => {
                        const artEntry = orderArticleCatalog.find(
                          a => a.article.toLowerCase() === gpRow.article.toLowerCase()
                        );
                        const sizesForArt = artEntry?.sizes && artEntry.sizes.length > 0
                          ? artEntry.sizes
                          : [{ size: 'Standard', ordered: totalOriginalPairs, delivered: totalDeliveredPairs, balance: remainingToDeliverPairs }];
                        const rowTotal = Object.values(gpRow.sizeQtys).reduce(
                          (sum, val) => sum + Math.max(0, Math.round(Number(val) || 0)),
                          0
                        );

                        return (
                          <tr key={gpRow.rowId} className="align-top hover:bg-slate-50/50">
                            <td className="py-3 px-3">
                              <select
                                required
                                value={gpRow.article}
                                onChange={e => handleChangeGatePassRowArticle(gpRow.rowId, e.target.value)}
                                className="w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs font-black text-slate-900 bg-white focus:border-emerald-600 focus:outline-none"
                              >
                                {orderArticleCatalog.length > 0 ? (
                                  orderArticleCatalog.map(artOpt => (
                                    <option key={artOpt.article} value={artOpt.article}>
                                      {artOpt.article}
                                    </option>
                                  ))
                                ) : (
                                  <option value={gpRow.article || '1202'}>{gpRow.article || '1202'}</option>
                                )}
                              </select>
                            </td>
                            <td className="py-3 px-3">
                              <div className="flex flex-wrap gap-2">
                                {sizesForArt.map(szMeta => {
                                  const rawVal = gpRow.sizeQtys[szMeta.size] ?? '';
                                  const entered = Math.round(Number(rawVal) || 0);
                                  const remBal = Math.max(0, szMeta.balance);
                                  const overBal = entered > remBal;
                                  return (
                                    <div
                                      key={szMeta.size}
                                      className={`rounded-xl border px-2.5 py-2 min-w-[115px] ${
                                        overBal
                                          ? 'border-amber-400 bg-amber-50'
                                          : entered > 0
                                            ? 'border-emerald-300 bg-emerald-50/70'
                                            : 'border-slate-200 bg-slate-50/70'
                                      }`}
                                    >
                                      <div className="flex items-center justify-between gap-2 text-[10px] font-bold">
                                        <span className="font-mono text-slate-900">Size {szMeta.size}</span>
                                        <span className={`font-mono ${szMeta.balance < 0 ? 'text-amber-700' : 'text-blue-700'}`}>
                                          Bal: {szMeta.balance.toLocaleString()}
                                        </span>
                                      </div>
                                      <input
                                        type="number"
                                        min="0"
                                        value={rawVal}
                                        onFocus={e => e.target.select()}
                                        onChange={e => handleChangeGatePassSizeQty(gpRow.rowId, szMeta.size, e.target.value)}
                                        placeholder="Qty"
                                        className={`mt-1 w-full rounded-lg border px-2 py-1 text-right font-mono font-black text-xs focus:outline-none ${
                                          overBal
                                            ? 'border-amber-500 bg-white text-amber-800'
                                            : 'border-slate-300 bg-white text-emerald-800 focus:border-emerald-600'
                                        }`}
                                      />
                                      {overBal && (
                                        <span className="block text-[9px] font-bold text-amber-700 mt-0.5">
                                          Extra: +{(entered - remBal).toLocaleString()}
                                        </span>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            </td>
                            <td className="py-3 px-3 text-right font-mono font-black text-emerald-700 text-sm whitespace-nowrap">
                              {rowTotal.toLocaleString()} <span className="text-[10px] font-normal text-slate-400 block">Pairs</span>
                            </td>
                            <td className="py-3 px-3 text-center">
                              {gatePassRows.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveGatePassArticleRow(gpRow.rowId)}
                                  className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 cursor-pointer"
                                  title="Remove Article Row"
                                >
                                  <X className="w-4 h-4" />
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </DragScrollDiv>
              </div>

              {/* Grand Total Summary (NO Rate, NO Price, NO Amount) */}
              {(() => {
                const grandTotalPairs = gatePassRows.reduce(
                  (sum, row) =>
                    sum +
                    Object.values(row.sizeQtys).reduce(
                      (rSum, val) => rSum + Math.max(0, Math.round(Number(val) || 0)),
                      0
                    ),
                  0
                );
                const remAfter = remainingToDeliverPairs - grandTotalPairs;
                return (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 block">
                        Grand Total This Gate Pass
                      </span>
                      <span className="font-mono font-black text-emerald-900 text-base">
                        {grandTotalPairs.toLocaleString()} Pairs
                      </span>
                      <span className="text-slate-600 ml-2 text-[11px]">
                        across {gatePassRows.length} Article{gatePassRows.length > 1 ? 's' : ''}
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                        {remAfter < 0 ? 'Extra Delivered After This' : 'Order Remaining After Delivery'}
                      </span>
                      <span className={`font-mono font-black text-sm ${remAfter < 0 ? 'text-amber-700' : 'text-blue-800'}`}>
                        {remAfter < 0
                          ? `Extra Delivered: ${Math.abs(remAfter).toLocaleString()} Pairs`
                          : `${remAfter.toLocaleString()} Pairs`}
                      </span>
                    </div>
                  </div>
                );
              })()}
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setIsDeliverModalOpen(false);
                  setEditingGatePassMeta(null);
                }}
                disabled={isSavingDelivery}
                className="flex items-center gap-1 rounded-xl px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-200 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Cancel / Back</span>
              </button>
              <button
                type="submit"
                disabled={isSavingDelivery || isSaveLocked}
                className="rounded-xl bg-emerald-600 hover:bg-emerald-700 px-5 py-2 text-xs font-black text-white disabled:opacity-60 cursor-pointer flex items-center gap-1.5 shadow-sm"
              >
                {(isSavingDelivery || isSaveLocked) ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Saving...</span>
                  </>
                ) : (
                  <>
                    <Truck className="w-3.5 h-3.5" />
                    <span>{editingGatePassMeta ? 'Update Gate Pass' : 'Save & Issue Gate Pass'}</span>
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* =========================================================================
          RETURN INWARD MODAL (PURE ENGLISH — GOODS RETURNED BY CUSTOMER)
          ========================================================================= */}
      {isReturnModalOpen && (
        <div
          onClick={e => {
            if (e.target === e.currentTarget && !isSavingReturn) {
              setIsReturnModalOpen(false);
              setEditingReturnMeta(null);
            }
          }}
          className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-900/60 p-3 sm:p-4 backdrop-blur-xs overflow-y-auto"
        >
          <form
            onClick={e => e.stopPropagation()}
            onSubmit={handleSaveReturnInward}
            className="w-full max-w-4xl rounded-2xl bg-white shadow-2xl my-auto max-h-[92vh] overflow-hidden flex flex-col border border-rose-200"
          >
            <div className="flex items-start justify-between gap-3 bg-rose-600 px-5 py-4 text-white shrink-0">
              <div>
                <h3 className="text-base font-black flex items-center gap-2">
                  <RotateCcw className="w-5 h-5" />
                  <span>
                    {editingReturnMeta
                      ? `Edit Return Inward (${editingReturnMeta.originalReturnNo})`
                      : 'Return Inward Entry - Goods Returned'}
                  </span>
                </h3>
                <p className="mt-0.5 text-xs text-rose-100">
                  Record customer returned goods (#{order.orderNo} &bull; {order.customerName}). Stock and Order Remaining Balance adjust automatically.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!isSavingReturn) {
                    setIsReturnModalOpen(false);
                    setEditingReturnMeta(null);
                  }
                }}
                className="rounded-lg p-1 text-white hover:bg-white/20 cursor-pointer"
                title="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-5 space-y-5 overflow-y-auto flex-1 text-xs">
              <div className="grid gap-3 sm:grid-cols-4 bg-rose-50/60 p-3.5 rounded-xl border border-rose-200">
                <label className="font-bold text-slate-700">
                  Return No. *
                  <input
                    required
                    readOnly={Boolean(editingReturnMeta)}
                    value={returnForm.returnNo}
                    onChange={e => setReturnForm({ ...returnForm, returnNo: e.target.value })}
                    className={`mt-1 w-full rounded-xl border border-rose-300 font-mono font-black text-rose-800 px-3 py-2 text-xs focus:border-rose-600 focus:outline-none ${
                      editingReturnMeta ? 'bg-slate-100 text-slate-700' : 'bg-white'
                    }`}
                    placeholder="RT-01"
                  />
                </label>

                <label className="font-bold text-slate-700">
                  Return Date *
                  <input
                    required
                    type="date"
                    value={returnForm.date}
                    onChange={e => setReturnForm({ ...returnForm, date: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-mono font-bold text-slate-900 focus:border-rose-600 focus:outline-none"
                  />
                </label>

                <label className="font-bold text-slate-700">
                  Return Reason *
                  <select
                    value={returnForm.reason}
                    onChange={e => setReturnForm({ ...returnForm, reason: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-900 focus:border-rose-600 focus:outline-none"
                  >
                    <option value="Defective / Rejected">Defective / Rejected</option>
                    <option value="Wrong Size">Wrong Size</option>
                    <option value="Excess Sent">Excess Sent</option>
                    <option value="Customer Cancelled">Customer Cancelled</option>
                    <option value="Other">Other</option>
                  </select>
                </label>

                <label className="font-bold text-slate-700">
                  Customer &amp; Order No.
                  <input
                    readOnly
                    value={`${order.customerName} (#${order.orderNo})`}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 font-bold"
                  />
                </label>

                <label className="font-bold text-slate-700">
                  Vehicle No. (Optional)
                  <input
                    value={returnForm.vehicleNo}
                    onChange={e => setReturnForm({ ...returnForm, vehicleNo: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-mono uppercase"
                    placeholder="Optional"
                  />
                </label>

                <label className="font-bold text-slate-700">
                  Driver Name (Optional)
                  <input
                    value={returnForm.driverName}
                    onChange={e => setReturnForm({ ...returnForm, driverName: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                    placeholder="Optional"
                  />
                </label>

                <label className="font-bold text-slate-700 sm:col-span-2">
                  Return Note (Optional)
                  <input
                    value={returnForm.note}
                    onChange={e => setReturnForm({ ...returnForm, note: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                    placeholder="Inspection remarks or condition note..."
                  />
                </label>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="font-black text-slate-900 text-xs uppercase tracking-wider">
                      Returned Articles &amp; Sizes
                    </h4>
                    <p className="text-[11px] text-slate-500">
                      Enter returned quantities for each article size.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddReturnArticleRow}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-300 text-xs font-black cursor-pointer transition shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>+ Add Article</span>
                  </button>
                </div>

                <DragScrollDiv className="overflow-x-auto rounded-xl border border-rose-200">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-rose-50 text-rose-950 font-black uppercase text-[10px] tracking-wider border-b border-rose-200">
                      <tr>
                        <th className="py-2.5 px-3 w-52">Article *</th>
                        <th className="py-2.5 px-3">Sizes &amp; Returned Quantities (Pairs)</th>
                        <th className="py-2.5 px-3 text-right w-28">Row Total</th>
                        <th className="py-2.5 px-3 text-center w-12">Del</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 bg-white">
                      {returnRows.map(rRow => {
                        const artEntry = orderArticleCatalog.find(
                          a => a.article.toLowerCase() === rRow.article.toLowerCase()
                        );
                        const sizesForArt = artEntry?.sizes && artEntry.sizes.length > 0
                          ? artEntry.sizes
                          : [{ size: 'Standard', ordered: totalOriginalPairs, delivered: totalDeliveredPairs, balance: remainingToDeliverPairs }];
                        const rowTotal = Object.values(rRow.sizeQtys).reduce(
                          (sum, val) => sum + Math.max(0, Math.round(Number(val) || 0)),
                          0
                        );

                        return (
                          <tr key={rRow.rowId} className="align-top hover:bg-rose-50/30">
                            <td className="py-3 px-3">
                              <select
                                required
                                value={rRow.article}
                                onChange={e => handleChangeReturnRowArticle(rRow.rowId, e.target.value)}
                                className="w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs font-black text-slate-900 bg-white focus:border-rose-600 focus:outline-none"
                              >
                                {orderArticleCatalog.length > 0 ? (
                                  orderArticleCatalog.map(artOpt => (
                                    <option key={artOpt.article} value={artOpt.article}>
                                      {artOpt.article}
                                    </option>
                                  ))
                                ) : (
                                  <option value={rRow.article || 'Standard'}>{rRow.article || 'Standard'}</option>
                                )}
                              </select>
                            </td>
                            <td className="py-3 px-3">
                              <div className="flex flex-wrap gap-2">
                                {sizesForArt.map(szMeta => {
                                  const rawVal = rRow.sizeQtys[szMeta.size] ?? '';
                                  const entered = Math.round(Number(rawVal) || 0);
                                  return (
                                    <div
                                      key={szMeta.size}
                                      className={`rounded-xl border px-2.5 py-2 min-w-[115px] ${
                                        entered > 0
                                          ? 'border-rose-400 bg-rose-50/70'
                                          : 'border-slate-200 bg-slate-50/70'
                                      }`}
                                    >
                                      <div className="flex items-center justify-between gap-2 text-[10px] font-bold">
                                        <span className="font-mono text-slate-900">Size {szMeta.size}</span>
                                        <span className="font-mono text-slate-600">
                                          Del: {szMeta.delivered.toLocaleString()}
                                        </span>
                                      </div>
                                      <input
                                        type="number"
                                        min="0"
                                        value={rawVal}
                                        onFocus={e => e.target.select()}
                                        onChange={e => handleChangeReturnSizeQty(rRow.rowId, szMeta.size, e.target.value)}
                                        placeholder="Qty"
                                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-right font-mono font-black text-xs text-rose-800 focus:border-rose-600 focus:outline-none"
                                      />
                                    </div>
                                  );
                                })}
                              </div>
                            </td>
                            <td className="py-3 px-3 text-right font-mono font-black text-rose-700 text-sm whitespace-nowrap">
                              {rowTotal.toLocaleString()} <span className="text-[10px] font-normal text-slate-400 block">Pairs</span>
                            </td>
                            <td className="py-3 px-3 text-center">
                              {returnRows.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveReturnArticleRow(rRow.rowId)}
                                  className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 cursor-pointer"
                                  title="Remove Article Row"
                                >
                                  <X className="w-4 h-4" />
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </DragScrollDiv>
              </div>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setIsReturnModalOpen(false);
                  setEditingReturnMeta(null);
                }}
                disabled={isSavingReturn}
                className="flex items-center gap-1 rounded-xl px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-200 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Cancel</span>
              </button>
              <button
                type="submit"
                disabled={isSavingReturn || isSaveLocked}
                className="rounded-xl bg-rose-600 hover:bg-rose-700 px-5 py-2 text-xs font-black text-white disabled:opacity-60 cursor-pointer flex items-center gap-1.5 shadow-sm"
              >
                {(isSavingReturn || isSaveLocked) ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Saving...</span>
                  </>
                ) : (
                  <>
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>{editingReturnMeta ? 'Update Return Inward' : 'Save Return Inward'}</span>
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* =========================================================================
          DELIVERY SUCCESS POPUP MODAL (Auto back to Delivery List)
          ========================================================================= */}
      {deliverySuccessModal && deliverySuccessModal.isOpen && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl border border-emerald-100 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-emerald-100 text-emerald-600 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900">Delivery Saved Successfully</h3>
                <p className="text-xs text-slate-500">Gate Pass &amp; stock balance updated</p>
              </div>
            </div>

            <div className="mt-4 rounded-xl bg-slate-50 p-3.5 border border-slate-200 text-xs space-y-2">
              <div className="flex justify-between">
                <span className="text-slate-500 font-medium">Gate Pass No:</span>
                <span className="font-mono font-bold text-slate-900">{deliverySuccessModal.gatePassNo}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 font-medium">Customer:</span>
                <span className="font-bold text-slate-900">{deliverySuccessModal.customerName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 font-medium">Articles &amp; Sizes:</span>
                <span className="font-bold text-slate-900 text-right max-w-[230px]">{deliverySuccessModal.article} &bull; {deliverySuccessModal.size}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 font-medium">Delivered Quantity:</span>
                <span className="font-mono font-black text-emerald-700">{deliverySuccessModal.qty.toLocaleString()} Pairs</span>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-1.5">
                <span className="text-slate-500 font-medium">Order Remaining:</span>
                <span className="font-mono font-bold text-blue-700">{deliverySuccessModal.remainingAfter.toLocaleString()} Pairs</span>
              </div>
            </div>

            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={handleAcknowledgeDeliverySuccess}
                className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-md transition cursor-pointer flex items-center justify-center gap-2"
              >
                <span>OK — View Delivery List</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          EDIT DELIVERY / GATE PASS MODAL
          ========================================================================= */}
      {editingDelivery && (
        <div 
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditingDelivery(null);
          }}
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs overflow-y-auto"
        >
          <form 
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveDeliveryUpdate} 
            className="w-full max-w-lg rounded-2xl bg-white p-5 sm:p-6 shadow-2xl my-auto max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                  <Pencil className="w-4 h-4 text-blue-600" />
                  <span>Edit Delivery &amp; Gate Pass</span>
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Update delivery details for Order #{order.orderNo}. Empty fields will be saved as empty.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingDelivery(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 cursor-pointer"
                title="Close / Back (Esc)"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="text-xs font-bold text-slate-700">
                Gate Pass No. *
                <input
                  required
                  value={editDeliveryForm.gatePassNo}
                  onChange={e => setEditDeliveryForm({ ...editDeliveryForm, gatePassNo: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-300 font-mono font-bold text-emerald-700 px-3 py-2 text-xs bg-emerald-50/50"
                />
              </label>

              <label className="text-xs font-bold text-slate-700">
                Bill / Invoice No. *
                <input
                  required
                  value={editDeliveryForm.billNo}
                  onChange={e => setEditDeliveryForm({ ...editDeliveryForm, billNo: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-300 font-mono font-bold px-3 py-2 text-xs"
                />
              </label>

              <label className="text-xs font-bold text-slate-700">
                Delivery Date *
                <input
                  required
                  type="date"
                  value={editDeliveryForm.date}
                  onChange={e => setEditDeliveryForm({ ...editDeliveryForm, date: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono"
                />
              </label>

              <label className="text-xs font-bold text-slate-700">
                Article *
                <input
                  required
                  value={editDeliveryForm.article}
                  onChange={e => setEditDeliveryForm({ ...editDeliveryForm, article: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
                />
              </label>

              <label className="text-xs font-bold text-slate-700">
                Size *
                <input
                  required
                  value={editDeliveryForm.size}
                  onChange={e => setEditDeliveryForm({ ...editDeliveryForm, size: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono"
                />
              </label>

              <label className="text-xs font-bold text-slate-700">
                Quantity Delivered (Pairs) *
                <input
                  required
                  type="number"
                  min="1"
                  placeholder="Pairs"
                  value={editDeliveryForm.qty}
                  onFocus={e => e.target.select()}
                  onChange={e => setEditDeliveryForm({ ...editDeliveryForm, qty: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono font-bold text-emerald-700"
                />
              </label>

              <label className="text-xs font-bold text-slate-700">
                Vehicle No.
                <input
                  value={editDeliveryForm.vehicleNo}
                  onChange={e => setEditDeliveryForm({ ...editDeliveryForm, vehicleNo: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono uppercase"
                  placeholder="Optional vehicle number"
                />
              </label>

              <label className="text-xs font-bold text-slate-700">
                Driver Name
                <input
                  value={editDeliveryForm.driverName}
                  onChange={e => setEditDeliveryForm({ ...editDeliveryForm, driverName: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  placeholder="Optional driver name"
                />
              </label>

              <label className="text-xs font-bold text-slate-700 sm:col-span-2">
                Transport Receipt / Reference No.
                <input
                  value={editDeliveryForm.biltyNo}
                  onChange={e => setEditDeliveryForm({ ...editDeliveryForm, biltyNo: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono"
                  placeholder="Optional transport receipt number"
                />
              </label>
            </div>

            <div className="mt-6 flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => setEditingDelivery(null)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 transition cursor-pointer"
              >
                Cancel / Back
              </button>
              <button
                type="submit"
                disabled={isUpdatingDelivery || isSaveLocked}
                className="px-5 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-md shadow-blue-600/20 transition active:scale-95 disabled:opacity-50 cursor-pointer"
              >
                {(isUpdatingDelivery || isSaveLocked) ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* =========================================================================
          GATE PASS PRINT SLIP MODAL (Exact layout as shown in reference video)
          ========================================================================= */}
      {selectedGatePass && (
        <div 
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedGatePass(null);
          }}
          className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/70 p-4 backdrop-blur-xs overflow-y-auto"
        >
          <div 
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl rounded-2xl bg-white shadow-2xl my-auto overflow-hidden flex flex-col print:m-0 print:w-full print:shadow-none"
          >
            {/* Modal Actions Bar (hidden when printing) */}
            <div className="flex items-center justify-between bg-slate-900 px-5 py-3 text-white shrink-0 print:hidden">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-emerald-400" />
                <span className="font-mono font-bold text-sm">Gate Pass #{selectedGatePass.gatePassNo}</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleDownloadGatePassPdf(selectedGatePass)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-xs font-bold text-white cursor-pointer transition active:scale-95"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>PDF Slip</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-xs font-bold text-white cursor-pointer transition active:scale-95"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print Gate Pass Slip</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedGatePass(null)}
                  className="rounded-lg p-1 text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
                  title="Close (Esc)"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            {/* Printable Gate Pass / Return Inward Slip Content */}
            <div className="p-6 sm:p-8 bg-white print:p-6" id="gate-pass-print-slip">
              {(() => {
                const isReturnSlip = selectedGatePass.entryType === 'return_inward';
                return (
                  <>
                    {/* Company Header */}
                    <div className={`text-center border-b-2 pb-4 ${isReturnSlip ? 'border-rose-700' : 'border-slate-900'}`}>
                      <h1 className="text-2xl font-black text-slate-900 uppercase tracking-wider">
                        {settings.factoryName || 'GLOVE FACTORY ERP'}
                      </h1>
                      <p className="text-xs text-slate-600 mt-0.5">
                        Manufacturers &amp; Exporters of High Quality Leather Gloves
                      </p>
                      <div
                        className={`inline-block mt-2 px-4 py-1 rounded-md text-white font-black text-xs uppercase tracking-widest ${
                          isReturnSlip ? 'bg-rose-600' : 'bg-slate-900'
                        }`}
                      >
                        {isReturnSlip ? 'INWARD RETURN GATE PASS - Goods Returned' : 'OUTWARD GATE PASS'}
                      </div>
                    </div>

                    {/* Meta Grid */}
                    <div
                      className={`grid grid-cols-2 gap-4 mt-6 text-xs border rounded-xl p-4 ${
                        isReturnSlip ? 'border-rose-300 bg-rose-50/40' : 'border-slate-300 bg-slate-50/50'
                      }`}
                    >
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                          {isReturnSlip ? 'Return Slip Number' : 'Gate Pass Number'}
                        </span>
                        <span className={`text-lg font-black font-mono ${isReturnSlip ? 'text-rose-700' : 'text-emerald-700'}`}>
                          {selectedGatePass.gatePassNo}
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                          {isReturnSlip ? 'Date Returned' : 'Date of Outward'}
                        </span>
                        <span className="text-sm font-black font-mono text-slate-900">{formatDate(selectedGatePass.date)}</span>
                      </div>
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Customer / Party Name</span>
                        <span className="text-sm font-black text-slate-900">{selectedGatePass.deliveredTo || order.customerName}</span>
                      </div>
                      <div className="text-right">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                          {isReturnSlip ? 'Return Reason' : 'Delivery / Bill No.'}
                        </span>
                        <span className={`text-sm font-black font-mono ${isReturnSlip ? 'text-rose-700' : 'text-blue-700'}`}>
                          {isReturnSlip ? selectedGatePass.returnReason || 'Goods Returned' : selectedGatePass.billNo}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Customer Order Reference</span>
                        <span className="text-xs font-mono font-bold text-slate-800">#{order.orderNo}</span>
                      </div>
                      <div className="text-right">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                          {isReturnSlip ? 'Return Note' : 'Transport Receipt / Reference No.'}
                        </span>
                        <span className="text-xs font-mono font-bold text-slate-800">
                          {isReturnSlip ? selectedGatePass.returnNote || '-' : selectedGatePass.biltyNo || '-'}
                        </span>
                      </div>
                    </div>

                    {/* Items Table */}
                    <div className={`mt-5 border rounded-xl overflow-hidden ${isReturnSlip ? 'border-rose-700' : 'border-slate-900'}`}>
                      <table className="w-full text-left text-xs border-collapse">
                        <thead>
                          <tr className={`${isReturnSlip ? 'bg-rose-700' : 'bg-slate-900'} text-white font-bold text-[10px] uppercase tracking-wider`}>
                            <th className="py-2.5 px-3">#</th>
                            <th className="py-2.5 px-3">Article Description</th>
                            <th className="py-2.5 px-3">Size</th>
                            <th className="py-2.5 px-3 text-right">Quantity (Pairs)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 font-medium">
                          {selectedGatePass.bulkItems && selectedGatePass.bulkItems.length > 0 ? (
                            selectedGatePass.bulkItems.map((bItem, bIdx) => (
                              <tr key={bItem.id || bIdx}>
                                <td className="py-3 px-3 font-mono text-slate-400">{bIdx + 1}</td>
                                <td className="py-3 px-3 font-bold text-slate-900">{bItem.article}</td>
                                <td className="py-3 px-3 font-mono">{bItem.size}</td>
                                <td className="py-3 px-3 text-right font-mono font-black text-slate-900 text-sm">
                                  {bItem.qty.toLocaleString()} Pairs
                                </td>
                              </tr>
                            ))
                          ) : (
                            <tr>
                              <td className="py-3 px-3 font-mono text-slate-400">1</td>
                              <td className="py-3 px-3 font-bold text-slate-900">{selectedGatePass.article}</td>
                              <td className="py-3 px-3 font-mono">{selectedGatePass.size}</td>
                              <td className="py-3 px-3 text-right font-mono font-black text-slate-900 text-sm">
                                {selectedGatePass.qty.toLocaleString()} Pairs
                              </td>
                            </tr>
                          )}
                        </tbody>
                        <tfoot>
                          <tr className={`font-black border-t-2 ${isReturnSlip ? 'bg-rose-50 border-rose-700' : 'bg-slate-100 border-slate-900'}`}>
                            <td colSpan={3} className="py-2.5 px-3 uppercase text-[10px] tracking-wider text-right">
                              {isReturnSlip ? 'Total Quantity Returned:' : 'Total Quantity Dispatched:'}
                            </td>
                            <td className={`py-2.5 px-3 text-right font-mono text-sm ${isReturnSlip ? 'text-rose-800' : 'text-emerald-800'}`}>
                              {selectedGatePass.qty.toLocaleString()} Pairs
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>

                    {/* Transport & Vehicle Details */}
                    <div className="mt-5 grid grid-cols-2 gap-4 border border-slate-200 rounded-xl p-3 text-xs bg-slate-50/50">
                      <div>
                        <span className="text-[10px] font-bold uppercase text-slate-400 block">Vehicle / Truck No.</span>
                        <span className="font-mono font-bold text-slate-900 uppercase">{selectedGatePass.vehicleNo || '—'}</span>
                      </div>
                      <div>
                        <span className="text-[10px] font-bold uppercase text-slate-400 block">Driver Name</span>
                        <span className="font-bold text-slate-900">{selectedGatePass.driverName || '—'}</span>
                      </div>
                    </div>

                    {/* Signature Blocks */}
                    <div className="mt-10 pt-6 grid grid-cols-3 gap-6 text-center text-xs text-slate-700">
                      <div>
                        <div className="border-t border-slate-900 pt-1 font-bold">
                          {isReturnSlip ? 'Returned By / Customer Rep' : 'Prepared By / Store Incharge'}
                        </div>
                        <span className="text-[10px] text-slate-400 block mt-0.5">
                          {isReturnSlip ? 'Return Handover' : 'Factory Store'}
                        </span>
                      </div>
                      <div>
                        <div className="border-t border-slate-900 pt-1 font-bold">
                          {isReturnSlip ? 'Checked By / QC Inspector' : 'Driver / Carrier Signature'}
                        </div>
                        <span className="text-[10px] text-slate-400 block mt-0.5">
                          {isReturnSlip ? 'Inspection Verification' : 'Goods Received in Good Condition'}
                        </span>
                      </div>
                      <div>
                        <div className="border-t border-slate-900 pt-1 font-bold">
                          {isReturnSlip ? 'Received By Store Incharge' : 'Gate Security Incharge'}
                        </div>
                        <span className="text-[10px] text-slate-400 block mt-0.5">
                          {isReturnSlip ? 'Inward Stock Entry' : 'Outward Verification'}
                        </span>
                      </div>
                    </div>
                  </>
                );
              })()}
            </div>

            {/* Modal Bottom Footer (hidden on print) */}
            <div className="p-4 border-t border-slate-200 bg-slate-50 flex justify-between items-center shrink-0 print:hidden">
              <span className="text-xs text-slate-500 font-mono">
                Order #{order.orderNo} &bull; Linked with {selectedGatePass.billNo}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedGatePass(null)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200 cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadGatePassPdf(selectedGatePass)}
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer shadow-sm"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>PDF Slip</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer shadow-sm"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print Slip</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {selectedCutterHistory && (
        <div 
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedCutterHistory(null);
          }}
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs overflow-y-auto"
        >
          <div 
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-2xl my-auto max-h-[92vh] flex flex-col"
          >
            <div className="flex items-start justify-between gap-4 bg-blue-700 px-5 py-4 text-white shrink-0">
              <div>
                <h3 className="font-bold">{selectedCutterHistory.cutterName} — Cutting History</h3>
                <p className="mt-1 text-xs text-blue-100">
                  Article: {selectedCutterHistory.article} · Size: {selectedCutterHistory.size}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCutterHistory(null)}
                className="rounded-lg p-1 hover:bg-white/15 cursor-pointer"
                title="Close / Back (Esc)"
                aria-label="Close / Back"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 space-y-2 overflow-y-auto p-4">
              {selectedCutterHistory.rows.map(row => (
                <div key={row.id} className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 p-3 text-sm">
                  <div>
                    <div className="font-semibold text-slate-800">{formatDate(row.date)}</div>
                    <div className="mt-1 text-xs text-slate-500">{row.status}</div>
                  </div>
                  <div className="text-right">
                    <div className="font-mono font-bold text-slate-900">{row.qty.toLocaleString()} Pairs</div>
                  </div>
                </div>
              ))}
              <div className="rounded-lg bg-blue-50 p-3 text-right text-sm font-black text-blue-900">
                Received: {selectedCutterHistory.rows.reduce((sum, row) => sum + (row.type === 'RECEIVE' ? row.qty : 0), 0).toLocaleString()} Pairs
              </div>
            </div>
            <div className="p-3 border-t border-slate-200 flex justify-end shrink-0">
              <button
                type="button"
                onClick={() => setSelectedCutterHistory(null)}
                className="flex items-center gap-1 rounded-xl px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Close / Back
              </button>
            </div>
          </div>
        </div>
      )}
      {/* =========================================================================
          PDF SECTION SELECTION POPUP MODAL
          ========================================================================= */}
      {isPdfSelectModalOpen && (
        <div
          onClick={e => {
            if (e.target === e.currentTarget) setIsPdfSelectModalOpen(false);
          }}
          className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs overflow-y-auto"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="w-full max-w-xl rounded-2xl bg-white shadow-2xl my-auto overflow-hidden border border-slate-200"
          >
            <div className="px-5 py-4 bg-indigo-700 text-white flex items-center justify-between">
              <div>
                <h3 className="font-black text-sm sm:text-base flex items-center gap-2">
                  <Download className="w-4 h-4" />
                  <span>Select PDF Sections to Export / Print</span>
                </h3>
                <p className="text-[11px] text-indigo-100 mt-0.5">
                  Order #{order.orderNo} &mdash; {order.customerName} &bull; Select one or multiple options
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsPdfSelectModalOpen(false)}
                className="p-1 rounded-lg hover:bg-white/15 text-white cursor-pointer"
                title="Close (Esc)"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-2.5 text-xs">
              {(
                [
                  {
                    key: 'full_order',
                    label: '1. Full Order PDF - Complete Order (Original Order + Summary + Cutting + Stitching + Delivery)'
                  },
                  {
                    key: 'order_status',
                    label: '2. Order Status PDF - Ordered, Cutting Received, Delivered & Remaining To Send (Urgent Box)'
                  },
                  {
                    key: 'original_order',
                    label: '3. Original Customer Order PDF - Only Section B - Original Customer Order (Article, Size, Ordered Qty)'
                  },
                  {
                    key: 'summary',
                    label: '4. Summary PDF - Only Order Summary (Ordered, Cutting Received, Delivered, Extra Cutting)'
                  },
                  {
                    key: 'cutting_detail',
                    label: '5. Cutting Detail PDF - Only Cutting History (Work Batches Issued & Received, Cutting Status)'
                  },
                  {
                    key: 'delivery_detail',
                    label: '6. Delivery History PDF - All Gate Passes Date Wise'
                  },
                  {
                    key: 'order_history',
                    label: '7. Order History PDF - Only Section C - Order History'
                  }
                ] as Array<{ key: OrderPdfSectionKey; label: string }>
              ).map(opt => {
                const checked = selectedPdfSections.includes(opt.key);
                return (
                  <label
                    key={opt.key}
                    className={`flex items-start gap-3 p-3.5 rounded-xl border cursor-pointer transition ${
                      checked
                        ? 'border-indigo-500 bg-indigo-50/70 text-indigo-950'
                        : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-800'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => handleTogglePdfSection(opt.key)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                    />
                    <span className="font-semibold leading-relaxed">{opt.label}</span>
                  </label>
                );
              })}

              <div className="pt-2 flex items-center justify-between text-[11px] text-slate-500">
                <span>Each selected section starts on a new A4 page with signature footer.</span>
                <button
                  type="button"
                  onClick={() =>
                    setSelectedPdfSections(
                      selectedPdfSections.length === 7
                        ? []
                        : ['full_order', 'order_status', 'original_order', 'summary', 'cutting_detail', 'delivery_detail', 'order_history']
                    )
                  }
                  className="font-bold text-indigo-600 hover:underline cursor-pointer"
                >
                  {selectedPdfSections.length === 7 ? 'Clear All' : 'Select All'}
                </button>
              </div>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsPdfSelectModalOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200 transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleGenerateOrderPdf()}
                disabled={selectedPdfSections.length === 0}
                className="px-5 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white shadow-sm transition cursor-pointer flex items-center gap-1.5"
              >
                <FileText className="w-4 h-4" />
                <span>Generate PDF</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          READ-ONLY REVIEW ORDER MODAL (ORIGINAL CUSTOMER ORDER - CLEAN PO VIEW)
          ========================================================================= */}
      {isReviewOrderOpen && (
        <div
          onClick={e => {
            if (e.target === e.currentTarget) setIsReviewOrderOpen(false);
          }}
          className="fixed inset-0 z-[85] flex items-center justify-center bg-slate-900/65 p-3 sm:p-5 backdrop-blur-xs overflow-y-auto"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="w-full max-w-3xl rounded-2xl bg-white shadow-2xl overflow-hidden border border-slate-200 my-auto max-h-[92vh] flex flex-col"
          >
            <div className="px-5 py-4 bg-blue-700 text-white flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5">
                <Eye className="w-5 h-5 text-blue-100 shrink-0" />
                <div>
                  <h3 className="font-black text-base leading-tight">
                    Original Customer Order - Review
                  </h3>
                  <p className="text-[11px] text-blue-100 mt-0.5">
                    Clean Read-Only Purchase Order Specification &bull; #{order.orderNo}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsReviewOrderOpen(false);
                    handleGenerateOrderPdf(['review_order']);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white text-blue-800 hover:bg-blue-50 text-xs font-bold shadow-xs cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print / PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsReviewOrderOpen(false)}
                  className="p-1.5 rounded-lg text-white hover:bg-white/20 cursor-pointer"
                  title="Close (Esc)"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-5 overflow-y-auto flex-1 space-y-5 bg-white">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 rounded-xl bg-blue-50/70 border border-blue-100 text-xs">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">Order No</span>
                  <span className="font-mono font-black text-blue-800 text-sm mt-0.5 block">#{order.orderNo}</span>
                  {order.poNo && (
                    <span className="font-mono font-bold text-indigo-700 text-[11px] mt-0.5 block">
                      PO No: {order.poNo}
                    </span>
                  )}
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">Customer</span>
                  <span className="font-bold text-slate-900 text-sm mt-0.5 block">{order.customerName}</span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">Order Date</span>
                  <span className="font-bold text-slate-800 mt-0.5 block">{formatDate(order.orderDate)}</span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">Delivery Date</span>
                  <span className="font-bold text-blue-700 mt-0.5 block">{formatDate(order.deliveryDate)}</span>
                </div>
              </div>

              <div className="space-y-4">
                {validOrderItems.map((item, idx) => {
                  const itemArticle = item.title || item.gloveType || item.article || 'Unspecified Article';
                  const origQty = Number(item.originalQty) || Number(item.totalPairs) || Number(item.qty) || 0;
                  let sizeRows: { size: string; quantity: number }[] = [];
                  if (item.customSizes && item.customSizes.length > 0) {
                    sizeRows = item.customSizes
                      .filter(cs => Number(cs.quantity) > 0 || (cs.size && cs.size.trim().length > 0))
                      .map(cs => ({ size: cs.size || 'Standard', quantity: Number(cs.quantity || 0) }));
                  } else if (item.size) {
                    sizeRows = [{ size: item.size, quantity: origQty }];
                  } else {
                    const sz = Object.entries(item.sizes || {}).filter(([, q]) => Number(q) > 0);
                    sizeRows = sz.length
                      ? sz.map(([s, q]) => ({ size: s.toUpperCase(), quantity: Number(q || 0) }))
                      : [{ size: 'Standard', quantity: origQty }];
                  }
                  sizeRows.sort((a, b) => a.size.localeCompare(b.size, undefined, { numeric: true }));
                  const artTotal = sizeRows.reduce((s, r) => s + r.quantity, 0);
                  return (
                    <div key={item.id || idx} className="rounded-xl border border-slate-200 overflow-hidden bg-white">
                      <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
                        <span className="font-black text-slate-900 text-sm">
                          {idx + 1}. Article: {itemArticle}
                        </span>
                        <span className="font-mono font-black text-xs text-blue-800 bg-blue-50 border border-blue-200 px-2.5 py-0.5 rounded-md">
                          {artTotal.toLocaleString()} Pairs
                        </span>
                      </div>
                      <DragScrollDiv className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-100 text-slate-600 font-bold uppercase text-[10px]">
                            <tr>
                              <th className="py-2 px-4">Size</th>
                              <th className="py-2 px-4 text-right">Ordered Qty (Pairs)</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {sizeRows.map((sr, sIdx) => (
                              <tr key={`${sr.size}-${sIdx}`}>
                                <td className="py-2 px-4 font-mono font-bold text-slate-800">Size {sr.size}</td>
                                <td className="py-2 px-4 text-right font-mono font-bold text-slate-900">
                                  {sr.quantity.toLocaleString()} Pairs
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </DragScrollDiv>
                    </div>
                  );
                })}
              </div>

              <div className="p-4 rounded-xl bg-blue-700 text-white flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider">Grand Total Ordered</span>
                <span className="text-lg font-black font-mono">{totalOriginalPairs.toLocaleString()} Pairs</span>
              </div>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setIsReviewOrderOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsReviewOrderOpen(false);
                  handleGenerateOrderPdf(['review_order']);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-blue-700 hover:bg-blue-800 text-white shadow-xs cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print / PDF</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          EDIT SIZE MODAL (HIGH Z-INDEX, EDITS SIZE NAME & ORDERED QUANTITY)
          ========================================================================= */}
      {editingSizeRow && (
        <div
          onClick={e => {
            if (e.target === e.currentTarget) setEditingSizeRow(null);
          }}
          className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/65 p-4 backdrop-blur-xs overflow-y-auto"
        >
          <form
            onClick={e => e.stopPropagation()}
            onSubmit={handleSaveEditSizeRow}
            className="w-full max-w-md rounded-2xl bg-white shadow-2xl overflow-hidden border border-slate-200 animate-in fade-in zoom-in-95 duration-150 my-auto"
          >
            <div className="px-5 py-4 bg-blue-700 text-white flex items-center justify-between">
              <div>
                <h3 className="font-black text-sm sm:text-base flex items-center gap-2">
                  <Pencil className="w-4 h-4" />
                  <span>Edit Size &amp; Ordered Quantity</span>
                </h3>
                <p className="text-[11px] text-blue-100 mt-0.5">
                  #{order.orderNo} &bull; {order.customerName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingSizeRow(null)}
                className="p-1 rounded-lg hover:bg-white/15 text-white cursor-pointer"
                title="Close (Esc)"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              {/* Order / Company / Article / Delivered Read-only Summary */}
              <div className="grid grid-cols-2 gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Order No.</span>
                  <span className="font-mono font-black text-blue-700">#{order.orderNo}</span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Customer</span>
                  <span className="font-bold text-slate-900 truncate block">{order.customerName}</span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Article</span>
                  <span className="font-bold text-slate-900">{editingSizeRow.article}</span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Delivered Quantity</span>
                  <span className="font-mono font-bold text-emerald-700">{editingSizeRow.deliveredQty.toLocaleString()} Pairs</span>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Size Name <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={editSizeName}
                  onChange={e => setEditSizeName(e.target.value)}
                  placeholder="e.g. 10, 11, 12, Large"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono font-bold text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Ordered Quantity (Pairs) <span className="text-rose-500">*</span>
                </label>
                <input
                  type="number"
                  required
                  min="1"
                  value={editSizeQty}
                  onFocus={e => e.target.select()}
                  onChange={e => setEditSizeQty(e.target.value)}
                  placeholder="Enter ordered pairs"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono font-black text-blue-700 focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingSizeRow(null)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200 transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSavingSizeEdit || isSaveLocked}
                className="px-5 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-sm transition disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{(isSavingSizeEdit || isSaveLocked) ? 'Saving...' : 'Save Changes'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* =========================================================================
          PRIVATE KEY DELETE CONFIRMATIONS (SIZE ROW & GATE PASS)
          ========================================================================= */}
      <AdminDeleteCodeModal
        isOpen={Boolean(pendingDeleteSizeRow)}
        title="Delete Size Row?"
        itemLabel={
          pendingDeleteSizeRow
            ? `${pendingDeleteSizeRow.article} — Size ${pendingDeleteSizeRow.sizeName} (${pendingDeleteSizeRow.orderedQty.toLocaleString()} Pairs)`
            : undefined
        }
        description="This size row will be moved to the Recycle Bin and Order Grand Total will update automatically."
        requireReason={true}
        onClose={() => setPendingDeleteSizeRow(null)}
        onConfirm={handleConfirmDeleteSizeRowWithKey}
      />

      <AdminDeleteCodeModal
        isOpen={Boolean(pendingDeletePass)}
        title={pendingDeletePass?.entryType === 'return_inward' ? 'Delete Return Inward Slip?' : 'Delete Delivery Gate Pass?'}
        itemLabel={
          pendingDeletePass
            ? `${pendingDeletePass.gatePassNo} — ${pendingDeletePass.summaryLabel} (${pendingDeletePass.totalQty.toLocaleString()} Pairs)`
            : undefined
        }
        description={
          pendingDeletePass
            ? pendingDeletePass.entryType === 'return_inward'
              ? `Customer: ${pendingDeletePass.customerName || order.customerName} | Date: ${formatDate(pendingDeletePass.date)}. Deleting will move this Return Inward entry to the Recycle Bin and recalculate stock and order balance.`
              : `Customer: ${pendingDeletePass.customerName || order.customerName} | Bill: ${pendingDeletePass.billNo || '-'} | Date: ${formatDate(pendingDeletePass.date)}. Deleting will move this Gate Pass to the Recycle Bin and restore stock and order balance (+${pendingDeletePass.totalQty.toLocaleString()} Pairs).`
            : undefined
        }
        requireReason={true}
        onClose={() => setPendingDeletePass(null)}
        onConfirm={handleConfirmDeletePassWithKey}
      />

      <AdminDeleteCodeModal
        isOpen={isBulkDeliveryDeleteOpen}
        title="Delete Selected Items?"
        itemLabel={`${selectedDeliveryPassKeys.length} Delivery / Return Entry(ies)`}
        description={`Deleting ${selectedDeliveryPassKeys.length} selected entry(ies) will move them to the Recycle Bin and restore stock & order balance automatically.`}
        confirmButtonLabel={`Delete Selected (${selectedDeliveryPassKeys.length})`}
        onClose={() => setIsBulkDeliveryDeleteOpen(false)}
        onConfirm={async reason => {
          const selectedRowTargets = orderDeliveryRecords.filter(r => selectedDeliveryPassKeys.includes(r.id));
          let count = 0;
          if (selectedRowTargets.length > 0) {
            for (const row of selectedRowTargets) {
              if (row.entryType === 'return_inward' && deleteReturnInward) {
                await deleteReturnInward([row.id], { reason });
              } else {
                await deleteStockDelivery(
                  row.id,
                  { orderId: order.id, quantity: Math.abs(Number(row.qty) || 0) },
                  { reason }
                );
              }
              count++;
            }
          } else {
            const targets = deliveryPassGroups.filter(g => selectedDeliveryPassKeys.includes(g.key));
            for (const grp of targets) {
              const ids = grp.items.map(i => i.id);
              if (grp.entryType === 'return_inward' && deleteReturnInward) {
                await deleteReturnInward(ids, { reason });
              } else if (grp.isBulk || ids.length > 1) {
                await deleteBulkDeliveryPass(ids, order.id, { reason });
              } else if (ids[0]) {
                await deleteStockDelivery(
                  ids[0],
                  { orderId: order.id, quantity: grp.totalQty },
                  { reason }
                );
              }
              if (grp.returnItems && grp.returnItems.length > 0 && deleteReturnInward) {
                await deleteReturnInward(grp.returnItems.map(r => r.id), { reason });
              }
              count++;
            }
          }
          setSelectedDeliveryPassKeys([]);
          setIsBulkDeliveryDeleteOpen(false);
          showToast(`${count} Items Deleted Successfully`);
        }}
      />

      {/* =========================================================================
          EDIT ORDER NUMBER MODAL (PER COMPANY NUMBERING)
          ========================================================================= */}
      {isEditOrderNoOpen && (
        <div
          onClick={e => {
            if (e.target === e.currentTarget) setIsEditOrderNoOpen(false);
          }}
          className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/65 p-4 backdrop-blur-xs overflow-y-auto"
        >
          <form
            onClick={e => e.stopPropagation()}
            onSubmit={handleSaveOrderNo}
            className="w-full max-w-sm rounded-2xl bg-white shadow-2xl overflow-hidden border border-slate-200 animate-in fade-in zoom-in-95 duration-150 my-auto"
          >
            <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between">
              <div>
                <h3 className="font-black text-sm sm:text-base flex items-center gap-2">
                  <Pencil className="w-4 h-4 text-blue-400" />
                  <span>Edit Order Number</span>
                </h3>
                <p className="text-[11px] text-slate-300 mt-0.5">
                  Customer: {order.customerName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsEditOrderNoOpen(false)}
                className="p-1 rounded-lg hover:bg-white/15 text-white cursor-pointer"
                title="Close (Esc)"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs">
              <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200">
                <span className="text-[10px] font-bold uppercase tracking-wider text-blue-600 block">
                  Per-Customer Order Numbering
                </span>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  Each customer maintains its own sequence (e.g. Order 1, Order 2).
                </p>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Order Number <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={editOrderNoValue}
                  onChange={e => setEditOrderNoValue(e.target.value)}
                  placeholder="e.g. Order 1"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono font-black text-blue-700 focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsEditOrderNoOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200 transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSavingOrderNo || isSaveLocked}
                className="px-5 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-sm transition disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{(isSavingOrderNo || isSaveLocked) ? 'Saving...' : 'Save Order No.'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* =========================================================================
          SPLIT / EDIT ALL SIZES MODAL
          ========================================================================= */}
      {splitItemIndex !== null && (
        <div
          onClick={e => {
            if (e.target === e.currentTarget) setSplitItemIndex(null);
          }}
          className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/65 p-4 backdrop-blur-xs overflow-y-auto"
        >
          <form
            onClick={e => e.stopPropagation()}
            onSubmit={handleSaveSplitSizes}
            className="w-full max-w-lg rounded-2xl bg-white shadow-2xl overflow-hidden border border-slate-200 animate-in fade-in zoom-in-95 duration-150 my-auto max-h-[90vh] flex flex-col"
          >
            <div className="px-5 py-4 bg-blue-700 text-white flex items-center justify-between shrink-0">
              <div>
                <h3 className="font-black text-sm sm:text-base flex items-center gap-2">
                  <Pencil className="w-4 h-4" />
                  <span>Split / Edit Sizes Breakdown</span>
                </h3>
                <p className="text-[11px] text-blue-100 mt-0.5">
                  #{order.orderNo} &bull; {((order.items || [])[splitItemIndex] || validOrderItems[splitItemIndex])?.title || 'Article'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSplitItemIndex(null)}
                className="p-1 rounded-lg hover:bg-white/15 text-white cursor-pointer"
                title="Close (Esc)"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-3 overflow-y-auto flex-1 text-xs">
              {splitSizes.map((sr, sIdx) => (
                <div key={sr.id || sIdx} className="flex items-center gap-2 bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                  <div className="flex-1">
                    <label className="text-[10px] font-bold uppercase text-slate-500 block mb-0.5">Size Name</label>
                    <input
                      type="text"
                      required
                      value={sr.size}
                      onChange={e =>
                        setSplitSizes(prev => prev.map((row, idx) => (idx === sIdx ? { ...row, size: e.target.value } : row)))
                      }
                      placeholder="e.g. 10"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono font-bold text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                  <div className="w-32">
                    <label className="text-[10px] font-bold uppercase text-slate-500 block mb-0.5">Ordered Qty</label>
                    <input
                      type="number"
                      required
                      min="1"
                      placeholder="Qty"
                      value={sr.quantity}
                      onFocus={e => e.target.select()}
                      onChange={e =>
                        setSplitSizes(prev => prev.map((row, idx) => (idx === sIdx ? { ...row, quantity: e.target.value } : row)))
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono font-black text-blue-700 focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                  {splitSizes.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setSplitSizes(prev => prev.filter((_, idx) => idx !== sIdx))}
                      className="mt-4 p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 cursor-pointer"
                      title="Remove size row"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}

              <button
                type="button"
                onClick={() =>
                  setSplitSizes(prev => [
                    ...prev,
                    { id: `sz-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`, size: '', quantity: '' }
                  ])
                }
                className="w-full py-2 rounded-xl border-2 border-dashed border-blue-200 bg-blue-50/50 hover:bg-blue-50 text-blue-700 font-bold flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Size Row</span>
              </button>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between shrink-0">
              <span className="font-mono font-black text-blue-800 text-xs">
                Total: {splitSizes.reduce((s, r) => s + (parseInt(String(r.quantity), 10) || 0), 0).toLocaleString()} Pairs
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSplitItemIndex(null)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200 transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingSplitSizes || isSaveLocked}
                  className="px-5 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-sm transition disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{(isSavingSplitSizes || isSaveLocked) ? 'Saving...' : 'Save Breakdown'}</span>
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
      {/* =========================================================================
          BULK MULTI-ARTICLE DELIVER MODAL (NO RATE / NO PRICE / NO AMOUNT)
          ========================================================================= */}
      {isBulkDeliverOpen && (
        <div
          onClick={e => {
            if (e.target === e.currentTarget && !isSavingBulkDeliver) setIsBulkDeliverOpen(false);
          }}
          className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/65 p-4 backdrop-blur-xs overflow-y-auto"
        >
          <form
            onClick={e => e.stopPropagation()}
            onSubmit={handleSaveBulkDelivery}
            className="w-full max-w-4xl rounded-2xl bg-white shadow-2xl overflow-hidden border border-slate-200 animate-in fade-in zoom-in-95 duration-150 my-auto max-h-[92vh] flex flex-col"
          >
            {/* Header */}
            <div className="px-5 py-4 bg-emerald-700 text-white flex items-center justify-between shrink-0">
              <div>
                <h3 className="font-black text-sm sm:text-base flex items-center gap-2">
                  <Truck className="w-5 h-5" />
                  <span>Deliver - Bulk / Multiple Articles</span>
                </h3>
                <p className="text-[11px] text-emerald-100 mt-0.5">
                  Issue ONE Gate Pass for multiple Articles &amp; Sizes together. Updates Order Balances &amp; Stock automatically.
                </p>
              </div>
              <button
                type="button"
                onClick={() => !isSavingBulkDeliver && setIsBulkDeliverOpen(false)}
                className="p-1 rounded-lg hover:bg-white/15 text-white cursor-pointer"
                title="Close (Esc)"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-5 overflow-y-auto flex-1 text-xs">
              {/* Top Fields: Company, Order No, Date, Gate Pass No (NO Rate/Price/Amount) */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
                <div>
                  <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
                    Customer
                  </label>
                  <input
                    readOnly
                    value={order.customerName}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 font-bold text-slate-800"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
                    Order No.
                  </label>
                  <input
                    readOnly
                    value={order.orderNo}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 font-mono font-black text-blue-700"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
                    Date *
                  </label>
                  <input
                    required
                    type="date"
                    value={bulkDate}
                    onChange={e => setBulkDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono font-bold text-slate-900 focus:border-emerald-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
                    Gate Pass No. *
                  </label>
                  <input
                    required
                    type="text"
                    value={bulkGatePassNo}
                    onChange={e => setBulkGatePassNo(e.target.value)}
                    placeholder="Pass-001"
                    className="w-full rounded-lg border border-emerald-300 bg-emerald-50/70 px-2.5 py-2 font-mono font-black text-emerald-800 focus:border-emerald-600 focus:outline-none"
                  />
                </div>
              </div>

              {/* Article Blocks */}
              <div className="space-y-4">
                {bulkBlocks.map((block, blockIdx) => {
                  const artCatalogEntry = orderArticleCatalog.find(
                    a => a.article.toLowerCase() === block.article.toLowerCase()
                  );
                  const availableSizes = artCatalogEntry?.sizes || [];

                  return (
                    <div
                      key={block.blockId}
                      className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-2xs"
                    >
                      <div className="px-4 py-3 bg-slate-100/90 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div className="flex flex-wrap items-center gap-2.5 flex-1">
                          <span className="px-2 py-0.5 rounded-md bg-emerald-700 text-white font-mono font-black text-[11px]">
                            Article #{blockIdx + 1}
                          </span>
                          <div className="flex-1 min-w-[200px] max-w-sm">
                            <select
                              value={block.article}
                              onChange={e => handleChangeBulkBlockArticle(block.blockId, e.target.value)}
                              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-black text-slate-900 focus:border-emerald-600 focus:outline-none"
                            >
                              {orderArticleCatalog.map(artOpt => (
                                <option key={artOpt.article} value={artOpt.article}>
                                  {artOpt.article}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        {bulkBlocks.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveBulkArticleBlock(block.blockId)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[11px] font-bold cursor-pointer self-start sm:self-auto"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Remove Article</span>
                          </button>
                        )}
                      </div>

                      <DragScrollDiv className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-50 text-slate-600 font-bold uppercase text-[10px] tracking-wider border-b border-slate-200">
                            <tr>
                              <th className="py-2 px-3">Size</th>
                              <th className="py-2 px-3 text-right">Ordered</th>
                              <th className="py-2 px-3 text-right">Delivered</th>
                              <th className="py-2 px-3 text-right text-blue-700">Balance</th>
                              <th className="py-2 px-3 text-right text-emerald-700">This Delivery Qty</th>
                              <th className="py-2 px-3 text-center w-14">Action</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {block.rows.map(row => {
                              const sizeMeta = availableSizes.find(
                                s => s.size.toLowerCase() === row.size.trim().toLowerCase()
                              );
                              const orderedQty = sizeMeta?.ordered ?? 0;
                              const deliveredQty = sizeMeta?.delivered ?? 0;
                              const balanceQty = sizeMeta?.balance ?? 0;
                              const remBal = Math.max(0, balanceQty);
                              const enteredQty = Math.round(Number(row.qty) || 0);
                              const exceedsBalance = enteredQty > remBal;

                              return (
                                <tr key={row.rowId} className="hover:bg-slate-50/70">
                                  <td className="py-2 px-3">
                                    <select
                                      value={row.size}
                                      onChange={e =>
                                        handleChangeBulkSizeRow(block.blockId, row.rowId, { size: e.target.value })
                                      }
                                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono font-bold text-slate-900 min-w-[110px]"
                                    >
                                      {availableSizes.map(sOpt => (
                                        <option key={sOpt.size} value={sOpt.size}>
                                          Size {sOpt.size}
                                        </option>
                                      ))}
                                    </select>
                                  </td>
                                  <td className="py-2 px-3 text-right font-mono font-bold text-slate-800">
                                    {orderedQty.toLocaleString()}
                                  </td>
                                  <td className="py-2 px-3 text-right font-mono font-bold text-emerald-700">
                                    {deliveredQty.toLocaleString()}
                                  </td>
                                  <td className={`py-2 px-3 text-right font-mono font-black ${balanceQty < 0 ? 'text-amber-700' : 'text-blue-700'}`}>
                                    {balanceQty.toLocaleString()}
                                  </td>
                                  <td className="py-2 px-3 text-right">
                                    <input
                                      type="number"
                                      min="0"
                                      value={row.qty}
                                      onFocus={e => e.target.select()}
                                      onChange={e =>
                                        handleChangeBulkSizeRow(block.blockId, row.rowId, { qty: e.target.value })
                                      }
                                      placeholder="Enter"
                                      className={`w-28 rounded-lg border px-2.5 py-1.5 text-right font-mono font-black focus:outline-none ${
                                        exceedsBalance
                                          ? 'border-amber-500 bg-amber-50 text-amber-800'
                                          : 'border-emerald-300 bg-white text-emerald-800 focus:border-emerald-600'
                                      }`}
                                    />
                                    {exceedsBalance && (
                                      <span className="block text-[10px] font-bold text-amber-700 mt-0.5">
                                        Extra: +{(enteredQty - remBal).toLocaleString()}
                                      </span>
                                    )}
                                  </td>
                                  <td className="py-2 px-3 text-center">
                                    {block.rows.length > 1 && (
                                      <button
                                        type="button"
                                        onClick={() => handleRemoveBulkSizeRow(block.blockId, row.rowId)}
                                        className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 cursor-pointer"
                                        title="Remove Size Row"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </DragScrollDiv>

                      <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-100">
                        <button
                          type="button"
                          onClick={() => handleAddBulkSizeRow(block.blockId)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 text-[11px] font-bold cursor-pointer transition"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Add Size</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={handleAddBulkArticleBlock}
                className="w-full py-2.5 rounded-xl border-2 border-dashed border-emerald-300 bg-emerald-50/50 hover:bg-emerald-50 text-emerald-800 font-black flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>+ Add Other Article</span>
              </button>
            </div>

            {/* Footer */}
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div className="text-xs font-bold text-slate-700">
                <span>Pass Summary: </span>
                <span className="font-mono font-black text-emerald-700">
                  {bulkBlocks
                    .reduce(
                      (sum, b) =>
                        sum + b.rows.reduce((rSum, r) => rSum + Math.max(0, Math.round(Number(r.qty) || 0)), 0),
                      0
                    )
                    .toLocaleString()}{' '}
                  Pairs
                </span>
                <span className="text-slate-400">
                  {' '}
                  across {bulkBlocks.length} Article Block{bulkBlocks.length > 1 ? 's' : ''}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => !isSavingBulkDeliver && setIsBulkDeliverOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200 transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingBulkDeliver || isSaveLocked}
                  className="px-5 py-2 rounded-xl text-xs font-black bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm transition disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
                >
                  {(isSavingBulkDeliver || isSaveLocked) ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Save Bulk Delivery</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* =========================================================================
          EXTRA DELIVERY YES / NO CONFIRMATION MODAL
          ========================================================================= */}
      <ExtraDeliveryConfirmModal
        isOpen={Boolean(pendingExtraDeliveryConfirm)}
        orderedQty={pendingExtraDeliveryConfirm?.orderedQty || 0}
        deliveringQty={pendingExtraDeliveryConfirm?.deliveringQty || 0}
        extraQty={pendingExtraDeliveryConfirm?.extraQty || 0}
        breakdown={pendingExtraDeliveryConfirm?.breakdown || []}
        isSubmitting={isSavingDelivery || isSavingBulkDeliver || isSaveLocked}
        onConfirmYes={handleConfirmExtraDeliveryYes}
        onCancelNo={handleCancelExtraDeliveryNo}
      />

      {/* =========================================================================
          MANUAL CHECK SYNC MODAL
          ========================================================================= */}
      {isSyncCheckModalOpen && (
        <div
          onClick={e => {
            if (e.target === e.currentTarget) setIsSyncCheckModalOpen(false);
          }}
          className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-900/65 p-4 backdrop-blur-xs overflow-y-auto"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl bg-white shadow-2xl overflow-hidden border border-slate-200 animate-in fade-in zoom-in-95 duration-150 my-auto"
          >
            <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <RefreshCw className="w-4 h-4 text-blue-400" />
                <h3 className="font-black text-sm">Order vs Stock Sync Check</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsSyncCheckModalOpen(false)}
                className="p-1 rounded-lg hover:bg-white/15 text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              {!orderStockSyncInfo.isOutOfSync ? (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 flex items-center gap-3 text-emerald-900">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                  <div>
                    <div className="font-black">All Stock &amp; Order Entries Are In Sync</div>
                    <div className="text-[11px] text-emerald-700 mt-0.5">
                      Order cutting &amp; delivery records match live warehouse stock.
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="text-xs font-bold text-slate-700">
                    Found {orderStockSyncInfo.issues.length} article difference(s):
                  </div>
                  {orderStockSyncInfo.issues.map(iss => (
                    <div
                      key={iss.article}
                      className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs"
                    >
                      <div className="font-black text-slate-900">
                        {iss.article} — Stock: {iss.stockAvailable.toLocaleString()} ({iss.stockIn.toLocaleString()} IN / {iss.stockOut.toLocaleString()} OUT)
                      </div>
                      <div className="text-[11px] text-slate-600 mt-0.5">
                        Order Cutting: {iss.orderCuttingReceived.toLocaleString()} &bull; Delivered: {iss.orderDelivered.toLocaleString()} &bull; {iss.reason}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsSyncCheckModalOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200 cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={async () => {
                  await handleResyncOrderStock();
                  setIsSyncCheckModalOpen(false);
                }}
                disabled={isResyncingOrderStock}
                className="px-4 py-2 rounded-xl text-xs font-black bg-blue-600 hover:bg-blue-700 text-white cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isResyncingOrderStock ? 'animate-spin' : ''}`} />
                <span>{isResyncingOrderStock ? 'Syncing...' : 'Rebuild & Sync Now'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          SELL FROM EXTRA CUTTING STOCK MODAL
          ========================================================================= */}
      {isSellExtraOpen && (
        <div
          onClick={e => {
            if (e.target === e.currentTarget && !isSellingExtra) setIsSellExtraOpen(false);
          }}
          className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-900/65 p-4 backdrop-blur-xs overflow-y-auto"
        >
          <form
            onSubmit={handleConfirmSellExtra}
            onClick={e => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-white shadow-2xl overflow-hidden border border-blue-200 animate-in fade-in zoom-in-95 duration-150 my-auto"
          >
            <div className="px-5 py-4 bg-blue-700 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Truck className="w-5 h-5" />
                <div>
                  <h3 className="font-black text-base">Sell From Extra Cutting Stock</h3>
                  <p className="text-[11px] text-blue-100">
                    Order {order.orderNo} ({order.customerName})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => !isSellingExtra && setIsSellExtraOpen(false)}
                className="p-1 rounded-lg hover:bg-white/20 text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-3.5 text-xs">
              {(() => {
                const availableRows = orderExtraCuttingStockRows.filter(r => r.available > 0);
                const articleOptions = Array.from(
                  availableRows.reduce((acc, r) => {
                    acc.set(r.article, (acc.get(r.article) || 0) + r.available);
                    return acc;
                  }, new Map<string, number>()).entries()
                );
                const sizeOptions = availableRows.filter(
                  r => r.article.trim().toLowerCase() === sellExtraArticle.trim().toLowerCase()
                );
                const selectedRow = sizeOptions.find(
                  r => r.size.trim().toLowerCase() === sellExtraSize.trim().toLowerCase()
                ) || sizeOptions[0];
                const maxAvail = selectedRow?.available || 0;

                return (
                  <>
                    <div>
                      <label className="block font-black text-slate-800 mb-1">Article *</label>
                      <select
                        value={sellExtraArticle}
                        onChange={e => {
                          const nextArt = e.target.value;
                          setSellExtraArticle(nextArt);
                          const nextSizes = availableRows.filter(
                            r => r.article.trim().toLowerCase() === nextArt.trim().toLowerCase()
                          );
                          if (nextSizes[0]) {
                            setSellExtraSize(nextSizes[0].size);
                            setSellExtraQty(String(nextSizes[0].available));
                          }
                          setSellExtraError('');
                        }}
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold bg-white"
                      >
                        {articleOptions.map(([art, tot]) => (
                          <option key={art} value={art}>
                            {art} — Avail: {tot.toLocaleString()} Pairs
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block font-black text-slate-800 mb-1">Size *</label>
                        <select
                          value={selectedRow?.size || sellExtraSize}
                          onChange={e => {
                            const nextSz = e.target.value;
                            setSellExtraSize(nextSz);
                            const matched = sizeOptions.find(s => s.size === nextSz);
                            if (matched) setSellExtraQty(String(matched.available));
                            setSellExtraError('');
                          }}
                          className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold bg-white"
                        >
                          {sizeOptions.map(s => (
                            <option key={s.key} value={s.size}>
                              Size {s.size} (Avail: {s.available.toLocaleString()})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block font-black text-slate-800 mb-1">
                          Qty (Max {maxAvail.toLocaleString()}) *
                        </label>
                        <input
                          type="number"
                          min={1}
                          required
                          placeholder="Qty"
                          value={sellExtraQty}
                          onFocus={e => e.target.select()}
                          onChange={e => {
                            const val = e.target.value;
                            setSellExtraQty(val);
                            if (Number(val) > maxAvail) {
                              setSellExtraError('Cannot sell more than available Extra quantity');
                            } else {
                              setSellExtraError('');
                            }
                          }}
                          className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono font-black"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block font-black text-slate-800 mb-1">Customer Name *</label>
                      <input
                        type="text"
                        required
                        value={sellExtraCustomer}
                        onChange={e => setSellExtraCustomer(e.target.value)}
                        placeholder="Enter buyer / customer name"
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block font-black text-slate-800 mb-1">Price / Rate (Rs.)</label>
                        <input
                          type="number"
                          min={0}
                          step="any"
                          value={sellExtraPrice}
                          onFocus={e => e.target.select()}
                          onChange={e => setSellExtraPrice(e.target.value)}
                          placeholder="Rate"
                          className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono font-bold"
                        />
                      </div>
                      <div>
                        <label className="block font-black text-slate-800 mb-1">Sale Date</label>
                        <input
                          type="date"
                          value={sellExtraDate}
                          onChange={e => setSellExtraDate(e.target.value)}
                          className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                        />
                      </div>
                    </div>
                    {sellExtraError && (
                      <div className="rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-black text-rose-700">
                        {sellExtraError}
                      </div>
                    )}
                  </>
                );
              })()}
            </div>
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isSellingExtra}
                onClick={() => setIsSellExtraOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSellingExtra || isSaveLocked}
                className="px-5 py-2 rounded-xl text-xs font-black bg-blue-600 hover:bg-blue-700 text-white shadow-sm cursor-pointer disabled:opacity-50"
              >
                {(isSellingExtra || isSaveLocked) ? 'Saving...' : 'Confirm Sale'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* =========================================================================
          UNIFIED TRANSFER CHOICE MODAL (EXTRA CUTTING OR BALANCE STOCK)
          ========================================================================= */}
      {isTransferExtraOpen && (
        <div
          onClick={e => {
            if (e.target === e.currentTarget && !isTransferringExtra && !isTransferringBalance) setIsTransferExtraOpen(false);
          }}
          className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-900/65 p-4 backdrop-blur-xs overflow-y-auto"
        >
          <form
            onSubmit={
              unifiedTransferChoice === 'extra'
                ? handleConfirmTransferExtra
                : unifiedTransferChoice === 'balance'
                  ? handleConfirmUnifiedBalanceTransfer
                  : e => e.preventDefault()
            }
            onClick={e => e.stopPropagation()}
            className="w-full max-w-xl rounded-2xl bg-white shadow-2xl overflow-hidden border border-slate-200 animate-in fade-in zoom-in-95 duration-150 my-auto max-h-[92vh] flex flex-col"
          >
            <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <ArrowRightLeft className="w-5 h-5 text-emerald-400" />
                <div>
                  <h3 className="font-black text-base">Stock &amp; Cutting Transfer</h3>
                  <p className="text-[11px] text-slate-300">
                    From Order {order.orderNo} ({order.customerName})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => !isTransferringExtra && !isTransferringBalance && setIsTransferExtraOpen(false)}
                className="p-1 rounded-lg hover:bg-white/20 text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto flex-1 text-xs">
              {/* Top Choice Pills */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={totalAvailableExtraPairs <= 0}
                  onClick={() => setUnifiedTransferChoice('extra')}
                  className={`px-3.5 py-3 rounded-xl border-2 text-left transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                    unifiedTransferChoice === 'extra'
                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                      : 'bg-indigo-50/70 text-indigo-950 border-indigo-200 hover:bg-indigo-100/70'
                  }`}
                >
                  <div className="text-[10px] font-black uppercase tracking-wider opacity-85">Option 1</div>
                  <div className="text-xs sm:text-sm font-black mt-0.5">
                    Extra Cutting Transfer - {totalAvailableExtraPairs.toLocaleString()} Pairs
                  </div>
                </button>

                <button
                  type="button"
                  disabled={totalAvailableBalancePairs <= 0}
                  onClick={() => setUnifiedTransferChoice('balance')}
                  className={`px-3.5 py-3 rounded-xl border-2 text-left transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                    unifiedTransferChoice === 'balance'
                      ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                      : 'bg-blue-50/70 text-blue-950 border-blue-200 hover:bg-blue-100/70'
                  }`}
                >
                  <div className="text-[10px] font-black uppercase tracking-wider opacity-85">Option 2</div>
                  <div className="text-xs sm:text-sm font-black mt-0.5">
                    Balance Stock Transfer - {totalAvailableBalancePairs.toLocaleString()} Pairs
                  </div>
                </button>
              </div>

              {unifiedTransferChoice === null && (
                <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center space-y-2">
                  <ArrowRightLeft className="w-7 h-7 mx-auto text-slate-400" />
                  <p className="text-sm font-black text-slate-800">
                    Which transfer do you want to perform? Choose an option above.
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Extra Cutting: <strong className="text-indigo-700">{totalAvailableExtraPairs.toLocaleString()} Pairs</strong> &bull; Balance Stock: <strong className="text-blue-700">{totalAvailableBalancePairs.toLocaleString()} Pairs</strong>
                  </p>
                </div>
              )}

              {unifiedTransferChoice === 'extra' && (() => {
                const availableRows = orderExtraCuttingStockRows.filter(r => r.available > 0);
                const articleOptions = Array.from(
                  availableRows.reduce((acc, r) => {
                    acc.set(r.article, (acc.get(r.article) || 0) + r.available);
                    return acc;
                  }, new Map<string, number>()).entries()
                );
                const sizeOptions = availableRows.filter(
                  r => r.article.trim().toLowerCase() === transferExtraArticle.trim().toLowerCase()
                );
                const selectedRow = sizeOptions.find(
                  r => r.size.trim().toLowerCase() === transferExtraSize.trim().toLowerCase()
                ) || sizeOptions[0];
                const maxAvailable = selectedRow?.available || 0;

                return (
                  <>
                    {/* Step 1: Select Extra Article */}
                    <div>
                      <label className="block font-black text-slate-800 mb-1">
                        Step 1: Select Extra Article *
                      </label>
                      <select
                        value={transferExtraArticle}
                        onChange={e => {
                          const nextArt = e.target.value;
                          setTransferExtraArticle(nextArt);
                          const nextSizes = availableRows.filter(
                            r => r.article.trim().toLowerCase() === nextArt.trim().toLowerCase()
                          );
                          if (nextSizes[0]) {
                            setTransferExtraSize(nextSizes[0].size);
                            setTransferExtraQty(String(nextSizes[0].available));
                          }
                          setTransferExtraError('');
                        }}
                        className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-xs font-bold bg-white"
                      >
                        {articleOptions.map(([art, totalAvail]) => (
                          <option key={art} value={art}>
                            {art} — Extra {totalAvail.toLocaleString()} Pairs
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Step 2 & Step 3 */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block font-black text-slate-800 mb-1">
                          Step 2: Select Size *
                        </label>
                        <select
                          value={selectedRow?.size || transferExtraSize}
                          onChange={e => {
                            const nextSz = e.target.value;
                            setTransferExtraSize(nextSz);
                            const matched = sizeOptions.find(s => s.size === nextSz);
                            if (matched) setTransferExtraQty(String(matched.available));
                            setTransferExtraError('');
                          }}
                          className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-xs font-bold bg-white"
                        >
                          {sizeOptions.map(s => (
                            <option key={s.key} value={s.size}>
                              Size {s.size} (Avail: {s.available.toLocaleString()})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block font-black text-slate-800 mb-1">
                          Step 3: Qty to Transfer (Max: {maxAvailable.toLocaleString()}) *
                        </label>
                        <input
                          type="number"
                          min={1}
                          placeholder="Qty"
                          value={transferExtraQty}
                          onFocus={e => e.target.select()}
                          onChange={e => {
                            const val = e.target.value;
                            setTransferExtraQty(val);
                            const num = Number(val);
                            if (num > maxAvailable) {
                              setTransferExtraError('Cannot transfer more than available Extra quantity');
                            } else {
                              setTransferExtraError('');
                            }
                          }}
                          className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-xs font-mono font-black"
                        />
                      </div>
                    </div>

                    {/* Live Available / Transferring / Remaining Summary */}
                    {(() => {
                      const transferNum = Math.max(0, Math.round(Number(transferExtraQty) || 0));
                      const remAfter = Math.max(0, maxAvailable - transferNum);
                      return (
                        <div className="grid grid-cols-3 gap-2 rounded-xl border border-indigo-200 bg-indigo-50/70 p-2.5 text-center">
                          <div>
                            <span className="block text-[10px] font-bold uppercase text-slate-500">Available Extra</span>
                            <span className="font-mono text-xs font-black text-indigo-800">{maxAvailable.toLocaleString()}</span>
                          </div>
                          <div>
                            <span className="block text-[10px] font-bold uppercase text-blue-600">Transferring</span>
                            <span className="font-mono text-xs font-black text-blue-800">{transferNum.toLocaleString()}</span>
                          </div>
                          <div>
                            <span className="block text-[10px] font-bold uppercase text-amber-700">Remaining After</span>
                            <span className="font-mono text-xs font-black text-amber-800">{remAfter.toLocaleString()}</span>
                          </div>
                        </div>
                      );
                    })()}

                    {/* Step 4: Select Target */}
                    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="block font-black text-slate-800">
                          Step 4: Select Target Order *
                        </label>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-black border ${
                            sourceOrderScope === 'export'
                              ? 'bg-blue-50 text-blue-800 border-blue-200'
                              : 'bg-amber-50 text-amber-800 border-amber-200'
                          }`}
                        >
                          {sourceOrderScope === 'export'
                            ? 'Showing Export Parties Only - Source Order is Export'
                            : 'Showing Local Parties Only - Source Order is Local'}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setTransferTargetMode('new')}
                          className={`px-3 py-2 rounded-xl text-xs font-black border transition cursor-pointer ${
                            transferTargetMode === 'new'
                              ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                          }`}
                        >
                          Create New Order
                        </button>
                        <button
                          type="button"
                          onClick={() => setTransferTargetMode('existing')}
                          className={`px-3 py-2 rounded-xl text-xs font-black border transition cursor-pointer ${
                            transferTargetMode === 'existing'
                              ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                          }`}
                        >
                          Add To Existing Order
                        </button>
                      </div>

                      {transferTargetMode === 'new' ? (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                          <div className="sm:col-span-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-bold text-amber-900">
                            New Order will start with Ordered Qty = 0 (Cutting Only). Target Order Ordered Qty will not auto-add.
                          </div>
                          <div className="sm:col-span-2">
                            <SearchablePartyDropdown
                              label="Field 1: New Customer Name *"
                              value={transferNewCustomerName}
                              onChangeName={val => {
                                setTransferNewCustomerName(val);
                                if (val.trim()) setTransferCustomerError('');
                              }}
                              onSelectParty={res => {
                                setTransferNewCustomerName(res.name);
                                if (res.name.trim()) setTransferCustomerError('');
                              }}
                              ledgerFilter={sourceOrderScope}
                              defaultCreateScope={sourceOrderScope}
                              lockCreateScope={true}
                              placeholder={
                                sourceOrderScope === 'export'
                                  ? 'Select Export Customer...'
                                  : 'Select Local Customer...'
                              }
                            />
                            {transferCustomerError && (
                              <p className="mt-1 text-xs font-black text-rose-600">{transferCustomerError}</p>
                            )}
                          </div>
                          <div className="sm:col-span-2">
                            <label className="block font-bold text-slate-700 mb-1">
                              Field 2: New Order Name / Order No. <span className="text-rose-600">*</span>
                            </label>
                            <input
                              type="text"
                              value={transferNewOrderNo}
                              onChange={e => {
                                setTransferNewOrderNo(e.target.value);
                                if (e.target.value.trim()) setTransferOrderNoError('');
                              }}
                              placeholder="Enter Order Name, e.g. AB 1202 New"
                              className={`w-full rounded-xl border px-3 py-2 text-xs font-mono font-bold bg-white ${
                                transferOrderNoError ? 'border-rose-500 bg-rose-50/40' : 'border-slate-300'
                              }`}
                            />
                            {transferOrderNoError && (
                              <p className="mt-1 text-xs font-black text-rose-600">{transferOrderNoError}</p>
                            )}
                          </div>
                          <div>
                            <label className="block font-bold text-slate-700 mb-1">Field 3: Article (Auto-Filled)</label>
                            <input
                              type="text"
                              readOnly
                              value={selectedRow?.article || transferExtraArticle}
                              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold bg-slate-100 text-slate-700"
                            />
                          </div>
                          <div>
                            <label className="block font-bold text-slate-700 mb-1">Field 4: Qty (Auto-Filled)</label>
                            <input
                              type="text"
                              readOnly
                              value={`${(Math.max(0, Math.round(Number(transferExtraQty) || 0))).toLocaleString()} Pairs`}
                              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-mono font-black bg-slate-100 text-emerald-800"
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <label className="block font-bold text-slate-700 mb-1">Order Date</label>
                            <input
                              type="date"
                              value={transferDate}
                              onChange={e => setTransferDate(e.target.value)}
                              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
                            />
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-2.5 pt-1">
                          <div>
                            <label className="block font-bold text-slate-700 mb-1">
                              Select Existing {sourceOrderScope === 'export' ? 'Export' : 'Local'} Order *
                            </label>
                            <select
                              value={transferTargetOrderId}
                              onChange={e => setTransferTargetOrderId(e.target.value)}
                              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold bg-white"
                            >
                              {scopedActiveTargetOrders.length === 0 ? (
                                <option value="">
                                  No other active {sourceOrderScope === 'export' ? 'Export' : 'Local'} orders available
                                </option>
                              ) : (
                                scopedActiveTargetOrders.map(o => (
                                  <option key={o.id} value={o.id}>
                                    {o.orderNo} — {o.customerName}
                                  </option>
                                ))
                              )}
                            </select>
                          </div>
                          <div>
                            <label className="block font-bold text-slate-700 mb-1">Transfer Date</label>
                            <input
                              type="date"
                              value={transferDate}
                              onChange={e => setTransferDate(e.target.value)}
                              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
                            />
                          </div>
                        </div>
                      )}
                    </div>

                    {transferExtraError && (
                      <div className="rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs font-black text-rose-700">
                        {transferExtraError}
                      </div>
                    )}
                  </>
                );
              })()}

              {unifiedTransferChoice === 'balance' && (() => {
                const articleOptions = Array.from(
                  orderRemainingBalanceSizes.reduce((acc, r) => {
                    acc.set(r.article, (acc.get(r.article) || 0) + r.availableBalance);
                    return acc;
                  }, new Map<string, number>()).entries()
                );
                const sizeOptions = orderRemainingBalanceSizes.filter(
                  r => r.article.trim().toLowerCase() === uniBalanceArticle.trim().toLowerCase()
                );
                const selectedBalRow =
                  sizeOptions.find(r => r.size.trim().toLowerCase() === uniBalanceSize.trim().toLowerCase()) || sizeOptions[0];
                const maxBal = selectedBalRow?.availableBalance || 0;
                const balQtyNum = Math.max(0, Math.round(Number(uniBalanceQty) || 0));

                return (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block font-black text-slate-800 mb-1">Article *</label>
                        <select
                          value={selectedBalRow?.article || uniBalanceArticle}
                          onChange={e => {
                            const nextArt = e.target.value;
                            setUniBalanceArticle(nextArt);
                            setUniBalanceTargetArticle(nextArt);
                            const nextSizes = orderRemainingBalanceSizes.filter(
                              r => r.article.trim().toLowerCase() === nextArt.trim().toLowerCase()
                            );
                            if (nextSizes[0]) {
                              setUniBalanceSize(nextSizes[0].size);
                              setUniBalanceTargetSize(nextSizes[0].size);
                              setUniBalanceQty(String(nextSizes[0].availableBalance));
                            }
                            setUniBalanceError('');
                          }}
                          className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-xs font-bold bg-white"
                        >
                          {articleOptions.map(([art, tot]) => (
                            <option key={art} value={art}>
                              {art} — Balance {tot.toLocaleString()} Pairs
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block font-black text-slate-800 mb-1">From Size *</label>
                        <select
                          value={selectedBalRow?.size || uniBalanceSize}
                          onChange={e => {
                            const nextSz = e.target.value;
                            setUniBalanceSize(nextSz);
                            setUniBalanceTargetSize(nextSz);
                            const matched = sizeOptions.find(s => s.size === nextSz);
                            if (matched) setUniBalanceQty(String(matched.availableBalance));
                            setUniBalanceError('');
                          }}
                          className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-xs font-bold bg-white"
                        >
                          {sizeOptions.map(s => (
                            <option key={`${s.article}-${s.size}`} value={s.size}>
                              Size {s.size} (Balance: {s.availableBalance.toLocaleString()})
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block font-black text-slate-800 mb-1">Qty To Transfer *</label>
                        <input
                          type="number"
                          min={1}
                          value={uniBalanceQty}
                          onFocus={e => e.target.select()}
                          onChange={e => {
                            const val = e.target.value;
                            setUniBalanceQty(val);
                            const num = Number(val);
                            if (maxBal <= 0) setUniBalanceError('Balance is 0, transfer cannot proceed');
                            else if (num > maxBal) setUniBalanceError('Cannot transfer more than available balance');
                            else setUniBalanceError('');
                          }}
                          className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono font-black"
                        />
                      </div>
                      <div>
                        <label className="block font-black text-slate-800 mb-1">To Size *</label>
                        <input
                          type="text"
                          value={uniBalanceTargetSize}
                          onChange={e => setUniBalanceTargetSize(e.target.value)}
                          placeholder="e.g. 12"
                          className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono font-bold"
                        />
                      </div>
                      <div>
                        <label className="block font-black text-slate-800 mb-1">Date *</label>
                        <input
                          type="date"
                          value={uniBalanceDate}
                          onChange={e => setUniBalanceDate(e.target.value)}
                          className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2 rounded-xl border border-blue-200 bg-blue-50/70 p-2.5 text-center">
                      <div>
                        <span className="block text-[10px] font-bold uppercase text-slate-500">Available Balance</span>
                        <span className="font-mono text-xs font-black text-blue-800">{maxBal.toLocaleString()}</span>
                      </div>
                      <div>
                        <span className="block text-[10px] font-bold uppercase text-slate-500">Transferring</span>
                        <span className="font-mono text-xs font-black text-emerald-700">{balQtyNum.toLocaleString()}</span>
                      </div>
                      <div>
                        <span className="block text-[10px] font-bold uppercase text-slate-500">Remaining After</span>
                        <span className="font-mono text-xs font-black text-slate-900">{Math.max(0, maxBal - balQtyNum).toLocaleString()}</span>
                      </div>
                    </div>

                    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="block font-black text-slate-800">To Order *</label>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-black border ${
                            sourceOrderScope === 'export'
                              ? 'bg-blue-50 text-blue-800 border-blue-200'
                              : 'bg-amber-50 text-amber-800 border-amber-200'
                          }`}
                        >
                          {sourceOrderScope === 'export'
                            ? 'Showing Export Parties Only - Source Order is Export'
                            : 'Showing Local Parties Only - Source Order is Local'}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setUniBalanceTargetMode('existing')}
                          className={`py-2 px-3 rounded-xl font-bold border cursor-pointer ${
                            uniBalanceTargetMode === 'existing'
                              ? 'bg-blue-600 text-white border-blue-600'
                              : 'bg-white text-slate-700 border-slate-300'
                          }`}
                        >
                          Existing Order
                        </button>
                        <button
                          type="button"
                          onClick={() => setUniBalanceTargetMode('new')}
                          className={`py-2 px-3 rounded-xl font-bold border cursor-pointer ${
                            uniBalanceTargetMode === 'new'
                              ? 'bg-blue-600 text-white border-blue-600'
                              : 'bg-white text-slate-700 border-slate-300'
                          }`}
                        >
                          New Order
                        </button>
                      </div>

                      {uniBalanceTargetMode === 'existing' ? (
                        <div>
                          <label className="block font-bold text-slate-700 mb-1">
                            Select Existing {sourceOrderScope === 'export' ? 'Export' : 'Local'} Order *
                          </label>
                          <select
                            value={uniBalanceTargetOrderId}
                            onChange={e => setUniBalanceTargetOrderId(e.target.value)}
                            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold bg-white"
                          >
                            <option value="">-- Select Order --</option>
                            {scopedActiveTargetOrders.map(o => (
                              <option key={o.id} value={o.id}>
                                #{o.orderNo} — {o.customerName}
                              </option>
                            ))}
                          </select>
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div>
                            <SearchablePartyDropdown
                              label="New Customer Name *"
                              value={uniBalanceNewCustomerName}
                              onChangeName={val => setUniBalanceNewCustomerName(val)}
                              onSelectParty={res => setUniBalanceNewCustomerName(res.name)}
                              ledgerFilter={sourceOrderScope}
                              defaultCreateScope={sourceOrderScope}
                              lockCreateScope={true}
                              placeholder={
                                sourceOrderScope === 'export'
                                  ? 'Select Export Customer...'
                                  : 'Select Local Customer...'
                              }
                            />
                          </div>
                          <div>
                            <label className="block font-bold text-slate-700 mb-1">New Order No (Optional)</label>
                            <input
                              type="text"
                              value={uniBalanceNewOrderNo}
                              onChange={e => setUniBalanceNewOrderNo(e.target.value)}
                              placeholder="Auto"
                              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono bg-white"
                            />
                          </div>
                        </div>
                      )}

                      <div>
                        <label className="block font-bold text-slate-700 mb-1">Target Article (Editable)</label>
                        <input
                          type="text"
                          value={uniBalanceTargetArticle}
                          onChange={e => setUniBalanceTargetArticle(e.target.value)}
                          placeholder={selectedBalRow?.article || uniBalanceArticle || 'Article name'}
                          className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold bg-white"
                        />
                      </div>

                      <div>
                        <label className="block font-bold text-slate-700 mb-1">Notes (Optional)</label>
                        <input
                          type="text"
                          value={uniBalanceNotes}
                          onChange={e => setUniBalanceNotes(e.target.value)}
                          placeholder="e.g. Shift remaining 160 pairs to next shipment"
                          className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
                        />
                      </div>
                    </div>

                    {uniBalanceError && (
                      <div className="rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs font-black text-rose-700">
                        {uniBalanceError}
                      </div>
                    )}
                  </>
                );
              })()}
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                disabled={isTransferringExtra || isTransferringBalance}
                onClick={() => setIsTransferExtraOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200 transition cursor-pointer"
              >
                Cancel
              </button>
              {unifiedTransferChoice !== null && (
                <button
                  type="submit"
                  disabled={isTransferringExtra || isTransferringBalance || isSaveLocked}
                  className={`px-5 py-2 rounded-xl text-xs font-black text-white shadow-sm transition disabled:opacity-50 cursor-pointer flex items-center gap-1.5 ${
                    unifiedTransferChoice === 'balance' ? 'bg-blue-600 hover:bg-blue-700' : 'bg-indigo-600 hover:bg-indigo-700'
                  }`}
                >
                  {(isTransferringExtra || isTransferringBalance || isSaveLocked) ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Confirm Transfer</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </form>
        </div>
      )}

      {/* NEW ORDER TRANSFER CONFIRMATION POPUP */}
      {pendingNewOrderTransferConfirm && (
        <div
          onClick={e => {
            if (e.target === e.currentTarget && !isTransferringExtra) setPendingNewOrderTransferConfirm(null);
          }}
          className="fixed inset-0 z-[105] flex items-center justify-center bg-slate-900/70 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-emerald-200 overflow-hidden">
            <div className="px-5 py-4 bg-emerald-700 text-white flex items-center justify-between">
              <h3 className="font-black text-sm">Confirm Creating New Order?</h3>
              <button
                type="button"
                disabled={isTransferringExtra}
                onClick={() => setPendingNewOrderTransferConfirm(null)}
                className="p-1 rounded-lg hover:bg-white/20 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs text-slate-700">
              <p className="font-semibold leading-relaxed">
                You are transferring <strong className="text-slate-900">{pendingNewOrderTransferConfirm.article} - {pendingNewOrderTransferConfirm.qty.toLocaleString()} Pairs</strong> of Extra Cutting to New Order{' '}
                <strong className="font-mono text-blue-700">&apos;{pendingNewOrderTransferConfirm.orderNo}&apos;</strong> for Customer{' '}
                <strong className="text-slate-900">&apos;{pendingNewOrderTransferConfirm.customerName}&apos;</strong>. Do you want to confirm?
              </p>
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-1 font-mono text-[11px]">
                <div>Customer: <strong>{pendingNewOrderTransferConfirm.customerName}</strong></div>
                <div>Order No: <strong>{pendingNewOrderTransferConfirm.orderNo}</strong></div>
                <div>Article &amp; Size: <strong>{pendingNewOrderTransferConfirm.article} (Size {pendingNewOrderTransferConfirm.size})</strong></div>
                <div>Transfer Qty: <strong className="text-emerald-700">{pendingNewOrderTransferConfirm.qty.toLocaleString()} Pairs</strong></div>
              </div>
            </div>
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isTransferringExtra}
                onClick={() => setPendingNewOrderTransferConfirm(null)}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-200 hover:bg-slate-300 text-slate-800 cursor-pointer"
              >
                No, Go Back
              </button>
              <button
                type="button"
                disabled={isTransferringExtra || isSaveLocked}
                onClick={handleExecuteNewOrderTransfer}
                className="px-4 py-2 rounded-xl text-xs font-black bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm cursor-pointer disabled:opacity-50"
              >
                {(isTransferringExtra || isSaveLocked) ? 'Saving...' : 'Yes - Create New Order & Transfer'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CLOSE ORDER CONFIRMATION POPUP */}
      {isCloseConfirmOpen && (
        <div
          onClick={e => {
            if (e.target === e.currentTarget && !isClosingOrder) setIsCloseConfirmOpen(false);
          }}
          className="fixed inset-0 z-[105] flex items-center justify-center bg-slate-900/70 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between">
              <h3 className="font-black text-sm flex items-center gap-2">
                <Lock className="w-4 h-4 text-amber-400" />
                <span>Close Order #{order.orderNo}?</span>
              </h3>
              <button
                type="button"
                disabled={isClosingOrder}
                onClick={() => setIsCloseConfirmOpen(false)}
                className="p-1 rounded-lg hover:bg-white/20 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 text-xs text-slate-700 space-y-2">
              <p className="font-semibold">
                Are you sure you want to close Order <strong>{order.orderNo}</strong> - <strong>{order.customerName}</strong> - <strong>{totalOriginalPairs.toLocaleString()} Pairs</strong>? Closed orders move to the completed section at the bottom.
              </p>
            </div>
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isClosingOrder}
                onClick={() => setIsCloseConfirmOpen(false)}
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
                    await closeCustomerOrder(order.id);
                    setIsCloseConfirmOpen(false);
                  } finally {
                    setIsClosingOrder(false);
                  }
                }}
                className="px-4 py-2 rounded-xl text-xs font-black bg-slate-900 hover:bg-slate-800 text-white cursor-pointer disabled:opacity-50"
              >
                {isClosingOrder ? 'Closing...' : 'Yes, Close Order'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* FORCE CLOSE ORDER MODAL */}
      <ForceCloseOrderModal
        isOpen={isForceCloseModalOpen}
        orderNo={order.orderNo}
        customerName={order.customerName}
        orderedPairs={totalOriginalPairs}
        cuttingReceivedPairs={cuttingReceivedPairs}
        deliveredPairs={dispatchedPairs}
        billedPairs={orderBillSummary.billedPairs}
        cuttingStockPairs={Math.max(0, cuttingReceivedPairs - dispatchedPairs)}
        isCuttingDone={isFulfilledByCutting}
        isDeliveredDone={totalOriginalPairs > 0 && dispatchedPairs >= totalOriginalPairs}
        isBillDone={orderExportBills.some(b => !b.isCancelled)}
        isBusy={isClosingOrder}
        onClose={() => setIsForceCloseModalOpen(false)}
        onConfirmForceClose={async (reason, closedRemainingPairs) => {
          setIsClosingOrder(true);
          try {
            await forceCloseCustomerOrder(order.id, reason, closedRemainingPairs);
            setIsForceCloseModalOpen(false);
          } finally {
            setIsClosingOrder(false);
          }
        }}
      />

      {/* ADMIN RE-OPEN ORDER CONFIRMATION MODAL */}
      <ActionConfirmModal
        isOpen={isReopenConfirmOpen}
        mode="confirm"
        title={`Re-Open Order #${order.orderNo}?`}
        message={`Are you sure you want to Re-Open Order #${order.orderNo} (${order.customerName})? This will allow Delivery, Gate Pass, and Bill creation again.`}
        confirmText="Yes, Re-Open Order"
        cancelText="Cancel"
        onClose={() => setIsReopenConfirmOpen(false)}
        onConfirm={async () => {
          setIsClosingOrder(true);
          try {
            await reopenCustomerOrder(order.id);
            setIsReopenConfirmOpen(false);
          } finally {
            setIsClosingOrder(false);
          }
        }}
      />

      {/* CUTTING STOCK TRANSFER MODAL */}
      {cuttingStockTransferModal && (
        <div
          onClick={e => {
            if (e.target === e.currentTarget && !isTransferringCuttingStock) setCuttingStockTransferModal(null);
          }}
          className="fixed inset-0 z-[105] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-4 bg-emerald-800 text-white flex items-center justify-between">
              <h3 className="font-black text-sm flex items-center gap-2">
                <ArrowRightLeft className="w-4 h-4" />
                <span>Transfer Cutting Stock &minus; {cuttingStockTransferModal.article} {cuttingStockTransferModal.size}</span>
              </h3>
              <button
                type="button"
                disabled={isTransferringCuttingStock}
                onClick={() => setCuttingStockTransferModal(null)}
                className="p-1 rounded-lg hover:bg-white/20 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!cuttingStockTransferModal || isTransferringCuttingStock || isSaveLocked) return;
                const snapshot = { ...cuttingStockTransferModal };
                const qtyNum = Math.round(Number(snapshot.qty) || 0);
                if (qtyNum <= 0 || qtyNum > snapshot.availableStock) {
                  showToast(
                    `Transfer Qty must be between 1 and ${snapshot.availableStock.toLocaleString()} Pairs.`,
                    'error'
                  );
                  return;
                }
                if (snapshot.targetMode === 'existing' && !snapshot.targetOrderId) {
                  showToast('Please select a Target Active Order.', 'error');
                  return;
                }
                if (snapshot.targetMode === 'new' && !snapshot.newCustomerName.trim()) {
                  showToast('Please select or enter Customer Name for New PO / Order.', 'error');
                  return;
                }

                const executeCuttingStockTransfer = async () => {
                  await runSaveWithLock(async () => {
                    setIsTransferringCuttingStock(true);
                    try {
                      await transferCuttingStockToOrder({
                        sourceOrderId: order.id,
                        sourceArticle: snapshot.article,
                        sourceSize: snapshot.size,
                        qty: qtyNum,
                        date: snapshot.date,
                        targetMode: snapshot.targetMode,
                        targetOrderId: snapshot.targetOrderId || undefined,
                        newCustomerName: snapshot.newCustomerName.trim() || undefined,
                        newOrderNo: snapshot.newOrderNo.trim() || undefined,
                        targetArticle: snapshot.targetArticle.trim() || snapshot.article,
                        notes: snapshot.notes.trim() || undefined
                      });
                      setCuttingStockTransferModal(null);
                    } catch (err: any) {
                      showToast(err?.message || 'Could not transfer cutting stock.', 'error');
                    } finally {
                      setIsTransferringCuttingStock(false);
                    }
                  });
                };

                const cleanTransferDate = (snapshot.date || '').slice(0, 10);
                const isDupTransfer = (cuttingStockTransfers || []).some(t => {
                  if ((t as any).isDeleted) return false;
                  if (t.sourceOrderId !== order.id) return false;
                  if ((t.date || '').slice(0, 10) !== cleanTransferDate) return false;
                  if ((t.sourceArticle || '').trim().toLowerCase() !== snapshot.article.trim().toLowerCase()) return false;
                  if (normalizeArticleSize(t.sourceSize || '') !== normalizeArticleSize(snapshot.size)) return false;
                  if (Math.abs((Number(t.qty) || 0) - qtyNum) >= 0.01) return false;
                  if (snapshot.targetMode === 'existing') {
                    return t.targetOrderId === snapshot.targetOrderId;
                  }
                  return (
                    (t.targetCustomerName || '').trim().toLowerCase() === snapshot.newCustomerName.trim().toLowerCase() &&
                    (!snapshot.newOrderNo.trim() ||
                      (t.targetOrderNo || '').trim().toLowerCase() === snapshot.newOrderNo.trim().toLowerCase())
                  );
                });

                if (isDupTransfer) {
                  const targetOrd = snapshot.targetMode === 'existing'
                    ? orders.find(o => o.id === snapshot.targetOrderId)
                    : undefined;
                  setPendingTransferDuplicate({
                    message: buildSameEntryMessage({
                      date: snapshot.date,
                      actor: targetOrd?.customerName || snapshot.newCustomerName.trim() || order.customerName,
                      article: snapshot.article,
                      size: snapshot.size,
                      qty: qtyNum,
                      orderNo: targetOrd?.orderNo || snapshot.newOrderNo.trim()
                    }),
                    onConfirmAdd: executeCuttingStockTransfer
                  });
                  return;
                }

                await executeCuttingStockTransfer();
              }}
              className="p-5 space-y-3.5 text-xs"
            >
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 font-mono text-emerald-950 flex flex-wrap items-center justify-between gap-2">
                <div>
                  Available Cutting Stock: <strong>{cuttingStockTransferModal.availableStock.toLocaleString()} Pairs</strong>{' '}
                  (Cutting {cuttingStockTransferModal.cuttingReceived.toLocaleString()} &minus; Delivered {cuttingStockTransferModal.delivered.toLocaleString()})
                </div>
                <span
                  className={`font-sans px-2 py-0.5 rounded-md text-[10px] font-black border ${
                    sourceOrderScope === 'export'
                      ? 'bg-blue-50 text-blue-800 border-blue-200'
                      : 'bg-amber-50 text-amber-800 border-amber-200'
                  }`}
                >
                  {sourceOrderScope === 'export'
                    ? 'Showing Export Parties Only - Source Order is Export'
                    : 'Showing Local Parties Only - Source Order is Local'}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setCuttingStockTransferModal(prev => prev ? { ...prev, targetMode: 'existing' } : null)}
                  className={`py-2 px-3 rounded-xl font-bold border cursor-pointer ${
                    cuttingStockTransferModal.targetMode === 'existing'
                      ? 'bg-emerald-700 text-white border-emerald-700'
                      : 'bg-white text-slate-700 border-slate-300'
                  }`}
                >
                  Existing Active Order
                </button>
                <button
                  type="button"
                  onClick={() => setCuttingStockTransferModal(prev => prev ? { ...prev, targetMode: 'new' } : null)}
                  className={`py-2 px-3 rounded-xl font-bold border cursor-pointer ${
                    cuttingStockTransferModal.targetMode === 'new'
                      ? 'bg-emerald-700 text-white border-emerald-700'
                      : 'bg-white text-slate-700 border-slate-300'
                  }`}
                >
                  Create New PO / New Order
                </button>
              </div>

              {cuttingStockTransferModal.targetMode === 'existing' ? (
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Transfer To Active {sourceOrderScope === 'export' ? 'Export' : 'Local'} Order
                  </label>
                  <select
                    required
                    value={cuttingStockTransferModal.targetOrderId}
                    onChange={e => setCuttingStockTransferModal(prev => prev ? { ...prev, targetOrderId: e.target.value } : null)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                  >
                    <option value="">-- Select Active Order --</option>
                    {scopedActiveTargetOrders.map(o => (
                      <option key={o.id} value={o.id}>
                        #{o.orderNo} — {o.customerName}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <SearchablePartyDropdown
                    label="Customer / Party Name *"
                    value={cuttingStockTransferModal.newCustomerName}
                    onChangeName={val => setCuttingStockTransferModal(prev => prev ? { ...prev, newCustomerName: val } : null)}
                    onSelectParty={res => setCuttingStockTransferModal(prev => prev ? { ...prev, newCustomerName: res.name } : null)}
                    ledgerFilter={sourceOrderScope}
                    defaultCreateScope={sourceOrderScope}
                    lockCreateScope={true}
                    placeholder={
                      sourceOrderScope === 'export'
                        ? 'Search Export Party Only...'
                        : 'Search Local Party Only...'
                    }
                    required
                  />
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">New Order / PO No (Optional)</label>
                    <input
                      type="text"
                      value={cuttingStockTransferModal.newOrderNo}
                      onChange={e => setCuttingStockTransferModal(prev => prev ? { ...prev, newOrderNo: e.target.value } : null)}
                      placeholder="Auto-generate next order number"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block font-bold text-slate-700 mb-1">Target Article (Editable)</label>
                <input
                  type="text"
                  required
                  value={cuttingStockTransferModal.targetArticle}
                  onChange={e => setCuttingStockTransferModal(prev => prev ? { ...prev, targetArticle: e.target.value } : null)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Transfer Qty *</label>
                  <input
                    type="number"
                    min={1}
                    max={cuttingStockTransferModal.availableStock}
                    required
                    value={cuttingStockTransferModal.qty}
                    onChange={e => setCuttingStockTransferModal(prev => prev ? { ...prev, qty: e.target.value } : null)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Date *</label>
                  <input
                    type="date"
                    required
                    value={cuttingStockTransferModal.date}
                    onChange={e => setCuttingStockTransferModal(prev => prev ? { ...prev, date: e.target.value } : null)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Note</label>
                <input
                  type="text"
                  value={cuttingStockTransferModal.notes}
                  onChange={e => setCuttingStockTransferModal(prev => prev ? { ...prev, notes: e.target.value } : null)}
                  placeholder="Optional transfer note"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={isTransferringCuttingStock}
                  onClick={() => setCuttingStockTransferModal(null)}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-200 hover:bg-slate-300 text-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isTransferringCuttingStock || isSaveLocked}
                  className="px-4 py-2 rounded-xl text-xs font-black bg-emerald-700 hover:bg-emerald-800 text-white cursor-pointer disabled:opacity-50"
                >
                  {isTransferringCuttingStock || isSaveLocked ? 'Transferring...' : 'Confirm Transfer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DUPLICATE DELIVERY CONFIRMATION MODAL */}
      <DuplicateConfirmModal
        isOpen={Boolean(pendingDuplicateDelivery)}
        title="Duplicate Entry?"
        message={pendingDuplicateDelivery?.message || ''}
        confirmLabel="Yes, Add Entry"
        cancelLabel="No, Cancel"
        isBusy={isSavingDelivery || isSavingBulkDeliver || isSaveLocked}
        onConfirmYes={async () => {
          const pending = pendingDuplicateDelivery;
          setPendingDuplicateDelivery(null);
          if (!pending) return;
          if (pending.mode === 'bulk') {
            await proceedBulkDeliveryAfterDupCheck(
              pending.payload.cleanDate,
              pending.payload.cleanPass,
              pending.payload.itemsToDeliver,
              pending.payload.combinedByArtSize,
              true
            );
          } else {
            await proceedQuickDeliveryAfterDupCheck({ ...pending.payload, allowDuplicate: true });
          }
        }}
        onCancelNo={() => setPendingDuplicateDelivery(null)}
      />

      {/* DUPLICATE TRANSFER CONFIRMATION MODAL */}
      <DuplicateConfirmModal
        isOpen={Boolean(pendingTransferDuplicate)}
        title="Duplicate Entry?"
        message={pendingTransferDuplicate?.message || ''}
        confirmLabel="Yes, Add Entry"
        cancelLabel="No, Cancel"
        isBusy={isTransferringExtra || isTransferringCuttingStock || isSaveLocked}
        onConfirmYes={async () => {
          const pending = pendingTransferDuplicate;
          setPendingTransferDuplicate(null);
          if (pending) await pending.onConfirmAdd();
        }}
        onCancelNo={() => setPendingTransferDuplicate(null)}
      />

      {/* ORDER BILLS LIST MODAL (Clicked from Summary Patti or BILL Column) */}
      {isOrderBillsModalOpen && (() => {
        const articleFilteredBills = billModalArticleFilter
          ? orderExportBills.filter(
              b =>
                !b.items?.length ||
                b.items.some(i => (i.article || '').trim().toLowerCase() === billModalArticleFilter.trim().toLowerCase())
            )
          : orderExportBills;
        const activeBillsCount = articleFilteredBills.filter(b => !b.isCancelled).length;
        const cancelledBillsCount = articleFilteredBills.filter(b => Boolean(b.isCancelled)).length;
        const displayedBills = articleFilteredBills.filter(b => {
          if (billModalStatusFilter === 'active') return !b.isCancelled;
          if (billModalStatusFilter === 'cancelled') return Boolean(b.isCancelled);
          return true;
        });
        return (
          <div
            onClick={e => {
              if (e.target === e.currentTarget) setIsOrderBillsModalOpen(false);
            }}
            className="fixed inset-0 z-[105] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
          >
            <div className="w-full max-w-2xl rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
              <div className="px-5 py-4 bg-blue-900 text-white flex items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-black text-sm flex items-center gap-2">
                    <Receipt className="w-4 h-4 text-blue-300" />
                    <span>Bills Linked to Order #{order.orderNo} ({displayedBills.length})</span>
                  </h3>
                  {billModalArticleFilter && (
                    <button
                      type="button"
                      onClick={() => setBillModalArticleFilter(null)}
                      className="rounded-md bg-white/15 hover:bg-white/25 px-2 py-0.5 text-[10px] font-bold text-white cursor-pointer"
                    >
                      Article: {billModalArticleFilter} &times; Show All
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsOrderBillsModalOpen(false)}
                    className="p-1 rounded-lg hover:bg-white/20 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <div className="px-5 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setBillModalStatusFilter('all')}
                  className={`px-3 py-1 rounded-lg text-[11px] font-bold border cursor-pointer transition ${
                    billModalStatusFilter === 'all'
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                  }`}
                >
                  All Bills ({articleFilteredBills.length})
                </button>
                <button
                  type="button"
                  onClick={() => setBillModalStatusFilter('active')}
                  className={`px-3 py-1 rounded-lg text-[11px] font-bold border cursor-pointer transition ${
                    billModalStatusFilter === 'active'
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-white text-emerald-700 border-emerald-300 hover:bg-emerald-50'
                  }`}
                >
                  Show Active Bills ({activeBillsCount})
                </button>
                <button
                  type="button"
                  onClick={() => setBillModalStatusFilter('cancelled')}
                  className={`px-3 py-1 rounded-lg text-[11px] font-bold border cursor-pointer transition ${
                    billModalStatusFilter === 'cancelled'
                      ? 'bg-rose-600 text-white border-rose-600'
                      : 'bg-white text-rose-700 border-rose-300 hover:bg-rose-50'
                  }`}
                >
                  Show Cancelled Delivery Bills ({cancelledBillsCount})
                </button>
              </div>
              <div className="p-5 max-h-[65vh] overflow-y-auto space-y-3">
                {displayedBills.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-500">
                    {billModalStatusFilter === 'cancelled'
                      ? 'No Cancelled Delivery Bills found for this order.'
                      : billModalStatusFilter === 'active'
                      ? 'No Active Bills found for this order.'
                      : 'No bills have been created for this order yet. Create bills from the Ledger Book page.'}
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
                    {displayedBills.map(bill => {
                      const isCancelled = Boolean(bill.isCancelled);
                      const paid = bill.status === 'paid' ? bill.billAmount : Number(bill.paidAmount) || 0;
                      const isPaid = !isCancelled && paid >= bill.billAmount && bill.billAmount > 0;
                      const latestMove = bill.moveHistory && bill.moveHistory.length > 0
                        ? bill.moveHistory[bill.moveHistory.length - 1]
                        : null;
                      return (
                        <div
                          key={bill.id}
                          className={`p-3.5 flex flex-wrap items-center justify-between gap-3 ${
                            isCancelled ? 'bg-rose-50/70' : 'bg-white hover:bg-slate-50'
                          }`}
                        >
                          <div className="space-y-1 flex-1 min-w-[240px]">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`font-mono font-black text-sm ${
                                  isCancelled ? 'line-through text-rose-700' : 'text-blue-800'
                                }`}
                              >
                                {bill.billNo}
                              </span>
                              {isCancelled ? (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-black border bg-rose-600 text-white border-rose-700 uppercase">
                                  DELIVERY CANCELLED - GOODS NOT DELIVERED
                                </span>
                              ) : (
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                    isPaid
                                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                      : 'bg-rose-50 text-rose-700 border-rose-200'
                                  }`}
                                >
                                  {isPaid ? 'Paid' : 'Unpaid'}
                                </span>
                              )}
                              <span className="text-[11px] font-mono text-slate-500">{formatDate(bill.date)}</span>
                            </div>
                            <div className="text-xs text-slate-700 font-semibold">
                              Customer: <strong className="text-slate-900">{bill.companyName || order.customerName}</strong>
                              {isCancelled ? (
                                <span className="ml-2 text-rose-700 font-black">
                                  &bull; Billed: 0 Pairs
                                </span>
                              ) : (
                                <span className="text-slate-500"> &bull; Admin code required to view rate &amp; amount</span>
                              )}
                            </div>
                            {isCancelled && (
                              <div className="text-[11px] font-semibold text-rose-800 bg-rose-100/80 border border-rose-200 rounded-lg px-2.5 py-1.5">
                                This bill&apos;s goods were deleted or cancelled. This bill is no longer valid.
                              </div>
                            )}
                            {latestMove && (
                              <div className="text-[11px] font-bold text-indigo-700">
                                Bill Moved From {latestMove.fromCustomerName} to {latestMove.toCustomerName} on {formatDate(latestMove.movedAt)}
                              </div>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            {isCancelled && (
                              <button
                                type="button"
                                onClick={() => setCancelReasonPopupBill(bill)}
                                className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer inline-flex items-center gap-1"
                              >
                                <Ban className="w-3 h-3" />
                                <span>View Cancel Reason</span>
                              </button>
                            )}
                            {!isCancelled && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    requestBillUnlock(() => {
                                      setMoveBillTarget(bill);
                                    });
                                  }}
                                  className="px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-bold cursor-pointer inline-flex items-center gap-1"
                                >
                                  <ArrowRightLeft className="w-3 h-3" />
                                  <span>Move Bill</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    requestBillUnlock(() => {
                                      setCancelBillReason('Delivery Deleted by User - Delivered by Mistake');
                                      setCancelBillTarget(bill);
                                    });
                                  }}
                                  className="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold cursor-pointer inline-flex items-center gap-1"
                                >
                                  <Ban className="w-3 h-3" />
                                  <span>Mark Delivery as Cancelled</span>
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                requestBillUnlock(() => {
                                  setSelectedOrderBillDetail(bill);
                                });
                              }}
                              className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold cursor-pointer"
                            >
                              View Detail
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                requestBillUnlock(() => {
                                  setIsOrderBillsModalOpen(false);
                                  setSelectedExportBillId(bill.id);
                                  setActiveModule('khata');
                                });
                              }}
                              className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
                            >
                              Open in Ledger
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
              <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsOrderBillsModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-200 hover:bg-slate-300 text-slate-800 cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* SINGLE BILL DETAIL POPUP (Opened when clicking Bill No: EXP-003 etc. in BILL column) */}
      {selectedOrderBillDetail && (() => {
        const b = exportBills.find(x => x.id === selectedOrderBillDetail.id) || selectedOrderBillDetail;
        const isCancelled = Boolean(b.isCancelled);
        const paid = b.status === 'paid' ? b.billAmount : Number(b.paidAmount) || 0;
        const due = Math.max(0, (Number(b.billAmount) || 0) - paid);
        const isPaid = !isCancelled && paid >= b.billAmount && b.billAmount > 0;
        return (
          <div
            onClick={e => {
              if (e.target === e.currentTarget) setSelectedOrderBillDetail(null);
            }}
            className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs overflow-y-auto"
          >
            <div
              onClick={e => e.stopPropagation()}
              className={`w-full max-w-2xl rounded-2xl bg-white shadow-2xl border overflow-hidden my-auto ${
                isCancelled ? 'border-rose-300' : 'border-blue-200'
              }`}
            >
              <div className={`px-5 py-4 text-white flex items-center justify-between gap-2 ${isCancelled ? 'bg-rose-700' : 'bg-blue-700'}`}>
                <div>
                  <h3 className="font-black text-base flex items-center gap-2">
                    <Receipt className="w-4 h-4 text-white/80" />
                    <span className={isCancelled ? 'line-through' : ''}>Bill {b.billNo}</span>
                    <span>— {b.companyName}</span>
                    {isCancelled && (
                      <span className="px-2 py-0.5 rounded bg-white text-rose-700 text-[10px] font-black uppercase">
                        DELIVERY CANCELLED
                      </span>
                    )}
                  </h3>
                  <p className="text-[11px] text-white/85 mt-0.5">
                    Date: {formatDate(b.date)} {b.orderNo ? `• Order #${b.orderNo}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedOrderBillDetail(null)}
                  className="p-1 rounded-lg hover:bg-white/20 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-5 space-y-4 text-xs">
                {isCancelled && (
                  <div className="rounded-xl border-2 border-rose-300 bg-rose-50 p-3.5 text-rose-900 space-y-1.5">
                    <div className="font-black text-xs uppercase flex items-center gap-1.5 text-rose-700">
                      <Ban className="w-4 h-4 shrink-0" />
                      <span>DELIVERY CANCELLED - GOODS NOT DELIVERED</span>
                    </div>
                    <div className="text-xs font-bold text-rose-800">
                      This bill&apos;s goods were deleted or cancelled. This bill is no longer valid.
                    </div>
                    <div className="text-[11px] font-semibold text-rose-800">
                      Cancel Date: <strong>{b.cancelledAt ? formatDate(b.cancelledAt.slice(0, 10)) : formatDate(b.date)}</strong> &bull; Reason:{' '}
                      <strong>{b.cancelReason || 'Delivery Deleted by User - Delivered by Mistake'}</strong>
                    </div>
                  </div>
                )}

                {b.moveHistory && b.moveHistory.length > 0 && (
                  <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-3 text-indigo-900 space-y-1">
                    {b.moveHistory.map((mh, mIdx) => (
                      <div key={mIdx} className="text-[11px] font-bold">
                        Bill Moved From <span className="underline">{mh.fromCustomerName}</span>
                        {mh.fromOrderNo ? ` (${mh.fromOrderNo})` : ''} to <span className="underline">{mh.toCustomerName}</span>
                        {mh.toOrderNo ? ` (${mh.toOrderNo})` : ''} on <strong>{formatDate(mh.movedAt)}</strong>
                        {mh.reason ? ` — Reason: ${mh.reason}` : ''}
                      </div>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
                  <div>
                    <span className="text-[10px] font-bold uppercase text-slate-500 block">Total Pairs</span>
                    <span className="text-sm font-black font-mono text-slate-900">{Number(b.totalPairs || 0).toLocaleString()} Pairs</span>
                    {isCancelled && Number(b.originalTotalPairs || 0) > 0 && (
                      <span className="block text-[10px] font-mono line-through text-rose-500">
                        {Number(b.originalTotalPairs).toLocaleString()} Pairs
                      </span>
                    )}
                  </div>
                  <div>
                    <span className="text-[10px] font-bold uppercase text-slate-500 block">Bill Amount</span>
                    <span className={`text-sm font-black font-mono ${isCancelled ? 'text-rose-700' : 'text-blue-700'}`}>
                      Rs. {Number(b.billAmount || 0).toLocaleString()}
                    </span>
                    {isCancelled && Number(b.originalBillAmount || 0) > 0 && (
                      <span className="block text-[10px] font-mono line-through text-rose-500">
                        Rs. {Number(b.originalBillAmount).toLocaleString()}
                      </span>
                    )}
                  </div>
                  <div>
                    <span className="text-[10px] font-bold uppercase text-slate-500 block">Paid</span>
                    <span className="text-sm font-black font-mono text-emerald-700">Rs. {paid.toLocaleString()}</span>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold uppercase text-slate-500 block">Status</span>
                    {isCancelled ? (
                      <span className="inline-block mt-0.5 px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-rose-600 text-white">
                        Cancelled
                      </span>
                    ) : (
                      <span className={`inline-block mt-0.5 px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${isPaid ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
                        {isPaid ? 'Paid' : `Due: Rs. ${due.toLocaleString()}`}
                      </span>
                    )}
                  </div>
                </div>

                {b.items && b.items.length > 0 && (
                  <div className="rounded-xl border border-slate-200 overflow-hidden">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-600 uppercase text-[10px]">
                        <tr>
                          <th className="py-2 px-3">Article</th>
                          <th className="py-2 px-3">Size</th>
                          <th className="py-2 px-3 text-right">Qty</th>
                          <th className="py-2 px-3 text-right">Rate</th>
                          <th className="py-2 px-3 text-right">Amount</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {b.items.map((it, idx) => (
                          <tr key={it.id || idx} className={isCancelled ? 'opacity-60 line-through' : ''}>
                            <td className="py-2 px-3 font-bold text-slate-900">{it.article}</td>
                            <td className="py-2 px-3 font-mono text-slate-600">{it.size || 'Standard'}</td>
                            <td className="py-2 px-3 text-right font-mono font-bold text-slate-900">{Number(it.qty || 0).toLocaleString()}</td>
                            <td className="py-2 px-3 text-right font-mono text-slate-700">Rs. {Number(it.rate || 0).toLocaleString()}</td>
                            <td className="py-2 px-3 text-right font-mono font-black text-slate-900">Rs. {Number(it.amount || 0).toLocaleString()}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {b.ledgerScope === 'local' && (() => {
                  const ordParty = parties.find(p => p.id === b.partyId) || null;
                  const ordSubTotal =
                    b.subTotal !== undefined
                      ? Number(b.subTotal) || 0
                      : b.items && b.items.length > 0
                        ? b.items.reduce(
                            (s, it) => s + (it.rowType === 'minus' ? -(Number(it.amount) || 0) : (Number(it.amount) || 0)),
                            0
                          )
                        : (Number(b.billAmount) || 0);
                  const ordSummary = computeBillSummaryData({
                    mode: b.entryType === 'give' ? 'receive' : 'sale',
                    billId: b.id,
                    billDate: b.date,
                    billCreatedAt: b.createdAt,
                    subTotal: ordSubTotal,
                    othersAmount: b.othersAmount,
                    specialDiscount: b.specialDiscount,
                    advanceAmount: b.advanceAmount,
                    expenseAmount: b.expenseAmount,
                    cashExpenseAmount: b.cashExpenseAmount,
                    billPaidAmount: b.paidAmount,
                    isPaidStatus: b.status === 'paid',
                    isCancelled,
                    party: ordParty,
                    partyTransactions,
                    preBalanceOverride: b.preBalanceSnapshot
                  });
                  return (
                    <LocalBillSummaryBox
                      currency={settings.currency}
                      summary={ordSummary}
                      advanceNote={b.advanceNote}
                      expenseNote={b.expenseNote}
                      cashExpenseNote={b.cashExpenseNote}
                      isCancelled={isCancelled}
                      onSaveAdjustments={async payload => {
                        const updated = await updateLocalBillSummaryAdjustments(b.id, payload);
                        setSelectedOrderBillDetail(updated);
                      }}
                    />
                  );
                })()}

                {b.description && (
                  <div className="text-xs text-slate-600 bg-slate-50 rounded-xl px-3.5 py-2 border border-slate-200">
                    <strong>Details:</strong> {b.description}
                  </div>
                )}
              </div>
              <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  {!isCancelled && (
                    <>
                      <button
                        type="button"
                        onClick={() => setMoveBillTarget(b)}
                        className="px-3.5 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer inline-flex items-center gap-1.5"
                      >
                        <ArrowRightLeft className="w-3.5 h-3.5" />
                        <span>Move Bill To Another Order</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCancelBillReason('Delivery Deleted by User - Delivered by Mistake');
                          setCancelBillTarget(b);
                        }}
                        className="px-3.5 py-2 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white cursor-pointer inline-flex items-center gap-1.5"
                      >
                        <Ban className="w-3.5 h-3.5" />
                        <span>Mark Delivery as Cancelled</span>
                      </button>
                    </>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedOrderBillDetail(null);
                      setIsOrderBillsModalOpen(false);
                      setSelectedExportBillId(b.id);
                      setActiveModule('khata');
                    }}
                    className="px-4 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white cursor-pointer"
                  >
                    Open in Ledger
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedOrderBillDetail(null)}
                    className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-200 hover:bg-slate-300 text-slate-800 cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* BALANCE TRANSFER MODAL (Size-wise Balance Transfer To New / Existing Order) */}
      {balanceTransferModal && (
        <div
          onClick={e => {
            if (e.target === e.currentTarget && !isTransferringBalance) setBalanceTransferModal(null);
          }}
          className="fixed inset-0 z-[105] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-4 bg-emerald-700 text-white flex items-center justify-between">
              <h3 className="font-black text-sm flex items-center gap-2">
                <ArrowRightLeft className="w-4 h-4" />
                <span>Transfer Balance &bull; {balanceTransferModal.article} (Size {balanceTransferModal.size})</span>
              </h3>
              <button
                type="button"
                disabled={isTransferringBalance}
                onClick={() => setBalanceTransferModal(null)}
                className="p-1 rounded-lg hover:bg-white/20 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!balanceTransferModal || !transferOrderBalance || isTransferringBalance || isSaveLocked) return;
                const qtyNum = Math.round(Number(balanceTransferModal.qty) || 0);
                if (qtyNum <= 0 || qtyNum > balanceTransferModal.availableBalance) {
                  showToast(
                    `Quantity must be between 1 and ${balanceTransferModal.availableBalance.toLocaleString()} Pairs.`,
                    'error'
                  );
                  return;
                }
                if (balanceTransferModal.targetMode === 'existing' && !balanceTransferModal.targetOrderId) {
                  showToast('Please select a Target Order.', 'error');
                  return;
                }
                if (balanceTransferModal.targetMode === 'new' && !balanceTransferModal.newCustomerName.trim()) {
                  showToast('Please enter Customer Name for the New Order.', 'error');
                  return;
                }
                await runSaveWithLock(async () => {
                  setIsTransferringBalance(true);
                  try {
                    await transferOrderBalance({
                      sourceOrderId: order.id,
                      article: balanceTransferModal.article,
                      targetArticle: balanceTransferModal.targetArticle.trim() || balanceTransferModal.article,
                      sourceSize: balanceTransferModal.size,
                      targetSize: balanceTransferModal.targetSize.trim() || balanceTransferModal.size,
                      qty: qtyNum,
                      date: balanceTransferModal.date,
                      targetMode: balanceTransferModal.targetMode,
                      targetOrderId: balanceTransferModal.targetOrderId || undefined,
                      newCustomerName: balanceTransferModal.newCustomerName.trim() || undefined,
                      newOrderNo: balanceTransferModal.newOrderNo.trim() || undefined,
                      notes: balanceTransferModal.notes.trim() || undefined
                    });
                    showToast(`Transferred ${qtyNum.toLocaleString()} Pairs balance from Size ${balanceTransferModal.size}.`);
                    setBalanceTransferModal(null);
                  } catch (err: any) {
                    showToast(err?.message || 'Could not transfer order balance.', 'error');
                  } finally {
                    setIsTransferringBalance(false);
                  }
                });
              }}
              className="p-5 space-y-3.5 text-xs"
            >
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 font-mono text-emerald-900 flex flex-wrap items-center justify-between gap-2">
                <div>
                  Available Balance: <strong>{balanceTransferModal.availableBalance.toLocaleString()} Pairs</strong>{' '}
                  (Ordered {balanceTransferModal.ordered.toLocaleString()} &minus; Delivered {balanceTransferModal.delivered.toLocaleString()})
                </div>
                <span
                  className={`font-sans px-2 py-0.5 rounded-md text-[10px] font-black border ${
                    sourceOrderScope === 'export'
                      ? 'bg-blue-50 text-blue-800 border-blue-200'
                      : 'bg-amber-50 text-amber-800 border-amber-200'
                  }`}
                >
                  {sourceOrderScope === 'export'
                    ? 'Showing Export Parties Only - Source Order is Export'
                    : 'Showing Local Parties Only - Source Order is Local'}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setBalanceTransferModal(prev => prev ? { ...prev, targetMode: 'new' } : null)}
                  className={`py-2 px-3 rounded-xl font-bold border cursor-pointer ${
                    balanceTransferModal.targetMode === 'new'
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-white text-slate-700 border-slate-300'
                  }`}
                >
                  Transfer to New Order
                </button>
                <button
                  type="button"
                  onClick={() => setBalanceTransferModal(prev => prev ? { ...prev, targetMode: 'existing' } : null)}
                  className={`py-2 px-3 rounded-xl font-bold border cursor-pointer ${
                    balanceTransferModal.targetMode === 'existing'
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-white text-slate-700 border-slate-300'
                  }`}
                >
                  Transfer to Existing Order
                </button>
              </div>

              {balanceTransferModal.targetMode === 'existing' ? (
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Select Target {sourceOrderScope === 'export' ? 'Export' : 'Local'} Order
                  </label>
                  <select
                    required
                    value={balanceTransferModal.targetOrderId}
                    onChange={e => setBalanceTransferModal(prev => prev ? { ...prev, targetOrderId: e.target.value } : null)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                  >
                    <option value="">-- Select Order --</option>
                    {scopedActiveTargetOrders.map(o => (
                      <option key={o.id} value={o.id}>
                        #{o.orderNo} — {o.customerName}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <SearchablePartyDropdown
                      label="Customer Name *"
                      value={balanceTransferModal.newCustomerName}
                      onChangeName={val => setBalanceTransferModal(prev => prev ? { ...prev, newCustomerName: val } : null)}
                      onSelectParty={res => setBalanceTransferModal(prev => prev ? { ...prev, newCustomerName: res.name } : null)}
                      ledgerFilter={sourceOrderScope}
                      defaultCreateScope={sourceOrderScope}
                      lockCreateScope={true}
                      placeholder={
                        sourceOrderScope === 'export'
                          ? 'Select Export Customer...'
                          : 'Select Local Customer...'
                      }
                      required
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">New Order No (Optional)</label>
                    <input
                      type="text"
                      value={balanceTransferModal.newOrderNo}
                      placeholder="Auto"
                      onChange={e => setBalanceTransferModal(prev => prev ? { ...prev, newOrderNo: e.target.value } : null)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block font-bold text-slate-700 mb-1">Target Article (Editable)</label>
                <input
                  type="text"
                  required
                  value={balanceTransferModal.targetArticle}
                  onChange={e => setBalanceTransferModal(prev => prev ? { ...prev, targetArticle: e.target.value } : null)}
                  placeholder="Enter Article for Target Order"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
                />
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Qty to Transfer</label>
                  <input
                    type="number"
                    min={1}
                    max={balanceTransferModal.availableBalance}
                    required
                    value={balanceTransferModal.qty}
                    onChange={e => setBalanceTransferModal(prev => prev ? { ...prev, qty: e.target.value } : null)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Target Size</label>
                  <input
                    type="text"
                    required
                    value={balanceTransferModal.targetSize}
                    onChange={e => setBalanceTransferModal(prev => prev ? { ...prev, targetSize: e.target.value } : null)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Date</label>
                  <input
                    type="date"
                    required
                    value={balanceTransferModal.date}
                    onChange={e => setBalanceTransferModal(prev => prev ? { ...prev, date: e.target.value } : null)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Notes (Optional)</label>
                <input
                  type="text"
                  value={balanceTransferModal.notes}
                  onChange={e => setBalanceTransferModal(prev => prev ? { ...prev, notes: e.target.value } : null)}
                  placeholder="e.g. Shift remaining pairs to next shipment"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={isTransferringBalance}
                  onClick={() => setBalanceTransferModal(null)}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-200 hover:bg-slate-300 text-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isTransferringBalance || isSaveLocked}
                  className="px-4 py-2 rounded-xl text-xs font-black bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer disabled:opacity-50"
                >
                  {isTransferringBalance || isSaveLocked ? 'Saving...' : 'Confirm Transfer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <PrivateKeyDeleteModal
        isOpen={Boolean(pendingDeleteCuttingRow)}
        title="Delete Cutting Entry?"
        itemLabel={
          pendingDeleteCuttingRow
            ? `${pendingDeleteCuttingRow.article} (Size ${pendingDeleteCuttingRow.size}) · ${pendingDeleteCuttingRow.qty.toLocaleString()} Pairs`
            : undefined
        }
        description="Are you sure you want to delete this Cutting? It will be deleted from Stock, Order and Ledger also."
        confirmButtonLabel="Yes, Delete"
        onClose={() => setPendingDeleteCuttingRow(null)}
        onConfirm={async reason => {
          if (!pendingDeleteCuttingRow) return;
          const row = pendingDeleteCuttingRow;
          if (row.type === 'RETURN') {
            await deleteCuttingReturn(row.id, { reason });
          } else if (row.isLegacyCut) {
            await deleteCutting(row.id, { reason });
          } else {
            await deleteCuttingEntry(row.id, { reason });
          }
          setPendingDeleteCuttingRow(null);
        }}
      />

      <PrivateKeyDeleteModal
        isOpen={isBulkCuttingDeleteOpen}
        title="Delete Selected Items?"
        itemLabel={`${selectedCuttingRowIds.length} Cutting Entries`}
        description="Are you sure you want to delete the selected cutting entries? They will be deleted from Stock, Order and Ledger also."
        confirmButtonLabel={`Delete Selected (${selectedCuttingRowIds.length})`}
        wrongKeyMessage="Wrong Delete Key"
        onClose={() => setIsBulkCuttingDeleteOpen(false)}
        onConfirm={async reason => {
          const allRows = cuttingArticleGroups.flatMap(g => g.rows);
          const targets = allRows.filter(
            r => selectedCuttingRowIds.includes(r.id) && r.type !== 'TRANSFER_OUT'
          );
          let count = 0;
          for (const row of targets) {
            if (row.type === 'RETURN') {
              await deleteCuttingReturn(row.id, { reason });
            } else if (row.isLegacyCut) {
              await deleteCutting(row.id, { reason });
            } else {
              await deleteCuttingEntry(row.id, { reason });
            }
            count++;
          }
          setSelectedCuttingRowIds([]);
          setIsBulkCuttingDeleteOpen(false);
          showToast(`${count} Items Deleted Successfully`);
        }}
      />

      {cancelReasonPopupBill && (
        <div
          onClick={e => {
            if (e.target === e.currentTarget) setCancelReasonPopupBill(null);
          }}
          className="fixed inset-0 z-[125] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md rounded-2xl bg-white border border-rose-200 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-rose-700 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Ban className="w-5 h-5" />
                <h3 className="font-black text-sm">
                  <span className="line-through mr-1.5">{cancelReasonPopupBill.billNo}</span>
                  Cancel Reason
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setCancelReasonPopupBill(null)}
                className="p-1 rounded hover:bg-white/20 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 space-y-1">
                <div className="text-[11px] font-black text-rose-700 uppercase">
                  DELIVERY CANCELLED - GOODS NOT DELIVERED
                </div>
                <p className="text-rose-800 font-semibold">
                  This bill&apos;s goods were deleted or cancelled. This bill is no longer valid.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-50 border border-slate-200 p-3">
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-500 block">Billed</span>
                  <span className="font-mono font-black text-slate-900">0 Pairs</span>
                  {Number(cancelReasonPopupBill.originalTotalPairs || 0) > 0 && (
                    <span className="block text-[10px] font-mono line-through text-rose-500">
                      Original: {Number(cancelReasonPopupBill.originalTotalPairs).toLocaleString()} Pairs
                    </span>
                  )}
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-500 block">Cancel Date</span>
                  <span className="font-mono font-bold text-slate-900">
                    {cancelReasonPopupBill.cancelledAt
                      ? formatDate(cancelReasonPopupBill.cancelledAt.slice(0, 10))
                      : formatDate(cancelReasonPopupBill.date)}
                  </span>
                </div>
              </div>
              <div>
                <span className="text-[10px] font-black uppercase text-slate-500 block mb-1">Cancel Reason</span>
                <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 font-bold text-slate-900">
                  {cancelReasonPopupBill.cancelReason || 'Delivery Deleted by User - Delivered by Mistake'}
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    const target = cancelReasonPopupBill;
                    setCancelReasonPopupBill(null);
                    openOrderBillById(target.id);
                  }}
                  className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs cursor-pointer"
                >
                  View Full Bill
                </button>
                <button
                  type="button"
                  onClick={() => setCancelReasonPopupBill(null)}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-black text-xs cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {cancelBillTarget && (
        <div
          onClick={e => {
            if (e.target === e.currentTarget && !isCancellingBill) setCancelBillTarget(null);
          }}
          className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md rounded-2xl bg-white border border-rose-200 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-rose-600 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Ban className="w-5 h-5" />
                <h3 className="font-black text-sm">Mark Delivery as Cancelled ({cancelBillTarget.billNo})</h3>
              </div>
              <button
                type="button"
                disabled={isCancellingBill}
                onClick={() => setCancelBillTarget(null)}
                className="p-1 rounded hover:bg-white/20 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-xs">
              <p className="text-sm font-black text-slate-900">
                Cancel delivery for this bill (goods not delivered)?
              </p>
              <p className="text-slate-600">
                This bill will remain in records marked <strong>DELIVERY CANCELLED - GOODS NOT DELIVERED</strong> (Billed: 0 Pairs, Rs. 0) and its delivered quantity will be cancelled from the customer order.
              </p>
              <div>
                <label className="block text-[11px] font-black uppercase text-slate-600 mb-1">Reason (Optional)</label>
                <input
                  type="text"
                  value={cancelBillReason}
                  onChange={e => setCancelBillReason(e.target.value)}
                  placeholder="Delivery Deleted by User - Delivered by Mistake"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-medium text-slate-900"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={isCancellingBill}
                  onClick={() => setCancelBillTarget(null)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs cursor-pointer"
                >
                  No
                </button>
                <button
                  type="button"
                  disabled={isCancellingBill}
                  onClick={async () => {
                    if (!cancelBillTarget || isCancellingBill) return;
                    setIsCancellingBill(true);
                    try {
                      const updated = await cancelExportBill(
                        cancelBillTarget.id,
                        cancelBillReason.trim() || 'Delivery Deleted by User - Delivered by Mistake'
                      );
                      if (selectedOrderBillDetail?.id === updated.id) {
                        setSelectedOrderBillDetail(updated);
                      }
                      setCancelBillTarget(null);
                    } catch (err: any) {
                      showToast(err?.message || 'Could not cancel bill.', 'error');
                    } finally {
                      setIsCancellingBill(false);
                    }
                  }}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-black text-xs cursor-pointer disabled:opacity-50"
                >
                  {isCancellingBill ? 'Cancelling...' : 'Yes, Cancel Delivery'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <MoveBillToOrderModal
        isOpen={Boolean(moveBillTarget)}
        bill={moveBillTarget}
        onClose={() => setMoveBillTarget(null)}
        onMoved={() => {
          setSelectedOrderBillDetail(null);
          setMoveBillTarget(null);
        }}
      />

      <ActionConfirmModal
        isOpen={Boolean(balanceTransferToDelete)}
        mode="confirm"
        title="Undo Balance Transfer?"
        message="Are you sure you want to undo this balance transfer? Stock and order balances will be reverted."
        itemLabel={balanceTransferToDelete?.summary}
        confirmText="Yes, Undo Transfer"
        onClose={() => setBalanceTransferToDelete(null)}
        onConfirm={async () => {
          if (balanceTransferToDelete && deleteBalanceTransfer) {
            await deleteBalanceTransfer(balanceTransferToDelete.id);
          }
          setBalanceTransferToDelete(null);
        }}
      />
    </div>
  );
};
