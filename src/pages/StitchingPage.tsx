import React, { useEffect, useMemo, useRef, useState } from 'react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { exportStyledExcelTable, StyledExcelRow } from '../utils/styledExcelExport';
import { openPdfInViewer } from '../utils/pdfViewerBus';
import {
  ArrowDownLeft, ArrowLeft, ArrowUpRight, BookOpen, CheckCircle2, Clock3,
  Download, FileSpreadsheet, FileText, Link2, Minus, Pencil, Phone, Plus, Printer, RotateCcw, Search,
  Trash2, Unlink, UserRound, Wallet, X, AlertTriangle
} from 'lucide-react';
import { useFactory } from '../context/FactoryContext';
import { AdvanceEntry, AdvanceParty, Stitcher, StitcherCategory, StitchingHistoryEntry, StitchingOrder, StitchingOrderStatus } from '../types/factory';
import { formatCurrency, formatDate, getTodayKarachiDate, safeStringCompare, toPlainDateYMD } from '../utils/factoryFormatters';
import { PrivateKeyDeleteModal } from '../components/common/PrivateKeyDeleteModal';
import { BulkDeleteBar } from '../components/common/BulkDeleteControls';
import { DuplicateConfirmModal } from '../components/common/DuplicateConfirmModal';
import { DragScrollDiv } from '../hooks/useDragToScroll';
import { buildSameEntryMessage, useSubmitLock } from '../utils/formHelpers';
import { findAdvancePartiesForMaker, getMakerAdvanceSummary, normalizeAdvanceCategoryKey } from '../utils/advanceLedger';
import { limit } from 'firebase/firestore';
import { collection, db, deleteDoc, doc, onSnapshot, query, setDoc } from '../firebase';

type StitchingView = 'dashboard' | 'orders' | 'ready' | 'khata' | 'register';
type HistoryViewMode = 'ALL' | 'ISSUE' | 'RECEIVE';
type StitchingDateFilter =
  | 'All Time'
  | 'Today'
  | 'Yesterday'
  | 'Last 7 Days'
  | 'Last 30 Days'
  | 'This Month'
  | 'This Year'
  | 'Custom Date Range';

const STITCHING_DATE_FILTERS: StitchingDateFilter[] = [
  'All Time',
  'Today',
  'Yesterday',
  'Last 7 Days',
  'Last 30 Days',
  'This Month',
  'This Year',
  'Custom Date Range'
];

type CashPaymentMethod = 'Cash' | 'Bank' | 'JazzCash' | 'Easypaisa';

interface StitchingCashbookEntry {
  id: string;
  companyId?: string;
  stitcherId: string;
  stitcherName: string;
  type: 'cash_in' | 'cash_out';
  date: string;
  amount: number;
  paymentMethod?: CashPaymentMethod | string;
  note?: string;
  createdAt: string;
}

interface SizeTableRow {
  id: string;
  size: string;
  qty: string;
  rate: string;
}

const SIZE_SUGGESTIONS = ['9', '10', '11', 'S', 'M', 'L', 'XL', 'XXL', '8', '10.5'];
const RETURN_REASON_OPTIONS = ['Damage', 'Cutting Mistake', 'Other'];

const today = () => getTodayKarachiDate();
const numberValue = (value: string) => Number(value) || 0;
const normArticle = (art?: string) => (art || '').trim().toLowerCase() || 'general';
const newSizeRow = (): SizeTableRow => ({
  id: `sr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
  size: '',
  qty: '',
  rate: ''
});

const getStitcherIdFromPath = () => {
  if (typeof window === 'undefined') return null;
  const match = window.location.pathname.match(/^\/stitching\/khata\/([^/]+)$/);
  return match ? decodeURIComponent(match[1]) : null;
};

const addDaysYmd = (ymd: string, deltaDays: number): string => {
  const parts = ymd.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return ymd;
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + deltaDays));
  return dt.toISOString().slice(0, 10);
};

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[character] || character));

const getStitchingDateRange = (
  filter: StitchingDateFilter,
  customFrom: string,
  customTo: string
): { from: string; to: string } | null => {
  if (filter === 'All Time') return null;
  const nowYmd = getTodayKarachiDate();
  if (filter === 'Today') return { from: nowYmd, to: nowYmd };
  if (filter === 'Yesterday') {
    const y = addDaysYmd(nowYmd, -1);
    return { from: y, to: y };
  }
  if (filter === 'Last 7 Days') return { from: addDaysYmd(nowYmd, -6), to: nowYmd };
  if (filter === 'Last 30 Days') return { from: addDaysYmd(nowYmd, -29), to: nowYmd };
  if (filter === 'This Month') return { from: `${nowYmd.slice(0, 7)}-01`, to: nowYmd };
  if (filter === 'This Year') return { from: `${nowYmd.slice(0, 4)}-01-01`, to: nowYmd };
  return { from: customFrom || '', to: customTo || '' };
};

const isStitchingDateInRange = (
  dateVal: string,
  filter: StitchingDateFilter,
  customFrom: string,
  customTo: string
): boolean => {
  const range = getStitchingDateRange(filter, customFrom, customTo);
  if (!range) return true;
  const d = toPlainDateYMD(dateVal) || dateVal;
  if (range.from && d < range.from) return false;
  if (range.to && d > range.to) return false;
  return true;
};

const formatStitchingDateRange = (
  filter: StitchingDateFilter,
  customFrom: string,
  customTo: string
): string => {
  if (filter === 'All Time') return 'All Time';
  if (filter !== 'Custom Date Range') return filter;
  if (!customFrom && !customTo) return 'Custom Date Range';
  return `${customFrom ? formatDate(customFrom) : 'Start'} to ${customTo ? formatDate(customTo) : 'Today'}`;
};

interface StitcherLedgerRow {
  id: string;
  groupId?: string;
  date: string;
  stitcherName: string;
  orderNo: string;
  description: string;
  article: string;
  size: string;
  issueQty: number;
  receiveQty: number;
  returnQty: number;
  rate: number;
  amount: number;
  debit: number;
  credit: number;
  balance: number;
  articlePending: number;
  articleHasIssue: boolean;
  customerName: string;
  returnReason?: string;
  linkedReceiveId?: string;
  remarks?: string;
  type: 'issue' | 'receiving' | 'return' | 'payment' | 'status';
}

export const StitchingPage: React.FC = () => {
  const {
    orders, products, articlesMaster, cuttings, cuttingTransactions, stitchers, stitchingOrders,
    stitchingHistory, advanceParties, advanceEntries, activeCompanyId, archiveToRecycleBin,
    addStitcher, updateStitcher, deleteStitcher, createStitchingOrder, updateStitchingOrderStatus,
    receiveStitchingOrder, returnStitchingOrder, updateStitchingHistoryEntry, deleteStitchingHistoryEntry,
    bulkDeleteStitchingHistoryEntries,
    addAdvanceParty, linkAdvancePartyTarget, addAdvanceEntry, deleteAdvanceEntry,
    showToast, canDeleteRecords
  } = useFactory();

  const [view, setView] = useState<StitchingView>('khata');
  const [search, setSearch] = useState('');
  const [ledgerSearch, setLedgerSearch] = useState('');
  const [stitcherSearch, setStitcherSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [stitcherFilter, setStitcherFilter] = useState('all');
  const [articleFilter, setArticleFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  // Date filters (Matching Cutting Management: All Time, Today, Yesterday, Last 7 Days, Last 30 Days, This Month, This Year, Custom Date Range)
  const [mainDateFilter, setMainDateFilter] = useState<StitchingDateFilter>('All Time');
  const [mainFromDate, setMainFromDate] = useState('');
  const [mainToDate, setMainToDate] = useState('');
  const [orderDateFilter, setOrderDateFilter] = useState<StitchingDateFilter>('All Time');
  const [ledgerDateFilter, setLedgerDateFilter] = useState<StitchingDateFilter>('All Time');
  const [ledgerFromDate, setLedgerFromDate] = useState('');
  const [ledgerToDate, setLedgerToDate] = useState('');

  // Modal states
  const [isGiveModalOpen, setIsGiveModalOpen] = useState(false);
  const [isReceiveModalOpen, setIsReceiveModalOpen] = useState(false);
  const [isReturnModalOpen, setIsReturnModalOpen] = useState(false);
  const [isStitcherModalOpen, setIsStitcherModalOpen] = useState(false);
  const [pendingStitcherTargetModal, setPendingStitcherTargetModal] = useState<'give' | 'receive' | 'return' | null>(null);

  const [editingLedgerRow, setEditingLedgerRow] = useState<StitcherLedgerRow | null>(null);
  const [deletingLedgerRow, setDeletingLedgerRow] = useState<StitcherLedgerRow | null>(null);
  const [editingStitcher, setEditingStitcher] = useState<Stitcher | null>(null);
  const [deleteStitcherTarget, setDeleteStitcherTarget] = useState<Stitcher | null>(null);
  const [selectedStitcherId, setSelectedStitcherId] = useState<string | null>(getStitcherIdFromPath);
  const [historyViewMode, setHistoryViewMode] = useState<HistoryViewMode>('ALL');

  // Summary view state
  const [isSummaryViewOpen, setIsSummaryViewOpen] = useState(false);
  const [summaryDateFilter, setSummaryDateFilter] = useState<StitchingDateFilter>('All Time');
  const [summarySearch, setSummarySearch] = useState('');
  const [summaryFromDate, setSummaryFromDate] = useState('');
  const [summaryToDate, setSummaryToDate] = useState('');
  const [summaryArticleFilter, setSummaryArticleFilter] = useState('all');

  // Bulk Select & Bulk Delete state
  const [selectedMainStitcherIds, setSelectedMainStitcherIds] = useState<string[]>([]);
  const [isBulkMainStitcherDeleteOpen, setIsBulkMainStitcherDeleteOpen] = useState(false);
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);
  const [isBulkOrderDeleteOpen, setIsBulkOrderDeleteOpen] = useState(false);
  const [selectedLedgerIds, setSelectedLedgerIds] = useState<string[]>([]);
  const [isBulkLedgerDeleteOpen, setIsBulkLedgerDeleteOpen] = useState(false);
  const [selectedSummaryIds, setSelectedSummaryIds] = useState<string[]>([]);
  const [isBulkSummaryDeleteOpen, setIsBulkSummaryDeleteOpen] = useState(false);

  // Per-Stitcher Cash Book state (Strictly isolated inside individual Ledger, separate from Giving/Receive/Return)
  const [cashbookEntries, setCashbookEntries] = useState<StitchingCashbookEntry[]>([]);
  const [cashbookModalType, setCashbookModalType] = useState<'cash_in' | 'cash_out' | null>(null);
  const [cashbookForm, setCashbookForm] = useState({
    date: today(),
    stitcherId: '',
    amount: '',
    note: '',
    paymentMethod: 'Cash' as CashPaymentMethod
  });
  const [isCashBookModalOpen, setIsCashBookModalOpen] = useState(false);
  const [cashBookSearch, setCashBookSearch] = useState('');
  const [cashBookDateFilter, setCashBookDateFilter] = useState<StitchingDateFilter>('All Time');
  const [cashBookFromDate, setCashBookFromDate] = useState('');
  const [cashBookToDate, setCashBookToDate] = useState('');
  const [deletingCashbookEntry, setDeletingCashbookEntry] = useState<StitchingCashbookEntry | null>(null);

  const [saving, setSaving] = useState(false);
  const submitBusyRef = useRef(false);
  const { isLocked: isSaveLocked, runWithLock: runSaveWithLock } = useSubmitLock(2000);
  const [duplicateReceiveConfirm, setDuplicateReceiveConfirm] = useState<{
    message: string;
    onConfirmAdd: () => Promise<void>;
  } | null>(null);

  const [isDatePdfModalOpen, setIsDatePdfModalOpen] = useState(false);
  const [pdfFromDate, setPdfFromDate] = useState('');
  const [pdfToDate, setPdfToDate] = useState('');
  const [stitcherCategory, setStitcherCategory] = useState<StitcherCategory>('stitching_maker');
  const [stitcherStatusFilter, setStitcherStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');

  // Two-Way Synced Maker / Worker Advance Ledger state
  const [isAddAdvanceOpen, setIsAddAdvanceOpen] = useState(false);
  const [advanceModalMode, setAdvanceModalMode] = useState<'give' | 'deduct'>('give');
  const [advanceForm, setAdvanceForm] = useState({ date: today(), amount: '', note: '' });
  const [isLinkAdvanceOpen, setIsLinkAdvanceOpen] = useState(false);
  const [linkAdvanceSearch, setLinkAdvanceSearch] = useState('');
  const [deletingAdvanceEntry, setDeletingAdvanceEntry] = useState<AdvanceEntry | null>(null);

  // Give Stitching Form + Multi-Size Table
  const [giveForm, setGiveForm] = useState({
    stitcherId: '',
    issueDate: today(),
    orderId: '',
    article: '',
    customArticle: '',
    remarks: ''
  });
  const [giveSizeRows, setGiveSizeRows] = useState<SizeTableRow[]>([newSizeRow()]);

  // Receive Stitching Form + Multi-Size Table
  const [receiveForm, setReceiveForm] = useState({
    stitcherId: '',
    stitchingOrderId: '',
    date: today(),
    article: '',
    customArticle: '',
    lossQuantity: '',
    remarks: ''
  });
  const [receiveSizeRows, setReceiveSizeRows] = useState<SizeTableRow[]>([newSizeRow()]);

  // Return Stitching Form + Multi-Size Table
  const [returnForm, setReturnForm] = useState({
    stitcherId: '',
    linkedReceiveId: '',
    date: today(),
    article: '',
    customArticle: '',
    returnReason: 'Damage',
    remarks: ''
  });
  const [returnSizeRows, setReturnSizeRows] = useState<SizeTableRow[]>([newSizeRow()]);

  const [stitcherForm, setStitcherForm] = useState({
    name: '',
    phone: '',
    city: '',
    perPairRate: '',
    stitcherType: 'factory_worker' as StitcherCategory,
    isActive: true
  });

  const [ledgerEditForm, setLedgerEditForm] = useState({
    date: today(),
    quantity: '',
    rate: '',
    article: '',
    size: '',
    returnReason: 'Damage',
    remarks: ''
  });

  useEffect(() => {
    const restoreStitcherRoute = () => {
      const stitcherId = getStitcherIdFromPath();
      setView('khata');
      setSelectedStitcherId(stitcherId);
      setIsSummaryViewOpen(false);
      setHistoryViewMode('ALL');
    };
    window.addEventListener('popstate', restoreStitcherRoute);
    return () => window.removeEventListener('popstate', restoreStitcherRoute);
  }, []);

  useEffect(() => {
    const companyTarget = activeCompanyId || 'company-a';
    if (!db) return;
    const cashbookQuery = query(collection(db, 'stitching_cashbook'), limit(2000));
    const unsub = onSnapshot(cashbookQuery, snap => {
      const list: StitchingCashbookEntry[] = [];
      snap.forEach(docSnap => {
        const data = docSnap.data() as Record<string, any>;
        const recCompany = (typeof data.companyId === 'string' && data.companyId.trim()) ? data.companyId.trim() : 'company-a';
        if (recCompany !== companyTarget) return;
        list.push({
          id: docSnap.id,
          companyId: recCompany,
          stitcherId: String(data.stitcherId || ''),
          stitcherName: String(data.stitcherName || '-'),
          type: data.type === 'cash_in' ? 'cash_in' : 'cash_out',
          date: String(data.date || today()),
          amount: Number(data.amount) || 0,
          paymentMethod: data.paymentMethod ? String(data.paymentMethod) : 'Cash',
          note: data.note ? String(data.note) : (data.article ? String(data.article) : ''),
          createdAt: String(data.createdAt || '')
        });
      });
      list.sort((a, b) => safeStringCompare(a.date, b.date) || safeStringCompare(a.createdAt, b.createdAt) || safeStringCompare(a.id, b.id));
      setCashbookEntries(list);
    }, err => {
      console.error('Stitching cashbook snapshot error (collection: stitching_cashbook):', err);
    });
    return () => unsub();
  }, [activeCompanyId]);

  useEffect(() => {
    const hasAnyModal = isGiveModalOpen || isReceiveModalOpen || isReturnModalOpen ||
      isStitcherModalOpen || Boolean(editingLedgerRow) || Boolean(cashbookModalType) ||
      isCashBookModalOpen || Boolean(deletingCashbookEntry) ||
      Boolean(deletingLedgerRow) || Boolean(deleteStitcherTarget) || isDatePdfModalOpen;
    if (!hasAnyModal) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsGiveModalOpen(false);
        setIsReceiveModalOpen(false);
        setIsReturnModalOpen(false);
        setIsStitcherModalOpen(false);
        setEditingStitcher(null);
        setPendingStitcherTargetModal(null);
        setEditingLedgerRow(null);
        setDeletingLedgerRow(null);
        setDeleteStitcherTarget(null);
        setCashbookModalType(null);
        setIsCashBookModalOpen(false);
        setDeletingCashbookEntry(null);
        setIsDatePdfModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isGiveModalOpen, isReceiveModalOpen, isReturnModalOpen, isStitcherModalOpen,
    editingLedgerRow, deletingLedgerRow, deleteStitcherTarget, cashbookModalType,
    isCashBookModalOpen, deletingCashbookEntry, isDatePdfModalOpen
  ]);

  // Distinct Article / Style No. options from Products, ArticlesMaster, Orders, and existing Stitching entries
  const articleOptions = useMemo(() => {
    const set = new Set<string>();
    products.forEach(p => {
      const label = (p.gloveName || '').trim();
      if (label) set.add(label);
    });
    articlesMaster.forEach(a => {
      const label = (a.articleName || '').trim();
      if (label) set.add(label);
    });
    orders.forEach(o => {
      if (o.article?.trim()) set.add(o.article.trim());
      o.items.forEach(item => {
        const label = (item.article || item.title || item.gloveType || '').trim();
        if (label) set.add(label);
      });
    });
    stitchingHistory.forEach(h => {
      if (h.article?.trim() && h.article.trim() !== 'General') set.add(h.article.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [products, articlesMaster, orders, stitchingHistory]);

  const sortedStitchers = useMemo(
    () => [...stitchers].sort((a, b) => {
      if ((a.isActive !== false) !== (b.isActive !== false)) {
        return a.isActive !== false ? -1 : 1;
      }
      return (a.name || '').localeCompare(b.name || '');
    }),
    [stitchers]
  );

  // Per-stitcher & per-article statistics computed strictly by stitcherId (ZERO cross-stitcher or cross-article mixing)
  const getStitcherPairStats = useMemo(() => {
    const issueOrderIdsInHistory = new Set(
      stitchingHistory.filter(h => h.type === 'ISSUE' && h.stitchingOrderId).map(h => h.stitchingOrderId)
    );
    const returnedByReceiveId: Record<string, number> = {};
    stitchingHistory.forEach(h => {
      if (h.type === 'RETURN' && h.linkedReceiveId) {
        returnedByReceiveId[h.linkedReceiveId] = (returnedByReceiveId[h.linkedReceiveId] || 0) + (Number(h.quantity) || 0);
      }
    });

    interface ArticleBucket {
      issue: number;
      receive: number;
      ret: number;
      netReceive: number;
      pending: number;
    }

    const statsByStitcher: Record<string, {
      totalIssued: number;
      totalReceived: number;
      totalReturned: number;
      netReceived: number;
      pendingBalance: number;
      byArticle: Record<string, ArticleBucket>;
      lastWorkDate?: string;
    }> = {};

    const ensureStitcher = (id: string) => {
      if (!statsByStitcher[id]) {
        statsByStitcher[id] = {
          totalIssued: 0,
          totalReceived: 0,
          totalReturned: 0,
          netReceived: 0,
          pendingBalance: 0,
          byArticle: {}
        };
      }
      return statsByStitcher[id];
    };

    const ensureArticle = (s: ReturnType<typeof ensureStitcher>, artKey: string) => {
      if (!s.byArticle[artKey]) {
        s.byArticle[artKey] = { issue: 0, receive: 0, ret: 0, netReceive: 0, pending: 0 };
      }
      return s.byArticle[artKey];
    };

    stitchingHistory.forEach(entry => {
      const s = ensureStitcher(entry.stitcherId);
      const artKey = normArticle(entry.article);
      const bucket = ensureArticle(s, artKey);
      const qty = Number(entry.quantity) || 0;
      if (entry.type === 'ISSUE') {
        s.totalIssued += qty;
        bucket.issue += qty;
      } else if (entry.type === 'RECEIVE') {
        s.totalReceived += qty;
        bucket.receive += qty;
      } else if (entry.type === 'RETURN') {
        s.totalReturned += qty;
        bucket.ret += qty;
      }
      if (!s.lastWorkDate || safeStringCompare(entry.date, s.lastWorkDate) > 0) {
        s.lastWorkDate = entry.date;
      }
    });

    // Legacy fallback: stitchingOrders that lack an ISSUE entry in stitchingHistory
    stitchingOrders.forEach(order => {
      if (!issueOrderIdsInHistory.has(order.id) && order.status !== 'Cancelled') {
        const s = ensureStitcher(order.stitcherId);
        const bucket = ensureArticle(s, normArticle(order.article));
        const qty = Number(order.qty) || 0;
        s.totalIssued += qty;
        bucket.issue += qty;
      }
    });

    Object.values(statsByStitcher).forEach(s => {
      s.netReceived = s.totalReceived;
      let totalPending = 0;
      Object.values(s.byArticle).forEach(b => {
        const netIssued = Math.max(0, b.issue - b.ret);
        b.netReceive = b.receive;
        // Net Gaya = Gaya - Wapsi; Baqaya = Net Gaya - Aayi (if Gaya <= 0, Pending = 0)
        b.pending = b.issue <= 0 ? 0 : Math.max(0, netIssued - b.receive);
        totalPending += b.pending;
      });
      s.pendingBalance = totalPending;
    });

    return { statsByStitcher, returnedByReceiveId };
  }, [stitchingHistory, stitchingOrders]);

  // Date-range filtered per-stitcher pair stats for Main Stitcher Roster (so Last 7 Days etc. recalculates Roster totals)
  const mainFilteredPairStats = useMemo(() => {
    if (mainDateFilter === 'All Time') return getStitcherPairStats;
    const issueOrderIdsInHistory = new Set(
      stitchingHistory.filter(h => h.type === 'ISSUE' && h.stitchingOrderId).map(h => h.stitchingOrderId)
    );
    const returnedByReceiveId: Record<string, number> = {};
    const statsByStitcher: Record<string, {
      totalIssued: number;
      totalReceived: number;
      totalReturned: number;
      netReceived: number;
      pendingBalance: number;
      byArticle: Record<string, { issue: number; receive: number; ret: number; netReceive: number; pending: number }>;
      lastWorkDate?: string;
    }> = {};

    const ensureStitcher = (id: string) => {
      if (!statsByStitcher[id]) {
        statsByStitcher[id] = {
          totalIssued: 0,
          totalReceived: 0,
          totalReturned: 0,
          netReceived: 0,
          pendingBalance: 0,
          byArticle: {}
        };
      }
      return statsByStitcher[id];
    };

    const ensureArticle = (s: ReturnType<typeof ensureStitcher>, artKey: string) => {
      if (!s.byArticle[artKey]) {
        s.byArticle[artKey] = { issue: 0, receive: 0, ret: 0, netReceive: 0, pending: 0 };
      }
      return s.byArticle[artKey];
    };

    stitchingHistory.forEach(entry => {
      if (!isStitchingDateInRange(entry.date, mainDateFilter, mainFromDate, mainToDate)) return;
      if (entry.type === 'RETURN' && entry.linkedReceiveId) {
        returnedByReceiveId[entry.linkedReceiveId] = (returnedByReceiveId[entry.linkedReceiveId] || 0) + (Number(entry.quantity) || 0);
      }
      const s = ensureStitcher(entry.stitcherId);
      const artKey = normArticle(entry.article);
      const bucket = ensureArticle(s, artKey);
      const qty = Number(entry.quantity) || 0;
      if (entry.type === 'ISSUE') {
        s.totalIssued += qty;
        bucket.issue += qty;
      } else if (entry.type === 'RECEIVE') {
        s.totalReceived += qty;
        bucket.receive += qty;
      } else if (entry.type === 'RETURN') {
        s.totalReturned += qty;
        bucket.ret += qty;
      }
      if (!s.lastWorkDate || safeStringCompare(entry.date, s.lastWorkDate) > 0) {
        s.lastWorkDate = entry.date;
      }
    });

    stitchingOrders.forEach(order => {
      if (
        !issueOrderIdsInHistory.has(order.id) &&
        order.status !== 'Cancelled' &&
        isStitchingDateInRange(order.issueDate, mainDateFilter, mainFromDate, mainToDate)
      ) {
        const s = ensureStitcher(order.stitcherId);
        const bucket = ensureArticle(s, normArticle(order.article));
        const qty = Number(order.qty) || 0;
        s.totalIssued += qty;
        bucket.issue += qty;
      }
    });

    Object.values(statsByStitcher).forEach(s => {
      s.netReceived = s.totalReceived;
      let totalPending = 0;
      Object.values(s.byArticle).forEach(b => {
        const netIssued = Math.max(0, b.issue - b.ret);
        b.netReceive = b.receive;
        b.pending = b.issue <= 0 ? 0 : Math.max(0, netIssued - b.receive);
        totalPending += b.pending;
      });
      s.pendingBalance = totalPending;
    });

    return { statsByStitcher, returnedByReceiveId };
  }, [stitchingHistory, stitchingOrders, mainDateFilter, mainFromDate, mainToDate, getStitcherPairStats]);

  const readyOrderIds = useMemo(() => {
    const ids = new Set<string>();
    cuttings.filter(cutting => cutting.status === 'Received').forEach(cutting => ids.add(cutting.orderId));
    cuttingTransactions.filter(tx => tx.type === 'RECEIVE' && tx.orderId).forEach(tx => ids.add(tx.orderId as string));
    orders.filter(order => order.status === 'Stock-Ready' || order.status === 'Completed').forEach(order => ids.add(order.id));
    return ids;
  }, [cuttings, cuttingTransactions, orders]);

  const readyOrders = useMemo(
    () => orders.filter(order => readyOrderIds.has(order.id)),
    [orders, readyOrderIds]
  );

  const orderRows = useMemo(() => stitchingOrders.filter(order => {
    const query = search.trim().toLowerCase();
    const matchesSearch = !query || [
      order.orderNo,
      order.article,
      order.stitcherName,
      order.customerName,
      order.issueDate,
      formatDate(order.issueDate),
      order.size || '',
      String(order.qty || ''),
      String(order.rate || '')
    ].some(value => value.toLowerCase().includes(query));
    const matchesStatus = statusFilter === 'all' || order.status === statusFilter;
    const matchesStitcher = stitcherFilter === 'all' || order.stitcherId === stitcherFilter;
    const matchesArticle = !articleFilter.trim() || order.article.toLowerCase().includes(articleFilter.trim().toLowerCase());
    const matchesDateFilter = isStitchingDateInRange(order.issueDate, orderDateFilter, fromDate, toDate);
    return matchesSearch && matchesStatus && matchesStitcher && matchesArticle && matchesDateFilter;
  }), [stitchingOrders, search, statusFilter, stitcherFilter, articleFilter, orderDateFilter, fromDate, toDate]);

  const selectedStitcher = stitchers.find(stitcher => stitcher.id === selectedStitcherId);
  const selectedStitcherOrders = stitchingOrders.filter(order => order.stitcherId === selectedStitcherId);
  const selectedStitcherHistory = useMemo(
    () => stitchingHistory.filter(entry => entry.stitcherId === selectedStitcherId),
    [stitchingHistory, selectedStitcherId]
  );

  const selectedStitcherDateFilteredHistory = useMemo(
    () => selectedStitcherHistory.filter(entry =>
      isStitchingDateInRange(entry.date, ledgerDateFilter, ledgerFromDate, ledgerToDate)
    ),
    [selectedStitcherHistory, ledgerDateFilter, ledgerFromDate, ledgerToDate]
  );

  const selectedStitcherStats = useMemo(() => {
    if (!selectedStitcherId) {
      return {
        totalIssued: 0,
        totalReceived: 0,
        totalReturned: 0,
        netReceived: 0,
        pendingBalance: 0,
        byArticle: {} as Record<string, { issue: number; receive: number; ret: number; netReceive: number; pending: number }>
      };
    }
    if (ledgerDateFilter === 'All Time') {
      return getStitcherPairStats.statsByStitcher[selectedStitcherId] || {
        totalIssued: 0,
        totalReceived: 0,
        totalReturned: 0,
        netReceived: 0,
        pendingBalance: 0,
        byArticle: {}
      };
    }
    let totalIssued = 0;
    let totalReceived = 0;
    let totalReturned = 0;
    const byArticle: Record<string, { issue: number; receive: number; ret: number; netReceive: number; pending: number }> = {};
    const issueOrderIdsInRange = new Set(
      selectedStitcherDateFilteredHistory.filter(h => h.type === 'ISSUE' && h.stitchingOrderId).map(h => h.stitchingOrderId)
    );
    selectedStitcherDateFilteredHistory.forEach(entry => {
      const artKey = normArticle(entry.article);
      if (!byArticle[artKey]) {
        byArticle[artKey] = { issue: 0, receive: 0, ret: 0, netReceive: 0, pending: 0 };
      }
      const qty = Number(entry.quantity) || 0;
      if (entry.type === 'ISSUE') {
        totalIssued += qty;
        byArticle[artKey].issue += qty;
      } else if (entry.type === 'RECEIVE') {
        totalReceived += qty;
        byArticle[artKey].receive += qty;
      } else if (entry.type === 'RETURN') {
        totalReturned += qty;
        byArticle[artKey].ret += qty;
      }
    });
    stitchingOrders.forEach(order => {
      if (
        order.stitcherId === selectedStitcherId &&
        !issueOrderIdsInRange.has(order.id) &&
        !stitchingHistory.some(h => h.type === 'ISSUE' && h.stitchingOrderId === order.id) &&
        order.status !== 'Cancelled' &&
        isStitchingDateInRange(order.issueDate, ledgerDateFilter, ledgerFromDate, ledgerToDate)
      ) {
        const artKey = normArticle(order.article);
        if (!byArticle[artKey]) {
          byArticle[artKey] = { issue: 0, receive: 0, ret: 0, netReceive: 0, pending: 0 };
        }
        const qty = Number(order.qty) || 0;
        totalIssued += qty;
        byArticle[artKey].issue += qty;
      }
    });
    const netReceived = totalReceived;
    let pendingBalance = 0;
    Object.values(byArticle).forEach(b => {
      const netIssued = Math.max(0, b.issue - b.ret);
      b.netReceive = b.receive;
      b.pending = b.issue <= 0 ? 0 : Math.max(0, netIssued - b.receive);
      pendingBalance += b.pending;
    });
    return { totalIssued, totalReceived, totalReturned, netReceived, pendingBalance, byArticle };
  }, [selectedStitcherId, ledgerDateFilter, ledgerFromDate, ledgerToDate, selectedStitcherDateFilteredHistory, getStitcherPairStats, stitchingOrders, stitchingHistory]);

  const ledgerRows = useMemo(() => {
    const rows: Omit<StitcherLedgerRow, 'balance'>[] = selectedStitcherDateFilteredHistory.map(entry => {
      const qty = Number(entry.quantity) || 0;
      const rate = Number(entry.rate) || 0;
      const amount = Number(entry.amount) || (qty * rate);
      const order = entry.stitchingOrderId
        ? stitchingOrders.find(item => item.id === entry.stitchingOrderId)
        : undefined;
      const resolvedSize = entry.size ||
        (order && (order.sizes.small || order.sizes.medium || order.sizes.large || order.sizes.xl)
          ? `S:${order.sizes.small} M:${order.sizes.medium} L:${order.sizes.large} XL:${order.sizes.xl}`
          : '-');
      const artBucket = selectedStitcherStats.byArticle[normArticle(entry.article)];
      const articlePending = artBucket ? artBucket.pending : 0;
      const articleHasIssue = Boolean(artBucket && artBucket.issue > 0);
      return {
        id: entry.id,
        groupId: entry.groupId,
        date: entry.date,
        stitcherName: entry.stitcherName || selectedStitcher?.name || '-',
        orderNo: entry.orderNo || 'Direct / Stock',
        description: entry.type === 'ISSUE'
          ? `Give Stitching${entry.orderNo && entry.orderNo !== 'Direct / Stock' ? ` · ${entry.orderNo}` : ''}`
          : entry.type === 'RECEIVE'
            ? `Receive Stitching${entry.orderNo && entry.orderNo !== 'Direct / Stock' ? ` · ${entry.orderNo}` : ''}`
            : entry.type === 'RETURN'
              ? `Return Stitching (${entry.returnReason || 'Damage'})`
              : `${entry.remarks || 'Status updated'}`,
        article: entry.article || '-',
        size: resolvedSize || '-',
        issueQty: entry.type === 'ISSUE' ? qty : 0,
        receiveQty: entry.type === 'RECEIVE' ? qty : 0,
        returnQty: entry.type === 'RETURN' ? qty : 0,
        rate,
        amount,
        debit: entry.type === 'RECEIVE' ? amount : 0,
        credit: entry.type === 'RETURN' ? amount : 0,
        articlePending,
        articleHasIssue,
        customerName: entry.customerName || 'Direct / Stock',
        returnReason: entry.returnReason,
        linkedReceiveId: entry.linkedReceiveId,
        remarks: entry.remarks,
        type: entry.type === 'ISSUE'
          ? 'issue' as const
          : entry.type === 'RECEIVE'
            ? 'receiving' as const
            : entry.type === 'RETURN'
              ? 'return' as const
              : 'status' as const
      };
    }).sort((a, b) => safeStringCompare(a.date, b.date) || safeStringCompare(a.id, b.id));

    return rows.map(row => ({ ...row, balance: row.articlePending }));
  }, [selectedStitcherDateFilteredHistory, stitchingOrders, selectedStitcher, selectedStitcherStats]);

  // Map every Return row strictly to its parent Receive row (or same-article Issue row if no Receive exists)
  const { returnsByParentReceiveId } = useMemo(() => {
    const recRows = ledgerRows.filter(r => r.type === 'receiving');
    const issueRows = ledgerRows.filter(r => r.type === 'issue');
    const recById = new Map<string, StitcherLedgerRow>(recRows.map(r => [r.id, r]));
    const childrenMap = new Map<string, StitcherLedgerRow[]>();

    ledgerRows
      .filter(r => r.type === 'return')
      .forEach(ret => {
        let parent: StitcherLedgerRow | undefined = ret.linkedReceiveId ? recById.get(ret.linkedReceiveId) : undefined;
        if (!parent) {
          const retArt = normArticle(ret.article);
          const retSz = (ret.size || '').trim().toLowerCase();
          const sameArtRecs = recRows.filter(r => normArticle(r.article) === retArt);
          const matchingSizeOnOrBefore = sameArtRecs.filter(r =>
            (!retSz || retSz === '-' || (r.size || '').trim().toLowerCase() === retSz) &&
            safeStringCompare(r.date, ret.date) <= 0
          );
          const matchingArtOnOrBefore = sameArtRecs.filter(r => safeStringCompare(r.date, ret.date) <= 0);
          parent = matchingSizeOnOrBefore.at(-1) || matchingArtOnOrBefore.at(-1) || sameArtRecs.at(-1);
          if (!parent) {
            const sameArtIssues = issueRows.filter(r => normArticle(r.article) === retArt);
            parent = sameArtIssues.at(-1) || recRows.at(-1) || issueRows.at(-1);
          }
        }
        if (parent) {
          const existing = childrenMap.get(parent.id) || [];
          existing.push(ret);
          childrenMap.set(parent.id, existing);
        }
      });

    return { returnsByParentReceiveId: childrenMap };
  }, [ledgerRows]);

  const ledgerRowMatchesSearch = (row: StitcherLedgerRow, q: string) => {
    if (!q) return true;
    const attachedReturns = returnsByParentReceiveId.get(row.id) || [];
    const qtyVal = row.issueQty || row.receiveQty || 0;
    return (
      row.date.toLowerCase().includes(q) ||
      formatDate(row.date).toLowerCase().includes(q) ||
      row.customerName.toLowerCase().includes(q) ||
      row.article.toLowerCase().includes(q) ||
      row.size.toLowerCase().includes(q) ||
      String(qtyVal).includes(q) ||
      String(row.rate || '').includes(q) ||
      String(row.amount || '').includes(q) ||
      (row.remarks || '').toLowerCase().includes(q) ||
      row.orderNo.toLowerCase().includes(q) ||
      row.stitcherName.toLowerCase().includes(q) ||
      attachedReturns.some(ret =>
        (ret.returnReason || '').toLowerCase().includes(q) ||
        ret.article.toLowerCase().includes(q) ||
        String(ret.returnQty).includes(q) ||
        String(ret.rate || '').includes(q)
      )
    );
  };

  // Return entries NEVER show as separate standalone rows; they render inside their parent Receive row
  const filteredLedgerRows = useMemo(() => {
    const q = ledgerSearch.trim().toLowerCase();
    return ledgerRows.filter(row => {
      if (row.type === 'return') return false;
      const modeMatches =
        historyViewMode === 'ALL'
          ? true
          : historyViewMode === 'ISSUE'
            ? row.type === 'issue'
            : row.type === 'receiving';
      return modeMatches && ledgerRowMatchesSearch(row, q);
    });
  }, [ledgerRows, historyViewMode, ledgerSearch, returnsByParentReceiveId]);

  // Ledger stats respecting BOTH ledgerDateFilter and ledgerSearch
  const ledgerDisplayStats = useMemo(() => {
    const q = ledgerSearch.trim().toLowerCase();
    if (!q) return selectedStitcherStats;

    const matchingBaseRows = ledgerRows.filter(row => row.type !== 'return' && ledgerRowMatchesSearch(row, q));
    let totalIssued = 0;
    let totalReceived = 0;
    let totalReturned = 0;
    const byArticle: Record<string, { issue: number; receive: number; ret: number; netReceive: number; pending: number }> = {};

    matchingBaseRows.forEach(row => {
      const artKey = normArticle(row.article);
      if (!byArticle[artKey]) {
        byArticle[artKey] = { issue: 0, receive: 0, ret: 0, netReceive: 0, pending: 0 };
      }
      if (row.type === 'issue') {
        totalIssued += row.issueQty;
        byArticle[artKey].issue += row.issueQty;
      } else if (row.type === 'receiving') {
        totalReceived += row.receiveQty;
        byArticle[artKey].receive += row.receiveQty;
      }
      const attached = returnsByParentReceiveId.get(row.id) || [];
      attached.forEach(ret => {
        totalReturned += ret.returnQty;
        byArticle[artKey].ret += ret.returnQty;
      });
    });

    const netReceived = totalReceived;
    let pendingBalance = 0;
    Object.values(byArticle).forEach(b => {
      const netIssued = Math.max(0, b.issue - b.ret);
      b.netReceive = b.receive;
      b.pending = b.issue <= 0 ? 0 : Math.max(0, netIssued - b.receive);
      pendingBalance += b.pending;
    });

    return { totalIssued, totalReceived, totalReturned, netReceived, pendingBalance, byArticle };
  }, [ledgerSearch, selectedStitcherStats, ledgerRows, returnsByParentReceiveId]);

  const metrics = useMemo(() => ({
    total: stitchingOrders.length,
    pending: stitchingOrders.filter(order => order.status === 'Pending' || order.status === 'In Progress').length,
    completedToday: stitchingOrders.filter(order => (order.status === 'Completed' || order.status === 'Received') && order.updatedAt?.slice(0, 10) === today()).length,
    activeStitchers: stitchers.filter(stitcher => stitcher.isActive).length
  }), [stitchingOrders, stitchers]);

  const resolveArticleField = (selected: string, custom: string) => {
    if (selected === '__CUSTOM__') return custom.trim() || 'General';
    return selected.trim() || 'General';
  };

  // Warning check for Receive Stitching when Selected Stitcher + Article has Issue = 0
  const receiveArticleHasNoIssue = useMemo(() => {
    if (!receiveForm.stitcherId) return false;
    const art = resolveArticleField(receiveForm.article, receiveForm.customArticle);
    const sStats = getStitcherPairStats.statsByStitcher[receiveForm.stitcherId];
    const bucket = sStats?.byArticle[normArticle(art)];
    return !bucket || bucket.issue <= 0;
  }, [receiveForm.stitcherId, receiveForm.article, receiveForm.customArticle, getStitcherPairStats]);

  // Open Give Stitching Modal
  const openGiveModal = (preselectStitcherId?: string, preselectOrderId?: string) => {
    const defaultStitcherId = preselectStitcherId || selectedStitcherId || sortedStitchers.find(s => s.isActive !== false)?.id || sortedStitchers[0]?.id || '';
    const order = preselectOrderId ? orders.find(o => o.id === preselectOrderId) : undefined;
    const item = order?.items[0];
    setGiveForm({
      stitcherId: defaultStitcherId,
      issueDate: today(),
      orderId: order?.id || '',
      article: item?.article || item?.title || item?.gloveType || '',
      customArticle: '',
      remarks: ''
    });
    setGiveSizeRows([{
      id: newSizeRow().id,
      size: item?.size || '',
      qty: item?.totalPairs || item?.qty ? String(item.totalPairs || item.qty) : '',
      rate: ''
    }]);
    setIsGiveModalOpen(true);
  };

  // Open Receive Stitching Modal
  const openReceiveModal = (preselectStitcherId?: string) => {
    const defaultStitcherId = preselectStitcherId || selectedStitcherId || sortedStitchers.find(s => s.isActive !== false)?.id || sortedStitchers[0]?.id || '';
    const availableOrder = defaultStitcherId
      ? stitchingOrders.find(order =>
        order.stitcherId === defaultStitcherId &&
        order.status !== 'Cancelled' &&
        (order.receivedQuantity || 0) + (order.lossQuantity || 0) < order.qty
      )
      : undefined;
    setReceiveForm({
      stitcherId: defaultStitcherId,
      stitchingOrderId: availableOrder?.id || '',
      date: today(),
      article: availableOrder?.article || '',
      customArticle: '',
      lossQuantity: '',
      remarks: ''
    });
    setReceiveSizeRows([{
      id: newSizeRow().id,
      size: availableOrder?.size || '',
      qty: '',
      rate: ''
    }]);
    setIsReceiveModalOpen(true);
  };

  // Open Return Stitching Modal
  const openReturnModal = (preselectStitcherId?: string) => {
    const defaultStitcherId = preselectStitcherId || selectedStitcherId || sortedStitchers.find(s => s.isActive !== false)?.id || sortedStitchers[0]?.id || '';
    const stitcherReceives = stitchingHistory
      .filter(h => h.type === 'RECEIVE' && h.stitcherId === defaultStitcherId)
      .sort((a, b) => safeStringCompare(b.date, a.date));
    const firstWithAvail = stitcherReceives.find(r => {
      const returned = getStitcherPairStats.returnedByReceiveId[r.id] || 0;
      return (Number(r.quantity) || 0) - returned > 0;
    }) || stitcherReceives[0];

    setReturnForm({
      stitcherId: defaultStitcherId,
      linkedReceiveId: firstWithAvail?.id || '',
      date: today(),
      article: firstWithAvail?.article || '',
      customArticle: '',
      returnReason: 'Damage',
      remarks: ''
    });
    setReturnSizeRows([{
      id: newSizeRow().id,
      size: firstWithAvail?.size || '',
      qty: '',
      rate: ''
    }]);
    setIsReturnModalOpen(true);
  };

  useEffect(() => {
    const openStitchingOrder = () => {
      openGiveModal();
    };
    window.addEventListener('factory:open-stitching-order', openStitchingOrder);
    return () => window.removeEventListener('factory:open-stitching-order', openStitchingOrder);
  }, [sortedStitchers, selectedStitcherId]);

  const handleSaveGiveStitching = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitBusyRef.current || saving || isSaveLocked) return;
    if (!giveForm.stitcherId) {
      showToast('Select a stitcher.', 'error');
      return;
    }
    if (!giveForm.issueDate) {
      showToast('Select an issue date.', 'error');
      return;
    }
    const validRows = giveSizeRows.filter(r => numberValue(r.qty) > 0);
    if (validRows.length === 0) {
      showToast('Enter quantity greater than zero in at least one size row.', 'error');
      return;
    }
    const stitcher = stitchers.find(person => person.id === giveForm.stitcherId);
    if (!stitcher) {
      showToast('The selected stitcher could not be found.', 'error');
      return;
    }

    const selectedCustomerOrder = giveForm.orderId ? orders.find(o => o.id === giveForm.orderId) : undefined;
    const resolvedArticle = resolveArticleField(giveForm.article, giveForm.customArticle);
    const groupId = `sg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    submitBusyRef.current = true;
    await runSaveWithLock(async () => {
      setSaving(true);
      try {
        let totalPairsSaved = 0;
        for (const row of validRows) {
          const qty = numberValue(row.qty);
          const rate = row.rate.trim() === '' ? 0 : Math.max(0, numberValue(row.rate));
          const resolvedSize = row.size.trim();
          const szLow = resolvedSize.toLowerCase();
          await createStitchingOrder({
            groupId,
            orderId: selectedCustomerOrder?.id || '',
            orderNo: selectedCustomerOrder?.orderNo || 'Direct / Stock',
            orderItemId: selectedCustomerOrder?.items[0]?.id || '',
            article: resolvedArticle,
            customerName: selectedCustomerOrder?.customerName || 'Direct / Stock',
            stitcherId: stitcher.id,
            stitcherName: stitcher.name,
            stitcherPhone: stitcher.phone,
            size: resolvedSize,
            qty,
            sizes: {
              small: szLow === 's' || szLow === 'small' ? qty : 0,
              medium: szLow === 'm' || szLow === 'medium' ? qty : 0,
              large: szLow === 'l' || szLow === 'large' ? qty : 0,
              xl: szLow === 'xl' ? qty : 0
            },
            issueDate: giveForm.issueDate,
            dueDate: selectedCustomerOrder?.deliveryDate || '',
            rate,
            totalAmount: qty * rate,
            advancePaid: 0,
            remainingBalance: qty * rate,
            status: 'Pending',
            remarks: giveForm.remarks.trim()
          });
          totalPairsSaved += qty;
        }
        setIsGiveModalOpen(false);
        showToast(`Give Stitching saved: ${totalPairsSaved.toLocaleString()} pairs (${validRows.length} ${validRows.length === 1 ? 'row' : 'size rows'}).`);
      } catch (error) {
        console.error('Unable to save Give Stitching:', error);
        showToast(error instanceof Error ? error.message : 'Unable to save Give Stitching entry.', 'error');
      } finally {
        setSaving(false);
        submitBusyRef.current = false;
      }
    });
  };

  const executeReceiveStitching = async (
    validRows: SizeTableRow[],
    resolvedArticle: string,
    allowDuplicate: boolean
  ) => {
    const groupId = `sr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    submitBusyRef.current = true;
    await runSaveWithLock(async () => {
      setSaving(true);
      try {
        let totalPairsReceived = 0;
        for (let idx = 0; idx < validRows.length; idx++) {
          const row = validRows[idx];
          const qty = numberValue(row.qty);
          const rate = row.rate.trim() === '' ? 0 : Math.max(0, numberValue(row.rate));
          await receiveStitchingOrder({
            groupId,
            stitchingOrderId: receiveForm.stitchingOrderId || undefined,
            stitcherId: receiveForm.stitcherId,
            article: resolvedArticle,
            size: row.size.trim(),
            date: receiveForm.date,
            receivedQuantity: qty,
            lossQuantity: idx === 0 ? numberValue(receiveForm.lossQuantity) : 0,
            rate,
            remarks: receiveForm.remarks.trim(),
            allowDuplicate
          });
          totalPairsReceived += qty;
        }
        setIsReceiveModalOpen(false);
        showToast(`Receive Stitching saved: ${totalPairsReceived.toLocaleString()} pairs.`);
      } catch (error) {
        console.error('Unable to save Receive Stitching:', error);
        showToast(error instanceof Error ? error.message : 'Unable to save Receive Stitching entry.', 'error');
      } finally {
        setSaving(false);
        submitBusyRef.current = false;
      }
    });
  };

  const handleSaveReceiveStitching = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitBusyRef.current || saving || isSaveLocked) return;
    if (!receiveForm.stitcherId) {
      showToast('Select a stitcher.', 'error');
      return;
    }
    if (!receiveForm.date) {
      showToast('Select a receive date.', 'error');
      return;
    }
    const validRows = receiveSizeRows.filter(r => numberValue(r.qty) > 0);
    if (validRows.length === 0) {
      showToast('Enter received quantity greater than zero in at least one size row.', 'error');
      return;
    }

    const resolvedArticle = resolveArticleField(receiveForm.article, receiveForm.customArticle);
    const norm = (v?: string) => (v || '').trim().toLowerCase();
    const normSz = (v?: string) => (v || '').trim().replace(/^size\s+/i, '').toLowerCase() || 'standard';
    const cleanDate = (receiveForm.date || '').slice(0, 10);

    const matchedDupRow = validRows.find(row => {
      const qty = numberValue(row.qty);
      const sz = normSz(row.size);
      return (stitchingHistory || []).some(h =>
        !(h as any).isDeleted &&
        h.type === 'RECEIVE' &&
        h.stitcherId === receiveForm.stitcherId &&
        (h.date || '').slice(0, 10) === cleanDate &&
        norm(h.article) === norm(resolvedArticle) &&
        normSz(h.size) === sz &&
        Math.abs(Math.abs(Number(h.quantity) || 0) - qty) < 0.01
      );
    });

    if (matchedDupRow) {
      const stitcherName = stitchers.find(s => s.id === receiveForm.stitcherId)?.name || 'Stitcher';
      setDuplicateReceiveConfirm({
        message: buildSameEntryMessage({
          date: receiveForm.date,
          actor: stitcherName,
          article: resolvedArticle,
          size: matchedDupRow.size.trim() || 'Standard',
          qty: numberValue(matchedDupRow.qty)
        }),
        onConfirmAdd: async () => {
          await executeReceiveStitching(validRows, resolvedArticle, true);
        }
      });
      return;
    }

    await executeReceiveStitching(validRows, resolvedArticle, false);
  };

  const handleSaveReturnStitching = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitBusyRef.current || saving || isSaveLocked) return;
    if (!returnForm.stitcherId) {
      showToast('Select a stitcher.', 'error');
      return;
    }
    if (!returnForm.date) {
      showToast('Select a return date.', 'error');
      return;
    }
    const validRows = returnSizeRows.filter(r => numberValue(r.qty) > 0);
    if (validRows.length === 0) {
      showToast('Enter return quantity greater than zero in at least one size row.', 'error');
      return;
    }

    const totalReturnQty = validRows.reduce((s, r) => s + numberValue(r.qty), 0);
    if (selectedReturnReceiveAvailable !== undefined && totalReturnQty > selectedReturnReceiveAvailable) {
      showToast(`Cannot return ${totalReturnQty} pairs. Only ${selectedReturnReceiveAvailable} pairs available on this Receive entry.`, 'error');
      return;
    }

    const resolvedArticle = resolveArticleField(returnForm.article, returnForm.customArticle);
    const groupId = `sret-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    submitBusyRef.current = true;
    await runSaveWithLock(async () => {
      setSaving(true);
      try {
        for (const row of validRows) {
          const qty = numberValue(row.qty);
          const rate = row.rate.trim() === '' ? 0 : Math.max(0, numberValue(row.rate));
          await returnStitchingOrder({
            groupId,
            stitcherId: returnForm.stitcherId,
            linkedReceiveId: returnForm.linkedReceiveId || undefined,
            date: returnForm.date,
            quantity: qty,
            rate,
            article: resolvedArticle,
            size: row.size.trim(),
            returnReason: returnForm.returnReason,
            remarks: returnForm.remarks.trim()
          });
        }
        setIsReturnModalOpen(false);
        showToast(`Return Stitching saved: -${totalReturnQty.toLocaleString()} pairs.`);
      } catch (error) {
        console.error('Unable to save Return Stitching:', error);
        showToast(error instanceof Error ? error.message : 'Unable to save Return Stitching entry.', 'error');
      } finally {
        setSaving(false);
        submitBusyRef.current = false;
      }
    });
  };

  const handleAddStitcher = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitBusyRef.current || saving || isSaveLocked) return;
    if (!stitcherForm.name.trim()) {
      showToast('Enter a stitcher name.', 'error');
      return;
    }
    submitBusyRef.current = true;
    await runSaveWithLock(async () => {
      setSaving(true);
      try {
        if (editingStitcher) {
          await updateStitcher(editingStitcher.id, {
            name: stitcherForm.name,
            phone: stitcherForm.phone,
            city: stitcherForm.city,
            perPairRate: numberValue(stitcherForm.perPairRate),
            stitcherType: stitcherForm.stitcherType,
            isActive: stitcherForm.isActive
          });
          showToast('Stitcher updated successfully.');
        } else {
          const stitcher = await addStitcher({
            name: stitcherForm.name,
            phone: stitcherForm.phone,
            city: stitcherForm.city,
            perPairRate: numberValue(stitcherForm.perPairRate),
            stitcherType: stitcherForm.stitcherType,
            isActive: stitcherForm.isActive
          });
          if (pendingStitcherTargetModal === 'give' || isGiveModalOpen) {
            setGiveForm(current => ({ ...current, stitcherId: stitcher.id }));
          }
          if (pendingStitcherTargetModal === 'receive' || isReceiveModalOpen) {
            setReceiveForm(current => ({ ...current, stitcherId: stitcher.id, stitchingOrderId: '' }));
          }
          if (pendingStitcherTargetModal === 'return' || isReturnModalOpen) {
            setReturnForm(current => ({ ...current, stitcherId: stitcher.id, linkedReceiveId: '' }));
          }
          showToast('Stitcher added successfully.');
        }
        setEditingStitcher(null);
        setPendingStitcherTargetModal(null);
        setStitcherForm({ name: '', phone: '', city: '', perPairRate: '', stitcherType: stitcherCategory, isActive: true });
        setIsStitcherModalOpen(false);
      } catch (error) {
        console.error('Unable to save stitcher:', error);
        showToast(error instanceof Error ? error.message : 'Unable to save stitcher.', 'error');
      } finally {
        setSaving(false);
        submitBusyRef.current = false;
      }
    });
  };

  const openStitcherEditor = (stitcher?: Stitcher, targetModal?: 'give' | 'receive' | 'return') => {
    setEditingStitcher(stitcher || null);
    setPendingStitcherTargetModal(targetModal || null);
    setStitcherForm({
      name: stitcher?.name || '',
      phone: stitcher?.phone || '',
      city: stitcher?.city || '',
      perPairRate: String(stitcher?.perPairRate || ''),
      stitcherType: stitcher?.stitcherType === 'outside_contractor' ? 'stitching_maker' : stitcher?.stitcherType || stitcherCategory,
      isActive: stitcher?.isActive !== false
    });
    setIsStitcherModalOpen(true);
  };

  const handleDeleteStitcher = async (reason?: string) => {
    if (!deleteStitcherTarget) return;
    await deleteStitcher(deleteStitcherTarget.id, { reason });
    if (selectedStitcherId === deleteStitcherTarget.id) {
      setSelectedStitcherId(null);
      setIsSummaryViewOpen(false);
    }
    setDeleteStitcherTarget(null);
    showToast('Stitcher deleted & moved to Recycle Bin.');
  };

  const toggleStitcherActive = async (stitcher: Stitcher) => {
    try {
      await updateStitcher(stitcher.id, {
        name: stitcher.name,
        phone: stitcher.phone,
        city: stitcher.city,
        perPairRate: stitcher.perPairRate,
        stitcherType: stitcher.stitcherType,
        isActive: stitcher.isActive === false
      });
      showToast(`${stitcher.name} marked ${stitcher.isActive === false ? 'active' : 'inactive'}.`);
    } catch (error) {
      console.error('Unable to update stitcher status:', error);
      showToast(error instanceof Error ? error.message : 'Unable to update stitcher status.', 'error');
    }
  };

  const openLedgerRowEditor = (row: StitcherLedgerRow) => {
    const historyEntry = stitchingHistory.find(entry => entry.id === row.id);
    if (!historyEntry || historyEntry.type === 'STATUS') {
      showToast('Status audit entries cannot be edited; change the order status instead.', 'error');
      return;
    }
    setLedgerEditForm({
      date: toPlainDateYMD(row.date) || getTodayKarachiDate(),
      quantity: historyEntry?.quantity ? String(historyEntry.quantity) : '',
      rate: historyEntry?.rate ? String(historyEntry.rate) : '',
      article: historyEntry?.article || (row.article === '-' ? '' : row.article),
      size: historyEntry?.size || (row.size === '-' ? '' : row.size),
      returnReason: historyEntry?.returnReason || 'Damage',
      remarks: historyEntry?.remarks || ''
    });
    setEditingLedgerRow(row);
  };

  const handleSaveLedgerEdit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitBusyRef.current || saving || isSaveLocked || !editingLedgerRow) return;
    submitBusyRef.current = true;
    await runSaveWithLock(async () => {
      setSaving(true);
      try {
        const historyEntry = stitchingHistory.find(entry => entry.id === editingLedgerRow.id);
        if (historyEntry) {
          await updateStitchingHistoryEntry(historyEntry.id, {
            date: ledgerEditForm.date,
            quantity: numberValue(ledgerEditForm.quantity),
            rate: ledgerEditForm.rate.trim() === '' ? 0 : Math.max(0, numberValue(ledgerEditForm.rate)),
            article: ledgerEditForm.article.trim() || 'General',
            size: ledgerEditForm.size.trim(),
            returnReason: historyEntry.type === 'RETURN' ? ledgerEditForm.returnReason : undefined,
            remarks: ledgerEditForm.remarks
          });
        } else {
          throw new Error('The selected ledger entry could not be found.');
        }
        setEditingLedgerRow(null);
        showToast('Stitching ledger entry updated.');
      } catch (error) {
        console.error('Unable to update stitching ledger entry:', error);
        showToast(error instanceof Error ? error.message : 'Unable to update ledger entry.', 'error');
      } finally {
        setSaving(false);
        submitBusyRef.current = false;
      }
    });
  };

  const handleDeleteLedgerRow = async (reason?: string) => {
    if (!deletingLedgerRow) return;
    const rowId = deletingLedgerRow.id;
    await deleteStitchingHistoryEntry(rowId, { reason });
    setSelectedLedgerIds(prev => prev.filter(id => id !== rowId));
    setSelectedSummaryIds(prev => prev.filter(id => id !== rowId));
    setDeletingLedgerRow(null);
    showToast('Entry deleted & moved to Recycle Bin.');
  };

  // Bulk Delete Handlers (Main Stitchers, Stitching Orders, Ledger Entries, Summary Entries, Cash Book)
  const handleBulkDeleteMainStitchers = async (reason?: string) => {
    const visibleIds = new Set(filteredStitchers.map(s => s.id));
    const targetIds = selectedMainStitcherIds.filter(id => visibleIds.has(id));
    if (targetIds.length === 0) return;
    for (const id of targetIds) {
      await deleteStitcher(id, { reason });
    }
    setSelectedMainStitcherIds([]);
    setIsBulkMainStitcherDeleteOpen(false);
    showToast(`${targetIds.length} stitcher(s) deleted & moved to Recycle Bin.`);
  };

  const handleBulkDeleteOrders = async (reason?: string) => {
    const activeOrders = view === 'ready' ? orderRows.filter(row => readyOrderIds.has(row.orderId)) : orderRows;
    const visibleOrderIds = new Set(activeOrders.map(o => o.id));
    const targetOrderIds = selectedOrderIds.filter(id => visibleOrderIds.has(id));
    if (targetOrderIds.length === 0) return;
    const idsToDelete: string[] = [];
    targetOrderIds.forEach(orderId => {
      const issueEntry = stitchingHistory.find(h => h.type === 'ISSUE' && h.stitchingOrderId === orderId);
      idsToDelete.push(issueEntry ? issueEntry.id : orderId);
    });
    await bulkDeleteStitchingHistoryEntries(idsToDelete, { reason });
    setSelectedOrderIds([]);
    setIsBulkOrderDeleteOpen(false);
    showToast(`${targetOrderIds.length} stitching order(s) deleted & moved to Recycle Bin.`);
  };

  const handleBulkDeleteLedgerEntries = async (reason?: string) => {
    const visibleIds = new Set(filteredLedgerRows.map(r => r.id));
    const targetIds = selectedLedgerIds.filter(id => visibleIds.has(id));
    if (targetIds.length === 0) return;
    const deletedCount = await bulkDeleteStitchingHistoryEntries(targetIds, { reason });
    setSelectedLedgerIds([]);
    setIsBulkLedgerDeleteOpen(false);
    showToast(`${deletedCount || targetIds.length} selected entry/entries deleted & totals recalculated.`);
  };

  const handleBulkDeleteSummaryEntries = async (reason?: string) => {
    const visibleIds = new Set(combinedSummaryData.rows.map(r => r.id));
    const selectedRowIds = selectedSummaryIds.filter(id => visibleIds.has(id));
    if (selectedRowIds.length === 0) return;
    const idsToDelete = new Set<string>();
    combinedSummaryData.rows.forEach(r => {
      if (!selectedRowIds.includes(r.id)) return;
      if (r.type === 'RETURN') {
        r.attachedReturns.forEach(ret => idsToDelete.add(ret.id));
      } else {
        idsToDelete.add(r.id);
      }
    });
    const deletedCount = await bulkDeleteStitchingHistoryEntries(Array.from(idsToDelete), { reason });
    setSelectedSummaryIds([]);
    setIsBulkSummaryDeleteOpen(false);
    showToast(`${deletedCount || selectedRowIds.length} selected entry/entries deleted & summary recalculated.`);
  };

  // Per-Stitcher Cash In / Cash Out / Cash Book handlers (Strictly for the active Stitcher inside Ledger)
  const openCashbookModal = (type: 'cash_in' | 'cash_out', stitcherId: string) => {
    setCashbookForm({
      date: today(),
      stitcherId,
      amount: '',
      note: '',
      paymentMethod: 'Cash'
    });
    setCashbookModalType(type);
  };

  const openCashBookModal = () => {
    setCashBookSearch('');
    setCashBookDateFilter('All Time');
    setCashBookFromDate('');
    setCashBookToDate('');
    setIsCashBookModalOpen(true);
  };

  const handleSaveCashbookEntry = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!cashbookModalType || submitBusyRef.current || saving || isSaveLocked) return;
    const targetStitcher = stitchers.find(s => s.id === cashbookForm.stitcherId) || selectedStitcher;
    if (!targetStitcher) {
      showToast('Select a stitcher.', 'error');
      return;
    }
    if (!cashbookForm.date) {
      showToast('Select a date.', 'error');
      return;
    }
    const amt = Number(cashbookForm.amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      showToast('Enter an amount greater than zero.', 'error');
      return;
    }
    if (!db) {
      showToast('Database connection is unavailable.', 'error');
      return;
    }

    const entryId = `stcb-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const payload: StitchingCashbookEntry = {
      id: entryId,
      companyId: activeCompanyId || 'company-a',
      stitcherId: targetStitcher.id,
      stitcherName: targetStitcher.name,
      type: cashbookModalType,
      date: cashbookForm.date,
      amount: amt,
      paymentMethod: cashbookForm.paymentMethod || 'Cash',
      note: cashbookForm.note.trim(),
      createdAt: new Date().toISOString()
    };

    submitBusyRef.current = true;
    await runSaveWithLock(async () => {
      setSaving(true);
      try {
        await setDoc(doc(db!, 'stitching_cashbook', entryId), payload);
        setCashbookEntries(prev => {
          const next = [...prev.filter(e => e.id !== entryId), payload];
          next.sort((a, b) => safeStringCompare(a.date, b.date) || safeStringCompare(a.createdAt, b.createdAt) || safeStringCompare(a.id, b.id));
          return next;
        });
        const savedType = cashbookModalType;
        setCashbookModalType(null);
        showToast(savedType === 'cash_in' ? 'Cash In added' : 'Cash Out added');
      } catch (err) {
        console.error('Unable to save stitching cashbook entry (collection: stitching_cashbook):', err);
        showToast(err instanceof Error ? err.message : 'Unable to save cash entry.', 'error');
      } finally {
        setSaving(false);
        submitBusyRef.current = false;
      }
    });
  };

  const handleDeleteSingleCashbookEntry = async (reason?: string) => {
    if (!deletingCashbookEntry || !db) return;
    const target = deletingCashbookEntry;
    try {
      await archiveToRecycleBin({
        whatWasDeleted: `Stitching ${target.type === 'cash_in' ? 'Cash In' : 'Cash Out'}: Rs. ${target.amount.toLocaleString()} (${target.stitcherName})`,
        module: 'Stitching Management',
        itemType: 'stitching_cashbook',
        deletedBy: 'Admin',
        reason,
        originalData: target
      }).catch(err => console.error('Recycle bin archive warning (stitching cashbook):', err));
      await deleteDoc(doc(db, 'stitching_cashbook', target.id));
      setCashbookEntries(prev => prev.filter(e => e.id !== target.id));
      setDeletingCashbookEntry(null);
      showToast('Cash entry deleted & balance updated.');
    } catch (err) {
      console.error('Unable to delete stitching cashbook entry (collection: stitching_cashbook):', err);
      showToast(err instanceof Error ? err.message : 'Unable to delete cash entry.', 'error');
    }
  };

  const activeStitcherCashbookData = useMemo(() => {
    if (!selectedStitcherId) {
      return { rows: [] as Array<StitchingCashbookEntry & { runningBalance: number }>, totalIn: 0, totalOut: 0, balance: 0 };
    }
    const q = cashBookSearch.trim().toLowerCase();
    const filtered = cashbookEntries.filter(entry => {
      if (entry.stitcherId !== selectedStitcherId) return false;
      if (!isStitchingDateInRange(entry.date, cashBookDateFilter, cashBookFromDate, cashBookToDate)) return false;
      if (!q) return true;
      const typeLabel = entry.type === 'cash_in' ? 'cash in' : 'cash out';
      return [
        entry.date,
        formatDate(entry.date),
        typeLabel,
        String(entry.amount),
        entry.paymentMethod || '',
        entry.note || ''
      ].some(val => val.toLowerCase().includes(q));
    });

    let running = 0;
    let totalIn = 0;
    let totalOut = 0;
    const rows = filtered.map(entry => {
      if (entry.type === 'cash_in') {
        totalIn += entry.amount;
        running += entry.amount;
      } else {
        totalOut += entry.amount;
        running -= entry.amount;
      }
      return { ...entry, runningBalance: running };
    });

    return {
      rows,
      totalIn,
      totalOut,
      balance: totalIn - totalOut
    };
  }, [cashbookEntries, selectedStitcherId, cashBookSearch, cashBookDateFilter, cashBookFromDate, cashBookToDate]);

  const exportStitcherCashBookPdf = () => {
    if (!selectedStitcher) return;
    const { rows, totalIn, totalOut, balance } = activeStitcherCashbookData;
    const rangeLabel = formatStitchingDateRange(cashBookDateFilter, cashBookFromDate, cashBookToDate);
    const pdf = new jsPDF({ orientation: 'portrait' });
    pdf.setFontSize(15);
    pdf.text(`Cash Book - ${selectedStitcher.name}`, 14, 16);
    pdf.setFontSize(9.5);
    pdf.text(
      `Period: ${rangeLabel}  |  Total Cash In: Rs. ${totalIn.toLocaleString()}  |  Total Cash Out: Rs. ${totalOut.toLocaleString()}  |  Cash Balance: Rs. ${balance.toLocaleString()}`,
      14,
      23
    );

    autoTable(pdf, {
      startY: 29,
      theme: 'grid',
      head: [['Date', 'Type', 'Method', 'Amount (Rs.)', 'Note', 'Balance (Rs.)']],
      body: rows.length > 0
        ? rows.map(item => [
            formatDate(item.date),
            item.type === 'cash_in' ? 'Cash In' : 'Cash Out',
            item.paymentMethod || 'Cash',
            `${item.type === 'cash_in' ? '+' : '-'}Rs. ${item.amount.toLocaleString()}`,
            item.note || '-',
            `Rs. ${item.runningBalance.toLocaleString()}`
          ])
        : [['No cash entries found in this filter', '', '', '', '', '']],
      foot: [[
        'TOTAL',
        `In: Rs. ${totalIn.toLocaleString()}`,
        `Out: Rs. ${totalOut.toLocaleString()}`,
        '',
        'Cash Balance:',
        `Rs. ${balance.toLocaleString()}`
      ]],
      styles: { fontSize: 8.5, cellPadding: 3, lineColor: [51, 65, 85], lineWidth: 0.25, textColor: [15, 23, 42] },
      headStyles: { fillColor: [30, 58, 138], textColor: [255, 255, 255], fontStyle: 'bold', lineWidth: 0.3 },
      footStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold', lineWidth: 0.3 },
      didParseCell: hookData => {
        if (hookData.section === 'body' && hookData.column.index === 3) {
          const val = String(hookData.cell.raw);
          if (val.startsWith('+')) {
            hookData.cell.styles.textColor = [4, 120, 87];
            hookData.cell.styles.fontStyle = 'bold';
          } else if (val.startsWith('-')) {
            hookData.cell.styles.textColor = [220, 38, 38];
            hookData.cell.styles.fontStyle = 'bold';
          }
        }
      }
    });

    const slug = selectedStitcher.name.replace(/[^a-z0-9]+/gi, '-');
    openPdfInViewer(pdf, `Cash_Book_${slug}_${getTodayKarachiDate()}.pdf`, {
      title: `Stitching Cash Book — ${selectedStitcher.name}`
    });
    showToast('Opened Cash Book PDF in viewer.');
  };

  const printChallan = (order: StitchingOrder) => {
    const popup = window.open('', '_blank', 'width=850,height=700');
    if (!popup) {
      showToast('Allow pop-ups to print the stitching challan.', 'error');
      return;
    }
    popup.document.write(`<!doctype html><html><head><title>Stitching Challan ${escapeHtml(order.orderNo)}</title>
      <style>body{font:14px Arial,sans-serif;margin:36px;color:#172554}h1{text-align:center}table{width:100%;border-collapse:collapse;margin-top:24px}td,th{border:1px solid #94a3b8;padding:10px;text-align:left}.meta{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:28px}.sign{margin-top:90px;display:flex;justify-content:space-between}</style></head>
      <body><h1>STITCHING CHALLAN</h1><hr><div class="meta">
      <div><b>Job Card / Customer Order:</b> ${escapeHtml(order.orderNo)}</div><div><b>Issue Date:</b> ${escapeHtml(formatDate(order.issueDate))}</div>
      <div><b>Customer:</b> ${escapeHtml(order.customerName)}</div><div><b>Due Date:</b> ${escapeHtml(formatDate(order.dueDate))}</div>
      <div><b>Stitcher:</b> ${escapeHtml(order.stitcherName)}</div><div><b>Phone:</b> ${escapeHtml(order.stitcherPhone || '-')}</div></div>
      <table><thead><tr><th>Article</th><th>Size</th><th>Quantity</th><th>Rate</th><th>Total</th></tr></thead>
      <tbody><tr><td>${escapeHtml(order.article)}</td><td>${escapeHtml(order.size || '-')}</td><td>${order.qty}</td><td>${formatCurrency(order.rate)}</td><td>${formatCurrency(order.totalAmount)}</td></tr></tbody></table>
      <p><b>Remarks:</b> ${escapeHtml(order.remarks || '-')}</p><div class="sign"><span>Issued By: __________________</span><span>Stitcher Signature: __________________</span></div>
      <script>window.onload=()=>window.print()</script></body></html>`);
    popup.document.close();
  };

  const generateKhataPdf = (rows: StitcherLedgerRow[], title: string) => {
    if (!selectedStitcher) return;
    const pdf = new jsPDF({ orientation: 'landscape' });
    pdf.setFontSize(16);
    pdf.text(`${title} - ${selectedStitcher.name}`, 14, 16);
    pdf.setFontSize(10);
    pdf.text(`Phone: ${selectedStitcher.phone || '-'}  |  Pending Balance: ${selectedStitcherStats.pendingBalance.toLocaleString()} Pairs`, 14, 23);
    const bodyRows: string[][] = [];
    rows.forEach(row => {
      const attached = returnsByParentReceiveId.get(row.id) || [];
      const retText = attached.length > 0
        ? attached.map(ret => `-${ret.returnQty} ${ret.returnReason || 'Damage'}`).join('\n')
        : '-';
      bodyRows.push([
        formatDate(row.date),
        row.stitcherName || '-',
        row.orderNo || '-',
        row.article || '-',
        row.size || '-',
        row.type === 'issue' ? 'Give' : row.type === 'receiving' ? 'Receive' : 'Status',
        row.issueQty ? String(row.issueQty) : row.receiveQty ? String(row.receiveQty) : '-',
        retText,
        row.rate ? formatCurrency(row.rate) : '-',
        row.type === 'issue' ? `${row.articlePending} Pairs` : '-'
      ]);
    });
    autoTable(pdf, {
      startY: 30,
      head: [['Date', 'Stitcher', 'Order No.', 'Article', 'Size', 'Type', 'Qty', 'Return', 'Rate (Rs.)', 'Balance']],
      body: bodyRows,
      styles: { fontSize: 8, cellPadding: 3 },
      headStyles: { fillColor: [30, 64, 175] },
      didParseCell: hookData => {
        if (hookData.section === 'body' && hookData.column.index === 7 && String(hookData.cell.raw).startsWith('-')) {
          hookData.cell.styles.textColor = [220, 38, 38];
          hookData.cell.styles.fontStyle = 'bold';
        }
      }
    });
    openPdfInViewer(
      pdf,
      `${selectedStitcher.name.replace(/[^a-z0-9]+/gi, '-')}-${title.toLowerCase().replace(/[^a-z0-9]+/gi, '-')}.pdf`,
      { title: `${title} — ${selectedStitcher.name}` }
    );
  };

  const printKhata = () => generateKhataPdf(filteredLedgerRows, 'Full Stitching Ledger');
  const printDateRangeKhata = () => {
    if (!pdfFromDate || !pdfToDate) {
      showToast('Select both dates for the date-range ledger PDF.', 'error');
      return;
    }
    if (pdfToDate < pdfFromDate) {
      showToast('The end date must be on or after the start date.', 'error');
      return;
    }
    generateKhataPdf(
      ledgerRows.filter(row => row.type !== 'return' && row.date >= pdfFromDate && row.date <= pdfToDate),
      'Date-Range Stitching Ledger'
    );
    setIsDatePdfModalOpen(false);
  };

  const exportKhata = async () => {
    if (!selectedStitcher) return;
    const viewLabel =
      historyViewMode === 'ISSUE'
        ? 'Issue History'
        : historyViewMode === 'RECEIVE'
          ? 'Receive History'
          : 'All Ledger';
    const filterLabel = ledgerSearch.trim() ? ledgerSearch.trim() : 'All Entries';

    let totalGiving = 0;
    let totalReceive = 0;
    let totalReturn = 0;

    const excelRows: StyledExcelRow[] = filteredLedgerRows.map(row => {
      const attached = returnsByParentReceiveId.get(row.id) || [];
      const givingVal = row.issueQty > 0 ? row.issueQty : '-';
      const receiveVal = row.receiveQty > 0 ? row.receiveQty : '-';
      if (row.issueQty > 0) totalGiving += row.issueQty;
      if (row.receiveQty > 0) totalReceive += row.receiveQty;

      const returnLines = attached.map(ret => {
        totalReturn += ret.returnQty;
        return `-${ret.returnQty} ${ret.returnReason || 'Damage'}`;
      });
      const returnText = returnLines.length > 0 ? returnLines.join('\n') : '-';
      const orderText = row.orderNo && row.orderNo !== 'Direct / Stock'
        ? `${row.customerName || 'Order'} (#${row.orderNo})`
        : (row.customerName || 'Direct / Stock');
      const rowBalance = row.type === 'issue' ? row.articlePending : '-';

      const cellStyles: StyledExcelRow['cellStyles'] = {
        3: { bold: true, align: 'left' },
        8: { bold: true, align: 'center' }
      };
      if (returnLines.length > 0) {
        cellStyles[7] = { bold: true, color: 'FFDC2626', align: 'center' };
      }

      return {
        values: [
          formatDate(row.date),
          row.stitcherName || selectedStitcher.name,
          orderText,
          row.article || '-',
          row.size || '-',
          givingVal,
          receiveVal,
          returnText,
          rowBalance
        ],
        cellStyles
      };
    });

    try {
      await exportStyledExcelTable({
        fileName: `${selectedStitcher.name.replace(/[^a-z0-9]+/gi, '-')}-stitcher-ledger.xlsx`,
        sheetName: 'Stitcher Ledger',
        title: `Stitcher Ledger - ${selectedStitcher.name}`,
        subtitle: `View: ${viewLabel} | Filter: ${filterLabel}`,
        columns: [
          { header: 'Date', width: 12, align: 'center' },
          { header: 'Stitcher', width: 16, align: 'left' },
          { header: 'Customer / Order No.', width: 22, align: 'left' },
          { header: 'Article', width: 20, align: 'left' },
          { header: 'Size', width: 8, align: 'center' },
          { header: 'Giving', width: 12, align: 'center' },
          { header: 'Receive', width: 12, align: 'center' },
          { header: 'Return', width: 16, align: 'center' },
          { header: 'Balance', width: 12, align: 'center' }
        ],
        rows: excelRows,
        totalRow: {
          mergeCols: 5,
          label: 'TOTAL',
          cells: {
            5: { value: totalGiving, align: 'center' },
            6: { value: totalReceive, align: 'center' },
            7: { value: totalReturn > 0 ? `-${totalReturn}` : 0, align: 'center', color: 'FFDC2626' },
            8: { value: selectedStitcherStats.pendingBalance, align: 'center' }
          }
        }
      });
    } catch (error) {
      console.error('Ledger Excel export error:', error);
      showToast('Could not export ledger Excel file.', 'error');
    }
  };

  // Distinct articles for this stitcher (for Summary Article Filter)
  const stitcherSummaryArticleOptions = useMemo(() => {
    const map = new Map<string, string>();
    selectedStitcherHistory.forEach(h => {
      if (h.type === 'STATUS') return;
      const art = (h.article || 'General').trim() || 'General';
      const key = normArticle(art);
      if (!map.has(key)) map.set(key, art);
    });
    return Array.from(map.entries()).map(([key, label]) => ({ key, label }));
  }, [selectedStitcherHistory]);

  // ONE COMBINED TABLE DATA FOR STITCHING SUMMARY PAGE: Return lives inside its SAME Article block (NEVER separate)
  const combinedSummaryData = useMemo(() => {
    const q = summarySearch.trim().toLowerCase();

    const chronological = selectedStitcherHistory
      .filter(h => {
        if (h.type !== 'ISSUE' && h.type !== 'RECEIVE' && h.type !== 'RETURN') return false;
        if (!isStitchingDateInRange(h.date, summaryDateFilter, summaryFromDate, summaryToDate)) return false;
        if (summaryArticleFilter !== 'all' && normArticle(h.article) !== summaryArticleFilter) return false;
        return true;
      })
      .sort((a, b) =>
        safeStringCompare(a.date, b.date) ||
        safeStringCompare(a.createdAt || '', b.createdAt || '') ||
        safeStringCompare(a.id, b.id)
      );

    const baseEntries = chronological.filter(
      (h): h is typeof h & { type: 'ISSUE' | 'RECEIVE' } => h.type === 'ISSUE' || h.type === 'RECEIVE'
    );
    const returnEntries = chronological.filter(h => h.type === 'RETURN');
    const baseById = new Map(baseEntries.map(e => [e.id, e]));
    const attachedReturnsByParent = new Map<string, StitchingHistoryEntry[]>();
    const standaloneArticleReturns: StitchingHistoryEntry[] = [];

    // Attach every Return strictly to a parent row of the SAME Article
    returnEntries.forEach(ret => {
      const retArt = normArticle(ret.article);
      const retSz = (ret.size || '').trim().toLowerCase();
      let parent = ret.linkedReceiveId ? baseById.get(ret.linkedReceiveId) : undefined;
      if (parent && normArticle(parent.article) !== retArt) {
        parent = undefined;
      }
      if (!parent) {
        const sameArtReceives = baseEntries.filter(e => e.type === 'RECEIVE' && normArticle(e.article) === retArt);
        const exactSzBefore = sameArtReceives.filter(e =>
          (!retSz || retSz === '-' || (e.size || '').trim().toLowerCase() === retSz) &&
          safeStringCompare(e.date, ret.date) <= 0
        );
        const anyBefore = sameArtReceives.filter(e => safeStringCompare(e.date, ret.date) <= 0);
        parent = exactSzBefore.at(-1) || anyBefore.at(-1) || sameArtReceives.at(-1);
      }
      if (!parent) {
        const sameArtIssues = baseEntries.filter(e => e.type === 'ISSUE' && normArticle(e.article) === retArt);
        parent = sameArtIssues.at(-1);
      }
      if (parent) {
        const list = attachedReturnsByParent.get(parent.id) || [];
        list.push(ret);
        attachedReturnsByParent.set(parent.id, list);
      } else {
        standaloneArticleReturns.push(ret);
      }
    });

    interface AttachedReturnLine {
      id: string;
      date: string;
      article: string;
      size: string;
      qty: number;
      rate: number;
      reason: string;
      afterBalance: number;
    }

    interface SummaryRowBlock {
      id: string;
      type: 'ISSUE' | 'RECEIVE' | 'RETURN';
      date: string;
      article: string;
      size: string;
      rate: number;
      giving: number | null;
      receive: number | null;
      balance: number;
      finalBalance: number;
      attachedReturns: AttachedReturnLine[];
    }

    const artGivingMap = new Map<string, number>();
    const artReturnMap = new Map<string, number>();
    const artRecMap = new Map<string, number>();

    let totalGiving = 0;
    let totalReceive = 0;
    let totalReturn = 0;

    const computeArtDisplayBalance = (artKey: string): number => {
      const g = artGivingMap.get(artKey) || 0;
      const wapsi = artReturnMap.get(artKey) || 0;
      const rec = artRecMap.get(artKey) || 0;
      if (g <= 0) return 0;
      const netGaya = Math.max(0, g - wapsi);
      return Math.max(0, netGaya - rec);
    };

    const rows: SummaryRowBlock[] = [];

    baseEntries.forEach(entry => {
      const artKey = normArticle(entry.article);
      const qty = Number(entry.quantity) || 0;

      if (entry.type === 'ISSUE') {
        totalGiving += qty;
        artGivingMap.set(artKey, (artGivingMap.get(artKey) || 0) + qty);
      } else if (entry.type === 'RECEIVE') {
        totalReceive += qty;
        artRecMap.set(artKey, (artRecMap.get(artKey) || 0) + qty);
      }

      const rowBalance = computeArtDisplayBalance(artKey);
      const linkedRets = attachedReturnsByParent.get(entry.id) || [];
      const attachedReturns: AttachedReturnLine[] = linkedRets.map(ret => {
        const rQty = Number(ret.quantity) || 0;
        totalReturn += rQty;
        artReturnMap.set(artKey, (artReturnMap.get(artKey) || 0) + rQty);
        return {
          id: ret.id,
          date: ret.date,
          article: ret.article || entry.article || '-',
          size: ret.size || entry.size || '-',
          qty: rQty,
          rate: Number(ret.rate) || 0,
          reason: ret.returnReason || 'Damage',
          afterBalance: computeArtDisplayBalance(artKey)
        };
      });
      const finalBalance = attachedReturns.length > 0
        ? attachedReturns[attachedReturns.length - 1].afterBalance
        : rowBalance;

      rows.push({
        id: entry.id,
        type: entry.type,
        date: entry.date,
        article: entry.article || '-',
        size: entry.size || '-',
        rate: Number(entry.rate) || 0,
        giving: entry.type === 'ISSUE' ? qty : null,
        receive: entry.type === 'RECEIVE' ? qty : null,
        balance: rowBalance,
        finalBalance,
        attachedReturns
      });
    });

    // If a date filter isolated an Article that only has Return entries, keep it inside its own single Article row
    if (standaloneArticleReturns.length > 0) {
      const byArt = new Map<string, StitchingHistoryEntry[]>();
      standaloneArticleReturns.forEach(ret => {
        const k = normArticle(ret.article);
        const arr = byArt.get(k) || [];
        arr.push(ret);
        byArt.set(k, arr);
      });
      byArt.forEach((rets, artKey) => {
        const first = rets[0];
        const attachedReturns: AttachedReturnLine[] = rets.map(ret => {
          const rQty = Number(ret.quantity) || 0;
          totalReturn += rQty;
          artReturnMap.set(artKey, (artReturnMap.get(artKey) || 0) + rQty);
          return {
            id: ret.id,
            date: ret.date,
            article: ret.article || '-',
            size: ret.size || '-',
            qty: rQty,
            rate: Number(ret.rate) || 0,
            reason: ret.returnReason || 'Damage',
            afterBalance: computeArtDisplayBalance(artKey)
          };
        });
        const finalBalance = attachedReturns[attachedReturns.length - 1]?.afterBalance ?? 0;
        rows.push({
          id: first.id,
          type: 'RETURN',
          date: first.date,
          article: first.article || '-',
          size: first.size || '-',
          rate: Number(first.rate) || 0,
          giving: null,
          receive: null,
          balance: finalBalance,
          finalBalance,
          attachedReturns
        });
      });
    }

    const filteredSummaryRows = q
      ? rows.filter(r =>
          r.date.toLowerCase().includes(q) ||
          formatDate(r.date).toLowerCase().includes(q) ||
          r.article.toLowerCase().includes(q) ||
          r.size.toLowerCase().includes(q) ||
          String(r.rate || '').includes(q) ||
          (r.giving !== null && String(r.giving).includes(q)) ||
          (r.receive !== null && String(r.receive).includes(q)) ||
          r.attachedReturns.some(ret =>
            String(ret.qty).includes(q) ||
            String(ret.rate || '').includes(q) ||
            ret.reason.toLowerCase().includes(q)
          )
        )
      : rows;

    // Recalculate totals strictly from visible rows when search is active so totals always match visible rows
    const displayGiving = q
      ? filteredSummaryRows.reduce((s, r) => s + (r.giving || 0), 0)
      : totalGiving;
    const displayReceive = q
      ? filteredSummaryRows.reduce((s, r) => s + (r.receive || 0), 0)
      : totalReceive;
    const displayReturn = q
      ? filteredSummaryRows.reduce((s, r) => s + r.attachedReturns.reduce((rs, ret) => rs + ret.qty, 0), 0)
      : totalReturn;
    const netReceive = displayReceive;
    let totalBalance = 0;
    if (q) {
      const searchArtG = new Map<string, number>();
      const searchArtRet = new Map<string, number>();
      const searchArtRec = new Map<string, number>();
      filteredSummaryRows.forEach(r => {
        const ak = normArticle(r.article);
        if (r.giving) searchArtG.set(ak, (searchArtG.get(ak) || 0) + r.giving);
        if (r.receive) searchArtRec.set(ak, (searchArtRec.get(ak) || 0) + r.receive);
        r.attachedReturns.forEach(ret => {
          searchArtRet.set(ak, (searchArtRet.get(ak) || 0) + ret.qty);
        });
      });
      new Set([...searchArtG.keys(), ...searchArtRec.keys(), ...searchArtRet.keys()]).forEach(ak => {
        const g = searchArtG.get(ak) || 0;
        const w = searchArtRet.get(ak) || 0;
        const rec = searchArtRec.get(ak) || 0;
        if (g > 0) {
          totalBalance += Math.max(0, Math.max(0, g - w) - rec);
        }
      });
    } else {
      const allSummaryArtKeys = new Set<string>([...artGivingMap.keys(), ...artRecMap.keys(), ...artReturnMap.keys()]);
      allSummaryArtKeys.forEach(artKey => {
        totalBalance += computeArtDisplayBalance(artKey);
      });
    }

    return {
      rows: filteredSummaryRows,
      totalGiving: displayGiving,
      totalReceive: displayReceive,
      totalReturn: displayReturn,
      netReceive,
      totalBalance
    };
  }, [selectedStitcherHistory, summaryDateFilter, summaryFromDate, summaryToDate, summaryArticleFilter, summarySearch]);

  const handleSummaryDateFilterChange = (nextFilter: StitchingDateFilter) => {
    setSummaryDateFilter(nextFilter);
    const range = getStitchingDateRange(nextFilter, summaryFromDate, summaryToDate);
    if (!range) {
      setSummaryFromDate('');
      setSummaryToDate('');
    } else if (nextFilter !== 'Custom Date Range') {
      setSummaryFromDate(range.from);
      setSummaryToDate(range.to);
    }
  };

  const exportSummaryExcel = async () => {
    if (!selectedStitcher) return;
    const periodLabel = summaryFromDate || summaryToDate
      ? `${summaryFromDate ? formatDate(summaryFromDate) : 'Start'} to ${summaryToDate ? formatDate(summaryToDate) : 'Today'}`
      : 'All Time';
    const artLabel = summaryArticleFilter === 'all'
      ? 'All Articles'
      : stitcherSummaryArticleOptions.find(a => a.key === summaryArticleFilter)?.label || summaryArticleFilter;

    // One Article / Entry = One Row (Return stays inside the SAME row in the Return column)
    const excelRows: StyledExcelRow[] = combinedSummaryData.rows.map(r => {
      const returnText = r.attachedReturns.length > 0
        ? r.attachedReturns.map(ret => `-${ret.qty} ${ret.reason}`).join('\n')
        : '-';

      const cellStyles: StyledExcelRow['cellStyles'] = {
        1: { bold: true, align: 'left' },
        6: { bold: true, align: 'center' }
      };
      if (r.attachedReturns.length > 0) {
        cellStyles[5] = { bold: true, color: 'FFDC2626', align: 'center' };
      }

      return {
        values: [
          formatDate(r.date),
          r.article,
          r.size,
          r.giving !== null ? r.giving : '-',
          r.receive !== null ? r.receive : '-',
          returnText,
          r.finalBalance
        ],
        cellStyles
      };
    });

    try {
      await exportStyledExcelTable({
        fileName: `${selectedStitcher.name.replace(/[^a-z0-9]+/gi, '-')}-stitching-summary.xlsx`,
        sheetName: 'Stitching Summary',
        title: `Stitching Summary - ${selectedStitcher.name}`,
        subtitle: `Date Range: ${periodLabel} | Filter: ${artLabel}`,
        columns: [
          { header: 'Date', width: 12, align: 'center' },
          { header: 'Article', width: 20, align: 'left' },
          { header: 'Size', width: 8, align: 'center' },
          { header: 'Giving', width: 12, align: 'center' },
          { header: 'Receive', width: 12, align: 'center' },
          { header: 'Return', width: 14, align: 'center' },
          { header: 'Balance', width: 12, align: 'center' }
        ],
        rows: excelRows,
        totalRow: {
          mergeCols: 3,
          label: 'TOTAL',
          cells: {
            3: { value: combinedSummaryData.totalGiving, align: 'center' },
            4: { value: combinedSummaryData.totalReceive, align: 'center' },
            5: {
              value: combinedSummaryData.totalReturn > 0 ? `-${combinedSummaryData.totalReturn}` : 0,
              align: 'center',
              color: 'FFDC2626'
            },
            6: { value: combinedSummaryData.totalBalance, align: 'center' }
          }
        }
      });
    } catch (error) {
      console.error('Summary Excel export error:', error);
      showToast('Could not export summary Excel file.', 'error');
    }
  };

  const exportSummaryPdf = () => {
    if (!selectedStitcher) return;
    const pdf = new jsPDF({ orientation: 'portrait' });
    pdf.setFontSize(16);
    pdf.text(`Stitching Summary - ${selectedStitcher.name}`, 14, 16);
    pdf.setFontSize(10);
    const periodLabel = summaryFromDate || summaryToDate
      ? `${summaryFromDate ? formatDate(summaryFromDate) : 'Start'} to ${summaryToDate ? formatDate(summaryToDate) : 'Today'}`
      : 'All Time';
    pdf.text(`Period: ${periodLabel}`, 14, 23);

    const bodyRows: string[][] = combinedSummaryData.rows.map(r => {
      const returnText = r.attachedReturns.length > 0
        ? r.attachedReturns.map(ret => `-${ret.qty} ${ret.reason}`).join('\n')
        : '-';
      return [
        formatDate(r.date),
        r.article,
        r.size,
        r.giving !== null ? String(r.giving) : '-',
        r.receive !== null ? String(r.receive) : '-',
        returnText,
        String(r.finalBalance)
      ];
    });

    autoTable(pdf, {
      startY: 28,
      theme: 'grid',
      head: [['Date', 'Article', 'Size', 'Giving', 'Receive', 'Return', 'Balance']],
      body: bodyRows,
      foot: [[
        'TOTAL',
        '',
        '',
        String(combinedSummaryData.totalGiving),
        String(combinedSummaryData.totalReceive),
        combinedSummaryData.totalReturn > 0 ? `-${combinedSummaryData.totalReturn}` : '0',
        String(combinedSummaryData.totalBalance)
      ]],
      styles: { fontSize: 9, cellPadding: 3, lineColor: [30, 41, 59], textColor: [15, 23, 42] },
      headStyles: { fillColor: [30, 58, 138], textColor: [255, 255, 255], fontStyle: 'bold', lineWidth: 0.3 },
      footStyles: { fillColor: [254, 240, 138], textColor: [15, 23, 42], fontStyle: 'bold', lineWidth: 0.3 },
      didParseCell: (hookData) => {
        if (hookData.section === 'body' && hookData.column.index === 5 && String(hookData.cell.raw).startsWith('-')) {
          hookData.cell.styles.textColor = [220, 38, 38];
          hookData.cell.styles.fontStyle = 'bold';
        }
        if (hookData.section === 'foot' && hookData.column.index === 5 && String(hookData.cell.raw).startsWith('-')) {
          hookData.cell.styles.textColor = [220, 38, 38];
        }
      }
    });
    openPdfInViewer(pdf, `${selectedStitcher.name.replace(/[^a-z0-9]+/gi, '-')}-stitching-summary.pdf`, {
      title: `Stitching Summary — ${selectedStitcher.name}`
    });
  };

  const updateStatus = async (orderId: string, status: StitchingOrderStatus) => {
    try {
      await updateStitchingOrderStatus(orderId, status);
      showToast(`Stitching order marked ${status.toLowerCase()}.`);
    } catch (error) {
      console.error('Unable to update stitching order status:', error);
      showToast(error instanceof Error ? error.message : 'Unable to update status.', 'error');
    }
  };

  const openStitcherKhata = (stitcher: Stitcher) => {
    setSelectedStitcherId(stitcher.id);
    setLedgerSearch('');
    setLedgerDateFilter('All Time');
    setLedgerFromDate('');
    setLedgerToDate('');
    setSelectedLedgerIds([]);
    setSelectedSummaryIds([]);
    setCashbookModalType(null);
    setIsCashBookModalOpen(false);
    setCashBookSearch('');
    setCashBookDateFilter('All Time');
    setCashBookFromDate('');
    setCashBookToDate('');
    setHistoryViewMode('ALL');
    setIsSummaryViewOpen(false);
    setView('khata');
    window.history.pushState(null, '', `/stitching/khata/${encodeURIComponent(stitcher.id)}`);
  };

  const navigateToStitchingSection = (section: StitchingView) => {
    setView(section);
    setSelectedStitcherId(null);
    setIsSummaryViewOpen(false);
    setCashbookModalType(null);
    setIsCashBookModalOpen(false);
    setSelectedLedgerIds([]);
    setSelectedSummaryIds([]);
    setHistoryViewMode('ALL');
    if (window.location.pathname.startsWith('/stitching/khata/')) {
      window.history.pushState(null, '', '/stitching');
    }
  };

  // Receive modal dependent batches based on chosen stitcher
  const receiveModalStitcherOrders = useMemo(() => {
    if (!receiveForm.stitcherId) return [];
    return stitchingOrders.filter(order =>
      order.stitcherId === receiveForm.stitcherId &&
      order.status !== 'Cancelled' &&
      (order.receivedQuantity || 0) + (order.lossQuantity || 0) < order.qty
    );
  }, [stitchingOrders, receiveForm.stitcherId]);

  // Return modal dependent Receive entries based on chosen stitcher
  const returnModalReceives = useMemo(() => {
    if (!returnForm.stitcherId) return [];
    return stitchingHistory
      .filter(entry => entry.stitcherId === returnForm.stitcherId && entry.type === 'RECEIVE')
      .sort((a, b) => safeStringCompare(b.date, a.date));
  }, [stitchingHistory, returnForm.stitcherId]);

  const selectedReturnReceive = returnModalReceives.find(r => r.id === returnForm.linkedReceiveId);
  const selectedReturnReceiveAvailable = selectedReturnReceive
    ? Math.max(0, (Number(selectedReturnReceive.quantity) || 0) - (getStitcherPairStats.returnedByReceiveId[selectedReturnReceive.id] || 0))
    : undefined;

  const belongsToStitcherCategory = (stitcher: Stitcher, category: StitcherCategory) => {
    const stitcherType = stitcher.stitcherType || 'factory_worker';
    return stitcherType === category || (category === 'stitching_maker' && stitcherType === 'outside_contractor');
  };

  const filteredStitchers = useMemo(() => {
    const query = stitcherSearch.trim().toLowerCase();
    return stitchers.filter(person => {
      const isCategoryMatch = belongsToStitcherCategory(person, stitcherCategory);
      const isStatusMatch = stitcherStatusFilter === 'all' ||
        (stitcherStatusFilter === 'active' ? person.isActive !== false : person.isActive === false);
      if (!isCategoryMatch || !isStatusMatch) return false;

      if (mainDateFilter !== 'All Time' && !query) {
        const pStats = mainFilteredPairStats.statsByStitcher[person.id];
        const hasPairWork = Boolean(
          pStats && (pStats.totalIssued > 0 || pStats.totalReceived > 0 || pStats.totalReturned > 0)
        );
        if (!hasPairWork) return false;
      }

      if (!query) return true;
      const profileMatches = [person.name, person.phone || '', person.city || '']
        .some(value => value.toLowerCase().includes(query));
      const historyMatches = stitchingHistory.some(h => {
        if (h.stitcherId !== person.id) return false;
        if (!isStitchingDateInRange(h.date, mainDateFilter, mainFromDate, mainToDate)) return false;
        return [
          h.date,
          formatDate(h.date),
          h.article || '',
          h.size || '',
          String(h.quantity || ''),
          String(h.rate || ''),
          String(h.amount || ''),
          h.customerName || '',
          h.orderNo || ''
        ].some(val => val.toLowerCase().includes(query));
      });
      const orderMatches = stitchingOrders.some(o => {
        if (o.stitcherId !== person.id || o.status === 'Cancelled') return false;
        if (!isStitchingDateInRange(o.issueDate, mainDateFilter, mainFromDate, mainToDate)) return false;
        return [
          o.issueDate,
          formatDate(o.issueDate),
          o.article || '',
          o.size || '',
          String(o.qty || ''),
          String(o.rate || ''),
          o.customerName || '',
          o.orderNo || ''
        ].some(val => val.toLowerCase().includes(query));
      });
      return profileMatches || historyMatches || orderMatches;
    });
  }, [stitchers, stitcherCategory, stitcherStatusFilter, stitcherSearch, mainDateFilter, mainFromDate, mainToDate, mainFilteredPairStats, stitchingHistory, stitchingOrders]);

  const getMonogram = (name: string) => {
    const parts = (name || '').trim().split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    return (parts[0] || 'S').slice(0, 2).toUpperCase();
  };

  // Synced Advance Ledger memos & handlers for the selected Maker / Stitching Worker
  const advanceSummaryByStitcherId = useMemo(() => {
    const map: Record<string, ReturnType<typeof getMakerAdvanceSummary>> = {};
    stitchers.forEach(s => {
      map[s.id] = getMakerAdvanceSummary(s, advanceParties, advanceEntries);
    });
    return map;
  }, [stitchers, advanceParties, advanceEntries]);

  const selectedStitcherLinkedAdvanceParties = useMemo(() => {
    if (!selectedStitcher) return [] as AdvanceParty[];
    return findAdvancePartiesForMaker(selectedStitcher, advanceParties);
  }, [selectedStitcher, advanceParties]);

  const selectedStitcherAdvanceSummary = useMemo(() => {
    if (!selectedStitcher) return { party: null, totalAdvance: 0, used: 0, balance: 0 };
    return getMakerAdvanceSummary(selectedStitcher, advanceParties, advanceEntries);
  }, [selectedStitcher, advanceParties, advanceEntries]);

  const selectedStitcherAdvanceRows = useMemo(() => {
    const partyIds = new Set(selectedStitcherLinkedAdvanceParties.map(p => p.id));
    if (partyIds.size === 0) return [] as Array<AdvanceEntry & { runningBalance: number }>;
    const raw = advanceEntries
      .filter(e => partyIds.has(e.partyId))
      .sort((a, b) => safeStringCompare(a.date, b.date) || safeStringCompare(a.createdAt || '', b.createdAt || '') || safeStringCompare(a.id, b.id));
    let running = 0;
    return raw.map(e => {
      running = Number((running + (Number(e.amount) || 0)).toFixed(2));
      return { ...e, runningBalance: running };
    });
  }, [selectedStitcherLinkedAdvanceParties, advanceEntries]);

  const availableMakerAdvanceParties = useMemo(() => {
    const q = linkAdvanceSearch.trim().toLowerCase();
    return advanceParties.filter(p => {
      const cat = normalizeAdvanceCategoryKey(p.category);
      if (cat !== 'maker' && cat !== 'other' && cat !== 'cutter' && cat !== 'job_holder') return false;
      if (!q) return true;
      return (p.name || '').toLowerCase().includes(q) || (p.phone || '').toLowerCase().includes(q);
    });
  }, [advanceParties, linkAdvanceSearch]);

  const ensureLinkedMakerAdvanceParty = async (stitcher: Stitcher): Promise<AdvanceParty> => {
    const existing = findAdvancePartiesForMaker(stitcher, advanceParties);
    if (existing.length > 0) {
      const first = existing[0];
      if (!first.linkedTargetId) {
        await linkAdvancePartyTarget(first.id, {
          targetType: 'maker',
          targetId: stitcher.id,
          targetName: stitcher.name
        });
      }
      return first;
    }
    const created = await addAdvanceParty({
      name: stitcher.name,
      category: 'maker',
      phone: stitcher.phone || ''
    });
    await linkAdvancePartyTarget(created.id, {
      targetType: 'maker',
      targetId: stitcher.id,
      targetName: stitcher.name
    });
    return created;
  };

  const openStitcherAdvanceModal = (mode: 'give' | 'deduct') => {
    setAdvanceModalMode(mode);
    setAdvanceForm({
      date: today(),
      amount: '',
      note: mode === 'give' ? 'Advance Given' : 'Advance Deducted'
    });
    setIsAddAdvanceOpen(true);
  };

  const handleSaveStitcherAdvance = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedStitcher || submitBusyRef.current || saving || isSaveLocked) return;
    const amt = Number(advanceForm.amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      showToast('Enter an amount greater than zero.', 'error');
      return;
    }
    if (!advanceForm.date) {
      showToast('Select a date.', 'error');
      return;
    }
    submitBusyRef.current = true;
    await runSaveWithLock(async () => {
      setSaving(true);
      try {
        const party = await ensureLinkedMakerAdvanceParty(selectedStitcher);
        const signedAmount = advanceModalMode === 'give' ? Math.abs(amt) : -Math.abs(amt);
        const entryType = advanceModalMode === 'give' ? 'advance_given' : 'advance_recovered';
        await addAdvanceEntry({
          partyId: party.id,
          type: entryType,
          date: advanceForm.date,
          amount: signedAmount,
          detail: advanceModalMode === 'give' ? 'Advance Given' : 'Advance Deducted',
          note: advanceForm.note.trim() || undefined,
          linkedBillScope: 'stitching',
          linkedLedgerScope: 'stitching',
          linkedTargetType: 'maker',
          linkedTargetId: selectedStitcher.id
        });
        setIsAddAdvanceOpen(false);
        showToast(
          advanceModalMode === 'give'
            ? `Advance Rs. ${amt.toLocaleString()} added & synced with Advance Ledger.`
            : `Advance Rs. ${amt.toLocaleString()} deducted & synced with Advance Ledger.`
        );
      } catch (err) {
        console.error('Unable to save stitcher advance:', err);
        showToast(err instanceof Error ? err.message : 'Failed to save advance entry.', 'error');
      } finally {
        setSaving(false);
        submitBusyRef.current = false;
      }
    });
  };

  const handleLinkStitcherAdvanceParty = async (partyId: string | null) => {
    if (!selectedStitcher) return;
    try {
      for (const p of selectedStitcherLinkedAdvanceParties) {
        if (p.linkedTargetType === 'maker' && p.linkedTargetId === selectedStitcher.id && p.id !== partyId) {
          await linkAdvancePartyTarget(p.id, null);
        }
      }
      if (partyId) {
        await linkAdvancePartyTarget(partyId, {
          targetType: 'maker',
          targetId: selectedStitcher.id,
          targetName: selectedStitcher.name
        });
        showToast(`Linked Advance Ledger party to ${selectedStitcher.name}.`);
      } else {
        showToast(`Unlinked Advance Ledger party from ${selectedStitcher.name}.`);
      }
      setIsLinkAdvanceOpen(false);
    } catch (err) {
      console.error('Unable to link advance party:', err);
      showToast('Could not update Advance Ledger link.', 'error');
    }
  };

  const handleDeleteStitcherAdvanceEntry = async (reason?: string) => {
    if (!deletingAdvanceEntry) return;
    await deleteAdvanceEntry(deletingAdvanceEntry.id, { reason });
    setDeletingAdvanceEntry(null);
    showToast('Advance entry deleted & synced with Advance Ledger.');
  };

  const mainRosterTotals = useMemo(() => {
    let totalIssued = 0;
    let totalReceived = 0;
    let totalReturned = 0;
    let netReceived = 0;
    let pendingBalance = 0;
    let totalAdvance = 0;
    filteredStitchers.forEach(s => {
      const st = mainFilteredPairStats.statsByStitcher[s.id];
      if (st) {
        totalIssued += st.totalIssued;
        totalReceived += st.totalReceived;
        totalReturned += st.totalReturned;
        netReceived += st.netReceived;
        pendingBalance += st.pendingBalance;
      }
      totalAdvance += advanceSummaryByStitcherId[s.id]?.balance || 0;
    });
    return { totalIssued, totalReceived, totalReturned, netReceived, pendingBalance, totalAdvance };
  }, [filteredStitchers, mainFilteredPairStats, advanceSummaryByStitcherId]);

  // Paper Register Rows strictly scoped to the active Tab (Maker vs Stitching Worker)
  const paperRegisterData = useMemo(() => {
    const stitcherMap = new Map(stitchers.map(s => [s.id, s]));
    const q = stitcherSearch.trim().toLowerCase();
    const issueOrderIds = new Set(
      stitchingHistory.filter(h => h.type === 'ISSUE' && h.stitchingOrderId).map(h => h.stitchingOrderId)
    );

    const chronological = stitchingHistory
      .filter(h => {
        if (h.type === 'STATUS') return false;
        const st = stitcherMap.get(h.stitcherId);
        if (!st || !belongsToStitcherCategory(st, stitcherCategory)) return false;
        return isStitchingDateInRange(h.date, mainDateFilter, mainFromDate, mainToDate);
      })
      .sort((a, b) =>
        safeStringCompare(a.date, b.date) ||
        safeStringCompare(a.createdAt || '', b.createdAt || '') ||
        safeStringCompare(a.id, b.id)
      );

    const bucketByKey: Record<string, { issued: number; netRec: number }> = {};
    const rows: Array<{
      id: string;
      date: string;
      stitcherId: string;
      stitcherName: string;
      article: string;
      orderNo: string;
      size: string;
      sent: number;
      received: number;
      returned: number;
      balance: number;
      rate: number;
      totalAmount: number;
      advanceBalance: number;
      type: 'ISSUE' | 'RECEIVE' | 'RETURN';
    }> = [];

    chronological.forEach(entry => {
      const st = stitcherMap.get(entry.stitcherId);
      const artKey = `${entry.stitcherId}::${normArticle(entry.article)}`;
      if (!bucketByKey[artKey]) bucketByKey[artKey] = { issued: 0, netRec: 0 };
      const qty = Number(entry.quantity) || 0;
      const rate = Number(entry.rate) || Number(st?.perPairRate) || 0;
      const totalAmount = Number(entry.amount) || qty * rate;

      if (entry.type === 'ISSUE') {
        bucketByKey[artKey].issued += qty;
      } else if (entry.type === 'RECEIVE') {
        bucketByKey[artKey].netRec += qty;
      } else if (entry.type === 'RETURN') {
        bucketByKey[artKey].issued = Math.max(0, bucketByKey[artKey].issued - qty);
      }

      const b = bucketByKey[artKey];
      const bal = b.issued <= 0 ? 0 : Math.max(0, b.issued - b.netRec);
      const advBal = advanceSummaryByStitcherId[entry.stitcherId]?.balance || 0;

      rows.push({
        id: entry.id,
        date: entry.date,
        stitcherId: entry.stitcherId,
        stitcherName: entry.stitcherName || st?.name || '-',
        article: entry.article || '-',
        orderNo: entry.orderNo || 'Direct / Stock',
        size: entry.size || '-',
        sent: entry.type === 'ISSUE' ? qty : 0,
        received: entry.type === 'RECEIVE' ? qty : 0,
        returned: entry.type === 'RETURN' ? qty : 0,
        balance: bal,
        rate,
        totalAmount: entry.type === 'RETURN' ? -totalAmount : totalAmount,
        advanceBalance: advBal,
        type: entry.type as 'ISSUE' | 'RECEIVE' | 'RETURN'
      });
    });

    // Legacy fallback orders lacking ISSUE history
    stitchingOrders.forEach(order => {
      if (issueOrderIds.has(order.id) || order.status === 'Cancelled') return;
      const st = stitcherMap.get(order.stitcherId);
      if (!st || !belongsToStitcherCategory(st, stitcherCategory)) return;
      if (!isStitchingDateInRange(order.issueDate, mainDateFilter, mainFromDate, mainToDate)) return;
      const artKey = `${order.stitcherId}::${normArticle(order.article)}`;
      if (!bucketByKey[artKey]) bucketByKey[artKey] = { issued: 0, netRec: 0 };
      const qty = Number(order.qty) || 0;
      bucketByKey[artKey].issued += qty;
      const b = bucketByKey[artKey];
      const bal = b.issued <= 0 ? 0 : Math.max(0, b.issued - b.netRec);
      const rate = Number(order.rate) || Number(st?.perPairRate) || 0;
      rows.push({
        id: `ord-${order.id}`,
        date: order.issueDate,
        stitcherId: order.stitcherId,
        stitcherName: order.stitcherName || st.name,
        article: order.article || '-',
        orderNo: order.orderNo || 'Direct / Stock',
        size: order.size || '-',
        sent: qty,
        received: 0,
        returned: 0,
        balance: bal,
        rate,
        totalAmount: Number(order.totalAmount) || qty * rate,
        advanceBalance: advanceSummaryByStitcherId[order.stitcherId]?.balance || 0,
        type: 'ISSUE'
      });
    });

    const filteredRows = q
      ? rows.filter(r =>
          [
            r.date,
            formatDate(r.date),
            r.stitcherName,
            r.article,
            r.orderNo,
            r.size,
            String(r.sent),
            String(r.received),
            String(r.rate),
            String(r.totalAmount)
          ].some(val => val.toLowerCase().includes(q))
        )
      : rows;

    const totalSent = filteredRows.reduce((s, r) => s + r.sent, 0);
    const totalReceived = filteredRows.reduce((s, r) => s + r.received, 0);
    const totalReturned = filteredRows.reduce((s, r) => s + r.returned, 0);
    const totalPayment = filteredRows.reduce((s, r) => s + (r.type === 'RECEIVE' ? r.totalAmount : 0), 0);
    const uniqueWorkerIds = new Set(filteredRows.map(r => r.stitcherId));
    const totalAdvance = Array.from(uniqueWorkerIds).reduce(
      (s, id) => s + (advanceSummaryByStitcherId[id]?.balance || 0),
      0
    );
    const totalPending = Object.values(bucketByKey).reduce(
      (s, b) => s + (b.issued <= 0 ? 0 : Math.max(0, b.issued - b.netRec)),
      0
    );

    return {
      rows: filteredRows,
      totalSent,
      totalReceived,
      totalReturned,
      totalPending,
      totalPayment,
      totalAdvance
    };
  }, [stitchers, stitchingHistory, stitchingOrders, stitcherCategory, mainDateFilter, mainFromDate, mainToDate, stitcherSearch, advanceSummaryByStitcherId]);

  const exportPaperRegisterPdf = () => {
    const isMaker = stitcherCategory === 'stitching_maker';
    const tabTitle = isMaker ? 'Maker Paper Register' : stitcherCategory === 'factory_worker' ? 'Stitching Worker Paper Register' : 'Product Fabrication Register';
    const pdf = new jsPDF({ orientation: 'landscape' });
    pdf.setFontSize(15);
    pdf.text(`${tabTitle} (${formatStitchingDateRange(mainDateFilter, mainFromDate, mainToDate)})`, 14, 15);
    pdf.setFontSize(9.5);
    pdf.text(
      `Total Sent/Issued: ${paperRegisterData.totalSent.toLocaleString()}  |  Received: ${paperRegisterData.totalReceived.toLocaleString()}  |  Balance: ${paperRegisterData.totalPending.toLocaleString()}  |  Advance: Rs. ${paperRegisterData.totalAdvance.toLocaleString()}  |  Total Payment: Rs. ${paperRegisterData.totalPayment.toLocaleString()}`,
      14,
      22
    );

    const head = isMaker
      ? [['Date', 'Maker Name', 'Article', 'Order No.', 'Size', 'Sent', 'Received', 'Balance', 'Rate', 'Total Amount']]
      : [['Date', 'Stitching Worker', 'Article', 'Size', 'Issued', 'Received', 'Balance', 'Rate / Pair', 'Advance', 'Total Payment']];

    const body = paperRegisterData.rows.map(r =>
      isMaker
        ? [
            formatDate(r.date),
            r.stitcherName,
            r.article,
            r.orderNo,
            r.size,
            r.sent ? String(r.sent) : '-',
            r.received ? String(r.received) : r.returned ? `-${r.returned} Ret` : '-',
            String(r.balance),
            r.rate ? formatCurrency(r.rate) : '-',
            r.totalAmount ? formatCurrency(r.totalAmount) : '-'
          ]
        : [
            formatDate(r.date),
            r.stitcherName,
            r.article,
            r.size,
            r.sent ? String(r.sent) : '-',
            r.received ? String(r.received) : r.returned ? `-${r.returned} Ret` : '-',
            String(r.balance),
            r.rate ? formatCurrency(r.rate) : '-',
            r.advanceBalance ? formatCurrency(r.advanceBalance) : 'Rs. 0',
            r.totalAmount ? formatCurrency(r.totalAmount) : '-'
          ]
    );

    autoTable(pdf, {
      startY: 28,
      theme: 'grid',
      head,
      body: body.length > 0 ? body : [['No entries found in this register', '', '', '', '', '', '', '', '', '']],
      styles: { fontSize: 8, cellPadding: 2.5 },
      headStyles: { fillColor: [30, 64, 175], textColor: [255, 255, 255], fontStyle: 'bold' }
    });
    openPdfInViewer(pdf, `${tabTitle.toLowerCase().replace(/\s+/g, '-')}-${getTodayKarachiDate()}.pdf`, {
      title: tabTitle
    });
  };

  const hasProductStitchers = useMemo(
    () => stitchers.some(s => s.stitcherType === 'product'),
    [stitchers]
  );

  const stitcherCategories: Array<{ id: StitcherCategory; title: string; subtitle: string; color: string; label: string }> = [
    { id: 'stitching_maker', title: 'MAKER', subtitle: 'Direct from Buyer / Company', color: 'blue', label: 'Active Makers' },
    { id: 'factory_worker', title: 'STITCHING WORKER', subtitle: 'Factory Stitching', color: 'amber', label: 'Active Workers' },
    ...(hasProductStitchers
      ? [{ id: 'product' as StitcherCategory, title: 'PRODUCT / OTHER', subtitle: 'Fabrication & Purchase Units', color: 'indigo', label: 'Active Units' }]
      : [])
  ];

  // Reusable Action Buttons bar inside an individual Stitcher Ledger:
  const renderThreeActionButtons = (preselectStitcherId?: string, compact = false) => {
    const pad = compact ? 'px-3 py-2 text-xs' : 'px-4 py-2.5 text-sm';
    const targetId = preselectStitcherId || selectedStitcher?.id || '';
    return (
      <>
        <button
          type="button"
          onClick={() => openGiveModal(preselectStitcherId)}
          className={`inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-orange-500 ${pad} font-bold text-white shadow-md shadow-orange-500/20 transition hover:bg-orange-600 cursor-pointer`}
        >
          <ArrowUpRight className="h-4 w-4 shrink-0" />
          Give Stitching
        </button>
        <button
          type="button"
          onClick={() => openReceiveModal(preselectStitcherId)}
          className={`inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-green-600 ${pad} font-bold text-white shadow-sm transition hover:bg-green-700 cursor-pointer`}
        >
          <ArrowDownLeft className="h-4 w-4 shrink-0" />
          Receive Stitching
        </button>
        <button
          type="button"
          onClick={() => openReturnModal(preselectStitcherId)}
          className={`inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-rose-600 ${pad} font-bold text-white shadow-sm transition hover:bg-rose-700 cursor-pointer`}
        >
          <RotateCcw className="h-4 w-4 shrink-0" />
          Return Stitching
        </button>
        <button
          type="button"
          onClick={() => openStitcherAdvanceModal('give')}
          className={`inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-blue-600 ${pad} font-bold text-white shadow-sm transition hover:bg-blue-700 cursor-pointer`}
        >
          <Wallet className="h-4 w-4 shrink-0" />
          + Add Advance
        </button>
        <button
          type="button"
          onClick={() => openStitcherAdvanceModal('deduct')}
          className={`inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-blue-200 bg-blue-50 ${pad} font-bold text-blue-700 transition hover:bg-blue-100 cursor-pointer`}
        >
          <Minus className="h-4 w-4 shrink-0" />
          Deduct Advance
        </button>
        <button
          type="button"
          onClick={() => openCashbookModal('cash_in', targetId)}
          className={`inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-emerald-600 ${pad} font-bold text-white shadow-sm transition hover:bg-emerald-700 cursor-pointer`}
        >
          <Plus className="h-4 w-4 shrink-0" />
          Cash In
        </button>
        <button
          type="button"
          onClick={() => openCashbookModal('cash_out', targetId)}
          className={`inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-red-600 ${pad} font-bold text-white shadow-sm transition hover:bg-red-700 cursor-pointer`}
        >
          <Minus className="h-4 w-4 shrink-0" />
          Cash Out
        </button>
        <button
          type="button"
          onClick={openCashBookModal}
          className={`inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-slate-800 ${pad} font-bold text-white shadow-sm transition hover:bg-slate-900 cursor-pointer`}
        >
          <BookOpen className="h-4 w-4 shrink-0" />
          Cash Book
        </button>
      </>
    );
  };

  // Reusable Cutting-style Multi-Size Table
  const renderSizeTable = (
    rows: SizeTableRow[],
    setRows: React.Dispatch<React.SetStateAction<SizeTableRow[]>>,
    sectionTitle = 'SECTION 4. SIZE / QTY / RATE / TOTAL TABLE'
  ) => {
    const totalPairs = rows.reduce((sum, r) => sum + (Number(r.qty) || 0), 0);
    const totalAmount = rows.reduce((sum, r) => sum + ((Number(r.qty) || 0) * (Number(r.rate) || 0)), 0);

    return (
      <div className="rounded-xl bg-[#f0f6ff] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <label className="block text-[11px] font-black uppercase tracking-wider text-slate-700">
              {sectionTitle}
            </label>
            <p className="text-[11px] text-slate-500">
              Free text typing + suggestions (e.g. 9, 10, 11, S, M, L, XL). Rate is 100% optional.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setRows(prev => [...prev, newSizeRow()])}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold rounded-lg bg-blue-600 text-white hover:bg-blue-700 cursor-pointer shadow-2xs"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>+ Add Size Row</span>
          </button>
        </div>

        <datalist id="stitching-size-datalist">
          {SIZE_SUGGESTIONS.map(sz => <option key={sz} value={sz} />)}
        </datalist>

        <div className="space-y-2.5">
          {rows.map((row, rIdx) => {
            const rowQty = Number(row.qty) || 0;
            const rowRate = Number(row.rate) || 0;
            const rowTotal = rowQty * rowRate;

            return (
              <div key={row.id || rIdx} className="p-3 bg-white rounded-xl border border-slate-200 shadow-2xs space-y-2">
                <div className="flex items-center justify-between text-[11px] font-bold text-slate-600 border-b border-slate-100 pb-1.5">
                  <span>Size Row #{rIdx + 1}</span>
                  {rows.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setRows(prev => prev.filter((_, idx) => idx !== rIdx))}
                      className="text-slate-400 hover:text-rose-600 transition cursor-pointer p-0.5"
                      title="Delete Row"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-bold text-blue-700 mb-1">
                      SIZE <span className="font-normal text-slate-400">(Free Text / Drop)</span>
                    </label>
                    <input
                      type="text"
                      list="stitching-size-datalist"
                      placeholder="e.g. 9, 10, 11, S, M, L, XL"
                      value={row.size}
                      onChange={e => {
                        const val = e.target.value;
                        setRows(prev => prev.map((r, i) => i === rIdx ? { ...r, size: val } : r));
                      }}
                      className="h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-blue-700 mb-1">
                      QUANTITY (PAIRS) *
                    </label>
                    <input
                      type="number"
                      min="1"
                      required
                      placeholder="e.g. 200"
                      value={row.qty}
                      onFocus={e => e.target.select()}
                      onChange={e => {
                        const val = e.target.value;
                        setRows(prev => prev.map((r, i) => i === rIdx ? { ...r, qty: val } : r));
                      }}
                      className="h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-bold font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-blue-700 mb-1">
                      RATE PER PIECE <span className="font-normal text-slate-400">(Optional)</span>
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      placeholder="Optional"
                      value={row.rate}
                      onFocus={e => e.target.select()}
                      onChange={e => {
                        const val = e.target.value;
                        setRows(prev => prev.map((r, i) => i === rIdx ? { ...r, rate: val } : r));
                      }}
                      className="h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-blue-700 mb-1">
                      AMOUNT / TOTAL
                    </label>
                    <input
                      type="text"
                      readOnly
                      value={rowTotal > 0 ? `Rs. ${rowTotal.toLocaleString()}` : 'Rs. 0'}
                      className="h-[40px] w-full rounded-lg border border-slate-200 bg-slate-100 px-3 text-sm font-bold text-slate-900 font-mono"
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="flex items-center justify-between p-2.5 bg-blue-100/70 rounded-xl text-xs font-bold text-blue-900">
          <span>Total Pairs: {totalPairs.toLocaleString()}</span>
          <span>Total Amount: Rs. {totalAmount.toLocaleString()}</span>
        </div>
      </div>
    );
  };

  // Reusable Article selector (dropdown from Products / Master + Optional manual fallback)
  const renderArticleSelect = (
    selectedValue: string,
    customValue: string,
    onChangeSelected: (val: string) => void,
    onChangeCustom: (val: string) => void
  ) => {
    const knownOption = selectedValue === '' || selectedValue === '__CUSTOM__' || articleOptions.includes(selectedValue);
    const selectValue = knownOption ? selectedValue : '__CUSTOM__';
    const effectiveCustom = !knownOption ? selectedValue : customValue;

    return (
      <div className="space-y-1.5">
        <label className="block text-xs font-bold text-slate-700">
          Article / Style No. <span className="font-normal text-slate-400">(Optional)</span>
          <select
            value={selectValue}
            onChange={e => {
              const val = e.target.value;
              onChangeSelected(val);
              if (val !== '__CUSTOM__') onChangeCustom('');
            }}
            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm"
          >
            <option value="">-- Select Article (Optional) --</option>
            {articleOptions.map(art => (
              <option key={art} value={art}>{art}</option>
            ))}
            <option value="__CUSTOM__">+ Type Custom Article / Style No.</option>
          </select>
        </label>
        {selectValue === '__CUSTOM__' && (
          <input
            type="text"
            value={effectiveCustom}
            onChange={e => {
              onChangeSelected('__CUSTOM__');
              onChangeCustom(e.target.value);
            }}
            placeholder="Enter article or style number (e.g. 720)"
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />
        )}
      </div>
    );
  };

  const renderOrderTable = (rows: StitchingOrder[]) => {
    const visibleIds = rows.map(r => r.id);
    const activeSelected = selectedOrderIds.filter(id => visibleIds.includes(id));
    const allOrdersSelected = rows.length > 0 && activeSelected.length === rows.length;

    return (
      <div className="space-y-3">
        {rows.length > 0 && (
          <BulkDeleteBar
            selectedCount={activeSelected.length}
            totalCount={visibleIds.length}
            allSelected={allOrdersSelected}
            itemLabel="orders"
            onToggleSelectAll={() =>
              setSelectedOrderIds(allOrdersSelected ? [] : visibleIds)
            }
            onClearSelection={() => setSelectedOrderIds([])}
            onDeleteSelected={() => setIsBulkOrderDeleteOpen(true)}
            deleteButtonLabel={`Bulk Delete (${activeSelected.length})`}
          />
        )}
        <div className="erp-mobile-only space-y-2.5">
          {rows.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white px-4 py-8 text-center text-sm text-slate-500">
              No stitching orders match the current filters.
            </div>
          ) : (
            <>
              {rows.map(order => {
                const isSelected = selectedOrderIds.includes(order.id);
                return (
                  <div
                    key={`mobile-${order.id}`}
                    className={`rounded-xl border border-slate-200 bg-white p-3 shadow-xs space-y-2 ${isSelected ? 'bg-blue-50/40 border-blue-300' : ''}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2 min-w-0">
                        {canDeleteRecords && (
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() =>
                              setSelectedOrderIds(prev =>
                                prev.includes(order.id) ? prev.filter(id => id !== order.id) : [...prev, order.id]
                              )
                            }
                            aria-label={`Select order ${order.orderNo}`}
                            className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-blue-600 cursor-pointer"
                          />
                        )}
                        <div className="min-w-0">
                          <div className="font-bold text-blue-700 text-sm erp-wrap-text">
                            {order.orderNo === 'Direct / Stock' ? 'Direct / Stock' : `#${order.orderNo}`}
                          </div>
                          <div className="text-xs font-semibold text-slate-800 erp-wrap-text">{order.stitcherName}</div>
                          <div className="text-[11px] text-slate-500 erp-wrap-text">
                            {order.customerName} &bull; {order.article}{order.size ? ` (${order.size})` : ''}
                          </div>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-sm font-black text-slate-900">{order.qty.toLocaleString()} Prs</div>
                        <div className="text-[11px] font-bold text-slate-700">{order.totalAmount ? formatCurrency(order.totalAmount) : '-'}</div>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 border-t border-slate-100 pt-2">
                      <span>{formatDate(order.issueDate)}{order.dueDate ? ` · Due ${formatDate(order.dueDate)}` : ''}</span>
                      <span>{order.rate ? `${formatCurrency(order.rate)} / pc` : 'Rate optional'}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <select
                        value={order.status}
                        onChange={event => void updateStatus(order.id, event.target.value as StitchingOrderStatus)}
                        className="flex-1 min-w-0 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-bold"
                      >
                        {['Pending', 'In Progress', 'Completed', 'Received', 'Returned', 'Cancelled', 'Customer Stock Created', 'Ready for Stitching', 'Packing'].map(status => (
                          <option key={status}>{status}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => printChallan(order)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-blue-50 px-2.5 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-100 cursor-pointer"
                      >
                        <Printer className="h-3.5 w-3.5" />Challan
                      </button>
                    </div>
                  </div>
                );
              })}
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 flex items-center justify-between text-xs font-black text-slate-900">
                <span>TOTAL ({rows.length} Orders)</span>
                <span className="font-mono">
                  {rows.reduce((s, r) => s + (Number(r.qty) || 0), 0).toLocaleString()} Prs · {formatCurrency(rows.reduce((s, r) => s + (Number(r.totalAmount) || 0), 0))}
                </span>
              </div>
            </>
          )}
        </div>

        <div className="erp-desktop-only">
          <DragScrollDiv className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full min-w-[950px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  {canDeleteRecords && (
                    <th className="w-10 px-3 py-3 text-center">
                      <input
                        type="checkbox"
                        checked={allOrdersSelected}
                        onChange={() => setSelectedOrderIds(allOrdersSelected ? [] : visibleIds)}
                        aria-label="Select all orders"
                        className="h-4 w-4 rounded border-slate-300 text-blue-600 cursor-pointer"
                      />
                    </th>
                  )}
                  <th className="px-4 py-3">Order / Article</th>
                  <th className="px-4 py-3">Stitcher</th>
                  <th className="px-4 py-3">Qty</th>
                  <th className="px-4 py-3">Rate / Total</th>
                  <th className="px-4 py-3">Issue / Due</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map(order => {
                  const isSelected = selectedOrderIds.includes(order.id);
                  return (
                    <tr key={order.id} className={`hover:bg-slate-50/80 ${isSelected ? 'bg-blue-50/40' : ''}`}>
                      {canDeleteRecords && (
                        <td className="px-3 py-3 text-center">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() =>
                              setSelectedOrderIds(prev =>
                                prev.includes(order.id) ? prev.filter(id => id !== order.id) : [...prev, order.id]
                              )
                            }
                            aria-label={`Select order ${order.orderNo}`}
                            className="h-4 w-4 rounded border-slate-300 text-blue-600 cursor-pointer"
                          />
                        </td>
                      )}
                      <td className="px-4 py-3">
                        <b className="block text-blue-700">{order.orderNo === 'Direct / Stock' ? 'Direct / Stock' : `#${order.orderNo}`}</b>
                        <span className="text-xs text-slate-500">{order.article}{order.size ? ` (${order.size})` : ''}</span>
                      </td>
                      <td className="px-4 py-3">
                        <b>{order.stitcherName}</b>
                        <span className="block text-xs text-slate-500">{order.customerName}</span>
                      </td>
                      <td className="px-4 py-3 font-bold">
                        {order.qty.toLocaleString()}
                        {order.size ? (
                          <span className="block text-xs font-normal text-slate-500">Size: {order.size}</span>
                        ) : (order.sizes.small || order.sizes.medium || order.sizes.large || order.sizes.xl) ? (
                          <span className="block text-xs font-normal text-slate-500">
                            S:{order.sizes.small} M:{order.sizes.medium} L:{order.sizes.large} XL:{order.sizes.xl}
                          </span>
                        ) : null}
                      </td>
                      <td className="px-4 py-3">
                        {order.rate ? `${formatCurrency(order.rate)} / pc` : 'Optional'}
                        <span className="block text-xs font-bold text-slate-700">{order.totalAmount ? formatCurrency(order.totalAmount) : '-'}</span>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        {formatDate(order.issueDate)}
                        {order.dueDate && <span className="block text-slate-500">Due {formatDate(order.dueDate)}</span>}
                      </td>
                      <td className="px-4 py-3">
                        <select
                          value={order.status}
                          onChange={event => void updateStatus(order.id, event.target.value as StitchingOrderStatus)}
                          className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-bold"
                        >
                          {['Pending', 'In Progress', 'Completed', 'Received', 'Returned', 'Cancelled', 'Customer Stock Created', 'Ready for Stitching', 'Packing'].map(status => (
                            <option key={status}>{status}</option>
                          ))}
                        </select>
                      </td>
                      <td className="px-4 py-3">
                        <button
                          onClick={() => printChallan(order)}
                          className="inline-flex items-center gap-1 rounded-lg bg-blue-50 px-2.5 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-100 cursor-pointer"
                        >
                          <Printer className="h-3.5 w-3.5" />Challan
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {rows.length === 0 && (
                  <tr><td colSpan={canDeleteRecords ? 8 : 7} className="px-4 py-10 text-center text-slate-500">No stitching orders match the current filters.</td></tr>
                )}
              </tbody>
              {rows.length > 0 && (
                <tfoot>
                  <tr className="border-t-2 border-slate-200 bg-slate-50 text-xs font-black text-slate-900">
                    <td colSpan={canDeleteRecords ? 3 : 2} className="px-4 py-3 uppercase">Total ({rows.length} Orders)</td>
                    <td className="px-4 py-3 font-mono">{rows.reduce((s, r) => s + (Number(r.qty) || 0), 0).toLocaleString()} Pairs</td>
                    <td className="px-4 py-3 font-mono">{formatCurrency(rows.reduce((s, r) => s + (Number(r.totalAmount) || 0), 0))}</td>
                    <td colSpan={3}></td>
                  </tr>
                </tfoot>
              )}
            </table>
          </DragScrollDiv>
        </div>
      </div>
    );
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6 pb-12 w-full min-w-0 overflow-x-hidden">
      {/* PLACE A: Clean top of Stitching Management page (no action buttons on main page) */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-black text-slate-900">Stitching Management</h1>
          <p className="mt-1 text-sm text-slate-500">Leather Gloves Manufacturing ERP System</p>
        </div>
      </div>

      {/* Clean 2-Tab Paper-Register Header (MAKER vs STITCHING WORKER) */}
      {!isSummaryViewOpen && (
        <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className={`grid gap-2 w-full sm:w-auto ${hasProductStitchers ? 'grid-cols-3' : 'grid-cols-2'}`}>
              {stitcherCategories.map(category => {
                const selected = stitcherCategory === category.id;
                const activeCount = stitchers.filter(stitcher =>
                  belongsToStitcherCategory(stitcher, category.id) && stitcher.isActive !== false
                ).length;
                return (
                  <button
                    key={category.id}
                    type="button"
                    onClick={() => {
                      setStitcherCategory(category.id);
                      if (view !== 'register' && view !== 'khata') {
                        navigateToStitchingSection('khata');
                      } else if (selectedStitcherId) {
                        navigateToStitchingSection(view);
                      }
                    }}
                    className={`rounded-xl border-2 px-4 py-2.5 text-left transition-all cursor-pointer ${
                      selected
                        ? 'border-blue-600 bg-blue-600 text-white shadow-sm'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-blue-300 hover:bg-blue-50/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-xs sm:text-sm font-black tracking-wide">{category.title}</span>
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${selected ? 'bg-white/20 text-white' : 'bg-white text-slate-600 border border-slate-200'}`}>
                        {activeCount}
                      </span>
                    </div>
                    <p className={`text-[10px] mt-0.5 ${selected ? 'text-blue-100' : 'text-slate-500'}`}>
                      {category.subtitle}
                    </p>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold">
              <button
                type="button"
                onClick={() => navigateToStitchingSection('khata')}
                className={`rounded-lg px-3 py-1.5 transition cursor-pointer ${view === 'khata' && !selectedStitcherId ? 'bg-blue-100 text-blue-800' : 'text-slate-600 hover:bg-slate-100'}`}
              >
                Roster &amp; Ledgers
              </button>
              <button
                type="button"
                onClick={() => navigateToStitchingSection('register')}
                className={`rounded-lg px-3 py-1.5 transition cursor-pointer ${view === 'register' ? 'bg-blue-100 text-blue-800' : 'text-slate-600 hover:bg-slate-100'}`}
              >
                Paper Register
              </button>
              <button
                type="button"
                onClick={() => navigateToStitchingSection('orders')}
                className={`rounded-lg px-3 py-1.5 transition cursor-pointer ${view === 'orders' ? 'bg-blue-100 text-blue-800' : 'text-slate-600 hover:bg-slate-100'}`}
              >
                All Orders
              </button>
              <button
                type="button"
                onClick={() => navigateToStitchingSection('dashboard')}
                className={`rounded-lg px-3 py-1.5 transition cursor-pointer ${view === 'dashboard' ? 'bg-blue-100 text-blue-800' : 'text-slate-600 hover:bg-slate-100'}`}
              >
                Dashboard
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PAPER REGISTER VIEW (Strict separation: MAKER vs STITCHING WORKER) */}
      {view === 'register' && (
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="space-y-4 border-b border-slate-200 p-4 sm:p-5">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div>
                <h2 className="text-lg font-black text-slate-900">
                  {stitcherCategory === 'stitching_maker'
                    ? 'Maker Paper Register (Direct Buyer / Company)'
                    : stitcherCategory === 'factory_worker'
                      ? 'Stitching Worker Paper Register (Factory Stitching)'
                      : 'Product Fabrication Register'}
                </h2>
                <p className="text-xs text-slate-500">
                  {stitcherCategory === 'stitching_maker'
                    ? 'Maker Sent, Received, Balance, Rate, and Total Amount.'
                    : 'Factory Worker Issued, Received, Balance, Rate / Pair, Synced Advance, and Total Payment.'}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const firstInCat = stitchers.find(s => belongsToStitcherCategory(s, stitcherCategory));
                    openGiveModal(firstInCat?.id);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-orange-500 px-3 py-2 text-xs font-bold text-white hover:bg-orange-600 cursor-pointer"
                >
                  <ArrowUpRight className="h-3.5 w-3.5" />+ Give
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const firstInCat = stitchers.find(s => belongsToStitcherCategory(s, stitcherCategory));
                    openReceiveModal(firstInCat?.id);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700 cursor-pointer"
                >
                  <ArrowDownLeft className="h-3.5 w-3.5" />+ Receive
                </button>
                <button
                  type="button"
                  onClick={exportPaperRegisterPdf}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3 py-2 text-xs font-bold text-white hover:bg-blue-700 cursor-pointer"
                >
                  <Printer className="h-3.5 w-3.5" />Export PDF
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[220px] flex-1">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  value={stitcherSearch}
                  onChange={e => setStitcherSearch(e.target.value)}
                  placeholder="Search Date, Name, Article, Order, Size, Qty, Rate..."
                  className="w-full rounded-xl border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs sm:text-sm"
                />
              </div>
              <select
                value={mainDateFilter}
                onChange={e => setMainDateFilter(e.target.value as StitchingDateFilter)}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold sm:text-sm"
              >
                {STITCHING_DATE_FILTERS.map(f => <option key={f} value={f}>{f}</option>)}
              </select>
              {mainDateFilter === 'Custom Date Range' && (
                <div className="flex flex-wrap items-center gap-2">
                  <input type="date" value={mainFromDate} onChange={e => setMainFromDate(e.target.value)} className="rounded-xl border border-slate-300 px-2.5 py-1.5 text-xs" />
                  <input type="date" value={mainToDate} onChange={e => setMainToDate(e.target.value)} className="rounded-xl border border-slate-300 px-2.5 py-1.5 text-xs" />
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2">
                <span className="block text-[10px] font-bold uppercase text-amber-800">{stitcherCategory === 'stitching_maker' ? 'Total Sent' : 'Total Issued'}</span>
                <p className="font-mono text-sm font-black text-amber-700">{paperRegisterData.totalSent.toLocaleString()} Prs</p>
              </div>
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2">
                <span className="block text-[10px] font-bold uppercase text-emerald-800">Total Received</span>
                <p className="font-mono text-sm font-black text-emerald-700">{paperRegisterData.totalReceived.toLocaleString()} Prs</p>
              </div>
              <div className="rounded-xl border border-blue-200 bg-blue-50/70 px-3 py-2">
                <span className="block text-[10px] font-bold uppercase text-blue-800">Pending Balance</span>
                <p className="font-mono text-sm font-black text-blue-700">{paperRegisterData.totalPending.toLocaleString()} Prs</p>
              </div>
              <div className="rounded-xl border border-purple-200 bg-purple-50/70 px-3 py-2">
                <span className="block text-[10px] font-bold uppercase text-purple-800">Synced Advance</span>
                <p className="font-mono text-sm font-black text-purple-700">Rs. {paperRegisterData.totalAdvance.toLocaleString()}</p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
                <span className="block text-[10px] font-bold uppercase text-slate-600">{stitcherCategory === 'stitching_maker' ? 'Total Amount' : 'Total Payment'}</span>
                <p className="font-mono text-sm font-black text-slate-900">Rs. {paperRegisterData.totalPayment.toLocaleString()}</p>
              </div>
            </div>
          </div>

          <DragScrollDiv className="overflow-x-auto">
            <table className="w-full min-w-[960px] border-collapse text-left text-xs">
              <thead>
                <tr className="bg-blue-600 text-white uppercase text-[10px] font-black tracking-wider">
                  <th className="border border-blue-500 px-3 py-2.5">Date</th>
                  <th className="border border-blue-500 px-3 py-2.5">{stitcherCategory === 'stitching_maker' ? 'Maker Name' : 'Stitching Worker'}</th>
                  <th className="border border-blue-500 px-3 py-2.5">Article</th>
                  {stitcherCategory === 'stitching_maker' && <th className="border border-blue-500 px-3 py-2.5">Order No.</th>}
                  <th className="border border-blue-500 px-3 py-2.5 text-center">Size</th>
                  <th className="border border-blue-500 px-3 py-2.5 text-right">{stitcherCategory === 'stitching_maker' ? 'Sent' : 'Issued'}</th>
                  <th className="border border-blue-500 px-3 py-2.5 text-right">Received</th>
                  <th className="border border-blue-500 px-3 py-2.5 text-right">Balance</th>
                  <th className="border border-blue-500 px-3 py-2.5 text-right">{stitcherCategory === 'stitching_maker' ? 'Rate' : 'Rate / Pair'}</th>
                  {stitcherCategory !== 'stitching_maker' && <th className="border border-blue-500 px-3 py-2.5 text-right">Advance</th>}
                  <th className="border border-blue-500 px-3 py-2.5 text-right">{stitcherCategory === 'stitching_maker' ? 'Total Amount' : 'Total Payment'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {paperRegisterData.rows.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="px-4 py-10 text-center text-slate-500">
                      No paper register entries found for {stitcherCategory === 'stitching_maker' ? 'Makers' : 'Stitching Workers'}.
                    </td>
                  </tr>
                ) : (
                  paperRegisterData.rows.map((r, idx) => {
                    const targetStitcher = stitchers.find(s => s.id === r.stitcherId);
                    return (
                      <tr key={r.id} className={idx % 2 === 1 ? 'bg-slate-50/70 hover:bg-blue-50/40' : 'bg-white hover:bg-blue-50/40'}>
                        <td className="border border-slate-200 px-3 py-2 font-mono whitespace-nowrap">{formatDate(r.date)}</td>
                        <td className="border border-slate-200 px-3 py-2 font-bold text-blue-700">
                          {targetStitcher ? (
                            <button type="button" onClick={() => openStitcherKhata(targetStitcher)} className="hover:underline text-left cursor-pointer">
                              {r.stitcherName}
                            </button>
                          ) : r.stitcherName}
                        </td>
                        <td className="border border-slate-200 px-3 py-2 font-semibold text-slate-900">{r.article}</td>
                        {stitcherCategory === 'stitching_maker' && (
                          <td className="border border-slate-200 px-3 py-2 text-slate-600">{r.orderNo}</td>
                        )}
                        <td className="border border-slate-200 px-3 py-2 text-center">{r.size}</td>
                        <td className="border border-slate-200 px-3 py-2 text-right font-mono font-bold text-orange-600">
                          {r.sent > 0 ? r.sent.toLocaleString() : '-'}
                        </td>
                        <td className="border border-slate-200 px-3 py-2 text-right font-mono font-bold text-emerald-700">
                          {r.received > 0 ? r.received.toLocaleString() : r.returned > 0 ? <span className="text-rose-600">-{r.returned.toLocaleString()} Ret</span> : '-'}
                        </td>
                        <td className="border border-slate-200 px-3 py-2 text-right font-mono font-black text-blue-800">
                          {r.balance.toLocaleString()}
                        </td>
                        <td className="border border-slate-200 px-3 py-2 text-right font-mono text-slate-700">
                          {r.rate ? formatCurrency(r.rate) : '-'}
                        </td>
                        {stitcherCategory !== 'stitching_maker' && (
                          <td className="border border-slate-200 px-3 py-2 text-right font-mono font-bold text-purple-700">
                            Rs. {r.advanceBalance.toLocaleString()}
                          </td>
                        )}
                        <td className="border border-slate-200 px-3 py-2 text-right font-mono font-black text-slate-900">
                          {r.totalAmount ? formatCurrency(Math.abs(r.totalAmount)) : '-'}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              {paperRegisterData.rows.length > 0 && (
                <tfoot>
                  <tr className="bg-slate-100 font-black text-slate-900">
                    <td colSpan={stitcherCategory === 'stitching_maker' ? 5 : 4} className="border border-slate-300 px-3 py-2.5 uppercase">
                      TOTAL ({paperRegisterData.rows.length} Entries)
                    </td>
                    <td className="border border-slate-300 px-3 py-2.5 text-right font-mono text-orange-700">{paperRegisterData.totalSent.toLocaleString()}</td>
                    <td className="border border-slate-300 px-3 py-2.5 text-right font-mono text-emerald-700">{paperRegisterData.totalReceived.toLocaleString()}</td>
                    <td className="border border-slate-300 px-3 py-2.5 text-right font-mono text-blue-800">{paperRegisterData.totalPending.toLocaleString()}</td>
                    <td className="border border-slate-300 px-3 py-2.5"></td>
                    {stitcherCategory !== 'stitching_maker' && (
                      <td className="border border-slate-300 px-3 py-2.5 text-right font-mono text-purple-700">Rs. {paperRegisterData.totalAdvance.toLocaleString()}</td>
                    )}
                    <td className="border border-slate-300 px-3 py-2.5 text-right font-mono">Rs. {paperRegisterData.totalPayment.toLocaleString()}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </DragScrollDiv>
        </section>
      )}

      {view === 'dashboard' && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[
              { label: 'Total Stitching Orders', value: metrics.total, icon: FileText, color: 'text-blue-600' },
              { label: 'Pending Stitching', value: metrics.pending, icon: Clock3, color: 'text-amber-600' },
              { label: 'Completed Today', value: metrics.completedToday, icon: CheckCircle2, color: 'text-emerald-600' },
              { label: 'Active Stitchers', value: metrics.activeStitchers, icon: UserRound, color: 'text-violet-600' }
            ].map(card => {
              const Icon = card.icon;
              return (
                <div key={card.label} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-500">{card.label}</span>
                    <Icon className={`h-5 w-5 ${card.color}`} />
                  </div>
                  <p className="mt-3 text-2xl font-black text-slate-900">{card.value}</p>
                </div>
              );
            })}
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-black text-slate-900">Recent Stitching Activity</h2>
                <p className="text-xs text-slate-500">Latest stitching assignments and progress</p>
              </div>
              <button onClick={() => navigateToStitchingSection('orders')} className="text-xs font-bold text-blue-700 hover:underline">View all orders</button>
            </div>
            {renderOrderTable(stitchingOrders.slice(0, 8))}
          </div>
        </>
      )}

      {(view === 'orders' || view === 'ready') && (
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-black text-slate-900">{view === 'ready' ? 'Ready for Stitching' : 'All Stitching Orders'}</h2>
              <p className="text-xs text-slate-500">{view === 'ready' ? 'Customer orders with cutting completed or received.' : 'Search and filter all stitching assignments.'}</p>
            </div>
            {view === 'ready' && <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700">{readyOrders.length} Ready Orders</span>}
          </div>
          {view === 'ready' && (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {readyOrders.map(order => (
                <div key={order.id} className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3">
                  <div className="min-w-0">
                    <b className="text-sm text-slate-900">#{order.orderNo}</b>
                    <p className="truncate text-xs text-slate-600">{order.customerName} · {order.totalPairs} pairs</p>
                  </div>
                  <button onClick={() => openGiveModal(undefined, order.id)} className="shrink-0 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700">Assign</button>
                </div>
              ))}
              {readyOrders.length === 0 && (
                <p className="rounded-xl border border-dashed border-slate-300 p-5 text-center text-sm text-slate-500 sm:col-span-2 lg:col-span-3">
                  No completed cutting orders are ready for stitching yet.
                </p>
              )}
            </div>
          )}
          <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-6">
            <label className="relative">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search Date, Article, Size, Qty, Rate..." className="w-full rounded-xl border border-slate-200 py-2 pl-9 pr-3 text-xs" />
            </label>
            <select value={orderDateFilter} onChange={event => setOrderDateFilter(event.target.value as StitchingDateFilter)} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold">
              {STITCHING_DATE_FILTERS.map(f => <option key={f} value={f}>{f}</option>)}
            </select>
            <select value={statusFilter} onChange={event => setStatusFilter(event.target.value)} className="rounded-xl border border-slate-200 px-3 py-2 text-xs">
              <option value="all">All statuses</option>
              {['Pending', 'In Progress', 'Completed', 'Received', 'Returned', 'Cancelled', 'Customer Stock Created', 'Ready for Stitching', 'Packing'].map(status => (
                <option key={status}>{status}</option>
              ))}
            </select>
            <select value={stitcherFilter} onChange={event => setStitcherFilter(event.target.value)} className="rounded-xl border border-slate-200 px-3 py-2 text-xs">
              <option value="all">All stitchers</option>
              {stitchers.map(stitcher => <option key={stitcher.id} value={stitcher.id}>{stitcher.name}</option>)}
            </select>
            <input value={articleFilter} onChange={event => setArticleFilter(event.target.value)} placeholder="Article" className="rounded-xl border border-slate-200 px-3 py-2 text-xs" />
            {orderDateFilter === 'Custom Date Range' && (
              <div className="flex items-center gap-1.5">
                <input type="date" value={fromDate} onChange={event => setFromDate(event.target.value)} className="w-full rounded-xl border border-slate-200 px-2 py-2 text-xs" aria-label="From date" />
                <input type="date" value={toDate} onChange={event => setToDate(event.target.value)} className="w-full rounded-xl border border-slate-200 px-2 py-2 text-xs" aria-label="To date" />
              </div>
            )}
          </div>
          {renderOrderTable(view === 'ready' ? orderRows.filter(row => readyOrderIds.has(row.orderId)) : orderRows)}
        </section>
      )}

      {view === 'khata' && (selectedStitcher ? (
        isSummaryViewOpen ? (
          /* ONE COMBINED EXCEL-STYLE SUMMARY PAGE (LIKE HAND-WRITTEN COPY ON PAPER) */
          <section className="rounded-2xl border border-slate-300 bg-white p-5 shadow-sm sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-300 pb-4">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setIsSummaryViewOpen(false)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-400 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 hover:bg-slate-100 cursor-pointer"
                >
                  <ArrowLeft className="h-4 w-4" />
                  Back
                </button>
                <h2 className="text-xl font-black text-slate-900 sm:text-2xl">
                  Stitching Summary - {selectedStitcher.name}
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={exportSummaryExcel}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700 cursor-pointer"
                >
                  <FileSpreadsheet className="h-4 w-4" />
                  Export to Excel
                </button>
                <button
                  type="button"
                  onClick={exportSummaryPdf}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-blue-700 cursor-pointer"
                >
                  <Printer className="h-4 w-4" />
                  Export PDF
                </button>
              </div>
            </div>

            {/* Search + All Time Date Filter + Article Filter Strip */}
            <div className="mt-4 flex flex-wrap items-end gap-3 border-b border-slate-200 pb-4">
              <div className="min-w-[220px] flex-1">
                <label className="block text-[11px] font-bold text-slate-700">Search Summary</label>
                <div className="relative mt-1">
                  <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="search"
                    value={summarySearch}
                    onChange={e => setSummarySearch(e.target.value)}
                    placeholder="Search Date, Article, Size, Qty, Rate..."
                    className="w-full rounded border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700">Date Range</label>
                <select
                  value={summaryDateFilter}
                  onChange={e => handleSummaryDateFilterChange(e.target.value as StitchingDateFilter)}
                  className="mt-1 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold"
                >
                  {STITCHING_DATE_FILTERS.map(f => (
                    <option key={f} value={f}>{f}</option>
                  ))}
                </select>
              </div>
              {summaryDateFilter === 'Custom Date Range' && (
                <>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700">From Date</label>
                    <input
                      type="date"
                      value={summaryFromDate}
                      onChange={e => setSummaryFromDate(e.target.value)}
                      className="mt-1 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700">To Date</label>
                    <input
                      type="date"
                      value={summaryToDate}
                      onChange={e => setSummaryToDate(e.target.value)}
                      className="mt-1 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>
                </>
              )}
              <div>
                <label className="block text-[11px] font-bold text-slate-700">Filter by Article</label>
                <select
                  value={summaryArticleFilter}
                  onChange={e => setSummaryArticleFilter(e.target.value)}
                  className="mt-1 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold"
                >
                  <option value="all">All Articles</option>
                  {stitcherSummaryArticleOptions.map(a => (
                    <option key={a.key} value={a.key}>{a.label}</option>
                  ))}
                </select>
              </div>
            </div>

            {combinedSummaryData.rows.length > 0 && (() => {
              const visibleIds = combinedSummaryData.rows.map(r => r.id);
              const activeSelected = selectedSummaryIds.filter(id => visibleIds.includes(id));
              return (
                <div className="mt-3">
                  <BulkDeleteBar
                    selectedCount={activeSelected.length}
                    totalCount={visibleIds.length}
                    allSelected={activeSelected.length === visibleIds.length && visibleIds.length > 0}
                    itemLabel="entries"
                    onToggleSelectAll={() =>
                      setSelectedSummaryIds(
                        activeSelected.length === visibleIds.length && visibleIds.length > 0 ? [] : visibleIds
                      )
                    }
                    onClearSelection={() => setSelectedSummaryIds([])}
                    onDeleteSelected={() => setIsBulkSummaryDeleteOpen(true)}
                    deleteButtonLabel={`Bulk Delete (${activeSelected.length})`}
                  />
                </div>
              );
            })()}

            {/* ONE SINGLE COMBINED TABLE: Checkbox | Date | Article | Size | Giving | Receive | Return | Balance */}
            <DragScrollDiv className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[820px] border-collapse border-2 border-slate-900 bg-white text-xs sm:text-sm">
                <thead>
                  <tr className="bg-slate-100 text-slate-900">
                    {canDeleteRecords && (
                      <th className="w-10 border border-slate-900 px-2 py-2.5 text-center">
                        <input
                          type="checkbox"
                          checked={
                            combinedSummaryData.rows.length > 0 &&
                            combinedSummaryData.rows.every(r => selectedSummaryIds.includes(r.id))
                          }
                          onChange={() => {
                            const visibleIds = combinedSummaryData.rows.map(r => r.id);
                            const allSel = visibleIds.length > 0 && visibleIds.every(id => selectedSummaryIds.includes(id));
                            setSelectedSummaryIds(allSel ? [] : visibleIds);
                          }}
                          aria-label="Select all summary entries"
                          className="h-4 w-4 rounded border-slate-400 text-blue-600 cursor-pointer"
                        />
                      </th>
                    )}
                    <th className="border border-slate-900 px-3 py-2.5 text-left font-black">Date</th>
                    <th className="border border-slate-900 px-3 py-2.5 text-left font-black">Article</th>
                    <th className="border border-slate-900 px-3 py-2.5 text-left font-black">Size</th>
                    <th className="border border-slate-900 px-3 py-2.5 text-right font-black">Giving</th>
                    <th className="border border-slate-900 px-3 py-2.5 text-right font-black">Receive</th>
                    <th className="border border-slate-900 px-3 py-2.5 text-right font-black">Return</th>
                    <th className="border border-slate-900 px-3 py-2.5 text-right font-black">Balance</th>
                  </tr>
                </thead>
                <tbody>
                  {combinedSummaryData.rows.length === 0 ? (
                    <tr>
                      <td colSpan={canDeleteRecords ? 8 : 7} className="border border-slate-900 px-4 py-8 text-center text-slate-500">
                        No entries found for {selectedStitcher.name} in the selected filter.
                      </td>
                    </tr>
                  ) : (
                    combinedSummaryData.rows.map((r, rowIdx) => {
                      const isChecked = selectedSummaryIds.includes(r.id);
                      return (
                        <tr key={r.id} className={`${isChecked ? 'bg-blue-50/60' : rowIdx % 2 === 1 ? 'bg-slate-50/80 hover:bg-slate-100/70' : 'bg-white hover:bg-slate-50'}`}>
                          {canDeleteRecords && (
                            <td className="border border-slate-900 px-2 py-2 text-center">
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() =>
                                  setSelectedSummaryIds(prev =>
                                    prev.includes(r.id) ? prev.filter(id => id !== r.id) : [...prev, r.id]
                                  )
                                }
                                aria-label={`Select ${r.article} on ${r.date}`}
                                className="h-4 w-4 rounded border-slate-400 text-blue-600 cursor-pointer"
                              />
                            </td>
                          )}
                          <td className="border border-slate-900 px-3 py-2 font-mono whitespace-nowrap">{formatDate(r.date)}</td>
                          <td className="border border-slate-900 px-3 py-2 font-bold text-slate-900">{r.article}</td>
                          <td className="border border-slate-900 px-3 py-2 text-center">{r.size}</td>
                          <td className="border border-slate-900 px-3 py-2 text-right font-mono font-bold text-slate-900">
                            {r.giving !== null ? r.giving.toLocaleString() : '-'}
                          </td>
                          <td className="border border-slate-900 px-3 py-2 text-right font-mono font-bold text-emerald-700">
                            {r.receive !== null ? r.receive.toLocaleString() : '-'}
                          </td>
                          <td className="border border-slate-900 px-3 py-2 text-right font-mono font-black">
                            {r.attachedReturns.length > 0 ? (
                              <div className="space-y-0.5 text-rose-600">
                                {r.attachedReturns.map(ret => (
                                  <div key={ret.id}>
                                    -{ret.qty.toLocaleString()} {ret.reason}
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <span className="text-slate-400">-</span>
                            )}
                          </td>
                          <td className="border border-slate-900 px-3 py-2 text-right font-mono font-black text-slate-900">
                            {r.finalBalance.toLocaleString()}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-100 font-black text-slate-900">
                    <td colSpan={canDeleteRecords ? 4 : 3} className="border-2 border-slate-900 px-3 py-2.5 text-left uppercase">
                      Total
                    </td>
                    <td className="border-2 border-slate-900 px-3 py-2.5 text-right font-mono">
                      <div>{combinedSummaryData.totalGiving.toLocaleString()}</div>
                      {combinedSummaryData.totalReturn > 0 && (
                        <div className="text-[11px] font-bold text-slate-700">
                          Net Gaya: {Math.max(0, combinedSummaryData.totalGiving - combinedSummaryData.totalReturn).toLocaleString()}
                        </div>
                      )}
                    </td>
                    <td className="border-2 border-slate-900 px-3 py-2.5 text-right font-mono text-emerald-800">
                      <div>{combinedSummaryData.totalReceive.toLocaleString()}</div>
                    </td>
                    <td className="border-2 border-slate-900 px-3 py-2.5 text-right font-mono text-rose-600">
                      {combinedSummaryData.totalReturn > 0 ? `-${combinedSummaryData.totalReturn.toLocaleString()}` : '0'}
                    </td>
                    <td className="border-2 border-slate-900 px-3 py-2.5 text-right font-mono text-blue-800">
                      {combinedSummaryData.totalBalance.toLocaleString()}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </DragScrollDiv>
          </section>
        ) : (
          /* INDIVIDUAL STITCHER LEDGER VIEW (PLACE C) */
          <div className="space-y-6">
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => navigateToStitchingSection('khata')}
                    className="rounded-xl border border-slate-200 p-2.5 text-slate-700 transition hover:bg-slate-100 cursor-pointer"
                    title="Back to Stitcher List"
                  >
                    <ArrowLeft className="h-5 w-5" />
                  </button>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="rounded-md bg-amber-100 px-2 py-0.5 text-xs font-bold uppercase text-amber-800">Stitching Ledger</span>
                      <span className="font-mono text-xs text-slate-500">ID: #{selectedStitcher.id.slice(-6)}</span>
                    </div>
                    <h2 className="mt-0.5 text-xl font-black text-slate-900 sm:text-2xl">Ledger - {selectedStitcher.name}</h2>
                    {selectedStitcher.phone && <p className="mt-0.5 text-xs text-slate-500">Phone: {selectedStitcher.phone}</p>}
                  </div>
                </div>

                {/* PLACE C: Top line inside single Stitcher Ledger — Give | Receive | Return | Cash In | Cash Out | Cash Book */}
                <div className="flex flex-wrap xl:flex-nowrap items-center gap-2 overflow-x-auto">
                  {renderThreeActionButtons(selectedStitcher.id, true)}
                </div>
              </div>

              {/* 4 Clickable Top Summary Cards (Total Giving, Total Receive, Total Balance, Synced Advance Balance) */}
              <div className="mt-6 grid grid-cols-1 gap-3.5 border-t border-slate-100 pt-5 sm:grid-cols-2 xl:grid-cols-4">
                <button
                  type="button"
                  onClick={() => setHistoryViewMode(prev => prev === 'ISSUE' ? 'ALL' : 'ISSUE')}
                  className={`rounded-xl border p-4 text-left transition cursor-pointer ${historyViewMode === 'ISSUE' ? 'border-amber-500 bg-amber-100/80 ring-2 ring-amber-400' : 'border-amber-200 bg-amber-50/80 hover:border-amber-400'}`}
                >
                  <span className="block text-[11px] font-bold uppercase tracking-wider text-amber-800">Total Giving (Click History)</span>
                  <div className="mt-1 font-mono text-2xl font-black text-amber-700">
                    {ledgerDisplayStats.totalIssued.toLocaleString()} <span className="text-xs font-normal text-slate-500">Pairs</span>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-600">
                    {historyViewMode === 'ISSUE' ? 'Showing Giving History Only' : 'Click to view Giving History only'}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setHistoryViewMode(prev => prev === 'RECEIVE' ? 'ALL' : 'RECEIVE')}
                  className={`rounded-xl border p-4 text-left transition cursor-pointer ${historyViewMode === 'RECEIVE' ? 'border-emerald-500 bg-emerald-100/80 ring-2 ring-emerald-400' : 'border-emerald-200 bg-emerald-50/80 hover:border-emerald-400'}`}
                >
                  <span className="block text-[11px] font-bold uppercase tracking-wider text-emerald-800">Total Received (Click History)</span>
                  <div className="mt-1 font-mono text-2xl font-black text-emerald-700">
                    {ledgerDisplayStats.totalReceived.toLocaleString()} <span className="text-xs font-normal text-slate-500">Pairs</span>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-600">
                    {ledgerDisplayStats.totalReturned > 0
                      ? `Wapsi: ${ledgerDisplayStats.totalReturned.toLocaleString()} | Net Received: ${ledgerDisplayStats.netReceived.toLocaleString()} Pairs`
                      : `Net Received: ${ledgerDisplayStats.netReceived.toLocaleString()} Pairs`}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setHistoryViewMode('ALL')}
                  className={`rounded-xl border p-4 text-left transition cursor-pointer ${historyViewMode === 'ALL' ? 'border-blue-500 bg-blue-100/70 ring-2 ring-blue-400' : 'border-blue-200 bg-blue-50/80 hover:border-blue-400'}`}
                >
                  <span className="block text-[11px] font-bold uppercase tracking-wider text-blue-800">Total Balance</span>
                  <div className="mt-1 font-mono text-2xl font-black text-blue-700">
                    {ledgerDisplayStats.pendingBalance.toLocaleString()} <span className="text-xs font-normal text-slate-500">Pairs</span>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-600">Per-Article Net Gaya (Gaya - Wapsi) - Aayi</p>
                </button>

                <div className="rounded-xl border border-purple-200 bg-purple-50/80 p-4 text-left flex flex-col justify-between">
                  <div className="flex items-center justify-between gap-2">
                    <span className="block text-[11px] font-bold uppercase tracking-wider text-purple-800">Advance Balance (Synced)</span>
                    <button
                      type="button"
                      onClick={() => {
                        setLinkAdvanceSearch('');
                        setIsLinkAdvanceOpen(true);
                      }}
                      className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-0.5 text-[10px] font-bold text-purple-700 border border-purple-200 hover:bg-purple-100 cursor-pointer"
                    >
                      <Link2 className="h-3 w-3" />
                      {selectedStitcherAdvanceSummary.party ? 'Change Link' : 'Link Party'}
                    </button>
                  </div>
                  <div className="mt-1 font-mono text-2xl font-black text-purple-700">
                    Rs. {selectedStitcherAdvanceSummary.balance.toLocaleString()}
                  </div>
                  <p className="mt-1 text-[11px] text-slate-600">
                    {selectedStitcherAdvanceSummary.party
                      ? `Synced: ${selectedStitcherAdvanceSummary.party.name} (Adv: Rs. ${selectedStitcherAdvanceSummary.totalAdvance.toLocaleString()})`
                      : 'Add Advance auto-creates & links Maker Advance'}
                  </p>
                </div>
              </div>

            </section>

            {/* SYNCED MAKER ADVANCE LEDGER SECTION (2-Way Sync with Advance Ledger) */}
            {(selectedStitcherAdvanceRows.length > 0 || selectedStitcherAdvanceSummary.party) && (
              <section className="overflow-hidden rounded-2xl border border-purple-200 bg-white shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-purple-100 bg-purple-50/50 px-4 py-3 sm:px-5">
                  <div>
                    <h3 className="text-sm font-black text-purple-900">
                      Synced Maker Advance Ledger ({selectedStitcherAdvanceSummary.party?.name || selectedStitcher.name})
                    </h3>
                    <p className="text-[11px] text-purple-700">
                      Two-way synced with Advance Ledger · Given: Rs. {selectedStitcherAdvanceSummary.totalAdvance.toLocaleString()} · Deducted: Rs. {selectedStitcherAdvanceSummary.used.toLocaleString()} · Balance: Rs. {selectedStitcherAdvanceSummary.balance.toLocaleString()}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openStitcherAdvanceModal('give')}
                      className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-700 cursor-pointer"
                    >
                      + Add Advance
                    </button>
                    <button
                      type="button"
                      onClick={() => openStitcherAdvanceModal('deduct')}
                      className="rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-50 cursor-pointer"
                    >
                      Deduct Advance
                    </button>
                  </div>
                </div>
                {selectedStitcherAdvanceRows.length === 0 ? (
                  <div className="p-4 text-center text-xs text-slate-500">
                    Linked to Advance Ledger party <b>{selectedStitcherAdvanceSummary.party?.name}</b>. No advance transactions recorded yet.
                  </div>
                ) : (
                  <DragScrollDiv className="overflow-x-auto">
                    <table className="w-full min-w-[640px] text-left text-xs">
                      <thead className="bg-slate-50 text-[10px] font-bold uppercase text-slate-500 border-b border-slate-200">
                        <tr>
                          <th className="px-4 py-2.5">Date</th>
                          <th className="px-4 py-2.5">Detail / Note</th>
                          <th className="px-4 py-2.5 text-right">Advance Given</th>
                          <th className="px-4 py-2.5 text-right">Deducted</th>
                          <th className="px-4 py-2.5 text-right">Advance Balance</th>
                          {canDeleteRecords && <th className="w-14 px-3 py-2.5 text-center">Del</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {selectedStitcherAdvanceRows.map(adv => {
                          const amt = Number(adv.amount) || 0;
                          return (
                            <tr key={adv.id} className="hover:bg-slate-50">
                              <td className="px-4 py-2.5 font-mono whitespace-nowrap">{formatDate(adv.date)}</td>
                              <td className="px-4 py-2.5 text-slate-700">{adv.note || (amt >= 0 ? 'Advance Given' : 'Advance Deducted')}</td>
                              <td className="px-4 py-2.5 text-right font-mono font-bold text-rose-600">
                                {amt > 0 ? `Rs. ${amt.toLocaleString()}` : '-'}
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono font-bold text-emerald-700">
                                {amt < 0 ? `Rs. ${Math.abs(amt).toLocaleString()}` : '-'}
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono font-black text-slate-900">
                                Rs. {adv.runningBalance.toLocaleString()}
                              </td>
                              {canDeleteRecords && (
                                <td className="px-3 py-2.5 text-center">
                                  <button
                                    type="button"
                                    onClick={() => setDeletingAdvanceEntry(adv)}
                                    className="rounded p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                                    title="Delete advance entry"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </td>
                              )}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </DragScrollDiv>
                )}
              </section>
            )}

            {/* Notebook Ledger / Filtered History View */}
            <section id="stitching-notebook-ledger" className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="space-y-3 border-b border-slate-200 p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">
                      {historyViewMode === 'ISSUE'
                        ? `Giving History Only · ${selectedStitcher.name}`
                        : historyViewMode === 'RECEIVE'
                          ? `Receive History Only · ${selectedStitcher.name}`
                          : `Notebook Ledger · ${selectedStitcher.name}`}
                    </h3>
                    <p className="text-xs text-slate-500">Showing ONLY {selectedStitcher.name} entries. Returns appear inside their parent Receive row.</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button onClick={() => setIsDatePdfModalOpen(true)} className="rounded-lg bg-orange-500 px-3 py-2 text-xs font-bold text-white hover:bg-orange-600 cursor-pointer">Date-Range PDF</button>
                    <button onClick={printKhata} className="rounded-lg bg-blue-600 px-3 py-2 text-xs font-bold text-white hover:bg-blue-700 cursor-pointer">Full Ledger PDF</button>
                    <button onClick={() => void exportKhata()} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700 cursor-pointer"><Download className="h-3.5 w-3.5" />Excel</button>
                    <button
                      type="button"
                      onClick={() => {
                        setSummaryDateFilter('All Time');
                        setSummarySearch('');
                        setSummaryFromDate('');
                        setSummaryToDate('');
                        setSummaryArticleFilter('all');
                        setSelectedSummaryIds([]);
                        setIsSummaryViewOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-blue-600 bg-blue-50 px-3 py-2 text-xs font-bold text-blue-700 hover:bg-blue-100 cursor-pointer"
                    >
                      <FileSpreadsheet className="h-3.5 w-3.5" />Summary
                    </button>
                  </div>
                </div>

                {/* History View Filter Tabs + Search + All Time Dropdown */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap gap-1.5">
                    {([
                      { id: 'ALL', label: 'All' },
                      { id: 'ISSUE', label: 'Giving History' },
                      { id: 'RECEIVE', label: 'Receive History' }
                    ] as const).map(tab => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setHistoryViewMode(tab.id)}
                        className={`rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                          historyViewMode === tab.id
                            ? tab.id === 'RECEIVE'
                              ? 'bg-green-600 text-white'
                              : tab.id === 'ISSUE'
                                ? 'bg-orange-500 text-white'
                                : 'bg-blue-600 text-white'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative">
                      <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                      <input
                        type="search"
                        value={ledgerSearch}
                        onChange={event => setLedgerSearch(event.target.value)}
                        placeholder="Search Date, Article, Size, Qty, Rate..."
                        className="w-60 rounded-lg border border-slate-300 py-1.5 pl-8 pr-3 text-xs"
                      />
                    </div>
                    <select
                      value={ledgerDateFilter}
                      onChange={event => setLedgerDateFilter(event.target.value as StitchingDateFilter)}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold"
                    >
                      {STITCHING_DATE_FILTERS.map(f => (
                        <option key={f} value={f}>{f}</option>
                      ))}
                    </select>
                    {ledgerDateFilter === 'Custom Date Range' && (
                      <>
                        <label className="flex items-center gap-1 text-xs font-semibold text-slate-600">
                          From
                          <input type="date" value={ledgerFromDate} onChange={e => setLedgerFromDate(e.target.value)} className="rounded-lg border border-slate-300 px-2 py-1 text-xs" />
                        </label>
                        <label className="flex items-center gap-1 text-xs font-semibold text-slate-600">
                          To
                          <input type="date" value={ledgerToDate} onChange={e => setLedgerToDate(e.target.value)} className="rounded-lg border border-slate-300 px-2 py-1 text-xs" />
                        </label>
                      </>
                    )}
                    <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-600">{filteredLedgerRows.length} Entries</span>
                  </div>
                </div>

                {filteredLedgerRows.length > 0 && (() => {
                  const visibleIds = filteredLedgerRows.map(r => r.id);
                  const activeSelected = selectedLedgerIds.filter(id => visibleIds.includes(id));
                  return (
                    <BulkDeleteBar
                      selectedCount={activeSelected.length}
                      totalCount={visibleIds.length}
                      allSelected={activeSelected.length === visibleIds.length && visibleIds.length > 0}
                      itemLabel="entries"
                      onToggleSelectAll={() =>
                        setSelectedLedgerIds(
                          activeSelected.length === visibleIds.length && visibleIds.length > 0 ? [] : visibleIds
                        )
                      }
                      onClearSelection={() => setSelectedLedgerIds([])}
                      onDeleteSelected={() => setIsBulkLedgerDeleteOpen(true)}
                      deleteButtonLabel={`Bulk Delete (${activeSelected.length})`}
                    />
                  );
                })()}
              </div>

              {filteredLedgerRows.length === 0 ? (
                <div className="p-12 text-center text-slate-400">
                  <BookOpen className="mx-auto mb-2 h-8 w-8 opacity-40" />
                  <p className="text-xs">No entries found for this view in {selectedStitcher.name}'s ledger.</p>
                  <p className="mt-1 text-xs text-slate-500">Use Give Stitching, Receive Stitching, or Return Stitching above.</p>
                </div>
              ) : (
                <>
                  <div className="erp-mobile-only divide-y divide-slate-100">
                    {filteredLedgerRows.map((row, idx) => {
                      const attachedReturns = returnsByParentReceiveId.get(row.id) || [];
                      const historyEntry = stitchingHistory.find(entry => entry.id === row.id);
                      const linkedOrderId = historyEntry?.stitchingOrderId;
                      const linkedOrder = linkedOrderId ? stitchingOrders.find(order => order.id === linkedOrderId) : undefined;
                      const canEdit = historyEntry?.type !== 'STATUS' && Boolean(historyEntry);
                      const displayQty = row.type === 'issue' ? row.issueQty : row.receiveQty;
                      const prevRow = idx > 0 ? filteredLedgerRows[idx - 1] : null;
                      const isSameGroupAsPrev = Boolean(row.groupId && prevRow?.groupId === row.groupId);
                      const isChecked = selectedLedgerIds.includes(row.id);

                      return (
                        <div key={`mobile-led-${row.id}`} className={`p-3 space-y-2 ${isChecked ? 'bg-blue-50/60' : isSameGroupAsPrev ? 'bg-blue-50/20' : 'bg-white'}`}>
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-start gap-2 min-w-0">
                              {canDeleteRecords && (
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={() =>
                                    setSelectedLedgerIds(prev =>
                                      prev.includes(row.id) ? prev.filter(id => id !== row.id) : [...prev, row.id]
                                    )
                                  }
                                  aria-label={`Select entry ${row.article} on ${row.date}`}
                                  className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-blue-600 cursor-pointer"
                                />
                              )}
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono text-slate-500">
                                  <span>{formatDate(row.date)}</span>
                                  {isSameGroupAsPrev && (
                                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold text-slate-500">Same Batch</span>
                                  )}
                                  {row.orderNo && row.orderNo !== 'Direct / Stock' && (
                                    <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-700">#{row.orderNo}</span>
                                  )}
                                  {row.type === 'receiving' && !row.articleHasIssue && (
                                    <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">Extra Receive</span>
                                  )}
                                </div>
                                <div className="text-xs font-bold text-slate-900 erp-wrap-text mt-0.5">
                                  {row.article || '-'} {row.size ? `· Size ${row.size}` : ''}
                                </div>
                                <div className="text-[11px] text-slate-600 erp-wrap-text">
                                  {row.stitcherName} · {row.customerName || 'Direct / Stock'}
                                </div>
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              {row.type === 'receiving' ? (
                                <div className="text-xs font-black font-mono text-emerald-700">+{displayQty.toLocaleString()} Rec</div>
                              ) : (
                                <div className="text-xs font-black font-mono text-orange-600">+{displayQty.toLocaleString()} Out</div>
                              )}
                              {row.amount ? (
                                <div className="text-[11px] font-bold font-mono text-slate-900">{formatCurrency(row.amount)}</div>
                              ) : null}
                            </div>
                          </div>

                          {attachedReturns.length > 0 && (
                            <div className="space-y-1 pl-1">
                              {attachedReturns.map(ret => (
                                <div key={ret.id} className="flex items-center justify-between gap-2 rounded bg-rose-50 px-2 py-1 text-[11px] font-black text-rose-600">
                                  <span className="erp-wrap-text">Return -{ret.returnQty.toLocaleString()} {ret.returnReason || 'Damage'}</span>
                                  <div className="flex items-center gap-1 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => openLedgerRowEditor(ret)}
                                      className="rounded p-0.5 text-rose-500 hover:text-blue-600 cursor-pointer"
                                      title="Edit return entry"
                                    >
                                      <Pencil className="h-3 w-3" />
                                    </button>
                                    {canDeleteRecords && (
                                      <button
                                        type="button"
                                        onClick={() => setDeletingLedgerRow(ret)}
                                        className="rounded p-0.5 text-rose-500 hover:text-rose-700 cursor-pointer"
                                        title="Delete return entry"
                                      >
                                        <Trash2 className="h-3 w-3" />
                                      </button>
                                    )}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}

                          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-1.5 text-[11px]">
                            <div className="flex items-center gap-3 text-slate-600">
                              <span>Rate: <strong className="font-mono">{row.rate ? formatCurrency(row.rate) : '-'}</strong></span>
                              {historyViewMode !== 'RECEIVE' && (
                                <span>Bal: <strong className="font-mono text-blue-800">{row.type === 'issue' ? `${row.articlePending.toLocaleString()} Prs` : '0'}</strong></span>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5">
                              {canEdit && (
                                <button
                                  type="button"
                                  onClick={() => openLedgerRowEditor(row)}
                                  className="rounded p-1 text-slate-400 hover:text-blue-600 cursor-pointer"
                                  title="Edit entry"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                              )}
                              {canEdit && canDeleteRecords && (
                                <button
                                  type="button"
                                  onClick={() => setDeletingLedgerRow(row)}
                                  className="rounded p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                                  title="Delete entry"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                              {linkedOrder && (
                                <select
                                  aria-label={`Change stitching status for ${linkedOrder.orderNo}`}
                                  value={linkedOrder.status}
                                  onChange={event => void updateStatus(linkedOrder.id, event.target.value as StitchingOrderStatus)}
                                  className="max-w-[125px] rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-bold text-slate-700"
                                >
                                  {['Pending', 'In Progress', 'Completed', 'Received', 'Returned', 'Cancelled', 'Customer Stock Created', 'Ready for Stitching', 'Packing'].map(status => (
                                    <option key={status}>{status}</option>
                                  ))}
                                </select>
                              )}
                              {row.type === 'status' && !linkedOrder && <span className="text-[10px] text-slate-400">Audit</span>}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                    <div className="bg-slate-50 px-3 py-2.5 text-[11px] font-black text-slate-900 flex flex-wrap items-center justify-between gap-2">
                      <span>TOTALS</span>
                      <span className="font-mono">
                        {historyViewMode === 'ISSUE'
                          ? `${filteredLedgerRows.reduce((s, r) => s + r.issueQty, 0).toLocaleString()} Prs`
                          : historyViewMode === 'RECEIVE'
                            ? `Rec: ${filteredLedgerRows.reduce((s, r) => s + r.receiveQty, 0).toLocaleString()} · Net: ${ledgerDisplayStats.netReceived.toLocaleString()}`
                            : `Iss: ${ledgerDisplayStats.totalIssued.toLocaleString()} · Net: ${ledgerDisplayStats.netReceived.toLocaleString()}`}
                      </span>
                      <span className="font-mono text-blue-700">
                        {formatCurrency(filteredLedgerRows.reduce((s, r) => s + r.amount, 0))}
                        {historyViewMode !== 'RECEIVE' ? ` · Bal ${ledgerDisplayStats.pendingBalance.toLocaleString()}` : ''}
                      </span>
                    </div>
                  </div>

                  <div className="erp-desktop-only">
                    <DragScrollDiv className="overflow-x-auto">
                      <table className="min-w-[1220px] w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-600">
                            {canDeleteRecords && (
                              <th className="w-10 px-3 py-3 text-center">
                                <input
                                  type="checkbox"
                                  checked={
                                    filteredLedgerRows.length > 0 &&
                                    filteredLedgerRows.every(r => selectedLedgerIds.includes(r.id))
                                  }
                                  onChange={() => {
                                    const visibleIds = filteredLedgerRows.map(r => r.id);
                                    const allSel = visibleIds.length > 0 && visibleIds.every(id => selectedLedgerIds.includes(id));
                                    setSelectedLedgerIds(allSel ? [] : visibleIds);
                                  }}
                                  aria-label="Select all ledger entries"
                                  className="h-4 w-4 rounded border-slate-300 text-blue-600 cursor-pointer"
                                />
                              </th>
                            )}
                            <th className="px-4 py-3">Date</th>
                            <th className="px-4 py-3">Stitcher Name</th>
                            <th className="px-4 py-3">Customer / Order No.</th>
                            <th className="px-4 py-3">Article / Style No.</th>
                            <th className="px-4 py-3">Size</th>
                            <th className="px-4 py-3 text-right">Quantity</th>
                            <th className="px-4 py-3 text-right">Rate (Optional)</th>
                            <th className="px-4 py-3 text-right">Amount</th>
                            {historyViewMode !== 'RECEIVE' && (
                              <th className="px-4 py-3 text-right">Balance (Article)</th>
                            )}
                            <th className="px-4 py-3 text-center">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 font-medium">
                          {filteredLedgerRows.map((row, idx) => {
                            const attachedReturns = returnsByParentReceiveId.get(row.id) || [];
                            const historyEntry = stitchingHistory.find(entry => entry.id === row.id);
                            const linkedOrderId = historyEntry?.stitchingOrderId;
                            const linkedOrder = linkedOrderId ? stitchingOrders.find(order => order.id === linkedOrderId) : undefined;
                            const canEdit = historyEntry?.type !== 'STATUS' && Boolean(historyEntry);
                            const displayQty = row.type === 'issue' ? row.issueQty : row.receiveQty;
                            const prevRow = idx > 0 ? filteredLedgerRows[idx - 1] : null;
                            const isSameGroupAsPrev = Boolean(row.groupId && prevRow?.groupId === row.groupId);

                            const isChecked = selectedLedgerIds.includes(row.id);

                            return (
                              <tr key={row.id} className={`transition hover:bg-slate-50/70 ${isChecked ? 'bg-blue-50/60' : isSameGroupAsPrev ? 'bg-blue-50/20' : ''}`}>
                                {canDeleteRecords && (
                                  <td className="px-3 py-3.5 text-center">
                                    <input
                                      type="checkbox"
                                      checked={isChecked}
                                      onChange={() =>
                                        setSelectedLedgerIds(prev =>
                                          prev.includes(row.id) ? prev.filter(id => id !== row.id) : [...prev, row.id]
                                        )
                                      }
                                      aria-label={`Select entry ${row.article} on ${row.date}`}
                                      className="h-4 w-4 rounded border-slate-300 text-blue-600 cursor-pointer"
                                    />
                                  </td>
                                )}
                                <td className="px-4 py-3.5 font-mono whitespace-nowrap">
                                  {formatDate(row.date)}
                                  {isSameGroupAsPrev && (
                                    <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold text-slate-500">Same Batch</span>
                                  )}
                                </td>
                                <td className="px-4 py-3.5 font-bold text-slate-800">{row.stitcherName}</td>
                                <td className="px-4 py-3.5">
                                  <span className="font-semibold text-slate-900">{row.customerName || 'Direct / Stock'}</span>
                                  {row.orderNo && row.orderNo !== 'Direct / Stock' && (
                                    <span className="ml-1.5 rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-700">#{row.orderNo}</span>
                                  )}
                                  {row.type === 'receiving' && !row.articleHasIssue && (
                                    <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">Extra Receive</span>
                                  )}
                                </td>
                                <td className="px-4 py-3.5 font-bold text-slate-900">{row.article || '-'}</td>
                                <td className="px-4 py-3.5">{row.size || '-'}</td>
                                <td className="px-4 py-3.5 text-right font-mono">
                                  {row.type === 'receiving' ? (
                                    <span className="font-bold text-emerald-700">+{displayQty.toLocaleString()} Rec</span>
                                  ) : (
                                    <span className="font-bold text-orange-600">+{displayQty.toLocaleString()} Out</span>
                                  )}
                                  {attachedReturns.length > 0 && (
                                    <div className="mt-1 space-y-0.5">
                                      {attachedReturns.map(ret => (
                                        <div key={ret.id} className="flex items-center justify-end gap-1 text-[11px] font-black text-rose-600">
                                          <span>Return -{ret.returnQty.toLocaleString()} {ret.returnReason || 'Damage'}</span>
                                          <button
                                            type="button"
                                            onClick={() => openLedgerRowEditor(ret)}
                                            className="rounded p-0.5 text-rose-500 transition hover:text-blue-600 cursor-pointer"
                                            title="Edit return entry"
                                          >
                                            <Pencil className="h-3 w-3" />
                                          </button>
                                          {canDeleteRecords && (
                                            <button
                                              type="button"
                                              onClick={() => setDeletingLedgerRow(ret)}
                                              className="rounded p-0.5 text-rose-500 transition hover:text-rose-700 cursor-pointer"
                                              title="Delete return entry"
                                            >
                                              <Trash2 className="h-3 w-3" />
                                            </button>
                                          )}
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                </td>
                                <td className="px-4 py-3.5 text-right font-mono">{row.rate ? formatCurrency(row.rate) : '-'}</td>
                                <td className="px-4 py-3.5 text-right font-mono font-bold text-slate-900">
                                  {row.amount ? formatCurrency(row.amount) : '-'}
                                </td>
                                {historyViewMode !== 'RECEIVE' && (
                                  <td className="px-4 py-3.5 text-right font-mono font-bold">
                                    {row.type === 'issue' ? (
                                      <span className="text-blue-800">{row.articlePending.toLocaleString()} Pairs</span>
                                    ) : (
                                      <span className="text-slate-400">0</span>
                                    )}
                                  </td>
                                )}
                                <td className="px-4 py-3.5 text-center">
                                  <div className="flex items-center justify-center gap-1.5">
                                    {canEdit && (
                                      <button
                                        type="button"
                                        onClick={() => openLedgerRowEditor(row)}
                                        className="rounded p-1.5 text-slate-400 transition hover:text-blue-600 cursor-pointer"
                                        title="Edit entry"
                                      >
                                        <Pencil className="h-4 w-4" />
                                      </button>
                                    )}
                                    {canEdit && canDeleteRecords && (
                                      <button
                                        type="button"
                                        onClick={() => setDeletingLedgerRow(row)}
                                        className="rounded p-1.5 text-slate-400 transition hover:text-rose-600 cursor-pointer"
                                        title="Delete entry"
                                      >
                                        <Trash2 className="h-4 w-4" />
                                      </button>
                                    )}
                                    {linkedOrder && (
                                      <select
                                        aria-label={`Change stitching status for ${linkedOrder.orderNo}`}
                                        value={linkedOrder.status}
                                        onChange={event => void updateStatus(linkedOrder.id, event.target.value as StitchingOrderStatus)}
                                        className="max-w-[130px] rounded border border-slate-200 bg-white px-1.5 py-1 text-[10px] font-bold text-slate-700"
                                      >
                                        {['Pending', 'In Progress', 'Completed', 'Received', 'Returned', 'Cancelled', 'Customer Stock Created', 'Ready for Stitching', 'Packing'].map(status => (
                                          <option key={status}>{status}</option>
                                        ))}
                                      </select>
                                    )}
                                    {row.type === 'status' && !linkedOrder && <span className="text-[10px] text-slate-400">Audit</span>}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                        <tfoot>
                          <tr className="border-t-2 border-slate-200 bg-slate-50 text-xs font-black text-slate-900">
                            <td className="px-4 py-3" colSpan={canDeleteRecords ? 6 : 5}>TOTALS (Current View)</td>
                            <td className="px-4 py-3 text-right font-mono">
                              {historyViewMode === 'ISSUE'
                                ? `${filteredLedgerRows.reduce((s, r) => s + r.issueQty, 0).toLocaleString()} Pairs`
                                : historyViewMode === 'RECEIVE'
                                  ? `Rec: ${filteredLedgerRows.reduce((s, r) => s + r.receiveQty, 0).toLocaleString()} | Net: ${ledgerDisplayStats.netReceived.toLocaleString()} Pairs`
                                  : `Iss: ${ledgerDisplayStats.totalIssued.toLocaleString()} | Net Rec: ${ledgerDisplayStats.netReceived.toLocaleString()}`}
                            </td>
                            <td></td>
                            <td className="px-4 py-3 text-right font-mono">
                              {formatCurrency(filteredLedgerRows.reduce((s, r) => s + r.amount, 0))}
                            </td>
                            {historyViewMode !== 'RECEIVE' && (
                              <td className="px-4 py-3 text-right font-mono text-blue-700">
                                {`${ledgerDisplayStats.pendingBalance.toLocaleString()} Pairs`}
                              </td>
                            )}
                            <td></td>
                          </tr>
                        </tfoot>
                      </table>
                    </DragScrollDiv>
                  </div>
                </>
              )}
            </section>
          </div>
        )
      ) : (
        /* PLACE B: Stitching Ledger List / Factory Stitchers Roster */
        <div className="space-y-6">
          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="space-y-4 border-b border-slate-200 p-4 sm:p-5">
              <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
                <div>
                  <h2 className="flex items-center gap-2 text-lg font-black text-slate-900">
                    <UserRound className="h-5 w-5 text-amber-500" />
                    Factory Stitchers Roster &amp; Ledger List
                  </h2>
                  <p className="text-xs text-slate-500">Select a stitcher to open their individual stitching ledger.</p>
                </div>
                {/* Clean Roster Header: Only 1 Add Stitcher button like Cutting Management */}
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => openStitcherEditor()}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-blue-700 cursor-pointer"
                  >
                    <Plus className="h-4 w-4" />Add Stitcher
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-[240px] flex-1">
                  <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    value={stitcherSearch}
                    onChange={event => setStitcherSearch(event.target.value)}
                    placeholder="Search Date, Article, Size, Qty, Rate, Stitcher..."
                    className="w-full rounded-xl border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  />
                </div>
                <select
                  value={mainDateFilter}
                  onChange={event => setMainDateFilter(event.target.value as StitchingDateFilter)}
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold sm:text-sm"
                >
                  {STITCHING_DATE_FILTERS.map(f => (
                    <option key={f} value={f}>{f}</option>
                  ))}
                </select>
                {mainDateFilter === 'Custom Date Range' && (
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="flex items-center gap-1 text-xs font-semibold text-slate-600">
                      From
                      <input type="date" value={mainFromDate} onChange={e => setMainFromDate(e.target.value)} className="rounded-xl border border-slate-300 px-2.5 py-1.5 text-xs" />
                    </label>
                    <label className="flex items-center gap-1 text-xs font-semibold text-slate-600">
                      To
                      <input type="date" value={mainToDate} onChange={e => setMainToDate(e.target.value)} className="rounded-xl border border-slate-300 px-2.5 py-1.5 text-xs" />
                    </label>
                  </div>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {(['all', 'active', 'inactive'] as const).map(filter => {
                  const count = stitchers.filter(person =>
                    belongsToStitcherCategory(person, stitcherCategory) &&
                    (filter === 'all' || (filter === 'active' ? person.isActive !== false : person.isActive === false))
                  ).length;
                  const label = filter === 'all' ? 'All Stitchers' : filter === 'active' ? 'Active' : 'Inactive';
                  return (
                    <button
                      key={filter}
                      type="button"
                      onClick={() => setStitcherStatusFilter(filter)}
                      className={`rounded-full px-3 py-1.5 text-xs font-bold cursor-pointer ${stitcherStatusFilter === filter ? filter === 'inactive' ? 'bg-rose-600 text-white' : 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-600'}`}
                    >
                      {label} ({count})
                    </button>
                  );
                })}
              </div>
              {/* Main Roster Filtered Totals Strip (Strictly separated by Maker vs Stitching Worker) */}
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5">
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-amber-800">
                    {stitcherCategory === 'stitching_maker' ? 'Total Sent' : 'Total Issued'} ({formatStitchingDateRange(mainDateFilter, mainFromDate, mainToDate)})
                  </span>
                  <p className="mt-0.5 font-mono text-base font-black text-amber-700">{mainRosterTotals.totalIssued.toLocaleString()} Pairs</p>
                </div>
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5">
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-emerald-800">Net Received</span>
                  <p className="mt-0.5 font-mono text-base font-black text-emerald-700">{mainRosterTotals.netReceived.toLocaleString()} Pairs</p>
                </div>
                <div className="rounded-xl border border-rose-200 bg-rose-50/70 px-3.5 py-2.5">
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-rose-800">Total Returned</span>
                  <p className="mt-0.5 font-mono text-base font-black text-rose-700">{mainRosterTotals.totalReturned > 0 ? `-${mainRosterTotals.totalReturned.toLocaleString()}` : '0'} Pairs</p>
                </div>
                <div className="rounded-xl border border-blue-200 bg-blue-50/70 px-3.5 py-2.5">
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-blue-800">Pending Balance</span>
                  <p className="mt-0.5 font-mono text-base font-black text-blue-700">{mainRosterTotals.pendingBalance.toLocaleString()} Pairs</p>
                </div>
                <div className="rounded-xl border border-purple-200 bg-purple-50/70 px-3.5 py-2.5">
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-purple-800">Synced Advance</span>
                  <p className="mt-0.5 font-mono text-base font-black text-purple-700">Rs. {mainRosterTotals.totalAdvance.toLocaleString()}</p>
                </div>
              </div>
            </div>

            {filteredStitchers.length > 0 && (() => {
              const visibleIds = filteredStitchers.map(s => s.id);
              const activeSelected = selectedMainStitcherIds.filter(id => visibleIds.includes(id));
              return (
                <div className="border-b border-slate-100 px-4 py-2.5 sm:px-6">
                  <BulkDeleteBar
                    selectedCount={activeSelected.length}
                    totalCount={visibleIds.length}
                    allSelected={activeSelected.length === visibleIds.length && visibleIds.length > 0}
                    itemLabel="stitchers"
                    onToggleSelectAll={() =>
                      setSelectedMainStitcherIds(
                        activeSelected.length === visibleIds.length && visibleIds.length > 0 ? [] : visibleIds
                      )
                    }
                    onClearSelection={() => setSelectedMainStitcherIds([])}
                    onDeleteSelected={() => setIsBulkMainStitcherDeleteOpen(true)}
                    deleteButtonLabel={`Bulk Delete (${activeSelected.length})`}
                  />
                </div>
              );
            })()}

            <div className="overflow-x-auto">
              {filteredStitchers.length === 0 ? (
                <div className="p-12 text-center text-slate-400">
                  <UserRound className="mx-auto mb-2 h-10 w-10 opacity-30" />
                  <p className="text-sm font-semibold">
                    {stitcherSearch
                      ? 'No matching stitchers found'
                      : mainDateFilter !== 'All Time'
                        ? `No stitching activity found in ${formatStitchingDateRange(mainDateFilter, mainFromDate, mainToDate)}`
                        : 'No stitchers have been added yet'}
                  </p>
                  {mainDateFilter !== 'All Time' ? (
                    <button
                      type="button"
                      onClick={() => {
                        setMainDateFilter('All Time');
                        setMainFromDate('');
                        setMainToDate('');
                      }}
                      className="mt-2 inline-flex items-center gap-1 rounded-lg bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-100 cursor-pointer"
                    >
                      Show All Time
                    </button>
                  ) : (
                    <p className="mt-1 text-xs">Click "+ Add Stitcher" above to create a profile.</p>
                  )}
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {filteredStitchers.map(stitcher => {
                    const sStats = mainFilteredPairStats.statsByStitcher[stitcher.id] || {
                      totalIssued: 0,
                      totalReceived: 0,
                      totalReturned: 0,
                      netReceived: 0,
                      pendingBalance: 0
                    };
                    const advSummary = advanceSummaryByStitcherId[stitcher.id];
                    const isActive = stitcher.isActive !== false;
                    const isChecked = selectedMainStitcherIds.includes(stitcher.id);
                    return (
                      <div
                        key={stitcher.id}
                        onClick={() => openStitcherKhata(stitcher)}
                        className={`group flex cursor-pointer items-center justify-between gap-3 px-4 py-3 transition sm:px-6 ${isChecked ? 'bg-blue-50/50' : isActive ? 'hover:bg-blue-50/40' : 'bg-slate-50 opacity-70'}`}
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          {canDeleteRecords && (
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onClick={e => e.stopPropagation()}
                              onChange={() =>
                                setSelectedMainStitcherIds(prev =>
                                  prev.includes(stitcher.id) ? prev.filter(id => id !== stitcher.id) : [...prev, stitcher.id]
                                )
                              }
                              aria-label={`Select stitcher ${stitcher.name}`}
                              className="h-4 w-4 shrink-0 rounded border-slate-300 text-blue-600 cursor-pointer"
                            />
                          )}
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-blue-200 bg-blue-50 text-xs font-black text-blue-700 transition-colors group-hover:bg-blue-600 group-hover:text-white">
                            {getMonogram(stitcher.name)}
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <h4 className="truncate text-sm font-black text-slate-900 transition group-hover:text-blue-700">{stitcher.name}</h4>
                              {!isActive && (
                                <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">Inactive</span>
                              )}
                              {advSummary && (advSummary.party || advSummary.balance !== 0) && (
                                <span className="rounded bg-purple-50 border border-purple-200 px-1.5 py-0.5 text-[10px] font-bold text-purple-700">
                                  Adv: Rs. {advSummary.balance.toLocaleString()}
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-2.5 text-[11px] text-slate-500">
                              <span>{stitcherCategory === 'stitching_maker' ? 'Sent' : 'Issued'}: <b className="text-slate-700">{sStats.totalIssued.toLocaleString()}</b></span>
                              <span>Net Rec: <b className="text-emerald-700">{sStats.netReceived.toLocaleString()}</b></span>
                              {sStats.totalReturned > 0 && (
                                <span className="font-bold text-rose-600">Ret: -{sStats.totalReturned.toLocaleString()}</span>
                              )}
                              {stitcher.phone && (
                                <span className="hidden sm:inline-flex items-center gap-1 font-mono">
                                  <Phone className="h-3 w-3 text-slate-400" />{stitcher.phone}
                                </span>
                              )}
                              <span className="hidden md:inline">
                                {sStats.lastWorkDate ? formatDate(sStats.lastWorkDate) : 'No work yet'}
                              </span>
                            </div>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2 text-right" onClick={event => event.stopPropagation()}>
                          <div>
                            <div className={`font-mono text-sm font-black ${sStats.pendingBalance > 0 ? 'text-blue-700' : 'text-emerald-700'}`}>
                              {sStats.pendingBalance.toLocaleString()} <span className="text-[10px] font-semibold">Prs</span>
                            </div>
                            <div className="text-[10px] font-bold text-slate-400">
                              {sStats.pendingBalance > 0 ? 'Pending' : 'Balanced'}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => void toggleStitcherActive(stitcher)}
                            className={`hidden sm:inline-flex rounded-lg px-2.5 py-1 text-[11px] font-bold cursor-pointer ${isActive ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-rose-50 text-rose-700 border border-rose-200'}`}
                          >
                            {isActive ? 'Active' : 'Inactive'}
                          </button>
                          <button type="button" onClick={() => openStitcherEditor(stitcher)} className="rounded p-1.5 text-slate-400 hover:text-blue-600 cursor-pointer" title="Edit stitcher">
                            <Pencil className="h-4 w-4" />
                          </button>
                          {canDeleteRecords && (
                            <button type="button" onClick={() => setDeleteStitcherTarget(stitcher)} className="rounded p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer" title="Delete stitcher">
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        </div>
      ))}

      {/* 1. GIVE STITCHING MODAL (With Cutting-Style Multi-Size Table) */}
      {isGiveModalOpen && (
        <div
          onClick={e => { if (e.target === e.currentTarget) setIsGiveModalOpen(false); }}
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/60 p-3 sm:p-5 backdrop-blur-xs overflow-y-auto"
        >
          <form
            onClick={e => e.stopPropagation()}
            onSubmit={handleSaveGiveStitching}
            className="my-auto max-h-[92vh] w-full max-w-2xl space-y-4 overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl sm:p-6"
          >
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-lg font-black text-slate-900">Give Stitching (OUT)</h2>
                <p className="text-xs text-slate-500">Only Stitcher, Date and Quantity are required. Add unlimited Size rows and leave Rate blank if desired.</p>
              </div>
              <button type="button" onClick={() => setIsGiveModalOpen(false)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 cursor-pointer" aria-label="Close">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
              <label className="block text-xs font-bold text-slate-700">
                1. Stitcher Name *
                <select
                  required
                  value={giveForm.stitcherId}
                  onChange={e => setGiveForm(curr => ({ ...curr, stitcherId: e.target.value }))}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm"
                >
                  <option value="">Select stitcher</option>
                  {sortedStitchers.map(worker => (
                    <option key={worker.id} value={worker.id}>
                      {worker.name}{worker.phone ? ` · ${worker.phone}` : ''}{worker.isActive === false ? ' (Inactive)' : ''}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                onClick={() => openStitcherEditor(undefined, 'give')}
                className="self-end rounded-xl border border-blue-200 bg-blue-50 px-3 py-2.5 text-xs font-bold text-blue-700 hover:bg-blue-100 cursor-pointer"
              >
                <Plus className="mr-1 inline h-4 w-4" />Add New Stitcher
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs font-bold text-slate-700">
                2. Issue Date *
                <input
                  required
                  type="date"
                  value={giveForm.issueDate}
                  onChange={e => setGiveForm(curr => ({ ...curr, issueDate: e.target.value }))}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                />
              </label>
              <label className="block text-xs font-bold text-slate-700">
                3. Customer Order <span className="font-normal text-slate-400">(Optional)</span>
                <select
                  value={giveForm.orderId}
                  onChange={e => {
                    const order = orders.find(o => o.id === e.target.value);
                    const item = order?.items[0];
                    setGiveForm(curr => ({
                      ...curr,
                      orderId: e.target.value,
                      article: item ? (item.article || item.title || item.gloveType || curr.article) : curr.article
                    }));
                  }}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm"
                >
                  <option value="">-- Direct / No Order --</option>
                  {orders.map(o => (
                    <option key={o.id} value={o.id}>#{o.orderNo} · {o.customerName}</option>
                  ))}
                </select>
              </label>
            </div>

            {renderArticleSelect(
              giveForm.article,
              giveForm.customArticle,
              val => setGiveForm(curr => ({ ...curr, article: val })),
              val => setGiveForm(curr => ({ ...curr, customArticle: val }))
            )}

            {/* SECTION 4: MULTI-SIZE TABLE */}
            {renderSizeTable(giveSizeRows, setGiveSizeRows, 'SECTION 4. SIZE / QTY / RATE / TOTAL TABLE')}

            <label className="block text-xs font-bold text-slate-700">
              Notes <span className="font-normal text-slate-400">(Optional)</span>
              <textarea
                rows={2}
                value={giveForm.remarks}
                onChange={e => setGiveForm(curr => ({ ...curr, remarks: e.target.value }))}
                placeholder="Any notes..."
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </label>

            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => setIsGiveModalOpen(false)}
                className="flex items-center gap-1 rounded-xl px-4 py-2 text-sm font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />Cancel / Back
              </button>
              <button
                type="submit"
                disabled={saving || isSaveLocked}
                className="rounded-xl bg-orange-500 px-5 py-2 text-sm font-bold text-white hover:bg-orange-600 disabled:opacity-60 cursor-pointer"
              >
                {saving || isSaveLocked ? 'Saving...' : 'Save Give Stitching'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 2. RECEIVE STITCHING MODAL (With Cutting-Style Multi-Size Table + No-Issue Warning) */}
      {isReceiveModalOpen && (
        <div
          onClick={e => { if (e.target === e.currentTarget) setIsReceiveModalOpen(false); }}
          className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-900/60 p-3 sm:p-5 backdrop-blur-xs overflow-y-auto"
        >
          <form
            onClick={e => e.stopPropagation()}
            onSubmit={handleSaveReceiveStitching}
            className="my-auto max-h-[92vh] w-full max-w-2xl space-y-4 overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl sm:p-6"
          >
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-lg font-black text-slate-900">Receive Stitching (IN)</h2>
                <p className="text-xs text-slate-500">Only Stitcher, Date and Quantity are required. Add multiple Size rows; Rate is optional.</p>
              </div>
              <button type="button" onClick={() => setIsReceiveModalOpen(false)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 cursor-pointer" aria-label="Close">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
              <label className="block text-xs font-bold text-slate-700">
                1. Stitcher Name *
                <select
                  required
                  value={receiveForm.stitcherId}
                  onChange={e => setReceiveForm(curr => ({ ...curr, stitcherId: e.target.value, stitchingOrderId: '' }))}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm"
                >
                  <option value="">Select stitcher</option>
                  {sortedStitchers.map(worker => (
                    <option key={worker.id} value={worker.id}>
                      {worker.name}{worker.phone ? ` · ${worker.phone}` : ''}{worker.isActive === false ? ' (Inactive)' : ''}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                onClick={() => openStitcherEditor(undefined, 'receive')}
                className="self-end rounded-xl border border-blue-200 bg-blue-50 px-3 py-2.5 text-xs font-bold text-blue-700 hover:bg-blue-100 cursor-pointer"
              >
                <Plus className="mr-1 inline h-4 w-4" />Add New Stitcher
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs font-bold text-slate-700">
                2. Receive Date *
                <input
                  required
                  type="date"
                  value={receiveForm.date}
                  onChange={e => setReceiveForm(curr => ({ ...curr, date: e.target.value }))}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                />
              </label>
              <label className="block text-xs font-bold text-slate-700">
                3. Linked Issue Batch <span className="font-normal text-slate-400">(Optional)</span>
                <select
                  value={receiveForm.stitchingOrderId}
                  onChange={e => {
                    const ord = receiveModalStitcherOrders.find(o => o.id === e.target.value);
                    setReceiveForm(curr => ({
                      ...curr,
                      stitchingOrderId: e.target.value,
                      article: ord?.article || curr.article
                    }));
                    if (ord?.size) {
                      setReceiveSizeRows(prev => prev.map((r, i) => i === 0 && !r.size ? { ...r, size: ord.size || '' } : r));
                    }
                  }}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm"
                >
                  <option value="">-- Direct Receive (No Issue Link) --</option>
                  {receiveModalStitcherOrders.map(order => (
                    <option key={order.id} value={order.id}>
                      #{order.orderNo} · {order.article}{order.size ? ` (${order.size})` : ''} · Issued {order.qty}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {renderArticleSelect(
              receiveForm.article,
              receiveForm.customArticle,
              val => setReceiveForm(curr => ({ ...curr, article: val })),
              val => setReceiveForm(curr => ({ ...curr, customArticle: val }))
            )}

            {/* BUG 5 WARNING WHEN RECEIVE WITHOUT ISSUE FOR THIS ARTICLE */}
            {receiveArticleHasNoIssue && (
              <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
                <span>
                  <b>No Issue for this Article yet.</b> This Receive will be saved as Extra / Advance Receive, Pending will stay 0.
                </span>
              </div>
            )}

            {/* SECTION 4: MULTI-SIZE TABLE */}
            {renderSizeTable(receiveSizeRows, setReceiveSizeRows, 'SECTION 4. SIZE / QTY / RATE / TOTAL TABLE')}

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs font-bold text-slate-700">
                Loss Qty <span className="font-normal text-slate-400">(Optional)</span>
                <input
                  min="0"
                  type="number"
                  placeholder="0"
                  value={receiveForm.lossQuantity}
                  onFocus={e => e.target.select()}
                  onChange={e => setReceiveForm(curr => ({ ...curr, lossQuantity: e.target.value }))}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
              <label className="block text-xs font-bold text-slate-700">
                Notes <span className="font-normal text-slate-400">(Optional)</span>
                <input
                  type="text"
                  value={receiveForm.remarks}
                  onChange={e => setReceiveForm(curr => ({ ...curr, remarks: e.target.value }))}
                  placeholder="Any notes..."
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => setIsReceiveModalOpen(false)}
                className="flex items-center gap-1 rounded-xl px-4 py-2 text-sm font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />Cancel / Back
              </button>
              <button
                type="submit"
                disabled={saving || isSaveLocked}
                className="rounded-xl bg-green-600 px-5 py-2 text-sm font-bold text-white hover:bg-green-700 disabled:opacity-60 cursor-pointer"
              >
                {saving || isSaveLocked ? 'Saving...' : 'Save Receive Stitching'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 3. RETURN STITCHING MODAL (Linked to Receive + Cutting-Style Size Table) */}
      {isReturnModalOpen && (
        <div
          onClick={e => { if (e.target === e.currentTarget) setIsReturnModalOpen(false); }}
          className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-900/60 p-3 sm:p-5 backdrop-blur-xs overflow-y-auto"
        >
          <form
            onClick={e => e.stopPropagation()}
            onSubmit={handleSaveReturnStitching}
            className="my-auto max-h-[92vh] w-full max-w-2xl space-y-4 overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl sm:p-6"
          >
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-lg font-black text-rose-700">Return Stitching (Damage / Mistake)</h2>
                <p className="text-xs text-slate-500">Select the Receive Entry this return belongs to. Rate is 100% optional.</p>
              </div>
              <button type="button" onClick={() => setIsReturnModalOpen(false)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 cursor-pointer" aria-label="Close">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
              <label className="block text-xs font-bold text-slate-700">
                1. Stitcher Name *
                <select
                  required
                  value={returnForm.stitcherId}
                  onChange={e => {
                    const nextId = e.target.value;
                    const receives = stitchingHistory
                      .filter(h => h.type === 'RECEIVE' && h.stitcherId === nextId)
                      .sort((a, b) => safeStringCompare(b.date, a.date));
                    const firstAvail = receives.find(r => (Number(r.quantity) || 0) - (getStitcherPairStats.returnedByReceiveId[r.id] || 0) > 0) || receives[0];
                    setReturnForm(curr => ({
                      ...curr,
                      stitcherId: nextId,
                      linkedReceiveId: firstAvail?.id || '',
                      article: firstAvail?.article || ''
                    }));
                    setReturnSizeRows([{
                      id: newSizeRow().id,
                      size: firstAvail?.size || '',
                      qty: '',
                      rate: ''
                    }]);
                  }}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm"
                >
                  <option value="">Select stitcher</option>
                  {sortedStitchers.map(worker => (
                    <option key={worker.id} value={worker.id}>
                      {worker.name}{worker.phone ? ` · ${worker.phone}` : ''}{worker.isActive === false ? ' (Inactive)' : ''}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                onClick={() => openStitcherEditor(undefined, 'return')}
                className="self-end rounded-xl border border-blue-200 bg-blue-50 px-3 py-2.5 text-xs font-bold text-blue-700 hover:bg-blue-100 cursor-pointer"
              >
                <Plus className="mr-1 inline h-4 w-4" />Add New Stitcher
              </button>
            </div>

            {/* Select Receive Entry Dropdown */}
            <label className="block text-xs font-bold text-slate-700">
              2. Select Receive Entry <span className="font-normal text-slate-400">(Links Return to Receive)</span>
              <select
                value={returnForm.linkedReceiveId}
                onChange={e => {
                  const rec = returnModalReceives.find(r => r.id === e.target.value);
                  setReturnForm(curr => ({
                    ...curr,
                    linkedReceiveId: e.target.value,
                    article: rec?.article || curr.article
                  }));
                  if (rec?.size) {
                    setReturnSizeRows(prev => prev.map((r, i) => i === 0 ? { ...r, size: rec.size || '' } : r));
                  }
                }}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm"
              >
                <option value="">
                  {returnModalReceives.length === 0
                    ? '-- No Receive entries yet (Standalone Return) --'
                    : '-- Standalone Return (No Receive Link) --'}
                </option>
                {returnModalReceives.map(rec => {
                  const alreadyRet = getStitcherPairStats.returnedByReceiveId[rec.id] || 0;
                  const avail = Math.max(0, (Number(rec.quantity) || 0) - alreadyRet);
                  return (
                    <option key={rec.id} value={rec.id} disabled={avail <= 0}>
                      Receive {rec.quantity} pairs · {rec.article || 'General'}{rec.size ? ` (${rec.size})` : ''} · {formatDate(rec.date)} (Avail: {avail})
                    </option>
                  );
                })}
              </select>
            </label>

            {selectedReturnReceive && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs text-rose-900">
                Linked Receive: <b>{selectedReturnReceive.quantity} pairs</b> ({selectedReturnReceive.article || 'General'}{selectedReturnReceive.size ? `, Size ${selectedReturnReceive.size}` : ''}) on {formatDate(selectedReturnReceive.date)} · Remaining returnable: <b>{selectedReturnReceiveAvailable} pairs</b>
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs font-bold text-slate-700">
                3. Return Date *
                <input
                  required
                  type="date"
                  value={returnForm.date}
                  onChange={e => setReturnForm(curr => ({ ...curr, date: e.target.value }))}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                />
              </label>
              <label className="block text-xs font-bold text-slate-700">
                Reason
                <select
                  value={returnForm.returnReason}
                  onChange={e => setReturnForm(curr => ({ ...curr, returnReason: e.target.value }))}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm"
                >
                  {RETURN_REASON_OPTIONS.map(r => <option key={r} value={r}>{r}</option>)}
                </select>
              </label>
            </div>

            {!returnForm.linkedReceiveId && renderArticleSelect(
              returnForm.article,
              returnForm.customArticle,
              val => setReturnForm(curr => ({ ...curr, article: val })),
              val => setReturnForm(curr => ({ ...curr, customArticle: val }))
            )}

            {/* SECTION 4: MULTI-SIZE TABLE */}
            {renderSizeTable(returnSizeRows, setReturnSizeRows, 'SECTION 4. RETURN SIZE / QTY / RATE / TOTAL TABLE')}

            <label className="block text-xs font-bold text-slate-700">
              Notes <span className="font-normal text-slate-400">(Optional)</span>
              <textarea
                rows={2}
                value={returnForm.remarks}
                onChange={e => setReturnForm(curr => ({ ...curr, remarks: e.target.value }))}
                placeholder="Any notes about damage / mistake..."
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </label>

            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => setIsReturnModalOpen(false)}
                className="flex items-center gap-1 rounded-xl px-4 py-2 text-sm font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />Cancel / Back
              </button>
              <button
                type="submit"
                disabled={saving || isSaveLocked}
                className="rounded-xl bg-rose-600 px-5 py-2 text-sm font-bold text-white hover:bg-rose-700 disabled:opacity-60 cursor-pointer"
              >
                {saving || isSaveLocked ? 'Saving...' : 'Save Return'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ADD / EDIT STITCHER MODAL */}
      {isStitcherModalOpen && (
        <div
          onClick={e => {
            if (e.target === e.currentTarget) {
              setIsStitcherModalOpen(false);
              setEditingStitcher(null);
              setPendingStitcherTargetModal(null);
            }
          }}
          className="fixed inset-0 z-[85] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs overflow-y-auto"
        >
          <form
            onClick={e => e.stopPropagation()}
            onSubmit={handleAddStitcher}
            className="my-auto max-h-[92vh] w-full max-w-md space-y-3 rounded-2xl bg-white p-5 shadow-2xl overflow-y-auto"
          >
            <div className="flex justify-between items-center">
              <h3 className="font-black text-slate-900">{editingStitcher ? 'Edit Stitcher' : 'Add New Stitcher'}</h3>
              <button
                type="button"
                onClick={() => { setIsStitcherModalOpen(false); setEditingStitcher(null); setPendingStitcherTargetModal(null); }}
                className="p-1 rounded-lg hover:bg-slate-100 text-slate-400 cursor-pointer"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <label className="block text-xs font-bold text-slate-700">
              Stitcher Name *
              <input required value={stitcherForm.name} onChange={e => setStitcherForm({ ...stitcherForm, name: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 p-2.5" />
            </label>
            <label className="block text-xs font-bold text-slate-700">
              Category
              <select value={stitcherForm.stitcherType} onChange={e => setStitcherForm({ ...stitcherForm, stitcherType: e.target.value as StitcherCategory })} className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2.5">
                <option value="stitching_maker">Maker (Direct from Buyer / Company)</option>
                <option value="factory_worker">Stitching Worker (Factory Stitching)</option>
                <option value="product">Product / Purchase</option>
              </select>
            </label>
            <label className="block text-xs font-bold text-slate-700">
              Phone Number <span className="font-normal text-slate-400">(Optional)</span>
              <input value={stitcherForm.phone} onChange={e => setStitcherForm({ ...stitcherForm, phone: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 p-2.5" />
            </label>
            <label className="block text-xs font-bold text-slate-700">
              City <span className="font-normal text-slate-400">(Optional)</span>
              <input value={stitcherForm.city} onChange={e => setStitcherForm({ ...stitcherForm, city: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 p-2.5" />
            </label>
            <label className="block text-xs font-bold text-slate-700">
              Rate Per Piece <span className="font-normal text-slate-400">(Optional)</span>
              <input min="0" type="number" step="0.01" placeholder="Optional" value={stitcherForm.perPairRate} onFocus={e => e.target.select()} onChange={e => setStitcherForm({ ...stitcherForm, perPairRate: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 p-2.5" />
            </label>
            <label className="flex items-center gap-2 text-xs font-bold text-slate-700">
              <input type="checkbox" checked={stitcherForm.isActive} onChange={e => setStitcherForm({ ...stitcherForm, isActive: e.target.checked })} className="h-4 w-4 rounded border-slate-300" />
              Active stitcher
            </label>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => { setIsStitcherModalOpen(false); setEditingStitcher(null); setPendingStitcherTargetModal(null); }}
                className="flex items-center gap-1 rounded-lg px-3 py-2 text-sm font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />Cancel / Back
              </button>
              <button disabled={saving || isSaveLocked} className="rounded-lg bg-blue-600 px-3 py-2 text-sm font-bold text-white disabled:opacity-50 cursor-pointer">
                {saving || isSaveLocked ? 'Saving...' : editingStitcher ? 'Update Stitcher' : 'Save Stitcher'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* DATE-RANGE PDF MODAL */}
      {isDatePdfModalOpen && (
        <div
          onClick={e => { if (e.target === e.currentTarget) setIsDatePdfModalOpen(false); }}
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs overflow-y-auto"
        >
          <form
            onClick={e => e.stopPropagation()}
            onSubmit={event => { event.preventDefault(); printDateRangeKhata(); }}
            className="my-auto max-h-[92vh] w-full max-w-md space-y-4 rounded-xl bg-white p-6 shadow-xl overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">Date-Range Ledger PDF</h3>
              <button type="button" onClick={() => setIsDatePdfModalOpen(false)} className="p-1 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer" aria-label="Close">
                <X className="h-5 w-5 text-slate-500" />
              </button>
            </div>
            <label className="block text-xs font-bold text-slate-700">From Date<input required type="date" value={pdfFromDate} onChange={event => setPdfFromDate(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 p-2.5" /></label>
            <label className="block text-xs font-bold text-slate-700">To Date<input required type="date" min={pdfFromDate || undefined} value={pdfToDate} onChange={event => setPdfToDate(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 p-2.5" /></label>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button type="button" onClick={() => setIsDatePdfModalOpen(false)} className="flex items-center gap-1 rounded-lg px-4 py-2 text-sm font-bold text-slate-600 hover:bg-slate-100 cursor-pointer">
                <ArrowLeft className="w-3.5 h-3.5" />Cancel / Back
              </button>
              <button className="rounded-lg bg-orange-500 px-4 py-2 text-sm font-bold text-white hover:bg-orange-600 cursor-pointer">Generate PDF</button>
            </div>
          </form>
        </div>
      )}

      {/* EDIT LEDGER ROW MODAL (Rate 100% Optional, Free-Text Size) */}
      {editingLedgerRow && (
        <div
          onClick={e => { if (e.target === e.currentTarget) setEditingLedgerRow(null); }}
          className="fixed inset-0 z-[95] flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs overflow-y-auto"
        >
          <form
            onClick={e => e.stopPropagation()}
            onSubmit={handleSaveLedgerEdit}
            className="my-auto max-h-[90vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-xl bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold text-slate-900">Edit Ledger Entry</h3>
                <p className="text-xs text-slate-500">{editingLedgerRow.description}</p>
              </div>
              <button type="button" onClick={() => setEditingLedgerRow(null)} className="p-1 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer" aria-label="Close">
                <X className="h-5 w-5 text-slate-500" />
              </button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs font-bold text-slate-700">
                Date *
                <input required type="date" value={ledgerEditForm.date} onChange={event => setLedgerEditForm(current => ({ ...current, date: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 p-2.5" />
              </label>
              <label className="block text-xs font-bold text-slate-700">
                Size <span className="font-normal text-slate-400">(Free Text, Optional)</span>
                <input
                  type="text"
                  list="stitching-size-datalist"
                  value={ledgerEditForm.size}
                  placeholder="e.g. 9, 10, 11, S, M, L, XL"
                  onChange={event => setLedgerEditForm(current => ({ ...current, size: event.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2.5"
                />
              </label>
            </div>
            <label className="block text-xs font-bold text-slate-700">
              Article <span className="font-normal text-slate-400">(Optional)</span>
              <input value={ledgerEditForm.article} onChange={event => setLedgerEditForm(current => ({ ...current, article: event.target.value }))} placeholder="General" className="mt-1 w-full rounded-lg border border-slate-300 p-2.5" />
            </label>
            {editingLedgerRow.type === 'return' && (
              <label className="block text-xs font-bold text-slate-700">
                Return Reason
                <select value={ledgerEditForm.returnReason} onChange={event => setLedgerEditForm(current => ({ ...current, returnReason: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2.5">
                  {RETURN_REASON_OPTIONS.map(r => <option key={r} value={r}>{r}</option>)}
                </select>
              </label>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs font-bold text-slate-700">
                Quantity (Pairs) *
                <input required min="1" type="number" placeholder="Qty" value={ledgerEditForm.quantity} onFocus={e => e.target.select()} onChange={event => setLedgerEditForm(current => ({ ...current, quantity: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 p-2.5" />
              </label>
              <label className="block text-xs font-bold text-slate-700">
                Rate (Rs.) <span className="font-normal text-slate-400">(Optional)</span>
                <input min="0" step="0.01" type="number" placeholder="Optional" value={ledgerEditForm.rate} onFocus={e => e.target.select()} onChange={event => setLedgerEditForm(current => ({ ...current, rate: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 p-2.5" />
              </label>
            </div>
            <label className="block text-xs font-bold text-slate-700">
              Notes <span className="font-normal text-slate-400">(Optional)</span>
              <textarea rows={2} value={ledgerEditForm.remarks} onChange={event => setLedgerEditForm(current => ({ ...current, remarks: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 p-2.5" />
            </label>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button type="button" onClick={() => setEditingLedgerRow(null)} className="flex items-center gap-1 rounded-lg px-4 py-2 text-sm font-bold text-slate-600 hover:bg-slate-100 cursor-pointer">
                <ArrowLeft className="w-3.5 h-3.5" />Cancel / Back
              </button>
              <button disabled={saving || isSaveLocked} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50 cursor-pointer">
                {saving || isSaveLocked ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      <PrivateKeyDeleteModal
        isOpen={Boolean(deletingLedgerRow)}
        title="Delete Stitching Ledger Entry?"
        itemLabel={deletingLedgerRow ? `${deletingLedgerRow.description} (${formatDate(deletingLedgerRow.date)})` : ''}
        description="Entry will be safely archived in Recycle Bin and totals/balances will recalculate immediately."
        confirmButtonLabel="Delete Entry"
        onClose={() => setDeletingLedgerRow(null)}
        onConfirm={handleDeleteLedgerRow}
      />

      <PrivateKeyDeleteModal
        isOpen={Boolean(deleteStitcherTarget)}
        title="Delete Stitcher?"
        itemLabel={deleteStitcherTarget?.name || ''}
        description="Existing stitching orders and ledger history will be retained, and the stitcher profile will be archived safely in Recycle Bin."
        confirmButtonLabel="Delete Stitcher"
        onClose={() => setDeleteStitcherTarget(null)}
        onConfirm={handleDeleteStitcher}
      />

      {(() => {
        const visibleMainIds = new Set(filteredStitchers.map(s => s.id));
        const activeMainCount = selectedMainStitcherIds.filter(id => visibleMainIds.has(id)).length;
        const activeOrdersList = view === 'ready' ? orderRows.filter(row => readyOrderIds.has(row.orderId)) : orderRows;
        const visibleOrderIds = new Set(activeOrdersList.map(o => o.id));
        const activeOrderCount = selectedOrderIds.filter(id => visibleOrderIds.has(id)).length;
        const visibleLedgerIds = new Set(filteredLedgerRows.map(r => r.id));
        const activeLedgerCount = selectedLedgerIds.filter(id => visibleLedgerIds.has(id)).length;
        const visibleSummaryIds = new Set(combinedSummaryData.rows.map(r => r.id));
        const activeSummaryCount = selectedSummaryIds.filter(id => visibleSummaryIds.has(id)).length;
        return (
          <>
            <PrivateKeyDeleteModal
              isOpen={isBulkMainStitcherDeleteOpen}
              title={`Are you sure? Delete ${activeMainCount} selected entries?`}
              itemLabel={`${activeMainCount} Stitcher Profile(s)`}
              description="Selected stitchers will be archived safely in Recycle Bin. Existing ledger entries are not affected."
              confirmButtonLabel={`Yes, Delete Selected (${activeMainCount})`}
              wrongKeyMessage="Wrong Delete Key"
              onClose={() => setIsBulkMainStitcherDeleteOpen(false)}
              onConfirm={handleBulkDeleteMainStitchers}
            />

            <PrivateKeyDeleteModal
              isOpen={isBulkOrderDeleteOpen}
              title={`Are you sure? Delete ${activeOrderCount} selected entries?`}
              itemLabel={`${activeOrderCount} Stitching Order(s)`}
              description="Only selected orders will be deleted and moved to Recycle Bin."
              confirmButtonLabel={`Yes, Delete Selected (${activeOrderCount})`}
              wrongKeyMessage="Wrong Delete Key"
              onClose={() => setIsBulkOrderDeleteOpen(false)}
              onConfirm={handleBulkDeleteOrders}
            />

            <PrivateKeyDeleteModal
              isOpen={isBulkLedgerDeleteOpen}
              title={`Are you sure? Delete ${activeLedgerCount} selected entries?`}
              itemLabel={`${activeLedgerCount} Ledger Entry/Entries`}
              description="Only selected entries will be deleted and moved to Recycle Bin. Totals will recalculate immediately."
              confirmButtonLabel={`Yes, Delete Selected (${activeLedgerCount})`}
              wrongKeyMessage="Wrong Delete Key"
              onClose={() => setIsBulkLedgerDeleteOpen(false)}
              onConfirm={handleBulkDeleteLedgerEntries}
            />

            <PrivateKeyDeleteModal
              isOpen={isBulkSummaryDeleteOpen}
              title={`Are you sure? Delete ${activeSummaryCount} selected entries?`}
              itemLabel={`${activeSummaryCount} Summary Entry/Entries`}
              description="Only selected entries will be deleted and moved to Recycle Bin. Summary totals will recalculate immediately."
              confirmButtonLabel={`Yes, Delete Selected (${activeSummaryCount})`}
              wrongKeyMessage="Wrong Delete Key"
              onClose={() => setIsBulkSummaryDeleteOpen(false)}
              onConfirm={handleBulkDeleteSummaryEntries}
            />

            <PrivateKeyDeleteModal
              isOpen={Boolean(deletingCashbookEntry)}
              title="Delete Cash Entry?"
              itemLabel={deletingCashbookEntry ? `${deletingCashbookEntry.type === 'cash_in' ? 'Cash In' : 'Cash Out'} · Rs. ${deletingCashbookEntry.amount.toLocaleString()} (${deletingCashbookEntry.stitcherName})` : ''}
              description="Entry will be safely archived in Recycle Bin and Cash Book balance will recalculate immediately."
              confirmButtonLabel="Delete Entry"
              onClose={() => setDeletingCashbookEntry(null)}
              onConfirm={handleDeleteSingleCashbookEntry}
            />
          </>
        );
      })()}

      {/* CASH IN / CASH OUT MODAL (Strictly for current Stitcher Ledger, matching Cutting Management fields) */}
      {cashbookModalType && (
        <div
          onClick={e => { if (e.target === e.currentTarget) setCashbookModalType(null); }}
          className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs overflow-y-auto"
        >
          <form
            onClick={e => e.stopPropagation()}
            onSubmit={handleSaveCashbookEntry}
            className="my-auto max-h-[92vh] w-full max-w-md space-y-4 overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl sm:p-6"
          >
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className={`flex items-center gap-2 text-lg font-black ${cashbookModalType === 'cash_in' ? 'text-emerald-700' : 'text-red-700'}`}>
                  {cashbookModalType === 'cash_in' ? <Plus className="h-5 w-5 stroke-[3]" /> : <Minus className="h-5 w-5 stroke-[3]" />}
                  {cashbookModalType === 'cash_in' ? 'Record Cash In' : 'Record Cash Out'}
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  {cashbookModalType === 'cash_in'
                    ? `Cash received / credit for ${selectedStitcher?.name || 'Stitcher'} (separate from pair totals)`
                    : `Cash paid out to ${selectedStitcher?.name || 'Stitcher'} (separate from pair totals)`}
                </p>
              </div>
              <button type="button" onClick={() => setCashbookModalType(null)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 cursor-pointer" aria-label="Close">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs font-bold text-slate-700">
                Date *
                <input
                  required
                  type="date"
                  value={cashbookForm.date}
                  onChange={e => setCashbookForm(curr => ({ ...curr, date: e.target.value }))}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                />
              </label>
              <label className="block text-xs font-bold text-slate-700">
                Person (Stitcher) *
                <input
                  readOnly
                  type="text"
                  value={stitchers.find(s => s.id === cashbookForm.stitcherId)?.name || selectedStitcher?.name || ''}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-bold text-slate-800"
                />
              </label>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs font-bold text-slate-700">
                Amount (Rs.) *
                <input
                  required
                  type="number"
                  min="1"
                  step="any"
                  placeholder="e.g. 5000"
                  value={cashbookForm.amount}
                  onFocus={e => e.target.select()}
                  onChange={e => setCashbookForm(curr => ({ ...curr, amount: e.target.value }))}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-mono font-bold"
                />
              </label>
              <label className="block text-xs font-bold text-slate-700">
                Payment Method *
                <select
                  required
                  value={cashbookForm.paymentMethod}
                  onChange={e => setCashbookForm(curr => ({ ...curr, paymentMethod: e.target.value as CashPaymentMethod }))}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  {(['Cash', 'Bank', 'JazzCash', 'Easypaisa'] as const).map(method => (
                    <option key={method} value={method}>{method}</option>
                  ))}
                </select>
              </label>
            </div>

            <label className="block text-xs font-bold text-slate-700">
              Note / Reason <span className="font-normal text-slate-400">(Optional)</span>
              <textarea
                rows={2}
                value={cashbookForm.note}
                onChange={e => setCashbookForm(curr => ({ ...curr, note: e.target.value }))}
                placeholder="e.g. Advance, Weekly payment..."
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </label>

            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => setCashbookModalType(null)}
                disabled={saving || isSaveLocked}
                className="flex items-center gap-1 rounded-xl border border-slate-200 px-4 py-2 text-sm font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />Cancel
              </button>
              <button
                type="submit"
                disabled={saving || isSaveLocked}
                className={`rounded-xl px-5 py-2 text-sm font-bold text-white shadow-sm disabled:opacity-60 cursor-pointer ${cashbookModalType === 'cash_in' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-red-600 hover:bg-red-700'}`}
              >
                {saving || isSaveLocked ? 'Saving...' : cashbookModalType === 'cash_in' ? 'Save Cash In' : 'Save Cash Out'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* PER-STITCHER CASH BOOK MODAL (Strictly for current Stitcher only) */}
      {isCashBookModalOpen && selectedStitcher && (
        <div
          onClick={e => { if (e.target === e.currentTarget) setIsCashBookModalOpen(false); }}
          className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/60 p-3 sm:p-5 backdrop-blur-xs overflow-y-auto"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="my-auto flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
          >
            {/* Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
              <div>
                <h2 className="flex items-center gap-2 text-lg font-black text-slate-900 sm:text-xl">
                  <BookOpen className="h-5 w-5 text-slate-700" />
                  Cash Book - {selectedStitcher.name}
                </h2>
                <p className="text-xs text-slate-500">
                  Cash In &amp; Cash Out ledger strictly for {selectedStitcher.name} · Period: {formatStitchingDateRange(cashBookDateFilter, cashBookFromDate, cashBookToDate)}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={exportStitcherCashBookPdf}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-blue-700 cursor-pointer"
                >
                  <Printer className="h-4 w-4" />
                  Export PDF
                </button>
                <button
                  type="button"
                  onClick={() => setIsCashBookModalOpen(false)}
                  className="rounded-xl border border-slate-200 p-2 text-slate-500 hover:bg-slate-100 cursor-pointer"
                  aria-label="Close Cash Book"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-5">
              {/* Top Totals: Total Cash In | Total Cash Out | Cash Balance */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3">
                  <span className="block text-[11px] font-bold uppercase tracking-wider text-emerald-800">Total Cash In</span>
                  <p className="mt-1 font-mono text-xl font-black text-emerald-700">
                    Rs. {activeStitcherCashbookData.totalIn.toLocaleString()}
                  </p>
                </div>
                <div className="rounded-xl border border-red-200 bg-red-50/70 px-4 py-3">
                  <span className="block text-[11px] font-bold uppercase tracking-wider text-red-800">Total Cash Out</span>
                  <p className="mt-1 font-mono text-xl font-black text-red-700">
                    Rs. {activeStitcherCashbookData.totalOut.toLocaleString()}
                  </p>
                </div>
                <div className="rounded-xl border border-blue-200 bg-blue-50/70 px-4 py-3">
                  <span className="block text-[11px] font-bold uppercase tracking-wider text-blue-800">Cash Balance (In - Out)</span>
                  <p className={`mt-1 font-mono text-xl font-black ${activeStitcherCashbookData.balance < 0 ? 'text-red-700' : 'text-blue-800'}`}>
                    Rs. {activeStitcherCashbookData.balance.toLocaleString()}
                  </p>
                </div>
              </div>

              {/* Search + All Time Date Filter */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-[220px] flex-1">
                  <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    type="search"
                    value={cashBookSearch}
                    onChange={e => setCashBookSearch(e.target.value)}
                    placeholder="Search Date, Type, Amount, Method, Note..."
                    className="w-full rounded-xl border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs sm:text-sm"
                  />
                </div>
                <select
                  value={cashBookDateFilter}
                  onChange={e => setCashBookDateFilter(e.target.value as StitchingDateFilter)}
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold sm:text-sm"
                >
                  {STITCHING_DATE_FILTERS.map(f => (
                    <option key={f} value={f}>{f}</option>
                  ))}
                </select>
                {cashBookDateFilter === 'Custom Date Range' && (
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="flex items-center gap-1 text-xs font-semibold text-slate-600">
                      From
                      <input type="date" value={cashBookFromDate} onChange={e => setCashBookFromDate(e.target.value)} className="rounded-xl border border-slate-300 px-2.5 py-1.5 text-xs" />
                    </label>
                    <label className="flex items-center gap-1 text-xs font-semibold text-slate-600">
                      To
                      <input type="date" value={cashBookToDate} onChange={e => setCashBookToDate(e.target.value)} className="rounded-xl border border-slate-300 px-2.5 py-1.5 text-xs" />
                    </label>
                  </div>
                )}
              </div>

              {/* Table: Date | Type (Cash In / Cash Out) | Amount | Note | Balance */}
              <DragScrollDiv className="overflow-x-auto rounded-xl border border-slate-200">
                {activeStitcherCashbookData.rows.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-400">
                    No Cash In / Cash Out entries recorded for {selectedStitcher.name} in this period.
                  </div>
                ) : (
                  <table className="w-full min-w-[660px] text-left text-xs sm:text-sm">
                    <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-600">
                      <tr>
                        <th className="px-4 py-3">Date</th>
                        <th className="px-4 py-3">Type</th>
                        <th className="px-4 py-3 text-right">Amount</th>
                        <th className="px-4 py-3">Note</th>
                        <th className="px-4 py-3 text-right">Balance</th>
                        {canDeleteRecords && <th className="w-14 px-3 py-3 text-center">Del</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {activeStitcherCashbookData.rows.map(item => (
                        <tr key={item.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3 font-mono whitespace-nowrap">{formatDate(item.date)}</td>
                          <td className="px-4 py-3">
                            <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${item.type === 'cash_in' ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'}`}>
                              {item.type === 'cash_in' ? 'Cash In' : 'Cash Out'}
                            </span>
                            {item.paymentMethod && (
                              <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                                {item.paymentMethod}
                              </span>
                            )}
                          </td>
                          <td className={`px-4 py-3 text-right font-mono font-bold whitespace-nowrap ${item.type === 'cash_in' ? 'text-emerald-700' : 'text-red-700'}`}>
                            {item.type === 'cash_in' ? '+' : '-'}Rs. {item.amount.toLocaleString()}
                          </td>
                          <td className="px-4 py-3 text-slate-700">{item.note || '-'}</td>
                          <td className={`px-4 py-3 text-right font-mono font-black whitespace-nowrap ${item.runningBalance < 0 ? 'text-red-700' : 'text-slate-900'}`}>
                            Rs. {item.runningBalance.toLocaleString()}
                          </td>
                          {canDeleteRecords && (
                            <td className="px-3 py-3 text-center">
                              <button
                                type="button"
                                onClick={() => setDeletingCashbookEntry(item)}
                                className="rounded p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                                title="Delete cash entry"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t-2 border-slate-200 bg-slate-50 text-xs font-black text-slate-900">
                        <td className="px-4 py-3 uppercase">TOTAL ({activeStitcherCashbookData.rows.length})</td>
                        <td className="px-4 py-3">
                          <span className="text-emerald-700">In: Rs. {activeStitcherCashbookData.totalIn.toLocaleString()}</span>
                          <span className="mx-1.5 text-slate-300">|</span>
                          <span className="text-red-700">Out: Rs. {activeStitcherCashbookData.totalOut.toLocaleString()}</span>
                        </td>
                        <td></td>
                        <td className="px-4 py-3 text-right uppercase text-slate-600">Cash Balance:</td>
                        <td className={`px-4 py-3 text-right font-mono ${activeStitcherCashbookData.balance < 0 ? 'text-red-700' : 'text-blue-800'}`}>
                          Rs. {activeStitcherCashbookData.balance.toLocaleString()}
                        </td>
                        {canDeleteRecords && <td></td>}
                      </tr>
                    </tfoot>
                  </table>
                )}
              </DragScrollDiv>
            </div>
          </div>
        </div>
      )}
      {/* ADD / DEDUCT ADVANCE MODAL (Two-Way Synced with Advance Ledger) */}
      {isAddAdvanceOpen && selectedStitcher && (
        <div
          onClick={e => { if (e.target === e.currentTarget) setIsAddAdvanceOpen(false); }}
          className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs overflow-y-auto"
        >
          <form
            onClick={e => e.stopPropagation()}
            onSubmit={handleSaveStitcherAdvance}
            className="my-auto w-full max-w-md space-y-4 rounded-2xl bg-white p-5 shadow-2xl sm:p-6"
          >
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-lg font-black text-slate-900">
                  {advanceModalMode === 'give' ? '+ Add Maker / Worker Advance' : 'Deduct Advance'}
                </h2>
                <p className="text-xs text-slate-500">
                  Synced 2-way with Advance Ledger for {selectedStitcher.name}
                </p>
              </div>
              <button type="button" onClick={() => setIsAddAdvanceOpen(false)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>
            <label className="block text-xs font-bold text-slate-700">
              Date *
              <input
                required
                type="date"
                value={advanceForm.date}
                onChange={e => setAdvanceForm(curr => ({ ...curr, date: e.target.value }))}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="block text-xs font-bold text-slate-700">
              Amount (Rs.) *
              <input
                required
                type="number"
                min="1"
                step="any"
                placeholder="e.g. 5000"
                value={advanceForm.amount}
                onFocus={e => e.target.select()}
                onChange={e => setAdvanceForm(curr => ({ ...curr, amount: e.target.value }))}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono font-bold"
              />
            </label>
            <label className="block text-xs font-bold text-slate-700">
              Note <span className="font-normal text-slate-400">(Optional)</span>
              <input
                type="text"
                value={advanceForm.note}
                onChange={e => setAdvanceForm(curr => ({ ...curr, note: e.target.value }))}
                placeholder="Reason or note..."
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => setIsAddAdvanceOpen(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || isSaveLocked}
                className="rounded-xl bg-blue-600 px-5 py-2 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
              >
                {saving || isSaveLocked ? 'Saving...' : 'Save Advance'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* LINK ADVANCE LEDGER PARTY MODAL */}
      {isLinkAdvanceOpen && selectedStitcher && (
        <div
          onClick={e => { if (e.target === e.currentTarget) setIsLinkAdvanceOpen(false); }}
          className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs overflow-y-auto"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="my-auto flex max-h-[85vh] w-full max-w-md flex-col overflow-hidden rounded-2xl bg-white p-5 shadow-2xl"
          >
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-base font-black text-slate-900">Link Advance Ledger Party</h2>
                <p className="text-xs text-slate-500">Connect {selectedStitcher.name} with an Advance Ledger party</p>
              </div>
              <button type="button" onClick={() => setIsLinkAdvanceOpen(false)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-3">
              <input
                type="search"
                value={linkAdvanceSearch}
                onChange={e => setLinkAdvanceSearch(e.target.value)}
                placeholder="Search Advance Ledger party..."
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div className="mt-3 flex-1 space-y-1.5 overflow-y-auto">
              {selectedStitcherAdvanceSummary.party && (
                <button
                  type="button"
                  onClick={() => void handleLinkStitcherAdvanceParty(null)}
                  className="flex w-full items-center justify-between rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100 cursor-pointer"
                >
                  <span className="flex items-center gap-1.5"><Unlink className="h-3.5 w-3.5" />Unlink Current Party ({selectedStitcherAdvanceSummary.party.name})</span>
                </button>
              )}
              {availableMakerAdvanceParties.map(p => {
                const isLinked = p.linkedTargetType === 'maker' && p.linkedTargetId === selectedStitcher.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => void handleLinkStitcherAdvanceParty(p.id)}
                    className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left text-xs transition cursor-pointer ${
                      isLinked ? 'border-blue-600 bg-blue-50 font-bold text-blue-800' : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div>
                      <div className="font-bold text-slate-900">{p.name}</div>
                      <div className="text-[10px] text-slate-500">Category: {p.category || 'Maker'}</div>
                    </div>
                    {isLinked && <span className="rounded bg-blue-600 px-2 py-0.5 text-[10px] font-bold text-white">Linked</span>}
                  </button>
                );
              })}
              {availableMakerAdvanceParties.length === 0 && (
                <p className="py-6 text-center text-xs text-slate-400">No Advance Ledger parties match your search.</p>
              )}
            </div>
          </div>
        </div>
      )}

      <PrivateKeyDeleteModal
        isOpen={Boolean(deletingAdvanceEntry)}
        title="Delete Synced Advance Entry?"
        itemLabel={deletingAdvanceEntry ? `Rs. ${Math.abs(Number(deletingAdvanceEntry.amount) || 0).toLocaleString()} (${formatDate(deletingAdvanceEntry.date)})` : ''}
        description="This will remove the advance entry from both Stitching Management and Advance Ledger."
        confirmButtonLabel="Delete Advance Entry"
        onClose={() => setDeletingAdvanceEntry(null)}
        onConfirm={handleDeleteStitcherAdvanceEntry}
      />

      <DuplicateConfirmModal
        isOpen={Boolean(duplicateReceiveConfirm)}
        title="Duplicate Entry?"
        message={duplicateReceiveConfirm?.message || ''}
        confirmLabel="Yes, Add Entry"
        cancelLabel="No, Cancel"
        isBusy={saving || isSaveLocked}
        onConfirmYes={async () => {
          const pending = duplicateReceiveConfirm;
          setDuplicateReceiveConfirm(null);
          if (pending) await pending.onConfirmAdd();
        }}
        onCancelNo={() => setDuplicateReceiveConfirm(null)}
      />
    </div>
  );
};
