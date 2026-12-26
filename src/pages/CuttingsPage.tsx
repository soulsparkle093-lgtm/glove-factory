import React, { useState, useMemo, useEffect, useRef } from 'react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { openPdfInViewer } from '../utils/pdfViewerBus';
import { 
  Scissors, 
  Search, 
  Plus, 
  CheckCircle2, 
  Clock, 
  Trash2, 
  ArrowLeft, 
  User, 
  Phone, 
  FileText, 
  Boxes, 
  Calendar, 
  Building, 
  Layers, 
  Tag, 
  Check, 
  ArrowDownLeft, 
  ArrowUpRight,
  BookOpen,
  X,
  AlertCircle,
  Pencil,
  Loader2,
  RotateCcw,
  Minus,
  AlertTriangle,
  Download,
  Link2,
  Unlink,
  Wallet
} from 'lucide-react';
import { useFactory } from '../context/FactoryContext';
import { addDaysToYMD, formatDate, getTodayKarachiDate, safeStringCompare, toPlainDateYMD } from '../utils/factoryFormatters';
import { AdvanceEntry, CustomerOrder, Cutter, CutterCategory, CuttingEntry, CuttingTransaction } from '../types/factory';
import { collection, db, deleteDoc, doc, getDoc, onSnapshot, runTransaction, serverTimestamp, updateDoc } from '../firebase';
import { DragScrollDiv } from '../hooks/useDragToScroll';
import { PrivateKeyDeleteModal } from '../components/common/PrivateKeyDeleteModal';
import { BulkDeleteBar } from '../components/common/BulkDeleteControls';
import { DuplicateConfirmModal } from '../components/common/DuplicateConfirmModal';
import { buildSameEntryMessage, findRecentDuplicateEntry, useSubmitLock } from '../utils/formHelpers';
import { exportStyledExcelTable, StyledExcelRow } from '../utils/styledExcelExport';
import { openArticleCuttingPdfPreview } from '../utils/articlePdfHelper';
import { findAdvancePartiesForCutter, getCutterAdvanceSummary } from '../utils/advanceLedger';
import { DateInputDMY } from '../components/common/DateInputDMY';
import { AllPartiesPdfOptionsModal } from '../components/khata/AllPartiesPdfOptionsModal';
import { downloadCuttingPaymentListPdf } from '../utils/exportLedgerPdf';
import { getBalanceColor } from '../utils/ledgerBalanceColor';

const formatConfirmationDate = (value: string): string => {
  const clean = toPlainDateYMD(value);
  if (!clean) return formatDate(value);
  const [year, month, day] = clean.split('-');
  return `${day}-${month}-${year.slice(-2)}`;
};

const getCutterLedgerName = (cutter: Cutter): string => {
  const legacyDefault = `${cutter.name} Ka Khata`;
  return !cutter.khataName || cutter.khataName.trim().toLowerCase() === legacyDefault.toLowerCase()
    ? `${cutter.name} Ledger`
    : cutter.khataName.replace(/\s+ka\s+khata$/i, ' Ledger');
};

interface CuttingsPageProps {
  onOpenCreateCutting?: () => void;
}

type LedgerPaymentMethod = 'Cash' | 'Easypaisa' | 'JazzCash' | 'Bank Transfer';

export interface LotSplitAllocation {
  lotId: string;
  lotNo: string;
  billNo?: string;
  amount: number;
}

interface NasimLedgerPayment {
  id: string;
  cutterId: string;
  cutterName: string;
  date: string;
  amount: number;
  paymentMethod: LedgerPaymentMethod;
  billNo: string;
  lotId?: string;
  lotNo?: string;
  splitAllocations?: LotSplitAllocation[];
  type: 'cash_in' | 'cash_out';
  createdAt: string;
}

const paymentIdempotencyId = (value: string): string => {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
};

const safeParse = (value: string | number | null | undefined): number => {
  const parsed = Number.parseFloat(String(value ?? ''));
  return Number.isFinite(parsed) ? parsed : 0;
};

type LedgerDateFilter = 'All Time' | 'Today' | 'Last 7 Days' | 'Last 30 Days' | 'This Month' | 'Last Month' | 'Others';

const getLedgerDateRange = (filter: LedgerDateFilter, fromDate: string, toDate: string): { from: string; to: string } | null => {
  const todayKey = getTodayKarachiDate();
  const [y, m] = todayKey.split('-').map(Number);
  if (filter === 'All Time') return null;
  if (filter === 'Today') return { from: todayKey, to: todayKey };
  if (filter === 'Others') return { from: fromDate, to: toDate };
  if (filter === 'This Month') {
    return { from: `${String(y)}-${String(m).padStart(2, '0')}-01`, to: todayKey };
  }
  if (filter === 'Last Month') {
    const prevMonthEnd = new Date(Date.UTC(y, m - 1, 0));
    const py = prevMonthEnd.getUTCFullYear();
    const pm = String(prevMonthEnd.getUTCMonth() + 1).padStart(2, '0');
    const pd = String(prevMonthEnd.getUTCDate()).padStart(2, '0');
    return {
      from: `${py}-${pm}-01`,
      to: `${py}-${pm}-${pd}`
    };
  }
  const days = filter === 'Last 7 Days' ? 7 : 30;
  return { from: addDaysToYMD(todayKey, -(days - 1)), to: todayKey };
};

const isDateInRange = (value: string, range: { from: string; to: string } | null): boolean =>
  !range || (!!(range.from || range.to) && (!range.from || value >= range.from) && (!range.to || value <= range.to));

const formatLedgerRange = (filter: LedgerDateFilter, from: string, to: string): string => {
  if (filter === 'Others') {
    return `Date Range: ${from ? formatConfirmationDate(from) : 'Start'} to ${to ? formatConfirmationDate(to) : 'End'}`;
  }
  if (filter === 'All Time') return 'All Time';
  const range = getLedgerDateRange(filter, from, to);
  return range ? `${filter}: ${formatConfirmationDate(range.from)} to ${formatConfirmationDate(range.to)}` : filter;
};

const formatLedgerTitleFilter = (filter: LedgerDateFilter, from: string, to: string): string =>
  filter === 'Others' ? formatLedgerRange(filter, from, to) : `Filter ${formatLedgerRange(filter, from, to)}`;

const CuttingsPageContent: React.FC<CuttingsPageProps> = () => {
  const { 
    cutters, 
    cuttingTransactions, 
    orders, 
    products, 
    addCutter, 
    updateCutter,
    setCutterActive,
    deleteCutterWithOptions,
    archiveToRecycleBin,
    saveCuttingTransaction, 
    cuttingEntries = [],
    cuttings = [],
    extraCuttingTransfers = [],
    cuttingStockTransfers = [],
    articlesMaster,
    createArticleMaster,
    createCustomerOrder,
    deletedProductsList = [],
    deletedCuttingIdsList = [],
    deletedDeliveryIdsList = [],
    deliveryHistory = [],
    orderDispatchHistory = [],
    getOrderDerivedMetrics,
    settings,
    updateCuttingEntry,
    deleteCuttingEntry,
    updateCuttingReturn,
    deleteCuttingReturn,
    returnCutting,
    showToast,
    getCuttingLedgerByCutter,
    setSelectedOrderId,
    setSelectedCompanyName,
    setActiveModule,
    activeCompanyId,
    canDeleteRecords,
    advanceParties = [],
    advanceEntries = [],
    addAdvanceParty,
    linkAdvancePartyTarget,
    addAdvanceEntry,
    deleteAdvanceEntry
  } = useFactory();

  // Selected Option at top level: Cutting Man | Cutting Maker | Product
  const [selectedCategory, setSelectedCategory] = useState<CutterCategory>('cutting_man');

  // Active cutter selected for ledger view (Step B)
  const [activeCutterId, setActiveCutterId] = useState<string | null>(null);

  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent('factory:auto-shrink-sidebar', {
        detail: { collapsed: Boolean(activeCutterId) }
      })
    );
    return () => {
      window.dispatchEvent(
        new CustomEvent('factory:auto-shrink-sidebar', {
          detail: { collapsed: false }
        })
      );
    };
  }, [activeCutterId]);

  // Search filter
  const [searchQuery, setSearchQuery] = useState('');

  // Add Cutter Modal State
  const [isAddCutterOpen, setIsAddCutterOpen] = useState(false);
  const [newCutterName, setNewCutterName] = useState('');
  const [newCutterKhataName, setNewCutterKhataName] = useState('');
  const [newCutterPhone, setNewCutterPhone] = useState('');
  const [newCutterRate, setNewCutterRate] = useState('');
  const [editingCutter, setEditingCutter] = useState<Cutter | null>(null);
  const [cutterFilter, setCutterFilter] = useState<'all' | 'active' | 'deactive'>('all');
  const [cutterDeleteTarget, setCutterDeleteTarget] = useState<Cutter | null>(null);
  const [cutterDeleteOptions, setCutterDeleteOptions] = useState({
    deleteCutterFromRoster: true,
    deleteOrderCutting: false,
    deleteStockDetail: false
  });
  const [cutterDeleteValidationError, setCutterDeleteValidationError] = useState('');
  const [isCutterDeleteKeyModalOpen, setIsCutterDeleteKeyModalOpen] = useState(false);
  const [cutterStatusTarget, setCutterStatusTarget] = useState<Cutter | null>(null);
  const [isSavingCutter, setIsSavingCutter] = useState(false);
  const { isLocked: isSaveLocked, runWithLock: runSaveWithLock } = useSubmitLock(2000);
  const [duplicateConfirm, setDuplicateConfirm] = useState<{
    type: 'tx' | 'payment';
    message: string;
    txOptions?: {
      bypassCompletedCheck?: boolean;
      bypassWrongArticleCheck?: boolean;
      bypassDirectStockConfirm?: boolean;
      bypassDuplicateCheck?: boolean;
    };
  } | null>(null);

  // Transaction Modal State (Give / Receive)
  const [txModalType, setTxModalType] = useState<'GIVE' | 'RECEIVE' | null>(null);
  
  // Field Sequence strictly as requested:
  // 1. Date
  const [formDate, setFormDate] = useState(getTodayKarachiDate);
  // Primary pairs quantity in the size/rate section
  const [formQty, setFormQty] = useState('');
  const [formCustomerName, setFormCustomerName] = useState('');
  const [formSize, setFormSize] = useState('');
  const [formAverage, setFormAverage] = useState('');
  const [formRate, setFormRate] = useState('');
  // 3. Free-text article name
  const [formArticle, setFormArticle] = useState('');
  // 4. Order (Filtered dynamically to show only orders containing selected Article)
  const [formOrderId, setFormOrderId] = useState('');
  // 6. Bill No
  const [formBillNo, setFormBillNo] = useState('');
  // 7. Factory / Notes (e.g. "Shoaib Factory")
  const [formFactoryNotes, setFormFactoryNotes] = useState('');
  const [deductFromAdvance, setDeductFromAdvance] = useState(false);
  const [advanceDeductAmount, setAdvanceDeductAmount] = useState('');
  
  // Delivery choice for Receive Cutting: Independent Checkboxes (Both can be ticked!)
  // [✓] 1. Add to Stock - Stock Management
  // [✓] 2. Add to Existing Order - Order Detail
  // [ ] 3. Add to New Order
  const [deliveryToStock, setDeliveryToStock] = useState(true);
  const [deliveryToExistingOrder, setDeliveryToExistingOrder] = useState(true);
  const [deliveryToNewOrder, setDeliveryToNewOrder] = useState(false);
  const [newOrderCustomerName, setNewOrderCustomerName] = useState('');
  const [completedOrderAlert, setCompletedOrderAlert] = useState<{ order: CustomerOrder; triggeredOnSubmit?: boolean } | null>(null);
  const [allowExtraCuttingForCompleted, setAllowExtraCuttingForCompleted] = useState(false);
  const [wrongArticleConfirm, setWrongArticleConfirm] = useState<{
    article: string;
    orderId: string;
    orderNo: string;
    requiredArticles: string[];
    qtyPreview: number;
    mode: 'select' | 'submit' | 'edit' | 'editSelect';
    forceExtraCutting?: boolean;
  } | null>(null);
  const [confirmedWrongArticle, setConfirmedWrongArticle] = useState<{
    article: string;
    orderId: string;
    orderArticles: string[];
  } | null>(null);
  const [editConfirmedWrongArticle, setEditConfirmedWrongArticle] = useState<{
    article: string;
    orderId: string;
    orderArticles: string[];
  } | null>(null);
  const [liveOrderStatusOverride, setLiveOrderStatusOverride] = useState<{ orderId: string; status: string } | null>(null);
  const [isCheckingOrderStatus, setIsCheckingOrderStatus] = useState(false);

  // Size rows for free-text typing & multiple size matrix
  const [cuttingSizeRows, setCuttingSizeRows] = useState<Array<{ id: string; size: string; qty: string; average: string; rate: string }>>([
    { id: '1', size: '', qty: '', average: '', rate: '' }
  ]);

  const [showNewArticleForm, setShowNewArticleForm] = useState(false);
  const [newArticleForm, setNewArticleForm] = useState({ articleName: '', sizeName: '', pairs: '' });

  const [isSubmittingTx, setIsSubmittingTx] = useState(false);
  const [editingEntry, setEditingEntry] = useState<CuttingEntry | null>(null);
  const [editForm, setEditForm] = useState({
    date: '',
    customerName: '',
    orderId: '',
    orderNo: '',
    article: '',
    size: '',
    average: '',
    remarks: '',
    pairs: '',
    rate: '',
    billNo: '',
    cutterId: ''
  });
  const [editArticleSearch, setEditArticleSearch] = useState('');
  const [isEditArticleDropdownOpen, setIsEditArticleDropdownOpen] = useState(false);
  const [editShowNewArticleInput, setEditShowNewArticleInput] = useState(false);
  const [editNewArticleInput, setEditNewArticleInput] = useState('');
  const [editOrderSearch, setEditOrderSearch] = useState('');
  const [isEditOrderDropdownOpen, setIsEditOrderDropdownOpen] = useState(false);
  const [editShowNewOrderInput, setEditShowNewOrderInput] = useState(false);
  const [editNewCustomerInput, setEditNewCustomerInput] = useState('');
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [linkingOrphanEntry, setLinkingOrphanEntry] = useState<CuttingEntry | null>(null);
  const [linkTargetOrderId, setLinkTargetOrderId] = useState('');
  const [isLinkingOrphan, setIsLinkingOrphan] = useState(false);
  const [directStockConfirmPending, setDirectStockConfirmPending] = useState(false);
  const [deletingEntry, setDeletingEntry] = useState<CuttingEntry | null>(null);
  const [selectedCutterIds, setSelectedCutterIds] = useState<string[]>([]);
  const [isBulkCutterDeleteOpen, setIsBulkCutterDeleteOpen] = useState(false);
  const [selectedLedgerKeys, setSelectedLedgerKeys] = useState<string[]>([]);
  const [isBulkLedgerDeleteOpen, setIsBulkLedgerDeleteOpen] = useState(false);
  const [inlineEdit, setInlineEdit] = useState<{ entry: CuttingEntry; field: 'pairs' | 'rate'; value: string } | null>(null);
  const [returnTarget, setReturnTarget] = useState<CuttingEntry | null>(null);
  const [returnForm, setReturnForm] = useState({
    date: getTodayKarachiDate(),
    quantity: '',
    reason: 'Damaged' as 'Damaged' | 'Wrong Size' | 'Quality'
  });
  const [isSavingReturn, setIsSavingReturn] = useState(false);
  // Contractor Return Cutting Modal State
  const [isReturnCuttingModalOpen, setIsReturnCuttingModalOpen] = useState(false);
  const [returnCuttingArticle, setReturnCuttingArticle] = useState('');
  const [returnCuttingDate, setReturnCuttingDate] = useState(getTodayKarachiDate);
  const [returnCuttingPairs, setReturnCuttingPairs] = useState('');
  const [returnCuttingReason, setReturnCuttingReason] = useState('Damaged');
  const [returnCuttingNotes, setReturnCuttingNotes] = useState('');
  const [ledgerSearch, setLedgerSearch] = useState('');
  const [pdfExportMode, setPdfExportMode] = useState<'date' | null>(null);
  const [pdfFromDate, setPdfFromDate] = useState('');
  const [pdfToDate, setPdfToDate] = useState('');
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const [pendingPdfCustomerPrompt, setPendingPdfCustomerPrompt] = useState<{
    rows: Array<{
      id: string;
      kind: 'cutting' | 'payment' | 'advance_given';
      date: string;
      billNo?: string;
      customer: string;
      orderNo?: string;
      article: string;
      size: string;
      pairs: string | number;
      average: string;
      rate: string | number;
      amount: number;
      advanceDeducted?: number;
      advBalanceAfter?: number;
      runningBal: number;
      advRunningBal?: number;
      type?: string;
      paymentType?: string;
    }>;
    fileName: string;
    rangeLabel: string;
  } | null>(null);
  const [ledgerDateFilter, setLedgerDateFilter] = useState<LedgerDateFilter>('All Time');
  const [filterFromDate, setFilterFromDate] = useState('');
  const [filterToDate, setFilterToDate] = useState('');
  const [ledgerPayments, setLedgerPayments] = useState<NasimLedgerPayment[]>([]);
  const [allCompanyLedgerPayments, setAllCompanyLedgerPayments] = useState<Array<NasimLedgerPayment & { contractor: string }>>([]);
  const [isCuttingPaymentPdfModalOpen, setIsCuttingPaymentPdfModalOpen] = useState(false);
  const [paymentModalType, setPaymentModalType] = useState<'cash_in' | 'cash_out' | null>(null);
  const [paymentForm, setPaymentForm] = useState({
    date: getTodayKarachiDate(),
    amount: '',
    paymentMethod: 'Cash' as 'Cash' | 'Easypaisa' | 'JazzCash' | 'Bank Transfer',
    billNo: '',
    allocationMode: 'single' as 'single' | 'split' | 'unallocated',
    lotId: '',
    splitRows: [] as { lotId: string; amount: string }[]
  });
  const [isSavingPayment, setIsSavingPayment] = useState(false);
  const savingPaymentRef = useRef(false);
  const [editingPayment, setEditingPayment] = useState<NasimLedgerPayment | null>(null);
  const [editPaymentForm, setEditPaymentForm] = useState({
    date: '',
    amount: '',
    paymentMethod: 'Cash' as 'Cash' | 'Easypaisa' | 'JazzCash' | 'Bank Transfer',
    billNo: ''
  });
  const [isSavingEditPayment, setIsSavingEditPayment] = useState(false);
  const [paymentToDelete, setPaymentToDelete] = useState<NasimLedgerPayment | null>(null);
  const [isAdvanceDeductOpen, setIsAdvanceDeductOpen] = useState(false);
  const [advanceDeductForm, setAdvanceDeductForm] = useState({
    date: getTodayKarachiDate(),
    amount: '',
    note: 'Advance Cutting Deduct'
  });
  const [isSavingAdvanceDeduct, setIsSavingAdvanceDeduct] = useState(false);
  const [isAddAdvanceOpen, setIsAddAdvanceOpen] = useState(false);
  const [addAdvanceForm, setAddAdvanceForm] = useState({
    date: getTodayKarachiDate(),
    amount: '',
    detail: 'Advance Given',
    note: ''
  });
  const [isSavingAddAdvance, setIsSavingAddAdvance] = useState(false);
  const [isLinkAdvanceOpen, setIsLinkAdvanceOpen] = useState(false);
  const [linkAdvanceSearch, setLinkAdvanceSearch] = useState('');
  const [advanceEntryToDelete, setAdvanceEntryToDelete] = useState<AdvanceEntry | null>(null);
  const [articleSearch, setArticleSearch] = useState('');
  const [isArticlePickerOpen, setIsArticlePickerOpen] = useState(false);
  const articlePickerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isArticlePickerOpen) return;
    const closeOnOutsideClick = (event: MouseEvent) => {
      if (event.target instanceof Node && !articlePickerRef.current?.contains(event.target)) {
        setIsArticlePickerOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsArticlePickerOpen(false);
    };
    document.addEventListener('mousedown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('mousedown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [isArticlePickerOpen]);

  // Global ESC key listener to dismiss any active modal and prevent screen freeze
  useEffect(() => {
    const handleGlobalEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (directStockConfirmPending) setDirectStockConfirmPending(false);
        else if (linkingOrphanEntry) setLinkingOrphanEntry(null);
        else if (wrongArticleConfirm) setWrongArticleConfirm(null);
        else if (completedOrderAlert) setCompletedOrderAlert(null);
        else if (isCutterDeleteKeyModalOpen) setIsCutterDeleteKeyModalOpen(false);
        else if (isLinkAdvanceOpen) setIsLinkAdvanceOpen(false);
        else if (isAddAdvanceOpen) setIsAddAdvanceOpen(false);
        else if (advanceEntryToDelete) setAdvanceEntryToDelete(null);
        else if (isAdvanceDeductOpen) setIsAdvanceDeductOpen(false);
        else if (paymentToDelete) setPaymentToDelete(null);
        else if (paymentModalType) setPaymentModalType(null);
        else if (editingPayment) setEditingPayment(null);
        else if (isReturnCuttingModalOpen) setIsReturnCuttingModalOpen(false);
        else if (returnTarget) setReturnTarget(null);
        else if (editingEntry) setEditingEntry(null);
        else if (deletingEntry) setDeletingEntry(null);
        else if (cutterDeleteTarget) setCutterDeleteTarget(null);
        else if (cutterStatusTarget) setCutterStatusTarget(null);
        else if (isAddCutterOpen) setIsAddCutterOpen(false);
        else if (txModalType) handleCloseTxModal();
        else if (pendingPdfCustomerPrompt) setPendingPdfCustomerPrompt(null);
        else if (pdfExportMode) setPdfExportMode(null);
      }
    };
    window.addEventListener('keydown', handleGlobalEscape);
    return () => window.removeEventListener('keydown', handleGlobalEscape);
  }, [
    directStockConfirmPending,
    linkingOrphanEntry,
    wrongArticleConfirm,
    completedOrderAlert,
    isCutterDeleteKeyModalOpen,
    advanceEntryToDelete,
    isAdvanceDeductOpen,
    paymentToDelete,
    paymentModalType,
    editingPayment,
    isReturnCuttingModalOpen,
    returnTarget,
    editingEntry,
    deletingEntry,
    cutterDeleteTarget,
    cutterStatusTarget,
    isAddCutterOpen,
    txModalType,
    pendingPdfCustomerPrompt,
    pdfExportMode
  ]);

  // Filter cutters for selected category (deduped by id)
  const categoryCutters = useMemo(() => {
    const unique = Array.from(new Map(cutters.filter(Boolean).map(c => [c.id, c])).values());
    return unique.filter(c => c.cutterType === selectedCategory);
  }, [cutters, selectedCategory]);

  const filteredCutters = useMemo(() => {
    const q = searchQuery.toLowerCase();
    return categoryCutters
      .filter(c => {
        const active = c.isActive !== false;
        const matchesStatus = cutterFilter === 'all' || (cutterFilter === 'active' ? active : !active);
        const matchesSearch = !q || c.name.toLowerCase().includes(q) ||
          (c.phone && c.phone.toLowerCase().includes(q)) ||
          (c.khataName && c.khataName.toLowerCase().includes(q));
        return matchesStatus && matchesSearch;
      })
      .sort((a, b) => Number(b.isActive !== false) - Number(a.isActive !== false));
  }, [categoryCutters, searchQuery, cutterFilter]);

  // Active cutter details
  const activeCutter = cutters.find(c => c.id === activeCutterId);

  const deletedCuttingIdSet = useMemo(() => new Set(deletedCuttingIdsList), [deletedCuttingIdsList]);

  // Filter transactions for active cutter
  const activeCutterTransactions = useMemo(() => {
    if (!activeCutterId) return [];
    return cuttingTransactions.filter(t => t.cutterId === activeCutterId && !t.isDeleted && !deletedCuttingIdSet.has(t.id));
  }, [cuttingTransactions, activeCutterId, deletedCuttingIdSet]);
  const activeCutterEntries = useMemo(() => {
    if (!activeCutterId) return [];
    try {
      const data = getCuttingLedgerByCutter(activeCutterId);
      console.log('Cutting ledger data for cutter:', activeCutterId, data);
      return data || [];
    } catch (err) {
      console.error('Error fetching cutting ledger in CuttingsPage:', err);
      return [];
    }
  }, [getCuttingLedgerByCutter, activeCutterId, cuttingEntries, cuttingTransactions, deletedCuttingIdsList]);

  // Contractor name helper to match variations (NAEM, NAIM, NAEEM, NASIM)
  const isSameContractor = (a: string, b: string): boolean => {
    const normA = (a || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
    const normB = (b || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!normA || !normB) return false;
    if (normA === normB) return true;
    const isNaemA = normA === 'naem' || normA === 'naim' || normA === 'naeem' || normA === 'nasim';
    const isNaemB = normB === 'naem' || normB === 'naim' || normB === 'naeem' || normB === 'nasim';
    return isNaemA && isNaemB;
  };

  useEffect(() => {
    if (!db || !activeCutterId) {
      setLedgerPayments([]);
      return;
    }
    return onSnapshot(collection(db, 'nasim_ledger_payments'), snapshot => {
      const entries = snapshot.docs.flatMap(document => {
        const data = document.data();
        const docCompanyId = data.companyId || 'company-a';
        if (docCompanyId !== activeCompanyId) return [];
        const matchesId = data.cutterId === activeCutterId || data.cutterId === activeCutter?.id;
        const matchesName = activeCutter?.name && data.cutterName && (
          data.cutterName.trim().toLowerCase() === activeCutter.name.trim().toLowerCase() ||
          isSameContractor(String(data.cutterName || ''), activeCutter.name)
        );
        const matchesContractor = activeCutter?.name && data.contractor && (
          data.contractor.trim().toLowerCase() === activeCutter.name.trim().toLowerCase() ||
          isSameContractor(String(data.contractor || ''), activeCutter.name)
        );
        if (!matchesId && !matchesName && !matchesContractor) return [];

        const method = ['Cash', 'Easypaisa', 'JazzCash', 'Bank Transfer'].includes(data.paymentMethod)
          ? data.paymentMethod as LedgerPaymentMethod
          : 'Cash';
        const createdAt = data.createdAt as { toDate?: () => Date; toMillis?: () => number } | string | undefined;
        return [{
          id: document.id,
          cutterId: String(data.cutterId || activeCutterId),
          cutterName: String(data.cutterName || activeCutter?.name || ''),
          date: String(data.date || ''),
          amount: Number(data.amount) || 0,
          paymentMethod: method,
          billNo: String(data.billNo || ''),
          lotId: data.lotId ? String(data.lotId) : undefined,
          lotNo: data.lotNo ? String(data.lotNo) : undefined,
          splitAllocations: Array.isArray(data.splitAllocations) ? data.splitAllocations : undefined,
          type: data.type === 'cash_in' ? 'cash_in' as const : 'cash_out' as const,
          createdAt: typeof createdAt === 'string'
            ? createdAt
            : createdAt?.toDate?.().toISOString() || ''
        }];
      });
      const createdAtMillis = (entry: NasimLedgerPayment): number => {
        const value = Date.parse(entry.createdAt);
        return Number.isNaN(value) ? 0 : value;
      };
      const duplicateGroups = new Map<string, NasimLedgerPayment[]>();
      entries.forEach(entry => {
        const key = JSON.stringify([entry.cutterId, entry.date, entry.type, entry.billNo.trim().toLocaleLowerCase(), entry.amount]);
        duplicateGroups.set(key, [...(duplicateGroups.get(key) || []), entry]);
      });
      const distinctEntries: NasimLedgerPayment[] = [];
      const duplicateIds: string[] = [];
      duplicateGroups.forEach(group => {
        group.sort((a, b) => createdAtMillis(b) - createdAtMillis(a));
        const kept: NasimLedgerPayment[] = [];
        group.forEach(entry => {
          const entryTime = createdAtMillis(entry);
          const latestMatch = kept.find(existing => {
            const existingTime = createdAtMillis(existing);
            return entryTime > 0 && existingTime > 0 && existingTime - entryTime <= 5000;
          });
          if (latestMatch) duplicateIds.push(entry.id);
          else kept.push(entry);
        });
        distinctEntries.push(...kept);
      });
      distinctEntries.sort((a, b) => safeStringCompare(b.date, a.date) || safeStringCompare(b.createdAt, a.createdAt));
      setLedgerPayments(distinctEntries);
      if (canDeleteRecords) {
        duplicateIds.forEach(id => {
          void deleteDoc(doc(db, 'nasim_ledger_payments', id)).catch(error => {
            console.error(`Unable to remove duplicate ledger payment ${id}:`, error);
          });
        });
      }
    }, error => console.error('Unable to load Nasim ledger payments:', error));
  }, [activeCutterId, activeCutter?.name, activeCutter?.id, activeCompanyId, canDeleteRecords]);

  // Read-only company-wide subscription so roster balances & Payment PDF match each individual cutter's ledger exactly
  useEffect(() => {
    if (!db) {
      setAllCompanyLedgerPayments([]);
      return;
    }
    return onSnapshot(collection(db, 'nasim_ledger_payments'), snapshot => {
      const entries = snapshot.docs.flatMap(document => {
        const data = document.data();
        const docCompanyId = data.companyId || 'company-a';
        if (docCompanyId !== activeCompanyId) return [];
        const method = ['Cash', 'Easypaisa', 'JazzCash', 'Bank Transfer'].includes(data.paymentMethod)
          ? data.paymentMethod as LedgerPaymentMethod
          : 'Cash';
        const createdAt = data.createdAt as { toDate?: () => Date; toMillis?: () => number } | string | undefined;
        return [{
          id: document.id,
          cutterId: String(data.cutterId || ''),
          cutterName: String(data.cutterName || ''),
          contractor: String(data.contractor || ''),
          date: String(data.date || ''),
          amount: Number(data.amount) || 0,
          paymentMethod: method,
          billNo: String(data.billNo || ''),
          lotId: data.lotId ? String(data.lotId) : undefined,
          lotNo: data.lotNo ? String(data.lotNo) : undefined,
          splitAllocations: Array.isArray(data.splitAllocations) ? data.splitAllocations : undefined,
          type: data.type === 'cash_in' ? 'cash_in' as const : 'cash_out' as const,
          createdAt: typeof createdAt === 'string'
            ? createdAt
            : createdAt?.toDate?.().toISOString() || ''
        }];
      });
      setAllCompanyLedgerPayments(entries);
    }, error => console.error('Unable to load company ledger payments for roster:', error));
  }, [activeCompanyId]);

  const cutterFinancialsMap = useMemo(() => {
    const map = new Map<string, { totalCutting: number; totalPaid: number; pendingBalance: number }>();
    const createdAtMillis = (entry: NasimLedgerPayment): number => {
      const value = Date.parse(entry.createdAt);
      return Number.isNaN(value) ? 0 : value;
    };
    for (const cutter of categoryCutters) {
      if (!cutter?.id) continue;
      let entries: CuttingEntry[] = [];
      try {
        entries = getCuttingLedgerByCutter(cutter.id) || [];
      } catch {
        entries = [];
      }
      const matchedPayments = allCompanyLedgerPayments.filter(p => {
        const matchesId = p.cutterId === cutter.id;
        const matchesName = cutter.name && p.cutterName && (
          p.cutterName.trim().toLowerCase() === cutter.name.trim().toLowerCase() ||
          isSameContractor(p.cutterName, cutter.name)
        );
        const matchesContractor = cutter.name && p.contractor && (
          p.contractor.trim().toLowerCase() === cutter.name.trim().toLowerCase() ||
          isSameContractor(p.contractor, cutter.name)
        );
        return matchesId || matchesName || matchesContractor;
      });
      // Apply the exact same duplicate grouping as the individual cutter's ledger
      const duplicateGroups = new Map<string, NasimLedgerPayment[]>();
      matchedPayments.forEach(entry => {
        const key = JSON.stringify([entry.cutterId || cutter.id, entry.date, entry.type, entry.billNo.trim().toLocaleLowerCase(), entry.amount]);
        duplicateGroups.set(key, [...(duplicateGroups.get(key) || []), entry]);
      });
      const distinctPayments: NasimLedgerPayment[] = [];
      duplicateGroups.forEach(group => {
        group.sort((a, b) => createdAtMillis(b) - createdAtMillis(a));
        const kept: NasimLedgerPayment[] = [];
        group.forEach(entry => {
          const entryTime = createdAtMillis(entry);
          const latestMatch = kept.find(existing => {
            const existingTime = createdAtMillis(existing);
            return entryTime > 0 && existingTime > 0 && existingTime - entryTime <= 5000;
          });
          if (!latestMatch) kept.push(entry);
        });
        distinctPayments.push(...kept);
      });

      const billsTotal = entries
        .filter(entry => entry.type !== 'RETURN')
        .reduce((sum, entry) => sum + (Number(entry.pairs) || 0) * (Number(entry.rate) || 0), 0);
      const returnsTotal = entries
        .filter(entry => entry.type === 'RETURN')
        .reduce((sum, entry) => sum + Math.abs(Number(entry.pairs) || 0) * (Number(entry.rate) || 0), 0);
      const cashOut = distinctPayments
        .filter(payment => payment.type === 'cash_out')
        .reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0);
      const cashIn = distinctPayments
        .filter(payment => payment.type === 'cash_in')
        .reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0);
      const totalPaid = cashOut > 0 ? cashOut - cashIn : cashIn;
      const totalCutting = billsTotal - returnsTotal;
      const pendingBalance = billsTotal - totalPaid - returnsTotal;
      map.set(cutter.id, { totalCutting, totalPaid, pendingBalance });
    }
    return map;
  }, [categoryCutters, getCuttingLedgerByCutter, cuttingEntries, cuttingTransactions, deletedCuttingIdsList, allCompanyLedgerPayments]);

  const dateFilteredEntries = useMemo(() => {
    const range = getLedgerDateRange(ledgerDateFilter, filterFromDate, filterToDate);
    return activeCutterEntries.filter(entry => {
      return isDateInRange(entry.date || '', range);
    });
  }, [activeCutterEntries, ledgerDateFilter, filterFromDate, filterToDate]);

  const dateFilteredPayments = useMemo(() => {
    const range = getLedgerDateRange(ledgerDateFilter, filterFromDate, filterToDate);
    return ledgerPayments.filter(payment => {
      return isDateInRange(payment.date || '', range);
    });
  }, [ledgerPayments, ledgerDateFilter, filterFromDate, filterToDate]);

  const cuttingEntriesBillsTotal = useMemo(() => {
    return dateFilteredEntries
      .filter(entry => entry.type !== 'RETURN')
      .reduce((sum, entry) => sum + (Number(entry.pairs) || 0) * (Number(entry.rate) || 0), 0);
  }, [dateFilteredEntries]);

  const cuttingReturnsTotal = useMemo(() => {
    return dateFilteredEntries
      .filter(entry => entry.type === 'RETURN')
      .reduce((sum, entry) => sum + Math.abs(Number(entry.pairs) || 0) * (Number(entry.rate) || 0), 0);
  }, [dateFilteredEntries]);

  // Cash Out: Payments made to contractor (Red Minus, reduces pending balance)
  const totalCashOut = useMemo(() => {
    return dateFilteredPayments
      .filter(payment => payment.type === 'cash_out')
      .reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0);
  }, [dateFilteredPayments]);

  // Cash In: Adjustments or cash received from contractor
  const totalCashIn = useMemo(() => {
    return dateFilteredPayments
      .filter(payment => payment.type === 'cash_in')
      .reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0);
  }, [dateFilteredPayments]);

  // Lot-wise paid amounts calculation from payments
  const lotPaidMap = useMemo(() => {
    const map: Record<string, number> = {};
    ledgerPayments.forEach(p => {
      const sign = p.type === 'cash_out' ? 1 : -1;
      if (p.lotId) {
        map[p.lotId] = (map[p.lotId] || 0) + Number(p.amount) * sign;
      }
      if (p.splitAllocations && p.splitAllocations.length > 0) {
        p.splitAllocations.forEach(split => {
          if (split.lotId) {
            map[split.lotId] = (map[split.lotId] || 0) + Number(split.amount) * sign;
          }
        });
      }
    });
    return map;
  }, [ledgerPayments]);

  // Total Paid to Contractor:
  // Step 2: User ne contractor ko payment ki (Cash Out): Rs.10,000
  // Step 4: Formula: PENDING BALANCE = SUM(FULL BILL of all cutting in date range) - SUM(Cash Paid/Cash Out in date range) - SUM(Return Cutting)
  const totalPaid = useMemo(() => {
    if (totalCashOut > 0) {
      return totalCashOut - totalCashIn;
    }
    return totalCashIn;
  }, [totalCashOut, totalCashIn]);

  // Formula: PENDING BALANCE = SUM(FULL BILL) - SUM(Cash Paid) - SUM(Return Cutting)
  const totalCuttingAmount = cuttingEntriesBillsTotal - cuttingReturnsTotal;
  const remainingBalance = cuttingEntriesBillsTotal - totalPaid - cuttingReturnsTotal;
  const extraPaid = Math.max(0, -remainingBalance);
  const allArticleOptions = useMemo(() => {
    const options = new Map<string, { id: string; articleName: string; articleCode?: string }>();
    articlesMaster.forEach(article => {
      const key = article.articleName.trim().toLocaleLowerCase();
      if (key) options.set(key, { id: article.id, articleName: article.articleName.trim(), articleCode: article.articleCode });
    });
    const addName = (value?: string) => {
      const articleName = value?.trim();
      if (!articleName) return;
      const key = articleName.toLocaleLowerCase();
      if (!options.has(key)) options.set(key, { id: `history-${key}`, articleName });
    };
    orders.forEach(order => {
      addName(order.article);
      order.items.forEach(item => {
        addName(item.article);
        addName(item.title);
        addName(item.gloveType);
      });
    });
    cuttingEntries.forEach(entry => {
      if (entry.isDeleted || deletedCuttingIdSet.has(entry.id)) return;
      addName(entry.articleTitle);
      addName(entry.article);
    });
    cuttingTransactions.forEach(entry => {
      if (entry.isDeleted || deletedCuttingIdSet.has(entry.id)) return;
      addName(entry.articleTitle);
      addName(entry.article);
    });
    return [...options.values()].sort((a, b) => a.articleName.localeCompare(b.articleName));
  }, [articlesMaster, orders, cuttingEntries, cuttingTransactions, deletedCuttingIdSet]);
  const filteredArticleOptions = useMemo(() => {
    const query = articleSearch.trim().toLocaleLowerCase();
    return allArticleOptions.filter(article =>
      !query ||
      article.articleName.toLocaleLowerCase().includes(query) ||
      (article.articleCode || '').toLocaleLowerCase().includes(query)
    );
  }, [allArticleOptions, articleSearch]);

  const visibleLedgerEntries = useMemo(() => {
    const query = ledgerSearch.trim().toLowerCase();
    const strippedBillQuery = query.replace(/^(gp[-\s:]*|bill[:#\s-]*)/i, '').trim();
    return query
      ? dateFilteredEntries.filter(entry => {
          const billLow = (entry.billNo || '').toLowerCase();
          return (
            (entry.customerName || '').toLowerCase().includes(query) ||
            (entry.orderNo || '').toLowerCase().includes(query) ||
            (entry.articleTitle || entry.article || '').toLowerCase().includes(query) ||
            billLow.includes(query) ||
            (strippedBillQuery.length > 0 && billLow.includes(strippedBillQuery))
          );
        })
      : dateFilteredEntries;
  }, [dateFilteredEntries, ledgerSearch]);

  const activeCutterAdvanceSummary = useMemo(
    () => getCutterAdvanceSummary(activeCutter, advanceParties, advanceEntries),
    [activeCutter, advanceParties, advanceEntries]
  );

  // Chronological Advance Ledger lines (both Advance Given and Advance Deduct) with exact running Advance Balance
  const dateFilteredAdvanceDeducts = useMemo(() => {
    if (!activeCutter) return [] as Array<{ entry: AdvanceEntry; advRunningBal: number; isGiven: boolean }>;
    const matchedParties = findAdvancePartiesForCutter(activeCutter, advanceParties);
    if (matchedParties.length === 0) return [];
    const partyIdSet = new Set(matchedParties.map(p => p.id));
    const partyEntries = advanceEntries.filter(e => partyIdSet.has(e.partyId));
    let missingOpeningSum = 0;
    for (const p of matchedParties) {
      const opening = Math.max(0, Number(p.openingBalance) || 0);
      if (opening <= 0) continue;
      const pEntries = partyEntries.filter(e => e.partyId === p.id);
      const hasOpening = pEntries.some(
        e =>
          (e.refNo || '').trim().toUpperCase() === 'OPENING' ||
          (e.detail || '').trim().toLowerCase().startsWith('opening advance')
      );
      if (!hasOpening) missingOpeningSum += opening;
    }

    const allPartyEntries = partyEntries
      .slice()
      .sort((a, b) => {
        const cmpDate = safeStringCompare(a.date || '', b.date || '');
        if (cmpDate !== 0) return cmpDate;
        const cmpCreated = safeStringCompare(a.createdAt || '', b.createdAt || '');
        if (cmpCreated !== 0) return cmpCreated;
        return safeStringCompare(a.id, b.id);
      });

    let runningAdv = Number(missingOpeningSum.toFixed(2));
    const entriesWithBalance: Array<{ entry: AdvanceEntry; advRunningBal: number; isGiven: boolean }> = [];
    for (const entry of allPartyEntries) {
      const amt = Number(entry.amount) || 0;
      if (amt === 0) continue;
      runningAdv = Number((runningAdv + amt).toFixed(2));
      entriesWithBalance.push({ entry, advRunningBal: runningAdv, isGiven: amt > 0 });
    }

    const range = getLedgerDateRange(ledgerDateFilter, filterFromDate, filterToDate);
    const query = ledgerSearch.trim().toLowerCase();
    return entriesWithBalance.filter(({ entry, isGiven }) => {
      if (!isDateInRange(entry.date || '', range)) return false;
      if (!query) return true;
      return (
        (isGiven ? 'advance given cutting' : 'advance cutting deduct').includes(query) ||
        (entry.detail || '').toLowerCase().includes(query) ||
        (entry.note || '').toLowerCase().includes(query) ||
        (entry.refNo || '').toLowerCase().includes(query)
      );
    });
  }, [activeCutter, advanceParties, advanceEntries, ledgerDateFilter, filterFromDate, filterToDate, ledgerSearch]);

  // Single source of truth chronological Advance lookup for inline cutting & payment row display (zero double deduction)
  const cutterAdvanceLookup = useMemo(() => {
    const empty = {
      hasParty: false,
      advById: new Map<string, AdvanceEntry>(),
      advByLinkedCuttingId: new Map<string, AdvanceEntry>(),
      balAfterByAdvId: new Map<string, number>(),
      chronologicalPoints: [] as Array<{ date: string; createdAt: string; balance: number }>
    };
    if (!activeCutter) return empty;
    const matchedParties = findAdvancePartiesForCutter(activeCutter, advanceParties);
    if (matchedParties.length === 0) return empty;
    const partyIdSet = new Set(matchedParties.map(p => p.id));
    const partyEntries = advanceEntries.filter(e => partyIdSet.has(e.partyId));
    let missingOpeningSum = 0;
    for (const p of matchedParties) {
      const opening = Math.max(0, Number(p.openingBalance) || 0);
      if (opening <= 0) continue;
      const pEntries = partyEntries.filter(e => e.partyId === p.id);
      const hasOpening = pEntries.some(
        e =>
          (e.refNo || '').trim().toUpperCase() === 'OPENING' ||
          (e.detail || '').trim().toLowerCase().startsWith('opening advance')
      );
      if (!hasOpening) missingOpeningSum += opening;
    }

    const sorted = partyEntries
      .slice()
      .sort((a, b) => {
        const cmpDate = safeStringCompare(a.date || '', b.date || '');
        if (cmpDate !== 0) return cmpDate;
        const cmpCreated = safeStringCompare(a.createdAt || '', b.createdAt || '');
        if (cmpCreated !== 0) return cmpCreated;
        return safeStringCompare(a.id, b.id);
      });
    const advById = new Map<string, AdvanceEntry>();
    const advByLinkedCuttingId = new Map<string, AdvanceEntry>();
    const balAfterByAdvId = new Map<string, number>();
    const chronologicalPoints: Array<{ date: string; createdAt: string; balance: number }> = [];
    let running = Number(missingOpeningSum.toFixed(2));
    if (running > 0) {
      chronologicalPoints.push({
        date: '',
        createdAt: '',
        balance: running
      });
    }
    for (const e of sorted) {
      const amt = Number(e.amount) || 0;
      if (amt === 0) continue;
      running = Number((running + amt).toFixed(2));
      advById.set(e.id, e);
      if (amt < 0 && e.linkedBillId && !advByLinkedCuttingId.has(e.linkedBillId)) {
        advByLinkedCuttingId.set(e.linkedBillId, e);
      }
      balAfterByAdvId.set(e.id, running);
      chronologicalPoints.push({
        date: toPlainDateYMD(e.date) || '',
        createdAt: e.createdAt || '',
        balance: running
      });
    }
    return {
      hasParty: true,
      advById,
      advByLinkedCuttingId,
      balAfterByAdvId,
      chronologicalPoints
    };
  }, [activeCutter, advanceParties, advanceEntries]);

  // Unified ledger rows: combines cutting (with inline Advance se Kata & Baqaya Advance), cashbook, and positive advance_given rows.
  // Standalone advance_deduct rows are intentionally excluded so deductions appear inline on cutting rows only.
  // Strictly sorted chronologically: date ASC, createdAt ASC, id ASC
  const unifiedLedgerRows = useMemo(() => {
    const cuttingRows = visibleLedgerEntries.map(entry => {
      const isReturn = entry.type === 'RETURN';
      const pairs = Number(entry.pairs ?? entry.totalQty) || 0;
      const rate = Number(entry.rate) || 0;
      const amount = isReturn ? -Math.abs(pairs * rate) : Math.abs(pairs * rate);
      const matchedOrder = entry.orderId ? orders.find(o => o.id === entry.orderId) : undefined;
      const orderNo = entry.orderNo || matchedOrder?.orderNo || undefined;

      const matchedAdv =
        (entry.advanceEntryId ? cutterAdvanceLookup.advById.get(entry.advanceEntryId) : undefined) ||
        cutterAdvanceLookup.advByLinkedCuttingId.get(entry.id);
      const advanceDeducted = matchedAdv
        ? Math.abs(Number(matchedAdv.amount) || 0)
        : !entry.advanceEntryId
          ? Math.max(0, Number(entry.advanceDeductAmount) || 0)
          : 0;
      let advBalanceAfter: number | undefined;
      if (matchedAdv) {
        advBalanceAfter = cutterAdvanceLookup.balAfterByAdvId.get(matchedAdv.id);
      } else if (cutterAdvanceLookup.hasParty) {
        const entryDate = toPlainDateYMD(entry.date) || '';
        const entryCreated = entry.createdAt || '';
        let latestBal = 0;
        for (const pt of cutterAdvanceLookup.chronologicalPoints) {
          if (pt.date < entryDate || (pt.date === entryDate && (!entryCreated || pt.createdAt <= entryCreated))) {
            latestBal = pt.balance;
          }
        }
        advBalanceAfter = latestBal;
      }

      return {
        id: entry.id,
        kind: 'cutting' as const,
        date: entry.date,
        billNo: (entry.billNo || '').trim(),
        createdAt: entry.createdAt,
        customer: entry.customerName || 'PRO4',
        orderId: entry.orderId || matchedOrder?.id,
        orderNo,
        article: entry.articleTitle || entry.article || '-',
        size: entry.sizeName || entry.size || '-',
        pairs,
        average: entry.average || '-',
        rate: entry.rate,
        amount,
        advanceDeducted,
        advBalanceAfter,
        type: entry.type,
        remarks: entry.remarks,
        rawEntry: entry
      };
    });

    const paymentRows = dateFilteredPayments.map(payment => {
      const isCashOut = payment.type === 'cash_out';
      const amount = isCashOut ? -payment.amount : payment.amount;
      let advBalanceAfter: number | undefined;
      if (cutterAdvanceLookup.hasParty) {
        const payDate = toPlainDateYMD(payment.date) || '';
        const payCreated = typeof payment.createdAt === 'string' ? payment.createdAt : '';
        let latestBal = 0;
        for (const pt of cutterAdvanceLookup.chronologicalPoints) {
          if (pt.date < payDate || (pt.date === payDate && (!payCreated || pt.createdAt <= payCreated))) {
            latestBal = pt.balance;
          }
        }
        advBalanceAfter = latestBal;
      }
      return {
        id: payment.id,
        kind: 'payment' as const,
        date: payment.date,
        createdAt: payment.createdAt,
        customer: isCashOut ? 'Cash Paid (Out)' : 'Cash In Adjustment',
        orderNo: '—' as string | undefined,
        article: isCashOut
          ? `Paid to ${activeCutter?.name || 'Contractor'}${payment.billNo ? ` (Bill #${payment.billNo})` : ''}`
          : `Cash In from ${activeCutter?.name || 'Contractor'}${payment.billNo ? ` (Bill #${payment.billNo})` : ''}`,
        size: '—',
        pairs: '—' as string | number,
        average: '—',
        rate: '—' as string | number,
        amount,
        advanceDeducted: 0,
        advBalanceAfter,
        type: payment.type,
        paymentType: payment.type,
        billNo: payment.billNo,
        method: payment.paymentMethod,
        rawPayment: payment
      };
    });

    // Keep positive advance_given rows for advance tracking; standalone advance_deduct rows are shown inline on cutting rows
    const advanceRows = dateFilteredAdvanceDeducts
      .filter(item => item.isGiven)
      .map(({ entry, advRunningBal }) => {
        const absAmt = Math.abs(Number(entry.amount) || 0);
        return {
          id: entry.id,
          kind: 'advance_given' as const,
          date: entry.date,
          createdAt: entry.createdAt,
          billNo: entry.refNo || entry.billNo || 'ADV-GIVEN',
          customer: 'Advance Given',
          orderNo: '—' as string | undefined,
          article: entry.detail || 'Advance Given',
          size: '—',
          pairs: '—' as string | number,
          average: '—',
          rate: '—' as string | number,
          amount: absAmt,
          advanceDeducted: 0,
          advBalanceAfter: advRunningBal,
          type: entry.type,
          advRunningBal,
          note: entry.note,
          rawAdvanceEntry: entry
        };
      });

    // Chronological sorting: date ASC, createdAt ASC, id ASC
    const combined = [...cuttingRows, ...paymentRows, ...advanceRows];
    combined.sort((a, b) => {
      const cmpDate = safeStringCompare(a.date, b.date);
      if (cmpDate !== 0) return cmpDate;
      const cmpCreated = safeStringCompare(a.createdAt, b.createdAt);
      if (cmpCreated !== 0) return cmpCreated;
      return safeStringCompare(a.id, b.id);
    });

    let runningBalance = 0;
    const computed = combined.map(row => {
      if (row.kind !== 'advance_given') {
        runningBalance += row.amount;
      }
      return {
        ...row,
        runningBal: runningBalance
      };
    });

    // Requirement: Newest entry on top, oldest at bottom (reverse chronological display)
    // Running balance was computed chronologically from oldest to newest, so row[0] (newest) has the final balance!
    return [...computed].reverse();
  }, [visibleLedgerEntries, dateFilteredPayments, dateFilteredAdvanceDeducts, cutterAdvanceLookup, activeCutter?.name, orders]);

  // Prioritize customer orders matching the selected Article, while keeping all other orders selectable
  const filteredOrdersForArticle = useMemo(() => {
    const activeOrders = [...orders];
    if (!formArticle.trim()) return activeOrders;
    const target = formArticle.trim().toLowerCase();
    const matching: typeof orders = [];
    const others: typeof orders = [];
    activeOrders.forEach(o => {
      const isMatch =
        o.article?.toLowerCase() === target ||
        o.items.some(i =>
          (i.article?.toLowerCase() === target) ||
          (i.title?.toLowerCase() === target) ||
          (i.gloveType?.toLowerCase() === target)
        );
      if (isMatch) matching.push(o);
      else others.push(o);
    });
    return [...matching, ...others];
  }, [orders, formArticle]);

  const isOrderCompletedStatus = (status?: string): boolean => {
    const normalized = (status || '').trim().toLowerCase();
    return normalized === 'completed' || normalized === 'complete' || normalized === 'closed';
  };

  const getOrderArticleBreakdown = (ord?: CustomerOrder): Array<{ article: string; size: string; orderQty: number }> => {
    if (!ord) return [];
    const rows: Array<{ article: string; size: string; orderQty: number }> = [];
    (ord.items || []).forEach(item => {
      const title = (item.title || item.gloveType || item.article || '').trim();
      const origQty = Number(item.originalQty) || Number(item.totalPairs) || Number(item.qty) || 0;
      if ((title.includes('Size Matrix') || title.includes('/ Matrix')) && origQty <= 0) return;
      if (!title) return;
      if (item.customSizes && item.customSizes.length > 0) {
        item.customSizes.forEach(cs => {
          rows.push({
            article: title,
            size: cs.size || 'Standard',
            orderQty: Number(cs.quantity) || 0
          });
        });
      } else if (origQty > 0) {
        rows.push({
          article: title,
          size: 'Standard',
          orderQty: origQty
        });
      }
    });
    if (rows.length === 0 && (ord.cuttingArticleSizes || []).length > 0) {
      (ord.cuttingArticleSizes || []).forEach(cs => {
        if ((cs.article || '').trim()) {
          rows.push({
            article: cs.article.trim(),
            size: cs.size || 'Standard',
            orderQty: Number((cs as any).orderedQty) || 0
          });
        }
      });
    }
    if (rows.length === 0 && (ord.article || '').trim()) {
      rows.push({
        article: ord.article!.trim(),
        size: 'Standard',
        orderQty: Number(ord.originalTotalPairs || ord.totalPairs || ord.totalQty || 0)
      });
    }
    return rows;
  };

  const getOrderRequiredArticles = (ord?: CustomerOrder): string[] => {
    if (!ord) return [];
    const seen = new Map<string, string>();
    const addArt = (val?: string) => {
      const cleaned = (val || '').trim();
      if (!cleaned) return;
      if (cleaned.includes('Size Matrix') || cleaned.includes('/ Matrix')) return;
      const key = cleaned.toLowerCase();
      if (!seen.has(key)) seen.set(key, cleaned);
    };
    (ord.items || []).forEach(item => {
      const origQty = Number(item.originalQty) || Number(item.totalPairs) || Number(item.qty) || 0;
      const title = (item.title || item.gloveType || item.article || '').trim();
      if ((title.includes('Size Matrix') || title.includes('/ Matrix')) && origQty <= 0) return;
      addArt(item.title);
      addArt(item.gloveType);
      addArt(item.article);
    });
    (ord.cuttingArticleSizes || []).forEach(cs => addArt(cs.article));
    addArt(ord.article);
    return [...seen.values()];
  };

  const getOrderCuttingSummary = (ord?: CustomerOrder) => {
    if (!ord) return { totalOrderQty: 0, totalReceived: 0, balance: 0 };
    let itemsOrderQty = 0;
    (ord.items || []).forEach(item => {
      const title = (item.title || item.gloveType || '').trim();
      const origQty = Number(item.originalQty) || Number(item.totalPairs) || Number(item.qty) || 0;
      if ((title.includes('Size Matrix') || title.includes('/ Matrix')) && origQty <= 0) return;
      if (item.customSizes && item.customSizes.length > 0) {
        itemsOrderQty += item.customSizes.reduce((s, cs) => s + (Number(cs.quantity) || 0), 0);
      } else {
        itemsOrderQty += origQty;
      }
    });
    const totalOrderQty =
      itemsOrderQty ||
      Number(ord.originalTotalPairs) ||
      Number(ord.totalPairs) ||
      Number(ord.totalQty) ||
      0;

    const deletedIds = new Set([...deletedCuttingIdSet, ...cuttingEntries.filter(e => e.isDeleted).map(e => e.id)]);
    const receivedById = new Map<string, number>();
    const ordCustNorm = (ord.customerName || '').trim().toLowerCase();

    cuttingEntries.forEach(entry => {
      if (entry.isDeleted || entry.isDirectStock || entry.hideInOrder || deletedIds.has(entry.id)) return;
      const entryCustNorm = (entry.customerName || '').trim().toLowerCase();
      const matches =
        entry.orderId === ord.id ||
        (!entry.orderId && Boolean(ord.orderNo && entry.orderNo === ord.orderNo && (!entryCustNorm || entryCustNorm === ordCustNorm)));
      if (!matches) return;
      if (entry.type !== 'RECEIVE' && entry.type !== 'RETURN') return;
      const qty = Math.abs(Number(entry.pairs ?? entry.totalQty ?? entry.quantity ?? 0));
      if (qty <= 0) return;
      receivedById.set(entry.id, entry.type === 'RETURN' ? -qty : qty);
    });

    cuttingTransactions.forEach(tx => {
      if (tx.isDeleted || tx.isDirectStock || deletedIds.has(tx.id) || receivedById.has(tx.id)) return;
      const txCustNorm = (tx.customerName || '').trim().toLowerCase();
      const matches =
        tx.orderId === ord.id ||
        (!tx.orderId && Boolean(ord.orderNo && tx.orderNo === ord.orderNo && (!txCustNorm || txCustNorm === ordCustNorm)));
      if (!matches || tx.type !== 'RECEIVE') return;
      const qty = Math.abs(Number(tx.totalQty ?? tx.qty ?? 0));
      if (qty <= 0) return;
      receivedById.set(tx.id, qty);
    });

    let rawReceived = 0;
    receivedById.forEach(v => {
      rawReceived += v;
    });

    const transferredOut = extraCuttingTransfers
      .filter(t => t.sourceOrderId === ord.id || (!t.sourceOrderId && ord.orderNo && t.sourceOrderNo === ord.orderNo))
      .reduce((sum, t) => sum + (Number((t as any).qty ?? (t as any).transferQty) || 0), 0);

    const totalReceived = Math.max(0, rawReceived - transferredOut);
    const balance = Math.max(0, totalOrderQty - totalReceived);
    return { totalOrderQty, totalReceived, balance };
  };

  const isOrderCompleted = (ord?: CustomerOrder): boolean => {
    if (!ord) return false;
    const effectiveStatus =
      liveOrderStatusOverride && liveOrderStatusOverride.orderId === ord.id
        ? liveOrderStatusOverride.status
        : ord.status;
    if (isOrderCompletedStatus(effectiveStatus)) return true;
    const { totalOrderQty, totalReceived, balance } = getOrderCuttingSummary(ord);
    return totalOrderQty > 0 && totalReceived >= totalOrderQty && balance === 0;
  };

  const clearCuttingQuantityFields = () => {
    setFormQty('');
    setCuttingSizeRows(prev => prev.map(row => ({ ...row, qty: '' })));
  };

  // Live Firestore status check whenever user selects a Customer Order in Cutting Receive
  const checkOrderStatusAndAlert = async (orderId: string) => {
    if (!orderId) {
      setLiveOrderStatusOverride(null);
      return;
    }

    const localOrder = orders.find(item => item.id === orderId);
    if (localOrder) {
      setFormCustomerName(localOrder.customerName);
      if (isOrderCompleted(localOrder)) {
        clearCuttingQuantityFields();
        setAllowExtraCuttingForCompleted(false);
        setCompletedOrderAlert({ order: localOrder, triggeredOnSubmit: false });
      }
    } else {
      setFormCustomerName('');
    }

    if (!db) return;
    setIsCheckingOrderStatus(true);
    try {
      const snap = await getDoc(doc(db, 'customer_orders', orderId));
      if (snap.exists()) {
        const data = snap.data() as Partial<CustomerOrder>;
        const dbStatus = String(data.status || localOrder?.status || '');
        setLiveOrderStatusOverride({ orderId, status: dbStatus });
        if (data.customerName) {
          setFormCustomerName(String(data.customerName));
        }
        const mergedOrder = {
          ...(localOrder || ({} as CustomerOrder)),
          ...data,
          id: orderId,
          status: dbStatus as CustomerOrder['status']
        };
        if (isOrderCompletedStatus(dbStatus) || isOrderCompleted(mergedOrder)) {
          clearCuttingQuantityFields();
          setAllowExtraCuttingForCompleted(false);
          setCompletedOrderAlert({ order: mergedOrder, triggeredOnSubmit: false });
        }
      }
    } catch (err) {
      console.warn('Live order status check fallback to local orders state:', err);
    } finally {
      setIsCheckingOrderStatus(false);
    }
  };

  const selectedExistingOrder = useMemo(
    () => (formOrderId ? orders.find(o => o.id === formOrderId) : undefined),
    [orders, formOrderId]
  );

  const isSelectedOrderCompleted = Boolean(
    txModalType === 'RECEIVE' &&
    deliveryToExistingOrder &&
    (
      isOrderCompleted(selectedExistingOrder) ||
      (liveOrderStatusOverride &&
        liveOrderStatusOverride.orderId === formOrderId &&
        isOrderCompletedStatus(liveOrderStatusOverride.status))
    )
  );

  const isBlockedCompletedOrder = Boolean(isSelectedOrderCompleted && !allowExtraCuttingForCompleted);
  const isExtraCuttingMode = Boolean(isSelectedOrderCompleted && allowExtraCuttingForCompleted);

  // Handle open transaction modal
  const handleOpenTxModal = (type: 'GIVE' | 'RECEIVE') => {
    if (activeCutter?.isActive === false) {
      showToast('Inactive cutters cannot receive new cutting entries.', 'error');
      return;
    }
    setTxModalType(type);
    setFormDate(getTodayKarachiDate());
    setFormQty('');
    setFormCustomerName('');
    setFormSize('');
    setFormAverage('');
    setFormRate(activeCutter?.perPairRate ? String(activeCutter.perPairRate) : '');
    setFormArticle('');
    setFormOrderId('');
    setFormCustomerName('');
    setFormBillNo('');
    setFormFactoryNotes(activeCutter?.name ? `${activeCutter.name} Unit` : '');
    setDeliveryToStock(true);
    setDeliveryToExistingOrder(true);
    setDeliveryToNewOrder(false);
    setNewOrderCustomerName('');
    setCompletedOrderAlert(null);
    setAllowExtraCuttingForCompleted(false);
    setWrongArticleConfirm(null);
    setConfirmedWrongArticle(null);
    setLiveOrderStatusOverride(null);
    setCuttingSizeRows([
      { id: '1', size: '', qty: '', average: '', rate: activeCutter?.perPairRate ? String(activeCutter.perPairRate) : '' }
    ]);
    setShowNewArticleForm(false);
    setNewArticleForm({ articleName: '', sizeName: '', pairs: '' });
    setArticleSearch('');
    setIsArticlePickerOpen(false);
    setDeductFromAdvance(false);
    setAdvanceDeductAmount('');
  };

  const applyArticleSelectionToForm = (articleName: string) => {
    setFormArticle(articleName);
    setArticleSearch('');
    setIsArticlePickerOpen(false);
    setShowNewArticleForm(false);
    const article = articlesMaster.find(item => item.articleName === articleName);
    const size = article?.sizes[0];
    if (size) {
      setFormSize(size.sizeName);
      if (size.pairs > 0) setFormQty(String(size.pairs));
    }
  };

  const handleArticleSelection = (articleName: string) => {
    if (articleName === '__other__') {
      setFormArticle('');
      setArticleSearch('');
      setIsArticlePickerOpen(false);
      setShowNewArticleForm(true);
      setNewArticleForm({ articleName: '', sizeName: '', pairs: '' });
      setConfirmedWrongArticle(null);
      return;
    }

    if (txModalType === 'RECEIVE' && deliveryToExistingOrder && selectedExistingOrder) {
      const requiredArticles = getOrderRequiredArticles(selectedExistingOrder);
      const isMatch =
        requiredArticles.length === 0 ||
        requiredArticles.some(art => art.trim().toLowerCase() === articleName.trim().toLowerCase());
      const alreadyConfirmed =
        confirmedWrongArticle &&
        confirmedWrongArticle.orderId === selectedExistingOrder.id &&
        confirmedWrongArticle.article.trim().toLowerCase() === articleName.trim().toLowerCase();

      if (!isMatch && !alreadyConfirmed) {
        const currentQty =
          cuttingSizeRows.reduce((s, r) => s + safeParse(r.qty), 0) ||
          safeParse(formQty) ||
          0;
        setIsArticlePickerOpen(false);
        setWrongArticleConfirm({
          article: articleName,
          orderId: selectedExistingOrder.id,
          orderNo: selectedExistingOrder.orderNo,
          requiredArticles,
          qtyPreview: currentQty,
          mode: 'select',
          forceExtraCutting: allowExtraCuttingForCompleted
        });
        return;
      }
    }

    applyArticleSelectionToForm(articleName);
  };

  const handleSaveNewArticle = async () => {
    const pairs = Number(newArticleForm.pairs);
    if (!newArticleForm.articleName.trim() || !newArticleForm.sizeName.trim() || !Number.isFinite(pairs) || pairs < 0) {
      showToast('Enter an article number, size name, and valid size quantity.', 'error');
      return;
    }
    try {
      const article = await createArticleMaster({
        articleName: newArticleForm.articleName.trim(),
        sizes: [{ sizeName: newArticleForm.sizeName.trim(), pairs }]
      });
      setFormArticle(article.articleName);
      setFormSize(article.sizes[0].sizeName);
      setFormQty(String(article.sizes[0].pairs));
      setShowNewArticleForm(false);
      showToast(`${article.articleName} added to the article list.`);
    } catch (error) {
      console.error('Unable to add article to master:', error);
      showToast(error instanceof Error ? error.message : 'The article could not be saved.', 'error');
    }
  };

  // Close transaction modal
  const handleCloseTxModal = () => {
    setCompletedOrderAlert(null);
    setAllowExtraCuttingForCompleted(false);
    setWrongArticleConfirm(null);
    setConfirmedWrongArticle(null);
    setLiveOrderStatusOverride(null);
    setDeductFromAdvance(false);
    setAdvanceDeductAmount('');
    setTxModalType(null);
  };

  const collectTransactionRows = () => {
    if (!activeCutter || !txModalType) return null;
    if (!formDate) {
      showToast('Enter a date.', 'error');
      return null;
    }
    const finalArticle = formArticle.trim() || articleSearch.trim();
    if (!finalArticle) {
      showToast('Enter an article name.', 'error');
      return null;
    }

    if (txModalType === 'RECEIVE') {
      if (!deliveryToStock && !deliveryToExistingOrder && !deliveryToNewOrder) {
        showToast('Please select at least one destination: Stock / Order / New Order', 'error');
        return null;
      }
      if (deliveryToExistingOrder && !formOrderId) {
        showToast('Select a customer order (PO).', 'error');
        return null;
      }
      if (deliveryToNewOrder && !newOrderCustomerName.trim()) {
        showToast('Please enter a customer name for the new order.', 'error');
        return null;
      }
    }

    const rowsToProcess: Array<{ size: string; qty: number; average: string; rate: number }> = [];
    if (txModalType === 'RECEIVE') {
      cuttingSizeRows.forEach(r => {
        const q = safeParse(r.qty);
        if (q > 0 || r.size.trim()) {
          const rRate = safeParse(r.rate) > 0 ? safeParse(r.rate) : (safeParse(formRate) > 0 ? safeParse(formRate) : (activeCutter.perPairRate || 0));
          rowsToProcess.push({
            size: r.size.trim() || 'Standard',
            qty: q,
            average: r.average.trim() || formAverage.trim(),
            rate: rRate
          });
        }
      });
    }

    if (rowsToProcess.length === 0) {
      const fallbackQty = safeParse(formQty);
      if (fallbackQty > 0) {
        rowsToProcess.push({
          size: formSize.trim() || 'Standard',
          qty: fallbackQty,
          average: formAverage.trim(),
          rate: safeParse(formRate) > 0 ? safeParse(formRate) : (activeCutter.perPairRate || 0)
        });
      }
    }

    if (rowsToProcess.length === 0 || rowsToProcess.every(r => r.qty <= 0)) {
      showToast('Enter a valid pair quantity.', 'error');
      return null;
    }

    return { finalArticle, rowsToProcess };
  };

  // Core persistence runner (invoked directly or after confirmation popups)
  const executeSaveTransaction = async (options?: {
    bypassCompletedCheck?: boolean;
    bypassWrongArticleCheck?: boolean;
    bypassDirectStockConfirm?: boolean;
    bypassDuplicateCheck?: boolean;
  }) => {
    if (!activeCutter || !txModalType || isSubmittingTx || isSaveLocked) return;
    const collected = collectTransactionRows();
    if (!collected) return;

    const { finalArticle, rowsToProcess } = collected;
    const cutterAdv = getCutterAdvanceSummary(activeCutter, advanceParties, advanceEntries);
    const parsedAdvDeduct = deductFromAdvance ? Math.max(0, Number(advanceDeductAmount) || 0) : 0;
    if (deductFromAdvance) {
      if (!cutterAdv.party || cutterAdv.balance <= 0) {
        showToast("This cutter's Advance Balance is Rs. 0 — cannot deduct.", 'error');
        return;
      }
      if (parsedAdvDeduct <= 0) {
        showToast('Please enter a deduct amount.', 'error');
        return;
      }
      if (parsedAdvDeduct > cutterAdv.balance + 0.01) {
        showToast(`Advance balance is Rs. ${cutterAdv.balance.toLocaleString()} — cannot deduct more than available balance.`, 'error');
        return;
      }
    }
    const existingOrder = deliveryToExistingOrder ? orders.find(o => o.id === formOrderId) : undefined;
    const isDirectStockEntry =
      (txModalType === 'RECEIVE' && !deliveryToExistingOrder && !deliveryToNewOrder) ||
      (txModalType === 'GIVE' && !formOrderId);

    if (isDirectStockEntry && !options?.bypassDirectStockConfirm) {
      setDirectStockConfirmPending(true);
      return;
    }
    const isCompletedCheckBlocked =
      txModalType === 'RECEIVE' &&
      deliveryToExistingOrder &&
      Boolean(isSelectedOrderCompleted && !allowExtraCuttingForCompleted && !options?.bypassCompletedCheck);

    if (isCompletedCheckBlocked) {
      if (existingOrder) {
        setCompletedOrderAlert({ order: existingOrder, triggeredOnSubmit: true });
      }
      showToast('This order is already completed. No more cutting is required.', 'error');
      return;
    }

    // Wrong Article Validation (Article Not Required in Selected Customer Order)
    let isMismatchArticle = false;
    let orderRequiredArticlesList: string[] = [];
    if (txModalType === 'RECEIVE' && deliveryToExistingOrder && existingOrder) {
      orderRequiredArticlesList = getOrderRequiredArticles(existingOrder);
      const isArticleMatch =
        orderRequiredArticlesList.length === 0 ||
        orderRequiredArticlesList.some(art => art.trim().toLowerCase() === finalArticle.trim().toLowerCase());
      isMismatchArticle = !isArticleMatch;
      const alreadyConfirmed =
        Boolean(options?.bypassWrongArticleCheck) ||
        (confirmedWrongArticle &&
          confirmedWrongArticle.orderId === existingOrder.id &&
          confirmedWrongArticle.article.trim().toLowerCase() === finalArticle.trim().toLowerCase());
      if (isMismatchArticle && !alreadyConfirmed) {
        const qtySum = rowsToProcess.reduce((s, r) => s + r.qty, 0);
        setWrongArticleConfirm({
          article: finalArticle,
          orderId: existingOrder.id,
          orderNo: existingOrder.orderNo,
          requiredArticles: orderRequiredArticlesList,
          qtyPreview: qtySum,
          mode: 'submit',
          forceExtraCutting: Boolean(options?.bypassCompletedCheck || allowExtraCuttingForCompleted)
        });
        return;
      }
    }

    if (!options?.bypassDuplicateCheck && !(txModalType === 'RECEIVE' && deliveryToNewOrder)) {
      const targetDate = (formDate || '').slice(0, 10);
      const targetArt = finalArticle.trim().toLowerCase();
      const targetOrderNo = (existingOrder?.orderNo || '').trim().toLowerCase();
      const matchedRow = rowsToProcess.find(r =>
        cuttingEntries.some(ent => {
          if (ent.isDeleted) return false;
          if (ent.cutterId !== activeCutter.id || ent.type !== txModalType) return false;
          if ((ent.date || '').slice(0, 10) !== targetDate) return false;
          if ((ent.articleTitle || ent.article || '').trim().toLowerCase() !== targetArt) return false;
          if ((ent.sizeName || ent.size || 'Standard').trim().toLowerCase() !== r.size.trim().toLowerCase()) return false;
          if (Math.abs(Math.abs(Number(ent.pairs ?? (ent as any).totalQty ?? (ent as any).qty ?? 0)) - r.qty) >= 0.01) return false;
          if (txModalType === 'RECEIVE' && deliveryToExistingOrder && existingOrder) {
            return (
              ent.orderId === existingOrder.id ||
              (Boolean(targetOrderNo) && (ent.orderNo || '').trim().toLowerCase() === targetOrderNo)
            );
          }
          if (txModalType === 'RECEIVE' && !deliveryToExistingOrder) {
            return !ent.orderId && !(ent.orderNo || '').trim();
          }
          return !formOrderId || ent.orderId === formOrderId;
        })
      );
      if (matchedRow) {
        setDuplicateConfirm({
          type: 'tx',
          message: buildSameEntryMessage({
            date: formDate,
            actor: activeCutter.name || activeCutter.khataName,
            article: finalArticle,
            size: matchedRow.size,
            qty: matchedRow.qty
          }),
          txOptions: { ...options, bypassDuplicateCheck: true }
        });
        return;
      }
    }

    await runSaveWithLock(async () => {
      setIsSubmittingTx(true);
      try {
      // Auto-save new article in master catalog if it doesn't already exist
      if (createArticleMaster) {
        const normArticle = finalArticle.trim().toLowerCase();
        const isDeleted = (deletedProductsList || []).some(d => d.name === normArticle);
        const existsInMaster = articlesMaster.some(
          a => a.articleName.trim().toLowerCase() === normArticle
        );
        if (!existsInMaster && (!isDeleted || txModalType === 'RECEIVE')) {
          try {
            await createArticleMaster({
              articleName: finalArticle,
              sizes: rowsToProcess.map(r => ({ sizeName: r.size, pairs: r.qty }))
            });
          } catch (autoSaveErr) {
            console.warn('Auto-save article warning:', autoSaveErr);
          }
        }
      }

      // Check destinations
      let effectiveOrderId: string | undefined = undefined;
      let targetOrder = existingOrder;

      if (txModalType === 'RECEIVE' && deliveryToNewOrder) {
        const totalOrderPairs = rowsToProcess.reduce((sum, r) => sum + r.qty, 0);
        const newOrder = await createCustomerOrder({
          customerName: newOrderCustomerName.trim(),
          orderDate: formDate,
          deliveryDate: formDate,
          items: [{
            title: finalArticle,
            gloveType: finalArticle,
            customSizes: rowsToProcess.map(r => ({ size: r.size, quantity: r.qty })),
            totalPairs: totalOrderPairs,
            sizes: { small: 0, medium: 0, large: 0, xl: 0, xxl: 0 }
          }],
          notes: formFactoryNotes.trim() || `Created from Cutting Receive (${activeCutter.name})`
        });
        if (newOrder) {
          effectiveOrderId = newOrder.id;
          targetOrder = newOrder;
        }
      } else if (txModalType === 'RECEIVE' && deliveryToExistingOrder) {
        effectiveOrderId = formOrderId || undefined;
      } else if (txModalType === 'GIVE') {
        effectiveOrderId = formOrderId || undefined;
        targetOrder = orders.find(o => o.id === formOrderId);
      }

      const useExtraMode = Boolean(
        txModalType === 'RECEIVE' &&
        deliveryToExistingOrder &&
        targetOrder &&
        (isOrderCompleted(targetOrder) || isSelectedOrderCompleted) &&
        (allowExtraCuttingForCompleted || options?.bypassCompletedCheck)
      );

      for (let rIdx = 0; rIdx < rowsToProcess.length; rIdx++) {
        const r = rowsToProcess[rIdx];
        const totalBalance = r.qty * r.rate;

        let effectiveCustomerName = 'Direct Stock (No Order)';
        let effectiveCustomerOrder = 'Direct Stock (No Order)';

        if (effectiveOrderId && targetOrder) {
          effectiveCustomerName = targetOrder.customerName;
          effectiveCustomerOrder = `${targetOrder.customerName} - ${targetOrder.orderNo}`;
        } else if (deliveryToExistingOrder) {
          effectiveCustomerName = formCustomerName.trim() || 'Direct Stock (No Order)';
          effectiveCustomerOrder = formCustomerName.trim() || 'Direct Stock (No Order)';
        } else if (txModalType === 'GIVE') {
          effectiveCustomerName = targetOrder?.customerName || formCustomerName.trim() || 'Direct Stock (No Order)';
          effectiveCustomerOrder = targetOrder ? `${targetOrder.customerName} - ${targetOrder.orderNo}` : 'Direct Stock (No Order)';
        }

        const isExtraCutting = useExtraMode;
        const extraCuttingQty = isExtraCutting ? Math.abs(r.qty) : 0;

        await saveCuttingTransaction({
          cutterId: activeCutter.id,
          cutterName: (activeCutter.name || activeCutter.khataName || 'Cutting Master').trim(),
          cutterType: activeCutter.cutterType || 'cutting_man',
          type: txModalType,
          date: formDate,
          qty: r.qty,
          totalQty: r.qty,
          rate: r.rate,
          article: finalArticle,
          articleTitle: finalArticle,
          orderId: effectiveOrderId || '',
          orderNo: targetOrder?.orderNo || '',
          customerName: effectiveCustomerName || '',
          size: r.size || '',
          sizeName: r.size || '',
          average: r.average || '',
          totalBalance,
          customerOrder: effectiveCustomerOrder || '',
          billNo: formBillNo.trim() || '',
          factoryName: formFactoryNotes.trim() || '',
          addToStock: txModalType === 'RECEIVE' ? true : false,
          isExtraCutting,
          extraCuttingQty,
          isDirectStock: isDirectStockEntry && !effectiveOrderId,
          isMismatch: isMismatchArticle,
          mismatchConfirmed: isMismatchArticle ? true : false,
          orderArticlesAtTime: isMismatchArticle ? orderRequiredArticlesList : [],
          mismatchNote: isMismatchArticle
            ? `User ne Order ${targetOrder?.orderNo || ''} me ${finalArticle} ${r.qty} Pairs Mismatch Cutting Add ki - OK kiya`
            : '',
          notes: formFactoryNotes.trim() || '',
          ...(rIdx === 0 && parsedAdvDeduct > 0 && cutterAdv.party
            ? { advanceDeductAmount: parsedAdvDeduct, advancePartyId: cutterAdv.party.id }
            : {})
        });
      }

      const savedAsExtra = useExtraMode;
      setFormQty('');
      setFormArticle('');
      setFormSize('');
      setFormAverage('');
      setFormRate('');
      setFormCustomerName('');
      setFormOrderId('');
      setFormBillNo('');
      setFormFactoryNotes('');
      setDeductFromAdvance(false);
      setAdvanceDeductAmount('');
      setArticleSearch('');
      setNewOrderCustomerName('');
      setCompletedOrderAlert(null);
      setAllowExtraCuttingForCompleted(false);
      setWrongArticleConfirm(null);
      setConfirmedWrongArticle(null);
      setDirectStockConfirmPending(false);
      setCuttingSizeRows([{ id: '1', size: '', qty: '', average: '', rate: '' }]);
      handleCloseTxModal();
      showToast(
        savedAsExtra
          ? 'Extra Cutting saved! Recorded in Ledger, Stock History & shown as Extra Cutting on Order.'
          : (deliveryToExistingOrder || deliveryToNewOrder)
            ? 'Cutting saved once to Ledger, Stock History & Customer Order.'
            : 'Saved as Direct Stock (Not linked to any Customer Order).'
      );
      } catch (err) {
        console.error('Error saving transaction:', err);
        showToast(err instanceof Error ? err.message : 'The cutting entry could not be saved. Please try again.', 'error');
      } finally {
        setIsSubmittingTx(false);
      }
    });
  };

  // Handle transaction submission (Dual Entry Batched Write)
  const handleSubmitTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    await executeSaveTransaction();
  };

  const openEditEntry = (entry: CuttingEntry) => {
    setEditingEntry(entry);
    const entryCustNorm = (entry.customerName || '').trim().toLowerCase();
    const matchedOrder = entry.orderId
      ? orders.find(o => o.id === entry.orderId)
      : (entry.orderNo
          ? (orders.find(
              o =>
                o.orderNo === entry.orderNo &&
                (!entryCustNorm || o.customerName.trim().toLowerCase() === entryCustNorm)
            ) || orders.find(o => o.orderNo === entry.orderNo))
          : undefined);
    const entryCutterNorm = (entry.cutterName || '').trim().toLowerCase();
    const matchedCutter =
      (entry.cutterId ? cutters.find(c => c.id === entry.cutterId) : undefined) ||
      (entryCutterNorm
        ? cutters.find(
            c =>
              (c.name || '').trim().toLowerCase() === entryCutterNorm ||
              getCutterLedgerName(c).trim().toLowerCase() === entryCutterNorm
          )
        : undefined) ||
      (activeCutterId ? cutters.find(c => c.id === activeCutterId) : undefined);

    setEditForm({
      date: toPlainDateYMD(entry.date) || getTodayKarachiDate(),
      customerName: matchedOrder?.customerName || entry.customerName || '',
      orderId: matchedOrder?.id || entry.orderId || '',
      orderNo: matchedOrder?.orderNo || entry.orderNo || '',
      article: entry.articleTitle || entry.article || '',
      size: entry.sizeName || entry.size || '',
      average: entry.average || '',
      remarks: entry.remarks || '',
      pairs: (entry.pairs ?? (entry as any).totalQty ?? (entry as any).qty) !== undefined && (entry.pairs ?? (entry as any).totalQty ?? (entry as any).qty) !== null
        ? String(Math.abs(Number(entry.pairs ?? (entry as any).totalQty ?? (entry as any).qty ?? 0)))
        : '',
      rate: entry.rate !== undefined && entry.rate !== null ? String(entry.rate) : '',
      billNo: entry.billNo || '',
      cutterId: matchedCutter?.id || entry.cutterId || activeCutterId || ''
    });
    setEditArticleSearch('');
    setIsEditArticleDropdownOpen(false);
    setEditShowNewArticleInput(false);
    setEditNewArticleInput('');
    setEditOrderSearch('');
    setIsEditOrderDropdownOpen(false);
    setEditShowNewOrderInput(false);
    setEditNewCustomerInput('');
    setEditConfirmedWrongArticle(null);
  };

  useEffect(() => {
    if (!editingEntry) return;
    const entryCustNorm = (editingEntry.customerName || '').trim().toLowerCase();
    const matchedOrder = editingEntry.orderId
      ? orders.find(o => o.id === editingEntry.orderId)
      : (editingEntry.orderNo
          ? (orders.find(
              o =>
                o.orderNo === editingEntry.orderNo &&
                (!entryCustNorm || o.customerName.trim().toLowerCase() === entryCustNorm)
            ) || orders.find(o => o.orderNo === editingEntry.orderNo))
          : undefined);
    const entryCutterNorm = (editingEntry.cutterName || '').trim().toLowerCase();
    const matchedCutter =
      (editingEntry.cutterId ? cutters.find(c => c.id === editingEntry.cutterId) : undefined) ||
      (entryCutterNorm
        ? cutters.find(
            c =>
              (c.name || '').trim().toLowerCase() === entryCutterNorm ||
              getCutterLedgerName(c).trim().toLowerCase() === entryCutterNorm
          )
        : undefined) ||
      (activeCutterId ? cutters.find(c => c.id === activeCutterId) : undefined);

    setEditForm({
      date: toPlainDateYMD(editingEntry.date) || getTodayKarachiDate(),
      customerName: matchedOrder?.customerName || editingEntry.customerName || '',
      orderId: matchedOrder?.id || editingEntry.orderId || '',
      orderNo: matchedOrder?.orderNo || editingEntry.orderNo || '',
      article: editingEntry.articleTitle || editingEntry.article || '',
      size: editingEntry.sizeName || editingEntry.size || '',
      average: editingEntry.average || '',
      remarks: editingEntry.remarks || '',
      pairs: (editingEntry.pairs ?? (editingEntry as any).totalQty ?? (editingEntry as any).qty) !== undefined && (editingEntry.pairs ?? (editingEntry as any).totalQty ?? (editingEntry as any).qty) !== null
        ? String(Math.abs(Number(editingEntry.pairs ?? (editingEntry as any).totalQty ?? (editingEntry as any).qty ?? 0)))
        : '',
      rate: editingEntry.rate !== undefined && editingEntry.rate !== null ? String(editingEntry.rate) : '',
      billNo: editingEntry.billNo || '',
      cutterId: matchedCutter?.id || editingEntry.cutterId || activeCutterId || ''
    });
  }, [editingEntry?.id]);

  const executeUpdateEntry = async (bypassWrongArticleCheck = false) => {
    if (!editingEntry || isSavingEdit || isSaveLocked) return;

    const finalArticle = (editShowNewArticleInput ? editNewArticleInput.trim() : editForm.article.trim());
    const finalSize = editForm.size.trim() || 'Standard';
    const pairs = Number(editForm.pairs);
    const rate = Number(editForm.rate);

    const hasCustomerOrOrder = Boolean(editForm.orderId || (editForm.customerName && editForm.customerName.trim() !== ''));

    if (!finalArticle || !hasCustomerOrOrder) {
      showToast('Please select Article and Customer Order', 'error');
      return;
    }

    if (!editForm.date || !Number.isFinite(pairs) || pairs < 0 || !Number.isFinite(rate) || rate < 0) {
      showToast('Date, valid pair quantity (0 or more), and rate are required.', 'error');
      return;
    }

    const selectedOrder = editForm.orderId ? orders.find(o => o.id === editForm.orderId) : undefined;
    let isMismatchArticle = false;
    let requiredArticlesList: string[] = [];
    if (selectedOrder && editingEntry.type !== 'RETURN') {
      requiredArticlesList = getOrderRequiredArticles(selectedOrder);
      isMismatchArticle =
        requiredArticlesList.length > 0 &&
        !requiredArticlesList.some(a => a.trim().toLowerCase() === finalArticle.trim().toLowerCase());
      const alreadyConfirmed =
        bypassWrongArticleCheck ||
        (editConfirmedWrongArticle &&
          editConfirmedWrongArticle.orderId === selectedOrder.id &&
          editConfirmedWrongArticle.article.trim().toLowerCase() === finalArticle.trim().toLowerCase());
      if (isMismatchArticle && !alreadyConfirmed) {
        setWrongArticleConfirm({
          article: finalArticle,
          orderId: selectedOrder.id,
          orderNo: selectedOrder.orderNo,
          requiredArticles: requiredArticlesList,
          qtyPreview: pairs,
          mode: 'edit'
        });
        return;
      }
    }

    await runSaveWithLock(async () => {
      setIsSavingEdit(true);
      try {
      const targetOrderId = selectedOrder?.id || editForm.orderId || '';
      const targetOrderNo = selectedOrder?.orderNo || (targetOrderId ? (editForm.orderNo || '') : '');
      const targetCustomerName = selectedOrder?.customerName || (targetOrderId ? (editForm.customerName || '') : 'Direct Stock (No Order)');

      // Handle "+ Add New Article" to master catalog
      if (editShowNewArticleInput && editNewArticleInput.trim()) {
        try {
          await createArticleMaster({
            articleName: finalArticle,
            sizes: [{ sizeName: finalSize, pairs }]
          });
        } catch (masterErr) {
          console.warn('Master article creation:', masterErr);
        }
      }

      const originalCutterId = (editingEntry.cutterId || activeCutterId || '').trim();
      const cutterChanged = Boolean(editForm.cutterId && originalCutterId && editForm.cutterId !== originalCutterId);
      const finalCutterId = (cutterChanged ? editForm.cutterId : (originalCutterId || editForm.cutterId || '')).trim();
      const finalCutterName = cutterChanged
        ? (cutters.find(c => c.id === editForm.cutterId)?.name || editingEntry.cutterName)
        : (editingEntry.cutterName || cutters.find(c => c.id === finalCutterId)?.name || '');

      const wasOrphan =
        (!editingEntry.orderId && !editingEntry.orderNo) ||
        Boolean(editingEntry.isDirectStock) ||
        (editingEntry.customerName || '').trim().toLowerCase().includes('no order');
      const updates: Partial<CuttingEntry> = {
        date: editForm.date,
        customerName: targetCustomerName,
        customerOrder: targetOrderNo ? `${targetCustomerName} - ${targetOrderNo}` : targetCustomerName,
        orderId: targetOrderId,
        orderNo: targetOrderNo,
        isDirectStock: targetOrderId ? false : true,
        article: finalArticle,
        articleTitle: finalArticle,
        size: finalSize,
        sizeName: finalSize,
        average: editForm.average.trim(),
        remarks: editForm.remarks.trim(),
        pairs,
        rate,
        billNo: editForm.billNo.trim(),
        cutterId: finalCutterId,
        cutterName: finalCutterName,
        isMismatch: isMismatchArticle,
        mismatchConfirmed: isMismatchArticle ? true : false,
        orderArticlesAtTime: isMismatchArticle ? requiredArticlesList : [],
        mismatchNote: isMismatchArticle
          ? `User ne Order ${targetOrderNo} me ${finalArticle} ${pairs} Pairs Mismatch Cutting Add ki - OK kiya`
          : ''
      };

      if (editingEntry.type === 'RETURN') {
        await updateCuttingReturn(editingEntry.id, {
          date: updates.date || editingEntry.date,
          remarks: updates.remarks !== undefined ? updates.remarks : '',
          pairs: updates.pairs !== undefined ? Number(updates.pairs) : Number(editingEntry.pairs),
          rate: updates.rate !== undefined ? Number(updates.rate) : Number(editingEntry.rate)
        });
        showToast('Cutting Entry Updated Successfully.');
      } else {
        await updateCuttingEntry(editingEntry.id, updates);
      }

      setEditConfirmedWrongArticle(null);
      setEditingEntry(null);
      } catch (err) {
        console.error('Error updating cutting entry:', err);
        showToast('The cutting entry could not be updated. Please try again.', 'error');
      } finally {
        setIsSavingEdit(false);
      }
    });
  };

  const handleUpdateEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    await executeUpdateEntry(false);
  };

  const handleLinkOrphanSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!linkingOrphanEntry || isLinkingOrphan || isSaveLocked) return;
    if (!linkTargetOrderId) {
      showToast('Please select a Customer Order to link.', 'error');
      return;
    }
    const targetOrder = orders.find(o => o.id === linkTargetOrderId);
    if (!targetOrder) {
      showToast('Selected order not found.', 'error');
      return;
    }
    await runSaveWithLock(async () => {
      setIsLinkingOrphan(true);
      try {
        await updateCuttingEntry(linkingOrphanEntry.id, {
          orderId: targetOrder.id,
          orderNo: targetOrder.orderNo,
          customerName: targetOrder.customerName,
          customerOrder: `${targetOrder.customerName} - ${targetOrder.orderNo}`,
          cutterId: linkingOrphanEntry.cutterId || activeCutterId || '',
          cutterName: linkingOrphanEntry.cutterName || activeCutter?.name || '',
          isDirectStock: false
        });
        showToast(`Entry Linked to ${targetOrder.orderNo} Successfully`);
        setLinkingOrphanEntry(null);
        setLinkTargetOrderId('');
      } catch (err) {
        console.error('Error linking orphan entry to order:', err);
        showToast(err instanceof Error ? err.message : 'Could not link entry to order.', 'error');
      } finally {
        setIsLinkingOrphan(false);
      }
    });
  };

  const handleDeleteEntry = async (reason?: string) => {
    if (!deletingEntry) return;
    const deletedPairs = Math.abs(Number(deletingEntry.pairs ?? (deletingEntry as any).totalQty ?? 0));
    if (deletingEntry.type === 'RETURN') await deleteCuttingReturn(deletingEntry.id, { reason });
    else await deleteCuttingEntry(deletingEntry.id, { reason });
    setDeletingEntry(null);
    showToast(`Entry Deleted & Moved to Recycle Bin - ${deletedPairs.toLocaleString()} Pairs Removed`, 'success');
  };

  const openReturnModal = (entry: CuttingEntry) => {
    const alreadyReturned = activeCutterEntries
      .filter(item => item.type === 'RETURN' && item.returnReferenceId === entry.id)
      .reduce((sum, item) => sum + Math.abs(item.pairs), 0);
    if (alreadyReturned >= entry.pairs) {
      showToast('All pairs from this cutting entry have already been returned.', 'error');
      return;
    }
    setReturnTarget(entry);
    setReturnForm({
      date: getTodayKarachiDate(),
      quantity: '',
      reason: 'Damaged'
    });
  };

  const handleSaveReturn = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!returnTarget || isSavingReturn || isSaveLocked) return;
    const quantity = Number(returnForm.quantity);
    if (!returnForm.date || !Number.isInteger(quantity) || quantity <= 0) {
      showToast('Enter a valid return date and whole-number quantity.', 'error');
      return;
    }
    await runSaveWithLock(async () => {
      setIsSavingReturn(true);
      try {
        await returnCutting({
          originalEntryId: returnTarget.id,
          quantity,
          reason: returnForm.reason,
          date: returnForm.date
        });
        setReturnTarget(null);
      } catch (error) {
        console.error('Error recording cutting return:', error);
        showToast(error instanceof Error ? error.message : 'The cutting return could not be saved.', 'error');
      } finally {
        setIsSavingReturn(false);
      }
    });
  };

  // Contractor return article list (P600, P601, P802 etc)
  const contractorArticles = useMemo(() => {
    if (!activeCutter) return [];
    const fromLedger = cuttingEntries
      .filter(e => e.cutterId === activeCutter.id && e.type === 'RECEIVE' && !e.isDeleted && !deletedCuttingIdSet.has(e.id))
      .map(e => (e.articleTitle || e.article).trim())
      .filter(Boolean);
    const set = new Set(fromLedger);
    if (set.size === 0) {
      allArticleOptions.forEach(opt => set.add(opt.articleName));
    }
    return Array.from(set);
  }, [activeCutter, cuttingEntries, allArticleOptions, deletedCuttingIdSet]);

  // Entries of this cutter for this article
  const returnEligibleEntries = useMemo(() => {
    if (!activeCutter || !returnCuttingArticle) return [];
    const target = returnCuttingArticle.trim().toLowerCase();
    return cuttingEntries.filter(
      e => e.cutterId === activeCutter.id && 
           e.type === 'RECEIVE' &&
           !e.isDeleted &&
           !deletedCuttingIdSet.has(e.id) &&
           (e.articleTitle || e.article).trim().toLowerCase() === target
    );
  }, [activeCutter, returnCuttingArticle, cuttingEntries, deletedCuttingIdSet]);

  // Target original entry matched by date
  const matchedReturnEntry = useMemo(() => {
    if (returnEligibleEntries.length === 0) return null;
    return returnEligibleEntries.find(e => e.date === returnCuttingDate) || returnEligibleEntries[0];
  }, [returnEligibleEntries, returnCuttingDate]);

  // Rate for auto calculation
  const returnRate = matchedReturnEntry?.rate || 0;

  // Maximum eligible pairs on this entry/date
  const returnMaxPairs = useMemo(() => {
    if (!matchedReturnEntry) return 999999;
    const alreadyReturned = cuttingEntries
      .filter(e => e.type === 'RETURN' && e.returnReferenceId === matchedReturnEntry.id && !e.isDeleted && !deletedCuttingIdSet.has(e.id))
      .reduce((sum, e) => sum + Math.abs(e.pairs), 0);
    return Math.max(0, matchedReturnEntry.pairs - alreadyReturned);
  }, [matchedReturnEntry, cuttingEntries, deletedCuttingIdSet]);

  // Return amount auto-calculated: Qty * Rate
  const returnAutoAmount = (Number(returnCuttingPairs) || 0) * returnRate;

  const handleOpenReturnCuttingModal = () => {
    if (!activeCutter) return;
    const cutterReceiveEntries = cuttingEntries.filter(
      e => e.cutterId === activeCutter.id && e.type === 'RECEIVE' && !e.isDeleted && !deletedCuttingIdSet.has(e.id)
    );
    const distinctArticles = Array.from(
      new Set(cutterReceiveEntries.map(e => (e.articleTitle || e.article).trim()).filter(Boolean))
    );
    const defaultArticle = distinctArticles[0] || (allArticleOptions[0]?.articleName ?? '');
    setReturnCuttingArticle(defaultArticle);
    const articleEntries = cutterReceiveEntries.filter(
      e => (e.articleTitle || e.article).trim().toLowerCase() === defaultArticle.toLowerCase()
    );
    const firstDate = articleEntries[0]?.date || new Date().toISOString().slice(0, 10);
    setReturnCuttingDate(firstDate);
    setReturnCuttingPairs('');
    setReturnCuttingReason('Damaged');
    setReturnCuttingNotes('');
    setIsReturnCuttingModalOpen(true);
  };

  const handleSubmitReturnCutting = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!activeCutter || isSavingReturn || isSaveLocked) return;
    const qty = Number(returnCuttingPairs);
    if (!returnCuttingArticle.trim()) {
      showToast('Please select an article to return.', 'error');
      return;
    }
    if (!returnCuttingDate) {
      showToast('Please select the return date.', 'error');
      return;
    }
    if (!Number.isInteger(qty) || qty <= 0) {
      showToast('Please enter a valid whole-number quantity to return.', 'error');
      return;
    }
    if (matchedReturnEntry && qty > returnMaxPairs) {
      showToast(`Cannot return more than ${returnMaxPairs} pairs available on ${formatDate(returnCuttingDate)}.`, 'error');
      return;
    }

    await runSaveWithLock(async () => {
      setIsSavingReturn(true);
      try {
        if (matchedReturnEntry) {
          await returnCutting({
            originalEntryId: matchedReturnEntry.id,
            quantity: qty,
            reason: returnCuttingReason,
            date: returnCuttingDate,
            remarks: `Return Cutting - ${returnCuttingArticle.trim()} - ${qty} pairs${returnCuttingNotes.trim() ? ` (${returnCuttingNotes.trim()})` : ''}`
          });
        } else {
          await saveCuttingTransaction({
            cutterId: activeCutter.id,
            cutterName: (activeCutter.name || activeCutter.khataName || 'Cutting Master').trim(),
            cutterType: activeCutter.cutterType || 'cutting_maker',
            type: 'RECEIVE',
            date: returnCuttingDate,
            qty: -qty,
            rate: returnRate,
            article: returnCuttingArticle.trim(),
            articleTitle: returnCuttingArticle.trim(),
            remarks: `Return Cutting - ${returnCuttingArticle.trim()} - ${qty} pairs${returnCuttingNotes.trim() ? ` (${returnCuttingNotes.trim()})` : ''}`,
            notes: returnCuttingNotes.trim() || ''
          });
        }
        setIsReturnCuttingModalOpen(false);
        showToast(`Return Cutting successfully recorded: ${qty} pairs of ${returnCuttingArticle.trim()}`);
      } catch (err) {
        console.error('Error saving return cutting:', err);
        showToast(err instanceof Error ? err.message : 'The return cutting entry could not be saved.', 'error');
      } finally {
        setIsSavingReturn(false);
      }
    });
  };

  const saveInlineEdit = async () => {
    if (!inlineEdit) return;
    const nextValue = Number(inlineEdit.value);
    if (!Number.isFinite(nextValue) || nextValue < 0) {
      showToast('Please enter a valid value (0 or more).', 'error');
      setInlineEdit(null);
      return;
    }
    try {
      await updateCuttingEntry(inlineEdit.entry.id, {
        date: inlineEdit.entry.date,
        customerName: inlineEdit.entry.customerName || '',
        article: inlineEdit.entry.article,
        size: inlineEdit.entry.size || '',
        average: inlineEdit.entry.average || '',
        remarks: inlineEdit.entry.remarks || '',
        pairs: inlineEdit.field === 'pairs' ? nextValue : inlineEdit.entry.pairs,
        rate: inlineEdit.field === 'rate' ? nextValue : inlineEdit.entry.rate,
        billNo: inlineEdit.entry.billNo || ''
      });
    } catch (err) {
      console.error('Error saving inline cutting edit:', err);
      showToast('The cutting entry could not be updated. Please try again.', 'error');
    } finally {
      setInlineEdit(null);
    }
  };

  const exportLedgerPdf = (
    rows: Array<{
      id: string;
      kind: 'cutting' | 'payment' | 'advance_given';
      date: string;
      billNo?: string;
      customer: string;
      orderNo?: string;
      article: string;
      size: string;
      pairs: string | number;
      average: string;
      rate: string | number;
      amount: number;
      advanceDeducted?: number;
      advBalanceAfter?: number;
      runningBal: number;
      advRunningBal?: number;
      type?: string;
      paymentType?: string;
    }>,
    fileName: string,
    rangeLabel: string,
    showCustomerColumn: boolean = true
  ) => {
    let totalPairsCount = 0;
    const advGivenRowIndices = new Set<number>();

    const tableRows = rows.map((row, idx) => {
      const isCutting = row.kind === 'cutting';
      const isReturn = isCutting && row.type === 'RETURN';
      const isPayment = row.kind === 'payment';
      const isCashOut = isPayment && row.paymentType === 'cash_out';
      const isAdvGiven = row.kind === 'advance_given';

      if (isAdvGiven) advGivenRowIndices.add(idx);

      if (isCutting) {
        const pairs = Number(row.pairs) || 0;
        totalPairsCount += isReturn ? -Math.abs(pairs) : Math.abs(pairs);
      }

      let amountStr = '';
      if (isAdvGiven) {
        amountStr = `Advance: +Rs. ${Math.abs(row.amount).toLocaleString()}`;
      } else if (isPayment) {
        amountStr = isCashOut ? `-Rs. ${Math.abs(row.amount).toLocaleString()}` : `+Rs. ${row.amount.toLocaleString()}`;
      } else if (isReturn) {
        amountStr = `-Rs. ${Math.abs(row.amount).toLocaleString()}`;
      } else {
        amountStr = `Rs. ${row.amount.toLocaleString()}`;
      }

      const pairsStr = isCutting
        ? (isReturn ? `-${Math.abs(Number(row.pairs) || 0)}` : String(row.pairs))
        : '—';

      const rateStr = row.rate !== '—' && row.rate !== undefined && row.rate !== '' && row.rate !== 0
        ? `Rs. ${row.rate}`
        : (isCutting ? 'Rs. 0' : '—');

      const billDisplay = isAdvGiven
        ? (row.billNo && row.billNo.trim() ? row.billNo.trim() : 'ADV-GIVEN')
        : (row.billNo && row.billNo.trim() ? `Bill: ${row.billNo.trim()}` : '-');

      const advDeductVal = isCutting ? Number(row.advanceDeducted) || 0 : 0;
      const advDeductStr = advDeductVal > 0 ? `-Rs. ${advDeductVal.toLocaleString()}` : '—';
      const advBalVal = isAdvGiven ? row.advRunningBal : row.advBalanceAfter;
      const advBalStr = advBalVal !== undefined ? `Rs. ${advBalVal.toLocaleString()}` : '—';

      const balanceStr = isAdvGiven
        ? `Adv Bal: Rs. ${(row.advRunningBal ?? 0).toLocaleString()}`
        : `Rs. ${row.runningBal.toLocaleString()}`;

      return [
        formatDate(row.date),
        billDisplay,
        ...(showCustomerColumn ? [row.customer || '-'] : []),
        row.orderNo || (isCutting ? 'Stock - No Order' : '—'),
        row.article || '-',
        row.size || '-',
        pairsStr,
        row.average || '-',
        rateStr,
        amountStr,
        advDeductStr,
        advBalStr,
        balanceStr
      ];
    });

    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const pageWidth = doc.internal.pageSize.getWidth();
    doc.setFontSize(14);
    doc.text(`Cutting Ledger - ${activeCutter?.name || 'All'}`, 14, 14);
    doc.setFontSize(9);
    doc.text(`${rangeLabel} | Total Entries: ${rows.length}`, 14, 20);

    // Advance Cutting Summary Box at top of Full Ledger PDF
    doc.setDrawColor(37, 99, 235);
    doc.setFillColor(239, 246, 255);
    doc.roundedRect(14, 23.5, pageWidth - 28, 9, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(30, 58, 138);
    doc.text(
      `Total Advance: Rs. ${activeCutterAdvanceSummary.totalAdvance.toLocaleString()}   |   Total Cutting Deducted: Rs. ${activeCutterAdvanceSummary.used.toLocaleString()}   |   Remaining Advance: Rs. ${activeCutterAdvanceSummary.balance.toLocaleString()}`,
      18,
      29.3
    );
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'normal');

    const headColumns = [
      'DATE',
      'BILL / GATE PASS NO',
      ...(showCustomerColumn ? ['CUSTOMER'] : []),
      'ORDER NO / PO NO',
      'ARTICLE',
      'SIZE',
      'PAIRS',
      'AVERAGE',
      'RATE',
      'CUTTING AMOUNT',
      'ADVANCE DEDUCTED',
      'REMAINING ADVANCE',
      'BALANCE'
    ];

    const footRow = [
      'TOTAL',
      '',
      ...(showCustomerColumn ? [''] : []),
      `Paid: Rs. ${totalPaid.toLocaleString()}`,
      '',
      '',
      `${totalPairsCount.toLocaleString()} Pairs`,
      '',
      '',
      `Rs. ${cuttingEntriesBillsTotal.toLocaleString()}`,
      activeCutterAdvanceSummary.used > 0 ? `-Rs. ${activeCutterAdvanceSummary.used.toLocaleString()}` : 'Rs. 0',
      `Rs. ${activeCutterAdvanceSummary.balance.toLocaleString()}`,
      `Pending: Rs. ${remainingBalance.toLocaleString()}`
    ];

    autoTable(doc, {
      head: [headColumns],
      body: tableRows,
      foot: [footRow],
      startY: 36,
      margin: { left: 14, right: 14 },
      tableWidth: 'auto',
      styles: { fontSize: 7.5 },
      headStyles: { fillColor: [30, 64, 175] },
      footStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
      didParseCell: data => {
        if (data.section === 'body' && advGivenRowIndices.has(data.row.index)) {
          data.cell.styles.fillColor = [239, 246, 255];
          data.cell.styles.textColor = [29, 78, 216];
          data.cell.styles.fontStyle = 'bold';
        }
      }
    });

    openPdfInViewer(doc, fileName, {
      title: `Cutting Ledger — ${rangeLabel}`
    });
    showToast('Opened PDF in viewer.');
  };

  const handleDateWisePdf = () => {
    setPdfFromDate('');
    setPdfToDate('');
    setPdfExportMode('date');
  };

  const handleFullLedgerPdf = () => {
    const filterName = ledgerDateFilter === 'Others'
      ? `${filterFromDate || 'start'}-to-${filterToDate || 'end'}`
      : ledgerDateFilter.replace(/\s+/g, '_');
    const dateSuffix = getTodayKarachiDate();
    // Ask every time before generating PDF whether to show or hide Customer Name column
    setPendingPdfCustomerPrompt({
      rows: unifiedLedgerRows,
      fileName: `Cutting_FullLedger_${filterName}_${dateSuffix}.pdf`,
      rangeLabel: formatLedgerRange(ledgerDateFilter, filterFromDate, filterToDate)
    });
  };

  const handleFullLedgerExcel = async () => {
    if (!activeCutter) return;
    const filterName = ledgerDateFilter === 'Others'
      ? `${filterFromDate || 'start'}-to-${filterToDate || 'end'}`
      : ledgerDateFilter.replace(/\s+/g, '_');
    const dateSuffix = getTodayKarachiDate();
    const rangeLabel = formatLedgerRange(ledgerDateFilter, filterFromDate, filterToDate);

    let totalPairsCount = 0;
    const excelRows: StyledExcelRow[] = unifiedLedgerRows.map(row => {
      const isCutting = row.kind === 'cutting';
      const isReturn = isCutting && row.type === 'RETURN';
      const isPayment = row.kind === 'payment';
      const isCashOut = isPayment && row.paymentType === 'cash_out';
      const isAdvGiven = row.kind === 'advance_given';

      if (isCutting) {
        const pairs = Number(row.pairs) || 0;
        totalPairsCount += isReturn ? -Math.abs(pairs) : Math.abs(pairs);
      }

      const pairsStr = isCutting
        ? (isReturn ? `-${Math.abs(Number(row.pairs) || 0)}` : Number(row.pairs) || 0)
        : '-';

      const rateStr = row.rate !== '—' && row.rate !== undefined && row.rate !== '' && row.rate !== 0
        ? `Rs. ${row.rate}`
        : (isCutting ? 'Rs. 0' : '-');

      const amountStr = isAdvGiven
        ? `+Rs. ${Math.abs(row.amount).toLocaleString()}`
        : isPayment
          ? (isCashOut ? `-Rs. ${Math.abs(row.amount).toLocaleString()}` : `+Rs. ${row.amount.toLocaleString()}`)
          : isReturn
            ? `-Rs. ${Math.abs(row.amount).toLocaleString()}`
            : `Rs. ${row.amount.toLocaleString()}`;

      const advDeductVal = isCutting ? Number(row.advanceDeducted) || 0 : 0;
      const advDeductStr = advDeductVal > 0 ? `-Rs. ${advDeductVal.toLocaleString()}` : '-';
      const advBalVal = isAdvGiven ? row.advRunningBal : row.advBalanceAfter;
      const advBalStr = advBalVal !== undefined ? `Rs. ${advBalVal.toLocaleString()}` : '-';

      const cellStyles: StyledExcelRow['cellStyles'] = {
        4: { bold: true, align: 'left' },
        12: { bold: true, align: 'center' }
      };
      if (isAdvGiven) {
        cellStyles[2] = { bold: true, color: 'FF1D4ED8', align: 'left' };
        cellStyles[4] = { bold: true, color: 'FF1D4ED8', align: 'left' };
        cellStyles[9] = { bold: true, color: 'FF1D4ED8', align: 'center' };
        cellStyles[11] = { bold: true, color: 'FF1D4ED8', align: 'center' };
        cellStyles[12] = { bold: true, color: 'FF1D4ED8', align: 'center' };
      } else {
        if (advDeductVal > 0) {
          cellStyles[10] = { bold: true, color: 'FF6D28D9', align: 'center' };
        }
        if (advBalVal !== undefined) {
          cellStyles[11] = { bold: true, color: 'FF1E293B', align: 'center' };
        }
        if (isReturn || isCashOut) {
          cellStyles[6] = { bold: true, color: 'FFDC2626', align: 'center' };
          cellStyles[9] = { bold: true, color: 'FFDC2626', align: 'center' };
        }
      }

      const billDisplay = isAdvGiven
        ? (row.billNo && row.billNo.trim() ? row.billNo.trim() : 'ADV-GIVEN')
        : (row.billNo && row.billNo.trim() ? `Bill: ${row.billNo.trim()}` : '-');

      return {
        values: [
          formatDate(row.date),
          billDisplay,
          row.customer || '-',
          row.orderNo || (isCutting ? 'Stock - No Order' : '-'),
          row.article || '-',
          row.size || '-',
          pairsStr,
          row.average || '-',
          rateStr,
          amountStr,
          advDeductStr,
          advBalStr,
          isAdvGiven
            ? `Adv Bal: Rs. ${(row.advRunningBal ?? 0).toLocaleString()}`
            : `Rs. ${row.runningBal.toLocaleString()}`
        ],
        cellStyles
      };
    });

    try {
      await exportStyledExcelTable({
        fileName: `${activeCutter.name.replace(/[^a-z0-9]+/gi, '-')}-cutting-ledger-${filterName}-${dateSuffix}.xlsx`,
        sheetName: 'Cutting Ledger',
        title: `Cutting Ledger - ${activeCutter.name}`,
        subtitle: `${rangeLabel} | Filter: ${ledgerSearch.trim() || 'All'}`,
        columns: [
          { header: 'Date', width: 12, align: 'center' },
          { header: 'Bill / Gate Pass No', width: 18, align: 'center' },
          { header: 'Customer', width: 18, align: 'left' },
          { header: 'Order No / PO No', width: 16, align: 'center' },
          { header: 'Article', width: 20, align: 'left' },
          { header: 'Size', width: 8, align: 'center' },
          { header: 'Pairs', width: 12, align: 'center' },
          { header: 'Average', width: 10, align: 'center' },
          { header: 'Rate', width: 12, align: 'center' },
          { header: 'Cutting Amount', width: 15, align: 'center' },
          { header: 'Advance Deducted', width: 15, align: 'center' },
          { header: 'Remaining Advance', width: 15, align: 'center' },
          { header: 'Balance', width: 14, align: 'center' }
        ],
        rows: excelRows,
        totalRow: {
          mergeCols: 6,
          label: 'TOTAL',
          cells: {
            6: { value: totalPairsCount, align: 'center' },
            7: { value: '', align: 'center' },
            8: { value: '', align: 'center' },
            9: { value: `Rs. ${cuttingEntriesBillsTotal.toLocaleString()}`, align: 'center' },
            10: { value: activeCutterAdvanceSummary.used > 0 ? `-Rs. ${activeCutterAdvanceSummary.used.toLocaleString()}` : 'Rs. 0', align: 'center' },
            11: { value: `Rs. ${activeCutterAdvanceSummary.balance.toLocaleString()}`, align: 'center' },
            12: { value: `Rs. ${remainingBalance.toLocaleString()}`, align: 'center' }
          }
        }
      });
    } catch (error) {
      console.error('Cutting Excel export error:', error);
      showToast('Could not export cutting Excel file.', 'error');
    }
  };

  const handleCashbookPdf = () => {
    const filterName = ledgerDateFilter === 'Others'
      ? `${filterFromDate || 'start'}-to-${filterToDate || 'end'}`
      : ledgerDateFilter.replace(/\s+/g, '_');
    const dateSuffix = getTodayKarachiDate();
    const rangeLabel = formatLedgerRange(ledgerDateFilter, filterFromDate, filterToDate);

    const combinedCashRows: Array<{
      date: string;
      createdAt: string;
      id: string;
      isAdvDeduct: boolean;
      typeLabel: string;
      amountLabel: string;
      methodOrBal: string;
      billNo: string;
    }> = [
      ...dateFilteredPayments.map(payment => ({
        date: payment.date,
        createdAt: payment.createdAt,
        id: payment.id,
        isAdvDeduct: false,
        typeLabel: payment.type === 'cash_in' ? 'Cash In (Adjustment)' : 'Cash Out (Payment)',
        amountLabel: `Rs. ${payment.amount.toLocaleString()}`,
        methodOrBal: payment.paymentMethod,
        billNo: payment.billNo || '-'
      })),
      ...dateFilteredAdvanceDeducts.map(({ entry, advRunningBal, isGiven }) => ({
        date: entry.date,
        createdAt: entry.createdAt,
        id: entry.id,
        isAdvDeduct: true,
        typeLabel: entry.detail || (isGiven ? 'Advance Given' : 'Advance Cutting Deduct'),
        amountLabel: `${isGiven ? '+' : '-'}Rs. ${Math.abs(Number(entry.amount) || 0).toLocaleString()}`,
        methodOrBal: `Adv Bal: Rs. ${advRunningBal.toLocaleString()}`,
        billNo: entry.refNo || entry.billNo || (isGiven ? 'ADV-GIVEN' : 'ADV-DEDUCT')
      }))
    ].sort((a, b) => {
      const cmpD = safeStringCompare(b.date, a.date);
      if (cmpD !== 0) return cmpD;
      const cmpC = safeStringCompare(b.createdAt, a.createdAt);
      if (cmpC !== 0) return cmpC;
      return safeStringCompare(b.id, a.id);
    });

    const totalAdvDeductInRange = dateFilteredAdvanceDeducts
      .filter(x => !x.isGiven)
      .reduce((s, x) => s + Math.abs(Number(x.entry.amount) || 0), 0);
    const advRowIndices = new Set<number>();
    combinedCashRows.forEach((r, idx) => {
      if (r.isAdvDeduct) advRowIndices.add(idx);
    });

    const doc = new jsPDF({ orientation: 'landscape' });
    const pageWidth = doc.internal.pageSize.getWidth();
    doc.setFontSize(14);
    doc.text(`Cutting Cashbook - ${activeCutter?.name || 'All'}`, 14, 14);
    doc.setFontSize(9);
    doc.text(`${rangeLabel} | Total Transactions: ${combinedCashRows.length}`, 14, 20);

    // Advance Cutting Summary Box at top of Cashbook PDF
    doc.setDrawColor(37, 99, 235);
    doc.setFillColor(239, 246, 255);
    doc.roundedRect(14, 23.5, pageWidth - 28, 9, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(30, 58, 138);
    doc.text(
      `Total Advance: Rs. ${activeCutterAdvanceSummary.totalAdvance.toLocaleString()}   |   Total Cutting Deducted: Rs. ${activeCutterAdvanceSummary.used.toLocaleString()}   |   Remaining Advance: Rs. ${activeCutterAdvanceSummary.balance.toLocaleString()}`,
      18,
      29.3
    );
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'normal');

    autoTable(doc, {
      head: [['DATE', 'TYPE / DESCRIPTION', 'AMOUNT / DEDUCT', 'METHOD / ADV BALANCE', 'BILL / REF NO']],
      body: combinedCashRows.map(r => [
        formatDate(r.date),
        r.typeLabel,
        r.amountLabel,
        r.methodOrBal,
        r.billNo
      ]),
      foot: [[
        'TOTAL',
        `Net Paid: Rs. ${totalPaid.toLocaleString()}`,
        `In: Rs. ${totalCashIn.toLocaleString()} | Out: Rs. ${totalCashOut.toLocaleString()}`,
        `Adv Deduct: Rs. ${totalAdvDeductInRange.toLocaleString()}`,
        `Adv Bal: Rs. ${activeCutterAdvanceSummary.balance.toLocaleString()}`
      ]],
      startY: 36,
      styles: { fontSize: 8 },
      headStyles: { fillColor: [30, 64, 175] },
      footStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
      didParseCell: data => {
        if (data.section === 'body' && advRowIndices.has(data.row.index)) {
          data.cell.styles.fillColor = [245, 243, 255];
          data.cell.styles.textColor = [91, 33, 182];
          data.cell.styles.fontStyle = 'bold';
        }
      }
    });
    openPdfInViewer(doc, `Cutting_Cashbook_${filterName}_${dateSuffix}.pdf`, {
      title: `Cutting Cashbook — ${rangeLabel}`
    });
    showToast('Opened Cashbook PDF in viewer.');
  };

  const handleFilteredPdfDownload = (event: React.FormEvent) => {
    event.preventDefault();
    if (!pdfFromDate || !pdfToDate || pdfFromDate > pdfToDate) {
      showToast('Enter a valid start and end date.', 'error');
      return;
    }
    const filtered = unifiedLedgerRows.filter(row => row.date >= pdfFromDate && row.date <= pdfToDate);
    if (filtered.length === 0) {
      showToast('No entries were found in this date range.', 'error');
      return;
    }
    const range = `${formatConfirmationDate(pdfFromDate)} to ${formatConfirmationDate(pdfToDate)}`;
    setPdfExportMode(null);
    setPendingPdfCustomerPrompt({
      rows: filtered,
      fileName: `Cutting_DateRange_${pdfFromDate}-to-${pdfToDate}.pdf`,
      rangeLabel: `Date: ${range}`
    });
  };

  const handleConfirmCuttingPdfCustomerChoice = (showCustomerColumn: boolean) => {
    if (!pendingPdfCustomerPrompt) return;
    const req = pendingPdfCustomerPrompt;
    setPendingPdfCustomerPrompt(null);
    setIsGeneratingPdf(true);
    try {
      exportLedgerPdf(req.rows, req.fileName, req.rangeLabel, showCustomerColumn);
    } catch (error) {
      console.error('Error generating cutting ledger PDF:', error);
      showToast('The PDF could not be generated. Please try again.', 'error');
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  const openPaymentModal = (type: 'cash_in' | 'cash_out', initialLotId?: string) => {
    setPaymentForm({
      date: getTodayKarachiDate(),
      amount: '',
      paymentMethod: 'Cash',
      billNo: '',
      allocationMode: initialLotId ? 'single' : 'single',
      lotId: initialLotId || '',
      splitRows: []
    });
    setPaymentModalType(type);
  };

  const executeSavePayment = async (bypassDuplicateCheck = false) => {
    if (!activeCutter || !paymentModalType || savingPaymentRef.current || isSaveLocked) return;
    const amount = Number(paymentForm.amount);
    if (!paymentForm.date || !Number.isFinite(amount) || amount <= 0) {
      showToast('Enter a valid payment date and amount.', 'error');
      return;
    }
    if (!db) {
      showToast('Firestore is not available. The payment was not saved.', 'error');
      return;
    }

    if (!bypassDuplicateCheck) {
      const recentDupPayment = findRecentDuplicateEntry(
        ledgerPayments,
        (p) =>
          p.cutterId === activeCutter.id &&
          p.type === paymentModalType &&
          p.date === paymentForm.date &&
          Math.abs(Number(p.amount) - amount) < 0.01,
        60000
      );
      if (recentDupPayment) {
        setDuplicateConfirm({
          type: 'payment',
          message: 'This payment was just entered. Do you want to add it again?'
        });
        return;
      }
    }

    // Validate allocation
    let resolvedLotId: string | undefined = undefined;
    let resolvedLotNo: string | undefined = undefined;
    let resolvedSplits: LotSplitAllocation[] | undefined = undefined;

    if (paymentForm.allocationMode === 'single' && paymentForm.lotId) {
      const targetLot = activeCutterEntries.find(e => e.id === paymentForm.lotId);
      if (targetLot) {
        resolvedLotId = targetLot.id;
        resolvedLotNo = targetLot.billNo || targetLot.id.slice(-4);
        const lotTotal = Math.abs(targetLot.pairs) * (Number(targetLot.rate) || 0);
        const alreadyPaid = Math.max(0, lotPaidMap[targetLot.id] || 0);
        const remaining = Math.max(0, lotTotal - alreadyPaid);
        if (paymentModalType === 'cash_out' && amount > remaining) {
          showToast(`Payment exceeds remaining balance for this Lot (Max: Rs. ${remaining.toLocaleString()})`, 'error');
          return;
        }
      }
    } else if (paymentForm.allocationMode === 'split') {
      const validSplits = paymentForm.splitRows.filter(r => r.lotId && Number(r.amount) > 0);
      if (validSplits.length === 0) {
        showToast('Add at least one lot allocation for Split Payment.', 'error');
        return;
      }
      const splitSum = validSplits.reduce((sum, r) => sum + Number(r.amount), 0);
      if (Math.abs(splitSum - amount) > 0.01) {
        showToast(`Split total (Rs. ${splitSum.toLocaleString()}) must match payment amount (Rs. ${amount.toLocaleString()}).`, 'error');
        return;
      }
      for (const split of validSplits) {
        const lot = activeCutterEntries.find(e => e.id === split.lotId);
        if (lot) {
          const lotTotal = Math.abs(lot.pairs) * (Number(lot.rate) || 0);
          const alreadyPaid = Math.max(0, lotPaidMap[lot.id] || 0);
          const rem = Math.max(0, lotTotal - alreadyPaid);
          if (paymentModalType === 'cash_out' && Number(split.amount) > rem) {
            showToast(`Split amount for Lot #${lot.billNo || lot.id.slice(-4)} exceeds remaining balance (Max: Rs. ${rem.toLocaleString()})`, 'error');
            return;
          }
        }
      }
      resolvedSplits = validSplits.map(r => {
        const lot = activeCutterEntries.find(e => e.id === r.lotId);
        return {
          lotId: r.lotId,
          lotNo: lot?.billNo || lot?.id?.slice(-4) || 'Lot',
          billNo: lot?.billNo || '',
          amount: Number(r.amount)
        };
      });
    }

    await runSaveWithLock(async () => {
      savingPaymentRef.current = true;
      setIsSavingPayment(true);
      try {
        const billNo = paymentForm.billNo.trim();
        const createdAtMillis = Date.now();
        const paymentRef = doc(collection(db, 'nasim_ledger_payments'));
        const idempotencyRef = doc(
          db,
          'nasim_ledger_payment_idempotency',
          paymentIdempotencyId(JSON.stringify([
            activeCompanyId,
            activeCutter.id,
            paymentModalType,
            paymentForm.date,
            billNo.toLocaleLowerCase(),
            amount,
            resolvedLotId || ''
          ]))
        );
        const result = await runTransaction(db, async transaction => {
          const idempotencySnapshot = await transaction.get(idempotencyRef);
          const existingPaymentId = String(idempotencySnapshot.data()?.paymentId || '');
          const existingCreatedAtMillis = Number(idempotencySnapshot.data()?.createdAtMillis) || 0;
          if (
            !bypassDuplicateCheck &&
            existingPaymentId &&
            createdAtMillis - existingCreatedAtMillis >= 0 &&
            createdAtMillis - existingCreatedAtMillis <= 5000
          ) {
            const existingPaymentRef = doc(db, 'nasim_ledger_payments', existingPaymentId);
            const existingPaymentSnapshot = await transaction.get(existingPaymentRef);
            if (existingPaymentSnapshot.exists()) return { id: existingPaymentId, duplicate: true };
          }

          const payload: Record<string, any> = {
            id: paymentRef.id,
            companyId: activeCompanyId,
            transactionId: paymentRef.id,
            cutterId: activeCutter.id,
            cutterName: activeCutter.name,
            date: paymentForm.date,
            amount,
            paymentMethod: paymentForm.paymentMethod,
            billNo,
            type: paymentModalType,
            createdAt: serverTimestamp()
          };
          if (resolvedLotId) {
            payload.lotId = resolvedLotId;
            payload.lotNo = resolvedLotNo || '';
          }
          if (resolvedSplits && resolvedSplits.length > 0) {
            payload.splitAllocations = resolvedSplits;
          }

          transaction.set(paymentRef, payload);
          transaction.set(idempotencyRef, {
            paymentId: paymentRef.id,
            companyId: activeCompanyId,
            createdAtMillis,
            billNo,
            amount,
            cutterId: activeCutter.id
          });
          return { id: paymentRef.id, duplicate: false };
        });

        if (result.duplicate) {
          setPaymentModalType(null);
          showToast('This payment was already saved.');
          return;
        }

        setLedgerPayments(previous => [{
          id: result.id,
          cutterId: activeCutter.id,
          cutterName: activeCutter.name,
          date: paymentForm.date,
          amount,
          paymentMethod: paymentForm.paymentMethod,
          billNo,
          lotId: resolvedLotId,
          lotNo: resolvedLotNo,
          splitAllocations: resolvedSplits,
          type: paymentModalType,
          createdAt: new Date(createdAtMillis).toISOString()
        }, ...previous.filter(payment => payment.id !== result.id)]);
        setPaymentModalType(null);
        showToast(paymentModalType === 'cash_in' ? 'Cash-in recorded.' : 'Cash-out (Lot Payment) recorded.');
      } catch (error) {
        console.error('Unable to save Nasim ledger payment:', error);
        showToast(error instanceof Error ? error.message : 'The payment could not be saved.', 'error');
      } finally {
        savingPaymentRef.current = false;
        setIsSavingPayment(false);
      }
    });
  };

  const handleSavePayment = async (event: React.FormEvent) => {
    event.preventDefault();
    await executeSavePayment(false);
  };

  const handleDeletePayment = async (payment: NasimLedgerPayment, reason?: string) => {
    if (!canDeleteRecords) {
      showToast('Staff accounts cannot delete records.', 'error');
      return;
    }
    if (!db) {
      showToast('Firestore is not available. The payment was not deleted.', 'error');
      return;
    }
    await archiveToRecycleBin({
      whatWasDeleted: `Cutter Payment: Rs. ${payment.amount.toLocaleString()} (${payment.cutterName || 'Cutter'} · ${formatDate(payment.date)})`,
      module: 'Cutting Management',
      itemType: 'nasim_payment',
      deletedBy: 'Admin',
      reason,
      originalData: payment
    });
    await deleteDoc(doc(db, 'nasim_ledger_payments', payment.id));
    setLedgerPayments(previous => previous.filter(p => p.id !== payment.id));
    setPaymentToDelete(null);
    showToast('Payment moved to Recycle Bin. Balance recalculated.');
  };

  const openAdvanceDeductModal = () => {
    setAdvanceDeductForm({
      date: getTodayKarachiDate(),
      amount: '',
      note: 'Advance Cutting Deduct'
    });
    setIsAdvanceDeductOpen(true);
  };

  const openAddAdvanceModal = () => {
    setAddAdvanceForm({
      date: getTodayKarachiDate(),
      amount: '',
      detail: 'Advance Given',
      note: ''
    });
    setIsAddAdvanceOpen(true);
  };

  const handleSaveAddAdvance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCutter || isSavingAddAdvance || isSaveLocked) return;
    const amt = Number(addAdvanceForm.amount);
    if (!addAdvanceForm.date || !Number.isFinite(amt) || amt <= 0) {
      showToast('Please enter a valid date and advance amount.', 'error');
      return;
    }
    await runSaveWithLock(async () => {
      setIsSavingAddAdvance(true);
      try {
        let targetParty = activeCutterAdvanceSummary.party;
        if (!targetParty) {
          const created = await addAdvanceParty({
            name: activeCutter.name,
            category: 'cutter',
            phone: activeCutter.phone || ''
          });
          await linkAdvancePartyTarget(created.id, {
            targetType: 'cutter',
            targetId: activeCutter.id,
            targetName: activeCutter.name
          });
          targetParty = created;
        }
        await addAdvanceEntry({
          partyId: targetParty.id,
          type: 'advance_given',
          amount: amt,
          date: addAdvanceForm.date,
          refNo: 'CUT-ADV-GIVEN',
          detail: addAdvanceForm.detail.trim() || 'Advance Given',
          note: addAdvanceForm.note.trim() || undefined,
          linkedBillScope: 'cutting',
          linkedTargetType: 'cutter',
          linkedTargetId: activeCutter.id
        });
        setIsAddAdvanceOpen(false);
        showToast('Advance added and synced to Advance Ledger.');
      } catch (err) {
        console.error('Add cutter advance error:', err);
        showToast(err instanceof Error ? err.message : 'Could not save advance entry.', 'error');
      } finally {
        setIsSavingAddAdvance(false);
      }
    });
  };

  const handleSaveAdvanceDeduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCutter || isSavingAdvanceDeduct || isSaveLocked) return;
    if (!activeCutterAdvanceSummary.party) {
      showToast('No Advance Ledger account is linked to this cutter.', 'error');
      return;
    }
    const amt = Number(advanceDeductForm.amount);
    if (!advanceDeductForm.date || !Number.isFinite(amt) || amt <= 0) {
      showToast('Please enter a valid date and deduction amount.', 'error');
      return;
    }
    if (amt - activeCutterAdvanceSummary.balance > 0.01) {
      showToast(`Available advance balance is only Rs. ${activeCutterAdvanceSummary.balance.toLocaleString()}.`, 'error');
      return;
    }
    await runSaveWithLock(async () => {
      setIsSavingAdvanceDeduct(true);
      try {
        await addAdvanceEntry({
          partyId: activeCutterAdvanceSummary.party!.id,
          type: 'advance_recovered',
          amount: amt,
          date: advanceDeductForm.date,
          refNo: 'CUT-ADV-DEDUCT',
          detail: advanceDeductForm.note.trim() || 'Advance Cutting Deduct',
          note: advanceDeductForm.note.trim() || undefined,
          linkedBillScope: 'cutting',
          linkedTargetType: 'cutter',
          linkedTargetId: activeCutter.id
        });
        setIsAdvanceDeductOpen(false);
        showToast('Advance deducted and synced to Advance Ledger.');
      } catch (err) {
        console.error('Advance deduct save error:', err);
        showToast(err instanceof Error ? err.message : 'Could not save advance deduction.', 'error');
      } finally {
        setIsSavingAdvanceDeduct(false);
      }
    });
  };

  const handleDeleteAdvanceDeductEntry = async (entry: AdvanceEntry, reason?: string) => {
    try {
      await deleteAdvanceEntry(entry.id, { reason });
      setAdvanceEntryToDelete(null);
      showToast('Advance entry deleted and synced.');
    } catch (err) {
      console.error('Advance deduct delete error:', err);
      showToast(err instanceof Error ? err.message : 'Could not delete advance entry.', 'error');
    }
  };

  const handleOpenEditPayment = (p: NasimLedgerPayment) => {
    setEditingPayment(p);
    setEditPaymentForm({
      date: toPlainDateYMD(p.date) || getTodayKarachiDate(),
      amount: String(p.amount),
      paymentMethod: (p.paymentMethod as any) || 'Cash',
      billNo: p.billNo || ''
    });
  };

  const handleUpdatePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPayment || !db || isSavingEditPayment || isSaveLocked) return;
    const amt = Number(editPaymentForm.amount);
    if (!editPaymentForm.date || isNaN(amt) || amt <= 0) {
      showToast('Enter a valid date and positive amount.', 'error');
      return;
    }
    await runSaveWithLock(async () => {
      setIsSavingEditPayment(true);
      try {
        const pRef = doc(db, 'nasim_ledger_payments', editingPayment.id);
        await updateDoc(pRef, {
          date: editPaymentForm.date,
          amount: amt,
          paymentMethod: editPaymentForm.paymentMethod,
          billNo: editPaymentForm.billNo.trim(),
          updatedAt: serverTimestamp()
        });
        setLedgerPayments(prev => prev.map(p => p.id === editingPayment.id ? {
          ...p,
          date: editPaymentForm.date,
          amount: amt,
          paymentMethod: editPaymentForm.paymentMethod as any,
          billNo: editPaymentForm.billNo.trim()
        } : p));
        setEditingPayment(null);
        showToast('Payment updated successfully. Balance recalculated.');
      } catch (err) {
        console.error('Error updating payment:', err);
        showToast('Failed to update payment.', 'error');
      } finally {
        setIsSavingEditPayment(false);
      }
    });
  };

  const confirmDeletePayment = (payment: NasimLedgerPayment) => {
    setPaymentToDelete(payment);
  };

  // Handle add new cutter
  const handleCreateCutter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCutterName.trim() || isSavingCutter || isSaveLocked) return;

    await runSaveWithLock(async () => {
      setIsSavingCutter(true);
      try {
        if (editingCutter) {
          await updateCutter(editingCutter.id, {
            name: newCutterName.trim(),
            khataName: newCutterKhataName.trim(),
            phone: newCutterPhone.trim(),
            perPairRate: Number(newCutterRate) || 0
          });
        } else {
          const created = await addCutter({
            name: newCutterName.trim(),
            khataName: newCutterKhataName.trim(),
            phone: newCutterPhone.trim(),
            perPairRate: Number(newCutterRate) || 0,
            cutterType: selectedCategory
          });
          setActiveCutterId(created.id);
        }
        setNewCutterName('');
        setNewCutterKhataName('');
        setNewCutterPhone('');
        setNewCutterRate('');
        setEditingCutter(null);
        setIsAddCutterOpen(false);
      } catch (e) {
        console.error('Error creating cutter:', e);
        showToast(editingCutter ? 'The ledger could not be updated.' : 'The cutter could not be added.', 'error');
      } finally {
        setIsSavingCutter(false);
      }
    });
  };

  const openCutterEdit = (cutter: Cutter) => {
    setEditingCutter(cutter);
    setNewCutterName(cutter.name);
    setNewCutterKhataName(cutter.khataName || `${cutter.name} Ledger`);
    setNewCutterPhone(cutter.phone || '');
    setNewCutterRate(String(cutter.perPairRate || ''));
    setIsAddCutterOpen(true);
  };

  const handleProceedCutterDelete = () => {
    if (!cutterDeleteTarget) return;
    if (
      !cutterDeleteOptions.deleteCutterFromRoster &&
      !cutterDeleteOptions.deleteOrderCutting &&
      !cutterDeleteOptions.deleteStockDetail
    ) {
      setCutterDeleteValidationError('Please select at least 1 box first.');
      return;
    }
    setCutterDeleteValidationError('');
    setIsCutterDeleteKeyModalOpen(true);
  };

  const handleConfirmCutterDeleteWithKey = async (reason?: string) => {
    if (!cutterDeleteTarget) return;
    await deleteCutterWithOptions(cutterDeleteTarget.id, cutterDeleteOptions, reason);
    if (cutterDeleteOptions.deleteCutterFromRoster && activeCutterId === cutterDeleteTarget.id) {
      setActiveCutterId(null);
    }
    setIsCutterDeleteKeyModalOpen(false);
    setCutterDeleteTarget(null);
    setCutterDeleteValidationError('');
  };

  const handleCutterStatusChange = async () => {
    if (!cutterStatusTarget) return;
    const isActive = cutterStatusTarget.isActive === false;
    try {
      await setCutterActive(cutterStatusTarget.id, isActive);
      showToast(isActive
        ? `${cutterStatusTarget.name} is now active and available for work.`
        : `${cutterStatusTarget.name} has been deactivated.`);
      setCutterStatusTarget(null);
    } catch (error) {
      console.error('Error updating cutter status:', error);
      showToast('The cutter status could not be updated.', 'error');
    }
  };

  // Helper label for Category
  const getCategoryTitle = (cat: CutterCategory) => {
    switch (cat) {
      case 'cutting_man':
        return { title: 'Factory Cutters', subtitle: 'In-house glove cutting operators', singular: 'Cutter' };
      case 'cutting_maker':
        return { title: 'Contract Cutters', subtitle: 'Outside cutters and die contractors', singular: 'Contract Cutter' };
      case 'product':
        return { title: 'Product / Purchase', subtitle: 'Material cutting and fabrication', singular: 'Product Cutter' };
    }
  };

  const catMeta = getCategoryTitle(selectedCategory);

  return (
    <div className="space-y-6 w-full min-w-0 pb-16">
      {/* =========================================================================
          TOP SELECTOR: 3 OPTIONS (Cutting Man | Cutting Maker | Product / Purchase)
          ========================================================================= */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-3 sm:p-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {/* Option A: Cutting Man */}
          <button
            onClick={() => {
              setSelectedCategory('cutting_man');
              setActiveCutterId(null);
            }}
            className={`p-4 rounded-xl border-2 text-left transition-all cursor-pointer ${
              selectedCategory === 'cutting_man'
                ? 'border-blue-600 bg-blue-50/70 shadow-sm'
                : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50'
            }`}
          >
            <div className="flex items-center justify-between mb-2">
              <span className={`px-2.5 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider ${
                selectedCategory === 'cutting_man' ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600'
              }`}>
                Option A
              </span>
              <Scissors className={`w-5 h-5 ${selectedCategory === 'cutting_man' ? 'text-blue-600' : 'text-slate-400'}`} />
            </div>
            <h3 className="font-black text-slate-900 text-base">Cutting Man</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              In-house operator who cuts leather gloves
            </p>
            <div className="mt-2 text-xs font-bold text-blue-800">
              {cutters.filter(c => c.cutterType === 'cutting_man' && c.isActive !== false).length} Active Cutters
            </div>
          </button>

          {/* Option B: Cutting Maker */}
          <button
            onClick={() => {
              setSelectedCategory('cutting_maker');
              setActiveCutterId(null);
            }}
            className={`p-4 rounded-xl border-2 text-left transition-all cursor-pointer ${
              selectedCategory === 'cutting_maker'
                ? 'border-blue-600 bg-blue-50/70 shadow-sm'
                : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50'
            }`}
          >
            <div className="flex items-center justify-between mb-2">
              <span className={`px-2.5 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider ${
                selectedCategory === 'cutting_maker' ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600'
              }`}>
                Option B
              </span>
              <Building className={`w-5 h-5 ${selectedCategory === 'cutting_maker' ? 'text-blue-600' : 'text-slate-400'}`} />
            </div>
            <h3 className="font-black text-slate-900 text-base">Cutting Maker</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Cutter Maker / Outside Die Maker Contractors
            </p>
            <div className="mt-2 text-xs font-bold text-blue-800">
              {cutters.filter(c => c.cutterType === 'cutting_maker' && c.isActive !== false).length} Active Makers
            </div>
          </button>

          {/* Option C: Product / Purchase */}
          <button
            onClick={() => {
              setSelectedCategory('product');
              setActiveCutterId(null);
            }}
            className={`p-4 rounded-xl border-2 text-left transition-all cursor-pointer ${
              selectedCategory === 'product'
                ? 'border-indigo-600 bg-indigo-50/70 shadow-sm'
                : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50'
            }`}
          >
            <div className="flex items-center justify-between mb-2">
              <span className={`px-2.5 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider ${
                selectedCategory === 'product' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600'
              }`}>
                Option C
              </span>
              <Boxes className={`w-5 h-5 ${selectedCategory === 'product' ? 'text-indigo-600' : 'text-slate-400'}`} />
            </div>
            <h3 className="font-black text-slate-900 text-base">Product / Purchase</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Material Product related cutting & fabrication
            </p>
            <div className="mt-2 text-xs font-bold text-indigo-800">
              {cutters.filter(c => c.cutterType === 'product' && c.isActive !== false).length} Active Units
            </div>
          </button>
        </div>
      </div>

      {/* =========================================================================
          VIEW A: STEP A - VERTICAL WHATSAPP-STYLE NUMBERED LIST (1, 2, 3...)
          ========================================================================= */}
      {!activeCutterId && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          {/* Header & Controls */}
          <div className="p-4 sm:p-5 border-b border-slate-200 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-black text-slate-900 flex items-center gap-2">
                  <User className="w-5 h-5 text-blue-600" />
                  <span>{catMeta.title} Roster</span>
                </h2>
                <p className="text-xs text-slate-500">
                  {catMeta.subtitle}. Select a name to open the individual cutting ledger.
                </p>
              </div>

              <button
                type="button"
                onClick={() => {
                  setEditingCutter(null);
                  setNewCutterName('');
                  setNewCutterKhataName('');
                  setNewCutterPhone('');
                  setNewCutterRate('');
                  setIsAddCutterOpen(true);
                }}
                title={`Add ${catMeta.singular}`}
                aria-label={`Add ${catMeta.singular}`}
                className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-blue-600 hover:bg-blue-700 text-white shadow-md shadow-blue-600/25 transition active:scale-95 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>

            {/* Search Bar on Top */}
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder={`Search ${catMeta.singular} by name or phone...`}
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-amber-500/20 bg-white"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-2">
                {([
                  ['all', 'All Cutters', categoryCutters.length],
                  ['active', 'Active', categoryCutters.filter(c => c.isActive !== false).length],
                  ['deactive', 'Inactive', categoryCutters.filter(c => c.isActive === false).length]
                ] as const).map(([filter, label, count]) => (
                  <button
                    key={filter}
                    type="button"
                    onClick={() => setCutterFilter(filter)}
                    className={`rounded-full px-3 py-1.5 text-xs font-bold ${
                      cutterFilter === filter
                        ? filter === 'deactive' ? 'bg-rose-600 text-white' : 'bg-emerald-600 text-white'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {label} ({count})
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setIsCuttingPaymentPdfModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 px-3 py-1.5 text-xs font-bold transition cursor-pointer shrink-0"
                title="Download Cutting Payment List PDF"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Payment PDF</span>
              </button>
            </div>
          </div>

          {filteredCutters.length > 0 && (() => {
            const visibleIds = filteredCutters.map(c => c.id);
            const activeSelected = selectedCutterIds.filter(id => visibleIds.includes(id));
            return (
              <div className="px-4 sm:px-6 py-2.5 border-b border-slate-100 bg-white">
                <BulkDeleteBar
                  selectedCount={activeSelected.length}
                  totalCount={visibleIds.length}
                  itemLabel="cutters"
                  onToggleSelectAll={() =>
                    setSelectedCutterIds(
                      activeSelected.length === visibleIds.length && visibleIds.length > 0 ? [] : visibleIds
                    )
                  }
                  onClearSelection={() => setSelectedCutterIds([])}
                  onDeleteSelected={() => setIsBulkCutterDeleteOpen(true)}
                />
              </div>
            );
          })()}

          {/* WhatsApp-Style Numbered Vertical List */}
          <div className="divide-y divide-slate-100">
            {filteredCutters.length === 0 ? (
              <div className="p-12 text-center text-slate-400">
                <Scissors className="w-10 h-10 mx-auto mb-2 opacity-30" />
                <p className="text-sm font-semibold">No {catMeta.title} entries found</p>
                <p className="text-xs mt-1">Click &ldquo;+&rdquo; above to create a {catMeta.singular} profile.</p>
              </div>
            ) : (
              filteredCutters.map((cutter, index) => {
                const cutterLiveEntries = cuttingEntries.filter(entry => entry.cutterId === cutter.id && !entry.isDeleted && !deletedCuttingIdSet.has(entry.id));
                const cutterEntryIds = new Set(cutterLiveEntries.map(e => e.id));
                const cutterLiveTxs = cuttingTransactions.filter(tx => tx.cutterId === cutter.id && !tx.isDeleted && !deletedCuttingIdSet.has(tx.id) && !cutterEntryIds.has(tx.id));
                const liveGiven =
                  cutterLiveEntries.filter(e => e.type === 'GIVE').reduce((s, e) => s + Math.abs(Number(e.pairs ?? e.totalQty) || 0), 0) +
                  cutterLiveTxs.filter(t => t.type === 'GIVE').reduce((s, t) => s + Math.abs(Number(t.totalQty ?? t.qty) || 0), 0);
                const liveReturned =
                  cutterLiveEntries.filter(e => e.type === 'RETURN').reduce((s, e) => s + Math.abs(Number(e.pairs ?? e.totalQty) || 0), 0) +
                  cutterLiveTxs.filter(t => t.type === 'RETURN').reduce((s, t) => s + Math.abs(Number(t.totalQty ?? t.qty) || 0), 0);
                const liveRec =
                  cutterLiveEntries.filter(e => e.type === 'RECEIVE').reduce((s, e) => s + Math.abs(Number(e.pairs ?? e.totalQty) || 0), 0) +
                  cutterLiveTxs.filter(t => t.type === 'RECEIVE').reduce((s, t) => s + Math.abs(Number(t.totalQty ?? t.qty) || 0), 0);
                const netGiven = Math.max(0, liveGiven - liveReturned);
                const pendingPairs = liveGiven <= 0 ? 0 : Math.max(0, netGiven - liveRec);
                const pendingAmount =
                  cutterLiveEntries.reduce((sum, entry) => {
                    const amt = Math.abs(Number(entry.totalBalance ?? entry.lotTotal ?? 0));
                    return sum + (entry.type === 'RETURN' ? -amt : amt);
                  }, 0) +
                  cutterLiveTxs.reduce((sum, tx) => {
                    const amt = Math.abs(Number(tx.totalBalance ?? tx.lotTotal ?? (Number(tx.qty) || 0) * (Number(tx.rate) || 0)));
                    return sum + (tx.type === 'RETURN' ? -amt : amt);
                  }, 0);
                const financials = cutterFinancialsMap.get(cutter.id) || { totalCutting: 0, totalPaid: 0, pendingBalance: 0 };
                const cleanPendingBalance = Math.abs(financials.pendingBalance) < 0.005 ? 0 : financials.pendingBalance;
                // In cutting ledger, positive pendingBalance = payable to cutter ("You Will Give", green)
                // negative pendingBalance = receivable from cutter ("You Will Get", red)
                const pendingBalSpec = getBalanceColor(-cleanPendingBalance, 'local');
                const isActive = cutter.isActive !== false;
                return (
                  <div
                    key={cutter.id}
                    onClick={() => {
                      try {
                        if (!cutter || !cutter.id) {
                          console.warn('Cannot navigate: cutter or cutter.id missing', cutter);
                          return;
                        }
                        console.log('Navigating to cutter ledger:', cutter.name, cutter.id);
                        setActiveCutterId(cutter.id);
                      } catch (err) {
                        console.error('Error navigating to cutter:', err);
                      }
                    }}
                    className={`p-4 sm:px-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 transition cursor-pointer group ${
                      isActive ? 'hover:bg-amber-50/50' : 'bg-slate-100 opacity-70'
                    }`}
                  >
                    <div className="flex items-center gap-3 sm:gap-4 min-w-0">
                      <input
                        type="checkbox"
                        checked={selectedCutterIds.includes(cutter.id)}
                        onChange={e => {
                          e.stopPropagation();
                          setSelectedCutterIds(prev =>
                            prev.includes(cutter.id) ? prev.filter(id => id !== cutter.id) : [...prev, cutter.id]
                          );
                        }}
                        onClick={e => e.stopPropagation()}
                        className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer shrink-0"
                        aria-label={`Select cutter ${cutter.name}`}
                      />
                      {/* Blue/White Compact Monogram Circle */}
                      <div className="w-9 h-9 rounded-full bg-blue-50 text-blue-700 group-hover:bg-blue-600 group-hover:text-white font-black text-xs flex items-center justify-center shrink-0 transition-colors border border-blue-200">
                        {(cutter.name || 'CU').slice(0, 2).toUpperCase()}
                      </div>

                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="font-bold text-slate-900 text-sm group-hover:text-blue-700 transition truncate">
                            {cutter.name}
                          </h4>
                          <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${isActive ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-rose-50 text-rose-700 border border-rose-200'}`}>
                            {isActive ? 'Active' : 'Inactive'}
                          </span>
                          {pendingPairs > 0 ? (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-800 border border-amber-200">
                              Pending: {pendingPairs} Pairs
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                              Balanced
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-3 mt-1 text-xs text-slate-500 flex-wrap">
                          <span className="font-semibold text-slate-600">{getCutterLedgerName(cutter)}</span>
                          <span className="text-[11px]">Rate: Rs.{cutter.perPairRate || 0}/Pair</span>
                          {cutter.phone ? (
                            <span className="flex items-center gap-1 font-mono text-[11px]">
                              <Phone className="w-3 h-3 text-slate-400" />
                              {cutter.phone}
                            </span>
                          ) : (
                            <span className="text-[11px] text-slate-400">No phone</span>
                          )}

                          <span className="text-slate-300">&bull;</span>
                          <span className="text-[11px]">
                            Last Work: <span className="font-semibold text-slate-700">{cutter.lastTransactionDate ? formatDate(cutter.lastTransactionDate) : 'Recently'}</span>
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Right side: status and roster actions */}
                    <div
                      className="flex items-center justify-between sm:justify-end gap-2 sm:gap-2.5 pt-2 sm:pt-0 border-t border-slate-100 sm:border-t-0 shrink-0"
                      onClick={e => e.stopPropagation()}
                    >
                      <div className="text-left sm:text-right min-w-0">
                        <span className="text-[10px] uppercase font-bold text-slate-400 block leading-tight">Pending Balance</span>
                        <span className={`text-sm sm:text-base font-black font-mono leading-tight block whitespace-nowrap ${pendingBalSpec.textClass}`}>
                          Rs. {Math.abs(cleanPendingBalance).toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                        </span>
                        <span className={`text-[10px] font-bold leading-tight block whitespace-nowrap ${pendingBalSpec.textClass}`}>
                          {pendingBalSpec.shortHint}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setCutterStatusTarget(cutter)}
                        title={`Toggle active status. Ledger total: Rs. ${pendingAmount}`}
                        className={`rounded-full px-3 py-2 text-xs font-bold ${isActive ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'}`}
                      >
                        {isActive ? 'Active' : 'Inactive'}
                      </button>
                      <button type="button" onClick={() => openCutterEdit(cutter)} className="rounded p-2 text-slate-500 hover:text-blue-600" title="Edit cutter">
                        <Pencil className="h-4 w-4" />
                      </button>
                      {canDeleteRecords && (
                        <button
                          type="button"
                          onClick={() => {
                            setCutterDeleteOptions({
                              deleteCutterFromRoster: true,
                              deleteOrderCutting: false,
                              deleteStockDetail: false
                            });
                            setCutterDeleteValidationError('');
                            setCutterDeleteTarget(cutter);
                          }}
                          className="rounded p-2 text-slate-500 hover:text-rose-600 cursor-pointer"
                          title="Delete cutter"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* =========================================================================
          VIEW B: CUTTER LEDGER PAGE
          ========================================================================= */}
      {activeCutterId && (
        !activeCutter || !activeCutterEntries ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-slate-600 shadow-sm my-6">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-amber-700">
              <BookOpen className="h-6 w-6" />
            </div>
            <p className="text-base font-semibold text-slate-800">
              No data found for this cutter. Please add cutting entries first.
            </p>
            <div className="mt-4 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => setActiveCutterId(null)}
                title="Back to Cutters List"
                aria-label="Back to Cutters List"
                className="inline-flex items-center justify-center w-9 h-9 rounded-xl border border-slate-200 bg-slate-100 text-slate-700 hover:bg-slate-200 transition cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-6">
          {/* Cutter ledger header with back button */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <button
                  onClick={() => setActiveCutterId(null)}
                  className="p-2.5 rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-700 transition cursor-pointer"
                  title="Back to Cutters List"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 uppercase">
                      {catMeta.singular}
                    </span>
                    <span className="text-xs text-slate-500 font-mono">
                      ID: #{activeCutter.id.slice(-6)}
                    </span>
                  </div>
                  <h1 className="text-xl sm:text-2xl font-black text-slate-900 mt-0.5">
                    {getCutterLedgerName(activeCutter)}
                  </h1>
                  {activeCutter.isActive === false && (
                    <span className="mt-1 inline-flex rounded-full bg-rose-100 px-2.5 py-1 text-xs font-bold text-rose-700">
                      {activeCutter.name} - INACTIVE - Unavailable
                    </span>
                  )}
                  {activeCutter.phone && (
                    <p className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                      <Phone className="w-3.5 h-3.5" />
                      <span>{activeCutter.phone}</span>
                    </p>
                  )}
                </div>
              </div>

              {/* Three Main Action Buttons as strictly required:
                  [New Cutting (orange)] [Return Cutting (orange/red)] [Receive Cutting (blue)] */}
              <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
                <button
                  type="button"
                  onClick={() => handleOpenTxModal('GIVE')}
                  disabled={activeCutter.isActive === false}
                  className="flex-1 sm:flex-none px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-md shadow-blue-600/25 transition active:scale-95 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <Scissors className="w-4 h-4" />
                  <span>New Cutting</span>
                </button>

                <button
                  type="button"
                  onClick={handleOpenReturnCuttingModal}
                  disabled={activeCutter.isActive === false}
                  className="flex-1 sm:flex-none px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold bg-rose-600 hover:bg-rose-700 text-white shadow-md shadow-rose-500/25 transition active:scale-95 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  title="Return Cutting Entry"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Return Cutting</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleOpenTxModal('RECEIVE')}
                  disabled={activeCutter.isActive === false}
                  className="flex-1 sm:flex-none px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-md shadow-blue-600/25 transition active:scale-95 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <ArrowDownLeft className="w-4 h-4" />
                  <span>Receive Cutting</span>
                </button>
              </div>
            </div>

            {/* Amounts and outstanding balance follow the active date filter. */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 mt-6 pt-5 border-t border-slate-100">
              <div className="p-4 rounded-xl bg-amber-50/80 border border-amber-200">
                <span className="text-[11px] font-bold uppercase tracking-wider text-amber-800 block">
                  Total Cutting Amount
                </span>
                <div className="text-2xl font-black text-amber-700 font-mono mt-1">
                  Rs. {totalCuttingAmount.toLocaleString()}
                </div>
                <p className="text-[11px] text-amber-900/70 mt-1">Based on cutting entries in this date range</p>
              </div>

              <div className="p-4 rounded-xl bg-emerald-50/80 border border-emerald-200">
                <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-800 block">
                  Total Paid
                </span>
                <div className="text-2xl font-black text-emerald-700 font-mono mt-1">
                  Rs. {totalPaid.toLocaleString()}
                </div>
                <p className="text-[11px] text-emerald-900/70 mt-1">Cash Paid (Out) to {activeCutter.name}</p>
              </div>

              <div className="p-4 rounded-xl bg-blue-50/80 border border-blue-200">
                <span className="text-[11px] font-bold uppercase tracking-wider text-blue-800 block">
                  Pending Balance
                </span>
                <div className={`text-2xl font-black font-mono mt-1 ${remainingBalance < 0 ? 'text-emerald-700' : 'text-blue-700'}`}>
                  Rs. {remainingBalance.toLocaleString()}
                </div>
                <p className="text-[11px] text-blue-900/70 mt-1">Cutting Amount minus Total Paid & Returns</p>
                {extraPaid > 0 && (
                  <p className="mt-2 text-sm font-black text-emerald-700">Extra Paid: Rs. {extraPaid.toLocaleString()}</p>
                )}
              </div>
            </div>

            <div className="mt-4 rounded-xl border border-blue-200 bg-blue-50/70 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <span className="text-blue-900">
                  Total Advance: <span className="font-mono font-black text-slate-900">Rs. {activeCutterAdvanceSummary.totalAdvance.toLocaleString()}</span>
                </span>
                <span className="text-blue-300">|</span>
                <span className="text-blue-900">
                  Total Cutting Deducted: <span className="font-mono font-black text-emerald-700">Rs. {activeCutterAdvanceSummary.used.toLocaleString()}</span>
                </span>
                <span className="text-blue-300">|</span>
                <span className="text-blue-900">
                  Remaining Advance: <span className={`font-mono font-black ${activeCutterAdvanceSummary.balance > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>Rs. {activeCutterAdvanceSummary.balance.toLocaleString()}</span>
                </span>
              </div>
              <div className="flex items-center gap-2">
                {activeCutterAdvanceSummary.party ? (
                  <>
                    <span className="inline-flex items-center gap-1 rounded bg-white border border-blue-200 px-2 py-0.5 text-[11px] font-bold text-blue-700">
                      <Link2 className="w-3 h-3" />
                      <span>Linked: {activeCutterAdvanceSummary.party.name}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setLinkAdvanceSearch('');
                        setIsLinkAdvanceOpen(true);
                      }}
                      className="rounded border border-blue-200 bg-white px-2 py-0.5 text-[11px] font-bold text-blue-700 hover:bg-blue-100 cursor-pointer"
                    >
                      Change
                    </button>
                    {activeCutterAdvanceSummary.party.linkedTargetType === 'cutter' && (
                      <button
                        type="button"
                        onClick={() => void linkAdvancePartyTarget(activeCutterAdvanceSummary.party!.id, null)}
                        className="inline-flex items-center gap-1 rounded border border-rose-200 bg-white px-2 py-0.5 text-[11px] font-bold text-rose-600 hover:bg-rose-50 cursor-pointer"
                        title="Unlink Advance Party"
                      >
                        <Unlink className="w-3 h-3" />
                        <span>Unlink</span>
                      </button>
                    )}
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setLinkAdvanceSearch('');
                      setIsLinkAdvanceOpen(true);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-blue-600 hover:bg-blue-700 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                  >
                    <Link2 className="w-3 h-3" />
                    <span>Link Advance Party</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* History Table like manual notebook */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-slate-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-bold text-slate-900 text-base">
                  Notebook Ledger &bull; {activeCutter.name}
                </h3>
                <p className="text-xs text-slate-500">
                  Cutting ledger with lot totals and running balances.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button onClick={handleDateWisePdf} className="rounded-lg bg-blue-600 px-3 py-2 text-xs font-bold text-white hover:bg-blue-700 cursor-pointer">Date-Range Ledger PDF</button>
                <button onClick={handleFullLedgerPdf} className="rounded-lg bg-rose-600 px-3 py-2 text-xs font-bold text-white hover:bg-rose-700 cursor-pointer">Full Ledger PDF</button>
                <button onClick={() => void handleFullLedgerExcel()} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700 cursor-pointer"><Download className="w-3.5 h-3.5" />Excel</button>
                <button onClick={handleCashbookPdf} className="rounded-lg bg-slate-700 px-3 py-2 text-xs font-bold text-white hover:bg-slate-800 cursor-pointer">Cashbook PDF</button>
                <button onClick={() => openPaymentModal('cash_out')} className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-2 text-xs font-bold text-white hover:bg-rose-700 transition shadow-xs cursor-pointer">
                  <Minus className="w-3.5 h-3.5" />
                  <span>Cash Out (Payment)</span>
                </button>
                <button onClick={() => openPaymentModal('cash_in')} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700 transition shadow-xs cursor-pointer">
                  <Plus className="w-3.5 h-3.5" />
                  <span>Cash In</span>
                </button>
                <button onClick={openAddAdvanceModal} title="Add Advance" aria-label="Add Advance" className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-2 text-xs font-bold text-white hover:bg-blue-700 transition shadow-xs cursor-pointer">
                  <Plus className="w-3.5 h-3.5" />
                  <span>Advance</span>
                </button>
                <button onClick={openAdvanceDeductModal} className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-2 text-xs font-bold text-white hover:bg-violet-700 transition shadow-xs cursor-pointer">
                  <Minus className="w-3.5 h-3.5" />
                  <span>Advance Deduct</span>
                </button>
              </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                  <input
                    type="search"
                    value={ledgerSearch}
                    onChange={e => setLedgerSearch(e.target.value)}
                    placeholder="Search by customer name or Bill / Gate Pass No"
                    className="w-full max-w-sm rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                  <select value={ledgerDateFilter} onChange={event => setLedgerDateFilter(event.target.value as LedgerDateFilter)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
                    {['All Time', 'Today', 'Last 7 Days', 'Last 30 Days', 'This Month', 'Last Month', 'Others'].map(filter => <option key={filter} value={filter}>{filter}</option>)}
                  </select>
                  {ledgerDateFilter === 'Others' && (
                    <>
                      <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">
                        From <DateInputDMY value={filterFromDate} onChange={val => setFilterFromDate(val)} className="rounded-lg border border-slate-300 px-2 py-2 text-sm w-[125px]" />
                      </label>
                      <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">
                        To <DateInputDMY value={filterToDate} onChange={val => setFilterToDate(val)} className="rounded-lg border border-slate-300 px-2 py-2 text-sm w-[125px]" />
                      </label>
                    </>
                  )}
                </div>
                <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-600">{unifiedLedgerRows.length} Entries</span>
              </div>
              {unifiedLedgerRows.length > 0 && (() => {
                const allKeys = unifiedLedgerRows.map(r => `${r.kind}:${r.id}`);
                const activeSelected = selectedLedgerKeys.filter(k => allKeys.includes(k));
                return (
                  <BulkDeleteBar
                    selectedCount={activeSelected.length}
                    totalCount={allKeys.length}
                    itemLabel="entries"
                    onToggleSelectAll={() =>
                      setSelectedLedgerKeys(
                        activeSelected.length === allKeys.length && allKeys.length > 0 ? [] : allKeys
                      )
                    }
                    onClearSelection={() => setSelectedLedgerKeys([])}
                    onDeleteSelected={() => setIsBulkLedgerDeleteOpen(true)}
                  />
                );
              })()}
            </div>

            {unifiedLedgerRows.length === 0 ? (
              <div className="p-12 text-center text-slate-400">
                <BookOpen className="w-8 h-8 mx-auto mb-2 opacity-40" />
                <p className="text-xs">{ledgerSearch ? 'No matching customer or Bill / Gate Pass entries.' : `No entries in ${activeCutter.name}'s notebook yet.`}</p>
                <p className="text-xs mt-1 text-slate-500">
                  Select "Issue Cutting" or "Receive Cutting" above to add the first record.
                </p>
              </div>
            ) : (
              <>
                {/* Mobile Card List (<= 768px) */}
                <div className="erp-mobile-only divide-y divide-slate-200 bg-white">
                  {unifiedLedgerRows.map(row => {
                    const rowKey = `${row.kind}:${row.id}`;
                    if (row.kind === 'advance_given') {
                      return (
                        <div key={`${row.id}-mob`} className="p-3.5 space-y-1.5 border-l-4 bg-blue-50/75 border-l-blue-600">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-[13px] font-black text-blue-950">
                                {row.article}
                              </div>
                              <div className="text-[11px] font-mono mt-0.5 text-blue-700">
                                {formatDate(row.date)} &bull; {row.billNo}
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <div className="text-[14px] font-mono font-black text-blue-700">
                                Advance: +Rs. {Math.abs(row.amount).toLocaleString()}
                              </div>
                              <div className="text-[11px] font-mono font-bold text-blue-900">
                                Remaining Advance: Rs. {(row.advRunningBal ?? 0).toLocaleString()}
                              </div>
                            </div>
                          </div>
                          {canDeleteRecords && (
                            <div className="flex items-center justify-end gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() => setAdvanceEntryToDelete(row.rawAdvanceEntry)}
                                className="p-1.5 rounded bg-rose-50 border border-rose-200 text-rose-600 cursor-pointer"
                                title="Delete Advance Entry"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    }

                    if (row.kind === 'payment') {
                      const isCashOut = row.paymentType === 'cash_out';
                      const billLabel = row.billNo && row.billNo.trim() ? `Bill: ${row.billNo.trim()}` : '-';
                      return (
                        <div key={`${row.id}-mob`} className={`p-3.5 space-y-1.5 ${isCashOut ? 'bg-rose-50/40' : 'bg-emerald-50/40'}`}>
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-[13px] font-bold text-slate-900">
                                {isCashOut ? 'Cash Paid Out' : 'Cash In'} &bull; {row.article}
                              </div>
                              <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                                {formatDate(row.date)} &bull; {billLabel}
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <div className={`text-[14px] font-mono font-black ${isCashOut ? 'text-rose-700' : 'text-emerald-700'}`}>
                                {isCashOut ? `-Rs. ${Math.abs(row.amount).toLocaleString()}` : `+Rs. ${row.amount.toLocaleString()}`}
                              </div>
                              <div className="text-[11px] font-mono font-bold text-blue-800">
                                Bal: Rs. {row.runningBal.toLocaleString()}
                              </div>
                              {row.advBalanceAfter !== undefined && (
                                <div className="text-[10px] font-mono font-bold text-amber-900">
                                  Remaining Advance: Rs. {row.advBalanceAfter.toLocaleString()}
                                </div>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center justify-end gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => handleOpenEditPayment(row.rawPayment)}
                              className="p-1.5 rounded bg-white border border-slate-200 text-slate-600 hover:text-blue-600 cursor-pointer"
                              title="Edit Payment"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            {canDeleteRecords && (
                              <button
                                type="button"
                                onClick={() => confirmDeletePayment(row.rawPayment)}
                                className="p-1.5 rounded bg-rose-50 border border-rose-200 text-rose-600 cursor-pointer"
                                title="Delete Payment"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    }

                    if (row.kind !== 'cutting') return null;
                    const entry = row.rawEntry;
                    const isReturn = entry.type === 'RETURN';
                    const isExtraCutting = !isReturn && entry.type === 'RECEIVE' && Boolean(entry.isExtraCutting);
                    const billLabel = entry.billNo && entry.billNo.trim() ? `Bill: ${entry.billNo.trim()}` : '-';
                    const linkedOrder =
                      (entry.orderId ? orders.find(o => o.id === entry.orderId) : undefined) ||
                      (entry.orderNo
                        ? orders.find(o => o.orderNo === entry.orderNo && (!entry.customerName || o.customerName.trim().toLowerCase() === entry.customerName.trim().toLowerCase()))
                        : undefined);

                    return (
                      <div key={`${entry.id}-mob`} className={`p-3.5 space-y-2 ${isReturn ? 'bg-[#ffe6e6]/60' : 'bg-white'}`}>
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2 min-w-0">
                            <input
                              type="checkbox"
                              checked={selectedLedgerKeys.includes(rowKey)}
                              onChange={() =>
                                setSelectedLedgerKeys(prev =>
                                  prev.includes(rowKey) ? prev.filter(k => k !== rowKey) : [...prev, rowKey]
                                )
                              }
                              className="mt-1 h-4 w-4 rounded border-slate-300 text-blue-600 cursor-pointer shrink-0"
                            />
                            <div className="min-w-0">
                              <div className="text-[14px] font-bold text-slate-900 erp-wrap-text">
                                {entry.articleTitle || entry.article} {entry.sizeName || entry.size ? `(Size ${entry.sizeName || entry.size})` : ''}
                              </div>
                              <div className="text-[11px] font-semibold text-slate-600 erp-wrap-text">
                                {entry.customerName || 'Stock - No Order'}{entry.orderNo ? ` • ${entry.orderNo}` : ''}
                              </div>
                              <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                                {formatDate(entry.date)} &bull; {billLabel}
                              </div>
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className={`text-[14px] font-mono font-black ${isReturn ? 'text-[#cc0000]' : isExtraCutting ? 'text-rose-700' : 'text-slate-900'}`}>
                              {isReturn ? '-' : ''}{Math.abs(entry.pairs).toLocaleString()} Pairs
                            </div>
                            <div className="text-[11px] font-mono font-bold text-blue-800">
                              Bal: Rs. {row.runningBal.toLocaleString()}
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-100 text-[11px]">
                          <div className="text-slate-600 font-mono space-y-0.5">
                            <div>
                              Rate: Rs. {entry.rate || 0} &bull; Cutting Amt: <strong>{isReturn ? `-Rs. ${Math.abs(row.amount).toLocaleString()}` : `Rs. ${row.amount.toLocaleString()}`}</strong>
                            </div>
                            {(row.advanceDeducted > 0 || row.advBalanceAfter !== undefined) && (
                              <div className="text-[10px]">
                                {row.advanceDeducted > 0 && (
                                  <span className="font-bold text-violet-700">Advance Deducted: -Rs. {row.advanceDeducted.toLocaleString()} &bull; </span>
                                )}
                                {row.advBalanceAfter !== undefined && (
                                  <span className="font-bold text-slate-700">Remaining Advance: Rs. {row.advBalanceAfter.toLocaleString()}</span>
                                )}
                              </div>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                openArticleCuttingPdfPreview({
                                  articleName: entry.articleTitle || entry.article || 'Article',
                                  order: linkedOrder,
                                  derivedMetrics: linkedOrder ? getOrderDerivedMetrics(linkedOrder) : null,
                                  cuttingEntries,
                                  cuttingTransactions,
                                  cuttings,
                                  extraCuttingTransfers,
                                  cuttingStockTransfers,
                                  deletedCuttingIds: deletedCuttingIdsList,
                                  deliveryHistory,
                                  orderDispatchHistory,
                                  deletedDeliveryIds: deletedDeliveryIdsList,
                                  factoryName: settings?.factoryName,
                                  fallbackCustomerName: entry.customerName || 'Stock',
                                  fallbackOrderNo: entry.orderNo || 'DirectStock',
                                  fallbackDate: entry.date,
                                  fallbackCutterId: activeCutter.id
                                });
                              }}
                              className="inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 hover:bg-rose-100 px-2 py-1 text-[10px] font-bold text-rose-700 cursor-pointer"
                              title="PDF Preview for this Article"
                            >
                              <FileText className="w-3 h-3 text-rose-600" />
                              <span>PDF</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditEntry(entry)}
                              className="p-1.5 rounded bg-slate-100 text-slate-600 hover:text-blue-600 cursor-pointer"
                              title="Edit Cutting Entry"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            {canDeleteRecords && (
                              <button
                                type="button"
                                onClick={() => setDeletingEntry(entry)}
                                className="p-1.5 rounded bg-rose-50 text-rose-600 cursor-pointer"
                                title="Delete Cutting Entry"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Desktop Table (>= 769px) */}
                <DragScrollDiv className="erp-desktop-only overflow-x-auto">
                  <table className="min-w-[1480px] w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200 uppercase text-[10px] tracking-wider">
                        <th className="py-3 px-2.5 text-center w-9 bg-slate-100">
                          <input
                            type="checkbox"
                            checked={
                              unifiedLedgerRows.length > 0 &&
                              unifiedLedgerRows.every(r => selectedLedgerKeys.includes(`${r.kind}:${r.id}`))
                            }
                            onChange={() => {
                              const allKeys = unifiedLedgerRows.map(r => `${r.kind}:${r.id}`);
                              const allSelected =
                                allKeys.length > 0 && allKeys.every(k => selectedLedgerKeys.includes(k));
                              setSelectedLedgerKeys(allSelected ? [] : allKeys);
                            }}
                            className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                            aria-label="Select all ledger entries"
                          />
                        </th>
                        <th className="py-3 px-3.5 bg-slate-100 border-r border-slate-200">
                          1. Date
                        </th>
                        <th className="py-3 px-3 bg-slate-100 border-r border-slate-200">
                          Bill / Gate Pass No
                        </th>
                        <th className="py-3 px-3">2. Customer</th>
                        <th className="py-3 px-3">3. Order No / PO No</th>
                        <th className="py-3 px-3">4. Article</th>
                        <th className="py-3 px-2 text-center">5. Size</th>
                        <th className="py-3 px-3 text-right">6. Pairs</th>
                        <th className="py-3 px-2 text-center">7. Average</th>
                        <th className="py-3 px-3 text-right">8. Rate</th>
                        <th className="py-3 px-3 text-right">9. Cutting Amount</th>
                        <th className="py-3 px-3 text-right bg-violet-50/70 border-l border-violet-100 text-violet-900">
                          Advance Deducted
                        </th>
                        <th className="py-3 px-3 text-right bg-amber-50/70 border-l border-amber-100 text-amber-900">
                          Remaining Advance
                        </th>
                        <th className="py-3 px-3 text-right bg-blue-50/70 border-l border-blue-100 font-black text-blue-900">
                          10. Balance
                        </th>
                        <th className="py-3 px-3 text-center w-24">
                          11. Action
                        </th>
                        <th className="py-3 px-2.5 text-center w-16">
                          PDF
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-medium">
                      {unifiedLedgerRows.map((row) => {
                        const rowKey = `${row.kind}:${row.id}`;
                        if (row.kind === 'advance_given') {
                          return (
                            <tr key={row.id} className="bg-blue-50/75 hover:bg-blue-100/70 border-l-4 border-l-blue-600 transition">
                              <td className="py-3 px-2.5 text-center">
                                <input
                                  type="checkbox"
                                  checked={selectedLedgerKeys.includes(rowKey)}
                                  onChange={() =>
                                    setSelectedLedgerKeys(prev =>
                                      prev.includes(rowKey) ? prev.filter(k => k !== rowKey) : [...prev, rowKey]
                                    )
                                  }
                                  className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                                  aria-label={`Select advance entry ${row.date}`}
                                />
                              </td>
                              <td className="py-3 px-3.5 font-mono border-r border-slate-200 font-bold whitespace-nowrap bg-blue-50/60 text-blue-950">
                                {formatDate(row.date)}
                              </td>
                              <td className="py-3 px-3 font-mono text-[11px] border-r border-slate-200 whitespace-nowrap text-blue-700 bg-blue-50/60">
                                {row.billNo || 'ADV-GIVEN'}
                              </td>
                              <td className="py-3 px-3 font-bold">
                                <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full font-bold border bg-blue-100 text-blue-900 border-blue-200">
                                  Advance Given
                                </span>
                              </td>
                              <td className="py-3 px-3 font-mono text-slate-400 text-xs">—</td>
                              <td className="py-3 px-3 font-black text-blue-950">
                                {row.article}
                              </td>
                              <td className="py-3 px-2 text-center text-slate-400">—</td>
                              <td className="py-3 px-3 text-right text-slate-400">—</td>
                              <td className="py-3 px-2 text-center text-slate-400">—</td>
                              <td className="py-3 px-3 text-right text-slate-400">—</td>
                              <td className="py-3 px-3 text-right font-mono font-black whitespace-nowrap text-blue-700">
                                +Rs. {Math.abs(row.amount).toLocaleString()}
                              </td>
                              <td className="py-3 px-3 text-right text-slate-400 bg-violet-50/30 border-l border-violet-100">—</td>
                              <td className="py-3 px-3 text-right font-mono font-black whitespace-nowrap bg-amber-50/60 border-l border-amber-100 text-amber-900">
                                Rs. {(row.advRunningBal ?? 0).toLocaleString()}
                              </td>
                              <td className="py-3 px-3 text-right font-mono font-black border-l whitespace-nowrap border-blue-200 text-blue-900 bg-blue-100/60">
                                Adv Bal: Rs. {(row.advRunningBal ?? 0).toLocaleString()}
                              </td>
                              <td className="py-3 px-3 text-center">
                                {canDeleteRecords ? (
                                  <button
                                    type="button"
                                    onClick={() => setAdvanceEntryToDelete(row.rawAdvanceEntry)}
                                    className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                                    title="Delete Advance Entry"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                ) : (
                                  <span className="text-slate-300">—</span>
                                )}
                              </td>
                              <td className="py-3 px-2.5 text-center text-slate-300">—</td>
                            </tr>
                          );
                        }

                        if (row.kind === 'payment') {
                          const isCashOut = row.paymentType === 'cash_out';
                          const billDisplay = row.billNo && row.billNo.trim() ? `Bill: ${row.billNo.trim()}` : '-';
                          return (
                            <tr key={row.id} className={isCashOut ? 'bg-rose-50/40 hover:bg-rose-50/70 transition' : 'bg-emerald-50/40 hover:bg-emerald-50/70 transition'}>
                              <td className="py-3 px-2.5 text-center">
                                <input
                                  type="checkbox"
                                  checked={selectedLedgerKeys.includes(rowKey)}
                                  onChange={() =>
                                    setSelectedLedgerKeys(prev =>
                                      prev.includes(rowKey) ? prev.filter(k => k !== rowKey) : [...prev, rowKey]
                                    )
                                  }
                                  className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                                  aria-label={`Select payment ${row.date}`}
                                />
                              </td>
                              <td className="py-3 px-3.5 font-mono bg-white border-r border-slate-200 font-bold whitespace-nowrap">
                                {formatDate(row.date)}
                              </td>
                              <td className="py-3 px-3 font-mono text-[11px] text-slate-500 bg-white border-r border-slate-200 whitespace-nowrap">
                                {billDisplay}
                              </td>
                              <td className="py-3 px-3 font-bold">
                                <span className={`inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full font-bold ${
                                  isCashOut ? 'bg-rose-100 text-rose-800' : 'bg-emerald-100 text-emerald-800'
                                }`}>
                                  {isCashOut ? 'Cash Paid Out' : 'Cash In'}
                                </span>
                              </td>
                              <td className="py-3 px-3 font-mono text-slate-400 text-xs">—</td>
                              <td className="py-3 px-3 font-semibold text-slate-800">
                                {row.article}
                              </td>
                              <td className="py-3 px-2 text-center text-slate-400">—</td>
                              <td className="py-3 px-3 text-right text-slate-400">—</td>
                              <td className="py-3 px-2 text-center text-slate-400">—</td>
                              <td className="py-3 px-3 text-right text-slate-400">—</td>
                              <td className={`py-3 px-3 text-right font-mono font-black ${
                                isCashOut ? 'text-rose-700' : 'text-emerald-700'
                              }`}>
                                {isCashOut ? `-Rs. ${Math.abs(row.amount).toLocaleString()}` : `+Rs. ${row.amount.toLocaleString()}`}
                              </td>
                              <td className="py-3 px-3 text-right text-slate-400 bg-violet-50/30 border-l border-violet-100">—</td>
                              <td className="py-3 px-3 text-right font-mono font-bold bg-amber-50/30 border-l border-amber-100 text-amber-900 whitespace-nowrap">
                                {row.advBalanceAfter !== undefined ? `Rs. ${row.advBalanceAfter.toLocaleString()}` : <span className="text-slate-300 font-normal">—</span>}
                              </td>
                              <td className={`py-3 px-3 text-right font-mono font-black border-l border-blue-100 ${
                                row.runningBal < 0 ? 'text-rose-700 bg-rose-50/50' : 'text-blue-900 bg-blue-50/60'
                              }`}>
                                {row.runningBal < 0 ? `-Rs. ${Math.abs(row.runningBal).toLocaleString()}` : `Rs. ${row.runningBal.toLocaleString()}`}
                              </td>
                              <td className="py-3 px-3 text-center">
                                <div className="flex items-center justify-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => handleOpenEditPayment(row.rawPayment)}
                                    className="p-1 rounded text-slate-400 hover:text-blue-600 hover:bg-blue-50 transition cursor-pointer"
                                    title="Edit Payment"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  {canDeleteRecords && (
                                    <button
                                      type="button"
                                      onClick={() => confirmDeletePayment(row.rawPayment)}
                                      className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                                      title="Delete Payment"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              </td>
                              <td className="py-3 px-2.5 text-center text-slate-300">—</td>
                            </tr>
                          );
                        }

                          if (row.kind !== 'cutting') return null;
                          const entry = row.rawEntry;
                          const isReturn = entry.type === 'RETURN';
                          const isExtraCutting = !isReturn && entry.type === 'RECEIVE' && Boolean(entry.isExtraCutting);
                          const custLow = (entry.customerName || '').trim().toLowerCase();
                          const isOrphanEntry =
                            !isReturn &&
                            (
                              (!entry.orderId && !entry.orderNo) ||
                              Boolean(entry.isDirectStock) ||
                              custLow.includes('no order') ||
                              custLow.includes('direct to stock') ||
                              custLow === 'direct cutting'
                            );
                          const billDisplay = entry.billNo && entry.billNo.trim() ? `Bill: ${entry.billNo.trim()}` : '-';
                          const linkedOrder =
                            (entry.orderId ? orders.find(o => o.id === entry.orderId) : undefined) ||
                            (entry.orderNo
                              ? orders.find(o => o.orderNo === entry.orderNo && (!entry.customerName || o.customerName.trim().toLowerCase() === entry.customerName.trim().toLowerCase()))
                              : undefined);

                          return (
                            <tr
                              key={entry.id}
                              className={
                                isReturn
                                  ? 'bg-[#ffe6e6] font-bold text-[#cc0000]'
                                  : isOrphanEntry
                                    ? 'bg-rose-50/95 border-l-4 border-l-rose-500 text-rose-950 hover:bg-rose-100/80 transition'
                                    : isExtraCutting
                                      ? 'bg-rose-50/90 hover:bg-rose-100/80 text-rose-900 font-semibold transition'
                                      : 'hover:bg-slate-50/70 transition'
                              }
                            >
                              <td className="py-3.5 px-2.5 text-center">
                                <input
                                  type="checkbox"
                                  checked={selectedLedgerKeys.includes(rowKey)}
                                  onChange={() =>
                                    setSelectedLedgerKeys(prev =>
                                      prev.includes(rowKey) ? prev.filter(k => k !== rowKey) : [...prev, rowKey]
                                    )
                                  }
                                  className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                                  aria-label={`Select cutting entry ${entry.articleTitle || entry.article}`}
                                />
                              </td>
                              <td
                                className={`py-3.5 px-3.5 font-mono border-r border-slate-200 whitespace-nowrap ${
                                  isReturn
                                    ? 'bg-[#ffe6e6] text-[#cc0000]'
                                    : isOrphanEntry || isExtraCutting
                                      ? 'bg-rose-50 text-rose-900 font-bold'
                                      : 'bg-white'
                                }`}
                              >
                                {formatDate(entry.date)}
                              </td>
                              <td className="py-3.5 px-3 font-mono text-[11px] text-slate-500 border-r border-slate-200 whitespace-nowrap">
                                {billDisplay}
                              </td>
                              <td className={`py-3.5 px-3 font-semibold ${isOrphanEntry || isExtraCutting ? 'text-rose-900' : 'text-slate-700'}`}>
                                {entry.customerName || 'Stock - No Order'}
                              </td>
                              <td className="py-3.5 px-3">
                                {entry.orderNo && !isOrphanEntry ? (
                                  <div className="flex flex-col items-start gap-1">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const entryCustNorm = (entry.customerName || '').trim().toLowerCase();
                                        const target =
                                          (entry.orderId ? orders.find(o => o.id === entry.orderId) : undefined) ||
                                          orders.find(o => o.orderNo === entry.orderNo && (!entryCustNorm || o.customerName.trim().toLowerCase() === entryCustNorm));
                                        if (target) {
                                          setSelectedCompanyName(target.customerName);
                                          setSelectedOrderId(target.id);
                                          setActiveModule('order_detail');
                                        } else if (entry.orderId) {
                                          setSelectedCompanyName(entry.customerName || null);
                                          setSelectedOrderId(entry.orderId);
                                          setActiveModule('order_detail');
                                        }
                                      }}
                                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-bold font-mono text-[11px] border transition cursor-pointer ${
                                        isExtraCutting
                                          ? 'bg-rose-100 text-rose-800 border-rose-300 hover:bg-rose-200'
                                          : 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100 hover:text-blue-900'
                                      }`}
                                      title={`Click to view Order ${entry.orderNo}`}
                                    >
                                      <span>{entry.orderNo}</span>
                                      <span className="text-[10px]">&rarr;</span>
                                    </button>
                                    {isExtraCutting && (
                                      <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px] font-black uppercase tracking-wide">
                                        Extra
                                      </span>
                                    )}
                                  </div>
                                ) : (
                                  <div className="flex flex-col items-start gap-1">
                                    <span className="inline-flex items-center px-2 py-0.5 rounded bg-rose-100 border border-rose-300 text-rose-700 font-bold text-[10px]">
                                      No Order / Direct Stock
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setLinkingOrphanEntry(entry);
                                        setLinkTargetOrderId('');
                                      }}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-rose-600 hover:bg-rose-700 text-white font-bold text-[11px] shadow-2xs transition cursor-pointer"
                                    >
                                      <span>Link To Order</span>
                                    </button>
                                  </div>
                                )}
                              </td>
                              <td className={`py-3.5 px-3 font-bold ${isExtraCutting ? 'text-rose-900' : 'text-slate-900'}`}>
                                {entry.articleTitle || entry.article}
                                {isReturn && <span className="mt-0.5 block text-[10px] font-semibold text-[#cc0000]">{entry.remarks}</span>}
                                {isExtraCutting && (
                                  <span className="mt-0.5 inline-flex items-center gap-1 text-[10px] font-black text-rose-700 uppercase tracking-wide">
                                    <span className="px-1.5 py-0.5 rounded bg-rose-100 border border-rose-300 text-rose-700">Extra</span>
                                    <span>Extra Cutting: {Math.abs(entry.pairs).toLocaleString()} Pairs</span>
                                  </span>
                                )}
                              </td>
                              <td className={`py-3.5 px-2 text-center font-semibold ${isExtraCutting ? 'text-rose-900' : 'text-slate-800'}`}>
                                {entry.sizeName || entry.size || '-'}
                              </td>
                              <td
                                className="py-3.5 px-3 text-right font-mono tabular-nums"
                                title={isReturn ? undefined : 'Double-click to quick edit'}
                                onDoubleClick={isReturn ? undefined : () => setInlineEdit({
                                  entry,
                                  field: 'pairs',
                                  value: String(entry.pairs)
                                })}
                              >
                                {(() => {
                                  const activePairsEdit =
                                    inlineEdit && inlineEdit.entry.id === entry.id && inlineEdit.field === 'pairs'
                                      ? inlineEdit
                                      : null;
                                  return activePairsEdit ? (
                                    <input
                                      autoFocus
                                      type="number"
                                      min="0"
                                      placeholder="Pairs"
                                      value={activePairsEdit.value}
                                      onFocus={e => e.target.select()}
                                      onChange={e => setInlineEdit({ ...activePairsEdit, value: e.target.value })}
                                      onBlur={e => {
                                        if (e.currentTarget.dataset.cancelled !== 'true') void saveInlineEdit();
                                      }}
                                      onKeyDown={e => {
                                        if (e.key === 'Enter') {
                                          e.preventDefault();
                                          e.currentTarget.blur();
                                        } else if (e.key === 'Escape') {
                                          e.currentTarget.dataset.cancelled = 'true';
                                          setInlineEdit(null);
                                        }
                                      }}
                                      className="w-20 px-2 py-1 text-right rounded border border-amber-400 outline-none"
                                    />
                                  ) : (
                                  <div className="flex flex-col items-end">
                                    <span
                                      className={
                                        isReturn
                                          ? 'font-black text-[#cc0000]'
                                          : isExtraCutting
                                            ? 'cursor-text font-black text-rose-700'
                                            : 'cursor-text font-bold text-slate-900'
                                      }
                                    >
                                      {isReturn ? '-' : ''}{Math.abs(entry.pairs).toLocaleString()}
                                      {isExtraCutting ? ' Pairs' : ''}
                                    </span>
                                    {isExtraCutting && (
                                      <span className="text-[10px] font-black text-rose-700">
                                        Extra
                                      </span>
                                    )}
                                  </div>
                                  );
                                })()}
                              </td>
                              <td className={`py-3.5 px-2 text-center ${isExtraCutting ? 'text-rose-800' : 'text-slate-600'}`}>{entry.average || '-'}</td>
                              <td
                                className="py-3.5 px-3 text-right font-mono tabular-nums"
                                title={isReturn ? undefined : 'Double-click to quick edit'}
                                onDoubleClick={isReturn ? undefined : () => setInlineEdit({ entry, field: 'rate', value: String(entry.rate) })}
                              >
                                {(() => {
                                  const activeRateEdit =
                                    inlineEdit && inlineEdit.entry.id === entry.id && inlineEdit.field === 'rate'
                                      ? inlineEdit
                                      : null;
                                  return activeRateEdit ? (
                                    <input
                                      autoFocus
                                      type="number"
                                      min="0"
                                      placeholder="Rate"
                                      value={activeRateEdit.value}
                                      onFocus={e => e.target.select()}
                                      onChange={e => setInlineEdit({ ...activeRateEdit, value: e.target.value })}
                                      onBlur={e => {
                                        if (e.currentTarget.dataset.cancelled !== 'true') void saveInlineEdit();
                                      }}
                                      onKeyDown={e => {
                                        if (e.key === 'Enter') {
                                          e.preventDefault();
                                          e.currentTarget.blur();
                                        } else if (e.key === 'Escape') {
                                          e.currentTarget.dataset.cancelled = 'true';
                                          setInlineEdit(null);
                                        }
                                      }}
                                      className="w-20 rounded border border-amber-400 px-2 py-1 text-right outline-none"
                                    />
                                  ) : (
                                  <span className={entry.rate ? (isExtraCutting ? 'cursor-text text-rose-900' : 'cursor-text text-slate-800') : 'cursor-text text-rose-600'}>
                                    {entry.rate ? `Rs. ${entry.rate}` : 'Rs. 0'}
                                  </span>
                                  );
                                })()}
                              </td>
                              <td className={`py-3.5 px-3 text-right font-mono tabular-nums font-bold ${isReturn ? 'text-[#cc0000]' : isExtraCutting ? 'text-rose-800' : 'text-slate-900'}`}>
                                {isReturn ? `-Rs. ${Math.abs(row.amount).toLocaleString()}` : `Rs. ${row.amount.toLocaleString()}`}
                              </td>
                              <td className="py-3.5 px-3 text-right font-mono tabular-nums font-bold bg-violet-50/30 border-l border-violet-100 text-violet-800 whitespace-nowrap">
                                {row.advanceDeducted > 0 ? `-Rs. ${row.advanceDeducted.toLocaleString()}` : <span className="text-slate-300 font-normal">—</span>}
                              </td>
                              <td className="py-3.5 px-3 text-right font-mono tabular-nums font-bold bg-amber-50/30 border-l border-amber-100 text-amber-900 whitespace-nowrap">
                                {row.advBalanceAfter !== undefined ? `Rs. ${row.advBalanceAfter.toLocaleString()}` : <span className="text-slate-300 font-normal">—</span>}
                              </td>
                              <td className={`py-3.5 px-3 text-right font-mono tabular-nums font-bold border-l border-blue-100 ${isReturn ? 'text-[#cc0000]' : isExtraCutting ? 'text-rose-800 bg-rose-100/50' : 'text-blue-900 bg-blue-50/50'}`}>
                                Rs. {row.runningBal.toLocaleString()}
                              </td>
                              <td className="py-3.5 px-3 text-center">
                                <div className="flex items-center justify-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => openEditEntry(entry)}
                                    className="p-1 rounded text-slate-400 hover:text-blue-600 hover:bg-blue-50 transition cursor-pointer"
                                    title="Edit Cutting Entry"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  {canDeleteRecords && (
                                    <button
                                      type="button"
                                      onClick={() => setDeletingEntry(entry)}
                                      className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                                      title="Delete Cutting Entry"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              </td>
                              <td className="py-3.5 px-2.5 text-center">
                                <button
                                  type="button"
                                  onClick={() => {
                                    openArticleCuttingPdfPreview({
                                      articleName: entry.articleTitle || entry.article || 'Article',
                                      order: linkedOrder,
                                      derivedMetrics: linkedOrder ? getOrderDerivedMetrics(linkedOrder) : null,
                                      cuttingEntries,
                                      cuttingTransactions,
                                      cuttings,
                                      extraCuttingTransfers,
                                      cuttingStockTransfers,
                                      deletedCuttingIds: deletedCuttingIdsList,
                                      deliveryHistory,
                                      orderDispatchHistory,
                                      deletedDeliveryIds: deletedDeliveryIdsList,
                                      factoryName: settings?.factoryName,
                                      fallbackCustomerName: entry.customerName || 'Stock',
                                      fallbackOrderNo: entry.orderNo || 'DirectStock',
                                      fallbackDate: entry.date,
                                      fallbackCutterId: activeCutter.id
                                    });
                                  }}
                                  className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 hover:bg-rose-100 px-2 py-1 text-[10px] font-bold text-rose-700 cursor-pointer transition"
                                  title={`PDF Preview for Article ${entry.articleTitle || entry.article}`}
                                >
                                  <FileText className="w-3 h-3 text-rose-600" />
                                  <span>PDF</span>
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                    <tfoot className="border-t-2 border-slate-300 bg-slate-50 font-black text-xs">
                      <tr>
                        <td className="px-2.5 py-3.5 bg-slate-100" />
                        <td className="px-3.5 py-3.5 bg-slate-100 border-r border-slate-200">
                          TOTAL
                        </td>
                        <td className="px-3 py-3.5 bg-slate-100 border-r border-slate-200 text-slate-400">—</td>
                        <td className="px-3 py-3.5 text-slate-700">
                          Paid: Rs. {totalPaid.toLocaleString()}
                        </td>
                        <td className="px-3 py-3.5 text-slate-700">
                          {totalCashIn > 0 ? `Cash In: Rs. ${totalCashIn.toLocaleString()}` : ''}
                        </td>
                        <td className="px-2 py-3.5 text-center text-slate-400">—</td>
                        <td className="px-3 py-3.5 text-right font-mono text-slate-900">
                          {(() => {
                            let normalPairs = 0;
                            let extraSignedPairs = 0;
                            visibleLedgerEntries.forEach(entry => {
                              const p = Math.abs(Number(entry.pairs ?? entry.totalQty) || 0);
                              if (entry.type === 'RETURN') {
                                normalPairs -= p;
                              } else if (entry.type === 'RECEIVE' && entry.isExtraCutting) {
                                extraSignedPairs += entry.extraCuttingQty !== undefined ? Number(entry.extraCuttingQty) : -p;
                              } else {
                                normalPairs += p;
                              }
                            });
                            const totalCutting = normalPairs + extraSignedPairs;
                            return (
                              <div>
                                <span>{totalCutting.toLocaleString()} Pairs</span>
                                {extraSignedPairs !== 0 && (
                                  <span className="block text-[10px] font-black text-rose-700">
                                    Extra: {Math.abs(extraSignedPairs).toLocaleString()} Pairs
                                  </span>
                                )}
                              </div>
                            );
                          })()}
                        </td>
                        <td className="px-2 py-3.5 text-center text-slate-400">—</td>
                        <td className="px-3 py-3.5 text-right text-slate-400">—</td>
                        <td className="px-3 py-3.5 text-right font-mono text-slate-900">
                          Rs. {cuttingEntriesBillsTotal.toLocaleString()}
                        </td>
                        <td className="px-3 py-3.5 text-right font-mono text-violet-800 bg-violet-50/60 border-l border-violet-200 whitespace-nowrap">
                          {activeCutterAdvanceSummary.used > 0 ? `-Rs. ${activeCutterAdvanceSummary.used.toLocaleString()}` : 'Rs. 0'}
                        </td>
                        <td className="px-3 py-3.5 text-right font-mono text-amber-900 bg-amber-50/60 border-l border-amber-200 whitespace-nowrap">
                          Rs. {activeCutterAdvanceSummary.balance.toLocaleString()}
                        </td>
                        <td className="px-3 py-3.5 text-right font-mono text-sm text-blue-900 bg-blue-100/60 border-l border-blue-200">
                          Pending: Rs. {remainingBalance.toLocaleString()}
                        </td>
                        <td className="px-3 py-3.5 text-center text-slate-400">—</td>
                        <td className="px-2.5 py-3.5 text-center text-slate-400">—</td>
                      </tr>
                    </tfoot>
                  </table>
                </DragScrollDiv>
              </>
            )}
          </div>
        </div>
        )
      )}

      {/* =========================================================================
          MODAL 1: ADD CUTTER (Cutting Man / Cutting Maker / Product Cutter)
          ========================================================================= */}
      {isAddCutterOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsAddCutterOpen(false);
          }}
        >
          <div
            className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden my-auto max-h-[92vh] flex flex-col animate-in fade-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-amber-500 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Scissors className="w-5 h-5 text-white" />
                <h3 className="font-bold text-base">{editingCutter ? 'Edit Cutter' : `Add New ${catMeta.singular}`}</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsAddCutterOpen(false)}
                className="p-1.5 rounded-lg hover:bg-white/20 text-white transition cursor-pointer"
                aria-label="Close / Back"
                title="Close / Back (Esc)"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateCutter} className="p-5 space-y-4 overflow-y-auto flex-1">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Cutter / Worker Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Shani, Saleem, Junaid, Shoaib"
                  value={newCutterName}
                  onChange={e => {
                    const name = e.target.value;
                    setNewCutterName(name);
                    if (!editingCutter && (!newCutterKhataName || newCutterKhataName.endsWith(' Ledger'))) {
                      setNewCutterKhataName(name ? `${name} Ledger` : '');
                    }
                  }}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Ledger Name *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. NAIM Ledger"
                  value={newCutterKhataName}
                  onChange={e => setNewCutterKhataName(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Phone / WhatsApp Number
                </label>
                <input
                  type="text"
                  placeholder="0300-1234567"
                  value={newCutterPhone}
                  onChange={e => setNewCutterPhone(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Rate per Pair (Rs.)</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  placeholder="Rate"
                  value={newCutterRate}
                  onFocus={e => e.target.select()}
                  onChange={e => setNewCutterRate(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Category Type
                </label>
                <input
                  type="text"
                  readOnly
                  value={catMeta.title}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 bg-slate-100 text-slate-600 font-bold"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsAddCutterOpen(false)}
                  disabled={isSavingCutter || isSaveLocked}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 border border-slate-200 transition cursor-pointer flex items-center gap-1.5"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Cancel / Back</span>
                </button>
                <button
                  type="submit"
                  disabled={isSavingCutter || isSaveLocked}
                  className="px-5 py-2.5 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-600 text-white shadow-sm transition cursor-pointer disabled:opacity-50"
                >
                  {(isSavingCutter || isSaveLocked) ? 'Saving...' : editingCutter ? 'Update Cutter' : `Save ${catMeta.singular}`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL 2: ENTRY FORM SEQUENCE STRICTLY AS REQUESTED:
          1. Date (Date Picker, default today)
          2. Total pairs quantity
          3. Article (Free text)
          4. Order (Dropdown, filtered dynamically to show ONLY Customer Orders containing selected Article)
          5. Size, rate and total balance
          6. Bill No (Text input)
          7. Factory / Notes (Text input, e.g. "Shoaib Factory")
          8. Checkbox "Add to Stock Ledger?" (Receive only)
          Save Button label: "Save Entry"
          ========================================================================= */}
      {txModalType && activeCutter && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget) handleCloseTxModal();
          }}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl w-full max-w-xl overflow-hidden my-auto max-h-[85vh] sm:max-h-[88vh] flex flex-col animate-in fade-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header - Sticky */}
            <div className={`px-5 py-4 text-white flex items-center justify-between shrink-0 ${
              txModalType === 'GIVE' ? 'bg-amber-500' : 'bg-emerald-600'
            }`}>
              <div className="flex items-center gap-2.5">
                <Scissors className="w-5 h-5 text-white" />
                <div>
                  <h3 className="font-black text-base sm:text-lg">
                    {txModalType === 'GIVE' ? 'Issue Cutting' : 'Receive Cutting'}
                  </h3>
                  <p className="text-xs text-white/90">
                    Cutter: <span className="font-bold underline">{activeCutter.name}</span> &bull; Auto Dual Entry
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleCloseTxModal}
                className="p-1.5 rounded-lg hover:bg-white/20 text-white transition cursor-pointer"
                aria-label="Close / Back"
                title="Close / Back (Esc)"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Entry Form strictly following requested sequence */}
            <form onSubmit={handleSubmitTransaction} className="flex-1 flex flex-col min-h-0 overflow-hidden">
              <div className="flex-1 min-h-0 overflow-y-auto p-5 sm:p-6 space-y-4 overscroll-contain">
              {/* Red Warning Banner on top of form when Complete Order is selected */}
              {isBlockedCompletedOrder && (
                <div className="rounded-xl border-2 border-rose-400 bg-rose-600 px-4 py-3 text-white flex items-center justify-between gap-3 shadow-sm">
                  <div className="flex items-center gap-2.5 text-xs sm:text-sm font-black">
                    <AlertTriangle className="w-5 h-5 shrink-0" />
                    <span>Order Already Completed - No More Cutting Required</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAllowExtraCuttingForCompleted(true)}
                    className="px-3 py-1 rounded-lg bg-white text-rose-700 text-xs font-black hover:bg-rose-50 transition cursor-pointer whitespace-nowrap"
                  >
                    Add Anyway
                  </button>
                </div>
              )}

              {/* Field 1: Date (Date Picker, default today) */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-slate-400" />
                  <span>1. Date *</span>
                </label>
                <DateInputDMY
                  required
                  value={formDate}
                  onChange={val => setFormDate(val)}
                  className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-amber-500/20 bg-white"
                />
              </div>

              {/* Field 2: Article */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  2. Article / Shoes Filter *
                </label>
                {txModalType === 'RECEIVE' ? (
                  <div className="relative" ref={articlePickerRef}>
                    <div className="flex items-center gap-2">
                      <input
                        type="search"
                        role="combobox"
                        aria-expanded={isArticlePickerOpen}
                        aria-controls="receive-article-options"
                        placeholder="Search or type new article name (auto-saves)"
                        value={articleSearch || formArticle}
                        onFocus={() => {
                          setIsArticlePickerOpen(true);
                        }}
                        onChange={event => {
                          const val = event.target.value;
                          setArticleSearch(val);
                          setFormArticle(val);
                          setConfirmedWrongArticle(null);
                          setIsArticlePickerOpen(true);
                        }}
                        className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-amber-500/20 sm:text-sm font-semibold"
                      />
                      {(formArticle || articleSearch) && (
                        <button
                          type="button"
                          onClick={() => {
                            setFormArticle('');
                            setArticleSearch('');
                            setConfirmedWrongArticle(null);
                            setIsArticlePickerOpen(true);
                          }}
                          className="rounded-lg border border-slate-200 p-2 text-slate-500 hover:bg-slate-100"
                          aria-label="Clear selected article"
                          title="Clear article"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      )}
                    </div>

                    {/* Auto-save helper notice when article is new */}
                    {(articleSearch || formArticle) && !articlesMaster.some(a => a.articleName.trim().toLowerCase() === (articleSearch || formArticle).trim().toLowerCase()) && (
                      <div className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold text-blue-700 bg-blue-50 px-2.5 py-1 rounded-lg border border-blue-200">
                        <Check className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                        <span>New article "{articleSearch || formArticle}" will be auto-saved on Receive</span>
                      </div>
                    )}

                    {isArticlePickerOpen && (() => {
                      const reqArts = deliveryToExistingOrder && selectedExistingOrder ? getOrderRequiredArticles(selectedExistingOrder) : [];
                      const reqSet = new Set(reqArts.map(a => a.trim().toLowerCase()));
                      const query = articleSearch.trim().toLowerCase();
                      const orderScoped = reqArts
                        .filter(name => !query || name.toLowerCase().includes(query))
                        .map(name => allArticleOptions.find(a => a.articleName.trim().toLowerCase() === name.trim().toLowerCase()) || { id: `req-${name}`, articleName: name });
                      const otherScoped = filteredArticleOptions.filter(a => !reqSet.has(a.articleName.trim().toLowerCase()));

                      return (
                        <div id="receive-article-options" role="listbox" className="absolute z-20 mt-1 max-h-60 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-xl">
                          {selectedExistingOrder && deliveryToExistingOrder && orderScoped.length > 0 && (
                            <>
                              <div className="px-3 py-1 text-[10px] font-black uppercase tracking-wider text-emerald-800 bg-emerald-50 rounded-md mb-0.5">
                                Order wale Articles
                              </div>
                              {orderScoped.map(article => (
                                <button
                                  key={`ord-art-${article.articleName}`}
                                  type="button"
                                  role="option"
                                  aria-selected={formArticle === article.articleName}
                                  onClick={() => handleArticleSelection(article.articleName)}
                                  className="block w-full rounded-lg px-3 py-2 text-left text-xs font-bold text-emerald-900 hover:bg-emerald-50"
                                >
                                  ✓ {article.articleName}{article.articleCode ? ` (${article.articleCode})` : ''}
                                </button>
                              ))}
                            </>
                          )}

                          {otherScoped.length > 0 && (
                            <>
                              {selectedExistingOrder && deliveryToExistingOrder && (
                                <div className="px-3 py-1 text-[10px] font-black uppercase tracking-wider text-amber-800 bg-amber-50 rounded-md mt-1 mb-0.5">
                                  Other Articles — Not Part of This Order
                                </div>
                              )}
                              {otherScoped.map(article => (
                                <button
                                  key={`${article.id}-${article.articleName}`}
                                  type="button"
                                  role="option"
                                  aria-selected={formArticle === article.articleName}
                                  onClick={() => handleArticleSelection(article.articleName)}
                                  className="block w-full rounded-lg px-3 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-amber-50 hover:text-amber-900"
                                >
                                  {article.articleName}{article.articleCode ? ` (${article.articleCode})` : ''}
                                </button>
                              ))}
                            </>
                          )}

                          {orderScoped.length === 0 && otherScoped.length === 0 && (
                            <p className="px-3 py-2 text-xs text-slate-500">
                              Type to enter custom article (auto-saves on receive).
                            </p>
                          )}
                          <button type="button" role="option" onClick={() => handleArticleSelection('__other__')} className="block w-full rounded-lg px-3 py-2 text-left text-xs font-bold text-blue-700 hover:bg-blue-50 border-t border-slate-100">
                            + Other — configure article with size matrix
                          </button>
                        </div>
                      );
                    })()}
                  </div>
                ) : (
                  <input
                    type="text"
                    required
                    placeholder="e.g. Average, PUJA, Foam"
                    value={formArticle}
                    onChange={e => setFormArticle(e.target.value)}
                    className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                  />
                )}
                {showNewArticleForm && txModalType === 'RECEIVE' && (
                  <div className="mt-3 space-y-3 rounded-xl border border-blue-200 bg-blue-50 p-3">
                    <label className="block text-xs font-bold text-slate-700">
                      Article Number / Name
                      <input required value={newArticleForm.articleName} onChange={event => setNewArticleForm(form => ({ ...form, articleName: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-normal" />
                    </label>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="block text-xs font-bold text-slate-700">
                        Size Name
                        <input required value={newArticleForm.sizeName} onChange={event => setNewArticleForm(form => ({ ...form, sizeName: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-normal" />
                      </label>
                      <label className="block text-xs font-bold text-slate-700">
                        Size / Pairs
                        <input required type="number" min="0" placeholder="Pairs" value={newArticleForm.pairs} onFocus={e => e.target.select()} onChange={event => setNewArticleForm(form => ({ ...form, pairs: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-normal" />
                      </label>
                    </div>
                    <button type="button" onClick={() => void handleSaveNewArticle()} className="rounded-lg bg-blue-600 px-3 py-2 text-xs font-bold text-white hover:bg-blue-700">Save Article</button>
                  </div>
                )}
              </div>

              {/* Destination Summary banner */}
              {txModalType === 'RECEIVE' && (
                <div className="p-3 bg-blue-50 border border-blue-200 rounded-xl text-xs font-bold text-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-slate-600 font-semibold">This entry will go to (Single Entry ID):</span>
                  <span className="text-blue-700 font-black">
                    Stock Management (Always){' '}
                    {deliveryToExistingOrder
                      ? `+ Order ${orders.find(o => o.id === formOrderId)?.orderNo || '(Select Below)'}`
                      : deliveryToNewOrder
                        ? `+ New Order (${newOrderCustomerName || 'Type Customer'})`
                        : '(Stock - No Order)'}
                  </span>
                </div>
              )}

              {/* Checkboxes for Delivery Choice: Both can be ticked */}
              {txModalType === 'RECEIVE' && (
                <fieldset className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <legend className="px-1 text-xs font-bold text-slate-700 uppercase tracking-wider">
                    DELIVERY CHOICE / CHECK DESTINATION * (Both Can Be Ticked)
                  </legend>

                  <div className="space-y-2">
                    {/* Checkbox 1: Add to Stock - Stock Management */}
                    <label className={`flex items-start gap-2.5 text-xs font-semibold cursor-pointer p-2.5 rounded-xl border transition ${
                      deliveryToStock
                        ? 'border-emerald-500 bg-emerald-50/80 text-emerald-950 shadow-2xs' 
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100/60'
                    }`}>
                      <input 
                        type="checkbox" 
                        checked={deliveryToStock} 
                        onChange={e => setDeliveryToStock(e.target.checked)} 
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                      />
                      <div>
                        <span className="font-bold flex items-center gap-1.5">
                          <span>1. Add to Stock - Stock Management</span>
                          {deliveryToStock && <span className="text-emerald-600 font-black">✓</span>}
                        </span>
                        <span className="text-[11px] text-slate-500 font-normal block mt-0.5">
                          Stores cutting pairs in Stock Management Directory & Transaction History (Stock IN).
                        </span>
                      </div>
                    </label>

                    {/* Checkbox 2: Add to Existing Order - Order Detail */}
                    <label className={`flex items-start gap-2.5 text-xs font-semibold cursor-pointer p-2.5 rounded-xl border transition ${
                      deliveryToExistingOrder
                        ? 'border-blue-500 bg-blue-50/80 text-blue-950 shadow-2xs' 
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100/60'
                    }`}>
                      <input 
                        type="checkbox" 
                        checked={deliveryToExistingOrder} 
                        onChange={e => {
                          const checked = e.target.checked;
                          setDeliveryToExistingOrder(checked);
                          setAllowExtraCuttingForCompleted(false);
                          if (checked) {
                            setDeliveryToNewOrder(false);
                            if (formOrderId) {
                              void checkOrderStatusAndAlert(formOrderId);
                            }
                          }
                        }} 
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                      />
                      <div>
                        <span className="font-bold flex items-center gap-1.5">
                          <span>2. Add to Existing Order - Order Detail</span>
                          {deliveryToExistingOrder && <span className="text-blue-600 font-black">✓</span>}
                        </span>
                        <span className="text-[11px] text-slate-500 font-normal block mt-0.5">
                          Links entry to a Customer Order (PO) and ALSO stores it in Stock History with the Order No.
                        </span>
                      </div>
                    </label>

                    {/* Checkbox 3: Add to New Order */}
                    <label className={`flex items-start gap-2.5 text-xs font-semibold cursor-pointer p-2.5 rounded-xl border transition ${
                      deliveryToNewOrder
                        ? 'border-indigo-500 bg-indigo-50/80 text-indigo-950 shadow-2xs' 
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100/60'
                    }`}>
                      <input 
                        type="checkbox" 
                        checked={deliveryToNewOrder} 
                        onChange={e => {
                          const checked = e.target.checked;
                          setDeliveryToNewOrder(checked);
                          if (checked) {
                            setDeliveryToExistingOrder(false);
                            setAllowExtraCuttingForCompleted(false);
                          }
                        }} 
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                      />
                      <div>
                        <span className="font-bold flex items-center gap-1.5">
                          <span>3. Add to New Order</span>
                          {deliveryToNewOrder && <span className="text-indigo-600 font-black">✓</span>}
                        </span>
                        <span className="text-[11px] text-slate-500 font-normal block mt-0.5">
                          Creates a new Customer Order and stores the cutting entry once across Order & Stock History.
                        </span>
                      </div>
                    </label>
                  </div>

                  <p className="mt-2 rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-[11px] font-semibold text-emerald-900">
                    Always saves to Stock History. If an order is also checked, it links to the Order while remaining in Stock.
                  </p>
                </fieldset>
              )}

              {/* Field 3: Customer Order selection (When deliveryToExistingOrder is checked) */}
              {txModalType === 'RECEIVE' && deliveryToExistingOrder && (
                <div className="space-y-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center justify-between">
                    <span>Select Customer Order (PO) *</span>
                    <span className="text-[10px] text-blue-600 font-bold">
                      {isCheckingOrderStatus ? 'Checking Order Status...' : 'Linked Order Required'}
                    </span>
                  </label>
                  <select
                    required
                    value={formOrderId}
                    onChange={e => {
                      const orderId = e.target.value;
                      setFormOrderId(orderId);
                      setFormArticle('');
                      setArticleSearch('');
                      setConfirmedWrongArticle(null);
                      setWrongArticleConfirm(null);
                      setAllowExtraCuttingForCompleted(false);
                      setLiveOrderStatusOverride(null);
                      void checkOrderStatusAndAlert(orderId);
                    }}
                    className={`w-full px-3 py-2 text-xs sm:text-sm rounded-xl border bg-white focus:outline-none focus:ring-2 ${
                      isBlockedCompletedOrder
                        ? 'border-rose-400 focus:ring-rose-500/20 text-rose-900'
                        : isExtraCuttingMode
                          ? 'border-rose-500 bg-rose-50/40 focus:ring-rose-500/20 text-rose-950'
                          : 'border-slate-300 focus:ring-blue-500/20'
                    }`}
                  >
                    <option value="">-- Select Customer Order (PO) --</option>
                    {filteredOrdersForArticle.map(ord => (
                      <option key={ord.id} value={ord.id}>
                        {ord.customerName} - {formatDate(ord.orderDate)} - {ord.orderNo}{isOrderCompleted(ord) ? ' (Completed)' : ''}
                      </option>
                    ))}
                  </select>

                  {selectedExistingOrder && (() => {
                    const breakdown = getOrderArticleBreakdown(selectedExistingOrder);
                    if (breakdown.length === 0) return null;
                    return (
                      <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-xs text-emerald-950 space-y-1">
                        <p className="font-black text-emerald-900">Articles in this Order:</p>
                        <ul className="space-y-0.5 font-bold text-emerald-800">
                          {breakdown.map((b, idx) => (
                            <li key={`${b.article}-${b.size}-${idx}`}>
                              • {b.article} - Size {b.size} - Order {b.orderQty.toLocaleString()}
                            </li>
                          ))}
                        </ul>
                        <p className="text-[11px] font-semibold text-emerald-700 pt-0.5">
                          No other articles exist in this Order.
                        </p>
                      </div>
                    );
                  })()}

                  {isBlockedCompletedOrder && selectedExistingOrder && (
                    <div className="rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs text-rose-900 space-y-2">
                      <div className="flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                        <p className="font-bold leading-relaxed">
                          This order is already completed. No more cutting is required. Please select another order or choose Add Anyway.
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setFormOrderId('');
                            setFormCustomerName('');
                            setAllowExtraCuttingForCompleted(false);
                            setLiveOrderStatusOverride(null);
                            clearCuttingQuantityFields();
                          }}
                          className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 font-bold hover:bg-slate-100 transition cursor-pointer"
                        >
                          Select Other Order
                        </button>
                        <button
                          type="button"
                          onClick={() => setAllowExtraCuttingForCompleted(true)}
                          className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-bold hover:bg-rose-700 transition cursor-pointer"
                        >
                          Add Anyway
                        </button>
                      </div>
                    </div>
                  )}

                  {isExtraCuttingMode && selectedExistingOrder && (
                    <div className="rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs text-rose-900 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 font-bold">
                        <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                        <span>
                          Extra Cutting Mode Enabled: This entry will be added to Order {selectedExistingOrder.orderNo} as{' '}
                          <span className="underline">Extra Cutting</span>.
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setAllowExtraCuttingForCompleted(false)}
                        className="px-2.5 py-1 rounded-lg border border-rose-300 bg-white text-rose-700 font-bold hover:bg-rose-100 transition cursor-pointer"
                      >
                        Disable Extra Mode
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Field 3b: New Order Name / Customer Name (When deliveryToNewOrder is checked) */}
              {txModalType === 'RECEIVE' && deliveryToNewOrder && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    New Order Name / Customer Name <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Al-Madina Traders, Shoaib Enterprises"
                    value={newOrderCustomerName}
                    onChange={e => setNewOrderCustomerName(e.target.value)}
                    className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  />
                </div>
              )}

              {/* Customer Order for GIVE cutting */}
              {txModalType === 'GIVE' && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center justify-between">
                    <span>3. Customer Order *</span>
                    <span className="text-[10px] text-amber-700 font-bold">Required (or confirm Direct Stock)</span>
                  </label>
                  <select
                    value={formOrderId}
                    onChange={e => {
                      const orderId = e.target.value;
                      setFormOrderId(orderId);
                      const order = orders.find(item => item.id === orderId);
                      if (order) setFormCustomerName(order.customerName);
                    }}
                    className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                  >
                    <option value="">-- Direct to Stock (Requires Confirmation) --</option>
                    {filteredOrdersForArticle.map(ord => (
                      <option key={ord.id} value={ord.id}>
                        {ord.customerName} - {formatDate(ord.orderDate)} - {ord.orderNo}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Field 5: Free-text Size & Quantity Rows */}
              <div className="rounded-xl bg-[#f0f6ff] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <label className="block text-[11px] font-black uppercase tracking-wider text-slate-700">
                      5. SIZE / QTY / AVERAGE / RATE / TOTAL - FREE TEXT TYPING
                    </label>
                    <p className="text-[11px] text-slate-500">
                      Type exact size like 8, 9, 10, 7.5, Ladies Large. Never normalized.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setCuttingSizeRows(prev => [
                        ...prev,
                        { id: String(Date.now()), size: '', qty: '', average: '', rate: activeCutter?.perPairRate ? String(activeCutter.perPairRate) : '' }
                      ]);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold rounded-lg bg-blue-600 text-white hover:bg-blue-700 cursor-pointer shadow-2xs"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>+ Add Size Row</span>
                  </button>
                </div>

                <div className="space-y-2.5">
                  {cuttingSizeRows.map((row, rIdx) => {
                    const rowQty = Number(row.qty) || 0;
                    const rowRate = Number(row.rate) || 0;
                    const rowTotal = rowQty * rowRate;

                    return (
                      <div key={row.id || rIdx} className="p-3 bg-white rounded-xl border border-slate-200 shadow-2xs space-y-2">
                        <div className="flex items-center justify-between text-[11px] font-bold text-slate-600 border-b border-slate-100 pb-1.5">
                          <span>Size Row #{rIdx + 1}</span>
                          {cuttingSizeRows.length > 1 && (
                            <button
                              type="button"
                              onClick={() => {
                                setCuttingSizeRows(prev => prev.filter((_, idx) => idx !== rIdx));
                              }}
                              className="text-slate-400 hover:text-rose-600 transition cursor-pointer p-0.5"
                              title="Remove size row"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                          <div>
                            <label className="block text-[10px] font-bold text-blue-700 mb-1">
                              QUANTITY (PAIRS) *
                            </label>
                            <input
                              type="number"
                              min="1"
                              required
                              placeholder="e.g. 1000"
                              value={row.qty}
                              onFocus={e => e.target.select()}
                              onChange={e => {
                                const val = e.target.value;
                                setCuttingSizeRows(prev => prev.map((r, i) => i === rIdx ? { ...r, qty: val } : r));
                                if (rIdx === 0) setFormQty(val);
                              }}
                              className="h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-bold font-mono"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold text-blue-700 mb-1">
                              SIZE (FREE TEXT)
                            </label>
                            <input
                              type="text"
                              placeholder="e.g. 8, 10, Large, Ladies Large"
                              value={row.size}
                              onChange={e => {
                                const val = e.target.value;
                                setCuttingSizeRows(prev => prev.map((r, i) => i === rIdx ? { ...r, size: val } : r));
                                if (rIdx === 0) setFormSize(val);
                              }}
                              className="h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold text-blue-700 mb-1">
                              AVERAGE <span className="font-normal text-slate-400">(Optional)</span>
                            </label>
                            <input
                              type="text"
                              placeholder="Avg (Optional)"
                              value={row.average}
                              onChange={e => {
                                const val = e.target.value;
                                setCuttingSizeRows(prev => prev.map((r, i) => i === rIdx ? { ...r, average: val } : r));
                                if (rIdx === 0) setFormAverage(val);
                              }}
                              className="h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold text-blue-700 mb-1">
                              RATE <span className="font-normal text-slate-400">(Optional)</span>
                            </label>
                            <input
                              type="number"
                              min="0"
                              step="any"
                              placeholder="Rate"
                              value={row.rate}
                              onFocus={e => e.target.select()}
                              onChange={e => {
                                const val = e.target.value;
                                setCuttingSizeRows(prev => prev.map((r, i) => i === rIdx ? { ...r, rate: val } : r));
                                if (rIdx === 0) setFormRate(val);
                              }}
                              className="h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-mono"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold text-blue-700 mb-1">
                              TOTAL BALANCE
                            </label>
                            <input
                              type="text"
                              readOnly
                              value={rowTotal > 0 ? `Rs. ${rowTotal.toLocaleString()}` : 'Rs. 0'}
                              className="h-[42px] w-full rounded-lg border border-slate-200 bg-slate-100 px-3 text-sm font-bold text-slate-900 font-mono"
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Rows Summary */}
                <div className="flex items-center justify-between p-2.5 bg-blue-100/60 rounded-xl text-xs font-bold text-blue-900">
                  <span>Total Pairs: {cuttingSizeRows.reduce((sum, r) => sum + (Number(r.qty) || 0), 0).toLocaleString()}</span>
                  <span>Total Amount: Rs. {cuttingSizeRows.reduce((sum, r) => sum + ((Number(r.qty) || 0) * (Number(r.rate) || 0)), 0).toLocaleString()}</span>
                </div>
              </div>

              {/* Field 6: Bill No (Text input) */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  6. Bill No / Gate Pass No
                </label>
                <input
                  type="text"
                  placeholder="Bill / Gate Pass No"
                  value={formBillNo}
                  onChange={e => setFormBillNo(e.target.value)}
                  className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                />
              </div>

              {/* Field 7: Factory / Notes (Text input, e.g. "Shoaib Factory") */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  7. Factory / Notes
                </label>
                <input
                  type="text"
                  placeholder="e.g. Shoaib Factory, Unit 2, Urgent lot"
                  value={formFactoryNotes}
                  onChange={e => setFormFactoryNotes(e.target.value)}
                  className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                />
              </div>

              {/* Advance Ledger Deduction (Strictly for this Cutter) */}
              {(() => {
                const cutterAdv = getCutterAdvanceSummary(activeCutter, advanceParties, advanceEntries);
                const maxDeduct = Math.max(0, cutterAdv.balance);
                return (
                  <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-black text-blue-950">
                        Advance Balance: <span className={`font-mono ${maxDeduct > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>Rs. {maxDeduct.toLocaleString()}</span>
                      </span>
                      <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={deductFromAdvance}
                          disabled={maxDeduct <= 0}
                          onChange={e => {
                            const checked = e.target.checked;
                            setDeductFromAdvance(checked);
                            if (checked && !advanceDeductAmount && maxDeduct > 0) {
                              const lotTotalPreview = cuttingSizeRows.reduce(
                                (sum, r) => sum + ((Number(r.qty) || 0) * (Number(r.rate) || 0)),
                                0
                              ) || ((Number(formQty) || 0) * (Number(formRate) || 0));
                              const suggested = lotTotalPreview > 0 ? Math.min(maxDeduct, lotTotalPreview) : maxDeduct;
                              setAdvanceDeductAmount(String(suggested));
                            }
                            if (!checked) setAdvanceDeductAmount('');
                          }}
                          className="h-4 w-4 rounded border-blue-400 text-blue-600 focus:ring-blue-500 cursor-pointer disabled:opacity-50"
                        />
                        <span>Deduct from Advance</span>
                      </label>
                    </div>
                    {deductFromAdvance && (
                      <div>
                        <label className="block text-[11px] font-bold text-blue-900 mb-1">
                          Deduct Amount (Max Rs. {maxDeduct.toLocaleString()})
                        </label>
                        <input
                          type="number"
                          min="0"
                          max={maxDeduct}
                          step="any"
                          placeholder="Enter deduct amount"
                          value={advanceDeductAmount}
                          onFocus={e => e.target.select()}
                          onChange={e => setAdvanceDeductAmount(e.target.value)}
                          className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl border border-blue-300 bg-white font-mono font-bold text-rose-700 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                        />
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Receipts always update article stock */}
              {txModalType === 'RECEIVE' && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-900">
                  Always saves to Stock History. If an order is also checked, it links to the Order while remaining in Stock.
                </div>
              )}

              {/* Auto Dual Entry Badges confirmation as required */}
              <div className="flex items-center gap-3 p-2.5 bg-slate-50 rounded-xl text-xs border border-slate-200">
                <span className="text-emerald-700 font-bold flex items-center gap-1">
                  <CheckCircle2 className="w-4 h-4" /> &check; Ledger + Stock Updated
                </span>
                <span className="text-slate-300">&bull;</span>
                <span className="text-blue-700 font-bold flex items-center gap-1">
                  <CheckCircle2 className="w-4 h-4" /> &check; Order Updated (If Ticked)
                </span>
              </div>

              </div>

              {/* Actions: Sticky footer with Save and Cancel always visible */}
              <div className="shrink-0 p-4 sm:px-6 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-3 z-10">
                <button
                  type="button"
                  onClick={handleCloseTxModal}
                  className="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200/70 border border-slate-300 transition cursor-pointer flex items-center gap-1.5"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Cancel / Back</span>
                </button>

                <button
                  type="submit"
                  disabled={isSubmittingTx || isSaveLocked}
                  className={`px-6 py-2.5 rounded-xl text-xs sm:text-sm font-black text-white shadow-md transition flex items-center gap-2 disabled:opacity-50 ${
                    isBlockedCompletedOrder
                      ? 'bg-rose-600 hover:bg-rose-700 shadow-rose-600/25 cursor-pointer'
                      : isExtraCuttingMode
                        ? 'bg-rose-600 hover:bg-rose-700 shadow-rose-600/25 active:scale-95 cursor-pointer'
                        : txModalType === 'GIVE'
                          ? 'bg-amber-500 hover:bg-amber-600 shadow-amber-500/25 active:scale-95 cursor-pointer'
                          : 'bg-emerald-600 hover:bg-emerald-700 shadow-emerald-600/25 active:scale-95 cursor-pointer'
                  }`}
                >
                  <Check className="w-4 h-4" />
                  <span>
                    {(isSubmittingTx || isSaveLocked)
                      ? 'Saving...'
                      : isBlockedCompletedOrder
                        ? 'Order Completed (Click to Review)'
                        : isExtraCuttingMode
                          ? 'Save as Extra Cutting'
                          : txModalType === 'RECEIVE'
                            ? 'Save Entry - Stock + Order (If Ticked)'
                            : 'Save Entry'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Completed Order Alert Popup for Cutting Receive */}
      {completedOrderAlert && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-900/70 p-4 backdrop-blur-xs"
          onClick={e => {
            if (e.target === e.currentTarget) setCompletedOrderAlert(null);
          }}
        >
          <div
            onClick={e => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-rose-200 bg-white p-6 shadow-2xl space-y-4 animate-in fade-in zoom-in-95 duration-150"
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-black text-slate-900">
                  Order Already Completed
                </h3>
                <p className="text-xs font-semibold text-slate-500">
                  {completedOrderAlert.order.orderNo} &middot; {completedOrderAlert.order.customerName} &middot; Status: {isOrderCompleted(completedOrderAlert.order) ? 'Completed' : completedOrderAlert.order.status}
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm font-bold text-rose-900 leading-relaxed">
              This order is already completed. No more cutting is required.
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              If you still choose to add cutting to this completed order, it will be saved and marked as{' '}
              <span className="font-bold text-rose-700">Extra Cutting</span>.
            </p>

            <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  setAllowExtraCuttingForCompleted(false);
                  if (!completedOrderAlert.triggeredOnSubmit) {
                    clearCuttingQuantityFields();
                  }
                  setCompletedOrderAlert(null);
                }}
                className="px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50 transition cursor-pointer whitespace-nowrap"
              >
                OK
              </button>
              <button
                type="button"
                onClick={() => {
                  const shouldSubmitAfter = Boolean(completedOrderAlert.triggeredOnSubmit);
                  setAllowExtraCuttingForCompleted(true);
                  setCompletedOrderAlert(null);
                  if (shouldSubmitAfter) {
                    void executeSaveTransaction({ bypassCompletedCheck: true });
                  }
                }}
                className="px-4 py-2.5 rounded-xl bg-rose-600 text-xs font-black text-white hover:bg-rose-700 shadow-sm transition cursor-pointer whitespace-nowrap"
              >
                Add Anyway
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Wrong Article Confirmation Popup for Cutting Receive & Edit */}
      {wrongArticleConfirm && (
        <div
          className="fixed inset-0 z-[125] flex items-center justify-center bg-slate-900/70 p-4 backdrop-blur-xs"
          onClick={e => {
            if (e.target === e.currentTarget) {
              setWrongArticleConfirm(null);
            }
          }}
        >
          <div
            onClick={e => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-amber-200 bg-white p-6 shadow-2xl space-y-4 animate-in fade-in zoom-in-95 duration-150"
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-black text-slate-900">
                  This Article Is Not Part of This Order!
                </h3>
                <p className="text-xs font-semibold text-slate-500">
                  Order #{wrongArticleConfirm.orderNo}
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm font-bold text-amber-950 leading-relaxed">
              This Order only requires {wrongArticleConfirm.requiredArticles.join(', ')}. You are adding {wrongArticleConfirm.article}, which is not part of this Order. Do you still want to add it?
            </div>

            <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700">
              Order Articles:{' '}
              <span className="text-emerald-700">{wrongArticleConfirm.requiredArticles.join(', ')}</span>
              {' | '}You Are Adding:{' '}
              <span className="text-amber-700">
                {wrongArticleConfirm.article}
                {wrongArticleConfirm.qtyPreview > 0 ? ` - ${wrongArticleConfirm.qtyPreview.toLocaleString()} Pairs` : ''}
              </span>
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  const mode = wrongArticleConfirm.mode;
                  setWrongArticleConfirm(null);
                  if (mode === 'edit' || mode === 'editSelect') {
                    setEditForm(prev => ({ ...prev, article: '' }));
                    setEditNewArticleInput('');
                    setEditConfirmedWrongArticle(null);
                  } else {
                    setFormArticle('');
                    setArticleSearch('');
                    setConfirmedWrongArticle(null);
                  }
                }}
                className="px-4 py-2.5 rounded-xl border border-slate-300 bg-slate-100 text-xs font-bold text-slate-700 hover:bg-slate-200 transition cursor-pointer whitespace-nowrap"
              >
                NO - Do Not Add
              </button>
              <button
                type="button"
                onClick={() => {
                  const pending = wrongArticleConfirm;
                  setWrongArticleConfirm(null);
                  if (pending.mode === 'edit' || pending.mode === 'editSelect') {
                    setEditConfirmedWrongArticle({
                      article: pending.article,
                      orderId: pending.orderId,
                      orderArticles: pending.requiredArticles
                    });
                    if (!editShowNewArticleInput) {
                      setEditForm(prev => ({ ...prev, article: pending.article }));
                    }
                    if (pending.mode === 'edit') {
                      void executeUpdateEntry(true);
                    }
                  } else {
                    setConfirmedWrongArticle({
                      article: pending.article,
                      orderId: pending.orderId,
                      orderArticles: pending.requiredArticles
                    });
                    applyArticleSelectionToForm(pending.article);
                    if (pending.mode === 'submit') {
                      void executeSaveTransaction({
                        bypassCompletedCheck: Boolean(pending.forceExtraCutting),
                        bypassWrongArticleCheck: true
                      });
                    }
                  }
                }}
                className="px-4 py-2.5 rounded-xl bg-rose-600 text-xs font-black text-white hover:bg-rose-700 shadow-sm transition cursor-pointer whitespace-nowrap"
              >
                YES / OK - Add Anyway
              </button>
            </div>
          </div>
        </div>
      )}

      {pdfExportMode && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/60 p-3 sm:p-4 backdrop-blur-xs overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPdfExportMode(null);
          }}
        >
          <form
            onSubmit={handleFilteredPdfDownload}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl my-auto animate-in fade-in zoom-in-95 duration-150"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="text-lg font-bold text-slate-900">Generate Date-Range PDF</h3>
                <p className="mt-1 text-sm text-slate-500">The PDF will open in the viewer where you can zoom, print, or download it.</p>
              </div>
              <button
                type="button"
                onClick={() => setPdfExportMode(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition cursor-pointer"
                aria-label="Close / Back"
                title="Close / Back (Esc)"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="text-sm font-semibold text-slate-700">
                From Date
                <DateInputDMY
                  required
                  value={pdfFromDate}
                  onChange={val => setPdfFromDate(val)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2"
                />
              </label>
              <label className="text-sm font-semibold text-slate-700">
                To Date
                <DateInputDMY
                  required
                  value={pdfToDate}
                  onChange={val => setPdfToDate(val)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2"
                />
              </label>
            </div>
            <div className="mt-5 flex justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => setPdfExportMode(null)}
                disabled={isGeneratingPdf}
                className="rounded-xl px-4 py-2 text-sm font-bold text-slate-600 hover:bg-slate-100 border border-slate-200 transition cursor-pointer flex items-center gap-1.5"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Cancel / Back</span>
              </button>
              <button
                type="submit"
                disabled={isGeneratingPdf}
                className="flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-60 transition cursor-pointer"
              >
                {isGeneratingPdf && <Loader2 className="h-4 w-4 animate-spin" />}
                {isGeneratingPdf ? 'Generating PDF...' : 'View PDF'}
              </button>
            </div>
          </form>
        </div>
      )}

      {pendingPdfCustomerPrompt && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/60 p-3 sm:p-4 backdrop-blur-xs overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPendingPdfCustomerPrompt(null);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-white p-5 sm:p-6 shadow-2xl border border-slate-200 my-auto animate-in fade-in zoom-in-95 duration-150"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cutting-pdf-customer-prompt-title"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700 border border-blue-200">
                  <FileText className="h-5 w-5" />
                </div>
                <div>
                  <h3 id="cutting-pdf-customer-prompt-title" className="text-base font-black text-slate-900">
                    Cutting PDF Options
                  </h3>
                  <p className="text-xs font-medium text-slate-500">
                    {pendingPdfCustomerPrompt.rangeLabel}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPendingPdfCustomerPrompt(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition cursor-pointer"
                aria-label="Close"
                title="Close (Esc)"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-sm font-bold text-slate-900 leading-relaxed">
                Kya aap PDF me CUSTOMER NAME wala Column Show karna chahti hain?
              </p>
              <p className="mt-1.5 text-xs text-slate-600">
                Ye sirf is PDF ke liye hai — Screen par Customer Name wesa hi dikhta rahega.
              </p>
            </div>

            <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => handleConfirmCuttingPdfCustomerChoice(true)}
                className="w-full rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition cursor-pointer"
              >
                Show Karna Hai
              </button>
              <button
                type="button"
                onClick={() => handleConfirmCuttingPdfCustomerChoice(false)}
                className="w-full rounded-xl bg-slate-800 hover:bg-slate-900 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition cursor-pointer"
              >
                Show NAHI Karna
              </button>
            </div>
          </div>
        </div>
      )}

      {returnTarget && (
        <div
          className="fixed inset-0 z-[85] flex items-center justify-center bg-slate-900/60 p-3 sm:p-4 backdrop-blur-xs overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget) setReturnTarget(null);
          }}
        >
          <form
            onSubmit={handleSaveReturn}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg space-y-4 rounded-2xl bg-white p-5 shadow-2xl my-auto animate-in fade-in zoom-in-95 duration-150"
          >
            <div className="flex items-start justify-between gap-4 border-b border-rose-100 pb-3">
              <div>
                <h3 className="text-lg font-bold text-rose-700">Return Cutting</h3>
                <p className="mt-1 text-sm text-slate-500">{returnTarget.articleTitle || returnTarget.article} · {returnTarget.sizeName || returnTarget.size || '—'}</p>
              </div>
              <button
                type="button"
                onClick={() => setReturnTarget(null)}
                disabled={isSavingReturn}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition cursor-pointer"
                aria-label="Close / Back"
                title="Close / Back (Esc)"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <label className="block text-sm font-semibold text-slate-700">
              Original Cutting Date
              <input readOnly value={formatDate(returnTarget.date)} className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2" />
            </label>
            <label className="block text-sm font-semibold text-slate-700">
              Original Qty
              <input readOnly value={`${returnTarget.pairs} pairs`} className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2" />
            </label>
            <label className="block text-sm font-semibold text-slate-700">
              Return Qty *
              <input
                required
                type="number"
                min="1"
                max={Math.max(0, returnTarget.pairs - activeCutterEntries
                  .filter(entry => entry.type === 'RETURN' && entry.returnReferenceId === returnTarget.id)
                  .reduce((sum, entry) => sum + Math.abs(entry.pairs), 0))}
                step="1"
                placeholder="Return Qty"
                value={returnForm.quantity}
                onFocus={e => e.target.select()}
                onChange={event => setReturnForm(form => ({ ...form, quantity: event.target.value }))}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2"
              />
            </label>
            <label className="block text-sm font-semibold text-slate-700">
              Reason *
              <select required value={returnForm.reason} onChange={event => setReturnForm(form => ({ ...form, reason: event.target.value as typeof form.reason }))} className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2">
                <option value="Damaged">Damaged</option>
                <option value="Wrong Size">Wrong Size</option>
                <option value="Quality">Quality</option>
              </select>
            </label>
            <label className="block text-sm font-semibold text-slate-700">
              Return Date *
              <DateInputDMY required value={returnForm.date} onChange={val => setReturnForm(form => ({ ...form, date: val }))} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2" />
            </label>
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => setReturnTarget(null)}
                disabled={isSavingReturn || isSaveLocked}
                className="rounded-xl px-4 py-2 text-sm font-bold text-slate-600 hover:bg-slate-100 border border-slate-200 transition cursor-pointer flex items-center gap-1.5"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Cancel / Back</span>
              </button>
              <button
                type="submit"
                disabled={isSavingReturn || isSaveLocked}
                className="rounded-xl bg-rose-600 px-4 py-2 text-sm font-bold text-white hover:bg-rose-700 disabled:opacity-60 transition cursor-pointer"
              >
                {(isSavingReturn || isSaveLocked) ? 'Saving...' : 'Confirm Return'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* NEW CONTRACTOR RETURN CUTTING ENTRY MODAL (Requirement: NAEM Ledger button click) */}
      {isReturnCuttingModalOpen && activeCutter && (
        <div
          className="fixed inset-0 z-[85] flex items-center justify-center bg-slate-900/60 p-3 sm:p-4 backdrop-blur-xs overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsReturnCuttingModalOpen(false);
          }}
        >
          <form
            onSubmit={handleSubmitReturnCutting}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg space-y-4 rounded-2xl bg-white p-5 sm:p-6 shadow-2xl my-auto max-h-[92vh] overflow-y-auto animate-in fade-in zoom-in-95 duration-150"
          >
            <div className="flex items-start justify-between gap-4 border-b border-rose-100 pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="rounded-md bg-rose-100 p-1 text-rose-700">
                    <RotateCcw className="h-4 w-4" />
                  </span>
                  <h3 className="text-lg font-black text-rose-700">Return Cutting Entry</h3>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  Deduct returned cutting pairs from {activeCutter.name} ledger and adjust stock.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsReturnCuttingModalOpen(false)}
                disabled={isSavingReturn}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition cursor-pointer"
                aria-label="Close / Back"
                title="Close / Back (Esc)"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* 1. Cutting Contractor (Auto NAEM / NAIM) */}
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-600">
                Cutting Contractor
              </label>
              <input
                readOnly
                value={`${activeCutter.name} (${activeCutter.cutterType === 'cutting_maker' ? 'Cutter Maker' : 'Cutting Man'})`}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 text-sm font-bold text-slate-800"
              />
            </div>

            {/* 2. Select Article Dropdown (REQUIRED) */}
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-700">
                Select Article *
              </label>
              <select
                required
                value={returnCuttingArticle}
                onChange={e => {
                  const art = e.target.value;
                  setReturnCuttingArticle(art);
                  const matching = cuttingEntries.filter(
                    entry => entry.cutterId === activeCutter.id &&
                             entry.type === 'RECEIVE' &&
                             (entry.articleTitle || entry.article).trim().toLowerCase() === art.trim().toLowerCase()
                  );
                  if (matching[0]?.date) {
                    setReturnCuttingDate(matching[0].date);
                  }
                }}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-900 focus:border-rose-500 focus:ring-1 focus:ring-rose-500 outline-none"
              >
                <option value="" disabled>-- Select Article (P600, P601, etc.) --</option>
                {contractorArticles.map(art => (
                  <option key={art} value={art}>{art}</option>
                ))}
              </select>
            </div>

            {/* 3. Select Date (Date picker) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-700">
                  Select Cutting Date *
                </label>
                <DateInputDMY
                  required
                  value={returnCuttingDate}
                  onChange={val => setReturnCuttingDate(val)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-rose-500 focus:ring-1 focus:ring-rose-500 outline-none"
                />
              </div>

              {/* 4. Quantity / Pairs */}
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-700">
                  Quantity / Pairs *
                </label>
                <input
                  required
                  type="number"
                  min="1"
                  max={returnMaxPairs}
                  step="1"
                  placeholder="e.g. 50"
                  value={returnCuttingPairs}
                  onFocus={e => e.target.select()}
                  onChange={e => setReturnCuttingPairs(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono font-bold text-slate-900 focus:border-rose-500 focus:ring-1 focus:ring-rose-500 outline-none"
                />
              </div>
            </div>

            {/* Info Badge on Available / Eligible Pairs & Rate */}
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs space-y-1">
              <div className="flex justify-between text-slate-600">
                <span>Original Cutting on {returnCuttingDate ? formatDate(returnCuttingDate) : 'selected date'}:</span>
                <span className="font-bold text-slate-900">
                  {matchedReturnEntry ? `${matchedReturnEntry.pairs} pairs (${returnMaxPairs} available)` : 'Direct / Manual entry'}
                </span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Contractor Cutting Rate:</span>
                <span className="font-bold text-slate-900">Rs. {returnRate} / pair</span>
              </div>
            </div>

            {/* 5. Return Amount Auto-Calculate: Qty * Rate */}
            <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3.5">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-rose-800 block">
                    Auto-Calculated Return Amount (Qty × Rate)
                  </span>
                  <p className="text-[11px] text-rose-700/80">Will be deducted from Total Cutting & Pending Balance</p>
                </div>
                <div className="text-xl font-mono font-black text-rose-700">
                  Rs. {returnAutoAmount.toLocaleString()}
                </div>
              </div>
            </div>

            {/* 6. Reason / Note (Optional) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-700">
                  Reason
                </label>
                <select
                  value={returnCuttingReason}
                  onChange={e => setReturnCuttingReason(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-rose-500 focus:ring-1 focus:ring-rose-500 outline-none"
                >
                  <option value="Damaged">Damaged</option>
                  <option value="Wrong Size">Wrong Size</option>
                  <option value="Quality">Quality Defect</option>
                  <option value="Excess Leather Returned">Excess Returned</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-700">
                  Note / Remarks (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. Returned 50 pairs due to cut defect"
                  value={returnCuttingNotes}
                  onChange={e => setReturnCuttingNotes(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-rose-500 focus:ring-1 focus:ring-rose-500 outline-none"
                />
              </div>
            </div>

            {/* Actions */}
            <div className="flex justify-end gap-2.5 border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={() => setIsReturnCuttingModalOpen(false)}
                disabled={isSavingReturn || isSaveLocked}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-bold text-slate-600 hover:bg-slate-100 transition cursor-pointer flex items-center gap-1.5"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Cancel / Back</span>
              </button>
              <button
                type="submit"
                disabled={isSavingReturn || isSaveLocked || !returnCuttingArticle || !returnCuttingPairs || Number(returnCuttingPairs) <= 0}
                className="flex items-center gap-2 rounded-xl bg-rose-600 hover:bg-rose-700 px-5 py-2 text-sm font-bold text-white shadow-md shadow-rose-600/25 transition disabled:opacity-50"
              >
                {(isSavingReturn || isSaveLocked) && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>{(isSavingReturn || isSaveLocked) ? 'Saving...' : 'Submit Return Cutting'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {paymentModalType && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/60 p-3 sm:p-4 backdrop-blur-xs overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPaymentModalType(null);
          }}
        >
          <form
            onSubmit={handleSavePayment}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg space-y-4 rounded-2xl bg-white p-5 sm:p-6 shadow-2xl my-auto max-h-[92vh] overflow-y-auto animate-in fade-in zoom-in-95 duration-150"
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-3">
              <div>
                <h3 className={`text-lg font-black flex items-center gap-2 ${paymentModalType === 'cash_in' ? 'text-emerald-700' : 'text-rose-700'}`}>
                  {paymentModalType === 'cash_out' ? <Minus className="w-5 h-5 stroke-[3]" /> : <Plus className="w-5 h-5 stroke-[3]" />}
                  {paymentModalType === 'cash_in' ? 'Record Cash In' : 'Record Cash Out / Payment'}
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  {paymentModalType === 'cash_out' 
                    ? `Cash payment to ${activeCutter?.name || 'contractor'} (reduces pending balance)` 
                    : `Cash received back or advance credit from ${activeCutter?.name || 'contractor'}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPaymentModalType(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition cursor-pointer"
                aria-label="Close / Back"
                title="Close / Back (Esc)"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Payment Date
              </label>
              <DateInputDMY required value={paymentForm.date} onChange={val => setPaymentForm(form => ({ ...form, date: val }))} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-rose-500/20" />
            </div>
            {/* Lot Allocation Section */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-3">
              <label className="block text-xs font-bold text-slate-800">
                Payment Allocation / Select Lot
              </label>

              {/* 3 Allocation Mode Buttons */}
              <div className="grid grid-cols-3 gap-1 p-1 bg-slate-200/70 rounded-xl text-xs font-bold text-slate-600">
                <button
                  type="button"
                  onClick={() => setPaymentForm(form => ({ ...form, allocationMode: 'single' }))}
                  className={`py-1.5 rounded-lg text-center transition cursor-pointer ${paymentForm.allocationMode === 'single' ? 'bg-white text-slate-900 shadow-2xs' : 'hover:text-slate-900'}`}
                >
                  Specific Lot
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPaymentForm(form => ({
                      ...form,
                      allocationMode: 'split',
                      splitRows: form.splitRows.length > 0 ? form.splitRows : [{ lotId: '', amount: '' }]
                    }));
                  }}
                  className={`py-1.5 rounded-lg text-center transition cursor-pointer ${paymentForm.allocationMode === 'split' ? 'bg-white text-slate-900 shadow-2xs' : 'hover:text-slate-900'}`}
                >
                  Split Payment
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentForm(form => ({ ...form, allocationMode: 'unallocated', lotId: '' }))}
                  className={`py-1.5 rounded-lg text-center transition cursor-pointer ${paymentForm.allocationMode === 'unallocated' ? 'bg-white text-slate-900 shadow-2xs' : 'hover:text-slate-900'}`}
                >
                  Unallocated
                </button>
              </div>

              {/* Mode: Single Lot */}
              {paymentForm.allocationMode === 'single' && (
                <div className="space-y-2">
                  <label className="block text-xs font-bold text-slate-700">
                    Select Lot for this payment
                  </label>
                  <select
                    value={paymentForm.lotId}
                    onChange={e => {
                      const selectedId = e.target.value;
                      const lot = activeCutterEntries.find(ent => ent.id === selectedId);
                      const lotTotal = lot ? Math.abs(lot.pairs) * (Number(lot.rate) || 0) : 0;
                      const paid = lot ? (lotPaidMap[lot.id] || 0) : 0;
                      const rem = Math.max(0, lotTotal - paid);
                      setPaymentForm(form => ({
                        ...form,
                        lotId: selectedId,
                        amount: !form.amount && rem > 0 ? String(rem) : form.amount,
                        billNo: form.billNo || lot?.billNo || ''
                      }));
                    }}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                  >
                    <option value="">-- Choose Cutting Lot --</option>
                    {activeCutterEntries
                      .filter(entry => entry.type !== 'RETURN')
                      .map(entry => {
                        const total = Math.abs(entry.pairs) * (Number(entry.rate) || 0);
                        const paid = lotPaidMap[entry.id] || 0;
                        const rem = Math.max(0, total - paid);
                        return (
                          <option key={entry.id} value={entry.id}>
                            Lot #{entry.billNo || entry.id.slice(-4)} &bull; {entry.articleTitle || entry.article} ({entry.pairs} pairs) - Rem: Rs. {rem.toLocaleString()} {rem === 0 ? '(PAID)' : ''}
                          </option>
                        );
                      })}
                  </select>

                  {/* Active lot info badge */}
                  {(() => {
                    const lot = activeCutterEntries.find(ent => ent.id === paymentForm.lotId);
                    if (!lot) return null;
                    const lotTotal = Math.abs(lot.pairs) * (Number(lot.rate) || 0);
                    const paid = lotPaidMap[lot.id] || 0;
                    const rem = Math.max(0, lotTotal - paid);
                    const isOver = paymentModalType === 'cash_out' && Number(paymentForm.amount) > rem;
                    return (
                      <div className={`p-2.5 rounded-xl border text-xs ${isOver ? 'bg-rose-50 border-rose-300 text-rose-800' : 'bg-blue-50 border-blue-200 text-blue-900'}`}>
                        <div className="flex justify-between font-bold">
                          <span>Lot Total: Rs. {lotTotal.toLocaleString()}</span>
                          <span>Paid: Rs. {paid.toLocaleString()}</span>
                          <span className="text-rose-700">Remaining: Rs. {rem.toLocaleString()}</span>
                        </div>
                        {isOver && (
                          <p className="mt-1 font-bold text-rose-600">
                            Payment exceeds remaining balance for this Lot by Rs. {(Number(paymentForm.amount) - rem).toLocaleString()}.
                          </p>
                        )}
                      </div>
                    );
                  })()}
                </div>
              )}

              {/* Mode: Split Payment */}
              {paymentForm.allocationMode === 'split' && (
                <div className="space-y-2">
                  <div className="flex justify-between items-center text-xs font-bold text-slate-700">
                    <span>Divide Amount Across Lots</span>
                    <button
                      type="button"
                      onClick={() => setPaymentForm(form => ({
                        ...form,
                        splitRows: [...form.splitRows, { lotId: '', amount: '' }]
                      }))}
                      className="text-blue-600 hover:text-blue-700 cursor-pointer"
                    >
                      + Add Lot
                    </button>
                  </div>
                  {paymentForm.splitRows.map((row, idx) => {
                    const lot = activeCutterEntries.find(ent => ent.id === row.lotId);
                    const lotTotal = lot ? Math.abs(lot.pairs) * (Number(lot.rate) || 0) : 0;
                    const paid = lot ? (lotPaidMap[lot.id] || 0) : 0;
                    const rem = Math.max(0, lotTotal - paid);
                    return (
                      <div key={idx} className="flex items-center gap-2">
                        <select
                          value={row.lotId}
                          onChange={e => {
                            const val = e.target.value;
                            setPaymentForm(form => {
                              const next = [...form.splitRows];
                              next[idx] = { ...next[idx], lotId: val };
                              return { ...form, splitRows: next };
                            });
                          }}
                          className="flex-1 rounded-xl border border-slate-300 bg-white p-2 text-xs"
                        >
                          <option value="">-- Choose Lot --</option>
                          {activeCutterEntries.filter(e => e.type !== 'RETURN').map(e => (
                            <option key={e.id} value={e.id}>
                              Lot #{e.billNo || e.id.slice(-4)} - {e.articleTitle || e.article} (Rem: Rs. {Math.max(0, (e.pairs * (Number(e.rate) || 0)) - (lotPaidMap[e.id] || 0)).toLocaleString()})
                            </option>
                          ))}
                        </select>
                        <input
                          type="number"
                          placeholder="Amount"
                          value={row.amount}
                          onFocus={e => e.target.select()}
                          onChange={e => {
                            const val = e.target.value;
                            setPaymentForm(form => {
                              const next = [...form.splitRows];
                              next[idx] = { ...next[idx], amount: val };
                              return { ...form, splitRows: next };
                            });
                          }}
                          className="w-28 rounded-xl border border-slate-300 p-2 text-xs font-mono font-bold"
                        />
                        <button
                          type="button"
                          onClick={() => setPaymentForm(form => ({
                            ...form,
                            splitRows: form.splitRows.filter((_, i) => i !== idx)
                          }))}
                          className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    );
                  })}
                  <div className="flex justify-between items-center text-xs text-slate-600 font-bold pt-1">
                    <span>Allocated: Rs. {paymentForm.splitRows.reduce((sum, r) => sum + (Number(r.amount) || 0), 0).toLocaleString()}</span>
                    <span>Total Payment: Rs. {(Number(paymentForm.amount) || 0).toLocaleString()}</span>
                  </div>
                </div>
              )}

              {/* Mode: Unallocated */}
              {paymentForm.allocationMode === 'unallocated' && (
                <p className="text-xs text-slate-500 italic">
                  This payment will be recorded as a general payment without linking to a specific cutting lot.
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Amount (Rs.) <span className="text-rose-500">*</span>
              </label>
              <input required min="1" step="any" type="number" placeholder="e.g. 10000" value={paymentForm.amount} onFocus={e => e.target.select()} onChange={event => setPaymentForm(form => ({ ...form, amount: event.target.value }))} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono font-bold bg-white focus:outline-none focus:ring-2 focus:ring-rose-500/20" />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Payment Method
              </label>
              <select required value={paymentForm.paymentMethod} onChange={event => setPaymentForm(form => ({ ...form, paymentMethod: event.target.value as LedgerPaymentMethod }))} className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-rose-500/20">
                {(['Cash', 'Easypaisa', 'JazzCash', 'Bank Transfer'] as const).map(method => <option key={method} value={method}>{method}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Bill No / Voucher No <span className="text-slate-400 font-normal">(Optional)</span>
              </label>
              <input type="text" placeholder="e.g. BILL-001 or VCH-002" value={paymentForm.billNo} onChange={event => setPaymentForm(form => ({ ...form, billNo: event.target.value }))} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-rose-500/20" />
            </div>
            <div className="flex justify-end gap-2.5 border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={() => setPaymentModalType(null)}
                disabled={isSavingPayment || isSaveLocked}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-bold text-slate-600 hover:bg-slate-100 transition cursor-pointer flex items-center gap-1.5"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Cancel / Back</span>
              </button>
              <button type="submit" disabled={isSavingPayment || isSaveLocked} className={`rounded-xl px-5 py-2 text-sm font-bold text-white shadow-md transition cursor-pointer disabled:opacity-60 ${paymentModalType === 'cash_in' ? 'bg-emerald-600 hover:bg-emerald-700 shadow-emerald-600/25' : 'bg-rose-600 hover:bg-rose-700 shadow-rose-600/25'}`}>
                {(isSavingPayment || isSaveLocked) ? 'Saving...' : (paymentModalType === 'cash_out' ? 'Save Cash Out (- Payment)' : 'Save Cash In')}
              </button>
            </div>
          </form>
        </div>
      )}

      {editingEntry && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditingEntry(null);
          }}
        >
          <div
            className="w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-2xl my-auto animate-in fade-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between bg-blue-600 px-5 py-4 text-white">
              <div>
                <h3 className="font-bold text-base">Edit Cutting Entry - #{editingEntry.id ? editingEntry.id.slice(-6) : ''}</h3>
                <p className="text-xs text-blue-100">Update saved values directly. Totals and pending balance update automatically.</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingEntry(null)}
                className="rounded-lg p-1 hover:bg-white/20 transition cursor-pointer"
                aria-label="Close / Back"
                title="Close / Back (Esc)"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleUpdateEntry} className="max-h-[85vh] space-y-3.5 overflow-y-auto p-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block text-xs font-bold text-slate-700">
                  Date *
                  <DateInputDMY
                    required
                    value={editForm.date}
                    onChange={val => setEditForm(current => ({ ...current, date: val }))}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-normal bg-white"
                  />
                </label>

                {/* Cutter Dropdown */}
                <label className="block text-xs font-bold text-slate-700">
                  Cutter / Master *
                  <select
                    value={editForm.cutterId}
                    onChange={e => setEditForm(current => ({ ...current, cutterId: e.target.value }))}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold bg-white text-slate-900"
                  >
                    {Array.from(new Map(cutters.map(c => [c.id, c])).values()).map(c => (
                      <option key={c.id} value={c.id}>
                        {c.name || getCutterLedgerName(c)} ({getCutterLedgerName(c)}) - {c.cutterType === 'cutting_maker' ? 'Maker' : 'Cutter'}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {/* Customer Order: Real Customer Orders Only */}
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700 flex items-center justify-between">
                  <span>Customer Order (PO) *</span>
                  {!editForm.orderId && (
                    <span className="text-[10px] font-black text-rose-600 uppercase">
                      Unlinked Entry — Select Order To Link
                    </span>
                  )}
                </label>
                <select
                  value={editForm.orderId}
                  onChange={e => {
                    const ord = orders.find(o => o.id === e.target.value);
                    setEditConfirmedWrongArticle(null);
                    setEditNewArticleInput('');
                    if (ord) {
                      setEditForm(prev => ({
                        ...prev,
                        orderId: ord.id,
                        orderNo: ord.orderNo,
                        customerName: ord.customerName,
                        article: ''
                      }));
                    } else {
                      setEditForm(prev => ({
                        ...prev,
                        orderId: '',
                        orderNo: '',
                        customerName: 'Direct Stock (No Order)',
                        article: ''
                      }));
                    }
                  }}
                  className={`w-full rounded-xl border px-3 py-2 text-sm font-semibold bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 ${
                    !editForm.orderId ? 'border-rose-400 bg-rose-50/40' : 'border-slate-300'
                  }`}
                >
                  <option value="">-- Direct Stock (No Order) --</option>
                  {orders.map(o => (
                    <option key={o.id} value={o.id}>
                      {o.customerName} - {o.orderNo} - {formatDate(o.orderDate)}
                    </option>
                  ))}
                </select>
                {editForm.orderId && (() => {
                  const editOrd = orders.find(o => o.id === editForm.orderId);
                  const breakdown = getOrderArticleBreakdown(editOrd);
                  if (!editOrd || breakdown.length === 0) return null;
                  return (
                    <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-xs text-emerald-950 space-y-1">
                      <p className="font-black text-emerald-900">Articles in this Order:</p>
                      <ul className="space-y-0.5 font-bold text-emerald-800">
                        {breakdown.map((b, idx) => (
                          <li key={`edit-${b.article}-${b.size}-${idx}`}>
                            • {b.article} - Size {b.size} - Order {b.orderQty.toLocaleString()}
                          </li>
                        ))}
                      </ul>
                      <p className="text-[11px] font-semibold text-emerald-700 pt-0.5">
                        No other articles exist in this Order.
                      </p>
                    </div>
                  );
                })()}
              </div>

              {/* Article & Size: Searchable Dropdown */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-bold text-slate-700">
                      Article *
                    </label>
                    {!editShowNewArticleInput && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditShowNewArticleInput(true);
                          setEditForm(prev => ({ ...prev, article: '' }));
                        }}
                        className="text-[11px] font-bold text-blue-600 hover:text-blue-800 cursor-pointer"
                      >
                        + Add New Article
                      </button>
                    )}
                  </div>

                  {editShowNewArticleInput ? (
                    <div className="p-2.5 rounded-xl border border-blue-200 bg-blue-50/60 space-y-1.5">
                      <div className="flex items-center justify-between text-xs font-bold text-blue-900">
                        <span>New Article Name</span>
                        <button
                          type="button"
                          onClick={() => {
                            setEditShowNewArticleInput(false);
                            setEditNewArticleInput('');
                          }}
                          className="text-[10px] text-slate-500 hover:text-slate-800 cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                      <input
                        type="text"
                        placeholder="e.g. mg, pride, ce"
                        value={editNewArticleInput}
                        onChange={e => setEditNewArticleInput(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold bg-white text-slate-900"
                        autoFocus
                      />
                    </div>
                  ) : (() => {
                    const editOrd = editForm.orderId ? orders.find(o => o.id === editForm.orderId) : undefined;
                    const editReqArts = getOrderRequiredArticles(editOrd);
                    const editReqSet = new Set(editReqArts.map(a => a.trim().toLowerCase()));
                    const editOrderOptions = editReqArts.map(name =>
                      allArticleOptions.find(opt => opt.articleName.trim().toLowerCase() === name.trim().toLowerCase()) ||
                      { id: `edit-req-${name}`, articleName: name, articleCode: undefined }
                    );
                    const editOtherOptions = allArticleOptions.filter(opt => !editReqSet.has(opt.articleName.trim().toLowerCase()));
                    return (
                      <select
                        value={editForm.article}
                        onChange={e => {
                          const val = e.target.value;
                          if (val === '__add_new__') {
                            setEditShowNewArticleInput(true);
                            setEditForm(prev => ({ ...prev, article: '' }));
                            return;
                          }
                          if (val && editOrd && editingEntry?.type !== 'RETURN' && editReqArts.length > 0) {
                            const isMatch = editReqArts.some(a => a.trim().toLowerCase() === val.trim().toLowerCase());
                            const alreadyConfirmed =
                              editConfirmedWrongArticle &&
                              editConfirmedWrongArticle.orderId === editOrd.id &&
                              editConfirmedWrongArticle.article.trim().toLowerCase() === val.trim().toLowerCase();
                            if (!isMatch && !alreadyConfirmed) {
                              setWrongArticleConfirm({
                                article: val,
                                orderId: editOrd.id,
                                orderNo: editOrd.orderNo,
                                requiredArticles: editReqArts,
                                qtyPreview: Number(editForm.pairs) || 0,
                                mode: 'editSelect'
                              });
                              return;
                            }
                          }
                          setEditForm(prev => ({ ...prev, article: val }));
                        }}
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                      >
                        <option value="">-- Select Article --</option>
                        {editForm.article &&
                          !editOrderOptions.some(opt => opt.articleName === editForm.article) &&
                          !editOtherOptions.some(opt => opt.articleName === editForm.article) && (
                            <option value={editForm.article}>{editForm.article}</option>
                        )}
                        {editOrd && editOrderOptions.length > 0 ? (
                          <>
                            <optgroup label="Order Articles">
                              {editOrderOptions.map(opt => (
                                <option key={`edit-ord-${opt.articleName}`} value={opt.articleName}>
                                  ✓ {opt.articleName} {opt.articleCode ? `(${opt.articleCode})` : ''}
                                </option>
                              ))}
                            </optgroup>
                            <optgroup label="Other Articles — Not Part of This Order">
                              {editOtherOptions.map(opt => (
                                <option key={opt.id} value={opt.articleName}>
                                  {opt.articleName} {opt.articleCode ? `(${opt.articleCode})` : ''}
                                </option>
                              ))}
                            </optgroup>
                          </>
                        ) : (
                          allArticleOptions.map(opt => (
                            <option key={opt.id} value={opt.articleName}>
                              {opt.articleName} {opt.articleCode ? `(${opt.articleCode})` : ''}
                            </option>
                          ))
                        )}
                        <option value="__add_new__">+ Add New Article...</option>
                      </select>
                    );
                  })()}
                </div>

                {/* Size Dropdown */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-700">
                    Size *
                  </label>
                  <select
                    value={editForm.size || 'Standard'}
                    onChange={e => setEditForm(prev => ({ ...prev, size: e.target.value }))}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  >
                    <option value="7">Size 7</option>
                    <option value="8">Size 8</option>
                    <option value="9">Size 9</option>
                    <option value="10">Size 10</option>
                    <option value="11">Size 11</option>
                    <option value="12">Size 12</option>
                    <option value="Standard">Standard</option>
                    <option value="Matrix">Matrix</option>
                    {editForm.size && !['7', '8', '9', '10', '11', '12', 'Standard', 'Matrix'].includes(editForm.size) && (
                      <option value={editForm.size}>{editForm.size} (Custom)</option>
                    )}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block text-xs font-bold text-slate-700">
                  Pairs *
                  <input
                    required
                    type="number"
                    min="0"
                    placeholder="Pairs quantity"
                    value={editForm.pairs}
                    onFocus={e => e.target.select()}
                    onChange={e => setEditForm(current => ({ ...current, pairs: e.target.value }))}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono font-bold text-slate-900"
                  />
                </label>
                <label className="block text-xs font-bold text-slate-700">
                  Rate (Rs.) *
                  <input
                    required
                    type="number"
                    min="0"
                    step="any"
                    placeholder="Rate per pair"
                    value={editForm.rate}
                    onFocus={e => e.target.select()}
                    onChange={e => setEditForm(current => ({ ...current, rate: e.target.value }))}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono font-bold text-slate-900"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="block text-xs font-bold text-slate-700">
                  Average
                  <input
                    type="text"
                    placeholder="e.g. -"
                    value={editForm.average}
                    onChange={e => setEditForm(current => ({ ...current, average: e.target.value }))}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-normal"
                  />
                </label>
                <label className="block text-xs font-bold text-slate-700">
                  Bill No / Gate Pass No
                  <input
                    type="text"
                    placeholder="e.g. 111"
                    value={editForm.billNo}
                    onChange={e => setEditForm(current => ({ ...current, billNo: e.target.value }))}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-normal"
                  />
                </label>
                <label className="block text-xs font-bold text-slate-700">
                  Remarks / Lot
                  <input
                    type="text"
                    placeholder="Remarks"
                    value={editForm.remarks}
                    onChange={e => setEditForm(current => ({ ...current, remarks: e.target.value }))}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-normal"
                  />
                </label>
              </div>

              <div className="rounded-xl bg-blue-50 border border-blue-200 p-3.5 text-right text-sm font-bold text-blue-900 flex items-center justify-between">
                <span className="text-xs text-blue-700 font-medium">Recalculated Amount:</span>
                <span className="font-mono text-base font-black">
                  Rs. {((Number(editForm.pairs) || 0) * (Number(editForm.rate) || 0)).toLocaleString()}
                </span>
              </div>
              <div className="flex justify-end gap-2 pt-1 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingEntry(null)}
                  disabled={isSavingEdit || isSaveLocked}
                  className="rounded-xl px-4 py-2 text-sm font-bold text-slate-600 hover:bg-slate-100 border border-slate-200 transition cursor-pointer flex items-center gap-1.5"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Cancel / Back</span>
                </button>
                <button
                  type="submit"
                  disabled={isSavingEdit || isSaveLocked}
                  className="flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-60 transition cursor-pointer"
                >
                  {(isSavingEdit || isSaveLocked) && <Loader2 className="h-4 w-4 animate-spin" />}
                  {(isSavingEdit || isSaveLocked) ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <PrivateKeyDeleteModal
        isOpen={Boolean(deletingEntry)}
        title="Delete Cutting Entry?"
        itemLabel={
          deletingEntry
            ? `${deletingEntry.articleTitle || deletingEntry.article || 'Article'} (${deletingEntry.sizeName || deletingEntry.size || 'Standard'}) · ${Math.abs(Number(deletingEntry.pairs || 0)).toLocaleString()} Pairs`
            : undefined
        }
        description={
          deletingEntry
            ? `Are you sure you want to delete this Cutting? It will be deleted from Stock, Order and Ledger also. (${deletingEntry.customerName || 'Direct Stock'}${deletingEntry.orderNo ? ` - ${deletingEntry.orderNo}` : ''}, ${formatConfirmationDate(deletingEntry.date)})`
            : 'Are you sure you want to delete this Cutting? It will be deleted from Stock, Order and Ledger also.'
        }
        confirmButtonLabel="Yes, Delete"
        onClose={() => setDeletingEntry(null)}
        onConfirm={handleDeleteEntry}
      />

      <PrivateKeyDeleteModal
        isOpen={Boolean(paymentToDelete)}
        title="Delete Payment Entry?"
        itemLabel={
          paymentToDelete
            ? `${paymentToDelete.type === 'cash_out' ? 'Cash Out' : 'Cash In'} · Rs. ${paymentToDelete.amount.toLocaleString()} (${formatDate(paymentToDelete.date)})`
            : undefined
        }
        description="Payment will be archived in Recycle Bin and ledger balance will recalculate automatically."
        confirmButtonLabel="Delete Payment"
        onClose={() => setPaymentToDelete(null)}
        onConfirm={reason => (paymentToDelete ? handleDeletePayment(paymentToDelete, reason) : undefined)}
      />

      <PrivateKeyDeleteModal
        isOpen={Boolean(advanceEntryToDelete)}
        title={advanceEntryToDelete && (Number(advanceEntryToDelete.amount) || 0) > 0 ? 'Delete Advance Entry?' : 'Delete Advance Deduct Entry?'}
        itemLabel={
          advanceEntryToDelete
            ? `${advanceEntryToDelete.detail || 'Advance Entry'} · Rs. ${Math.abs(Number(advanceEntryToDelete.amount) || 0).toLocaleString()} (${formatDate(advanceEntryToDelete.date)})`
            : undefined
        }
        description="Advance entry will be moved to Recycle Bin and both Cutting Ledger & Advance Ledger balances will recalculate immediately."
        confirmButtonLabel="Delete Entry"
        onClose={() => setAdvanceEntryToDelete(null)}
        onConfirm={reason => (advanceEntryToDelete ? handleDeleteAdvanceDeductEntry(advanceEntryToDelete, reason) : undefined)}
      />

      {isAdvanceDeductOpen && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/60 p-3 sm:p-4 backdrop-blur-xs overflow-y-auto"
          onClick={e => {
            if (e.target === e.currentTarget && !isSavingAdvanceDeduct) setIsAdvanceDeductOpen(false);
          }}
        >
          <form
            onSubmit={handleSaveAdvanceDeduct}
            onClick={e => e.stopPropagation()}
            className="w-full max-w-md space-y-4 rounded-2xl bg-white p-5 sm:p-6 shadow-2xl my-auto animate-in fade-in zoom-in-95 duration-150"
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-lg font-black text-violet-800 flex items-center gap-2">
                  <Minus className="w-5 h-5 stroke-[3]" />
                  <span>Advance Deduct &bull; {activeCutter?.name}</span>
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  Deduct an amount from this cutter&apos;s Advance Balance.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsAdvanceDeductOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition cursor-pointer"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="rounded-xl border border-blue-200 bg-blue-50/80 px-3.5 py-2.5 text-xs space-y-1">
              <div className="flex justify-between font-bold text-blue-900">
                <span>Advance Cutting Total:</span>
                <span className="font-mono">Rs. {activeCutterAdvanceSummary.totalAdvance.toLocaleString()}</span>
              </div>
              <div className="flex justify-between font-bold text-emerald-800">
                <span>Already Used:</span>
                <span className="font-mono">Rs. {activeCutterAdvanceSummary.used.toLocaleString()}</span>
              </div>
              <div className="flex justify-between font-black text-rose-700 pt-1 border-t border-blue-200">
                <span>Available Advance Balance:</span>
                <span className="font-mono">Rs. {activeCutterAdvanceSummary.balance.toLocaleString()}</span>
              </div>
            </div>

            {!activeCutterAdvanceSummary.party && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700">
                No Advance Ledger account is linked to this cutter yet. Link a Cutter Advance party or use &ldquo;+ Add Advance&rdquo; first.
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Date *</label>
              <DateInputDMY
                required
                value={advanceDeductForm.date}
                onChange={val => setAdvanceDeductForm(f => ({ ...f, date: val }))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono font-bold text-slate-900 focus:border-violet-500 outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Amount to Deduct (Rs.) *</label>
              <input
                type="number"
                required
                min="1"
                step="any"
                placeholder="e.g. 1000"
                value={advanceDeductForm.amount}
                onChange={e => setAdvanceDeductForm(f => ({ ...f, amount: e.target.value }))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono font-black text-slate-900 focus:border-violet-500 outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Note / Description</label>
              <input
                type="text"
                value={advanceDeductForm.note}
                onChange={e => setAdvanceDeductForm(f => ({ ...f, note: e.target.value }))}
                placeholder="Advance Cutting Deduct"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-900 focus:border-violet-500 outline-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsAdvanceDeductOpen(false)}
                disabled={isSavingAdvanceDeduct || isSaveLocked}
                className="rounded-xl px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 border border-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSavingAdvanceDeduct || isSaveLocked || !activeCutterAdvanceSummary.party}
                className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 hover:bg-violet-700 px-4 py-2 text-xs font-black text-white disabled:opacity-50 cursor-pointer"
              >
                {(isSavingAdvanceDeduct || isSaveLocked) && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{(isSavingAdvanceDeduct || isSaveLocked) ? 'Saving...' : 'Save Deduct'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {isAddAdvanceOpen && activeCutter && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/60 p-3 sm:p-4 backdrop-blur-xs overflow-y-auto"
          onClick={e => {
            if (e.target === e.currentTarget && !isSavingAddAdvance) setIsAddAdvanceOpen(false);
          }}
        >
          <form
            onSubmit={handleSaveAddAdvance}
            onClick={e => e.stopPropagation()}
            className="w-full max-w-md space-y-4 rounded-2xl bg-white p-5 sm:p-6 shadow-2xl my-auto animate-in fade-in zoom-in-95 duration-150"
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-lg font-black text-blue-700 flex items-center gap-2">
                  <Wallet className="w-5 h-5" />
                  <span>Add Advance &bull; {activeCutter.name}</span>
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  Recorded here and automatically synced to Advance Ledger.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsAddAdvanceOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition cursor-pointer"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Date *</label>
              <DateInputDMY
                required
                value={addAdvanceForm.date}
                onChange={val => setAddAdvanceForm(f => ({ ...f, date: val }))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono font-bold text-slate-900 focus:border-blue-500 outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Advance Amount (Rs.) *</label>
              <input
                type="number"
                required
                min="1"
                step="any"
                placeholder="e.g. 5000"
                value={addAdvanceForm.amount}
                onChange={e => setAddAdvanceForm(f => ({ ...f, amount: e.target.value }))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono font-black text-slate-900 focus:border-blue-500 outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Detail</label>
              <input
                type="text"
                value={addAdvanceForm.detail}
                onChange={e => setAddAdvanceForm(f => ({ ...f, detail: e.target.value }))}
                placeholder="Advance Given"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-900 focus:border-blue-500 outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Note (Optional)</label>
              <input
                type="text"
                value={addAdvanceForm.note}
                onChange={e => setAddAdvanceForm(f => ({ ...f, note: e.target.value }))}
                placeholder="Cash / reference note"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-500 outline-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsAddAdvanceOpen(false)}
                disabled={isSavingAddAdvance || isSaveLocked}
                className="rounded-xl px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 border border-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSavingAddAdvance || isSaveLocked}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-black text-white disabled:opacity-50 cursor-pointer"
              >
                {(isSavingAddAdvance || isSaveLocked) && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{(isSavingAddAdvance || isSaveLocked) ? 'Saving...' : 'Save Advance'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {isLinkAdvanceOpen && activeCutter && (
        <div
          className="fixed inset-0 z-[85] flex items-center justify-center bg-slate-900/60 p-3 sm:p-4 backdrop-blur-xs overflow-y-auto"
          onClick={e => {
            if (e.target === e.currentTarget) setIsLinkAdvanceOpen(false);
          }}
        >
          <div
            onClick={e => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-white p-5 sm:p-6 shadow-2xl my-auto space-y-4 animate-in fade-in zoom-in-95 duration-150"
          >
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                  <Link2 className="w-4 h-4 text-blue-600" />
                  <span>Link Advance Party &bull; {activeCutter.name}</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Select a Cutter Advance account from Advance Ledger to sync 2-way.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsLinkAdvanceOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <input
              type="text"
              value={linkAdvanceSearch}
              onChange={e => setLinkAdvanceSearch(e.target.value)}
              placeholder="Search Cutter Advance parties..."
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold outline-none focus:border-blue-500"
            />

            <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl">
              {advanceParties
                .filter(p => (p.category || '').toLowerCase() === 'cutter')
                .filter(p => !linkAdvanceSearch.trim() || p.name.toLowerCase().includes(linkAdvanceSearch.trim().toLowerCase()))
                .map(party => (
                  <button
                    key={party.id}
                    type="button"
                    onClick={async () => {
                      await linkAdvancePartyTarget(party.id, {
                        targetType: 'cutter',
                        targetId: activeCutter.id,
                        targetName: activeCutter.name
                      });
                      setIsLinkAdvanceOpen(false);
                      showToast(`Linked ${activeCutter.name} to ${party.name}.`);
                    }}
                    className="w-full px-3.5 py-2.5 text-left hover:bg-blue-50 flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <div>
                      <div className="text-sm font-bold text-slate-900">{party.name}</div>
                      {party.linkedTargetName && (
                        <div className="text-[11px] text-blue-600 font-semibold">Currently linked to: {party.linkedTargetName}</div>
                      )}
                    </div>
                    <span className="text-xs font-bold text-blue-600">Select</span>
                  </button>
                ))}
              {advanceParties.filter(p => (p.category || '').toLowerCase() === 'cutter').length === 0 && (
                <div className="p-4 text-center text-xs text-slate-500">
                  No Cutter Advance parties found in Advance Ledger yet.
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={async () => {
                  const created = await addAdvanceParty({
                    name: activeCutter.name,
                    category: 'cutter',
                    phone: activeCutter.phone || ''
                  });
                  await linkAdvancePartyTarget(created.id, {
                    targetType: 'cutter',
                    targetId: activeCutter.id,
                    targetName: activeCutter.name
                  });
                  setIsLinkAdvanceOpen(false);
                  showToast(`Created and linked Advance Party "${created.name}".`);
                }}
                className="inline-flex items-center gap-1 rounded-xl bg-blue-600 hover:bg-blue-700 px-3 py-2 text-xs font-bold text-white cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Create &amp; Link New</span>
              </button>
              <button
                type="button"
                onClick={() => setIsLinkAdvanceOpen(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      <PrivateKeyDeleteModal
        isOpen={isBulkCutterDeleteOpen}
        title="Delete Selected Items?"
        itemLabel={`${selectedCutterIds.length} Cutter Profile(s)`}
        description="Selected cutters will be moved to the Recycle Bin from the roster."
        confirmButtonLabel={`Delete Selected (${selectedCutterIds.length})`}
        wrongKeyMessage="Wrong Delete Key"
        onClose={() => setIsBulkCutterDeleteOpen(false)}
        onConfirm={async reason => {
          const targets = filteredCutters.filter(c => selectedCutterIds.includes(c.id));
          let count = 0;
          for (const cutter of targets) {
            await deleteCutterWithOptions(
              cutter.id,
              { deleteCutterFromRoster: true, deleteOrderCutting: false, deleteStockDetail: false },
              reason
            );
            if (activeCutterId === cutter.id) setActiveCutterId(null);
            count++;
          }
          setSelectedCutterIds([]);
          setIsBulkCutterDeleteOpen(false);
          showToast(`${count} Items Deleted Successfully`);
        }}
      />

      <PrivateKeyDeleteModal
        isOpen={isBulkLedgerDeleteOpen}
        title="Delete Selected Items?"
        itemLabel={`${selectedLedgerKeys.length} Cutting / Payment Entries`}
        description="Selected cutting, payment, and advance entries will be moved to the Recycle Bin and Stock, Orders, Advance & Ledger balances will update automatically."
        confirmButtonLabel={`Delete Selected (${selectedLedgerKeys.length})`}
        wrongKeyMessage="Wrong Delete Key"
        onClose={() => setIsBulkLedgerDeleteOpen(false)}
        onConfirm={async reason => {
          const targets = unifiedLedgerRows.filter(r => selectedLedgerKeys.includes(`${r.kind}:${r.id}`));
          let count = 0;
          for (const row of targets) {
            if (row.kind === 'advance_given') {
              await deleteAdvanceEntry(row.rawAdvanceEntry.id, { reason });
            } else if (row.kind === 'payment') {
              const payment = row.rawPayment;
              if (db) {
                await archiveToRecycleBin({
                  whatWasDeleted: `Cutter Payment: Rs. ${payment.amount.toLocaleString()} (${payment.cutterName || 'Cutter'} · ${formatDate(payment.date)})`,
                  module: 'Cutting Management',
                  itemType: 'nasim_payment',
                  deletedBy: 'Admin',
                  reason,
                  originalData: payment
                });
                await deleteDoc(doc(db, 'nasim_ledger_payments', payment.id));
                setLedgerPayments(prev => prev.filter(p => p.id !== payment.id));
              }
            } else if (row.kind === 'cutting') {
              const entry = row.rawEntry;
              if (entry.type === 'RETURN') {
                await deleteCuttingReturn(entry.id, { reason });
              } else {
                await deleteCuttingEntry(entry.id, { reason });
              }
            }
            count++;
          }
          setSelectedLedgerKeys([]);
          setIsBulkLedgerDeleteOpen(false);
          showToast(`${count} Items Deleted Successfully`);
        }}
      />

      {editingPayment && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditingPayment(null);
          }}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-white p-5 sm:p-6 shadow-2xl my-auto animate-in fade-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-lg font-black text-slate-900">
                  Edit Payment &bull; {editingPayment.type === 'cash_out' ? 'Cash Out (Payment)' : 'Cash In'}
                </h3>
                <p className="text-xs text-slate-500">
                  Update payment details. Balance will recalculate automatically.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingPayment(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition cursor-pointer"
                aria-label="Close / Back"
                title="Close / Back (Esc)"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleUpdatePayment} className="space-y-4 pt-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Payment Date *
                </label>
                <DateInputDMY
                  required
                  value={editPaymentForm.date}
                  onChange={val => setEditPaymentForm(f => ({ ...f, date: val }))}
                  className="w-full rounded-xl border border-slate-300 p-2.5 text-xs font-semibold text-slate-800 focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Amount (Rs.) *
                </label>
                <input
                  type="number"
                  required
                  min="1"
                  step="any"
                  placeholder="Amount"
                  value={editPaymentForm.amount}
                  onFocus={e => e.target.select()}
                  onChange={e => setEditPaymentForm(f => ({ ...f, amount: e.target.value }))}
                  className="w-full rounded-xl border border-slate-300 p-2.5 text-xs font-mono font-bold text-slate-900 focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Payment Method
                  </label>
                  <select
                    value={editPaymentForm.paymentMethod}
                    onChange={e => setEditPaymentForm(f => ({ ...f, paymentMethod: e.target.value as any }))}
                    className="w-full rounded-xl border border-slate-300 p-2.5 text-xs bg-white text-slate-800 focus:border-blue-500 focus:outline-none"
                  >
                    <option value="Cash">Cash</option>
                    <option value="Easypaisa">Easypaisa</option>
                    <option value="JazzCash">JazzCash</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Bill / Voucher No
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. BILL-001"
                    value={editPaymentForm.billNo}
                    onChange={e => setEditPaymentForm(f => ({ ...f, billNo: e.target.value }))}
                    className="w-full rounded-xl border border-slate-300 p-2.5 text-xs text-slate-800 focus:border-blue-500 focus:outline-none font-mono"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2.5 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingPayment(null)}
                  disabled={isSavingEditPayment || isSaveLocked}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 transition cursor-pointer flex items-center gap-1.5"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Cancel / Back</span>
                </button>
                <button
                  type="submit"
                  disabled={isSavingEditPayment || isSaveLocked}
                  className="rounded-xl bg-blue-600 hover:bg-blue-700 px-5 py-2 text-xs font-bold text-white shadow-md shadow-blue-600/20 transition cursor-pointer disabled:opacity-60 flex items-center gap-1.5"
                >
                  {(isSavingEditPayment || isSaveLocked) ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <span>Save Changes</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {cutterDeleteTarget && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCutterDeleteTarget(null);
          }}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-white p-5 sm:p-6 shadow-2xl my-auto animate-in fade-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-lg font-black text-slate-900">Delete Cutter Options</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Select what should be removed for <strong className="text-slate-900">{cutterDeleteTarget.name}</strong> ({getCutterLedgerName(cutterDeleteTarget)})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCutterDeleteTarget(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 transition cursor-pointer"
                aria-label="Close / Back"
                title="Close / Back (Esc)"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-2.5">
              {[
                {
                  key: 'deleteCutterFromRoster' as const,
                  title: 'Delete Cutter from Roster',
                  subtitle: 'Removes this cutter from Cutting Management roster list (remaining records show cutter name in orange).'
                },
                {
                  key: 'deleteOrderCutting' as const,
                  title: "Delete Cutter's Cutting from Orders",
                  subtitle: 'Removes this cutter’s cutting entries from Customer Orders; linked Stock IN stays as Factory Stock if Stock box is unticked.'
                },
                {
                  key: 'deleteStockDetail' as const,
                  title: "Delete Cutter's Cutting Detail from Stock",
                  subtitle: 'Removes Stock IN entries & stock balance added by this cutter.'
                }
              ].map(opt => {
                const checked = cutterDeleteOptions[opt.key];
                return (
                  <label
                    key={opt.key}
                    className={`flex items-start gap-3 rounded-xl border-2 p-3.5 cursor-pointer transition ${
                      checked
                        ? 'border-blue-600 bg-blue-50/80 shadow-xs'
                        : 'border-slate-200 bg-slate-50/60 hover:border-slate-300'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={e => {
                        setCutterDeleteOptions(prev => ({ ...prev, [opt.key]: e.target.checked }));
                        if (cutterDeleteValidationError) setCutterDeleteValidationError('');
                      }}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                    />
                    <div className="flex-1 min-w-0">
                      <div className={`text-sm font-black ${checked ? 'text-blue-900' : 'text-slate-800'}`}>
                        {opt.title}
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                        {opt.subtitle}
                      </p>
                    </div>
                  </label>
                );
              })}
            </div>

            {cutterDeleteValidationError && (
              <div className="mt-3 rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs font-black text-rose-700">
                {cutterDeleteValidationError}
              </div>
            )}

            <p className="mt-3 text-[11px] font-medium text-slate-500">
              All deleted items are archived safely in Recycle Bin and require Private Key confirmation.
            </p>

            <div className="mt-5 flex justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => setCutterDeleteTarget(null)}
                className="rounded-xl px-4 py-2 text-sm font-bold text-slate-600 hover:bg-slate-100 border border-slate-200 transition cursor-pointer flex items-center gap-1.5"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Cancel / Back</span>
              </button>
              <button
                type="button"
                onClick={handleProceedCutterDelete}
                className="rounded-xl bg-rose-600 hover:bg-rose-700 px-5 py-2 text-sm font-bold text-white shadow-md shadow-rose-600/20 transition cursor-pointer"
              >
                Continue to Delete
              </button>
            </div>
          </div>
        </div>
      )}

      <PrivateKeyDeleteModal
        isOpen={Boolean(cutterDeleteTarget && isCutterDeleteKeyModalOpen)}
        title="Confirm Cutter Delete with Private Key"
        itemLabel={
          cutterDeleteTarget
            ? `${cutterDeleteTarget.name} (${
                [
                  cutterDeleteOptions.deleteCutterFromRoster ? 'Roster' : '',
                  cutterDeleteOptions.deleteOrderCutting ? 'Order Cutting' : '',
                  cutterDeleteOptions.deleteStockDetail ? 'Stock Detail' : ''
                ]
                  .filter(Boolean)
                  .join(' + ')
              })`
            : undefined
        }
        description="Selected records will be removed and a reversible backup snapshot will be saved in Recycle Bin."
        confirmButtonLabel="Delete Selected"
        onClose={() => setIsCutterDeleteKeyModalOpen(false)}
        onConfirm={handleConfirmCutterDeleteWithKey}
      />

      {cutterStatusTarget && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCutterStatusTarget(null);
          }}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl my-auto animate-in fade-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h3 className="text-lg font-bold text-slate-900">{cutterStatusTarget.isActive === false ? 'Activate Cutter?' : 'Deactivate Cutter?'}</h3>
              <button
                type="button"
                onClick={() => setCutterStatusTarget(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 transition cursor-pointer"
                aria-label="Close / Back"
                title="Close / Back (Esc)"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-3 text-sm text-slate-600">
              {cutterStatusTarget.isActive === false
                ? `Activate ${cutterStatusTarget.name} again?`
                : `Deactivate ${cutterStatusTarget.name}? New cutting entries will be disabled.`}
            </p>
            {cutterStatusTarget.isActive !== false && (() => {
              const liveTargetEntries = cuttingEntries.filter(entry => entry.cutterId === cutterStatusTarget.id && !entry.isDeleted && !deletedCuttingIdSet.has(entry.id));
              const liveTargetIds = new Set(liveTargetEntries.map(e => e.id));
              const liveTargetTxs = cuttingTransactions.filter(tx => tx.cutterId === cutterStatusTarget.id && !tx.isDeleted && !deletedCuttingIdSet.has(tx.id) && !liveTargetIds.has(tx.id));
              const pendingAmount =
                liveTargetEntries.reduce((sum, entry) => sum + (entry.totalBalance ?? entry.lotTotal ?? 0), 0) +
                liveTargetTxs.reduce((sum, tx) => sum + (tx.totalBalance ?? tx.lotTotal ?? tx.qty * (tx.rate || 0)), 0);
              return pendingAmount > 0 ? (
                <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm font-bold text-amber-800">
                  This cutter has an outstanding balance of Rs. {pendingAmount}. Deactivate anyway?
                </p>
              ) : null;
            })()}
            <div className="mt-5 flex justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => setCutterStatusTarget(null)}
                className="rounded-xl px-4 py-2 text-sm font-bold text-slate-600 hover:bg-slate-100 border border-slate-200 transition cursor-pointer flex items-center gap-1.5"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Cancel / Back</span>
              </button>
              <button
                type="button"
                onClick={handleCutterStatusChange}
                className={`rounded-xl px-4 py-2 text-sm font-bold text-white transition cursor-pointer ${cutterStatusTarget.isActive === false ? 'bg-emerald-600' : 'bg-rose-600'}`}
              >
                {cutterStatusTarget.isActive === false ? 'Activate Cutter' : 'Deactivate Cutter'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL: LINK ORPHAN ENTRY TO CUSTOMER ORDER
          ========================================================================= */}
      {linkingOrphanEntry && (
        <div
          className="fixed inset-0 z-[95] flex items-center justify-center p-3 sm:p-4 bg-slate-900/65 backdrop-blur-xs overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget && !isLinkingOrphan) setLinkingOrphanEntry(null);
          }}
        >
          <form
            onSubmit={handleLinkOrphanSubmit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-white p-5 sm:p-6 shadow-2xl my-auto space-y-4 animate-in fade-in zoom-in-95 duration-150"
          >
            <div className="flex items-start justify-between border-b border-rose-100 pb-3">
              <div>
                <h3 className="text-base font-black text-rose-700 flex items-center gap-2">
                  <AlertTriangle className="w-5 h-5" />
                  <span>Link Entry To Customer Order</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Move this unlinked Stock entry to its proper Customer Order without duplicating stock.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLinkingOrphanEntry(null)}
                disabled={isLinkingOrphan}
                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3 text-xs space-y-1.5">
              <div className="flex justify-between">
                <span className="text-slate-600">Date:</span>
                <span className="font-mono font-bold text-slate-900">{formatDate(linkingOrphanEntry.date)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Article / Size:</span>
                <span className="font-bold text-slate-900">
                  {linkingOrphanEntry.articleTitle || linkingOrphanEntry.article} · Size {linkingOrphanEntry.sizeName || linkingOrphanEntry.size || 'Standard'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Quantity:</span>
                <span className="font-mono font-black text-rose-700">
                  {Math.abs(Number(linkingOrphanEntry.pairs ?? linkingOrphanEntry.totalQty ?? 0)).toLocaleString()} Pairs
                </span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Select Order *
              </label>
              <select
                required
                value={linkTargetOrderId}
                onChange={e => setLinkTargetOrderId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-semibold bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
              >
                <option value="">-- Select Customer Order --</option>
                {orders.map(o => (
                  <option key={o.id} value={o.id}>
                    {o.customerName} - {o.orderNo} ({formatDate(o.orderDate)})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setLinkingOrphanEntry(null)}
                disabled={isLinkingOrphan}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 border border-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isLinkingOrphan || isSaveLocked || !linkTargetOrderId}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white shadow-sm disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
              >
                {(isLinkingOrphan || isSaveLocked) && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{(isLinkingOrphan || isSaveLocked) ? 'Saving...' : 'Save & Link to Order'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* =========================================================================
          MODAL: CONFIRM DIRECT STOCK ENTRY (PREVENT FUTURE ORPHANS)
          ========================================================================= */}
      {directStockConfirmPending && (
        <div
          className="fixed inset-0 z-[96] flex items-center justify-center p-3 sm:p-4 bg-slate-900/70 backdrop-blur-xs overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget && !isSubmittingTx && !isSaveLocked) setDirectStockConfirmPending(false);
          }}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white p-5 sm:p-6 shadow-2xl my-auto space-y-4 animate-in fade-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-amber-100 text-amber-700 shrink-0">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900">Confirm Direct Stock Entry?</h3>
                <p className="text-sm font-bold text-amber-800 mt-1">
                  This will go to Direct Stock, not any Customer Order. Confirm?
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  This entry has no Customer Order selected. It will be marked as Direct Stock and will NOT count toward any Customer Order.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setDirectStockConfirmPending(false)}
                disabled={isSubmittingTx || isSaveLocked}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 cursor-pointer"
              >
                Cancel & Select Order
              </button>
              <button
                type="button"
                disabled={isSubmittingTx || isSaveLocked}
                onClick={() => {
                  setDirectStockConfirmPending(false);
                  void executeSaveTransaction({ bypassDirectStockConfirm: true });
                }}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white shadow-sm cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
              >
                {(isSubmittingTx || isSaveLocked) && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{(isSubmittingTx || isSaveLocked) ? 'Saving...' : 'Confirm Direct Stock'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <DuplicateConfirmModal
        isOpen={Boolean(duplicateConfirm)}
        title={duplicateConfirm?.type === 'payment' ? 'Duplicate Payment Warning' : 'Duplicate Entry Warning'}
        message={duplicateConfirm?.message || ''}
        confirmLabel={duplicateConfirm?.type === 'payment' ? 'Yes' : 'Yes, Add Again'}
        cancelLabel={duplicateConfirm?.type === 'payment' ? 'No' : 'No, Cancel'}
        isBusy={isSubmittingTx || isSavingPayment || isSaveLocked}
        onConfirmYes={() => {
          const pending = duplicateConfirm;
          setDuplicateConfirm(null);
          if (!pending) return;
          if (pending.type === 'tx') {
            void executeSaveTransaction(pending.txOptions);
          } else {
            void executeSavePayment(true);
          }
        }}
        onCancelNo={() => setDuplicateConfirm(null)}
      />

      {isCuttingPaymentPdfModalOpen && (() => {
        const pdfRows = filteredCutters.map(cutter => {
          const fin = cutterFinancialsMap.get(cutter.id) || { totalCutting: 0, totalPaid: 0, pendingBalance: 0 };
          return {
            cutterName: cutter.name,
            totalCutting: fin.totalCutting,
            totalPaid: fin.totalPaid,
            pendingBalance: fin.pendingBalance
          };
        });
        const zeroCount = pdfRows.filter(r => Math.abs(Number(r.pendingBalance) || 0) < 0.005).length;
        const youWillGiveCount = pdfRows.filter(r => (Number(r.pendingBalance) || 0) > 0.005).length;
        const youWillGetCount = pdfRows.filter(r => (Number(r.pendingBalance) || 0) < -0.005).length;

        return (
          <AllPartiesPdfOptionsModal
            isOpen={true}
            mode="pdf"
            title="Cutting Payment List PDF"
            subtitle="Choose which cutters to include:"
            entityLabel="Cutters"
            giveFirst={true}
            totalCount={pdfRows.length}
            zeroCount={zeroCount}
            youWillGiveCount={youWillGiveCount}
            youWillGetCount={youWillGetCount}
            onClose={() => setIsCuttingPaymentPdfModalOpen(false)}
            onSelect={includeZero => {
              setIsCuttingPaymentPdfModalOpen(false);
              downloadCuttingPaymentListPdf({
                rows: pdfRows,
                filterMode: includeZero ? 'with_zero' : 'without_zero',
                categoryLabel: catMeta.title,
                settings
              });
              showToast('Opened Cutting Payment List PDF');
            }}
            onSelectFilter={filterMode => {
              setIsCuttingPaymentPdfModalOpen(false);
              downloadCuttingPaymentListPdf({
                rows: pdfRows,
                filterMode,
                categoryLabel: catMeta.title,
                settings
              });
              showToast('Opened Cutting Payment List PDF');
            }}
          />
        );
      })()}
    </div>
  );
};

class CuttingLedgerErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div role="alert" className="mx-auto max-w-xl rounded-2xl border border-rose-200 bg-white p-8 text-center shadow-sm">
          <h2 className="text-lg font-black text-slate-900">Cutting ledger could not be displayed</h2>
          <p className="mt-2 text-sm text-slate-600">Return to the cutting roster or reload the page to try again.</p>
          <button type="button" onClick={() => window.location.reload()} className="mt-4 rounded-lg bg-blue-600 px-4 py-2 text-sm font-bold text-white">
            Reload page
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export const CuttingsPage: React.FC<CuttingsPageProps> = props => (
  <CuttingLedgerErrorBoundary>
    <React.Suspense fallback={<div className="p-8 text-center text-sm font-semibold text-slate-500">Loading cutting ledger…</div>}>
      <CuttingsPageContent {...props} />
    </React.Suspense>
  </CuttingLedgerErrorBoundary>
);

