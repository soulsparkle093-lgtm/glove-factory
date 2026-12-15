import React, { useEffect, useMemo, useRef, useState } from 'react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { exportStyledExcelTable, StyledExcelRow } from '../utils/styledExcelExport';
import { openPdfInViewer } from '../utils/pdfViewerBus';
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  FileSpreadsheet,
  Link2,
  Minus,
  Pencil,
  Phone,
  Plus,
  Printer,
  Receipt,
  RotateCcw,
  Search,
  Square,
  Trash2,
  Unlink,
  Wallet,
  X
} from 'lucide-react';
import { useFactory } from '../context/FactoryContext';
import {
  AdvanceEntry,
  AdvanceParty,
  Stitcher,
  StitcherCategory,
  StitchingClosingBill,
  StitchingClosingBillItem,
  StitchingHistoryEntry,
  StitchingOrder,
  StitchingOrderStatus
} from '../types/factory';
import { formatCurrency, formatDate, getTodayKarachiDate, safeStringCompare, toPlainDateYMD } from '../utils/factoryFormatters';
import { PrivateKeyDeleteModal } from '../components/common/PrivateKeyDeleteModal';
import { BulkDeleteBar } from '../components/common/BulkDeleteControls';
import { DuplicateConfirmModal } from '../components/common/DuplicateConfirmModal';
import { DragScrollDiv } from '../hooks/useDragToScroll';
import { buildSameEntryMessage, useSubmitLock } from '../utils/formHelpers';
import { findAdvancePartiesForMaker, getMakerAdvanceSummary, normalizeAdvanceCategoryKey } from '../utils/advanceLedger';
import { limit } from 'firebase/firestore';
import { collection, db, deleteDoc, doc, onSnapshot, query, setDoc } from '../firebase';

type WorkspaceSubTab = 'workspace' | 'roster' | 'bills' | 'orders';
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

interface EntryRowInput {
  id: string;
  size: string;
  customSize: string;
  color: string;
  customColor: string;
  pairs: string;
}

const SIZE_OPTIONS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', 'S', 'M', 'L', 'XL', 'Standard'];
const COLOR_OPTIONS = ['Black', 'White', 'Brown', 'Navy', 'Grey', 'Tan', 'Red', 'Blue', 'Green'];
const RETURN_UNSTITCH_REASONS = [
  'Damaged Cloth',
  'Wrong Size',
  'No Time / Capacity',
  'Pattern / Material Issue',
  'Quality Issue',
  'Other'
];

const today = () => getTodayKarachiDate();
const numberValue = (value: string) => Number(value) || 0;
const normText = (v?: string) => (v || '').trim().toLowerCase();
const normArticle = (art?: string) => normText(art) || 'general';
const normSize = (sz?: string) => normText(sz).replace(/^size\s+/i, '') || 'standard';
const normColor = (clr?: string) => normText(clr) || 'standard';

const newEntryRow = (preset?: Partial<EntryRowInput>): EntryRowInput => ({
  id: `er-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
  size: preset?.size || '10',
  customSize: preset?.customSize || '',
  color: preset?.color || 'Black',
  customColor: preset?.customColor || '',
  pairs: preset?.pairs || ''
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

const belongsToStitcherCategory = (stitcher: Stitcher, category: StitcherCategory) => {
  const stitcherType = stitcher.stitcherType || 'factory_worker';
  return stitcherType === category || (category === 'stitching_maker' && stitcherType === 'outside_contractor');
};

const getMonogram = (name: string) => {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return (parts[0] || 'S').slice(0, 2).toUpperCase();
};

const sortNewestFirst = (a: StitchingHistoryEntry, b: StitchingHistoryEntry) =>
  safeStringCompare(b.date, a.date) ||
  safeStringCompare(b.createdAt || '', a.createdAt || '') ||
  safeStringCompare(b.id, a.id);

interface StatusRemainingRow {
  key: string;
  stitcherId: string;
  stitcherName: string;
  article: string;
  size: string;
  color: string;
  prevRemaining: number;
  newOut: number;
  totalOut: number;
  inStitch: number;
  returnUnstitch: number;
  remaining: number;
  lastDate: string;
}

export const StitchingPage: React.FC = () => {
  const {
    orders,
    products,
    articlesMaster,
    stitchers,
    stitchingOrders,
    stitchingHistory,
    stitcherKhataTransactions,
    stitchingClosingBills,
    advanceParties,
    advanceEntries,
    activeCompanyId,
    activeCompany,
    archiveToRecycleBin,
    addStitcher,
    updateStitcher,
    deleteStitcher,
    createStitchingOrder,
    updateStitchingOrderStatus,
    receiveStitchingOrder,
    returnStitchingOrder,
    updateStitchingHistoryEntry,
    deleteStitchingHistoryEntry,
    bulkDeleteStitchingHistoryEntries,
    createStitchingClosingBill,
    deleteStitchingClosingBill,
    addAdvanceParty,
    linkAdvancePartyTarget,
    addAdvanceEntry,
    deleteAdvanceEntry,
    showToast,
    canDeleteRecords
  } = useFactory();

  // Primary Category Tabs: STITCHER vs MAKER (identical design, strict data isolation)
  const [stitcherCategory, setStitcherCategory] = useState<StitcherCategory>('factory_worker');
  const [workspaceSubTab, setWorkspaceSubTab] = useState<WorkspaceSubTab>('roster');
  const [showReturnRemainingTable, setShowReturnRemainingTable] = useState<boolean>(false);

  // Optional individual Maker/Stitcher Full-Screen Ledger
  const [selectedStitcherId, setSelectedStitcherId] = useState<string | null>(getStitcherIdFromPath);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [personFilterId, setPersonFilterId] = useState<string>('all');
  const [dateFilter, setDateFilter] = useState<StitchingDateFilter>('All Time');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [rosterStatusFilter, setRosterStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');

  // 3 Separate Action Modals: OUT (Red) | IN STITCH (Green) | RETURN UNSTITCH (Grey)
  const [activeEntryModal, setActiveEntryModal] = useState<'OUT' | 'IN' | 'RETURN' | null>(null);
  const [entryForm, setEntryForm] = useState({
    date: today(),
    stitcherId: '',
    article: '',
    customArticle: '',
    orderId: '',
    returnReason: RETURN_UNSTITCH_REASONS[0],
    note: ''
  });
  const [entryRows, setEntryRows] = useState<EntryRowInput[]>([newEntryRow()]);

  // Add / Edit Maker or Stitcher Modal
  const [isStitcherModalOpen, setIsStitcherModalOpen] = useState(false);
  const [editingStitcher, setEditingStitcher] = useState<Stitcher | null>(null);
  const [pendingStitcherReturnToEntry, setPendingStitcherReturnToEntry] = useState(false);
  const [deleteStitcherTarget, setDeleteStitcherTarget] = useState<Stitcher | null>(null);
  const [stitcherForm, setStitcherForm] = useState({
    name: '',
    phone: '',
    city: '',
    perPairRate: '',
    stitcherType: 'stitching_maker' as StitcherCategory,
    isActive: true
  });

  // Edit / Delete History Entry
  const [editingHistoryEntry, setEditingHistoryEntry] = useState<StitchingHistoryEntry | null>(null);
  const [editEntryForm, setEditEntryForm] = useState({
    date: today(),
    article: '',
    size: '',
    color: '',
    quantity: '',
    returnReason: RETURN_UNSTITCH_REASONS[0],
    remarks: ''
  });
  const [deletingHistoryEntry, setDeletingHistoryEntry] = useState<StitchingHistoryEntry | null>(null);
  const [selectedHistoryIds, setSelectedHistoryIds] = useState<string[]>([]);
  const [isBulkDeleteHistoryOpen, setIsBulkDeleteHistoryOpen] = useState(false);

  // Closing & Make Bill Workflow
  const [isClosingModalOpen, setIsClosingModalOpen] = useState(false);
  const [closingStitcherId, setClosingStitcherId] = useState<string>('');
  const [tickedClosingEntryIds, setTickedClosingEntryIds] = useState<string[]>([]);
  const [isMakeBillModalOpen, setIsMakeBillModalOpen] = useState(false);
  const [billForm, setBillForm] = useState({
    billDate: today(),
    ratePerPair: '',
    advanceDeduct: '0',
    note: ''
  });
  const [viewingBill, setViewingBill] = useState<StitchingClosingBill | null>(null);
  const [deletingBillTarget, setDeletingBillTarget] = useState<StitchingClosingBill | null>(null);

  // Per-Stitcher Cashbook (retained inside individual ledger)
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

  // Advance Ledger integration inside individual ledger
  const [isAddAdvanceOpen, setIsAddAdvanceOpen] = useState(false);
  const [advanceModalMode, setAdvanceModalMode] = useState<'give' | 'deduct'>('give');
  const [advanceForm, setAdvanceForm] = useState({ date: today(), amount: '', note: '' });
  const [isLinkAdvanceOpen, setIsLinkAdvanceOpen] = useState(false);
  const [linkAdvanceSearch, setLinkAdvanceSearch] = useState('');
  const [deletingAdvanceEntry, setDeletingAdvanceEntry] = useState<AdvanceEntry | null>(null);

  // Duplicate check & submit lock
  const [saving, setSaving] = useState(false);
  const submitBusyRef = useRef(false);
  const { isLocked: isSaveLocked, runWithLock: runSaveWithLock } = useSubmitLock(2000);
  const [duplicateConfirm, setDuplicateConfirm] = useState<{
    message: string;
    onConfirmAdd: () => Promise<void>;
  } | null>(null);

  const entityLabel = stitcherCategory === 'stitching_maker' ? 'Maker' : 'Stitcher';
  const entityLabelPlural = stitcherCategory === 'stitching_maker' ? 'Makers' : 'Stitchers';

  // Restore deep-linked stitcher ledger if URL is /stitching/khata/:id
  useEffect(() => {
    const restoreStitcherRoute = () => {
      const id = getStitcherIdFromPath();
      setSelectedStitcherId(id);
      if (id) {
        const found = stitchers.find(s => s.id === id);
        if (found) {
          setStitcherCategory(
            found.stitcherType === 'stitching_maker' || found.stitcherType === 'outside_contractor'
              ? 'stitching_maker'
              : 'factory_worker'
          );
        }
      }
    };
    window.addEventListener('popstate', restoreStitcherRoute);
    return () => window.removeEventListener('popstate', restoreStitcherRoute);
  }, [stitchers]);

  // Listen to per-stitcher cashbook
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
          note: data.note ? String(data.note) : '',
          createdAt: String(data.createdAt || '')
        });
      });
      list.sort((a, b) => safeStringCompare(b.date, a.date) || safeStringCompare(b.createdAt, a.createdAt));
      setCashbookEntries(list);
    }, err => {
      console.error('Stitching cashbook snapshot error:', err);
    });
    return () => unsub();
  }, [activeCompanyId]);

  // Escape closes top modals cleanly
  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (isMakeBillModalOpen) { setIsMakeBillModalOpen(false); return; }
      if (viewingBill) { setViewingBill(null); return; }
      if (isClosingModalOpen) { setIsClosingModalOpen(false); return; }
      if (isStitcherModalOpen) { setIsStitcherModalOpen(false); setEditingStitcher(null); return; }
      if (activeEntryModal) { setActiveEntryModal(null); return; }
      if (editingHistoryEntry) { setEditingHistoryEntry(null); return; }
      if (cashbookModalType) { setCashbookModalType(null); return; }
      if (isCashBookModalOpen) { setIsCashBookModalOpen(false); return; }
      if (isAddAdvanceOpen) { setIsAddAdvanceOpen(false); return; }
      if (isLinkAdvanceOpen) { setIsLinkAdvanceOpen(false); return; }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [
    isMakeBillModalOpen,
    viewingBill,
    isClosingModalOpen,
    isStitcherModalOpen,
    activeEntryModal,
    editingHistoryEntry,
    cashbookModalType,
    isCashBookModalOpen,
    isAddAdvanceOpen,
    isLinkAdvanceOpen
  ]);

  // Category-scoped Stitchers / Makers (strictly separated!)
  const categoryStitchers = useMemo(() => {
    return stitchers
      .filter(s => belongsToStitcherCategory(s, stitcherCategory))
      .sort((a, b) => {
        if ((a.isActive !== false) !== (b.isActive !== false)) return a.isActive !== false ? -1 : 1;
        return (a.name || '').localeCompare(b.name || '');
      });
  }, [stitchers, stitcherCategory]);

  const categoryStitcherIdSet = useMemo(
    () => new Set(categoryStitchers.map(s => s.id)),
    [categoryStitchers]
  );

  const selectedStitcher = useMemo(
    () => (selectedStitcherId ? stitchers.find(s => s.id === selectedStitcherId) || null : null),
    [stitchers, selectedStitcherId]
  );

  // Distinct Articles from Products, ArticlesMaster, Orders, and Stitching history
  const articleOptions = useMemo(() => {
    const set = new Set<string>(['045', 'AB 1202', 'BTS']);
    products.forEach(p => { if (p.gloveName?.trim()) set.add(p.gloveName.trim()); });
    articlesMaster.forEach(a => { if (a.articleName?.trim()) set.add(a.articleName.trim()); });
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

  // All valid stitching history entries scoped STRICTLY to active Category (Maker vs Stitcher)
  const categoryHistory = useMemo(() => {
    return stitchingHistory
      .filter(h =>
        h.type !== 'STATUS' &&
        categoryStitcherIdSet.has(h.stitcherId)
      )
      .sort(sortNewestFirst);
  }, [stitchingHistory, categoryStitcherIdSet]);

  // Active person filter (either opened Full-Screen Maker/Stitcher or dropdown filter on workspace)
  const activeScopeStitcherId = selectedStitcher ? selectedStitcher.id : personFilterId;

  // Compute Per-(Stitcher + Article + Size + Color) Status / Remaining with Carry Forward
  const statusAndCycleData = useMemo(() => {
    const stitcherNameMap = new Map(categoryStitchers.map(s => [s.id, s.name]));
    const q = searchQuery.trim().toLowerCase();

    // Separate Closed vs Open entries
    const scopeEntries = categoryHistory.filter(h => {
      if (activeScopeStitcherId !== 'all' && h.stitcherId !== activeScopeStitcherId) return false;
      return true;
    });

    // Previous Carry Forward from closed entries (all closed cycles cumulative per Stitcher+Article+Size+Color)
    const closedBuckets = new Map<string, {
      stitcherId: string;
      stitcherName: string;
      article: string;
      size: string;
      color: string;
      out: number;
      inQty: number;
      ret: number;
      lastDate: string;
    }>();

    // Open entries inside active date filter
    const openBuckets = new Map<string, {
      stitcherId: string;
      stitcherName: string;
      article: string;
      size: string;
      color: string;
      out: number;
      inQty: number;
      ret: number;
      lastDate: string;
    }>();

    const makeKey = (h: StitchingHistoryEntry) =>
      `${h.stitcherId}::${normArticle(h.article)}::${normSize(h.size)}::${normColor(h.color)}`;

    scopeEntries.forEach(h => {
      const k = makeKey(h);
      const qty = Number(h.quantity) || 0;
      const stName = h.stitcherName || stitcherNameMap.get(h.stitcherId) || '-';
      const art = (h.article || 'General').trim() || 'General';
      const sz = (h.size || 'Standard').trim() || 'Standard';
      const clr = (h.color || 'Standard').trim() || 'Standard';

      if (h.closingId) {
        const b = closedBuckets.get(k) || {
          stitcherId: h.stitcherId,
          stitcherName: stName,
          article: art,
          size: sz,
          color: clr,
          out: 0,
          inQty: 0,
          ret: 0,
          lastDate: h.date
        };
        if (h.type === 'ISSUE') b.out += qty;
        else if (h.type === 'RECEIVE') b.inQty += qty;
        else if (h.type === 'RETURN') b.ret += qty;
        if (safeStringCompare(h.date, b.lastDate) > 0) b.lastDate = h.date;
        closedBuckets.set(k, b);
      } else {
        // Respect date filter for open-cycle activity
        if (!isStitchingDateInRange(h.date, dateFilter, fromDate, toDate)) return;
        const b = openBuckets.get(k) || {
          stitcherId: h.stitcherId,
          stitcherName: stName,
          article: art,
          size: sz,
          color: clr,
          out: 0,
          inQty: 0,
          ret: 0,
          lastDate: h.date
        };
        if (h.type === 'ISSUE') b.out += qty;
        else if (h.type === 'RECEIVE') b.inQty += qty;
        else if (h.type === 'RETURN') b.ret += qty;
        if (safeStringCompare(h.date, b.lastDate) > 0) b.lastDate = h.date;
        openBuckets.set(k, b);
      }
    });

    const allKeys = new Set<string>([...closedBuckets.keys(), ...openBuckets.keys()]);
    const rows: StatusRemainingRow[] = [];

    allKeys.forEach(k => {
      const cb = closedBuckets.get(k);
      const ob = openBuckets.get(k);
      const prevRemaining = cb ? Math.max(0, cb.out - cb.inQty - cb.ret) : 0;

      // Skip buckets that were completely settled (0 remaining) in prior closed cycles and have zero new open entries
      if (!ob && prevRemaining === 0) return;

      const base = ob || cb!;
      const newOut = ob?.out || 0;
      const totalOut = prevRemaining + newOut;
      const inStitch = ob?.inQty || 0;
      const returnUnstitch = ob?.ret || 0;
      const remaining = totalOut <= 0 ? 0 : Math.max(0, totalOut - inStitch - returnUnstitch);

      rows.push({
        key: k,
        stitcherId: base.stitcherId,
        stitcherName: base.stitcherName,
        article: base.article,
        size: base.size,
        color: base.color,
        prevRemaining,
        newOut,
        totalOut,
        inStitch,
        returnUnstitch,
        remaining,
        lastDate: ob?.lastDate || cb?.lastDate || ''
      });
    });

    rows.sort((a, b) => {
      if ((a.remaining > 0) !== (b.remaining > 0)) return a.remaining > 0 ? -1 : 1;
      return safeStringCompare(b.lastDate, a.lastDate) || a.article.localeCompare(b.article);
    });

    const filteredStatusRows = q
      ? rows.filter(r =>
          [
            r.stitcherName,
            r.article,
            r.size,
            r.color,
            String(r.totalOut),
            String(r.inStitch),
            String(r.returnUnstitch),
            String(r.remaining)
          ].some(v => v.toLowerCase().includes(q))
        )
      : rows;

    const totals = filteredStatusRows.reduce(
      (acc, r) => ({
        prevRemaining: acc.prevRemaining + r.prevRemaining,
        newOut: acc.newOut + r.newOut,
        totalOut: acc.totalOut + r.totalOut,
        inStitch: acc.inStitch + r.inStitch,
        returnUnstitch: acc.returnUnstitch + r.returnUnstitch,
        remaining: acc.remaining + r.remaining
      }),
      { prevRemaining: 0, newOut: 0, totalOut: 0, inStitch: 0, returnUnstitch: 0, remaining: 0 }
    );

    return { rows: filteredStatusRows, allRows: rows, totals };
  }, [categoryHistory, categoryStitchers, activeScopeStitcherId, dateFilter, fromDate, toDate, searchQuery]);

  // Filtered entry lists (Newest on Top) + Grouped by Closed Cycle for Accounting Double Line
  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const matchEntry = (h: StitchingHistoryEntry) => {
      if (activeScopeStitcherId !== 'all' && h.stitcherId !== activeScopeStitcherId) return false;
      if (!isStitchingDateInRange(h.date, dateFilter, fromDate, toDate)) return false;
      if (!q) return true;
      return [
        h.date,
        formatDate(h.date),
        h.stitcherName || '',
        h.article || '',
        h.size || '',
        h.color || '',
        String(h.quantity || ''),
        h.returnReason || '',
        h.remarks || '',
        h.closingBillNo || ''
      ].some(val => val.toLowerCase().includes(q));
    };

    const all = categoryHistory.filter(matchEntry).sort(sortNewestFirst);
    const outList = all.filter(h => h.type === 'ISSUE');
    const inList = all.filter(h => h.type === 'RECEIVE');
    const returnList = all.filter(h => h.type === 'RETURN');

    return {
      all,
      outList,
      inList,
      returnList,
      outTotal: outList.reduce((s, h) => s + (Number(h.quantity) || 0), 0),
      inTotal: inList.reduce((s, h) => s + (Number(h.quantity) || 0), 0),
      returnTotal: returnList.reduce((s, h) => s + (Number(h.quantity) || 0), 0)
    };
  }, [categoryHistory, activeScopeStitcherId, dateFilter, fromDate, toDate, searchQuery]);

  // Group entries into Closed Cycles (each ending with an Accounting Double Line) + Current Open Cycle below!
  const cycleGroupedLedger = useMemo(() => {
    const billById = new Map(stitchingClosingBills.map(b => [b.id, b]));
    const openEntries = filteredEntries.all.filter(h => !h.closingId);
    const closedMap = new Map<string, StitchingHistoryEntry[]>();
    filteredEntries.all.forEach(h => {
      if (!h.closingId) return;
      const arr = closedMap.get(h.closingId) || [];
      arr.push(h);
      closedMap.set(h.closingId, arr);
    });

    const closedCycles = Array.from(closedMap.entries())
      .map(([closingId, entries]) => {
        const bill = billById.get(closingId);
        const sorted = [...entries].sort(sortNewestFirst);
        return {
          closingId,
          billNo: bill?.billNo || sorted[0]?.closingBillNo || 'CLOSED',
          billDate: bill?.billDate || sorted[0]?.closedAt?.slice(0, 10) || sorted[0]?.date || '',
          bill,
          entries: sorted
        };
      })
      .sort((a, b) => safeStringCompare(a.billDate, b.billDate) || safeStringCompare(a.billNo, b.billNo));

    return { openEntries, closedCycles };
  }, [filteredEntries.all, stitchingClosingBills]);

  // Per-Stitcher lifetime & active stats for Roster cards
  const statsByStitcherId = useMemo(() => {
    const map: Record<string, {
      totalOut: number;
      totalIn: number;
      totalReturn: number;
      remaining: number;
      openEntryCount: number;
      billedTotal: number;
      lastWorkDate?: string;
    }> = {};
    categoryStitchers.forEach(s => {
      map[s.id] = { totalOut: 0, totalIn: 0, totalReturn: 0, remaining: 0, openEntryCount: 0, billedTotal: 0 };
    });
    const bucket = new Map<string, { stitcherId: string; out: number; inQty: number; ret: number }>();

    categoryHistory.forEach(h => {
      if (!map[h.stitcherId]) return;
      const qty = Number(h.quantity) || 0;
      if (h.type === 'ISSUE') map[h.stitcherId].totalOut += qty;
      else if (h.type === 'RECEIVE') map[h.stitcherId].totalIn += qty;
      else if (h.type === 'RETURN') map[h.stitcherId].totalReturn += qty;
      if (!h.closingId) map[h.stitcherId].openEntryCount += 1;
      if (!map[h.stitcherId].lastWorkDate || safeStringCompare(h.date, map[h.stitcherId].lastWorkDate!) > 0) {
        map[h.stitcherId].lastWorkDate = h.date;
      }
      const k = `${h.stitcherId}::${normArticle(h.article)}::${normSize(h.size)}::${normColor(h.color)}`;
      const b = bucket.get(k) || { stitcherId: h.stitcherId, out: 0, inQty: 0, ret: 0 };
      if (h.type === 'ISSUE') b.out += qty;
      else if (h.type === 'RECEIVE') b.inQty += qty;
      else if (h.type === 'RETURN') b.ret += qty;
      bucket.set(k, b);
    });

    bucket.forEach(b => {
      if (!map[b.stitcherId]) return;
      if (b.out > 0) {
        map[b.stitcherId].remaining += Math.max(0, b.out - b.inQty - b.ret);
      }
    });

    stitchingClosingBills.forEach(bill => {
      if (map[bill.stitcherId]) {
        map[bill.stitcherId].billedTotal += Number(bill.netPayable) || 0;
      }
    });

    return map;
  }, [categoryStitchers, categoryHistory, stitchingClosingBills]);

  // Synced Advance Ledger memos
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

  // Navigation helpers
  const openStitcherFullScreen = (stitcher: Stitcher) => {
    setSelectedStitcherId(stitcher.id);
    setSelectedHistoryIds([]);
    setShowReturnRemainingTable(false);
    window.history.pushState(null, '', `/stitching/khata/${encodeURIComponent(stitcher.id)}`);
  };

  const closeStitcherFullScreen = () => {
    setSelectedStitcherId(null);
    setSelectedHistoryIds([]);
    setShowReturnRemainingTable(false);
    if (window.location.pathname.startsWith('/stitching/khata/')) {
      window.history.pushState(null, '', '/stitching');
    }
  };

  // Open OUT / IN STITCH / RETURN UNSTITCH Modal
  const openActionModal = (
    mode: 'OUT' | 'IN' | 'RETURN',
    preset?: { stitcherId?: string; article?: string; size?: string; color?: string; pairs?: number; note?: string }
  ) => {
    const defaultStitcherId =
      preset?.stitcherId ||
      selectedStitcher?.id ||
      (personFilterId !== 'all' ? personFilterId : '') ||
      categoryStitchers.find(s => s.isActive !== false)?.id ||
      categoryStitchers[0]?.id ||
      '';

    const art = preset?.article || '';
    const knownArt = !art || articleOptions.includes(art);
    const sz = preset?.size || '10';
    const knownSz = !sz || SIZE_OPTIONS.includes(sz);
    const clr = preset?.color || 'Black';
    const knownClr = !clr || COLOR_OPTIONS.includes(clr);

    setEntryForm({
      date: today(),
      stitcherId: defaultStitcherId,
      article: knownArt ? art : '__CUSTOM__',
      customArticle: knownArt ? '' : art,
      orderId: '',
      returnReason: RETURN_UNSTITCH_REASONS[0],
      note: preset?.note || ''
    });
    setEntryRows([
      newEntryRow({
        size: knownSz ? sz : '__CUSTOM__',
        customSize: knownSz ? '' : sz,
        color: knownClr ? clr : '__CUSTOM__',
        customColor: knownClr ? '' : clr,
        pairs: preset?.pairs ? String(preset.pairs) : ''
      })
    ]);
    setActiveEntryModal(mode);
  };

  const openActionModalRef = useRef(openActionModal);
  openActionModalRef.current = openActionModal;
  useEffect(() => {
    const onGlobalOpenStitching = () => openActionModalRef.current('OUT');
    window.addEventListener('factory:open-stitching-order', onGlobalOpenStitching);
    return () => window.removeEventListener('factory:open-stitching-order', onGlobalOpenStitching);
  }, []);

  const resolveArticle = () => {
    if (entryForm.article === '__CUSTOM__') return entryForm.customArticle.trim() || 'General';
    return entryForm.article.trim() || 'General';
  };
  const resolveRowSize = (row: EntryRowInput) =>
    row.size === '__CUSTOM__' ? row.customSize.trim() || 'Standard' : row.size.trim() || 'Standard';
  const resolveRowColor = (row: EntryRowInput) =>
    row.color === '__CUSTOM__' ? row.customColor.trim() || 'Standard' : row.color.trim() || 'Standard';

  const executeSaveActionEntry = async (
    mode: 'OUT' | 'IN' | 'RETURN',
    validRows: EntryRowInput[],
    resolvedArticle: string,
    allowDuplicate: boolean
  ) => {
    const stitcher = stitchers.find(s => s.id === entryForm.stitcherId);
    if (!stitcher) {
      showToast(`Select a valid ${entityLabel}.`, 'error');
      return;
    }
    const groupId = `${mode.toLowerCase()}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    submitBusyRef.current = true;
    await runSaveWithLock(async () => {
      setSaving(true);
      try {
        let totalPairs = 0;
        const selectedOrder = entryForm.orderId ? orders.find(o => o.id === entryForm.orderId) : undefined;
        for (const row of validRows) {
          const qty = numberValue(row.pairs);
          const sz = resolveRowSize(row);
          const clr = resolveRowColor(row);
          if (mode === 'OUT') {
            const szLow = sz.toLowerCase();
            await createStitchingOrder({
              groupId,
              orderId: selectedOrder?.id || '',
              orderNo: selectedOrder?.orderNo || 'Direct / Stock',
              orderItemId: selectedOrder?.items[0]?.id || '',
              article: resolvedArticle,
              customerName: selectedOrder?.customerName || 'Direct / Stock',
              stitcherId: stitcher.id,
              stitcherName: stitcher.name,
              stitcherPhone: stitcher.phone,
              size: sz,
              color: clr,
              qty,
              sizes: {
                small: szLow === 's' || szLow === 'small' ? qty : 0,
                medium: szLow === 'm' || szLow === 'medium' ? qty : 0,
                large: szLow === 'l' || szLow === 'large' ? qty : 0,
                xl: szLow === 'xl' ? qty : 0
              },
              issueDate: entryForm.date,
              dueDate: selectedOrder?.deliveryDate || '',
              rate: 0,
              totalAmount: 0,
              advancePaid: 0,
              remainingBalance: 0,
              status: 'Pending',
              remarks: entryForm.note.trim()
            });
          } else if (mode === 'IN') {
            await receiveStitchingOrder({
              groupId,
              stitcherId: stitcher.id,
              article: resolvedArticle,
              size: sz,
              color: clr,
              date: entryForm.date,
              receivedQuantity: qty,
              lossQuantity: 0,
              rate: 0,
              remarks: entryForm.note.trim(),
              allowDuplicate
            });
          } else {
            await returnStitchingOrder({
              groupId,
              stitcherId: stitcher.id,
              date: entryForm.date,
              quantity: qty,
              rate: 0,
              article: resolvedArticle,
              size: sz,
              color: clr,
              returnReason: entryForm.returnReason,
              remarks: entryForm.note.trim(),
              allowDuplicate
            });
          }
          totalPairs += qty;
        }
        setActiveEntryModal(null);
        if (mode === 'RETURN') {
          setShowReturnRemainingTable(true);
        }
        const label = mode === 'OUT' ? 'OUT' : mode === 'IN' ? 'IN STITCH' : 'RETURN UNSTITCH';
        showToast(`${label} saved: ${totalPairs.toLocaleString()} pairs for ${stitcher.name}.`);
      } catch (err) {
        console.error('Stitching save error:', err);
        showToast(err instanceof Error ? err.message : 'Unable to save entry.', 'error');
      } finally {
        setSaving(false);
        submitBusyRef.current = false;
      }
    });
  };

  const handleSubmitEntryModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeEntryModal || submitBusyRef.current || saving || isSaveLocked) return;
    if (!entryForm.date) {
      showToast('Select a date.', 'error');
      return;
    }
    if (!entryForm.stitcherId) {
      showToast(`Select a ${entityLabel}.`, 'error');
      return;
    }
    const resolvedArticle = resolveArticle();
    if (!resolvedArticle || resolvedArticle === 'General') {
      showToast('Select or enter an Article.', 'error');
      return;
    }
    const validRows = entryRows.filter(r => numberValue(r.pairs) > 0);
    if (validRows.length === 0) {
      showToast('Enter Pairs greater than zero.', 'error');
      return;
    }

    const expectedType = activeEntryModal === 'OUT' ? 'ISSUE' : activeEntryModal === 'IN' ? 'RECEIVE' : 'RETURN';
    const cleanDate = entryForm.date.slice(0, 10);
    const matchedDup = validRows.find(row => {
      const qty = numberValue(row.pairs);
      const sz = normSize(resolveRowSize(row));
      const clr = normColor(resolveRowColor(row));
      return stitchingHistory.some(h =>
        h.type === expectedType &&
        h.stitcherId === entryForm.stitcherId &&
        (h.date || '').slice(0, 10) === cleanDate &&
        normArticle(h.article) === normArticle(resolvedArticle) &&
        normSize(h.size) === sz &&
        normColor(h.color) === clr &&
        Math.abs((Number(h.quantity) || 0) - qty) < 0.01
      );
    });

    if (matchedDup) {
      const actorName = stitchers.find(s => s.id === entryForm.stitcherId)?.name || entityLabel;
      setDuplicateConfirm({
        message: buildSameEntryMessage({
          date: entryForm.date,
          actor: actorName,
          article: resolvedArticle,
          size: `${resolveRowSize(matchedDup)} · ${resolveRowColor(matchedDup)}`,
          qty: numberValue(matchedDup.pairs)
        }),
        onConfirmAdd: async () => {
          await executeSaveActionEntry(activeEntryModal, validRows, resolvedArticle, true);
        }
      });
      return;
    }

    await executeSaveActionEntry(activeEntryModal, validRows, resolvedArticle, false);
  };

  // Add / Edit Stitcher or Maker
  const openStitcherEditor = (
    stitcher?: Stitcher,
    returnToEntry = false,
    explicitCategory?: StitcherCategory
  ) => {
    const targetCategory = explicitCategory || stitcherCategory;
    if (explicitCategory && explicitCategory !== stitcherCategory) {
      setStitcherCategory(explicitCategory);
    }
    setEditingStitcher(stitcher || null);
    setPendingStitcherReturnToEntry(returnToEntry);
    setStitcherForm({
      name: stitcher?.name || '',
      phone: stitcher?.phone || '',
      city: stitcher?.city || '',
      perPairRate: String(stitcher?.perPairRate || ''),
      stitcherType:
        stitcher?.stitcherType === 'outside_contractor'
          ? 'stitching_maker'
          : stitcher?.stitcherType || targetCategory,
      isActive: stitcher?.isActive !== false
    });
    setIsStitcherModalOpen(true);
  };

  const handleSaveStitcher = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitBusyRef.current || saving || isSaveLocked) return;
    if (!stitcherForm.name.trim()) {
      showToast(`Enter ${entityLabel} name.`, 'error');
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
          showToast(`${entityLabel} updated.`);
        } else {
          const created = await addStitcher({
            name: stitcherForm.name,
            phone: stitcherForm.phone,
            city: stitcherForm.city,
            perPairRate: numberValue(stitcherForm.perPairRate),
            stitcherType: stitcherForm.stitcherType,
            isActive: stitcherForm.isActive
          });
          if (pendingStitcherReturnToEntry && activeEntryModal) {
            setEntryForm(curr => ({ ...curr, stitcherId: created.id }));
          }
          showToast(`${entityLabel} "${created.name}" added.`);
        }
        setIsStitcherModalOpen(false);
        setEditingStitcher(null);
        setPendingStitcherReturnToEntry(false);
      } catch (err) {
        console.error('Unable to save maker/stitcher:', err);
        showToast(err instanceof Error ? err.message : 'Unable to save profile.', 'error');
      } finally {
        setSaving(false);
        submitBusyRef.current = false;
      }
    });
  };

  const handleDeleteStitcher = async (reason?: string) => {
    if (!deleteStitcherTarget) return;
    await deleteStitcher(deleteStitcherTarget.id, { reason });
    if (selectedStitcherId === deleteStitcherTarget.id) {
      closeStitcherFullScreen();
    }
    setDeleteStitcherTarget(null);
    showToast(`${entityLabel} deleted & moved to Recycle Bin.`);
  };

  // Edit / Delete History Entry
  const openEditHistory = (entry: StitchingHistoryEntry) => {
    setEditEntryForm({
      date: toPlainDateYMD(entry.date) || today(),
      article: entry.article || '',
      size: entry.size || 'Standard',
      color: entry.color || 'Black',
      quantity: String(entry.quantity || ''),
      returnReason: entry.returnReason || RETURN_UNSTITCH_REASONS[0],
      remarks: entry.remarks || ''
    });
    setEditingHistoryEntry(entry);
  };

  const handleSaveEditHistory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingHistoryEntry || submitBusyRef.current || saving || isSaveLocked) return;
    submitBusyRef.current = true;
    await runSaveWithLock(async () => {
      setSaving(true);
      try {
        await updateStitchingHistoryEntry(editingHistoryEntry.id, {
          date: editEntryForm.date,
          article: editEntryForm.article.trim() || 'General',
          size: editEntryForm.size.trim(),
          color: editEntryForm.color.trim(),
          quantity: numberValue(editEntryForm.quantity),
          rate: editingHistoryEntry.rate || 0,
          returnReason: editingHistoryEntry.type === 'RETURN' ? editEntryForm.returnReason : undefined,
          remarks: editEntryForm.remarks
        });
        setEditingHistoryEntry(null);
        showToast('Entry updated.');
      } catch (err) {
        console.error('Update history error:', err);
        showToast(err instanceof Error ? err.message : 'Unable to update entry.', 'error');
      } finally {
        setSaving(false);
        submitBusyRef.current = false;
      }
    });
  };

  const handleConfirmDeleteHistory = async (reason?: string) => {
    if (!deletingHistoryEntry) return;
    await deleteStitchingHistoryEntry(deletingHistoryEntry.id, { reason });
    setSelectedHistoryIds(prev => prev.filter(id => id !== deletingHistoryEntry.id));
    setDeletingHistoryEntry(null);
    showToast('Entry moved to Recycle Bin.');
  };

  const handleConfirmBulkDeleteHistory = async (reason?: string) => {
    if (selectedHistoryIds.length === 0) return;
    const count = await bulkDeleteStitchingHistoryEntries(selectedHistoryIds, { reason });
    setSelectedHistoryIds([]);
    setIsBulkDeleteHistoryOpen(false);
    showToast(`${count} entries deleted.`);
  };

  // ==================== REQUIREMENT 3: CLOSING + TICK + MAKE BILL + PDF ====================
  const openClosingScreen = () => {
    // Pick default Maker/Stitcher for Closing
    const candidateId =
      selectedStitcher?.id ||
      (personFilterId !== 'all' ? personFilterId : '') ||
      categoryStitchers.find(s => (statsByStitcherId[s.id]?.openEntryCount || 0) > 0)?.id ||
      categoryStitchers[0]?.id ||
      '';

    if (!candidateId) {
      showToast(`Add a ${entityLabel} first before opening Closing.`, 'error');
      return;
    }

    const openForCandidate = categoryHistory
      .filter(h => h.stitcherId === candidateId && !h.closingId)
      .sort(sortNewestFirst);

    setClosingStitcherId(candidateId);
    setTickedClosingEntryIds(openForCandidate.map(h => h.id));
    setIsClosingModalOpen(true);
  };

  const closingStitcher = useMemo(
    () => stitchers.find(s => s.id === closingStitcherId) || null,
    [stitchers, closingStitcherId]
  );

  const closingOpenEntries = useMemo(() => {
    if (!closingStitcherId) return [] as StitchingHistoryEntry[];
    return categoryHistory
      .filter(h => h.stitcherId === closingStitcherId && !h.closingId)
      .sort(sortNewestFirst);
  }, [categoryHistory, closingStitcherId]);

  // Previous Carry Forward balances per (Article + Size + Color) for the selected closingStitcher
  const closingCarryForwardMap = useMemo(() => {
    const map = new Map<string, number>();
    if (!closingStitcherId) return map;
    const closedMap = new Map<string, { out: number; inQty: number; ret: number }>();
    categoryHistory
      .filter(h => h.stitcherId === closingStitcherId && Boolean(h.closingId))
      .forEach(h => {
        const k = `${normArticle(h.article)}::${normSize(h.size)}::${normColor(h.color)}`;
        const b = closedMap.get(k) || { out: 0, inQty: 0, ret: 0 };
        const qty = Number(h.quantity) || 0;
        if (h.type === 'ISSUE') b.out += qty;
        else if (h.type === 'RECEIVE') b.inQty += qty;
        else if (h.type === 'RETURN') b.ret += qty;
        closedMap.set(k, b);
      });
    closedMap.forEach((b, k) => {
      const rem = b.out > 0 ? Math.max(0, b.out - b.inQty - b.ret) : 0;
      if (rem > 0) map.set(k, rem);
    });
    return map;
  }, [categoryHistory, closingStitcherId]);

  // Live calculation STRICTLY from Ticked [ ✓ ] rows! Unticked rows are NOT calculated.
  const tickedClosingSummary = useMemo(() => {
    const tickedSet = new Set(tickedClosingEntryIds);
    const tickedRows = closingOpenEntries.filter(h => tickedSet.has(h.id));

    let tickedOut = 0;
    let tickedIn = 0;
    let tickedReturn = 0;

    const itemMap = new Map<string, StitchingClosingBillItem>();

    tickedRows.forEach(h => {
      const qty = Number(h.quantity) || 0;
      const art = (h.article || 'General').trim() || 'General';
      const sz = (h.size || 'Standard').trim() || 'Standard';
      const clr = (h.color || 'Standard').trim() || 'Standard';
      const k = `${normArticle(art)}::${normSize(sz)}::${normColor(clr)}`;
      const prevCarry = closingCarryForwardMap.get(k) || 0;

      const existing = itemMap.get(k) || {
        article: art,
        size: sz,
        color: clr,
        outQty: 0,
        inQty: 0,
        returnQty: 0,
        remainingQty: 0,
        carryForwardQty: prevCarry
      };

      if (h.type === 'ISSUE') {
        tickedOut += qty;
        existing.outQty += qty;
      } else if (h.type === 'RECEIVE') {
        tickedIn += qty;
        existing.inQty += qty;
      } else if (h.type === 'RETURN') {
        tickedReturn += qty;
        existing.returnQty += qty;
      }
      itemMap.set(k, existing);
    });

    const items = Array.from(itemMap.values()).map(item => {
      const effectiveOut = item.carryForwardQty + item.outQty;
      const rem = effectiveOut <= 0 ? 0 : Math.max(0, effectiveOut - item.inQty - item.returnQty);
      return { ...item, remainingQty: rem };
    });

    // Strict Ticked Totals (Ticked OUT, Ticked IN, Ticked Return, Remaining)
    const tickedCarrySum = items.reduce((s, i) => s + i.carryForwardQty, 0);
    const tickedRemaining = Math.max(0, (tickedOut + tickedCarrySum) - tickedIn - tickedReturn);

    return {
      tickedRows,
      items,
      tickedOut,
      tickedCarrySum,
      tickedIn,
      tickedReturn,
      tickedRemaining
    };
  }, [closingOpenEntries, tickedClosingEntryIds, closingCarryForwardMap]);

  const nextBillNoPreview = useMemo(() => {
    let maxSeq = 0;
    stitchingClosingBills.forEach(b => {
      const m = /^BILL-(\d+)$/i.exec((b.billNo || '').trim());
      if (m) {
        const n = Number(m[1]);
        if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
      }
    });
    return `BILL-${String(maxSeq + 1).padStart(3, '0')}`;
  }, [stitchingClosingBills]);

  const openMakeBillStep = () => {
    if (tickedClosingSummary.tickedRows.length === 0) {
      showToast('Tick at least one row to Close & Make Bill.', 'error');
      return;
    }
    setBillForm({
      billDate: today(),
      ratePerPair: closingStitcher?.perPairRate ? String(closingStitcher.perPairRate) : '',
      advanceDeduct: '0',
      note: ''
    });
    setIsMakeBillModalOpen(true);
  };

  const closingStitcherAdvanceBalance = closingStitcherId
    ? advanceSummaryByStitcherId[closingStitcherId]?.balance || 0
    : 0;

  // Bill is calculated STRICTLY on IN Pairs ONLY (never Remaining!)
  const billRate = Math.max(0, numberValue(billForm.ratePerPair));
  const billGrossTotal = Math.round(tickedClosingSummary.tickedIn * billRate * 100) / 100;
  const billAdvanceDeduct = Math.max(0, Math.min(billGrossTotal, numberValue(billForm.advanceDeduct)));
  const billNetPayable = Math.max(0, Math.round((billGrossTotal - billAdvanceDeduct) * 100) / 100);

  const handleSaveClosingBill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!closingStitcher || submitBusyRef.current || saving || isSaveLocked) return;
    if (tickedClosingSummary.tickedRows.length === 0) {
      showToast('Tick at least one entry first.', 'error');
      return;
    }
    if (tickedClosingSummary.tickedIn > 0 && billRate <= 0) {
      showToast('Enter Rate Per Pair greater than zero.', 'error');
      return;
    }

    submitBusyRef.current = true;
    await runSaveWithLock(async () => {
      setSaving(true);
      try {
        let advanceEntryId = '';
        if (billAdvanceDeduct > 0) {
          const advParty = await ensureLinkedMakerAdvanceParty(closingStitcher);
          const createdAdv = await addAdvanceEntry({
            partyId: advParty.id,
            type: 'advance_recovered',
            date: billForm.billDate,
            amount: -Math.abs(billAdvanceDeduct),
            detail: `Advance Deducted (${nextBillNoPreview})`,
            note: `Deducted in Stitching Closing Bill ${nextBillNoPreview}`,
            linkedBillScope: 'stitching',
            linkedLedgerScope: 'stitching',
            linkedTargetType: 'maker',
            linkedTargetId: closingStitcher.id
          });
          advanceEntryId = createdAdv.id;
        }

        const savedBill = await createStitchingClosingBill({
          billDate: billForm.billDate,
          stitcherId: closingStitcher.id,
          stitcherCategory,
          entryIds: tickedClosingSummary.tickedRows.map(r => r.id),
          items: tickedClosingSummary.items,
          totalOutPairs: tickedClosingSummary.tickedOut,
          totalInPairs: tickedClosingSummary.tickedIn,
          totalReturnPairs: tickedClosingSummary.tickedReturn,
          totalRemainingPairs: tickedClosingSummary.tickedRemaining,
          ratePerPair: billRate,
          totalAmount: billGrossTotal,
          advanceDeducted: billAdvanceDeduct,
          netPayable: billNetPayable,
          note: billForm.note.trim(),
          advanceEntryId
        });

        setIsMakeBillModalOpen(false);
        setIsClosingModalOpen(false);
        setTickedClosingEntryIds([]);
        setViewingBill(savedBill);
        showToast(`Bill ${savedBill.billNo} saved & cycle closed with Double Line!`);
      } catch (err) {
        console.error('Closing Bill save error:', err);
        showToast(err instanceof Error ? err.message : 'Unable to save Closing Bill.', 'error');
      } finally {
        setSaving(false);
        submitBusyRef.current = false;
      }
    });
  };

  const exportClosingBillPdf = (bill: StitchingClosingBill) => {
    const companyTitle = activeCompany?.name || 'Gloves Factory ERP';
    const roleLabel = bill.stitcherCategory === 'stitching_maker' ? 'Maker' : 'Stitcher';
    const pdf = new jsPDF({ orientation: 'portrait' });

    pdf.setFontSize(16);
    pdf.setTextColor(30, 58, 138);
    pdf.text(companyTitle.toUpperCase(), 14, 16);

    pdf.setFontSize(12);
    pdf.setTextColor(15, 23, 42);
    pdf.text(`STITCHING CLOSING BILL RECEIPT`, 14, 24);

    pdf.setFontSize(9.5);
    pdf.text(`Bill No: ${bill.billNo}`, 14, 32);
    pdf.text(`Date: ${formatDate(bill.billDate)}`, 90, 32);
    pdf.text(`${roleLabel}: ${bill.stitcherName}`, 14, 38);
    pdf.text(`Rate / Pair: Rs. ${bill.ratePerPair.toLocaleString()}`, 90, 38);

    autoTable(pdf, {
      startY: 44,
      theme: 'grid',
      head: [['Article', 'Size', 'Color', 'Prev Rem', 'OUT', 'IN Stitch (Billed)', 'Return Unstitch', 'Remaining']],
      body: bill.items.map(it => [
        it.article,
        it.size,
        it.color,
        String(it.carryForwardQty || 0),
        String(it.outQty),
        String(it.inQty),
        String(it.returnQty),
        String(it.remainingQty)
      ]),
      foot: [[
        'TOTAL',
        '',
        '',
        String(bill.items.reduce((s, i) => s + (i.carryForwardQty || 0), 0)),
        String(bill.totalOutPairs),
        String(bill.totalInPairs),
        String(bill.totalReturnPairs),
        String(bill.totalRemainingPairs)
      ]],
      styles: { fontSize: 8.5, cellPadding: 2.5, textColor: [15, 23, 42], lineColor: [51, 65, 85] },
      headStyles: { fillColor: [30, 58, 138], textColor: [255, 255, 255], fontStyle: 'bold' },
      footStyles: { fillColor: [239, 246, 255], textColor: [15, 23, 42], fontStyle: 'bold' }
    });

    const finalY = (pdf as any).lastAutoTable?.finalY ? (pdf as any).lastAutoTable.finalY + 10 : 120;
    pdf.setFontSize(10);
    pdf.setTextColor(15, 23, 42);
    pdf.text(`Billed IN Pairs (Only IN Pairs Billed): ${bill.totalInPairs.toLocaleString()} Pairs`, 14, finalY);
    pdf.text(`Rate Per Pair: Rs. ${bill.ratePerPair.toLocaleString()}`, 14, finalY + 6);
    pdf.text(`Total Amount: Rs. ${bill.totalAmount.toLocaleString()}`, 14, finalY + 12);
    pdf.text(`Advance Minus: -Rs. ${bill.advanceDeducted.toLocaleString()}`, 14, finalY + 18);

    pdf.setFontSize(12);
    pdf.setTextColor(29, 78, 216);
    pdf.text(`NET PAYABLE: Rs. ${bill.netPayable.toLocaleString()}`, 14, finalY + 27);

    // Accounting Double Line on PDF
    pdf.setDrawColor(15, 23, 42);
    pdf.setLineWidth(0.6);
    pdf.line(14, finalY + 31, 196, finalY + 31);
    pdf.line(14, finalY + 32.5, 196, finalY + 32.5);

    if (bill.totalRemainingPairs > 0) {
      pdf.setFontSize(9);
      pdf.setTextColor(185, 28, 28);
      pdf.text(`Note: ${bill.totalRemainingPairs.toLocaleString()} Remaining pairs carried forward to next cycle OUT.`, 14, finalY + 39);
    }

    pdf.setFontSize(9);
    pdf.setTextColor(71, 85, 105);
    pdf.text('Prepared By: ____________________', 14, finalY + 54);
    pdf.text(`${roleLabel} Signature: ____________________`, 120, finalY + 54);

    openPdfInViewer(pdf, `${bill.billNo}-${bill.stitcherName.replace(/[^a-z0-9]+/gi, '-')}.pdf`, {
      title: `Bill Receipt ${bill.billNo} — ${bill.stitcherName}`
    });
  };

  // ==================== CASHBOOK & ADVANCE HANDLERS (Individual Ledger) ====================
  const openCashbookModal = (type: 'cash_in' | 'cash_out', stitcherId: string) => {
    setCashbookForm({ date: today(), stitcherId, amount: '', note: '', paymentMethod: 'Cash' });
    setCashbookModalType(type);
  };

  const handleSaveCashbookEntry = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!cashbookModalType || submitBusyRef.current || saving || isSaveLocked) return;
    const targetStitcher = stitchers.find(s => s.id === cashbookForm.stitcherId) || selectedStitcher;
    if (!targetStitcher) { showToast(`Select a ${entityLabel}.`, 'error'); return; }
    const amt = Number(cashbookForm.amount);
    if (!Number.isFinite(amt) || amt <= 0) { showToast('Enter a positive amount.', 'error'); return; }
    if (!db) { showToast('Database connection is unavailable.', 'error'); return; }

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
        setCashbookModalType(null);
        showToast(payload.type === 'cash_in' ? 'Cash In recorded' : 'Cash Out recorded');
      } catch (err) {
        console.error('Cashbook save error:', err);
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
    await archiveToRecycleBin({
      whatWasDeleted: `Stitching ${target.type === 'cash_in' ? 'Cash In' : 'Cash Out'}: Rs. ${target.amount.toLocaleString()} (${target.stitcherName})`,
      module: 'Stitching Management',
      itemType: 'stitching_cashbook',
      deletedBy: 'Admin',
      reason,
      originalData: target
    }).catch(() => {});
    await deleteDoc(doc(db, 'stitching_cashbook', target.id));
    setDeletingCashbookEntry(null);
    showToast('Cash entry deleted.');
  };

  const activeStitcherCashbookData = useMemo(() => {
    if (!selectedStitcher) return { rows: [] as Array<StitchingCashbookEntry & { runningBalance: number }>, totalIn: 0, totalOut: 0, balance: 0 };
    const q = cashBookSearch.trim().toLowerCase();
    const filtered = cashbookEntries
      .filter(entry => {
        if (entry.stitcherId !== selectedStitcher.id) return false;
        if (!isStitchingDateInRange(entry.date, cashBookDateFilter, cashBookFromDate, cashBookToDate)) return false;
        if (!q) return true;
        return [entry.date, formatDate(entry.date), String(entry.amount), entry.paymentMethod || '', entry.note || '']
          .some(v => v.toLowerCase().includes(q));
      })
      .sort((a, b) => safeStringCompare(a.date, b.date) || safeStringCompare(a.createdAt, b.createdAt));

    let running = 0;
    let totalIn = 0;
    let totalOut = 0;
    const rows = filtered.map(entry => {
      if (entry.type === 'cash_in') { totalIn += entry.amount; running += entry.amount; }
      else { totalOut += entry.amount; running -= entry.amount; }
      return { ...entry, runningBalance: running };
    });
    return { rows: [...rows].reverse(), totalIn, totalOut, balance: totalIn - totalOut };
  }, [cashbookEntries, selectedStitcher, cashBookSearch, cashBookDateFilter, cashBookFromDate, cashBookToDate]);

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
    if (!Number.isFinite(amt) || amt <= 0) { showToast('Enter an amount greater than zero.', 'error'); return; }
    submitBusyRef.current = true;
    await runSaveWithLock(async () => {
      setSaving(true);
      try {
        const party = await ensureLinkedMakerAdvanceParty(selectedStitcher);
        await addAdvanceEntry({
          partyId: party.id,
          type: advanceModalMode === 'give' ? 'advance_given' : 'advance_recovered',
          date: advanceForm.date,
          amount: advanceModalMode === 'give' ? Math.abs(amt) : -Math.abs(amt),
          detail: advanceModalMode === 'give' ? 'Advance Given' : 'Advance Deducted',
          note: advanceForm.note.trim() || undefined,
          linkedBillScope: 'stitching',
          linkedLedgerScope: 'stitching',
          linkedTargetType: 'maker',
          linkedTargetId: selectedStitcher.id
        });
        setIsAddAdvanceOpen(false);
        showToast(advanceModalMode === 'give' ? 'Advance added & synced.' : 'Advance deducted & synced.');
      } catch (err) {
        console.error('Advance save error:', err);
        showToast(err instanceof Error ? err.message : 'Failed to save advance.', 'error');
      } finally {
        setSaving(false);
        submitBusyRef.current = false;
      }
    });
  };

  const handleLinkStitcherAdvanceParty = async (partyId: string | null) => {
    if (!selectedStitcher) return;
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
      showToast(`Linked Advance Ledger to ${selectedStitcher.name}.`);
    } else {
      showToast(`Unlinked Advance Ledger from ${selectedStitcher.name}.`);
    }
    setIsLinkAdvanceOpen(false);
  };

  const handleDeleteStitcherAdvanceEntry = async (reason?: string) => {
    if (!deletingAdvanceEntry) return;
    await deleteAdvanceEntry(deletingAdvanceEntry.id, { reason });
    setDeletingAdvanceEntry(null);
    showToast('Advance entry deleted.');
  };

  // Excel Export for Unified Return + Remaining Status Table
  const exportStatusExcel = async () => {
    const excelRows: StyledExcelRow[] = statusAndCycleData.rows.map(r => ({
      values: [
        r.lastDate ? formatDate(r.lastDate) : '-',
        r.stitcherName,
        r.article,
        r.size,
        r.color,
        r.prevRemaining,
        r.newOut,
        r.totalOut,
        r.inStitch,
        r.returnUnstitch,
        r.remaining
      ]
    }));
    await exportStyledExcelTable({
      fileName: `stitching-${entityLabel.toLowerCase()}-return-remaining-${today()}.xlsx`,
      sheetName: `${entityLabel} Return+Rem`,
      title: `Stitching Management (${entityLabel}) — Return + Remaining`,
      subtitle: `Period: ${formatStitchingDateRange(dateFilter, fromDate, toDate)}`,
      columns: [
        { header: 'Date', width: 13, align: 'left' },
        { header: `${entityLabel} Name`, width: 20, align: 'left' },
        { header: 'Article', width: 18, align: 'left' },
        { header: 'Size', width: 10, align: 'center' },
        { header: 'Color', width: 12, align: 'center' },
        { header: 'Prev Rem', width: 10, align: 'center' },
        { header: 'New OUT', width: 10, align: 'center' },
        { header: 'Total OUT', width: 11, align: 'center' },
        { header: 'IN Stitch', width: 11, align: 'center' },
        { header: 'Return Unstitch', width: 14, align: 'center' },
        { header: 'Pending', width: 12, align: 'center' }
      ],
      rows: excelRows,
      totalRow: {
        mergeCols: 5,
        label: 'TOTAL',
        cells: {
          5: { value: statusAndCycleData.totals.prevRemaining, align: 'center' },
          6: { value: statusAndCycleData.totals.newOut, align: 'center' },
          7: { value: statusAndCycleData.totals.totalOut, align: 'center' },
          8: { value: statusAndCycleData.totals.inStitch, align: 'center' },
          9: { value: statusAndCycleData.totals.returnUnstitch, align: 'center' },
          10: { value: statusAndCycleData.totals.remaining, align: 'center' }
        }
      }
    });
  };

  // Filtered Bills list for active category (or active full-screen stitcher)
  const categoryBills = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return stitchingClosingBills
      .filter(b => {
        if (!categoryStitcherIdSet.has(b.stitcherId)) return false;
        if (selectedStitcher && b.stitcherId !== selectedStitcher.id) return false;
        if (!selectedStitcher && personFilterId !== 'all' && b.stitcherId !== personFilterId) return false;
        if (!q) return true;
        return [b.billNo, b.stitcherName, b.billDate, b.note || ''].some(v => v.toLowerCase().includes(q));
      })
      .sort((a, b) => safeStringCompare(b.billDate, a.billDate) || safeStringCompare(b.createdAt, a.createdAt));
  }, [stitchingClosingBills, categoryStitcherIdSet, selectedStitcher, personFilterId, searchQuery]);

  // Filtered Orders list for Orders subtab
  const categoryOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return stitchingOrders
      .filter(o => {
        if (!categoryStitcherIdSet.has(o.stitcherId)) return false;
        if (selectedStitcher && o.stitcherId !== selectedStitcher.id) return false;
        if (!isStitchingDateInRange(o.issueDate, dateFilter, fromDate, toDate)) return false;
        if (!q) return true;
        return [o.orderNo, o.article, o.stitcherName, o.size || '', o.color || ''].some(v => v.toLowerCase().includes(q));
      })
      .sort((a, b) => safeStringCompare(b.issueDate, a.issueDate));
  }, [stitchingOrders, categoryStitcherIdSet, selectedStitcher, dateFilter, fromDate, toDate, searchQuery]);

  // Reusable compact table for IN STITCH / OUT / RETURN entries (Light Blue Closed Rows + Bold TOTAL Row + Double Line)
  const renderEntryHistoryRows = (
    list: StitchingHistoryEntry[],
    kind: 'OUT' | 'IN' | 'RETURN' | 'ALL',
    sectionTitle?: string
  ) => {
    const totalQty = list.reduce((s, h) => s + (Number(h.quantity) || 0), 0);
    const showDoubleLineView = Boolean(selectedStitcher || personFilterId !== 'all');

    const openRows = list.filter(h => !h.closingId);
    const closedByClosing = new Map<string, StitchingHistoryEntry[]>();
    if (showDoubleLineView) {
      list.filter(h => Boolean(h.closingId)).forEach(h => {
        const cid = h.closingId!;
        const arr = closedByClosing.get(cid) || [];
        arr.push(h);
        closedByClosing.set(cid, arr);
      });
    }
    const billLookup = new Map(stitchingClosingBills.map(b => [b.id, b]));
    const orderedClosedBatches = Array.from(closedByClosing.entries())
      .map(([cid, rows]) => {
        const b = billLookup.get(cid);
        const batchPairs = rows.reduce((s, r) => s + (Number(r.quantity) || 0), 0);
        return {
          cid,
          billNo: b?.billNo || rows[0]?.closingBillNo || 'CLOSED',
          billDate: b?.billDate || rows[0]?.closedAt?.slice(0, 10) || rows[0]?.date || '',
          bill: b,
          batchPairs,
          rows: [...rows].sort(sortNewestFirst)
        };
      })
      .sort((a, b) => safeStringCompare(a.billDate, b.billDate) || safeStringCompare(a.billNo, b.billNo));

    const headerColorClass =
      kind === 'IN'
        ? 'bg-green-700 text-white'
        : kind === 'OUT'
          ? 'bg-red-700 text-white'
          : kind === 'RETURN'
            ? 'bg-slate-700 text-white'
            : 'bg-blue-700 text-white';

    const badgePillClass =
      kind === 'IN'
        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
        : kind === 'OUT'
          ? 'bg-red-50 text-red-800 border-red-200'
          : 'bg-slate-100 text-slate-700 border-slate-300';

    const renderSingleRow = (h: StitchingHistoryEntry) => {
      const isOut = h.type === 'ISSUE';
      const isIn = h.type === 'RECEIVE';
      const isChecked = selectedHistoryIds.includes(h.id);
      const isClosed = Boolean(h.closingId);
      return (
        <tr
          key={h.id}
          className={`transition ${
            isChecked
              ? 'bg-blue-100/80'
              : isClosed
                ? 'bg-blue-50/85 hover:bg-blue-100/70'
                : 'bg-white hover:bg-slate-50/80'
          }`}
        >
          {canDeleteRecords && (
            <td className="w-8 px-2 py-1.5 text-center">
              <input
                type="checkbox"
                checked={isChecked}
                onChange={() =>
                  setSelectedHistoryIds(prev =>
                    prev.includes(h.id) ? prev.filter(id => id !== h.id) : [...prev, h.id]
                  )
                }
                className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 cursor-pointer"
                aria-label={`Select ${h.article}`}
              />
            </td>
          )}
          <td className="px-2.5 py-1.5 font-mono text-[11px] whitespace-nowrap text-slate-700">{formatDate(h.date)}</td>
          <td className="px-2.5 py-1.5 text-xs font-bold text-slate-900 whitespace-nowrap">{h.stitcherName}</td>
          {kind === 'ALL' && (
            <td className="px-2.5 py-1.5 text-xs">
              <span
                className={`inline-flex rounded px-1.5 py-0.5 text-[10px] font-black ${
                  isOut
                    ? 'bg-red-100 text-red-700'
                    : isIn
                      ? 'bg-emerald-100 text-emerald-700'
                      : 'bg-slate-200 text-slate-700'
                }`}
              >
                {isOut ? 'OUT' : isIn ? 'IN STITCH' : 'RETURN'}
              </span>
            </td>
          )}
          <td className="px-2.5 py-1.5 text-xs font-bold text-slate-900 whitespace-nowrap">{h.article || 'General'}</td>
          <td className="px-2.5 py-1.5 text-xs text-center font-semibold text-slate-700 whitespace-nowrap">{h.size || 'Std'}</td>
          <td className="px-2.5 py-1.5 text-xs text-center font-semibold text-slate-700 whitespace-nowrap">{h.color || 'Std'}</td>
          <td
            className={`px-2.5 py-1.5 text-right font-mono tabular-nums text-xs font-black whitespace-nowrap ${
              isOut ? 'text-red-600' : isIn ? 'text-emerald-700' : 'text-slate-700'
            }`}
          >
            {Number(h.quantity || 0).toLocaleString()}
          </td>
          {kind === 'RETURN' && (
            <td className="px-2.5 py-1.5 text-[11px] text-slate-600 whitespace-nowrap">{h.returnReason || '-'}</td>
          )}
          <td className="px-2.5 py-1.5 text-[11px] text-slate-500 max-w-[150px] truncate" title={h.remarks || ''}>
            {h.remarks || (kind !== 'RETURN' && h.returnReason ? h.returnReason : '-')}
          </td>
          <td className="px-2.5 py-1.5 text-[11px] whitespace-nowrap">
            {h.closingBillNo ? (
              <span className="inline-flex items-center rounded bg-blue-100 border border-blue-200 px-1.5 py-0.5 text-[10px] font-bold text-blue-800">
                {h.closingBillNo}
              </span>
            ) : (
              <span className="inline-flex rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                Open
              </span>
            )}
          </td>
          <td className="px-2.5 py-1.5 text-right whitespace-nowrap">
            <div className="inline-flex items-center gap-1">
              {h.type === 'RETURN' && (
                <button
                  type="button"
                  onClick={() =>
                    openActionModal('OUT', {
                      stitcherId: '',
                      article: h.article,
                      size: h.size,
                      color: h.color,
                      pairs: h.quantity,
                      note: `Reassigned from ${h.stitcherName}`
                    })
                  }
                  className="rounded bg-red-50 border border-red-200 px-2 py-0.5 text-[10px] font-bold text-red-700 hover:bg-red-100 cursor-pointer"
                  title={`Assign returned unstitched pairs to another ${entityLabel}`}
                >
                  Reassign OUT
                </button>
              )}
              <button
                type="button"
                onClick={() => openEditHistory(h)}
                className="rounded p-1 text-slate-400 hover:text-blue-600 cursor-pointer"
                title="Edit"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
              {canDeleteRecords && (
                <button
                  type="button"
                  onClick={() => setDeletingHistoryEntry(h)}
                  className="rounded p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                  title="Delete"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </td>
        </tr>
      );
    };

    const colCount =
      (canDeleteRecords ? 1 : 0) +
      8 +
      (kind === 'ALL' ? 1 : 0) +
      (kind === 'RETURN' ? 1 : 0);

    return (
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-2xs">
        {sectionTitle && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/90 px-3 py-2">
            <h3 className="text-xs font-black uppercase tracking-wide text-slate-900">
              {sectionTitle}
            </h3>
            <div className="flex items-center gap-2">
              <span className={`rounded-md border px-2 py-0.5 text-[11px] font-mono font-black ${badgePillClass}`}>
                {list.length} Entries · {totalQty.toLocaleString()} Prs
              </span>
            </div>
          </div>
        )}

        {list.length === 0 ? (
          <div className="py-5 px-4 text-center text-xs text-slate-400">
            No {kind === 'OUT' ? 'OUT' : kind === 'IN' ? 'IN STITCH' : kind === 'RETURN' ? 'RETURN UNSTITCH' : ''} entries yet.
          </div>
        ) : (
          <DragScrollDiv className="overflow-x-auto">
            <table className="w-full min-w-[780px] text-left border-collapse">
              <thead className={`${headerColorClass} text-[10.5px] font-bold uppercase tracking-wider`}>
                <tr>
                  {canDeleteRecords && (
                    <th className="w-8 px-2 py-2 text-center">
                      <input
                        type="checkbox"
                        checked={list.length > 0 && list.every(h => selectedHistoryIds.includes(h.id))}
                        onChange={() => {
                          const ids = list.map(h => h.id);
                          const allSel = ids.length > 0 && ids.every(id => selectedHistoryIds.includes(id));
                          setSelectedHistoryIds(allSel ? [] : ids);
                        }}
                        className="h-3.5 w-3.5 rounded border-white/50 text-blue-600 cursor-pointer"
                        aria-label="Select all entries"
                      />
                    </th>
                  )}
                  <th className="px-2.5 py-2">Date</th>
                  <th className="px-2.5 py-2">{entityLabel} Name</th>
                  {kind === 'ALL' && <th className="px-2.5 py-2">Type</th>}
                  <th className="px-2.5 py-2">Article</th>
                  <th className="px-2.5 py-2 text-center">Size</th>
                  <th className="px-2.5 py-2 text-center">Color</th>
                  <th className="px-2.5 py-2 text-right">Pairs</th>
                  {kind === 'RETURN' && <th className="px-2.5 py-2">Reason</th>}
                  <th className="px-2.5 py-2">Note</th>
                  <th className="px-2.5 py-2">Cycle</th>
                  <th className="px-2.5 py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {showDoubleLineView ? (
                  <>
                    {orderedClosedBatches.map(batch => (
                      <React.Fragment key={batch.cid}>
                        {batch.rows.map(renderSingleRow)}
                        {/* BOLD LIGHT-GREY TOTAL ROW ABOVE ACCOUNTING DOUBLE LINE */}
                        <tr className="bg-slate-200/80 text-[11px] font-black text-slate-900">
                          <td
                            colSpan={(canDeleteRecords ? 1 : 0) + 5 + (kind === 'ALL' ? 1 : 0)}
                            className="px-2.5 py-1.5 uppercase"
                          >
                            TOTAL ({batch.billNo})
                            {batch.bill && (
                              <span className="ml-2 font-mono text-[10.5px] font-bold text-slate-700 normal-case">
                                OUT = {batch.bill.totalOutPairs.toLocaleString()} · IN = {batch.bill.totalInPairs.toLocaleString()} · Return = {batch.bill.totalReturnPairs.toLocaleString()} · Rem = {batch.bill.totalRemainingPairs.toLocaleString()}
                              </span>
                            )}
                          </td>
                          <td className="px-2.5 py-1.5 text-right font-mono tabular-nums">
                            {batch.batchPairs.toLocaleString()} Prs
                          </td>
                          <td colSpan={kind === 'RETURN' ? 4 : 3} className="px-2.5 py-1.5 text-right text-[10px] font-bold text-slate-600">
                            {formatDate(batch.billDate)}
                          </td>
                        </tr>
                        {/* ACCOUNTING DOUBLE LINE SEPARATOR */}
                        <tr className="bg-blue-50/75">
                          <td
                            colSpan={colCount}
                            className="border-t-4 border-b-4 border-double border-slate-900 px-3 py-1.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-black text-slate-900">
                              <span className="flex flex-wrap items-center gap-2">
                                <span className="rounded bg-blue-700 px-2 py-0.5 text-[10px] text-white">
                                  CLOSED · {batch.billNo}
                                </span>
                                <span>{formatDate(batch.billDate)}</span>
                                {batch.bill && (
                                  <span className="font-mono text-blue-900">
                                    Net Payable: Rs. {batch.bill.netPayable.toLocaleString()}
                                    {batch.bill.totalRemainingPairs > 0
                                      ? ` · Carry Forward: ${batch.bill.totalRemainingPairs.toLocaleString()} Prs`
                                      : ''}
                                  </span>
                                )}
                              </span>
                              {batch.bill && (
                                <button
                                  type="button"
                                  onClick={() => exportClosingBillPdf(batch.bill!)}
                                  className="inline-flex items-center gap-1 rounded bg-white border border-blue-300 px-2 py-0.5 text-[11px] font-bold text-blue-700 hover:bg-blue-100 cursor-pointer"
                                >
                                  <Printer className="h-3 w-3" /> PDF
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      </React.Fragment>
                    ))}
                    {openRows.length > 0 && orderedClosedBatches.length > 0 && (
                      <tr className="bg-emerald-50/60">
                        <td colSpan={colCount} className="px-3 py-1 text-[10.5px] font-black uppercase tracking-wider text-emerald-800">
                          New Cycle / Active Open Entries
                        </td>
                      </tr>
                    )}
                    {openRows.map(renderSingleRow)}
                  </>
                ) : (
                  list.map(renderSingleRow)
                )}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-300 bg-slate-100 text-xs font-black text-slate-900">
                  <td
                    colSpan={(canDeleteRecords ? 1 : 0) + 5 + (kind === 'ALL' ? 1 : 0)}
                    className="px-2.5 py-2 uppercase"
                  >
                    TOTAL ({list.length} Entries)
                  </td>
                  <td className="px-2.5 py-2 text-right font-mono tabular-nums">{totalQty.toLocaleString()} Prs</td>
                  <td colSpan={kind === 'RETURN' ? 4 : 3}></td>
                </tr>
              </tfoot>
            </table>
          </DragScrollDiv>
        )}
      </section>
    );
  };

  // ==================== INDIVIDUAL LEDGER WORKSPACE (V39: IN -> OUT -> TOGGLEABLE RETURN + REMAINING TABLE) ====================
  const renderMainWorkspaceSection = (isIndividualFullScreen: boolean) => {
    const scopeName = isIndividualFullScreen && selectedStitcher
      ? selectedStitcher.name
      : personFilterId !== 'all'
        ? categoryStitchers.find(s => s.id === personFilterId)?.name || entityLabelPlural
        : `All ${entityLabelPlural}`;

    const activeAdvanceBal = selectedStitcher
      ? selectedStitcherAdvanceSummary.balance
      : personFilterId !== 'all'
        ? advanceSummaryByStitcherId[personFilterId]?.balance || 0
        : 0;

    const openReturnEntriesByBucket = new Map<string, StitchingHistoryEntry[]>();
    filteredEntries.returnList
      .filter(h => !h.closingId)
      .forEach(h => {
        const key = `${h.stitcherId}::${normArticle(h.article)}::${normSize(h.size)}::${normColor(h.color)}`;
        const arr = openReturnEntriesByBucket.get(key) || [];
        arr.push(h);
        openReturnEntriesByBucket.set(key, arr);
      });

    return (
      <div className="space-y-2.5">
        {/* COMPACT HALF-HEIGHT 1-LINE 3 BUTTONS: [ OUT ] [ IN STITCH ] [ RETURN / REMAINING ] */}
        <div className="rounded-xl border border-slate-200 bg-white p-2.5 shadow-2xs space-y-2">
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => openActionModal('OUT')}
              className="h-8 sm:h-9 flex items-center justify-center gap-1 rounded-lg bg-red-600 px-2 py-1 text-[11px] sm:text-xs font-black text-white shadow-2xs transition hover:bg-red-700 active:scale-[0.99] cursor-pointer whitespace-nowrap"
            >
              <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
              <span>OUT</span>
            </button>
            <button
              type="button"
              onClick={() => openActionModal('IN')}
              className="h-8 sm:h-9 flex items-center justify-center gap-1 rounded-lg bg-green-600 px-2 py-1 text-[11px] sm:text-xs font-black text-white shadow-2xs transition hover:bg-green-700 active:scale-[0.99] cursor-pointer whitespace-nowrap"
            >
              <ArrowDownLeft className="h-3.5 w-3.5 shrink-0" />
              <span>IN STITCH</span>
            </button>
            <button
              type="button"
              onClick={() => setShowReturnRemainingTable(prev => !prev)}
              aria-expanded={showReturnRemainingTable}
              className={`h-8 sm:h-9 flex items-center justify-center gap-1 rounded-lg px-2 py-1 text-[11px] sm:text-xs font-black shadow-2xs transition active:scale-[0.99] cursor-pointer whitespace-nowrap ${
                showReturnRemainingTable
                  ? 'bg-blue-700 text-white ring-2 ring-blue-300'
                  : 'bg-slate-600 text-white hover:bg-slate-700'
              }`}
            >
              {showReturnRemainingTable ? (
                <ChevronUp className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 shrink-0" />
              )}
              <span className="truncate">RETURN / REMAINING</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[180px] flex-1">
              <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="search"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder={`Search Article, Size, Color, Note...`}
                className="w-full rounded-lg border border-slate-300 bg-slate-50/70 py-1.5 pl-8 pr-3 text-xs focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
            </div>

            <select
              value={dateFilter}
              onChange={e => setDateFilter(e.target.value as StitchingDateFilter)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700"
            >
              {STITCHING_DATE_FILTERS.map(f => (
                <option key={f} value={f}>{f}</option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => void exportStatusExcel()}
              className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-100 cursor-pointer"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" /> Excel
            </button>
          </div>

          {dateFilter === 'Custom Date Range' && (
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <label className="flex items-center gap-1 text-xs font-semibold text-slate-600">
                From
                <input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)} className="rounded-lg border border-slate-300 px-2 py-1 text-xs" />
              </label>
              <label className="flex items-center gap-1 text-xs font-semibold text-slate-600">
                To
                <input type="date" value={toDate} onChange={e => setToDate(e.target.value)} className="rounded-lg border border-slate-300 px-2 py-1 text-xs" />
              </label>
            </div>
          )}
        </div>

        {selectedHistoryIds.length > 0 && canDeleteRecords && (
          <BulkDeleteBar
            selectedCount={selectedHistoryIds.length}
            totalCount={filteredEntries.all.length}
            allSelected={selectedHistoryIds.length === filteredEntries.all.length && filteredEntries.all.length > 0}
            itemLabel="entries"
            onToggleSelectAll={() =>
              setSelectedHistoryIds(
                selectedHistoryIds.length === filteredEntries.all.length ? [] : filteredEntries.all.map(h => h.id)
              )
            }
            onClearSelection={() => setSelectedHistoryIds([])}
            onDeleteSelected={() => setIsBulkDeleteHistoryOpen(true)}
            deleteButtonLabel={`Delete (${selectedHistoryIds.length})`}
          />
        )}

        {/* 1. IN TABLE (TOP / FIRST) */}
        {renderEntryHistoryRows(
          filteredEntries.inList,
          'IN',
          `1. IN STITCH TABLE (${scopeName})`
        )}

        {/* 2. OUT TABLE (SECOND) */}
        {renderEntryHistoryRows(
          filteredEntries.outList,
          'OUT',
          `2. OUT TABLE (${scopeName})`
        )}

        {/* 3. UNIFIED RETURN + REMAINING TABLE (SHOWN ONLY WHEN [ RETURN / REMAINING ] BUTTON IS CLICKED) */}
        {showReturnRemainingTable && (
          <section className="rounded-xl border border-blue-200 bg-white overflow-hidden shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-blue-50/75 px-3 py-2">
              <div>
                <h3 className="text-xs font-black uppercase tracking-wide text-blue-950">
                  RETURN + REMAINING TABLE · {scopeName}
                </h3>
                <p className="text-[10.5px] text-slate-600">
                  PENDING = OUT - IN STITCH - RETURN UNSTITCH · Green = 0, Red = Pending
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => openActionModal('RETURN')}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-700 hover:bg-slate-800 px-2.5 py-1 text-[11px] font-black text-white shadow-2xs cursor-pointer whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5 stroke-[2.75]" />
                  <span>RETURN ENTRY</span>
                </button>
                <span className="rounded-md bg-white border border-blue-200 px-2 py-0.5 text-[11px] font-bold text-blue-800">
                  {statusAndCycleData.rows.length} Rows
                </span>
              </div>
            </div>

            <DragScrollDiv className="overflow-x-auto">
              <table className="w-full min-w-[840px] text-left border-collapse">
                <thead className="bg-blue-700 text-white text-[10.5px] font-bold uppercase tracking-wider">
                  <tr>
                    <th className="px-2.5 py-2 whitespace-nowrap">Date</th>
                    <th className="px-2.5 py-2 whitespace-nowrap">{entityLabel} Name</th>
                    <th className="px-2.5 py-2 whitespace-nowrap">Article</th>
                    <th className="px-2.5 py-2 text-center whitespace-nowrap">Size</th>
                    <th className="px-2.5 py-2 text-center whitespace-nowrap">Color</th>
                    <th className="px-2.5 py-2 text-right whitespace-nowrap">OUT</th>
                    <th className="px-2.5 py-2 text-right whitespace-nowrap">IN STITCH</th>
                    <th className="px-2.5 py-2 text-right whitespace-nowrap">RETURN UNSTITCH</th>
                    <th className="px-2.5 py-2 text-right whitespace-nowrap">PENDING / REMAINING</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {statusAndCycleData.rows.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="px-4 py-6 text-center text-xs text-slate-500">
                        No open or remaining pairs yet. Tap <b>OUT</b> above or <b>+ RETURN ENTRY</b> to add an entry.
                      </td>
                    </tr>
                  ) : (
                    statusAndCycleData.rows.map(r => {
                      const isDone = r.remaining === 0;
                      const bucketReturns = openReturnEntriesByBucket.get(r.key) || [];
                      const latestReturn = bucketReturns[0];
                      return (
                        <tr
                          key={r.key}
                          className={`transition ${
                            isDone
                              ? 'bg-emerald-50/85 hover:bg-emerald-100/70'
                              : 'bg-rose-50/85 hover:bg-rose-100/70'
                          }`}
                        >
                          <td className="px-2.5 py-2 font-mono text-[11px] text-slate-700 whitespace-nowrap">
                            {r.lastDate ? formatDate(r.lastDate) : '-'}
                          </td>
                          <td className="px-2.5 py-2 text-xs font-bold text-blue-800 whitespace-nowrap">{r.stitcherName}</td>
                          <td className="px-2.5 py-2 text-xs font-black text-slate-900 whitespace-nowrap">{r.article}</td>
                          <td className="px-2.5 py-2 text-xs text-center font-bold text-slate-800 whitespace-nowrap">{r.size}</td>
                          <td className="px-2.5 py-2 text-xs text-center font-semibold text-slate-700 whitespace-nowrap">{r.color}</td>
                          <td className="px-2.5 py-2 text-right font-mono tabular-nums text-xs font-bold text-red-700 whitespace-nowrap">
                            <div>{r.totalOut.toLocaleString()}</div>
                            {r.prevRemaining > 0 && (
                              <div className="text-[10px] font-semibold text-blue-700">
                                Prev {r.prevRemaining} + New {r.newOut}
                              </div>
                            )}
                          </td>
                          <td className="px-2.5 py-2 text-right font-mono tabular-nums text-xs font-bold text-emerald-700 whitespace-nowrap">
                            {r.inStitch.toLocaleString()}
                          </td>
                          <td className="px-2.5 py-2 text-right font-mono tabular-nums text-xs font-bold text-slate-800">
                            <div>{r.returnUnstitch.toLocaleString()}</div>
                            {latestReturn && (
                              <div className="mt-0.5 flex flex-wrap items-center justify-end gap-1 font-sans text-[10px] font-medium text-slate-600">
                                {latestReturn.returnReason && (
                                  <span className="truncate max-w-[110px]" title={latestReturn.returnReason}>
                                    {latestReturn.returnReason}
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    openActionModal('OUT', {
                                      stitcherId: '',
                                      article: latestReturn.article,
                                      size: latestReturn.size,
                                      color: latestReturn.color,
                                      pairs: latestReturn.quantity,
                                      note: `Reassigned from ${latestReturn.stitcherName}`
                                    })
                                  }
                                  className="rounded bg-red-50 border border-red-200 px-1.5 py-0.2 text-[9.5px] font-bold text-red-700 hover:bg-red-100 cursor-pointer"
                                  title={`Assign returned unstitched pairs to another ${entityLabel}`}
                                >
                                  Reassign
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openEditHistory(latestReturn)}
                                  className="rounded p-0.5 text-slate-400 hover:text-blue-600 cursor-pointer"
                                  title="Edit Return Entry"
                                >
                                  <Pencil className="h-3 w-3" />
                                </button>
                                {canDeleteRecords && (
                                  <button
                                    type="button"
                                    onClick={() => setDeletingHistoryEntry(latestReturn)}
                                    className="rounded p-0.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                                    title="Delete Return Entry"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="px-2.5 py-2 text-right font-mono tabular-nums text-xs font-black whitespace-nowrap">
                            <span
                              className={`inline-flex items-center rounded px-2 py-0.5 ${
                                isDone ? 'bg-emerald-600 text-white' : 'bg-red-600 text-white'
                              }`}
                            >
                              {r.remaining.toLocaleString()}
                            </span>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
                {statusAndCycleData.rows.length > 0 && (
                  <tfoot>
                    <tr className="border-t-2 border-slate-400 bg-blue-50 text-xs font-black text-slate-900">
                      <td colSpan={5} className="px-2.5 py-2 uppercase">
                        TOTAL (RETURN + REMAINING)
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono tabular-nums text-red-700">
                        {statusAndCycleData.totals.totalOut.toLocaleString()}
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono tabular-nums text-emerald-700">
                        {statusAndCycleData.totals.inStitch.toLocaleString()}
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono tabular-nums text-slate-800">
                        {statusAndCycleData.totals.returnUnstitch.toLocaleString()}
                      </td>
                      <td className={`px-2.5 py-2 text-right font-mono tabular-nums ${statusAndCycleData.totals.remaining > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                        {statusAndCycleData.totals.remaining.toLocaleString()} Prs
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </DragScrollDiv>
          </section>
        )}

        {/* COMPACT BOTTOM CLOSING / MAKE BILL BAR */}
        <div className="rounded-xl border border-blue-200 bg-blue-50/70 px-3.5 py-2.5 flex flex-col sm:flex-row items-center justify-between gap-2">
          <div className="text-xs text-blue-900">
            <span className="font-black">Closing &amp; Bill ({scopeName})</span>
            {activeAdvanceBal > 0 && (
              <span className="ml-2 font-bold text-blue-700">· Advance: Rs. {activeAdvanceBal.toLocaleString()}</span>
            )}
          </div>
          <button
            type="button"
            onClick={openClosingScreen}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-black text-white shadow-xs hover:bg-blue-700 active:scale-[0.99] cursor-pointer"
          >
            <Receipt className="h-4 w-4" />
            <span>CLOSING / MAKE BILL</span>
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-3 pb-10 w-full min-w-0 overflow-x-clip">
      {/* FULL-SCREEN INDIVIDUAL STITCHER / MAKER LEDGER VIEW */}
      {selectedStitcher ? (
        <div className="space-y-3">
          {/* Compact Individual Header */}
          <section className="rounded-xl border border-slate-200 bg-white p-3 sm:p-4 shadow-2xs space-y-2.5">
            <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={closeStitcherFullScreen}
                  className="rounded-lg border border-slate-200 p-2 text-slate-700 hover:bg-slate-100 cursor-pointer"
                  title="Back"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-blue-600 text-xs font-black text-white">
                  {getMonogram(selectedStitcher.name)}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-black uppercase text-blue-800">
                      {belongsToStitcherCategory(selectedStitcher, 'stitching_maker') ? 'MAKER' : 'STITCHER'}
                    </span>
                    <button
                      type="button"
                      onClick={() => openStitcherEditor(selectedStitcher)}
                      className="text-[11px] font-bold text-blue-600 hover:underline cursor-pointer"
                    >
                      Edit
                    </button>
                  </div>
                  <h2 className="text-lg font-black text-slate-900 truncate">{selectedStitcher.name}</h2>
                  {selectedStitcher.phone && (
                    <p className="text-[11px] text-slate-500 flex items-center gap-1">
                      <Phone className="h-3 w-3" /> {selectedStitcher.phone}
                    </p>
                  )}
                </div>
              </div>

              {/* Financial & Advance Quick Buttons */}
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => openStitcherAdvanceModal('give')}
                  className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-blue-700 cursor-pointer"
                >
                  <Wallet className="h-3.5 w-3.5" /> + Advance
                </button>
                <button
                  type="button"
                  onClick={() => openCashbookModal('cash_in', selectedStitcher.id)}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" /> Cash In
                </button>
                <button
                  type="button"
                  onClick={() => openCashbookModal('cash_out', selectedStitcher.id)}
                  className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-red-700 cursor-pointer"
                >
                  <Minus className="h-3.5 w-3.5" /> Cash Out
                </button>
                <button
                  type="button"
                  onClick={() => setIsCashBookModalOpen(true)}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-slate-900 cursor-pointer"
                >
                  <BookOpen className="h-3.5 w-3.5" /> Cash Book
                </button>
              </div>
            </div>

            {/* Individual Account & Advance Strip */}
            <div className="grid grid-cols-3 gap-2 border-t border-slate-100 pt-2">
              <div className="rounded-lg border border-blue-200 bg-blue-50/70 px-2.5 py-1.5">
                <span className="block text-[9.5px] font-bold uppercase text-blue-800">Total Billed</span>
                <p className="font-mono text-xs sm:text-sm font-black text-blue-800">
                  Rs. {(statsByStitcherId[selectedStitcher.id]?.billedTotal || 0).toLocaleString()}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 flex items-center justify-between gap-1">
                <div className="min-w-0">
                  <span className="block text-[9.5px] font-bold uppercase text-slate-600">Advance</span>
                  <p className="font-mono text-xs sm:text-sm font-black text-slate-900 truncate">
                    Rs. {selectedStitcherAdvanceSummary.balance.toLocaleString()}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => { setLinkAdvanceSearch(''); setIsLinkAdvanceOpen(true); }}
                  className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[9.5px] font-bold text-blue-700 hover:bg-blue-50 cursor-pointer shrink-0"
                >
                  <Link2 className="h-2.5 w-2.5 inline mr-0.5" />
                  {selectedStitcherAdvanceSummary.party ? 'Linked' : 'Link'}
                </button>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5">
                <span className="block text-[9.5px] font-bold uppercase text-slate-600">Cash Balance</span>
                <p className="font-mono text-xs sm:text-sm font-black text-slate-900">
                  Rs. {activeStitcherCashbookData.balance.toLocaleString()}
                </p>
              </div>
            </div>
          </section>

          {/* Stacked IN -> OUT -> RETURN -> REMAINING tables scoped to this person */}
          {renderMainWorkspaceSection(true)}

          {/* Individual Closing Bills History */}
          {categoryBills.length > 0 && (
            <section className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-2xs">
              <div className="border-b border-slate-200 bg-blue-50/50 px-3 py-2 flex items-center justify-between">
                <h3 className="text-xs font-black uppercase text-slate-900">Closed Bills History ({categoryBills.length})</h3>
              </div>
              <div className="divide-y divide-slate-100">
                {categoryBills.map(bill => (
                  <div key={bill.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 hover:bg-slate-50">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="rounded bg-blue-600 px-2 py-0.5 text-[10px] font-black text-white">{bill.billNo}</span>
                        <span className="font-mono text-xs text-slate-600">{formatDate(bill.billDate)}</span>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-600">
                        IN Billed: <b className="text-emerald-700">{bill.totalInPairs.toLocaleString()} Prs</b> × Rs. {bill.ratePerPair} = <b>Rs. {bill.totalAmount.toLocaleString()}</b>
                        {bill.advanceDeducted > 0 ? ` · Adv -Rs. ${bill.advanceDeducted.toLocaleString()}` : ''}
                        {bill.totalRemainingPairs > 0 ? ` · Carry Fwd: ${bill.totalRemainingPairs} Prs` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-black text-blue-700">Rs. {bill.netPayable.toLocaleString()}</span>
                      <button
                        type="button"
                        onClick={() => exportClosingBillPdf(bill)}
                        className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-blue-700 cursor-pointer"
                      >
                        <Printer className="h-3.5 w-3.5" /> PDF
                      </button>
                      {canDeleteRecords && (
                        <button
                          type="button"
                          onClick={() => setDeletingBillTarget(bill)}
                          className="rounded-lg p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                          title="Delete Closing Bill"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Synced Advance Entries if any */}
          {selectedStitcherAdvanceRows.length > 0 && (
            <section className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-2xs">
              <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-3 py-2">
                <h3 className="text-xs font-black uppercase text-slate-800">Synced Advance Ledger</h3>
                <button
                  type="button"
                  onClick={() => openStitcherAdvanceModal('deduct')}
                  className="rounded-lg border border-blue-200 bg-white px-2.5 py-1 text-[11px] font-bold text-blue-700 hover:bg-blue-50 cursor-pointer"
                >
                  Deduct Advance
                </button>
              </div>
              <DragScrollDiv className="overflow-x-auto">
                <table className="w-full min-w-[560px] text-left text-xs">
                  <thead className="bg-slate-50 text-[10px] font-bold uppercase text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="px-3 py-2">Date</th>
                      <th className="px-3 py-2">Detail / Note</th>
                      <th className="px-3 py-2 text-right">Amount</th>
                      <th className="px-3 py-2 text-right">Balance</th>
                      {canDeleteRecords && <th className="w-10 px-2 py-2"></th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {selectedStitcherAdvanceRows.map(adv => {
                      const amt = Number(adv.amount) || 0;
                      return (
                        <tr key={adv.id}>
                          <td className="px-3 py-2 font-mono">{formatDate(adv.date)}</td>
                          <td className="px-3 py-2 text-slate-700">{adv.note || adv.detail}</td>
                          <td className={`px-3 py-2 text-right font-mono font-bold ${amt >= 0 ? 'text-red-600' : 'text-emerald-700'}`}>
                            {amt >= 0 ? `+Rs. ${amt.toLocaleString()}` : `-Rs. ${Math.abs(amt).toLocaleString()}`}
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-black text-slate-900">
                            Rs. {adv.runningBalance.toLocaleString()}
                          </td>
                          {canDeleteRecords && (
                            <td className="px-2 py-2 text-center">
                              <button type="button" onClick={() => setDeletingAdvanceEntry(adv)} className="text-slate-400 hover:text-rose-600 cursor-pointer">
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
            </section>
          )}
        </div>
      ) : (
        /* V36 FIRST PAGE: MATCHES CUTTING MANAGEMENT (STITCHER / MAKER CARDS WITH + BUTTONS + NUMBERED LIST) */
        <>
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-3 sm:p-4 space-y-3">
            <div className="grid grid-cols-2 gap-3">
              {([
                { id: 'factory_worker' as StitcherCategory, title: 'STITCHER', subtitle: 'Factory Stitchers' },
                { id: 'stitching_maker' as StitcherCategory, title: 'MAKER', subtitle: 'Outside / Buyer Makers' }
              ]).map(tab => {
                const selected = stitcherCategory === tab.id;
                const catList = stitchers.filter(s => belongsToStitcherCategory(s, tab.id));
                const activeCount = catList.filter(s => s.isActive !== false).length;
                return (
                  <div
                    key={tab.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      setStitcherCategory(tab.id);
                      setPersonFilterId('all');
                      setSelectedHistoryIds([]);
                    }}
                    onKeyDown={e => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setStitcherCategory(tab.id);
                        setPersonFilterId('all');
                        setSelectedHistoryIds([]);
                      }
                    }}
                    className={`p-3.5 sm:p-4 rounded-xl border-2 text-left transition-all cursor-pointer ${
                      selected
                        ? 'border-blue-600 bg-blue-50/70 shadow-sm'
                        : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <span
                        className={`px-2.5 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider ${
                          selected ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {activeCount} Active
                      </span>
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          openStitcherEditor(undefined, false, tab.id);
                        }}
                        title={`Add New ${tab.title}`}
                        aria-label={`Add New ${tab.title}`}
                        className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-blue-600 hover:bg-blue-700 text-white shadow-xs transition active:scale-95 cursor-pointer shrink-0"
                      >
                        <Plus className="w-4 h-4 stroke-[2.5]" />
                      </button>
                    </div>
                    <h3 className="font-black text-slate-900 text-base sm:text-lg">{tab.title}</h3>
                    <p className="text-xs text-slate-500 mt-0.5">{tab.subtitle}</p>
                  </div>
                );
              })}
            </div>

            {/* Compact View Switcher on First Page: Roster (Default) | Closing Bills | Assignments */}
            <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2.5 text-xs font-bold">
              {([
                { id: 'roster', label: `${entityLabelPlural} List (${categoryStitchers.length})` },
                { id: 'bills', label: `Closing Bills (${categoryBills.length})` },
                { id: 'orders', label: `Assignments (${categoryOrders.length})` }
              ] as const).map(sub => {
                const isActive = (workspaceSubTab === 'workspace' ? 'roster' : workspaceSubTab) === sub.id;
                return (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => setWorkspaceSubTab(sub.id)}
                    className={`rounded-lg px-3 py-1.5 transition cursor-pointer ${
                      isActive ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-blue-50 hover:text-blue-700'
                    }`}
                  >
                    {sub.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* DEFAULT FIRST PAGE LIST: CUTTING-STYLE NUMBERED VERTICAL ROSTER (1, 2, 3...) */}
          {(workspaceSubTab === 'roster' || workspaceSubTab === 'workspace') && (() => {
            const q = searchQuery.trim().toLowerCase();
            const visibleStitchers = categoryStitchers.filter(s => {
              const matchStatus =
                rosterStatusFilter === 'all' ||
                (rosterStatusFilter === 'active' ? s.isActive !== false : s.isActive === false);
              if (!matchStatus) return false;
              if (!q) return true;
              return (
                (s.name || '').toLowerCase().includes(q) ||
                (s.phone || '').toLowerCase().includes(q)
              );
            });

            return (
              <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-xs">
                <div className="p-3.5 sm:p-4 border-b border-slate-200 space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h2 className="text-base sm:text-lg font-black text-slate-900">
                        {entityLabelPlural} Roster ({visibleStitchers.length})
                      </h2>
                      <p className="text-xs text-slate-500">
                        Tap any {entityLabel} to open their individual ledger page.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => openStitcherEditor(undefined, false, stitcherCategory)}
                      title={`Add ${entityLabel}`}
                      aria-label={`Add ${entityLabel}`}
                      className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-blue-600 hover:bg-blue-700 text-white shadow-sm transition active:scale-95 cursor-pointer shrink-0"
                    >
                      <Plus className="w-4 h-4 stroke-[2.5]" />
                    </button>
                  </div>

                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="search"
                      placeholder={`Search ${entityLabel} by name or phone...`}
                      value={searchQuery}
                      onChange={e => setSearchQuery(e.target.value)}
                      className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500/20 bg-white"
                    />
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {([
                      ['all', `All ${entityLabelPlural}`, categoryStitchers.length],
                      ['active', 'Active', categoryStitchers.filter(s => s.isActive !== false).length],
                      ['inactive', 'Inactive', categoryStitchers.filter(s => s.isActive === false).length]
                    ] as const).map(([filter, label, count]) => (
                      <button
                        key={filter}
                        type="button"
                        onClick={() => setRosterStatusFilter(filter)}
                        className={`rounded-full px-3 py-1 text-xs font-bold cursor-pointer ${
                          rosterStatusFilter === filter
                            ? filter === 'inactive'
                              ? 'bg-rose-600 text-white'
                              : 'bg-emerald-600 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {label} ({count})
                      </button>
                    ))}
                  </div>
                </div>

                <div className="divide-y divide-slate-100">
                  {visibleStitchers.length === 0 ? (
                    <div className="py-10 px-4 text-center text-xs text-slate-500">
                      No {entityLabelPlural} found. Tap <b>+</b> above to create a {entityLabel} profile.
                    </div>
                  ) : (
                    visibleStitchers.map((s, idx) => {
                      const st = statsByStitcherId[s.id] || { totalOut: 0, totalIn: 0, totalReturn: 0, remaining: 0, billedTotal: 0 };
                      const advBal = advanceSummaryByStitcherId[s.id]?.balance || 0;
                      const isActive = s.isActive !== false;
                      return (
                        <div
                          key={s.id}
                          onClick={() => openStitcherFullScreen(s)}
                          className={`flex items-center justify-between gap-3 px-4 py-3.5 cursor-pointer transition group ${
                            isActive ? 'hover:bg-blue-50/50 bg-white' : 'bg-slate-100 opacity-75'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="w-6 text-center font-mono text-xs font-black text-slate-400 shrink-0">
                              {idx + 1}
                            </span>
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-blue-50 border border-blue-200 text-xs font-black text-blue-700 group-hover:bg-blue-600 group-hover:text-white transition-colors">
                              {getMonogram(s.name)}
                            </div>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <h3 className="text-sm font-black text-slate-900 group-hover:text-blue-700 truncate">{s.name}</h3>
                                <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${isActive ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-rose-50 text-rose-700 border border-rose-200'}`}>
                                  {isActive ? 'Active' : 'Inactive'}
                                </span>
                                {advBal !== 0 && (
                                  <span className="rounded bg-blue-50 border border-blue-200 px-1.5 py-0.5 text-[10px] font-bold text-blue-700">
                                    Adv: Rs. {advBal.toLocaleString()}
                                  </span>
                                )}
                              </div>
                              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mt-0.5">
                                <span>OUT: <b className="text-red-600">{st.totalOut.toLocaleString()}</b></span>
                                <span>·</span>
                                <span>IN: <b className="text-emerald-700">{st.totalIn.toLocaleString()}</b></span>
                                {st.totalReturn > 0 && (
                                  <>
                                    <span>·</span>
                                    <span>Ret: <b>{st.totalReturn.toLocaleString()}</b></span>
                                  </>
                                )}
                                {s.phone && (
                                  <>
                                    <span>·</span>
                                    <span className="font-mono text-[11px]">{s.phone}</span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0" onClick={e => e.stopPropagation()}>
                            <div className="text-right">
                              <div className={`font-mono text-sm font-black ${st.remaining > 0 ? 'text-red-600' : 'text-emerald-700'}`}>
                                {st.remaining.toLocaleString()} Prs
                              </div>
                              <div className="text-[10px] font-bold text-slate-400">
                                {st.remaining > 0 ? 'Pending' : 'Clear'}
                              </div>
                            </div>
                            <button type="button" onClick={() => openStitcherEditor(s)} className="rounded p-1.5 text-slate-400 hover:text-blue-600 cursor-pointer" title={`Edit ${entityLabel}`}>
                              <Pencil className="h-4 w-4" />
                            </button>
                            {canDeleteRecords && (
                              <button type="button" onClick={() => setDeleteStitcherTarget(s)} className="rounded p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer" title={`Delete ${entityLabel}`}>
                                <Trash2 className="h-4 w-4" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </section>
            );
          })()}

          {/* SUBTAB 2: CLOSING BILLS HISTORY */}
          {workspaceSubTab === 'bills' && (
            <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-2xs">
              <div className="border-b border-slate-200 bg-blue-50/50 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-black text-slate-900">{entityLabel} Closing Bills</h2>
                  <p className="text-xs text-slate-500">All bills generated from Closing (calculated on IN Pairs only).</p>
                </div>
                <button
                  type="button"
                  onClick={openClosingScreen}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-blue-700 cursor-pointer"
                >
                  <Receipt className="h-4 w-4" /> New Closing / Bill
                </button>
              </div>
              {categoryBills.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500">
                  No Closing Bills generated yet for {entityLabelPlural}.
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {categoryBills.map(bill => (
                    <div key={bill.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-blue-600 px-2 py-0.5 text-[11px] font-black text-white">{bill.billNo}</span>
                          <span className="text-sm font-black text-slate-900">{bill.stitcherName}</span>
                          <span className="font-mono text-xs text-slate-500">{formatDate(bill.billDate)}</span>
                        </div>
                        <p className="mt-1 text-xs text-slate-600">
                          IN Billed: <b className="text-emerald-700">{bill.totalInPairs.toLocaleString()} Prs</b> @ Rs. {bill.ratePerPair} = <b>Rs. {bill.totalAmount.toLocaleString()}</b>
                          {bill.advanceDeducted > 0 ? ` · Adv -Rs. ${bill.advanceDeducted.toLocaleString()}` : ''}
                          {bill.totalRemainingPairs > 0 ? ` · Remaining Carry Fwd: ${bill.totalRemainingPairs} Prs` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-base font-black text-blue-700">Rs. {bill.netPayable.toLocaleString()}</span>
                        <button
                          type="button"
                          onClick={() => setViewingBill(bill)}
                          className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-100 cursor-pointer"
                        >
                          View
                        </button>
                        <button
                          type="button"
                          onClick={() => exportClosingBillPdf(bill)}
                          className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-blue-700 cursor-pointer"
                        >
                          <Printer className="h-3.5 w-3.5" /> PDF
                        </button>
                        {canDeleteRecords && (
                          <button
                            type="button"
                            onClick={() => setDeletingBillTarget(bill)}
                            className="rounded-lg p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                            title="Delete Bill"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* SUBTAB 4: STITCHING ORDERS */}
          {workspaceSubTab === 'orders' && (
            <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-2xs">
              <div className="border-b border-slate-200 px-4 py-3">
                <h2 className="text-base font-black text-slate-900">{entityLabel} Stitching Assignments</h2>
              </div>
              <DragScrollDiv className="overflow-x-auto">
                <table className="w-full min-w-[780px] text-left text-xs">
                  <thead className="bg-blue-600 text-white text-[11px] font-bold uppercase">
                    <tr>
                      <th className="px-3 py-2.5">Date</th>
                      <th className="px-3 py-2.5">{entityLabel}</th>
                      <th className="px-3 py-2.5">Article</th>
                      <th className="px-3 py-2.5 text-center">Size</th>
                      <th className="px-3 py-2.5 text-center">Color</th>
                      <th className="px-3 py-2.5 text-right">OUT Qty</th>
                      <th className="px-3 py-2.5 text-right">IN Qty</th>
                      <th className="px-3 py-2.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {categoryOrders.length === 0 ? (
                      <tr><td colSpan={8} className="px-4 py-8 text-center text-slate-500">No assignments yet.</td></tr>
                    ) : (
                      categoryOrders.map(ord => (
                        <tr key={ord.id} className="hover:bg-slate-50">
                          <td className="px-3 py-2 font-mono">{formatDate(ord.issueDate)}</td>
                          <td className="px-3 py-2 font-bold text-slate-900">{ord.stitcherName}</td>
                          <td className="px-3 py-2 font-bold">{ord.article}</td>
                          <td className="px-3 py-2 text-center">{ord.size || 'Std'}</td>
                          <td className="px-3 py-2 text-center">{ord.color || 'Std'}</td>
                          <td className="px-3 py-2 text-right font-mono font-bold text-red-600">{ord.qty.toLocaleString()}</td>
                          <td className="px-3 py-2 text-right font-mono font-bold text-emerald-700">{(ord.receivedQuantity || 0).toLocaleString()}</td>
                          <td className="px-3 py-2">
                            <select
                              value={ord.status}
                              onChange={e => void updateStitchingOrderStatus(ord.id, e.target.value as StitchingOrderStatus)}
                              className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-bold"
                            >
                              {['Pending', 'In Progress', 'Completed', 'Received', 'Returned', 'Cancelled'].map(st => (
                                <option key={st} value={st}>{st}</option>
                              ))}
                            </select>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </DragScrollDiv>
            </section>
          )}
        </>
      )}

      {/* ==================== MODAL 1: OUT / IN STITCH / RETURN UNSTITCH (ALL 7 FIELDS IDENTICAL) ==================== */}
      {activeEntryModal && (
        <div
          onClick={e => { if (e.target === e.currentTarget) setActiveEntryModal(null); }}
          className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-900/60 p-3 sm:p-5 backdrop-blur-xs overflow-y-auto"
        >
          <form
            onClick={e => e.stopPropagation()}
            onSubmit={handleSubmitEntryModal}
            className="my-auto max-h-[92vh] w-full max-w-2xl space-y-4 overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl sm:p-6"
          >
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <h2
                  className={`text-lg font-black ${
                    activeEntryModal === 'OUT'
                      ? 'text-red-700'
                      : activeEntryModal === 'IN'
                        ? 'text-emerald-700'
                        : 'text-slate-800'
                  }`}
                >
                  {activeEntryModal === 'OUT'
                    ? `OUT — Give Work to ${entityLabel}`
                    : activeEntryModal === 'IN'
                      ? `IN STITCH — Stitched Pairs Received from ${entityLabel}`
                      : `RETURN UNSTITCH — Unstitched Pairs Returned by ${entityLabel}`}
                </h2>
                <p className="text-xs text-slate-500">
                  {activeEntryModal === 'OUT'
                    ? `Work given to ${entityLabel}.`
                    : activeEntryModal === 'IN'
                      ? 'Completed stitched pairs returned back.'
                      : `Unstitched pairs returned back (available to reassign to another ${entityLabel}).`}
                </p>
              </div>
              <button type="button" onClick={() => setActiveEntryModal(null)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* 1. Date & 2. Maker/Stitcher Name (+ Add New) */}
            <div className="grid gap-3 sm:grid-cols-[180px_1fr_auto]">
              <label className="block text-xs font-bold text-slate-700">
                1. Date *
                <input
                  required
                  type="date"
                  value={entryForm.date}
                  onChange={e => setEntryForm(c => ({ ...c, date: e.target.value }))}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                />
              </label>

              <label className="block text-xs font-bold text-slate-700">
                2. {entityLabel} Name *
                <select
                  required
                  value={entryForm.stitcherId}
                  onChange={e => setEntryForm(c => ({ ...c, stitcherId: e.target.value }))}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-semibold"
                >
                  <option value="">-- Select {entityLabel} --</option>
                  {categoryStitchers.map(person => (
                    <option key={person.id} value={person.id}>
                      {person.name}{person.isActive === false ? ' (Inactive)' : ''}
                    </option>
                  ))}
                </select>
              </label>

              <button
                type="button"
                onClick={() => openStitcherEditor(undefined, true)}
                className="self-end rounded-xl border border-blue-200 bg-blue-50 px-3 py-2.5 text-xs font-bold text-blue-700 hover:bg-blue-100 cursor-pointer whitespace-nowrap"
              >
                <Plus className="inline h-3.5 w-3.5 mr-0.5" /> Add New
              </button>
            </div>

            {/* 3. Article Dropdown + Custom */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700">
                  3. Article *
                  <select
                    required
                    value={entryForm.article}
                    onChange={e => setEntryForm(c => ({ ...c, article: e.target.value, customArticle: e.target.value === '__CUSTOM__' ? c.customArticle : '' }))}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-semibold"
                  >
                    <option value="">-- Select Article --</option>
                    {articleOptions.map(art => (
                      <option key={art} value={art}>{art}</option>
                    ))}
                    <option value="__CUSTOM__">+ Type Custom Article</option>
                  </select>
                </label>
                {entryForm.article === '__CUSTOM__' && (
                  <input
                    required
                    type="text"
                    value={entryForm.customArticle}
                    onChange={e => setEntryForm(c => ({ ...c, customArticle: e.target.value }))}
                    placeholder="Enter Article e.g. 045, AB 1202"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                )}
              </div>

              {activeEntryModal === 'RETURN' ? (
                <label className="block text-xs font-bold text-slate-700">
                  Return Reason *
                  <select
                    value={entryForm.returnReason}
                    onChange={e => setEntryForm(c => ({ ...c, returnReason: e.target.value }))}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-semibold"
                  >
                    {RETURN_UNSTITCH_REASONS.map(r => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                  </select>
                </label>
              ) : activeEntryModal === 'OUT' ? (
                <label className="block text-xs font-bold text-slate-700">
                  Customer Order <span className="font-normal text-slate-400">(Optional)</span>
                  <select
                    value={entryForm.orderId}
                    onChange={e => setEntryForm(c => ({ ...c, orderId: e.target.value }))}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm"
                  >
                    <option value="">-- Direct / Stock --</option>
                    {orders.map(o => (
                      <option key={o.id} value={o.id}>#{o.orderNo} · {o.customerName}</option>
                    ))}
                  </select>
                </label>
              ) : (
                <div className="flex items-end pb-1">
                  <div className="w-full rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs font-semibold text-emerald-800">
                    IN STITCH deducts from Remaining automatically.
                  </div>
                </div>
              )}
            </div>

            {/* 4. Size (1-12 Dropdown) | 5. Color Dropdown | 6. Pairs */}
            <div className="rounded-xl bg-blue-50/70 border border-blue-100 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-black uppercase tracking-wider text-blue-900">
                  4. Size (1–12) · 5. Color · 6. Pairs
                </span>
                <button
                  type="button"
                  onClick={() => setEntryRows(prev => [...prev, newEntryRow()])}
                  className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-blue-700 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" /> Add Size Row
                </button>
              </div>

              <div className="space-y-2">
                {entryRows.map((row, idx) => (
                  <div key={row.id} className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">Size *</label>
                        <select
                          value={row.size}
                          onChange={e => setEntryRows(prev => prev.map((r, i) => i === idx ? { ...r, size: e.target.value } : r))}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm font-semibold"
                        >
                          {SIZE_OPTIONS.map(sz => (
                            <option key={sz} value={sz}>{/^\d+$/.test(sz) ? `Size ${sz}` : sz}</option>
                          ))}
                          <option value="__CUSTOM__">+ Custom Size</option>
                        </select>
                        {row.size === '__CUSTOM__' && (
                          <input
                            type="text"
                            value={row.customSize}
                            onChange={e => setEntryRows(prev => prev.map((r, i) => i === idx ? { ...r, customSize: e.target.value } : r))}
                            placeholder="Custom size"
                            className="mt-1.5 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                          />
                        )}
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">Color *</label>
                        <select
                          value={row.color}
                          onChange={e => setEntryRows(prev => prev.map((r, i) => i === idx ? { ...r, color: e.target.value } : r))}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm font-semibold"
                        >
                          {COLOR_OPTIONS.map(c => (
                            <option key={c} value={c}>{c}</option>
                          ))}
                          <option value="__CUSTOM__">+ Custom Color</option>
                        </select>
                        {row.color === '__CUSTOM__' && (
                          <input
                            type="text"
                            value={row.customColor}
                            onChange={e => setEntryRows(prev => prev.map((r, i) => i === idx ? { ...r, customColor: e.target.value } : r))}
                            placeholder="Custom color"
                            className="mt-1.5 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                          />
                        )}
                      </div>

                      <div className="flex items-end gap-1.5">
                        <div className="flex-1">
                          <label className="block text-[11px] font-bold text-slate-700 mb-1">Pairs *</label>
                          <input
                            required
                            type="number"
                            min="1"
                            placeholder="e.g. 200"
                            value={row.pairs}
                            onFocus={e => e.target.select()}
                            onChange={e => setEntryRows(prev => prev.map((r, i) => i === idx ? { ...r, pairs: e.target.value } : r))}
                            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono font-bold"
                          />
                        </div>
                        {entryRows.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setEntryRows(prev => prev.filter((_, i) => i !== idx))}
                            className="mb-1 rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                            title="Remove row"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between px-1 text-xs font-black text-blue-900">
                <span>Total Pairs:</span>
                <span className="font-mono">
                  {entryRows.reduce((s, r) => s + numberValue(r.pairs), 0).toLocaleString()} Pairs
                </span>
              </div>
            </div>

            {/* 7. Note (Optional) */}
            <label className="block text-xs font-bold text-slate-700">
              7. Note <span className="font-normal text-slate-400">(Optional)</span>
              <input
                type="text"
                value={entryForm.note}
                onChange={e => setEntryForm(c => ({ ...c, note: e.target.value }))}
                placeholder="Any note or remarks..."
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </label>

            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => setActiveEntryModal(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || isSaveLocked}
                className={`rounded-xl px-5 py-2 text-sm font-black text-white shadow-sm disabled:opacity-60 cursor-pointer ${
                  activeEntryModal === 'OUT'
                    ? 'bg-red-600 hover:bg-red-700'
                    : activeEntryModal === 'IN'
                      ? 'bg-green-600 hover:bg-green-700'
                      : 'bg-slate-700 hover:bg-slate-800'
                }`}
              >
                {saving || isSaveLocked
                  ? 'Saving...'
                  : activeEntryModal === 'OUT'
                    ? 'Save OUT'
                    : activeEntryModal === 'IN'
                      ? 'Save IN STITCH'
                      : 'Save RETURN UNSTITCH'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ==================== MODAL 2: CLOSING SCREEN WITH TICK [ ✓ ] CHECKBOXES ==================== */}
      {isClosingModalOpen && (
        <div
          onClick={e => { if (e.target === e.currentTarget) setIsClosingModalOpen(false); }}
          className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/60 p-2 sm:p-5 backdrop-blur-xs overflow-y-auto"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="my-auto flex max-h-[94vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-blue-600 px-5 py-4 text-white">
              <div>
                <h2 className="text-lg font-black">Closing &amp; Tick Entries ({entityLabel})</h2>
                <p className="text-xs text-blue-100">
                  Tick [ ✓ ] entries to include in this Closing. Unticked rows stay open and are NOT included.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsClosingModalOpen(false)}
                className="rounded-lg p-1.5 text-blue-100 hover:bg-white/15 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
              {/* Select Maker / Stitcher for Closing */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="block text-xs font-bold text-slate-700 min-w-[220px] flex-1">
                  {entityLabel} Name
                  <select
                    value={closingStitcherId}
                    onChange={e => {
                      const nextId = e.target.value;
                      setClosingStitcherId(nextId);
                      const nextOpen = categoryHistory
                        .filter(h => h.stitcherId === nextId && !h.closingId)
                        .map(h => h.id);
                      setTickedClosingEntryIds(nextOpen);
                    }}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-bold"
                  >
                    {categoryStitchers.map(s => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({statsByStitcherId[s.id]?.openEntryCount || 0} open entries)
                      </option>
                    ))}
                  </select>
                </label>

                <div className="flex items-center gap-2 self-end">
                  <button
                    type="button"
                    onClick={() => setTickedClosingEntryIds(closingOpenEntries.map(h => h.id))}
                    className="rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-bold text-blue-700 hover:bg-blue-100 cursor-pointer"
                  >
                    Tick All ({closingOpenEntries.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setTickedClosingEntryIds([])}
                    className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                  >
                    Clear Ticks
                  </button>
                </div>
              </div>

              {/* Open Entries Table with Tick Checkboxes */}
              {closingOpenEntries.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500">
                  All entries for {closingStitcher?.name || entityLabel} are already closed. Add new OUT / IN STITCH entries to start a new cycle.
                </div>
              ) : (
                <DragScrollDiv className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full min-w-[680px] text-left text-xs border-collapse">
                    <thead className="bg-slate-100 text-[11px] font-black uppercase text-slate-700 border-b border-slate-200">
                      <tr>
                        <th className="w-10 px-3 py-2.5 text-center">Tick</th>
                        <th className="px-3 py-2.5">Date</th>
                        <th className="px-3 py-2.5">Type</th>
                        <th className="px-3 py-2.5">Article</th>
                        <th className="px-3 py-2.5 text-center">Size</th>
                        <th className="px-3 py-2.5 text-center">Color</th>
                        <th className="px-3 py-2.5 text-right">Pairs</th>
                        <th className="px-3 py-2.5">Note</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {closingOpenEntries.map(h => {
                        const ticked = tickedClosingEntryIds.includes(h.id);
                        const isOut = h.type === 'ISSUE';
                        const isIn = h.type === 'RECEIVE';
                        return (
                          <tr
                            key={h.id}
                            onClick={() =>
                              setTickedClosingEntryIds(prev =>
                                prev.includes(h.id) ? prev.filter(id => id !== h.id) : [...prev, h.id]
                              )
                            }
                            className={`cursor-pointer transition ${ticked ? 'bg-blue-50/80' : 'bg-white opacity-65 hover:opacity-100'}`}
                          >
                            <td className="px-3 py-2 text-center">
                              {ticked ? (
                                <CheckSquare className="h-4 w-4 text-blue-600 inline" />
                              ) : (
                                <Square className="h-4 w-4 text-slate-400 inline" />
                              )}
                            </td>
                            <td className="px-3 py-2 font-mono">{formatDate(h.date)}</td>
                            <td className="px-3 py-2">
                              <span
                                className={`rounded px-2 py-0.5 text-[10px] font-black ${
                                  isOut
                                    ? 'bg-red-100 text-red-700'
                                    : isIn
                                      ? 'bg-emerald-100 text-emerald-700'
                                      : 'bg-slate-200 text-slate-700'
                                }`}
                              >
                                {isOut ? 'OUT' : isIn ? 'IN STITCH' : 'RETURN'}
                              </span>
                            </td>
                            <td className="px-3 py-2 font-bold text-slate-900">{h.article}</td>
                            <td className="px-3 py-2 text-center">{h.size || 'Std'}</td>
                            <td className="px-3 py-2 text-center">{h.color || 'Std'}</td>
                            <td
                              className={`px-3 py-2 text-right font-mono font-black ${
                                isOut ? 'text-red-600' : isIn ? 'text-emerald-700' : 'text-slate-700'
                              }`}
                            >
                              {Number(h.quantity || 0).toLocaleString()}
                            </td>
                            <td className="px-3 py-2 text-slate-500">{h.remarks || h.returnReason || '-'}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </DragScrollDiv>
              )}

              {/* Live Calculated Totals ONLY for Ticked Rows */}
              <div className="rounded-2xl border-2 border-blue-200 bg-blue-50/70 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black uppercase tracking-wider text-blue-900">
                    Ticked Summary ({tickedClosingSummary.tickedRows.length} Selected Rows Only)
                  </span>
                  {tickedClosingSummary.tickedCarrySum > 0 && (
                    <span className="text-xs font-bold text-blue-700">
                      + Prev Carry Fwd: {tickedClosingSummary.tickedCarrySum.toLocaleString()} Prs
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="rounded-xl bg-white border border-red-200 px-3 py-2">
                    <span className="block text-[10px] font-bold uppercase text-red-700">TOTAL OUT (Ticked)</span>
                    <p className="font-mono text-lg font-black text-red-700">
                      {tickedClosingSummary.tickedOut.toLocaleString()}
                    </p>
                  </div>
                  <div className="rounded-xl bg-white border border-emerald-200 px-3 py-2">
                    <span className="block text-[10px] font-bold uppercase text-emerald-800">TOTAL IN (Billable)</span>
                    <p className="font-mono text-lg font-black text-emerald-700">
                      {tickedClosingSummary.tickedIn.toLocaleString()}
                    </p>
                  </div>
                  <div className="rounded-xl bg-white border border-slate-200 px-3 py-2">
                    <span className="block text-[10px] font-bold uppercase text-slate-600">RETURN UNSTITCH</span>
                    <p className="font-mono text-lg font-black text-slate-800">
                      {tickedClosingSummary.tickedReturn.toLocaleString()}
                    </p>
                  </div>
                  <div className="rounded-xl bg-white border border-blue-300 px-3 py-2">
                    <span className="block text-[10px] font-bold uppercase text-blue-800">REMAINING (Carry Fwd)</span>
                    <p className="font-mono text-lg font-black text-blue-800">
                      {tickedClosingSummary.tickedRemaining.toLocaleString()}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
              <button
                type="button"
                onClick={() => setIsClosingModalOpen(false)}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={tickedClosingSummary.tickedRows.length === 0}
                onClick={openMakeBillStep}
                className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-6 py-2.5 text-sm font-black text-white shadow-sm hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
              >
                <Receipt className="h-4 w-4" />
                MAKE BILL ({tickedClosingSummary.tickedIn.toLocaleString()} IN Pairs)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL 3: MAKE BILL MODAL (ONLY IN PAIRS BILLED) ==================== */}
      {isMakeBillModalOpen && closingStitcher && (
        <div
          onClick={e => { if (e.target === e.currentTarget) setIsMakeBillModalOpen(false); }}
          className="fixed inset-0 z-[85] flex items-center justify-center bg-slate-900/60 p-3 sm:p-5 backdrop-blur-xs overflow-y-auto"
        >
          <form
            onClick={e => e.stopPropagation()}
            onSubmit={handleSaveClosingBill}
            className="my-auto max-h-[94vh] w-full max-w-2xl space-y-4 overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl sm:p-6"
          >
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-lg font-black text-blue-900">Make Closing Bill</h2>
                <p className="text-xs text-slate-500">
                  Bill calculated strictly on <b>Total IN Pairs</b>. Remaining pairs carry forward automatically.
                </p>
              </div>
              <button type="button" onClick={() => setIsMakeBillModalOpen(false)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Auto-Filled Bill Info */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 rounded-xl border border-blue-100 bg-blue-50/50 p-3.5 text-xs">
              <div>
                <span className="block text-[10px] font-bold uppercase text-slate-500">{entityLabel} Name</span>
                <b className="text-sm text-slate-900">{closingStitcher.name}</b>
              </div>
              <div>
                <span className="block text-[10px] font-bold uppercase text-slate-500">Bill No.</span>
                <b className="font-mono text-sm text-blue-700">{nextBillNoPreview}</b>
              </div>
              <label className="block col-span-2 sm:col-span-1">
                <span className="block text-[10px] font-bold uppercase text-slate-500">Bill Date *</span>
                <input
                  required
                  type="date"
                  value={billForm.billDate}
                  onChange={e => setBillForm(c => ({ ...c, billDate: e.target.value }))}
                  className="mt-0.5 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold"
                />
              </label>
            </div>

            {/* Items Breakdown */}
            <div className="rounded-xl border border-slate-200 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-100 text-[10px] font-black uppercase text-slate-600">
                  <tr>
                    <th className="px-3 py-2">Article</th>
                    <th className="px-3 py-2 text-center">Size</th>
                    <th className="px-3 py-2 text-center">Color</th>
                    <th className="px-3 py-2 text-right">OUT</th>
                    <th className="px-3 py-2 text-right text-emerald-700">IN (Billed)</th>
                    <th className="px-3 py-2 text-right">Remaining</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {tickedClosingSummary.items.map((it, i) => (
                    <tr key={i}>
                      <td className="px-3 py-2 font-bold">{it.article}</td>
                      <td className="px-3 py-2 text-center">{it.size}</td>
                      <td className="px-3 py-2 text-center">{it.color}</td>
                      <td className="px-3 py-2 text-right font-mono text-red-600">{it.outQty}</td>
                      <td className="px-3 py-2 text-right font-mono font-black text-emerald-700">{it.inQty}</td>
                      <td className="px-3 py-2 text-right font-mono font-bold text-blue-700">{it.remainingQty}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Rate & Advance Calculation */}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs font-bold text-slate-700">
                Rate Per Pair (Rs.) *
                <input
                  required={tickedClosingSummary.tickedIn > 0}
                  type="number"
                  min="0"
                  step="any"
                  placeholder="e.g. 25"
                  value={billForm.ratePerPair}
                  onFocus={e => e.target.select()}
                  onChange={e => setBillForm(c => ({ ...c, ratePerPair: e.target.value }))}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-mono font-bold"
                />
              </label>

              <div>
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-700">
                    Advance / Already Paid Minus (Rs.)
                  </label>
                  {closingStitcherAdvanceBalance > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setBillForm(c => ({
                          ...c,
                          advanceDeduct: String(Math.min(closingStitcherAdvanceBalance, billGrossTotal))
                        }))
                      }
                      className="text-[11px] font-bold text-blue-600 hover:underline cursor-pointer"
                    >
                      Avail: Rs. {closingStitcherAdvanceBalance.toLocaleString()} (Use)
                    </button>
                  )}
                </div>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={billForm.advanceDeduct}
                  onFocus={e => e.target.select()}
                  onChange={e => setBillForm(c => ({ ...c, advanceDeduct: e.target.value }))}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-mono font-bold"
                />
              </div>
            </div>

            <label className="block text-xs font-bold text-slate-700">
              Bill Note <span className="font-normal text-slate-400">(Optional)</span>
              <input
                type="text"
                value={billForm.note}
                onChange={e => setBillForm(c => ({ ...c, note: e.target.value }))}
                placeholder="Weekly closing..."
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </label>

            {/* Totals & Net Payable */}
            <div className="rounded-xl border-2 border-blue-200 bg-blue-50 p-4 space-y-1.5 text-sm">
              <div className="flex justify-between text-xs font-bold text-slate-700">
                <span>Billed IN Pairs (Only IN Pairs):</span>
                <span className="font-mono">{tickedClosingSummary.tickedIn.toLocaleString()} Pairs × Rs. {billRate.toLocaleString()}</span>
              </div>
              <div className="flex justify-between text-xs font-bold text-slate-700">
                <span>Total Amount:</span>
                <span className="font-mono">Rs. {billGrossTotal.toLocaleString()}</span>
              </div>
              <div className="flex justify-between text-xs font-bold text-red-600">
                <span>Advance Deducted:</span>
                <span className="font-mono">-Rs. {billAdvanceDeduct.toLocaleString()}</span>
              </div>
              <div className="border-t-4 border-double border-slate-800 pt-2 flex justify-between items-center text-base font-black text-blue-900">
                <span>NET PAYABLE:</span>
                <span className="font-mono text-lg">Rs. {billNetPayable.toLocaleString()}</span>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsMakeBillModalOpen(false)}
                className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Back
              </button>
              <button
                type="submit"
                disabled={saving || isSaveLocked}
                className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-6 py-2.5 text-sm font-black text-white shadow-sm hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
              >
                <CheckCircle2 className="h-4 w-4" />
                {saving || isSaveLocked ? 'Saving...' : 'Save Bill & Draw Double Line'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ==================== MODAL 4: BILL RECEIPT VIEW + PDF ==================== */}
      {viewingBill && (
        <div
          onClick={e => { if (e.target === e.currentTarget) setViewingBill(null); }}
          className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/60 p-3 sm:p-5 backdrop-blur-xs overflow-y-auto"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="my-auto max-h-[92vh] w-full max-w-xl space-y-4 overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl sm:p-6"
          >
            <div className="flex items-start justify-between border-b border-slate-200 pb-3">
              <div>
                <span className="rounded bg-blue-600 px-2 py-0.5 text-[10px] font-black text-white">{viewingBill.billNo}</span>
                <h2 className="mt-1 text-lg font-black text-slate-900">Bill Receipt — {viewingBill.stitcherName}</h2>
                <p className="text-xs text-slate-500">Bill Date: {formatDate(viewingBill.billDate)}</p>
              </div>
              <button type="button" onClick={() => setViewingBill(null)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="bg-blue-600 text-white text-[10px] font-bold uppercase">
                  <tr>
                    <th className="px-3 py-2">Article</th>
                    <th className="px-3 py-2 text-center">Size</th>
                    <th className="px-3 py-2 text-center">Color</th>
                    <th className="px-3 py-2 text-right">OUT</th>
                    <th className="px-3 py-2 text-right">IN (Billed)</th>
                    <th className="px-3 py-2 text-right">Rem</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {viewingBill.items.map((it, idx) => (
                    <tr key={idx}>
                      <td className="px-3 py-2 font-bold">{it.article}</td>
                      <td className="px-3 py-2 text-center">{it.size}</td>
                      <td className="px-3 py-2 text-center">{it.color}</td>
                      <td className="px-3 py-2 text-right font-mono">{it.outQty}</td>
                      <td className="px-3 py-2 text-right font-mono font-bold text-emerald-700">{it.inQty}</td>
                      <td className="px-3 py-2 text-right font-mono font-bold text-blue-700">{it.remainingQty}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-1.5 text-xs">
              <div className="flex justify-between"><span>Total IN Pairs (Billed):</span><b>{viewingBill.totalInPairs.toLocaleString()} Pairs</b></div>
              <div className="flex justify-between"><span>Rate Per Pair:</span><b>Rs. {viewingBill.ratePerPair.toLocaleString()}</b></div>
              <div className="flex justify-between"><span>Total Amount:</span><b>Rs. {viewingBill.totalAmount.toLocaleString()}</b></div>
              <div className="flex justify-between text-red-600"><span>Advance Minus:</span><b>-Rs. {viewingBill.advanceDeducted.toLocaleString()}</b></div>
              <div className="border-t-4 border-double border-slate-900 pt-2 flex justify-between text-base font-black text-blue-800">
                <span>NET PAYABLE:</span>
                <span>Rs. {viewingBill.netPayable.toLocaleString()}</span>
              </div>
              {viewingBill.totalRemainingPairs > 0 && (
                <p className="text-[11px] font-bold text-red-600 pt-1">
                  Carry Forward to Next Cycle: {viewingBill.totalRemainingPairs.toLocaleString()} Pairs
                </p>
              )}
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setViewingBill(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => exportClosingBillPdf(viewingBill)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-5 py-2 text-xs font-black text-white hover:bg-blue-700 cursor-pointer"
              >
                <Printer className="h-4 w-4" /> Export PDF / Print
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL 5: ADD / EDIT MAKER OR STITCHER ==================== */}
      {isStitcherModalOpen && (
        <div
          onClick={e => { if (e.target === e.currentTarget) { setIsStitcherModalOpen(false); setEditingStitcher(null); } }}
          className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs overflow-y-auto"
        >
          <form
            onClick={e => e.stopPropagation()}
            onSubmit={handleSaveStitcher}
            className="my-auto w-full max-w-md space-y-3 rounded-2xl bg-white p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-black text-slate-900">
                {editingStitcher ? `Edit ${entityLabel}` : `Add New ${entityLabel}`}
              </h3>
              <button type="button" onClick={() => setIsStitcherModalOpen(false)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>
            <label className="block text-xs font-bold text-slate-700">
              Name *
              <input
                required
                value={stitcherForm.name}
                onChange={e => setStitcherForm(c => ({ ...c, name: e.target.value }))}
                placeholder={`Enter ${entityLabel} name`}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="block text-xs font-bold text-slate-700">
              Category
              <select
                value={stitcherForm.stitcherType}
                onChange={e => setStitcherForm(c => ({ ...c, stitcherType: e.target.value as StitcherCategory }))}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold"
              >
                <option value="stitching_maker">Maker (Outside / Buyer)</option>
                <option value="factory_worker">Stitcher (Factory)</option>
              </select>
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              <label className="block text-xs font-bold text-slate-700">
                Phone <span className="font-normal text-slate-400">(Optional)</span>
                <input
                  value={stitcherForm.phone}
                  onChange={e => setStitcherForm(c => ({ ...c, phone: e.target.value }))}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
              <label className="block text-xs font-bold text-slate-700">
                Default Rate <span className="font-normal text-slate-400">(Optional)</span>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={stitcherForm.perPairRate}
                  onFocus={e => e.target.select()}
                  onChange={e => setStitcherForm(c => ({ ...c, perPairRate: e.target.value }))}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
            </div>
            <label className="flex items-center gap-2 text-xs font-bold text-slate-700">
              <input
                type="checkbox"
                checked={stitcherForm.isActive}
                onChange={e => setStitcherForm(c => ({ ...c, isActive: e.target.checked }))}
                className="h-4 w-4 rounded border-slate-300"
              />
              Active {entityLabel}
            </label>
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => setIsStitcherModalOpen(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || isSaveLocked}
                className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-black text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
              >
                {saving || isSaveLocked ? 'Saving...' : 'Save'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ==================== MODAL 6: EDIT ENTRY ==================== */}
      {editingHistoryEntry && (
        <div
          onClick={e => { if (e.target === e.currentTarget) setEditingHistoryEntry(null); }}
          className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs overflow-y-auto"
        >
          <form
            onClick={e => e.stopPropagation()}
            onSubmit={handleSaveEditHistory}
            className="my-auto w-full max-w-md space-y-3 rounded-2xl bg-white p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-black text-slate-900">Edit Entry ({editingHistoryEntry.stitcherName})</h3>
              <button type="button" onClick={() => setEditingHistoryEntry(null)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <label className="block text-xs font-bold text-slate-700">
                Date *
                <input required type="date" value={editEntryForm.date} onChange={e => setEditEntryForm(c => ({ ...c, date: e.target.value }))} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
              </label>
              <label className="block text-xs font-bold text-slate-700">
                Pairs *
                <input required type="number" min="1" value={editEntryForm.quantity} onFocus={e => e.target.select()} onChange={e => setEditEntryForm(c => ({ ...c, quantity: e.target.value }))} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono font-bold" />
              </label>
            </div>
            <label className="block text-xs font-bold text-slate-700">
              Article *
              <input required value={editEntryForm.article} onChange={e => setEditEntryForm(c => ({ ...c, article: e.target.value }))} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              <label className="block text-xs font-bold text-slate-700">
                Size
                <input value={editEntryForm.size} onChange={e => setEditEntryForm(c => ({ ...c, size: e.target.value }))} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
              </label>
              <label className="block text-xs font-bold text-slate-700">
                Color
                <input value={editEntryForm.color} onChange={e => setEditEntryForm(c => ({ ...c, color: e.target.value }))} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
              </label>
            </div>
            {editingHistoryEntry.type === 'RETURN' && (
              <label className="block text-xs font-bold text-slate-700">
                Return Reason
                <select value={editEntryForm.returnReason} onChange={e => setEditEntryForm(c => ({ ...c, returnReason: e.target.value }))} className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm">
                  {RETURN_UNSTITCH_REASONS.map(r => <option key={r} value={r}>{r}</option>)}
                </select>
              </label>
            )}
            <label className="block text-xs font-bold text-slate-700">
              Note
              <input value={editEntryForm.remarks} onChange={e => setEditEntryForm(c => ({ ...c, remarks: e.target.value }))} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </label>
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
              <button type="button" onClick={() => setEditingHistoryEntry(null)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 cursor-pointer">Cancel</button>
              <button type="submit" disabled={saving || isSaveLocked} className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-black text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer">Save Changes</button>
            </div>
          </form>
        </div>
      )}

      {/* ==================== CASH IN / OUT / CASH BOOK / ADVANCE MODALS ==================== */}
      {cashbookModalType && (
        <div onClick={e => { if (e.target === e.currentTarget) setCashbookModalType(null); }} className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <form onClick={e => e.stopPropagation()} onSubmit={handleSaveCashbookEntry} className="w-full max-w-md space-y-3 rounded-2xl bg-white p-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
              <h3 className={`text-base font-black ${cashbookModalType === 'cash_in' ? 'text-emerald-700' : 'text-red-700'}`}>
                {cashbookModalType === 'cash_in' ? 'Cash In' : 'Cash Out'} — {selectedStitcher?.name}
              </h3>
              <button type="button" onClick={() => setCashbookModalType(null)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 cursor-pointer"><X className="h-5 w-5" /></button>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <label className="block text-xs font-bold text-slate-700">
                Date *
                <input required type="date" value={cashbookForm.date} onChange={e => setCashbookForm(c => ({ ...c, date: e.target.value }))} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
              </label>
              <label className="block text-xs font-bold text-slate-700">
                Amount (Rs.) *
                <input required type="number" min="1" step="any" value={cashbookForm.amount} onFocus={e => e.target.select()} onChange={e => setCashbookForm(c => ({ ...c, amount: e.target.value }))} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono font-bold" />
              </label>
            </div>
            <label className="block text-xs font-bold text-slate-700">
              Method
              <select value={cashbookForm.paymentMethod} onChange={e => setCashbookForm(c => ({ ...c, paymentMethod: e.target.value as CashPaymentMethod }))} className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm">
                {(['Cash', 'Bank', 'JazzCash', 'Easypaisa'] as const).map(m => <option key={m} value={m}>{m}</option>)}
              </select>
            </label>
            <label className="block text-xs font-bold text-slate-700">
              Note
              <input value={cashbookForm.note} onChange={e => setCashbookForm(c => ({ ...c, note: e.target.value }))} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setCashbookModalType(null)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 cursor-pointer">Cancel</button>
              <button type="submit" disabled={saving || isSaveLocked} className={`rounded-xl px-4 py-2 text-xs font-black text-white cursor-pointer ${cashbookModalType === 'cash_in' ? 'bg-emerald-600' : 'bg-red-600'}`}>Save</button>
            </div>
          </form>
        </div>
      )}

      {isCashBookModalOpen && selectedStitcher && (
        <div onClick={e => { if (e.target === e.currentTarget) setIsCashBookModalOpen(false); }} className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-900/60 p-3 backdrop-blur-xs overflow-y-auto">
          <div onClick={e => e.stopPropagation()} className="my-auto flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <h3 className="text-base font-black text-slate-900">Cash Book — {selectedStitcher.name}</h3>
              <button type="button" onClick={() => setIsCashBookModalOpen(false)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 cursor-pointer"><X className="h-5 w-5" /></button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              <div className="grid grid-cols-3 gap-2.5 text-xs">
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-2.5"><span className="text-[10px] font-bold text-emerald-800">CASH IN</span><p className="font-mono text-sm font-black text-emerald-700">Rs. {activeStitcherCashbookData.totalIn.toLocaleString()}</p></div>
                <div className="rounded-xl bg-red-50 border border-red-200 p-2.5"><span className="text-[10px] font-bold text-red-800">CASH OUT</span><p className="font-mono text-sm font-black text-red-700">Rs. {activeStitcherCashbookData.totalOut.toLocaleString()}</p></div>
                <div className="rounded-xl bg-blue-50 border border-blue-200 p-2.5"><span className="text-[10px] font-bold text-blue-800">BALANCE</span><p className="font-mono text-sm font-black text-blue-800">Rs. {activeStitcherCashbookData.balance.toLocaleString()}</p></div>
              </div>
              <div className="flex gap-2">
                <input type="search" value={cashBookSearch} onChange={e => setCashBookSearch(e.target.value)} placeholder="Search..." className="flex-1 rounded-xl border border-slate-300 px-3 py-1.5 text-xs" />
                <select value={cashBookDateFilter} onChange={e => setCashBookDateFilter(e.target.value as StitchingDateFilter)} className="rounded-xl border border-slate-300 px-2.5 py-1.5 text-xs">
                  {STITCHING_DATE_FILTERS.map(f => <option key={f} value={f}>{f}</option>)}
                </select>
              </div>
              <table className="w-full text-left text-xs border border-slate-200">
                <thead className="bg-slate-50 text-[10px] font-bold uppercase text-slate-600">
                  <tr>
                    <th className="px-3 py-2">Date</th>
                    <th className="px-3 py-2">Type</th>
                    <th className="px-3 py-2 text-right">Amount</th>
                    <th className="px-3 py-2">Note</th>
                    <th className="px-3 py-2 text-right">Balance</th>
                    {canDeleteRecords && <th className="w-10 px-2 py-2"></th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {activeStitcherCashbookData.rows.map(item => (
                    <tr key={item.id}>
                      <td className="px-3 py-2 font-mono">{formatDate(item.date)}</td>
                      <td className="px-3 py-2 font-bold">{item.type === 'cash_in' ? 'Cash In' : 'Cash Out'}</td>
                      <td className={`px-3 py-2 text-right font-mono font-bold ${item.type === 'cash_in' ? 'text-emerald-700' : 'text-red-600'}`}>
                        {item.type === 'cash_in' ? '+' : '-'}Rs. {item.amount.toLocaleString()}
                      </td>
                      <td className="px-3 py-2 text-slate-600">{item.note || '-'}</td>
                      <td className="px-3 py-2 text-right font-mono font-black">Rs. {item.runningBalance.toLocaleString()}</td>
                      {canDeleteRecords && (
                        <td className="px-2 py-2 text-center">
                          <button type="button" onClick={() => setDeletingCashbookEntry(item)} className="text-slate-400 hover:text-rose-600 cursor-pointer"><Trash2 className="h-3.5 w-3.5" /></button>
                        </td>
                      )}
                    </tr>
                  ))}
                  {activeStitcherCashbookData.rows.length === 0 && (
                    <tr><td colSpan={6} className="px-3 py-6 text-center text-slate-400">No cash entries yet.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {isAddAdvanceOpen && selectedStitcher && (
        <div onClick={e => { if (e.target === e.currentTarget) setIsAddAdvanceOpen(false); }} className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <form onClick={e => e.stopPropagation()} onSubmit={handleSaveStitcherAdvance} className="w-full max-w-md space-y-3 rounded-2xl bg-white p-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-base font-black text-slate-900">{advanceModalMode === 'give' ? '+ Add Advance' : 'Deduct Advance'} ({selectedStitcher.name})</h3>
              <button type="button" onClick={() => setIsAddAdvanceOpen(false)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 cursor-pointer"><X className="h-5 w-5" /></button>
            </div>
            <label className="block text-xs font-bold text-slate-700">
              Date *
              <input required type="date" value={advanceForm.date} onChange={e => setAdvanceForm(c => ({ ...c, date: e.target.value }))} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </label>
            <label className="block text-xs font-bold text-slate-700">
              Amount (Rs.) *
              <input required type="number" min="1" step="any" value={advanceForm.amount} onFocus={e => e.target.select()} onChange={e => setAdvanceForm(c => ({ ...c, amount: e.target.value }))} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono font-bold" />
            </label>
            <label className="block text-xs font-bold text-slate-700">
              Note
              <input value={advanceForm.note} onChange={e => setAdvanceForm(c => ({ ...c, note: e.target.value }))} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setIsAddAdvanceOpen(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 cursor-pointer">Cancel</button>
              <button type="submit" disabled={saving || isSaveLocked} className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-black text-white cursor-pointer">Save Advance</button>
            </div>
          </form>
        </div>
      )}

      {isLinkAdvanceOpen && selectedStitcher && (
        <div onClick={e => { if (e.target === e.currentTarget) setIsLinkAdvanceOpen(false); }} className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div onClick={e => e.stopPropagation()} className="flex max-h-[85vh] w-full max-w-md flex-col overflow-hidden rounded-2xl bg-white p-5 shadow-2xl space-y-3">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-base font-black text-slate-900">Link Advance Party — {selectedStitcher.name}</h3>
              <button type="button" onClick={() => setIsLinkAdvanceOpen(false)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 cursor-pointer"><X className="h-5 w-5" /></button>
            </div>
            <input type="search" value={linkAdvanceSearch} onChange={e => setLinkAdvanceSearch(e.target.value)} placeholder="Search party..." className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" />
            <div className="flex-1 overflow-y-auto space-y-1.5">
              {selectedStitcherAdvanceSummary.party && (
                <button type="button" onClick={() => void handleLinkStitcherAdvanceParty(null)} className="w-full flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 cursor-pointer">
                  <Unlink className="h-3.5 w-3.5" /> Unlink ({selectedStitcherAdvanceSummary.party.name})
                </button>
              )}
              {availableMakerAdvanceParties.map(p => (
                <button key={p.id} type="button" onClick={() => void handleLinkStitcherAdvanceParty(p.id)} className="w-full text-left rounded-xl border border-slate-200 px-3 py-2 text-xs hover:bg-blue-50 cursor-pointer">
                  <b>{p.name}</b> <span className="text-slate-500">({p.category || 'Maker'})</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ==================== DELETE / DUPLICATE MODALS ==================== */}
      <PrivateKeyDeleteModal
        isOpen={Boolean(deletingHistoryEntry)}
        title="Delete Entry?"
        itemLabel={deletingHistoryEntry ? `${deletingHistoryEntry.article} (${deletingHistoryEntry.quantity} Prs)` : ''}
        description="Entry will be archived in Recycle Bin and totals will recalculate."
        confirmButtonLabel="Delete Entry"
        onClose={() => setDeletingHistoryEntry(null)}
        onConfirm={handleConfirmDeleteHistory}
      />

      <PrivateKeyDeleteModal
        isOpen={isBulkDeleteHistoryOpen}
        title={`Delete ${selectedHistoryIds.length} Selected Entries?`}
        itemLabel={`${selectedHistoryIds.length} Stitching Entries`}
        description="Selected entries will be moved to Recycle Bin."
        confirmButtonLabel={`Delete (${selectedHistoryIds.length})`}
        onClose={() => setIsBulkDeleteHistoryOpen(false)}
        onConfirm={handleConfirmBulkDeleteHistory}
      />

      <PrivateKeyDeleteModal
        isOpen={Boolean(deleteStitcherTarget)}
        title={`Delete ${entityLabel}?`}
        itemLabel={deleteStitcherTarget?.name || ''}
        description={`Profile will move to Recycle Bin.`}
        confirmButtonLabel={`Delete ${entityLabel}`}
        onClose={() => setDeleteStitcherTarget(null)}
        onConfirm={handleDeleteStitcher}
      />

      <PrivateKeyDeleteModal
        isOpen={Boolean(deletingBillTarget)}
        title="Delete Closing Bill?"
        itemLabel={deletingBillTarget ? `${deletingBillTarget.billNo} · Rs. ${deletingBillTarget.netPayable.toLocaleString()}` : ''}
        description="Bill will be removed and its entries will return to Open status."
        confirmButtonLabel="Delete Bill"
        onClose={() => setDeletingBillTarget(null)}
        onConfirm={async reason => {
          if (!deletingBillTarget) return;
          await deleteStitchingClosingBill(deletingBillTarget.id, { reason });
          setDeletingBillTarget(null);
          showToast('Closing Bill deleted & entries reopened.');
        }}
      />

      <PrivateKeyDeleteModal
        isOpen={Boolean(deletingCashbookEntry)}
        title="Delete Cash Entry?"
        itemLabel={deletingCashbookEntry ? `Rs. ${deletingCashbookEntry.amount.toLocaleString()}` : ''}
        description="Cash entry will move to Recycle Bin."
        confirmButtonLabel="Delete"
        onClose={() => setDeletingCashbookEntry(null)}
        onConfirm={handleDeleteSingleCashbookEntry}
      />

      <PrivateKeyDeleteModal
        isOpen={Boolean(deletingAdvanceEntry)}
        title="Delete Advance Entry?"
        itemLabel={deletingAdvanceEntry ? `Rs. ${Math.abs(Number(deletingAdvanceEntry.amount) || 0).toLocaleString()}` : ''}
        description="Entry will be removed from both Stitching Management and Advance Ledger."
        confirmButtonLabel="Delete Advance"
        onClose={() => setDeletingAdvanceEntry(null)}
        onConfirm={handleDeleteStitcherAdvanceEntry}
      />

      <DuplicateConfirmModal
        isOpen={Boolean(duplicateConfirm)}
        title="Duplicate Entry?"
        message={duplicateConfirm?.message || ''}
        confirmLabel="Yes, Add Entry"
        cancelLabel="No, Cancel"
        isBusy={saving || isSaveLocked}
        onConfirmYes={async () => {
          const pending = duplicateConfirm;
          setDuplicateConfirm(null);
          if (pending) await pending.onConfirmAdd();
        }}
        onCancelNo={() => setDuplicateConfirm(null)}
      />
    </div>
  );
};
