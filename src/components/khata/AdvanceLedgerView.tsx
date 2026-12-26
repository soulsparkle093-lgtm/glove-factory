import React, { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeft,
  ArrowRightLeft,
  ArrowUpRight,
  Bell,
  Building2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Coins,
  Copy,
  Edit,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  Globe2,
  History,
  Layers,
  Link2,
  Loader2,
  Maximize2,
  MessageCircle,
  Minimize2,
  Minus,
  MoreVertical,
  Pencil,
  Plus,
  Home,
  Printer,
  Receipt,
  RefreshCw,
  Search,
  Send,
  Share2,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Unlink,
  WifiOff,
  X,
  Paperclip,
  Image as ImageIcon
} from 'lucide-react';
import { useFactory } from '../../context/FactoryContext';
import {
  AdvanceEntry,
  AdvanceParty,
  BillAttachment,
  CustomCategoryColor,
  ExportBillAdjustment,
  ExportBillAdjustmentCategory,
  ExportBillItem
} from '../../types/factory';
import { formatCurrency, getTodayKarachiDate, toPlainDateYMD } from '../../utils/factoryFormatters';
import { formatDDMMYYYY, formatKhataDateTime, getExportSellerName } from '../../utils/exportLedgerPdf';
import {
  DEFAULT_ADVANCE_CATEGORIES,
  buildAdvancePartyKhataRows,
  downloadAdvanceBillsListPdf,
  downloadAdvancePartyKhataPdf,
  downloadAdvancePartyListPdf,
  downloadAdvanceSingleBillPdf,
  findAutoMatchTargetForAdvanceParty,
  findPossibleDuplicateAdvance,
  getAdvanceCategoryLabel,
  getAdvanceStatsForParty,
  normalizeAdvanceCategoryKey,
  shareAdvanceSingleBillPdf
} from '../../utils/advanceLedger';
import {
  formatLedgerEntryDisplay,
  getBalanceColor,
  getHighAimsDirectionSpec,
  getLedgerRowBalanceClass,
  sanitizeLedgerText,
  stripHashes,
  YOU_GAVE_BTN_CLASS,
  YOU_GAVE_TEXT_CLASS,
  YOU_GOT_BTN_CLASS,
  YOU_GOT_TEXT_CLASS
} from '../../utils/ledgerBalanceColor';
import { AllPicsModal, collectScopedAttachments, countScopedAttachments, ScopedPicItem } from './AllPicsModal';
import { LazyLoadFooter, useLazyVisibleCount } from '../../hooks/useLazyVisibleCount';
import { BILL_ADJUSTMENT_CATEGORIES } from '../../utils/billAdjustments';
import { formatGloveItemName } from '../../utils/formHelpers';
import { CombineDataModal } from './CombineDataModal';
import { CombinedLedgerEntriesModal, CombinedLedgerEntryItem } from './CombinedLedgerEntriesModal';
import { OrangeViewReportModal } from './OrangeViewReportModal';
import { AllPartiesPdfOptionsModal } from './AllPartiesPdfOptionsModal';
import { PartyFullScreenLedgerModal } from './PartyFullScreenLedgerModal';
import { AdminDeleteCodeModal } from '../common/AdminDeleteCodeModal';
import { BulkDeleteBar } from '../common/BulkDeleteControls';
import { ActionConfirmModal } from '../common/ActionConfirmModal';
import { exportStyledExcelTable } from '../../utils/styledExcelExport';
import { DragScrollDiv } from '../../hooks/useDragToScroll';
import { MobileBillDetailView } from '../bills/MobileBillDetailView';
import { BillAttachmentsField } from '../bills/BillAttachmentsField';
import { BillAttachmentsViewer } from '../bills/BillAttachmentsViewer';
import { AiBillFillBar } from '../bills/AiBillFillBar';
import { ExtractedBillData, matchPartyByExtractedName } from '../../utils/aiBillExtract';
import { DateInputDMY } from '../common/DateInputDMY';

const DECLINED_LINKS_KEY = 'adv_declined_auto_links_v1';
const ADV_REMINDERS_KEY = 'adv_party_reminders_v1';

const getMonogram = (name: string) => {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return (name || 'P').slice(0, 2).toUpperCase();
};

const formatMobileKhataEntryDate = (dateStr?: string): string => {
  if (!dateStr || dateStr === '-') return 'Opening';
  return formatDDMMYYYY(dateStr);
};

const formatMobileKhataEntryTime = (timestampStr?: string): string => {
  if (!timestampStr) return '';
  const dt = new Date(timestampStr);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleTimeString('en-US', {
    timeZone: 'Asia/Karachi',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  });
};

interface AdvanceLedgerViewProps {
  onBackHome: () => void;
  onSwitchLocal: () => void;
  onSwitchExport: () => void;
  onSwitchAllParties?: () => void;
  onOpenAllTransactions?: () => void;
  initialPartyId?: string | null;
  onBackToAllList?: () => void;
}

const COLOR_DOT_MAP: Record<CustomCategoryColor, string> = {
  blue: 'bg-blue-500',
  green: 'bg-emerald-500',
  purple: 'bg-purple-500',
  orange: 'bg-blue-500',
  teal: 'bg-teal-500',
  rose: 'bg-rose-500',
  amber: 'bg-amber-500',
  indigo: 'bg-indigo-500'
};

export const AdvanceLedgerView: React.FC<AdvanceLedgerViewProps> = ({
  onBackHome,
  onSwitchLocal,
  onSwitchExport,
  onOpenAllTransactions,
  initialPartyId,
  onBackToAllList
}) => {
  const {
    advanceParties = [],
    advanceEntries = [],
    auditLogs = [],
    advanceLedgerSyncedAt,
    customPartyCategories = [],
    cutters = [],
    stitchers = [],
    staff = [],
    settings,
    canDeleteRecords,
    addAdvanceParty,
    updateAdvanceParty,
    linkAdvancePartyTarget,
    deleteAdvanceParty,
    addAdvanceEntry,
    updateAdvanceEntry,
    moveAdvanceEntryDirection,
    deleteAdvanceEntry,
    getDistinctArticles,
    syncAdvanceLedgerFromServer,
    createCustomPartyCategory,
    renameLedgerCategory,
    deleteLedgerCategory,
    showToast
  } = useFactory();

  // Online / Offline real-time status (Offline Advance Entry Not Allowed)
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine !== false : true
  );
  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const [isSyncing, setIsSyncing] = useState(false);
  const [activeCategory, setActiveCategory] = useState<string>('all');
  const [combinedCategoryKeys, setCombinedCategoryKeys] = useState<string[] | null>(null);
  const [isCombineModalOpen, setIsCombineModalOpen] = useState(false);
  const [isCombinedEntriesOpen, setIsCombinedEntriesOpen] = useState(false);
  const [categoryActionMenu, setCategoryActionMenu] = useState<{
    key: string;
    top: number;
    left: number;
  } | null>(null);
  const categoryActionMenuRef = useRef<HTMLDivElement | null>(null);
  const [categoryToDelete, setCategoryToDelete] = useState<{
    key: string;
    name: string;
    count: number;
  } | null>(null);
  const [pendingEditCategory, setPendingEditCategory] = useState<{
    key: string;
    name: string;
    color: CustomCategoryColor;
  } | null>(null);
  const longPressTimerRef = React.useRef<number | null>(null);
  const longPressTriggeredRef = React.useRef(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPartyId, setSelectedPartyId] = useState<string | null>(initialPartyId || null);
  const [advanceMainTab, setAdvanceMainTab] = useState<'party' | 'bill'>('party');
  const [advPartySubTab, setAdvPartySubTab] = useState<'entries' | 'bills'>('entries');
  const [advBillSearch, setAdvBillSearch] = useState('');
  const [advBillFilterPartyId, setAdvBillFilterPartyId] = useState<string>('all');
  const [advBillFilterStatus, setAdvBillFilterStatus] = useState<'all' | 'paid' | 'unpaid'>('all');
  const [selectedAdvBillDetail, setSelectedAdvBillDetail] = useState<AdvanceEntry | null>(null);
  const [advAllPicsModal, setAdvAllPicsModal] = useState<{ partyId?: string | null } | null>(null);
  const [khataSearch, setKhataSearch] = useState('');
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const deferredKhataSearch = useDeferredValue(khataSearch);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [isOrangeReportOpen, setIsOrangeReportOpen] = useState(false);
  const [isReportOptionsOpen, setIsReportOptionsOpen] = useState(false);
  const [orangeReportIncludeZero, setOrangeReportIncludeZero] = useState(false);
  const [orangeReportFilterMode, setOrangeReportFilterMode] = useState<'without_zero' | 'with_zero' | 'only_get' | 'only_give'>('without_zero');
  const [isPdfOptionsModalOpen, setIsPdfOptionsModalOpen] = useState(false);
  const [isFullScreenOpen, setIsFullScreenOpen] = useState(false);
  const [isListFullScreen, setIsListFullScreen] = useState(false);
  const [isDetailFullScreen, setIsDetailFullScreen] = useState(false);
  const [showPanelEntries, setShowPanelEntries] = useState(true);
  const [hideBalances, setHideBalances] = useState(false);
  const [balanceFilter, setBalanceFilter] = useState<'all' | 'get' | 'give' | 'settled'>('all');
  const [isFilterMenuOpen, setIsFilterMenuOpen] = useState(false);
  const [isAdvanceDeleteMode, setIsAdvanceDeleteMode] = useState(false);
  const [selectedAdvancePartyIds, setSelectedAdvancePartyIds] = useState<string[]>([]);
  const [isBulkAdvancePartyDeleteOpen, setIsBulkAdvancePartyDeleteOpen] = useState(false);
  const [pendingAdvDirectionConfirm, setPendingAdvDirectionConfirm] = useState<{
    entryId: string;
    oldBal: number;
    newBal: number;
    fromLabel: string;
    toLabel: string;
    updates: Parameters<typeof updateAdvanceEntry>[1];
  } | null>(null);
  const [advMoveConfirmTarget, setAdvMoveConfirmTarget] = useState<AdvanceEntry | null>(null);
  const [isMovingAdvDirection, setIsMovingAdvDirection] = useState(false);

  // Reminder & SMS Modals (Mobile & Parity with Export Ledger)
  const [partyReminders, setPartyReminders] = useState<Record<string, string>>(() => {
    try {
      const raw = localStorage.getItem(ADV_REMINDERS_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });
  const [isReminderModalOpen, setIsReminderModalOpen] = useState(false);
  const [reminderDateInput, setReminderDateInput] = useState(getTodayKarachiDate);
  const [reminderMsgInput, setReminderMsgInput] = useState('');
  const [isSmsModalOpen, setIsSmsModalOpen] = useState(false);
  const [smsMsgInput, setSmsMsgInput] = useState('');

  useEffect(() => {
    if (initialPartyId) {
      setSelectedPartyId(initialPartyId);
      setIsListFullScreen(false);
      setIsDetailFullScreen(false);
    } else {
      setSelectedPartyId(null);
      setIsListFullScreen(false);
      setIsDetailFullScreen(false);
    }
  }, [initialPartyId]);

  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent('factory:auto-shrink-sidebar', {
        detail: { collapsed: Boolean(selectedPartyId) || isListFullScreen || isDetailFullScreen }
      })
    );
  }, [selectedPartyId, isListFullScreen, isDetailFullScreen]);

  useEffect(() => {
    return () => {
      window.dispatchEvent(new CustomEvent('factory:auto-shrink-sidebar', { detail: { collapsed: false } }));
    };
  }, []);

  // Add / Edit Advance Party Modal
  const [isPartyModalOpen, setIsPartyModalOpen] = useState(false);
  const [editingParty, setEditingParty] = useState<AdvanceParty | null>(null);
  const [partyNameInput, setPartyNameInput] = useState('');
  const [partyPhoneInput, setPartyPhoneInput] = useState('');
  const [partyCategoryInput, setPartyCategoryInput] = useState('cutter');
  const [partyEntityKind, setPartyEntityKind] = useState<'party' | 'banda'>('banda');
  const [partyAddressInput, setPartyAddressInput] = useState('');
  const [partyOpeningInput, setPartyOpeningInput] = useState('');
  const [partyNoteInput, setPartyNoteInput] = useState('');
  const [isSavingParty, setIsSavingParty] = useState(false);

  // Add / Edit Category Modal
  const [isAddCatOpen, setIsAddCatOpen] = useState(false);
  const [editingCatTarget, setEditingCatTarget] = useState<{
    key: string;
    name: string;
    color: CustomCategoryColor;
  } | null>(null);
  const [newCatName, setNewCatName] = useState('');
  const [newCatColor, setNewCatColor] = useState<CustomCategoryColor>('orange');
  const [isSavingCat, setIsSavingCat] = useState(false);
  const [catError, setCatError] = useState('');

  // Add / Edit Advance / Recovery Entry Modal
  const [isEntryModalOpen, setIsEntryModalOpen] = useState(false);
  const [editingEntryTarget, setEditingEntryTarget] = useState<AdvanceEntry | null>(null);
  const [entryMode, setEntryMode] = useState<'advance_given' | 'advance_recovered'>('advance_given');
  const [entryKind, setEntryKind] = useState<'bill' | 'random_entry'>('random_entry');
  const [entryPartyId, setEntryPartyId] = useState('');
  const [entryDate, setEntryDate] = useState(getTodayKarachiDate);
  const [entryRefNo, setEntryRefNo] = useState('');
  const [entryAmount, setEntryAmount] = useState('');
  const [entryDetail, setEntryDetail] = useState('');
  const [entryNote, setEntryNote] = useState('');
  const [entryAttachments, setEntryAttachments] = useState<BillAttachment[]>([]);
  const [isSavingEntry, setIsSavingEntry] = useState(false);

  // Full Itemised Create / Edit Advance Bill Modal (Ledger + Advance Bills + Stock)
  interface AdvBillDraftRow {
    id: string;
    rowType: 'plus' | 'minus';
    article: string;
    size: string;
    qty: string;
    rate: string;
  }
  interface AdvBillDraftAdjustment {
    id: string;
    category: ExportBillAdjustmentCategory;
    description: string;
    sign: 'plus' | 'minus';
    amount: string;
  }
  interface AdvBillDraftAdvanceRow {
    id: string;
    description: string;
    amount: string;
  }

  const [isAdvBillModalOpen, setIsAdvBillModalOpen] = useState(false);
  const [editingAdvBill, setEditingAdvBill] = useState<AdvanceEntry | null>(null);
  const [advBillEntryKind, setAdvBillEntryKind] = useState<'bill' | 'random_entry'>('bill');
  const [advBillRandomAmount, setAdvBillRandomAmount] = useState('');
  const [advBillPartyId, setAdvBillPartyId] = useState('');
  const [advBillMode, setAdvBillMode] = useState<'advance_given' | 'advance_recovered'>('advance_given');
  const [advBillNo, setAdvBillNo] = useState('');
  const [advBillDate, setAdvBillDate] = useState(getTodayKarachiDate);
  const [advBillDetails, setAdvBillDetails] = useState('');
  const [advBillItems, setAdvBillItems] = useState<AdvBillDraftRow[]>([]);
  const [advBillAdjustments, setAdvBillAdjustments] = useState<AdvBillDraftAdjustment[]>([]);
  const [advBillAdvanceRows, setAdvBillAdvanceRows] = useState<AdvBillDraftAdvanceRow[]>([]);
  const [advBillAdvBeforeInput, setAdvBillAdvBeforeInput] = useState('0');
  const [advBillPreBalanceInput, setAdvBillPreBalanceInput] = useState('0');
  const [advBillAttachments, setAdvBillAttachments] = useState<BillAttachment[]>([]);
  const [advBillOpenedOptional, setAdvBillOpenedOptional] = useState<Record<string, boolean>>({});
  const [isSavingAdvBill, setIsSavingAdvBill] = useState(false);
  const [advBillError, setAdvBillError] = useState('');

  // Double Entry Prompt Modal
  const [duplicateWarningState, setDuplicateWarningState] = useState<{
    existingEntry: AdvanceEntry;
    pendingPayload: {
      partyId: string;
      type: 'advance_given' | 'advance_recovered';
      entryKind?: 'bill' | 'random_entry';
      amount: number;
      date: string;
      refNo?: string;
      detail: string;
      note?: string;
      attachments?: BillAttachment[];
    };
  } | null>(null);

  // Correction Entry Modal (Immutable ledger — no edit/delete allowed)
  const [correctionTarget, setCorrectionTarget] = useState<AdvanceEntry | null>(null);
  const [correctionDirection, setCorrectionDirection] = useState<'add' | 'reduce'>('reduce');
  const [correctionAmount, setCorrectionAmount] = useState('');
  const [correctionReason, setCorrectionReason] = useState('');
  const [correctionDate, setCorrectionDate] = useState(getTodayKarachiDate);
  const [isSavingCorrection, setIsSavingCorrection] = useState(false);

  // Audit Log Viewer Modal
  const [isAuditModalOpen, setIsAuditModalOpen] = useState(false);

  // Link Party to Cutter / Maker / Factory Staff Modal & Auto-match dismissal state
  const [linkingParty, setLinkingParty] = useState<AdvanceParty | null>(null);
  const [linkSearch, setLinkSearch] = useState('');
  const [isSavingLink, setIsSavingLink] = useState(false);
  const [partyActionMenu, setPartyActionMenu] = useState<{
    party: AdvanceParty;
    top: number;
    left: number;
  } | null>(null);
  const partyActionMenuRef = useRef<HTMLDivElement | null>(null);
  const [pendingEditParty, setPendingEditParty] = useState<AdvanceParty | null>(null);
  const [declinedAutoLinks, setDeclinedAutoLinks] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(DECLINED_LINKS_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  // Delete Party & Delete Entry Confirm Modals
  const [partyToDelete, setPartyToDelete] = useState<AdvanceParty | null>(null);
  const [entryToDelete, setEntryToDelete] = useState<AdvanceEntry | null>(null);

  useLayoutEffect(() => {
    if (!categoryActionMenu || !categoryActionMenuRef.current) return;
    categoryActionMenuRef.current.style.top = `${categoryActionMenu.top}px`;
    categoryActionMenuRef.current.style.left = `${categoryActionMenu.left}px`;
  }, [categoryActionMenu]);

  useEffect(() => {
    if (!categoryActionMenu) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCategoryActionMenu(null);
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [categoryActionMenu]);

  useLayoutEffect(() => {
    if (!partyActionMenu || !partyActionMenuRef.current) return;
    partyActionMenuRef.current.style.top = `${partyActionMenu.top}px`;
    partyActionMenuRef.current.style.left = `${partyActionMenu.left}px`;
  }, [partyActionMenu]);

  useEffect(() => {
    if (!partyActionMenu) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPartyActionMenu(null);
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [partyActionMenu]);

  useEffect(() => {
    if (!isFilterMenuOpen) return;
    const closeFilter = () => setIsFilterMenuOpen(false);
    window.addEventListener('click', closeFilter);
    return () => window.removeEventListener('click', closeFilter);
  }, [isFilterMenuOpen]);

  // Category Options (Built-in + Custom advance categories, hiding deleted ones in Advance scope only)
  const advanceCustomCategories = useMemo(
    () => (customPartyCategories || []).filter(c => c.ledgerScope === 'advance'),
    [customPartyCategories]
  );

  const categoryTabs = useMemo(() => {
    const base = DEFAULT_ADVANCE_CATEGORIES.map(c => {
      const meta = settings.ledgerCategoryMeta?.[`advance_${c.key}`];
      if (meta?.deleted) return null;
      const metaColorDot = meta?.color ? COLOR_DOT_MAP[meta.color as CustomCategoryColor] : undefined;
      return {
        key: c.key,
        name: meta?.name?.trim() || c.name,
        colorDotClass: metaColorDot || c.colorDotClass,
        isCustom: false
      };
    }).filter((x): x is { key: string; name: string; colorDotClass: string; isCustom: boolean } => Boolean(x));

    const custom = advanceCustomCategories.map(c => ({
      key: c.id,
      name: c.name,
      colorDotClass: COLOR_DOT_MAP[c.color] || 'bg-purple-500',
      isCustom: true
    }));
    return [...base, ...custom];
  }, [advanceCustomCategories, settings.ledgerCategoryMeta]);

  useEffect(() => {
    if (activeCategory !== 'all' && !categoryTabs.some(c => c.key === activeCategory)) {
      setActiveCategory('all');
    }
  }, [activeCategory, categoryTabs]);

  // Stats per party computed purely from advance_entries (with legacy openingBalance fallback)
  const partyRows = useMemo(() => {
    return advanceParties.map(party => {
      const stats = getAdvanceStatsForParty(
        party.id,
        advanceEntries,
        party.createdAt,
        party.openingBalance
      );
      const normCat = normalizeAdvanceCategoryKey(party.category);
      const customMatch = advanceCustomCategories.find(
        c => c.id === party.category || c.name.trim().toLowerCase() === (party.category || '').trim().toLowerCase()
      );
      const filterKey = customMatch ? customMatch.id : normCat;
      const categoryLabel = getAdvanceCategoryLabel(
        party.category,
        advanceCustomCategories,
        settings.ledgerCategoryMeta
      );
      return {
        party,
        filterKey,
        categoryLabel,
        ...stats
      };
    });
  }, [advanceParties, advanceEntries, advanceCustomCategories, settings.ledgerCategoryMeta]);

  const categoryCounts = useMemo(() => {
    const map: Record<string, number> = { all: partyRows.length };
    categoryTabs.forEach(t => {
      map[t.key] = partyRows.filter(r => r.filterKey === t.key).length;
    });
    return map;
  }, [partyRows, categoryTabs]);

  const isCombineActive = Boolean(combinedCategoryKeys && combinedCategoryKeys.length >= 2);
  const combinedKeySet = useMemo(
    () => new Set(combinedCategoryKeys || []),
    [combinedCategoryKeys]
  );

  const combinedCategoryNames = useMemo(() => {
    if (!isCombineActive || !combinedCategoryKeys) return [];
    return combinedCategoryKeys
      .map(k => categoryTabs.find(t => t.key === k)?.name || k)
      .filter(Boolean);
  }, [isCombineActive, combinedCategoryKeys, categoryTabs]);

  const filteredPartyRows = useMemo(() => {
    const q = deferredSearchQuery.trim().toLowerCase();
    const matched = partyRows.filter(r => {
      if (isCombineActive) {
        if (!combinedKeySet.has(r.filterKey)) return false;
      } else if (activeCategory !== 'all' && r.filterKey !== activeCategory) {
        return false;
      }
      if (balanceFilter === 'get' && r.balance <= 0.005) return false;
      if (balanceFilter === 'give' && r.balance >= -0.005) return false;
      if (balanceFilter === 'settled' && Math.abs(r.balance) > 0.005) return false;
      if (!q) return true;
      if (String(r.party?.name || '').toLowerCase().includes(q)) return true;
      if (String(r.party?.phone || '').toLowerCase().includes(q)) return true;
      if (String(r.categoryLabel || '').toLowerCase().includes(q)) return true;
      return advanceEntries.some(
        e =>
          e.partyId === r.party.id &&
          (String(e.refNo || '').toLowerCase().includes(q) ||
            String(e.billNo || '').toLowerCase().includes(q) ||
            String(e.linkedBillNo || '').toLowerCase().includes(q) ||
            String(e.detail || '').toLowerCase().includes(q))
      );
    });

    if (isCombineActive) {
      return matched.sort((a, b) =>
        String(a.party?.name || '').localeCompare(String(b.party?.name || ''), undefined, { sensitivity: 'base' })
      );
    }

    return matched.sort((a, b) => {
      if (b.balance !== a.balance) return b.balance - a.balance;
      return String(b.lastActivityTs || '').localeCompare(String(a.lastActivityTs || ''));
    });
  }, [partyRows, activeCategory, isCombineActive, combinedKeySet, balanceFilter, deferredSearchQuery, advanceEntries]);

  const lazyAdvParties = useLazyVisibleCount(filteredPartyRows.length, {
    initialCount: 40,
    step: 40,
    resetKey: `${activeCategory}|${balanceFilter}|${deferredSearchQuery}`
  });

  const dashboardTotals = useMemo(() => {
    return filteredPartyRows.reduce(
      (acc, r) => {
        const cleanBal = Math.abs(r.balance) < 0.005 ? 0 : r.balance;
        acc.totalGiven += r.totalGiven;
        acc.totalRecovered += r.totalRecovered;
        acc.totalBalance += cleanBal;
        if (cleanBal > 0) acc.totalWillGet += cleanBal;
        else if (cleanBal < 0) acc.totalWillGive += Math.abs(cleanBal);
        return acc;
      },
      { totalGiven: 0, totalRecovered: 0, totalBalance: 0, totalWillGet: 0, totalWillGive: 0 }
    );
  }, [filteredPartyRows]);

  const selectedParty = useMemo(
    () => (selectedPartyId ? advanceParties.find(p => p.id === selectedPartyId) || null : null),
    [selectedPartyId, advanceParties]
  );

  const allAdvancePicsCount = useMemo(
    () =>
      countScopedAttachments({
        scope: 'advance',
        advanceParties,
        advanceEntries
      }),
    [advanceParties, advanceEntries]
  );

  const selectedPartyPicsCount = useMemo(
    () =>
      selectedParty
        ? countScopedAttachments({
            scope: 'advance',
            partyId: selectedParty.id,
            advanceParties,
            advanceEntries
          })
        : 0,
    [selectedParty, advanceParties, advanceEntries]
  );

  const selectedPartyStats = useMemo(() => {
    if (!selectedParty) return null;
    return getAdvanceStatsForParty(
      selectedParty.id,
      advanceEntries,
      selectedParty.createdAt,
      selectedParty.openingBalance
    );
  }, [selectedParty, advanceEntries]);

  const partyBalanceById = useMemo(() => {
    const map = new Map<string, number>();
    partyRows.forEach(r => map.set(r.party.id, r.balance));
    return map;
  }, [partyRows]);

  const combinedAdvanceSourceRows = useMemo(() => {
    if (isCombineActive) {
      return partyRows.filter(r => combinedKeySet.has(r.filterKey));
    }
    return partyRows;
  }, [partyRows, isCombineActive, combinedKeySet]);

  const advanceCategoryStats = useMemo(() => {
    const activeRows = isCombineActive
      ? partyRows.filter(r => combinedKeySet.has(r.filterKey))
      : activeCategory === 'all'
        ? partyRows
        : partyRows.filter(r => r.filterKey === activeCategory);
    return activeRows.reduce(
      (acc, r) => {
        const cleanBal = Math.abs(r.balance) < 0.005 ? 0 : r.balance;
        if (cleanBal > 0) acc.totalWillGet += cleanBal;
        else if (cleanBal < 0) acc.totalWillGive += Math.abs(cleanBal);
        acc.netBalance += cleanBal;
        return acc;
      },
      { totalWillGet: 0, totalWillGive: 0, netBalance: 0 }
    );
  }, [partyRows, isCombineActive, combinedKeySet, activeCategory]);

  const combinedAdvanceSummary = useMemo(() => {
    return combinedAdvanceSourceRows.reduce(
      (acc, r) => {
        if (r.balance > 0) acc.totalWillGet += r.balance;
        else if (r.balance < 0) acc.totalWillGive += Math.abs(r.balance);
        acc.netBalance += r.balance;
        return acc;
      },
      { totalWillGet: 0, totalWillGive: 0, netBalance: 0 }
    );
  }, [combinedAdvanceSourceRows]);

  const combinedAdvanceEntries = useMemo<CombinedLedgerEntryItem[]>(() => {
    if (!isCombinedEntriesOpen) return [];
    const items: CombinedLedgerEntryItem[] = [];
    combinedAdvanceSourceRows.forEach(partyRow => {
      const pRows = buildAdvancePartyKhataRows(
        partyRow.party.id,
        advanceEntries,
        partyRow.party.openingBalance,
        partyRow.party.createdAt,
        partyRow.party.note
      );
      pRows.forEach((r, idx) => {
        items.push({
          id: `${partyRow.party.id}__${r.entry.id}`,
          partyId: partyRow.party.id,
          partyName: partyRow.party.name,
          categoryLabel: partyRow.categoryLabel,
          date: r.date,
          createdAt: r.entry.createdAt,
          sortKey: `${r.date === '-' ? '0000-00-00' : r.date}__${r.createdAt || ''}__${String(pRows.length - idx).padStart(5, '0')}`,
          isRealBill: Boolean(r.isRealBill),
          billNo: r.refNo,
          detail: r.detail,
          youGave: r.givenDebit,
          youGot: r.recoveredCredit,
          partyBalanceAfter: r.balance,
          hasAttachments: Boolean(r.entry.attachments && r.entry.attachments.length > 0),
          onClick: () => setSelectedAdvBillDetail(r.entry)
        });
      });
    });
    return items;
  }, [isCombinedEntriesOpen, combinedAdvanceSourceRows, advanceEntries]);

  const genuineAdvanceBills = useMemo(
    () => advanceEntries.filter(e => e.entryKind !== 'random_entry'),
    [advanceEntries]
  );

  const filteredAdvanceBills = useMemo(() => {
    const q = advBillSearch.trim().toLowerCase();
    return [...genuineAdvanceBills]
      .filter(entry => {
        if (advBillFilterPartyId !== 'all' && entry.partyId !== advBillFilterPartyId) return false;
        const pBal = partyBalanceById.get(entry.partyId) ?? 0;
        const amt = Number(entry.amount) || 0;
        const isPaid = amt < 0 || Math.abs(pBal) < 0.005;
        if (advBillFilterStatus === 'paid' && !isPaid) return false;
        if (advBillFilterStatus === 'unpaid' && isPaid) return false;
        if (!q) return true;
        return (
          String(entry.refNo || '').toLowerCase().includes(q) ||
          String(entry.billNo || '').toLowerCase().includes(q) ||
          String(entry.linkedBillNo || '').toLowerCase().includes(q) ||
          `bill no. ${String(entry.refNo || entry.billNo || entry.linkedBillNo || '')}`.toLowerCase().includes(q) ||
          String(entry.partyName || '').toLowerCase().includes(q) ||
          String(entry.detail || '').toLowerCase().includes(q) ||
          String(entry.date || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const da = `${toPlainDateYMD(a.date) || ''}__${a.createdAt || ''}__${a.id}`;
        const db = `${toPlainDateYMD(b.date) || ''}__${b.createdAt || ''}__${b.id}`;
        return db.localeCompare(da);
      });
  }, [genuineAdvanceBills, advBillFilterPartyId, advBillFilterStatus, advBillSearch, partyBalanceById]);

  const selectedPartyAdvanceEntries = useMemo(() => {
    if (!selectedParty) return [];
    return genuineAdvanceBills
      .filter(e => e.partyId === selectedParty.id)
      .sort((a, b) => {
        const da = `${toPlainDateYMD(a.date) || ''}__${a.createdAt || ''}__${a.id}`;
        const db = `${toPlainDateYMD(b.date) || ''}__${b.createdAt || ''}__${b.id}`;
        return db.localeCompare(da);
      });
  }, [selectedParty, genuineAdvanceBills]);

  const selectedPartyKhataRows = useMemo(() => {
    if (!selectedParty) return [];
    const allRows = buildAdvancePartyKhataRows(
      selectedParty.id,
      advanceEntries,
      selectedParty.openingBalance,
      selectedParty.createdAt,
      selectedParty.note
    );
    const q = deferredKhataSearch.trim().toLowerCase();
    if (!q) return allRows;
    return allRows.filter(
      r =>
        r.refNo.toLowerCase().includes(q) ||
        r.detail.toLowerCase().includes(q) ||
        r.date.toLowerCase().includes(q) ||
        formatKhataDateTime(r.date, r.createdAt).toLowerCase().includes(q)
    );
  }, [selectedParty, advanceEntries, deferredKhataSearch]);

  const lazyAdvRows = useLazyVisibleCount(selectedPartyKhataRows.length, {
    initialCount: 40,
    step: 40,
    resetKey: `${selectedParty?.id || ''}|${deferredKhataSearch}|${advPartySubTab}`
  });

  const selectedPartyAutoMatch = useMemo(() => {
    if (!selectedParty) return null;
    if (declinedAutoLinks.includes(selectedParty.id)) return null;
    return findAutoMatchTargetForAdvanceParty(selectedParty, cutters, stitchers, staff);
  }, [selectedParty, cutters, stitchers, staff, declinedAutoLinks]);

  const declineAutoMatch = (partyId: string) => {
    const next = Array.from(new Set([...declinedAutoLinks, partyId]));
    setDeclinedAutoLinks(next);
    try {
      localStorage.setItem(DECLINED_LINKS_KEY, JSON.stringify(next));
    } catch {
      // ignore storage error
    }
  };

  const getPartyLinkCandidates = (party: AdvanceParty | null) => {
    if (!party) return { type: 'cutter' as const, label: 'Cutter', items: [] as Array<{ id: string; name: string; sub?: string }> };
    const catKey = normalizeAdvanceCategoryKey(party.category);
    if (catKey === 'maker') {
      return {
        type: 'maker' as const,
        label: 'Maker / Stitcher',
        items: stitchers.map(s => ({
          id: s.id,
          name: s.name,
          sub: s.stitcherType === 'stitching_maker' ? 'Maker' : 'Stitching Worker'
        }))
      };
    }
    if (catKey === 'job_holder') {
      return {
        type: 'staff' as const,
        label: 'Factory Staff',
        items: staff.map(st => ({
          id: st.id,
          name: st.name,
          sub: st.role
        }))
      };
    }
    return {
      type: 'cutter' as const,
      label: 'Cutter',
      items: cutters.map(c => ({
        id: c.id,
        name: c.name,
        sub: c.cutterType || 'Cutter'
      }))
    };
  };

  const nextAutoAdvanceRef = useMemo(() => {
    const count = advanceEntries.filter(e => e.type === 'advance_given').length + 1;
    return `ADV-${String(count).padStart(3, '0')}`;
  }, [advanceEntries]);

  const nextAutoRecoveryRef = useMemo(() => {
    const count = advanceEntries.filter(e => e.type === 'advance_recovered').length + 1;
    return `REC-${String(count).padStart(3, '0')}`;
  }, [advanceEntries]);

  const handleManualSync = async () => {
    if (!isOnline) {
      showToast('OFFLINE - Advance Entry Not Allowed', 'error');
      return;
    }
    try {
      setIsSyncing(true);
      await syncAdvanceLedgerFromServer();
      showToast('Advance Ledger synced with server');
    } catch (err: any) {
      showToast(err?.message || 'Sync failed', 'error');
    } finally {
      setIsSyncing(false);
    }
  };

  const defaultKindForAdvCategory = (cat: string): 'party' | 'banda' => {
    const key = normalizeAdvanceCategoryKey(cat);
    return key === 'cutter' || key === 'maker' || key === 'job_holder' || key === 'packing'
      ? 'banda'
      : 'party';
  };

  const openAddPartyModal = (partyToEdit?: AdvanceParty) => {
    if (!isOnline) {
      showToast('OFFLINE - Advance Entry Not Allowed', 'error');
      return;
    }
    if (partyToEdit) {
      setEditingParty(partyToEdit);
      setPartyNameInput(partyToEdit.name);
      setPartyPhoneInput(partyToEdit.phone || '');
      const cat = partyToEdit.category || 'cutter';
      setPartyCategoryInput(cat);
      setPartyEntityKind(partyToEdit.entityKind || defaultKindForAdvCategory(cat));
      setPartyAddressInput(partyToEdit.address || '');
      setPartyOpeningInput('');
      setPartyNoteInput(partyToEdit.note || '');
    } else {
      setEditingParty(null);
      setPartyNameInput('');
      setPartyPhoneInput('');
      const cat = activeCategory !== 'all' ? activeCategory : 'cutter';
      setPartyCategoryInput(cat);
      setPartyEntityKind(defaultKindForAdvCategory(cat));
      setPartyAddressInput('');
      setPartyOpeningInput('');
      setPartyNoteInput('');
    }
    setIsPartyModalOpen(true);
  };

  const handleSaveParty = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) {
      showToast('OFFLINE - Advance Entry Not Allowed', 'error');
      return;
    }
    if (!partyNameInput.trim()) {
      showToast('Party Name is required', 'error');
      return;
    }
    try {
      setIsSavingParty(true);
      if (editingParty) {
        await updateAdvanceParty(editingParty.id, {
          name: partyNameInput.trim(),
          phone: partyPhoneInput.trim(),
          category: partyCategoryInput,
          entityKind: partyEntityKind,
          address: partyAddressInput.trim(),
          note: partyNoteInput.trim()
        });
      } else {
        await addAdvanceParty({
          name: partyNameInput.trim(),
          phone: partyPhoneInput.trim(),
          category: partyCategoryInput,
          entityKind: partyEntityKind,
          address: partyAddressInput.trim(),
          openingBalance: Number(partyOpeningInput) || 0,
          note: partyNoteInput.trim()
        });
      }
      setIsPartyModalOpen(false);
    } catch (err: any) {
      showToast(err?.message || 'Could not save Advance Party', 'error');
    } finally {
      setIsSavingParty(false);
    }
  };

  const openEntryModal = (
    mode: 'advance_given' | 'advance_recovered',
    presetPartyId?: string,
    defaultKind: 'bill' | 'random_entry' = 'random_entry',
    entryToEdit?: AdvanceEntry
  ) => {
    if (!isOnline) {
      showToast('OFFLINE - Advance Entry Not Allowed', 'error');
      return;
    }
    if (advanceParties.length === 0) {
      showToast('Please add an Advance Party first', 'error');
      openAddPartyModal();
      return;
    }
    if (entryToEdit) {
      const resolvedMode: 'advance_given' | 'advance_recovered' =
        entryToEdit.type === 'advance_recovered' || (Number(entryToEdit.amount) || 0) < 0
          ? 'advance_recovered'
          : 'advance_given';
      setEditingEntryTarget(entryToEdit);
      setEntryMode(resolvedMode);
      setEntryKind(entryToEdit.entryKind === 'bill' ? 'bill' : 'random_entry');
      setEntryPartyId(entryToEdit.partyId || presetPartyId || selectedParty?.id || advanceParties[0]?.id || '');
      setEntryDate(toPlainDateYMD(entryToEdit.date) || getTodayKarachiDate());
      setEntryRefNo(entryToEdit.refNo || entryToEdit.billNo || '');
      const absAmt = Math.abs(Number(entryToEdit.amount) || 0);
      setEntryAmount(absAmt > 0 ? String(absAmt) : '');
      setEntryDetail(entryToEdit.detail || '');
      setEntryNote(entryToEdit.note || '');
      setEntryAttachments(entryToEdit.attachments ? [...entryToEdit.attachments] : []);
    } else {
      setEditingEntryTarget(null);
      setEntryMode(mode);
      setEntryKind(defaultKind);
      setEntryPartyId(presetPartyId || selectedParty?.id || advanceParties[0]?.id || '');
      setEntryDate(getTodayKarachiDate());
      setEntryRefNo(defaultKind === 'bill' ? (mode === 'advance_given' ? nextAutoAdvanceRef : nextAutoRecoveryRef) : '');
      setEntryAmount('');
      setEntryDetail(mode === 'advance_given' ? 'Advance Given - Cash' : 'Advance Recovered / Cut');
      setEntryNote('');
      setEntryAttachments([]);
    }
    setIsEntryModalOpen(true);
  };

  const articleSuggestions = useMemo(() => {
    try {
      return getDistinctArticles().map(a => a.articleName).filter(Boolean);
    } catch {
      return [];
    }
  }, [getDistinctArticles]);

  const computePriorBalanceForAdvParty = (pId: string, excludeEntryId?: string): number => {
    const p = advanceParties.find(ap => ap.id === pId);
    if (!p) return 0;
    const filtered = excludeEntryId
      ? advanceEntries.filter(e => e.id !== excludeEntryId)
      : advanceEntries;
    return getAdvanceStatsForParty(pId, filtered, p.createdAt, p.openingBalance).balance;
  };

  const openAdvBillModal = (presetPartyId?: string, billToEdit?: AdvanceEntry) => {
    if (!isOnline) {
      showToast('OFFLINE - Advance Entry Not Allowed', 'error');
      return;
    }
    if (advanceParties.length === 0) {
      showToast('Please add an Advance Party first', 'error');
      openAddPartyModal();
      return;
    }
    if (billToEdit) {
      const targetPartyId = billToEdit.partyId || presetPartyId || selectedParty?.id || advanceParties[0]?.id || '';
      const mode: 'advance_given' | 'advance_recovered' =
        billToEdit.type === 'advance_recovered' || (Number(billToEdit.amount) || 0) < 0
          ? 'advance_recovered'
          : 'advance_given';
      const absAmt = Math.abs(Number(billToEdit.amount) || 0);
      setEditingAdvBill(billToEdit);
      setAdvBillEntryKind(billToEdit.entryKind === 'random_entry' ? 'random_entry' : 'bill');
      setAdvBillRandomAmount(absAmt > 0 ? String(absAmt) : '');
      setAdvBillPartyId(targetPartyId);
      setAdvBillMode(mode);
      setAdvBillNo(billToEdit.refNo || billToEdit.billNo || nextAutoAdvanceRef);
      setAdvBillDate(toPlainDateYMD(billToEdit.date) || getTodayKarachiDate());
      setAdvBillDetails(billToEdit.detail || billToEdit.note || '');
      if (billToEdit.items && billToEdit.items.length > 0) {
        setAdvBillItems(
          billToEdit.items.map((it, idx) => ({
            id: it.id || `adv-it-${idx}-${Date.now()}`,
            rowType: it.rowType === 'minus' ? 'minus' : 'plus',
            article: it.article || '',
            size: it.size || 'Standard',
            qty: it.qty > 0 ? String(it.qty) : '',
            rate: it.rate > 0 ? String(it.rate) : ''
          }))
        );
      } else {
        setAdvBillItems([
          {
            id: `adv-it-0-${Date.now()}`,
            rowType: 'plus',
            article: billToEdit.detail || '',
            size: 'Standard',
            qty: '',
            rate: absAmt > 0 ? String(absAmt) : ''
          }
        ]);
      }
      setAdvBillAdjustments(
        (billToEdit.adjustments || []).map((adj, idx) => ({
          id: adj.id || `adv-adj-${idx}-${Date.now()}`,
          category: adj.category || 'Expense',
          description: adj.description || '',
          sign: adj.sign === 'minus' ? 'minus' : 'plus',
          amount: adj.amount > 0 ? String(adj.amount) : ''
        }))
      );
      setAdvBillAdvanceRows(
        (billToEdit.advanceRows || []).map((ar, idx) => ({
          id: ar.id || `adv-ded-${idx}-${Date.now()}`,
          description: ar.description || 'Advance Deducted',
          amount: ar.amount > 0 ? String(ar.amount) : ''
        }))
      );
      const priorBal = computePriorBalanceForAdvParty(targetPartyId, billToEdit.id);
      setAdvBillAdvBeforeInput(
        billToEdit.advanceBalanceBefore !== undefined
          ? String(billToEdit.advanceBalanceBefore)
          : String(Math.max(0, priorBal))
      );
      setAdvBillPreBalanceInput(
        billToEdit.preBalanceSnapshot !== undefined
          ? String(billToEdit.preBalanceSnapshot)
          : String(priorBal)
      );
      setAdvBillAttachments(billToEdit.attachments ? [...billToEdit.attachments] : []);
    } else {
      const targetPartyId = presetPartyId || selectedParty?.id || advanceParties[0]?.id || '';
      const priorBal = computePriorBalanceForAdvParty(targetPartyId);
      setEditingAdvBill(null);
      setAdvBillEntryKind('bill');
      setAdvBillRandomAmount('');
      setAdvBillPartyId(targetPartyId);
      setAdvBillMode('advance_given');
      setAdvBillNo(nextAutoAdvanceRef);
      setAdvBillDate(getTodayKarachiDate());
      setAdvBillDetails('');
      setAdvBillItems([
        {
          id: `adv-it-${Date.now()}`,
          rowType: 'plus',
          article: '',
          size: 'Standard',
          qty: '',
          rate: ''
        }
      ]);
      setAdvBillAdjustments([]);
      setAdvBillAdvanceRows([]);
      setAdvBillAdvBeforeInput(String(Math.max(0, priorBal)));
      setAdvBillPreBalanceInput(String(priorBal));
      setAdvBillAttachments([]);
    }
    setAdvBillOpenedOptional({});
    setAdvBillError('');
    setIsAdvBillModalOpen(true);
  };

  const advBillCalculations = useMemo(() => {
    let plusPairs = 0;
    let minusPairs = 0;
    let totalPlusAmount = 0;
    let totalMinusAmount = 0;
    const validItems: ExportBillItem[] = [];

    advBillItems.forEach((row, idx) => {
      const qty = Math.max(0, Number(row.qty) || 0);
      const rate = Math.max(0, Number(row.rate) || 0);
      const lineTotal = Number((qty > 0 ? qty * rate : rate).toFixed(2));
      const isMinus = row.rowType === 'minus';
      if (isMinus) {
        minusPairs += qty;
        totalMinusAmount += lineTotal;
      } else {
        plusPairs += qty;
        totalPlusAmount += lineTotal;
      }
      if (row.article.trim() && (qty > 0 || rate > 0)) {
        validItems.push({
          id: row.id || `adv-it-${idx}-${Date.now()}`,
          article: formatGloveItemName(row.article.trim()),
          size: row.size.trim() || 'Standard',
          rowType: row.rowType,
          qty,
          rate,
          amount: lineTotal
        });
      }
    });

    const glovesAmount = Number((totalPlusAmount - totalMinusAmount).toFixed(2));
    const totalPairs = plusPairs - minusPairs;

    let adjPlus = 0;
    let adjMinus = 0;
    const validAdjustments: ExportBillAdjustment[] = [];
    advBillAdjustments.forEach((adj, idx) => {
      const amt = Math.max(0, Number(adj.amount) || 0);
      if (adj.sign === 'minus') adjMinus += amt;
      else adjPlus += amt;
      if (amt > 0 || adj.description.trim()) {
        validAdjustments.push({
          id: adj.id || `adv-adj-${idx}-${Date.now()}`,
          category: adj.category,
          description: adj.description.trim() || adj.category,
          sign: adj.sign,
          amount: amt
        });
      }
    });

    const advanceDeducted = advBillAdvanceRows.reduce((s, ar) => s + Math.max(0, Number(ar.amount) || 0), 0);
    const advBefore = Number(advBillAdvBeforeInput) || 0;
    const advRemaining = Number((advBefore - advanceDeducted).toFixed(2));

    const netBillTotal = Number((glovesAmount + adjPlus - adjMinus - advanceDeducted).toFixed(2));
    const preBalance = Number(advBillPreBalanceInput) || 0;
    const signedEffect = advBillMode === 'advance_recovered' ? -netBillTotal : netBillTotal;
    const autoLedgerBalance = Number((preBalance + signedEffect).toFixed(2));

    return {
      plusPairs,
      minusPairs,
      totalPairs,
      totalPlusAmount: Number(totalPlusAmount.toFixed(2)),
      totalMinusAmount: Number(totalMinusAmount.toFixed(2)),
      glovesAmount,
      adjPlus: Number(adjPlus.toFixed(2)),
      adjMinus: Number(adjMinus.toFixed(2)),
      advanceDeducted: Number(advanceDeducted.toFixed(2)),
      advBefore,
      advRemaining,
      netBillTotal,
      preBalance,
      signedEffect,
      autoLedgerBalance,
      validItems,
      validAdjustments
    };
  }, [advBillItems, advBillAdjustments, advBillAdvanceRows, advBillAdvBeforeInput, advBillPreBalanceInput, advBillMode]);

  const handleSaveAdvBill = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdvBillError('');
    if (!isOnline) {
      const msg = 'OFFLINE - Advance Entry Not Allowed';
      setAdvBillError(msg);
      showToast(msg, 'error');
      return;
    }
    if (!advBillPartyId) {
      const msg = 'Please select an Advance Party';
      setAdvBillError(msg);
      showToast(msg, 'error');
      return;
    }
    const hasValidAttachments = advBillAttachments.some(a => a && a.url);
    const partyObj = advanceParties.find(p => p.id === advBillPartyId);
    const normalizedDate = toPlainDateYMD(advBillDate) || getTodayKarachiDate();

    if (advBillEntryKind === 'random_entry') {
      const randAmt = Math.abs(Number(advBillRandomAmount) || 0);
      if (randAmt <= 0 && !hasValidAttachments) {
        const msg = 'Enter a valid amount greater than 0 or attach a file.';
        setAdvBillError(msg);
        showToast(msg, 'error');
        return;
      }
      const cleanRef = advBillNo.trim();
      const randPayload = {
        partyId: advBillPartyId,
        partyName: partyObj?.name || '',
        type: advBillMode,
        entryKind: 'random_entry' as const,
        amount: randAmt,
        date: normalizedDate,
        refNo: cleanRef || undefined,
        billNo: cleanRef || undefined,
        detail:
          advBillDetails.trim() ||
          (advBillMode === 'advance_given' ? 'Advance Given' : 'Advance Recovered'),
        items: [],
        adjustments: [],
        totalPairs: 0,
        attachments: advBillAttachments
      };
      try {
        setIsSavingAdvBill(true);
        if (editingAdvBill) {
          await updateAdvanceEntry(editingAdvBill.id, randPayload);
        } else {
          await addAdvanceEntry(randPayload);
        }
        setIsAdvBillModalOpen(false);
        setEditingAdvBill(null);
      } catch (err: any) {
        const msg = err?.message || 'Could not save Random Entry';
        setAdvBillError(msg);
        showToast(msg, 'error');
      } finally {
        setIsSavingAdvBill(false);
      }
      return;
    }

    const hasPartialItemRow = advBillItems.some(row => {
      const qty = Number(row.qty) || 0;
      const rate = Number(row.rate) || 0;
      const touched = Boolean(row.article.trim() || qty > 0 || rate > 0);
      return touched && (!row.article.trim() || rate <= 0);
    });
    if (hasPartialItemRow) {
      const msg = 'Please complete or delete the partially filled item row (Article & Rate required).';
      setAdvBillError(msg);
      showToast(msg, 'error');
      return;
    }
    const hasPartialAdj = advBillAdjustments.some(adj => {
      const amt = Number(adj.amount) || 0;
      const touched = Boolean(adj.description.trim() || amt > 0);
      return touched && amt <= 0;
    });
    if (hasPartialAdj) {
      const msg = 'Please enter a positive amount or remove the empty adjustment row.';
      setAdvBillError(msg);
      showToast(msg, 'error');
      return;
    }
    if (advBillCalculations.validItems.length === 0 && advBillCalculations.validAdjustments.length === 0 && !hasValidAttachments) {
      const msg = 'Enter at least one bill item OR attach a bill PDF/picture.';
      setAdvBillError(msg);
      showToast(msg, 'error');
      return;
    }
    const itemSummary = advBillCalculations.validItems
      .map(it => `${it.rowType === 'minus' ? '-' : ''}${it.article}${it.size !== 'Standard' ? ` (${it.size})` : ''}${it.qty > 0 ? ` x${it.qty}` : ''}`)
      .join(', ');
    const detailStr = advBillDetails.trim() || itemSummary;
    const validAdvRows = advBillAdvanceRows
      .filter(ar => (Number(ar.amount) || 0) > 0 || ar.description.trim())
      .map((ar, idx) => ({
        id: ar.id || `adv-ded-${idx}-${Date.now()}`,
        description: ar.description.trim() || 'Advance Deducted',
        amount: Math.max(0, Number(ar.amount) || 0)
      }));

    try {
      setIsSavingAdvBill(true);
      const billPayload = {
        partyId: advBillPartyId,
        partyName: partyObj?.name || '',
        type: advBillMode,
        entryKind: 'bill' as const,
        amount: advBillCalculations.netBillTotal,
        date: normalizedDate,
        refNo: advBillNo.trim() || nextAutoAdvanceRef,
        billNo: advBillNo.trim() || nextAutoAdvanceRef,
        detail: detailStr,
        items: advBillCalculations.validItems,
        adjustments: advBillCalculations.validAdjustments,
        glovesAmount: advBillCalculations.glovesAmount,
        totalPairs: advBillCalculations.totalPairs,
        totalPlusAmount: advBillCalculations.totalPlusAmount,
        totalMinusAmount: advBillCalculations.totalMinusAmount,
        subTotal: Number((advBillCalculations.glovesAmount + advBillCalculations.adjPlus - advBillCalculations.adjMinus).toFixed(2)),
        advanceRows: validAdvRows,
        advanceBalanceBefore: advBillCalculations.advBefore,
        advanceBalanceAfter: advBillCalculations.advRemaining,
        preBalanceSnapshot: advBillCalculations.preBalance,
        finalTotalAmount: advBillCalculations.autoLedgerBalance,
        attachments: advBillAttachments
      };

      if (editingAdvBill) {
        await updateAdvanceEntry(editingAdvBill.id, billPayload);
      } else {
        await addAdvanceEntry(billPayload);
      }
      setIsAdvBillModalOpen(false);
      setEditingAdvBill(null);
    } catch (err: any) {
      const msg = err?.message || 'Could not save Advance Bill';
      setAdvBillError(msg);
      showToast(msg, 'error');
    } finally {
      setIsSavingAdvBill(false);
    }
  };

  const executeSaveAdvanceEntry = async (
    payload: {
      partyId: string;
      type: 'advance_given' | 'advance_recovered';
      entryKind?: 'bill' | 'random_entry';
      amount: number;
      date: string;
      refNo?: string;
      detail: string;
      note?: string;
      attachments?: BillAttachment[];
    },
    isPossibleDuplicate = false
  ) => {
    if (!isOnline) {
      showToast('OFFLINE - Advance Entry Not Allowed', 'error');
      return;
    }
    try {
      setIsSavingEntry(true);
      await addAdvanceEntry({
        ...payload,
        isPossibleDuplicate
      });
      setIsEntryModalOpen(false);
      setEditingEntryTarget(null);
      setDuplicateWarningState(null);
    } catch (err: any) {
      showToast(err?.message || 'Could not save Advance Entry', 'error');
    } finally {
      setIsSavingEntry(false);
    }
  };

  const handleSubmitEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) {
      showToast('OFFLINE - Advance Entry Not Allowed', 'error');
      return;
    }
    const amt = Math.abs(Number(entryAmount) || 0);
    if (!entryPartyId) {
      showToast('Select an Advance Party', 'error');
      return;
    }
    if (amt <= 0 && entryAttachments.length === 0) {
      showToast('Enter a valid amount greater than 0', 'error');
      return;
    }
    const normalizedDate = toPlainDateYMD(entryDate) || getTodayKarachiDate();
    const partyObj = advanceParties.find(p => p.id === entryPartyId);
    const payload = {
      partyId: entryPartyId,
      partyName: partyObj?.name || '',
      type: entryMode,
      entryKind,
      amount: amt,
      date: normalizedDate,
      refNo: entryRefNo.trim() || undefined,
      billNo: entryKind === 'bill' ? (entryRefNo.trim() || undefined) : (entryRefNo.trim() || undefined),
      detail:
        entryDetail.trim() ||
        (entryMode === 'advance_given' ? 'Advance Given - Cash' : 'Advance Recovered'),
      note: entryNote.trim() || undefined,
      attachments: entryAttachments
    };

    if (editingEntryTarget) {
      const updates: Parameters<typeof updateAdvanceEntry>[1] = {
        ...payload,
        ...(entryKind === 'random_entry' ? { items: [], adjustments: [], totalPairs: 0 } : {})
      };
      if (editingEntryTarget.type !== 'correction') {
        const origAmt = Number(editingEntryTarget.amount) || 0;
        const origMode: 'advance_given' | 'advance_recovered' =
          origAmt < 0 ? 'advance_recovered' : 'advance_given';
        if (origMode !== entryMode) {
          const oldBal = partyBalanceById.get(entryPartyId) ?? 0;
          const newSigned = (entryMode === 'advance_given' ? 1 : -1) * amt;
          const newBal =
            editingEntryTarget.partyId === entryPartyId
              ? oldBal - origAmt + newSigned
              : oldBal + newSigned;
          setPendingAdvDirectionConfirm({
            entryId: editingEntryTarget.id,
            oldBal,
            newBal,
            fromLabel: origMode === 'advance_given' ? 'You Gave (Advance Given)' : 'You Got (Recovered / Cut)',
            toLabel: entryMode === 'advance_given' ? 'You Gave (Advance Given)' : 'You Got (Recovered / Cut)',
            updates
          });
          return;
        }
      }
      try {
        setIsSavingEntry(true);
        await updateAdvanceEntry(editingEntryTarget.id, updates);
        setIsEntryModalOpen(false);
        setEditingEntryTarget(null);
      } catch (err: any) {
        showToast(err?.message || 'Could not update Advance Entry', 'error');
      } finally {
        setIsSavingEntry(false);
      }
      return;
    }

    const dup = findPossibleDuplicateAdvance(entryPartyId, amt, normalizedDate, advanceEntries, entryMode);
    if (dup) {
      setDuplicateWarningState({
        existingEntry: dup,
        pendingPayload: payload
      });
      return;
    }

    await executeSaveAdvanceEntry(payload, false);
  };

  const handleSubmitCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) {
      showToast('OFFLINE - Advance Entry Not Allowed', 'error');
      return;
    }
    if (!correctionTarget) return;
    const amt = Math.abs(Number(correctionAmount) || 0);
    if (amt <= 0) {
      showToast('Enter a valid correction amount', 'error');
      return;
    }
    if (!correctionReason.trim()) {
      showToast('Correction reason is mandatory', 'error');
      return;
    }
    const signed = correctionDirection === 'add' ? amt : -amt;
    try {
      setIsSavingCorrection(true);
      await addAdvanceEntry({
        partyId: correctionTarget.partyId,
        type: 'correction',
        amount: signed,
        date: toPlainDateYMD(correctionDate) || getTodayKarachiDate(),
        refNo: `CORR-${correctionTarget.refNo || correctionTarget.id.slice(-4).toUpperCase()}`,
        detail: `Correction (${correctionDirection === 'add' ? '+' : '-'} ${amt.toLocaleString()}): ${correctionReason.trim()}`,
        correctionOfEntryId: correctionTarget.id,
        correctionReason: correctionReason.trim()
      });
      setCorrectionTarget(null);
      setCorrectionAmount('');
      setCorrectionReason('');
    } catch (err: any) {
      showToast(err?.message || 'Could not save Correction Entry', 'error');
    } finally {
      setIsSavingCorrection(false);
    }
  };

  const handleOpenAddCategory = () => {
    setCategoryActionMenu(null);
    setEditingCatTarget(null);
    setNewCatName('');
    setNewCatColor('orange');
    setCatError('');
    setIsAddCatOpen(true);
  };

  const handleOpenEditCategory = (catKey: string) => {
    setCategoryActionMenu(null);
    const tab = categoryTabs.find(c => c.key === catKey);
    if (!tab) return;
    const customMatch = advanceCustomCategories.find(c => c.id === catKey);
    const metaColor = settings.ledgerCategoryMeta?.[`advance_${catKey}`]?.color as CustomCategoryColor | undefined;
    const resolvedColor: CustomCategoryColor = customMatch?.color || metaColor || 'orange';
    setPendingEditCategory({ key: tab.key, name: tab.name, color: resolvedColor });
  };

  const handleOpenDeleteCategory = (catKey: string) => {
    setCategoryActionMenu(null);
    const tab = categoryTabs.find(c => c.key === catKey);
    if (!tab) return;
    setCategoryToDelete({
      key: tab.key,
      name: tab.name,
      count: categoryCounts[tab.key] || 0
    });
  };

  const handleSaveNewCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newCatName.trim();
    if (!trimmed) return;
    if (trimmed.toLowerCase() === 'all') {
      const msg = 'All tab cannot be edited or deleted.';
      setCatError(msg);
      showToast(msg, 'error');
      return;
    }
    try {
      setCatError('');
      setIsSavingCat(true);
      if (editingCatTarget) {
        await renameLedgerCategory({
          scope: 'advance',
          categoryKey: editingCatTarget.key,
          name: trimmed,
          color: newCatColor
        });
        setEditingCatTarget(null);
        setNewCatName('');
        setCatError('');
        setIsAddCatOpen(false);
      } else {
        const created = await createCustomPartyCategory({
          name: trimmed,
          color: newCatColor,
          ledgerScope: 'advance'
        });
        setNewCatName('');
        setCatError('');
        setIsAddCatOpen(false);
        if (isPartyModalOpen) {
          setPartyCategoryInput(created.id);
        }
      }
    } catch (err: any) {
      const msg = err?.message || 'Could not save category';
      setCatError(msg);
      showToast(msg, 'error');
    } finally {
      setIsSavingCat(false);
    }
  };

  const handleExportPartyKhataExcel = async () => {
    if (!selectedParty || !selectedPartyStats) return;
    const catLabel = getAdvanceCategoryLabel(selectedParty.category, advanceCustomCategories, settings.ledgerCategoryMeta);
    const partyDisplay = String(selectedParty.name || 'Party');
    await exportStyledExcelTable({
      fileName: `advance-ledger-${partyDisplay.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.xlsx`,
      sheetName: partyDisplay.slice(0, 31) || 'Advance',
      title: `ADVANCE LEDGER — ${partyDisplay.toUpperCase()}`,
      subtitle: `Category: ${catLabel} | Phone: ${selectedParty.phone || '-'} | Generated: ${formatKhataDateTime(new Date().toISOString(), new Date())}`,
      columns: [
        { header: 'Date', width: 14, align: 'center' },
        { header: 'Bill / Ref No', width: 16, align: 'center' },
        { header: 'Detail', width: 34, align: 'left' },
        { header: 'Advance Given (Debit)', width: 20, align: 'right' },
        { header: 'Recovered / Cut (Credit)', width: 22, align: 'right' },
        { header: 'Balance', width: 18, align: 'right' }
      ],
      rows: selectedPartyKhataRows.map(r => ({
        values: [
          formatDDMMYYYY(r.date),
          r.refNo,
          r.detail,
          r.givenDebit > 0 ? r.givenDebit : '-',
          r.recoveredCredit > 0 ? r.recoveredCredit : '-',
          r.balance
        ],
        cellStyles: {
          3: r.givenDebit > 0 ? { bold: true, color: 'FFDC2626' } : undefined,
          4: r.recoveredCredit > 0 ? { bold: true, color: 'FF16A34A' } : undefined,
          5: {
            bold: true,
            color:
              r.balance > 0
                ? 'FFDC2626'
                : 'FF16A34A'
          }
        }
      })),
      totalRow: {
        mergeCols: 3,
        label: 'TOTAL',
        cells: {
          3: { value: selectedPartyStats.totalGiven, color: 'FFDC2626' },
          4: { value: selectedPartyStats.totalRecovered, color: 'FF16A34A' },
          5: {
            value: selectedPartyStats.balance,
            color: selectedPartyStats.balance > 0 ? 'FFDC2626' : 'FF16A34A'
          }
        }
      }
    });
    showToast(`Exported ${selectedParty.name} Advance Ledger Excel`);
  };

  const computeMenuCoords = (triggerEl: HTMLElement, menuW = 160, menuH = 92) => {
    const rect = triggerEl.getBoundingClientRect();
    const left = Math.max(8, Math.min(window.innerWidth - menuW - 8, rect.right - menuW));
    const openAbove =
      rect.bottom + 4 + menuH > window.innerHeight - 12 &&
      rect.top - menuH - 4 >= 12;
    const top = Math.max(8, openAbove ? rect.top - menuH - 4 : rect.bottom + 4);
    return { top, left };
  };

  const openCategoryActionMenu = (key: string, triggerEl: HTMLElement) => {
    const { top, left } = computeMenuCoords(triggerEl, 160, 92);
    setCategoryActionMenu(prev => (prev?.key === key ? null : { key, top, left }));
  };

  const startCatLongPress = (key: string, targetEl: HTMLElement) => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
    }
    longPressTriggeredRef.current = false;
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTriggeredRef.current = true;
      const { top, left } = computeMenuCoords(targetEl, 160, 92);
      setCategoryActionMenu({ key, top, left });
    }, 450);
  };

  const clearCatLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const activeCategoryName = isCombineActive
    ? `Combined: ${combinedCategoryNames.join(' + ')}`
    : activeCategory === 'all'
      ? 'All Advance Parties'
      : categoryTabs.find(c => c.key === activeCategory)?.name || 'Category';

  const activeCategoryShortName = isCombineActive
    ? 'Parties'
    : activeCategory === 'all'
      ? 'Parties'
      : categoryTabs.find(c => c.key === activeCategory)?.name || 'Parties';

  const openWhatsApp = (phoneStr: string, text: string) => {
    let clean = phoneStr.replace(/[^0-9]/g, '');
    if (clean.startsWith('0')) clean = '92' + clean.substring(1);
    const url = `https://wa.me/${clean}?text=${encodeURIComponent(text)}`;
    window.open(url, '_blank');
  };

  const saveReminderDateLocal = (partyId: string, dateVal: string) => {
    setPartyReminders(prev => {
      const next = { ...prev };
      if (dateVal) next[partyId] = dateVal;
      else delete next[partyId];
      try {
        localStorage.setItem(ADV_REMINDERS_KEY, JSON.stringify(next));
      } catch {
        // ignore storage error
      }
      return next;
    });
  };

  const handleOpenReminderModal = (party: AdvanceParty, liveBal: number) => {
    const seller = getExportSellerName(settings.factoryName);
    const statusText = liveBal >= 0 ? 'You will get' : 'You will give';
    const savedDate = partyReminders[party.id];
    const defaultMsg = `Dear ${party.name}, Reminder from ${seller}: Your current Advance Ledger balance is ${settings.currency} ${Math.abs(liveBal).toLocaleString()} (${statusText}).${savedDate ? ` Due Date: ${formatDDMMYYYY(savedDate)}.` : ''} Thank you!`;
    setReminderDateInput(savedDate || getTodayKarachiDate());
    setReminderMsgInput(defaultMsg);
    setIsReminderModalOpen(true);
  };

  const handleOpenSmsModal = (party: AdvanceParty, liveBal: number) => {
    const seller = getExportSellerName(settings.factoryName);
    const statusText = liveBal >= 0 ? 'receivable' : 'payable';
    const defaultMsg = `Dear ${party.name}, Reminder from ${seller}: Advance Ledger balance is ${settings.currency} ${Math.abs(liveBal).toLocaleString()} (${statusText}).`;
    setSmsMsgInput(defaultMsg);
    setIsSmsModalOpen(true);
  };

  return (
    <div className="space-y-1.5 lg:space-y-2.5 w-full min-w-0">
      {/* OFFLINE BLOCK BANNER */}
      {!isOnline && (
        <div className="rounded-none sm:rounded-xl border-2 border-rose-600 bg-rose-600 text-white px-3.5 py-2 shadow-sm flex flex-wrap items-center justify-between gap-2 print:hidden">
          <div className="flex items-center gap-2">
            <WifiOff className="w-4 h-4 shrink-0" />
            <span className="text-xs font-black tracking-wide uppercase">
              OFFLINE - Advance Entry Not Allowed
            </span>
          </div>
          <span className="px-2.5 py-0.5 rounded-md bg-white/20 text-[11px] font-black uppercase">
            Write Locked
          </span>
        </div>
      )}

      {/* V48: TOP WORKSPACE BAR (Row 1: Home + Local/Export/Advance + Sync/Actions) + SEPARATED PARTIES / BILLS ROW */}
      {!isListFullScreen && (
      <div className="space-y-1 print:hidden">
        <DragScrollDiv className="bg-white rounded-none sm:rounded-xl border-b sm:border border-slate-200 px-1.5 py-0.5 shadow-2xs flex flex-nowrap items-center justify-between gap-1 w-full min-w-0 overflow-x-auto">
          <div className="flex flex-nowrap items-center gap-1 shrink-0">
            {onBackToAllList ? (
              <button
                type="button"
                onClick={onBackToAllList}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-lg bg-slate-900 border border-slate-900 text-[11px] font-bold text-white hover:bg-slate-800 transition cursor-pointer whitespace-nowrap leading-tight"
              >
                <ArrowLeft className="w-3 h-3 shrink-0" />
                <span>All Parties List</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setSelectedPartyId(null);
                  onBackHome();
                }}
                title="Ledger Workspace Home"
                aria-label="Ledger Workspace Home"
                className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-slate-50 border border-slate-200 text-slate-700 hover:bg-blue-50 hover:text-blue-700 transition cursor-pointer shrink-0"
              >
                <Home className="w-3 h-3 shrink-0" />
              </button>
            )}
            <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5 gap-0.5 shrink-0">
              <button
                type="button"
                onClick={onSwitchLocal}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-slate-600 hover:text-slate-900 hover:bg-white text-[11px] font-bold transition cursor-pointer whitespace-nowrap leading-tight"
              >
                <Building2 className="w-3 h-3" />
                <span>Local</span>
              </button>
              <button
                type="button"
                onClick={onSwitchExport}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-slate-600 hover:text-slate-900 hover:bg-white text-[11px] font-bold transition cursor-pointer whitespace-nowrap leading-tight"
              >
                <Globe2 className="w-3 h-3" />
                <span>Export</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedPartyId(null);
                  setAdvanceMainTab('party');
                }}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-blue-600 text-white text-[11px] font-bold shadow-xs cursor-pointer whitespace-nowrap leading-tight"
              >
                <Coins className="w-3 h-3" />
                <span>Advance</span>
              </button>
            </div>
            {isOnline ? (
              <span className="hidden md:inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10.5px] font-bold whitespace-nowrap leading-tight">
                <ShieldCheck className="w-3 h-3" />
                <span>
                  Synced{advanceLedgerSyncedAt ? ` ${new Date(advanceLedgerSyncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}
                </span>
              </span>
            ) : (
              <span className="hidden md:inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-rose-50 border border-rose-300 text-rose-700 text-[10.5px] font-bold whitespace-nowrap leading-tight">
                <WifiOff className="w-3 h-3" />
                <span>Offline</span>
              </span>
            )}
            <button
              type="button"
              disabled={!isOnline || isSyncing}
              onClick={handleManualSync}
              className="hidden md:inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-white hover:bg-blue-50 border border-blue-200 text-[10.5px] font-bold text-blue-700 cursor-pointer disabled:opacity-50 whitespace-nowrap leading-tight"
              title="Sync Server"
            >
              <RefreshCw className={`w-3 h-3 ${isSyncing ? 'animate-spin' : ''}`} />
              <span>{isSyncing ? 'Syncing...' : 'Sync'}</span>
            </button>
            <button
              type="button"
              onClick={() => setIsAuditModalOpen(true)}
              className="hidden md:inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-blue-50 hover:bg-blue-100 border border-blue-200 text-[10.5px] font-bold text-blue-800 cursor-pointer whitespace-nowrap leading-tight"
            >
              <History className="w-3 h-3" />
              <span>Audit ({auditLogs.length})</span>
            </button>
          </div>

          <div className="hidden lg:flex flex-nowrap items-center gap-1 shrink-0">
            <button
              type="button"
              disabled={!isOnline}
              onClick={() => openEntryModal('advance_given', selectedParty?.id)}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold shadow-xs transition cursor-pointer whitespace-nowrap leading-tight disabled:opacity-50 ${YOU_GAVE_BTN_CLASS}`}
            >
              <ArrowUpRight className="w-3 h-3" />
              <span>Advance Given</span>
            </button>
            <button
              type="button"
              disabled={!isOnline}
              onClick={() => openEntryModal('advance_recovered', selectedParty?.id)}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold shadow-xs transition cursor-pointer whitespace-nowrap leading-tight disabled:opacity-50 ${YOU_GOT_BTN_CLASS}`}
            >
              <ArrowDownLeft className="w-3 h-3" />
              <span>Recovery</span>
            </button>
            <button
              type="button"
              onClick={() => setIsReportOptionsOpen(true)}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 transition cursor-pointer whitespace-nowrap leading-tight"
            >
              <Eye className="w-3 h-3" />
              <span>View Report</span>
            </button>
            <button
              type="button"
              onClick={() => setIsPdfOptionsModalOpen(true)}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-white hover:bg-blue-50 text-blue-800 border border-blue-300 shadow-xs transition cursor-pointer whitespace-nowrap leading-tight"
            >
              <FileText className="w-3 h-3" />
              <span>PDF</span>
            </button>
          </div>
        </DragScrollDiv>

        <div className="px-1.5 sm:px-0">
          <div className="grid grid-cols-2 gap-1 bg-white rounded-lg border border-slate-200 p-0.5 shadow-2xs">
            <button
              type="button"
              onClick={() => {
                setSelectedPartyId(null);
                setAdvanceMainTab('party');
              }}
              className={`py-1 px-1.5 rounded-md text-[10.5px] font-black tracking-wide uppercase transition cursor-pointer flex items-center justify-center gap-1 leading-tight ${
                advanceMainTab === 'party'
                  ? 'bg-blue-700 text-white shadow-xs'
                  : 'bg-blue-50 text-blue-800 border border-blue-200 hover:bg-blue-100'
              }`}
            >
              <span>PARTIES ({advanceParties.length})</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setAdvBillFilterPartyId('all');
                setSelectedPartyId(null);
                setAdvanceMainTab('bill');
              }}
              className={`py-1 px-1.5 rounded-md text-[10.5px] font-black tracking-wide uppercase transition cursor-pointer flex items-center justify-center gap-1 leading-tight ${
                advanceMainTab === 'bill'
                  ? 'bg-blue-700 text-white shadow-xs'
                  : 'bg-blue-50 text-blue-800 border border-blue-200 hover:bg-blue-100'
              }`}
            >
              <FileText className="w-3 h-3" />
              <span>BILLS ({genuineAdvanceBills.length})</span>
            </button>
          </div>
        </div>
      </div>
      )}

      {/* =====================================================================
          V42: ADVANCE OLD BILLS LIST (Opened First on BILL Click) OR PARTIES VIEW
          ===================================================================== */}
      {advanceMainTab === 'bill' ? (
        <div className="bg-white rounded-none sm:rounded-2xl border-0 sm:border border-slate-200 shadow-xs overflow-hidden flex flex-col w-full min-w-0">
          <div className="px-4 py-3 bg-blue-700 text-white flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => setAdvanceMainTab('party')}
                className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer shrink-0"
                title="Back to Parties"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-black tracking-tight truncate">
                  Advance Old Bills ({filteredAdvanceBills.length})
                </h3>
                <p className="text-[11px] text-blue-100 truncate">
                  Newest first &bull; Click any bill to view complete detail
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() =>
                  setAdvAllPicsModal({
                    partyId: advBillFilterPartyId !== 'all' ? advBillFilterPartyId : null
                  })
                }
                className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 text-white text-xs font-black cursor-pointer whitespace-nowrap"
              >
                <ImageIcon className="w-3.5 h-3.5" />
                <span>ALL PICS ({allAdvancePicsCount})</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  downloadAdvanceBillsListPdf({
                    entries: filteredAdvanceBills,
                    partyBalanceById,
                    settings,
                    titleLabel:
                      advBillFilterPartyId !== 'all'
                        ? advanceParties.find(p => p.id === advBillFilterPartyId)?.name || 'PARTY BILLS'
                        : 'ADVANCE OLD BILLS'
                  });
                  showToast('Opened Advance Bills PDF');
                }}
                className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>PDF</span>
              </button>
              <button
                type="button"
                disabled={!isOnline}
                onClick={() =>
                  openAdvBillModal(
                    advBillFilterPartyId !== 'all' ? advBillFilterPartyId : undefined
                  )
                }
                className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-white text-blue-800 hover:bg-blue-50 text-xs font-black tracking-wide shadow-xs cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5 stroke-[2.75]" />
                <span>CREATE NEW BILL</span>
              </button>
            </div>
          </div>

          <div className="p-3.5 sm:p-4 border-b border-slate-200 grid grid-cols-1 sm:grid-cols-4 gap-2.5 bg-slate-50/70">
            <div className="relative sm:col-span-2">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Search bill no, party, detail, date..."
                value={advBillSearch}
                onChange={e => setAdvBillSearch(e.target.value)}
                className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-300 bg-white focus:border-blue-500 focus:outline-none"
              />
            </div>
            <div>
              <select
                value={advBillFilterPartyId}
                onChange={e => setAdvBillFilterPartyId(e.target.value)}
                className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-300 bg-white font-semibold"
              >
                <option value="all">All Advance Parties</option>
                {advanceParties.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <select
                value={advBillFilterStatus}
                onChange={e => setAdvBillFilterStatus(e.target.value as 'all' | 'paid' | 'unpaid')}
                className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-300 bg-white font-semibold"
              >
                <option value="all">All Status ({genuineAdvanceBills.length})</option>
                <option value="unpaid">UNPAID / Pending</option>
                <option value="paid">PAID / Settled</option>
              </select>
            </div>
          </div>

          {/* Mobile Old Bills Cards */}
          <div className="md:hidden divide-y divide-slate-100">
            {filteredAdvanceBills.length === 0 ? (
              <div className="py-12 px-4 text-center text-slate-400 text-xs">
                No advance bills found.
              </div>
            ) : (
              filteredAdvanceBills.map(entry => {
                const amt = Number(entry.amount) || 0;
                const refLabel = entry.refNo || entry.billNo || entry.linkedBillNo || entry.id.slice(-4).toUpperCase();
                const partyName =
                  entry.partyName ||
                  advanceParties.find(p => p.id === entry.partyId)?.name ||
                  'Advance Party';
                const pBal = partyBalanceById.get(entry.partyId) ?? 0;
                const isPaid = amt < 0 || Math.abs(pBal) < 0.005;
                const dateLabel = formatMobileKhataEntryDate(entry.date || entry.createdAt);
                return (
                  <div
                    key={`mob-adv-bill-${entry.id}`}
                    onClick={() => setSelectedAdvBillDetail(entry)}
                    className="px-3.5 py-3 bg-white active:bg-blue-50/70 flex items-center justify-between gap-2.5 cursor-pointer"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-mono font-black text-sm text-blue-700 inline-flex items-center gap-1">
                          <span>Bill No. {stripHashes(refLabel)}</span>
                          <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 text-[9px] font-black uppercase">
                            Advance
                          </span>
                          {(entry.attachments?.length || 0) > 0 && <Paperclip className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-black uppercase ${
                            isPaid
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-rose-100 text-rose-800'
                          }`}
                        >
                          {amt < 0 ? 'PAID / REC' : isPaid ? 'PAID' : 'UNPAID'}
                        </span>
                      </div>
                      <div className="font-bold text-slate-900 text-sm truncate mt-0.5">
                        {partyName}
                      </div>
                      <div className="text-[11px] font-semibold text-slate-500 truncate mt-0.5">
                        {dateLabel} &bull; {sanitizeLedgerText(entry.detail || entry.note || '-', 'Advance')}
                      </div>
                    </div>
                    <div className="text-right shrink-0 whitespace-nowrap">
                      <div
                        className={`font-mono font-black text-sm tabular-nums whitespace-nowrap ${
                          amt >= 0 ? 'text-[#DC2626]' : 'text-[#16A34A]'
                        }`}
                      >
                        {formatCurrency(Math.abs(amt), settings.currency)}
                      </div>
                      <div className="text-[10px] font-bold text-blue-600 mt-0.5">View Detail &rarr;</div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Desktop Old Bills Table */}
          <DragScrollDiv className="hidden md:block overflow-x-auto touch-pan-x">
            <table className="w-full min-w-[680px] text-left border-collapse text-xs">
              <thead>
                <tr className="bg-blue-50 border-b border-blue-200 text-[11px] font-black uppercase tracking-wide text-blue-900">
                  <th className="px-3.5 py-2.5 whitespace-nowrap">Bill No.</th>
                  <th className="px-3.5 py-2.5 whitespace-nowrap">Date</th>
                  <th className="px-3.5 py-2.5">Party Name</th>
                  <th className="px-3.5 py-2.5">Detail</th>
                  <th className="px-3.5 py-2.5 text-right whitespace-nowrap">Total Amount</th>
                  <th className="px-3.5 py-2.5 text-center whitespace-nowrap">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredAdvanceBills.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-12 text-center text-slate-400">
                      No advance bills found.
                    </td>
                  </tr>
                ) : (
                  filteredAdvanceBills.map(entry => {
                    const amt = Number(entry.amount) || 0;
                    const refLabel = entry.refNo || entry.billNo || entry.linkedBillNo || entry.id.slice(-4).toUpperCase();
                    const partyName =
                      entry.partyName ||
                      advanceParties.find(p => p.id === entry.partyId)?.name ||
                      'Advance Party';
                    const pBal = partyBalanceById.get(entry.partyId) ?? 0;
                    const isPaid = amt < 0 || Math.abs(pBal) < 0.005;
                    const dateLabel = formatMobileKhataEntryDate(entry.date || entry.createdAt);
                    return (
                      <tr
                        key={`desk-adv-bill-${entry.id}`}
                        onClick={() => setSelectedAdvBillDetail(entry)}
                        className="bg-white hover:bg-blue-50/50 cursor-pointer transition"
                      >
                        <td className="px-3.5 py-2.5 font-mono font-black text-blue-700 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1">
                            <span>Bill No. {stripHashes(refLabel)}</span>
                            <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 text-[9px] font-black uppercase">
                              Advance
                            </span>
                            {(entry.attachments?.length || 0) > 0 && <Paperclip className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
                          </span>
                        </td>
                        <td className="px-3.5 py-2.5 font-semibold text-slate-600 whitespace-nowrap">
                          {dateLabel}
                        </td>
                        <td className="px-3.5 py-2.5 font-bold text-slate-900">
                          {partyName}
                        </td>
                        <td className="px-3.5 py-2.5 text-slate-600 max-w-[260px] truncate">
                          {sanitizeLedgerText(entry.detail || entry.note || '-', 'Advance')}
                        </td>
                        <td
                          className={`px-3.5 py-2.5 text-right font-mono font-black tabular-nums whitespace-nowrap ${
                            amt >= 0 ? 'text-[#DC2626]' : 'text-[#16A34A]'
                          }`}
                        >
                          {formatCurrency(Math.abs(amt), settings.currency)}
                        </td>
                        <td className="px-3.5 py-2.5 text-center whitespace-nowrap">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded-md text-[10px] font-black uppercase ${
                              isPaid
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-rose-100 text-rose-800'
                            }`}
                          >
                            {amt < 0 ? 'PAID / RECOVERED' : isPaid ? 'PAID' : 'UNPAID'}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </DragScrollDiv>
        </div>
      ) : (
      <div className="flex flex-col lg:flex-row gap-3 items-stretch w-full min-w-0">
        {/* FIRST SCREEN (Full-screen on Mobile, Left Split List on Desktop): ADVANCE PARTIES NAMES LIST */}
        <div className={`bg-white rounded-none sm:rounded-2xl border-0 sm:border border-slate-200 shadow-xs overflow-visible lg:overflow-hidden flex-col w-full min-w-0 print:hidden ${
          selectedParty && selectedPartyStats && !isListFullScreen ? 'hidden lg:flex lg:w-[340px] xl:w-[380px] lg:flex-none shrink-0' : 'flex flex-1'
        } ${
          isListFullScreen
            ? 'lg:h-[calc(100dvh-2.5rem)]'
            : 'lg:h-[calc(100dvh-9.5rem)]'
        }`}>
          {/* 1. Compact Blue App Header: [ < ] Party + Advance Pill + [ + PARTY ] */}
          <div className="bg-blue-700 text-white px-2 py-1 shrink-0 flex items-center justify-between gap-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <button
                type="button"
                onClick={e => {
                  e.stopPropagation();
                  if (isListFullScreen) {
                    setIsListFullScreen(false);
                  } else if (onBackToAllList) {
                    onBackToAllList();
                  } else {
                    setSelectedPartyId(null);
                    onBackHome();
                  }
                }}
                className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer shrink-0 transition"
                title="Back to Ledger Home"
                aria-label="Back to Ledger Home"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
              </button>
              <div className="flex items-center gap-1.5 min-w-0">
                <h3 className="text-[15px] lg:text-[18px] font-bold tracking-tight truncate">
                  Party
                </h3>
                <span className="px-1.5 py-0.5 rounded-full bg-white/20 text-[9.5px] font-bold text-white whitespace-nowrap">
                  Advance
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {canDeleteRecords && (
                <button
                  type="button"
                  onClick={() => {
                    if (isAdvanceDeleteMode) {
                      setIsAdvanceDeleteMode(false);
                      setSelectedAdvancePartyIds([]);
                    } else {
                      setIsAdvanceDeleteMode(true);
                      setSelectedAdvancePartyIds([]);
                    }
                  }}
                  title={isAdvanceDeleteMode ? 'Cancel Delete Mode' : 'Delete Parties'}
                  aria-label={isAdvanceDeleteMode ? 'Cancel Delete Mode' : 'Delete Parties'}
                  className={`inline-flex items-center justify-center w-6 h-6 rounded-md border text-white cursor-pointer shrink-0 transition ${
                    isAdvanceDeleteMode
                      ? 'bg-rose-500 hover:bg-rose-600 border-rose-300'
                      : 'bg-white/15 hover:bg-rose-500/80 border-white/25'
                  }`}
                >
                  {isAdvanceDeleteMode ? (
                    <X className="w-3 h-3" />
                  ) : (
                    <Trash2 className="w-3 h-3" />
                  )}
                </button>
              )}
              {onOpenAllTransactions && (
                <button
                  type="button"
                  onClick={onOpenAllTransactions}
                  title="All Transactions (Combined Statement)"
                  className="inline-flex items-center gap-1 h-6 px-1.5 rounded-md bg-white/15 hover:bg-white/25 border border-white/25 text-white text-[10px] font-black cursor-pointer whitespace-nowrap transition"
                >
                  <History className="w-3 h-3" />
                  <span className="hidden sm:inline">All Transactions</span>
                  <span className="sm:hidden">All Tx</span>
                </button>
              )}
              <button
                type="button"
                disabled={!isOnline}
                onClick={() => openAddPartyModal()}
                title="New Party"
                aria-label="New Party"
                className="inline-flex items-center gap-0.5 h-6 px-1.5 rounded-md bg-white text-blue-800 hover:bg-blue-50 text-[10px] font-black tracking-wide cursor-pointer whitespace-nowrap shadow-xs transition disabled:opacity-50"
              >
                <Plus className="w-2.5 h-2.5 stroke-[2.75]" />
                <span>PARTY</span>
              </button>
            </div>
          </div>

          {/* 2. Clean White Category Tabs Strip (Matches Export Ledger) */}
          <div
            onScroll={() => {
              if (categoryActionMenu) setCategoryActionMenu(null);
            }}
            className="bg-white border-b border-slate-200 px-1.5 flex items-center gap-0.5 overflow-x-auto no-scrollbar shrink-0"
          >
            {categoryTabs.map(cat => {
              const isActive = !isCombineActive && activeCategory === cat.key;
              return (
                <div
                  key={cat.key}
                  onPointerDown={e => startCatLongPress(cat.key, e.currentTarget)}
                  onPointerUp={clearCatLongPress}
                  onPointerLeave={clearCatLongPress}
                  onPointerCancel={clearCatLongPress}
                  className={`group relative inline-flex items-center gap-0.5 px-1.5 py-1 text-[11px] font-bold transition shrink-0 border-b-[2px] ${
                    isActive
                      ? 'border-blue-700 text-blue-700 bg-blue-50/35 font-black'
                      : 'border-transparent text-slate-600 hover:text-blue-700 hover:bg-slate-50'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (longPressTriggeredRef.current) {
                        longPressTriggeredRef.current = false;
                        return;
                      }
                      setCombinedCategoryKeys(null);
                      setActiveCategory(cat.key);
                    }}
                    className="inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <span className={`w-2 h-2 rounded-full shrink-0 ${cat.colorDotClass || 'bg-slate-400'}`} />
                    <span>{cat.name}</span>
                    <span className={`text-[10.5px] font-mono ${isActive ? 'text-blue-700' : 'text-slate-400'}`}>
                      ({categoryCounts[cat.key] || 0})
                    </span>
                  </button>
                  <button
                    type="button"
                    onPointerDown={e => e.stopPropagation()}
                    onClick={e => {
                      e.stopPropagation();
                      openCategoryActionMenu(cat.key, e.currentTarget);
                    }}
                    title={`Options for ${cat.name}`}
                    aria-label={`Options for ${cat.name}`}
                    className={`p-0.5 rounded cursor-pointer ${
                      isActive ? 'hover:bg-blue-100 text-blue-700' : 'hover:bg-slate-200 text-slate-400 hover:text-slate-700'
                    }`}
                  >
                    <MoreVertical className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}

            <button
              type="button"
              onClick={() => {
                setCombinedCategoryKeys(null);
                setActiveCategory('all');
              }}
              className={`px-2 py-1 text-[11px] font-bold transition cursor-pointer whitespace-nowrap shrink-0 border-b-[2px] ${
                !isCombineActive && activeCategory === 'all'
                  ? 'border-blue-700 text-blue-700 bg-blue-50/35 font-black'
                  : 'border-transparent text-slate-600 hover:text-blue-700 hover:bg-slate-50'
              }`}
            >
              All ({categoryCounts.all || 0})
            </button>

            <button
              type="button"
              onClick={handleOpenAddCategory}
              title="Add Category"
              aria-label="Add Category"
              className="inline-flex items-center justify-center w-6 h-6 ml-1 rounded-lg bg-slate-100 hover:bg-blue-50 text-blue-700 cursor-pointer shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setIsCombinedEntriesOpen(true)}
              title="Combine Entries"
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 ml-1 rounded-lg text-[10.5px] font-bold cursor-pointer whitespace-nowrap shrink-0 transition border ${
                isCombineActive
                  ? 'bg-blue-600 text-white border-blue-600'
                  : 'bg-white hover:bg-blue-50 border-slate-200 text-blue-700'
              }`}
            >
              <Layers className="w-3 h-3" />
              <span>Combine</span>
            </button>
          </div>

          {isCombineActive && (
            <div className="bg-white px-2 py-1 border-b border-slate-200 shrink-0">
              <div className="rounded-lg bg-blue-50 border border-blue-200 px-2.5 py-1 flex items-center justify-between gap-2 text-xs">
                <span className="font-bold text-blue-700 truncate">
                  Combined: {combinedCategoryNames.join(' + ')} ({filteredPartyRows.length})
                </span>
                <button
                  type="button"
                  onClick={() => setCombinedCategoryKeys(null)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white hover:bg-rose-50 text-xs font-bold text-blue-800 hover:text-rose-700 cursor-pointer shrink-0"
                >
                  <X className="w-3 h-3" />
                  <span>Clear</span>
                </button>
              </div>
            </div>
          )}

          {/* 4. Search Bar + Filter + View Report + PDF */}
          <div className="bg-white px-2 py-1 border-b border-slate-200 shrink-0">
            <div className="flex items-center gap-1">
              <div className="relative flex-1 min-w-0">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder={`Search ${filteredPartyRows.length} ${activeCategoryShortName}...`}
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  className="w-full pl-7 pr-6 py-1 text-[12px] rounded-lg border border-slate-300 bg-slate-50/70 focus:bg-white focus:border-blue-600 focus:outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="relative shrink-0" onClick={e => e.stopPropagation()}>
                <button
                  type="button"
                  onClick={() => setIsFilterMenuOpen(prev => !prev)}
                  title="Filter Parties"
                  aria-label="Filter Parties"
                  className={`inline-flex items-center justify-center gap-1 h-7 px-1.5 rounded-lg border text-[10.5px] font-bold cursor-pointer transition ${
                    balanceFilter !== 'all'
                      ? 'bg-blue-700 text-white border-blue-700'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Filter</span>
                </button>
                {isFilterMenuOpen && (
                  <div className="absolute right-0 top-full mt-1.5 w-44 rounded-xl border border-slate-200 bg-white shadow-xl py-1 z-40">
                    {(
                      [
                        { id: 'all', label: 'All Parties' },
                        { id: 'get', label: 'You Will Get' },
                        { id: 'give', label: 'You Will Give' },
                        { id: 'settled', label: 'Settled (0)' }
                      ] as const
                    ).map(opt => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setBalanceFilter(opt.id);
                          setIsFilterMenuOpen(false);
                        }}
                        className={`w-full px-3 py-2 text-left text-xs font-bold cursor-pointer flex items-center justify-between ${
                          balanceFilter === opt.id
                            ? 'bg-blue-50 text-blue-700'
                            : 'text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span>{opt.label}</span>
                        {balanceFilter === opt.id && <CheckCircle2 className="w-3.5 h-3.5 text-blue-700" />}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => setIsReportOptionsOpen(true)}
                title="View Report (With / Without Zero)"
                aria-label="View Report"
                className="inline-flex items-center justify-center gap-1 h-7 px-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-800 text-[10.5px] font-extrabold cursor-pointer shrink-0 transition"
              >
                <Eye className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Report</span>
              </button>

              <button
                type="button"
                onClick={() => setIsPdfOptionsModalOpen(true)}
                title="Download PDF (With / Without Zero)"
                aria-label="PDF"
                className="inline-flex items-center justify-center gap-1 h-7 px-1.5 rounded-lg border border-blue-300 bg-white hover:bg-blue-50 text-blue-800 text-[10.5px] font-extrabold cursor-pointer shrink-0 transition"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>PDF</span>
              </button>
            </div>
          </div>

          {/* Category-Scoped You Will Get / You Will Give Summary Strip */}
          <button
            type="button"
            onClick={() => {
              if (onOpenAllTransactions) onOpenAllTransactions();
              else setIsCombinedEntriesOpen(true);
            }}
            className="w-full bg-slate-50/90 hover:bg-blue-50/60 border-b border-slate-200 px-2 py-0.5 flex items-center justify-between gap-2 text-left cursor-pointer shrink-0 transition"
          >
            <div className="grid grid-cols-2 gap-1.5 flex-1 min-w-0">
              <div className="min-w-0">
                <span className="text-[8.5px] lg:text-[9px] leading-tight font-extrabold uppercase text-[#DC2626] block">You Will Get</span>
                <span className="text-[11.5px] lg:text-[12.5px] leading-tight font-black font-mono tabular-nums text-[#DC2626] whitespace-nowrap truncate block">
                  {formatCurrency(advanceCategoryStats.totalWillGet, settings.currency)}
                </span>
              </div>
              <div className="min-w-0 border-l border-slate-200 pl-1.5">
                <span className="text-[8.5px] lg:text-[9px] leading-tight font-extrabold uppercase text-[#16A34A] block">You Will Give</span>
                <span className="text-[11.5px] lg:text-[12.5px] leading-tight font-black font-mono tabular-nums text-[#16A34A] whitespace-nowrap truncate block">
                  {formatCurrency(advanceCategoryStats.totalWillGive, settings.currency)}
                </span>
              </div>
            </div>
            <span className="inline-flex items-center gap-0.5 text-[10px] font-black text-blue-700 shrink-0">
              <span>All Tx</span>
              <ChevronRight className="w-3 h-3" />
            </span>
          </button>

          {isAdvanceDeleteMode && canDeleteRecords && (() => {
            const allIds = filteredPartyRows.map(r => r.party.id);
            const activeSelected = selectedAdvancePartyIds.filter(id => allIds.includes(id));
            return (
              <div className="px-2.5 py-1.5 border-b border-rose-200 bg-rose-50/70 shrink-0 flex flex-wrap items-center justify-between gap-2">
                <div className="flex-1 min-w-0">
                  {allIds.length > 0 ? (
                    <BulkDeleteBar
                      selectedCount={activeSelected.length}
                      totalCount={allIds.length}
                      itemLabel="parties"
                      onToggleSelectAll={() =>
                        setSelectedAdvancePartyIds(
                          activeSelected.length === allIds.length && allIds.length > 0 ? [] : allIds
                        )
                      }
                      onClearSelection={() => setSelectedAdvancePartyIds([])}
                      onDeleteSelected={() => setIsBulkAdvancePartyDeleteOpen(true)}
                    />
                  ) : (
                    <span className="text-xs font-bold text-slate-600">No parties to select</span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setIsAdvanceDeleteMode(false);
                    setSelectedAdvancePartyIds([]);
                  }}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 px-3 py-1.5 text-xs font-black text-slate-700 cursor-pointer shrink-0 transition"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Cancel</span>
                </button>
              </div>
            );
          })()}

          {/* 5. Party List (single page scroll on mobile; split scroll on desktop) */}
          <div
            onScroll={e => {
              if (partyActionMenu) setPartyActionMenu(null);
              lazyAdvParties.onScroll(e);
            }}
            className="erp-scroll-list pb-24 lg:pb-0 lg:flex-1 lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain lg:touch-pan-y bg-white"
          >
            {filteredPartyRows.length === 0 ? (
              <div className="py-14 px-4 text-center text-slate-400 text-[14px]">
                <Coins className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                <p>No parties found in this section.</p>
                <button
                  type="button"
                  disabled={!isOnline}
                  onClick={e => {
                    e.stopPropagation();
                    openAddPartyModal();
                  }}
                  title="New Party"
                  aria-label="New Party"
                  className="mt-3 inline-flex items-center justify-center w-10 h-10 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredPartyRows.slice(0, lazyAdvParties.visibleCount).map((row, idx) => {
                  const isSelectedRow = selectedParty?.id === row.party.id;
                  const isCheckedForDelete = selectedAdvancePartyIds.includes(row.party.id);
                  const balClean = Math.abs(row.balance) < 0.005 ? 0 : row.balance;
                  const balSpec = getBalanceColor(balClean);
                  const openPartyDetail = () => {
                    if (isAdvanceDeleteMode) {
                      setSelectedAdvancePartyIds(prev =>
                        prev.includes(row.party.id)
                          ? prev.filter(id => id !== row.party.id)
                          : [...prev, row.party.id]
                      );
                      return;
                    }
                    setSelectedPartyId(row.party.id);
                    setAdvPartySubTab('entries');
                    setShowPanelEntries(true);
                    setIsListFullScreen(false);
                    setKhataSearch('');
                    setMobileSearchOpen(false);
                  };

                  return (
                    <div
                      key={row.party.id}
                      onClick={openPartyDetail}
                      className={`px-3 sm:px-4 py-3 transition cursor-pointer flex items-center justify-between gap-2 ${
                        isAdvanceDeleteMode && isCheckedForDelete
                          ? 'bg-rose-50/80 ring-1 ring-inset ring-rose-200'
                          : isSelectedRow
                            ? 'bg-blue-100/80 border-l-4 border-l-blue-700 ring-1 ring-inset ring-blue-300'
                            : 'bg-white hover:bg-blue-50/40 active:bg-blue-50'
                      }`}
                    >
                      <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
                        {isAdvanceDeleteMode ? (
                          <input
                            type="checkbox"
                            checked={isCheckedForDelete}
                            onChange={e => {
                              e.stopPropagation();
                              setSelectedAdvancePartyIds(prev =>
                                prev.includes(row.party.id)
                                  ? prev.filter(id => id !== row.party.id)
                                  : [...prev, row.party.id]
                              );
                            }}
                            onClick={e => e.stopPropagation()}
                            className="h-4 w-4 rounded border-slate-300 text-rose-600 focus:ring-rose-500 cursor-pointer shrink-0"
                            aria-label={`Select party ${row.party.name}`}
                          />
                        ) : (
                          <span className="min-w-[20px] sm:min-w-[24px] text-center text-[11px] sm:text-[12px] font-bold font-mono tabular-nums text-slate-400 shrink-0">
                            {idx + 1}
                          </span>
                        )}
                        <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-full border bg-blue-50 text-blue-700 border-blue-200 flex items-center justify-center text-[13px] sm:text-[14px] font-black shrink-0">
                          {getMonogram(row.party.name)}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="font-bold text-[14.5px] sm:text-[15.5px] text-slate-900 truncate leading-snug">
                              {row.party.name}
                            </span>
                            {row.party.linkedTargetName && (
                              <span className="hidden sm:inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[10px] font-bold text-emerald-700 shrink-0">
                                <Link2 className="w-2.5 h-2.5" />
                                <span className="truncate max-w-[80px]">{row.party.linkedTargetName}</span>
                              </span>
                            )}
                          </div>
                          <div className="text-[11.5px] font-medium text-slate-500 truncate mt-0.5">
                            {row.categoryLabel}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <div className="text-right shrink-0">
                          <div className={`text-[13.5px] sm:text-[15px] font-black font-mono tabular-nums leading-tight whitespace-nowrap ${balSpec.textClass}`}>
                            {formatCurrency(Math.abs(balClean), settings.currency)}
                          </div>
                          <div className={`text-[10.5px] font-bold leading-tight whitespace-nowrap mt-0.5 ${balSpec.textClass}`}>
                            {balClean > 0 ? 'You Will Get' : balClean < 0 ? 'You Will Give' : 'Settled'}
                          </div>
                        </div>
                        <div className="shrink-0" onClick={e => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={e => {
                              e.stopPropagation();
                              const rect = e.currentTarget.getBoundingClientRect();
                              const menuW = 152;
                              const menuH = 92;
                              const left = Math.max(8, Math.min(window.innerWidth - menuW - 8, rect.right - menuW));
                              const openAbove =
                                rect.bottom + 4 + menuH > window.innerHeight - 12 &&
                                rect.top - menuH - 4 >= 12;
                              const top = openAbove ? rect.top - menuH - 4 : rect.bottom + 4;
                              setPartyActionMenu(prev =>
                                prev?.party.id === row.party.id ? null : { party: row.party, top, left }
                              );
                            }}
                            title={`Options for ${row.party.name}`}
                            aria-label={`Options for ${row.party.name}`}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-blue-700 hover:bg-blue-100/70 transition cursor-pointer"
                          >
                            <MoreVertical className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
                <LazyLoadFooter
                  visibleCount={lazyAdvParties.visibleCount}
                  totalCount={filteredPartyRows.length}
                  hasMore={lazyAdvParties.hasMore}
                  onLoadMore={lazyAdvParties.loadMore}
                  label="parties"
                />
              </div>
            )}
          </div>
        </div>

        {/* RIGHT SIDE (62% Expand on Desktop, V38 White-App Full-Screen on Mobile): ADVANCE PARTY DETAIL */}
        {selectedParty && selectedPartyStats && !isListFullScreen && (() => {
          const partyColor = getBalanceColor(selectedPartyStats.balance);
          const handleBackFromParty = () => {
            setMobileSearchOpen(false);
            setIsDetailFullScreen(false);
            if (onBackToAllList) {
              onBackToAllList();
            } else {
              setSelectedPartyId(null);
            }
          };

          return (
            <>
              {/* MOBILE ONLY (V38/V40): Full-Screen White-App Advance Party Detail */}
              <div className={isDetailFullScreen ? 'hidden' : 'lg:hidden fixed inset-0 z-[45] bg-white flex flex-col overflow-hidden print:hidden'}>
                {/* 1. Top Blue Header: [ < ] + Centered Bold Party Name + [ Expand ] [ BILL ] [ + PARTY ] */}
                <div className="px-3 py-2.5 bg-blue-700 text-white grid grid-cols-[auto_1fr_auto] items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleBackFromParty}
                    className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer shrink-0"
                    title="Back"
                    aria-label="Back"
                  >
                    <ArrowLeft className="w-5 h-5" />
                  </button>
                  <h2 className="text-[16px] font-black text-white text-center truncate px-1">
                    {selectedParty.name}
                  </h2>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => setIsDetailFullScreen(true)}
                      title="Full Screen Ledger"
                      aria-label="Full Screen Ledger"
                      className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 text-white cursor-pointer"
                    >
                      <Maximize2 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAdvBillFilterPartyId('all');
                        setSelectedPartyId(null);
                        setIsListFullScreen(false);
                        setIsDetailFullScreen(false);
                        setAdvanceMainTab('bill');
                      }}
                      title="Old Bills List"
                      aria-label="Bill"
                      className="h-8 px-2 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 text-white inline-flex items-center gap-1 text-[11px] font-black cursor-pointer whitespace-nowrap"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>BILL</span>
                    </button>
                    <button
                      type="button"
                      disabled={!isOnline}
                      onClick={() => openAddPartyModal()}
                      title="New Party"
                      aria-label="New Party"
                      className="h-8 px-2 rounded-lg bg-white text-blue-800 hover:bg-blue-50 inline-flex items-center gap-1 text-[11px] font-black cursor-pointer whitespace-nowrap shadow-xs disabled:opacity-50"
                    >
                      <Plus className="w-3.5 h-3.5 stroke-[2.75]" />
                      <span>PARTY</span>
                    </button>
                  </div>
                </div>

                {/* 2. Prominent Centered Total Balance + YOU WILL GET / YOU WILL GIVE */}
                <div className={`px-4 py-3 border-b flex flex-col items-center justify-center text-center shrink-0 ${partyColor.boxClass}`}>
                  <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-600">
                    TOTAL BALANCE
                  </span>
                  <span className={`text-[24px] font-black font-mono tabular-nums whitespace-nowrap leading-tight mt-0.5 ${partyColor.textClass}`}>
                    {formatCurrency(Math.abs(selectedPartyStats.balance), settings.currency)}
                  </span>
                  <span className={`text-[11px] font-black uppercase tracking-wide mt-0.5 ${partyColor.textClass}`}>
                    {selectedPartyStats.balance > 0 ? 'YOU WILL GET' : selectedPartyStats.balance < 0 ? 'YOU WILL GIVE' : 'SETTLED'}
                  </span>
                </div>

                {/* 3. 5 Action Options in 1 Line: Report | PDF | Reminder | SMS | Search */}
                <div className="grid grid-cols-5 bg-white border-b border-slate-200 shrink-0">
                  <button
                    type="button"
                    onClick={() => setIsFullScreenOpen(true)}
                    className="py-2.5 px-1 flex flex-col items-center justify-center gap-1 text-blue-700 hover:bg-blue-50/60 active:bg-blue-50 cursor-pointer border-r border-slate-100"
                  >
                    <Eye className="w-4 h-4" />
                    <span className="text-[10.5px] font-bold text-slate-700">Report</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      downloadAdvancePartyKhataPdf({
                        party: selectedParty,
                        categoryLabel: getAdvanceCategoryLabel(selectedParty.category, advanceCustomCategories, settings.ledgerCategoryMeta),
                        stats: selectedPartyStats,
                        rows: buildAdvancePartyKhataRows(
                          selectedParty.id,
                          advanceEntries,
                          selectedParty.openingBalance,
                          selectedParty.createdAt,
                          selectedParty.note
                        ),
                        settings
                      });
                      showToast('Opened Party Ledger PDF');
                    }}
                    className="py-2.5 px-1 flex flex-col items-center justify-center gap-1 text-blue-700 hover:bg-blue-50/60 active:bg-blue-50 cursor-pointer border-r border-slate-100"
                  >
                    <FileText className="w-4 h-4" />
                    <span className="text-[10.5px] font-bold text-slate-700">PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenReminderModal(selectedParty, selectedPartyStats.balance)}
                    className="py-2.5 px-1 flex flex-col items-center justify-center gap-1 text-blue-700 hover:bg-blue-50/60 active:bg-blue-50 cursor-pointer border-r border-slate-100"
                  >
                    <Bell className="w-4 h-4" />
                    <span className="text-[10.5px] font-bold text-slate-700">Reminder</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenSmsModal(selectedParty, selectedPartyStats.balance)}
                    className="py-2.5 px-1 flex flex-col items-center justify-center gap-1 text-blue-700 hover:bg-blue-50/60 active:bg-blue-50 cursor-pointer border-r border-slate-100"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span className="text-[10.5px] font-bold text-slate-700">SMS</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMobileSearchOpen(v => !v)}
                    className={`py-2.5 px-1 flex flex-col items-center justify-center gap-1 cursor-pointer transition ${
                      mobileSearchOpen || khataSearch.trim()
                        ? 'bg-blue-50 text-blue-800'
                        : 'text-blue-700 hover:bg-blue-50/60'
                    }`}
                  >
                    <Search className="w-4 h-4" />
                    <span className="text-[10.5px] font-bold text-slate-700">Search</span>
                  </button>
                </div>

                {/* Sub-Tabs: Entries (M) | ALL BILLS (N) | ALL PICS (P) | + Create Bill */}
                <div className="px-2.5 py-1.5 bg-slate-50 border-b border-slate-200 flex items-center gap-1 overflow-x-auto shrink-0">
                  <button
                    type="button"
                    onClick={() => setAdvPartySubTab('entries')}
                    className={`flex-1 min-w-fit px-2 py-1.5 rounded-lg text-[11px] font-black transition cursor-pointer whitespace-nowrap ${
                      advPartySubTab === 'entries'
                        ? 'bg-blue-700 text-white shadow-2xs'
                        : 'bg-white text-slate-600 border border-slate-200'
                    }`}
                  >
                    Entries ({selectedPartyKhataRows.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setAdvPartySubTab('bills')}
                    className={`flex-1 min-w-fit px-2 py-1.5 rounded-lg text-[11px] font-black transition cursor-pointer whitespace-nowrap ${
                      advPartySubTab === 'bills'
                        ? 'bg-blue-700 text-white shadow-2xs'
                        : 'bg-white text-blue-700 border border-blue-200'
                    }`}
                  >
                    ALL BILLS ({selectedPartyAdvanceEntries.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setAdvAllPicsModal({ partyId: selectedParty.id })}
                    className="min-w-fit px-2 py-1.5 rounded-lg text-[11px] font-black bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 inline-flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    <ImageIcon className="w-3 h-3" />
                    <span>ALL PICS ({selectedPartyPicsCount})</span>
                  </button>
                  <button
                    type="button"
                    disabled={!isOnline}
                    onClick={() => openAdvBillModal(selectedParty.id)}
                    className="py-1.5 px-2.5 rounded-lg text-[11px] font-black bg-emerald-600 hover:bg-emerald-700 text-white shadow-2xs inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50 shrink-0 whitespace-nowrap"
                  >
                    <Plus className="w-3 h-3 stroke-[2.75]" />
                    <span>Create Bill</span>
                  </button>
                </div>

                {(mobileSearchOpen || khataSearch.trim()) && (
                  <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center gap-2 shrink-0">
                    <div className="relative flex-1 min-w-0">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        placeholder="Search detail, ref no, date..."
                        value={khataSearch}
                        onChange={e => setKhataSearch(e.target.value)}
                        autoFocus={mobileSearchOpen}
                        className="w-full pl-8 pr-7 py-1.5 text-[12.5px] rounded-lg border border-slate-300 bg-white focus:border-blue-600 focus:outline-none"
                      />
                      {khataSearch && (
                        <button
                          type="button"
                          onClick={() => setKhataSearch('')}
                          aria-label="Clear search"
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setKhataSearch('');
                        setMobileSearchOpen(false);
                      }}
                      className="px-2 py-1 text-[11px] font-bold text-slate-600 hover:text-slate-900 cursor-pointer"
                    >
                      Done
                    </button>
                  </div>
                )}

                {selectedPartyAutoMatch && (
                  <div className="px-3 py-2 bg-blue-50 border-b border-blue-200 flex items-center justify-between gap-2 shrink-0">
                    <div className="flex items-center gap-1.5 text-xs min-w-0">
                      <Link2 className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                      <span className="font-bold text-slate-800 truncate">
                        Link to <strong>{selectedPartyAutoMatch.targetName}</strong>?
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={isSavingLink || !isOnline}
                        onClick={async () => {
                          try {
                            setIsSavingLink(true);
                            await linkAdvancePartyTarget(selectedParty.id, {
                              targetType: selectedPartyAutoMatch.targetType,
                              targetId: selectedPartyAutoMatch.targetId,
                              targetName: selectedPartyAutoMatch.targetName
                            });
                          } finally {
                            setIsSavingLink(false);
                          }
                        }}
                        className="px-2.5 py-1 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-black cursor-pointer disabled:opacity-50"
                      >
                        Link
                      </button>
                      <button
                        type="button"
                        onClick={() => declineAutoMatch(selectedParty.id)}
                        className="px-2.5 py-1 rounded-md bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-xs font-bold cursor-pointer"
                      >
                        No
                      </button>
                    </div>
                  </div>
                )}

                {/* 4. Scrollable Entries OR Bills List ONLY (Outer screen stays locked) */}
                <div
                  onScroll={lazyAdvRows.onScroll}
                  className="erp-scroll-list flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain touch-pan-y bg-white"
                >
                  {advPartySubTab === 'bills' ? (
                    selectedPartyAdvanceEntries.length === 0 ? (
                      <div className="py-14 px-4 text-center text-slate-400 text-[13px]">
                        No advance bills found for {selectedParty.name}.
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100">
                        {selectedPartyAdvanceEntries.map(entry => {
                          const amt = Number(entry.amount) || 0;
                          const refLabel = entry.refNo || entry.billNo || entry.linkedBillNo || entry.id.slice(-4).toUpperCase();
                          const isPaid = amt < 0 || Math.abs(selectedPartyStats.balance) < 0.005;
                          const dateLabel = formatMobileKhataEntryDate(entry.date || entry.createdAt);
                          return (
                            <div
                              key={`mob-party-adv-bill-${entry.id}`}
                              onClick={() => setSelectedAdvBillDetail(entry)}
                              className="px-3.5 py-3 flex items-center justify-between gap-2 bg-white active:bg-blue-50/70 cursor-pointer"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-mono font-black text-sm text-blue-700">
                                    Bill No. {stripHashes(refLabel)}
                                  </span>
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-black uppercase ${
                                      isPaid
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : 'bg-rose-100 text-rose-800'
                                    }`}
                                  >
                                    {amt < 0 ? 'PAID / REC' : isPaid ? 'PAID' : 'UNPAID'}
                                  </span>
                                </div>
                                <div className="text-[11px] font-semibold text-slate-500 mt-0.5 truncate">
                                  {dateLabel} &bull; {sanitizeLedgerText(entry.detail || entry.note || '-', 'Advance')}
                                </div>
                              </div>
                              <div className="text-right shrink-0 whitespace-nowrap">
                                <div className={`font-mono font-black text-sm tabular-nums whitespace-nowrap ${amt >= 0 ? 'text-[#DC2626]' : 'text-[#16A34A]'}`}>
                                  {formatCurrency(Math.abs(amt), settings.currency)}
                                </div>
                                <div className="text-[10px] font-bold text-blue-600">View Detail &rarr;</div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )
                  ) : (
                    <>
                      <div className="sticky top-0 z-10 bg-blue-50/95 border-b border-blue-200 px-3 py-2 flex items-center justify-between gap-1 text-[10px] font-extrabold uppercase tracking-wide text-blue-900">
                        <div className="flex-1 min-w-0">Entries ({selectedPartyKhataRows.length})</div>
                        <div className="flex items-center shrink-0">
                          <div className="w-[92px] px-1 text-right text-[#DC2626] whitespace-nowrap">YOU GAVE</div>
                          <div className="w-[92px] px-1 text-right text-[#16A34A] whitespace-nowrap">YOU GOT</div>
                        </div>
                      </div>

                      {selectedPartyKhataRows.length === 0 ? (
                        <div className="py-14 px-4 text-center text-slate-400 text-[13px]">
                          No entries yet.
                        </div>
                      ) : (
                        <div className="divide-y divide-slate-100">
                          {selectedPartyKhataRows.slice(0, lazyAdvRows.visibleCount).map(row => {
                            const dateLabel = formatMobileKhataEntryDate(row.date);
                            const timeLabel = formatMobileKhataEntryTime(row.createdAt);
                            const disp = formatLedgerEntryDisplay({
                              isRealBill: Boolean(row.isRealBill),
                              billNo: row.refNo,
                              detail: row.detail,
                              fallback: 'Entry'
                            });
                            const rowTitle = disp.billNoLabel
                              ? [disp.billNoLabel, disp.detailText].filter(Boolean).join(' · ')
                              : disp.detailText;
                            const rowHasAttachment = Boolean(row.entry.attachments && row.entry.attachments.length > 0);
                            const rowBalClass = getLedgerRowBalanceClass({
                              gave: row.givenDebit,
                              got: row.recoveredCredit,
                              balance: row.balance
                            });
                            return (
                              <div
                                key={row.entry.id}
                                onClick={() => setSelectedAdvBillDetail(row.entry)}
                                className="px-3 py-2.5 flex items-center justify-between gap-2 transition bg-white active:bg-blue-50/70 cursor-pointer"
                              >
                                <div className="flex-1 min-w-0 pr-1.5" title={rowTitle}>
                                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10.5px] font-semibold text-slate-500 leading-tight">
                                    <span>{dateLabel}</span>
                                    {timeLabel && <span>• {timeLabel}</span>}
                                  </div>
                                  {disp.billNoLabel ? (
                                    <div className="mt-0.5 space-y-0.5">
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <span className="text-[13.5px] font-black text-slate-900 leading-snug">
                                          {disp.billNoLabel}
                                        </span>
                                        {rowHasAttachment && (
                                          <Paperclip className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                                        )}
                                      </div>
                                      {disp.detailText && (
                                        <div className="text-[11px] font-bold text-slate-600 truncate">
                                          {disp.detailText}
                                        </div>
                                      )}
                                    </div>
                                  ) : (
                                    <div className="text-[13.5px] font-bold text-slate-900 leading-snug mt-0.5 truncate flex items-center gap-1">
                                      <span className="truncate">{disp.detailText}</span>
                                      {rowHasAttachment && <Paperclip className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
                                    </div>
                                  )}
                                  <div className="mt-1">
                                    <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold font-mono tabular-nums whitespace-nowrap ${getBalanceColor(row.balance).badgeClass}`}>
                                      Bal. {formatCurrency(Math.abs(row.balance), settings.currency)}
                                    </span>
                                  </div>
                                </div>
                                <div className="flex items-stretch self-stretch -my-2.5 shrink-0">
                                  <div
                                    className={`w-[92px] px-1 py-2.5 flex items-center justify-end bg-red-50/80 font-mono font-extrabold text-[10.5px] tabular-nums whitespace-nowrap ${
                                      row.givenDebit > 0 ? 'text-[#DC2626]' : 'text-slate-300'
                                    }`}
                                  >
                                    {row.givenDebit > 0 ? formatCurrency(row.givenDebit, settings.currency) : '-'}
                                  </div>
                                  <div
                                    className={`w-[92px] px-1 py-2.5 flex items-center justify-end bg-green-50/80 font-mono font-extrabold text-[10.5px] tabular-nums whitespace-nowrap ${
                                      row.recoveredCredit > 0 ? 'text-[#16A34A]' : 'text-slate-300'
                                    }`}
                                  >
                                    {row.recoveredCredit > 0 ? formatCurrency(row.recoveredCredit, settings.currency) : '-'}
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                          <LazyLoadFooter
                            visibleCount={lazyAdvRows.visibleCount}
                            totalCount={selectedPartyKhataRows.length}
                            hasMore={lazyAdvRows.hasMore}
                            onLoadMore={lazyAdvRows.loadMore}
                            label="entries"
                          />
                        </div>
                      )}
                    </>
                  )}
                </div>

                {/* 5. Fixed Bottom 2 Buttons: [ YOU GAVE - Red ] [ YOU GOT - Green ] */}
                <div className="shrink-0 bg-white border-t border-slate-200 px-3 py-2.5 grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={!isOnline}
                    onClick={() => openEntryModal('advance_given', selectedParty.id)}
                    className={`w-full min-h-[44px] px-3 py-2 rounded-xl ${YOU_GAVE_BTN_CLASS} inline-flex items-center justify-center gap-1.5 text-[14px] font-black shadow-xs cursor-pointer transition disabled:opacity-50`}
                  >
                    <span>YOU GAVE {settings.currency}</span>
                  </button>
                  <button
                    type="button"
                    disabled={!isOnline}
                    onClick={() => openEntryModal('advance_recovered', selectedParty.id)}
                    className={`w-full min-h-[44px] px-3 py-2 rounded-xl ${YOU_GOT_BTN_CLASS} inline-flex items-center justify-center gap-1.5 text-[14px] font-black shadow-xs cursor-pointer transition disabled:opacity-50`}
                  >
                    <span>YOU GOT {settings.currency}</span>
                  </button>
                </div>
              </div>

              {/* UNIFIED FULL-SCREEN VIEW (V77: Desktop + Mobile) vs DESKTOP SPLIT-PANEL */}
              {isDetailFullScreen ? (
                <div className="fixed inset-0 z-[55] bg-white flex flex-col overflow-hidden print:hidden">
                  {/* 1. Top Blue Header: [ < ] + Party Name | [ BILL ] [ + PARTY ] [ Minimize ] [ X ] */}
                  <div className="px-2.5 sm:px-4 py-2.5 bg-blue-700 text-white grid grid-cols-[auto_1fr_auto] items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handleBackFromParty}
                      className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer shrink-0"
                      title="Back"
                      aria-label="Back"
                    >
                      <ArrowLeft className="w-4 h-4 sm:w-5 sm:h-5" />
                    </button>
                    <h2 className="text-[15px] sm:text-[18px] font-black text-white text-center truncate px-1">
                      {selectedParty.name}
                    </h2>
                    <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setAdvBillFilterPartyId('all');
                          setSelectedPartyId(null);
                          setIsListFullScreen(false);
                          setIsDetailFullScreen(false);
                          setAdvanceMainTab('bill');
                        }}
                        title="Old Bills List"
                        aria-label="Bill"
                        className="h-8 px-2 sm:px-2.5 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 text-white inline-flex items-center gap-1 text-[10.5px] sm:text-[11.5px] font-black cursor-pointer whitespace-nowrap"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>BILL</span>
                      </button>
                      <button
                        type="button"
                        disabled={!isOnline}
                        onClick={() => openAddPartyModal()}
                        title="New Party"
                        aria-label="New Party"
                        className="h-8 px-2 sm:px-2.5 rounded-lg bg-white text-blue-800 hover:bg-blue-50 inline-flex items-center gap-1 text-[10.5px] sm:text-[11.5px] font-black cursor-pointer whitespace-nowrap shadow-xs disabled:opacity-50"
                      >
                        <Plus className="w-3.5 h-3.5 stroke-[2.75]" />
                        <span>PARTY</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsDetailFullScreen(false)}
                        title="Exit Full Screen"
                        aria-label="Exit Full Screen"
                        className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 text-white cursor-pointer"
                      >
                        <Minimize2 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsDetailFullScreen(false);
                          setSelectedPartyId(null);
                          setShowPanelEntries(true);
                        }}
                        className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer"
                        title="Close"
                        aria-label="Close"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* 2. Prominent Centered Total Balance + YOU WILL GET / YOU WILL GIVE */}
                  <div className={`px-4 py-3 border-b flex flex-col items-center justify-center text-center shrink-0 ${partyColor.boxClass}`}>
                    <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-600">
                      TOTAL BALANCE
                    </span>
                    <span className={`text-[24px] sm:text-[26px] font-black font-mono tabular-nums whitespace-nowrap leading-tight mt-0.5 ${partyColor.textClass}`}>
                      {formatCurrency(Math.abs(selectedPartyStats.balance), settings.currency)}
                    </span>
                    <span className={`text-[11px] font-black uppercase tracking-wide mt-0.5 ${partyColor.textClass}`}>
                      {selectedPartyStats.balance > 0 ? 'YOU WILL GET' : selectedPartyStats.balance < 0 ? 'YOU WILL GIVE' : 'SETTLED'}
                    </span>
                  </div>

                  {/* 3. 5 Action Options in 1 Line: Report | PDF | Reminder | SMS | Search */}
                  <div className="bg-white border-b border-slate-200 shrink-0">
                    <div className="max-w-5xl mx-auto w-full grid grid-cols-5">
                      <button
                        type="button"
                        onClick={() => setIsFullScreenOpen(true)}
                        className="py-2.5 px-1 flex flex-col items-center justify-center gap-1 text-blue-700 hover:bg-blue-50/60 active:bg-blue-50 cursor-pointer border-r border-slate-100"
                      >
                        <Eye className="w-4 h-4" />
                        <span className="text-[11px] font-bold text-slate-700">Report</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          downloadAdvancePartyKhataPdf({
                            party: selectedParty,
                            categoryLabel: getAdvanceCategoryLabel(selectedParty.category, advanceCustomCategories, settings.ledgerCategoryMeta),
                            stats: selectedPartyStats,
                            rows: buildAdvancePartyKhataRows(
                              selectedParty.id,
                              advanceEntries,
                              selectedParty.openingBalance,
                              selectedParty.createdAt,
                              selectedParty.note
                            ),
                            settings
                          });
                          showToast('Opened Party Ledger PDF');
                        }}
                        className="py-2.5 px-1 flex flex-col items-center justify-center gap-1 text-blue-700 hover:bg-blue-50/60 active:bg-blue-50 cursor-pointer border-r border-slate-100"
                      >
                        <FileText className="w-4 h-4" />
                        <span className="text-[11px] font-bold text-slate-700">PDF</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenReminderModal(selectedParty, selectedPartyStats.balance)}
                        className="py-2.5 px-1 flex flex-col items-center justify-center gap-1 text-blue-700 hover:bg-blue-50/60 active:bg-blue-50 cursor-pointer border-r border-slate-100"
                      >
                        <Bell className="w-4 h-4" />
                        <span className="text-[11px] font-bold text-slate-700">Reminder</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenSmsModal(selectedParty, selectedPartyStats.balance)}
                        className="py-2.5 px-1 flex flex-col items-center justify-center gap-1 text-blue-700 hover:bg-blue-50/60 active:bg-blue-50 cursor-pointer border-r border-slate-100"
                      >
                        <MessageCircle className="w-4 h-4" />
                        <span className="text-[11px] font-bold text-slate-700">SMS</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setMobileSearchOpen(v => !v)}
                        className={`py-2.5 px-1 flex flex-col items-center justify-center gap-1 cursor-pointer transition ${
                          mobileSearchOpen || khataSearch.trim()
                            ? 'bg-blue-50 text-blue-800'
                            : 'text-blue-700 hover:bg-blue-50/60'
                        }`}
                      >
                        <Search className="w-4 h-4" />
                        <span className="text-[11px] font-bold text-slate-700">Search</span>
                      </button>
                    </div>
                  </div>

                  {/* 4. Sub-Tabs: Entries (M) | ALL BILLS (N) | ALL PICS (P) | + Create Bill */}
                  <div className="bg-slate-50 border-b border-slate-200 px-3 py-1.5 shrink-0">
                    <div className="max-w-5xl mx-auto w-full flex items-center gap-1.5 overflow-x-auto">
                      <button
                        type="button"
                        onClick={() => setAdvPartySubTab('entries')}
                        className={`flex-1 py-1.5 px-2.5 rounded-lg text-xs font-black transition cursor-pointer whitespace-nowrap ${
                          advPartySubTab === 'entries'
                            ? 'bg-blue-700 text-white shadow-2xs'
                            : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        Entries ({selectedPartyKhataRows.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setAdvPartySubTab('bills')}
                        className={`flex-1 py-1.5 px-2.5 rounded-lg text-xs font-black transition cursor-pointer whitespace-nowrap ${
                          advPartySubTab === 'bills'
                            ? 'bg-blue-700 text-white shadow-2xs'
                            : 'bg-white text-blue-700 border border-blue-200 hover:bg-blue-50'
                        }`}
                      >
                        ALL BILLS ({selectedPartyAdvanceEntries.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setAdvAllPicsModal({ partyId: selectedParty.id })}
                        className="py-1.5 px-2.5 rounded-lg text-xs font-black bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 inline-flex items-center justify-center gap-1 cursor-pointer shrink-0 whitespace-nowrap"
                      >
                        <ImageIcon className="w-3.5 h-3.5" />
                        <span>ALL PICS ({selectedPartyPicsCount})</span>
                      </button>
                      <button
                        type="button"
                        disabled={!isOnline}
                        onClick={() => openAdvBillModal(selectedParty.id)}
                        className="py-1.5 px-3 rounded-lg text-xs font-black bg-emerald-600 hover:bg-emerald-700 text-white shadow-2xs inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50 shrink-0 whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5 stroke-[2.75]" />
                        <span>+ Create Bill</span>
                      </button>
                    </div>
                  </div>

                  {/* Collapsible Search Bar */}
                  {(mobileSearchOpen || khataSearch.trim()) && (
                    <div className="bg-slate-50 border-b border-slate-200 px-3 py-2 shrink-0">
                      <div className="max-w-5xl mx-auto w-full flex items-center gap-2">
                        <div className="relative flex-1 min-w-0">
                          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            placeholder="Search detail, ref no, date..."
                            value={khataSearch}
                            onChange={e => setKhataSearch(e.target.value)}
                            autoFocus={mobileSearchOpen}
                            className="w-full pl-8 pr-7 py-1.5 text-[12.5px] rounded-lg border border-slate-300 bg-white focus:border-blue-600 focus:outline-none"
                          />
                          {khataSearch && (
                            <button
                              type="button"
                              onClick={() => setKhataSearch('')}
                              aria-label="Clear search"
                              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setKhataSearch('');
                            setMobileSearchOpen(false);
                          }}
                          className="px-2.5 py-1 text-[11px] font-bold text-slate-600 hover:text-slate-900 cursor-pointer"
                        >
                          Done
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Auto-Match Prompt Banner */}
                  {selectedPartyAutoMatch && (
                    <div className="bg-blue-50 border-b border-blue-200 px-3 py-2 shrink-0">
                      <div className="max-w-5xl mx-auto w-full flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-xs min-w-0">
                          <Link2 className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                          <span className="font-bold text-slate-800 truncate">
                            Link to <strong>{selectedPartyAutoMatch.targetName}</strong>?
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={isSavingLink || !isOnline}
                            onClick={async () => {
                              try {
                                setIsSavingLink(true);
                                await linkAdvancePartyTarget(selectedParty.id, {
                                  targetType: selectedPartyAutoMatch.targetType,
                                  targetId: selectedPartyAutoMatch.targetId,
                                  targetName: selectedPartyAutoMatch.targetName
                                });
                              } finally {
                                setIsSavingLink(false);
                              }
                            }}
                            className="px-2.5 py-1 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-black cursor-pointer disabled:opacity-50"
                          >
                            Link
                          </button>
                          <button
                            type="button"
                            onClick={() => declineAutoMatch(selectedParty.id)}
                            className="px-2.5 py-1 rounded-md bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-xs font-bold cursor-pointer"
                          >
                            No
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* 5. Centered Balanced Table */}
                  <div
                    onScroll={lazyAdvRows.onScroll}
                    className="erp-scroll-list flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain touch-pan-y bg-slate-50/40"
                  >
                    <div className="max-w-5xl mx-auto w-full bg-white sm:border-x sm:border-slate-200 min-h-full">
                      {advPartySubTab === 'bills' ? (
                        <table className="w-full table-fixed sm:table-auto text-left border-collapse text-[11px] sm:text-[12.5px]">
                          <thead className="sticky top-0 z-10 bg-blue-50 border-b border-blue-200 text-blue-900 font-bold uppercase tracking-wide text-[10px] sm:text-[11px]">
                            <tr>
                              <th className="w-[22%] sm:w-auto px-2 sm:px-3.5 py-2.5">Bill No.</th>
                              <th className="w-[20%] sm:w-auto px-2 sm:px-3.5 py-2.5">Date</th>
                              <th className="w-[24%] sm:w-auto px-2 sm:px-3.5 py-2.5">Detail</th>
                              <th className="w-[18%] sm:w-auto px-2 sm:px-3.5 py-2.5 text-right">Amount</th>
                              <th className="w-[16%] sm:w-auto px-1.5 sm:px-3.5 py-2.5 text-center">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {selectedPartyAdvanceEntries.length === 0 ? (
                              <tr>
                                <td colSpan={5} className="px-4 py-12 text-center text-slate-400 text-[13px]">
                                  No advance bills found for {selectedParty.name}.
                                </td>
                              </tr>
                            ) : (
                              selectedPartyAdvanceEntries.map(entry => {
                                const amt = Number(entry.amount) || 0;
                                const refLabel = entry.refNo || entry.billNo || entry.linkedBillNo || entry.id.slice(-4).toUpperCase();
                                const isPaid = amt < 0 || Math.abs(selectedPartyStats.balance) < 0.005;
                                const dateLabel = formatMobileKhataEntryDate(entry.date || entry.createdAt);
                                return (
                                  <tr
                                    key={`fs-adv-bill-${entry.id}`}
                                    onClick={() => setSelectedAdvBillDetail(entry)}
                                    className="bg-white hover:bg-blue-50/50 cursor-pointer transition"
                                  >
                                    <td className="px-2 sm:px-3.5 py-2.5 font-mono font-black text-blue-700 break-words">
                                      <span className="inline-flex items-center gap-1">
                                        <span>Bill No. {stripHashes(refLabel)}</span>
                                        {(entry.attachments?.length || 0) > 0 && <Paperclip className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
                                      </span>
                                    </td>
                                    <td className="px-2 sm:px-3.5 py-2.5 text-slate-600">
                                      {dateLabel}
                                    </td>
                                    <td className="px-2 sm:px-3.5 py-2.5 font-semibold text-slate-800 break-words">
                                      {sanitizeLedgerText(entry.detail || entry.note || '-', 'Advance')}
                                    </td>
                                    <td className={`px-2 sm:px-3.5 py-2.5 text-right font-mono font-black tabular-nums ${amt >= 0 ? YOU_GAVE_TEXT_CLASS : YOU_GOT_TEXT_CLASS}`}>
                                      {formatCurrency(Math.abs(amt), settings.currency)}
                                    </td>
                                    <td className="px-1 sm:px-3.5 py-2.5 text-center">
                                      <span className={`inline-block px-1.5 sm:px-2 py-0.5 rounded text-[9px] sm:text-[10px] font-black uppercase ${
                                        isPaid ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                                      }`}>
                                        {amt < 0 ? 'PAID' : isPaid ? 'PAID' : 'UNPAID'}
                                      </span>
                                    </td>
                                  </tr>
                                );
                              })
                            )}
                          </tbody>
                        </table>
                      ) : (
                        <table className="w-full table-fixed sm:table-auto text-left border-collapse text-[11px] sm:text-[12.5px]">
                          <thead className="sticky top-0 z-10 bg-blue-50 border-b border-blue-200 text-blue-900 font-bold uppercase tracking-wide text-[10px] sm:text-[11px]">
                            <tr>
                              <th className="w-[17%] sm:w-[14%] px-2 sm:px-3.5 py-2.5">Date</th>
                              <th className="w-[32%] sm:w-auto px-2 sm:px-3.5 py-2.5">Detail</th>
                              <th className="w-[17%] sm:w-[15%] px-1.5 sm:px-3.5 py-2.5 text-right text-[#DC2626] bg-red-50/70 whitespace-nowrap">You Gave</th>
                              <th className="w-[17%] sm:w-[15%] px-1.5 sm:px-3.5 py-2.5 text-right text-[#16A34A] bg-green-50/70 whitespace-nowrap">You Got</th>
                              <th className="w-[17%] sm:w-[16%] px-2 sm:px-3.5 py-2.5 text-right">Balance</th>
                              <th className="hidden sm:table-cell w-14 px-2 py-2.5 print:hidden" />
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {selectedPartyKhataRows.length === 0 ? (
                              <tr>
                                <td colSpan={6} className="px-4 py-12 text-center text-slate-400 text-[13px]">
                                  No entries yet.
                                </td>
                              </tr>
                            ) : (
                              selectedPartyKhataRows.slice(0, lazyAdvRows.visibleCount).map(row => {
                                const rowBalClass = getLedgerRowBalanceClass({
                                  gave: row.givenDebit,
                                  got: row.recoveredCredit,
                                  balance: row.balance
                                });
                                const rowHasAttachment = Boolean(row.entry.attachments && row.entry.attachments.length > 0);
                                const disp = formatLedgerEntryDisplay({
                                  isRealBill: Boolean(row.isRealBill),
                                  billNo: row.refNo,
                                  detail: row.detail,
                                  fallback: 'Entry'
                                });
                                const rowTitle = disp.billNoLabel
                                  ? [disp.billNoLabel, disp.detailText].filter(Boolean).join(' · ')
                                  : disp.detailText;
                                const isSyntheticOpening = row.entry.id.startsWith('__opening_');
                                return (
                                  <tr
                                    key={row.entry.id}
                                    onClick={() => setSelectedAdvBillDetail(row.entry)}
                                    className="bg-white hover:bg-blue-50/40 transition cursor-pointer"
                                  >
                                    <td className="px-2 sm:px-3.5 py-2 font-mono text-[10px] sm:text-[11.5px] text-slate-600 align-top">
                                      {row.date && row.date !== '-' ? formatDDMMYYYY(row.date) : 'Opening'}
                                    </td>
                                    <td className="px-2 sm:px-3.5 py-2 font-semibold text-slate-900 break-words align-top" title={rowTitle}>
                                      {disp.billNoLabel ? (
                                        <div className="inline-flex flex-wrap items-center gap-1">
                                          <span className="font-black text-blue-700">{disp.billNoLabel}</span>
                                          {rowHasAttachment && (
                                            <Paperclip className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                                          )}
                                          {disp.detailText && (
                                            <span className="text-slate-700">- {disp.detailText}</span>
                                          )}
                                        </div>
                                      ) : (
                                        <span className="inline-flex items-center gap-1">
                                          <span>{disp.detailText}</span>
                                          {rowHasAttachment && <Paperclip className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
                                        </span>
                                      )}
                                    </td>
                                    <td className={`px-1.5 sm:px-3.5 py-2 text-right font-mono font-bold tabular-nums whitespace-nowrap align-top bg-red-50/60 ${row.givenDebit > 0 ? YOU_GAVE_TEXT_CLASS : 'text-slate-300'}`}>
                                      {row.givenDebit > 0 ? formatCurrency(row.givenDebit, settings.currency) : '-'}
                                    </td>
                                    <td className={`px-1.5 sm:px-3.5 py-2 text-right font-mono font-bold tabular-nums whitespace-nowrap align-top bg-green-50/60 ${row.recoveredCredit > 0 ? YOU_GOT_TEXT_CLASS : 'text-slate-300'}`}>
                                      {row.recoveredCredit > 0 ? formatCurrency(row.recoveredCredit, settings.currency) : '-'}
                                    </td>
                                    <td className="px-2 sm:px-3.5 py-2 text-right font-mono font-bold tabular-nums whitespace-nowrap align-top">
                                      <span className={`inline-flex items-center px-1.5 py-0.5 rounded ${getBalanceColor(row.balance).badgeClass}`}>
                                        {formatCurrency(Math.abs(row.balance), settings.currency)}
                                      </span>
                                    </td>
                                    <td
                                      onClick={e => e.stopPropagation()}
                                      className="hidden sm:table-cell px-2 py-2 text-right whitespace-nowrap align-top print:hidden"
                                    >
                                      {!isSyntheticOpening && (
                                        <div className="inline-flex items-center gap-0.5">
                                          <button
                                            type="button"
                                            disabled={!isOnline}
                                            onClick={() => {
                                              if ((row.entry.items && row.entry.items.length > 0) || row.entry.entryKind === 'bill') {
                                                openAdvBillModal(row.entry.partyId, row.entry);
                                              } else {
                                                openEntryModal(
                                                  (Number(row.entry.amount) || 0) < 0 ? 'advance_recovered' : 'advance_given',
                                                  row.entry.partyId,
                                                  'random_entry',
                                                  row.entry
                                                );
                                              }
                                            }}
                                            title="Edit Entry"
                                            aria-label="Edit Entry"
                                            className="p-1 rounded text-blue-600 hover:bg-blue-50 cursor-pointer disabled:opacity-50"
                                          >
                                            <Pencil className="w-3.5 h-3.5" />
                                          </button>
                                          {canDeleteRecords && (
                                            <button
                                              type="button"
                                              disabled={!isOnline}
                                              onClick={() => setEntryToDelete(row.entry)}
                                              title="Delete Entry"
                                              aria-label="Delete Entry"
                                              className="p-1 rounded text-slate-400 hover:text-red-600 cursor-pointer disabled:opacity-50"
                                            >
                                              <Trash2 className="w-3.5 h-3.5" />
                                            </button>
                                          )}
                                        </div>
                                      )}
                                    </td>
                                  </tr>
                                );
                              })
                            )}
                            <LazyLoadFooter
                              visibleCount={lazyAdvRows.visibleCount}
                              totalCount={selectedPartyKhataRows.length}
                              hasMore={lazyAdvRows.hasMore}
                              onLoadMore={lazyAdvRows.loadMore}
                              label="entries"
                              asTableRow
                              colSpan={6}
                            />
                          </tbody>
                          <tfoot className="sticky bottom-0 z-10 bg-blue-50 border-t-2 border-blue-200 font-black text-[10.5px] sm:text-[12px] text-slate-900">
                            <tr>
                              <td className="px-2 sm:px-3.5 py-2.5">TOTAL</td>
                              <td className="px-2 sm:px-3.5 py-2.5 text-blue-700">{selectedPartyKhataRows.length} Entries</td>
                              <td className={`px-1.5 sm:px-3.5 py-2.5 text-right font-mono tabular-nums ${YOU_GAVE_TEXT_CLASS}`}>
                                {formatCurrency(selectedPartyStats.totalGiven, settings.currency)}
                              </td>
                              <td className={`px-1.5 sm:px-3.5 py-2.5 text-right font-mono tabular-nums ${YOU_GOT_TEXT_CLASS}`}>
                                {formatCurrency(selectedPartyStats.totalRecovered, settings.currency)}
                              </td>
                              <td className={`px-2 sm:px-3.5 py-2.5 text-right font-mono tabular-nums ${partyColor.textClass}`}>
                                {formatCurrency(Math.abs(selectedPartyStats.balance), settings.currency)}
                              </td>
                              <td className="hidden sm:table-cell print:hidden" />
                            </tr>
                          </tfoot>
                        </table>
                      )}
                    </div>
                  </div>

                  {/* 6. Fixed Bottom 2 Buttons */}
                  <div className="shrink-0 bg-white border-t border-slate-200 px-3 py-2.5 print:hidden">
                    <div className="max-w-5xl mx-auto w-full grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        disabled={!isOnline}
                        onClick={() => openEntryModal('advance_given', selectedParty.id)}
                        className={`w-full min-h-[44px] px-3 py-2 rounded-xl ${YOU_GAVE_BTN_CLASS} inline-flex items-center justify-center gap-1.5 text-[14px] font-black shadow-xs cursor-pointer transition disabled:opacity-50`}
                      >
                        <span>YOU GAVE {settings.currency}</span>
                      </button>
                      <button
                        type="button"
                        disabled={!isOnline}
                        onClick={() => openEntryModal('advance_recovered', selectedParty.id)}
                        className={`w-full min-h-[44px] px-3 py-2 rounded-xl ${YOU_GOT_BTN_CLASS} inline-flex items-center justify-center gap-1.5 text-[14px] font-black shadow-xs cursor-pointer transition disabled:opacity-50`}
                      >
                        <span>YOU GOT {settings.currency}</span>
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
              /* DESKTOP (lg+): Split-Panel Advance Party Detail */
              <div className="hidden lg:flex lg:flex-col w-full lg:flex-1 min-w-0 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden h-[calc(100dvh-5.5rem)] lg:h-[calc(100dvh-9.5rem)]">
                {/* Top Fixed Party Header: [ < ] + Party Name | [ View Report ] [ PDF ] [ Expand ] [ X ] */}
                <div className="px-3 py-2.5 bg-blue-700 text-white flex items-center justify-between gap-2 shrink-0">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={handleBackFromParty}
                      className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer shrink-0 print:hidden"
                      title="Back"
                      aria-label="Back"
                    >
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                    <h2 className="text-[16px] sm:text-[17px] font-bold text-white truncate">
                      {selectedParty.name}
                    </h2>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 print:hidden">
                    <button
                      type="button"
                      onClick={() => setIsFullScreenOpen(true)}
                      title="View Report"
                      aria-label="View Report"
                      className="h-8 px-2.5 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 text-white inline-flex items-center gap-1 text-[12px] font-bold cursor-pointer whitespace-nowrap"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>View Report</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadAdvancePartyKhataPdf({
                          party: selectedParty,
                          categoryLabel: getAdvanceCategoryLabel(selectedParty.category, advanceCustomCategories, settings.ledgerCategoryMeta),
                          stats: selectedPartyStats,
                          rows: buildAdvancePartyKhataRows(
                            selectedParty.id,
                            advanceEntries,
                            selectedParty.openingBalance,
                            selectedParty.createdAt,
                            selectedParty.note
                          ),
                          settings
                        })
                      }
                      title="Party PDF"
                      aria-label="Party PDF"
                      className="h-8 px-2.5 rounded-lg bg-white text-blue-800 hover:bg-blue-50 inline-flex items-center gap-1 text-[12px] font-bold cursor-pointer whitespace-nowrap"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>PDF</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsDetailFullScreen(true)}
                      title="Full Screen"
                      aria-label="Full Screen"
                      className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 text-white cursor-pointer"
                    >
                      <Maximize2 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsDetailFullScreen(false);
                        setSelectedPartyId(null);
                        setShowPanelEntries(true);
                      }}
                      className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer"
                      title="Close"
                      aria-label="Close"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Top Balance Only */}
                <div className={`px-3.5 py-2.5 border-b flex flex-wrap items-baseline gap-x-3 gap-y-1 shrink-0 ${partyColor.boxClass}`}>
                  <div className="text-[12px] font-extrabold uppercase tracking-wide text-slate-600 shrink-0">
                    TOTAL BALANCE
                  </div>
                  <div className="flex items-baseline gap-2 min-w-0">
                    <span className={`text-[17px] sm:text-[19px] font-black font-mono tabular-nums whitespace-nowrap ${partyColor.textClass}`}>
                      {formatCurrency(Math.abs(selectedPartyStats.balance), settings.currency)}
                    </span>
                    <span className={`text-[11px] font-extrabold uppercase ${partyColor.textClass}`}>
                      {partyColor.englishFull}
                    </span>
                  </div>
                </div>

                {/* Auto-Match Prompt Banner */}
                {selectedPartyAutoMatch && (
                  <div className="px-3 py-2 bg-blue-50 border-b border-blue-200 flex flex-wrap items-center justify-between gap-2 print:hidden shrink-0">
                    <div className="flex items-center gap-1.5 text-xs">
                      <Link2 className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                      <span className="font-bold text-slate-800">
                        Link to <strong>{selectedPartyAutoMatch.targetName}</strong>?
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isSavingLink || !isOnline}
                        onClick={async () => {
                          try {
                            setIsSavingLink(true);
                            await linkAdvancePartyTarget(selectedParty.id, {
                              targetType: selectedPartyAutoMatch.targetType,
                              targetId: selectedPartyAutoMatch.targetId,
                              targetName: selectedPartyAutoMatch.targetName
                            });
                          } finally {
                            setIsSavingLink(false);
                          }
                        }}
                        className="px-2.5 py-1 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-black cursor-pointer disabled:opacity-50"
                      >
                        Link
                      </button>
                      <button
                        type="button"
                        onClick={() => declineAutoMatch(selectedParty.id)}
                        className="px-2.5 py-1 rounded-md bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-xs font-bold cursor-pointer"
                      >
                        No
                      </button>
                    </div>
                  </div>
                )}

                {/* Search + Full-Height Scrollable Entries / BILLS Report Table */}
                <div className="flex-1 min-h-0 flex flex-col">
                  <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 print:hidden shrink-0 flex items-center gap-2">
                    <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5 gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setAdvPartySubTab('entries')}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-black cursor-pointer transition ${
                          advPartySubTab === 'entries' ? 'bg-blue-700 text-white shadow-2xs' : 'text-slate-700 hover:bg-white'
                        }`}
                      >
                        Entries ({selectedPartyKhataRows.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setAdvPartySubTab('bills')}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-black cursor-pointer transition ${
                          advPartySubTab === 'bills' ? 'bg-blue-700 text-white shadow-2xs' : 'text-blue-700 hover:bg-white'
                        }`}
                      >
                        ALL BILLS ({selectedPartyAdvanceEntries.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setAdvAllPicsModal({ partyId: selectedParty.id })}
                        className="px-2.5 py-1 rounded-md text-[11px] font-black text-indigo-700 hover:bg-white inline-flex items-center gap-1 cursor-pointer transition whitespace-nowrap"
                      >
                        <ImageIcon className="w-3 h-3" />
                        <span>ALL PICS ({selectedPartyPicsCount})</span>
                      </button>
                    </div>
                    <button
                      type="button"
                      disabled={!isOnline}
                      onClick={() => openAdvBillModal(selectedParty.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-black cursor-pointer whitespace-nowrap shadow-2xs shrink-0 disabled:opacity-50"
                    >
                      <Plus className="w-3 h-3 stroke-[2.75]" />
                      <span>+ Create Bill</span>
                    </button>
                    <div className="relative flex-1">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                      <input
                        type="text"
                        placeholder="Search entries..."
                        value={khataSearch}
                        onChange={e => setKhataSearch(e.target.value)}
                        className="w-full pl-8 pr-3 py-1.5 text-[12px] rounded-lg border border-slate-300 bg-white focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                  </div>

                  {advPartySubTab === 'bills' ? (
                    <DragScrollDiv className="flex-1 min-h-0 overflow-y-auto overflow-x-auto bg-white">
                      <table className="w-full min-w-[520px] text-left border-collapse text-[12px]">
                        <thead className="sticky top-0 z-10 bg-blue-50 border-b border-blue-200 text-blue-900 font-bold uppercase tracking-wide text-[11px]">
                          <tr>
                            <th className="px-3 py-2 whitespace-nowrap">Bill No.</th>
                            <th className="px-3 py-2 whitespace-nowrap">Date</th>
                            <th className="px-3 py-2">Detail</th>
                            <th className="px-3 py-2 text-right whitespace-nowrap">Amount</th>
                            <th className="px-3 py-2 text-center whitespace-nowrap">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {selectedPartyAdvanceEntries.length === 0 ? (
                            <tr>
                              <td colSpan={5} className="px-4 py-10 text-center text-slate-400 text-[13px]">
                                No advance bills found for {selectedParty.name}.
                              </td>
                            </tr>
                          ) : (
                            selectedPartyAdvanceEntries.map(entry => {
                              const amt = Number(entry.amount) || 0;
                              const refLabel = entry.refNo || entry.billNo || entry.linkedBillNo || entry.id.slice(-4).toUpperCase();
                              const isPaid = amt < 0 || Math.abs(selectedPartyStats.balance) < 0.005;
                              const dateLabel = formatMobileKhataEntryDate(entry.date || entry.createdAt);
                              return (
                                <tr
                                  key={`desk-party-adv-bill-${entry.id}`}
                                  onClick={() => setSelectedAdvBillDetail(entry)}
                                  className="bg-white hover:bg-blue-50/50 cursor-pointer transition"
                                >
                                  <td className="px-3 py-2 font-mono font-black text-blue-700 whitespace-nowrap">
                                    <span className="inline-flex items-center gap-1">
                                      <span>Bill No. {stripHashes(refLabel)}</span>
                                      {(entry.attachments?.length || 0) > 0 && <Paperclip className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
                                    </span>
                                  </td>
                                  <td className="px-3 py-2 text-slate-600 whitespace-nowrap">
                                    {dateLabel}
                                  </td>
                                  <td className="px-3 py-2 font-semibold text-slate-800 max-w-[200px] truncate">
                                    {sanitizeLedgerText(entry.detail || entry.note || '-', 'Advance')}
                                  </td>
                                  <td className={`px-3 py-2 text-right font-mono font-black tabular-nums whitespace-nowrap ${amt >= 0 ? YOU_GAVE_TEXT_CLASS : YOU_GOT_TEXT_CLASS}`}>
                                    {formatCurrency(Math.abs(amt), settings.currency)}
                                  </td>
                                  <td className="px-3 py-2 text-center whitespace-nowrap">
                                    <span className={`inline-flex px-2 py-0.5 rounded text-[10px] font-black uppercase ${
                                      isPaid ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                                    }`}>
                                      {amt < 0 ? 'PAID / REC' : isPaid ? 'PAID' : 'UNPAID'}
                                    </span>
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </DragScrollDiv>
                  ) : (
                    <DragScrollDiv
                      onScroll={lazyAdvRows.onScroll}
                      className="erp-scroll-list flex-1 min-h-0 overflow-y-auto overflow-x-auto bg-white"
                    >
                      <table className="w-full text-left border-collapse text-[12px]">
                        <thead className="sticky top-0 z-10 bg-blue-50 border-b border-blue-200 text-blue-900 font-bold uppercase tracking-wide text-[11px]">
                          <tr>
                            <th className="px-2.5 py-2 whitespace-nowrap">Date</th>
                            <th className="px-2.5 py-2">Detail</th>
                            <th className="px-2.5 py-2 text-right whitespace-nowrap text-[#DC2626] bg-red-50/70">You Gave</th>
                            <th className="px-2.5 py-2 text-right whitespace-nowrap text-[#16A34A] bg-green-50/70">You Got</th>
                            <th className="px-2.5 py-2 text-right whitespace-nowrap">Balance</th>
                            <th className="px-2 py-2 w-12 print:hidden" />
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {selectedPartyKhataRows.length === 0 ? (
                            <tr>
                              <td colSpan={6} className="px-4 py-10 text-center text-slate-400 text-[13px]">
                                No entries yet.
                              </td>
                            </tr>
                          ) : (
                            selectedPartyKhataRows.slice(0, lazyAdvRows.visibleCount).map(row => {
                              const rowBalClass = getLedgerRowBalanceClass({
                                gave: row.givenDebit,
                                got: row.recoveredCredit,
                                balance: row.balance
                              });
                              const rowHasAttachment = Boolean(row.entry.attachments && row.entry.attachments.length > 0);
                              const disp = formatLedgerEntryDisplay({
                                isRealBill: Boolean(row.isRealBill),
                                billNo: row.refNo,
                                detail: row.detail,
                                fallback: 'Entry'
                              });
                              const rowTitle = disp.billNoLabel
                                ? [disp.billNoLabel, disp.detailText].filter(Boolean).join(' · ')
                                : disp.detailText;
                              const isSyntheticOpening = row.entry.id.startsWith('__opening_');
                              return (
                                <tr
                                  key={row.entry.id}
                                  onClick={() => setSelectedAdvBillDetail(row.entry)}
                                  className="bg-white hover:bg-blue-50/40 transition cursor-pointer"
                                >
                                  <td className="px-2.5 py-1.5 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                                    {row.date && row.date !== '-' ? formatDDMMYYYY(row.date) : 'Opening'}
                                  </td>
                                  <td className="px-2.5 py-1.5 font-semibold text-slate-900 max-w-[190px] truncate" title={rowTitle}>
                                    {disp.billNoLabel ? (
                                      <span className="inline-flex items-center gap-1">
                                        <span className="font-black text-blue-700">{disp.billNoLabel}</span>
                                        {rowHasAttachment && (
                                          <Paperclip className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                                        )}
                                        {disp.detailText && (
                                          <span className="text-slate-700 truncate">- {disp.detailText}</span>
                                        )}
                                      </span>
                                    ) : (
                                      <span className="inline-flex items-center gap-1">
                                        <span className="truncate">{disp.detailText}</span>
                                        {rowHasAttachment && <Paperclip className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
                                      </span>
                                    )}
                                  </td>
                                  <td className={`px-2.5 py-1.5 text-right font-mono font-bold tabular-nums whitespace-nowrap bg-red-50/60 ${row.givenDebit > 0 ? YOU_GAVE_TEXT_CLASS : 'text-slate-300'}`}>
                                    {row.givenDebit > 0 ? formatCurrency(row.givenDebit, settings.currency) : '-'}
                                  </td>
                                  <td className={`px-2.5 py-1.5 text-right font-mono font-bold tabular-nums whitespace-nowrap bg-green-50/60 ${row.recoveredCredit > 0 ? YOU_GOT_TEXT_CLASS : 'text-slate-300'}`}>
                                    {row.recoveredCredit > 0 ? formatCurrency(row.recoveredCredit, settings.currency) : '-'}
                                  </td>
                                  <td className="px-2.5 py-1.5 text-right font-mono font-bold tabular-nums whitespace-nowrap">
                                    <span className={`inline-flex items-center px-1.5 py-0.5 rounded ${getBalanceColor(row.balance).badgeClass}`}>
                                      {formatCurrency(Math.abs(row.balance), settings.currency)}
                                    </span>
                                  </td>
                                  <td
                                    onClick={e => e.stopPropagation()}
                                    className="px-1.5 py-1.5 text-right whitespace-nowrap print:hidden"
                                  >
                                    {!isSyntheticOpening && (
                                      <div className="inline-flex items-center gap-0.5">
                                        <button
                                          type="button"
                                          disabled={!isOnline}
                                          onClick={() => {
                                            setCorrectionTarget(row.entry);
                                            setCorrectionDirection(row.entry.amount >= 0 ? 'reduce' : 'add');
                                            setCorrectionAmount('');
                                            setCorrectionReason('');
                                            setCorrectionDate(getTodayKarachiDate());
                                          }}
                                          title="Edit Entry"
                                          aria-label="Edit Entry"
                                          className="p-1 rounded text-blue-600 hover:bg-blue-50 cursor-pointer disabled:opacity-50"
                                        >
                                          <Pencil className="w-3 h-3" />
                                        </button>
                                        {canDeleteRecords && (
                                          <button
                                            type="button"
                                            disabled={!isOnline}
                                            onClick={() => setEntryToDelete(row.entry)}
                                            title="Delete Entry"
                                            aria-label="Delete Entry"
                                            className="p-1 rounded text-slate-400 hover:text-red-600 cursor-pointer disabled:opacity-50"
                                          >
                                            <Trash2 className="w-3 h-3" />
                                          </button>
                                        )}
                                      </div>
                                    )}
                                  </td>
                                </tr>
                              );
                            })
                          )}
                          <LazyLoadFooter
                            visibleCount={lazyAdvRows.visibleCount}
                            totalCount={selectedPartyKhataRows.length}
                            hasMore={lazyAdvRows.hasMore}
                            onLoadMore={lazyAdvRows.loadMore}
                            label="entries"
                            asTableRow
                            colSpan={6}
                          />
                        </tbody>
                      </table>
                    </DragScrollDiv>
                  )}
                </div>

                {/* Bottom Fixed 2 Buttons */}
                <div className="shrink-0 bg-white border-t border-slate-200 p-2.5 grid grid-cols-2 gap-2.5 print:hidden">
                  <button
                    type="button"
                    disabled={!isOnline}
                    onClick={() => openEntryModal('advance_given', selectedParty.id)}
                    className={`w-full min-h-[44px] px-3 py-2 rounded-xl ${YOU_GAVE_BTN_CLASS} inline-flex items-center justify-center gap-1.5 text-[14px] font-black shadow-xs cursor-pointer transition disabled:opacity-50`}
                  >
                    <span>YOU GAVE {settings.currency}</span>
                  </button>
                  <button
                    type="button"
                    disabled={!isOnline}
                    onClick={() => openEntryModal('advance_recovered', selectedParty.id)}
                    className={`w-full min-h-[44px] px-3 py-2 rounded-xl ${YOU_GOT_BTN_CLASS} inline-flex items-center justify-center gap-1.5 text-[14px] font-black shadow-xs cursor-pointer transition disabled:opacity-50`}
                  >
                    <span>YOU GOT {settings.currency}</span>
                  </button>
                </div>
              </div>
              )}
            </>
          );
        })()}
      </div>
      )}

      {/* =====================================================================
          ADD / EDIT ADVANCE PARTY MODAL (Exact Clone of Add Local Party)
          ===================================================================== */}
      {isPartyModalOpen && (
        <div
          onClick={e => {
            if (e.target === e.currentTarget && !isSavingParty) setIsPartyModalOpen(false);
          }}
          className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden my-auto max-h-[92vh] flex flex-col"
          >
            <div className="px-6 py-4 bg-blue-600 text-white flex items-center justify-between shrink-0">
              <h3 className="font-bold text-lg">
                {editingParty ? 'Edit Advance Party' : 'Add New Advance Party'}
              </h3>
              <button
                type="button"
                onClick={() => !isSavingParty && setIsPartyModalOpen(false)}
                className="p-1 text-white hover:bg-white/20 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveParty} className="p-6 space-y-4 overflow-y-auto flex-1 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Party Name *</label>
                <input
                  type="text"
                  required
                  autoFocus
                  placeholder="e.g. ARFAN Cutter / SHAHID Maker"
                  value={partyNameInput}
                  onChange={e => setPartyNameInput(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 font-semibold"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Phone</label>
                <input
                  type="text"
                  placeholder="0300-1234567"
                  value={partyPhoneInput}
                  onChange={e => setPartyPhoneInput(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Account Type *</label>
                <div className="grid grid-cols-2 gap-2">
                  {(['party', 'banda'] as const).map(kind => (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => setPartyEntityKind(kind)}
                      className={`py-2 px-3 rounded-xl text-xs font-black border transition cursor-pointer ${
                        partyEntityKind === kind
                          ? 'bg-blue-700 text-white border-blue-700 shadow-xs'
                          : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100'
                      }`}
                    >
                      {kind === 'party' ? 'Party' : 'Individual'}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block font-bold text-slate-700">Category *</label>
                  <button
                    type="button"
                    onClick={handleOpenAddCategory}
                    className="text-[11px] font-bold text-blue-600 hover:underline cursor-pointer"
                  >
                    + Add New Category
                  </button>
                </div>
                <select
                  value={partyCategoryInput}
                  onChange={e => setPartyCategoryInput(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 bg-white font-semibold"
                >
                  {categoryTabs.map(c => (
                    <option key={c.key} value={c.key}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Address</label>
                <input
                  type="text"
                  placeholder="Factory / Market / Area..."
                  value={partyAddressInput}
                  onChange={e => setPartyAddressInput(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300"
                />
              </div>

              {!editingParty && (
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Opening Advance Balance ({settings.currency})
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    placeholder="0"
                    value={partyOpeningInput}
                    onChange={e => setPartyOpeningInput(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 font-mono font-bold"
                  />
                </div>
              )}

              <div>
                <label className="block font-bold text-slate-700 mb-1">Note</label>
                <input
                  type="text"
                  placeholder="Optional note..."
                  value={partyNoteInput}
                  onChange={e => setPartyNoteInput(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300"
                />
              </div>

              <div className="pt-2 flex flex-wrap items-center justify-between gap-2">
                {editingParty && canDeleteRecords ? (
                  <button
                    type="button"
                    disabled={isSavingParty || !isOnline}
                    onClick={() => {
                      const target = editingParty;
                      setIsPartyModalOpen(false);
                      setPartyToDelete(target);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-bold bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete Party</span>
                  </button>
                ) : (
                  <span />
                )}
                <div className="flex items-center gap-2 ml-auto">
                  <button
                    type="button"
                    disabled={isSavingParty}
                    onClick={() => setIsPartyModalOpen(false)}
                    className="px-4 py-2 rounded-xl font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingParty || !isOnline}
                    className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl font-black bg-blue-600 hover:bg-blue-700 text-white cursor-pointer disabled:opacity-50"
                  >
                    {isSavingParty ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                    <span>{isSavingParty ? 'Saving...' : editingParty ? 'Update Party' : 'Save Advance Party'}</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =====================================================================
          ADD ADVANCE / ADVANCE RECOVERY MODAL
          ===================================================================== */}
      {isEntryModalOpen && (
        <div
          onClick={e => {
            if (e.target === e.currentTarget && !isSavingEntry) {
              setIsEntryModalOpen(false);
              setEditingEntryTarget(null);
            }
          }}
          className="fixed inset-0 z-[82] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto"
        >
          <form
            onSubmit={handleSubmitEntry}
            onClick={e => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden my-auto max-h-[92vh] flex flex-col"
          >
            <div
              className={`px-6 py-4 text-white flex items-center justify-between shrink-0 ${
                entryMode === 'advance_given' ? 'bg-[#DC2626]' : 'bg-[#16A34A]'
              }`}
            >
              <h3 className="font-bold text-base">
                {editingEntryTarget
                  ? entryMode === 'advance_given'
                    ? 'Edit You Gave (Advance Given)'
                    : 'Edit You Got (Recovered / Cut)'
                  : entryMode === 'advance_given'
                    ? 'You Gave — Advance Given'
                    : 'You Got — Recovered / Cut'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  if (!isSavingEntry) {
                    setIsEntryModalOpen(false);
                    setEditingEntryTarget(null);
                  }
                }}
                className="p-1 hover:bg-white/20 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs overflow-y-auto flex-1">
              {(() => {
                const applyEntryAiData = (data: ExtractedBillData, attachment?: BillAttachment | null) => {
                  if (attachment) {
                    setEntryAttachments(prev => (prev.some(a => a.id === attachment.id) ? prev : [...prev, attachment]));
                  }
                  if (data.partyName) {
                    const matched = matchPartyByExtractedName(data.partyName, advanceParties);
                    if (matched) setEntryPartyId(matched.id);
                  }
                  if (data.direction === 'give') setEntryMode('advance_given');
                  if (data.direction === 'take') setEntryMode('advance_recovered');
                  if (data.billDate) setEntryDate(data.billDate);
                  if (data.billNo) setEntryRefNo(data.billNo);
                  if (data.totalAmount > 0) setEntryAmount(String(data.totalAmount));
                  const itemNames = data.items.map(it => it.article).filter(Boolean).join(', ');
                  if (itemNames) setEntryDetail(itemNames);
                  else if (data.notes) setEntryDetail(data.notes);
                  if (data.notes && itemNames) setEntryNote(data.notes);
                };

                return (
                  <>
                    <AiBillFillBar
                      compact
                      existingAttachments={entryAttachments}
                      contextHint={{
                        ledgerScope: 'advance',
                        entryKind: entryKind === 'bill' ? 'bill' : 'random_entry',
                        knownParties: advanceParties.map(p => p.name),
                        currency: settings.currency
                      }}
                      matchedPartyLabel={advanceParties.find(p => p.id === entryPartyId)?.name}
                      onAttachmentOnly={att => {
                        setEntryAttachments(prev => (prev.some(a => a.id === att.id) ? prev : [...prev, att]));
                      }}
                      onApplyExtracted={applyEntryAiData}
                    />

                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Advance Party *</label>
                      <select
                        required
                        value={entryPartyId}
                        onChange={e => setEntryPartyId(e.target.value)}
                        className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 bg-white font-bold"
                      >
                        {advanceParties.map(p => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({getAdvanceCategoryLabel(p.category, advanceCustomCategories, settings.ledgerCategoryMeta)})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 rounded-xl bg-slate-50 border border-slate-200 p-2.5">
                      <label
                        className={`flex items-center gap-2.5 px-3 py-2 rounded-lg border-2 cursor-pointer transition ${
                          entryKind === 'bill'
                            ? 'bg-blue-50 border-blue-600 text-blue-900 shadow-2xs'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={entryKind === 'bill'}
                          onChange={() => {
                            if (editingEntryTarget) {
                              const draftAmt = Math.abs(Number(entryAmount) || 0);
                              const draftBill: AdvanceEntry = {
                                ...editingEntryTarget,
                                partyId: entryPartyId || editingEntryTarget.partyId,
                                type: entryMode,
                                entryKind: 'bill',
                                amount: draftAmt,
                                date: toPlainDateYMD(entryDate) || editingEntryTarget.date,
                                refNo: entryRefNo.trim() || nextAutoAdvanceRef,
                                billNo: entryRefNo.trim() || nextAutoAdvanceRef,
                                detail: entryDetail.trim(),
                                note: entryNote.trim() || undefined,
                                attachments: entryAttachments
                              };
                              setIsEntryModalOpen(false);
                              setEditingEntryTarget(null);
                              openAdvBillModal(draftBill.partyId, draftBill);
                              return;
                            }
                            setEntryKind('bill');
                            if (!entryRefNo.trim()) {
                              setEntryRefNo(entryMode === 'advance_given' ? nextAutoAdvanceRef : nextAutoRecoveryRef);
                            }
                          }}
                          className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                        />
                        <div>
                          <div className="font-black text-[11px] uppercase tracking-wide">CREATE BILL</div>
                          <div className="text-[10px] font-semibold opacity-75">Saves to Ledger + Bills / All Bills</div>
                        </div>
                      </label>
                      <label
                        className={`flex items-center gap-2.5 px-3 py-2 rounded-lg border-2 cursor-pointer transition ${
                          entryKind === 'random_entry'
                            ? 'bg-emerald-50 border-emerald-600 text-emerald-900 shadow-2xs'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={entryKind === 'random_entry'}
                          onChange={() => setEntryKind('random_entry')}
                          className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                        />
                        <div>
                          <div className="font-black text-[11px] uppercase tracking-wide">RANDOM ENTRY (Sirf Ledger)</div>
                          <div className="text-[10px] font-semibold opacity-75">Only Party Ledger — Never in Bills</div>
                        </div>
                      </label>
                    </div>

                    <div className="grid grid-cols-2 gap-2 bg-slate-100 p-1 rounded-xl">
                      <button
                        type="button"
                        onClick={() => {
                          setEntryMode('advance_given');
                          if (entryKind === 'bill' && !entryRefNo.trim()) setEntryRefNo(nextAutoAdvanceRef);
                          if (!editingEntryTarget && (!entryDetail.trim() || entryDetail === 'Advance Recovered / Cut')) {
                            setEntryDetail('Advance Given - Cash');
                          }
                        }}
                        className={`py-2 rounded-lg font-bold text-xs cursor-pointer transition ${
                          entryMode === 'advance_given'
                            ? 'bg-[#DC2626] text-white shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        You Gave (Advance Given)
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEntryMode('advance_recovered');
                          if (entryKind === 'bill' && !entryRefNo.trim()) setEntryRefNo(nextAutoRecoveryRef);
                          if (!editingEntryTarget && (!entryDetail.trim() || entryDetail === 'Advance Given - Cash')) {
                            setEntryDetail('Advance Recovered / Cut');
                          }
                        }}
                        className={`py-2 rounded-lg font-bold text-xs cursor-pointer transition ${
                          entryMode === 'advance_recovered'
                            ? 'bg-[#16A34A] text-white shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        You Got (Recovered / Cut)
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block font-bold text-slate-700 mb-1">Date *</label>
                        <DateInputDMY
                          required
                          value={entryDate}
                          onChange={setEntryDate}
                          className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300"
                        />
                      </div>
                      <div>
                        <label className="block font-bold text-slate-700 mb-1">
                          {entryKind === 'bill' ? 'Bill No / Ref No' : 'Ref No (Optional)'}
                        </label>
                        <input
                          type="text"
                          value={entryRefNo}
                          onChange={e => setEntryRefNo(e.target.value)}
                          placeholder={entryKind === 'bill' ? 'ADV-001' : 'Optional'}
                          className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 font-mono font-bold"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Amount ({settings.currency}) *</label>
                      <input
                        type="number"
                        required={entryAttachments.length === 0}
                        min={0}
                        step="any"
                        autoFocus
                        value={entryAmount}
                        onChange={e => setEntryAmount(e.target.value)}
                        placeholder="20000"
                        className="w-full px-3 py-2 text-base rounded-xl border border-slate-300 font-mono font-black"
                      />
                    </div>

                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Detail *</label>
                      <input
                        type="text"
                        required
                        value={entryDetail}
                        onChange={e => setEntryDetail(e.target.value)}
                        placeholder="e.g. Advance Given - Cash"
                        className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300"
                      />
                    </div>

                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Note</label>
                      <input
                        type="text"
                        value={entryNote}
                        onChange={e => setEntryNote(e.target.value)}
                        placeholder="Optional remarks..."
                        className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300"
                      />
                    </div>

                    <BillAttachmentsField
                      attachments={entryAttachments}
                      onChange={setEntryAttachments}
                      disabled={isSavingEntry}
                      aiContextHint={{
                        ledgerScope: 'advance',
                        entryKind: entryKind === 'bill' ? 'bill' : 'random_entry',
                        knownParties: advanceParties.map(p => p.name),
                        currency: settings.currency
                      }}
                      onAiExtracted={data => applyEntryAiData(data)}
                    />
                  </>
                );
              })()}
            </div>

            <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2 shrink-0">
              <button
                type="button"
                disabled={isSavingEntry}
                onClick={() => {
                  setIsEntryModalOpen(false);
                  setEditingEntryTarget(null);
                }}
                className="px-4 py-2 rounded-xl font-bold text-slate-600 hover:bg-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSavingEntry || !isOnline}
                className={`inline-flex items-center gap-1.5 px-5 py-2 rounded-xl font-black text-white cursor-pointer disabled:opacity-50 ${
                  entryMode === 'advance_given'
                    ? 'bg-[#DC2626] hover:bg-red-700'
                    : 'bg-[#16A34A] hover:bg-green-700'
                }`}
              >
                {isSavingEntry ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                <span>{isSavingEntry ? 'Saving...' : editingEntryTarget ? 'Update Entry' : 'Save Entry'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* =====================================================================
          DOUBLE-ENTRY WARNING MODAL (Same Party + Same Amount + Same Date/24h)
          ===================================================================== */}
      {duplicateWarningState && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center p-4 bg-slate-900/70 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md border-2 border-amber-400 p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900">
                  Possible Duplicate Entry
                </h3>
                <p className="text-xs font-bold text-amber-800 mt-1">
                  A matching advance entry already exists for this party. Do you still want to save it?
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs space-y-1">
              <div>
                <span className="font-bold text-slate-600">Existing Entry: </span>
                <span className="font-black text-slate-900">
                  {formatCurrency(Math.abs(duplicateWarningState.existingEntry.amount), settings.currency)}
                </span>
              </div>
              <div className="text-slate-600">
                Date: <span className="font-mono font-bold">{formatDDMMYYYY(duplicateWarningState.existingEntry.date)}</span>
                {duplicateWarningState.existingEntry.refNo ? ` • Ref: ${duplicateWarningState.existingEntry.refNo}` : ''}
              </div>
              <div className="text-slate-700 font-semibold">
                {duplicateWarningState.existingEntry.detail}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                disabled={isSavingEntry}
                onClick={() => setDuplicateWarningState(null)}
                className="py-2.5 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-black text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isSavingEntry || !isOnline}
                onClick={() => executeSaveAdvanceEntry(duplicateWarningState.pendingPayload, true)}
                className="py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-[14px] cursor-pointer disabled:opacity-50"
              >
                {isSavingEntry ? 'Saving...' : 'Yes, Save Anyway'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          CORRECTION ENTRY MODAL (Immutable Ledger Adjustment with Mandatory Reason)
          ===================================================================== */}
      {correctionTarget && (
        <div
          onClick={e => {
            if (e.target === e.currentTarget && !isSavingCorrection) setCorrectionTarget(null);
          }}
          className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
        >
          <form
            onSubmit={handleSubmitCorrection}
            onClick={e => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden"
          >
            <div className="px-6 py-4 bg-blue-700 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-5 h-5" />
                <h3 className="font-bold text-base">Correction Entry (Immutable Audit)</h3>
              </div>
              <button
                type="button"
                onClick={() => !isSavingCorrection && setCorrectionTarget(null)}
                className="p-1 hover:bg-white/20 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs">
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-1">
                <div className="font-bold text-slate-700">Original Entry: {correctionTarget.refNo || correctionTarget.date}</div>
                <div className="text-slate-600">{correctionTarget.detail}</div>
                <div className="font-mono font-black text-slate-900">
                  Amount: {formatCurrency(Math.abs(correctionTarget.amount), settings.currency)}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 bg-slate-100 p-1 rounded-xl">
                <button
                  type="button"
                  onClick={() => setCorrectionDirection('reduce')}
                  className={`py-2 rounded-lg font-bold text-xs cursor-pointer ${
                    correctionDirection === 'reduce' ? 'bg-emerald-600 text-white' : 'text-slate-600'
                  }`}
                >
                  Reduce Advance (-)
                </button>
                <button
                  type="button"
                  onClick={() => setCorrectionDirection('add')}
                  className={`py-2 rounded-lg font-bold text-xs cursor-pointer ${
                    correctionDirection === 'add' ? 'bg-rose-600 text-white' : 'text-slate-600'
                  }`}
                >
                  Add Advance (+)
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Correction Date *</label>
                  <DateInputDMY
                    required
                    value={correctionDate}
                    onChange={setCorrectionDate}
                    className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Amount ({settings.currency}) *</label>
                  <input
                    type="number"
                    required
                    min={1}
                    step="any"
                    value={correctionAmount}
                    onChange={e => setCorrectionAmount(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 font-mono font-bold"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Mandatory Correction Reason *</label>
                <input
                  type="text"
                  required
                  placeholder="Why is this correction entry being added?"
                  value={correctionReason}
                  onChange={e => setCorrectionReason(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300"
                />
              </div>
            </div>

            <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                disabled={isSavingCorrection}
                onClick={() => setCorrectionTarget(null)}
                className="px-4 py-2 rounded-xl font-bold text-slate-600 hover:bg-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSavingCorrection || !isOnline}
                className="px-5 py-2 rounded-xl font-black bg-blue-700 hover:bg-blue-800 text-white cursor-pointer disabled:opacity-50"
              >
                {isSavingCorrection ? 'Saving...' : 'Save Correction Entry'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* =====================================================================
          ADD / EDIT CATEGORY MODAL
          ===================================================================== */}
      {isAddCatOpen && (
        <div
          onClick={e => {
            if (e.target === e.currentTarget && !isSavingCat) {
              setIsAddCatOpen(false);
              setEditingCatTarget(null);
              setCatError('');
            }
          }}
          className="fixed inset-0 z-[140] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
        >
          <form
            onSubmit={handleSaveNewCategory}
            onClick={e => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-xl w-full max-w-sm overflow-hidden"
          >
            <div className="px-5 py-3.5 bg-blue-600 text-white flex items-center justify-between">
              <h3 className="font-bold text-sm">
                {editingCatTarget ? `Edit Category Name — ${editingCatTarget.name}` : 'Add Advance Category'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setIsAddCatOpen(false);
                  setEditingCatTarget(null);
                  setCatError('');
                }}
                className="p-1 hover:bg-white/20 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              {catError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700">
                  {catError}
                </div>
              )}
              <div>
                <label className="block font-bold text-slate-700 mb-1">Category Name *</label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={newCatName}
                  onChange={e => {
                    setNewCatName(e.target.value);
                    if (catError) setCatError('');
                  }}
                  placeholder="e.g. Embroidery / Printing"
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 font-semibold"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Badge Color</label>
                <div className="flex flex-wrap gap-2">
                  {(['orange', 'purple', 'blue', 'green', 'amber', 'teal', 'rose', 'indigo'] as CustomCategoryColor[]).map(c => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setNewCatColor(c)}
                      className={`w-7 h-7 rounded-lg border-2 flex items-center justify-center cursor-pointer ${
                        newCatColor === c ? 'border-slate-900 scale-110' : 'border-transparent'
                      }`}
                    >
                      <span className={`w-5 h-5 rounded-md ${COLOR_DOT_MAP[c]}`} />
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setIsAddCatOpen(false);
                  setEditingCatTarget(null);
                  setCatError('');
                }}
                className="px-3.5 py-1.5 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSavingCat || !newCatName.trim()}
                className="px-4 py-1.5 rounded-xl text-xs font-black bg-blue-600 hover:bg-blue-700 text-white cursor-pointer disabled:opacity-50"
              >
                {isSavingCat ? 'Saving...' : editingCatTarget ? 'Save' : 'Save Category'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* =====================================================================
          IMMUTABLE AUDIT LOG MODAL
          ===================================================================== */}
      {isAuditModalOpen && (
        <div
          onClick={e => {
            if (e.target === e.currentTarget) setIsAuditModalOpen(false);
          }}
          className="fixed inset-0 z-[94] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl max-h-[85vh] overflow-hidden flex flex-col"
          >
            <div className="px-6 py-4 bg-blue-700 text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <History className="w-5 h-5" />
                <h3 className="font-bold text-base">Immutable Audit Log ({auditLogs.length})</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsAuditModalOpen(false)}
                className="p-1 hover:bg-white/20 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <DragScrollDiv className="overflow-auto flex-1">
              {auditLogs.length === 0 ? (
                <div className="py-12 text-center text-slate-400 text-xs">No audit events recorded yet.</div>
              ) : (
                <table className="w-full min-w-[780px] text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase text-[10px] sticky top-0">
                    <tr>
                      <th className="py-2.5 px-3">Server Time</th>
                      <th className="py-2.5 px-3">Who</th>
                      <th className="py-2.5 px-3">Module / Action</th>
                      <th className="py-2.5 px-3">Party / Ref</th>
                      <th className="py-2.5 px-3 text-right">Amount / Qty</th>
                      <th className="py-2.5 px-3">Computer</th>
                      <th className="py-2.5 px-3">Hash</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {auditLogs.map(log => (
                      <tr key={log.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                          {formatKhataDateTime(String(log.serverTimestamp || log.timestamp || log.createdAt || ''), log.serverTimestamp || log.timestamp || log.createdAt)}
                        </td>
                        <td className="py-2.5 px-3 font-bold text-slate-800">{log.who}</td>
                        <td className="py-2.5 px-3">
                          <span className="px-1.5 py-0.5 rounded bg-purple-50 border border-purple-200 text-[10px] font-bold text-purple-800">
                            {log.module}:{log.action}
                          </span>
                          {log.detail && <div className="text-[11px] text-slate-600 mt-0.5">{log.detail}</div>}
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-slate-900">{log.partyName || '-'}</td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold">
                          {log.amount !== undefined
                            ? formatCurrency(log.amount, settings.currency)
                            : log.totalPairs !== undefined
                              ? `${log.totalPairs} Pr`
                              : '-'}
                        </td>
                        <td className="py-2.5 px-3 text-[11px] text-slate-500">{log.computer}</td>
                        <td className="py-2.5 px-3 font-mono text-[10px] text-slate-500">{log.entryHash || '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </DragScrollDiv>
          </div>
        </div>
      )}

      {/* FULL ITEMISED CREATE / EDIT ADVANCE BILL MODAL (Party Ledger + Advance Bills + Stock) */}
      {isAdvBillModalOpen && (
        <div
          onClick={e => {
            if (e.target === e.currentTarget && !isSavingAdvBill) setIsAdvBillModalOpen(false);
          }}
          className="fixed inset-0 z-[85] flex items-center justify-center p-2 sm:p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto"
        >
          <form
            noValidate
            onSubmit={handleSaveAdvBill}
            onClick={e => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl overflow-hidden my-auto max-h-[94vh] flex flex-col border border-slate-200"
          >
            <div className="px-5 py-3.5 bg-blue-700 text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <Receipt className="w-5 h-5 shrink-0" />
                <div className="min-w-0">
                  <h3 className="font-black text-base truncate">
                    {editingAdvBill
                      ? 'Edit Advance Bill (Updates Ledger, Bills & Stock)'
                      : 'Add Advance Bill (Saves to Party Ledger & Advance Bills)'}
                  </h3>
                  <p className="text-[11px] text-blue-100 truncate">
                    Multi-size / rate rows supported &bull; Automatic Stock sync &amp; [+ Plus] / [- Minus] toggle
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => !isSavingAdvBill && setIsAdvBillModalOpen(false)}
                className="p-1.5 hover:bg-white/20 rounded-lg cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1 text-xs">
              {(() => {
                const applyAdvBillAiData = (data: ExtractedBillData, attachment?: BillAttachment | null) => {
                  if (attachment) {
                    setAdvBillAttachments(prev => (prev.some(a => a.id === attachment.id) ? prev : [...prev, attachment]));
                  }
                  if (data.billNo) setAdvBillNo(data.billNo);
                  if (data.billDate) setAdvBillDate(data.billDate);
                  if (data.notes) setAdvBillDetails(data.notes);
                  if (data.direction === 'give') setAdvBillMode('advance_given');
                  if (data.direction === 'take') setAdvBillMode('advance_recovered');
                  if (data.partyName) {
                    const matched = matchPartyByExtractedName(data.partyName, advanceParties);
                    if (matched) {
                      setAdvBillPartyId(matched.id);
                      const priorBal = computePriorBalanceForAdvParty(matched.id, editingAdvBill?.id);
                      setAdvBillAdvBeforeInput(String(Math.max(0, priorBal)));
                      setAdvBillPreBalanceInput(String(priorBal));
                    }
                  }
                  if (data.totalAmount > 0) {
                    setAdvBillRandomAmount(String(data.totalAmount));
                  }
                  if (data.items.length > 0) {
                    const now = Date.now();
                    setAdvBillItems(
                      data.items.map((it, idx) => {
                        const hasQty = it.qty > 0;
                        const hasRate = it.rate > 0;
                        const hasAmt = it.amount > 0;
                        const resolvedQty = hasQty ? String(it.qty) : '';
                        const resolvedRate = hasRate
                          ? String(it.rate)
                          : !hasQty && hasAmt
                            ? String(it.amount)
                            : hasQty && hasAmt
                              ? String(Number((it.amount / it.qty).toFixed(2)))
                              : '';
                        return {
                          id: `adv-ai-${now}-${idx}`,
                          rowType: it.rowType === 'minus' ? 'minus' : 'plus',
                          article: it.article || '',
                          size: it.size || 'Standard',
                          qty: resolvedQty,
                          rate: resolvedRate
                        };
                      })
                    );
                  } else if (data.totalAmount > 0) {
                    setAdvBillItems([
                      {
                        id: `adv-ai-${Date.now()}`,
                        rowType: 'plus',
                        article: data.notes || 'Bill Item',
                        size: 'Standard',
                        qty: '',
                        rate: String(data.totalAmount)
                      }
                    ]);
                  }
                };

                return (
                  <>
                    <AiBillFillBar
                      compact={advBillEntryKind === 'random_entry'}
                      existingAttachments={advBillAttachments}
                      contextHint={{
                        ledgerScope: 'advance',
                        entryKind: advBillEntryKind,
                        knownParties: advanceParties.map(p => p.name),
                        currency: settings.currency
                      }}
                      matchedPartyLabel={advanceParties.find(p => p.id === advBillPartyId)?.name}
                      onAttachmentOnly={att => {
                        setAdvBillAttachments(prev => (prev.some(a => a.id === att.id) ? prev : [...prev, att]));
                      }}
                      onApplyExtracted={applyAdvBillAiData}
                    />

                    {/* Entry Type Toggle: Create Bill vs Random Entry (Available in Both Add & Edit) */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 rounded-xl bg-slate-50 border border-slate-200 p-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setAdvBillEntryKind('bill');
                          if (!advBillNo.trim()) setAdvBillNo(nextAutoAdvanceRef);
                        }}
                        className={`flex flex-col items-start px-3 py-2 rounded-lg border-2 cursor-pointer transition text-left ${
                          advBillEntryKind === 'bill'
                            ? 'bg-blue-50 border-blue-600 text-blue-900 shadow-2xs'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <div className="font-black text-xs uppercase tracking-wide">CREATE BILL (Gloves / Items)</div>
                        <div className="text-[10px] font-semibold opacity-75">Saves to Party Ledger + Advance Bills + Stock</div>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAdvBillEntryKind('random_entry');
                          if (!advBillRandomAmount && advBillCalculations.netBillTotal > 0) {
                            setAdvBillRandomAmount(String(Math.abs(advBillCalculations.netBillTotal)));
                          }
                        }}
                        className={`flex flex-col items-start px-3 py-2 rounded-lg border-2 cursor-pointer transition text-left ${
                          advBillEntryKind === 'random_entry'
                            ? 'bg-emerald-50 border-emerald-600 text-emerald-900 shadow-2xs'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <div className="font-black text-xs uppercase tracking-wide">RANDOM ENTRY (Sirf Ledger)</div>
                        <div className="text-[10px] font-semibold opacity-75">Detail &amp; Amount only — No Qty/Rate, Not in Bills</div>
                      </button>
                    </div>

                    {/* [ You Gave ] / [ You Got ] Direction Toggle */}
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-black uppercase tracking-wide text-slate-700">
                        Bill Ledger Side *
                      </span>
                      <div className="grid grid-cols-2 gap-2 flex-1 max-w-sm">
                        <button
                          type="button"
                          onClick={() => setAdvBillMode('advance_given')}
                          className={`py-2 px-3 rounded-xl text-xs font-black border-2 transition cursor-pointer ${
                            advBillMode === 'advance_given'
                              ? 'bg-[#DC2626] text-white border-[#DC2626] shadow-xs'
                              : 'bg-white text-[#DC2626] border-red-200 hover:bg-red-50'
                          }`}
                        >
                          You Gave
                        </button>
                        <button
                          type="button"
                          onClick={() => setAdvBillMode('advance_recovered')}
                          className={`py-2 px-3 rounded-xl text-xs font-black border-2 transition cursor-pointer ${
                            advBillMode === 'advance_recovered'
                              ? 'bg-[#16A34A] text-white border-[#16A34A] shadow-xs'
                              : 'bg-white text-[#16A34A] border-green-200 hover:bg-green-50'
                          }`}
                        >
                          You Got
                        </button>
                      </div>
                    </div>

                    {advBillEntryKind === 'random_entry' ? (
                      <div className="space-y-4">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
                          <div>
                            <label className="block font-bold text-slate-700 mb-1">Advance Party *</label>
                            <select
                              required
                              value={advBillPartyId}
                              onChange={e => setAdvBillPartyId(e.target.value)}
                              className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-bold text-slate-900 text-xs"
                            >
                              {advanceParties.map(p => (
                                <option key={p.id} value={p.id}>
                                  {p.name} ({getAdvanceCategoryLabel(p.category, advanceCustomCategories, settings.ledgerCategoryMeta)})
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block font-bold text-slate-700 mb-1">Date *</label>
                            <DateInputDMY
                              required
                              value={advBillDate}
                              onChange={setAdvBillDate}
                              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-slate-900 text-xs"
                            />
                          </div>
                          <div>
                            <label className="block font-bold text-slate-700 mb-1">Bill / Slip No. (Optional)</label>
                            <input
                              type="text"
                              value={advBillNo}
                              onChange={e => setAdvBillNo(e.target.value)}
                              placeholder="Optional reference"
                              className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-bold text-slate-900 text-xs"
                            />
                          </div>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block font-bold text-slate-700 mb-1">Amount ({settings.currency}) *</label>
                            <input
                              type="number"
                              min={0}
                              step="any"
                              value={advBillRandomAmount}
                              onChange={e => setAdvBillRandomAmount(e.target.value)}
                              onFocus={e => e.target.select()}
                              placeholder="Enter amount..."
                              className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-black text-base"
                            />
                          </div>
                          <div>
                            <label className="block font-bold text-slate-700 mb-1">Detail *</label>
                            <input
                              type="text"
                              value={advBillDetails}
                              onChange={e => setAdvBillDetails(e.target.value)}
                              placeholder="e.g. sameed waly / Cash Advance"
                              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                            />
                          </div>
                        </div>
                        <BillAttachmentsField
                          attachments={advBillAttachments}
                          onChange={setAdvBillAttachments}
                          disabled={isSavingAdvBill}
                          aiContextHint={{
                            ledgerScope: 'advance',
                            entryKind: 'random_entry',
                            knownParties: advanceParties.map(p => p.name),
                            currency: settings.currency
                          }}
                          onAiExtracted={data => applyAdvBillAiData(data)}
                        />
                      </div>
                    ) : (
                      <>

              {/* Header Fields */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Advance Party *</label>
                  <select
                    required
                    value={advBillPartyId}
                    onChange={e => {
                      const nextId = e.target.value;
                      setAdvBillPartyId(nextId);
                      const priorBal = computePriorBalanceForAdvParty(nextId, editingAdvBill?.id);
                      setAdvBillAdvBeforeInput(String(Math.max(0, priorBal)));
                      setAdvBillPreBalanceInput(String(priorBal));
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-bold text-slate-900 text-xs"
                  >
                    {advanceParties.map(p => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({getAdvanceCategoryLabel(p.category, advanceCustomCategories, settings.ledgerCategoryMeta)})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Bill No. *</label>
                  <input
                    type="text"
                    required
                    value={advBillNo}
                    onChange={e => setAdvBillNo(e.target.value)}
                    placeholder="ADV-001"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-black text-slate-900 text-xs"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Bill Date *</label>
                  <DateInputDMY
                    required
                    value={advBillDate}
                    onChange={setAdvBillDate}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-slate-900 text-xs"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Details / Notes</label>
                  <input
                    type="text"
                    value={advBillDetails}
                    onChange={e => setAdvBillDetails(e.target.value)}
                    placeholder="Optional note..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-slate-900 text-xs"
                  />
                </div>
              </div>

              {/* Bill Items Table */}
              <div className="rounded-xl border border-slate-200 overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-100 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <span className="font-black uppercase text-[11px] text-slate-700">
                    Bill Items (Article / Size / Qty / Rate / Amount)
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setAdvBillItems(prev => [
                          ...prev,
                          { id: `adv-it-${Date.now()}-${Math.random()}`, rowType: 'plus', article: '', size: 'Standard', qty: '', rate: '' }
                        ])
                      }
                      className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-black text-[11px] cursor-pointer shadow-2xs"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>+ Add Item Row</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setAdvBillItems(prev => [
                          ...prev,
                          { id: `adv-it-${Date.now()}-${Math.random()}`, rowType: 'minus', article: '', size: 'Standard', qty: '', rate: '' }
                        ])
                      }
                      className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-black text-[11px] cursor-pointer shadow-2xs"
                    >
                      <Minus className="w-3.5 h-3.5" />
                      <span>- Minus Item Row</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setAdvBillAdvanceRows(prev => [
                          ...prev,
                          { id: `adv-ded-${Date.now()}-${Math.random()}`, description: 'Advance Deducted', amount: '' }
                        ])
                      }
                      className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-black text-[11px] cursor-pointer shadow-2xs"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>+ Advance Row</span>
                    </button>
                  </div>
                </div>
                <DragScrollDiv className="overflow-x-auto">
                  <table className="w-full min-w-[660px] text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 font-bold text-[10px] uppercase text-slate-600">
                      <tr>
                        <th className="py-2 px-2.5 w-24">Type</th>
                        <th className="py-2 px-2.5">Article *</th>
                        <th className="py-2 px-2.5 w-24">Size</th>
                        <th className="py-2 px-2.5 w-24">Qty</th>
                        <th className="py-2 px-2.5 w-24">Rate *</th>
                        <th className="py-2 px-2.5 w-28 text-right">Amount</th>
                        <th className="py-2 px-2 w-10 text-center">Del</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {advBillItems.map((row, idx) => {
                        const isMinus = row.rowType === 'minus';
                        const rowQtyNum = Number(row.qty) || 0;
                        const rowRateNum = Number(row.rate) || 0;
                        const rowAmt = Number((rowQtyNum > 0 ? rowQtyNum * rowRateNum : rowRateNum).toFixed(2));
                        return (
                          <tr key={row.id} className={isMinus ? 'bg-rose-50/75' : 'bg-emerald-50/35'}>
                            <td className="py-2 px-2.5">
                              <button
                                type="button"
                                onClick={() =>
                                  setAdvBillItems(prev =>
                                    prev.map((r, i) =>
                                      i === idx ? { ...r, rowType: r.rowType === 'minus' ? 'plus' : 'minus' } : r
                                    )
                                  )
                                }
                                title={isMinus ? 'Click to switch to + Plus' : 'Click to switch to - Minus'}
                                className={`inline-flex items-center px-2 py-1 rounded-md text-[10px] font-black uppercase border cursor-pointer transition whitespace-nowrap ${
                                  isMinus
                                    ? 'bg-rose-600 text-white border-rose-700 hover:bg-rose-700'
                                    : 'bg-emerald-600 text-white border-emerald-700 hover:bg-emerald-700'
                                }`}
                              >
                                {isMinus ? '[- Minus]' : '[+ Plus]'}
                              </button>
                            </td>
                            <td className="py-2 px-2.5">
                              <input
                                type="text"
                                list="adv-bill-articles"
                                value={row.article}
                                onChange={e => {
                                  const v = e.target.value;
                                  setAdvBillItems(prev => prev.map((r, i) => (i === idx ? { ...r, article: v } : r)));
                                }}
                                placeholder={isMinus ? 'Returned goods / deduction...' : 'e.g. 4 Way Black'}
                                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold"
                              />
                            </td>
                            <td className="py-2 px-2.5">
                              <input
                                type="text"
                                list="adv-bill-sizes"
                                value={row.size}
                                onChange={e => {
                                  const v = e.target.value;
                                  setAdvBillItems(prev => prev.map((r, i) => (i === idx ? { ...r, size: v } : r)));
                                }}
                                placeholder="Standard"
                                className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white font-mono"
                              />
                            </td>
                            <td className="py-2 px-2.5">
                              <input
                                type="number"
                                min={0}
                                step="any"
                                value={row.qty}
                                onChange={e => {
                                  const v = e.target.value;
                                  setAdvBillItems(prev => prev.map((r, i) => (i === idx ? { ...r, qty: v } : r)));
                                }}
                                onFocus={e => e.target.select()}
                                placeholder="0"
                                className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white font-mono font-bold text-right"
                              />
                            </td>
                            <td className="py-2 px-2.5">
                              <input
                                type="number"
                                min={0}
                                step="any"
                                value={row.rate}
                                onChange={e => {
                                  const v = e.target.value;
                                  setAdvBillItems(prev => prev.map((r, i) => (i === idx ? { ...r, rate: v } : r)));
                                }}
                                onFocus={e => e.target.select()}
                                placeholder="0"
                                className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white font-mono font-bold text-right"
                              />
                            </td>
                            <td
                              className={`py-2 px-2.5 text-right font-mono font-black whitespace-nowrap ${
                                isMinus ? 'text-[#DC2626]' : 'text-slate-900'
                              }`}
                            >
                              {isMinus ? `- ${formatCurrency(rowAmt, settings.currency)}` : formatCurrency(rowAmt, settings.currency)}
                            </td>
                            <td className="py-2 px-2 text-center">
                              {advBillItems.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => setAdvBillItems(prev => prev.filter((_, i) => i !== idx))}
                                  className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                                  title="Remove row"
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
                <datalist id="adv-bill-articles">
                  {articleSuggestions.map(art => (
                    <option key={art} value={art} />
                  ))}
                </datalist>
                <datalist id="adv-bill-sizes">
                  <option value="Standard" />
                  <option value="S" />
                  <option value="M" />
                  <option value="L" />
                  <option value="XL" />
                  <option value="2XL" />
                </datalist>
              </div>

              {/* Additional Expenses / Freight / Discounts (Non-Stock) */}
              <div className="rounded-xl border border-slate-200 overflow-hidden">
                <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
                  <span className="font-black uppercase text-[11px] text-slate-700">
                    Additional Expenses / Freight / Discounts (Non-Stock)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setAdvBillAdjustments(prev => [
                        ...prev,
                        { id: `adv-adj-${Date.now()}-${Math.random()}`, category: 'Expense', description: '', sign: 'plus', amount: '' }
                      ])
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 font-bold text-[11px] cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Add Expense / Discount</span>
                  </button>
                </div>
                {advBillAdjustments.length > 0 && (
                  <div className="p-3 space-y-2 bg-white">
                    {advBillAdjustments.map((adj, idx) => (
                      <div key={adj.id} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                        <div className="sm:col-span-3">
                          <select
                            value={adj.category}
                            onChange={e => {
                              const v = e.target.value as ExportBillAdjustmentCategory;
                              setAdvBillAdjustments(prev => prev.map((x, i) => (i === idx ? { ...x, category: v } : x)));
                            }}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-bold text-xs"
                          >
                            {BILL_ADJUSTMENT_CATEGORIES.map(c => (
                              <option key={c} value={c}>{c}</option>
                            ))}
                          </select>
                        </div>
                        <div className="sm:col-span-4">
                          <input
                            type="text"
                            value={adj.description}
                            onChange={e => {
                              const v = e.target.value;
                              setAdvBillAdjustments(prev => prev.map((x, i) => (i === idx ? { ...x, description: v } : x)));
                            }}
                            placeholder="Description (e.g. Freight / Discount)"
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <button
                            type="button"
                            onClick={() =>
                              setAdvBillAdjustments(prev =>
                                prev.map((x, i) =>
                                  i === idx ? { ...x, sign: x.sign === 'minus' ? 'plus' : 'minus' } : x
                                )
                              )
                            }
                            className={`w-full py-1.5 rounded-lg font-black text-[11px] border cursor-pointer ${
                              adj.sign === 'minus'
                                ? 'bg-rose-50 text-rose-700 border-rose-300'
                                : 'bg-emerald-50 text-emerald-700 border-emerald-300'
                            }`}
                          >
                            {adj.sign === 'minus' ? '- Minus' : '+ Plus'}
                          </button>
                        </div>
                        <div className="sm:col-span-2">
                          <input
                            type="number"
                            min={0}
                            step="any"
                            value={adj.amount}
                            onChange={e => {
                              const v = e.target.value;
                              setAdvBillAdjustments(prev => prev.map((x, i) => (i === idx ? { ...x, amount: v } : x)));
                            }}
                            placeholder="Amount"
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 font-mono font-bold text-right text-xs"
                          />
                        </div>
                        <div className="sm:col-span-1 text-right">
                          <button
                            type="button"
                            onClick={() => setAdvBillAdjustments(prev => prev.filter((_, i) => i !== idx))}
                            className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Advance Rows */}
              {advBillAdvanceRows.length > 0 && (
                <div className="rounded-xl border-2 border-blue-300 bg-blue-50/70 overflow-hidden">
                  <div className="px-4 py-2 bg-blue-700 text-white font-black text-[11px] uppercase flex items-center justify-between">
                    <span>Advance Rows (Deducted From Bill Total)</span>
                    <span className="font-mono">- {formatCurrency(advBillCalculations.advanceDeducted, settings.currency)}</span>
                  </div>
                  <div className="p-3 space-y-2">
                    {advBillAdvanceRows.map((ar, idx) => (
                      <div key={ar.id} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-white border border-blue-200 rounded-lg p-2">
                        <div className="sm:col-span-2">
                          <span className="inline-block px-2 py-0.5 rounded bg-blue-100 text-blue-800 border border-blue-300 text-[10px] font-black uppercase">
                            ADVANCE -
                          </span>
                        </div>
                        <div className="sm:col-span-6">
                          <input
                            type="text"
                            value={ar.description}
                            onChange={e => {
                              const v = e.target.value;
                              setAdvBillAdvanceRows(prev => prev.map((x, i) => (i === idx ? { ...x, description: v } : x)));
                            }}
                            placeholder="Advance description"
                            className="w-full px-2.5 py-1.5 rounded-lg border border-blue-300 text-xs font-semibold"
                          />
                        </div>
                        <div className="sm:col-span-3">
                          <input
                            type="number"
                            min={0}
                            step="any"
                            value={ar.amount}
                            onChange={e => {
                              const v = e.target.value;
                              setAdvBillAdvanceRows(prev => prev.map((x, i) => (i === idx ? { ...x, amount: v } : x)));
                            }}
                            placeholder="Amount"
                            className="w-full px-2.5 py-1.5 rounded-lg border border-blue-300 font-mono font-bold text-right text-blue-800 text-xs"
                          />
                        </div>
                        <div className="sm:col-span-1 text-right">
                          <button
                            type="button"
                            onClick={() => setAdvBillAdvanceRows(prev => prev.filter((_, i) => i !== idx))}
                            className="p-1.5 text-blue-600 hover:text-rose-700 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Compact Bill Summary (Zero lines hidden; Net Bill Amount & Final Balance always visible) */}
              <div className="space-y-2">
                <div className="flex flex-wrap gap-1.5">
                  {!(advBillCalculations.advBefore > 0 || advBillCalculations.advanceDeducted > 0 || advBillOpenedOptional.advTrack) && (
                    <button
                      type="button"
                      onClick={() => setAdvBillOpenedOptional(p => ({ ...p, advTrack: true }))}
                      className="rounded-md border border-blue-200 bg-blue-50 hover:bg-blue-100 px-2.5 py-1 text-[11px] font-bold text-blue-700 cursor-pointer"
                    >
                      + Advance Deduction / Prev Adv
                    </button>
                  )}
                  {!(Math.abs(advBillCalculations.preBalance) >= 0.005 || advBillOpenedOptional.preBal) && (
                    <button
                      type="button"
                      onClick={() => setAdvBillOpenedOptional(p => ({ ...p, preBal: true }))}
                      className="rounded-md border border-slate-300 bg-white hover:bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-700 cursor-pointer"
                    >
                      + Previous Balance
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  {(advBillCalculations.advBefore > 0 ||
                    advBillCalculations.advanceDeducted > 0 ||
                    Math.abs(advBillCalculations.preBalance) >= 0.005 ||
                    advBillOpenedOptional.advTrack ||
                    advBillOpenedOptional.preBal) && (
                    <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-3 space-y-2.5">
                      {(advBillCalculations.advBefore > 0 || advBillCalculations.advanceDeducted > 0 || advBillOpenedOptional.advTrack) && (
                        <>
                          <div>
                            <label className="block text-[10px] font-black uppercase text-blue-800 mb-1">
                              Total Advance Previously ({settings.currency})
                            </label>
                            <input
                              type="number"
                              step="any"
                              value={advBillAdvBeforeInput}
                              onChange={e => setAdvBillAdvBeforeInput(e.target.value)}
                              className="w-full px-2.5 py-1.5 rounded-lg border border-blue-300 bg-white font-mono font-bold text-xs text-slate-900"
                            />
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            {advBillCalculations.advanceDeducted > 0 && (
                              <div>
                                <span className="block text-[10px] font-black uppercase text-blue-800 mb-1">Advance Deducted In This Bill</span>
                                <div className="px-2.5 py-1.5 rounded-lg border border-blue-200 bg-white font-mono font-black text-xs text-blue-700">
                                  - {formatCurrency(advBillCalculations.advanceDeducted, settings.currency)}
                                </div>
                              </div>
                            )}
                            {Math.abs(advBillCalculations.advRemaining) >= 0.005 && (
                              <div>
                                <span className="block text-[10px] font-black uppercase text-blue-800 mb-1">Remaining Advance Balance</span>
                                <div className="px-2.5 py-1.5 rounded-lg border border-blue-200 bg-white font-mono font-black text-xs text-slate-900">
                                  {formatCurrency(Math.abs(advBillCalculations.advRemaining), settings.currency)}
                                </div>
                              </div>
                            )}
                          </div>
                        </>
                      )}
                      {(Math.abs(advBillCalculations.preBalance) >= 0.005 || advBillOpenedOptional.preBal) && (
                        <div>
                          <label className="block text-[10px] font-black uppercase text-slate-700 mb-1">Previous Balance</label>
                          <input
                            type="number"
                            step="any"
                            value={advBillPreBalanceInput}
                            onChange={e => setAdvBillPreBalanceInput(e.target.value)}
                            onBlur={() => {
                              if (Math.abs(Number(advBillPreBalanceInput) || 0) < 0.005) {
                                setAdvBillOpenedOptional(p => ({ ...p, preBal: false }));
                              }
                            }}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs"
                          />
                        </div>
                      )}
                    </div>
                  )}

                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2 lg:col-start-2">
                    {advBillCalculations.totalPlusAmount > 0 && advBillCalculations.totalMinusAmount > 0 && (
                      <div className="flex justify-between text-xs font-bold text-slate-700">
                        <span>Total Plus Amount:</span>
                        <span className="font-mono font-black">{formatCurrency(advBillCalculations.totalPlusAmount, settings.currency)}</span>
                      </div>
                    )}
                    {advBillCalculations.totalMinusAmount > 0 && (
                      <div className="flex justify-between text-xs font-bold text-rose-700">
                        <span>Total Minus Amount:</span>
                        <span className="font-mono font-black">- {formatCurrency(advBillCalculations.totalMinusAmount, settings.currency)}</span>
                      </div>
                    )}
                    {advBillCalculations.totalPairs > 0 && (
                      <div className="flex justify-between text-xs font-bold text-slate-700">
                        <span>Total Gloves Pairs:</span>
                        <span className="font-mono font-black">{advBillCalculations.totalPairs.toLocaleString()} Pairs</span>
                      </div>
                    )}
                    {(advBillCalculations.adjPlus > 0 || advBillCalculations.adjMinus > 0) && Math.abs(advBillCalculations.glovesAmount) >= 0.005 && (
                      <div className="flex justify-between text-xs font-bold text-slate-700">
                        <span>Total Gloves Amount:</span>
                        <span className="font-mono font-black">
                          {advBillCalculations.glovesAmount < 0 ? '- ' : ''}{formatCurrency(Math.abs(advBillCalculations.glovesAmount), settings.currency)}
                        </span>
                      </div>
                    )}
                    {advBillCalculations.adjPlus > 0 && (
                      <div className="flex justify-between text-xs font-bold text-emerald-700">
                        <span>+ Additional Expenses / Freight:</span>
                        <span className="font-mono font-black">+ {formatCurrency(advBillCalculations.adjPlus, settings.currency)}</span>
                      </div>
                    )}
                    {advBillCalculations.adjMinus > 0 && (
                      <div className="flex justify-between text-xs font-bold text-rose-700">
                        <span>- Discounts / Deductions:</span>
                        <span className="font-mono font-black">- {formatCurrency(advBillCalculations.adjMinus, settings.currency)}</span>
                      </div>
                    )}
                    {advBillCalculations.advanceDeducted > 0 && (
                      <div className="flex justify-between text-xs font-bold text-blue-700">
                        <span>Advance (Deducted):</span>
                        <span className="font-mono font-black">- {formatCurrency(advBillCalculations.advanceDeducted, settings.currency)}</span>
                      </div>
                    )}
                    {Math.abs(advBillCalculations.preBalance) >= 0.005 && (
                      <div className="flex justify-between text-xs font-bold text-slate-700">
                        <span>Previous Balance:</span>
                        <span className="font-mono font-black">
                          {advBillCalculations.preBalance < 0 ? '- ' : ''}{formatCurrency(Math.abs(advBillCalculations.preBalance), settings.currency)}
                        </span>
                      </div>
                    )}
                    <div className="pt-1.5 border-t border-slate-200 flex justify-between items-center">
                      <span className="text-xs font-black text-slate-800">Total Amount:</span>
                      <span className={`text-sm font-mono font-black ${advBillCalculations.netBillTotal < 0 ? 'text-rose-700' : 'text-slate-900'}`}>
                        {advBillCalculations.netBillTotal < 0 ? '- ' : ''}{formatCurrency(Math.abs(advBillCalculations.netBillTotal), settings.currency)}
                      </span>
                    </div>
                    <div className="pt-1.5 border-t border-slate-300 flex justify-between items-center">
                      <span className="text-sm font-black text-slate-900">FINAL BALANCE:</span>
                      <span className={`text-base font-mono font-black ${getBalanceColor(advBillCalculations.autoLedgerBalance).textClass}`}>
                        {advBillCalculations.autoLedgerBalance < 0 ? '- ' : ''}{formatCurrency(Math.abs(advBillCalculations.autoLedgerBalance), settings.currency)} ({getBalanceColor(advBillCalculations.autoLedgerBalance).shortHint})
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <BillAttachmentsField
                attachments={advBillAttachments}
                onChange={setAdvBillAttachments}
                disabled={isSavingAdvBill}
                aiContextHint={{
                  ledgerScope: 'advance',
                  entryKind: 'bill',
                  knownParties: advanceParties.map(p => p.name),
                  currency: settings.currency
                }}
                onAiExtracted={data => {
                  if (data.billNo) setAdvBillNo(data.billNo);
                  if (data.billDate) setAdvBillDate(data.billDate);
                  if (data.notes) setAdvBillDetails(data.notes);
                  if (data.direction === 'give') setAdvBillMode('advance_given');
                  if (data.direction === 'take') setAdvBillMode('advance_recovered');
                  if (data.partyName) {
                    const matched = matchPartyByExtractedName(data.partyName, advanceParties);
                    if (matched) {
                      setAdvBillPartyId(matched.id);
                      const priorBal = computePriorBalanceForAdvParty(matched.id, editingAdvBill?.id);
                      setAdvBillAdvBeforeInput(String(Math.max(0, priorBal)));
                      setAdvBillPreBalanceInput(String(priorBal));
                    }
                  }
                  if (data.items.length > 0) {
                    const now = Date.now();
                    setAdvBillItems(
                      data.items.map((it, idx) => {
                        const hasQty = it.qty > 0;
                        const hasRate = it.rate > 0;
                        const hasAmt = it.amount > 0;
                        const resolvedQty = hasQty ? String(it.qty) : '';
                        const resolvedRate = hasRate
                          ? String(it.rate)
                          : !hasQty && hasAmt
                            ? String(it.amount)
                            : hasQty && hasAmt
                              ? String(Number((it.amount / it.qty).toFixed(2)))
                              : '';
                        return {
                          id: `adv-ai-${now}-${idx}`,
                          rowType: it.rowType === 'minus' ? 'minus' : 'plus',
                          article: it.article || '',
                          size: it.size || 'Standard',
                          qty: resolvedQty,
                          rate: resolvedRate
                        };
                      })
                    );
                  } else if (data.totalAmount > 0) {
                    setAdvBillItems([
                      {
                        id: `adv-ai-${Date.now()}`,
                        rowType: 'plus',
                        article: data.notes || 'Bill Item',
                        size: 'Standard',
                        qty: '',
                        rate: String(data.totalAmount)
                      }
                    ]);
                  }
                }}
              />
                      </>
                    )}
                  </>
                );
              })()}
            </div>

            {advBillError && (
              <div className="px-5 py-2.5 bg-rose-50 border-t border-rose-200 text-xs font-black text-rose-700 flex items-center gap-2 shrink-0">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{advBillError}</span>
              </div>
            )}

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2 shrink-0">
              <button
                type="button"
                disabled={isSavingAdvBill}
                onClick={() => setIsAdvBillModalOpen(false)}
                className="px-4 py-2 rounded-xl font-bold text-slate-600 hover:bg-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSavingAdvBill || !isOnline}
                className={`inline-flex items-center gap-1.5 px-5 py-2 rounded-xl font-black text-white cursor-pointer disabled:opacity-50 ${
                  advBillMode === 'advance_given'
                    ? 'bg-[#DC2626] hover:bg-[#B91C1C]'
                    : 'bg-[#16A34A] hover:bg-[#15803D]'
                }`}
              >
                {isSavingAdvBill ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                <span>
                  {isSavingAdvBill
                    ? 'Saving...'
                    : editingAdvBill
                      ? 'Update Advance Bill'
                      : 'Save Advance Bill'}
                </span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Combine Data Categories Modal */}
      <CombineDataModal
        isOpen={isCombineModalOpen}
        ledgerTitle="Advance Ledger"
        accentTheme="blue"
        categories={categoryTabs.map(c => ({
          key: c.key,
          name: c.name,
          count: categoryCounts[c.key] || 0,
          colorDotClass: c.colorDotClass
        }))}
        initialSelectedKeys={combinedCategoryKeys || []}
        onClose={() => setIsCombineModalOpen(false)}
        onShowCombined={keys => {
          setCombinedCategoryKeys(keys);
          setIsCombineModalOpen(false);
        }}
        onEditCategory={catKey => handleOpenEditCategory(catKey)}
        onDeleteCategory={catKey => handleOpenDeleteCategory(catKey)}
      />

      {/* Link Party to Cutter / Maker / Factory Staff Modal */}
      {linkingParty && (() => {
        const candidates = getPartyLinkCandidates(linkingParty);
        const q = linkSearch.trim().toLowerCase();
        const filteredCandidates = candidates.items.filter(
          item => !q || item.name.toLowerCase().includes(q) || (item.sub || '').toLowerCase().includes(q)
        );
        return (
          <div
            onClick={() => !isSavingLink && setLinkingParty(null)}
            className="fixed inset-0 z-[140] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
          >
            <div
              onClick={e => e.stopPropagation()}
              className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden flex flex-col max-h-[85vh]"
            >
              <div className="px-5 py-4 bg-blue-600 text-white flex items-center justify-between shrink-0">
                <div>
                  <h3 className="font-bold text-base">Link to {candidates.label}</h3>
                  <p className="text-xs text-blue-100">{linkingParty.name}</p>
                </div>
                <button
                  type="button"
                  disabled={isSavingLink}
                  onClick={() => setLinkingParty(null)}
                  className="p-1 hover:bg-white/20 rounded-lg cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-4 border-b border-slate-200 space-y-2.5">
                {linkingParty.linkedTargetName && (
                  <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-xs">
                    <span className="font-bold text-emerald-800">
                      Currently linked to: <strong>{linkingParty.linkedTargetName}</strong>
                    </span>
                    <button
                      type="button"
                      disabled={isSavingLink || !isOnline}
                      onClick={async () => {
                        try {
                          setIsSavingLink(true);
                          await linkAdvancePartyTarget(linkingParty.id, null);
                          setLinkingParty(null);
                        } finally {
                          setIsSavingLink(false);
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-red-200 text-red-600 hover:bg-red-50 font-bold cursor-pointer"
                    >
                      <Unlink className="w-3 h-3" />
                      <span>Unlink</span>
                    </button>
                  </div>
                )}
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    placeholder={`Search ${candidates.label}...`}
                    value={linkSearch}
                    onChange={e => setLinkSearch(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-300 focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="overflow-y-auto divide-y divide-slate-200 flex-1">
                {filteredCandidates.length === 0 ? (
                  <div className="py-10 text-center text-xs text-slate-400">
                    No {candidates.label} records found.
                  </div>
                ) : (
                  filteredCandidates.map(item => {
                    const isLinked = linkingParty.linkedTargetId === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        disabled={isSavingLink || !isOnline}
                        onClick={async () => {
                          try {
                            setIsSavingLink(true);
                            await linkAdvancePartyTarget(linkingParty.id, {
                              targetType: candidates.type,
                              targetId: item.id,
                              targetName: item.name
                            });
                            setLinkingParty(null);
                          } finally {
                            setIsSavingLink(false);
                          }
                        }}
                        className={`w-full px-4 py-3 text-left flex items-center justify-between hover:bg-blue-50/60 transition cursor-pointer ${
                          isLinked ? 'bg-blue-50' : 'bg-white'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 rounded-full bg-blue-100 text-blue-700 font-black text-xs flex items-center justify-center">
                            {getMonogram(item.name)}
                          </div>
                          <div>
                            <div className="text-sm font-bold text-slate-900">{item.name}</div>
                            {item.sub && (
                              <div className="text-[11px] font-semibold text-slate-500 uppercase">{item.sub}</div>
                            )}
                          </div>
                        </div>
                        <span
                          className={`px-3 py-1 rounded-lg text-xs font-bold ${
                            isLinked
                              ? 'bg-emerald-600 text-white'
                              : 'bg-blue-50 text-blue-700 border border-blue-200'
                          }`}
                        >
                          {isLinked ? 'Linked' : 'Link'}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {categoryActionMenu &&
        typeof document !== 'undefined' &&
        createPortal(
          <>
            <div
              onClick={() => setCategoryActionMenu(null)}
              className="fixed inset-0 z-[9990] bg-transparent"
            />
            <div
              ref={categoryActionMenuRef}
              onClick={e => e.stopPropagation()}
              className="fixed z-[9995] w-[160px] rounded-xl border border-slate-200 bg-white shadow-2xl py-1.5"
            >
              <button
                type="button"
                onClick={e => {
                  e.stopPropagation();
                  const targetKey = categoryActionMenu.key;
                  setCategoryActionMenu(null);
                  handleOpenEditCategory(targetKey);
                }}
                className="w-full px-3.5 py-2 text-left text-xs font-bold text-slate-700 hover:bg-blue-50 hover:text-blue-700 flex items-center gap-2 cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>Edit</span>
              </button>
              <button
                type="button"
                onClick={e => {
                  e.stopPropagation();
                  const targetKey = categoryActionMenu.key;
                  setCategoryActionMenu(null);
                  handleOpenDeleteCategory(targetKey);
                }}
                className="w-full px-3.5 py-2 text-left text-xs font-bold text-rose-600 hover:bg-rose-50 flex items-center gap-2 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete</span>
              </button>
            </div>
          </>,
          document.body
        )}

      {partyActionMenu &&
        typeof document !== 'undefined' &&
        createPortal(
          <>
            <div
              onClick={() => setPartyActionMenu(null)}
              className="fixed inset-0 z-[9990] bg-transparent"
            />
            <div
              ref={partyActionMenuRef}
              onClick={e => e.stopPropagation()}
              className="fixed z-[9995] w-[152px] rounded-xl border border-slate-200 bg-white shadow-2xl py-1.5"
            >
              <button
                type="button"
                disabled={!isOnline}
                onClick={e => {
                  e.stopPropagation();
                  const target = partyActionMenu.party;
                  setPartyActionMenu(null);
                  setPendingEditParty(target);
                }}
                className="w-full px-3.5 py-2 text-left text-xs font-bold text-slate-700 hover:bg-blue-50 hover:text-blue-700 flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>Edit</span>
              </button>
              <button
                type="button"
                disabled={!isOnline}
                onClick={e => {
                  e.stopPropagation();
                  const target = partyActionMenu.party;
                  setPartyActionMenu(null);
                  setPartyToDelete(target);
                }}
                className="w-full px-3.5 py-2 text-left text-xs font-bold text-rose-600 hover:bg-rose-50 flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete</span>
              </button>
            </div>
          </>,
          document.body
        )}

      {/* Edit Advance Party Admin Code Verification */}
      <AdminDeleteCodeModal
        isOpen={Boolean(pendingEditParty)}
        mode="edit"
        skipConfirmStep
        title="Admin Code Required to Edit Party"
        itemLabel={pendingEditParty ? `${pendingEditParty.name} (Advance)` : ''}
        description="Enter Admin Code to open and edit this Advance party."
        confirmButtonLabel="Verify & Edit"
        wrongKeyMessage="Wrong Admin Code. Edit cancelled."
        onClose={() => setPendingEditParty(null)}
        onConfirm={() => {
          if (!pendingEditParty) return;
          const target = pendingEditParty;
          setPendingEditParty(null);
          openAddPartyModal(target);
        }}
      />

      {/* Delete Advance Party Confirmation (with Admin Delete Code + safe unlink note) */}
      <AdminDeleteCodeModal
        isOpen={Boolean(partyToDelete)}
        title="Delete Advance Party?"
        itemLabel={
          partyToDelete
            ? `${partyToDelete.name} (${advanceEntries.filter(e => e.partyId === partyToDelete.id).length} advance entries)`
            : ''
        }
        description={
          partyToDelete
            ? `Are you sure you want to delete "${partyToDelete.name}" and its ${
                advanceEntries.filter(e => e.partyId === partyToDelete.id).length
              } advance entries? Only this Advance Ledger party will be deleted; any linked Cutter, Maker, or Factory Staff profile will stay intact.`
            : ''
        }
        confirmButtonLabel="Delete Party"
        onClose={() => setPartyToDelete(null)}
        onConfirm={async reason => {
          if (!partyToDelete) return;
          const deletingId = partyToDelete.id;
          await deleteAdvanceParty(deletingId, { reason });
          if (selectedPartyId === deletingId) {
            setSelectedPartyId(null);
            setKhataSearch('');
          }
          setPartyToDelete(null);
        }}
      />

      {/* Bulk Delete Selected Advance Parties (Admin Delete Code Protected) */}
      <AdminDeleteCodeModal
        isOpen={isBulkAdvancePartyDeleteOpen}
        title="Delete Selected Items?"
        itemLabel={`${selectedAdvancePartyIds.length} Advance Party(s)`}
        description="Selected advance parties and their advance entries will be deleted. Any linked Cutter, Maker, or Factory Staff profile will stay intact."
        confirmButtonLabel={`Delete Selected (${selectedAdvancePartyIds.length})`}
        onClose={() => setIsBulkAdvancePartyDeleteOpen(false)}
        onConfirm={async reason => {
          let count = 0;
          for (const id of [...selectedAdvancePartyIds]) {
            await deleteAdvanceParty(id, { reason });
            if (selectedPartyId === id) {
              setSelectedPartyId(null);
              setKhataSearch('');
            }
            count++;
          }
          setSelectedAdvancePartyIds([]);
          setIsAdvanceDeleteMode(false);
          setIsBulkAdvancePartyDeleteOpen(false);
          showToast(`${count} Items Deleted Successfully`);
        }}
      />

      {/* Delete Single Advance Entry Confirmation */}
      <ActionConfirmModal
        isOpen={Boolean(entryToDelete)}
        mode="confirm"
        title="Delete Advance Entry?"
        message="Do you want to delete this advance entry? The Advance Ledger balance and any linked Cutter, Maker, or Staff ledger will recalculate automatically."
        itemLabel={
          entryToDelete
            ? `${entryToDelete.partyName} — ${formatCurrency(Math.abs(entryToDelete.amount), settings.currency)} (${entryToDelete.detail})`
            : undefined
        }
        onClose={() => setEntryToDelete(null)}
        onConfirm={async () => {
          if (!entryToDelete) return;
          await deleteAdvanceEntry(entryToDelete.id);
          setEntryToDelete(null);
        }}
      />

      {/* Edit Advance Category Password Verification */}
      <AdminDeleteCodeModal
        isOpen={Boolean(pendingEditCategory)}
        mode="edit"
        skipConfirmStep
        title="Password Required to Edit Category"
        itemLabel={pendingEditCategory ? `${pendingEditCategory.name} (Advance)` : ''}
        inputLabel="Admin Code / Password *"
        description="Enter Password / Admin Code to edit this Advance category."
        confirmButtonLabel="Verify & Edit"
        wrongKeyMessage="Incorrect password / Admin Code (Password ghalat hai). Edit cancelled."
        onClose={() => setPendingEditCategory(null)}
        onConfirm={() => {
          if (!pendingEditCategory) return;
          const target = pendingEditCategory;
          setPendingEditCategory(null);
          setEditingCatTarget({ key: target.key, name: target.name, color: target.color });
          setNewCatName(target.name);
          setNewCatColor(target.color);
          setCatError('');
          setIsAddCatOpen(true);
        }}
      />

      {/* Delete Advance Category Password Verification */}
      <AdminDeleteCodeModal
        isOpen={Boolean(categoryToDelete)}
        mode="delete"
        skipConfirmStep
        title="Password Required to Delete Category"
        itemLabel={
          categoryToDelete
            ? `${categoryToDelete.name} (${categoryToDelete.count} ${categoryToDelete.count === 1 ? 'Party' : 'Parties'})`
            : ''
        }
        inputLabel="Admin Code / Password *"
        description={
          categoryToDelete
            ? categoryToDelete.count > 0
              ? `This category has ${categoryToDelete.count} ${categoryToDelete.count === 1 ? 'party' : 'parties'}. No party will be deleted — all parties will stay safe under All. Enter Password / Admin Code to delete this category.`
              : 'Only this category will be deleted from Advance Ledger. Enter Password / Admin Code to confirm delete.'
            : ''
        }
        confirmButtonLabel="Verify & Delete"
        wrongKeyMessage="Incorrect password / Admin Code (Password ghalat hai). Delete cancelled."
        onClose={() => setCategoryToDelete(null)}
        onConfirm={async () => {
          if (!categoryToDelete) return;
          const target = categoryToDelete;
          await deleteLedgerCategory({
            scope: 'advance',
            categoryKey: target.key,
            moveToKey: 'all'
          });
          if (activeCategory === target.key) {
            setActiveCategory('all');
          }
          if (combinedCategoryKeys) {
            const next = combinedCategoryKeys.filter(k => k !== target.key);
            setCombinedCategoryKeys(next.length >= 2 ? next : null);
          }
          setCategoryToDelete(null);
        }}
      />

      {/* 5-Column View Report Modal (All Advance Categories) */}
      <OrangeViewReportModal
        isOpen={isOrangeReportOpen}
        title={`${activeCategoryName} — Advance Report`}
        currency={settings.currency}
        companyName={settings.factoryName}
        initialIncludeZeroBalance={orangeReportIncludeZero}
        initialFilterMode={orangeReportFilterMode}
        rows={filteredPartyRows.map(r => ({
          id: r.party.id,
          partyName: r.party.name,
          category: r.categoryLabel,
          lastActivity: r.lastActivityDate || r.lastActivityTs,
          youGave: r.totalGiven,
          youGot: r.totalRecovered,
          balance: r.balance
        }))}
        onClose={() => setIsOrangeReportOpen(false)}
      />

      {/* View Report Options Prompt (4 Options matching PDF) */}
      <AllPartiesPdfOptionsModal
        isOpen={isReportOptionsOpen}
        mode="report"
        title="Advance Ledger — View Report"
        subtitle="Choose which parties to show in View Report:"
        totalCount={filteredPartyRows.length}
        zeroCount={filteredPartyRows.filter(r => Math.abs(Number(r.balance) || 0) < 0.005).length}
        youWillGetCount={filteredPartyRows.filter(r => (Number(r.balance) || 0) > 0.005).length}
        youWillGiveCount={filteredPartyRows.filter(r => (Number(r.balance) || 0) < -0.005).length}
        onClose={() => setIsReportOptionsOpen(false)}
        onSelect={includeZero => {
          setIsReportOptionsOpen(false);
          setOrangeReportIncludeZero(includeZero);
          setOrangeReportFilterMode(includeZero ? 'with_zero' : 'without_zero');
          setIsOrangeReportOpen(true);
        }}
        onSelectFilter={filterMode => {
          setIsReportOptionsOpen(false);
          setOrangeReportIncludeZero(filterMode === 'with_zero');
          setOrangeReportFilterMode(filterMode);
          setIsOrangeReportOpen(true);
        }}
      />

      {/* All-Parties PDF Options Modal (WITHOUT ZERO / WITH ZERO / ONLY YOU WILL GET / ONLY YOU WILL GIVE / CANCEL) */}
      <AllPartiesPdfOptionsModal
        isOpen={isPdfOptionsModalOpen}
        mode="pdf"
        title="Advance Ledger — All Parties PDF"
        totalCount={filteredPartyRows.length}
        zeroCount={filteredPartyRows.filter(r => Math.abs(Number(r.balance) || 0) < 0.005).length}
        youWillGetCount={filteredPartyRows.filter(r => (Number(r.balance) || 0) > 0.005).length}
        youWillGiveCount={filteredPartyRows.filter(r => (Number(r.balance) || 0) < -0.005).length}
        onClose={() => setIsPdfOptionsModalOpen(false)}
        onSelect={includeZeroBalance => {
          setIsPdfOptionsModalOpen(false);
          downloadAdvancePartyListPdf({
            tabLabel: activeCategoryName,
            categoryKey: activeCategory,
            rows: filteredPartyRows,
            totalBalance: dashboardTotals.totalBalance,
            settings,
            includeZeroBalance
          });
          showToast('Opened Advance Party List PDF');
        }}
        onSelectFilter={filterMode => {
          setIsPdfOptionsModalOpen(false);
          downloadAdvancePartyListPdf({
            tabLabel: activeCategoryName,
            categoryKey: activeCategory,
            rows: filteredPartyRows,
            totalBalance: dashboardTotals.totalBalance,
            settings,
            includeZeroBalance: filterMode === 'with_zero',
            filterMode
          });
          showToast('Opened Advance Party List PDF');
        }}
      />

      {/* REMINDER MODAL (Matches Export Ledger) */}
      {isReminderModalOpen && selectedParty && (
        <div
          onClick={e => {
            if (e.target === e.currentTarget) setIsReminderModalOpen(false);
          }}
          className="fixed inset-0 z-[85] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden border border-slate-200"
          >
            <div className="px-6 py-4 bg-emerald-600 text-white flex items-center justify-between">
              <h3 className="font-bold text-base flex items-center gap-2">
                <Bell className="w-4 h-4" />
                <span>Payment Reminder — {selectedParty.name}</span>
              </h3>
              <button type="button" onClick={() => setIsReminderModalOpen(false)} className="p-1 hover:bg-white/20 rounded-lg cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-4 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Reminder Date</label>
                <DateInputDMY
                  value={reminderDateInput}
                  onChange={setReminderDateInput}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Reminder Message</label>
                <textarea
                  rows={4}
                  value={reminderMsgInput}
                  onChange={e => setReminderMsgInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                />
              </div>
            </div>
            <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  saveReminderDateLocal(selectedParty.id, reminderDateInput);
                  showToast('Reminder date saved');
                  setIsReminderModalOpen(false);
                }}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200 cursor-pointer"
              >
                Save Date Only
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    saveReminderDateLocal(selectedParty.id, reminderDateInput);
                    if (selectedParty.phone) {
                      openWhatsApp(selectedParty.phone, reminderMsgInput);
                    } else {
                      navigator.clipboard?.writeText(reminderMsgInput);
                      showToast('Phone not saved — Reminder copied to clipboard');
                    }
                    setIsReminderModalOpen(false);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-black bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>Send on WhatsApp</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SMS MODAL (Matches Export Ledger) */}
      {isSmsModalOpen && selectedParty && (
        <div
          onClick={e => {
            if (e.target === e.currentTarget) setIsSmsModalOpen(false);
          }}
          className="fixed inset-0 z-[85] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden border border-slate-200"
          >
            <div className="px-6 py-4 bg-blue-600 text-white flex items-center justify-between">
              <h3 className="font-bold text-base flex items-center gap-2">
                <Send className="w-4 h-4" />
                <span>Send SMS — {selectedParty.name}</span>
              </h3>
              <button type="button" onClick={() => setIsSmsModalOpen(false)} className="p-1 hover:bg-white/20 rounded-lg cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-3 text-xs">
              <div className="text-slate-600">
                Phone: <strong className="font-mono text-slate-900">{selectedParty.phone || 'Not saved'}</strong>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">SMS Text</label>
                <textarea
                  rows={4}
                  value={smsMsgInput}
                  onChange={e => setSmsMsgInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                />
              </div>
            </div>
            <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(smsMsgInput);
                  showToast('SMS text copied');
                }}
                className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl text-xs font-bold bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copy Text</span>
              </button>
              {selectedParty.phone ? (
                <a
                  href={`sms:${selectedParty.phone}?body=${encodeURIComponent(smsMsgInput)}`}
                  onClick={() => setIsSmsModalOpen(false)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-black bg-blue-600 hover:bg-blue-700 text-white"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Open SMS App</span>
                </a>
              ) : (
                <button
                  type="button"
                  onClick={() => showToast('Party phone number not saved. Edit party to add phone.', 'error')}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-200 text-slate-600 cursor-pointer"
                >
                  No Phone Saved
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Full Screen Debit / Credit / Balance Party Statement */}
      {selectedParty && selectedPartyStats && (
        <PartyFullScreenLedgerModal
          isOpen={isFullScreenOpen}
          partyName={selectedParty.name}
          categoryLabel={getAdvanceCategoryLabel(selectedParty.category, advanceCustomCategories, settings.ledgerCategoryMeta)}
          currentBalance={selectedPartyStats.balance}
          chronologicalRows={[
            ...buildAdvancePartyKhataRows(
              selectedParty.id,
              advanceEntries,
              selectedParty.openingBalance,
              selectedParty.createdAt,
              selectedParty.note
            )
          ]
            .reverse()
            .map(r => {
              const disp = formatLedgerEntryDisplay({
                isRealBill: Boolean(r.isRealBill),
                billNo: r.refNo,
                detail: r.detail,
                fallback: 'Entry'
              });
              return {
                id: r.entry.id,
                date: r.date,
                detail: disp.billNoLabel
                  ? [disp.billNoLabel, disp.detailText].filter(Boolean).join(' · ')
                  : disp.detailText,
                isRealBill: Boolean(r.isRealBill && disp.billNoLabel),
                billNoLabel: disp.billNoLabel,
                detailText: disp.detailText,
                debit: r.givenDebit,
                credit: r.recoveredCredit,
                balance: r.balance,
                hasAttachments: Boolean(r.entry.attachments && r.entry.attachments.length > 0)
              };
            })}
          currency={settings.currency}
          companyName={settings.factoryName}
          onYouGave={isOnline ? () => openEntryModal('advance_given', selectedParty.id) : undefined}
          onYouGot={isOnline ? () => openEntryModal('advance_recovered', selectedParty.id) : undefined}
          onClose={() => setIsFullScreenOpen(false)}
        />
      )}

      {/* Full Screen Combine Entries View (Strictly isolated to Advance Ledger) */}
      <CombinedLedgerEntriesModal
        isOpen={isCombinedEntriesOpen}
        ledgerTitle="Advance Ledger"
        ledgerBadge="Advance"
        entries={combinedAdvanceEntries}
        totalWillGive={combinedAdvanceSummary.totalWillGive}
        totalWillGet={combinedAdvanceSummary.totalWillGet}
        netBalance={combinedAdvanceSummary.netBalance}
        currency={settings.currency}
        companyName={settings.factoryName}
        activeCombineLabel={isCombineActive ? combinedCategoryNames.join(' + ') : null}
        onClearCombineCategories={() => setCombinedCategoryKeys(null)}
        onOpenCombineCategories={() => setIsCombineModalOpen(true)}
        onOpenAllBills={() => {
          setIsCombinedEntriesOpen(false);
          setAdvanceMainTab('bill');
        }}
        onOpenNewParty={() => openAddPartyModal()}
        onOpenReport={() => setIsReportOptionsOpen(true)}
        onOpenParty={partyId => {
          setSelectedPartyId(partyId);
          setAdvanceMainTab('party');
          setIsCombinedEntriesOpen(false);
        }}
        onClose={() => setIsCombinedEntriesOpen(false)}
      />

      {/* ADVANCE BILL / ENTRY FULL DETAIL MODAL (Laptop unchanged >= 769px; Mobile App View <= 768px) */}
      {selectedAdvBillDetail && (() => {
        const billEntry = selectedAdvBillDetail;
        const amt = Number(billEntry.amount) || 0;
        const absAmt = Math.abs(amt);
        const partyObj = advanceParties.find(p => p.id === billEntry.partyId);
        const partyName = billEntry.partyName || partyObj?.name || 'Advance Party';
        const pBal = partyBalanceById.get(billEntry.partyId) ?? 0;
        const isPaid = amt < 0 || Math.abs(pBal) < 0.005;
        const refLabel = billEntry.refNo || billEntry.billNo || billEntry.linkedBillNo || billEntry.id.slice(-4).toUpperCase();
        const isSyntheticOpening = billEntry.id.startsWith('__opening_');
        const detailText = sanitizeLedgerText(billEntry.detail || billEntry.note || '-', 'Advance');
        const sellerName = getExportSellerName(settings.factoryName);
        const sellerAddress = [settings.address, settings.city].filter(Boolean).join(', ') || undefined;
        const dateTimeLabel = formatKhataDateTime(billEntry.date || billEntry.createdAt, billEntry.createdAt);

        const handleAdvanceBillPdf = () => {
          downloadAdvanceSingleBillPdf({
            entry: billEntry,
            party: partyObj || null,
            partyBalance: pBal,
            settings
          });
          showToast('Opened Advance Bill PDF');
        };

        const handleAdvanceBillShare = async () => {
          await shareAdvanceSingleBillPdf({
            entry: billEntry,
            party: partyObj || null,
            partyBalance: pBal,
            settings
          });
        };

        const advBillDir = getHighAimsDirectionSpec(amt >= 0);
        const isRandomAdvDetail =
          billEntry.entryKind !== 'bill' &&
          (!Array.isArray(billEntry.items) || billEntry.items.length === 0) &&
          billEntry.type !== 'correction' &&
          !billEntry.linkedBillId;
        const hasAdvAttachments = Boolean(billEntry.attachments && billEntry.attachments.length > 0);

        return (
          <>
            {/* MOBILE BILL DETAIL VIEW (<= 768px) */}
            <div className="erp-mobile-only fixed inset-0 z-[90] bg-white flex flex-col overflow-hidden">
              <MobileBillDetailView
                billKey={`advance_${billEntry.id}`}
                billNo={refLabel}
                dateTimeLabel={dateTimeLabel}
                statusLabel={amt < 0 ? 'PAID / RECOVERED' : isPaid ? 'PAID' : 'UNPAID'}
                statusTone={isPaid ? 'paid' : 'unpaid'}
                sellerName={sellerName}
                sellerPhone={settings.phone || undefined}
                sellerAddress={sellerAddress}
                customerName={partyName}
                customerPhone={partyObj?.phone || undefined}
                customerAddress={partyObj?.address || undefined}
                onSaveAddress={
                  partyObj && isOnline
                    ? nextAddr => {
                        void updateAdvanceParty(partyObj.id, { address: nextAddr });
                      }
                    : undefined
                }
                isRandomEntry={isRandomAdvDetail}
                randomDetailText={detailText}
                items={
                  Array.isArray(billEntry.items) && billEntry.items.length > 0
                    ? billEntry.items.map((it, idx) => ({
                        id: it.id || `${billEntry.id}-${idx}`,
                        article: `${it.rowType === 'minus' ? '[- Minus] ' : ''}${it.article}`,
                        subLabel: `Size: ${(it.size || 'Standard').trim() || 'Standard'}`,
                        qty: Number(it.qty) || 0,
                        rate: Number(it.rate) || 0,
                        amount: it.rowType === 'minus' ? -(Number(it.amount) || 0) : Number(it.amount) || 0
                      }))
                    : []
                }
                totalQty={
                  Array.isArray(billEntry.items) && billEntry.items.length > 0
                    ? billEntry.items.reduce((s, it) => s + (it.rowType === 'minus' ? -(Number(it.qty) || 0) : Number(it.qty) || 0), 0)
                    : 0
                }
                totalAmount={absAmt}
                currency={settings.currency}
                directionLabel={advBillDir.label}
                directionTone={advBillDir.direction}
                attachments={billEntry.attachments}
                detailsNote={
                  [
                    billEntry.note ? `Note: ${billEntry.note}` : '',
                    billEntry.createdBy
                      ? `Recorded by: ${billEntry.createdBy}${billEntry.computer ? ` (${billEntry.computer})` : ''}`
                      : ''
                  ]
                    .filter(Boolean)
                    .join(' | ') || undefined
                }
                onBack={() => setSelectedAdvBillDetail(null)}
                onPdf={handleAdvanceBillPdf}
                onPreview={handleAdvanceBillPdf}
                onShare={handleAdvanceBillShare}
                onMoveDirection={
                  !isSyntheticOpening && billEntry.type !== 'correction' && isOnline
                    ? () => setAdvMoveConfirmTarget(billEntry)
                    : undefined
                }
                onEdit={
                  !isSyntheticOpening && isOnline
                    ? () => {
                        if (isRandomAdvDetail) {
                          openEntryModal(
                            amt < 0 ? 'advance_recovered' : 'advance_given',
                            billEntry.partyId,
                            'random_entry',
                            billEntry
                          );
                        } else {
                          openAdvBillModal(billEntry.partyId, billEntry);
                        }
                        setSelectedAdvBillDetail(null);
                      }
                    : undefined
                }
                onDelete={
                  !isSyntheticOpening && canDeleteRecords && isOnline
                    ? () => {
                        setEntryToDelete(billEntry);
                        setSelectedAdvBillDetail(null);
                      }
                    : undefined
                }
                moreActions={
                  partyObj
                    ? [
                        {
                          id: 'open-party-ledger',
                          label: 'Open Party Ledger',
                          tone: 'primary',
                          onClick: () => {
                            setSelectedPartyId(partyObj.id);
                            setAdvanceMainTab('party');
                            setSelectedAdvBillDetail(null);
                          }
                        }
                      ]
                    : undefined
                }
              />
            </div>

            {/* LAPTOP / DESKTOP BILL DETAIL MODAL (>= 769px) */}
            <div
              onClick={e => {
                if (e.target === e.currentTarget) setSelectedAdvBillDetail(null);
              }}
              className="erp-desktop-only fixed inset-0 z-[90] flex items-center justify-center p-2 sm:p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto"
            >
              <div
                onClick={e => e.stopPropagation()}
                className={`bg-white rounded-2xl shadow-2xl w-full overflow-hidden my-auto border border-slate-200 flex flex-col max-h-[92vh] ${
                  hasAdvAttachments ? 'max-w-6xl' : 'max-w-3xl'
                }`}
              >
                <div className="px-4 sm:px-5 py-3.5 bg-blue-700 text-white flex items-center justify-between gap-2 shrink-0">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-base sm:text-lg font-black truncate">
                        {sellerName} — ADVANCE LEDGER
                      </h3>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-black uppercase ${
                        isPaid ? 'bg-emerald-500 text-white' : 'bg-rose-500 text-white'
                      }`}>
                        {amt < 0 ? 'PAID / RECOVERED' : isPaid ? 'PAID' : 'UNPAID'}
                      </span>
                    </div>
                    <p className="text-[11px] text-blue-100 mt-0.5">
                      {isRandomAdvDetail ? 'Random Entry' : `Bill No. ${stripHashes(refLabel)}`} &bull; {formatMobileKhataEntryDate(billEntry.date || billEntry.createdAt)}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {!isSyntheticOpening && billEntry.type !== 'correction' && isOnline && (
                      <button
                        type="button"
                        onClick={() => setAdvMoveConfirmTarget(billEntry)}
                        title="Move between You Got & You Gave"
                        aria-label="Move between You Got and You Gave"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 text-white text-xs font-black cursor-pointer"
                      >
                        <ArrowRightLeft className="w-4 h-4" />
                        <span>Move</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setSelectedAdvBillDetail(null)}
                      className="p-1.5 text-white hover:bg-white/20 rounded-lg cursor-pointer shrink-0"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>
                </div>

                <div className="p-4 sm:p-5 overflow-y-auto flex-1 text-xs">
                  <div className={hasAdvAttachments ? 'grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-5 items-start' : 'space-y-4'}>
                    <div className="space-y-4 min-w-0">
                      <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 space-y-1">
                        <div className="text-[11px] font-black uppercase tracking-tight text-slate-900">{sellerName}</div>
                        {sellerAddress && <div className="text-[10.5px] text-slate-500">{sellerAddress}</div>}
                        <div className="grid grid-cols-3 items-center gap-2 pt-1.5 border-t border-slate-100">
                          <div className="font-bold text-slate-800 truncate">
                            <span className="text-[10px] font-bold uppercase text-slate-400 mr-1">BILL TO:</span>
                            {partyName}
                          </div>
                          <div className="text-center">
                            <span className={`text-xs sm:text-sm font-black ${advBillDir.textClass}`}>{advBillDir.label}</span>
                          </div>
                          <div className="text-right font-mono font-black text-slate-800">
                            {refLabel ? `BILL NO. ${stripHashes(refLabel)}` : 'LEDGER ENTRY'}
                          </div>
                        </div>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 bg-slate-50 border border-slate-200 rounded-xl p-3">
                        <div>
                          <span className="text-[10px] font-bold uppercase text-slate-500 block">Party Name</span>
                          <span className="text-sm font-black text-slate-900">{partyName}</span>
                          {partyObj?.phone && <span className="block text-[11px] text-slate-500">{partyObj.phone}</span>}
                        </div>
                        <div>
                          <span className="text-[10px] font-bold uppercase text-slate-500 block">Entry Type</span>
                          <span className={`text-sm font-black ${amt >= 0 ? 'text-[#DC2626]' : 'text-[#16A34A]'}`}>
                            {billEntry.type === 'correction'
                              ? 'Correction Entry'
                              : amt >= 0
                                ? 'YOU GAVE (Advance Given)'
                                : 'YOU GOT (Advance Recovered)'}
                          </span>
                        </div>
                        <div className="sm:text-right">
                          <span className="text-[10px] font-bold uppercase text-slate-500 block">Party Current Balance</span>
                          <span className={`text-sm font-black font-mono tabular-nums ${getBalanceColor(pBal).textClass}`}>
                            {formatCurrency(Math.abs(pBal), settings.currency)} ({pBal > 0 ? 'You Will Get' : pBal < 0 ? 'You Will Give' : 'Settled'})
                          </span>
                        </div>
                      </div>

                      {isRandomAdvDetail ? (
                        <div className="rounded-xl border border-emerald-200 bg-white overflow-hidden">
                          <div className="bg-emerald-50 border-b border-emerald-200 px-3.5 py-2 flex items-center justify-between gap-2">
                            <span className="text-[11px] font-black uppercase tracking-wide text-emerald-900">
                              Random Entry (Sirf Party Ledger)
                            </span>
                            {(billEntry.refNo || billEntry.billNo) && (
                              <span className="font-mono text-xs font-black text-blue-700">
                                Bill No. {stripHashes(billEntry.refNo || billEntry.billNo || '')}
                              </span>
                            )}
                          </div>
                          <div className="p-3.5 space-y-2.5">
                            <div className="flex items-start justify-between gap-3">
                              <span className="text-[11px] font-bold uppercase text-slate-500 shrink-0">Detail</span>
                              <span className="font-bold text-slate-900 text-right break-words">{detailText}</span>
                            </div>
                            {(billEntry.refNo || billEntry.billNo) && (
                              <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100">
                                <span className="text-[11px] font-bold uppercase text-slate-500 shrink-0">Bill / Slip No.</span>
                                <span className="font-mono font-black text-slate-800">{stripHashes(billEntry.refNo || billEntry.billNo || '')}</span>
                              </div>
                            )}
                            <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-200">
                              <span className="text-xs font-black uppercase text-slate-700 shrink-0">Amount</span>
                              <span className={`font-mono font-black text-base tabular-nums whitespace-nowrap ${amt >= 0 ? 'text-[#DC2626]' : 'text-[#16A34A]'}`}>
                                {formatCurrency(absAmt, settings.currency)}
                              </span>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <DragScrollDiv className="rounded-xl border border-slate-200 overflow-x-auto touch-pan-x">
                          <table className="w-full min-w-[540px] sm:min-w-full text-left border-collapse text-xs">
                            <thead>
                              <tr className="bg-blue-50 border-b border-blue-200 text-[11px] font-black uppercase text-blue-900">
                                <th className="px-3 py-2.5 w-10">#</th>
                                <th className="px-3 py-2.5">ITEM / DETAIL</th>
                                <th className="px-3 py-2.5 text-right whitespace-nowrap">QTY</th>
                                <th className="px-3 py-2.5 text-right whitespace-nowrap">RATE</th>
                                <th className="px-3 py-2.5 text-right whitespace-nowrap">AMOUNT</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {Array.isArray(billEntry.items) && billEntry.items.length > 0 ? (
                                billEntry.items.map((it, idx) => {
                                  const isMinus = it.rowType === 'minus';
                                  const itemAmt = Number(it.amount) || 0;
                                  return (
                                    <tr key={it.id || idx} className={isMinus ? 'bg-rose-50/70' : 'bg-white'}>
                                      <td className="px-3 py-2.5 font-mono font-bold text-slate-500 whitespace-nowrap">{idx + 1}</td>
                                      <td className="px-3 py-2.5 font-bold text-slate-900">
                                        {isMinus && (
                                          <span className="inline-block mr-1.5 px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9px] font-black uppercase">
                                            - MINUS
                                          </span>
                                        )}
                                        {it.article}
                                        <span className="ml-1.5 text-[11px] font-semibold text-slate-500">
                                          (Size: {(it.size || 'Standard').trim() || 'Standard'})
                                        </span>
                                      </td>
                                      <td className="px-3 py-2.5 text-right font-mono font-semibold text-slate-600 whitespace-nowrap">
                                        {(Number(it.qty) || 0) > 0
                                          ? (isMinus ? `- ${(Number(it.qty) || 0).toLocaleString()} Pairs` : `${(Number(it.qty) || 0).toLocaleString()} Pairs`)
                                          : '0 Pairs'}
                                      </td>
                                      <td className="px-3 py-2.5 text-right font-mono font-semibold text-slate-600 whitespace-nowrap">
                                        {formatCurrency(Number(it.rate) || 0, settings.currency)}
                                      </td>
                                      <td className={`px-3 py-2.5 text-right font-mono font-black tabular-nums whitespace-nowrap ${isMinus ? 'text-[#DC2626]' : amt >= 0 ? 'text-[#DC2626]' : 'text-[#16A34A]'}`}>
                                        {isMinus ? `- ${formatCurrency(itemAmt, settings.currency)}` : formatCurrency(itemAmt, settings.currency)}
                                      </td>
                                    </tr>
                                  );
                                })
                              ) : (
                                <tr className="bg-white">
                                  <td className="px-3 py-3 font-mono font-bold text-slate-500 whitespace-nowrap">1</td>
                                  <td className="px-3 py-3 font-bold text-slate-600">
                                    {hasAdvAttachments
                                      ? 'Attachment-only Bill (PDF / Picture attached)'
                                      : detailText}
                                  </td>
                                  <td className="px-3 py-3 text-right font-mono text-slate-400 whitespace-nowrap">-</td>
                                  <td className="px-3 py-3 text-right font-mono text-slate-400 whitespace-nowrap">-</td>
                                  <td className={`px-3 py-3 text-right font-mono font-black tabular-nums whitespace-nowrap ${amt >= 0 ? 'text-[#DC2626]' : 'text-[#16A34A]'}`}>
                                    {formatCurrency(absAmt, settings.currency)}
                                  </td>
                                </tr>
                              )}
                            </tbody>
                            <tfoot>
                              <tr className="bg-blue-50 border-t-2 border-blue-200 font-black text-slate-900">
                                <td colSpan={2} className="px-3 py-2.5 whitespace-nowrap">TOTAL</td>
                                <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                                  {(() => {
                                    const sumQty = Array.isArray(billEntry.items) && billEntry.items.length > 0
                                      ? billEntry.items.reduce((s, it) => s + (it.rowType === 'minus' ? -(Number(it.qty) || 0) : Number(it.qty) || 0), 0)
                                      : 0;
                                    return sumQty !== 0 ? sumQty.toLocaleString() : '-';
                                  })()}
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">-</td>
                                <td className={`px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap ${amt >= 0 ? 'text-[#DC2626]' : 'text-[#16A34A]'}`}>
                                  {formatCurrency(absAmt, settings.currency)}
                                </td>
                              </tr>
                            </tfoot>
                          </table>
                        </DragScrollDiv>
                      )}

                      {(billEntry.note || billEntry.createdBy) && (
                        <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600 space-y-0.5">
                          {billEntry.note && <div><strong>Note:</strong> {billEntry.note}</div>}
                          {billEntry.createdBy && (
                            <div>
                              <strong>Recorded by:</strong> {billEntry.createdBy}
                              {billEntry.computer ? ` (${billEntry.computer})` : ''}
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {hasAdvAttachments && (
                      <BillAttachmentsViewer
                        variant="side_panel"
                        attachments={billEntry.attachments}
                        billLabel={refLabel ? `Bill ${refLabel}` : 'Advance Entry Picture'}
                      />
                    )}
                  </div>
                </div>

                <div className="px-4 sm:px-5 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleAdvanceBillPdf}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>PDF</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleAdvanceBillShare}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black cursor-pointer"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      <span>Share</span>
                    </button>
                    {!isSyntheticOpening && isOnline && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            if (isRandomAdvDetail) {
                              openEntryModal(
                                amt < 0 ? 'advance_recovered' : 'advance_given',
                                billEntry.partyId,
                                'random_entry',
                                billEntry
                              );
                            } else {
                              openAdvBillModal(billEntry.partyId, billEntry);
                            }
                            setSelectedAdvBillDetail(null);
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-xs font-black cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span>{isRandomAdvDetail ? 'Edit Entry' : 'Edit Bill'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setCorrectionTarget(billEntry);
                            setCorrectionDirection(billEntry.amount >= 0 ? 'reduce' : 'add');
                            setCorrectionAmount('');
                            setCorrectionReason('');
                            setCorrectionDate(getTodayKarachiDate());
                            setSelectedAdvBillDetail(null);
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-800 text-xs font-black cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span>Correction Entry</span>
                        </button>
                      </>
                    )}
                    {partyObj && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedPartyId(partyObj.id);
                          setAdvanceMainTab('party');
                          setSelectedAdvBillDetail(null);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-xs font-bold cursor-pointer"
                      >
                        <span>Open Party Ledger</span>
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedAdvBillDetail(null)}
                    className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-black cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          </>
        );
      })()}

      {/* CONFIRM BALANCE CHANGE WHEN SWITCHING DIRECTION IN ADVANCE ENTRY EDIT MODAL */}
      {pendingAdvDirectionConfirm && (() => {
        const { entryId, oldBal, newBal, fromLabel, toLabel, updates } = pendingAdvDirectionConfirm;
        const fmtSignedBal = (val: number) => {
          const absF = formatCurrency(Math.abs(val), settings.currency);
          return `${absF} (${val > 0 ? 'You Will Get' : val < 0 ? 'You Will Give' : 'Settled'})`;
        };
        return (
          <div
            onClick={e => {
              if (e.target === e.currentTarget && !isSavingEntry) setPendingAdvDirectionConfirm(null);
            }}
            className="fixed inset-0 z-[96] flex items-center justify-center p-4 bg-slate-900/65 backdrop-blur-xs"
          >
            <div
              onClick={e => e.stopPropagation()}
              className="bg-white rounded-2xl shadow-2xl w-full max-w-md border border-slate-200 overflow-hidden"
            >
              <div className="px-5 py-4 bg-blue-700 text-white flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ArrowRightLeft className="w-5 h-5" />
                  <h3 className="font-black text-base">Confirm Balance Change</h3>
                </div>
                <button
                  type="button"
                  disabled={isSavingEntry}
                  onClick={() => setPendingAdvDirectionConfirm(null)}
                  className="p-1 hover:bg-white/20 rounded-lg cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="p-5 space-y-4 text-xs">
                <p className="text-sm font-bold text-slate-800">
                  Direction <strong>{fromLabel}</strong> se <strong>{toLabel}</strong> me tabdeel ki ja rahi hai.
                </p>
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-500">Current Balance</span>
                    <span className={`font-mono font-black tabular-nums ${getBalanceColor(oldBal).textClass}`}>
                      {fmtSignedBal(oldBal)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200">
                    <span className="font-bold text-slate-700">New Balance</span>
                    <span className={`font-mono font-black tabular-nums ${getBalanceColor(newBal).textClass}`}>
                      {fmtSignedBal(newBal)}
                    </span>
                  </div>
                </div>
                <p className="text-xs font-black text-blue-800 bg-blue-50 border border-blue-200 rounded-xl px-3 py-2">
                  Balance {formatCurrency(Math.abs(oldBal), settings.currency)} se {formatCurrency(Math.abs(newBal), settings.currency)} ho jayega. Theek hai?
                </p>
              </div>
              <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
                <button
                  type="button"
                  disabled={isSavingEntry}
                  onClick={() => setPendingAdvDirectionConfirm(null)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isSavingEntry || !isOnline}
                  onClick={async () => {
                    try {
                      setIsSavingEntry(true);
                      await updateAdvanceEntry(entryId, updates);
                      setPendingAdvDirectionConfirm(null);
                      setIsEntryModalOpen(false);
                      setEditingEntryTarget(null);
                    } catch (err: any) {
                      showToast(err?.message || 'Could not update Advance Entry', 'error');
                    } finally {
                      setIsSavingEntry(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-black bg-blue-700 hover:bg-blue-800 text-white cursor-pointer disabled:opacity-50"
                >
                  {isSavingEntry ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                  <span>Theek Hai, Save Karen</span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ⇄ MOVE DIRECTION CONFIRMATION SHEET FOR ADVANCE ENTRY / BILL */}
      {advMoveConfirmTarget && (() => {
        const entry = advMoveConfirmTarget;
        const amt = Number(entry.amount) || 0;
        const isCurrentlyGave = amt >= 0;
        const fromText = isCurrentlyGave ? 'You Gave' : 'You Got';
        const toText = isCurrentlyGave ? 'You Got' : 'You Gave';
        const oldBal = partyBalanceById.get(entry.partyId) ?? 0;
        const newBal = oldBal - 2 * amt;
        return (
          <div
            onClick={e => {
              if (e.target === e.currentTarget && !isMovingAdvDirection) setAdvMoveConfirmTarget(null);
            }}
            className="fixed inset-0 z-[98] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/65 backdrop-blur-xs"
          >
            <div
              onClick={e => e.stopPropagation()}
              className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl w-full max-w-md border border-slate-200 overflow-hidden"
            >
              <div className="px-5 py-4 bg-blue-700 text-white flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ArrowRightLeft className="w-5 h-5" />
                  <h3 className="font-black text-base">Move Entry?</h3>
                </div>
                <button
                  type="button"
                  disabled={isMovingAdvDirection}
                  onClick={() => setAdvMoveConfirmTarget(null)}
                  className="p-1 hover:bg-white/20 rounded-lg cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="p-5 space-y-4 text-xs">
                <p className="text-sm font-bold text-slate-900 leading-relaxed">
                  You want to move this entry? This entry will be safely moved from &apos;{fromText}&apos; to &apos;{toText}&apos;.
                </p>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-500">Entry Amount</span>
                    <span className="font-mono font-black text-slate-900 tabular-nums">
                      {formatCurrency(Math.abs(amt), settings.currency)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-500">Old Party Balance</span>
                    <span className={`font-mono font-black tabular-nums ${getBalanceColor(oldBal).textClass}`}>
                      {formatCurrency(Math.abs(oldBal), settings.currency)} ({oldBal > 0 ? 'You Will Get' : oldBal < 0 ? 'You Will Give' : 'Settled'})
                    </span>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-slate-200">
                    <span className="font-bold text-slate-700">New Party Balance</span>
                    <span className={`font-mono font-black tabular-nums ${getBalanceColor(newBal).textClass}`}>
                      {formatCurrency(Math.abs(newBal), settings.currency)} ({newBal > 0 ? 'You Will Get' : newBal < 0 ? 'You Will Give' : 'Settled'})
                    </span>
                  </div>
                </div>
              </div>
              <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={isMovingAdvDirection}
                  onClick={() => setAdvMoveConfirmTarget(null)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isMovingAdvDirection || !isOnline}
                  onClick={async () => {
                    try {
                      setIsMovingAdvDirection(true);
                      const updated = await moveAdvanceEntryDirection(entry.id);
                      if (selectedAdvBillDetail?.id === updated.id) {
                        setSelectedAdvBillDetail(updated);
                      }
                      setAdvMoveConfirmTarget(null);
                    } catch (err: any) {
                      showToast(err?.message || 'Could not move entry direction', 'error');
                    } finally {
                      setIsMovingAdvDirection(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl text-xs font-black bg-blue-700 hover:bg-blue-800 text-white cursor-pointer disabled:opacity-50"
                >
                  {isMovingAdvDirection ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ArrowRightLeft className="w-3.5 h-3.5" />}
                  <span>MOVE</span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Advance All Pics Gallery Modal (Req 30) */}
      <AllPicsModal
        isOpen={Boolean(advAllPicsModal)}
        onClose={() => setAdvAllPicsModal(null)}
        scope="advance"
        partyId={advAllPicsModal?.partyId}
        advanceParties={advanceParties}
        advanceEntries={advanceEntries}
        onOpenItem={(item: ScopedPicItem) => {
          setAdvAllPicsModal(null);
          if (item.partyId) {
            setSelectedPartyId(item.partyId);
            setAdvanceMainTab('party');
          }
          if (item.advanceEntry) {
            setSelectedAdvBillDetail(item.advanceEntry);
          }
        }}
      />
    </div>
  );
};
