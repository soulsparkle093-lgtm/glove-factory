import React, { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  BookOpen,
  Search,
  Plus,
  Minus,
  Trash2,
  Edit,
  Pencil,
  X,
  MessageCircle,
  AlertCircle,
  ArrowLeft,
  Lock,
  Unlock,
  Globe2,
  Building2,
  FileText,
  Printer,
  Eye,
  EyeOff,
  CheckCircle2,
  Loader2,
  ArrowDownLeft,
  Calendar,
  Truck,
  Phone,
  Send,
  Download,
  Bell,
  Settings as SettingsIcon,
  MapPin,
  Copy,
  ArrowRightLeft,
  Ban,
  AlertTriangle,
  GitMerge,
  Tag,
  MoreVertical,
  Coins,
  Layers,
  Maximize2,
  Minimize2,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Users,
  Home,
  SlidersHorizontal,
  Paperclip
} from 'lucide-react';
import { useFactory } from '../context/FactoryContext';
import { formatCurrency, getTodayKarachiDate, toPlainDateYMD } from '../utils/factoryFormatters';
import {
  AdvanceLedgerAdjustmentInput,
  BillAttachment,
  BillCategory,
  CustomCategoryColor,
  CustomPartyCategory,
  ExportBill,
  ExportBillAdjustment,
  ExportBillAdjustmentCategory,
  ExportPartyCategory,
  Party,
  PartyTransaction,
  PartyType,
  ReceiveBill
} from '../types/factory';
import { AdminDeleteCodeModal } from '../components/common/AdminDeleteCodeModal';
import { BulkDeleteBar } from '../components/common/BulkDeleteControls';
import { DuplicateConfirmModal } from '../components/common/DuplicateConfirmModal';
import { SearchablePartyDropdown, SelectedPartyResult } from '../components/common/SearchablePartyDropdown';
import {
  UnifiedPartyCategoryDropdown,
  UnifiedPartyCategoryOption
} from '../components/khata/UnifiedPartyCategoryDropdown';
import { AdvanceLedgerView } from '../components/khata/AdvanceLedgerView';
import { AllPartiesDirectoryView, DigiKhataPartyRow } from '../components/khata/AllPartiesDirectoryView';
import { OrangeViewReportModal } from '../components/khata/OrangeViewReportModal';
import { AllPartiesPdfOptionsModal } from '../components/khata/AllPartiesPdfOptionsModal';
import { PartyFullScreenLedgerModal } from '../components/khata/PartyFullScreenLedgerModal';
import { CombineDataModal } from '../components/khata/CombineDataModal';
import {
  CombinedLedgerEntriesModal,
  CombinedLedgerEntryItem
} from '../components/khata/CombinedLedgerEntriesModal';
import { DeleteCategoryConfirmModal } from '../components/khata/DeleteCategoryConfirmModal';
import {
  formatLedgerEntryDisplay,
  getBalanceColor,
  getExportBillHighAimsSpec,
  getHighAimsDirectionSpec,
  getLedgerRowBalanceClass,
  sanitizeLedgerText,
  stripHashes,
  YOU_GAVE_BTN_CLASS,
  YOU_GAVE_TEXT_CLASS,
  YOU_GOT_BTN_CLASS,
  YOU_GOT_TEXT_CLASS
} from '../utils/ledgerBalanceColor';
import { AdvanceAdjustmentSection } from '../components/bills/AdvanceAdjustmentSection';
import { MoveBillToOrderModal } from '../components/bills/MoveBillToOrderModal';
import {
  LocalBillSummaryBox,
  computeBillSummaryData,
  computePartyPreBalanceBeforeBill,
  computePartyPriorAdvanceBeforeBill
} from '../components/bills/LocalBillSummaryBox';
import { CreateLocalPaperBillModal } from '../components/bills/CreateLocalPaperBillModal';
import { MobileBillDetailView } from '../components/bills/MobileBillDetailView';
import { BillAttachmentsField } from '../components/bills/BillAttachmentsField';
import { BillAttachmentsViewer } from '../components/bills/BillAttachmentsViewer';
import { DragScrollDiv } from '../hooks/useDragToScroll';
import { getAdvanceStatsForParty, normalizeAdvanceCategoryKey } from '../utils/advanceLedger';
import {
  downloadAllExportBillsPdf,
  downloadExportBillPdf,
  downloadExportPartyKhataPdf,
  downloadExportPartyListPdf,
  downloadExportPaymentsPdf,
  downloadExportStockPdf,
  formatDDMMYYYY,
  formatKhataDateTime,
  getExportSellerName
} from '../utils/exportLedgerPdf';
import {
  buildSameEntryMessage,
  findDuplicateBillNo,
  findRecentDuplicateEntry,
  formatGloveItemName,
  useSubmitLock
} from '../utils/formHelpers';
import {
  buildMasterPartyOptions,
  findDuplicatePartyClusters,
  findSimilarParties,
  normalizePartyName,
  PartyLikeOption
} from '../utils/partySimilarity';
import {
  BILL_ADJUSTMENT_CATEGORIES,
  splitBillItemsAndAdjustments
} from '../utils/billAdjustments';
import { isNonStockLedgerEntryName } from '../utils/stockFilters';

const EXPORT_INACTIVITY_MS = 10 * 60 * 1000; // 10 minutes

const CATEGORY_LABELS: Record<ExportPartyCategory, string> = {
  customer: 'Customer',
  supplier: 'Supplier',
  bank: 'Bank'
};

const CUSTOM_CATEGORY_COLORS: Record<CustomCategoryColor, { label: string; badge: string; activeTab: string; dot: string }> = {
  blue: { label: 'Blue', badge: 'bg-blue-50 text-blue-700 border-blue-200', activeTab: 'bg-blue-600 text-white border-blue-600', dot: 'bg-blue-500' },
  green: { label: 'Green', badge: 'bg-emerald-50 text-emerald-700 border-emerald-200', activeTab: 'bg-emerald-600 text-white border-emerald-600', dot: 'bg-emerald-500' },
  purple: { label: 'Purple', badge: 'bg-purple-50 text-purple-700 border-purple-200', activeTab: 'bg-purple-600 text-white border-purple-600', dot: 'bg-purple-500' },
  orange: { label: 'Blue', badge: 'bg-blue-50 text-blue-700 border-blue-200', activeTab: 'bg-blue-600 text-white border-blue-600', dot: 'bg-blue-500' },
  teal: { label: 'Teal', badge: 'bg-teal-50 text-teal-700 border-teal-200', activeTab: 'bg-teal-600 text-white border-teal-600', dot: 'bg-teal-500' },
  rose: { label: 'Rose', badge: 'bg-rose-50 text-rose-700 border-rose-200', activeTab: 'bg-rose-600 text-white border-rose-600', dot: 'bg-rose-500' },
  amber: { label: 'Amber', badge: 'bg-amber-50 text-amber-800 border-amber-200', activeTab: 'bg-amber-500 text-white border-amber-500', dot: 'bg-amber-500' },
  indigo: { label: 'Indigo', badge: 'bg-indigo-50 text-indigo-700 border-indigo-200', activeTab: 'bg-indigo-600 text-white border-indigo-600', dot: 'bg-indigo-500' }
};

const getPartyExportCategory = (p: Party): ExportPartyCategory => {
  if (p.exportCategory === 'supplier' || p.exportCategory === 'bank' || p.exportCategory === 'customer') {
    return p.exportCategory;
  }
  if (p.type === 'supplier') return 'supplier';
  return 'customer';
};

const toSortableDateTime = (dateStr?: string, timestampStr?: string): string => {
  const rawDate = dateStr && dateStr !== '-' ? dateStr : timestampStr || '1970-01-01';
  const d = toPlainDateYMD(rawDate) || String(rawDate).slice(0, 10) || '1970-01-01';
  const timePart = timestampStr && timestampStr.length >= 19 ? timestampStr.slice(11, 23) : '00:00:00.000';
  return `${d}T${timePart}`;
};

const getMonogram = (name: string): string => {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'PT';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
};

const formatMobileKhataEntryDate = (dateStr?: string): string => {
  if (!dateStr || dateStr === '-') return 'Opening';
  const ymd = toPlainDateYMD(dateStr) || String(dateStr).slice(0, 10);
  const parts = ymd.split('-').map(Number);
  if (parts.length !== 3 || parts.some(n => !Number.isFinite(n))) {
    return formatDDMMYYYY(dateStr);
  }
  const [y, m, d] = parts;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (Number.isNaN(dt.getTime())) return formatDDMMYYYY(dateStr);
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${days[dt.getUTCDay()]}, ${String(dt.getUTCDate()).padStart(2, '0')} ${months[dt.getUTCMonth()]} ${dt.getUTCFullYear()}`;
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

const normBillRef = (val?: string | null) =>
  String(val || '')
    .replace(/^(bill\s*(no\.?)?|#|\s)+/i, '')
    .trim()
    .toLowerCase();

const safeStr = (v?: unknown): string => (v === null || v === undefined ? '' : String(v));
const normBillArt = (s?: string) => safeStr(s).trim().toLowerCase();
const normBillSz = (s?: string) => safeStr(s).trim().replace(/^size\s*/i, '').trim().toLowerCase() || 'standard';

interface KhataPageProps {
  initialMode?: 'home' | 'local' | 'export';
}

interface LedgerErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

class LedgerErrorBoundary extends React.Component<
  { children: React.ReactNode },
  LedgerErrorBoundaryState
> {
  state: LedgerErrorBoundaryState = { hasError: false, errorMessage: '' };

  static getDerivedStateFromError(error: Error): LedgerErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected error while loading Ledger Book'
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('LedgerErrorBoundary caught error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-[60vh] flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-white rounded-2xl border-2 border-rose-200 shadow-lg p-6 text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h2 className="text-lg font-black text-slate-900">Ledger Load NAHI hua</h2>
              <p className="text-sm font-medium text-slate-600">
                Dobara Koshish Karen — Ledger screen reload karne ke liye neeche button dabayen.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, errorMessage: '' });
              }}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-black shadow-xs transition cursor-pointer"
            >
              <span>Refresh</span>
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const KhataPageInner: React.FC<KhataPageProps> = ({ initialMode }) => {
  const {
    currentUser,
    isAuthLoading,
    parties = [],
    partyTransactions = [],
    exportBills = [],
    receiveBills = [],
    orders = [],
    orderCompanies = [],
    deliveryHistory = [],
    cutters = [],
    articleStock = [],
    products = [],
    customPartyCategories = [],
    getDistinctArticles,
    addParty,
    updateParty,
    deleteParty,
    createCustomPartyCategory,
    renameCustomPartyCategory,
    deleteCustomPartyCategory,
    renameLedgerCategory,
    deleteLedgerCategory,
    mergeDuplicateParties,
    addExportBill,
    updateExportBill,
    updateLocalBillSummaryAdjustments,
    deleteExportBill,
    addReceiveBill,
    updateReceiveBill,
    updateReceiveBillSummaryAdjustments,
    deleteReceiveBill,
    toggleDispatchExportBill,
    addExportPayment,
    addExportDirectDebit,
    addLocalLedgerEntry,
    cancelExportBill,
    updateExportTransaction,
    deleteExportTransaction,
    selectedExportBillId,
    setSelectedExportBillId,
    requestBillUnlock,
    verifyLocalManagerKey,
    verifyExportLedgerKey,
    isManagerKeyValue,
    settings,
    canDeleteRecords,
    advanceParties = [],
    advanceEntries = [],
    showToast
  } = useFactory();

  // Top-level Ledger Mode: Home -> Local Ledger / Export Ledger / Advance Ledger / All Parties List
  const [ledgerMode, setLedgerMode] = useState<'home' | 'local' | 'export' | 'advance' | 'all_parties'>(() =>
    initialMode === 'local' ? 'local' : 'home'
  );
  const [isLocalUnlocked] = useState(true);
  const [isExportUnlocked, setIsExportUnlocked] = useState(false);
  const [isExportLockModalOpen, setIsExportLockModalOpen] = useState(false);
  const [exportLockKeyInput, setExportLockKeyInput] = useState('');
  const [showExportLockKey, setShowExportLockKey] = useState(false);
  const [exportLockError, setExportLockError] = useState('');
  const [pendingExportBillId, setPendingExportBillId] = useState<string | null>(null);
  const [pendingAllPartiesExportId, setPendingAllPartiesExportId] = useState<string | null>(null);
  const [returnToAllPartiesAfterDetail, setReturnToAllPartiesAfterDetail] = useState(false);
  const [selectedAdvancePartyId, setSelectedAdvancePartyId] = useState<string | null>(null);
  const [orangeReportScope, setOrangeReportScope] = useState<'local' | 'export' | null>(null);
  const [reportPromptScope, setReportPromptScope] = useState<'local' | 'export' | null>(null);
  const [orangeReportIncludeZero, setOrangeReportIncludeZero] = useState(false);
  const [fullScreenPartyScope, setFullScreenPartyScope] = useState<'local' | 'export' | null>(null);
  const [isLocalListFullScreen, setIsLocalListFullScreen] = useState(false);
  const [isLocalDetailFullScreen, setIsLocalDetailFullScreen] = useState(false);
  const [isExportListFullScreen, setIsExportListFullScreen] = useState(false);
  const [isExportDetailFullScreen, setIsExportDetailFullScreen] = useState(false);
  const [showLocalPanelEntries, setShowLocalPanelEntries] = useState(true);
  const [showExportPanelEntries, setShowExportPanelEntries] = useState(true);
  const [hideBalances, setHideBalances] = useState(false);
  const [localBalanceFilter, setLocalBalanceFilter] = useState<'all' | 'get' | 'give' | 'settled'>('all');
  const [exportBalanceFilter, setExportBalanceFilter] = useState<'all' | 'get' | 'give' | 'settled'>('all');
  const [openBalanceFilterMenu, setOpenBalanceFilterMenu] = useState<'local' | 'export' | null>(null);
  const [partyActionMenu, setPartyActionMenu] = useState<{
    party: Party;
    scope: 'local' | 'export';
    top: number;
    left: number;
  } | null>(null);
  const partyActionMenuRef = useRef<HTMLDivElement | null>(null);
  const [pendingEditParty, setPendingEditParty] = useState<{
    scope: 'local' | 'export';
    party: Party;
  } | null>(null);
  const [settingsTargetParty, setSettingsTargetParty] = useState<Party | null>(null);

  // Local Ledger State
  const [localMainTab, setLocalMainTab] = useState<'party' | 'bill'>('party');
  const [activeTab, setActiveTab] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [localBillSearch, setLocalBillSearch] = useState('');
  const [localBillFilterPartyId, setLocalBillFilterPartyId] = useState('all');
  const [localBillDateFrom, setLocalBillDateFrom] = useState('');
  const [localBillDateTo, setLocalBillDateTo] = useState('');
  const [localBillFilterStatus, setLocalBillFilterStatus] = useState<'all' | 'active' | 'cancelled' | 'paid' | 'unpaid'>('all');
  const [selectedLocalBillDetail, setSelectedLocalBillDetail] = useState<ExportBill | null>(null);
  const [selectedLocalPartyId, setSelectedLocalPartyId] = useState<string | null>(null);
  const [localPartySubTab, setLocalPartySubTab] = useState<'entries' | 'bills'>('entries');
  const [localPartyKhataSearch, setLocalPartyKhataSearch] = useState('');
  const [mobileLocalSearchOpen, setMobileLocalSearchOpen] = useState(false);
  const [localPartyDateFrom, setLocalPartyDateFrom] = useState('');
  const [localPartyDateTo, setLocalPartyDateTo] = useState('');
  const [isLocalDateFilterOpen, setIsLocalDateFilterOpen] = useState(false);
  const [localEntryModalKind, setLocalEntryModalKind] = useState<'you_gave' | 'you_got' | null>(null);
  const [isLocalPaperBillModalOpen, setIsLocalPaperBillModalOpen] = useState(false);
  const [editingLocalPaperBill, setEditingLocalPaperBill] = useState<ExportBill | null>(null);
  const [localEntryBillNo, setLocalEntryBillNo] = useState('');
  const [localEntryAmount, setLocalEntryAmount] = useState('');
  const [localEntryDesc, setLocalEntryDesc] = useState('');
  const [localEntryDate, setLocalEntryDate] = useState(getTodayKarachiDate);
  const { isLocked: isSavingLocalEntry, runWithLock: runWithLocalEntryLock } = useSubmitLock(2000);
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [editingParty, setEditingParty] = useState<Party | null>(null);
  const [partyToDelete, setPartyToDelete] = useState<Party | null>(null);

  // Local Party Form States
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [type, setType] = useState<PartyType>('customer');
  const [localCategoryKey, setLocalCategoryKey] = useState<string>('customer');
  const [localEntityKind, setLocalEntityKind] = useState<'party' | 'banda'>('party');
  const [openingBalance, setOpeningBalance] = useState('');
  const [localPartyEntryMode, setLocalPartyEntryMode] = useState<'select' | 'create_new'>('select');
  const [localSelectedExistingPartyId, setLocalSelectedExistingPartyId] = useState<string | null>(null);
  const [localSelectedOption, setLocalSelectedOption] = useState<SelectedPartyResult | null>(null);
  const [localForceCreateAnyway, setLocalForceCreateAnyway] = useState(false);

  // Export Ledger 4-Page Flow State
  const [exportView, setExportView] = useState<'list' | 'party_khata' | 'bill_detail' | 'bill_preview'>('list');
  const [exportTab, setExportTab] = useState<'party' | 'bill'>('party');
  const [partyCategoryTab, setPartyCategoryTab] = useState<string>('all');
  const [exportSearch, setExportSearch] = useState('');
  const [partyKhataSearch, setPartyKhataSearch] = useState('');
  const [mobileExportSearchOpen, setMobileExportSearchOpen] = useState(false);
  const [selectedExportPartyId, setSelectedExportPartyId] = useState<string | null>(null);
  const [exportPartySubTab, setExportPartySubTab] = useState<'entries' | 'bills'>('entries');
  const [selectedBillDetail, setSelectedBillDetail] = useState<ExportBill | null>(null);
  const [billBackTarget, setBillBackTarget] = useState<'party_khata' | 'all_bills'>('party_khata');
  const [billToDelete, setBillToDelete] = useState<ExportBill | null>(null);
  const [billToCancel, setBillToCancel] = useState<ExportBill | null>(null);
  const [cancelBillReasonInput, setCancelBillReasonInput] = useState('Delivery Deleted by User - By Mistake Delivery Ki Thi');
  const { isLocked: isCancellingBill, runWithLock: runWithCancelBillLock } = useSubmitLock(2000);
  const [billToMove, setBillToMove] = useState<ExportBill | null>(null);
  const [receiveBillToDelete, setReceiveBillToDelete] = useState<ReceiveBill | null>(null);
  const [txToDelete, setTxToDelete] = useState<PartyTransaction | null>(null);
  const [previewBill, setPreviewBill] = useState<ExportBill | null>(null);
  const [exportLedgerDateFrom, setExportLedgerDateFrom] = useState('');
  const [exportLedgerDateTo, setExportLedgerDateTo] = useState('');
  const [isExportDateFilterOpen, setIsExportDateFilterOpen] = useState(false);

  // Bulk delete selection states (Admin Delete Code Protected)
  const [selectedLocalPartyIds, setSelectedLocalPartyIds] = useState<string[]>([]);
  const [isBulkLocalPartyDeleteOpen, setIsBulkLocalPartyDeleteOpen] = useState(false);
  const [selectedExportPartyIds, setSelectedExportPartyIds] = useState<string[]>([]);
  const [isBulkExportPartyDeleteOpen, setIsBulkExportPartyDeleteOpen] = useState(false);
  const [selectedLocalBillIds, setSelectedLocalBillIds] = useState<string[]>([]);
  const [isBulkLocalBillDeleteOpen, setIsBulkLocalBillDeleteOpen] = useState(false);
  const [selectedLocalReceiveBillIds, setSelectedLocalReceiveBillIds] = useState<string[]>([]);
  const [isBulkLocalReceiveBillDeleteOpen, setIsBulkLocalReceiveBillDeleteOpen] = useState(false);
  const [selectedExportBillIds, setSelectedExportBillIds] = useState<string[]>([]);
  const [isBulkExportBillDeleteOpen, setIsBulkExportBillDeleteOpen] = useState(false);
  const [selectedExportReceiveBillIds, setSelectedExportReceiveBillIds] = useState<string[]>([]);
  const [isBulkExportReceiveBillDeleteOpen, setIsBulkExportReceiveBillDeleteOpen] = useState(false);
  const [selectedLocalLedgerRowIds, setSelectedLocalLedgerRowIds] = useState<string[]>([]);
  const [isBulkLocalLedgerDeleteOpen, setIsBulkLocalLedgerDeleteOpen] = useState(false);
  const [selectedExportLedgerRowIds, setSelectedExportLedgerRowIds] = useState<string[]>([]);
  const [isBulkExportLedgerDeleteOpen, setIsBulkExportLedgerDeleteOpen] = useState(false);

  // Page 2 & Page 3 Supporting Modals
  const [isPartySettingsOpen, setIsPartySettingsOpen] = useState(false);
  const [editPartyName, setEditPartyName] = useState('');
  const [editPartyPhone, setEditPartyPhone] = useState('');
  const [editPartyAddress, setEditPartyAddress] = useState('');
  const [editPartyCategoryKey, setEditPartyCategoryKey] = useState<string>('customer');
  const [editPartyEntityKind, setEditPartyEntityKind] = useState<'party' | 'banda'>('party');
  const [editPartyDueDate, setEditPartyDueDate] = useState('');
  const [editPartyReminderNote, setEditPartyReminderNote] = useState('');

  // Party Category Builder / Rename / Delete State (Built-in + Custom)
  const [isAddCategoryModalOpen, setIsAddCategoryModalOpen] = useState(false);
  const [editingCategoryTarget, setEditingCategoryTarget] = useState<{
    scope: 'local' | 'export';
    key: string;
    name: string;
    color: CustomCategoryColor;
    isBuiltIn: boolean;
  } | null>(null);
  const [catNameInput, setCatNameInput] = useState('');
  const [catColorInput, setCatColorInput] = useState<CustomCategoryColor>('indigo');
  const [catLedgerScopeInput, setCatLedgerScopeInput] = useState<'local' | 'export' | 'both'>('export');
  const [categoryToDelete, setCategoryToDelete] = useState<{
    scope: 'local' | 'export';
    key: string;
    name: string;
    count: number;
    isBuiltIn: boolean;
    customCat?: CustomPartyCategory;
  } | null>(null);
  const [deleteCatMoveTo, setDeleteCatMoveTo] = useState<string>('all');
  const [categoryActionMenu, setCategoryActionMenu] = useState<{
    scope: 'local' | 'export';
    key: string;
    top: number;
    left: number;
  } | null>(null);
  const categoryActionMenuRef = useRef<HTMLDivElement | null>(null);
  const [isSavingCustomCategory, setIsSavingCustomCategory] = useState(false);
  const [isDeletingCategory, setIsDeletingCategory] = useState(false);
  const [localCombinedCategoryKeys, setLocalCombinedCategoryKeys] = useState<string[] | null>(null);
  const [exportCombinedCategoryKeys, setExportCombinedCategoryKeys] = useState<string[] | null>(null);
  const [combineModalScope, setCombineModalScope] = useState<'local' | 'export' | null>(null);
  const [combinedEntriesScope, setCombinedEntriesScope] = useState<'local' | 'export' | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef(false);

  const computeMenuCoords = (triggerEl: HTMLElement, menuW = 160, menuH = 92) => {
    const rect = triggerEl.getBoundingClientRect();
    const left = Math.max(8, Math.min(window.innerWidth - menuW - 8, rect.right - menuW));
    const openAbove =
      rect.bottom + 4 + menuH > window.innerHeight - 12 &&
      rect.top - menuH - 4 >= 12;
    const top = Math.max(8, openAbove ? rect.top - menuH - 4 : rect.bottom + 4);
    return { top, left };
  };

  const openCategoryActionMenu = (
    scope: 'local' | 'export',
    key: string,
    triggerEl: HTMLElement
  ) => {
    const { top, left } = computeMenuCoords(triggerEl, 160, 92);
    setCategoryActionMenu(prev =>
      prev?.scope === scope && prev.key === key ? null : { scope, key, top, left }
    );
  };

  const startCatLongPress = (scope: 'local' | 'export', key: string, targetEl: HTMLElement) => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
    }
    longPressTriggeredRef.current = false;
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTriggeredRef.current = true;
      const { top, left } = computeMenuCoords(targetEl, 160, 92);
      setCategoryActionMenu({ scope, key, top, left });
    }, 450);
  };

  useEffect(() => {
    if (!openBalanceFilterMenu) return;
    const closeFilterMenu = () => setOpenBalanceFilterMenu(null);
    window.addEventListener('click', closeFilterMenu);
    return () => window.removeEventListener('click', closeFilterMenu);
  }, [openBalanceFilterMenu]);

  const clearCatLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  // Admin Duplicate Party Merge Modal State
  const [isMergeDuplicatesModalOpen, setIsMergeDuplicatesModalOpen] = useState(false);
  const [mergePrimaryByCluster, setMergePrimaryByCluster] = useState<Record<string, string>>({});
  const [isMergingDuplicates, setIsMergingDuplicates] = useState(false);

  const [isReminderModalOpen, setIsReminderModalOpen] = useState(false);
  const [reminderDateInput, setReminderDateInput] = useState('');
  const [reminderMsgInput, setReminderMsgInput] = useState('');

  const [isSmsModalOpen, setIsSmsModalOpen] = useState(false);
  const [smsMsgInput, setSmsMsgInput] = useState('');

  const [isAddingBillAddress, setIsAddingBillAddress] = useState(false);
  const [inlineAddressInput, setInlineAddressInput] = useState('');

  // Standalone Cash/Direct Entry Edit/Delete Modal
  const [selectedKhataTx, setSelectedKhataTx] = useState<PartyTransaction | null>(null);
  const [txEditAmount, setTxEditAmount] = useState('');
  const [txEditDate, setTxEditDate] = useState('');
  const [txEditBillNo, setTxEditBillNo] = useState('');
  const [txEditDesc, setTxEditDesc] = useState('');
  const { isLocked: isSavingTxEdit, runWithLock: runWithTxEditLock } = useSubmitLock(2000);

  // Export Bill Filters
  const [billFilterCompanyId, setBillFilterCompanyId] = useState('all');
  const [billFilterDateFrom, setBillFilterDateFrom] = useState('');
  const [billFilterDateTo, setBillFilterDateTo] = useState('');
  const [billFilterStatus, setBillFilterStatus] = useState<'all' | 'active' | 'cancelled' | 'paid' | 'unpaid'>('all');

  // Export Add Company Modal
  const [isAddExportCompanyOpen, setIsAddExportCompanyOpen] = useState(false);
  const [expCompName, setExpCompName] = useState('');
  const [expCompPhone, setExpCompPhone] = useState('');
  const [expCompAddress, setExpCompAddress] = useState('');
  const [expCompCategory, setExpCompCategory] = useState<string>('customer');
  const [expCompEntityKind, setExpCompEntityKind] = useState<'party' | 'banda'>('party');
  const [expCompOpening, setExpCompOpening] = useState('');
  const [expPartyEntryMode, setExpPartyEntryMode] = useState<'select' | 'create_new'>('select');
  const [expSelectedExistingPartyId, setExpSelectedExistingPartyId] = useState<string | null>(null);
  const [expSelectedOption, setExpSelectedOption] = useState<SelectedPartyResult | null>(null);
  const [expForceCreateAnyway, setExpForceCreateAnyway] = useState(false);
  const { isLocked: isSavingExportCompany, runWithLock: runWithExportCompanyLock } = useSubmitLock(2000);
  const { isLocked: isSavingLocalParty, runWithLock: runWithLocalPartyLock } = useSubmitLock(2000);

  // Add / Edit Bill Modal (supports Export & Local scopes cleanly)
  const [isAddExportBillOpen, setIsAddExportBillOpen] = useState(false);
  const [billModalScope, setBillModalScope] = useState<'export' | 'local'>('export');
  const [editingExportBillId, setEditingExportBillId] = useState<string | null>(null);
  const [billSaveKind, setBillSaveKind] = useState<'bill' | 'direct_debit'>('bill');
  const [billCategory, setBillCategory] = useState<BillCategory>('gloves_pairs');
  const [billAttachments, setBillAttachments] = useState<BillAttachment[]>([]);
  const [billAllowQuickDebitChoice, setBillAllowQuickDebitChoice] = useState(false);
  const [billEntryMode, setBillEntryMode] = useState<'automatic' | 'manual'>('automatic');
  const [billEntryType, setBillEntryType] = useState<'take' | 'give'>('take');
  const [billCompanyId, setBillCompanyId] = useState('');
  const [billNoInput, setBillNoInput] = useState('');
  const [billDateInput, setBillDateInput] = useState(getTodayKarachiDate);
  const [billOrderNoInput, setBillOrderNoInput] = useState('');
  const [billOrderIdInput, setBillOrderIdInput] = useState('');
  const [billItems, setBillItems] = useState<Array<{
    id: string;
    rowType?: 'plus' | 'minus';
    article: string;
    size: string;
    qty: string;
    rate: string;
  }>>([]);
  const [billAdjustments, setBillAdjustments] = useState<Array<{
    id: string;
    category: ExportBillAdjustmentCategory;
    description: string;
    qty: string;
    size: string;
    amount: string;
    sign: 'plus' | 'minus';
  }>>([]);
  const [billPreBalanceInput, setBillPreBalanceInput] = useState('0');
  const [billPreBalanceTouched, setBillPreBalanceTouched] = useState(false);
  const [billAdvanceRows, setBillAdvanceRows] = useState<Array<{
    id: string;
    description: string;
    amount: string;
  }>>([]);
  const [billAdvanceBeforeInput, setBillAdvanceBeforeInput] = useState('0');
  const [billAdvanceBeforeTouched, setBillAdvanceBeforeTouched] = useState(false);
  const [billAdvanceLedgerAdj, setBillAdvanceLedgerAdj] = useState<AdvanceLedgerAdjustmentInput | null>(null);
  const [directDebitAmount, setDirectDebitAmount] = useState('');
  const [billDescInput, setBillDescInput] = useState('');
  const [billMarkPaid, setBillMarkPaid] = useState(false);
  const [billRateError, setBillRateError] = useState('');
  const [isConfirmSaveExportBillOpen, setIsConfirmSaveExportBillOpen] = useState(false);
  const [isBillPartyPickerOpen, setIsBillPartyPickerOpen] = useState(false);
  const [billPartyPickerSearch, setBillPartyPickerSearch] = useState('');
  const [pendingExportBillTransfer, setPendingExportBillTransfer] = useState<{
    targetPartyId: string;
    targetPartyName: string;
    targetOrderId: string;
    targetOrderNo: string;
    reason: 'transfer_party' | 'unassign_party' | 'no_order_return_stock';
    message: string;
  } | null>(null);
  const { isLocked: isSavingExportBill, runWithLock: runWithExportBillLock } = useSubmitLock(2000);
  const lastAutoBillSnapshotRef = useRef<{
    companyId: string;
    orderId: string;
    orderNo: string;
    billNo: string;
    date: string;
    desc: string;
  }>({ companyId: '', orderId: '', orderNo: '', billNo: '', date: '', desc: '' });

  // Add Payment Modal (supports Export & Local scopes)
  const [isAddExportPaymentOpen, setIsAddExportPaymentOpen] = useState(false);
  const [payModalScope, setPayModalScope] = useState<'export' | 'local'>('export');
  const [payCompanyId, setPayCompanyId] = useState('');
  const [payBillId, setPayBillId] = useState('');
  const [payBillNoInput, setPayBillNoInput] = useState('');
  const [payAmountInput, setPayAmountInput] = useState('');
  const [payDateInput, setPayDateInput] = useState(getTodayKarachiDate);
  const [payDescInput, setPayDescInput] = useState('');
  const { isLocked: isSavingExportPayment, runWithLock: runWithExportPaymentLock } = useSubmitLock(2000);

  // Add / Edit Receive Bill Modal State (Exact 1-to-1 Match with Export Bill with Orange Theme)
  const [isAddReceiveBillOpen, setIsAddReceiveBillOpen] = useState(false);
  const [editingReceiveBillId, setEditingReceiveBillId] = useState<string | null>(null);
  const [rcvSaveKind, setRcvSaveKind] = useState<'bill' | 'random_entry'>('bill');
  const [rcvRandomAmount, setRcvRandomAmount] = useState('');
  const [rcvRandomDirection, setRcvRandomDirection] = useState<'credit' | 'debit'>('credit');
  const [rcvScope, setRcvScope] = useState<'export' | 'local'>('export');
  const [rcvEntryMode, setRcvEntryMode] = useState<'automatic' | 'manual'>('automatic');
  const [rcvPartyId, setRcvPartyId] = useState('');
  const [rcvBillNo, setRcvBillNo] = useState('');
  const [rcvBillDate, setRcvBillDate] = useState(getTodayKarachiDate);
  const [rcvOrderId, setRcvOrderId] = useState('');
  const [rcvOrderNo, setRcvOrderNo] = useState('');
  const [rcvItems, setRcvItems] = useState<
    Array<{ id: string; article: string; size: string; qty: string; rate: string }>
  >([{ id: 'rcv-row-1', article: '', size: '', qty: '', rate: '' }]);
  const [rcvAdjustments, setRcvAdjustments] = useState<
    Array<{ id: string; description: string; amount: string; sign: 'plus' | 'minus' }>
  >([]);
  const [rcvMarkPaid, setRcvMarkPaid] = useState(false);
  const [rcvRateError, setRcvRateError] = useState('');
  const [rcvDesc, setRcvDesc] = useState('');
  const [rcvAttachments, setRcvAttachments] = useState<BillAttachment[]>([]);
  const [rcvAdvanceLedgerAdj, setRcvAdvanceLedgerAdj] = useState<AdvanceLedgerAdjustmentInput | null>(null);
  const [selectedReceiveBillDetail, setSelectedReceiveBillDetail] = useState<ReceiveBill | null>(null);
  const { isLocked: isSavingReceiveBill, runWithLock: runWithReceiveBillLock } = useSubmitLock(2000);
  const lastAutoRcvSnapshotRef = useRef<{
    partyId: string;
    orderId: string;
    orderNo: string;
    billNo: string;
    billDate: string;
    desc: string;
  }>({
    partyId: '',
    orderId: '',
    orderNo: '',
    billNo: '',
    billDate: '',
    desc: ''
  });

  // Duplicate Confirm Modal & ALL PDF Centre Modal
  const [duplicateConfirm, setDuplicateConfirm] = useState<{
    title: string;
    message: string;
    onConfirm: () => Promise<void> | void;
  } | null>(null);
  const [isAllPdfCentreOpen, setIsAllPdfCentreOpen] = useState(false);
  const [pdfCenterPartyId, setPdfCenterPartyId] = useState('');
  const [pdfCenterBillId, setPdfCenterBillId] = useState('');
  const [pdfPromptScope, setPdfPromptScope] = useState<'local' | 'export' | null>(null);

  // Print Document Payload
  const [printDoc, setPrintDoc] = useState<
    | { kind: 'ledger'; party: Party }
    | { kind: 'bill'; bill: ExportBill }
    | { kind: 'receive_bill'; bill: ReceiveBill }
    | null
  >(null);

  const isAdminUser = !currentUser || currentUser.role === 'admin';

  const localCustomCategories = useMemo(
    () => (customPartyCategories || []).filter(c => c.ledgerScope === 'local' || c.ledgerScope === 'both'),
    [customPartyCategories]
  );

  const exportCustomCategories = useMemo(
    () => (customPartyCategories || []).filter(c => c.ledgerScope === 'export' || c.ledgerScope === 'both'),
    [customPartyCategories]
  );

  const customCatById = useMemo(
    () => new Map((customPartyCategories || []).map(c => [c.id, c])),
    [customPartyCategories]
  );

  const duplicatePartyClusters = useMemo(
    () => findDuplicatePartyClusters(parties, 0.84),
    [parties]
  );

  const localBuiltinCategories = useMemo(() => {
    const defaults: Array<{ key: 'customer' | 'supplier' | 'cutter_maker'; defaultName: string; defaultColor: CustomCategoryColor }> = [
      { key: 'customer', defaultName: 'Customers', defaultColor: 'blue' },
      { key: 'supplier', defaultName: 'Leather Suppliers', defaultColor: 'amber' },
      { key: 'cutter_maker', defaultName: 'Cutter Makers', defaultColor: 'green' }
    ];
    return defaults
      .map(d => {
        const meta = settings.ledgerCategoryMeta?.[`local_${d.key}`];
        if (meta?.deleted) return null;
        return {
          key: d.key,
          name: meta?.name?.trim() || d.defaultName,
          color: (meta?.color as CustomCategoryColor) || d.defaultColor
        };
      })
      .filter((x): x is { key: 'customer' | 'supplier' | 'cutter_maker'; name: string; color: CustomCategoryColor } => Boolean(x));
  }, [settings.ledgerCategoryMeta]);

  const exportBuiltinCategories = useMemo(() => {
    const defaults: Array<{ key: 'customer' | 'supplier' | 'bank'; defaultName: string; defaultColor: CustomCategoryColor }> = [
      { key: 'customer', defaultName: 'Customers', defaultColor: 'blue' },
      { key: 'supplier', defaultName: 'Suppliers', defaultColor: 'amber' },
      { key: 'bank', defaultName: 'Banks', defaultColor: 'green' }
    ];
    return defaults
      .map(d => {
        const meta = settings.ledgerCategoryMeta?.[`export_${d.key}`];
        if (meta?.deleted) return null;
        return {
          key: d.key,
          name: meta?.name?.trim() || d.defaultName,
          color: (meta?.color as CustomCategoryColor) || d.defaultColor
        };
      })
      .filter((x): x is { key: 'customer' | 'supplier' | 'bank'; name: string; color: CustomCategoryColor } => Boolean(x));
  }, [settings.ledgerCategoryMeta]);

  const localMasterPartyOptions = useMemo<PartyLikeOption[]>(
    () => buildMasterPartyOptions(parties, orderCompanies, orders, 'local'),
    [parties, orderCompanies, orders]
  );

  const exportMasterPartyOptions = useMemo<PartyLikeOption[]>(
    () => buildMasterPartyOptions(parties, orderCompanies, orders, 'export'),
    [parties, orderCompanies, orders]
  );

  const addLocalSimilarMatches = useMemo(
    () =>
      localPartyEntryMode === 'create_new' && !editingParty
        ? findSimilarParties(name, localMasterPartyOptions, undefined, 0.78)
        : [],
    [name, localMasterPartyOptions, localPartyEntryMode, editingParty]
  );

  const addExportSimilarMatches = useMemo(
    () =>
      expPartyEntryMode === 'create_new'
        ? findSimilarParties(expCompName, exportMasterPartyOptions, undefined, 0.78)
        : [],
    [expCompName, exportMasterPartyOptions, expPartyEntryMode]
  );

  // Separate Local vs Export parties cleanly:
  // Legacy parties without ledgerScope safely appear in Export Ledger by default (never hidden or lost)
  const localParties = useMemo(
    () => parties.filter(p => p.ledgerScope === 'local'),
    [parties]
  );

  const exportParties = useMemo(
    () => parties.filter(p => p.ledgerScope !== 'local'),
    [parties]
  );

  useEffect(() => {
    if (initialMode === 'local') {
      setIsExportUnlocked(false);
      setLedgerMode('local');
    } else if (initialMode === 'export') {
      if (isExportUnlocked) {
        setLedgerMode('export');
      } else {
        setExportLockKeyInput('');
        setShowExportLockKey(false);
        setExportLockError('');
        setIsExportLockModalOpen(true);
      }
    } else if (initialMode === 'home') {
      setLedgerMode('home');
    }
  }, [initialMode]);

  useEffect(() => {
    const resetHome = () => {
      setSelectedLocalPartyId(null);
      setSelectedExportPartyId(null);
      setSelectedAdvancePartyId(null);
      setLocalMainTab('party');
      setExportTab('party');
      setExportView('list');
      setIsExportUnlocked(false);
      setLedgerMode('home');
    };
    window.addEventListener('factory:reset-khata-home', resetHome);
    return () => window.removeEventListener('factory:reset-khata-home', resetHome);
  }, []);

  // Live balances computed strictly from deduplicated partyTransactions (never stale cached currentBalance)
  const liveBalanceByPartyId = useMemo(() => {
    const dedupedTx = Array.from(new Map(partyTransactions.map(t => [t.id, t])).values());
    const map = new Map<string, number>();
    parties.forEach(p => {
      const opening = Number(p.openingBalance) || 0;
      const bal = dedupedTx
        .filter(t => t.partyId === p.id)
        .reduce((acc, tx) => {
          const amt = Number(tx.amount) || 0;
          return tx.type === 'debit' ? acc + amt : acc - amt;
        }, opening);
      map.set(p.id, bal);
    });
    return map;
  }, [parties, partyTransactions]);

  const getLiveBal = (p: Party | null | undefined): number => {
    if (!p) return 0;
    return liveBalanceByPartyId.get(p.id) ?? (Number(p.openingBalance) || 0);
  };

  // V63 + V69: Only genuine Bills appear in BILLS / ALL BILLS (never Cash, Freight, Old Balance, or Random Ledger entries)
  const isGenuineBillRecord = (b: ExportBill | undefined | null): b is ExportBill => {
    if (!b) return false;
    if (b.entryKind === 'random_entry') return false;
    if (b.isCancelled) return true;
    if (b.isPaperBill) return true;
    const items = b.items || [];
    const hasStockItem = items.some(
      it => !isNonStockLedgerEntryName(it.article) && ((Number(it.qty) || 0) > 0 || (Number(it.amount) || 0) > 0)
    );
    const hasPairs = (Number(b.totalPairs) || 0) > 0 || (Number(b.originalTotalPairs) || 0) > 0;
    const hasAdjustments = (b.adjustments || []).some(adj => (Number(adj.amount) || 0) > 0);
    if (b.entryKind === 'bill') {
      return hasStockItem || hasPairs || items.length > 0 || hasAdjustments;
    }
    // Legacy records without entryKind: hide non-stock ledger stubs (Freight/Cash/Rial/Old Balance with 0 pairs)
    return hasStockItem || hasPairs;
  };

  const isGenuineReceiveBillRecord = (r: ReceiveBill | undefined | null): r is ReceiveBill => {
    if (!r) return false;
    if (r.entryKind === 'random_entry') return false;
    const items = r.items || [];
    const hasStockItem = items.some(
      it => !isNonStockLedgerEntryName(it.article) && ((Number(it.qty) || 0) > 0 || (Number(it.amount) || 0) > 0)
    );
    const hasPairs = (Number(r.totalPairs) || 0) > 0 || (Number(r.qty) || 0) > 0;
    const hasAdjustments = (r.adjustments || []).some(adj => (Number(adj.amount) || 0) > 0);
    if (r.entryKind === 'bill') {
      return hasStockItem || hasPairs || hasAdjustments || items.length > 0;
    }
    return hasStockItem || hasPairs || Boolean((r.billNo || '').trim() && (Number(r.amount) || 0) > 0);
  };

  // Strict scope separation for Bills & Receive Bills (Local vs Export never mix)
  const scopedExportBills = useMemo(
    () => exportBills.filter(b => b.ledgerScope !== 'local'),
    [exportBills]
  );

  const scopedLocalBills = useMemo(
    () => exportBills.filter(b => b.ledgerScope === 'local'),
    [exportBills]
  );

  // V63: Unified Export + Local Bills contain ONLY genuine Bills (no synthetic ledger transactions converted to fake bills)
  const { unifiedExportBills, unifiedLocalBills, syntheticTxByBillId } = useMemo(() => {
    return {
      unifiedExportBills: scopedExportBills.filter(isGenuineBillRecord),
      unifiedLocalBills: scopedLocalBills.filter(isGenuineBillRecord),
      syntheticTxByBillId: new Map<string, PartyTransaction>()
    };
  }, [scopedExportBills, scopedLocalBills]);

  const allUnifiedBills = useMemo(
    () => [...unifiedExportBills, ...unifiedLocalBills],
    [unifiedExportBills, unifiedLocalBills]
  );

  const scopedExportReceiveBills = useMemo(
    () => receiveBills.filter(r => r.ledgerScope !== 'local' && isGenuineReceiveBillRecord(r)),
    [receiveBills]
  );

  const scopedLocalReceiveBills = useMemo(
    () => receiveBills.filter(r => r.ledgerScope === 'local' && isGenuineReceiveBillRecord(r)),
    [receiveBills]
  );

  // Deep link to specific Export Bill (e.g. from Order Detail header badge)
  useEffect(() => {
    if (!selectedExportBillId) return;
    if (!isExportUnlocked) {
      setPendingExportBillId(selectedExportBillId);
      setSelectedExportBillId(null);
      setExportLockKeyInput('');
      setShowExportLockKey(false);
      setExportLockError('');
      setIsExportLockModalOpen(true);
      return;
    }
    const matched = allUnifiedBills.find(b => b.id === selectedExportBillId);
    setLedgerMode('export');
    setExportTab('bill');
    if (matched) {
      setSelectedBillDetail(matched);
      setSelectedExportPartyId(matched.partyId);
      setBillBackTarget('all_bills');
      setExportView('bill_detail');
    } else {
      setExportView('list');
    }
    setSelectedExportBillId(null);
  }, [selectedExportBillId, allUnifiedBills, setSelectedExportBillId, isExportUnlocked]);

  // Close open modals & category menus on Escape key
  useEffect(() => {
    const hasModal =
      isExportLockModalOpen ||
      isAddOpen ||
      isAddExportCompanyOpen ||
      isAddExportBillOpen ||
      isAddExportPaymentOpen ||
      isAddReceiveBillOpen ||
      isConfirmSaveExportBillOpen ||
      isPartySettingsOpen ||
      isReminderModalOpen ||
      isSmsModalOpen ||
      isAddCategoryModalOpen ||
      selectedKhataTx ||
      selectedLocalBillDetail ||
      localEntryModalKind ||
      billToCancel ||
      billToMove;
    if (!hasModal && !categoryActionMenu) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (categoryActionMenu) {
          setCategoryActionMenu(null);
        }
        if (categoryToDelete || txToDelete || partyToDelete || billToDelete || receiveBillToDelete) {
          return;
        }
        if (isAddCategoryModalOpen) {
          if (!isSavingCustomCategory) setIsAddCategoryModalOpen(false);
          return;
        }
        if (isExportLockModalOpen) {
          setIsExportLockModalOpen(false);
          setExportLockKeyInput('');
          setExportLockError('');
          setPendingExportBillId(null);
        } else if (isConfirmSaveExportBillOpen) setIsConfirmSaveExportBillOpen(false);
        else if (billToCancel) setBillToCancel(null);
        else if (billToMove) setBillToMove(null);
        else if (localEntryModalKind) setLocalEntryModalKind(null);
        else {
          setIsAddOpen(false);
          setIsAddExportCompanyOpen(false);
          setIsAddExportBillOpen(false);
          setIsAddExportPaymentOpen(false);
          setIsAddReceiveBillOpen(false);
          setIsPartySettingsOpen(false);
          setIsReminderModalOpen(false);
          setIsSmsModalOpen(false);
          setSelectedKhataTx(null);
          setSelectedLocalBillDetail(null);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    categoryActionMenu,
    categoryToDelete,
    txToDelete,
    partyToDelete,
    billToDelete,
    receiveBillToDelete,
    isAddCategoryModalOpen,
    isSavingCustomCategory,
    isExportLockModalOpen,
    isAddOpen,
    isAddExportCompanyOpen,
    isAddExportBillOpen,
    isAddExportPaymentOpen,
    isAddReceiveBillOpen,
    isConfirmSaveExportBillOpen,
    isPartySettingsOpen,
    isReminderModalOpen,
    isSmsModalOpen,
    selectedKhataTx,
    selectedLocalBillDetail,
    localEntryModalKind,
    billToCancel,
    billToMove
  ]);

  useLayoutEffect(() => {
    if (!categoryActionMenu || !categoryActionMenuRef.current) return;
    categoryActionMenuRef.current.style.top = `${categoryActionMenu.top}px`;
    categoryActionMenuRef.current.style.left = `${categoryActionMenu.left}px`;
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

  // Local Totals (Strictly Local Only)
  const localReceivable = localParties
    .filter(p => getLiveBal(p) > 0)
    .reduce((s, p) => s + getLiveBal(p), 0);
  const localPayable = localParties
    .filter(p => getLiveBal(p) < 0)
    .reduce((s, p) => s + Math.abs(getLiveBal(p)), 0);
  const localNetBalance = localReceivable - localPayable;

  // Export Totals (Strictly Export Only — never mixed with Local, excludes Cancelled bills)
  const exportMetrics = useMemo(() => {
    const exportPartyIds = new Set(exportParties.map(p => p.id));
    const exportTxs = partyTransactions.filter(
      t => t.ledgerScope === 'export' || (!t.ledgerScope && exportPartyIds.has(t.partyId))
    );
    const totalBilled =
      scopedExportBills
        .filter(b => !b.isCancelled && b.entryType !== 'give')
        .reduce((s, b) => s + (Number(b.billAmount) || 0), 0) +
      exportTxs
        .filter(t => t.type === 'debit' && t.referenceType !== 'export_bill')
        .reduce((s, t) => s + (Number(t.amount) || 0), 0) +
      exportParties.reduce((s, p) => s + Math.max(0, Number(p.openingBalance) || 0), 0);
    const totalReceived = exportTxs
      .filter(t => t.type === 'credit')
      .reduce((s, t) => s + (Number(t.amount) || 0), 0);
    const balanceDue = exportParties.reduce((s, p) => s + (liveBalanceByPartyId.get(p.id) ?? (Number(p.openingBalance) || 0)), 0);
    return { totalBilled, totalReceived, balanceDue };
  }, [exportParties, scopedExportBills, partyTransactions, liveBalanceByPartyId]);

  const advanceWorkspaceStats = useMemo(() => {
    let totalGiven = 0;
    let totalRecovered = 0;
    let totalBalance = 0;
    advanceParties.forEach(p => {
      const st = getAdvanceStatsForParty(p.id, advanceEntries, p.createdAt, p.openingBalance);
      totalGiven += st.totalGiven;
      totalRecovered += st.totalRecovered;
      totalBalance += st.balance;
    });
    return {
      totalParties: advanceParties.length,
      totalGiven: Number(totalGiven.toFixed(2)),
      totalRecovered: Number(totalRecovered.toFixed(2)),
      totalBalance: Number(totalBalance.toFixed(2))
    };
  }, [advanceParties, advanceEntries]);

  // DigiKhata All Parties List: Strictly LOCAL + ADVANCE parties only (Export Ledger stays isolated)
  const allPartiesDirectoryRows = useMemo<DigiKhataPartyRow[]>(() => {
    const localRows: DigiKhataPartyRow[] = localParties.map(p => {
      const customCat = p.customCategory && p.customCategory !== '__all_only__' ? customCatById.get(p.customCategory) : undefined;
      const catLabel = customCat?.name || (p.type === 'supplier' ? 'Leather Supplier' : p.type === 'cutter_maker' ? 'Cutter Maker' : 'Customer');
      return {
        id: p.id,
        scope: 'local',
        name: p.name,
        phone: p.phone,
        category: catLabel,
        lastActivity: p.createdAt,
        entityKind: p.entityKind || (p.type === 'cutter_maker' ? 'banda' : 'party'),
        balance: liveBalanceByPartyId.get(p.id) ?? (Number(p.openingBalance) || 0)
      };
    });
    const advRows: DigiKhataPartyRow[] = advanceParties.map(p => {
      const st = getAdvanceStatsForParty(p.id, advanceEntries, p.createdAt, p.openingBalance);
      const normCat = normalizeAdvanceCategoryKey(p.category);
      const defaultKind: 'party' | 'banda' =
        normCat === 'cutter' || normCat === 'maker' || normCat === 'job_holder' || normCat === 'packing'
          ? 'banda'
          : 'party';
      return {
        id: p.id,
        scope: 'advance',
        name: p.name,
        phone: p.phone,
        category: p.category || 'Advance',
        lastActivity: st.lastActivityDate || p.createdAt,
        entityKind: p.entityKind || defaultKind,
        balance: st.balance
      };
    });
    return [...localRows, ...advRows];
  }, [localParties, advanceParties, advanceEntries, liveBalanceByPartyId, customCatById]);


  // All Export Companies enriched with category, totals & newest-first timestamp
  const allExportCompanyRows = useMemo(() => {
    return exportParties
      .map(p => {
        const category = getPartyExportCategory(p);
        const allCompBills = scopedExportBills.filter(b => b.partyId === p.id);
        const activeCompBills = allCompBills.filter(b => !b.isCancelled);
        const compTxs = partyTransactions.filter(t => t.partyId === p.id && t.ledgerScope !== 'local');
        const totalBill =
          activeCompBills
            .filter(b => b.entryType !== 'give')
            .reduce((s, b) => s + (Number(b.billAmount) || 0), 0) +
          compTxs
            .filter(t => t.type === 'debit' && t.referenceType !== 'export_bill')
            .reduce((s, t) => s + (Number(t.amount) || 0), 0) +
          Math.max(0, Number(p.openingBalance) || 0);
        const totalReceived =
          compTxs
            .filter(t => t.type === 'credit')
            .reduce((s, t) => s + (Number(t.amount) || 0), 0) +
          Math.abs(Math.min(0, Number(p.openingBalance) || 0));

        let lastActivityDate = safeStr(p.createdAt).slice(0, 10);
        let lastActivityTs = p.createdAt || '';
        let lastSortKey = toSortableDateTime(lastActivityDate, lastActivityTs);

        activeCompBills.forEach(b => {
          const ts = b.updatedAt || b.createdAt || '';
          const sk = toSortableDateTime(b.date, ts);
          if (sk > lastSortKey) {
            lastSortKey = sk;
            lastActivityDate = b.date || safeStr(ts).slice(0, 10);
            lastActivityTs = ts;
          }
        });
        compTxs.forEach(t => {
          const ts = t.createdAt || '';
          const sk = toSortableDateTime(t.date, ts);
          if (sk > lastSortKey) {
            lastSortKey = sk;
            lastActivityDate = t.date || safeStr(ts).slice(0, 10);
            lastActivityTs = ts;
          }
        });

        const billNoSet = new Set<string>();
        allCompBills.forEach(b => {
          if (b.billNo) billNoSet.add(safeStr(b.billNo).toLowerCase());
        });
        compTxs.forEach(t => {
          if (t.billNo) billNoSet.add(safeStr(t.billNo).toLowerCase());
        });

        const isAllOnly = p.customCategory === '__all_only__';
        const customCat = !isAllOnly && p.customCategory ? customCatById.get(p.customCategory) : undefined;
        const builtinMeta = settings.ledgerCategoryMeta?.[`export_${category}`];
        const isBuiltinActive = !builtinMeta?.deleted;
        const activeCategoryKey = customCat
          ? customCat.id
          : isAllOnly || !isBuiltinActive
            ? '__all_only__'
            : category;
        const categoryDisplayLabel = customCat
          ? customCat.name
          : isAllOnly || !isBuiltinActive
            ? 'General'
            : (builtinMeta?.name?.trim() || CATEGORY_LABELS[category]);
        return {
          party: p,
          category,
          activeCategoryKey,
          customCategoryId: customCat ? customCat.id : undefined,
          customCategoryObj: customCat,
          categoryLabel: categoryDisplayLabel,
          billCount: activeCompBills.length,
          billNos: Array.from(billNoSet),
          totalBill,
          totalReceived,
          balanceDue: liveBalanceByPartyId.get(p.id) ?? (Number(p.openingBalance) || 0),
          lastActivity: lastSortKey,
          lastActivityDate,
          lastActivityTs
        };
      })
      .sort((a, b) => safeStr(b.lastActivity).localeCompare(safeStr(a.lastActivity)));
  }, [exportParties, scopedExportBills, partyTransactions, liveBalanceByPartyId, customCatById, settings.ledgerCategoryMeta]);

  const isExportCombineActive = Boolean(exportCombinedCategoryKeys && exportCombinedCategoryKeys.length >= 2);

  // Filtered by Page 1 Category Tabs ([All] [Customers] [Suppliers] [Banks] [Custom...]) or Combine Data + Search
  const exportCompanyRows = useMemo(() => {
    const q = exportSearch.trim().toLowerCase();
    const combineSet =
      exportCombinedCategoryKeys && exportCombinedCategoryKeys.length >= 2
        ? new Set(exportCombinedCategoryKeys)
        : null;
    const filtered = allExportCompanyRows.filter(row => {
      if (combineSet) {
        if (!combineSet.has(row.activeCategoryKey)) return false;
      } else if (partyCategoryTab !== 'all') {
        if (row.activeCategoryKey !== partyCategoryTab) return false;
      }
      if (exportBalanceFilter !== 'all') {
        const cleanBal = Math.abs(row.balanceDue) < 0.005 ? 0 : row.balanceDue;
        if (exportBalanceFilter === 'get' && cleanBal <= 0) return false;
        if (exportBalanceFilter === 'give' && cleanBal >= 0) return false;
        if (exportBalanceFilter === 'settled' && cleanBal !== 0) return false;
      }
      if (!q) return true;
      return (
        safeStr(row.party.name).toLowerCase().includes(q) ||
        safeStr(row.party.phone).toLowerCase().includes(q) ||
        row.billNos.some(bn => bn.includes(q))
      );
    });
    if (combineSet) {
      return [...filtered].sort((a, b) =>
        safeStr(a.party.name).localeCompare(safeStr(b.party.name), undefined, { sensitivity: 'base' })
      );
    }
    return filtered;
  }, [allExportCompanyRows, partyCategoryTab, exportCombinedCategoryKeys, exportSearch, exportBalanceFilter]);

  // Category counts & active tab / combined total summary
  const categoryStats = useMemo(() => {
    const counts = { customer: 0, supplier: 0, bank: 0, all: allExportCompanyRows.length };
    const customCounts: Record<string, number> = {};
    allExportCompanyRows.forEach(r => {
      if (
        r.activeCategoryKey === 'customer' ||
        r.activeCategoryKey === 'supplier' ||
        r.activeCategoryKey === 'bank'
      ) {
        counts[r.activeCategoryKey] += 1;
      } else if (r.customCategoryId) {
        customCounts[r.customCategoryId] = (customCounts[r.customCategoryId] || 0) + 1;
      }
    });
    const combineSet =
      exportCombinedCategoryKeys && exportCombinedCategoryKeys.length >= 2
        ? new Set(exportCombinedCategoryKeys)
        : null;
    const activeRows = combineSet
      ? allExportCompanyRows.filter(r => combineSet.has(r.activeCategoryKey))
      : partyCategoryTab === 'all'
        ? allExportCompanyRows
        : allExportCompanyRows.filter(r => r.activeCategoryKey === partyCategoryTab);
    const netTotal = activeRows.reduce((s, r) => s + r.balanceDue, 0);
    const totalGave = activeRows.reduce((s, r) => s + r.totalBill, 0);
    const totalGot = activeRows.reduce((s, r) => s + r.totalReceived, 0);
    const totalWillGet = activeRows.reduce((s, r) => s + Math.max(0, r.balanceDue), 0);
    const totalWillGive = activeRows.reduce((s, r) => s + Math.abs(Math.min(0, r.balanceDue)), 0);
    return { counts, customCounts, netTotal, totalGave, totalGot, totalWillGet, totalWillGive };
  }, [allExportCompanyRows, partyCategoryTab, exportCombinedCategoryKeys]);

  // All Local Parties enriched identically to Export Ledger rows (Newest-first + Bill No. search)
  const allLocalCompanyRows = useMemo(() => {
    return localParties
      .map(p => {
        const typeKey: 'customer' | 'supplier' | 'cutter_maker' =
          p.type === 'supplier' ? 'supplier' : p.type === 'cutter_maker' ? 'cutter_maker' : 'customer';
        const isAllOnly = p.customCategory === '__all_only__';
        const customCat = !isAllOnly && p.customCategory ? customCatById.get(p.customCategory) : undefined;
        const builtinMeta = settings.ledgerCategoryMeta?.[`local_${typeKey}`];
        const isBuiltinActive = !builtinMeta?.deleted;
        const activeCategoryKey = customCat
          ? customCat.id
          : isAllOnly || !isBuiltinActive
            ? '__all_only__'
            : typeKey;
        const typeLabel = customCat
          ? customCat.name
          : isAllOnly || !isBuiltinActive
            ? 'General'
            : builtinMeta?.name?.trim() ||
              (typeKey === 'supplier'
                ? 'Leather Supplier'
                : typeKey === 'cutter_maker'
                  ? 'Cutter Maker'
                  : 'Customer');
        const allCompBills = scopedLocalBills.filter(b => b.partyId === p.id);
        const activeCompBills = allCompBills.filter(b => !b.isCancelled);
        const compTxs = partyTransactions.filter(t => t.partyId === p.id && t.ledgerScope !== 'export');
        const opening = Number(p.openingBalance) || 0;
        const totalGave =
          compTxs.filter(t => t.type !== 'debit').reduce((s, t) => s + (Number(t.amount) || 0), 0) +
          Math.abs(Math.min(0, opening));
        const totalGot =
          compTxs.filter(t => t.type === 'debit').reduce((s, t) => s + (Number(t.amount) || 0), 0) +
          Math.max(0, opening);

        let lastActivityDate = safeStr(p.createdAt).slice(0, 10);
        let lastActivityTs = p.createdAt || '';
        let lastSortKey = toSortableDateTime(lastActivityDate, lastActivityTs);

        activeCompBills.forEach(b => {
          const ts = b.updatedAt || b.createdAt || '';
          const sk = toSortableDateTime(b.date, ts);
          if (sk > lastSortKey) {
            lastSortKey = sk;
            lastActivityDate = b.date || safeStr(ts).slice(0, 10);
            lastActivityTs = ts;
          }
        });
        compTxs.forEach(t => {
          const ts = t.createdAt || '';
          const sk = toSortableDateTime(t.date, ts);
          if (sk > lastSortKey) {
            lastSortKey = sk;
            lastActivityDate = t.date || safeStr(ts).slice(0, 10);
            lastActivityTs = ts;
          }
        });

        const billNoSet = new Set<string>();
        allCompBills.forEach(b => {
          if (b.billNo) billNoSet.add(safeStr(b.billNo).toLowerCase());
        });
        compTxs.forEach(t => {
          if (t.billNo) billNoSet.add(safeStr(t.billNo).toLowerCase());
        });

        return {
          party: p,
          typeKey,
          activeCategoryKey,
          customCategoryId: customCat ? customCat.id : undefined,
          customCategoryObj: customCat,
          categoryLabel: typeLabel,
          billCount: activeCompBills.length,
          billNos: Array.from(billNoSet),
          totalGave,
          totalGot,
          totalBill: totalGot,
          totalReceived: totalGave,
          balanceDue: liveBalanceByPartyId.get(p.id) ?? opening,
          lastActivity: lastSortKey,
          lastActivityDate,
          lastActivityTs
        };
      })
      .sort((a, b) => safeStr(b.lastActivity).localeCompare(safeStr(a.lastActivity)));
  }, [localParties, scopedLocalBills, partyTransactions, liveBalanceByPartyId, customCatById, settings.ledgerCategoryMeta]);

  const isLocalCombineActive = Boolean(localCombinedCategoryKeys && localCombinedCategoryKeys.length >= 2);

  const localCompanyRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const combineSet =
      localCombinedCategoryKeys && localCombinedCategoryKeys.length >= 2
        ? new Set(localCombinedCategoryKeys)
        : null;
    const filtered = allLocalCompanyRows.filter(row => {
      if (combineSet) {
        if (!combineSet.has(row.activeCategoryKey)) return false;
      } else if (activeTab !== 'all') {
        if (row.activeCategoryKey !== activeTab) return false;
      }
      if (localBalanceFilter !== 'all') {
        const cleanBal = Math.abs(row.balanceDue) < 0.005 ? 0 : row.balanceDue;
        if (localBalanceFilter === 'get' && cleanBal <= 0) return false;
        if (localBalanceFilter === 'give' && cleanBal >= 0) return false;
        if (localBalanceFilter === 'settled' && cleanBal !== 0) return false;
      }
      if (!q) return true;
      return (
        safeStr(row.party.name).toLowerCase().includes(q) ||
        safeStr(row.party.phone).toLowerCase().includes(q) ||
        row.billNos.some(bn => bn.includes(q))
      );
    });
    if (combineSet) {
      return [...filtered].sort((a, b) =>
        safeStr(a.party.name).localeCompare(safeStr(b.party.name), undefined, { sensitivity: 'base' })
      );
    }
    return filtered;
  }, [allLocalCompanyRows, activeTab, localCombinedCategoryKeys, search, localBalanceFilter]);

  const localCategoryStats = useMemo(() => {
    const counts = { customer: 0, supplier: 0, cutter_maker: 0, all: allLocalCompanyRows.length };
    const customCounts: Record<string, number> = {};
    allLocalCompanyRows.forEach(r => {
      if (
        r.activeCategoryKey === 'customer' ||
        r.activeCategoryKey === 'supplier' ||
        r.activeCategoryKey === 'cutter_maker'
      ) {
        counts[r.activeCategoryKey] += 1;
      } else if (r.customCategoryId) {
        customCounts[r.customCategoryId] = (customCounts[r.customCategoryId] || 0) + 1;
      }
    });
    const combineSet =
      localCombinedCategoryKeys && localCombinedCategoryKeys.length >= 2
        ? new Set(localCombinedCategoryKeys)
        : null;
    const activeRows = combineSet
      ? allLocalCompanyRows.filter(r => combineSet.has(r.activeCategoryKey))
      : activeTab === 'all'
        ? allLocalCompanyRows
        : allLocalCompanyRows.filter(r => r.activeCategoryKey === activeTab);
    const netTotal = activeRows.reduce((s, r) => s + r.balanceDue, 0);
    const totalGave = activeRows.reduce((s, r) => s + r.totalGave, 0);
    const totalGot = activeRows.reduce((s, r) => s + r.totalGot, 0);
    const totalWillGet = activeRows.reduce((s, r) => s + Math.max(0, r.balanceDue), 0);
    const totalWillGive = activeRows.reduce((s, r) => s + Math.abs(Math.min(0, r.balanceDue)), 0);
    return { counts, customCounts, netTotal, totalGave, totalGot, totalWillGet, totalWillGive };
  }, [allLocalCompanyRows, activeTab, localCombinedCategoryKeys]);

  const localCategoryOptions = useMemo<UnifiedPartyCategoryOption[]>(() => {
    const builtIns: UnifiedPartyCategoryOption[] = localBuiltinCategories.map(b => ({
      key: b.key,
      name: b.name,
      count: localCategoryStats.counts[b.key] || 0,
      colorDotClass: (CUSTOM_CATEGORY_COLORS[b.color] || CUSTOM_CATEGORY_COLORS.blue).dot,
      isBuiltIn: true
    }));
    const customs: UnifiedPartyCategoryOption[] = localCustomCategories.map(cat => ({
      key: cat.id,
      name: cat.name,
      count: localCategoryStats.customCounts[cat.id] || 0,
      colorDotClass: (CUSTOM_CATEGORY_COLORS[cat.color] || CUSTOM_CATEGORY_COLORS.indigo).dot,
      isBuiltIn: false,
      customCat: cat
    }));
    return [...builtIns, ...customs];
  }, [localBuiltinCategories, localCustomCategories, localCategoryStats]);

  const exportCategoryOptions = useMemo<UnifiedPartyCategoryOption[]>(() => {
    const builtIns: UnifiedPartyCategoryOption[] = exportBuiltinCategories.map(b => ({
      key: b.key,
      name: b.name,
      count: categoryStats.counts[b.key] || 0,
      colorDotClass: (CUSTOM_CATEGORY_COLORS[b.color] || CUSTOM_CATEGORY_COLORS.blue).dot,
      isBuiltIn: true
    }));
    const customs: UnifiedPartyCategoryOption[] = exportCustomCategories.map(cat => ({
      key: cat.id,
      name: cat.name,
      count: categoryStats.customCounts[cat.id] || 0,
      colorDotClass: (CUSTOM_CATEGORY_COLORS[cat.color] || CUSTOM_CATEGORY_COLORS.indigo).dot,
      isBuiltIn: false,
      customCat: cat
    }));
    return [...builtIns, ...customs];
  }, [exportBuiltinCategories, exportCustomCategories, categoryStats]);

  useEffect(() => {
    if (activeTab !== 'all' && !localCategoryOptions.some(c => c.key === activeTab)) {
      setActiveTab('all');
    }
    if (localCombinedCategoryKeys) {
      const valid = new Set(localCategoryOptions.map(c => c.key));
      const next = localCombinedCategoryKeys.filter(k => valid.has(k));
      if (next.length < 2) {
        setLocalCombinedCategoryKeys(null);
      } else if (next.length !== localCombinedCategoryKeys.length) {
        setLocalCombinedCategoryKeys(next);
      }
    }
  }, [activeTab, localCategoryOptions, localCombinedCategoryKeys]);

  useEffect(() => {
    if (partyCategoryTab !== 'all' && !exportCategoryOptions.some(c => c.key === partyCategoryTab)) {
      setPartyCategoryTab('all');
    }
    if (exportCombinedCategoryKeys) {
      const valid = new Set(exportCategoryOptions.map(c => c.key));
      const next = exportCombinedCategoryKeys.filter(k => valid.has(k));
      if (next.length < 2) {
        setExportCombinedCategoryKeys(null);
      } else if (next.length !== exportCombinedCategoryKeys.length) {
        setExportCombinedCategoryKeys(next);
      }
    }
  }, [partyCategoryTab, exportCategoryOptions, exportCombinedCategoryKeys]);

  const localCombinedNames = useMemo(() => {
    if (!localCombinedCategoryKeys) return [];
    const map = new Map(localCategoryOptions.map(c => [c.key, c.name]));
    return localCombinedCategoryKeys.map(k => map.get(k) || k);
  }, [localCombinedCategoryKeys, localCategoryOptions]);

  const exportCombinedNames = useMemo(() => {
    if (!exportCombinedCategoryKeys) return [];
    const map = new Map(exportCategoryOptions.map(c => [c.key, c.name]));
    return exportCombinedCategoryKeys.map(k => map.get(k) || k);
  }, [exportCombinedCategoryKeys, exportCategoryOptions]);

  const selectedExportParty = useMemo(
    () => exportParties.find(p => p.id === selectedExportPartyId) || null,
    [exportParties, selectedExportPartyId]
  );

  const selectedLocalParty = useMemo(
    () => localParties.find(p => p.id === selectedLocalPartyId) || null,
    [localParties, selectedLocalPartyId]
  );

  useEffect(() => {
    const shouldShrink =
      (ledgerMode === 'local' && localMainTab === 'party' && (Boolean(selectedLocalParty) || isLocalListFullScreen)) ||
      (ledgerMode === 'export' && exportTab === 'party' && (Boolean(selectedExportParty) || isExportListFullScreen)) ||
      Boolean(selectedLocalBillDetail) ||
      Boolean(ledgerMode === 'export' && (exportView === 'bill_detail' || selectedBillDetail)) ||
      Boolean(selectedReceiveBillDetail) ||
      Boolean(fullScreenPartyScope);
    window.dispatchEvent(new CustomEvent('factory:auto-shrink-sidebar', { detail: { collapsed: shouldShrink } }));
  }, [
    ledgerMode,
    localMainTab,
    exportTab,
    exportView,
    selectedLocalParty,
    selectedExportParty,
    isLocalListFullScreen,
    isLocalDetailFullScreen,
    isExportListFullScreen,
    isExportDetailFullScreen,
    selectedLocalBillDetail,
    selectedBillDetail,
    selectedReceiveBillDetail,
    fullScreenPartyScope
  ]);

  useEffect(() => {
    const label =
      ledgerMode === 'local'
        ? 'LOCAL LEDGER'
        : ledgerMode === 'export' && isExportUnlocked
          ? 'EXPORT LEDGER'
          : ledgerMode === 'advance'
            ? 'ADVANCE LEDGER'
            : ledgerMode === 'all_parties'
              ? 'ALL PARTIES LIST'
              : '';
    window.dispatchEvent(new CustomEvent('factory:khata-mode-label', { detail: { label } }));
  }, [ledgerMode, isExportUnlocked]);

  useEffect(() => {
    return () => {
      window.dispatchEvent(new CustomEvent('factory:auto-shrink-sidebar', { detail: { collapsed: false } }));
      window.dispatchEvent(new CustomEvent('factory:khata-mode-label', { detail: { label: '' } }));
    };
  }, []);

  const activeModalParty = ledgerMode === 'local' ? selectedLocalParty : selectedExportParty;

  const isBillOnYouGaveSide = (bill: ExportBill): boolean => {
    const isGive = bill.entryType === 'give';
    const baseGave = bill.ledgerScope === 'local' ? isGive : !isGive;
    return (Number(bill.billAmount) || 0) < 0 ? !baseGave : baseGave;
  };

  const findLinkedBillForTx = (
    tx: PartyTransaction,
    party: Party | null,
    primaryBills: ExportBill[],
    fallbackBills: ExportBill[] = exportBills
  ): ExportBill | undefined => {
    // Plain Cash / Direct Payment / Adjustment entries stay Ledger Entries — never treat as Bills
    if (tx.referenceType === 'cash_payment' || tx.billAdjustmentType) {
      return undefined;
    }
    const idTarget = tx.exportBillId || tx.referenceId;
    if (idTarget) {
      const byId = primaryBills.find(b => b.id === idTarget) || fallbackBills.find(b => b.id === idTarget);
      if (byId && isGenuineBillRecord(byId)) return byId;
    }
    // Only match by Bill No. for genuine bill transactions (not plain cash/freight entries)
    if (tx.referenceType !== 'export_bill' && !tx.exportBillId) {
      return undefined;
    }
    const partyNorm = normalizePartyName(party?.name || tx.partyName || '');
    const candidateBills = primaryBills.filter(
      b =>
        isGenuineBillRecord(b) &&
        ((party && b.partyId === party.id) || (partyNorm && normalizePartyName(b.companyName) === partyNorm))
    );
    const searchPool = candidateBills.length > 0 ? candidateBills : primaryBills.filter(isGenuineBillRecord);

    const txBillNorm = normBillRef(tx.billNo);
    if (txBillNorm && txBillNorm !== '-') {
      const byNo = searchPool.find(b => normBillRef(b.billNo) === txBillNorm);
      if (byNo) return byNo;
    }

    const descMatch = String(tx.description || '').match(/bill\s*(?:no\.?|#)?\s*[:#-]?\s*([a-z0-9_-]+)/i);
    if (descMatch?.[1]) {
      const descNorm = normBillRef(descMatch[1]);
      if (descNorm) {
        const byDescNo = searchPool.find(b => normBillRef(b.billNo) === descNorm);
        if (byDescNo) return byDescNo;
      }
    }
    return undefined;
  };

  const buildPartyKhataRows = (party: Party | null) => {
    if (!party) return [];
    const opening = Number(party.openingBalance) || 0;
    const txs = partyTransactions.filter(t => t.partyId === party.id);
    const cancelledAuditBills = exportBills.filter(
      b => b.partyId === party.id && b.isCancelled
    );

    type ChronEvent =
      | { kind: 'tx'; sortKey: string; tx: PartyTransaction }
      | { kind: 'cancelled_bill'; sortKey: string; bill: ExportBill };

    const events: ChronEvent[] = [
      ...txs.map(tx => ({
        kind: 'tx' as const,
        sortKey: toSortableDateTime(tx.date, tx.createdAt),
        tx
      })),
      ...cancelledAuditBills.map(bill => ({
        kind: 'cancelled_bill' as const,
        sortKey: toSortableDateTime(bill.date, bill.cancelledAt || bill.createdAt),
        bill
      }))
    ].sort((a, b) => a.sortKey.localeCompare(b.sortKey));

    let running = opening;
    const rows: Array<{
      id: string;
      date: string;
      createdAt?: string;
      billNo: string;
      description: string;
      entryLabel?: string;
      itemsCount?: number;
      billAmount: number;
      paymentReceived: number;
      balance: number;
      isOpening?: boolean;
      isReceiveBill?: boolean;
      isRealBill?: boolean;
      isCancelled?: boolean;
      originalAmount?: number;
      rawTx?: PartyTransaction;
      linkedBill?: ExportBill;
    }> = [];

    if (opening !== 0) {
      rows.push({
        id: 'opening-balance',
        date: party.createdAt?.slice(0, 10) || '-',
        createdAt: party.createdAt,
        billNo: '-',
        description: 'Opening Balance',
        entryLabel: 'Opening Balance',
        billAmount: opening > 0 ? opening : 0,
        paymentReceived: opening < 0 ? Math.abs(opening) : 0,
        balance: running,
        isOpening: true,
        isRealBill: false
      });
    }

    events.forEach(ev => {
      if (ev.kind === 'cancelled_bill') {
        const cb = ev.bill;
        rows.push({
          id: `cancelled-${cb.id}`,
          date: cb.date,
          createdAt: cb.cancelledAt || cb.createdAt,
          billNo: cb.billNo,
          description: `Bill Cancelled${cb.cancelReason ? ` (${cb.cancelReason})` : ''}`,
          entryLabel: `Bill Cancelled${cb.cancelReason ? ` (${cb.cancelReason})` : ''}`,
          itemsCount: cb.items?.length || 1,
          billAmount: 0,
          paymentReceived: 0,
          balance: running,
          isRealBill: true,
          isCancelled: true,
          originalAmount: Number(cb.originalBillAmount ?? cb.billAmount) || 0,
          linkedBill: cb
        });
        return;
      }

      const t = ev.tx;
      const amt = Number(t.amount) || 0;
      const isDebit = t.type === 'debit';
      running += isDebit ? amt : -amt;
      const isReceiveBill = t.referenceType === 'receive_bill' && t.entryKind !== 'random_entry';
      const linkedBill = !isReceiveBill ? findLinkedBillForTx(t, party, unifiedExportBills, allUnifiedBills) : undefined;
      const isSyntheticBill = Boolean(linkedBill && syntheticTxByBillId.has(linkedBill.id));
      const isRealBill =
        t.entryKind !== 'random_entry' &&
        ((isDebit && Boolean(linkedBill) && !isSyntheticBill && linkedBill?.entryKind !== 'random_entry') ||
          (t.referenceType === 'export_bill' && Boolean(linkedBill) && !isSyntheticBill && linkedBill?.entryKind !== 'random_entry') ||
          t.entryKind === 'bill' ||
          isReceiveBill);

      const isMaterialBill = Boolean(linkedBill?.billCategory === 'material_receipt');
      let displayTitle = sanitizeLedgerText(
        isMaterialBill ? t.description : formatGloveItemName(t.description),
        isDebit ? 'Bill' : 'Payment'
      );
      let entryLabel = displayTitle;
      let itemsCount: number | undefined;

      if (isRealBill && linkedBill && !isSyntheticBill) {
        const count = linkedBill.items?.length || 1;
        itemsCount = count;
        const customNote =
          linkedBill.description && !linkedBill.description.startsWith('Export Bill ') && !linkedBill.description.startsWith('Local Bill')
            ? sanitizeLedgerText(isMaterialBill ? linkedBill.description : formatGloveItemName(linkedBill.description))
            : '';
        const matArt = isMaterialBill ? (linkedBill.items?.[0]?.article || '').trim() : '';
        entryLabel = customNote || (matArt ? `Material: ${matArt}` : isMaterialBill ? 'Material Receipt' : 'Bill');
        displayTitle = customNote || (matArt ? `Material: ${matArt} · ${count} Item${count === 1 ? '' : 's'}` : `${isMaterialBill ? 'Material Receipt' : 'Bill'} · ${count} Item${count === 1 ? '' : 's'}`);
      } else if (isReceiveBill) {
        displayTitle = sanitizeLedgerText(
          t.itemCategory || t.description || '',
          t.orderNo ? `Order ${t.orderNo}` : 'Receive Bill'
        );
        entryLabel = displayTitle;
      }

      rows.push({
        id: t.id,
        date: t.date,
        createdAt: t.createdAt,
        billNo: t.billNo || linkedBill?.billNo || '-',
        description: displayTitle,
        entryLabel,
        itemsCount,
        billAmount: isDebit ? amt : 0,
        paymentReceived: isDebit ? 0 : amt,
        balance: running,
        isReceiveBill,
        isRealBill,
        rawTx: t,
        linkedBill: isDebit || t.referenceType === 'export_bill' || Boolean(t.exportBillId) ? linkedBill : undefined
      });
    });

    // Reverse so Newest entry appears at TOP and Oldest at BOTTOM
    return rows.reverse();
  };

  // Dedicated Local Party Statement rows builder (Credit/Payable = You Gave Red, Debit/Receivable = You Got Green)
  const buildLocalPartyKhataRows = (party: Party | null) => {
    if (!party) return [];
    const opening = Number(party.openingBalance) || 0;
    const txs = partyTransactions.filter(t => t.partyId === party.id);
    const cancelledLocalAuditBills = scopedLocalBills.filter(
      b => b.partyId === party.id && b.isCancelled
    );

    type LocalEvent =
      | { kind: 'tx'; sortKey: string; tx: PartyTransaction }
      | { kind: 'cancelled_bill'; sortKey: string; bill: ExportBill };

    const events: LocalEvent[] = [
      ...txs.map(tx => ({
        kind: 'tx' as const,
        sortKey: toSortableDateTime(tx.date, tx.createdAt),
        tx
      })),
      ...cancelledLocalAuditBills.map(bill => ({
        kind: 'cancelled_bill' as const,
        sortKey: toSortableDateTime(bill.date, bill.cancelledAt || bill.createdAt),
        bill
      }))
    ].sort((a, b) => a.sortKey.localeCompare(b.sortKey));

    let running = opening;
    const rows: Array<{
      id: string;
      date: string;
      createdAt?: string;
      billNo: string;
      description: string;
      entryLabel?: string;
      itemsCount?: number;
      youGave: number; // Credit / Payable (Red)
      youGot: number; // Debit / Receivable (Green)
      balance: number;
      isOpening?: boolean;
      isReceiveBill?: boolean;
      isRealBill?: boolean;
      isCancelled?: boolean;
      originalAmount?: number;
      rawTx?: PartyTransaction;
      linkedBill?: ExportBill;
    }> = [];

    if (opening !== 0) {
      rows.push({
        id: 'opening-balance',
        date: party.createdAt?.slice(0, 10) || '-',
        createdAt: party.createdAt,
        billNo: '-',
        description: 'Opening Balance',
        entryLabel: 'Opening Balance',
        youGave: opening < 0 ? Math.abs(opening) : 0,
        youGot: opening > 0 ? opening : 0,
        balance: running,
        isOpening: true,
        isRealBill: false
      });
    }

    events.forEach(ev => {
      if (ev.kind === 'cancelled_bill') {
        const cb = ev.bill;
        rows.push({
          id: `cancelled-local-${cb.id}`,
          date: cb.date,
          createdAt: cb.cancelledAt || cb.createdAt,
          billNo: cb.billNo,
          description: `Bill Cancelled${cb.cancelReason ? ` (${cb.cancelReason})` : ''}`,
          entryLabel: `Bill Cancelled${cb.cancelReason ? ` (${cb.cancelReason})` : ''}`,
          itemsCount: cb.items?.length || 1,
          youGave: 0,
          youGot: 0,
          balance: running,
          isRealBill: true,
          isCancelled: true,
          originalAmount: Number(cb.originalBillAmount ?? cb.billAmount) || 0,
          linkedBill: cb
        });
        return;
      }

      const t = ev.tx;
      const amt = Number(t.amount) || 0;
      const isDebit = t.type === 'debit';
      running += isDebit ? amt : -amt;
      const isReceiveBill = t.referenceType === 'receive_bill' && !t.billAdjustmentType && t.entryKind !== 'random_entry';
      const isMainBillTx = t.referenceType === 'export_bill';
      const linkedBill = !isReceiveBill ? findLinkedBillForTx(t, party, unifiedLocalBills, allUnifiedBills) : undefined;
      const isSyntheticBill = Boolean(linkedBill && syntheticTxByBillId.has(linkedBill.id));
      const isRealBill =
        t.entryKind !== 'random_entry' &&
        ((isMainBillTx && Boolean(linkedBill) && !isSyntheticBill && !linkedBill?.isCancelled && linkedBill?.entryKind !== 'random_entry') ||
          t.entryKind === 'bill' ||
          isReceiveBill);

      const isMaterialBill = Boolean(linkedBill?.billCategory === 'material_receipt');
      let displayDesc = sanitizeLedgerText(
        isMaterialBill ? t.description : formatGloveItemName(t.description),
        isReceiveBill ? 'Receive Bill' : isDebit ? 'You Got' : 'You Gave'
      );
      let entryLabel = displayDesc;
      let itemsCount: number | undefined;

      if (isRealBill && isMainBillTx && linkedBill && !isSyntheticBill && !linkedBill.isCancelled) {
        const count = linkedBill.items?.length || 1;
        itemsCount = count;
        const customNote =
          linkedBill.description && !linkedBill.description.startsWith('Local Bill') && !linkedBill.description.startsWith('Export Bill')
            ? sanitizeLedgerText(isMaterialBill ? linkedBill.description : formatGloveItemName(linkedBill.description))
            : '';
        const matArt = isMaterialBill ? (linkedBill.items?.[0]?.article || '').trim() : '';
        entryLabel = customNote || (matArt ? `Material: ${matArt}` : isMaterialBill ? 'Material Receipt' : 'Bill');
        displayDesc = customNote || (matArt ? `Material: ${matArt} · ${count} Item${count === 1 ? '' : 's'}` : `${isMaterialBill ? 'Material Receipt' : 'Bill'} · ${count} Item${count === 1 ? '' : 's'}`);
        if ((linkedBill.advanceLedgerCutAmount || 0) > 0) {
          const cutTag = `Adv Cut ${Number(linkedBill.advanceLedgerCutAmount).toLocaleString()}`;
          entryLabel = `${entryLabel} · ${cutTag}`;
          displayDesc = `${displayDesc} · ${cutTag}`;
        }
      }

      rows.push({
        id: t.id,
        date: t.date,
        createdAt: t.createdAt,
        billNo: t.billNo || linkedBill?.billNo || '-',
        description: displayDesc,
        entryLabel,
        itemsCount,
        youGave: isDebit ? 0 : amt,
        youGot: isDebit ? amt : 0,
        balance: running,
        isReceiveBill,
        isRealBill,
        rawTx: t,
        linkedBill
      });
    });

    return rows.reverse();
  };

  const selectedLocalLedgerRows = useMemo(
    () => buildLocalPartyKhataRows(selectedLocalParty),
    [selectedLocalParty, partyTransactions, scopedLocalBills, unifiedLocalBills, allUnifiedBills, syntheticTxByBillId]
  );

  // Chronological running balance oldest->newest, then REVERSED so newest is on TOP
  const selectedExportLedgerRows = useMemo(
    () => buildPartyKhataRows(selectedExportParty),
    [selectedExportParty, partyTransactions, scopedExportBills, unifiedExportBills, allUnifiedBills, exportBills, syntheticTxByBillId]
  );

  const localCombinedSourceRows = useMemo(() => {
    if (localCombinedCategoryKeys && localCombinedCategoryKeys.length >= 2) {
      const set = new Set(localCombinedCategoryKeys);
      return allLocalCompanyRows.filter(r => set.has(r.activeCategoryKey));
    }
    return allLocalCompanyRows;
  }, [allLocalCompanyRows, localCombinedCategoryKeys]);

  const localCombinedSummary = useMemo(() => {
    return localCombinedSourceRows.reduce(
      (acc, r) => {
        acc.totalWillGet += Math.max(0, r.balanceDue);
        acc.totalWillGive += Math.abs(Math.min(0, r.balanceDue));
        acc.netBalance += r.balanceDue;
        return acc;
      },
      { totalWillGet: 0, totalWillGive: 0, netBalance: 0 }
    );
  }, [localCombinedSourceRows]);

  const localCombinedEntries = useMemo<CombinedLedgerEntryItem[]>(() => {
    if (combinedEntriesScope !== 'local') return [];
    const items: CombinedLedgerEntryItem[] = [];
    localCombinedSourceRows.forEach(partyRow => {
      const pRows = buildLocalPartyKhataRows(partyRow.party);
      pRows.forEach((r, idx) => {
        items.push({
          id: `${partyRow.party.id}__${r.id}`,
          partyId: partyRow.party.id,
          partyName: partyRow.party.name,
          categoryLabel: partyRow.categoryLabel,
          date: r.date,
          createdAt: r.createdAt,
          sortKey: `${toSortableDateTime(r.date, r.createdAt)}__${String(pRows.length - idx).padStart(5, '0')}`,
          isRealBill: Boolean(r.isRealBill),
          billNo: r.billNo,
          detail: r.entryLabel || r.description,
          itemsCount: r.itemsCount,
          youGave: r.youGave,
          youGot: r.youGot,
          partyBalanceAfter: r.balance,
          hasAttachments: Boolean(
            (r.linkedBill?.attachments && r.linkedBill.attachments.length > 0) ||
            (r.isReceiveBill && r.rawTx?.receiveBillId && (receiveBills.find(x => x.id === r.rawTx!.receiveBillId)?.attachments?.length || 0) > 0)
          ),
          isCancelled: r.isCancelled,
          isOpening: r.isOpening,
          onClick:
            r.linkedBill || r.rawTx
              ? () => {
                  if (r.linkedBill) {
                    setSelectedLocalBillDetail(r.linkedBill);
                  } else if (r.isReceiveBill && r.rawTx?.receiveBillId) {
                    const rb = receiveBills.find(x => x.id === r.rawTx!.receiveBillId);
                    if (rb) setSelectedReceiveBillDetail(rb);
                  } else if (r.rawTx && !r.isReceiveBill) {
                    handleOpenEditKhataTx(r.rawTx);
                  }
                }
              : undefined
        });
      });
    });
    return items;
  }, [
    combinedEntriesScope,
    localCombinedSourceRows,
    partyTransactions,
    scopedLocalBills,
    unifiedLocalBills,
    allUnifiedBills,
    syntheticTxByBillId,
    receiveBills
  ]);

  const exportCombinedSourceRows = useMemo(() => {
    if (exportCombinedCategoryKeys && exportCombinedCategoryKeys.length >= 2) {
      const set = new Set(exportCombinedCategoryKeys);
      return allExportCompanyRows.filter(r => set.has(r.activeCategoryKey));
    }
    return allExportCompanyRows;
  }, [allExportCompanyRows, exportCombinedCategoryKeys]);

  const exportCombinedSummary = useMemo(() => {
    return exportCombinedSourceRows.reduce(
      (acc, r) => {
        acc.totalWillGet += Math.max(0, r.balanceDue);
        acc.totalWillGive += Math.abs(Math.min(0, r.balanceDue));
        acc.netBalance += r.balanceDue;
        return acc;
      },
      { totalWillGet: 0, totalWillGive: 0, netBalance: 0 }
    );
  }, [exportCombinedSourceRows]);

  const exportCombinedEntries = useMemo<CombinedLedgerEntryItem[]>(() => {
    if (combinedEntriesScope !== 'export') return [];
    const items: CombinedLedgerEntryItem[] = [];
    exportCombinedSourceRows.forEach(partyRow => {
      const pRows = buildPartyKhataRows(partyRow.party);
      pRows.forEach((r, idx) => {
        items.push({
          id: `${partyRow.party.id}__${r.id}`,
          partyId: partyRow.party.id,
          partyName: partyRow.party.name,
          categoryLabel: partyRow.categoryLabel,
          date: r.date,
          createdAt: r.createdAt,
          sortKey: `${toSortableDateTime(r.date, r.createdAt)}__${String(pRows.length - idx).padStart(5, '0')}`,
          isRealBill: Boolean(r.isRealBill),
          billNo: r.billNo,
          detail: r.entryLabel || r.description,
          itemsCount: r.itemsCount,
          youGave: r.billAmount,
          youGot: r.paymentReceived,
          partyBalanceAfter: r.balance,
          hasAttachments: Boolean(
            (r.linkedBill?.attachments && r.linkedBill.attachments.length > 0) ||
            (r.isReceiveBill && r.rawTx?.receiveBillId && (receiveBills.find(x => x.id === r.rawTx!.receiveBillId)?.attachments?.length || 0) > 0)
          ),
          isCancelled: r.isCancelled,
          isOpening: r.isOpening,
          onClick:
            r.linkedBill || r.rawTx
              ? () => {
                  if (r.linkedBill) {
                    const linked = r.linkedBill;
                    requestBillUnlock(() => {
                      setSelectedBillDetail(linked);
                      setBillBackTarget('party_khata');
                      setIsAddingBillAddress(false);
                      setSelectedExportPartyId(partyRow.party.id);
                      setExportView('bill_detail');
                      setCombinedEntriesScope(null);
                    });
                  } else if (r.isReceiveBill && r.rawTx?.receiveBillId) {
                    const rb = receiveBills.find(x => x.id === r.rawTx!.receiveBillId);
                    if (rb) requestBillUnlock(() => setSelectedReceiveBillDetail(rb));
                  } else if (r.rawTx && !r.isReceiveBill) {
                    handleOpenEditKhataTx(r.rawTx);
                  }
                }
              : undefined
        });
      });
    });
    return items;
  }, [
    combinedEntriesScope,
    exportCombinedSourceRows,
    partyTransactions,
    scopedExportBills,
    unifiedExportBills,
    allUnifiedBills,
    exportBills,
    syntheticTxByBillId,
    receiveBills
  ]);

  const filteredExportBills = useMemo(() => {
    const q = exportSearch.trim().toLowerCase();
    return unifiedExportBills
      .filter(b => {
        if (billFilterCompanyId === '__unassigned__') {
          if (b.partyId && b.partyId.trim() !== '') return false;
        } else if (billFilterCompanyId !== 'all' && b.partyId !== billFilterCompanyId) {
          return false;
        }
        if (billFilterStatus === 'active' && b.isCancelled) return false;
        if (billFilterStatus === 'cancelled' && !b.isCancelled) return false;
        if (billFilterStatus === 'paid' && (b.isCancelled || b.status !== 'paid')) return false;
        if (billFilterStatus === 'unpaid' && (b.isCancelled || b.status === 'paid')) return false;
        if (billFilterDateFrom && b.date < billFilterDateFrom) return false;
        if (billFilterDateTo && b.date > billFilterDateTo) return false;
        if (q) {
          return (
            safeStr(b.billNo).toLowerCase().includes(q) ||
            safeStr(b.companyName || 'Unassigned').toLowerCase().includes(q) ||
            safeStr(b.orderNo).toLowerCase().includes(q) ||
            safeStr(b.description).toLowerCase().includes(q)
          );
        }
        return true;
      })
      .slice()
      .sort((a, b) =>
        toSortableDateTime(b.date, b.createdAt).localeCompare(toSortableDateTime(a.date, a.createdAt))
      );
  }, [unifiedExportBills, billFilterCompanyId, billFilterStatus, billFilterDateFrom, billFilterDateTo, exportSearch]);

  const filteredExportReceiveBills = useMemo(() => {
    const q = exportSearch.trim().toLowerCase();
    return scopedExportReceiveBills
      .filter(r => {
        if (billFilterStatus === 'cancelled') return false;
        if (billFilterCompanyId === '__unassigned__') {
          if (r.partyId && safeStr(r.partyId).trim() !== '') return false;
        } else if (billFilterCompanyId !== 'all' && r.partyId !== billFilterCompanyId) {
          return false;
        }
        const status = r.status || 'unpaid';
        if ((billFilterStatus === 'paid' || billFilterStatus === 'unpaid') && status !== billFilterStatus) return false;
        if (billFilterDateFrom && safeStr(r.date) < billFilterDateFrom) return false;
        if (billFilterDateTo && safeStr(r.date) > billFilterDateTo) return false;
        if (q) {
          return (
            safeStr(r.billNo).toLowerCase().includes(q) ||
            safeStr(r.partyName).toLowerCase().includes(q) ||
            safeStr(r.orderNo).toLowerCase().includes(q) ||
            safeStr(r.itemCategory).toLowerCase().includes(q) ||
            safeStr(r.description).toLowerCase().includes(q)
          );
        }
        return true;
      })
      .slice()
      .sort((a, b) =>
        toSortableDateTime(b.receiveDate || b.date, b.createdAt).localeCompare(
          toSortableDateTime(a.receiveDate || a.date, a.createdAt)
        )
      );
  }, [scopedExportReceiveBills, billFilterCompanyId, billFilterStatus, billFilterDateFrom, billFilterDateTo, exportSearch]);

  const filteredLocalBills = useMemo(() => {
    const q = localBillSearch.trim().toLowerCase();
    return unifiedLocalBills
      .filter(b => {
        if (localBillFilterPartyId === '__unassigned__') {
          if (b.partyId && safeStr(b.partyId).trim() !== '') return false;
        } else if (localBillFilterPartyId !== 'all' && b.partyId !== localBillFilterPartyId) {
          return false;
        }
        if (localBillFilterStatus === 'active' && b.isCancelled) return false;
        if (localBillFilterStatus === 'cancelled' && !b.isCancelled) return false;
        if (localBillFilterStatus === 'paid' && (b.isCancelled || b.status !== 'paid')) return false;
        if (localBillFilterStatus === 'unpaid' && (b.isCancelled || b.status === 'paid')) return false;
        if (localBillDateFrom && safeStr(b.date) < localBillDateFrom) return false;
        if (localBillDateTo && safeStr(b.date) > localBillDateTo) return false;
        if (q) {
          return (
            safeStr(b.billNo).toLowerCase().includes(q) ||
            safeStr(b.companyName || 'Unassigned').toLowerCase().includes(q) ||
            safeStr(b.orderNo).toLowerCase().includes(q) ||
            safeStr(b.description).toLowerCase().includes(q)
          );
        }
        return true;
      })
      .slice()
      .sort((a, b) =>
        toSortableDateTime(b.date, b.createdAt).localeCompare(toSortableDateTime(a.date, a.createdAt))
      );
  }, [unifiedLocalBills, localBillFilterPartyId, localBillFilterStatus, localBillDateFrom, localBillDateTo, localBillSearch]);

  const selectedLocalPartyBills = useMemo(() => {
    if (!selectedLocalParty) return [];
    const targetNorm = normalizePartyName(selectedLocalParty.name);
    return unifiedLocalBills
      .filter(b => b.partyId === selectedLocalParty.id || (targetNorm && normalizePartyName(b.companyName) === targetNorm))
      .slice()
      .sort((a, b) => toSortableDateTime(b.date, b.createdAt).localeCompare(toSortableDateTime(a.date, a.createdAt)));
  }, [selectedLocalParty, unifiedLocalBills]);

  const selectedExportPartyBills = useMemo(() => {
    if (!selectedExportParty) return [];
    const targetNorm = normalizePartyName(selectedExportParty.name);
    return unifiedExportBills
      .filter(b => b.partyId === selectedExportParty.id || (targetNorm && normalizePartyName(b.companyName) === targetNorm))
      .slice()
      .sort((a, b) => toSortableDateTime(b.date, b.createdAt).localeCompare(toSortableDateTime(a.date, a.createdAt)));
  }, [selectedExportParty, unifiedExportBills]);

  // Local Card Click Handler (Opens ONLY Parties List first)
  const handleOpenLocalLedger = () => {
    setIsExportUnlocked(false);
    setReturnToAllPartiesAfterDetail(false);
    setHideBalances(false);
    setSelectedLocalPartyId(null);
    setLocalMainTab('party');
    setIsLocalListFullScreen(false);
    setIsLocalDetailFullScreen(false);
    setIsExportListFullScreen(false);
    setIsExportDetailFullScreen(false);
    setShowLocalPanelEntries(false);
    setLedgerMode('local');
  };

  const handleOpenAdvanceLedger = () => {
    setIsExportUnlocked(false);
    setReturnToAllPartiesAfterDetail(false);
    setHideBalances(false);
    setSelectedAdvancePartyId(null);
    setIsLocalListFullScreen(false);
    setIsLocalDetailFullScreen(false);
    setIsExportListFullScreen(false);
    setIsExportDetailFullScreen(false);
    setLedgerMode('advance');
  };

  const handleOpenAllPartiesDirectory = () => {
    setReturnToAllPartiesAfterDetail(false);
    setIsLocalListFullScreen(false);
    setIsLocalDetailFullScreen(false);
    setIsExportListFullScreen(false);
    setIsExportDetailFullScreen(false);
    setLedgerMode('all_parties');
  };

  const openExportLedgerView = (billIdToOpen?: string | null) => {
    setHideBalances(false);
    setLedgerMode('export');
    setIsLocalDetailFullScreen(false);
    setIsExportListFullScreen(false);
    setIsExportDetailFullScreen(false);
    setShowExportPanelEntries(false);
    const targetBillId = billIdToOpen ?? selectedExportBillId;
    if (targetBillId) {
      const matched = allUnifiedBills.find(b => b.id === targetBillId);
      setExportTab('bill');
      if (matched) {
        setSelectedBillDetail(matched);
        setSelectedExportPartyId(matched.partyId);
        setBillBackTarget('all_bills');
        setExportView('bill_detail');
      } else {
        setSelectedExportPartyId(null);
        setExportTab('party');
        setExportView('list');
      }
      if (selectedExportBillId) setSelectedExportBillId(null);
    } else {
      setSelectedExportPartyId(null);
      setExportTab('party');
      setExportView('list');
    }
  };

  // Export Card Click Handler (Protected by Export Ledger Key / PIN)
  const handleOpenExportLedger = () => {
    setReturnToAllPartiesAfterDetail(false);
    setHideBalances(false);
    if (!isExportUnlocked) {
      setExportLockKeyInput('');
      setShowExportLockKey(false);
      setExportLockError('');
      setIsExportLockModalOpen(true);
      return;
    }
    openExportLedgerView();
  };

  const handleSubmitExportLock = (e: React.FormEvent) => {
    e.preventDefault();
    const ok = verifyExportLedgerKey(exportLockKeyInput);
    if (!ok) {
      setExportLockError('Incorrect Export Ledger Key. Access Denied.');
      return;
    }
    const pendingId = pendingExportBillId;
    const pendingPartyId = pendingAllPartiesExportId;
    setIsExportUnlocked(true);
    setIsExportLockModalOpen(false);
    setExportLockKeyInput('');
    setShowExportLockKey(false);
    setExportLockError('');
    setPendingExportBillId(null);
    setPendingAllPartiesExportId(null);
    if (pendingPartyId) {
      setReturnToAllPartiesAfterDetail(true);
      setLedgerMode('export');
      setExportTab('party');
      setSelectedExportPartyId(pendingPartyId);
      setExportView('party_khata');
      return;
    }
    openExportLedgerView(pendingId);
  };

  const handleCancelExportLock = () => {
    setIsExportLockModalOpen(false);
    setExportLockKeyInput('');
    setShowExportLockKey(false);
    setExportLockError('');
    setPendingExportBillId(null);
    setPendingAllPartiesExportId(null);
  };

  const ensurePartyRecordForSelection = (
    res: SelectedPartyResult,
    fallbackScope: 'export' | 'local'
  ): Party | null => {
    const existing =
      res.party ||
      (res.partyId ? parties.find(p => p.id === res.partyId) : undefined) ||
      parties.find(p => normalizePartyName(p.name) === normalizePartyName(res.name));
    if (existing) return existing;
    const trimmed = res.name.trim();
    if (!trimmed) return null;
    return addParty({
      name: trimmed,
      phone: (res.phone || '').trim(),
      address: res.address?.trim() || undefined,
      type: fallbackScope === 'local' ? 'customer' : 'buyer',
      ledgerScope: fallbackScope,
      exportCategory: fallbackScope === 'export' ? 'customer' : undefined,
      openingBalance: 0
    });
  };

  const openPartyLedgerByRecord = (party: Party) => {
    if (party.ledgerScope === 'local') {
      setLedgerMode('local');
      setSelectedLocalPartyId(party.id);
    } else {
      setLedgerMode('export');
      setIsExportUnlocked(true);
      setSelectedExportPartyId(party.id);
      setExportView('party_khata');
    }
  };

  const resolveLocalCategoryFields = (catKey: string): { type: PartyType; customCategory?: string } => {
    if (catKey === 'customer' || catKey === 'supplier' || catKey === 'cutter_maker') {
      return { type: catKey, customCategory: undefined };
    }
    return {
      type: 'customer',
      customCategory: catKey && catKey !== '__all_only__' ? catKey : undefined
    };
  };

  const resolveExportCategoryFields = (
    catKey: string
  ): { exportCategory: ExportPartyCategory; type: PartyType; customCategory?: string } => {
    if (catKey === 'customer' || catKey === 'supplier' || catKey === 'bank') {
      return {
        exportCategory: catKey,
        type: catKey === 'supplier' ? 'supplier' : 'buyer',
        customCategory: undefined
      };
    }
    return {
      exportCategory: 'customer',
      type: 'buyer',
      customCategory: catKey && catKey !== '__all_only__' ? catKey : undefined
    };
  };

  const selectExistingLocalOption = (opt: {
    party?: Party;
    partyId?: string;
    name: string;
    phone?: string;
    address?: string;
  }) => {
    const existing =
      opt.party ||
      (opt.partyId ? parties.find(p => p.id === opt.partyId) : undefined) ||
      parties.find(p => normalizePartyName(p.name) === normalizePartyName(opt.name));
    if (existing) {
      setIsAddOpen(false);
      openPartyLedgerByRecord(existing);
      showToast(`Party ${existing.name} Selected - Entry Added to Existing Ledger`, 'success');
      return;
    }
    const catFields = resolveLocalCategoryFields(localCategoryKey);
    const created = addParty({
      name: opt.name.trim(),
      phone: (opt.phone || '').trim(),
      address: opt.address?.trim() || undefined,
      type: catFields.type,
      ledgerScope: 'local',
      entityKind: localEntityKind,
      customCategory: catFields.customCategory,
      openingBalance: parseFloat(openingBalance) || 0
    });
    setIsAddOpen(false);
    setSelectedLocalPartyId(created.id);
    showToast(`Party ${created.name} Selected - Entry Added to Existing Ledger`, 'success');
  };

  const finalizeCreateNewLocalParty = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const catFields = resolveLocalCategoryFields(localCategoryKey);
    const created = addParty({
      name: trimmed,
      phone: phone.trim(),
      address: address.trim() || undefined,
      type: catFields.type,
      ledgerScope: 'local',
      entityKind: localEntityKind,
      customCategory: catFields.customCategory,
      openingBalance: parseFloat(openingBalance) || 0
    });
    setIsAddOpen(false);
    setSelectedLocalPartyId(created.id);
    showToast('New Company Created - Ledger Added Successfully', 'success');
  };

  // Local Party Handlers
  const handleOpenAddLocal = (presetCategoryKey?: string) => {
    setEditingParty(null);
    setName('');
    setPhone('');
    setAddress('');
    const defaultCat =
      presetCategoryKey ||
      (activeTab !== 'all' ? activeTab : localCategoryOptions[0]?.key || 'customer');
    setType(
      defaultCat === 'supplier' || defaultCat === 'cutter_maker' ? defaultCat : 'customer'
    );
    setLocalCategoryKey(defaultCat);
    setLocalEntityKind(defaultCat === 'cutter_maker' ? 'banda' : 'party');
    setOpeningBalance('');
    setLocalPartyEntryMode('select');
    setLocalSelectedExistingPartyId(null);
    setLocalSelectedOption(null);
    setLocalForceCreateAnyway(false);
    setIsAddOpen(true);
  };

  const handleOpenEditLocal = (p: Party) => {
    setEditingParty(p);
    setName(p.name);
    setPhone(p.phone);
    setAddress(p.address || '');
    setType(p.type);
    const initialCat =
      p.customCategory && p.customCategory !== '__all_only__' && customCatById.has(p.customCategory)
        ? p.customCategory
        : p.customCategory === '__all_only__'
          ? ''
          : p.type === 'supplier' || p.type === 'cutter_maker'
            ? p.type
            : 'customer';
    setLocalCategoryKey(initialCat);
    setLocalEntityKind(p.entityKind || (p.type === 'cutter_maker' ? 'banda' : 'party'));
    setOpeningBalance(p.openingBalance ? p.openingBalance.toString() : '');
    setLocalPartyEntryMode('create_new');
    setLocalSelectedExistingPartyId(p.id);
    setLocalSelectedOption(null);
    setLocalForceCreateAnyway(false);
    setIsAddOpen(true);
  };

  const handleSubmitLocal = async (e: React.FormEvent) => {
    e.preventDefault();

    await runWithLocalPartyLock(async () => {
      if (editingParty) {
        if (!name.trim()) return;
        const catFields = resolveLocalCategoryFields(localCategoryKey);
        updateParty(editingParty.id, {
          name: name.trim(),
          phone: phone.trim(),
          address: address.trim() || undefined,
          type: catFields.type,
          ledgerScope: 'local',
          entityKind: localEntityKind,
          customCategory: catFields.customCategory
        });
        setIsAddOpen(false);
        return;
      }

      if (localPartyEntryMode === 'select') {
        const matchedOption =
          localSelectedOption ||
          localMasterPartyOptions.find(o => normalizePartyName(o.name) === normalizePartyName(name));
        if (!matchedOption || !matchedOption.name.trim()) {
          showToast('Please select a company from the list or click + Add New Company.', 'error');
          return;
        }
        const existing =
          ('party' in matchedOption ? matchedOption.party : undefined) ||
          ('rawParty' in matchedOption ? matchedOption.rawParty : undefined) ||
          (localSelectedExistingPartyId ? parties.find(p => p.id === localSelectedExistingPartyId) : undefined) ||
          parties.find(p => normalizePartyName(p.name) === normalizePartyName(matchedOption.name));

        if (existing) {
          const nextPhone = phone.trim();
          const nextAddr = address.trim() || undefined;
          if (nextPhone !== (existing.phone || '') || nextAddr !== existing.address) {
            updateParty(existing.id, {
              phone: nextPhone || existing.phone,
              address: nextAddr ?? existing.address
            });
          }
          setIsAddOpen(false);
          openPartyLedgerByRecord(existing);
          showToast(`Party ${existing.name} Selected - Entry Added to Existing Ledger`, 'success');
        } else {
          selectExistingLocalOption({
            name: matchedOption.name,
            phone: phone.trim() || matchedOption.phone,
            address: address.trim() || matchedOption.address
          });
        }
        return;
      }

      // create_new mode
      if (!name.trim()) return;
      if (addLocalSimilarMatches.length > 0 && !localForceCreateAnyway) {
        showToast(
          `Similar party already exists: ${addLocalSimilarMatches[0].item.name}. Please choose Select Existing or Yes, Create New Anyway.`,
          'info'
        );
        return;
      }
      finalizeCreateNewLocalParty();
    });
  };

  const handleConfirmDeleteParty = async (reason?: string) => {
    if (!partyToDelete) return;
    await deleteParty(partyToDelete.id, { reason });
    if (selectedLocalPartyId === partyToDelete.id) {
      setSelectedLocalPartyId(null);
    }
    if (selectedExportPartyId === partyToDelete.id) {
      setSelectedExportPartyId(null);
    }
    setPartyToDelete(null);
  };

  const openWhatsApp = (phoneStr: string, text: string) => {
    let clean = phoneStr.replace(/[^0-9]/g, '');
    if (clean.startsWith('0')) clean = '92' + clean.substring(1);
    const url = `https://wa.me/${clean}?text=${encodeURIComponent(text)}`;
    window.open(url, '_blank');
  };

  // Bill Number Generators (Export vs Local strictly separate)
  const getNextExportBillNo = () => {
    let maxNum = 0;
    scopedExportBills.forEach(b => {
      const m = (b.billNo || '').match(/(\d+)$/);
      if (m) {
        const n = parseInt(m[1], 10);
        if (n > maxNum) maxNum = n;
      }
    });
    return `EXP-${String(maxNum + 1).padStart(3, '0')}`;
  };

  const getNextLocalBillNo = () => {
    let maxNum = 0;
    scopedLocalBills.forEach(b => {
      const m = (b.billNo || '').match(/(\d+)$/);
      if (m) {
        const n = parseInt(m[1], 10);
        if (n > maxNum) maxNum = n;
      }
    });
    return `LOC-${String(maxNum + 1).padStart(3, '0')}`;
  };

  const getNextReceiveBillNo = () => {
    let maxNum = 0;
    receiveBills.forEach(r => {
      const m = (r.billNo || '').match(/(\d+)$/);
      if (m) {
        const n = parseInt(m[1], 10);
        if (n > maxNum) maxNum = n;
      }
    });
    return `REC-${String(maxNum + 1).padStart(3, '0')}`;
  };

  const selectExistingExportOption = (opt: {
    party?: Party;
    partyId?: string;
    name: string;
    phone?: string;
    address?: string;
  }) => {
    const existing =
      opt.party ||
      (opt.partyId ? parties.find(p => p.id === opt.partyId) : undefined) ||
      parties.find(p => normalizePartyName(p.name) === normalizePartyName(opt.name));
    if (existing) {
      setIsAddExportCompanyOpen(false);
      openPartyLedgerByRecord(existing);
      showToast(`Party ${existing.name} Selected - Entry Added to Existing Ledger`, 'success');
      return;
    }
    const isBuiltin = expCompCategory === 'customer' || expCompCategory === 'supplier' || expCompCategory === 'bank';
    const exportCat: ExportPartyCategory = isBuiltin ? (expCompCategory as ExportPartyCategory) : 'customer';
    const created = addParty({
      name: opt.name.trim(),
      phone: (opt.phone || '').trim(),
      address: opt.address?.trim() || undefined,
      type: exportCat === 'supplier' ? 'supplier' : 'buyer',
      ledgerScope: 'export',
      entityKind: expCompEntityKind,
      exportCategory: exportCat,
      customCategory: !isBuiltin ? expCompCategory : undefined,
      openingBalance: parseFloat(expCompOpening) || 0
    });
    setIsAddExportCompanyOpen(false);
    setSelectedExportPartyId(created.id);
    setExportView('party_khata');
    showToast(`Party ${created.name} Selected - Entry Added to Existing Ledger`, 'success');
  };

  const finalizeCreateNewExportParty = () => {
    const trimmed = expCompName.trim();
    if (!trimmed) return;
    const isBuiltin = expCompCategory === 'customer' || expCompCategory === 'supplier' || expCompCategory === 'bank';
    const exportCat: ExportPartyCategory = isBuiltin ? (expCompCategory as ExportPartyCategory) : 'customer';
    const created = addParty({
      name: trimmed,
      phone: expCompPhone.trim(),
      address: expCompAddress.trim() || undefined,
      type: exportCat === 'supplier' ? 'supplier' : 'buyer',
      ledgerScope: 'export',
      entityKind: expCompEntityKind,
      exportCategory: exportCat,
      customCategory: !isBuiltin ? expCompCategory : undefined,
      openingBalance: parseFloat(expCompOpening) || 0
    });
    setIsAddExportCompanyOpen(false);
    setSelectedExportPartyId(created.id);
    setExportView('party_khata');
    showToast('New Company Created - Ledger Added Successfully', 'success');
  };

  const handleOpenAddExportCompany = (presetCategory?: string) => {
    setExpCompName('');
    setExpCompPhone('');
    setExpCompAddress('');
    const fallbackCat =
      presetCategory ||
      (partyCategoryTab !== 'all' ? partyCategoryTab : exportCategoryOptions[0]?.key || 'customer');
    setExpCompCategory(fallbackCat);
    setExpCompEntityKind('party');
    setExpCompOpening('');
    setExpPartyEntryMode('select');
    setExpSelectedExistingPartyId(null);
    setExpSelectedOption(null);
    setExpForceCreateAnyway(false);
    setIsAddExportCompanyOpen(true);
  };

  const handleSubmitExportCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    await runWithExportCompanyLock(async () => {
      if (expPartyEntryMode === 'select') {
        const matchedOption =
          expSelectedOption ||
          exportMasterPartyOptions.find(o => normalizePartyName(o.name) === normalizePartyName(expCompName));
        if (!matchedOption || !matchedOption.name.trim()) {
          showToast('Please select an existing company from the list or click + Add New Company.', 'error');
          return;
        }
        const existing =
          ('party' in matchedOption ? matchedOption.party : undefined) ||
          ('rawParty' in matchedOption ? matchedOption.rawParty : undefined) ||
          (expSelectedExistingPartyId ? parties.find(p => p.id === expSelectedExistingPartyId) : undefined) ||
          parties.find(p => normalizePartyName(p.name) === normalizePartyName(matchedOption.name));
        if (existing) {
          const nextPhone = expCompPhone.trim();
          const nextAddr = expCompAddress.trim() || undefined;
          if (nextPhone !== (existing.phone || '') || nextAddr !== existing.address) {
            updateParty(existing.id, {
              phone: nextPhone || existing.phone,
              address: nextAddr ?? existing.address
            });
          }
          setIsAddExportCompanyOpen(false);
          openPartyLedgerByRecord(existing);
          showToast(`Party ${existing.name} Selected - Entry Added to Existing Ledger`, 'success');
        } else {
          selectExistingExportOption({
            name: matchedOption.name,
            phone: expCompPhone.trim() || matchedOption.phone,
            address: expCompAddress.trim() || matchedOption.address
          });
        }
        return;
      }

      if (!expCompName.trim()) return;
      if (addExportSimilarMatches.length > 0 && !expForceCreateAnyway) {
        showToast(
          `Similar party already exists: ${addExportSimilarMatches[0].item.name}. Please choose Select Existing or Yes, Create New Anyway.`,
          'info'
        );
        return;
      }
      finalizeCreateNewExportParty();
    });
  };

  const handleOpenAddCustomCategory = (defaultScope: 'local' | 'export' | 'both' = 'export') => {
    setCategoryActionMenu(null);
    setEditingCategoryTarget(null);
    setCatNameInput('');
    setCatColorInput('indigo');
    setCatLedgerScopeInput(defaultScope);
    setIsAddCategoryModalOpen(true);
  };

  const handleOpenRenameCategory = (scope: 'local' | 'export', categoryKey: string) => {
    setCategoryActionMenu(null);
    if (categoryKey === 'all') {
      showToast('All tab cannot be edited or deleted.', 'error');
      return;
    }
    const list = scope === 'local' ? localCategoryOptions : exportCategoryOptions;
    const target = list.find(c => c.key === categoryKey);
    if (!target) return;
    const resolvedColor: CustomCategoryColor = target.customCat
      ? target.customCat.color
      : ((settings.ledgerCategoryMeta?.[`${scope}_${target.key}`]?.color as CustomCategoryColor) || 'indigo');
    setEditingCategoryTarget({
      scope,
      key: target.key,
      name: target.name,
      color: resolvedColor,
      isBuiltIn: target.isBuiltIn
    });
    setCatNameInput(target.name);
    setCatColorInput(resolvedColor);
    setCatLedgerScopeInput(
      target.customCat?.ledgerScope === 'advance' ? scope : (target.customCat?.ledgerScope || scope)
    );
    setIsAddCategoryModalOpen(true);
  };

  const handleOpenDeleteCategory = (scope: 'local' | 'export', categoryKey: string) => {
    setCategoryActionMenu(null);
    if (categoryKey === 'all') {
      showToast('All tab cannot be edited or deleted.', 'error');
      return;
    }
    const list = scope === 'local' ? localCategoryOptions : exportCategoryOptions;
    const target = list.find(c => c.key === categoryKey);
    if (!target) return;
    setDeleteCatMoveTo('all');
    setCategoryToDelete({
      scope,
      key: target.key,
      name: target.name,
      count: target.count,
      isBuiltIn: target.isBuiltIn,
      customCat: target.customCat
    });
  };

  const handleSaveCustomCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = catNameInput.trim();
    if (!trimmed || isSavingCustomCategory) return;
    if (trimmed.toLowerCase() === 'all') {
      showToast('All tab cannot be edited or deleted.', 'error');
      return;
    }
    setIsSavingCustomCategory(true);
    try {
      if (editingCategoryTarget) {
        const list = editingCategoryTarget.scope === 'local' ? localCategoryOptions : exportCategoryOptions;
        const dup = list.find(
          c => c.key !== editingCategoryTarget.key && c.name.trim().toLowerCase() === trimmed.toLowerCase()
        );
        if (dup) {
          showToast('This category name already exists.', 'error');
          setIsSavingCustomCategory(false);
          return;
        }
        await renameLedgerCategory({
          scope: editingCategoryTarget.scope,
          categoryKey: editingCategoryTarget.key,
          name: trimmed,
          color: catColorInput
        });
      } else {
        const scopesToCheck =
          catLedgerScopeInput === 'both'
            ? [...localCategoryOptions, ...exportCategoryOptions]
            : catLedgerScopeInput === 'local'
              ? localCategoryOptions
              : exportCategoryOptions;
        if (scopesToCheck.some(c => c.name.trim().toLowerCase() === trimmed.toLowerCase())) {
          showToast('This category name already exists.', 'error');
          setIsSavingCustomCategory(false);
          return;
        }
        const created = await createCustomPartyCategory({
          name: trimmed,
          color: catColorInput,
          ledgerScope: catLedgerScopeInput
        });
        if (isAddExportCompanyOpen && (created.ledgerScope === 'export' || created.ledgerScope === 'both')) {
          setExpCompCategory(created.id);
        }
        if (isAddOpen && (created.ledgerScope === 'local' || created.ledgerScope === 'both')) {
          setLocalCategoryKey(created.id);
        }
        if (isPartySettingsOpen) {
          setEditPartyCategoryKey(created.id);
        }
      }
      setIsAddCategoryModalOpen(false);
      setEditingCategoryTarget(null);
    } catch (err: any) {
      showToast(err?.message || 'Could not save category.', 'error');
    } finally {
      setIsSavingCustomCategory(false);
    }
  };

  const handleOpenPartySettings = (party: Party) => {
    setSettingsTargetParty(party);
    setEditPartyName(party.name);
    setEditPartyPhone(party.phone || '');
    setEditPartyAddress(party.address || '');
    const isLoc = (party.ledgerScope || (ledgerMode === 'local' ? 'local' : 'export')) === 'local';
    if (party.customCategory && party.customCategory !== '__all_only__' && customCatById.has(party.customCategory)) {
      setEditPartyCategoryKey(party.customCategory);
    } else if (party.customCategory === '__all_only__') {
      setEditPartyCategoryKey('');
    } else if (isLoc) {
      setEditPartyCategoryKey(
        party.type === 'supplier' || party.type === 'cutter_maker' ? party.type : 'customer'
      );
    } else {
      setEditPartyCategoryKey(getPartyExportCategory(party));
    }
    setEditPartyEntityKind(party.entityKind || (party.type === 'cutter_maker' ? 'banda' : 'party'));
    setEditPartyDueDate(party.dueDate || '');
    setEditPartyReminderNote(party.reminderNote || '');
    setIsPartySettingsOpen(true);
  };

  const handleSavePartySettings = (e: React.FormEvent) => {
    e.preventDefault();
    const targetParty = settingsTargetParty || activeModalParty;
    if (!targetParty || !editPartyName.trim()) return;
    const isLoc = (targetParty.ledgerScope || (ledgerMode === 'local' ? 'local' : 'export')) === 'local';
    if (isLoc) {
      const catFields = resolveLocalCategoryFields(editPartyCategoryKey);
      updateParty(targetParty.id, {
        name: editPartyName.trim(),
        phone: editPartyPhone.trim(),
        address: editPartyAddress.trim() || undefined,
        type: catFields.type,
        ledgerScope: 'local',
        entityKind: editPartyEntityKind,
        customCategory: editPartyCategoryKey ? catFields.customCategory : '__all_only__',
        dueDate: editPartyDueDate || undefined,
        reminderNote: editPartyReminderNote.trim() || undefined
      });
    } else {
      const catFields = resolveExportCategoryFields(editPartyCategoryKey);
      updateParty(targetParty.id, {
        name: editPartyName.trim(),
        phone: editPartyPhone.trim(),
        address: editPartyAddress.trim() || undefined,
        ledgerScope: 'export',
        entityKind: editPartyEntityKind,
        exportCategory: catFields.exportCategory,
        customCategory: editPartyCategoryKey ? catFields.customCategory : '__all_only__',
        type: catFields.type,
        dueDate: editPartyDueDate || undefined,
        reminderNote: editPartyReminderNote.trim() || undefined
      });
    }
    setIsPartySettingsOpen(false);
    setSettingsTargetParty(null);
  };

  const handleOpenReminderModal = (party: Party) => {
    const seller = getExportSellerName(settings.factoryName);
    const liveBal = getLiveBal(party);
    const statusText = liveBal >= 0 ? 'You will get' : 'You will give';
    const defaultMsg = `Dear ${party.name}, Reminder from ${seller}: Your current ledger balance is ${settings.currency} ${Math.abs(liveBal).toLocaleString()} (${statusText}).${party.dueDate ? ` Due Date: ${formatDDMMYYYY(party.dueDate)}.` : ''} Thank you!`;
    setReminderDateInput(toPlainDateYMD(party.reminderDate || party.dueDate) || getTodayKarachiDate());
    setReminderMsgInput(defaultMsg);
    setIsReminderModalOpen(true);
  };

  const handleOpenSmsModal = (party: Party) => {
    const seller = getExportSellerName(settings.factoryName);
    const liveBal = getLiveBal(party);
    const statusText = liveBal >= 0 ? 'receivable' : 'payable';
    const defaultMsg = `Dear ${party.name}, Reminder from ${seller}: Balance is ${settings.currency} ${Math.abs(liveBal).toLocaleString()} (${statusText}).`;
    setSmsMsgInput(defaultMsg);
    setIsSmsModalOpen(true);
  };

  const handleOpenEditKhataTx = (tx: PartyTransaction) => {
    setSelectedKhataTx(tx);
    setTxEditAmount(tx.amount ? String(tx.amount) : '');
    setTxEditDate(toPlainDateYMD(tx.date) || getTodayKarachiDate());
    setTxEditBillNo(tx.billNo || '');
    setTxEditDesc(tx.description || '');
  };

  const handleSaveKhataTx = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedKhataTx || isSavingTxEdit) return;
    const amt = parseFloat(txEditAmount) || 0;
    if (amt <= 0) {
      showToast('Enter a valid amount greater than 0.', 'error');
      return;
    }
    await runWithTxEditLock(async () => {
      try {
        await updateExportTransaction(selectedKhataTx.id, {
          amount: amt,
          date: txEditDate || selectedKhataTx.date,
          billNo: txEditBillNo.trim(),
          description: txEditDesc
        });
        setSelectedKhataTx(null);
      } catch (err: any) {
        showToast(err?.message || 'Could not update entry.', 'error');
      }
    });
  };

  const handleDeleteKhataTx = () => {
    if (!selectedKhataTx || isSavingTxEdit) return;
    setTxToDelete(selectedKhataTx);
  };

  const handleSaveInlineBillAddress = (partyId: string) => {
    const trimmed = inlineAddressInput.trim();
    if (!trimmed) {
      setIsAddingBillAddress(false);
      return;
    }
    updateParty(partyId, { address: trimmed });
    setIsAddingBillAddress(false);
    setInlineAddressInput('');
  };

  // Compute deduplicated DELIVERED quantities per order (Single Source of Truth from deliveryHistory)
  const getOrderDeliveredSummary = (orderId: string) => {
    const ord = orders.find(o => o.id === orderId);
    if (!ord) {
      return {
        totalDelivered: 0,
        items: [] as Array<{ article: string; size: string; qty: number; rate: number }>
      };
    }

    const norm = (s?: string) => (s || '').trim().toLowerCase();
    const normSz = (s?: string) => (s || '').trim().replace(/^size\s+/i, '').trim() || 'Standard';

    const matchingDeliveries = (deliveryHistory || []).filter(d => {
      if (d.article && d.article.includes(',')) return false;
      const hasExplicitId = Boolean(d.orderId || d.customerOrderId);
      const matchesId = d.orderId === ord.id || d.customerOrderId === ord.id;
      const matchesNo = !hasExplicitId && Boolean(ord.orderNo && d.orderNo && d.orderNo === ord.orderNo);
      if (!matchesId && !matchesNo) return false;
      if (ord.customerName && d.customerName) {
        if (norm(ord.customerName) !== norm(d.customerName)) return false;
      }
      return true;
    });

    const seenIds = new Set<string>();
    const grouped = new Map<string, { article: string; size: string; qty: number; rate: number }>();

    matchingDeliveries.forEach(d => {
      const qty = Math.abs(Number(d.quantity) || 0);
      if (qty <= 0) return;
      const rawSize = d.size || '10';
      const cleanSize =
        rawSize === '10000' || rawSize === '10,000' || (Number(rawSize) > 50 && Number(rawSize) === qty)
          ? '10'
          : normSz(rawSize);
      const signature = `${(d.gatePassNo || d.billNo || d.id)}_${d.article || ''}_${cleanSize}_${qty}_${d.date || d.deliveryDate || ''}`;
      if (seenIds.has(d.id) || seenIds.has(signature)) return;
      seenIds.add(d.id);
      seenIds.add(signature);

      const artDisplay = (d.article || ord.items?.[0]?.title || ord.items?.[0]?.gloveType || 'Glove Article').trim();
      const matchingItem =
        (ord.items || []).find(i => norm(i.title || i.gloveType || i.article) === norm(artDisplay)) ||
        ((ord.items || []).length === 1 ? ord.items[0] : undefined);
      const rate =
        d.rate !== undefined && d.rate !== null && Number(d.rate) > 0
          ? Number(d.rate)
          : (Number(matchingItem?.rate) || 0);

      const key = `${norm(artDisplay)}___${norm(cleanSize)}`;
      const existing = grouped.get(key);
      if (existing) {
        existing.qty += qty;
        if (existing.rate <= 0 && rate > 0) existing.rate = rate;
      } else {
        grouped.set(key, {
          article: artDisplay,
          size: cleanSize,
          qty,
          rate
        });
      }
    });

    const items = Array.from(grouped.values()).sort((a, b) => {
      const artCmp = a.article.localeCompare(b.article);
      if (artCmp !== 0) return artCmp;
      const na = parseFloat(a.size);
      const nb = parseFloat(b.size);
      if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
      return a.size.localeCompare(b.size);
    });

    const totalDelivered = items.reduce((s, it) => s + it.qty, 0);
    return { totalDelivered, items };
  };

  const orderDeliveredById = useMemo(() => {
    const map = new Map<string, number>();
    orders.forEach(o => {
      map.set(o.id, getOrderDeliveredSummary(o.id).totalDelivered);
    });
    return map;
  }, [orders, deliveryHistory]);

  const getOrderBillRemainingAnalysis = (
    orderId: string,
    excludeBillId?: string | null,
    _allowOrderedFallback = false,
    billSource: 'export' | 'receive' = 'export'
  ) => {
    const ord = orders.find(o => o.id === orderId);
    if (!ord) return null;

    const deliveredSummary = getOrderDeliveredSummary(ord.id);
    const totalOrderedQty =
      (ord.items || []).length > 0
        ? (ord.items || []).reduce((s, itm) => {
            if (Array.isArray(itm.customSizes) && itm.customSizes.length > 0) {
              return s + itm.customSizes.reduce((csSum, cs) => csSum + Math.max(0, Number(cs.quantity) || 0), 0);
            }
            if (itm.sizes) {
              const sumM =
                (Number(itm.sizes.small) || 0) +
                (Number(itm.sizes.medium) || 0) +
                (Number(itm.sizes.large) || 0) +
                (Number(itm.sizes.xl) || 0) +
                (Number(itm.sizes.xxl) || 0);
              if (sumM > 0) return s + sumM;
            }
            return s + Math.max(0, Number(itm.originalQty || itm.totalPairs || itm.qty) || 0);
          }, 0)
        : Math.max(0, Number(ord.originalTotalPairs || ord.totalPairs || ord.totalQty) || 0);

    // STRICT RULE: Bill Reh Gaya & Ban Gaya always calculate from DELIVERED Qty ONLY (NEVER Ordered Qty)
    const hasDelivered = deliveredSummary.items.length > 0 && deliveredSummary.totalDelivered > 0;
    const baseItems = hasDelivered ? deliveredSummary.items : [];

    const sourceList: Array<{
      id: string;
      orderId?: string;
      orderNo?: string;
      totalPairs?: number;
      qty?: number;
      isCancelled?: boolean;
      items?: Array<{ article: string; size?: string; qty: number }>;
    }> = billSource === 'receive' ? receiveBills : exportBills;

    const matchingBills = sourceList.filter(b => {
      if (b.isCancelled) return false;
      if (excludeBillId && b.id === excludeBillId) return false;
      if (b.orderId) return b.orderId === ord.id;
      return Boolean(ord.orderNo && b.orderNo && b.orderNo.trim().toLowerCase() === ord.orderNo.trim().toLowerCase());
    });

    const distinctBaseArticles = Array.from(new Set(baseItems.map(r => normBillArt(r.article)).filter(Boolean)));
    const singleArticleKey = distinctBaseArticles.length === 1 ? distinctBaseArticles[0] : '';
    const baseKeySet = new Set(baseItems.map(r => `${normBillArt(r.article)}___${normBillSz(r.size)}`));

    const billedByKey = new Map<string, number>();
    let unitemizedBilledQty = 0;

    matchingBills.forEach(bill => {
      if (bill.items && bill.items.length > 0) {
        bill.items.forEach(bi => {
          const q = Math.max(0, Number(bi.qty) || 0);
          if (q <= 0) return;
          const rawArt = normBillArt(bi.article);
          const resolvedArt =
            rawArt && baseItems.some(r => normBillArt(r.article) === rawArt)
              ? rawArt
              : singleArticleKey || rawArt;
          const key = `${resolvedArt}___${normBillSz(bi.size)}`;
          if (baseKeySet.has(key)) {
            billedByKey.set(key, (billedByKey.get(key) || 0) + q);
          } else {
            unitemizedBilledQty += q;
          }
        });
      } else {
        unitemizedBilledQty += Math.max(0, Number(bill.totalPairs ?? bill.qty) || 0);
      }
    });

    const rows = baseItems.map(it => {
      const key = `${normBillArt(it.article)}___${normBillSz(it.size)}`;
      const prevBilled = billedByKey.get(key) || 0;
      return {
        key,
        article: it.article,
        size: it.size,
        baseQty: it.qty,
        rate: it.rate,
        previouslyBilled: prevBilled,
        remainingQty: Math.max(0, it.qty - prevBilled)
      };
    });

    if (unitemizedBilledQty > 0 && rows.length > 0) {
      let remAlloc = unitemizedBilledQty;
      rows.forEach(r => {
        if (remAlloc <= 0) return;
        const take = Math.min(remAlloc, r.remainingQty);
        r.previouslyBilled += take;
        r.remainingQty -= take;
        remAlloc -= take;
      });
    }

    const rowByKey = new Map<string, (typeof rows)[number]>();
    rows.forEach(r => rowByKey.set(r.key, r));

    const totalBaseQty = rows.reduce((s, r) => s + r.baseQty, 0);
    const totalPreviouslyBilled = matchingBills.reduce((s, b) => s + (Number(b.totalPairs ?? b.qty) || 0), 0);
    const totalRemainingQty = !hasDelivered
      ? 0
      : rows.length > 0
        ? rows.reduce((s, r) => s + r.remainingQty, 0)
        : Math.max(0, deliveredSummary.totalDelivered - totalPreviouslyBilled);

    return {
      orderId: ord.id,
      orderNo: ord.orderNo,
      customerName: ord.customerName,
      hasDelivered,
      isUndeliveredOrder: !hasDelivered,
      totalOrderedQty,
      totalDeliveredQty: deliveredSummary.totalDelivered,
      totalBaseQty,
      totalPreviouslyBilled,
      totalRemainingQty,
      isFullyBilled: hasDelivered && (totalBaseQty > 0 || matchingBills.length > 0) && totalRemainingQty === 0,
      rows,
      rowByKey
    };
  };

  const buildBillItemsFromOrder = (orderId: string, allowOrderedFallback = false) => {
    const analysis = getOrderBillRemainingAnalysis(orderId, editingExportBillId, allowOrderedFallback, 'export');
    if (!analysis || analysis.rows.length === 0) {
      return [];
    }
    return analysis.rows
      .filter(it => it.remainingQty > 0)
      .map((it, idx) => ({
        id: `row-${Date.now()}-${idx}`,
        article: it.article,
        size: it.size,
        qty: String(it.remainingQty),
        rate: it.rate > 0 ? String(it.rate) : ''
      }));
  };

  const buildReceiveBillItemsFromOrder = (orderId: string, allowOrderedFallback = false) => {
    const analysis = getOrderBillRemainingAnalysis(orderId, editingReceiveBillId, allowOrderedFallback, 'receive');
    if (!analysis || analysis.rows.length === 0) {
      return [];
    }
    return analysis.rows
      .filter(it => it.remainingQty > 0)
      .map((it, idx) => ({
        id: `rcv-row-${Date.now()}-${idx}`,
        article: it.article,
        size: it.size,
        qty: String(it.remainingQty),
        rate: it.rate > 0 ? String(it.rate) : ''
      }));
  };

  const handleOpenAddExportBill = (
    presetPartyId?: string,
    allowQuickDebit = false,
    scope: 'export' | 'local' = 'export'
  ) => {
    const scopeParties = scope === 'local' ? localParties : exportParties;
    const defaultPartyId =
      presetPartyId ||
      (scope === 'export' ? selectedExportPartyId : localBillFilterPartyId !== 'all' ? localBillFilterPartyId : '') ||
      scopeParties[0]?.id ||
      '';
    const targetParty = scopeParties.find(p => p.id === defaultPartyId);
    const isGiveParty =
      scope === 'local'
        ? targetParty?.type === 'supplier' || targetParty?.type === 'cutter_maker'
        : (() => {
            const cat = targetParty ? getPartyExportCategory(targetParty) : 'customer';
            return cat === 'supplier' || cat === 'bank';
          })();
    const autoNo = scope === 'local' ? getNextLocalBillNo() : getNextExportBillNo();
    const today = getTodayKarachiDate();

    setBillModalScope(scope);
    setEditingExportBillId(null);
    setBillAllowQuickDebitChoice(allowQuickDebit);
    setBillSaveKind(allowQuickDebit ? 'direct_debit' : 'bill');
    setBillCategory('gloves_pairs');
    setBillAttachments([]);
    setBillEntryMode('automatic');
    setBillEntryType(isGiveParty ? 'give' : 'take');
    setBillCompanyId(defaultPartyId);
    setBillNoInput(allowQuickDebit ? '' : autoNo);
    setBillDateInput(today);
    setBillOrderNoInput('');
    setBillOrderIdInput('');
    lastAutoBillSnapshotRef.current = {
      companyId: defaultPartyId,
      orderId: '',
      orderNo: '',
      billNo: autoNo,
      date: today,
      desc: ''
    };
    setBillItems([
      { id: `row-${Date.now()}`, rowType: 'plus', article: '', size: '', qty: '', rate: '' }
    ]);
    setBillAdjustments([]);
    if (scope === 'local') {
      const autoPre = computePartyPreBalanceBeforeBill({
        party: targetParty || null,
        partyTransactions,
        billDate: today
      });
      setBillPreBalanceInput(String(autoPre));
      setBillPreBalanceTouched(false);
      const autoPriorAdv = computePartyPriorAdvanceBeforeBill({
        partyId: targetParty?.id,
        partyTransactions,
        billDate: today
      });
      setBillAdvanceRows([]);
      setBillAdvanceBeforeInput(String(autoPriorAdv));
      setBillAdvanceBeforeTouched(false);
    } else {
      setBillPreBalanceInput('0');
      setBillPreBalanceTouched(false);
      setBillAdvanceRows([]);
      setBillAdvanceBeforeInput('0');
      setBillAdvanceBeforeTouched(false);
    }
    setDirectDebitAmount('');
    setBillAdvanceLedgerAdj(null);
    setBillDescInput('');
    setBillMarkPaid(false);
    setBillRateError('');
    setIsConfirmSaveExportBillOpen(false);
    setIsAddExportBillOpen(true);
  };

  const handleOpenEditExportBill = (bill: ExportBill) => {
    const synthTx = syntheticTxByBillId.get(bill.id);
    if (synthTx) {
      handleOpenEditKhataTx(synthTx);
      return;
    }
    const scope: 'export' | 'local' = bill.ledgerScope === 'local' ? 'local' : 'export';
    setBillModalScope(scope);
    setBillAdvanceLedgerAdj(null);
    setBillAllowQuickDebitChoice(false);
    setEditingExportBillId(bill.id);
    setBillSaveKind('bill');
    setBillCategory(bill.billCategory === 'material_receipt' ? 'material_receipt' : 'gloves_pairs');
    setBillAttachments(bill.attachments ? [...bill.attachments] : []);
    setBillEntryMode(
      bill.billCategory === 'material_receipt'
        ? 'manual'
        : bill.entryMode || (bill.items && bill.items.length > 0 ? 'automatic' : 'manual')
    );
    setBillEntryType(bill.entryType === 'give' ? 'give' : 'take');
    setBillCompanyId(bill.partyId);
    setBillNoInput(bill.billNo);
    const normalizedBillDate = toPlainDateYMD(bill.date) || getTodayKarachiDate();
    setBillDateInput(normalizedBillDate);
    setBillOrderIdInput(bill.orderId || '');
    setBillOrderNoInput(bill.orderNo || '');
    lastAutoBillSnapshotRef.current = {
      companyId: bill.partyId,
      orderId: bill.orderId || '',
      orderNo: bill.orderNo || '',
      billNo: bill.billNo,
      date: normalizedBillDate,
      desc: bill.description || ''
    };
    const billSplit = splitBillItemsAndAdjustments(bill);
    if (billSplit.glovesItems.length > 0) {
      setBillItems(
        billSplit.glovesItems.map((it, idx) => ({
          id: it.id || `edit-${idx}-${Date.now()}`,
          rowType: it.rowType === 'minus' ? 'minus' : 'plus',
          article: it.article || '',
          size: it.size || '',
          qty: String(it.qty || ''),
          rate: String(it.rate || '')
        }))
      );
    } else if (billSplit.adjustments.length > 0) {
      setBillItems([
        { id: `edit-0-${Date.now()}`, rowType: 'plus', article: '', size: '', qty: '', rate: '' }
      ]);
    } else {
      const pairs = Number(bill.totalPairs) || 0;
      const derivedRate = pairs > 0 ? Number((bill.billAmount / pairs).toFixed(2)) : bill.billAmount;
      setBillItems([
        {
          id: `edit-0-${Date.now()}`,
          rowType: 'plus',
          article: bill.description || 'Export Gloves',
          size: '',
          qty: pairs > 0 ? String(pairs) : '1',
          rate: derivedRate > 0 ? String(derivedRate) : ''
        }
      ]);
    }
    setBillAdjustments(
      billSplit.adjustments.map((adj, idx) => ({
        id: adj.id || `adj-edit-${idx}-${Date.now()}`,
        category: adj.category || 'Expense',
        description: adj.description || '',
        qty: adj.qty ? String(adj.qty) : '',
        size: adj.size || '',
        amount: adj.amount ? String(adj.amount) : '',
        sign: adj.sign === 'minus' ? 'minus' : 'plus'
      }))
    );
    if (scope === 'local') {
      const targetParty = localParties.find(p => p.id === bill.partyId) || null;
      const autoPre = computePartyPreBalanceBeforeBill({
        party: targetParty,
        partyTransactions,
        billId: bill.id,
        billDate: bill.date,
        billCreatedAt: bill.createdAt
      });
      if (bill.preBalanceSnapshot !== undefined) {
        setBillPreBalanceInput(String(bill.preBalanceSnapshot));
        setBillPreBalanceTouched(true);
      } else {
        setBillPreBalanceInput(String(autoPre));
        setBillPreBalanceTouched(false);
      }
      if (bill.advanceRows && bill.advanceRows.length > 0) {
        setBillAdvanceRows(
          bill.advanceRows.map((ar, idx) => ({
            id: ar.id || `adv-${idx}-${Date.now()}`,
            description: ar.description || 'Advance Deducted',
            amount: ar.amount > 0 ? String(ar.amount) : ''
          }))
        );
      } else if ((bill.advanceAmount || 0) > 0) {
        setBillAdvanceRows([
          {
            id: `adv-0-${Date.now()}`,
            description: bill.advanceNote || 'Advance Deducted',
            amount: String(bill.advanceAmount)
          }
        ]);
      } else {
        setBillAdvanceRows([]);
      }
      const autoPriorAdv = computePartyPriorAdvanceBeforeBill({
        partyId: bill.partyId,
        partyTransactions,
        billId: bill.id,
        billDate: bill.date,
        billCreatedAt: bill.createdAt
      });
      if (bill.advanceBalanceBefore !== undefined) {
        setBillAdvanceBeforeInput(String(bill.advanceBalanceBefore));
        setBillAdvanceBeforeTouched(true);
      } else {
        setBillAdvanceBeforeInput(String(autoPriorAdv));
        setBillAdvanceBeforeTouched(false);
      }
    } else {
      setBillPreBalanceInput('0');
      setBillPreBalanceTouched(false);
      setBillAdvanceRows([]);
      setBillAdvanceBeforeInput('0');
      setBillAdvanceBeforeTouched(false);
    }
    setDirectDebitAmount('');
    setBillDescInput(bill.description || '');
    setBillMarkPaid(bill.status === 'paid');
    setBillRateError('');
    setIsConfirmSaveExportBillOpen(false);
    setIsAddExportBillOpen(true);
  };

  const computedBillTotals = useMemo(() => {
    let plusPairs = 0;
    let minusPairs = 0;
    let totalPlusAmount = 0;
    let totalMinusAmount = 0;
    const rows = billItems.map(it => {
      const rowType: 'plus' | 'minus' = it.rowType === 'minus' ? 'minus' : 'plus';
      const qtyNum = Math.max(0, Number(it.qty) || 0);
      const rateNum = Math.max(0, Number(it.rate) || 0);
      const amount = Number((qtyNum * rateNum).toFixed(2));
      const isNonStockRow = isNonStockLedgerEntryName(it.article);
      if (rowType === 'minus') {
        if (!isNonStockRow) minusPairs += qtyNum;
        totalMinusAmount += amount;
      } else {
        if (!isNonStockRow) plusPairs += qtyNum;
        totalPlusAmount += amount;
      }
      return { ...it, rowType, qtyNum, rateNum, amount };
    });
    const totalPairs = minusPairs > 0 ? Math.max(0, plusPairs - minusPairs) : plusPairs;
    const glovesAmount = Number((totalPlusAmount - totalMinusAmount).toFixed(2));

    let totalExpensePlus = 0;
    let totalFreightPlus = 0;
    let totalOtherPlus = 0;
    let totalAdjustmentsMinus = 0;
    const adjustmentsParsed = billAdjustments.map(adj => {
      const amountNum = Math.max(0, Number(adj.amount) || 0);
      const qtyNum = Math.max(0, Number(adj.qty) || 0);
      const sign: 'plus' | 'minus' = adj.sign === 'minus' ? 'minus' : 'plus';
      if (sign === 'minus') {
        totalAdjustmentsMinus += amountNum;
      } else if (adj.category === 'Freight') {
        totalFreightPlus += amountNum;
      } else if (adj.category === 'Expense') {
        totalExpensePlus += amountNum;
      } else {
        totalOtherPlus += amountNum;
      }
      return { ...adj, sign, qtyNum, amountNum };
    });
    totalExpensePlus = Number(totalExpensePlus.toFixed(2));
    totalFreightPlus = Number(totalFreightPlus.toFixed(2));
    totalOtherPlus = Number(totalOtherPlus.toFixed(2));
    const totalAdjustmentsPlus = Number((totalExpensePlus + totalFreightPlus + totalOtherPlus).toFixed(2));
    totalAdjustmentsMinus = Number(totalAdjustmentsMinus.toFixed(2));

    const netAmount = Number((glovesAmount + totalAdjustmentsPlus - totalAdjustmentsMinus).toFixed(2));
    const advanceRowsParsed = billAdvanceRows.map(ar => ({
      ...ar,
      amountNum: Math.max(0, Number(ar.amount) || 0)
    }));
    const totalAdvanceDeducted = Number(
      advanceRowsParsed.reduce((s, ar) => s + ar.amountNum, 0).toFixed(2)
    );
    const advanceBeforeNum = Math.max(0, Number(billAdvanceBeforeInput) || 0);
    const remainingAdvanceBalance = Number((advanceBeforeNum - totalAdvanceDeducted).toFixed(2));
    const balanceRemainingAfterAdvance = Number((netAmount - totalAdvanceDeducted).toFixed(2));
    return {
      rows,
      adjustmentsParsed,
      advanceRowsParsed,
      plusPairs,
      minusPairs,
      totalPairs,
      totalPlusAmount: Number(totalPlusAmount.toFixed(2)),
      totalMinusAmount: Number(totalMinusAmount.toFixed(2)),
      glovesAmount,
      totalExpensePlus,
      totalFreightPlus,
      totalOtherPlus,
      totalAdjustmentsPlus,
      totalAdjustmentsMinus,
      totalAmount: netAmount,
      totalAdvanceDeducted,
      advanceBeforeNum,
      remainingAdvanceBalance,
      balanceRemainingAfterAdvance
    };
  }, [billItems, billAdjustments, billAdvanceRows, billAdvanceBeforeInput]);

  const orderBillAnalysis = useMemo(() => {
    if (!billOrderIdInput) return null;
    return getOrderBillRemainingAnalysis(
      billOrderIdInput,
      editingExportBillId,
      billEntryMode === 'manual'
    );
  }, [billOrderIdInput, editingExportBillId, billEntryMode, orders, deliveryHistory, exportBills]);

  const overBaqayaCheck = useMemo(() => {
    const empty = { hasError: false, message: '', offendingRowIds: new Set<string>() };
    if (billEntryMode === 'manual' || billCategory === 'material_receipt') return empty;
    if (!orderBillAnalysis || orderBillAnalysis.rows.length === 0) return empty;

    const offendingRowIds = new Set<string>();
    let firstMessage = '';

    const enteredByKey = new Map<string, { qty: number; rowIds: string[] }>();
    computedBillTotals.rows.forEach(r => {
      if (r.qtyNum <= 0) return;
      const key = `${normBillArt(r.article)}___${normBillSz(r.size)}`;
      const cur = enteredByKey.get(key) || { qty: 0, rowIds: [] };
      cur.qty += r.qtyNum;
      cur.rowIds.push(r.id);
      enteredByKey.set(key, cur);
    });

    enteredByKey.forEach((entry, key) => {
      const limitRow = orderBillAnalysis.rowByKey.get(key);
      if (limitRow && entry.qty > limitRow.remainingQty) {
        entry.rowIds.forEach(id => offendingRowIds.add(id));
        if (!firstMessage) {
          firstMessage = `Cannot create bill exceeding remaining quantity — only ${limitRow.remainingQty.toLocaleString()} Pairs remaining`;
        }
      }
    });

    if (computedBillTotals.totalPairs > orderBillAnalysis.totalRemainingQty) {
      computedBillTotals.rows.forEach(r => {
        if (r.qtyNum > 0) offendingRowIds.add(r.id);
      });
      if (!firstMessage) {
        firstMessage =
          orderBillAnalysis.totalRemainingQty <= 0
            ? 'This Order is already fully billed — Remaining: 0 Pairs'
            : `Cannot create bill exceeding remaining quantity — only ${orderBillAnalysis.totalRemainingQty.toLocaleString()} Pairs remaining`;
      }
    }

    return {
      hasError: Boolean(firstMessage),
      message: firstMessage,
      offendingRowIds
    };
  }, [billEntryMode, billCategory, orderBillAnalysis, computedBillTotals]);

  const executeSaveDirectDebit = async (party: Party, amt: number, dateStr: string, billNo: string) => {
    await runWithExportBillLock(async () => {
      try {
        // V63 + V69: Save Random Entry ONLY to Ledger Transactions (never create a fake Bill in BILLS / ALL BILLS)
        await addExportDirectDebit({
          partyId: party.id,
          companyName: party.name,
          amount: amt,
          date: dateStr,
          billNo: billNo.trim() || undefined,
          ledgerScope: billModalScope,
          description: billDescInput.trim() || 'You Gave',
          entryKind: 'random_entry'
        });
        setIsAddExportBillOpen(false);
      } catch (err: any) {
        showToast(err?.message || 'Could not save entry.', 'error');
      }
    });
  };

  const handleRequestSaveExportBill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingExportBill) return;
    const scopeParties = billModalScope === 'local' ? localParties : exportParties;
    const scopeBills = billModalScope === 'local' ? scopedLocalBills : scopedExportBills;
    const party = billCompanyId ? scopeParties.find(p => p.id === billCompanyId) : undefined;

    if (billSaveKind === 'direct_debit' && !editingExportBillId) {
      if (!party) {
        showToast(billModalScope === 'local' ? 'Select a local party.' : 'Select an export party.', 'error');
        return;
      }
      const amt = parseFloat(directDebitAmount) || 0;
      if (amt <= 0) {
        showToast('Enter a valid amount greater than 0.', 'error');
        return;
      }
      const cleanBillNo = billNoInput.trim();
      const dateStr = billDateInput || new Date().toISOString().slice(0, 10);
      const recentDup = findRecentDuplicateEntry(
        partyTransactions,
        t =>
          t.partyId === party.id &&
          t.type === 'debit' &&
          Math.abs(Number(t.amount) - amt) < 0.01 &&
          t.date === dateStr,
        60000
      );
      if (recentDup) {
        setDuplicateConfirm({
          title: 'Duplicate Payment Check',
          message: 'This payment was just entered. Do you want to add it again?',
          onConfirm: async () => {
            setDuplicateConfirm(null);
            await executeSaveDirectDebit(party, amt, dateStr, cleanBillNo);
          }
        });
        return;
      }
      await executeSaveDirectDebit(party, amt, dateStr, cleanBillNo);
      return;
    }

    if (!billNoInput.trim()) {
      showToast('Enter Bill No.', 'error');
      return;
    }
    if (billEntryMode !== 'manual' && billCategory !== 'material_receipt') {
      if (billOrderIdInput && orderBillAnalysis?.isUndeliveredOrder) {
        setBillRateError('No delivery recorded for this order yet (Delivered: 0) — cannot generate bill');
        showToast('No delivery recorded for this order yet (Delivered: 0) — cannot generate bill', 'error');
        return;
      }
      if (orderBillAnalysis && orderBillAnalysis.rows.length > 0) {
        if (orderBillAnalysis.totalRemainingQty <= 0 && computedBillTotals.totalPairs > 0) {
          setBillRateError('This Order is already fully billed — Remaining: 0 Pairs');
          return;
        }
        if (overBaqayaCheck.hasError) {
          setBillRateError(overBaqayaCheck.message);
          return;
        }
      }
      if (orderBillAnalysis?.isFullyBilled && computedBillTotals.totalPairs <= 0) {
        setBillRateError('This Order is already fully billed — Remaining: 0 Pairs');
        showToast('This Order is already fully billed — Remaining: 0 Pairs', 'error');
        return;
      }
    }

    const missingAdjDesc = computedBillTotals.adjustmentsParsed.some(
      a => a.amountNum > 0 && !a.description.trim()
    );
    if (missingAdjDesc) {
      setBillRateError('Description Likhen — kis cheez ke paise hain');
      showToast('Description Likhen — kis cheez ke paise hain', 'error');
      return;
    }

    const validAdjustments = computedBillTotals.adjustmentsParsed.filter(
      a => a.description.trim() && a.amountNum > 0
    );
    const billableRows = computedBillTotals.rows.filter(r => r.qtyNum > 0);
    const hasAnyPlusMinusPairs =
      computedBillTotals.plusPairs > 0 || computedBillTotals.minusPairs > 0;
    if (
      validAdjustments.length === 0 &&
      (billableRows.length === 0 || (!hasAnyPlusMinusPairs && computedBillTotals.totalPairs <= 0))
    ) {
      showToast(
        billEntryMode !== 'manual' && billCategory !== 'material_receipt' && orderBillAnalysis?.isFullyBilled
          ? 'This Order is already fully billed — Remaining: 0 Pairs'
          : 'Add at least one item row with quantity greater than 0, or an adjustment amount.',
        'error'
      );
      return;
    }
    if (billableRows.some(r => !r.article.trim())) {
      setBillRateError('Article name is required.');
      return;
    }
    const missingRate = billableRows.some(r => !r.rate.trim() || r.rateNum <= 0);
    if (missingRate) {
      setBillRateError('Rate is required.');
      return;
    }
    setBillRateError('');

    const dupBill = findDuplicateBillNo(billNoInput, scopeBills, editingExportBillId || undefined);
    if (dupBill) {
      setDuplicateConfirm({
        title: 'Duplicate Bill No.',
        message: `Bill No. ${billNoInput.trim()} already exists. Do you want to create another bill with the same number?`,
        onConfirm: () => {
          setDuplicateConfirm(null);
          setIsConfirmSaveExportBillOpen(true);
        }
      });
      return;
    }

    setIsConfirmSaveExportBillOpen(true);
  };

  const executeConfirmTransferOrSave = async (
    targetPartyId: string,
    targetPartyName: string,
    targetOrderId: string,
    targetOrderNo: string
  ) => {
    if (isSavingExportBill) return;
    if (!billNoInput.trim()) return;

    const validItems = computedBillTotals.rows
      .filter(r => r.qtyNum > 0 && r.rateNum > 0)
      .map(r => ({
        id: r.id,
        article:
          billCategory === 'material_receipt'
            ? r.article.trim() || 'Material'
            : formatGloveItemName(r.article.trim() || (billModalScope === 'local' ? 'Local Gloves' : 'Export Gloves')),
        size: r.size.trim() || 'Standard',
        rowType: r.rowType,
        qty: r.qtyNum,
        rate: r.rateNum,
        amount: r.amount
      }));

    const cleanAdjustments: ExportBillAdjustment[] = computedBillTotals.adjustmentsParsed
      .filter(a => a.description.trim() && a.amountNum > 0)
      .map(a => ({
        id: a.id,
        category: a.category,
        description: a.description.trim(),
        ...(a.qtyNum > 0 ? { qty: a.qtyNum } : {}),
        ...(a.size.trim() ? { size: a.size.trim() } : {}),
        amount: a.amountNum,
        sign: a.sign
      }));

    const hasItemAmountActivity =
      computedBillTotals.totalPlusAmount > 0 || computedBillTotals.totalMinusAmount > 0;
    const hasAdjActivity =
      cleanAdjustments.length > 0 &&
      (computedBillTotals.totalAdjustmentsPlus > 0 || computedBillTotals.totalAdjustmentsMinus > 0);
    if (
      (validItems.length === 0 && cleanAdjustments.length === 0) ||
      (!hasItemAmountActivity && !hasAdjActivity && computedBillTotals.totalAmount <= 0)
    ) {
      setBillRateError('Rate is required.');
      setIsConfirmSaveExportBillOpen(false);
      return;
    }

    const preBalNum = billModalScope === 'local' ? (Number(billPreBalanceInput) || 0) : undefined;
    const cleanAdvanceRows = billModalScope === 'local'
      ? computedBillTotals.advanceRowsParsed
          .filter(r => r.description.trim() || r.amountNum > 0)
          .map(r => ({
            id: r.id,
            description: r.description.trim() || 'Advance',
            amount: r.amountNum
          }))
      : undefined;
    const finalTotalNum =
      billModalScope === 'local'
        ? Number((computedBillTotals.balanceRemainingAfterAdvance + (preBalNum || 0)).toFixed(2))
        : undefined;
    const autoLocalDesc =
      billModalScope === 'local'
        ? `Bill ${billNoInput.trim()} - Plus Rs. ${computedBillTotals.totalPlusAmount.toLocaleString()} - Minus Rs. ${computedBillTotals.totalMinusAmount.toLocaleString()}${computedBillTotals.totalAdvanceDeducted > 0 ? ` - Adv Rs. ${computedBillTotals.totalAdvanceDeducted.toLocaleString()}` : ''} - Final Rs. ${(finalTotalNum ?? computedBillTotals.totalAmount).toLocaleString()}`
        : undefined;

    await runWithExportBillLock(async () => {
      try {
        if (editingExportBillId) {
          const updated = await updateExportBill(editingExportBillId, {
            partyId: targetPartyId,
            companyName: targetPartyName,
            billNo: billNoInput.trim(),
            date: billDateInput || new Date().toISOString().slice(0, 10),
            orderId: billCategory === 'material_receipt' ? '' : targetOrderId,
            orderNo: billCategory === 'material_receipt' ? '' : targetOrderNo.trim(),
            entryMode: billCategory === 'material_receipt' ? 'manual' : billEntryMode,
            entryType: billEntryType,
            billCategory,
            attachments: billAttachments,
            ledgerScope: billModalScope,
            items: validItems,
            adjustments: cleanAdjustments,
            glovesAmount: computedBillTotals.glovesAmount,
            totalExpensePlus: computedBillTotals.totalExpensePlus,
            totalFreightPlus: computedBillTotals.totalFreightPlus,
            totalOtherPlus: computedBillTotals.totalOtherPlus,
            totalAdjustmentsMinus: computedBillTotals.totalAdjustmentsMinus,
            totalPairs: computedBillTotals.totalPairs,
            totalPlusAmount: computedBillTotals.totalPlusAmount,
            totalMinusAmount: computedBillTotals.totalMinusAmount,
            ...(billModalScope === 'local'
              ? {
                  advanceRows: cleanAdvanceRows,
                  advanceAmount: computedBillTotals.totalAdvanceDeducted,
                  advanceBalanceBefore: computedBillTotals.advanceBeforeNum,
                  advanceBalanceAfter: computedBillTotals.remainingAdvanceBalance,
                  preBalanceSnapshot: preBalNum,
                  finalTotalAmount: finalTotalNum
                }
              : {}),
            billAmount: computedBillTotals.totalAmount,
            description:
              billModalScope === 'local' &&
              (!billDescInput.trim() || /^Bill\s+.+\s+-\s+Plus\s+Rs\./i.test(billDescInput.trim()))
                ? autoLocalDesc
                : billDescInput.trim() || autoLocalDesc,
            markPaid: billMarkPaid
          });
          if (selectedBillDetail && selectedBillDetail.id === editingExportBillId) {
            setSelectedBillDetail(updated);
          }
          if (selectedLocalBillDetail && selectedLocalBillDetail.id === editingExportBillId) {
            setSelectedLocalBillDetail(updated);
          }
          if (previewBill && previewBill.id === editingExportBillId) {
            setPreviewBill(updated);
          }
        } else {
          await addExportBill({
            partyId: targetPartyId,
            companyName: targetPartyName,
            billNo: billNoInput.trim(),
            date: billDateInput || new Date().toISOString().slice(0, 10),
            orderId: billCategory === 'material_receipt' ? undefined : (targetOrderId || undefined),
            orderNo: billCategory === 'material_receipt' ? undefined : (targetOrderNo.trim() || undefined),
            entryMode: billCategory === 'material_receipt' ? 'manual' : billEntryMode,
            entryType: billEntryType,
            entryKind: 'bill',
            billCategory,
            attachments: billAttachments,
            ledgerScope: billModalScope,
            items: validItems,
            adjustments: cleanAdjustments,
            glovesAmount: computedBillTotals.glovesAmount,
            totalExpensePlus: computedBillTotals.totalExpensePlus,
            totalFreightPlus: computedBillTotals.totalFreightPlus,
            totalOtherPlus: computedBillTotals.totalOtherPlus,
            totalAdjustmentsMinus: computedBillTotals.totalAdjustmentsMinus,
            totalPairs: computedBillTotals.totalPairs,
            totalPlusAmount: computedBillTotals.totalPlusAmount,
            totalMinusAmount: computedBillTotals.totalMinusAmount,
            ...(billModalScope === 'local'
              ? {
                  advanceRows: cleanAdvanceRows,
                  advanceAmount: computedBillTotals.totalAdvanceDeducted,
                  advanceBalanceBefore: computedBillTotals.advanceBeforeNum,
                  advanceBalanceAfter: computedBillTotals.remainingAdvanceBalance,
                  preBalanceSnapshot: preBalNum,
                  finalTotalAmount: finalTotalNum
                }
              : {}),
            billAmount: computedBillTotals.totalAmount,
            description: billDescInput.trim() || autoLocalDesc,
            markPaid: billMarkPaid,
            advanceLedgerAdjustment:
              billModalScope === 'local' && billAdvanceLedgerAdj && billAdvanceLedgerAdj.cutAmount > 0
                ? billAdvanceLedgerAdj
                : undefined
          });
        }
        setIsConfirmSaveExportBillOpen(false);
        setPendingExportBillTransfer(null);
        setIsAddExportBillOpen(false);
        setEditingExportBillId(null);
        setBillAdvanceLedgerAdj(null);
      } catch (err: any) {
        showToast(err?.message || 'Could not save Bill.', 'error');
      }
    });
  };

  const handleConfirmSaveExportBill = async () => {
    const scopeParties = billModalScope === 'local' ? localParties : exportParties;
    const party = billCompanyId ? scopeParties.find(p => p.id === billCompanyId) : undefined;
    const nextPartyId = party ? party.id : '';
    const nextPartyName = party ? party.name : 'Unassigned';
    await executeConfirmTransferOrSave(nextPartyId, nextPartyName, billOrderIdInput || '', billOrderNoInput || '');
  };

  const handleConfirmDeleteExportBill = async () => {
    if (!billToDelete) return;
    if (syntheticTxByBillId.has(billToDelete.id)) {
      await deleteExportTransaction(billToDelete.id);
    } else {
      await deleteExportBill(billToDelete.id);
    }
    if (selectedBillDetail?.id === billToDelete.id) {
      setSelectedBillDetail(null);
    }
    if (selectedLocalBillDetail?.id === billToDelete.id) {
      setSelectedLocalBillDetail(null);
    }
    if (previewBill?.id === billToDelete.id) {
      setPreviewBill(null);
    }
    if (exportView === 'bill_detail' || exportView === 'bill_preview') {
      setExportView(selectedExportPartyId ? 'party_khata' : 'list');
    }
    showToast(`Bill ${billToDelete.billNo} deleted.`);
    setBillToDelete(null);
  };

  const handleToggleDispatchBill = async (bill: ExportBill) => {
    const nextState = !bill.isDispatched;
    await toggleDispatchExportBill(bill.id, nextState);
    const today = getTodayKarachiDate();
    if (selectedBillDetail?.id === bill.id) {
      setSelectedBillDetail({
        ...bill,
        isDispatched: nextState,
        dispatchedOn: nextState ? today : undefined
      });
    }
    if (previewBill?.id === bill.id) {
      setPreviewBill({
        ...bill,
        isDispatched: nextState,
        dispatchedOn: nextState ? today : undefined
      });
    }
  };

  const handleOpenAddExportPayment = (
    presetPartyId?: string,
    presetBill?: ExportBill,
    scope: 'export' | 'local' = 'export'
  ) => {
    const scopeParties = scope === 'local' ? localParties : exportParties;
    const defaultPartyId =
      presetBill?.partyId ||
      presetPartyId ||
      (scope === 'export' ? selectedExportPartyId : selectedLocalPartyId) ||
      scopeParties[0]?.id ||
      '';
    setPayModalScope(scope);
    setPayCompanyId(defaultPartyId);
    setPayBillId(presetBill?.id || '');
    setPayBillNoInput(presetBill?.billNo || '');
    const remainingForBill = presetBill
      ? Math.max(0, presetBill.billAmount - (presetBill.paidAmount || 0))
      : 0;
    setPayAmountInput(remainingForBill > 0 ? String(remainingForBill) : '');
    setPayDateInput(getTodayKarachiDate());
    setPayDescInput(presetBill ? `Payment - ${presetBill.billNo}` : 'Payment');
    setIsAddExportPaymentOpen(true);
  };

  const executeSaveExportPayment = async (
    party: Party,
    amount: number,
    dateStr: string,
    billNo: string,
    matchedBill?: ExportBill
  ) => {
    await runWithExportPaymentLock(async () => {
      try {
        await addExportPayment({
          partyId: party.id,
          companyName: party.name,
          amount,
          date: dateStr,
          billId: matchedBill?.id,
          billNo: billNo || matchedBill?.billNo,
          ledgerScope: payModalScope,
          description: payDescInput.trim() || 'Payment',
          entryKind: 'random_entry'
        });
        if (selectedBillDetail && matchedBill && selectedBillDetail.id === matchedBill.id) {
          const nextPaid = (Number(matchedBill.paidAmount) || 0) + amount;
          setSelectedBillDetail({
            ...matchedBill,
            paidAmount: nextPaid,
            status: nextPaid >= matchedBill.billAmount ? 'paid' : 'unpaid'
          });
        }
        if (selectedLocalBillDetail && matchedBill && selectedLocalBillDetail.id === matchedBill.id) {
          const nextPaid = (Number(matchedBill.paidAmount) || 0) + amount;
          setSelectedLocalBillDetail({
            ...matchedBill,
            paidAmount: nextPaid,
            status: nextPaid >= matchedBill.billAmount ? 'paid' : 'unpaid'
          });
        }
        setIsAddExportPaymentOpen(false);
      } catch (err: any) {
        showToast(err?.message || 'Could not record payment.', 'error');
      }
    });
  };

  const handleSubmitExportPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingExportPayment) return;
    const scopeParties = payModalScope === 'local' ? localParties : exportParties;
    const scopeBills = payModalScope === 'local' ? scopedLocalBills : scopedExportBills;
    const party = scopeParties.find(p => p.id === payCompanyId);
    const amount = parseFloat(payAmountInput) || 0;
    if (!party || amount <= 0) {
      showToast('Select a party and enter a positive payment amount.', 'error');
      return;
    }

    const cleanBillNo = payBillNoInput.trim();
    const matchedBill = payBillId ? scopeBills.find(b => b.id === payBillId) : undefined;
    const dateStr = toPlainDateYMD(payDateInput) || getTodayKarachiDate();

    const recentDup = findRecentDuplicateEntry(
      partyTransactions,
      t =>
        t.partyId === party.id &&
        t.type === 'credit' &&
        Math.abs(Number(t.amount) - amount) < 0.01 &&
        t.date === dateStr,
      60000
    );

    if (recentDup) {
      setDuplicateConfirm({
        title: 'Duplicate Payment Check',
        message: 'This payment was just entered. Do you want to add it again?',
        onConfirm: async () => {
          setDuplicateConfirm(null);
          await executeSaveExportPayment(party, amount, dateStr, cleanBillNo, matchedBill);
        }
      });
      return;
    }

    await executeSaveExportPayment(party, amount, dateStr, cleanBillNo, matchedBill);
  };

  const rcvScopeParties = rcvScope === 'local' ? localParties : exportParties;

  const rcvSelectedParty = useMemo(() => {
    if (!rcvPartyId) return null;
    return (
      rcvScopeParties.find(p => p.id === rcvPartyId) ||
      parties.find(p => p.id === rcvPartyId) ||
      null
    );
  }, [rcvScopeParties, parties, rcvPartyId]);

  const rcvLegacyCutterFallback = useMemo(() => {
    if (!rcvPartyId || rcvSelectedParty) return null;
    const c = cutters.find(x => x.id === rcvPartyId || `cutter:${x.id}` === rcvPartyId);
    return c ? { id: c.id, name: c.name } : null;
  }, [rcvPartyId, rcvSelectedParty, cutters]);

  const rcvFilteredOrders = useMemo(() => {
    const selectedName = (rcvSelectedParty?.name || rcvLegacyCutterFallback?.name || '').trim().toLowerCase();
    if (!selectedName) return orders;
    return orders.filter(
      o => (o.customerName || '').trim().toLowerCase() === selectedName || o.id === rcvOrderId
    );
  }, [orders, rcvSelectedParty, rcvLegacyCutterFallback, rcvOrderId]);

  const computedRcvTotals = useMemo(() => {
    let totalPairs = 0;
    let itemsSubTotal = 0;
    const rows = rcvItems.map(it => {
      const qtyNum = Math.max(0, Number(it.qty) || 0);
      const rateNum = Math.max(0, Number(it.rate) || 0);
      const amount = Number((qtyNum * rateNum).toFixed(2));
      totalPairs += qtyNum;
      itemsSubTotal += amount;
      return { ...it, qtyNum, rateNum, amount };
    });
    const subTotal = Number(itemsSubTotal.toFixed(2));
    const adjustmentsParsed = rcvAdjustments.map(a => ({
      ...a,
      amountNum: Math.max(0, Number(a.amount) || 0)
    }));
    const totalPlus = Number(
      adjustmentsParsed
        .filter(a => a.sign === 'plus')
        .reduce((s, a) => s + a.amountNum, 0)
        .toFixed(2)
    );
    const totalMinus = Number(
      adjustmentsParsed
        .filter(a => a.sign === 'minus')
        .reduce((s, a) => s + a.amountNum, 0)
        .toFixed(2)
    );
    const totalAmount = Math.max(0, Number((subTotal + totalPlus - totalMinus).toFixed(2)));
    return {
      rows,
      totalPairs,
      subTotal,
      adjustmentsParsed,
      totalPlus,
      totalMinus,
      totalAmount
    };
  }, [rcvItems, rcvAdjustments]);

  const orderRcvBillAnalysis = useMemo(() => {
    if (!rcvOrderId) return null;
    return getOrderBillRemainingAnalysis(
      rcvOrderId,
      editingReceiveBillId,
      rcvEntryMode === 'manual',
      'receive'
    );
  }, [rcvOrderId, editingReceiveBillId, rcvEntryMode, orders, deliveryHistory, receiveBills]);

  const overRcvBaqayaCheck = useMemo(() => {
    const empty = { hasError: false, message: '', offendingRowIds: new Set<string>() };
    if (!orderRcvBillAnalysis || orderRcvBillAnalysis.rows.length === 0) return empty;

    const offendingRowIds = new Set<string>();
    let firstMessage = '';

    const enteredByKey = new Map<string, { qty: number; rowIds: string[] }>();
    computedRcvTotals.rows.forEach(r => {
      if (r.qtyNum <= 0) return;
      const key = `${normBillArt(r.article)}___${normBillSz(r.size)}`;
      const cur = enteredByKey.get(key) || { qty: 0, rowIds: [] };
      cur.qty += r.qtyNum;
      cur.rowIds.push(r.id);
      enteredByKey.set(key, cur);
    });

    enteredByKey.forEach((entry, key) => {
      const limitRow = orderRcvBillAnalysis.rowByKey.get(key);
      if (limitRow && entry.qty > limitRow.remainingQty) {
        entry.rowIds.forEach(id => offendingRowIds.add(id));
        if (!firstMessage) {
          firstMessage = `Cannot create bill exceeding remaining quantity — only ${limitRow.remainingQty.toLocaleString()} Pairs remaining`;
        }
      }
    });

    if (computedRcvTotals.totalPairs > orderRcvBillAnalysis.totalRemainingQty) {
      computedRcvTotals.rows.forEach(r => {
        if (r.qtyNum > 0) offendingRowIds.add(r.id);
      });
      if (!firstMessage) {
        firstMessage =
          orderRcvBillAnalysis.totalRemainingQty <= 0
            ? 'This Order is already fully billed — Remaining: 0 Pairs'
            : `Cannot create bill exceeding remaining quantity — only ${orderRcvBillAnalysis.totalRemainingQty.toLocaleString()} Pairs remaining`;
      }
    }

    return {
      hasError: Boolean(firstMessage),
      message: firstMessage,
      offendingRowIds
    };
  }, [orderRcvBillAnalysis, computedRcvTotals]);

  const handleOpenAddReceiveBill = (
    scope: 'export' | 'local' = 'export',
    presetPartyId?: string
  ) => {
    const scopeParties = scope === 'local' ? localParties : exportParties;
    const defaultPartyId =
      presetPartyId ||
      (scope === 'export' ? selectedExportPartyId : localBillFilterPartyId !== 'all' ? localBillFilterPartyId : '') ||
      scopeParties[0]?.id ||
      '';
    const today = getTodayKarachiDate();
    const autoNo = getNextReceiveBillNo();

    setEditingReceiveBillId(null);
    setRcvSaveKind('bill');
    setRcvRandomAmount('');
    setRcvRandomDirection('credit');
    setRcvScope(scope);
    setRcvEntryMode('automatic');
    setRcvPartyId(defaultPartyId);
    setRcvBillNo(autoNo);
    setRcvBillDate(today);
    setRcvOrderId('');
    setRcvOrderNo('');
    setRcvItems([{ id: `rcv-row-${Date.now()}`, article: '', size: '', qty: '', rate: '' }]);
    setRcvAdjustments([]);
    setRcvMarkPaid(false);
    setRcvRateError('');
    setRcvDesc('');
    setRcvAttachments([]);
    setRcvAdvanceLedgerAdj(null);
    lastAutoRcvSnapshotRef.current = {
      partyId: defaultPartyId,
      orderId: '',
      orderNo: '',
      billNo: autoNo,
      billDate: today,
      desc: ''
    };
    setIsAddReceiveBillOpen(true);
  };

  const handleOpenEditReceiveBill = (rb: ReceiveBill) => {
    const scope: 'export' | 'local' = rb.ledgerScope === 'local' ? 'local' : 'export';
    const norm = (s?: string) => (s || '').trim().toLowerCase();
    const matchedP = parties.find(p => p.id === rb.partyId || (rb.partyName && norm(p.name) === norm(rb.partyName)));
    const resolvedPartyId = matchedP ? matchedP.id : rb.partyId || '';
    const billDate = toPlainDateYMD(rb.date || rb.receiveDate) || getTodayKarachiDate();

    setEditingReceiveBillId(rb.id);
    setRcvSaveKind('bill');
    setRcvRandomAmount('');
    setRcvRandomDirection('credit');
    setRcvScope(scope);
    setRcvAdvanceLedgerAdj(null);
    setRcvEntryMode(rb.entryMode || (rb.items && rb.items.length > 0 ? 'automatic' : 'manual'));
    setRcvPartyId(resolvedPartyId);
    setRcvBillNo(rb.billNo || '');
    setRcvBillDate(billDate);
    setRcvOrderId(rb.orderId || '');
    setRcvOrderNo(rb.orderNo || '');
    if (rb.items && rb.items.length > 0) {
      setRcvItems(
        rb.items.map((it, idx) => ({
          id: it.id || `rcv-edit-${idx}-${Date.now()}`,
          article: it.article || '',
          size: it.size || '',
          qty: String(it.qty || ''),
          rate: String(it.rate || '')
        }))
      );
    } else {
      const pairs = Number(rb.totalPairs ?? rb.qty) || 0;
      const baseSub = rb.subTotal !== undefined ? Number(rb.subTotal) : rb.amount;
      const derivedRate = pairs > 0 ? Number((baseSub / pairs).toFixed(2)) : rb.rate || baseSub;
      setRcvItems([
        {
          id: `rcv-edit-0-${Date.now()}`,
          article: rb.description || rb.itemCategory || 'Gloves',
          size: '',
          qty: pairs > 0 ? String(pairs) : '1',
          rate: derivedRate > 0 ? String(derivedRate) : ''
        }
      ]);
    }
    setRcvAdjustments(
      (rb.adjustments || []).map((adj, idx) => ({
        id: adj.id || `rcv-adj-${idx}-${Date.now()}`,
        description: adj.description || '',
        amount: String(adj.amount || ''),
        sign: adj.sign === 'minus' ? 'minus' : 'plus'
      }))
    );
    setRcvMarkPaid(rb.status === 'paid');
    setRcvRateError('');
    setRcvDesc(rb.description || '');
    setRcvAttachments(rb.attachments ? [...rb.attachments] : []);
    lastAutoRcvSnapshotRef.current = {
      partyId: resolvedPartyId,
      orderId: rb.orderId || '',
      orderNo: rb.orderNo || '',
      billNo: rb.billNo || '',
      billDate,
      desc: rb.description || ''
    };
    setIsAddReceiveBillOpen(true);
  };

  const executeSaveReceiveBill = async (partyId: string, partyName: string) => {
    const matchedOrder = rcvOrderId ? orders.find(o => o.id === rcvOrderId) : undefined;
    const validItems = computedRcvTotals.rows
      .filter(r => r.qtyNum > 0 && r.rateNum > 0)
      .map(r => ({
        id: r.id,
        article: formatGloveItemName(r.article.trim() || (rcvScope === 'local' ? 'Local Gloves' : 'Export Gloves')),
        size: r.size.trim() || 'Standard',
        qty: r.qtyNum,
        rate: r.rateNum,
        amount: r.amount
      }));
    const cleanAdjustments: ExportBillAdjustment[] = computedRcvTotals.adjustmentsParsed
      .filter(a => a.description.trim() && a.amountNum > 0)
      .map(a => ({
        id: a.id,
        category: 'other' as ExportBillAdjustmentCategory,
        description: a.description.trim(),
        amount: a.amountNum,
        sign: a.sign
      }));

    if (validItems.length === 0 || computedRcvTotals.totalAmount <= 0) {
      setRcvRateError(
        validItems.length > 0 && computedRcvTotals.totalAmount <= 0
          ? 'Grand Total must be greater than 0.'
          : 'Rate is required.'
      );
      return;
    }

    await runWithReceiveBillLock(async () => {
      try {
        const billDate = toPlainDateYMD(rcvBillDate) || getTodayKarachiDate();
        const payload = {
          partyId: partyId || '',
          partyName: partyName || 'Unassigned',
          billNo: rcvBillNo.trim(),
          date: billDate,
          receiveDate: billDate,
          ledgerScope: rcvScope,
          orderId: matchedOrder?.id,
          orderNo: matchedOrder?.orderNo || (rcvOrderNo.trim() || undefined),
          entryMode: rcvEntryMode,
          items: validItems,
          adjustments: cleanAdjustments,
          subTotal: computedRcvTotals.subTotal,
          totalPairs: computedRcvTotals.totalPairs,
          amount: computedRcvTotals.totalAmount,
          markPaid: rcvMarkPaid,
          description: rcvDesc.trim() || undefined,
          attachments: rcvAttachments,
          advanceLedgerAdjustment:
            !editingReceiveBillId && rcvScope === 'local' && rcvAdvanceLedgerAdj && rcvAdvanceLedgerAdj.cutAmount > 0
              ? rcvAdvanceLedgerAdj
              : undefined
        };

        if (editingReceiveBillId) {
          const updated = await updateReceiveBill(editingReceiveBillId, payload);
          if (selectedReceiveBillDetail?.id === editingReceiveBillId) {
            setSelectedReceiveBillDetail(updated);
          }
        } else {
          await addReceiveBill({ ...payload, entryKind: 'bill' });
        }
        setEditingReceiveBillId(null);
        setRcvAdvanceLedgerAdj(null);
        setIsAddReceiveBillOpen(false);
      } catch (err: any) {
        showToast(err?.message || 'Could not save Receive Bill.', 'error');
      }
    });
  };

  const handleSubmitReceiveBill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingReceiveBill) return;
    if (rcvSaveKind === 'random_entry' && !editingReceiveBillId) {
      const party = rcvSelectedParty || rcvLegacyCutterFallback;
      if (!party) {
        showToast('Select a party for ledger entry.', 'error');
        return;
      }
      const amt = parseFloat(rcvRandomAmount) || 0;
      if (amt <= 0) {
        showToast('Enter a valid amount greater than 0.', 'error');
        return;
      }
      const dateStr = toPlainDateYMD(rcvBillDate) || getTodayKarachiDate();
      await runWithReceiveBillLock(async () => {
        try {
          if (rcvRandomDirection === 'debit') {
            await addExportDirectDebit({
              partyId: party.id,
              companyName: party.name,
              amount: amt,
              date: dateStr,
              billNo: rcvBillNo.trim() || undefined,
              ledgerScope: rcvScope,
              description: rcvDesc.trim() || 'You Gave',
              entryKind: 'random_entry'
            });
          } else {
            await addExportPayment({
              partyId: party.id,
              companyName: party.name,
              amount: amt,
              date: dateStr,
              billNo: rcvBillNo.trim() || undefined,
              ledgerScope: rcvScope,
              description: rcvDesc.trim() || 'You Got',
              entryKind: 'random_entry'
            });
          }
          setIsAddReceiveBillOpen(false);
        } catch (err: any) {
          showToast(err?.message || 'Could not save ledger entry.', 'error');
        }
      });
      return;
    }
    if (!rcvBillNo.trim()) {
      showToast('Enter Bill No.', 'error');
      return;
    }
    if (rcvOrderId && orderRcvBillAnalysis?.isUndeliveredOrder) {
      setRcvRateError('No delivery recorded for this order yet (Delivered: 0) — cannot generate bill');
      showToast('No delivery recorded for this order yet (Delivered: 0) — cannot generate bill', 'error');
      return;
    }
    if (orderRcvBillAnalysis && orderRcvBillAnalysis.rows.length > 0) {
      if (orderRcvBillAnalysis.totalRemainingQty <= 0 && computedRcvTotals.totalPairs > 0) {
        setRcvRateError('This Order is already fully billed — Remaining: 0 Pairs');
        return;
      }
      if (overRcvBaqayaCheck.hasError) {
        setRcvRateError(overRcvBaqayaCheck.message);
        return;
      }
    }
    if (orderRcvBillAnalysis?.isFullyBilled && computedRcvTotals.totalPairs <= 0) {
      setRcvRateError('This Order is already fully billed — Remaining: 0 Pairs');
      showToast('This Order is already fully billed — Remaining: 0 Pairs', 'error');
      return;
    }

    const activeRows = computedRcvTotals.rows.filter(r => r.qtyNum > 0);
    if (activeRows.length === 0 || computedRcvTotals.totalPairs <= 0) {
      showToast(
        orderRcvBillAnalysis?.isFullyBilled
          ? 'This Order is already fully billed — Remaining: 0 Pairs'
          : 'Add at least one item row with quantity greater than 0.',
        'error'
      );
      return;
    }
    if (activeRows.some(r => !r.article.trim())) {
      setRcvRateError('Article name is required.');
      return;
    }
    if (activeRows.some(r => !r.rate.trim() || r.rateNum <= 0)) {
      setRcvRateError('Rate is required.');
      return;
    }
    if (computedRcvTotals.adjustmentsParsed.some(a => a.amountNum > 0 && !a.description.trim())) {
      setRcvRateError('Enter description / detail for every + / - line.');
      return;
    }
    if (computedRcvTotals.totalAmount <= 0) {
      setRcvRateError('Grand Total must be greater than 0.');
      return;
    }
    setRcvRateError('');

    const targetPartyId = rcvSelectedParty?.id || rcvLegacyCutterFallback?.id || '';
    const targetPartyName = rcvSelectedParty?.name || rcvLegacyCutterFallback?.name || 'Unassigned';
    const scopeRcvBills = rcvScope === 'local' ? scopedLocalReceiveBills : scopedExportReceiveBills;
    const norm = (v?: string) => (v || '').trim().toLowerCase();
    const normSz = (v?: string) => (v || '').trim().replace(/^size\s+/i, '').toLowerCase() || 'standard';
    const targetDate = (toPlainDateYMD(rcvBillDate) || getTodayKarachiDate()).slice(0, 10);
    const targetOrdNo = norm(rcvOrderNo);

    let matchedDupRow: (typeof activeRows)[number] | undefined;
    if (!editingReceiveBillId) {
      matchedDupRow = activeRows.find(row => {
        const rowArt = norm(formatGloveItemName(row.article.trim()));
        const rowSz = normSz(row.size);
        return scopeRcvBills.some(b => {
          if ((b as any).isDeleted) return false;
          if ((b.date || b.receiveDate || '').slice(0, 10) !== targetDate) return false;
          if (targetPartyId && b.partyId && b.partyId !== targetPartyId) return false;
          if (!targetPartyId && norm(b.partyName) !== norm(targetPartyName)) return false;
          if (rcvOrderId && b.orderId && b.orderId !== rcvOrderId) return false;
          if (targetOrdNo && b.orderNo && norm(b.orderNo) !== targetOrdNo) return false;
          return (b.items || []).some(it =>
            norm(it.article) === rowArt &&
            normSz(it.size) === rowSz &&
            Math.abs((Number(it.qty) || 0) - row.qtyNum) < 0.01
          );
        });
      });
    }

    if (matchedDupRow) {
      setDuplicateConfirm({
        title: 'Duplicate Entry?',
        message: buildSameEntryMessage({
          date: targetDate,
          actor: targetPartyName,
          article: formatGloveItemName(matchedDupRow.article.trim()),
          size: matchedDupRow.size.trim() || 'Standard',
          qty: matchedDupRow.qtyNum,
          orderNo: rcvOrderNo.trim()
        }),
        onConfirm: async () => {
          setDuplicateConfirm(null);
          await executeSaveReceiveBill(targetPartyId, targetPartyName);
        }
      });
      return;
    }

    const dupBill = findDuplicateBillNo(rcvBillNo, scopeRcvBills, editingReceiveBillId || undefined);
    if (dupBill) {
      setDuplicateConfirm({
        title: 'Duplicate Entry?',
        message: `Bill No. ${rcvBillNo.trim()} already exists. Do you want to add it again?`,
        onConfirm: async () => {
          setDuplicateConfirm(null);
          await executeSaveReceiveBill(targetPartyId, targetPartyName);
        }
      });
      return;
    }

    await executeSaveReceiveBill(targetPartyId, targetPartyName);
  };

  const handleConfirmCancelBill = async () => {
    if (!billToCancel || isCancellingBill) return;
    await runWithCancelBillLock(async () => {
      try {
        const updated = await cancelExportBill(
          billToCancel.id,
          cancelBillReasonInput.trim() || 'Delivery Deleted by User - Delivered by Mistake'
        );
        if (selectedBillDetail?.id === updated.id) setSelectedBillDetail(updated);
        if (selectedLocalBillDetail?.id === updated.id) setSelectedLocalBillDetail(updated);
        if (previewBill?.id === updated.id) setPreviewBill(updated);
        setBillToCancel(null);
        setCancelBillReasonInput('Delivery Deleted by User - Delivered by Mistake');
      } catch (err: any) {
        showToast(err?.message || 'Could not cancel bill.', 'error');
      }
    });
  };

  const handleOpenLocalEntryModal = (kind: 'you_gave' | 'you_got') => {
    setLocalEntryBillNo('');
    setLocalEntryAmount('');
    setLocalEntryDesc('');
    setLocalEntryDate(getTodayKarachiDate());
    setLocalEntryModalKind(kind);
  };

  const handleSubmitLocalEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLocalParty || !localEntryModalKind || isSavingLocalEntry) return;
    const amt = parseFloat(localEntryAmount) || 0;
    if (amt <= 0) {
      showToast('Enter a valid amount greater than 0.', 'error');
      return;
    }
    const cleanDesc =
      localEntryDesc.trim() ||
      (localEntryModalKind === 'you_gave' ? 'You Gave' : 'You Got');
    await runWithLocalEntryLock(async () => {
      try {
        await addLocalLedgerEntry({
          partyId: selectedLocalParty.id,
          partyName: selectedLocalParty.name,
          entryKind: localEntryModalKind,
          billNo: localEntryBillNo.trim() || undefined,
          amount: amt,
          date: toPlainDateYMD(localEntryDate) || getTodayKarachiDate(),
          description: cleanDesc,
          entryKindMode: 'random_entry'
        });
        setLocalEntryModalKind(null);
      } catch (err: any) {
        showToast(err?.message || 'Could not save entry.', 'error');
      }
    });
  };

  const handleSendBillWhatsApp = (bill: ExportBill) => {
    const buyer = parties.find(p => p.id === bill.partyId);
    const seller = getExportSellerName(settings.factoryName);
    const isMat = bill.billCategory === 'material_receipt';
    const itemsSummary = (bill.items || [])
      .map((it, i) => `${i + 1}. ${isMat ? it.article : formatGloveItemName(it.article)}${it.size && it.size !== 'Standard' ? ` (${it.size})` : ''} — ${it.qty} x ${it.rate} = ${settings.currency} ${it.amount.toLocaleString()}`)
      .join('\n');
    const cleanDesc = isMat ? String(bill.description || '').trim() : formatGloveItemName(bill.description);
    const msg = `*${seller}*\nBill No: *${bill.billNo}*\nDate: ${formatDDMMYYYY(bill.date)}\nBill To: *${bill.companyName}*\n\n${itemsSummary ? itemsSummary + '\n\n' : ''}*Grand Total: ${settings.currency} ${bill.billAmount.toLocaleString()}*${cleanDesc ? `\nDetails: ${cleanDesc}` : ''}`;
    if (buyer?.phone) {
      openWhatsApp(buyer.phone, msg);
    } else {
      navigator.clipboard?.writeText(msg);
      showToast('Party phone not saved — Bill summary copied for WhatsApp');
    }
  };

  const triggerPrintLedger = (party: Party) => {
    setPrintDoc({ kind: 'ledger', party });
    window.setTimeout(() => {
      window.print();
    }, 100);
  };

  const triggerPrintBill = (bill: ExportBill) => {
    setPrintDoc({ kind: 'bill', bill });
    window.setTimeout(() => {
      window.print();
    }, 100);
  };

  const triggerPrintReceiveBill = (bill: ReceiveBill) => {
    setPrintDoc({ kind: 'receive_bill', bill });
    window.setTimeout(() => {
      window.print();
    }, 100);
  };

  const liveSelectedBillDetail = selectedBillDetail
    ? allUnifiedBills.find(b => b.id === selectedBillDetail.id) || selectedBillDetail
    : null;
  const liveSelectedLocalBillDetail = selectedLocalBillDetail
    ? allUnifiedBills.find(b => b.id === selectedLocalBillDetail.id) || selectedLocalBillDetail
    : null;
  const liveSelectedReceiveBillDetail = selectedReceiveBillDetail
    ? receiveBills.find(r => r.id === selectedReceiveBillDetail.id) || selectedReceiveBillDetail
    : null;
  const livePreviewBill = previewBill
    ? allUnifiedBills.find(b => b.id === previewBill.id) || previewBill
    : null;

  if (isAuthLoading && parties.length === 0 && partyTransactions.length === 0 && exportBills.length === 0) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm px-6 py-5 flex items-center gap-3">
          <Loader2 className="w-5 h-5 animate-spin text-blue-600" />
          <span className="text-sm font-black text-slate-800">Loading Ledger...</span>
        </div>
      </div>
    );
  }

  return (
    <>
      {/* Screen Container (hidden during print) */}
      <div className="no-print space-y-4 w-full min-w-0 overflow-x-clip">
        {/* =====================================================================
            HOME SCREEN: 2 CENTERED BIG CARDS ONLY (NO PARTY LIST ON FIRST SCREEN)
            ===================================================================== */}
        {ledgerMode === 'home' && (
          <div className="min-h-[70vh] flex flex-col items-center justify-center py-6 px-3.5 sm:px-4">
            <div className="text-center mb-8 space-y-2">
              <div className="inline-flex items-center gap-2 rounded-full bg-slate-100 border border-slate-200 px-3.5 py-1 text-xs font-bold text-slate-700">
                <BookOpen className="w-4 h-4 text-blue-600" />
                <span>Ledger Book</span>
              </div>
              <h2 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
                Choose Ledger Workspace
              </h2>
              <p className="text-xs sm:text-sm text-slate-500">
                Select Local, Export or Advance to continue
              </p>
            </div>

            {isAdminUser && duplicatePartyClusters.length > 0 && (
              <div className="w-full max-w-6xl mb-6 rounded-2xl border border-blue-300 bg-blue-50 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 text-xs text-blue-900">
                  <AlertTriangle className="w-4 h-4 text-blue-600 shrink-0" />
                  <span>
                    <strong>Duplicate Similar Parties Detected ({duplicatePartyClusters.length}):</strong> Some parties have nearly identical names (e.g. {duplicatePartyClusters[0].parties.map(p => p.name).join(' / ')}).
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsMergeDuplicatesModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-[14px] font-bold cursor-pointer"
                >
                  <GitMerge className="w-3.5 h-3.5" />
                  <span>Review & Merge Duplicates</span>
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 w-full max-w-6xl">
              {/* Card 1: LOCAL LEDGER (Direct Open — Show Balance on Home Card) */}
              <button
                type="button"
                onClick={handleOpenLocalLedger}
                className="group text-left bg-white hover:bg-blue-50/40 rounded-3xl border-2 border-slate-200 hover:border-blue-500 p-7 sm:p-8 shadow-sm hover:shadow-xl transition-all cursor-pointer flex flex-col justify-between gap-5"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="w-14 h-14 rounded-2xl bg-blue-100 text-blue-700 flex items-center justify-center group-hover:bg-blue-600 group-hover:text-white transition-colors">
                    <Building2 className="w-7 h-7" />
                  </div>
                </div>

                <div>
                  <h3 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight group-hover:text-blue-700 transition-colors">
                    LOCAL LEDGER
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-500 mt-1.5">
                    For Local Parties / Local Bills &bull; Leather Suppliers &bull; Cutter Makers
                  </p>
                </div>

                <div className="pt-4 border-t border-slate-100 space-y-2">
                  <div className="rounded-xl bg-slate-50 px-3.5 py-2.5 border border-slate-200/70 flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase text-slate-500">Net Balance</span>
                    <span className={`text-base font-black font-mono tabular-nums ${localNetBalance >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                      {formatCurrency(Math.abs(localNetBalance), settings.currency)}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div className="rounded-lg bg-emerald-50/70 border border-emerald-200/70 px-2.5 py-1.5">
                      <span className="text-emerald-700 font-bold block">You Will Get</span>
                      <span className="font-mono font-black text-emerald-800">{formatCurrency(localReceivable, settings.currency)}</span>
                    </div>
                    <div className="rounded-lg bg-rose-50/70 border border-rose-200/70 px-2.5 py-1.5">
                      <span className="text-rose-700 font-bold block">You Will Give</span>
                      <span className="font-mono font-black text-rose-800">{formatCurrency(localPayable, settings.currency)}</span>
                    </div>
                  </div>
                  <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 px-1 pt-0.5">
                    <span>LOCAL PARTIES</span>
                    <span className="font-mono text-slate-900">{localParties.length}</span>
                  </div>
                </div>
              </button>

              {/* Card 2: EXPORT LEDGER (Protected by Export Ledger Key — V49: Balance Line Completely Hidden Outside) */}
              <button
                type="button"
                onClick={handleOpenExportLedger}
                className="group text-left bg-white hover:bg-blue-50/50 rounded-3xl border-2 border-blue-200 hover:border-blue-600 p-7 sm:p-8 shadow-sm hover:shadow-xl transition-all cursor-pointer flex flex-col justify-between gap-6"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="w-14 h-14 rounded-2xl bg-blue-100 text-blue-700 flex items-center justify-center group-hover:bg-blue-600 group-hover:text-white transition-colors">
                    <Globe2 className="w-7 h-7" />
                  </div>
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-black uppercase tracking-wide">
                    <Lock className="w-3 h-3" />
                    <span>Key Locked</span>
                  </span>
                </div>

                <div>
                  <h3 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900 group-hover:text-blue-700 transition-colors">
                    EXPORT LEDGER
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-500 mt-1.5">
                    For Export Parties / Export Bills &bull; Confidential Buyer Accounts
                  </p>
                </div>

                <div className="pt-4 border-t border-slate-100">
                  <div className="rounded-xl bg-slate-50 px-3.5 py-2.5 border border-slate-200/70 flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase text-slate-500">Export Parties</span>
                    <span className="text-base font-black font-mono text-slate-900">
                      {exportParties.length}
                    </span>
                  </div>
                </div>
              </button>

              {/* Card 3: ADVANCE LEDGER (Blue Theme — Show Balance on Home Card) */}
              <button
                type="button"
                onClick={handleOpenAdvanceLedger}
                className="group text-left bg-white hover:bg-blue-50/40 rounded-3xl border-2 border-blue-200 hover:border-blue-600 p-7 sm:p-8 shadow-sm hover:shadow-xl transition-all cursor-pointer flex flex-col justify-between gap-5"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="w-14 h-14 rounded-2xl bg-blue-100 text-blue-700 flex items-center justify-center group-hover:bg-blue-600 group-hover:text-white transition-colors">
                    <Coins className="w-7 h-7" />
                  </div>
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-blue-50 border border-blue-200 text-blue-800 text-[10px] font-black uppercase tracking-wide">
                    Live Advance
                  </span>
                </div>

                <div>
                  <h3 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900 group-hover:text-blue-700 transition-colors">
                    ADVANCE LEDGER
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-500 mt-1.5">
                    For Labour Advance / Party Advance - Cutter / Maker / Leather Supplier / Any Party
                  </p>
                </div>

                <div className="pt-4 border-t border-slate-100 space-y-2">
                  <div className="rounded-xl bg-blue-50/60 px-3.5 py-2.5 border border-blue-200/70 flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase text-blue-800">Advance Balance</span>
                    <span className="text-base font-black font-mono tabular-nums text-blue-800">
                      {formatCurrency(Math.abs(advanceWorkspaceStats.totalBalance), settings.currency)}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div className="rounded-lg bg-slate-50 border border-slate-200/70 px-2.5 py-1.5">
                      <span className="text-slate-500 font-bold block">Total Given</span>
                      <span className="font-mono font-black text-slate-900">{formatCurrency(advanceWorkspaceStats.totalGiven, settings.currency)}</span>
                    </div>
                    <div className="rounded-lg bg-emerald-50/70 border border-emerald-200/70 px-2.5 py-1.5">
                      <span className="text-emerald-700 font-bold block">Recovered</span>
                      <span className="font-mono font-black text-emerald-800">{formatCurrency(advanceWorkspaceStats.totalRecovered, settings.currency)}</span>
                    </div>
                  </div>
                  <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 px-1 pt-0.5">
                    <span>ADVANCE PARTIES</span>
                    <span className="font-mono text-slate-900">{advanceWorkspaceStats.totalParties}</span>
                  </div>
                </div>
              </button>
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={handleOpenAllPartiesDirectory}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-black shadow-md transition cursor-pointer"
              >
                <Users className="w-4 h-4 text-emerald-400" />
                <span>All Parties List ({allPartiesDirectoryRows.length})</span>
              </button>
            </div>

            <p className="mt-4 text-xs font-bold uppercase tracking-widest text-slate-400">
              Select Local, Export, Advance or All Parties List to continue
            </p>
          </div>
        )}

        {ledgerMode === 'all_parties' && (
          <AllPartiesDirectoryView
            rows={allPartiesDirectoryRows}
            currency={settings.currency}
            companyName={settings.factoryName}
            onBack={() => setLedgerMode('home')}
            onOpenParty={row => {
              if (row.scope === 'local') {
                setReturnToAllPartiesAfterDetail(true);
                setLedgerMode('local');
                setLocalMainTab('party');
                setSelectedLocalPartyId(row.id);
                setIsLocalListFullScreen(false);
              } else if (row.scope === 'export') {
                if (!isExportUnlocked) {
                  setPendingAllPartiesExportId(row.id);
                  setExportLockKeyInput('');
                  setShowExportLockKey(false);
                  setExportLockError('');
                  setIsExportLockModalOpen(true);
                  return;
                }
                setReturnToAllPartiesAfterDetail(true);
                setLedgerMode('export');
                setExportTab('party');
                setSelectedExportPartyId(row.id);
                setIsExportListFullScreen(false);
                setExportView('party_khata');
              } else {
                setReturnToAllPartiesAfterDetail(true);
                setSelectedAdvancePartyId(row.id);
                setLedgerMode('advance');
              }
            }}
          />
        )}

        {ledgerMode === 'advance' && (
          <AdvanceLedgerView
            onBackHome={() => {
              setSelectedAdvancePartyId(null);
              setReturnToAllPartiesAfterDetail(false);
              setLedgerMode('home');
            }}
            onSwitchLocal={handleOpenLocalLedger}
            onSwitchExport={handleOpenExportLedger}
            onSwitchAllParties={() => {
              setSelectedAdvancePartyId(null);
              setReturnToAllPartiesAfterDetail(false);
              setLedgerMode('all_parties');
            }}
            initialPartyId={selectedAdvancePartyId}
            onBackToAllList={
              returnToAllPartiesAfterDetail
                ? () => {
                    setSelectedAdvancePartyId(null);
                    setReturnToAllPartiesAfterDetail(false);
                    setLedgerMode('all_parties');
                  }
                : undefined
            }
          />
        )}

        {/* =====================================================================
            LOCAL LEDGER VIEW (100% Unified Design with Export Ledger)
            ===================================================================== */}
        {ledgerMode === 'local' && (
          <div className="space-y-2.5 w-full min-w-0">
            {/* V48 Row 1: Clean Workspace Bar (No All Parties, No Parties/All Bills) */}
            {!(localMainTab === 'party' && isLocalListFullScreen) && (
            <div className="space-y-2.5 w-full min-w-0">
              <DragScrollDiv className="bg-white rounded-none sm:rounded-xl border-b sm:border border-slate-200 px-2.5 sm:px-3 py-2 shadow-2xs flex flex-nowrap items-center justify-between gap-2 w-full min-w-0 overflow-x-auto">
                <div className="flex flex-nowrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedLocalPartyId(null);
                      setIsLocalListFullScreen(false);
                      setShowLocalPanelEntries(false);
                      setLedgerMode('home');
                    }}
                    title="Ledger Workspace Home"
                    aria-label="Ledger Workspace Home"
                    className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-slate-50 border border-slate-200 text-slate-700 hover:bg-blue-50 hover:text-blue-700 transition cursor-pointer shrink-0"
                  >
                    <Home className="w-4 h-4 shrink-0" />
                  </button>
                  <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5 gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={handleOpenLocalLedger}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-blue-600 text-white text-[13px] sm:text-[14px] font-bold shadow-xs cursor-pointer whitespace-nowrap"
                    >
                      <Building2 className="w-3.5 h-3.5" />
                      <span>Local</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleOpenExportLedger}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-slate-600 hover:text-slate-900 hover:bg-white text-[13px] sm:text-[14px] font-bold transition cursor-pointer whitespace-nowrap"
                    >
                      <Globe2 className="w-3.5 h-3.5" />
                      <span>Export</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleOpenAdvanceLedger}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-blue-700 hover:text-blue-900 hover:bg-white text-[13px] sm:text-[14px] font-bold transition cursor-pointer whitespace-nowrap"
                    >
                      <Coins className="w-3.5 h-3.5" />
                      <span>Advance</span>
                    </button>
                  </div>
                </div>

                <div className="hidden lg:flex flex-nowrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleOpenAddExportBill(selectedLocalParty?.id, false, 'local')}
                    title="New Bill"
                    aria-label="New Bill"
                    className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg text-[13px] font-bold bg-blue-600 hover:bg-blue-700 text-white transition cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <FileText className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenAddExportPayment(selectedLocalParty?.id, undefined, 'local')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[13px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white transition cursor-pointer whitespace-nowrap"
                  >
                    <ArrowDownLeft className="w-3.5 h-3.5" />
                    <span>Payment</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenAddReceiveBill('local', selectedLocalParty?.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[13px] font-bold bg-indigo-600 hover:bg-indigo-700 text-white transition cursor-pointer whitespace-nowrap"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>Receive Bill</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setReportPromptScope('local')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[13px] font-bold bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 transition cursor-pointer whitespace-nowrap"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>View Report</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPdfPromptScope('local')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[13px] font-bold bg-white hover:bg-blue-50 text-blue-800 border border-blue-300 transition cursor-pointer whitespace-nowrap"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>PDF</span>
                  </button>
                </div>
              </DragScrollDiv>

              {/* V48 Row 2: Separated Large [ PARTIES ] [ BILLS ] Switch Bar */}
              <div className="px-2.5 sm:px-0">
                <div className="grid grid-cols-2 gap-2.5 bg-white rounded-xl border border-slate-200 p-1.5 shadow-2xs">
                  <button
                    type="button"
                    onClick={() => {
                      setLocalMainTab('party');
                      setSelectedLocalPartyId(null);
                    }}
                    className={`py-2.5 px-3 rounded-lg text-xs sm:text-sm font-black tracking-wide uppercase transition cursor-pointer flex items-center justify-center gap-1.5 ${
                      localMainTab === 'party'
                        ? 'bg-blue-700 text-white shadow-xs'
                        : 'bg-blue-50 text-blue-800 border border-blue-200 hover:bg-blue-100'
                    }`}
                  >
                    <span>PARTIES ({localParties.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLocalBillFilterPartyId('all');
                      setSelectedLocalPartyId(null);
                      setLocalMainTab('bill');
                    }}
                    className={`py-2.5 px-3 rounded-lg text-xs sm:text-sm font-black tracking-wide uppercase transition cursor-pointer flex items-center justify-center gap-1.5 ${
                      localMainTab === 'bill'
                        ? 'bg-blue-700 text-white shadow-xs'
                        : 'bg-blue-50 text-blue-800 border border-blue-200 hover:bg-blue-100'
                    }`}
                  >
                    <FileText className="w-4 h-4" />
                    <span>BILLS ({unifiedLocalBills.length})</span>
                  </button>
                </div>
              </div>
            </div>
            )}

            {/* V34 WHITE APP SHELL FOR LOCAL PARTIES: MOBILE FULL-SCREEN TRANSITION, DESKTOP SPLIT */}
            {localMainTab === 'party' && (() => {
              const activeLocalCatName = isLocalCombineActive
                ? 'Parties'
                : activeTab === 'all'
                  ? 'Parties'
                  : localCategoryOptions.find(c => c.key === activeTab)?.name || 'Parties';

              return (
              <div className="flex flex-col lg:flex-row gap-3 items-stretch w-full min-w-0">
                {/* LEFT SIDE (Split View on Desktop, Full-Height White App Shell on Mobile): PARTIES LIST */}
                <div className={`bg-white rounded-none sm:rounded-2xl border-0 sm:border border-slate-200 shadow-xs overflow-hidden flex-col w-full min-w-0 ${
                  selectedLocalParty && !isLocalListFullScreen ? 'hidden lg:flex lg:w-[38%] lg:shrink-0' : 'flex lg:flex-1'
                } ${
                  isLocalListFullScreen
                    ? 'h-[calc(100dvh-7.25rem)] md:h-[calc(100dvh-2rem)] lg:h-[calc(100dvh-2.5rem)]'
                    : 'h-[calc(100dvh-13.5rem)] md:h-[calc(100dvh-11.5rem)] lg:h-[calc(100dvh-9.5rem)]'
                }`}>
                  {/* 1. Compact Blue App Header: [ < ] Party + Local Pill + Quick Actions */}
                  <div className="bg-blue-700 text-white px-3.5 py-3 shrink-0 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          if (isLocalListFullScreen) {
                            setIsLocalListFullScreen(false);
                          } else {
                            setSelectedLocalPartyId(null);
                            setShowLocalPanelEntries(false);
                            setLedgerMode('home');
                          }
                        }}
                        className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer shrink-0 transition"
                        title={isLocalListFullScreen ? 'Back to Split View' : 'Back to Ledger Home'}
                        aria-label={isLocalListFullScreen ? 'Back to Split View' : 'Back to Ledger Home'}
                      >
                        <ArrowLeft className="w-5 h-5" />
                      </button>
                      <div className="flex items-center gap-2 min-w-0">
                        <h3 className="text-[18px] font-bold tracking-tight truncate">
                          Party
                        </h3>
                        <span className="px-2 py-0.5 rounded-full bg-white/20 text-[11px] font-bold text-white whitespace-nowrap">
                          Local
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setLocalBillFilterPartyId('all');
                          setSelectedLocalPartyId(null);
                          setIsLocalListFullScreen(false);
                          setLocalMainTab('bill');
                        }}
                        title="Old Bills List"
                        aria-label="Bill"
                        className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 text-white text-[12px] font-black tracking-wide cursor-pointer whitespace-nowrap transition"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>BILL</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenAddLocal(customCatById.get(activeTab)?.id)}
                        title="New Party"
                        aria-label="New Party"
                        className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-white text-blue-800 hover:bg-blue-50 text-[12px] font-black tracking-wide cursor-pointer whitespace-nowrap shadow-xs transition"
                      >
                        <Plus className="w-3.5 h-3.5 stroke-[2.75]" />
                        <span>PARTY</span>
                      </button>
                      {!isLocalListFullScreen && (
                        <button
                          type="button"
                          onClick={() => setIsLocalListFullScreen(true)}
                          title="Expand List"
                          aria-label="Expand List"
                          className="hidden lg:inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/20 hover:bg-white/30 border border-white/35 text-white cursor-pointer shrink-0 transition"
                        >
                          <Maximize2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* 2. Clean White Category Tabs Strip: Customers / Suppliers / Makers / All + Custom */}
                  <div
                    onScroll={() => {
                      if (categoryActionMenu) setCategoryActionMenu(null);
                    }}
                    className="bg-white border-b border-slate-200 px-2.5 flex items-center gap-1 overflow-x-auto no-scrollbar shrink-0"
                  >
                    {localCategoryOptions.map(cat => {
                      const isActive = !isLocalCombineActive && activeTab === cat.key;
                      return (
                        <div
                          key={cat.key}
                          onPointerDown={e => startCatLongPress('local', cat.key, e.currentTarget)}
                          onPointerUp={clearCatLongPress}
                          onPointerLeave={clearCatLongPress}
                          onPointerCancel={clearCatLongPress}
                          className={`group relative inline-flex items-center gap-0.5 px-2.5 py-2.5 text-[13px] font-bold transition shrink-0 border-b-[3px] ${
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
                              setLocalCombinedCategoryKeys(null);
                              setActiveTab(cat.key);
                            }}
                            className="inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                          >
                            <span>{cat.name}</span>
                            <span className={`text-[11px] font-mono ${isActive ? 'text-blue-700' : 'text-slate-400'}`}>
                              ({cat.count})
                            </span>
                          </button>
                          <button
                            type="button"
                            onPointerDown={e => e.stopPropagation()}
                            onClick={e => {
                              e.stopPropagation();
                              openCategoryActionMenu('local', cat.key, e.currentTarget);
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
                        setLocalCombinedCategoryKeys(null);
                        setActiveTab('all');
                      }}
                      className={`px-3 py-2.5 text-[13px] font-bold transition cursor-pointer whitespace-nowrap shrink-0 border-b-[3px] ${
                        !isLocalCombineActive && activeTab === 'all'
                          ? 'border-blue-700 text-blue-700 bg-blue-50/35 font-black'
                          : 'border-transparent text-slate-600 hover:text-blue-700 hover:bg-slate-50'
                      }`}
                    >
                      All ({localCategoryStats.counts.all})
                    </button>

                    <button
                      type="button"
                      onClick={() => handleOpenAddCustomCategory('local')}
                      title="Add Category"
                      aria-label="Add Category"
                      className="inline-flex items-center justify-center w-7 h-7 ml-1 rounded-lg bg-slate-100 hover:bg-blue-50 text-blue-700 cursor-pointer shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setCombinedEntriesScope('local')}
                      title="Combine Entries"
                      className={`inline-flex items-center gap-1 px-2 py-1 ml-1 rounded-lg text-[11px] font-bold cursor-pointer whitespace-nowrap shrink-0 transition border ${
                        isLocalCombineActive
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white hover:bg-blue-50 border-slate-200 text-blue-700'
                      }`}
                    >
                      <Layers className="w-3 h-3" />
                      <span>Combine</span>
                    </button>
                  </div>

                  {/* 3. Hide Balance + 2 Summary Amount Boxes (You will give Red + You will get Green) */}
                  <div className="bg-white px-3.5 py-2.5 border-b border-slate-200 space-y-2 shrink-0">
                    {isAdminUser && duplicatePartyClusters.length > 0 && (
                      <div className="rounded-lg border border-blue-300 bg-blue-50 px-2.5 py-1.5 flex items-center justify-between gap-2 text-xs text-blue-900">
                        <div className="flex items-center gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                          <span><strong>{duplicatePartyClusters.length}</strong> duplicate parties</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setIsMergeDuplicatesModalOpen(true)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
                        >
                          <GitMerge className="w-3 h-3" />
                          <span>Merge</span>
                        </button>
                      </div>
                    )}

                    {isLocalCombineActive && (
                      <div className="rounded-lg bg-blue-50 border border-blue-200 px-2.5 py-1 flex items-center justify-between gap-2 text-xs">
                        <span className="font-bold text-blue-700 truncate">
                          Combined: {localCombinedNames.join(' + ')} ({localCompanyRows.length})
                        </span>
                        <button
                          type="button"
                          onClick={() => setLocalCombinedCategoryKeys(null)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white hover:bg-rose-50 text-xs font-bold text-blue-800 hover:text-rose-700 cursor-pointer shrink-0"
                        >
                          <X className="w-3 h-3" />
                          <span>Clear</span>
                        </button>
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setHideBalances(v => !v)}
                        className="inline-flex items-center gap-1.5 text-[12.5px] font-bold text-slate-600 hover:text-blue-700 cursor-pointer"
                      >
                        {hideBalances ? (
                          <Eye className="w-4 h-4 text-blue-600" />
                        ) : (
                          <EyeOff className="w-4 h-4 text-slate-500" />
                        )}
                        <span>{hideBalances ? 'Show Balance' : 'Hide Balance'}</span>
                      </button>

                      <span className="text-[11.5px] font-bold text-slate-500">
                        {localCompanyRows.length} {activeLocalCatName}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div className="rounded-xl border border-red-200 bg-red-50/45 px-3 py-2 min-w-0">
                        <span className="text-[11px] font-bold text-slate-600 block">You will give</span>
                        <span className="text-[16px] sm:text-[17px] font-black font-mono tabular-nums text-[#DC2626] block truncate mt-0.5">
                          {hideBalances ? '•••••' : formatCurrency(localCategoryStats.totalWillGive, settings.currency)}
                        </span>
                      </div>
                      <div className="rounded-xl border border-green-200 bg-green-50/45 px-3 py-2 min-w-0">
                        <span className="text-[11px] font-bold text-slate-600 block">You will get</span>
                        <span className="text-[16px] sm:text-[17px] font-black font-mono tabular-nums text-[#16A34A] block truncate mt-0.5">
                          {hideBalances ? '•••••' : formatCurrency(localCategoryStats.totalWillGet, settings.currency)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* 4. Search Bar (N Customers/Parties) + Filter + View Report + PDF */}
                  <div className="bg-white px-3.5 py-2.5 border-b border-slate-200 shrink-0">
                    <div className="flex items-center gap-2">
                      <div className="relative flex-1 min-w-0">
                        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          placeholder={`Search ${localCompanyRows.length} ${activeLocalCatName}...`}
                          value={search}
                          onChange={e => setSearch(e.target.value)}
                          className="w-full pl-9 pr-7 py-2 text-[13.5px] rounded-xl border border-slate-300 bg-slate-50/70 focus:bg-white focus:border-blue-600 focus:outline-none"
                        />
                        {search && (
                          <button
                            type="button"
                            onClick={() => setSearch('')}
                            aria-label="Clear search"
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      <div className="relative shrink-0">
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            setOpenBalanceFilterMenu(prev => (prev === 'local' ? null : 'local'));
                          }}
                          title="Filter Parties"
                          aria-label="Filter Parties"
                          className={`inline-flex items-center justify-center gap-1 h-9 px-2.5 rounded-xl border text-[12px] font-bold cursor-pointer transition ${
                            localBalanceFilter !== 'all'
                              ? 'bg-blue-700 text-white border-blue-700'
                              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">Filter</span>
                        </button>
                        {openBalanceFilterMenu === 'local' && (
                          <div
                            onClick={e => e.stopPropagation()}
                            className="absolute right-0 top-full mt-1.5 w-44 rounded-xl border border-slate-200 bg-white shadow-xl py-1 z-40"
                          >
                            {(
                              [
                                { key: 'all', label: 'All Parties' },
                                { key: 'get', label: 'You Will Get' },
                                { key: 'give', label: 'You Will Give' },
                                { key: 'settled', label: 'Settled (0)' }
                              ] as const
                            ).map(opt => (
                              <button
                                key={opt.key}
                                type="button"
                                onClick={() => {
                                  setLocalBalanceFilter(opt.key);
                                  setOpenBalanceFilterMenu(null);
                                }}
                                className={`w-full px-3 py-2 text-left text-xs font-bold cursor-pointer flex items-center justify-between ${
                                  localBalanceFilter === opt.key
                                    ? 'bg-blue-50 text-blue-700'
                                    : 'text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                <span>{opt.label}</span>
                                {localBalanceFilter === opt.key && <CheckCircle2 className="w-3.5 h-3.5 text-blue-700" />}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => setReportPromptScope('local')}
                        title="View Report (With / Without Zero)"
                        aria-label="View Report"
                        className="inline-flex items-center justify-center gap-1 h-9 px-2.5 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-800 text-[12px] font-extrabold cursor-pointer shrink-0 transition"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Report</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setPdfPromptScope('local')}
                        title="Download PDF (With / Without Zero)"
                        aria-label="PDF"
                        className="inline-flex items-center justify-center gap-1 h-9 px-2.5 rounded-xl border border-blue-300 bg-white hover:bg-blue-50 text-blue-800 text-[12px] font-extrabold cursor-pointer shrink-0 transition"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>PDF</span>
                      </button>
                    </div>
                  </div>

                  {localCompanyRows.length > 0 && (() => {
                    const allIds = localCompanyRows.map(r => r.party.id);
                    const activeSelected = selectedLocalPartyIds.filter(id => allIds.includes(id));
                    return activeSelected.length > 0 ? (
                      <div className="px-4 py-1.5 border-b border-slate-200 bg-white shrink-0">
                        <BulkDeleteBar
                          selectedCount={activeSelected.length}
                          totalCount={allIds.length}
                          itemLabel="parties"
                          onToggleSelectAll={() =>
                            setSelectedLocalPartyIds(
                              activeSelected.length === allIds.length && allIds.length > 0 ? [] : allIds
                            )
                          }
                          onClearSelection={() => setSelectedLocalPartyIds([])}
                          onDeleteSelected={() => setIsBulkLocalPartyDeleteOpen(true)}
                        />
                      </div>
                    ) : null;
                  })()}

                  {/* 5. Scrollable Party List ONLY (No DragScrollDiv, locked horizontal axis) */}
                  <div
                    onScroll={() => {
                      if (partyActionMenu) setPartyActionMenu(null);
                    }}
                    className="flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y bg-white"
                  >
                    {localCompanyRows.length === 0 ? (() => {
                      const activeCustomCat = customCatById.get(activeTab);
                      return (
                        <div className="py-14 px-4 text-center text-slate-400 text-[14px]">
                          <Building2 className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                          <p>No parties found in this section.</p>
                          <button
                            type="button"
                            onClick={e => {
                              e.stopPropagation();
                              handleOpenAddLocal(activeCustomCat?.id);
                            }}
                            title={activeCustomCat ? `New ${activeCustomCat.name} Party` : 'New Party'}
                            aria-label={activeCustomCat ? `New ${activeCustomCat.name} Party` : 'New Party'}
                            className="mt-3 inline-flex items-center justify-center w-10 h-10 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 cursor-pointer"
                          >
                            <Plus className="w-4 h-4" />
                          </button>
                        </div>
                      );
                    })() : (
                      <div className="divide-y divide-slate-100">
                        {localCompanyRows.map(row => {
                          const { party, balanceDue } = row;
                          const rowColor = getBalanceColor(balanceDue);
                          const isSelectedRow = selectedLocalParty?.id === party.id;
                          const lastActLabel = formatKhataDateTime(row.lastActivityDate, row.lastActivityTs);
                          const openPartyDetail = () => {
                            setSelectedLocalPartyId(party.id);
                            setLocalPartySubTab('entries');
                            setShowLocalPanelEntries(true);
                            setIsLocalListFullScreen(false);
                            setLocalPartyKhataSearch('');
                            setMobileLocalSearchOpen(false);
                            setLocalPartyDateFrom('');
                            setLocalPartyDateTo('');
                            setIsLocalDateFilterOpen(false);
                          };

                          return (
                            <div
                              key={party.id}
                              onClick={openPartyDetail}
                              className={`px-4 py-3.5 transition cursor-pointer flex items-center justify-between gap-3 ${
                                isSelectedRow
                                  ? 'bg-blue-50/90 ring-1 ring-inset ring-blue-300'
                                  : 'bg-white hover:bg-blue-50/40 active:bg-blue-50'
                              }`}
                            >
                              <div className="flex items-center gap-3 min-w-0 flex-1">
                                <input
                                  type="checkbox"
                                  checked={selectedLocalPartyIds.includes(party.id)}
                                  onChange={e => {
                                    e.stopPropagation();
                                    setSelectedLocalPartyIds(prev =>
                                      prev.includes(party.id) ? prev.filter(id => id !== party.id) : [...prev, party.id]
                                    );
                                  }}
                                  onClick={e => e.stopPropagation()}
                                  className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer shrink-0"
                                  aria-label={`Select party ${party.name}`}
                                />
                                <div className="w-11 h-11 rounded-full border bg-blue-50 text-blue-700 border-blue-200 flex items-center justify-center text-[14px] font-black shrink-0">
                                  {getMonogram(party.name)}
                                </div>
                                <div className="min-w-0 flex-1">
                                  <div className="font-bold text-[15.5px] sm:text-[16px] text-slate-900 truncate leading-snug">
                                    {party.name}
                                  </div>
                                  <div className="text-[12px] font-medium text-slate-500 truncate mt-0.5">
                                    {lastActLabel || row.categoryLabel}
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                <div className="text-right whitespace-nowrap">
                                  <div className={`font-mono font-black text-[15.5px] sm:text-[16px] tabular-nums ${rowColor.textClass}`}>
                                    {hideBalances ? '•••••' : formatCurrency(Math.abs(balanceDue), settings.currency)}
                                  </div>
                                  <div className={`text-[12px] font-bold mt-0.5 ${rowColor.textClass}`}>
                                    {rowColor.shortHint}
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
                                        prev?.party.id === party.id && prev.scope === 'local'
                                          ? null
                                          : { party, scope: 'local', top, left }
                                      );
                                    }}
                                    title="Party Actions"
                                    aria-label={`Actions for ${party.name}`}
                                    className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 cursor-pointer"
                                  >
                                    <MoreVertical className="w-4 h-4" />
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                </div>

                {/* RIGHT SIDE (62% Expand on Desktop, V38 White-App Full-Screen on Mobile): LOCAL PARTY DETAIL */}
                {selectedLocalParty && !isLocalListFullScreen && (() => {
                  const filteredLocalRows = selectedLocalLedgerRows.filter(row => {
                    if (localPartyKhataSearch.trim()) {
                      const q = localPartyKhataSearch.trim().toLowerCase();
                      return (
                        row.description.toLowerCase().includes(q) ||
                        row.billNo.toLowerCase().includes(q) ||
                        row.date.toLowerCase().includes(q)
                      );
                    }
                    return true;
                  });
                  const localBal = getLiveBal(selectedLocalParty);
                  const balColor = getBalanceColor(localBal);
                  const localTotals = selectedLocalLedgerRows.reduce(
                    (acc, r) => {
                      if (!r.isCancelled) {
                        acc.gave += Number(r.youGave) || 0;
                        acc.got += Number(r.youGot) || 0;
                      }
                      return acc;
                    },
                    { gave: 0, got: 0 }
                  );

                  const handleBackFromLocalParty = () => {
                    setMobileLocalSearchOpen(false);
                    setIsLocalDetailFullScreen(false);
                    if (returnToAllPartiesAfterDetail) {
                      setReturnToAllPartiesAfterDetail(false);
                      setSelectedLocalPartyId(null);
                      setLedgerMode('all_parties');
                    } else {
                      setSelectedLocalPartyId(null);
                    }
                  };

                  return (
                    <>
                      {/* MOBILE ONLY (V38): Full-Screen White-App Party Detail */}
                      <div className={isLocalDetailFullScreen ? 'hidden' : 'lg:hidden fixed inset-0 z-[45] bg-white flex flex-col overflow-hidden'}>
                        {/* 1. Top Blue Header: [ < ] + Centered Bold Party Name + [ Expand ] [ BILL ] [ + PARTY ] */}
                        <div className="px-3 py-2.5 bg-blue-700 text-white grid grid-cols-[auto_1fr_auto] items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={handleBackFromLocalParty}
                            className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer shrink-0"
                            title="Back"
                            aria-label="Back"
                          >
                            <ArrowLeft className="w-5 h-5" />
                          </button>
                          <h2 className="text-[16px] font-black text-white text-center truncate px-1">
                            {selectedLocalParty.name}
                          </h2>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => setIsLocalDetailFullScreen(true)}
                              title="Full Screen Ledger"
                              aria-label="Full Screen Ledger"
                              className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 text-white cursor-pointer"
                            >
                              <Maximize2 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setLocalBillFilterPartyId('all');
                                setSelectedLocalPartyId(null);
                                setIsLocalListFullScreen(false);
                                setIsLocalDetailFullScreen(false);
                                setLocalMainTab('bill');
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
                              onClick={() => handleOpenAddLocal(customCatById.get(activeTab)?.id)}
                              title="New Party"
                              aria-label="New Party"
                              className="h-8 px-2 rounded-lg bg-white text-blue-800 hover:bg-blue-50 inline-flex items-center gap-1 text-[11px] font-black cursor-pointer whitespace-nowrap shadow-xs"
                            >
                              <Plus className="w-3.5 h-3.5 stroke-[2.75]" />
                              <span>PARTY</span>
                            </button>
                          </div>
                        </div>

                        {/* 2. Prominent Centered Total Balance + YOU WILL GET / YOU WILL GIVE */}
                        <div className="bg-white px-4 py-3 border-b border-slate-200 flex flex-col items-center justify-center text-center shrink-0">
                          <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-500">
                            TOTAL BALANCE
                          </span>
                          <span className={`text-[24px] font-black font-mono tabular-nums leading-tight mt-0.5 ${balColor.textClass}`}>
                            {formatCurrency(Math.abs(localBal), settings.currency)}
                          </span>
                          <span className={`text-[11px] font-black uppercase tracking-wide mt-0.5 ${balColor.textClass}`}>
                            {localBal > 0 ? 'YOU WILL GET' : localBal < 0 ? 'YOU WILL GIVE' : 'SETTLED'}
                          </span>
                        </div>

                        {/* 3. 5 Action Options in 1 Line: Report | PDF | Reminder | SMS | Search */}
                        <div className="grid grid-cols-5 bg-white border-b border-slate-200 shrink-0">
                          <button
                            type="button"
                            onClick={() => setFullScreenPartyScope('local')}
                            className="py-2.5 px-1 flex flex-col items-center justify-center gap-1 text-blue-700 hover:bg-blue-50/60 active:bg-blue-50 cursor-pointer border-r border-slate-100"
                          >
                            <Eye className="w-4 h-4" />
                            <span className="text-[11px] font-bold text-slate-700">Report</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              downloadExportPartyKhataPdf({
                                party: selectedLocalParty,
                                rows: selectedLocalLedgerRows,
                                liveBalance: localBal,
                                ledgerLabel: 'LOCAL LEDGER',
                                settings
                              });
                              showToast(`Opened ${selectedLocalParty.name} PDF`);
                            }}
                            className="py-2.5 px-1 flex flex-col items-center justify-center gap-1 text-blue-700 hover:bg-blue-50/60 active:bg-blue-50 cursor-pointer border-r border-slate-100"
                          >
                            <FileText className="w-4 h-4" />
                            <span className="text-[11px] font-bold text-slate-700">PDF</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenReminderModal(selectedLocalParty)}
                            className="py-2.5 px-1 flex flex-col items-center justify-center gap-1 text-blue-700 hover:bg-blue-50/60 active:bg-blue-50 cursor-pointer border-r border-slate-100"
                          >
                            <Bell className="w-4 h-4" />
                            <span className="text-[11px] font-bold text-slate-700">Reminder</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenSmsModal(selectedLocalParty)}
                            className="py-2.5 px-1 flex flex-col items-center justify-center gap-1 text-blue-700 hover:bg-blue-50/60 active:bg-blue-50 cursor-pointer border-r border-slate-100"
                          >
                            <MessageCircle className="w-4 h-4" />
                            <span className="text-[11px] font-bold text-slate-700">SMS</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setMobileLocalSearchOpen(v => !v)}
                            className={`py-2.5 px-1 flex flex-col items-center justify-center gap-1 cursor-pointer transition ${
                              mobileLocalSearchOpen || localPartyKhataSearch.trim()
                                ? 'bg-blue-50 text-blue-800'
                                : 'text-blue-700 hover:bg-blue-50/60'
                            }`}
                          >
                            <Search className="w-4 h-4" />
                            <span className="text-[11px] font-bold text-slate-700">Search</span>
                          </button>
                        </div>

                        {/* Sub-Tabs: Entries (M) | ALL BILLS (N) | + Create Bill */}
                        <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-200 flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => setLocalPartySubTab('entries')}
                            className={`flex-1 py-1.5 rounded-lg text-xs font-black transition cursor-pointer ${
                              localPartySubTab === 'entries'
                                ? 'bg-blue-700 text-white shadow-2xs'
                                : 'bg-white text-slate-600 border border-slate-200'
                            }`}
                          >
                            Entries ({filteredLocalRows.length})
                          </button>
                          <button
                            type="button"
                            onClick={() => setLocalPartySubTab('bills')}
                            className={`flex-1 py-1.5 rounded-lg text-xs font-black transition cursor-pointer ${
                              localPartySubTab === 'bills'
                                ? 'bg-blue-700 text-white shadow-2xs'
                                : 'bg-white text-blue-700 border border-blue-200'
                            }`}
                          >
                            ALL BILLS ({selectedLocalPartyBills.length})
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenAddExportBill(selectedLocalParty.id, false, 'local')}
                            className="py-1.5 px-2.5 rounded-lg text-xs font-black bg-emerald-600 hover:bg-emerald-700 text-white inline-flex items-center gap-1 cursor-pointer shrink-0 shadow-2xs whitespace-nowrap"
                          >
                            <Plus className="w-3.5 h-3.5 stroke-[2.75]" />
                            <span>Create Bill</span>
                          </button>
                        </div>

                        {(mobileLocalSearchOpen || localPartyKhataSearch.trim()) && (
                          <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center gap-2 shrink-0">
                            <div className="relative flex-1 min-w-0">
                              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                              <input
                                type="text"
                                placeholder="Search detail, bill no, date..."
                                value={localPartyKhataSearch}
                                onChange={e => setLocalPartyKhataSearch(e.target.value)}
                                autoFocus={mobileLocalSearchOpen}
                                className="w-full pl-8 pr-7 py-1.5 text-[12.5px] rounded-lg border border-slate-300 bg-white focus:border-blue-600 focus:outline-none"
                              />
                              {localPartyKhataSearch && (
                                <button
                                  type="button"
                                  onClick={() => setLocalPartyKhataSearch('')}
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
                                setLocalPartyKhataSearch('');
                                setMobileLocalSearchOpen(false);
                              }}
                              className="px-2 py-1 text-[11px] font-bold text-slate-600 hover:text-slate-900 cursor-pointer"
                            >
                              Done
                            </button>
                          </div>
                        )}

                        {/* 4. Scrollable Entries OR Bills List ONLY (Outer screen stays locked) */}
                        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain touch-pan-y bg-white">
                          {localPartySubTab === 'bills' ? (
                            selectedLocalPartyBills.length === 0 ? (
                              <div className="py-14 px-4 text-center text-slate-400 text-[13px]">
                                No bills found for {selectedLocalParty.name}.
                              </div>
                            ) : (
                              <div className="divide-y divide-slate-100">
                                {selectedLocalPartyBills.map(bill => {
                                  const isCancelled = Boolean(bill.isCancelled);
                                  const isPaid = !isCancelled && bill.status === 'paid';
                                  const dateLabel = formatKhataDateTime(bill.date, bill.createdAt).split(' - ')[0];
                                  return (
                                    <div
                                      key={`mob-party-loc-bill-${bill.id}`}
                                      onClick={() => setSelectedLocalBillDetail(bill)}
                                      className={`px-3.5 py-3 flex items-center justify-between gap-2 cursor-pointer ${
                                        isCancelled ? 'bg-rose-50/60' : 'bg-white active:bg-blue-50/70'
                                      }`}
                                    >
                                      <div className="min-w-0 flex-1">
                                          <div className="flex items-center gap-1.5 flex-wrap">
                                            <span className={`font-mono font-black text-sm inline-flex items-center gap-1 ${isCancelled ? 'line-through text-rose-700' : 'text-blue-700'}`}>
                                              <span>Bill No. {stripHashes(bill.billNo)}</span>
                                              {(bill.attachments?.length || 0) > 0 && <Paperclip className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
                                            </span>
                                            {bill.billCategory === 'material_receipt' && (
                                              <span className="px-1.5 py-0.5 rounded bg-violet-100 text-violet-800 text-[9.5px] font-black uppercase">
                                                MAT
                                              </span>
                                            )}
                                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-black uppercase ${
                                            isCancelled ? 'bg-rose-600 text-white' : isPaid ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                                          }`}>
                                            {isCancelled ? 'CANCELLED' : isPaid ? 'PAID' : 'UNPAID'}
                                          </span>
                                        </div>
                                        <div className="text-[11px] font-semibold text-slate-500 mt-0.5">
                                          {dateLabel} &bull; QTY {(Number(bill.totalPairs) || 0).toLocaleString()} &bull; {bill.items?.length || 1} Items
                                        </div>
                                      </div>
                                      <div className="text-right shrink-0 whitespace-nowrap">
                                        <div className={`font-mono font-black text-sm ${
                                          isCancelled ? 'text-rose-700' : isBillOnYouGaveSide(bill) ? YOU_GAVE_TEXT_CLASS : YOU_GOT_TEXT_CLASS
                                        }`}>
                                          {formatCurrency(isCancelled ? 0 : bill.billAmount, settings.currency)}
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
                              <div className="sticky top-0 z-10 bg-blue-50/95 border-b border-blue-200 px-3 py-2 flex items-center justify-between gap-2 text-[10.5px] font-extrabold uppercase tracking-wide text-blue-900">
                                <div className="flex-1 min-w-0">Entries ({filteredLocalRows.length})</div>
                                <div className="flex items-center shrink-0">
                                  <div className="w-[82px] text-right text-[#DC2626]">YOU GAVE</div>
                                  <div className="w-[82px] text-right text-[#16A34A]">YOU GOT</div>
                                </div>
                              </div>

                              {filteredLocalRows.length === 0 ? (
                                <div className="py-14 px-4 text-center text-slate-400 text-[13px]">
                                  No entries yet.
                                </div>
                              ) : (
                                <div className="divide-y divide-slate-100">
                                  {filteredLocalRows.map(row => {
                                    const clickable = Boolean(row.linkedBill || row.rawTx);
                                    const dateLabel = formatMobileKhataEntryDate(row.date);
                                    const timeLabel = formatMobileKhataEntryTime(row.createdAt);
                                    const disp = formatLedgerEntryDisplay({
                                      isRealBill: Boolean(row.isRealBill),
                                      billNo: row.billNo,
                                      detail: row.entryLabel || row.description,
                                      itemsCount: row.itemsCount,
                                      fallback: 'Entry'
                                    });
                                    const rowTitle = disp.billNoLabel
                                      ? [disp.billNoLabel, disp.itemsLabel, disp.detailText].filter(Boolean).join(' · ')
                                      : disp.detailText;
                                    const rowHasAttachment = Boolean(
                                      (row.linkedBill?.attachments && row.linkedBill.attachments.length > 0) ||
                                      (row.isReceiveBill && row.rawTx?.receiveBillId && (receiveBills.find(rb => rb.id === row.rawTx!.receiveBillId)?.attachments?.length || 0) > 0)
                                    );
                                    const rowBalClass = getLedgerRowBalanceClass({
                                      gave: row.youGave,
                                      got: row.youGot,
                                      balance: row.balance
                                    });
                                    return (
                                      <div
                                        key={row.id}
                                        onClick={() => {
                                          if (row.linkedBill) {
                                            setSelectedLocalBillDetail(row.linkedBill);
                                          } else if (row.isReceiveBill && row.rawTx?.receiveBillId) {
                                            const rb = receiveBills.find(r => r.id === row.rawTx!.receiveBillId);
                                            if (rb) setSelectedReceiveBillDetail(rb);
                                          } else if (row.rawTx && !row.isReceiveBill) {
                                            handleOpenEditKhataTx(row.rawTx);
                                          }
                                        }}
                                        className={`px-3 py-2.5 flex items-center justify-between gap-2 transition ${
                                          row.isCancelled
                                            ? 'bg-rose-50/60 line-through opacity-75'
                                            : 'bg-white active:bg-blue-50/70'
                                        } ${clickable ? 'cursor-pointer' : ''}`}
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
                                                <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-300 font-black text-[9.5px] uppercase tracking-wide">
                                                  BILL
                                                </span>
                                                {rowHasAttachment && (
                                                  <Paperclip className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                                                )}
                                              </div>
                                              {(disp.itemsLabel || disp.detailText) && (
                                                <div className="text-[11px] font-bold text-slate-600 truncate">
                                                  {[disp.itemsLabel, disp.detailText].filter(Boolean).join(' · ')}
                                                </div>
                                              )}
                                            </div>
                                          ) : (
                                            <div className="text-[13.5px] font-bold text-slate-900 leading-snug mt-0.5 truncate flex items-center gap-1">
                                              <span className="truncate">{disp.detailText}</span>
                                              {rowHasAttachment && <Paperclip className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
                                            </div>
                                          )}
                                          <div className={`text-[10.5px] font-bold font-mono tabular-nums mt-0.5 ${rowBalClass}`}>
                                            Bal. {formatCurrency(Math.abs(row.balance), settings.currency)}
                                          </div>
                                        </div>
                                        <div className="flex items-center shrink-0">
                                          <div
                                            className={`w-[82px] text-right font-mono font-extrabold text-[12px] tabular-nums ${
                                              row.youGave > 0 ? 'text-[#DC2626]' : 'text-slate-300'
                                            }`}
                                          >
                                            {row.youGave > 0 ? formatCurrency(row.youGave, settings.currency) : '-'}
                                          </div>
                                          <div
                                            className={`w-[82px] text-right font-mono font-extrabold text-[12px] tabular-nums ${
                                              row.youGot > 0 ? 'text-[#16A34A]' : 'text-slate-300'
                                            }`}
                                          >
                                            {row.youGot > 0 ? formatCurrency(row.youGot, settings.currency) : '-'}
                                          </div>
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </>
                          )}
                        </div>

                        {/* 5. Fixed Bottom 2 Buttons: [ YOU GAVE - Red ] [ YOU GOT - Green ] */}
                        <div className="shrink-0 bg-white border-t border-slate-200 px-3 py-2.5 grid grid-cols-2 gap-2.5">
                          <button
                            type="button"
                            onClick={() => handleOpenLocalEntryModal('you_gave')}
                            className={`w-full min-h-[44px] px-3 py-2 rounded-xl ${YOU_GAVE_BTN_CLASS} inline-flex items-center justify-center gap-1.5 text-[14px] font-black shadow-xs cursor-pointer transition`}
                          >
                            <span>YOU GAVE {settings.currency}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenLocalEntryModal('you_got')}
                            className={`w-full min-h-[44px] px-3 py-2 rounded-xl ${YOU_GOT_BTN_CLASS} inline-flex items-center justify-center gap-1.5 text-[14px] font-black shadow-xs cursor-pointer transition`}
                          >
                            <span>YOU GOT {settings.currency}</span>
                          </button>
                        </div>
                      </div>

                      {/* UNIFIED FULL-SCREEN VIEW (V77: Desktop + Mobile) */}
                      {isLocalDetailFullScreen ? (
                        <div className="fixed inset-0 z-[55] bg-white flex flex-col overflow-hidden">
                          {/* 1. Top Blue Header: [ < ] + Party Name | [ BILL ] [ + PARTY ] [ Minimize ] [ X ] */}
                          <div className="px-2.5 sm:px-4 py-2.5 bg-blue-700 text-white grid grid-cols-[auto_1fr_auto] items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={handleBackFromLocalParty}
                              className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer shrink-0"
                              title="Back"
                              aria-label="Back"
                            >
                              <ArrowLeft className="w-4 h-4 sm:w-5 sm:h-5" />
                            </button>
                            <h2 className="text-[15px] sm:text-[18px] font-black text-white text-center truncate px-1">
                              {selectedLocalParty.name}
                            </h2>
                            <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  setLocalBillFilterPartyId('all');
                                  setSelectedLocalPartyId(null);
                                  setIsLocalListFullScreen(false);
                                  setIsLocalDetailFullScreen(false);
                                  setLocalMainTab('bill');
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
                                onClick={() => handleOpenAddLocal(customCatById.get(activeTab)?.id)}
                                title="New Party"
                                aria-label="New Party"
                                className="h-8 px-2 sm:px-2.5 rounded-lg bg-white text-blue-800 hover:bg-blue-50 inline-flex items-center gap-1 text-[10.5px] sm:text-[11.5px] font-black cursor-pointer whitespace-nowrap shadow-xs"
                              >
                                <Plus className="w-3.5 h-3.5 stroke-[2.75]" />
                                <span>PARTY</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setIsLocalDetailFullScreen(false)}
                                title="Exit Full Screen"
                                aria-label="Exit Full Screen"
                                className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 text-white cursor-pointer"
                              >
                                <Minimize2 className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setIsLocalDetailFullScreen(false);
                                  setSelectedLocalPartyId(null);
                                  setShowLocalPanelEntries(true);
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
                          <div className="bg-white px-4 py-3 border-b border-slate-200 flex flex-col items-center justify-center text-center shrink-0">
                            <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-500">
                              TOTAL BALANCE
                            </span>
                            <span className={`text-[24px] sm:text-[26px] font-black font-mono tabular-nums leading-tight mt-0.5 ${balColor.textClass}`}>
                              {formatCurrency(Math.abs(localBal), settings.currency)}
                            </span>
                            <span className={`text-[11px] font-black uppercase tracking-wide mt-0.5 ${balColor.textClass}`}>
                              {localBal > 0 ? 'YOU WILL GET' : localBal < 0 ? 'YOU WILL GIVE' : 'SETTLED'}
                            </span>
                          </div>

                          {/* 3. 5 Action Options in 1 Line: Report | PDF | Reminder | SMS | Search */}
                          <div className="bg-white border-b border-slate-200 shrink-0">
                            <div className="max-w-5xl mx-auto w-full grid grid-cols-5">
                              <button
                                type="button"
                                onClick={() => setFullScreenPartyScope('local')}
                                className="py-2.5 px-1 flex flex-col items-center justify-center gap-1 text-blue-700 hover:bg-blue-50/60 active:bg-blue-50 cursor-pointer border-r border-slate-100"
                              >
                                <Eye className="w-4 h-4" />
                                <span className="text-[11px] font-bold text-slate-700">Report</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  downloadExportPartyKhataPdf({
                                    party: selectedLocalParty,
                                    rows: selectedLocalLedgerRows,
                                    liveBalance: localBal,
                                    ledgerLabel: 'LOCAL LEDGER',
                                    settings
                                  });
                                  showToast(`Opened ${selectedLocalParty.name} PDF`);
                                }}
                                className="py-2.5 px-1 flex flex-col items-center justify-center gap-1 text-blue-700 hover:bg-blue-50/60 active:bg-blue-50 cursor-pointer border-r border-slate-100"
                              >
                                <FileText className="w-4 h-4" />
                                <span className="text-[11px] font-bold text-slate-700">PDF</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenReminderModal(selectedLocalParty)}
                                className="py-2.5 px-1 flex flex-col items-center justify-center gap-1 text-blue-700 hover:bg-blue-50/60 active:bg-blue-50 cursor-pointer border-r border-slate-100"
                              >
                                <Bell className="w-4 h-4" />
                                <span className="text-[11px] font-bold text-slate-700">Reminder</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenSmsModal(selectedLocalParty)}
                                className="py-2.5 px-1 flex flex-col items-center justify-center gap-1 text-blue-700 hover:bg-blue-50/60 active:bg-blue-50 cursor-pointer border-r border-slate-100"
                              >
                                <MessageCircle className="w-4 h-4" />
                                <span className="text-[11px] font-bold text-slate-700">SMS</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setMobileLocalSearchOpen(v => !v)}
                                className={`py-2.5 px-1 flex flex-col items-center justify-center gap-1 cursor-pointer transition ${
                                  mobileLocalSearchOpen || localPartyKhataSearch.trim()
                                    ? 'bg-blue-50 text-blue-800'
                                    : 'text-blue-700 hover:bg-blue-50/60'
                                }`}
                              >
                                <Search className="w-4 h-4" />
                                <span className="text-[11px] font-bold text-slate-700">Search</span>
                              </button>
                            </div>
                          </div>

                          {/* 4. Sub-Tabs: Entries (M) | ALL BILLS (N) | + Create Bill */}
                          <div className="bg-slate-50 border-b border-slate-200 px-3 py-1.5 shrink-0">
                            <div className="max-w-5xl mx-auto w-full flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setLocalPartySubTab('entries')}
                                className={`flex-1 py-1.5 rounded-lg text-xs font-black transition cursor-pointer ${
                                  localPartySubTab === 'entries'
                                    ? 'bg-blue-700 text-white shadow-2xs'
                                    : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                                }`}
                              >
                                Entries ({filteredLocalRows.length})
                              </button>
                              <button
                                type="button"
                                onClick={() => setLocalPartySubTab('bills')}
                                className={`flex-1 py-1.5 rounded-lg text-xs font-black transition cursor-pointer ${
                                  localPartySubTab === 'bills'
                                    ? 'bg-blue-700 text-white shadow-2xs'
                                    : 'bg-white text-blue-700 border border-blue-200 hover:bg-blue-50'
                                }`}
                              >
                                ALL BILLS ({selectedLocalPartyBills.length})
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenAddExportBill(selectedLocalParty.id, false, 'local')}
                                className="py-1.5 px-3 rounded-lg text-xs font-black bg-emerald-600 hover:bg-emerald-700 text-white inline-flex items-center gap-1 cursor-pointer shrink-0 shadow-2xs whitespace-nowrap"
                              >
                                <Plus className="w-3.5 h-3.5 stroke-[2.75]" />
                                <span>Create Bill</span>
                              </button>
                            </div>
                          </div>

                          {/* Collapsible Search Bar */}
                          {(mobileLocalSearchOpen || localPartyKhataSearch.trim()) && (
                            <div className="bg-slate-50 border-b border-slate-200 px-3 py-2 shrink-0">
                              <div className="max-w-5xl mx-auto w-full flex items-center gap-2">
                                <div className="relative flex-1 min-w-0">
                                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                                  <input
                                    type="text"
                                    placeholder="Search detail, bill no, date..."
                                    value={localPartyKhataSearch}
                                    onChange={e => setLocalPartyKhataSearch(e.target.value)}
                                    autoFocus={mobileLocalSearchOpen}
                                    className="w-full pl-8 pr-7 py-1.5 text-[12.5px] rounded-lg border border-slate-300 bg-white focus:border-blue-600 focus:outline-none"
                                  />
                                  {localPartyKhataSearch && (
                                    <button
                                      type="button"
                                      onClick={() => setLocalPartyKhataSearch('')}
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
                                    setLocalPartyKhataSearch('');
                                    setMobileLocalSearchOpen(false);
                                  }}
                                  className="px-2.5 py-1 text-[11px] font-bold text-slate-600 hover:text-slate-900 cursor-pointer"
                                >
                                  Done
                                </button>
                              </div>
                            </div>
                          )}

                          {/* 5. Centered Balanced Table */}
                          <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain touch-pan-y bg-slate-50/40">
                            <div className="max-w-5xl mx-auto w-full bg-white sm:border-x sm:border-slate-200 min-h-full">
                              {localPartySubTab === 'bills' ? (
                                <table className="w-full table-fixed sm:table-auto text-left border-collapse text-[11px] sm:text-[12.5px]">
                                  <thead className="sticky top-0 z-10 bg-blue-50 border-b border-blue-200 text-blue-900 font-bold uppercase tracking-wide text-[10px] sm:text-[11px]">
                                    <tr>
                                      <th className="w-[24%] sm:w-auto px-2 sm:px-3.5 py-2.5">Bill No.</th>
                                      <th className="w-[24%] sm:w-auto px-2 sm:px-3.5 py-2.5">Date</th>
                                      <th className="w-[14%] sm:w-auto px-2 sm:px-3.5 py-2.5 text-right">QTY</th>
                                      <th className="w-[21%] sm:w-auto px-2 sm:px-3.5 py-2.5 text-right">Amount</th>
                                      <th className="w-[17%] sm:w-auto px-2 sm:px-3.5 py-2.5 text-center">Status</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {selectedLocalPartyBills.length === 0 ? (
                                      <tr>
                                        <td colSpan={5} className="px-4 py-12 text-center text-slate-400 text-[13px]">
                                          No bills found for {selectedLocalParty.name}.
                                        </td>
                                      </tr>
                                    ) : (
                                      selectedLocalPartyBills.map(bill => {
                                        const isCancelled = Boolean(bill.isCancelled);
                                        const isPaid = !isCancelled && bill.status === 'paid';
                                        return (
                                          <tr
                                            key={`fs-loc-bill-${bill.id}`}
                                            onClick={() => setSelectedLocalBillDetail(bill)}
                                            className={`cursor-pointer transition ${isCancelled ? 'bg-rose-50/50' : 'hover:bg-blue-50/50'}`}
                                          >
                                            <td className={`px-2 sm:px-3.5 py-2.5 font-mono font-black break-words ${isCancelled ? 'line-through text-rose-700' : 'text-blue-700'}`}>
                                              <span className="inline-flex items-center gap-1">
                                                <span>Bill No. {stripHashes(bill.billNo)}</span>
                                                {(bill.attachments?.length || 0) > 0 && <Paperclip className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
                                              </span>
                                            </td>
                                            <td className="px-2 sm:px-3.5 py-2.5 font-mono text-slate-600">
                                              {formatKhataDateTime(bill.date, bill.createdAt).split(' - ')[0]}
                                            </td>
                                            <td className="px-2 sm:px-3.5 py-2.5 text-right font-mono font-bold text-slate-700 tabular-nums">
                                              {isCancelled ? '0' : (Number(bill.totalPairs) || 0).toLocaleString()}
                                            </td>
                                            <td className={`px-2 sm:px-3.5 py-2.5 text-right font-mono font-black tabular-nums ${
                                              isCancelled ? 'text-rose-700' : isBillOnYouGaveSide(bill) ? YOU_GAVE_TEXT_CLASS : YOU_GOT_TEXT_CLASS
                                            }`}>
                                              {formatCurrency(isCancelled ? 0 : bill.billAmount, settings.currency)}
                                            </td>
                                            <td className="px-1.5 sm:px-3.5 py-2.5 text-center">
                                              <span className={`inline-block px-1.5 sm:px-2 py-0.5 rounded-full text-[9.5px] sm:text-[10px] font-black uppercase ${
                                                isCancelled ? 'bg-rose-600 text-white' : isPaid ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                                              }`}>
                                                {isCancelled ? 'CANCELLED' : isPaid ? 'PAID' : 'UNPAID'}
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
                                      <th className="w-[17%] sm:w-[15%] px-1.5 sm:px-3.5 py-2.5 text-right text-[#DC2626]">You Gave</th>
                                      <th className="w-[17%] sm:w-[15%] px-1.5 sm:px-3.5 py-2.5 text-right text-[#16A34A]">You Got</th>
                                      <th className="w-[17%] sm:w-[16%] px-2 sm:px-3.5 py-2.5 text-right">Balance</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {filteredLocalRows.length === 0 ? (
                                      <tr>
                                        <td colSpan={5} className="px-4 py-12 text-center text-slate-400 text-[13px]">
                                          No entries yet.
                                        </td>
                                      </tr>
                                    ) : (
                                      filteredLocalRows.map(row => {
                                        const clickable = Boolean(row.linkedBill || row.rawTx);
                                        const rowBalClass = getLedgerRowBalanceClass({
                                          gave: row.youGave,
                                          got: row.youGot,
                                          balance: row.balance
                                        });
                                        const rowHasAttachment = Boolean(
                                          (row.linkedBill?.attachments && row.linkedBill.attachments.length > 0) ||
                                          (row.isReceiveBill && row.rawTx?.receiveBillId && (receiveBills.find(rb => rb.id === row.rawTx!.receiveBillId)?.attachments?.length || 0) > 0)
                                        );
                                        const disp = formatLedgerEntryDisplay({
                                          isRealBill: Boolean(row.isRealBill),
                                          billNo: row.billNo,
                                          detail: row.entryLabel || row.description,
                                          itemsCount: row.itemsCount,
                                          fallback: 'Entry'
                                        });
                                        const rowTitle = disp.billNoLabel
                                          ? [disp.billNoLabel, disp.itemsLabel, disp.detailText].filter(Boolean).join(' · ')
                                          : disp.detailText;
                                        return (
                                          <tr
                                            key={row.id}
                                            onClick={() => {
                                              if (row.linkedBill) {
                                                setSelectedLocalBillDetail(row.linkedBill);
                                              } else if (row.isReceiveBill && row.rawTx?.receiveBillId) {
                                                const rb = receiveBills.find(r => r.id === row.rawTx!.receiveBillId);
                                                if (rb) setSelectedReceiveBillDetail(rb);
                                              } else if (row.rawTx && !row.isReceiveBill) {
                                                handleOpenEditKhataTx(row.rawTx);
                                              }
                                            }}
                                            className={`transition ${
                                              row.isCancelled ? 'bg-rose-50/60 line-through opacity-75' : 'bg-white hover:bg-blue-50/50'
                                            } ${clickable ? 'cursor-pointer' : ''}`}
                                          >
                                            <td className="px-2 sm:px-3.5 py-2 font-mono text-[10px] sm:text-[11.5px] text-slate-600 align-top">
                                              {row.date && row.date !== '-' ? formatDDMMYYYY(row.date) : 'Opening'}
                                            </td>
                                            <td className="px-2 sm:px-3.5 py-2 font-semibold text-slate-900 break-words align-top" title={rowTitle}>
                                              {disp.billNoLabel ? (
                                                <div className="inline-flex flex-wrap items-center gap-1">
                                                  <span className="font-black text-blue-700">{disp.billNoLabel}</span>
                                                  <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-300 font-black text-[9.5px] uppercase tracking-wide">
                                                    BILL
                                                  </span>
                                                  {rowHasAttachment && (
                                                    <Paperclip className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                                                  )}
                                                  {disp.itemsLabel && (
                                                    <span className="text-[10.5px] font-semibold text-slate-500">
                                                      · {disp.itemsLabel}
                                                    </span>
                                                  )}
                                                  {disp.detailText && (
                                                    <span className="text-slate-700">· {disp.detailText}</span>
                                                  )}
                                                </div>
                                              ) : (
                                                <span className="inline-flex items-center gap-1">
                                                  <span>{disp.detailText}</span>
                                                  {rowHasAttachment && <Paperclip className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
                                                </span>
                                              )}
                                            </td>
                                            <td className={`px-1.5 sm:px-3.5 py-2 text-right font-mono font-bold tabular-nums align-top ${row.youGave > 0 ? YOU_GAVE_TEXT_CLASS : 'text-slate-300'}`}>
                                              {row.youGave > 0 ? formatCurrency(row.youGave, settings.currency) : '-'}
                                            </td>
                                            <td className={`px-1.5 sm:px-3.5 py-2 text-right font-mono font-bold tabular-nums align-top ${row.youGot > 0 ? YOU_GOT_TEXT_CLASS : 'text-slate-300'}`}>
                                              {row.youGot > 0 ? formatCurrency(row.youGot, settings.currency) : '-'}
                                            </td>
                                            <td className={`px-2 sm:px-3.5 py-2 text-right font-mono font-bold tabular-nums align-top ${rowBalClass}`}>
                                              {formatCurrency(Math.abs(row.balance), settings.currency)}
                                            </td>
                                          </tr>
                                        );
                                      })
                                    )}
                                  </tbody>
                                  <tfoot className="sticky bottom-0 z-10 bg-blue-50 border-t-2 border-blue-200 font-black text-[10.5px] sm:text-[12px] text-slate-900">
                                    <tr>
                                      <td className="px-2 sm:px-3.5 py-2.5">TOTAL</td>
                                      <td className="px-2 sm:px-3.5 py-2.5 text-blue-700">{filteredLocalRows.length} Entries</td>
                                      <td className={`px-1.5 sm:px-3.5 py-2.5 text-right font-mono tabular-nums ${YOU_GAVE_TEXT_CLASS}`}>
                                        {formatCurrency(localTotals.gave, settings.currency)}
                                      </td>
                                      <td className={`px-1.5 sm:px-3.5 py-2.5 text-right font-mono tabular-nums ${YOU_GOT_TEXT_CLASS}`}>
                                        {formatCurrency(localTotals.got, settings.currency)}
                                      </td>
                                      <td className={`px-2 sm:px-3.5 py-2.5 text-right font-mono tabular-nums ${balColor.textClass}`}>
                                        {formatCurrency(Math.abs(localBal), settings.currency)}
                                      </td>
                                    </tr>
                                  </tfoot>
                                </table>
                              )}
                            </div>
                          </div>

                          {/* 6. Fixed Bottom 2 Buttons: [ YOU GAVE ] [ YOU GOT ] */}
                          <div className="shrink-0 bg-white border-t border-slate-200 px-3 py-2.5">
                            <div className="max-w-5xl mx-auto w-full grid grid-cols-2 gap-2.5">
                              <button
                                type="button"
                                onClick={() => handleOpenLocalEntryModal('you_gave')}
                                className={`w-full min-h-[44px] px-3 py-2 rounded-xl ${YOU_GAVE_BTN_CLASS} inline-flex items-center justify-center gap-1.5 text-[14px] font-black shadow-xs cursor-pointer transition`}
                              >
                                <span>YOU GAVE {settings.currency}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenLocalEntryModal('you_got')}
                                className={`w-full min-h-[44px] px-3 py-2 rounded-xl ${YOU_GOT_BTN_CLASS} inline-flex items-center justify-center gap-1.5 text-[14px] font-black shadow-xs cursor-pointer transition`}
                              >
                                <span>YOU GOT {settings.currency}</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      ) : (
                      /* DESKTOP (lg+): Split-Panel Local Party Detail */
                      <div className="hidden lg:flex lg:flex-col w-full lg:flex-1 min-w-0 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden h-[calc(100dvh-5.5rem)]">
                        {/* Top Fixed Party Header: [ < ] + Party Name | [ View Report ] [ PDF ] [ Expand ] [ X ] */}
                        <div className="px-3 py-2.5 bg-blue-700 text-white flex items-center justify-between gap-2 shrink-0">
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            <button
                              type="button"
                              onClick={handleBackFromLocalParty}
                              className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer shrink-0"
                              title="Back"
                              aria-label="Back"
                            >
                              <ArrowLeft className="w-4 h-4" />
                            </button>
                            <h2 className="text-[16px] sm:text-[17px] font-bold text-white truncate">
                              {selectedLocalParty.name}
                            </h2>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => setFullScreenPartyScope('local')}
                              title="View Report"
                              aria-label="View Report"
                              className="h-8 px-2.5 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 text-white inline-flex items-center gap-1 text-[12px] font-bold cursor-pointer whitespace-nowrap"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>View Report</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                downloadExportPartyKhataPdf({
                                  party: selectedLocalParty,
                                  rows: selectedLocalLedgerRows,
                                  liveBalance: localBal,
                                  ledgerLabel: 'LOCAL LEDGER',
                                  settings
                                });
                                showToast(`Opened ${selectedLocalParty.name} Ledger PDF`);
                              }}
                              title="Party PDF"
                              aria-label="Party PDF"
                              className="h-8 px-2.5 rounded-lg bg-white text-blue-800 hover:bg-blue-50 inline-flex items-center gap-1 text-[12px] font-bold cursor-pointer whitespace-nowrap"
                            >
                              <Printer className="w-3.5 h-3.5" />
                              <span>PDF</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setIsLocalDetailFullScreen(true)}
                              title="Full Screen"
                              aria-label="Full Screen"
                              className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 text-white cursor-pointer"
                            >
                              <Maximize2 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setIsLocalDetailFullScreen(false);
                                setSelectedLocalPartyId(null);
                                setShowLocalPanelEntries(true);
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
                        <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
                          <div className="text-[12px] font-bold uppercase tracking-wide text-slate-600">
                            Total Balance
                          </div>
                          <div className="flex items-baseline gap-2 min-w-0">
                            <span className={`text-[16px] sm:text-[18px] font-black font-mono tabular-nums ${balColor.textClass}`}>
                              {formatCurrency(Math.abs(localBal), settings.currency)}
                            </span>
                            <span className={`text-[11px] font-extrabold uppercase ${balColor.textClass}`}>
                              {balColor.englishFull}
                            </span>
                          </div>
                        </div>

                        {/* Search + Sub-Tabs (Entries | BILLS (N)) + Full-Height Scrollable Table */}
                        <div className="flex-1 min-h-0 flex flex-col">
                          <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 shrink-0 flex items-center gap-2">
                            <div className="relative flex-1">
                              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                              <input
                                type="text"
                                placeholder="Search entries..."
                                value={localPartyKhataSearch}
                                onChange={e => setLocalPartyKhataSearch(e.target.value)}
                                className="w-full pl-8 pr-3 py-1.5 text-[12px] rounded-lg border border-slate-300 bg-white focus:border-blue-500 focus:outline-none"
                              />
                            </div>
                            <div className="inline-flex items-center rounded-lg bg-slate-200/70 p-0.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => setLocalPartySubTab('entries')}
                                className={`px-2.5 py-1 rounded-md text-[11px] font-black cursor-pointer transition ${
                                  localPartySubTab === 'entries' ? 'bg-blue-700 text-white shadow-2xs' : 'text-slate-700 hover:bg-white'
                                }`}
                              >
                                Entries ({filteredLocalRows.length})
                              </button>
                              <button
                                type="button"
                                onClick={() => setLocalPartySubTab('bills')}
                                className={`px-2.5 py-1 rounded-md text-[11px] font-black cursor-pointer transition ${
                                  localPartySubTab === 'bills' ? 'bg-blue-700 text-white shadow-2xs' : 'text-blue-700 hover:bg-white'
                                }`}
                              >
                                ALL BILLS ({selectedLocalPartyBills.length})
                              </button>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleOpenAddExportBill(selectedLocalParty.id, false, 'local')}
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-black inline-flex items-center gap-1 cursor-pointer shrink-0 shadow-2xs whitespace-nowrap"
                            >
                              <Plus className="w-3.5 h-3.5 stroke-[2.75]" />
                              <span>Create Bill</span>
                            </button>
                          </div>

                          <DragScrollDiv className="flex-1 min-h-0 overflow-y-auto overflow-x-auto bg-white">
                            {localPartySubTab === 'bills' ? (
                              <table className="w-full text-left border-collapse text-[12px]">
                                <thead className="sticky top-0 z-10 bg-blue-50 border-b border-blue-200 text-blue-900 font-bold uppercase tracking-wide text-[11px]">
                                  <tr>
                                    <th className="px-3 py-2 whitespace-nowrap">Bill No.</th>
                                    <th className="px-3 py-2 whitespace-nowrap">Date</th>
                                    <th className="px-3 py-2 text-right whitespace-nowrap">Total QTY</th>
                                    <th className="px-3 py-2 text-right whitespace-nowrap">Amount</th>
                                    <th className="px-3 py-2 text-center whitespace-nowrap">Status</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {selectedLocalPartyBills.length === 0 ? (
                                    <tr>
                                      <td colSpan={5} className="px-4 py-10 text-center text-slate-400 text-[13px]">
                                        No bills found for {selectedLocalParty.name}.
                                      </td>
                                    </tr>
                                  ) : (
                                    selectedLocalPartyBills.map(bill => {
                                      const isCancelled = Boolean(bill.isCancelled);
                                      const isPaid = !isCancelled && bill.status === 'paid';
                                      return (
                                        <tr
                                          key={`desk-party-loc-bill-${bill.id}`}
                                          onClick={() => setSelectedLocalBillDetail(bill)}
                                          className={`cursor-pointer transition ${isCancelled ? 'bg-rose-50/50' : 'hover:bg-blue-50/50'}`}
                                        >
                                          <td className={`px-3 py-2 font-mono font-black whitespace-nowrap ${isCancelled ? 'line-through text-rose-700' : 'text-blue-700'}`}>
                                            <span className="inline-flex items-center gap-1">
                                              <span>Bill No. {stripHashes(bill.billNo)}</span>
                                              {(bill.attachments?.length || 0) > 0 && <Paperclip className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
                                            </span>
                                          </td>
                                          <td className="px-3 py-2 font-mono text-slate-600 whitespace-nowrap">
                                            {formatKhataDateTime(bill.date, bill.createdAt).split(' - ')[0]}
                                          </td>
                                          <td className="px-3 py-2 text-right font-mono font-bold text-slate-700 whitespace-nowrap">
                                            {isCancelled ? '0' : (Number(bill.totalPairs) || 0).toLocaleString()}
                                          </td>
                                          <td className={`px-3 py-2 text-right font-mono font-black whitespace-nowrap ${
                                            isCancelled ? 'text-rose-700' : isBillOnYouGaveSide(bill) ? YOU_GAVE_TEXT_CLASS : YOU_GOT_TEXT_CLASS
                                          }`}>
                                            {formatCurrency(isCancelled ? 0 : bill.billAmount, settings.currency)}
                                          </td>
                                          <td className="px-3 py-2 text-center whitespace-nowrap">
                                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                                              isCancelled ? 'bg-rose-600 text-white' : isPaid ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                                            }`}>
                                              {isCancelled ? 'CANCELLED' : isPaid ? 'PAID' : 'UNPAID'}
                                            </span>
                                          </td>
                                        </tr>
                                      );
                                    })
                                  )}
                                </tbody>
                              </table>
                            ) : (
                            <table className="w-full text-left border-collapse text-[12px]">
                              <thead className="sticky top-0 z-10 bg-blue-50 border-b border-blue-200 text-blue-900 font-bold uppercase tracking-wide text-[11px]">
                                <tr>
                                  <th className="px-2.5 py-2 whitespace-nowrap">Date</th>
                                  <th className="px-2.5 py-2">Detail</th>
                                  <th className="px-2.5 py-2 text-right whitespace-nowrap text-[#DC2626]">You Gave</th>
                                  <th className="px-2.5 py-2 text-right whitespace-nowrap text-[#16A34A]">You Got</th>
                                  <th className="px-2.5 py-2 text-right whitespace-nowrap">Balance</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {filteredLocalRows.length === 0 ? (
                                  <tr>
                                    <td colSpan={5} className="px-4 py-10 text-center text-slate-400 text-[13px]">
                                      No entries yet.
                                    </td>
                                  </tr>
                                ) : (
                                  filteredLocalRows.map(row => {
                                    const clickable = Boolean(row.linkedBill || row.rawTx);
                                    const rowBalClass = getLedgerRowBalanceClass({
                                      gave: row.youGave,
                                      got: row.youGot,
                                      balance: row.balance
                                    });
                                    const rowHasAttachment = Boolean(
                                      (row.linkedBill?.attachments && row.linkedBill.attachments.length > 0) ||
                                      (row.isReceiveBill && row.rawTx?.receiveBillId && (receiveBills.find(rb => rb.id === row.rawTx!.receiveBillId)?.attachments?.length || 0) > 0)
                                    );
                                    const disp = formatLedgerEntryDisplay({
                                      isRealBill: Boolean(row.isRealBill),
                                      billNo: row.billNo,
                                      detail: row.entryLabel || row.description,
                                      itemsCount: row.itemsCount,
                                      fallback: 'Entry'
                                    });
                                    const rowTitle = disp.billNoLabel
                                      ? [disp.billNoLabel, disp.itemsLabel, disp.detailText].filter(Boolean).join(' · ')
                                      : disp.detailText;
                                    return (
                                      <tr
                                        key={row.id}
                                        onClick={() => {
                                          if (row.linkedBill) {
                                            setSelectedLocalBillDetail(row.linkedBill);
                                          } else if (row.isReceiveBill && row.rawTx?.receiveBillId) {
                                            const rb = receiveBills.find(r => r.id === row.rawTx!.receiveBillId);
                                            if (rb) setSelectedReceiveBillDetail(rb);
                                          } else if (row.rawTx && !row.isReceiveBill) {
                                            handleOpenEditKhataTx(row.rawTx);
                                          }
                                        }}
                                        className={`transition ${
                                          row.isCancelled ? 'bg-rose-50/60 line-through opacity-75' : 'bg-white hover:bg-blue-50/50'
                                        } ${clickable ? 'cursor-pointer' : ''}`}
                                      >
                                        <td className="px-2.5 py-1.5 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                                          {row.date && row.date !== '-' ? formatDDMMYYYY(row.date) : 'Opening'}
                                        </td>
                                        <td className="px-2.5 py-1.5 font-semibold text-slate-900 max-w-[210px] truncate" title={rowTitle}>
                                          {disp.billNoLabel ? (
                                            <span className="inline-flex items-center gap-1">
                                              <span className="font-black text-blue-700">{disp.billNoLabel}</span>
                                              <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-300 font-black text-[9.5px] uppercase tracking-wide">
                                                BILL
                                              </span>
                                              {rowHasAttachment && (
                                                <Paperclip className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                                              )}
                                              {disp.itemsLabel && (
                                                <span className="text-[10.5px] font-semibold text-slate-500">
                                                  · {disp.itemsLabel}
                                                </span>
                                              )}
                                              {disp.detailText && (
                                                <span className="text-slate-700 truncate">· {disp.detailText}</span>
                                              )}
                                            </span>
                                          ) : (
                                            <span className="inline-flex items-center gap-1">
                                              <span className="truncate">{disp.detailText}</span>
                                              {rowHasAttachment && <Paperclip className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
                                            </span>
                                          )}
                                        </td>
                                        <td className={`px-2.5 py-1.5 text-right font-mono font-bold tabular-nums whitespace-nowrap ${row.youGave > 0 ? YOU_GAVE_TEXT_CLASS : 'text-slate-300'}`}>
                                          {row.youGave > 0 ? formatCurrency(row.youGave, settings.currency) : '-'}
                                        </td>
                                        <td className={`px-2.5 py-1.5 text-right font-mono font-bold tabular-nums whitespace-nowrap ${row.youGot > 0 ? YOU_GOT_TEXT_CLASS : 'text-slate-300'}`}>
                                          {row.youGot > 0 ? formatCurrency(row.youGot, settings.currency) : '-'}
                                        </td>
                                        <td className={`px-2.5 py-1.5 text-right font-mono font-bold tabular-nums whitespace-nowrap ${rowBalClass}`}>
                                          {formatCurrency(Math.abs(row.balance), settings.currency)}
                                        </td>
                                      </tr>
                                    );
                                  })
                                )}
                              </tbody>
                            </table>
                            )}
                          </DragScrollDiv>
                        </div>

                        {/* Bottom Fixed 2 Buttons */}
                        <div className="shrink-0 bg-white border-t border-slate-200 p-2.5 grid grid-cols-2 gap-2.5">
                          <button
                            type="button"
                            onClick={() => handleOpenLocalEntryModal('you_gave')}
                            className={`w-full min-h-[44px] px-3 py-2 rounded-xl ${YOU_GAVE_BTN_CLASS} inline-flex items-center justify-center gap-1.5 text-[14px] font-black shadow-xs cursor-pointer transition`}
                          >
                            <span>YOU GAVE {settings.currency}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenLocalEntryModal('you_got')}
                            className={`w-full min-h-[44px] px-3 py-2 rounded-xl ${YOU_GOT_BTN_CLASS} inline-flex items-center justify-center gap-1.5 text-[14px] font-black shadow-xs cursor-pointer transition`}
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
              );
            })()}

            {/* BILL TAB TABLE (Full-Width — Old Bills List first + Compact + CREATE NEW BILL at Top) */}
            {localMainTab === 'bill' && (
              <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-visible">
                <div className="px-4 py-3 bg-blue-700 text-white rounded-t-2xl flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <button
                      type="button"
                      onClick={() => setLocalMainTab('party')}
                      className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer shrink-0"
                      title="Back to Parties"
                    >
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                    <div className="min-w-0">
                      <h3 className="text-sm sm:text-base font-black tracking-tight truncate">
                        Local Old Bills ({filteredLocalBills.length})
                      </h3>
                      <p className="text-[11px] text-blue-100 truncate">
                        Newest first &bull; Click any bill to view item-wise detail
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        downloadAllExportBillsPdf({ bills: filteredLocalBills, settings });
                        showToast('Opened Local Bills List PDF');
                      }}
                      className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>PDF</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleOpenAddExportBill(
                          localBillFilterPartyId !== 'all' && localBillFilterPartyId !== '__unassigned__'
                            ? localBillFilterPartyId
                            : undefined,
                          false,
                          'local'
                        )
                      }
                      className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-white text-blue-800 hover:bg-blue-50 text-xs font-black tracking-wide shadow-xs cursor-pointer whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5 stroke-[2.75]" />
                      <span>CREATE NEW BILL</span>
                    </button>
                  </div>
                </div>
                <div className="p-4 sm:p-5 border-b border-slate-200 space-y-3">
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                    <input
                      type="text"
                      placeholder="Search bill no, party, order..."
                      value={localBillSearch}
                      onChange={e => setLocalBillSearch(e.target.value)}
                      className="w-full pl-10 pr-4 py-2 text-xs sm:text-sm rounded-xl border border-slate-300 bg-white focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setLocalBillFilterStatus('all')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer transition ${
                        localBillFilterStatus === 'all'
                          ? 'bg-slate-800 text-white border-slate-800'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      All Bills ({unifiedLocalBills.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setLocalBillFilterStatus('active')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer transition ${
                        localBillFilterStatus === 'active'
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white text-blue-700 border-blue-200 hover:bg-blue-50'
                      }`}
                    >
                      Show Active Bills ({unifiedLocalBills.filter(b => !b.isCancelled).length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setLocalBillFilterStatus('cancelled')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer transition ${
                        localBillFilterStatus === 'cancelled'
                          ? 'bg-rose-600 text-white border-rose-600'
                          : 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
                      }`}
                    >
                      Show Cancelled Delivery Bills ({unifiedLocalBills.filter(b => b.isCancelled).length})
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 pt-2 border-t border-slate-100">
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">By Party</label>
                      <select
                        value={localBillFilterPartyId}
                        onChange={e => setLocalBillFilterPartyId(e.target.value)}
                        className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-300 bg-white font-semibold"
                      >
                        <option value="all">All Local Parties</option>
                        <option value="__unassigned__">Unassigned (No Party)</option>
                        {localParties.map(p => (
                          <option key={p.id} value={p.id}>{p.name}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">From Date</label>
                      <input
                        type="date"
                        value={localBillDateFrom}
                        onChange={e => setLocalBillDateFrom(e.target.value)}
                        className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-300"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">To Date</label>
                      <input
                        type="date"
                        value={localBillDateTo}
                        onChange={e => setLocalBillDateTo(e.target.value)}
                        className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-300"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Status / Filter</label>
                      <select
                        value={localBillFilterStatus}
                        onChange={e => setLocalBillFilterStatus(e.target.value as any)}
                        className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-300 bg-white font-semibold"
                      >
                        <option value="all">All Bills</option>
                        <option value="active">Show Active Bills</option>
                        <option value="cancelled">Show Cancelled Delivery Bills</option>
                        <option value="paid">Paid</option>
                        <option value="unpaid">Unpaid</option>
                      </select>
                    </div>
                    <div className="flex items-end">
                      <button
                        type="button"
                        onClick={() => {
                          setLocalBillSearch('');
                          setLocalBillFilterPartyId('all');
                          setLocalBillFilterStatus('all');
                          setLocalBillDateFrom('');
                          setLocalBillDateTo('');
                        }}
                        className="w-full px-3 py-1.5 text-xs font-bold rounded-xl border border-slate-300 text-slate-600 hover:bg-slate-50 cursor-pointer"
                      >
                        Reset Filters
                      </button>
                    </div>
                  </div>
                </div>
                <div className="space-y-4">
                  {filteredLocalBills.length > 0 && (() => {
                    const allIds = filteredLocalBills.map(b => b.id);
                    const activeSelected = selectedLocalBillIds.filter(id => allIds.includes(id));
                    return (
                      <div className="px-4 sm:px-6 pt-3">
                        <BulkDeleteBar
                          selectedCount={activeSelected.length}
                          totalCount={allIds.length}
                          itemLabel="local bills"
                          onToggleSelectAll={() =>
                            setSelectedLocalBillIds(
                              activeSelected.length === allIds.length && allIds.length > 0 ? [] : allIds
                            )
                          }
                          onClearSelection={() => setSelectedLocalBillIds([])}
                          onDeleteSelected={() => setIsBulkLocalBillDeleteOpen(true)}
                        />
                      </div>
                    );
                  })()}
                  {/* Mobile Card View (< 768px) */}
                  <div className="erp-mobile-only">
                    {filteredLocalBills.length === 0 ? (
                      <div className="py-12 px-4 text-center text-slate-400 text-sm">
                        <FileText className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                        <p>No local bills found matching filters.</p>
                        <button
                          type="button"
                          onClick={() => handleOpenAddExportBill(localBillFilterPartyId !== 'all' ? localBillFilterPartyId : undefined, false, 'local')}
                          className="mt-3 text-xs font-bold text-blue-600 hover:underline cursor-pointer"
                        >
                          + Add Local Bill
                        </button>
                      </div>
                    ) : (
                      <div className="p-3 space-y-2.5 bg-slate-50/40">
                        {filteredLocalBills.map(bill => {
                          const isCancelled = Boolean(bill.isCancelled);
                          const effAmt = isCancelled ? 0 : (Number(bill.billAmount) || 0);
                          const paid = isCancelled ? 0 : (Number(bill.paidAmount) || 0);
                          const bal = Math.max(0, effAmt - paid);
                          const isGive = bill.entryType === 'give';
                          return (
                            <div
                              key={`mob-loc-bill-${bill.id}`}
                              onClick={() => setSelectedLocalBillDetail(bill)}
                              className={`rounded-xl border p-3.5 shadow-2xs space-y-2.5 cursor-pointer ${
                                isCancelled ? 'bg-rose-50/60 border-rose-300' : 'bg-white border-slate-200 active:bg-blue-50/40'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2">
                                <div className="flex items-start gap-2 min-w-0">
                                  <input
                                    type="checkbox"
                                    checked={selectedLocalBillIds.includes(bill.id)}
                                    onClick={e => e.stopPropagation()}
                                    onChange={() =>
                                      setSelectedLocalBillIds(prev =>
                                        prev.includes(bill.id) ? prev.filter(id => id !== bill.id) : [...prev, bill.id]
                                      )
                                    }
                                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer shrink-0"
                                    aria-label={`Select local bill ${bill.billNo}`}
                                  />
                                  <div className="min-w-0">
                                    <span className={`font-mono text-sm font-black inline-flex items-center gap-1 ${isCancelled ? 'line-through text-rose-700' : 'text-blue-700'}`}>
                                      <span>Bill No. {stripHashes(bill.billNo)}</span>
                                      {(bill.attachments?.length || 0) > 0 && <Paperclip className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
                                      {bill.billCategory === 'material_receipt' && (
                                        <span className="px-1.5 py-0.5 rounded bg-violet-100 text-violet-800 text-[9px] font-black uppercase">
                                          MAT
                                        </span>
                                      )}
                                    </span>
                                    <span className="font-mono text-[11px] text-slate-500 block">
                                      {formatKhataDateTime(bill.date, bill.createdAt).split(' - ')[0]}
                                    </span>
                                  </div>
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  {isCancelled ? (
                                    <span className="inline-flex items-center rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-black uppercase text-white">
                                      CANCELLED
                                    </span>
                                  ) : (
                                    <>
                                      <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-black uppercase ${
                                        bill.status === 'paid'
                                          ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                                          : 'bg-rose-100 text-rose-800 border-rose-300'
                                      }`}>
                                        {bill.status === 'paid' ? 'PAID' : 'UNPAID'}
                                      </span>
                                      <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${
                                        isGive
                                          ? 'bg-rose-50 text-rose-700 border-rose-200'
                                          : 'bg-blue-50 text-blue-700 border-blue-200'
                                      }`}>
                                        {isGive ? 'Purchase' : 'Sale'}
                                      </span>
                                    </>
                                  )}
                                </div>
                              </div>

                              <div>
                                <div className="font-bold text-sm text-slate-900 erp-wrap-text">{bill.companyName || 'Unassigned'}</div>
                                {isCancelled && (
                                  <p className="text-[10px] font-bold text-rose-700 mt-0.5">
                                    Goods for this bill were not delivered. Delivery was deleted.
                                  </p>
                                )}
                              </div>

                              <div className="grid grid-cols-3 gap-2 text-xs">
                                <div className="rounded-lg bg-slate-50 border border-slate-200 px-2 py-1.5">
                                  <span className="text-[9px] font-bold uppercase text-slate-500 block">QTY</span>
                                  <span className="font-mono font-bold text-slate-800">
                                    {isCancelled ? '0' : (Number(bill.totalPairs) || 0).toLocaleString()}
                                  </span>
                                </div>
                                <div className="rounded-lg bg-slate-50 border border-slate-200 px-2 py-1.5">
                                  <span className="text-[9px] font-bold uppercase text-slate-500 block">AMOUNT</span>
                                  <span className={`font-mono font-black ${
                                    isCancelled ? 'text-rose-700' : isBillOnYouGaveSide(bill) ? YOU_GAVE_TEXT_CLASS : YOU_GOT_TEXT_CLASS
                                  }`}>
                                    {formatCurrency(effAmt, settings.currency)}
                                  </span>
                                </div>
                                <div className="rounded-lg bg-slate-50 border border-slate-200 px-2 py-1.5">
                                  <span className="text-[9px] font-bold uppercase text-slate-500 block">BALANCE</span>
                                  <span className={`font-mono font-black ${getBalanceColor(isGive ? -bal : bal).textClass}`}>
                                    {formatCurrency(bal, settings.currency)}
                                  </span>
                                </div>
                              </div>

                              <div className="flex items-center justify-end gap-1.5 pt-1" onClick={e => e.stopPropagation()}>
                                <button
                                  type="button"
                                  onClick={() => setSelectedLocalBillDetail(bill)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold bg-blue-50 text-blue-700 hover:bg-blue-100 cursor-pointer"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                  <span>View</span>
                                </button>
                                {!isCancelled && (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenEditExportBill(bill)}
                                    className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-50 cursor-pointer"
                                    title="Edit Bill"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                {canDeleteRecords && (
                                  <button
                                    type="button"
                                    onClick={() => setBillToDelete(bill)}
                                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                    title="Delete Bill"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Desktop Table View (>= 768px) */}
                  <div className="erp-desktop-only">
                    <DragScrollDiv className="overflow-x-auto">
                      {filteredLocalBills.length === 0 ? (
                        <div className="py-14 text-center text-slate-400 text-sm">
                          <FileText className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                          <p>No local bills found matching filters.</p>
                          <button
                            type="button"
                            onClick={() => handleOpenAddExportBill(localBillFilterPartyId !== 'all' ? localBillFilterPartyId : undefined, false, 'local')}
                            className="mt-3 text-xs font-bold text-blue-600 hover:underline cursor-pointer"
                          >
                            + Add Local Bill
                          </button>
                        </div>
                      ) : (
                        <table className="w-full text-left text-xs sm:text-sm">
                          <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                            <tr>
                              <th className="py-3 px-3 text-center w-11 min-w-[44px] sticky left-0 z-20 bg-slate-50">
                                <input
                                  type="checkbox"
                                  checked={
                                    filteredLocalBills.length > 0 &&
                                    filteredLocalBills.every(b => selectedLocalBillIds.includes(b.id))
                                  }
                                  onChange={() => {
                                    const allIds = filteredLocalBills.map(b => b.id);
                                    const allSel = allIds.length > 0 && allIds.every(id => selectedLocalBillIds.includes(id));
                                    setSelectedLocalBillIds(allSel ? [] : allIds);
                                  }}
                                  className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                                  aria-label="Select all local bills"
                                />
                              </th>
                              <th className="py-3 px-4 sticky left-[44px] z-20 bg-slate-50 min-w-[115px] shadow-[4px_0_8px_-4px_rgba(15,23,42,0.12)]">Bill No</th>
                              <th className="py-3 px-4">Date</th>
                              <th className="py-3 px-4">Party</th>
                              <th className="py-3 px-4">Order No.</th>
                              <th className="py-3 px-4 text-right">Qty</th>
                              <th className="py-3 px-4 text-right">Amount</th>
                              <th className="py-3 px-4 text-right">Paid</th>
                              <th className="py-3 px-4 text-right">Balance</th>
                              <th className="py-3 px-4">Method</th>
                              <th className="py-3 px-4 text-center">Status / Type</th>
                              <th className="py-3 px-4 text-center">Actions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {filteredLocalBills.map(bill => {
                              const isCancelled = Boolean(bill.isCancelled);
                              const effAmt = isCancelled ? 0 : (Number(bill.billAmount) || 0);
                              const paid = isCancelled ? 0 : (Number(bill.paidAmount) || 0);
                              const bal = Math.max(0, effAmt - paid);
                              const isGive = bill.entryType === 'give';
                              const stickyBg = isCancelled ? 'bg-rose-50' : 'bg-white group-hover:bg-blue-50';
                              return (
                                <tr
                                  key={bill.id}
                                  onClick={() => setSelectedLocalBillDetail(bill)}
                                  className={`group ${
                                    isCancelled ? 'bg-rose-50/50 hover:bg-rose-50/80' : 'hover:bg-blue-50/40'
                                  } transition cursor-pointer`}
                                >
                                  <td className={`py-3.5 px-3 text-center w-11 min-w-[44px] sticky left-0 z-10 ${stickyBg}`} onClick={e => e.stopPropagation()}>
                                    <input
                                      type="checkbox"
                                      checked={selectedLocalBillIds.includes(bill.id)}
                                      onChange={() =>
                                        setSelectedLocalBillIds(prev =>
                                          prev.includes(bill.id) ? prev.filter(id => id !== bill.id) : [...prev, bill.id]
                                        )
                                      }
                                      className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                                      aria-label={`Select local bill ${bill.billNo}`}
                                    />
                                  </td>
                                  <td className={`py-3.5 px-4 font-mono font-black sticky left-[44px] z-10 min-w-[115px] shadow-[4px_0_8px_-4px_rgba(15,23,42,0.12)] whitespace-nowrap ${stickyBg}`}>
                                    <span className={`inline-flex items-center gap-1 ${isCancelled ? 'line-through text-rose-700' : 'text-blue-700'}`}>
                                      <span>Bill No. {stripHashes(bill.billNo)}</span>
                                      {(bill.attachments?.length || 0) > 0 && <Paperclip className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
                                      {bill.billCategory === 'material_receipt' && (
                                        <span className="px-1.5 py-0.5 rounded bg-violet-100 text-violet-800 text-[9px] font-black uppercase">
                                          MAT
                                        </span>
                                      )}
                                    </span>
                                  </td>
                                  <td className="py-3.5 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                                    {formatKhataDateTime(bill.date, bill.createdAt).split(' - ')[0]}
                                  </td>
                                  <td className="py-3.5 px-4 font-bold text-slate-900">
                                    <div>
                                      {bill.companyName || 'Unassigned'}
                                      {(!bill.partyId || bill.companyName === 'Unassigned') && (
                                        <span className="ml-1.5 inline-flex items-center rounded-md border border-slate-300 bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                                          Unassigned
                                        </span>
                                      )}
                                    </div>
                                    {isCancelled && (
                                      <span className="block text-[10px] font-bold text-rose-700 mt-0.5">
                                        Goods for this bill were not delivered. Delivery was deleted.
                                      </span>
                                    )}
                                  </td>
                                  <td className="py-3.5 px-4 font-mono text-slate-600 whitespace-nowrap">{bill.orderNo || '-'}</td>
                                  <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                                    {isCancelled ? (
                                      <div>
                                        <span>0</span>
                                        <span className="block text-[10px] line-through text-slate-400">
                                          {(Number(bill.originalTotalPairs ?? bill.totalPairs) || 0).toLocaleString()}
                                        </span>
                                      </div>
                                    ) : (
                                      (Number(bill.totalPairs) || 0).toLocaleString()
                                    )}
                                  </td>
                                  <td className={`py-3.5 px-4 text-right font-mono tabular-nums font-black whitespace-nowrap ${
                                    isCancelled ? 'text-rose-700' : isBillOnYouGaveSide(bill) ? YOU_GAVE_TEXT_CLASS : YOU_GOT_TEXT_CLASS
                                  }`}>
                                    {isCancelled ? (
                                      <div>
                                        <span className="text-rose-700">{formatCurrency(0, settings.currency)}</span>
                                        <span className="block text-[10px] font-normal line-through text-slate-400">
                                          {formatCurrency(bill.originalBillAmount ?? bill.billAmount, settings.currency)}
                                        </span>
                                      </div>
                                    ) : (
                                      formatCurrency(bill.billAmount, settings.currency)
                                    )}
                                  </td>
                                  <td className="py-3.5 px-4 text-right font-mono tabular-nums text-emerald-700 font-bold whitespace-nowrap">
                                    {formatCurrency(paid, settings.currency)}
                                  </td>
                                  <td className={`py-3.5 px-4 text-right font-mono tabular-nums font-bold whitespace-nowrap ${getBalanceColor(isGive ? -bal : bal).textClass}`}>
                                    {formatCurrency(bal, settings.currency)}
                                  </td>
                                  <td className="py-3.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                                    {isCancelled ? 'Cancelled' : bill.status === 'paid' ? 'Paid / Cash' : 'Credit / Ledger'}
                                  </td>
                                  <td className="py-3.5 px-4 text-center whitespace-nowrap">
                                    {isCancelled ? (
                                      <span className="inline-flex items-center rounded-full bg-rose-600 px-2.5 py-0.5 text-[10px] font-black uppercase text-white">
                                        DELIVERY CANCELLED
                                      </span>
                                    ) : (
                                      <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10px] font-black uppercase ${
                                        bill.status === 'paid'
                                          ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                                          : 'bg-rose-100 text-rose-800 border-rose-300'
                                      }`}>
                                        {bill.status === 'paid' ? 'PAID' : 'UNPAID'} · {isGive ? 'Purchase' : 'Sale'}
                                      </span>
                                    )}
                                  </td>
                                  <td className="py-3.5 px-4 text-center" onClick={e => e.stopPropagation()}>
                                    <div className="flex items-center justify-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => setSelectedLocalBillDetail(bill)}
                                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-bold bg-blue-50 text-blue-700 hover:bg-blue-100 cursor-pointer"
                                        title="View Bill"
                                      >
                                        <Eye className="w-3.5 h-3.5" />
                                        <span>View</span>
                                      </button>
                                      {!isCancelled && (
                                        <button
                                          type="button"
                                          onClick={() => handleOpenEditExportBill(bill)}
                                          className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-50 cursor-pointer"
                                          title="Edit Bill"
                                        >
                                          <Pencil className="w-3.5 h-3.5" />
                                        </button>
                                      )}
                                      {canDeleteRecords && (
                                        <button
                                          type="button"
                                          onClick={() => setBillToDelete(bill)}
                                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                          title="Delete Bill"
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      )}
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      )}
                    </DragScrollDiv>
                  </div>

                  {/* Local Receive Bills Strip */}
                  {(() => {
                    const q = localBillSearch.trim().toLowerCase();
                    const filteredRcv = scopedLocalReceiveBills
                      .filter(r => {
                        if (localBillFilterPartyId === '__unassigned__') {
                          if (r.partyId && r.partyId.trim() !== '') return false;
                        } else if (localBillFilterPartyId !== 'all' && r.partyId !== localBillFilterPartyId) {
                          return false;
                        }
                        if (localBillDateFrom && r.date < localBillDateFrom) return false;
                        if (localBillDateTo && r.date > localBillDateTo) return false;
                        if (q) {
                          return (
                            r.billNo.toLowerCase().includes(q) ||
                            (r.partyName || 'Unassigned').toLowerCase().includes(q) ||
                            (r.orderNo || '').toLowerCase().includes(q) ||
                            (r.description || '').toLowerCase().includes(q)
                          );
                        }
                        return true;
                      })
                      .slice()
                      .sort((a, b) => toSortableDateTime(b.date, b.createdAt).localeCompare(toSortableDateTime(a.date, a.createdAt)));
                    if (filteredRcv.length === 0) return null;
                    return (
                      <div className="border-t border-indigo-200 bg-indigo-50/40 p-4 space-y-2">
                        <div className="flex items-center justify-between">
                          <h5 className="text-xs font-black uppercase tracking-wide text-indigo-800">
                            Receive Bills ({filteredRcv.length}) — Received Bills
                          </h5>
                        </div>
                        {(() => {
                          const allIds = filteredRcv.map(r => r.id);
                          const activeSelected = selectedLocalReceiveBillIds.filter(id => allIds.includes(id));
                          return (
                            <BulkDeleteBar
                              selectedCount={activeSelected.length}
                              totalCount={allIds.length}
                              itemLabel="receive bills"
                              onToggleSelectAll={() =>
                                setSelectedLocalReceiveBillIds(
                                  activeSelected.length === allIds.length && allIds.length > 0 ? [] : allIds
                                )
                              }
                              onClearSelection={() => setSelectedLocalReceiveBillIds([])}
                              onDeleteSelected={() => setIsBulkLocalReceiveBillDeleteOpen(true)}
                            />
                          );
                        })()}
                        {/* Mobile Card View (< 768px) */}
                        <div className="erp-mobile-only space-y-2.5">
                          {filteredRcv.map(rb => {
                            const pairs = rb.totalPairs ?? rb.qty ?? 0;
                            const isPaid = rb.status === 'paid';
                            return (
                              <div
                                key={`mob-loc-rcv-${rb.id}`}
                                onClick={() => setSelectedReceiveBillDetail(rb)}
                                className="rounded-xl border border-indigo-200 bg-white p-3.5 shadow-2xs space-y-2 cursor-pointer active:bg-indigo-50/40"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="flex items-start gap-2 min-w-0">
                                    <input
                                      type="checkbox"
                                      checked={selectedLocalReceiveBillIds.includes(rb.id)}
                                      onClick={e => e.stopPropagation()}
                                      onChange={() =>
                                        setSelectedLocalReceiveBillIds(prev =>
                                          prev.includes(rb.id) ? prev.filter(id => id !== rb.id) : [...prev, rb.id]
                                        )
                                      }
                                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer shrink-0"
                                      aria-label={`Select receive bill ${rb.billNo}`}
                                    />
                                    <div className="min-w-0">
                                      <span className="font-mono text-sm font-black text-indigo-700 block">{rb.billNo}</span>
                                      <span className="font-mono text-[11px] text-slate-500">{formatDDMMYYYY(rb.date || rb.receiveDate)}</span>
                                    </div>
                                  </div>
                                  <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase shrink-0 ${
                                    isPaid
                                      ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                                      : 'bg-rose-100 text-rose-800 border-rose-300'
                                  }`}>
                                    {isPaid ? 'Paid' : 'Unpaid'}
                                  </span>
                                </div>
                                <div className="font-bold text-sm text-slate-900 erp-wrap-text">{rb.partyName || 'Unassigned'}</div>
                                <div className="grid grid-cols-3 gap-2 text-xs">
                                  <div className="rounded-lg bg-slate-50 border border-slate-200 px-2 py-1.5">
                                    <span className="text-[9px] font-bold uppercase text-slate-500 block">ORDER</span>
                                    <span className="font-mono font-bold text-slate-700">{rb.orderNo || '-'}</span>
                                  </div>
                                  <div className="rounded-lg bg-slate-50 border border-slate-200 px-2 py-1.5">
                                    <span className="text-[9px] font-bold uppercase text-slate-500 block">PAIRS</span>
                                    <span className="font-mono font-bold text-slate-700">{pairs > 0 ? pairs.toLocaleString() : '-'}</span>
                                  </div>
                                  <div className="rounded-lg bg-indigo-50 border border-indigo-200 px-2 py-1.5">
                                    <span className="text-[9px] font-bold uppercase text-indigo-700 block">AMOUNT</span>
                                    <span className="font-mono font-black text-indigo-800">{formatCurrency(rb.amount, settings.currency)}</span>
                                  </div>
                                </div>
                                <div className="flex items-center justify-end gap-1.5 pt-1" onClick={e => e.stopPropagation()}>
                                  <button
                                    type="button"
                                    onClick={() => setSelectedReceiveBillDetail(rb)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold bg-indigo-50 text-indigo-700 hover:bg-indigo-100 cursor-pointer"
                                  >
                                    <Eye className="w-3.5 h-3.5" />
                                    <span>View</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleOpenEditReceiveBill(rb)}
                                    className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-50 cursor-pointer"
                                    title="Edit Bill"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  {canDeleteRecords && (
                                    <button
                                      type="button"
                                      onClick={() => setReceiveBillToDelete(rb)}
                                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                      title="Delete Bill"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        {/* Desktop Table View (>= 768px) */}
                        <div className="erp-desktop-only">
                          <DragScrollDiv className="overflow-x-auto">
                            <table className="w-full text-left text-xs bg-white rounded-xl border border-indigo-200 overflow-hidden">
                              <thead className="bg-indigo-50 border-b border-indigo-200 text-indigo-900 font-bold">
                                <tr>
                                  <th className="py-2.5 px-3 text-center w-9">
                                    <input
                                      type="checkbox"
                                      checked={
                                        filteredRcv.length > 0 &&
                                        filteredRcv.every(r => selectedLocalReceiveBillIds.includes(r.id))
                                      }
                                      onChange={() => {
                                        const allIds = filteredRcv.map(r => r.id);
                                        const allSel = allIds.length > 0 && allIds.every(id => selectedLocalReceiveBillIds.includes(id));
                                        setSelectedLocalReceiveBillIds(allSel ? [] : allIds);
                                      }}
                                      className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                                      aria-label="Select all local receive bills"
                                    />
                                  </th>
                                  <th className="py-2.5 px-3">Bill No.</th>
                                  <th className="py-2.5 px-3">Date</th>
                                  <th className="py-2.5 px-3">Party</th>
                                  <th className="py-2.5 px-3">Order No.</th>
                                  <th className="py-2.5 px-3 text-right">Total Pairs</th>
                                  <th className="py-2.5 px-3 text-right">Bill Amount</th>
                                  <th className="py-2.5 px-3 text-center">Status</th>
                                  <th className="py-2.5 px-3 text-center">Actions</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-indigo-100">
                                {filteredRcv.map(rb => {
                                  const pairs = rb.totalPairs ?? rb.qty ?? 0;
                                  const isPaid = rb.status === 'paid';
                                  return (
                                    <tr
                                      key={rb.id}
                                      onClick={() => setSelectedReceiveBillDetail(rb)}
                                      className="hover:bg-indigo-50/50 cursor-pointer"
                                    >
                                      <td className="py-2.5 px-3 text-center" onClick={e => e.stopPropagation()}>
                                        <input
                                          type="checkbox"
                                          checked={selectedLocalReceiveBillIds.includes(rb.id)}
                                          onChange={() =>
                                            setSelectedLocalReceiveBillIds(prev =>
                                              prev.includes(rb.id) ? prev.filter(id => id !== rb.id) : [...prev, rb.id]
                                            )
                                          }
                                          className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                                          aria-label={`Select receive bill ${rb.billNo}`}
                                        />
                                      </td>
                                      <td className="py-2.5 px-3 font-mono font-black text-indigo-700">
                                        <span className="inline-flex items-center gap-1">
                                          <span>{rb.billNo}</span>
                                          {(rb.attachments?.length || 0) > 0 && <Paperclip className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
                                        </span>
                                      </td>
                                      <td className="py-2.5 px-3 font-mono text-slate-600">{formatDDMMYYYY(rb.date || rb.receiveDate)}</td>
                                      <td className="py-2.5 px-3 font-bold text-slate-900">{rb.partyName || 'Unassigned'}</td>
                                      <td className="py-2.5 px-3 font-mono text-slate-600">{rb.orderNo || '-'}</td>
                                      <td className="py-2.5 px-3 text-right font-mono text-slate-700">
                                        {pairs > 0 ? pairs.toLocaleString() : '-'}
                                      </td>
                                      <td className="py-2.5 px-3 text-right font-mono font-black text-indigo-700">
                                        {formatCurrency(rb.amount, settings.currency)}
                                      </td>
                                      <td className="py-2.5 px-3 text-center">
                                        <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${
                                          isPaid
                                            ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                                            : 'bg-rose-100 text-rose-800 border-rose-300'
                                        }`}>
                                          {isPaid ? 'Paid' : 'Unpaid'}
                                        </span>
                                      </td>
                                      <td className="py-2.5 px-3 text-center" onClick={e => e.stopPropagation()}>
                                        <div className="flex items-center justify-center gap-1.5">
                                          <button
                                            type="button"
                                            onClick={() => setSelectedReceiveBillDetail(rb)}
                                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-bold bg-indigo-50 text-indigo-700 hover:bg-indigo-100 cursor-pointer"
                                            title="View Bill"
                                          >
                                            <Eye className="w-3.5 h-3.5" />
                                            <span>View</span>
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => handleOpenEditReceiveBill(rb)}
                                            className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-50 cursor-pointer"
                                            title="Edit Bill"
                                          >
                                            <Pencil className="w-3.5 h-3.5" />
                                          </button>
                                          {canDeleteRecords && (
                                            <button
                                              type="button"
                                              onClick={() => setReceiveBillToDelete(rb)}
                                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                              title="Delete Bill"
                                            >
                                              <Trash2 className="w-3.5 h-3.5" />
                                            </button>
                                          )}
                                        </div>
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </DragScrollDiv>
                        </div>
                      </div>
                    );
                  })()}
                </div>
              </div>
              )}
          </div>
        )}

        {/* =====================================================================
            EXPORT LEDGER VIEW (LIGHT / BLUE / WHITE THEME • 4-PAGE FLOW)
            ===================================================================== */}
        {ledgerMode === 'export' && isExportUnlocked && (
          <div className="space-y-2.5 w-full min-w-0">
            {/* V48 Row 1 + Row 2 Separated Switch Bar (Hidden on bill detail/preview or full-screen list) */}
            {(exportView === 'list' || exportView === 'party_khata') && !(exportTab === 'party' && isExportListFullScreen) && (
            <div className="space-y-2.5 w-full min-w-0">
              <DragScrollDiv className="bg-white rounded-none sm:rounded-xl border-b sm:border border-slate-200 px-2.5 sm:px-3 py-2 shadow-2xs flex flex-nowrap items-center justify-between gap-2 w-full min-w-0 overflow-x-auto">
                <div className="flex flex-nowrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedExportPartyId(null);
                      setIsExportListFullScreen(false);
                      setShowExportPanelEntries(false);
                      setLedgerMode('home');
                      setIsExportUnlocked(false);
                    }}
                    title="Ledger Workspace Home"
                    aria-label="Ledger Workspace Home"
                    className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-slate-50 border border-slate-200 text-slate-700 hover:bg-blue-50 hover:text-blue-700 transition cursor-pointer shrink-0"
                  >
                    <Home className="w-4 h-4 shrink-0" />
                  </button>
                  <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5 gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={handleOpenLocalLedger}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-slate-600 hover:text-slate-900 hover:bg-white text-[13px] sm:text-[14px] font-bold transition cursor-pointer whitespace-nowrap"
                    >
                      <Building2 className="w-3.5 h-3.5" />
                      <span>Local</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleOpenExportLedger}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-blue-600 text-white text-[13px] sm:text-[14px] font-bold shadow-xs cursor-pointer whitespace-nowrap"
                    >
                      <Globe2 className="w-3.5 h-3.5" />
                      <span>Export</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleOpenAdvanceLedger}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-blue-700 hover:text-blue-900 hover:bg-white text-[13px] sm:text-[14px] font-bold transition cursor-pointer whitespace-nowrap"
                    >
                      <Coins className="w-3.5 h-3.5" />
                      <span>Advance</span>
                    </button>
                  </div>
                </div>

                <div className="hidden lg:flex flex-nowrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleOpenAddExportBill(selectedExportParty?.id)}
                    title="New Bill"
                    aria-label="New Bill"
                    className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg text-[13px] font-bold bg-blue-600 hover:bg-blue-700 text-white transition cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <FileText className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenAddExportPayment(selectedExportParty?.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[13px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white transition cursor-pointer whitespace-nowrap"
                  >
                    <ArrowDownLeft className="w-3.5 h-3.5" />
                    <span>Payment</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenAddReceiveBill('export', selectedExportParty?.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[13px] font-bold bg-indigo-600 hover:bg-indigo-700 text-white transition cursor-pointer whitespace-nowrap"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>Receive Bill</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setReportPromptScope('export')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[13px] font-bold bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 transition cursor-pointer whitespace-nowrap"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>View Report</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPdfPromptScope('export')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[13px] font-bold bg-white hover:bg-blue-50 text-blue-800 border border-blue-300 transition cursor-pointer whitespace-nowrap"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPdfCenterPartyId(selectedExportParty?.id || exportParties[0]?.id || '');
                      setPdfCenterBillId(
                        previewBill?.id || selectedBillDetail?.id || unifiedExportBills[0]?.id || ''
                      );
                      setIsAllPdfCentreOpen(true);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[13px] font-bold bg-white hover:bg-blue-50 text-blue-800 border border-blue-300 transition cursor-pointer whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>PDF Centre</span>
                  </button>
                </div>
              </DragScrollDiv>

              {/* V48 Row 2: Separated Large [ PARTIES ] [ BILLS ] Switch Bar */}
              <div className="px-2.5 sm:px-0">
                <div className="grid grid-cols-2 gap-2.5 bg-white rounded-xl border border-slate-200 p-1.5 shadow-2xs">
                  <button
                    type="button"
                    onClick={() => {
                      setExportTab('party');
                      setSelectedExportPartyId(null);
                      setExportView('list');
                    }}
                    className={`py-2.5 px-3 rounded-lg text-xs sm:text-sm font-black tracking-wide uppercase transition cursor-pointer flex items-center justify-center gap-1.5 ${
                      exportTab === 'party'
                        ? 'bg-blue-700 text-white shadow-xs'
                        : 'bg-blue-50 text-blue-800 border border-blue-200 hover:bg-blue-100'
                    }`}
                  >
                    <span>PARTIES ({exportParties.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setBillFilterCompanyId('all');
                      setSelectedExportPartyId(null);
                      setExportView('list');
                      setExportTab('bill');
                    }}
                    className={`py-2.5 px-3 rounded-lg text-xs sm:text-sm font-black tracking-wide uppercase transition cursor-pointer flex items-center justify-center gap-1.5 ${
                      exportTab === 'bill'
                        ? 'bg-blue-700 text-white shadow-xs'
                        : 'bg-blue-50 text-blue-800 border border-blue-200 hover:bg-blue-100'
                    }`}
                  >
                    <FileText className="w-4 h-4" />
                    <span>BILLS ({unifiedExportBills.length})</span>
                  </button>
                </div>
              </div>
            </div>
            )}

            {/* ===============================================================
                V34 WHITE APP SHELL FOR EXPORT PARTIES: MOBILE FULL-SCREEN TRANSITION, DESKTOP SPLIT
                =============================================================== */}
            {(exportView === 'list' || exportView === 'party_khata') && (
              <>
                {exportTab === 'party' && (() => {
                  const activeExportCatName = isExportCombineActive
                    ? 'Parties'
                    : partyCategoryTab === 'all'
                      ? 'Parties'
                      : exportCategoryOptions.find(c => c.key === partyCategoryTab)?.name || 'Parties';

                  return (
                  <div className="flex flex-col lg:flex-row gap-3 items-stretch w-full min-w-0">
                    {/* LEFT SIDE (Split View on Desktop, Full-Height White App Shell on Mobile): EXPORT PARTIES LIST */}
                    <div className={`bg-white rounded-none sm:rounded-2xl border-0 sm:border border-slate-200 shadow-xs overflow-hidden flex-col w-full min-w-0 ${
                      selectedExportParty && !isExportListFullScreen ? 'hidden lg:flex lg:w-[38%] lg:shrink-0' : 'flex lg:flex-1'
                    } ${
                      isExportListFullScreen
                        ? 'h-[calc(100dvh-7.25rem)] md:h-[calc(100dvh-2rem)] lg:h-[calc(100dvh-2.5rem)]'
                        : 'h-[calc(100dvh-13.5rem)] md:h-[calc(100dvh-11.5rem)] lg:h-[calc(100dvh-9.5rem)]'
                    }`}>
                      {/* 1. Compact Blue App Header: [ < ] Party + Export Pill + Quick Actions */}
                      <div className="bg-blue-700 text-white px-3.5 py-3 shrink-0 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <button
                            type="button"
                            onClick={e => {
                              e.stopPropagation();
                              if (isExportListFullScreen) {
                                setIsExportListFullScreen(false);
                              } else {
                                setSelectedExportPartyId(null);
                                setShowExportPanelEntries(false);
                                setLedgerMode('home');
                                setIsExportUnlocked(false);
                              }
                            }}
                            className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer shrink-0 transition"
                            title={isExportListFullScreen ? 'Back to Split View' : 'Back to Ledger Home'}
                            aria-label={isExportListFullScreen ? 'Back to Split View' : 'Back to Ledger Home'}
                          >
                            <ArrowLeft className="w-5 h-5" />
                          </button>
                          <div className="flex items-center gap-2 min-w-0">
                            <h3 className="text-[18px] font-bold tracking-tight truncate">
                              Party
                            </h3>
                            <span className="px-2 py-0.5 rounded-full bg-white/20 text-[11px] font-bold text-white whitespace-nowrap">
                              Export
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setBillFilterCompanyId('all');
                              setSelectedExportPartyId(null);
                              setIsExportListFullScreen(false);
                              setExportView('list');
                              setExportTab('bill');
                            }}
                            title="Old Bills List"
                            aria-label="Bill"
                            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 text-white text-[12px] font-black tracking-wide cursor-pointer whitespace-nowrap transition"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span>BILL</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenAddExportCompany(customCatById.get(partyCategoryTab)?.id)}
                            title="New Party"
                            aria-label="New Party"
                            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-white text-blue-800 hover:bg-blue-50 text-[12px] font-black tracking-wide cursor-pointer whitespace-nowrap shadow-xs transition"
                          >
                            <Plus className="w-3.5 h-3.5 stroke-[2.75]" />
                            <span>PARTY</span>
                          </button>
                          {!isExportListFullScreen && (
                            <button
                              type="button"
                              onClick={() => setIsExportListFullScreen(true)}
                              title="Expand List"
                              aria-label="Expand List"
                              className="hidden lg:inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/20 hover:bg-white/30 border border-white/35 text-white cursor-pointer shrink-0 transition"
                            >
                              <Maximize2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* 2. Clean White Category Tabs Strip: Customers / Suppliers / Banks / All + Custom */}
                      <div
                        onScroll={() => {
                          if (categoryActionMenu) setCategoryActionMenu(null);
                        }}
                        className="bg-white border-b border-slate-200 px-2.5 flex items-center gap-1 overflow-x-auto no-scrollbar shrink-0"
                      >
                        {exportCategoryOptions.map(cat => {
                          const isActive = !isExportCombineActive && partyCategoryTab === cat.key;
                          return (
                            <div
                              key={cat.key}
                              onPointerDown={e => startCatLongPress('export', cat.key, e.currentTarget)}
                              onPointerUp={clearCatLongPress}
                              onPointerLeave={clearCatLongPress}
                              onPointerCancel={clearCatLongPress}
                              className={`group relative inline-flex items-center gap-0.5 px-2.5 py-2.5 text-[13px] font-bold transition shrink-0 border-b-[3px] ${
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
                                  setExportCombinedCategoryKeys(null);
                                  setPartyCategoryTab(cat.key);
                                }}
                                className="inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                              >
                                <span>{cat.name}</span>
                                <span className={`text-[11px] font-mono ${isActive ? 'text-blue-700' : 'text-slate-400'}`}>
                                  ({cat.count})
                                </span>
                              </button>
                              <button
                                type="button"
                                onPointerDown={e => e.stopPropagation()}
                                onClick={e => {
                                  e.stopPropagation();
                                  openCategoryActionMenu('export', cat.key, e.currentTarget);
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
                            setExportCombinedCategoryKeys(null);
                            setPartyCategoryTab('all');
                          }}
                          className={`px-3 py-2.5 text-[13px] font-bold transition cursor-pointer whitespace-nowrap shrink-0 border-b-[3px] ${
                            !isExportCombineActive && partyCategoryTab === 'all'
                              ? 'border-blue-700 text-blue-700 bg-blue-50/35 font-black'
                              : 'border-transparent text-slate-600 hover:text-blue-700 hover:bg-slate-50'
                          }`}
                        >
                          All ({categoryStats.counts.all})
                        </button>

                        <button
                          type="button"
                          onClick={() => handleOpenAddCustomCategory('export')}
                          title="Add Category"
                          aria-label="Add Category"
                          className="inline-flex items-center justify-center w-7 h-7 ml-1 rounded-lg bg-slate-100 hover:bg-blue-50 text-blue-700 cursor-pointer shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setCombinedEntriesScope('export')}
                          title="Combine Entries"
                          className={`inline-flex items-center gap-1 px-2 py-1 ml-1 rounded-lg text-[11px] font-bold cursor-pointer whitespace-nowrap shrink-0 transition border ${
                            isExportCombineActive
                              ? 'bg-blue-600 text-white border-blue-600'
                              : 'bg-white hover:bg-blue-50 border-slate-200 text-blue-700'
                          }`}
                        >
                          <Layers className="w-3 h-3" />
                          <span>Combine</span>
                        </button>
                      </div>

                      {/* 3. Hide Balance + 2 Summary Amount Boxes (You will give Red + You will get Green) */}
                      <div className="bg-white px-3.5 py-2.5 border-b border-slate-200 space-y-2 shrink-0">
                        {isAdminUser && duplicatePartyClusters.length > 0 && (
                          <div className="rounded-lg border border-blue-300 bg-blue-50 px-2.5 py-1.5 flex items-center justify-between gap-2 text-xs text-blue-900">
                            <div className="flex items-center gap-1.5">
                              <AlertTriangle className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                              <span><strong>{duplicatePartyClusters.length}</strong> duplicate parties</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => setIsMergeDuplicatesModalOpen(true)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
                            >
                              <GitMerge className="w-3 h-3" />
                              <span>Merge</span>
                            </button>
                          </div>
                        )}

                        {isExportCombineActive && (
                          <div className="rounded-lg bg-blue-50 border border-blue-200 px-2.5 py-1 flex items-center justify-between gap-2 text-xs">
                            <span className="font-bold text-blue-700 truncate">
                              Combined: {exportCombinedNames.join(' + ')} ({exportCompanyRows.length})
                            </span>
                            <button
                              type="button"
                              onClick={() => setExportCombinedCategoryKeys(null)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white hover:bg-rose-50 text-xs font-bold text-blue-800 hover:text-rose-700 cursor-pointer shrink-0"
                            >
                              <X className="w-3 h-3" />
                              <span>Clear</span>
                            </button>
                          </div>
                        )}

                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => setHideBalances(v => !v)}
                            className="inline-flex items-center gap-1.5 text-[12.5px] font-bold text-slate-600 hover:text-blue-700 cursor-pointer"
                          >
                            {hideBalances ? (
                              <Eye className="w-4 h-4 text-blue-600" />
                            ) : (
                              <EyeOff className="w-4 h-4 text-slate-500" />
                            )}
                            <span>{hideBalances ? 'Show Balance' : 'Hide Balance'}</span>
                          </button>

                          <span className="text-[11.5px] font-bold text-slate-500">
                            {exportCompanyRows.length} {activeExportCatName}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-2.5">
                          <div className="rounded-xl border border-red-200 bg-red-50/45 px-3 py-2 min-w-0">
                            <span className="text-[11px] font-bold text-slate-600 block">You will give</span>
                            <span className="text-[16px] sm:text-[17px] font-black font-mono tabular-nums text-[#DC2626] block truncate mt-0.5">
                              {hideBalances ? '•••••' : formatCurrency(categoryStats.totalWillGive, settings.currency)}
                            </span>
                          </div>
                          <div className="rounded-xl border border-green-200 bg-green-50/45 px-3 py-2 min-w-0">
                            <span className="text-[11px] font-bold text-slate-600 block">You will get</span>
                            <span className="text-[16px] sm:text-[17px] font-black font-mono tabular-nums text-[#16A34A] block truncate mt-0.5">
                              {hideBalances ? '•••••' : formatCurrency(categoryStats.totalWillGet, settings.currency)}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* 4. Search Bar (N Customers/Parties) + Filter + View Report + PDF */}
                      <div className="bg-white px-3.5 py-2.5 border-b border-slate-200 shrink-0">
                        <div className="flex items-center gap-2">
                          <div className="relative flex-1 min-w-0">
                            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                            <input
                              type="text"
                              placeholder={`Search ${exportCompanyRows.length} ${activeExportCatName}...`}
                              value={exportSearch}
                              onChange={e => setExportSearch(e.target.value)}
                              className="w-full pl-9 pr-7 py-2 text-[13.5px] rounded-xl border border-slate-300 bg-slate-50/70 focus:bg-white focus:border-blue-600 focus:outline-none"
                            />
                            {exportSearch && (
                              <button
                                type="button"
                                onClick={() => setExportSearch('')}
                                aria-label="Clear search"
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>

                          <div className="relative shrink-0">
                            <button
                              type="button"
                              onClick={e => {
                                e.stopPropagation();
                                setOpenBalanceFilterMenu(prev => (prev === 'export' ? null : 'export'));
                              }}
                              title="Filter Parties"
                              aria-label="Filter Parties"
                              className={`inline-flex items-center justify-center gap-1 h-9 px-2.5 rounded-xl border text-[12px] font-bold cursor-pointer transition ${
                                exportBalanceFilter !== 'all'
                                  ? 'bg-blue-700 text-white border-blue-700'
                                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                              }`}
                            >
                              <SlidersHorizontal className="w-3.5 h-3.5" />
                              <span className="hidden sm:inline">Filter</span>
                            </button>
                            {openBalanceFilterMenu === 'export' && (
                              <div
                                onClick={e => e.stopPropagation()}
                                className="absolute right-0 top-full mt-1.5 w-44 rounded-xl border border-slate-200 bg-white shadow-xl py-1 z-40"
                              >
                                {(
                                  [
                                    { key: 'all', label: 'All Parties' },
                                    { key: 'get', label: 'You Will Get' },
                                    { key: 'give', label: 'You Will Give' },
                                    { key: 'settled', label: 'Settled (0)' }
                                  ] as const
                                ).map(opt => (
                                  <button
                                    key={opt.key}
                                    type="button"
                                    onClick={() => {
                                      setExportBalanceFilter(opt.key);
                                      setOpenBalanceFilterMenu(null);
                                    }}
                                    className={`w-full px-3 py-2 text-left text-xs font-bold cursor-pointer flex items-center justify-between ${
                                      exportBalanceFilter === opt.key
                                        ? 'bg-blue-50 text-blue-700'
                                        : 'text-slate-700 hover:bg-slate-50'
                                    }`}
                                  >
                                    <span>{opt.label}</span>
                                    {exportBalanceFilter === opt.key && <CheckCircle2 className="w-3.5 h-3.5 text-blue-700" />}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => setReportPromptScope('export')}
                            title="View Report (With / Without Zero)"
                            aria-label="View Report"
                            className="inline-flex items-center justify-center gap-1 h-9 px-2.5 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-800 text-[12px] font-extrabold cursor-pointer shrink-0 transition"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span className="hidden sm:inline">Report</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setPdfPromptScope('export')}
                            title="Download PDF (With / Without Zero)"
                            aria-label="PDF"
                            className="inline-flex items-center justify-center gap-1 h-9 px-2.5 rounded-xl border border-blue-300 bg-white hover:bg-blue-50 text-blue-800 text-[12px] font-extrabold cursor-pointer shrink-0 transition"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span>PDF</span>
                          </button>
                        </div>
                      </div>

                      {exportCompanyRows.length > 0 && (() => {
                        const allIds = exportCompanyRows.map(r => r.party.id);
                        const activeSelected = selectedExportPartyIds.filter(id => allIds.includes(id));
                        return activeSelected.length > 0 ? (
                          <div className="px-4 py-1.5 border-b border-slate-200 bg-white shrink-0">
                            <BulkDeleteBar
                              selectedCount={activeSelected.length}
                              totalCount={allIds.length}
                              itemLabel="parties"
                              onToggleSelectAll={() =>
                                setSelectedExportPartyIds(
                                  activeSelected.length === allIds.length && allIds.length > 0 ? [] : allIds
                                )
                              }
                              onClearSelection={() => setSelectedExportPartyIds([])}
                              onDeleteSelected={() => setIsBulkExportPartyDeleteOpen(true)}
                            />
                          </div>
                        ) : null;
                      })()}

                      {/* 5. Scrollable Party List ONLY (No DragScrollDiv, locked horizontal axis) */}
                      <div
                        onScroll={() => {
                          if (partyActionMenu) setPartyActionMenu(null);
                        }}
                        className="flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y bg-white"
                      >
                        {exportCompanyRows.length === 0 ? (() => {
                          const activeCustomCat = customCatById.get(partyCategoryTab);
                          return (
                            <div className="py-14 px-4 text-center text-slate-400 text-[14px]">
                              <Globe2 className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                              <p>No parties found in this section.</p>
                              <button
                                type="button"
                                onClick={e => {
                                  e.stopPropagation();
                                  handleOpenAddExportCompany(activeCustomCat?.id);
                                }}
                                title={activeCustomCat ? `New ${activeCustomCat.name} Party` : 'New Party'}
                                aria-label={activeCustomCat ? `New ${activeCustomCat.name} Party` : 'New Party'}
                                className="mt-3 inline-flex items-center justify-center w-10 h-10 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 cursor-pointer"
                              >
                                <Plus className="w-4 h-4" />
                              </button>
                            </div>
                          );
                        })() : (
                          <div className="divide-y divide-slate-100">
                            {exportCompanyRows.map(row => {
                              const { party, balanceDue } = row;
                              const rowColor = getBalanceColor(balanceDue);
                              const isMissingScope = !party.ledgerScope;
                              const isSelectedRow = selectedExportParty?.id === party.id;
                              const lastActLabel = formatKhataDateTime(row.lastActivityDate, row.lastActivityTs);
                              const openPartyDetail = () => {
                                setSelectedExportPartyId(party.id);
                                setExportPartySubTab('entries');
                                setShowExportPanelEntries(true);
                                setIsExportListFullScreen(false);
                                setPartyKhataSearch('');
                                setMobileExportSearchOpen(false);
                                setExportLedgerDateFrom('');
                                setExportLedgerDateTo('');
                                setIsExportDateFilterOpen(false);
                                setExportView('party_khata');
                              };

                              return (
                                <div
                                  key={party.id}
                                  onClick={openPartyDetail}
                                  className={`px-4 py-3.5 transition cursor-pointer flex items-center justify-between gap-3 ${
                                    isSelectedRow
                                      ? 'bg-blue-50/90 ring-1 ring-inset ring-blue-300'
                                      : 'bg-white hover:bg-blue-50/40 active:bg-blue-50'
                                  }`}
                                >
                                  <div className="flex items-center gap-3 min-w-0 flex-1">
                                    <input
                                      type="checkbox"
                                      checked={selectedExportPartyIds.includes(party.id)}
                                      onChange={e => {
                                        e.stopPropagation();
                                        setSelectedExportPartyIds(prev =>
                                          prev.includes(party.id) ? prev.filter(id => id !== party.id) : [...prev, party.id]
                                        );
                                      }}
                                      onClick={e => e.stopPropagation()}
                                      className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer shrink-0"
                                      aria-label={`Select party ${party.name}`}
                                    />
                                    <div className="w-11 h-11 rounded-full border bg-blue-50 text-blue-700 border-blue-200 flex items-center justify-center text-[14px] font-black shrink-0">
                                      {getMonogram(party.name)}
                                    </div>
                                    <div className="min-w-0 flex-1">
                                      <div className="font-bold text-[15.5px] sm:text-[16px] text-slate-900 truncate leading-snug">
                                        {party.name}
                                      </div>
                                      <div className="text-[12px] font-medium text-slate-500 truncate mt-0.5">
                                        {lastActLabel || row.categoryLabel}
                                      </div>
                                      {isMissingScope && (
                                        <div
                                          onClick={e => e.stopPropagation()}
                                          className="mt-1 inline-flex items-center gap-1 text-[10px] font-bold text-slate-700"
                                        >
                                          <span>Set Scope:</span>
                                          <button
                                            type="button"
                                            onClick={e => {
                                              e.stopPropagation();
                                              updateParty(party.id, { ledgerScope: 'local' });
                                              showToast(`Moved "${party.name}" to Local Ledger`, 'success');
                                            }}
                                            className="px-1.5 py-0.5 rounded bg-blue-600 hover:bg-blue-700 text-white font-black cursor-pointer"
                                          >
                                            Local
                                          </button>
                                          <button
                                            type="button"
                                            onClick={e => {
                                              e.stopPropagation();
                                              updateParty(party.id, {
                                                ledgerScope: 'export',
                                                exportCategory: party.exportCategory || (party.type === 'supplier' ? 'supplier' : 'customer')
                                              });
                                              showToast(`Set "${party.name}" as Export Ledger`, 'success');
                                            }}
                                            className="px-1.5 py-0.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-black cursor-pointer"
                                          >
                                            Export
                                          </button>
                                        </div>
                                      )}
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-2 shrink-0">
                                    <div className="text-right whitespace-nowrap">
                                      <div className={`font-mono font-black text-[15.5px] sm:text-[16px] tabular-nums ${rowColor.textClass}`}>
                                        {hideBalances ? '•••••' : formatCurrency(Math.abs(balanceDue), settings.currency)}
                                      </div>
                                      <div className={`text-[12px] font-bold mt-0.5 ${rowColor.textClass}`}>
                                        {rowColor.shortHint}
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
                                            prev?.party.id === party.id && prev.scope === 'export'
                                              ? null
                                              : { party, scope: 'export', top, left }
                                          );
                                        }}
                                        title="Party Actions"
                                        aria-label={`Actions for ${party.name}`}
                                        className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 cursor-pointer"
                                      >
                                        <MoreVertical className="w-4 h-4" />
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>

                    </div>

                    {/* RIGHT SIDE (62% Expand on Desktop, V38 White-App Full-Screen on Mobile): EXPORT PARTY DETAIL */}
                    {selectedExportParty && !isExportListFullScreen && (() => {
                      const filteredLedgerRows = selectedExportLedgerRows.filter(row => {
                        if (partyKhataSearch.trim()) {
                          const q = partyKhataSearch.trim().toLowerCase();
                          return (
                            row.description.toLowerCase().includes(q) ||
                            row.billNo.toLowerCase().includes(q) ||
                            row.date.toLowerCase().includes(q)
                          );
                        }
                        return true;
                      });
                      const partyBal = getLiveBal(selectedExportParty);
                      const balColor = getBalanceColor(partyBal);
                      const exportTotals = selectedExportLedgerRows.reduce(
                        (acc, r) => {
                          if (!r.isCancelled) {
                            acc.gave += Number(r.billAmount) || 0;
                            acc.got += Number(r.paymentReceived) || 0;
                          }
                          return acc;
                        },
                        { gave: 0, got: 0 }
                      );

                      const handleBackFromExportParty = () => {
                        setMobileExportSearchOpen(false);
                        setIsExportDetailFullScreen(false);
                        if (returnToAllPartiesAfterDetail) {
                          setReturnToAllPartiesAfterDetail(false);
                          setSelectedExportPartyId(null);
                          setExportView('list');
                          setLedgerMode('all_parties');
                        } else {
                          setSelectedExportPartyId(null);
                          setExportView('list');
                        }
                      };

                      const handleOpenExportRow = (row: (typeof filteredLedgerRows)[number]) => {
                        if (row.linkedBill) {
                          const linked = row.linkedBill;
                          requestBillUnlock(() => {
                            setSelectedBillDetail(linked);
                            setBillBackTarget('party_khata');
                            setIsAddingBillAddress(false);
                            setExportView('bill_detail');
                          });
                        } else if (row.isReceiveBill && row.rawTx?.receiveBillId) {
                          const rb = receiveBills.find(r => r.id === row.rawTx!.receiveBillId);
                          if (rb) requestBillUnlock(() => setSelectedReceiveBillDetail(rb));
                        } else if (row.rawTx && !row.isReceiveBill) {
                          handleOpenEditKhataTx(row.rawTx);
                        }
                      };

                      return (
                        <>
                          {/* MOBILE ONLY (V38): Full-Screen White-App Export Party Detail */}
                          <div className={isExportDetailFullScreen ? 'hidden' : 'lg:hidden fixed inset-0 z-[45] bg-white flex flex-col overflow-hidden'}>
                            {/* 1. Top Blue Header: [ < ] + Centered Bold Party Name + [ Expand ] [ BILL ] [ + PARTY ] */}
                            <div className="px-3 py-2.5 bg-blue-700 text-white grid grid-cols-[auto_1fr_auto] items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={handleBackFromExportParty}
                                className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer shrink-0"
                                title="Back"
                                aria-label="Back"
                              >
                                <ArrowLeft className="w-5 h-5" />
                              </button>
                              <h2 className="text-[16px] font-black text-white text-center truncate px-1">
                                {selectedExportParty.name}
                              </h2>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => setIsExportDetailFullScreen(true)}
                                  title="Full Screen Ledger"
                                  aria-label="Full Screen Ledger"
                                  className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 text-white cursor-pointer"
                                >
                                  <Maximize2 className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setBillFilterCompanyId('all');
                                    setSelectedExportPartyId(null);
                                    setIsExportListFullScreen(false);
                                    setIsExportDetailFullScreen(false);
                                    setExportView('list');
                                    setExportTab('bill');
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
                                  onClick={() => handleOpenAddExportCompany(customCatById.get(partyCategoryTab)?.id)}
                                  title="New Party"
                                  aria-label="New Party"
                                  className="h-8 px-2 rounded-lg bg-white text-blue-800 hover:bg-blue-50 inline-flex items-center gap-1 text-[11px] font-black cursor-pointer whitespace-nowrap shadow-xs"
                                >
                                  <Plus className="w-3.5 h-3.5 stroke-[2.75]" />
                                  <span>PARTY</span>
                                </button>
                              </div>
                            </div>

                            {/* 2. Prominent Centered Total Balance + YOU WILL GET / YOU WILL GIVE */}
                            <div className="bg-white px-4 py-3 border-b border-slate-200 flex flex-col items-center justify-center text-center shrink-0">
                              <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-500">
                                TOTAL BALANCE
                              </span>
                              <span className={`text-[24px] font-black font-mono tabular-nums leading-tight mt-0.5 ${balColor.textClass}`}>
                                {formatCurrency(Math.abs(partyBal), settings.currency)}
                              </span>
                              <span className={`text-[11px] font-black uppercase tracking-wide mt-0.5 ${balColor.textClass}`}>
                                {partyBal > 0 ? 'YOU WILL GET' : partyBal < 0 ? 'YOU WILL GIVE' : 'SETTLED'}
                              </span>
                            </div>

                            {/* 3. 5 Action Options in 1 Line: Report | PDF | Reminder | SMS | Search */}
                            <div className="grid grid-cols-5 bg-white border-b border-slate-200 shrink-0">
                              <button
                                type="button"
                                onClick={() => setFullScreenPartyScope('export')}
                                className="py-2.5 px-1 flex flex-col items-center justify-center gap-1 text-blue-700 hover:bg-blue-50/60 active:bg-blue-50 cursor-pointer border-r border-slate-100"
                              >
                                <Eye className="w-4 h-4" />
                                <span className="text-[11px] font-bold text-slate-700">Report</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  downloadExportPartyKhataPdf({
                                    party: selectedExportParty,
                                    rows: selectedExportLedgerRows,
                                    liveBalance: partyBal,
                                    ledgerLabel: 'EXPORT LEDGER',
                                    settings
                                  });
                                  showToast(`Opened ${selectedExportParty.name} PDF`);
                                }}
                                className="py-2.5 px-1 flex flex-col items-center justify-center gap-1 text-blue-700 hover:bg-blue-50/60 active:bg-blue-50 cursor-pointer border-r border-slate-100"
                              >
                                <FileText className="w-4 h-4" />
                                <span className="text-[11px] font-bold text-slate-700">PDF</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenReminderModal(selectedExportParty)}
                                className="py-2.5 px-1 flex flex-col items-center justify-center gap-1 text-blue-700 hover:bg-blue-50/60 active:bg-blue-50 cursor-pointer border-r border-slate-100"
                              >
                                <Bell className="w-4 h-4" />
                                <span className="text-[11px] font-bold text-slate-700">Reminder</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenSmsModal(selectedExportParty)}
                                className="py-2.5 px-1 flex flex-col items-center justify-center gap-1 text-blue-700 hover:bg-blue-50/60 active:bg-blue-50 cursor-pointer border-r border-slate-100"
                              >
                                <MessageCircle className="w-4 h-4" />
                                <span className="text-[11px] font-bold text-slate-700">SMS</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setMobileExportSearchOpen(v => !v)}
                                className={`py-2.5 px-1 flex flex-col items-center justify-center gap-1 cursor-pointer transition ${
                                  mobileExportSearchOpen || partyKhataSearch.trim()
                                    ? 'bg-blue-50 text-blue-800'
                                    : 'text-blue-700 hover:bg-blue-50/60'
                                }`}
                              >
                                <Search className="w-4 h-4" />
                                <span className="text-[11px] font-bold text-slate-700">Search</span>
                              </button>
                            </div>

                            {/* Sub-Tabs: Entries (M) | ALL BILLS (N) | + Create Bill */}
                            <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-200 flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => setExportPartySubTab('entries')}
                                className={`flex-1 py-1.5 rounded-lg text-xs font-black transition cursor-pointer ${
                                  exportPartySubTab === 'entries'
                                    ? 'bg-blue-700 text-white shadow-2xs'
                                    : 'bg-white text-slate-600 border border-slate-200'
                                }`}
                              >
                                Entries ({filteredLedgerRows.length})
                              </button>
                              <button
                                type="button"
                                onClick={() => setExportPartySubTab('bills')}
                                className={`flex-1 py-1.5 rounded-lg text-xs font-black transition cursor-pointer ${
                                  exportPartySubTab === 'bills'
                                    ? 'bg-blue-700 text-white shadow-2xs'
                                    : 'bg-white text-blue-700 border border-blue-200'
                                }`}
                              >
                                ALL BILLS ({selectedExportPartyBills.length})
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenAddExportBill(selectedExportParty.id, false, 'export')}
                                className="py-1.5 px-2.5 rounded-lg text-xs font-black bg-emerald-600 hover:bg-emerald-700 text-white inline-flex items-center gap-1 cursor-pointer shrink-0 shadow-2xs whitespace-nowrap"
                              >
                                <Plus className="w-3.5 h-3.5 stroke-[2.75]" />
                                <span>Create Bill</span>
                              </button>
                            </div>

                            {(mobileExportSearchOpen || partyKhataSearch.trim()) && (
                              <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center gap-2 shrink-0">
                                <div className="relative flex-1 min-w-0">
                                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                                  <input
                                    type="text"
                                    placeholder="Search detail, bill no, date..."
                                    value={partyKhataSearch}
                                    onChange={e => setPartyKhataSearch(e.target.value)}
                                    autoFocus={mobileExportSearchOpen}
                                    className="w-full pl-8 pr-7 py-1.5 text-[12.5px] rounded-lg border border-slate-300 bg-white focus:border-blue-600 focus:outline-none"
                                  />
                                  {partyKhataSearch && (
                                    <button
                                      type="button"
                                      onClick={() => setPartyKhataSearch('')}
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
                                    setPartyKhataSearch('');
                                    setMobileExportSearchOpen(false);
                                  }}
                                  className="px-2 py-1 text-[11px] font-bold text-slate-600 hover:text-slate-900 cursor-pointer"
                                >
                                  Done
                                </button>
                              </div>
                            )}

                            {/* 4. Scrollable Entries OR Bills List ONLY (Outer screen stays locked) */}
                            <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain touch-pan-y bg-white">
                              {exportPartySubTab === 'bills' ? (
                                selectedExportPartyBills.length === 0 ? (
                                  <div className="py-14 px-4 text-center text-slate-400 text-[13px]">
                                    No bills found for {selectedExportParty.name}.
                                  </div>
                                ) : (
                                  <div className="divide-y divide-slate-100">
                                    {selectedExportPartyBills.map(bill => {
                                      const isCancelled = Boolean(bill.isCancelled);
                                      const isPaid = !isCancelled && bill.status === 'paid';
                                      const dateLabel = formatKhataDateTime(bill.date, bill.createdAt).split(' - ')[0];
                                      return (
                                        <div
                                          key={`mob-party-exp-bill-${bill.id}`}
                                          onClick={() => {
                                            requestBillUnlock(() => {
                                              setSelectedBillDetail(bill);
                                              setBillBackTarget('party_khata');
                                              setIsAddingBillAddress(false);
                                              setExportView('bill_detail');
                                            });
                                          }}
                                          className={`px-3.5 py-3 flex items-center justify-between gap-2 cursor-pointer ${
                                            isCancelled ? 'bg-rose-50/60' : 'bg-white active:bg-blue-50/70'
                                          }`}
                                        >
                                          <div className="min-w-0 flex-1">
                                            <div className="flex items-center gap-1.5 flex-wrap">
                                              <span className={`font-mono font-black text-sm ${isCancelled ? 'line-through text-rose-700' : 'text-blue-700'}`}>
                                                Bill No. {stripHashes(bill.billNo)}
                                              </span>
                                              <span className={`px-1.5 py-0.5 rounded text-[10px] font-black uppercase ${
                                                isCancelled ? 'bg-rose-600 text-white' : isPaid ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                                              }`}>
                                                {isCancelled ? 'CANCELLED' : isPaid ? 'PAID' : 'UNPAID'}
                                              </span>
                                            </div>
                                            <div className="text-[11px] font-semibold text-slate-500 mt-0.5">
                                              {dateLabel} &bull; QTY {(Number(bill.totalPairs) || 0).toLocaleString()} &bull; {bill.items?.length || 1} Items
                                            </div>
                                          </div>
                                          <div className="text-right shrink-0 whitespace-nowrap">
                                            <div className={`font-mono font-black text-sm ${
                                              isCancelled ? 'text-rose-700' : isBillOnYouGaveSide(bill) ? YOU_GAVE_TEXT_CLASS : YOU_GOT_TEXT_CLASS
                                            }`}>
                                              {formatCurrency(isCancelled ? 0 : bill.billAmount, settings.currency)}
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
                                  <div className="sticky top-0 z-10 bg-blue-50/95 border-b border-blue-200 px-3 py-2 flex items-center justify-between gap-2 text-[10.5px] font-extrabold uppercase tracking-wide text-blue-900">
                                    <div className="flex-1 min-w-0">Entries ({filteredLedgerRows.length})</div>
                                    <div className="flex items-center shrink-0">
                                      <div className="w-[82px] text-right text-[#DC2626]">YOU GAVE</div>
                                      <div className="w-[82px] text-right text-[#16A34A]">YOU GOT</div>
                                    </div>
                                  </div>

                                  {filteredLedgerRows.length === 0 ? (
                                    <div className="py-14 px-4 text-center text-slate-400 text-[13px]">
                                      No entries yet.
                                    </div>
                                  ) : (
                                    <div className="divide-y divide-slate-100">
                                      {filteredLedgerRows.map(row => {
                                        const clickable = Boolean(row.linkedBill || row.rawTx);
                                        const dateLabel = formatMobileKhataEntryDate(row.date);
                                        const timeLabel = formatMobileKhataEntryTime(row.createdAt);
                                        const disp = formatLedgerEntryDisplay({
                                          isRealBill: Boolean(row.isRealBill),
                                          billNo: row.billNo,
                                          detail: row.entryLabel || row.description,
                                          itemsCount: row.itemsCount,
                                          fallback: 'Entry'
                                        });
                                        const rowTitle = disp.billNoLabel
                                          ? [disp.billNoLabel, disp.itemsLabel, disp.detailText].filter(Boolean).join(' · ')
                                          : disp.detailText;
                                        const rowHasAttachment = Boolean(
                                          (row.linkedBill?.attachments && row.linkedBill.attachments.length > 0) ||
                                          (row.isReceiveBill && row.rawTx?.receiveBillId && (receiveBills.find(rb => rb.id === row.rawTx!.receiveBillId)?.attachments?.length || 0) > 0)
                                        );
                                        const rowBalClass = getLedgerRowBalanceClass({
                                          gave: row.billAmount,
                                          got: row.paymentReceived,
                                          balance: row.balance
                                        });
                                        return (
                                          <div
                                            key={row.id}
                                            onClick={() => handleOpenExportRow(row)}
                                            className={`px-3 py-2.5 flex items-center justify-between gap-2 transition ${
                                              row.isCancelled
                                                ? 'bg-rose-50/60 line-through opacity-75'
                                                : 'bg-white active:bg-blue-50/70'
                                            } ${clickable ? 'cursor-pointer' : ''}`}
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
                                                    <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-300 font-black text-[9.5px] uppercase tracking-wide">
                                                      BILL
                                                    </span>
                                                    {rowHasAttachment && (
                                                      <Paperclip className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                                                    )}
                                                  </div>
                                                  {(disp.itemsLabel || disp.detailText) && (
                                                    <div className="text-[11px] font-bold text-slate-600 truncate">
                                                      {[disp.itemsLabel, disp.detailText].filter(Boolean).join(' · ')}
                                                    </div>
                                                  )}
                                                </div>
                                              ) : (
                                                <div className="text-[13.5px] font-bold text-slate-900 leading-snug mt-0.5 truncate flex items-center gap-1">
                                                  <span className="truncate">{disp.detailText}</span>
                                                  {rowHasAttachment && <Paperclip className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
                                                </div>
                                              )}
                                              <div className={`text-[10.5px] font-bold font-mono tabular-nums mt-0.5 ${rowBalClass}`}>
                                                Bal. {formatCurrency(Math.abs(row.balance), settings.currency)}
                                              </div>
                                            </div>
                                            <div className="flex items-center shrink-0">
                                              <div
                                                className={`w-[82px] text-right font-mono font-extrabold text-[12px] tabular-nums ${
                                                  row.billAmount > 0 ? 'text-[#DC2626]' : 'text-slate-300'
                                                }`}
                                              >
                                                {row.billAmount > 0 ? formatCurrency(row.billAmount, settings.currency) : '-'}
                                              </div>
                                              <div
                                                className={`w-[82px] text-right font-mono font-extrabold text-[12px] tabular-nums ${
                                                  row.paymentReceived > 0 ? 'text-[#16A34A]' : 'text-slate-300'
                                                }`}
                                              >
                                                {row.paymentReceived > 0 ? formatCurrency(row.paymentReceived, settings.currency) : '-'}
                                              </div>
                                            </div>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  )}
                                </>
                              )}
                            </div>

                            {/* 5. Fixed Bottom 2 Buttons: [ YOU GAVE - Red ] [ YOU GOT - Green ] */}
                            <div className="shrink-0 bg-white border-t border-slate-200 px-3 py-2.5 grid grid-cols-2 gap-2.5">
                              <button
                                type="button"
                                onClick={() => handleOpenAddExportBill(selectedExportParty.id, true)}
                                className={`w-full min-h-[44px] px-3 py-2 rounded-xl ${YOU_GAVE_BTN_CLASS} inline-flex items-center justify-center gap-1.5 text-[14px] font-black shadow-xs cursor-pointer transition`}
                              >
                                <span>YOU GAVE {settings.currency}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenAddExportPayment(selectedExportParty.id)}
                                className={`w-full min-h-[44px] px-3 py-2 rounded-xl ${YOU_GOT_BTN_CLASS} inline-flex items-center justify-center gap-1.5 text-[14px] font-black shadow-xs cursor-pointer transition`}
                              >
                                <span>YOU GOT {settings.currency}</span>
                              </button>
                            </div>
                          </div>

                          {/* UNIFIED FULL-SCREEN VIEW (V77: Desktop + Mobile) vs DESKTOP SPLIT-PANEL */}
                          {isExportDetailFullScreen ? (
                            <div className="fixed inset-0 z-[55] bg-white flex flex-col overflow-hidden">
                              {/* 1. Top Blue Header: [ < ] + Party Name | [ BILL ] [ + PARTY ] [ Minimize ] [ X ] */}
                              <div className="px-2.5 sm:px-4 py-2.5 bg-blue-700 text-white grid grid-cols-[auto_1fr_auto] items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  onClick={handleBackFromExportParty}
                                  className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer shrink-0"
                                  title="Back"
                                  aria-label="Back"
                                >
                                  <ArrowLeft className="w-4 h-4 sm:w-5 sm:h-5" />
                                </button>
                                <h2 className="text-[15px] sm:text-[18px] font-black text-white text-center truncate px-1">
                                  {selectedExportParty.name}
                                </h2>
                                <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setBillFilterCompanyId('all');
                                      setSelectedExportPartyId(null);
                                      setIsExportListFullScreen(false);
                                      setIsExportDetailFullScreen(false);
                                      setExportView('list');
                                      setExportTab('bill');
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
                                    onClick={() => handleOpenAddExportCompany(customCatById.get(partyCategoryTab)?.id)}
                                    title="New Party"
                                    aria-label="New Party"
                                    className="h-8 px-2 sm:px-2.5 rounded-lg bg-white text-blue-800 hover:bg-blue-50 inline-flex items-center gap-1 text-[10.5px] sm:text-[11.5px] font-black cursor-pointer whitespace-nowrap shadow-xs"
                                  >
                                    <Plus className="w-3.5 h-3.5 stroke-[2.75]" />
                                    <span>PARTY</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setIsExportDetailFullScreen(false)}
                                    title="Exit Full Screen"
                                    aria-label="Exit Full Screen"
                                    className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 text-white cursor-pointer"
                                  >
                                    <Minimize2 className="w-4 h-4" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setIsExportDetailFullScreen(false);
                                      setSelectedExportPartyId(null);
                                      setExportView('list');
                                      setShowExportPanelEntries(true);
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
                              <div className="bg-white px-4 py-3 border-b border-slate-200 flex flex-col items-center justify-center text-center shrink-0">
                                <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-500">
                                  TOTAL BALANCE
                                </span>
                                <span className={`text-[24px] sm:text-[26px] font-black font-mono tabular-nums leading-tight mt-0.5 ${balColor.textClass}`}>
                                  {formatCurrency(Math.abs(partyBal), settings.currency)}
                                </span>
                                <span className={`text-[11px] font-black uppercase tracking-wide mt-0.5 ${balColor.textClass}`}>
                                  {partyBal > 0 ? 'YOU WILL GET' : partyBal < 0 ? 'YOU WILL GIVE' : 'SETTLED'}
                                </span>
                              </div>

                              {/* 3. 5 Action Options in 1 Line: Report | PDF | Reminder | SMS | Search */}
                              <div className="bg-white border-b border-slate-200 shrink-0">
                                <div className="max-w-5xl mx-auto w-full grid grid-cols-5">
                                  <button
                                    type="button"
                                    onClick={() => setFullScreenPartyScope('export')}
                                    className="py-2.5 px-1 flex flex-col items-center justify-center gap-1 text-blue-700 hover:bg-blue-50/60 active:bg-blue-50 cursor-pointer border-r border-slate-100"
                                  >
                                    <Eye className="w-4 h-4" />
                                    <span className="text-[11px] font-bold text-slate-700">Report</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      downloadExportPartyKhataPdf({
                                        party: selectedExportParty,
                                        rows: selectedExportLedgerRows,
                                        liveBalance: partyBal,
                                        ledgerLabel: 'EXPORT LEDGER',
                                        settings
                                      });
                                      showToast(`Opened ${selectedExportParty.name} PDF`);
                                    }}
                                    className="py-2.5 px-1 flex flex-col items-center justify-center gap-1 text-blue-700 hover:bg-blue-50/60 active:bg-blue-50 cursor-pointer border-r border-slate-100"
                                  >
                                    <FileText className="w-4 h-4" />
                                    <span className="text-[11px] font-bold text-slate-700">PDF</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleOpenReminderModal(selectedExportParty)}
                                    className="py-2.5 px-1 flex flex-col items-center justify-center gap-1 text-blue-700 hover:bg-blue-50/60 active:bg-blue-50 cursor-pointer border-r border-slate-100"
                                  >
                                    <Bell className="w-4 h-4" />
                                    <span className="text-[11px] font-bold text-slate-700">Reminder</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleOpenSmsModal(selectedExportParty)}
                                    className="py-2.5 px-1 flex flex-col items-center justify-center gap-1 text-blue-700 hover:bg-blue-50/60 active:bg-blue-50 cursor-pointer border-r border-slate-100"
                                  >
                                    <MessageCircle className="w-4 h-4" />
                                    <span className="text-[11px] font-bold text-slate-700">SMS</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setMobileExportSearchOpen(v => !v)}
                                    className={`py-2.5 px-1 flex flex-col items-center justify-center gap-1 cursor-pointer transition ${
                                      mobileExportSearchOpen || partyKhataSearch.trim()
                                        ? 'bg-blue-50 text-blue-800'
                                        : 'text-blue-700 hover:bg-blue-50/60'
                                    }`}
                                  >
                                    <Search className="w-4 h-4" />
                                    <span className="text-[11px] font-bold text-slate-700">Search</span>
                                  </button>
                                </div>
                              </div>

                              {/* 4. Sub-Tabs: Entries (M) | ALL BILLS (N) | + Create Bill */}
                              <div className="bg-slate-50 border-b border-slate-200 px-3 py-1.5 shrink-0">
                                <div className="max-w-5xl mx-auto w-full flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setExportPartySubTab('entries')}
                                    className={`flex-1 py-1.5 rounded-lg text-xs font-black transition cursor-pointer ${
                                      exportPartySubTab === 'entries'
                                        ? 'bg-blue-700 text-white shadow-2xs'
                                        : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                                    }`}
                                  >
                                    Entries ({filteredLedgerRows.length})
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setExportPartySubTab('bills')}
                                    className={`flex-1 py-1.5 rounded-lg text-xs font-black transition cursor-pointer ${
                                      exportPartySubTab === 'bills'
                                        ? 'bg-blue-700 text-white shadow-2xs'
                                        : 'bg-white text-blue-700 border border-blue-200 hover:bg-blue-50'
                                    }`}
                                  >
                                    ALL BILLS ({selectedExportPartyBills.length})
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleOpenAddExportBill(selectedExportParty.id, false, 'export')}
                                    className="py-1.5 px-3 rounded-lg text-xs font-black bg-emerald-600 hover:bg-emerald-700 text-white inline-flex items-center gap-1 cursor-pointer shrink-0 shadow-2xs whitespace-nowrap"
                                  >
                                    <Plus className="w-3.5 h-3.5 stroke-[2.75]" />
                                    <span>Create Bill</span>
                                  </button>
                                </div>
                              </div>

                              {/* Collapsible Search Bar */}
                              {(mobileExportSearchOpen || partyKhataSearch.trim()) && (
                                <div className="bg-slate-50 border-b border-slate-200 px-3 py-2 shrink-0">
                                  <div className="max-w-5xl mx-auto w-full flex items-center gap-2">
                                    <div className="relative flex-1 min-w-0">
                                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                                      <input
                                        type="text"
                                        placeholder="Search detail, bill no, date..."
                                        value={partyKhataSearch}
                                        onChange={e => setPartyKhataSearch(e.target.value)}
                                        autoFocus={mobileExportSearchOpen}
                                        className="w-full pl-8 pr-7 py-1.5 text-[12.5px] rounded-lg border border-slate-300 bg-white focus:border-blue-600 focus:outline-none"
                                      />
                                      {partyKhataSearch && (
                                        <button
                                          type="button"
                                          onClick={() => setPartyKhataSearch('')}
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
                                        setPartyKhataSearch('');
                                        setMobileExportSearchOpen(false);
                                      }}
                                      className="px-2.5 py-1 text-[11px] font-bold text-slate-600 hover:text-slate-900 cursor-pointer"
                                    >
                                      Done
                                    </button>
                                  </div>
                                </div>
                              )}

                              {/* 5. Centered Balanced Table */}
                              <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain touch-pan-y bg-slate-50/40">
                                <div className="max-w-5xl mx-auto w-full bg-white sm:border-x sm:border-slate-200 min-h-full">
                                  {exportPartySubTab === 'bills' ? (
                                    <table className="w-full table-fixed sm:table-auto text-left border-collapse text-[11px] sm:text-[12.5px]">
                                      <thead className="sticky top-0 z-10 bg-blue-50 border-b border-blue-200 text-blue-900 font-bold uppercase tracking-wide text-[10px] sm:text-[11px]">
                                        <tr>
                                          <th className="w-[24%] sm:w-auto px-2 sm:px-3.5 py-2.5">Bill No.</th>
                                          <th className="w-[24%] sm:w-auto px-2 sm:px-3.5 py-2.5">Date</th>
                                          <th className="w-[14%] sm:w-auto px-2 sm:px-3.5 py-2.5 text-right">QTY</th>
                                          <th className="w-[21%] sm:w-auto px-2 sm:px-3.5 py-2.5 text-right">Amount</th>
                                          <th className="w-[17%] sm:w-auto px-2 sm:px-3.5 py-2.5 text-center">Status</th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-slate-100">
                                        {selectedExportPartyBills.length === 0 ? (
                                          <tr>
                                            <td colSpan={5} className="px-4 py-12 text-center text-slate-400 text-[13px]">
                                              No bills found for {selectedExportParty.name}.
                                            </td>
                                          </tr>
                                        ) : (
                                          selectedExportPartyBills.map(bill => {
                                            const isCancelled = Boolean(bill.isCancelled);
                                            const isPaid = !isCancelled && bill.status === 'paid';
                                            return (
                                              <tr
                                                key={`fs-exp-bill-${bill.id}`}
                                                onClick={() => {
                                                  requestBillUnlock(() => {
                                                    setSelectedBillDetail(bill);
                                                    setBillBackTarget('party_khata');
                                                    setIsAddingBillAddress(false);
                                                    setExportView('bill_detail');
                                                  });
                                                }}
                                                className={`cursor-pointer transition ${isCancelled ? 'bg-rose-50/50' : 'hover:bg-blue-50/50'}`}
                                              >
                                                <td className={`px-2 sm:px-3.5 py-2.5 font-mono font-black break-words ${isCancelled ? 'line-through text-rose-700' : 'text-blue-700'}`}>
                                                  <span className="inline-flex items-center gap-1">
                                                    <span>Bill No. {stripHashes(bill.billNo)}</span>
                                                    {(bill.attachments?.length || 0) > 0 && <Paperclip className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
                                                  </span>
                                                </td>
                                                <td className="px-2 sm:px-3.5 py-2.5 font-mono text-slate-600">
                                                  {formatKhataDateTime(bill.date, bill.createdAt).split(' - ')[0]}
                                                </td>
                                                <td className="px-2 sm:px-3.5 py-2.5 text-right font-mono font-bold text-slate-700 tabular-nums">
                                                  {isCancelled ? '0' : (Number(bill.totalPairs) || 0).toLocaleString()}
                                                </td>
                                                <td className={`px-2 sm:px-3.5 py-2.5 text-right font-mono font-black tabular-nums ${
                                                  isCancelled ? 'text-rose-700' : isBillOnYouGaveSide(bill) ? YOU_GAVE_TEXT_CLASS : YOU_GOT_TEXT_CLASS
                                                }`}>
                                                  {formatCurrency(isCancelled ? 0 : bill.billAmount, settings.currency)}
                                                </td>
                                                <td className="px-1.5 sm:px-3.5 py-2.5 text-center">
                                                  <span className={`inline-block px-1.5 sm:px-2 py-0.5 rounded-full text-[9.5px] sm:text-[10px] font-black uppercase ${
                                                    isCancelled ? 'bg-rose-600 text-white' : isPaid ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                                                  }`}>
                                                    {isCancelled ? 'CANCELLED' : isPaid ? 'PAID' : 'UNPAID'}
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
                                          <th className="w-[17%] sm:w-[15%] px-1.5 sm:px-3.5 py-2.5 text-right text-[#DC2626]">You Gave</th>
                                          <th className="w-[17%] sm:w-[15%] px-1.5 sm:px-3.5 py-2.5 text-right text-[#16A34A]">You Got</th>
                                          <th className="w-[17%] sm:w-[16%] px-2 sm:px-3.5 py-2.5 text-right">Balance</th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-slate-100">
                                        {filteredLedgerRows.length === 0 ? (
                                          <tr>
                                            <td colSpan={5} className="px-4 py-12 text-center text-slate-400 text-[13px]">
                                              No entries yet.
                                            </td>
                                          </tr>
                                        ) : (
                                          filteredLedgerRows.map(row => {
                                            const clickable = Boolean(row.linkedBill || row.rawTx);
                                            const rowBalClass = getLedgerRowBalanceClass({
                                              gave: row.billAmount,
                                              got: row.paymentReceived,
                                              balance: row.balance
                                            });
                                            const rowHasAttachment = Boolean(
                                              (row.linkedBill?.attachments && row.linkedBill.attachments.length > 0) ||
                                              (row.isReceiveBill && row.rawTx?.receiveBillId && (receiveBills.find(rb => rb.id === row.rawTx!.receiveBillId)?.attachments?.length || 0) > 0)
                                            );
                                            const disp = formatLedgerEntryDisplay({
                                              isRealBill: Boolean(row.isRealBill),
                                              billNo: row.billNo,
                                              detail: row.entryLabel || row.description,
                                              itemsCount: row.itemsCount,
                                              fallback: 'Entry'
                                            });
                                            const rowTitle = disp.billNoLabel
                                              ? [disp.billNoLabel, disp.itemsLabel, disp.detailText].filter(Boolean).join(' · ')
                                              : disp.detailText;
                                            return (
                                              <tr
                                                key={row.id}
                                                onClick={() => handleOpenExportRow(row)}
                                                className={`transition ${
                                                  row.isCancelled ? 'bg-rose-50/60 line-through opacity-75' : 'bg-white hover:bg-blue-50/50'
                                                } ${clickable ? 'cursor-pointer' : ''}`}
                                              >
                                                <td className="px-2 sm:px-3.5 py-2 font-mono text-[10px] sm:text-[11.5px] text-slate-600 align-top">
                                                  {row.date && row.date !== '-' ? formatDDMMYYYY(row.date) : 'Opening'}
                                                </td>
                                                <td className="px-2 sm:px-3.5 py-2 font-semibold text-slate-900 break-words align-top" title={rowTitle}>
                                                  {disp.billNoLabel ? (
                                                    <div className="inline-flex flex-wrap items-center gap-1">
                                                      <span className="font-black text-blue-700">{disp.billNoLabel}</span>
                                                      <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-300 font-black text-[9.5px] uppercase tracking-wide">
                                                        BILL
                                                      </span>
                                                      {rowHasAttachment && (
                                                        <Paperclip className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                                                      )}
                                                      {disp.itemsLabel && (
                                                        <span className="text-[10.5px] font-semibold text-slate-500">
                                                          · {disp.itemsLabel}
                                                        </span>
                                                      )}
                                                      {disp.detailText && (
                                                        <span className="text-slate-700">· {disp.detailText}</span>
                                                      )}
                                                    </div>
                                                  ) : (
                                                    <span className="inline-flex items-center gap-1">
                                                      <span>{disp.detailText}</span>
                                                      {rowHasAttachment && <Paperclip className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
                                                    </span>
                                                  )}
                                                </td>
                                                <td className={`px-1.5 sm:px-3.5 py-2 text-right font-mono font-bold tabular-nums align-top ${row.billAmount > 0 ? YOU_GAVE_TEXT_CLASS : 'text-slate-300'}`}>
                                                  {row.billAmount > 0 ? formatCurrency(row.billAmount, settings.currency) : '-'}
                                                </td>
                                                <td className={`px-1.5 sm:px-3.5 py-2 text-right font-mono font-bold tabular-nums align-top ${row.paymentReceived > 0 ? YOU_GOT_TEXT_CLASS : 'text-slate-300'}`}>
                                                  {row.paymentReceived > 0 ? formatCurrency(row.paymentReceived, settings.currency) : '-'}
                                                </td>
                                                <td className={`px-2 sm:px-3.5 py-2 text-right font-mono font-bold tabular-nums align-top ${rowBalClass}`}>
                                                  {formatCurrency(Math.abs(row.balance), settings.currency)}
                                                </td>
                                              </tr>
                                            );
                                          })
                                        )}
                                      </tbody>
                                      <tfoot className="sticky bottom-0 z-10 bg-blue-50 border-t-2 border-blue-200 font-black text-[10.5px] sm:text-[12px] text-slate-900">
                                        <tr>
                                          <td className="px-2 sm:px-3.5 py-2.5">TOTAL</td>
                                          <td className="px-2 sm:px-3.5 py-2.5 text-blue-700">{filteredLedgerRows.length} Entries</td>
                                          <td className={`px-1.5 sm:px-3.5 py-2.5 text-right font-mono tabular-nums ${YOU_GAVE_TEXT_CLASS}`}>
                                            {formatCurrency(exportTotals.gave, settings.currency)}
                                          </td>
                                          <td className={`px-1.5 sm:px-3.5 py-2.5 text-right font-mono tabular-nums ${YOU_GOT_TEXT_CLASS}`}>
                                            {formatCurrency(exportTotals.got, settings.currency)}
                                          </td>
                                          <td className={`px-2 sm:px-3.5 py-2.5 text-right font-mono tabular-nums ${balColor.textClass}`}>
                                            {formatCurrency(Math.abs(partyBal), settings.currency)}
                                          </td>
                                        </tr>
                                      </tfoot>
                                    </table>
                                  )}
                                </div>
                              </div>

                              {/* 6. Fixed Bottom 2 Buttons: [ YOU GAVE ] [ YOU GOT ] */}
                              <div className="shrink-0 bg-white border-t border-slate-200 px-3 py-2.5">
                                <div className="max-w-5xl mx-auto w-full grid grid-cols-2 gap-2.5">
                                  <button
                                    type="button"
                                    onClick={() => handleOpenAddExportBill(selectedExportParty.id, true)}
                                    className={`w-full min-h-[44px] px-3 py-2 rounded-xl ${YOU_GAVE_BTN_CLASS} inline-flex items-center justify-center gap-1.5 text-[14px] font-black shadow-xs cursor-pointer transition`}
                                  >
                                    <span>YOU GAVE {settings.currency}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleOpenAddExportPayment(selectedExportParty.id)}
                                    className={`w-full min-h-[44px] px-3 py-2 rounded-xl ${YOU_GOT_BTN_CLASS} inline-flex items-center justify-center gap-1.5 text-[14px] font-black shadow-xs cursor-pointer transition`}
                                  >
                                    <span>YOU GOT {settings.currency}</span>
                                  </button>
                                </div>
                              </div>
                            </div>
                          ) : (
                          /* DESKTOP (lg+): Split-Panel Export Party Detail */
                          <div className="hidden lg:flex lg:flex-col w-full lg:flex-1 min-w-0 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden h-[calc(100dvh-5.5rem)]">
                            {/* Top Fixed Party Header: [ < ] + Party Name | [ View Report ] [ PDF ] [ Expand ] [ X ] */}
                            <div className="px-3 py-2.5 bg-blue-700 text-white flex items-center justify-between gap-2 shrink-0">
                              <div className="flex items-center gap-2 min-w-0 flex-1">
                                <button
                                  type="button"
                                  onClick={handleBackFromExportParty}
                                  className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer shrink-0"
                                  title="Back"
                                  aria-label="Back"
                                >
                                  <ArrowLeft className="w-4 h-4" />
                                </button>
                                <h2 className="text-[16px] sm:text-[17px] font-bold text-white truncate">
                                  {selectedExportParty.name}
                                </h2>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => setFullScreenPartyScope('export')}
                                  title="View Report"
                                  aria-label="View Report"
                                  className="h-8 px-2.5 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 text-white inline-flex items-center gap-1 text-[12px] font-bold cursor-pointer whitespace-nowrap"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                  <span>View Report</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    downloadExportPartyKhataPdf({
                                      party: selectedExportParty,
                                      rows: selectedExportLedgerRows,
                                      liveBalance: partyBal,
                                      ledgerLabel: 'EXPORT LEDGER',
                                      settings
                                    });
                                    showToast(`Opened ${selectedExportParty.name} Ledger PDF`);
                                  }}
                                  title="Party PDF"
                                  aria-label="Party PDF"
                                  className="h-8 px-2.5 rounded-lg bg-white text-blue-800 hover:bg-blue-50 inline-flex items-center gap-1 text-[12px] font-bold cursor-pointer whitespace-nowrap"
                                >
                                  <Printer className="w-3.5 h-3.5" />
                                  <span>PDF</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setIsExportDetailFullScreen(true)}
                                  title="Full Screen"
                                  aria-label="Full Screen"
                                  className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 text-white cursor-pointer"
                                >
                                  <Maximize2 className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setIsExportDetailFullScreen(false);
                                    setSelectedExportPartyId(null);
                                    setExportView('list');
                                    setShowExportPanelEntries(true);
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
                            <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
                              <div className="text-[12px] font-bold uppercase tracking-wide text-slate-600">
                                Total Balance
                              </div>
                              <div className="flex items-baseline gap-2 min-w-0">
                                <span className={`text-[16px] sm:text-[18px] font-black font-mono tabular-nums ${balColor.textClass}`}>
                                  {formatCurrency(Math.abs(partyBal), settings.currency)}
                                </span>
                                <span className={`text-[11px] font-extrabold uppercase ${balColor.textClass}`}>
                                  {balColor.englishFull}
                                </span>
                              </div>
                            </div>

                            {/* Search + Sub-Tabs (Entries | BILLS (N)) + Full-Height Scrollable Table */}
                            <div className="flex-1 min-h-0 flex flex-col">
                              <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 shrink-0 flex items-center gap-2">
                                <div className="relative flex-1">
                                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                                  <input
                                    type="text"
                                    placeholder="Search entries..."
                                    value={partyKhataSearch}
                                    onChange={e => setPartyKhataSearch(e.target.value)}
                                    className="w-full pl-8 pr-3 py-1.5 text-[12px] rounded-lg border border-slate-300 bg-white focus:border-blue-500 focus:outline-none"
                                  />
                                </div>
                                <div className="inline-flex items-center rounded-lg bg-slate-200/70 p-0.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => setExportPartySubTab('entries')}
                                    className={`px-2.5 py-1 rounded-md text-[11px] font-black cursor-pointer transition ${
                                      exportPartySubTab === 'entries' ? 'bg-blue-700 text-white shadow-2xs' : 'text-slate-700 hover:bg-white'
                                    }`}
                                  >
                                    Entries ({filteredLedgerRows.length})
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setExportPartySubTab('bills')}
                                    className={`px-2.5 py-1 rounded-md text-[11px] font-black cursor-pointer transition ${
                                      exportPartySubTab === 'bills' ? 'bg-blue-700 text-white shadow-2xs' : 'text-blue-700 hover:bg-white'
                                    }`}
                                  >
                                    ALL BILLS ({selectedExportPartyBills.length})
                                  </button>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleOpenAddExportBill(selectedExportParty.id, false, 'export')}
                                  className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-black inline-flex items-center gap-1 cursor-pointer shrink-0 shadow-2xs whitespace-nowrap"
                                >
                                  <Plus className="w-3.5 h-3.5 stroke-[2.75]" />
                                  <span>Create Bill</span>
                                </button>
                              </div>

                              <DragScrollDiv className="flex-1 min-h-0 overflow-y-auto overflow-x-auto bg-white">
                                {exportPartySubTab === 'bills' ? (
                                  <table className="w-full text-left border-collapse text-[12px]">
                                    <thead className="sticky top-0 z-10 bg-blue-50 border-b border-blue-200 text-blue-900 font-bold uppercase tracking-wide text-[11px]">
                                      <tr>
                                        <th className="px-3 py-2 whitespace-nowrap">Bill No.</th>
                                        <th className="px-3 py-2 whitespace-nowrap">Date</th>
                                        <th className="px-3 py-2 text-right whitespace-nowrap">Total QTY</th>
                                        <th className="px-3 py-2 text-right whitespace-nowrap">Amount</th>
                                        <th className="px-3 py-2 text-center whitespace-nowrap">Status</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                      {selectedExportPartyBills.length === 0 ? (
                                        <tr>
                                          <td colSpan={5} className="px-4 py-10 text-center text-slate-400 text-[13px]">
                                            No bills found for {selectedExportParty.name}.
                                          </td>
                                        </tr>
                                      ) : (
                                        selectedExportPartyBills.map(bill => {
                                          const isCancelled = Boolean(bill.isCancelled);
                                          const isPaid = !isCancelled && bill.status === 'paid';
                                          return (
                                            <tr
                                              key={`desk-party-exp-bill-${bill.id}`}
                                              onClick={() => {
                                                requestBillUnlock(() => {
                                                  setSelectedBillDetail(bill);
                                                  setBillBackTarget('party_khata');
                                                  setIsAddingBillAddress(false);
                                                  setExportView('bill_detail');
                                                });
                                              }}
                                              className={`cursor-pointer transition ${isCancelled ? 'bg-rose-50/50' : 'hover:bg-blue-50/50'}`}
                                            >
                                              <td className={`px-3 py-2 font-mono font-black whitespace-nowrap ${isCancelled ? 'line-through text-rose-700' : 'text-blue-700'}`}>
                                                <span className="inline-flex items-center gap-1">
                                                  <span>Bill No. {stripHashes(bill.billNo)}</span>
                                                  {(bill.attachments?.length || 0) > 0 && <Paperclip className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
                                                </span>
                                              </td>
                                              <td className="px-3 py-2 font-mono text-slate-600 whitespace-nowrap">
                                                {formatKhataDateTime(bill.date, bill.createdAt).split(' - ')[0]}
                                              </td>
                                              <td className="px-3 py-2 text-right font-mono font-bold text-slate-700 whitespace-nowrap">
                                                {isCancelled ? '0' : (Number(bill.totalPairs) || 0).toLocaleString()}
                                              </td>
                                              <td className={`px-3 py-2 text-right font-mono font-black whitespace-nowrap ${
                                                isCancelled ? 'text-rose-700' : isBillOnYouGaveSide(bill) ? YOU_GAVE_TEXT_CLASS : YOU_GOT_TEXT_CLASS
                                              }`}>
                                                {formatCurrency(isCancelled ? 0 : bill.billAmount, settings.currency)}
                                              </td>
                                              <td className="px-3 py-2 text-center whitespace-nowrap">
                                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                                                  isCancelled ? 'bg-rose-600 text-white' : isPaid ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                                                }`}>
                                                  {isCancelled ? 'CANCELLED' : isPaid ? 'PAID' : 'UNPAID'}
                                                </span>
                                              </td>
                                            </tr>
                                          );
                                        })
                                      )}
                                    </tbody>
                                  </table>
                                ) : (
                                <table className="w-full min-w-[640px] text-left border-collapse text-[12px]">
                                  <thead className="sticky top-0 z-10 bg-blue-50 border-b border-blue-200 text-blue-900 font-bold uppercase tracking-wide text-[11px]">
                                    <tr>
                                      <th className="px-2.5 py-2 whitespace-nowrap">Date</th>
                                      <th className="px-2.5 py-2">Detail</th>
                                      <th className="px-2.5 py-2 text-right whitespace-nowrap text-[#DC2626]">You Gave</th>
                                      <th className="px-2.5 py-2 text-right whitespace-nowrap text-[#16A34A]">You Got</th>
                                      <th className="px-2.5 py-2 text-right whitespace-nowrap">Balance</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {filteredLedgerRows.length === 0 ? (
                                      <tr>
                                        <td colSpan={5} className="px-4 py-10 text-center text-slate-400 text-[13px]">
                                          No entries yet.
                                        </td>
                                      </tr>
                                    ) : (
                                      filteredLedgerRows.map(row => {
                                        const clickable = Boolean(row.linkedBill || row.rawTx);
                                        const rowBalClass = getLedgerRowBalanceClass({
                                          gave: row.billAmount,
                                          got: row.paymentReceived,
                                          balance: row.balance
                                        });
                                        const rowHasAttachment = Boolean(
                                          (row.linkedBill?.attachments && row.linkedBill.attachments.length > 0) ||
                                          (row.isReceiveBill && row.rawTx?.receiveBillId && (receiveBills.find(rb => rb.id === row.rawTx!.receiveBillId)?.attachments?.length || 0) > 0)
                                        );
                                        const disp = formatLedgerEntryDisplay({
                                          isRealBill: Boolean(row.isRealBill),
                                          billNo: row.billNo,
                                          detail: row.entryLabel || row.description,
                                          itemsCount: row.itemsCount,
                                          fallback: 'Entry'
                                        });
                                        const rowTitle = disp.billNoLabel
                                          ? [disp.billNoLabel, disp.itemsLabel, disp.detailText].filter(Boolean).join(' · ')
                                          : disp.detailText;
                                        return (
                                          <tr
                                            key={row.id}
                                            onClick={() => handleOpenExportRow(row)}
                                            className={`transition ${
                                              row.isCancelled ? 'bg-rose-50/60 line-through opacity-75' : 'bg-white hover:bg-blue-50/50'
                                            } ${clickable ? 'cursor-pointer' : ''}`}
                                          >
                                            <td className="px-2.5 py-1.5 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                                              {row.date && row.date !== '-' ? formatDDMMYYYY(row.date) : 'Opening'}
                                            </td>
                                            <td className="px-2.5 py-1.5 font-semibold text-slate-900 max-w-[210px] truncate" title={rowTitle}>
                                              {disp.billNoLabel ? (
                                                <span className="inline-flex items-center gap-1">
                                                  <span className="font-black text-blue-700">{disp.billNoLabel}</span>
                                                  <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-300 font-black text-[9.5px] uppercase tracking-wide">
                                                    BILL
                                                  </span>
                                                  {rowHasAttachment && (
                                                    <Paperclip className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                                                  )}
                                                  {disp.itemsLabel && (
                                                    <span className="text-[10.5px] font-semibold text-slate-500">
                                                      · {disp.itemsLabel}
                                                    </span>
                                                  )}
                                                  {disp.detailText && (
                                                    <span className="text-slate-700 truncate">· {disp.detailText}</span>
                                                  )}
                                                </span>
                                              ) : (
                                                <span className="inline-flex items-center gap-1">
                                                  <span className="truncate">{disp.detailText}</span>
                                                  {rowHasAttachment && <Paperclip className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
                                                </span>
                                              )}
                                            </td>
                                            <td className={`px-2.5 py-1.5 text-right font-mono font-bold tabular-nums whitespace-nowrap ${row.billAmount > 0 ? YOU_GAVE_TEXT_CLASS : 'text-slate-300'}`}>
                                              {row.billAmount > 0 ? formatCurrency(row.billAmount, settings.currency) : '-'}
                                            </td>
                                            <td className={`px-2.5 py-1.5 text-right font-mono font-bold tabular-nums whitespace-nowrap ${row.paymentReceived > 0 ? YOU_GOT_TEXT_CLASS : 'text-slate-300'}`}>
                                              {row.paymentReceived > 0 ? formatCurrency(row.paymentReceived, settings.currency) : '-'}
                                            </td>
                                            <td className={`px-2.5 py-1.5 text-right font-mono font-bold tabular-nums whitespace-nowrap ${rowBalClass}`}>
                                              {formatCurrency(Math.abs(row.balance), settings.currency)}
                                            </td>
                                          </tr>
                                        );
                                      })
                                    )}
                                  </tbody>
                                </table>
                                )}
                              </DragScrollDiv>
                            </div>

                            {/* Bottom Fixed 2 Buttons */}
                            <div className="shrink-0 bg-white border-t border-slate-200 p-2.5 grid grid-cols-2 gap-2.5">
                              <button
                                type="button"
                                onClick={() => handleOpenAddExportBill(selectedExportParty.id, true)}
                                className={`w-full min-h-[44px] px-3 py-2 rounded-xl ${YOU_GAVE_BTN_CLASS} inline-flex items-center justify-center gap-1.5 text-[14px] font-black shadow-xs cursor-pointer transition`}
                              >
                                <span>YOU GAVE {settings.currency}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenAddExportPayment(selectedExportParty.id)}
                                className={`w-full min-h-[44px] px-3 py-2 rounded-xl ${YOU_GOT_BTN_CLASS} inline-flex items-center justify-center gap-1.5 text-[14px] font-black shadow-xs cursor-pointer transition`}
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
                  );
                })()}

                {/* ALL BILLS TAB (Full-Width — Old Bills List first + Compact + CREATE NEW BILL at Top) */}
                {exportTab === 'bill' && (
                  <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-visible">
                    <div className="px-4 py-3 bg-blue-700 text-white rounded-t-2xl flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <button
                          type="button"
                          onClick={() => {
                            setExportTab('party');
                            setExportView('list');
                          }}
                          className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer shrink-0"
                          title="Back to Parties"
                        >
                          <ArrowLeft className="w-4 h-4" />
                        </button>
                        <div className="min-w-0">
                          <h3 className="text-sm sm:text-base font-black tracking-tight truncate">
                            Export Old Bills ({filteredExportBills.length})
                          </h3>
                          <p className="text-[11px] text-blue-100 truncate">
                            Newest first &bull; Click any bill to view item-wise detail
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            downloadAllExportBillsPdf({ bills: filteredExportBills, settings });
                            showToast('Opened Export Bills List PDF');
                          }}
                          className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          <span>PDF</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleOpenAddExportBill(
                              billFilterCompanyId !== 'all' && billFilterCompanyId !== '__unassigned__'
                                ? billFilterCompanyId
                                : undefined
                            )
                          }
                          className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-white text-blue-800 hover:bg-blue-50 text-xs font-black tracking-wide shadow-xs cursor-pointer whitespace-nowrap"
                        >
                          <Plus className="w-3.5 h-3.5 stroke-[2.75]" />
                          <span>CREATE NEW BILL</span>
                        </button>
                      </div>
                    </div>
                    <div className="p-4 sm:p-5 border-b border-slate-200 space-y-3">
                      <div className="relative">
                        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                        <input
                          type="text"
                          placeholder="Search bill no, party, order..."
                          value={exportSearch}
                          onChange={e => setExportSearch(e.target.value)}
                          className="w-full pl-10 pr-4 py-2 text-xs sm:text-sm rounded-xl border border-slate-300 bg-white focus:border-blue-500 focus:outline-none"
                        />
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setBillFilterStatus('all')}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer transition ${
                            billFilterStatus === 'all'
                              ? 'bg-slate-800 text-white border-slate-800'
                              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          All Bills ({unifiedExportBills.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setBillFilterStatus('active')}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer transition ${
                            billFilterStatus === 'active'
                              ? 'bg-blue-600 text-white border-blue-600'
                              : 'bg-white text-blue-700 border-blue-200 hover:bg-blue-50'
                          }`}
                        >
                          Show Active Bills ({unifiedExportBills.filter(b => !b.isCancelled).length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setBillFilterStatus('cancelled')}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer transition ${
                            billFilterStatus === 'cancelled'
                              ? 'bg-rose-600 text-white border-rose-600'
                              : 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
                          }`}
                        >
                          Show Cancelled Delivery Bills ({unifiedExportBills.filter(b => b.isCancelled).length})
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 pt-2 border-t border-slate-100">
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">By Party</label>
                          <select
                            value={billFilterCompanyId}
                            onChange={e => setBillFilterCompanyId(e.target.value)}
                            className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-300 bg-white font-semibold"
                          >
                            <option value="all">All Export Parties</option>
                            <option value="__unassigned__">Unassigned (No Party)</option>
                            {exportParties.map(p => (
                              <option key={p.id} value={p.id}>{p.name}</option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">From Date</label>
                          <input
                            type="date"
                            value={billFilterDateFrom}
                            onChange={e => setBillFilterDateFrom(e.target.value)}
                            className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-300"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">To Date</label>
                          <input
                            type="date"
                            value={billFilterDateTo}
                            onChange={e => setBillFilterDateTo(e.target.value)}
                            className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-300"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Status / Filter</label>
                          <select
                            value={billFilterStatus}
                            onChange={e => setBillFilterStatus(e.target.value as any)}
                            className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-300 bg-white font-semibold"
                          >
                            <option value="all">All Bills</option>
                            <option value="active">Show Active Bills</option>
                            <option value="cancelled">Show Cancelled Delivery Bills</option>
                            <option value="paid">Paid</option>
                            <option value="unpaid">Unpaid</option>
                          </select>
                        </div>
                        <div className="flex items-end">
                          <button
                            type="button"
                            onClick={() => {
                              setBillFilterCompanyId('all');
                              setBillFilterDateFrom('');
                              setBillFilterDateTo('');
                              setBillFilterStatus('all');
                              setExportSearch('');
                            }}
                            className="w-full px-3 py-1.5 text-xs font-bold rounded-xl border border-slate-300 text-slate-600 hover:bg-slate-50 cursor-pointer"
                          >
                            Reset Filters
                          </button>
                        </div>
                      </div>
                    </div>

                {/* ALL BILLS TABLE */}
                {exportTab === 'bill' && (
                  <div className="space-y-4">
                    {filteredExportBills.length > 0 && (() => {
                      const allIds = filteredExportBills.map(b => b.id);
                      const activeSelected = selectedExportBillIds.filter(id => allIds.includes(id));
                      return (
                        <div className="px-4 sm:px-6 pt-3">
                          <BulkDeleteBar
                            selectedCount={activeSelected.length}
                            totalCount={allIds.length}
                            itemLabel="export bills"
                            onToggleSelectAll={() =>
                              setSelectedExportBillIds(
                                activeSelected.length === allIds.length && allIds.length > 0 ? [] : allIds
                              )
                            }
                            onClearSelection={() => setSelectedExportBillIds([])}
                            onDeleteSelected={() => setIsBulkExportBillDeleteOpen(true)}
                          />
                        </div>
                      );
                    })()}
                    {/* Mobile Card View (< 768px) */}
                    <div className="erp-mobile-only">
                      {filteredExportBills.length === 0 ? (
                        <div className="py-12 px-4 text-center text-slate-400 text-sm">
                          <FileText className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                          <p>No export bills found matching filters.</p>
                          <button
                            type="button"
                            onClick={() => handleOpenAddExportBill()}
                            className="mt-3 text-xs font-bold text-blue-600 hover:underline cursor-pointer"
                          >
                            + Add Export Bill
                          </button>
                        </div>
                      ) : (
                        <div className="p-3 space-y-2.5 bg-slate-50/40">
                          {filteredExportBills.map(bill => {
                            const isCancelled = Boolean(bill.isCancelled);
                            const isPaid = !isCancelled && bill.status === 'paid';
                            return (
                              <div
                                key={`mob-exp-bill-${bill.id}`}
                                onClick={() => {
                                  requestBillUnlock(() => {
                                    setSelectedBillDetail(bill);
                                    setSelectedExportPartyId(bill.partyId);
                                    setBillBackTarget('all_bills');
                                    setIsAddingBillAddress(false);
                                    setExportView('bill_detail');
                                  });
                                }}
                                className={`rounded-xl border p-3.5 shadow-2xs space-y-2.5 cursor-pointer ${
                                  isCancelled ? 'bg-rose-50/60 border-rose-300' : 'bg-white border-slate-200 active:bg-blue-50/40'
                                }`}
                              >
                                <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2">
                                  <div className="flex items-start gap-2 min-w-0">
                                    <input
                                      type="checkbox"
                                      checked={selectedExportBillIds.includes(bill.id)}
                                      onClick={e => e.stopPropagation()}
                                      onChange={() =>
                                        setSelectedExportBillIds(prev =>
                                          prev.includes(bill.id) ? prev.filter(id => id !== bill.id) : [...prev, bill.id]
                                        )
                                      }
                                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer shrink-0"
                                      aria-label={`Select export bill ${bill.billNo}`}
                                    />
                                    <div className="min-w-0">
                                      <span className={`font-mono text-sm font-black inline-flex items-center gap-1 ${isCancelled ? 'line-through text-rose-700' : 'text-blue-700'}`}>
                                        <span>Bill No. {stripHashes(bill.billNo)}</span>
                                        {(bill.attachments?.length || 0) > 0 && <Paperclip className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
                                        {bill.billCategory === 'material_receipt' && (
                                          <span className="px-1.5 py-0.5 rounded bg-violet-100 text-violet-800 text-[9px] font-black uppercase">
                                            MAT
                                          </span>
                                        )}
                                      </span>
                                      <span className="font-mono text-[11px] text-slate-500 block">
                                        {formatKhataDateTime(bill.date, bill.createdAt).split(' - ')[0]}
                                      </span>
                                    </div>
                                  </div>
                                  {isCancelled ? (
                                    <span className="inline-flex items-center rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-black uppercase text-white shrink-0">
                                      CANCELLED
                                    </span>
                                  ) : (
                                    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase shrink-0 ${
                                      isPaid
                                        ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                                        : 'bg-rose-100 text-rose-800 border-rose-300'
                                    }`}>
                                      {isPaid ? 'Paid' : 'Unpaid'}
                                    </span>
                                  )}
                                </div>

                                <div>
                                  <div className="font-bold text-sm text-slate-900 erp-wrap-text">{bill.companyName || 'Unassigned'}</div>
                                  {isCancelled && (
                                    <p className="text-[10px] font-bold text-rose-700 mt-0.5">
                                      Goods for this bill were not delivered. Delivery was deleted.
                                    </p>
                                  )}
                                </div>

                                <div className="grid grid-cols-3 gap-2 text-xs">
                                  <div className="rounded-lg bg-slate-50 border border-slate-200 px-2 py-1.5">
                                    <span className="text-[9px] font-bold uppercase text-slate-500 block">ORDER</span>
                                    <span className="font-mono font-bold text-slate-700">{bill.orderNo || '-'}</span>
                                  </div>
                                  <div className="rounded-lg bg-slate-50 border border-slate-200 px-2 py-1.5">
                                    <span className="text-[9px] font-bold uppercase text-slate-500 block">PAIRS</span>
                                    <span className="font-mono font-bold text-slate-800">
                                      {isCancelled ? '0' : (Number(bill.totalPairs) || 0).toLocaleString()}
                                    </span>
                                  </div>
                                  <div className="rounded-lg bg-blue-50/70 border border-blue-200 px-2 py-1.5">
                                    <span className="text-[9px] font-bold uppercase text-blue-700 block">AMOUNT</span>
                                    <span className={`font-mono font-black ${
                                      isCancelled ? 'text-rose-700' : isBillOnYouGaveSide(bill) ? YOU_GAVE_TEXT_CLASS : YOU_GOT_TEXT_CLASS
                                    }`}>
                                      {isCancelled ? formatCurrency(0, settings.currency) : formatCurrency(bill.billAmount, settings.currency)}
                                    </span>
                                  </div>
                                </div>

                                <div className="flex items-center justify-end gap-1.5 pt-1" onClick={e => e.stopPropagation()}>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      requestBillUnlock(() => {
                                        setSelectedBillDetail(bill);
                                        setSelectedExportPartyId(bill.partyId);
                                        setBillBackTarget('all_bills');
                                        setIsAddingBillAddress(false);
                                        setExportView('bill_detail');
                                      });
                                    }}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold bg-blue-50 text-blue-700 hover:bg-blue-100 cursor-pointer"
                                  >
                                    <Eye className="w-3.5 h-3.5" />
                                    <span>View</span>
                                  </button>
                                  {!isCancelled && (
                                    <button
                                      type="button"
                                      onClick={() => requestBillUnlock(() => handleOpenEditExportBill(bill))}
                                      className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-50 cursor-pointer"
                                      title="Edit Bill"
                                    >
                                      <Pencil className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => setBillToDelete(bill)}
                                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                    title="Delete Bill"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Desktop Table View (>= 768px) */}
                    <div className="erp-desktop-only">
                      <DragScrollDiv className="overflow-x-auto">
                        {filteredExportBills.length === 0 ? (
                          <div className="py-16 text-center text-slate-400 text-sm">
                            <FileText className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                            <p>No export bills found matching filters.</p>
                            <button
                              type="button"
                              onClick={() => handleOpenAddExportBill()}
                              className="mt-3 text-xs font-bold text-blue-600 hover:underline cursor-pointer"
                            >
                              + Add Export Bill
                            </button>
                          </div>
                        ) : (
                          <table className="w-full text-left text-xs sm:text-sm">
                            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                              <tr>
                                <th className="py-3 px-3 text-center w-11 min-w-[44px] sticky left-0 z-20 bg-slate-50">
                                  <input
                                    type="checkbox"
                                    checked={
                                      filteredExportBills.length > 0 &&
                                      filteredExportBills.every(b => selectedExportBillIds.includes(b.id))
                                    }
                                    onChange={() => {
                                      const allIds = filteredExportBills.map(b => b.id);
                                      const allSel = allIds.length > 0 && allIds.every(id => selectedExportBillIds.includes(id));
                                      setSelectedExportBillIds(allSel ? [] : allIds);
                                    }}
                                    className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                                    aria-label="Select all export bills"
                                  />
                                </th>
                                <th className="py-3 px-4 sticky left-[44px] z-20 bg-slate-50 min-w-[115px] shadow-[4px_0_8px_-4px_rgba(15,23,42,0.12)]">Bill No.</th>
                                <th className="py-3 px-4">Date</th>
                                <th className="py-3 px-4">Party</th>
                                <th className="py-3 px-4">Order No.</th>
                                <th className="py-3 px-4 text-right">Total Pairs</th>
                                <th className="py-3 px-4 text-right">Bill Amount</th>
                                <th className="py-3 px-4 text-center">Status</th>
                                <th className="py-3 px-4 text-center">Actions</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {filteredExportBills.map(bill => {
                                const isCancelled = Boolean(bill.isCancelled);
                                const isPaid = !isCancelled && bill.status === 'paid';
                                const stickyBg = isCancelled ? 'bg-rose-50' : 'bg-white group-hover:bg-blue-50';
                                return (
                                  <tr
                                    key={bill.id}
                                    onClick={() => {
                                      requestBillUnlock(() => {
                                        setSelectedBillDetail(bill);
                                        setSelectedExportPartyId(bill.partyId);
                                        setBillBackTarget('all_bills');
                                        setIsAddingBillAddress(false);
                                        setExportView('bill_detail');
                                      });
                                    }}
                                    className={`group ${
                                      isCancelled ? 'bg-rose-50/50 hover:bg-rose-50/80' : 'hover:bg-blue-50/40'
                                    } transition cursor-pointer`}
                                  >
                                    <td className={`py-3.5 px-3 text-center w-11 min-w-[44px] sticky left-0 z-10 ${stickyBg}`} onClick={e => e.stopPropagation()}>
                                      <input
                                        type="checkbox"
                                        checked={selectedExportBillIds.includes(bill.id)}
                                        onChange={() =>
                                          setSelectedExportBillIds(prev =>
                                            prev.includes(bill.id) ? prev.filter(id => id !== bill.id) : [...prev, bill.id]
                                          )
                                        }
                                        className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                                        aria-label={`Select export bill ${bill.billNo}`}
                                      />
                                    </td>
                                    <td className={`py-3.5 px-4 font-mono font-black sticky left-[44px] z-10 min-w-[115px] shadow-[4px_0_8px_-4px_rgba(15,23,42,0.12)] whitespace-nowrap ${stickyBg}`}>
                                      <span className={`inline-flex items-center gap-1 ${isCancelled ? 'line-through text-rose-700' : 'text-blue-700'}`}>
                                        <span>Bill No. {stripHashes(bill.billNo)}</span>
                                        {(bill.attachments?.length || 0) > 0 && <Paperclip className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
                                        {bill.billCategory === 'material_receipt' && (
                                          <span className="px-1.5 py-0.5 rounded bg-violet-100 text-violet-800 text-[9px] font-black uppercase">
                                            MAT
                                          </span>
                                        )}
                                      </span>
                                    </td>
                                    <td className="py-3.5 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                                      {formatKhataDateTime(bill.date, bill.createdAt).split(' - ')[0]}
                                    </td>
                                    <td className="py-3.5 px-4 font-bold text-slate-900">
                                      <div>
                                        {bill.companyName || 'Unassigned'}
                                        {(!bill.partyId || bill.companyName === 'Unassigned') && (
                                          <span className="ml-1.5 inline-flex items-center rounded-md border border-slate-300 bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                                            Unassigned
                                          </span>
                                        )}
                                      </div>
                                      {isCancelled && (
                                        <span className="block text-[10px] font-bold text-rose-700 mt-0.5">
                                          Goods for this bill were not delivered. Delivery was deleted.
                                        </span>
                                      )}
                                    </td>
                                    <td className="py-3.5 px-4 font-mono text-slate-600 whitespace-nowrap">{bill.orderNo || '-'}</td>
                                    <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-700 whitespace-nowrap">
                                      {isCancelled ? (
                                        <div>
                                          <span>0</span>
                                          <span className="block text-[10px] line-through text-slate-400">
                                            {(Number(bill.originalTotalPairs ?? bill.totalPairs) || 0).toLocaleString()}
                                          </span>
                                        </div>
                                      ) : (
                                        (Number(bill.totalPairs) || 0).toLocaleString()
                                      )}
                                    </td>
                                    <td className={`py-3.5 px-4 text-right font-mono tabular-nums font-black whitespace-nowrap ${
                                      isCancelled ? 'text-rose-700' : isBillOnYouGaveSide(bill) ? YOU_GAVE_TEXT_CLASS : YOU_GOT_TEXT_CLASS
                                    }`}>
                                      {isCancelled ? (
                                        <div>
                                          <span className="text-rose-700">{formatCurrency(0, settings.currency)}</span>
                                          <span className="block text-[10px] font-normal line-through text-slate-400">
                                            {formatCurrency(bill.originalBillAmount ?? bill.billAmount, settings.currency)}
                                          </span>
                                        </div>
                                      ) : (
                                        formatCurrency(bill.billAmount, settings.currency)
                                      )}
                                    </td>
                                    <td className="py-3.5 px-4 text-center whitespace-nowrap">
                                      {isCancelled ? (
                                        <span className="inline-flex items-center rounded-full bg-rose-600 px-2.5 py-0.5 text-[10px] font-black uppercase text-white">
                                          DELIVERY CANCELLED
                                        </span>
                                      ) : (
                                        <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-black uppercase ${
                                          isPaid
                                            ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                                            : 'bg-rose-100 text-rose-800 border-rose-300'
                                        }`}>
                                          {isPaid ? 'PAID' : 'UNPAID'}
                                        </span>
                                      )}
                                    </td>
                                    <td className="py-3.5 px-4 text-center" onClick={e => e.stopPropagation()}>
                                      <div className="flex items-center justify-center gap-1.5">
                                        <button
                                          type="button"
                                          onClick={() => {
                                            requestBillUnlock(() => {
                                              setSelectedBillDetail(bill);
                                              setSelectedExportPartyId(bill.partyId);
                                              setBillBackTarget('all_bills');
                                              setIsAddingBillAddress(false);
                                              setExportView('bill_detail');
                                            });
                                          }}
                                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-bold bg-blue-50 text-blue-700 hover:bg-blue-100 cursor-pointer"
                                          title="View Bill"
                                        >
                                          <Eye className="w-3.5 h-3.5" />
                                          <span>View</span>
                                        </button>
                                        {!isCancelled && (
                                          <button
                                            type="button"
                                            onClick={() => requestBillUnlock(() => handleOpenEditExportBill(bill))}
                                            className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-50 cursor-pointer"
                                            title="Edit Bill"
                                          >
                                            <Pencil className="w-3.5 h-3.5" />
                                          </button>
                                        )}
                                        <button
                                          type="button"
                                          onClick={() => setBillToDelete(bill)}
                                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                          title="Delete Bill"
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        )}
                      </DragScrollDiv>
                    </div>

                    {/* Export Receive Bills Strip (Saved in Receive Ledger / All Bills — separate from Export Bills) */}
                    {filteredExportReceiveBills.length > 0 && (
                      <div className="border-t border-indigo-200 bg-indigo-50/40 p-4 space-y-2">
                        <div className="flex items-center justify-between">
                          <h5 className="text-xs font-black uppercase tracking-wide text-indigo-800">
                            Receive Bills ({filteredExportReceiveBills.length}) — Received Bills
                          </h5>
                        </div>
                        {(() => {
                          const allIds = filteredExportReceiveBills.map(r => r.id);
                          const activeSelected = selectedExportReceiveBillIds.filter(id => allIds.includes(id));
                          return (
                            <BulkDeleteBar
                              selectedCount={activeSelected.length}
                              totalCount={allIds.length}
                              itemLabel="receive bills"
                              onToggleSelectAll={() =>
                                setSelectedExportReceiveBillIds(
                                  activeSelected.length === allIds.length && allIds.length > 0 ? [] : allIds
                                )
                              }
                              onClearSelection={() => setSelectedExportReceiveBillIds([])}
                              onDeleteSelected={() => setIsBulkExportReceiveBillDeleteOpen(true)}
                            />
                          );
                        })()}
                        {/* Mobile Card View (< 768px) */}
                        <div className="erp-mobile-only space-y-2.5">
                          {filteredExportReceiveBills.map(rb => {
                            const pairs = rb.totalPairs ?? rb.qty ?? 0;
                            const isPaid = rb.status === 'paid';
                            return (
                              <div
                                key={`mob-exp-rcv-${rb.id}`}
                                onClick={() => requestBillUnlock(() => setSelectedReceiveBillDetail(rb))}
                                className="rounded-xl border border-indigo-200 bg-white p-3.5 shadow-2xs space-y-2 cursor-pointer active:bg-indigo-50/40"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="flex items-start gap-2 min-w-0">
                                    <input
                                      type="checkbox"
                                      checked={selectedExportReceiveBillIds.includes(rb.id)}
                                      onClick={e => e.stopPropagation()}
                                      onChange={() =>
                                        setSelectedExportReceiveBillIds(prev =>
                                          prev.includes(rb.id) ? prev.filter(id => id !== rb.id) : [...prev, rb.id]
                                        )
                                      }
                                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer shrink-0"
                                      aria-label={`Select export receive bill ${rb.billNo}`}
                                    />
                                    <div className="min-w-0">
                                      <span className="font-mono text-sm font-black text-indigo-700 block">{rb.billNo}</span>
                                      <span className="font-mono text-[11px] text-slate-500">{formatDDMMYYYY(rb.date || rb.receiveDate)}</span>
                                    </div>
                                  </div>
                                  <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase shrink-0 ${
                                    isPaid
                                      ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                                      : 'bg-rose-100 text-rose-800 border-rose-300'
                                  }`}>
                                    {isPaid ? 'Paid' : 'Unpaid'}
                                  </span>
                                </div>
                                <div className="font-bold text-sm text-slate-900 erp-wrap-text">{rb.partyName || 'Unassigned'}</div>
                                <div className="grid grid-cols-3 gap-2 text-xs">
                                  <div className="rounded-lg bg-slate-50 border border-slate-200 px-2 py-1.5">
                                    <span className="text-[9px] font-bold uppercase text-slate-500 block">ORDER</span>
                                    <span className="font-mono font-bold text-slate-700">{rb.orderNo || '-'}</span>
                                  </div>
                                  <div className="rounded-lg bg-slate-50 border border-slate-200 px-2 py-1.5">
                                    <span className="text-[9px] font-bold uppercase text-slate-500 block">PAIRS</span>
                                    <span className="font-mono font-bold text-slate-700">{pairs > 0 ? pairs.toLocaleString() : '-'}</span>
                                  </div>
                                  <div className="rounded-lg bg-indigo-50 border border-indigo-200 px-2 py-1.5">
                                    <span className="text-[9px] font-bold uppercase text-indigo-700 block">AMOUNT</span>
                                    <span className="font-mono font-black text-indigo-800">{formatCurrency(rb.amount, settings.currency)}</span>
                                  </div>
                                </div>
                                <div className="flex items-center justify-end gap-1.5 pt-1" onClick={e => e.stopPropagation()}>
                                  <button
                                    type="button"
                                    onClick={() => requestBillUnlock(() => setSelectedReceiveBillDetail(rb))}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold bg-indigo-50 text-indigo-700 hover:bg-indigo-100 cursor-pointer"
                                  >
                                    <Eye className="w-3.5 h-3.5" />
                                    <span>View</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => requestBillUnlock(() => handleOpenEditReceiveBill(rb))}
                                    className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-50 cursor-pointer"
                                    title="Edit Bill"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  {canDeleteRecords && (
                                    <button
                                      type="button"
                                      onClick={() => setReceiveBillToDelete(rb)}
                                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                      title="Delete Bill"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        {/* Desktop Table View (>= 768px) */}
                        <div className="erp-desktop-only">
                          <DragScrollDiv className="overflow-x-auto">
                            <table className="w-full text-left text-xs bg-white rounded-xl border border-indigo-200 overflow-hidden">
                              <thead className="bg-indigo-50 border-b border-indigo-200 text-indigo-900 font-bold">
                                <tr>
                                  <th className="py-2.5 px-3 text-center w-9">
                                    <input
                                      type="checkbox"
                                      checked={
                                        filteredExportReceiveBills.length > 0 &&
                                        filteredExportReceiveBills.every(r => selectedExportReceiveBillIds.includes(r.id))
                                      }
                                      onChange={() => {
                                        const allIds = filteredExportReceiveBills.map(r => r.id);
                                        const allSel = allIds.length > 0 && allIds.every(id => selectedExportReceiveBillIds.includes(id));
                                        setSelectedExportReceiveBillIds(allSel ? [] : allIds);
                                      }}
                                      className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                                      aria-label="Select all export receive bills"
                                    />
                                  </th>
                                  <th className="py-2.5 px-3">Bill No.</th>
                                  <th className="py-2.5 px-3">Date</th>
                                  <th className="py-2.5 px-3">Party</th>
                                  <th className="py-2.5 px-3">Order No.</th>
                                  <th className="py-2.5 px-3 text-right">Total Pairs</th>
                                  <th className="py-2.5 px-3 text-right">Bill Amount</th>
                                  <th className="py-2.5 px-3 text-center">Status</th>
                                  <th className="py-2.5 px-3 text-center">Actions</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-indigo-100">
                                {filteredExportReceiveBills.map(rb => {
                                  const pairs = rb.totalPairs ?? rb.qty ?? 0;
                                  const isPaid = rb.status === 'paid';
                                  return (
                                    <tr
                                      key={rb.id}
                                      onClick={() => requestBillUnlock(() => setSelectedReceiveBillDetail(rb))}
                                      className="hover:bg-indigo-50/50 cursor-pointer"
                                    >
                                      <td className="py-2.5 px-3 text-center" onClick={e => e.stopPropagation()}>
                                        <input
                                          type="checkbox"
                                          checked={selectedExportReceiveBillIds.includes(rb.id)}
                                          onChange={() =>
                                            setSelectedExportReceiveBillIds(prev =>
                                              prev.includes(rb.id) ? prev.filter(id => id !== rb.id) : [...prev, rb.id]
                                            )
                                          }
                                          className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                                          aria-label={`Select export receive bill ${rb.billNo}`}
                                        />
                                      </td>
                                      <td className="py-2.5 px-3 font-mono font-black text-indigo-700">
                                        <span className="inline-flex items-center gap-1">
                                          <span>{rb.billNo}</span>
                                          {(rb.attachments?.length || 0) > 0 && <Paperclip className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
                                        </span>
                                      </td>
                                      <td className="py-2.5 px-3 font-mono text-slate-600">{formatDDMMYYYY(rb.date || rb.receiveDate)}</td>
                                      <td className="py-2.5 px-3 font-bold text-slate-900">{rb.partyName || 'Unassigned'}</td>
                                      <td className="py-2.5 px-3 font-mono text-slate-600">{rb.orderNo || '-'}</td>
                                      <td className="py-2.5 px-3 text-right font-mono text-slate-700">
                                        {pairs > 0 ? pairs.toLocaleString() : '-'}
                                      </td>
                                      <td className="py-2.5 px-3 text-right font-mono font-black text-indigo-700">
                                        {formatCurrency(rb.amount, settings.currency)}
                                      </td>
                                      <td className="py-2.5 px-3 text-center">
                                        <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${
                                          isPaid
                                            ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                                            : 'bg-rose-100 text-rose-800 border-rose-300'
                                        }`}>
                                          {isPaid ? 'Paid' : 'Unpaid'}
                                        </span>
                                      </td>
                                      <td className="py-2.5 px-3 text-center" onClick={e => e.stopPropagation()}>
                                        <div className="flex items-center justify-center gap-1.5">
                                          <button
                                            type="button"
                                            onClick={() => requestBillUnlock(() => setSelectedReceiveBillDetail(rb))}
                                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-bold bg-indigo-50 text-indigo-700 hover:bg-indigo-100 cursor-pointer"
                                            title="View Bill"
                                          >
                                            <Eye className="w-3.5 h-3.5" />
                                            <span>View</span>
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => requestBillUnlock(() => handleOpenEditReceiveBill(rb))}
                                            className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-50 cursor-pointer"
                                            title="Edit Bill"
                                          >
                                            <Pencil className="w-3.5 h-3.5" />
                                          </button>
                                          {canDeleteRecords && (
                                            <button
                                              type="button"
                                              onClick={() => setReceiveBillToDelete(rb)}
                                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                              title="Delete Bill"
                                            >
                                              <Trash2 className="w-3.5 h-3.5" />
                                            </button>
                                          )}
                                        </div>
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </DragScrollDiv>
                        </div>
                      </div>
                    )}
                  </div>
                )}
                  </div>
                )}
              </>
            )}

            {/* ===============================================================
                PAGE 3: BILL DETAIL PAGE (LIGHT / BLUE / WHITE + ORANGE PREVIEW)
                =============================================================== */}
            {exportView === 'bill_detail' && liveSelectedBillDetail && (() => {
              const billDetail = liveSelectedBillDetail;
              const isCancelled = Boolean(billDetail.isCancelled);
              const linkedParty = exportParties.find(p => p.id === billDetail.partyId) || null;
              const sellerName = getExportSellerName(settings.factoryName);
              const sellerAddress = [settings.address, settings.city].filter(Boolean).join(', ');
              const billSplit = splitBillItemsAndAdjustments(billDetail);
              const mobileItems =
                billSplit.glovesItems.length > 0
                  ? billSplit.glovesItems.map((it, idx) => ({
                      id: it.id || String(idx),
                      article: it.article,
                      subLabel: it.size && it.size.toLowerCase() !== 'standard' ? it.size : undefined,
                      qty: Number(it.qty) || 0,
                      rate: Number(it.rate) || 0,
                      amount: Number(it.amount) || 0,
                      isMinus: it.rowType === 'minus'
                    }))
                  : billSplit.hasAnyAdjustments
                    ? []
                    : [
                        {
                          id: 'fallback-1',
                          article: billDetail.description || 'Export Gloves',
                          qty: Number(billDetail.totalPairs) || 0,
                          rate: 0,
                          amount: Number(billDetail.billAmount) || 0
                        }
                      ];
              const isSyntheticBill = syntheticTxByBillId.has(billDetail.id);
              const mobileMoreActions = [
                {
                  id: 'print',
                  label: 'Print Bill',
                  onClick: () => triggerPrintBill(billDetail)
                },
                ...(!isCancelled && !isSyntheticBill
                  ? [
                      ...(billDetail.status !== 'paid'
                        ? [
                            {
                              id: 'payment',
                              label: 'Record Payment',
                              tone: 'primary' as const,
                              onClick: () => handleOpenAddExportPayment(billDetail.partyId, billDetail)
                            }
                          ]
                        : []),
                      {
                        id: 'move',
                        label: 'Move Bill To Another Order',
                        onClick: () => setBillToMove(billDetail)
                      },
                      {
                        id: 'dispatch',
                        label: billDetail.isDispatched ? 'Dispatched (Toggle)' : 'Mark Dispatched',
                        onClick: () => handleToggleDispatchBill(billDetail)
                      },
                      {
                        id: 'cancel',
                        label: 'Mark Delivery as Cancelled',
                        tone: 'warning' as const,
                        onClick: () => {
                          setCancelBillReasonInput('Delivery Deleted by User - Delivered by Mistake');
                          setBillToCancel(billDetail);
                        }
                      }
                    ]
                  : [])
              ];

              const exportBillDir = getExportBillHighAimsSpec(billDetail);
              return (
                <>
                {/* MOBILE ONLY (<= 768px): Dedicated Mobile App Bill Detail View */}
                <div className="erp-mobile-only fixed inset-0 z-[78] bg-white flex flex-col overflow-hidden">
                  <MobileBillDetailView
                    billKey={`export_${billDetail.id}`}
                    billNo={billDetail.billNo}
                    dateTimeLabel={formatKhataDateTime(billDetail.date, billDetail.createdAt)}
                    statusLabel={isCancelled ? 'DELIVERY CANCELLED' : billDetail.status === 'paid' ? 'PAID' : 'UNPAID'}
                    statusTone={isCancelled ? 'cancelled' : billDetail.status === 'paid' ? 'paid' : 'unpaid'}
                    orderNo={billDetail.orderNo}
                    sellerName={sellerName}
                    sellerPhone={settings.phone || undefined}
                    sellerAddress={sellerAddress || undefined}
                    customerName={billDetail.companyName || 'Unassigned'}
                    customerPhone={linkedParty?.phone || undefined}
                    customerAddress={linkedParty?.address || undefined}
                    onSaveAddress={
                      linkedParty
                        ? nextAddr => {
                            updateParty(linkedParty.id, { address: nextAddr });
                            showToast('Customer address updated');
                          }
                        : undefined
                    }
                    items={mobileItems}
                    adjustments={billSplit.adjustments}
                    glovesAmount={billSplit.glovesAmount}
                    totalExpensePlus={billSplit.totalExpensePlus}
                    totalFreightPlus={billSplit.totalFreightPlus}
                    totalOtherPlus={billSplit.totalOtherPlus}
                    totalAdjustmentsMinus={billSplit.totalAdjustmentsMinus}
                    totalQty={billSplit.glovesTotalPairs}
                    totalAmount={Number(billDetail.billAmount) || 0}
                    currency={settings.currency}
                    billCategoryLabel={billDetail.billCategory === 'material_receipt' ? 'Material Receipt' : undefined}
                    directionLabel={exportBillDir.label}
                    directionTone={exportBillDir.direction}
                    preserveRawArticle={billDetail.billCategory === 'material_receipt'}
                    attachments={billDetail.attachments}
                    isCancelled={isCancelled}
                    cancelDateLabel={billDetail.cancelledAt ? formatDDMMYYYY(billDetail.cancelledAt.slice(0, 10)) : undefined}
                    cancelReason={billDetail.cancelReason}
                    originalAmount={billDetail.originalBillAmount}
                    originalQty={billDetail.originalTotalPairs}
                    moveHistoryLabels={(billDetail.moveHistory || []).map(
                      mh =>
                        `Bill Moved From ${mh.fromCustomerName} to ${mh.toCustomerName} on ${formatDDMMYYYY(mh.movedAt.slice(0, 10))}${mh.reason ? ` (${mh.reason})` : ''}`
                    )}
                    detailsNote={billDetail.description}
                    paidAmount={billDetail.paidAmount}
                    remainingAmount={Math.max(0, (Number(billDetail.billAmount) || 0) - (Number(billDetail.paidAmount) || 0))}
                    onBack={() => {
                      if (billBackTarget === 'party_khata' && linkedParty) {
                        setSelectedExportPartyId(linkedParty.id);
                        setExportView('party_khata');
                      } else {
                        setExportView('list');
                        setExportTab('bill');
                      }
                    }}
                    onPdf={() => {
                      downloadExportBillPdf({ bill: billDetail, party: linkedParty, settings });
                      showToast(`Opened Bill ${billDetail.billNo} PDF`);
                    }}
                    onShare={() => handleSendBillWhatsApp(billDetail)}
                    onPreview={() => {
                      setPreviewBill(billDetail);
                      setExportView('bill_preview');
                    }}
                    onEdit={!isCancelled ? () => handleOpenEditExportBill(billDetail) : undefined}
                    onDelete={canDeleteRecords ? () => setBillToDelete(billDetail) : undefined}
                    moreActions={mobileMoreActions}
                  />
                </div>

                {/* DESKTOP / LAPTOP UNCHANGED (>= 769px) */}
                <div className="erp-desktop-only bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden max-w-4xl mx-auto">
                  {/* Top Navigation Bar */}
                  <div className="px-4 sm:px-6 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (billBackTarget === 'party_khata' && linkedParty) {
                          setSelectedExportPartyId(linkedParty.id);
                          setExportView('party_khata');
                        } else {
                          setExportView('list');
                          setExportTab('bill');
                        }
                      }}
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-700 hover:text-blue-900 cursor-pointer"
                    >
                      <ArrowLeft className="w-4 h-4" />
                      <span>
                        {billBackTarget === 'party_khata' && linkedParty
                          ? `Back to ${linkedParty.name}`
                          : 'Back to All Bills'}
                      </span>
                    </button>
                    {isCancelled ? (
                      <span className="rounded-full border border-rose-700 bg-rose-600 px-3 py-0.5 text-[11px] font-black uppercase text-white">
                        DELIVERY CANCELLED
                      </span>
                    ) : (
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-[11px] font-black uppercase ${
                          billDetail.status === 'paid'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-rose-50 text-rose-700 border-rose-200'
                        }`}
                      >
                        {billDetail.status === 'paid' ? 'Paid' : 'Unpaid'}
                      </span>
                    )}
                  </div>

                  {/* Cancelled Audit Banner */}
                  {isCancelled && (
                    <div className="px-5 sm:px-6 py-4 bg-rose-50 border-b-2 border-rose-300 text-xs text-rose-950 space-y-1.5">
                      <div className="font-black uppercase flex items-center gap-1.5 text-rose-700 text-sm">
                        <Ban className="w-4 h-4 shrink-0" />
                        <span>DELIVERY CANCELLED - GOODS NOT DELIVERED</span>
                      </div>
                      <p className="font-bold text-rose-900">
                        Goods for this bill were not delivered. Delivery was deleted and this amount is excluded from totals.
                      </p>
                      <div className="text-[11px] text-rose-700 flex flex-wrap gap-x-4 gap-y-1">
                        {billDetail.cancelledAt && (
                          <span>Cancel Date: <strong>{formatDDMMYYYY(billDetail.cancelledAt.slice(0, 10))}</strong></span>
                        )}
                        <span>
                          Reason: <strong>{billDetail.cancelReason || 'Delivery Deleted by User - Delivered by Mistake'}</strong>
                        </span>
                        <span>
                          Amount for Total: <strong>{formatCurrency(0, settings.currency)}</strong>
                          {(billDetail.originalBillAmount || 0) > 0 && (
                            <span className="ml-1.5 line-through text-rose-500">
                              ({formatCurrency(billDetail.originalBillAmount || 0, settings.currency)} / {(billDetail.originalTotalPairs || 0).toLocaleString()} Pairs)
                            </span>
                          )}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Move History Audit Banner */}
                  {billDetail.moveHistory && billDetail.moveHistory.length > 0 && (
                    <div className="px-5 sm:px-6 py-2.5 bg-indigo-50 border-b border-indigo-200 text-[11px] text-indigo-900 space-y-1">
                      {billDetail.moveHistory.map((mh, idx) => (
                        <div key={idx} className="font-bold flex items-center gap-1.5">
                          <ArrowRightLeft className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                          <span>
                            Bill Moved From <strong>{mh.fromCustomerName}</strong> to <strong>{mh.toCustomerName}</strong> on{' '}
                            {formatDDMMYYYY(mh.movedAt.slice(0, 10))}
                            {mh.reason ? ` (${mh.reason})` : ''}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Seller Company Header + Bill # & Date/Time */}
                  <div className="px-5 sm:px-6 py-5 bg-blue-50/60 border-b border-blue-100 flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <h2 className="text-lg sm:text-xl font-black uppercase tracking-tight text-slate-900">
                        {sellerName}
                      </h2>
                      <p className="text-xs text-slate-600 mt-1">
                        {settings.phone || '-'}{sellerAddress ? ` • ${sellerAddress}` : ''}
                      </p>
                    </div>
                    <div className="text-left sm:text-right">
                      <div className={`text-base font-black font-mono ${isCancelled ? 'line-through text-rose-700' : 'text-blue-700'}`}>
                        Bill No. {stripHashes(billDetail.billNo)}
                      </div>
                      <div className="text-xs font-mono tabular-nums text-slate-600 mt-0.5">
                        {formatKhataDateTime(billDetail.date, billDetail.createdAt)}
                      </div>
                    </div>
                  </div>

                  {/* Customer Info + High Aims Status + Bill No. */}
                  <div className="px-5 sm:px-6 py-4 border-b border-slate-200 bg-white space-y-2 text-xs sm:text-sm">
                    <div className="grid grid-cols-1 sm:grid-cols-3 items-center gap-2">
                      <div>
                        <span className="text-slate-500 font-semibold">Bill To: </span>
                        <span className="font-black text-slate-900">{billDetail.companyName || 'Unassigned'}</span>
                        {(!billDetail.partyId || billDetail.companyName === 'Unassigned') && (
                          <span className="ml-1.5 inline-flex items-center rounded-md border border-slate-300 bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                            Unassigned
                          </span>
                        )}
                      </div>
                      <div className="sm:text-center">
                        <span className={`text-xs sm:text-sm font-black ${exportBillDir.textClass}`}>
                          {exportBillDir.label}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center sm:justify-end gap-2">
                        <span className={`font-mono text-xs font-black ${isCancelled ? 'line-through text-rose-700' : 'text-blue-700'}`}>
                          BILL NO. {stripHashes(billDetail.billNo)}
                        </span>
                        {billDetail.orderNo && (
                          <span className="font-mono text-xs font-bold text-blue-700 bg-blue-50 border border-blue-200 px-2.5 py-0.5 rounded-lg">
                            Order #{billDetail.orderNo}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
                      <span className="inline-flex items-center gap-1">
                        <Phone className="w-3.5 h-3.5 text-slate-400" />
                        <span>{linkedParty?.phone || 'No phone saved'}</span>
                      </span>

                      <div className="inline-flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-slate-400" />
                        {linkedParty?.address && !isAddingBillAddress ? (
                          <button
                            type="button"
                            onClick={() => {
                              setInlineAddressInput(linkedParty.address || '');
                              setIsAddingBillAddress(true);
                            }}
                            className="text-slate-700 hover:text-blue-700 hover:underline cursor-pointer"
                            title="Click to edit address"
                          >
                            {linkedParty.address}
                          </button>
                        ) : !isAddingBillAddress && linkedParty ? (
                          <button
                            type="button"
                            onClick={() => {
                              setInlineAddressInput('');
                              setIsAddingBillAddress(true);
                            }}
                            className="font-bold text-blue-600 hover:underline cursor-pointer"
                          >
                            + Add Address
                          </button>
                        ) : null}
                      </div>
                    </div>

                    {isAddingBillAddress && linkedParty && (
                      <div className="flex items-center gap-2 pt-1 max-w-md">
                        <input
                          type="text"
                          autoFocus
                          value={inlineAddressInput}
                          onChange={e => setInlineAddressInput(e.target.value)}
                          placeholder="Enter customer address..."
                          className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-blue-300 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveInlineBillAddress(linkedParty.id)}
                          className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-bold cursor-pointer"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setIsAddingBillAddress(false)}
                          className="px-2.5 py-1.5 rounded-lg text-xs font-bold text-slate-500 hover:bg-slate-100 cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Items Table: # | ITEM | QTY | RATE | AMOUNT (Unclipped horizontal scroll on mobile, full fit on desktop) */}
                  <div className="p-3 sm:p-6 space-y-4">
                    <DragScrollDiv className="rounded-xl border border-slate-200 overflow-x-auto touch-pan-x">
                      <table className="w-full min-w-[560px] sm:min-w-full text-left text-xs sm:text-sm border-collapse">
                        <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-black uppercase text-[10px]">
                          <tr>
                            <th className="py-2.5 px-3 w-10 text-center whitespace-nowrap">#</th>
                            <th className="py-2.5 px-3 min-w-[160px]">ITEM</th>
                            <th className="py-2.5 px-3 text-right whitespace-nowrap">Qty</th>
                            <th className="py-2.5 px-3 text-right whitespace-nowrap">RATE</th>
                            <th className="py-2.5 px-3 text-right whitespace-nowrap">AMOUNT</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {billSplit.glovesItems.length > 0 ? (
                            billSplit.glovesItems.map((it, idx) => (
                              <tr key={it.id || idx} className={isCancelled ? 'opacity-60 line-through' : ''}>
                                <td className="py-2.5 px-3 text-center font-mono text-slate-500 whitespace-nowrap">{idx + 1}</td>
                                <td className="py-2.5 px-3 font-bold text-slate-900">
                                  {billDetail.billCategory === 'material_receipt' ? it.article : formatGloveItemName(it.article)}
                                  {it.size && it.size.toLowerCase() !== 'standard' && (
                                    <span className="ml-1.5 text-xs font-mono font-normal text-slate-500">
                                      ({it.size})
                                    </span>
                                  )}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                                  {Number(it.qty).toLocaleString()}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                                  {formatCurrency(Number(it.rate) || 0, settings.currency)}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-slate-900 whitespace-nowrap">
                                  {formatCurrency(Number(it.amount) || 0, settings.currency)}
                                </td>
                              </tr>
                            ))
                          ) : billSplit.hasAnyAdjustments ? (
                            <tr>
                              <td colSpan={5} className="py-3 px-3 text-center text-xs text-slate-500">
                                No glove items — see itemized adjustments below
                              </td>
                            </tr>
                          ) : (
                            <tr className={isCancelled ? 'opacity-60 line-through' : ''}>
                              <td className="py-2.5 px-3 text-center font-mono text-slate-500 whitespace-nowrap">1</td>
                              <td className="py-2.5 px-3 font-bold text-slate-900">
                                {billDetail.billCategory === 'material_receipt'
                                  ? (billDetail.description || 'Material Receipt')
                                  : formatGloveItemName(billDetail.description || 'Export Gloves')}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                                {(Number(billDetail.totalPairs) || 0).toLocaleString()}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">-</td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-slate-900 whitespace-nowrap">
                                {formatCurrency(billDetail.billAmount, settings.currency)}
                              </td>
                            </tr>
                          )}
                        </tbody>
                        <tfoot className={`border-t font-black ${isCancelled ? 'bg-rose-50/70 border-rose-200' : 'bg-blue-50/60 border-blue-200'}`}>
                          <tr>
                            <td className="py-3 px-3 whitespace-nowrap" colSpan={2}>
                              {billSplit.hasAnyAdjustments ? 'Total Gloves' : 'Total'}
                            </td>
                            <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                              {isCancelled ? (
                                <span>
                                  0{' '}
                                  <span className="text-[10px] font-normal line-through text-slate-400">
                                    ({(Number(billDetail.originalTotalPairs ?? billSplit.glovesTotalPairs) || 0).toLocaleString()})
                                  </span>
                                </span>
                              ) : (
                                billSplit.glovesTotalPairs.toLocaleString()
                              )}
                            </td>
                            <td className="py-3 px-3 whitespace-nowrap" />
                            <td className={`py-3 px-3 text-right font-mono tabular-nums text-sm sm:text-base whitespace-nowrap ${isCancelled ? 'text-rose-700' : 'text-blue-700'}`}>
                              {isCancelled
                                ? formatCurrency(0, settings.currency)
                                : formatCurrency(billSplit.hasAnyAdjustments ? billSplit.glovesAmount : billDetail.billAmount, settings.currency)}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </DragScrollDiv>

                    {billSplit.hasAnyAdjustments && (
                      <div className="rounded-xl border border-slate-200 overflow-hidden bg-white">
                        <div className="px-4 py-2 bg-slate-100 border-b border-slate-200 text-[10px] font-black uppercase tracking-wider text-slate-700">
                          Additional Adjustments (Expense / Freight / Tax / Discount)
                        </div>
                        <DragScrollDiv className="overflow-x-auto touch-pan-x">
                          <table className="w-full min-w-[540px] sm:min-w-full text-left text-xs border-collapse">
                            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-black uppercase text-[10px]">
                              <tr>
                                <th className="py-2 px-3 w-10 text-center">#</th>
                                <th className="py-2 px-3">Type</th>
                                <th className="py-2 px-3">Description</th>
                                <th className="py-2 px-3">Qty / Size</th>
                                <th className="py-2 px-3 text-center">+ / -</th>
                                <th className="py-2 px-3 text-right">Amount</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {billSplit.adjustments.map((adj, idx) => {
                                const isMinus = adj.sign === 'minus';
                                return (
                                  <tr key={adj.id || idx} className={isMinus ? 'bg-rose-50/70' : 'bg-emerald-50/30'}>
                                    <td className="py-2 px-3 text-center font-mono text-slate-500">{idx + 1}</td>
                                    <td className="py-2 px-3">
                                      <span className="px-2 py-0.5 rounded bg-slate-200 text-slate-800 font-black text-[10px] uppercase">
                                        {adj.category}
                                      </span>
                                    </td>
                                    <td className="py-2 px-3 font-bold text-slate-900">{adj.description}</td>
                                    <td className="py-2 px-3 font-mono text-slate-600">
                                      {[adj.qty ? Number(adj.qty).toLocaleString() : '', adj.size || ''].filter(Boolean).join(' • ') || '-'}
                                    </td>
                                    <td className="py-2 px-3 text-center">
                                      <span className={`px-2 py-0.5 rounded text-[10px] font-black uppercase ${isMinus ? 'bg-rose-600 text-white' : 'bg-emerald-600 text-white'}`}>
                                        {isMinus ? '- MINUS' : '+ PLUS'}
                                      </span>
                                    </td>
                                    <td className={`py-2 px-3 text-right font-mono tabular-nums font-black ${isMinus ? 'text-rose-700' : 'text-emerald-700'}`}>
                                      {isMinus ? '-' : '+'} {formatCurrency(Math.abs(Number(adj.amount) || 0), settings.currency)}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </DragScrollDiv>
                        <div className="p-3.5 bg-slate-50 border-t border-slate-200 font-mono text-xs space-y-1 max-w-sm ml-auto">
                          <div className="flex justify-between font-bold text-slate-700">
                            <span>Total Gloves Amount</span>
                            <span className="tabular-nums text-slate-900">{formatCurrency(billSplit.glovesAmount, settings.currency)}</span>
                          </div>
                          <div className="flex justify-between font-bold text-emerald-700">
                            <span>+ Total Expenses</span>
                            <span className="tabular-nums">+ {formatCurrency(billSplit.totalExpensePlus, settings.currency)}</span>
                          </div>
                          <div className="flex justify-between font-bold text-emerald-700">
                            <span>+ Total Freight</span>
                            <span className="tabular-nums">+ {formatCurrency(billSplit.totalFreightPlus, settings.currency)}</span>
                          </div>
                          {billSplit.totalOtherPlus > 0 && (
                            <div className="flex justify-between font-bold text-emerald-700">
                              <span>+ Total Tax / Other</span>
                              <span className="tabular-nums">+ {formatCurrency(billSplit.totalOtherPlus, settings.currency)}</span>
                            </div>
                          )}
                          <div className="flex justify-between font-bold text-rose-700">
                            <span>- Total Minus</span>
                            <span className="tabular-nums">- {formatCurrency(billSplit.totalAdjustmentsMinus, settings.currency)}</span>
                          </div>
                          <div className="flex justify-between pt-1.5 border-t border-slate-300 text-sm font-black text-blue-700">
                            <span>= TOTAL BALANCE</span>
                            <span className="tabular-nums">
                              {isCancelled ? formatCurrency(0, settings.currency) : formatCurrency(billDetail.billAmount, settings.currency)}
                            </span>
                          </div>
                        </div>
                      </div>
                    )}

                    {(billDetail.paidAmount > 0 || billDetail.description) && (
                      <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-xs space-y-1.5">
                        {billDetail.description && (
                          <div className="text-slate-600">
                            <span className="font-bold text-slate-800">Details: </span>
                            {billDetail.billCategory === 'material_receipt'
                              ? billDetail.description
                              : formatGloveItemName(billDetail.description)}
                          </div>
                        )}
                        {!isCancelled && billDetail.paidAmount > 0 && (
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-200">
                            <span className="font-bold text-emerald-700">
                              Paid: {formatCurrency(billDetail.paidAmount || 0, settings.currency)}
                            </span>
                            <span className="font-black text-rose-600">
                              Remaining: {formatCurrency(Math.max(0, billDetail.billAmount - (billDetail.paidAmount || 0)), settings.currency)}
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                    <BillAttachmentsViewer attachments={billDetail.attachments} />
                  </div>

                  {/* Bottom Buttons */}
                  <div className="px-5 sm:px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      {!isCancelled && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleOpenEditExportBill(billDetail)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-white hover:bg-blue-50 text-blue-700 border border-blue-200 cursor-pointer transition"
                          >
                            <Edit className="w-3.5 h-3.5" />
                            <span>Edit Entry</span>
                          </button>
                          {!syntheticTxByBillId.has(billDetail.id) && (
                            <>
                              <button
                                type="button"
                                onClick={() => setBillToMove(billDetail)}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 cursor-pointer transition"
                              >
                                <ArrowRightLeft className="w-3.5 h-3.5" />
                                <span>Move Bill To Another Order</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setCancelBillReasonInput('Delivery Deleted by User - Delivered by Mistake');
                                  setBillToCancel(billDetail);
                                }}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 cursor-pointer transition"
                              >
                                <Ban className="w-3.5 h-3.5" />
                                <span>Mark Delivery as Cancelled</span>
                              </button>
                            </>
                          )}
                        </>
                      )}
                      {canDeleteRecords && (
                        <button
                          type="button"
                          onClick={() => setBillToDelete(billDetail)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 cursor-pointer transition"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Delete Entry</span>
                        </button>
                      )}
                      {!isCancelled && !syntheticTxByBillId.has(billDetail.id) && billDetail.status !== 'paid' && (
                        <button
                          type="button"
                          onClick={() => handleOpenAddExportPayment(billDetail.partyId, billDetail)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer transition"
                        >
                          <ArrowDownLeft className="w-3.5 h-3.5" />
                          <span>Record Payment</span>
                        </button>
                      )}
                      {!isCancelled && !syntheticTxByBillId.has(billDetail.id) && (
                        <button
                          type="button"
                          onClick={() => handleToggleDispatchBill(billDetail)}
                          className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border cursor-pointer transition ${
                            billDetail.isDispatched
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          <Truck className="w-3.5 h-3.5" />
                          <span>{billDetail.isDispatched ? 'Dispatched' : 'Mark Dispatched'}</span>
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          downloadExportBillPdf({ bill: billDetail, party: linkedParty, settings });
                          showToast(`Opened Bill ${billDetail.billNo} PDF`);
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-black bg-rose-600 hover:bg-rose-700 text-white shadow-sm cursor-pointer transition"
                      >
                        <FileText className="w-4 h-4" />
                        <span>View This Bill PDF</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setPreviewBill(billDetail);
                          setExportView('bill_preview');
                        }}
                        className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-xs font-black bg-blue-600 hover:bg-blue-700 text-white shadow-sm cursor-pointer transition"
                      >
                        <Eye className="w-4 h-4" />
                        <span>PREVIEW</span>
                      </button>
                    </div>
                  </div>
                </div>
                </>
              );
            })()}

            {/* ===============================================================
                PAGE 4: WHITE PDF BILL PREVIEW PAGE
                =============================================================== */}
            {exportView === 'bill_preview' && livePreviewBill && (() => {
              const pvBill = livePreviewBill;
              const pvSplit = splitBillItemsAndAdjustments(pvBill);
              const linkedParty = exportParties.find(p => p.id === pvBill.partyId) || null;
              const sellerName = getExportSellerName(settings.factoryName);
              const sellerAddress = [settings.address, settings.city].filter(Boolean).join(', ');
              const pvDir = getExportBillHighAimsSpec(pvBill);

              return (
                <div className="space-y-4 max-w-4xl mx-auto">
                  {pvBill.isCancelled && (
                    <div className="rounded-xl bg-rose-50 border border-rose-300 px-4 py-2.5 text-xs font-black text-rose-800 flex items-center gap-2">
                      <Ban className="w-4 h-4 shrink-0" />
                      <span>NOT DELIVERED - BILL CANCELLED ({pvBill.cancelReason || 'Bill Was Deleted - Mal Not Delivered'})</span>
                    </div>
                  )}
                  {/* White Printable Invoice Card */}
                  <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 sm:p-10 text-slate-900 space-y-6">
                    {/* Top Seller Info */}
                    <div className="border-b-2 border-slate-200 pb-4 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                      <div>
                        <h1 className="text-xl sm:text-2xl font-black uppercase tracking-tight text-slate-900">
                          {sellerName}
                        </h1>
                        {settings.phone && (
                          <p className="text-xs text-slate-600 mt-1 font-mono">Phone: {settings.phone}</p>
                        )}
                        {sellerAddress && (
                          <p className="text-xs text-slate-600 mt-0.5">{sellerAddress}</p>
                        )}
                      </div>
                      <div className="sm:text-right">
                        <div className="text-2xl font-black uppercase tracking-wide text-blue-700">
                          {pvBill.isCancelled ? 'CANCELLED BILL' : 'Bill'}
                        </div>
                      </div>
                    </div>

                    {/* Bill To | High Aims Got/Gave | Bill No. & Date (DD-MM-YYYY) */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 items-start gap-4 rounded-xl border border-slate-200 bg-slate-50/60 p-4 text-xs">
                      <div>
                        <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 block">
                          Bill To
                        </span>
                        <span className="text-sm sm:text-base font-black text-slate-900 block mt-0.5">
                          {pvBill.companyName}
                        </span>
                        {linkedParty?.phone && (
                          <span className="text-slate-600 font-mono block mt-0.5">{linkedParty.phone}</span>
                        )}
                        {linkedParty?.address && (
                          <span className="text-slate-600 block mt-0.5">{linkedParty.address}</span>
                        )}
                      </div>

                      <div className="sm:text-center sm:self-center">
                        <span className={`text-xs sm:text-sm font-black ${pvDir.textClass}`}>
                          {pvDir.label}
                        </span>
                      </div>

                      <div className="sm:text-right space-y-1">
                        <div>
                          <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 mr-2">
                            Bill No.
                          </span>
                          <span className={`font-mono text-sm font-black ${pvBill.isCancelled ? 'line-through text-rose-700' : 'text-slate-900'}`}>
                            {pvBill.billNo}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 mr-2">
                            Date
                          </span>
                          <span className="font-mono tabular-nums text-xs font-bold text-slate-800">
                            {formatDDMMYYYY(pvBill.date)}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Invoice Table: # | Name | Qty | Price | Amount */}
                    <div className="overflow-x-hidden sm:overflow-x-auto">
                      <table className="w-full table-fixed sm:table-auto sm:min-w-full border-collapse border border-slate-300 text-[10.5px] sm:text-sm">
                        <thead>
                          <tr className="bg-slate-100 text-slate-800 font-black uppercase text-[9.5px] sm:text-[11px]">
                            <th className="border border-slate-300 px-1.5 sm:px-3 py-2 text-center w-[8%] sm:w-12 whitespace-nowrap">#</th>
                            <th className="border border-slate-300 px-1.5 sm:px-3 py-2 text-left w-[36%] sm:w-auto sm:min-w-[160px]">Name</th>
                            <th className="border border-slate-300 px-1 sm:px-3 py-2 text-right w-[14%] sm:w-auto whitespace-nowrap">Qty</th>
                            <th className="border border-slate-300 px-1 sm:px-3 py-2 text-right w-[18%] sm:w-auto whitespace-nowrap">Price</th>
                            <th className="border border-slate-300 px-1.5 sm:px-3 py-2 text-right w-[24%] sm:w-auto whitespace-nowrap">Amount</th>
                          </tr>
                        </thead>
                        <tbody>
                          {pvSplit.glovesItems.length > 0 ? (
                            pvSplit.glovesItems.map((it, idx) => (
                              <tr key={it.id || idx}>
                                <td className="border border-slate-300 px-1.5 sm:px-3 py-2 text-center font-mono whitespace-nowrap">{idx + 1}</td>
                                <td className="border border-slate-300 px-1.5 sm:px-3 py-2 font-bold break-words leading-snug">
                                  {pvBill.billCategory === 'material_receipt' ? it.article : formatGloveItemName(it.article)}
                                  {it.size && it.size.toLowerCase() !== 'standard' ? ` (${it.size})` : ''}
                                </td>
                                <td className="border border-slate-300 px-1 sm:px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                                  {Number(it.qty).toLocaleString()}
                                </td>
                                <td className="border border-slate-300 px-1 sm:px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                                  {formatCurrency(Number(it.rate) || 0, settings.currency)}
                                </td>
                                <td className="border border-slate-300 px-1.5 sm:px-3 py-2 text-right font-mono tabular-nums font-bold whitespace-nowrap">
                                  {formatCurrency(Number(it.amount) || 0, settings.currency)}
                                </td>
                              </tr>
                            ))
                          ) : pvSplit.hasAnyAdjustments ? (
                            <tr>
                              <td colSpan={5} className="border border-slate-300 px-3 py-3 text-center text-xs text-slate-500">
                                No glove items — see itemized adjustments below
                              </td>
                            </tr>
                          ) : (
                            <tr>
                              <td className="border border-slate-300 px-1.5 sm:px-3 py-2 text-center font-mono whitespace-nowrap">1</td>
                              <td className="border border-slate-300 px-1.5 sm:px-3 py-2 font-bold break-words leading-snug">
                                {pvBill.billCategory === 'material_receipt'
                                  ? (pvBill.description || 'Material Receipt')
                                  : formatGloveItemName(pvBill.description || 'Export Gloves Shipment')}
                              </td>
                              <td className="border border-slate-300 px-1 sm:px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                                {(Number(pvBill.totalPairs) || 0).toLocaleString()}
                              </td>
                              <td className="border border-slate-300 px-1 sm:px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap">-</td>
                              <td className="border border-slate-300 px-1.5 sm:px-3 py-2 text-right font-mono tabular-nums font-bold whitespace-nowrap">
                                {formatCurrency(pvBill.billAmount, settings.currency)}
                              </td>
                            </tr>
                          )}
                        </tbody>
                        <tfoot>
                          <tr className="bg-blue-50/70 font-black text-slate-900">
                            <td className="border border-slate-300 px-1.5 sm:px-3 py-2 break-words" colSpan={2}>
                              {pvSplit.hasAnyAdjustments ? 'Total Gloves' : 'Total'}
                            </td>
                            <td className="border border-slate-300 px-1 sm:px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                              {pvSplit.glovesTotalPairs.toLocaleString()}
                            </td>
                            <td className="border border-slate-300 px-1 sm:px-3 py-2" />
                            <td className="border border-slate-300 px-1.5 sm:px-3 py-2 text-right font-mono tabular-nums text-blue-700 whitespace-nowrap">
                              {formatCurrency(pvSplit.hasAnyAdjustments ? pvSplit.glovesAmount : pvBill.billAmount, settings.currency)}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>

                    {pvSplit.hasAnyAdjustments && (
                      <div className="overflow-x-hidden sm:overflow-x-auto">
                        <table className="w-full table-fixed sm:table-auto sm:min-w-full border-collapse border border-slate-300 text-[10px] sm:text-xs">
                          <thead>
                            <tr className="bg-slate-100 text-slate-800 font-black uppercase text-[9px] sm:text-[10px]">
                              <th className="border border-slate-300 px-1 sm:px-3 py-2 text-center w-[7%] sm:w-10">#</th>
                              <th className="border border-slate-300 px-1 sm:px-3 py-2 text-left w-[16%] sm:w-auto">Type</th>
                              <th className="border border-slate-300 px-1 sm:px-3 py-2 text-left w-[27%] sm:w-auto">Description</th>
                              <th className="border border-slate-300 px-1 sm:px-3 py-2 text-left w-[14%] sm:w-auto">Qty / Size</th>
                              <th className="border border-slate-300 px-1 sm:px-3 py-2 text-center w-[14%] sm:w-auto">+ / -</th>
                              <th className="border border-slate-300 px-1.5 sm:px-3 py-2 text-right w-[22%] sm:w-auto">Amount</th>
                            </tr>
                          </thead>
                          <tbody>
                            {pvSplit.adjustments.map((adj, idx) => {
                              const isMinus = adj.sign === 'minus';
                              return (
                                <tr key={adj.id || idx} className={isMinus ? 'bg-rose-50/60' : 'bg-emerald-50/30'}>
                                  <td className="border border-slate-300 px-1 sm:px-3 py-1.5 text-center font-mono">{idx + 1}</td>
                                  <td className="border border-slate-300 px-1 sm:px-3 py-1.5 font-black uppercase break-words">{adj.category}</td>
                                  <td className="border border-slate-300 px-1 sm:px-3 py-1.5 font-bold break-words">{adj.description}</td>
                                  <td className="border border-slate-300 px-1 sm:px-3 py-1.5 font-mono break-words">
                                    {[adj.qty ? Number(adj.qty).toLocaleString() : '', adj.size || ''].filter(Boolean).join(' • ') || '-'}
                                  </td>
                                  <td className={`border border-slate-300 px-1 sm:px-3 py-1.5 text-center font-black ${isMinus ? 'text-rose-700' : 'text-emerald-700'}`}>
                                    {isMinus ? '- MINUS' : '+ PLUS'}
                                  </td>
                                  <td className={`border border-slate-300 px-1.5 sm:px-3 py-1.5 text-right font-mono tabular-nums font-bold whitespace-nowrap ${isMinus ? 'text-rose-700' : 'text-emerald-700'}`}>
                                    {isMinus ? '-' : '+'} {formatCurrency(Math.abs(Number(adj.amount) || 0), settings.currency)}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {/* Total, Grand Total, Details */}
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pt-2">
                      <div className="text-xs text-slate-600 max-w-sm">
                        <span className="font-black uppercase text-[10px] text-slate-500 block mb-1">Details</span>
                        <p className="text-slate-800">
                          {[
                            pvBill.orderNo ? `Order #${pvBill.orderNo}` : '',
                            pvBill.billCategory === 'material_receipt'
                              ? (pvBill.description || 'Material Receipt')
                              : formatGloveItemName(pvBill.description || 'Thank you for your business.')
                          ].filter(Boolean).join(' • ')}
                        </p>
                      </div>

                      <div className="w-full sm:w-72 space-y-1.5 text-xs font-mono">
                        {pvSplit.hasAnyAdjustments ? (
                          <>
                            <div className="flex justify-between">
                              <span className="text-slate-600 font-semibold">Total Gloves Amount</span>
                              <span className="tabular-nums font-bold text-slate-900">
                                {formatCurrency(pvSplit.glovesAmount, settings.currency)}
                              </span>
                            </div>
                            <div className="flex justify-between text-emerald-700">
                              <span className="font-semibold">+ Total Expenses</span>
                              <span className="tabular-nums font-bold">
                                + {formatCurrency(pvSplit.totalExpensePlus, settings.currency)}
                              </span>
                            </div>
                            <div className="flex justify-between text-emerald-700">
                              <span className="font-semibold">+ Total Freight</span>
                              <span className="tabular-nums font-bold">
                                + {formatCurrency(pvSplit.totalFreightPlus, settings.currency)}
                              </span>
                            </div>
                            {pvSplit.totalOtherPlus > 0 && (
                              <div className="flex justify-between text-emerald-700">
                                <span className="font-semibold">+ Total Tax / Other</span>
                                <span className="tabular-nums font-bold">
                                  + {formatCurrency(pvSplit.totalOtherPlus, settings.currency)}
                                </span>
                              </div>
                            )}
                            <div className="flex justify-between text-rose-700">
                              <span className="font-semibold">- Total Minus</span>
                              <span className="tabular-nums font-bold">
                                - {formatCurrency(pvSplit.totalAdjustmentsMinus, settings.currency)}
                              </span>
                            </div>
                          </>
                        ) : (
                          <div className="flex justify-between">
                            <span className="text-slate-600 font-semibold">Total</span>
                            <span className="tabular-nums font-bold text-slate-900">
                              {formatCurrency(pvBill.billAmount, settings.currency)}
                            </span>
                          </div>
                        )}
                        <div className="flex justify-between border-t-2 border-slate-200 pt-2 text-sm font-black">
                          <span className="text-slate-900">{pvSplit.hasAnyAdjustments ? '= Total Balance' : 'Grand Total'}</span>
                          <span className="tabular-nums text-blue-700">
                            {formatCurrency(pvBill.billAmount, settings.currency)}
                          </span>
                        </div>
                        {(Number(pvBill.paidAmount) || 0) > 0 && (
                          <>
                            <div className="flex justify-between text-emerald-700 pt-1">
                              <span className="font-semibold">Advance / Paid</span>
                              <span className="tabular-nums font-bold">
                                - {formatCurrency(Number(pvBill.paidAmount) || 0, settings.currency)}
                              </span>
                            </div>
                            <div className="flex justify-between text-rose-700 font-black">
                              <span>Balance Due</span>
                              <span className="tabular-nums">
                                {formatCurrency(Math.max(0, (Number(pvBill.billAmount) || 0) - (Number(pvBill.paidAmount) || 0)), settings.currency)}
                              </span>
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Bottom 6 Controls: [ Edit ] [ WhatsApp (Green) ] [ Download (Blue) ] [ Print (Orange) ] [ DONE ] [ + ] */}
                  <div className="bg-white rounded-2xl border border-slate-200 p-3 shadow-xs flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleOpenEditExportBill(pvBill)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-bold cursor-pointer transition"
                      >
                        <Edit className="w-3.5 h-3.5" />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSendBillWhatsApp(pvBill)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black shadow-2xs cursor-pointer transition"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>WhatsApp</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          downloadExportBillPdf({ bill: pvBill, party: linkedParty, settings });
                          showToast(`Opened Bill ${pvBill.billNo} PDF`);
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black shadow-2xs cursor-pointer transition"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>View PDF</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => triggerPrintBill(pvBill)}
                        title="Print"
                        aria-label="Print"
                        className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-blue-700 hover:bg-blue-800 text-white shadow-2xs cursor-pointer transition"
                      >
                        <Printer className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedBillDetail(pvBill);
                          setExportView('bill_detail');
                        }}
                        className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black cursor-pointer transition"
                      >
                        DONE
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenAddExportBill(pvBill.partyId)}
                        className="w-9 h-9 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 flex items-center justify-center font-black cursor-pointer transition"
                        title="Create New Bill"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
        )}



        {/* =====================================================================
            PARTY SETTINGS MODAL ("Click here to view settings")
            ===================================================================== */}
        {isPartySettingsOpen && (settingsTargetParty || activeModalParty) && (() => {
          const modalSettingsParty = settingsTargetParty || activeModalParty!;
          const modalSettingsIsLocal =
            (modalSettingsParty.ledgerScope || (ledgerMode === 'local' ? 'local' : 'export')) === 'local';
          return (
          <div
            onClick={e => {
              if (e.target === e.currentTarget) {
                setIsPartySettingsOpen(false);
                setSettingsTargetParty(null);
              }
            }}
            className="fixed inset-0 z-[75] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs overflow-y-auto"
          >
            <form
              onSubmit={handleSavePartySettings}
              onClick={e => e.stopPropagation()}
              className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden my-auto border border-slate-200"
            >
              <div className="px-6 py-4 bg-blue-600 text-white flex items-center justify-between">
                <h3 className="font-bold text-base">Party Settings — {modalSettingsParty.name}</h3>
                <button type="button" onClick={() => { setIsPartySettingsOpen(false); setSettingsTargetParty(null); }} className="p-1 hover:bg-white/20 rounded-lg cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="p-6 space-y-4 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Party Name *</label>
                  <input
                    type="text"
                    required
                    value={editPartyName}
                    onChange={e => setEditPartyName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-semibold"
                  />
                </div>
                <div>
                  <UnifiedPartyCategoryDropdown
                    label="Party Type / Category"
                    categories={modalSettingsIsLocal ? localCategoryOptions : exportCategoryOptions}
                    value={editPartyCategoryKey}
                    onChange={key => setEditPartyCategoryKey(key)}
                    onAddCategory={() => handleOpenAddCustomCategory(modalSettingsIsLocal ? 'local' : 'export')}
                    onRenameCategory={key => handleOpenRenameCategory(modalSettingsIsLocal ? 'local' : 'export', key)}
                    onDeleteCategory={key => handleOpenDeleteCategory(modalSettingsIsLocal ? 'local' : 'export', key)}
                    required={true}
                    placeholder="-- Select Category --"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Account Type</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setEditPartyEntityKind('party')}
                      className={`py-2 px-3 rounded-xl border text-xs font-black transition cursor-pointer ${
                        editPartyEntityKind === 'party'
                          ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      Party
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditPartyEntityKind('banda')}
                      className={`py-2 px-3 rounded-xl border text-xs font-black transition cursor-pointer ${
                        editPartyEntityKind === 'banda'
                          ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      Individual
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Phone / WhatsApp</label>
                  <input
                    type="text"
                    value={editPartyPhone}
                    onChange={e => setEditPartyPhone(e.target.value)}
                    placeholder="+92..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Address / City</label>
                  <input
                    type="text"
                    value={editPartyAddress}
                    onChange={e => setEditPartyAddress(e.target.value)}
                    placeholder="City, Country"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Payment Due Date</label>
                  <input
                    type="date"
                    value={editPartyDueDate}
                    onChange={e => setEditPartyDueDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Reminder / Notes</label>
                  <input
                    type="text"
                    value={editPartyReminderNote}
                    onChange={e => setEditPartyReminderNote(e.target.value)}
                    placeholder="Optional notes..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
              </div>
              <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2">
                {canDeleteRecords ? (
                  <button
                    type="button"
                    onClick={() => {
                      setIsPartySettingsOpen(false);
                      setSettingsTargetParty(null);
                      setPartyToDelete(modalSettingsParty);
                    }}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-bold text-rose-600 hover:bg-rose-50 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete Party</span>
                  </button>
                ) : <span />}
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => { setIsPartySettingsOpen(false); setSettingsTargetParty(null); }} className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200 cursor-pointer">
                    Cancel
                  </button>
                  <button type="submit" className="px-5 py-2 rounded-xl text-xs font-black bg-blue-600 hover:bg-blue-700 text-white cursor-pointer">
                    Save Settings
                  </button>
                </div>
              </div>
            </form>
          </div>
          );
        })()}

        {/* =====================================================================
            REMINDER MODAL (Page 2 Reminder Button)
            ===================================================================== */}
        {isReminderModalOpen && activeModalParty && (
          <div
            onClick={e => {
              if (e.target === e.currentTarget) setIsReminderModalOpen(false);
            }}
            className="fixed inset-0 z-[75] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
          >
            <div
              onClick={e => e.stopPropagation()}
              className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden border border-slate-200"
            >
              <div className="px-6 py-4 bg-emerald-600 text-white flex items-center justify-between">
                <h3 className="font-bold text-base flex items-center gap-2">
                  <Bell className="w-4 h-4" />
                  <span>Payment Reminder — {activeModalParty.name}</span>
                </h3>
                <button type="button" onClick={() => setIsReminderModalOpen(false)} className="p-1 hover:bg-white/20 rounded-lg cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="p-6 space-y-4 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Reminder Date</label>
                  <input
                    type="date"
                    value={reminderDateInput}
                    onChange={e => setReminderDateInput(e.target.value)}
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
                    updateParty(activeModalParty.id, {
                      reminderDate: reminderDateInput || undefined
                    });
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
                      updateParty(activeModalParty.id, {
                        reminderDate: reminderDateInput || undefined
                      });
                      if (activeModalParty.phone) {
                        openWhatsApp(activeModalParty.phone, reminderMsgInput);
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

        {/* =====================================================================
            SMS MODAL (Page 2 SMS Button)
            ===================================================================== */}
        {isSmsModalOpen && activeModalParty && (
          <div
            onClick={e => {
              if (e.target === e.currentTarget) setIsSmsModalOpen(false);
            }}
            className="fixed inset-0 z-[75] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
          >
            <div
              onClick={e => e.stopPropagation()}
              className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden border border-slate-200"
            >
              <div className="px-6 py-4 bg-blue-600 text-white flex items-center justify-between">
                <h3 className="font-bold text-base flex items-center gap-2">
                  <Send className="w-4 h-4" />
                  <span>Send SMS — {activeModalParty.name}</span>
                </h3>
                <button type="button" onClick={() => setIsSmsModalOpen(false)} className="p-1 hover:bg-white/20 rounded-lg cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="p-6 space-y-3 text-xs">
                <div className="text-slate-600">
                  Phone: <strong className="font-mono text-slate-900">{activeModalParty.phone || 'Not saved'}</strong>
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
                {activeModalParty.phone ? (
                  <a
                    href={`sms:${activeModalParty.phone}?body=${encodeURIComponent(smsMsgInput)}`}
                    onClick={() => setIsSmsModalOpen(false)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-black bg-blue-600 hover:bg-blue-700 text-white"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Open SMS App</span>
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() => showToast('Party phone number not saved. Edit settings to add phone.', 'error')}
                    className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-200 text-slate-600 cursor-pointer"
                  >
                    No Phone Saved
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* =====================================================================
            EDIT / DELETE STANDALONE KHATA TRANSACTION MODAL
            ===================================================================== */}
        {selectedKhataTx && (
          <div
            onClick={e => {
              if (e.target === e.currentTarget && !isSavingTxEdit) setSelectedKhataTx(null);
            }}
            className="fixed inset-0 z-[75] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
          >
            <form
              onSubmit={handleSaveKhataTx}
              onClick={e => e.stopPropagation()}
              className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden border border-slate-200"
            >
              <div className="px-6 py-4 bg-blue-600 text-white flex items-center justify-between">
                <h3 className="font-bold text-base">
                  {selectedKhataTx.type === 'debit' ? 'You Gave Entry' : 'You Got Entry'}
                </h3>
                <button type="button" onClick={() => !isSavingTxEdit && setSelectedKhataTx(null)} className="p-1 hover:bg-white/20 rounded-lg cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="p-6 space-y-4 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Amount ({settings.currency}) *</label>
                  <input
                    type="number"
                    required
                    min={1}
                    step="any"
                    value={txEditAmount}
                    onChange={e => setTxEditAmount(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-black text-sm"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Details / Description</label>
                  <input
                    type="text"
                    value={txEditDesc}
                    onChange={e => setTxEditDesc(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Date *</label>
                  <input
                    type="date"
                    required
                    value={txEditDate}
                    onChange={e => setTxEditDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Bill No. / Ref (Optional)</label>
                  <input
                    type="text"
                    value={txEditBillNo}
                    onChange={e => setTxEditBillNo(e.target.value)}
                    placeholder="e.g. Bill 191, Cash, Freight"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-bold text-sm"
                  />
                </div>
              </div>
              <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {canDeleteRecords && (
                    <button
                      type="button"
                      disabled={isSavingTxEdit}
                      onClick={handleDeleteKhataTx}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-bold text-rose-600 hover:bg-rose-50 cursor-pointer disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete</span>
                    </button>
                  )}
                  {(() => {
                    const txParty = parties.find(p => p.id === selectedKhataTx.partyId) || null;
                    const linked = findLinkedBillForTx(selectedKhataTx, txParty, unifiedExportBills, allUnifiedBills);
                    if (!linked) return null;
                    const isLocal = (linked.ledgerScope || 'export') === 'local';
                    return (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedKhataTx(null);
                          if (isLocal) {
                            setSelectedLocalBillDetail(linked);
                          } else {
                            requestBillUnlock(() => {
                              setSelectedBillDetail(linked);
                              setBillBackTarget('party_khata');
                              setIsAddingBillAddress(false);
                              setExportView('bill_detail');
                            });
                          }
                        }}
                        className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-bold bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200 cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>View Bill #{linked.billNo}</span>
                      </button>
                    );
                  })()}
                </div>
                <div className="flex items-center gap-2">
                  <button type="button" disabled={isSavingTxEdit} onClick={() => setSelectedKhataTx(null)} className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200 cursor-pointer">
                    Cancel
                  </button>
                  <button type="submit" disabled={isSavingTxEdit} className="px-5 py-2 rounded-xl text-xs font-black bg-blue-600 hover:bg-blue-700 text-white cursor-pointer disabled:opacity-50">
                    {isSavingTxEdit ? 'Saving...' : 'Save Changes'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        )}

        {/* =====================================================================
            ADD EXPORT COMPANY MODAL (WITH CATEGORY: CUSTOMER / SUPPLIER / BANK)
            ===================================================================== */}
        {isAddExportCompanyOpen && (
          <div
            onClick={e => {
              if (e.target === e.currentTarget && !isSavingExportCompany) setIsAddExportCompanyOpen(false);
            }}
            className="fixed inset-0 z-[75] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs overflow-y-auto"
          >
            <form
              onSubmit={handleSubmitExportCompany}
              onClick={e => e.stopPropagation()}
              className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden my-auto border border-slate-200"
            >
              <div className="px-6 py-4 bg-blue-600 text-white flex items-center justify-between">
                <h3 className="font-bold text-base">Add Export Party</h3>
                <button type="button" disabled={isSavingExportCompany} onClick={() => setIsAddExportCompanyOpen(false)} className="p-1 hover:bg-white/20 rounded-lg cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="p-6 space-y-4 text-xs">
                <div>
                  <UnifiedPartyCategoryDropdown
                    label="Party Type / Category"
                    categories={exportCategoryOptions}
                    value={expCompCategory}
                    onChange={key => setExpCompCategory(key)}
                    onAddCategory={() => handleOpenAddCustomCategory('export')}
                    onRenameCategory={key => handleOpenRenameCategory('export', key)}
                    onDeleteCategory={key => handleOpenDeleteCategory('export', key)}
                    required={true}
                    placeholder="-- Select Category --"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Account Type</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setExpCompEntityKind('party')}
                      className={`py-2 px-3 rounded-xl border text-xs font-black transition cursor-pointer ${
                        expCompEntityKind === 'party'
                          ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      Party
                    </button>
                    <button
                      type="button"
                      onClick={() => setExpCompEntityKind('banda')}
                      className={`py-2 px-3 rounded-xl border text-xs font-black transition cursor-pointer ${
                        expCompEntityKind === 'banda'
                          ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      Individual
                    </button>
                  </div>
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block font-bold text-slate-700">Party Name *</label>
                    {expPartyEntryMode === 'create_new' && (
                      <button
                        type="button"
                        onClick={() => {
                          setExpPartyEntryMode('select');
                          setExpCompName('');
                          setExpCompPhone('');
                          setExpCompAddress('');
                          setExpCompOpening('');
                          setExpSelectedExistingPartyId(null);
                          setExpSelectedOption(null);
                          setExpForceCreateAnyway(false);
                        }}
                        className="text-[11px] font-bold text-blue-600 hover:underline cursor-pointer"
                      >
                        ← Select Existing Company
                      </button>
                    )}
                  </div>

                  {expPartyEntryMode === 'select' ? (
                    <>
                      <SearchablePartyDropdown
                        required
                        strictSelectOnly
                        ledgerFilter="export"
                        lockCreateScope={true}
                        defaultCreateScope="export"
                        defaultCreateCategory={expCompCategory}
                        value={expCompName}
                        placeholder="Search or select Export party A–Z..."
                        onClearSelection={() => {
                          setExpCompName('');
                          setExpCompPhone('');
                          setExpCompAddress('');
                          setExpCompOpening('');
                          setExpSelectedExistingPartyId(null);
                          setExpSelectedOption(null);
                        }}
                        onSelectParty={res => {
                          setExpCompName(res.name);
                          setExpSelectedOption(res);
                          setExpSelectedExistingPartyId(res.partyId || res.party?.id || null);
                          setExpCompPhone(res.phone || res.party?.phone || '');
                          setExpCompAddress(res.address || res.party?.address || '');
                          setExpCompOpening(
                            res.party?.openingBalance !== undefined && res.party?.openingBalance !== 0
                              ? String(res.party.openingBalance)
                              : ''
                          );
                          if (res.party?.customCategory && res.party.customCategory !== '__all_only__' && customCatById.has(res.party.customCategory)) {
                            setExpCompCategory(res.party.customCategory);
                          } else if (res.party?.exportCategory) {
                            setExpCompCategory(res.party.exportCategory);
                          } else if (res.party?.type === 'supplier') {
                            setExpCompCategory('supplier');
                          }
                        }}
                        onRequestCreateNew={() => {
                          setExpPartyEntryMode('create_new');
                          setExpSelectedExistingPartyId(null);
                          setExpSelectedOption(null);
                          setExpCompName('');
                          setExpCompPhone('');
                          setExpCompAddress('');
                          setExpCompOpening('');
                          setExpForceCreateAnyway(false);
                        }}
                      />
                      {expSelectedOption && (
                        <p className="mt-1.5 text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1">
                          Selected: {expSelectedOption.name} — saves directly to existing Ledger
                        </p>
                      )}
                    </>
                  ) : (
                    <>
                      <div className="mb-2 px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold text-[11px]">
                        Creating New Company - This will create a new Ledger
                      </div>
                      <input
                        type="text"
                        required
                        autoFocus
                        value={expCompName}
                        onChange={e => {
                          setExpCompName(e.target.value);
                          setExpForceCreateAnyway(false);
                        }}
                        placeholder="Enter New Company Name"
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-semibold"
                      />
                      {addExportSimilarMatches.length > 0 && !expForceCreateAnyway && (
                        <div className="mt-2 rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-[11px] text-amber-900 space-y-2">
                          <div className="flex items-start gap-2">
                            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                            <span>
                              Similar party already exists: <strong>{addExportSimilarMatches[0].item.name}</strong>. Did you mean this?
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                const existing = addExportSimilarMatches[0].item;
                                void runWithExportCompanyLock(async () => {
                                  selectExistingExportOption({
                                    party: existing.rawParty,
                                    partyId: existing.rawParty?.id,
                                    name: existing.name,
                                    phone: existing.phone,
                                    address: existing.address
                                  });
                                });
                              }}
                              className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold cursor-pointer"
                            >
                              Select Existing ({addExportSimilarMatches[0].item.name})
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setExpForceCreateAnyway(true);
                                void runWithExportCompanyLock(async () => {
                                  finalizeCreateNewExportParty();
                                });
                              }}
                              className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer"
                            >
                              Yes, Create New Anyway
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Contact Phone / WhatsApp</label>
                  <input
                    type="text"
                    value={expCompPhone}
                    onChange={e => setExpCompPhone(e.target.value)}
                    placeholder="+49 / +92..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Country / Address</label>
                  <input
                    type="text"
                    value={expCompAddress}
                    onChange={e => setExpCompAddress(e.target.value)}
                    placeholder="City, Country"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Opening Balance ({settings.currency})</label>
                  <input
                    type="number"
                    step="any"
                    value={expCompOpening}
                    onChange={e => setExpCompOpening(e.target.value)}
                    onFocus={e => e.target.select()}
                    placeholder="Opening Balance"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono"
                  />
                  <p className="text-[10px] text-slate-400 mt-1">Positive = You&apos;ll Get, Negative = You&apos;ll Give</p>
                </div>
              </div>
              <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
                <button type="button" disabled={isSavingExportCompany} onClick={() => setIsAddExportCompanyOpen(false)} className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200 cursor-pointer disabled:opacity-50">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={
                    isSavingExportCompany ||
                    (expPartyEntryMode === 'select' ? !expSelectedOption : !expCompName.trim())
                  }
                  className="px-5 py-2 rounded-xl text-xs font-black bg-blue-600 hover:bg-blue-700 text-white cursor-pointer disabled:opacity-50"
                >
                  {isSavingExportCompany
                    ? 'Saving...'
                    : expPartyEntryMode === 'select'
                      ? 'Open / Update Ledger'
                      : 'Save New Export Party'}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* =====================================================================
            ADD / EDIT EXPORT BILL MODAL (DOUBLE SAVE: PARTY KHATA + ALL BILLS)
            ===================================================================== */}
        {isAddExportBillOpen && (
          <div
            onClick={e => {
              if (e.target === e.currentTarget && !isSavingExportBill) setIsAddExportBillOpen(false);
            }}
            className="fixed inset-0 z-[75] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs overflow-y-auto"
          >
            <form
              onSubmit={handleRequestSaveExportBill}
              onClick={e => e.stopPropagation()}
              className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl overflow-hidden my-auto max-h-[92vh] flex flex-col border border-slate-200"
            >
              <div className="px-6 py-4 bg-blue-600 text-white flex items-center justify-between shrink-0">
                <h3 className="font-bold text-base">
                  {editingExportBillId
                    ? `Edit ${billModalScope === 'local' ? 'Local' : 'Export'} Bill (${billNoInput})`
                    : billSaveKind === 'direct_debit'
                      ? 'You Gave — Direct Entry'
                      : billModalScope === 'local'
                        ? 'Add Local Bill (Saves to Party Ledger & Local Bills)'
                        : 'Add Export Bill (Saves to Party Ledger & All Bills)'}
                </h3>
                <button type="button" onClick={() => !isSavingExportBill && setIsAddExportBillOpen(false)} className="p-1 hover:bg-white/20 rounded-lg cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-6 space-y-4 text-xs overflow-y-auto flex-1">
                {!editingExportBillId ? (
                  <div className="space-y-1.5 rounded-xl bg-slate-50 border border-slate-200 p-2.5">
                    <div className="text-[10px] font-black uppercase tracking-wider text-slate-600 px-1">
                      Bill Type Select Karen:
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setBillSaveKind('bill');
                          setBillCategory('material_receipt');
                          setBillEntryMode('manual');
                          setBillOrderIdInput('');
                          setBillOrderNoInput('');
                          setBillRateError('');
                          if (!billNoInput.trim()) {
                            setBillNoInput(billModalScope === 'local' ? getNextLocalBillNo() : getNextExportBillNo());
                          }
                        }}
                        className={`flex flex-col items-start px-3 py-2.5 rounded-lg border-2 cursor-pointer transition text-left ${
                          billSaveKind === 'bill' && billCategory === 'material_receipt'
                            ? 'bg-violet-50 border-violet-600 text-violet-950 shadow-2xs'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <div className="font-black text-xs uppercase tracking-wide">Material Receipt</div>
                        <div className="text-[10px] font-semibold opacity-75">Material wasooli — Export/Pairs me count nahi hoga</div>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setBillSaveKind('bill');
                          setBillCategory('gloves_pairs');
                          setBillRateError('');
                          if (!billNoInput.trim()) {
                            setBillNoInput(billModalScope === 'local' ? getNextLocalBillNo() : getNextExportBillNo());
                          }
                        }}
                        className={`flex flex-col items-start px-3 py-2.5 rounded-lg border-2 cursor-pointer transition text-left ${
                          billSaveKind === 'bill' && billCategory === 'gloves_pairs'
                            ? 'bg-blue-50 border-blue-600 text-blue-900 shadow-2xs'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <div className="font-black text-xs uppercase tracking-wide">Gloves / Pairs</div>
                        <div className="text-[10px] font-semibold opacity-75">Saves to Ledger + Bills / All Bills</div>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setBillSaveKind('direct_debit');
                          setBillCategory('gloves_pairs');
                        }}
                        className={`flex flex-col items-start px-3 py-2.5 rounded-lg border-2 cursor-pointer transition text-left ${
                          billSaveKind === 'direct_debit'
                            ? 'bg-rose-50 border-rose-600 text-rose-900 shadow-2xs'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <div className="font-black text-xs uppercase tracking-wide">Random Entry</div>
                        <div className="text-[10px] font-semibold opacity-75">Sirf Party Ledger — Never in Bills</div>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 border border-slate-200 p-2.5">
                    <span className="text-[11px] font-black uppercase text-slate-700 px-1">Bill Type:</span>
                    <div className="grid grid-cols-2 gap-2 w-full sm:w-auto sm:min-w-[280px]">
                      <button
                        type="button"
                        onClick={() => {
                          setBillCategory('material_receipt');
                          setBillEntryMode('manual');
                          setBillOrderIdInput('');
                          setBillOrderNoInput('');
                          setBillRateError('');
                        }}
                        className={`px-3 py-1.5 rounded-lg text-xs font-black border-2 transition cursor-pointer ${
                          billCategory === 'material_receipt'
                            ? 'bg-violet-600 text-white border-violet-600 shadow-xs'
                            : 'bg-white text-violet-800 border-violet-200 hover:bg-violet-50'
                        }`}
                      >
                        Material Receipt
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setBillCategory('gloves_pairs');
                          setBillRateError('');
                        }}
                        className={`px-3 py-1.5 rounded-lg text-xs font-black border-2 transition cursor-pointer ${
                          billCategory !== 'material_receipt'
                            ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                            : 'bg-white text-blue-700 border-blue-200 hover:bg-blue-50'
                        }`}
                      >
                        Gloves / Pairs
                      </button>
                    </div>
                  </div>
                )}

                {billSaveKind === 'direct_debit' && !editingExportBillId ? (
                  <div className="space-y-4">
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Party / Supplier / Bank *</label>
                      <SearchablePartyDropdown
                        required
                        value={parties.find(p => p.id === billCompanyId)?.name || ''}
                        ledgerFilter={billModalScope}
                        lockCreateScope={true}
                        defaultCreateScope={billModalScope}
                        placeholder={
                          billModalScope === 'local'
                            ? 'Search or select Local party A–Z...'
                            : 'Search or select Export party A–Z...'
                        }
                        onSelectParty={res => {
                          const targetParty = ensurePartyRecordForSelection(res, billModalScope);
                          if (targetParty) setBillCompanyId(targetParty.id);
                        }}
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Amount ({settings.currency}) *</label>
                      <input
                        type="number"
                        required
                        min={1}
                        step="any"
                        value={directDebitAmount}
                        onChange={e => setDirectDebitAmount(e.target.value)}
                        onFocus={e => e.target.select()}
                        placeholder="Amount"
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-black text-sm"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Details / Description</label>
                      <input
                        type="text"
                        value={billDescInput}
                        onChange={e => setBillDescInput(e.target.value)}
                        placeholder="e.g. Cash paid to supplier / Bank deposit"
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Date *</label>
                      <input
                        type="date"
                        required
                        value={billDateInput}
                        onChange={e => setBillDateInput(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Ref / Slip No. (Optional)</label>
                      <input
                        type="text"
                        value={billNoInput}
                        onChange={e => setBillNoInput(e.target.value)}
                        placeholder="Optional reference (leave empty for Cash / Ledger entry)"
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-bold text-sm"
                      />
                    </div>
                  </div>
                ) : (
                  <>
                    {/* Ledger Side Toggle: [ You Gave ] (Red) vs [ You Got ] (Green) */}
                    {(() => {
                      const isYouGaveSelected =
                        billModalScope === 'local' ? billEntryType === 'give' : billEntryType !== 'give';
                      return (
                        <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] font-black uppercase text-slate-700">
                            Ledger Entry Side:
                          </span>
                          <div className="grid grid-cols-2 gap-2 w-full sm:w-auto sm:min-w-[260px]">
                            <button
                              type="button"
                              onClick={() => setBillEntryType(billModalScope === 'local' ? 'give' : 'take')}
                              className={`px-3 py-2 rounded-lg text-xs font-black border-2 transition cursor-pointer ${
                                isYouGaveSelected
                                  ? 'bg-[#DC2626] text-white border-[#DC2626] shadow-xs'
                                  : 'bg-white text-[#DC2626] border-rose-200 hover:bg-rose-50'
                              }`}
                            >
                              You Gave
                            </button>
                            <button
                              type="button"
                              onClick={() => setBillEntryType(billModalScope === 'local' ? 'take' : 'give')}
                              className={`px-3 py-2 rounded-lg text-xs font-black border-2 transition cursor-pointer ${
                                !isYouGaveSelected
                                  ? 'bg-[#16A34A] text-white border-[#16A34A] shadow-xs'
                                  : 'bg-white text-[#16A34A] border-emerald-200 hover:bg-emerald-50'
                              }`}
                            >
                              You Got
                            </button>
                          </div>
                        </div>
                      );
                    })()}

                    {/* Mode Selector: Automatic (From Delivered Qty) | Manual Entry */}
                    {billCategory === 'material_receipt' ? (
                      <div className="rounded-xl bg-violet-50 border border-violet-200 px-3 py-2 text-[11px] font-bold text-violet-900">
                        Material Receipt — Manual Item Entry (Daily Activity me sirf Material Receipt me show hoga, Export / Total Pairs me count nahi hoga)
                      </div>
                    ) : (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-100 p-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] font-black uppercase text-slate-600 px-2">Bill Entry Mode:</span>
                        <button
                          type="button"
                          onClick={() => {
                            setBillEntryMode('automatic');
                            setBillRateError('');
                            const snap = lastAutoBillSnapshotRef.current;
                            const scopeParties = billModalScope === 'local' ? localParties : exportParties;
                            let targetCompanyId =
                              billCompanyId ||
                              snap.companyId ||
                              (billModalScope === 'export' ? selectedExportPartyId || '' : '') ||
                              scopeParties[0]?.id ||
                              '';
                            let targetOrderId = billOrderIdInput || snap.orderId || '';
                            let targetOrderNo = billOrderNoInput || snap.orderNo || '';

                            if (!targetOrderId) {
                              const normName = (s?: string) => (s || '').trim().toLowerCase();
                              const partyObj = scopeParties.find(p => p.id === targetCompanyId);
                              const partyDeliveredOrders = partyObj
                                ? orders.filter(
                                    o =>
                                      normName(o.customerName) === normName(partyObj.name) &&
                                      (orderDeliveredById.get(o.id) || 0) > 0
                                  )
                                : [];
                              const preferredOrder =
                                partyDeliveredOrders.find(o => {
                                  const an = getOrderBillRemainingAnalysis(o.id, editingExportBillId, false);
                                  return (an?.totalRemainingQty || 0) > 0;
                                }) || partyDeliveredOrders[0];

                              if (preferredOrder) {
                                targetOrderId = preferredOrder.id;
                                targetOrderNo = preferredOrder.orderNo;
                              } else if (!partyObj) {
                                const anyDelivered = orders.find(o => (orderDeliveredById.get(o.id) || 0) > 0);
                                if (anyDelivered) {
                                  targetOrderId = anyDelivered.id;
                                  targetOrderNo = anyDelivered.orderNo;
                                  const matchedParty = scopeParties.find(
                                    p => normName(p.name) === normName(anyDelivered.customerName)
                                  );
                                  if (matchedParty) targetCompanyId = matchedParty.id;
                                }
                              }
                            }

                            if (!billCompanyId && targetCompanyId) setBillCompanyId(targetCompanyId);
                            if (!billOrderIdInput && targetOrderId) {
                              setBillOrderIdInput(targetOrderId);
                              setBillOrderNoInput(targetOrderNo);
                            }
                            if (!billNoInput.trim()) {
                              setBillNoInput(
                                snap.billNo || (billModalScope === 'local' ? getNextLocalBillNo() : getNextExportBillNo())
                              );
                            }
                            if (!billDateInput) setBillDateInput(toPlainDateYMD(snap.date) || getTodayKarachiDate());
                            if (!billDescInput && snap.desc) setBillDescInput(snap.desc);

                            if (targetOrderId) {
                              const an = getOrderBillRemainingAnalysis(targetOrderId, editingExportBillId, false);
                              const populated = buildBillItemsFromOrder(targetOrderId, false);
                              if (populated.length > 0) {
                                setBillItems(populated);
                              } else if (an?.isFullyBilled) {
                                setBillItems([]);
                                showToast('This Order is already fully billed — Remaining: 0 Pairs', 'error');
                              } else {
                                const ord = orders.find(o => o.id === targetOrderId);
                                setBillItems([
                                  {
                                    id: `row-${Date.now()}`,
                                    article: ord?.items?.[0]?.title || ord?.items?.[0]?.gloveType || '',
                                    size: '',
                                    qty: '',
                                    rate: ord?.items?.[0]?.rate ? String(ord.items[0].rate) : ''
                                  }
                                ]);
                                showToast('No delivery recorded for this order yet — only delivered quantity can be billed', 'error');
                              }
                            } else if (billItems.length === 0) {
                              setBillItems([{ id: `row-${Date.now()}`, article: '', size: '', qty: '', rate: '' }]);
                            }
                          }}
                          className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                            billEntryMode === 'automatic'
                              ? 'bg-blue-600 text-white shadow-2xs'
                              : 'bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          Automatic (From Delivered Qty)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (billEntryMode === 'automatic') {
                              lastAutoBillSnapshotRef.current = {
                                companyId: billCompanyId,
                                orderId: billOrderIdInput,
                                orderNo: billOrderNoInput,
                                billNo: billNoInput,
                                date: billDateInput,
                                desc: billDescInput
                              };
                            }
                            setBillEntryMode('manual');
                            setBillRateError('');
                            if (billItems.length === 0) {
                              setBillItems([
                                { id: `row-${Date.now()}`, rowType: 'plus', article: '', size: '', qty: '', rate: '' }
                              ]);
                            }
                          }}
                          className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                            billEntryMode === 'manual'
                              ? 'bg-blue-600 text-white shadow-2xs'
                              : 'bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          Manual Entry
                        </button>
                      </div>
                    </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <label className="block font-bold text-slate-700">
                            {billModalScope === 'local' ? 'Local Party' : 'Export Party'}
                          </label>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setBillPartyPickerSearch('');
                                setIsBillPartyPickerOpen(true);
                              }}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-50 border border-blue-200 text-blue-700 hover:bg-blue-100 text-[10px] font-bold cursor-pointer"
                            >
                              <ArrowRightLeft className="w-3 h-3" />
                              <span>Change Party / Transfer</span>
                            </button>
                            {billCompanyId && (
                              <button
                                type="button"
                                onClick={() => {
                                  if (editingExportBillId) {
                                    const oldBill = exportBills.find(b => b.id === editingExportBillId);
                                    const oldName = oldBill?.companyName || 'Current Party';
                                    setPendingExportBillTransfer({
                                      targetPartyId: '',
                                      targetPartyName: 'Unassigned',
                                      targetOrderId: '',
                                      targetOrderNo: '',
                                      reason: oldBill?.orderId ? 'no_order_return_stock' : 'unassign_party',
                                      message: oldBill?.orderId
                                        ? `Remove Party from this Bill (${oldName}) & move to Unassigned? Billed Pairs will return to Stock & Order/Party balance will adjust.`
                                        : `Remove Party from this Bill (${oldName}) and make it Unassigned? Bill will NOT be deleted and stays in All Bills.`
                                    });
                                  } else {
                                    setBillCompanyId('');
                                  }
                                }}
                                title="Remove Party (Unassign)"
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-slate-100 border border-slate-300 text-slate-600 hover:text-rose-600 hover:bg-rose-50 text-[10px] font-bold cursor-pointer"
                              >
                                <X className="w-3 h-3" />
                                <span>Remove</span>
                              </button>
                            )}
                          </div>
                        </div>
                        {(() => {
                          const scopeParties = billModalScope === 'local' ? localParties : exportParties;
                          const selectedBillParty = scopeParties.find(p => p.id === billCompanyId) || null;
                          const handleSelectBillPartyId = (nextId: string) => {
                            setBillCompanyId(nextId);
                            if (billEntryMode === 'automatic') {
                              lastAutoBillSnapshotRef.current.companyId = nextId;
                            }
                            const nextParty = scopeParties.find(p => p.id === nextId);
                            if (billModalScope === 'local') {
                              setBillEntryType(
                                nextParty?.type === 'supplier' || nextParty?.type === 'cutter_maker' ? 'give' : 'take'
                              );
                              if (!billPreBalanceTouched) {
                                const autoPre = computePartyPreBalanceBeforeBill({
                                  party: nextParty || null,
                                  partyTransactions,
                                  billId: editingExportBillId || undefined,
                                  billDate: billDateInput || undefined
                                });
                                setBillPreBalanceInput(String(autoPre));
                              }
                              if (!billAdvanceBeforeTouched) {
                                const autoAdv = computePartyPriorAdvanceBeforeBill({
                                  partyId: nextParty?.id,
                                  partyTransactions,
                                  billId: editingExportBillId || undefined,
                                  billDate: billDateInput || undefined
                                });
                                setBillAdvanceBeforeInput(String(autoAdv));
                              }
                            } else {
                              const nextCat = nextParty ? getPartyExportCategory(nextParty) : 'customer';
                              setBillEntryType(nextCat === 'supplier' || nextCat === 'bank' ? 'give' : 'take');
                            }
                          };
                          return (
                            <>
                              <SearchablePartyDropdown
                                value={selectedBillParty?.name || ''}
                                ledgerFilter={billModalScope}
                                lockCreateScope={true}
                                defaultCreateScope={billModalScope}
                                placeholder={`-- Search ${billModalScope === 'local' ? 'Local' : 'Export'} party A–Z or leave empty (Unassigned) --`}
                                onChangeName={nm => {
                                  if (!nm.trim()) setBillCompanyId('');
                                }}
                                onSelectParty={res => {
                                  const match = ensurePartyRecordForSelection(res, billModalScope);
                                  if (match) handleSelectBillPartyId(match.id);
                                }}
                              />
                              {selectedBillParty && (selectedBillParty.phone || selectedBillParty.address || selectedBillParty.customCategory) && (
                                <div className="mt-1 text-[10px] text-slate-500 flex flex-wrap items-center gap-2">
                                  {selectedBillParty.phone && <span>Ph: {selectedBillParty.phone}</span>}
                                  {selectedBillParty.address && <span>• {selectedBillParty.address}</span>}
                                  {selectedBillParty.customCategory && customCatById.get(selectedBillParty.customCategory) && (
                                    <span className="px-1.5 py-0.2 rounded bg-blue-50 text-blue-700 font-bold">
                                      {customCatById.get(selectedBillParty.customCategory)?.name}
                                    </span>
                                  )}
                                </div>
                              )}
                            </>
                          );
                        })()}
                      </div>
                      <div>
                        <label className="block font-bold text-slate-700 mb-1">
                          Select Order {billEntryMode === 'automatic' ? '(Auto-Fills Delivered Qty & Sizes)' : '(Optional)'}
                        </label>
                        <select
                          value={billOrderIdInput}
                          onChange={e => {
                            const oId = e.target.value;
                            setBillOrderIdInput(oId);
                            setBillRateError('');
                            const match = orders.find(o => o.id === oId);
                            setBillOrderNoInput(match?.orderNo || '');
                            if (billEntryMode === 'automatic') {
                              lastAutoBillSnapshotRef.current.orderId = oId;
                              lastAutoBillSnapshotRef.current.orderNo = match?.orderNo || '';
                            }
                            if (match) {
                              if (!billCompanyId && !editingExportBillId) {
                                const scopeParties = billModalScope === 'local' ? localParties : exportParties;
                                const matchedParty = scopeParties.find(
                                  p => p.name.trim().toLowerCase() === (match.customerName || '').trim().toLowerCase()
                                );
                                if (matchedParty) setBillCompanyId(matchedParty.id);
                              }
                              const an = getOrderBillRemainingAnalysis(match.id, editingExportBillId, false);
                              const populated = buildBillItemsFromOrder(match.id, false);
                              if (populated.length > 0) {
                                setBillItems(populated);
                              } else if (an?.isUndeliveredOrder) {
                                setBillItems([
                                  {
                                    id: `row-${Date.now()}`,
                                    article: match.items?.[0]?.title || match.items?.[0]?.gloveType || '',
                                    size: '',
                                    qty: '',
                                    rate: match.items?.[0]?.rate ? String(match.items[0].rate) : ''
                                  }
                                ]);
                                setBillRateError('No delivery recorded for this order yet (Delivered: 0) — cannot generate bill');
                                showToast('No delivery recorded for this order yet (Delivered: 0) — cannot generate bill', 'error');
                              } else if (an?.isFullyBilled) {
                                setBillItems([]);
                                showToast('This Order is already fully billed — Remaining: 0 Pairs', 'error');
                              }
                            } else if (billEntryMode === 'automatic' && !editingExportBillId) {
                              setBillItems([{ id: `row-${Date.now()}`, article: '', size: '', qty: '', rate: '' }]);
                            }
                          }}
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold"
                        >
                          <option value="">
                            {billEntryMode === 'manual'
                              ? `-- No Order / Direct ${billModalScope === 'local' ? 'Local' : 'Export'} Bill --`
                              : `-- No Order / Direct ${billModalScope === 'local' ? 'Local' : 'Export'} Bill --`}
                          </option>
                          {orders
                            .filter(o => {
                              if (o.id === billOrderIdInput) return true;
                              if (o.ledgerScope === 'local' || o.ledgerScope === 'export') {
                                return o.ledgerScope === billModalScope;
                              }
                              const normCust = normalizePartyName(o.customerName || '');
                              const matchedP = parties.find(p => normalizePartyName(p.name) === normCust);
                              const inferredScope = matchedP?.ledgerScope === 'local' ? 'local' : 'export';
                              return inferredScope === billModalScope;
                            })
                            .map(o => {
                            const delQty = orderDeliveredById.get(o.id) || 0;
                            const ordQty = Number(o.totalPairs) || 0;
                            const ordAn = getOrderBillRemainingAnalysis(o.id, editingExportBillId, false);
                            const baqayaQty = ordAn ? ordAn.totalRemainingQty : 0;
                            return (
                              <option key={o.id} value={o.id}>
                                #{o.orderNo} — {o.customerName} (Delivered: {delQty.toLocaleString()} | Order: {ordQty.toLocaleString()} | Remaining to Bill: {baqayaQty.toLocaleString()} Pairs)
                              </option>
                            );
                          })}
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block font-bold text-slate-700 mb-1">Bill No. *</label>
                        <input
                          type="text"
                          required
                          value={billNoInput}
                          onChange={e => setBillNoInput(e.target.value)}
                          placeholder={billEntryMode === 'manual' ? 'Enter Bill No...' : ''}
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-bold text-sm"
                        />
                      </div>
                      <div>
                        <label className="block font-bold text-slate-700 mb-1">Bill Date *</label>
                        <input
                          type="date"
                          required
                          value={billDateInput}
                          onChange={e => setBillDateInput(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block font-bold text-slate-700 mb-1">Details / Notes</label>
                        <input
                          type="text"
                          value={billDescInput}
                          onChange={e => setBillDescInput(e.target.value)}
                          placeholder={billEntryMode === 'manual' ? 'Optional notes...' : 'e.g. Container #42'}
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                        />
                      </div>
                    </div>

                    {/* Order Bill Summary Strip (Delivered / Billed / Remaining to Bill) */}
                    {orderBillAnalysis && (
                      <div
                        className={`rounded-xl border px-4 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2 ${
                          orderBillAnalysis.isUndeliveredOrder
                            ? 'bg-rose-50 border-rose-300 text-rose-900'
                            : orderBillAnalysis.isFullyBilled
                              ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                              : 'bg-blue-50 border-blue-200 text-blue-900'
                        }`}
                      >
                        <div className="font-bold">
                          {orderBillAnalysis.isUndeliveredOrder ? (
                            <span className="text-rose-800 font-black">
                              No delivery recorded for this order yet (Delivered: 0) — cannot generate bill
                            </span>
                          ) : orderBillAnalysis.isFullyBilled ? (
                            <span className="text-emerald-800 font-black">
                              This Order is already fully billed — Remaining to Bill: 0 Pairs
                            </span>
                          ) : (
                            <span>
                              #{orderBillAnalysis.orderNo} — {orderBillAnalysis.customerName}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] font-bold">
                          <span>
                            Delivered:{' '}
                            <strong className="text-slate-900">
                              {orderBillAnalysis.totalDeliveredQty.toLocaleString()} Pairs
                            </strong>
                            {orderBillAnalysis.totalOrderedQty > 0 && (
                              <span className="text-slate-500 font-normal">
                                {' '}
                                (Ordered: {orderBillAnalysis.totalOrderedQty.toLocaleString()})
                              </span>
                            )}
                          </span>
                          <span className="text-slate-400">•</span>
                          <span>
                            Billed:{' '}
                            <strong className="text-amber-700">
                              {orderBillAnalysis.totalPreviouslyBilled.toLocaleString()} Pairs
                            </strong>
                          </span>
                          <span className="text-slate-400">•</span>
                          <span>
                            Remaining to Bill:{' '}
                            <strong className={orderBillAnalysis.totalRemainingQty > 0 ? 'text-blue-700' : 'text-emerald-700'}>
                              {orderBillAnalysis.totalRemainingQty.toLocaleString()} Pairs
                            </strong>
                          </span>
                        </div>
                      </div>
                    )}

                    {/* Itemized Rows Table */}
                    <div className="rounded-xl border border-slate-200 overflow-hidden">
                      <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                        <span className="font-black uppercase text-[11px] text-slate-700">
                          Bill Items (Article / Size / Qty / Rate / Amount)
                        </span>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setBillItems(prev => [
                                ...prev,
                                { id: `row-${Date.now()}-${prev.length}`, rowType: 'plus', article: '', size: '', qty: '', rate: '' }
                              ])
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold text-[11px] cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                            <span>+ Add Item Row</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setBillItems(prev => [
                                ...prev,
                                { id: `row-${Date.now()}-${prev.length}`, rowType: 'minus', article: '', size: '', qty: '', rate: '' }
                              ])
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-[11px] cursor-pointer shadow-2xs"
                          >
                            <Minus className="w-3 h-3" />
                            <span>- Minus Item Row</span>
                          </button>
                          {billModalScope === 'local' && (
                            <button
                              type="button"
                              onClick={() =>
                                setBillAdvanceRows(prev => [
                                  ...prev,
                                  { id: `adv-${Date.now()}-${prev.length}`, description: '', amount: '' }
                                ])
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-[11px] cursor-pointer shadow-2xs"
                            >
                              <Plus className="w-3 h-3" />
                              <span>+ Advance Row</span>
                            </button>
                          )}
                        </div>
                      </div>
                      <DragScrollDiv className="overflow-x-auto">
                        <table className="w-full min-w-[680px] text-left text-xs">
                          <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold text-[10px] uppercase">
                            <tr>
                              <th className="py-2 px-2.5 w-24">Type</th>
                              <th className="py-2 px-3">Article *</th>
                              <th className="py-2 px-3">Size</th>
                              <th className="py-2 px-3 w-28">Qty *</th>
                              <th className="py-2 px-3 w-28">Rate ({settings.currency}) *</th>
                              <th className="py-2 px-3 text-right">Amount</th>
                              <th className="py-2 px-2 text-center w-10">Del</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {computedBillTotals.rows.length === 0 ? (
                              <tr>
                                <td colSpan={7} className="py-6 px-4 text-center">
                                  <div className="font-black text-emerald-700 text-xs">No Remaining Qty to Bill</div>
                                  <div className="text-[11px] text-slate-500 mt-0.5">
                                    This Order is already fully billed — Remaining: 0 Pairs
                                  </div>
                                </td>
                              </tr>
                            ) : computedBillTotals.rows.map((row, idx) => {
                              const matchedRow = orderBillAnalysis
                                ? orderBillAnalysis.rowByKey.get(`${normBillArt(row.article)}___${normBillSz(row.size)}`)
                                : undefined;
                              const isRowComplete = Boolean(matchedRow && matchedRow.baseQty > 0 && matchedRow.remainingQty === 0);
                              const isRowOverBaqaya = overBaqayaCheck.offendingRowIds.has(row.id);
                              const isMinusRow = row.rowType === 'minus';

                              return (
                                <tr
                                  key={row.id}
                                  className={
                                    isRowComplete
                                      ? 'bg-slate-100/90 text-slate-400'
                                      : isMinusRow
                                        ? 'bg-rose-50/90 border-l-4 border-l-rose-500'
                                        : ''
                                  }
                                >
                                  <td className="py-2 px-2.5 align-top">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setBillItems(prev =>
                                          prev.map((it, i) =>
                                            i === idx ? { ...it, rowType: it.rowType === 'minus' ? 'plus' : 'minus' } : it
                                          )
                                        )
                                      }
                                      title={isMinusRow ? 'Switch to + Plus' : 'Switch to - Minus'}
                                      className={`inline-flex items-center px-2 py-1 rounded-md text-[10px] font-black uppercase border cursor-pointer transition whitespace-nowrap ${
                                        isMinusRow
                                          ? 'bg-rose-600 text-white border-rose-700 hover:bg-rose-700'
                                          : 'bg-emerald-600 text-white border-emerald-700 hover:bg-emerald-700'
                                      }`}
                                    >
                                      {isMinusRow ? '[- Minus]' : '[+ Plus]'}
                                    </button>
                                  </td>
                                  <td className="py-2 px-3 align-top">
                                    <div className="flex items-center gap-1.5">
                                      <input
                                        type="text"
                                        required={!isRowComplete}
                                        value={row.article}
                                        onChange={e => {
                                          const v = e.target.value;
                                          setBillItems(prev => prev.map((it, i) => (i === idx ? { ...it, article: v } : it)));
                                        }}
                                        placeholder={isMinusRow ? 'e.g. Thread, Material, Returned Goods' : 'e.g. AB 1202'}
                                        className={`w-full px-2.5 py-1.5 rounded-lg border font-semibold ${
                                          isRowComplete
                                            ? 'border-slate-200 bg-slate-100 text-slate-500'
                                            : isMinusRow
                                              ? 'border-rose-300 bg-white text-rose-900'
                                              : 'border-slate-300 bg-white'
                                        }`}
                                      />
                                    </div>
                                    {matchedRow && (
                                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px]">
                                        {isRowComplete ? (
                                          <>
                                            <span className="font-semibold text-slate-500">
                                              Billed: {matchedRow.previouslyBilled.toLocaleString()} • Remaining: 0
                                            </span>
                                            <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 font-black">
                                              Fully Billed
                                            </span>
                                          </>
                                        ) : (
                                          <span className="font-semibold text-blue-700">
                                            Billed: {matchedRow.previouslyBilled.toLocaleString()} • Remaining: {matchedRow.remainingQty.toLocaleString()}
                                          </span>
                                        )}
                                      </div>
                                    )}
                                  </td>
                                  <td className="py-2 px-3 align-top">
                                    <input
                                      type="text"
                                      value={row.size}
                                      onChange={e => {
                                        const v = e.target.value;
                                        setBillItems(prev => prev.map((it, i) => (i === idx ? { ...it, size: v } : it)));
                                      }}
                                      placeholder="Standard"
                                      className={`w-full px-2.5 py-1.5 rounded-lg border font-mono ${
                                        isRowComplete
                                          ? 'border-slate-200 bg-slate-100 text-slate-500'
                                          : isMinusRow
                                            ? 'border-rose-300 bg-white text-rose-900'
                                            : 'border-slate-300 bg-white'
                                      }`}
                                    />
                                  </td>
                                  <td className="py-2 px-3 align-top">
                                    <input
                                      type="number"
                                      min={0}
                                      required={!isRowComplete}
                                      value={row.qty}
                                      onChange={e => {
                                        const v = e.target.value;
                                        setBillItems(prev => prev.map((it, i) => (i === idx ? { ...it, qty: v } : it)));
                                        if (billRateError) setBillRateError('');
                                      }}
                                      onFocus={e => e.target.select()}
                                      placeholder="Qty"
                                      className={`w-full px-2.5 py-1.5 rounded-lg border font-mono font-bold text-right ${
                                        isRowOverBaqaya
                                          ? 'border-rose-500 bg-rose-50 text-rose-700'
                                          : isRowComplete
                                            ? 'border-slate-200 bg-slate-100 text-slate-400'
                                            : isMinusRow
                                              ? 'border-rose-300 bg-white text-rose-800'
                                              : 'border-slate-300 bg-white'
                                      }`}
                                    />
                                  </td>
                                  <td className="py-2 px-3 align-top">
                                    <input
                                      type="number"
                                      min={0.01}
                                      step="any"
                                      value={row.rate}
                                      onChange={e => {
                                        const v = e.target.value;
                                        setBillItems(prev => prev.map((it, i) => (i === idx ? { ...it, rate: v } : it)));
                                        if (billRateError) setBillRateError('');
                                      }}
                                      onFocus={e => e.target.select()}
                                      placeholder="Rate"
                                      className={`w-full px-2.5 py-1.5 rounded-lg border font-mono font-bold text-right ${
                                        billRateError && row.qtyNum > 0 && (!row.rate.trim() || row.rateNum <= 0)
                                          ? 'border-rose-500 bg-rose-50 text-rose-700'
                                          : isRowComplete && row.qtyNum === 0
                                            ? 'border-slate-200 bg-slate-100 text-slate-400'
                                            : isMinusRow
                                              ? 'border-rose-300 bg-white text-rose-800'
                                              : 'border-slate-300 bg-white'
                                      }`}
                                    />
                                  </td>
                                  <td
                                    className={`py-2 px-3 align-top text-right font-mono tabular-nums font-black whitespace-nowrap ${
                                      isRowComplete && row.qtyNum === 0
                                        ? 'text-slate-400'
                                        : isMinusRow
                                          ? 'text-rose-700'
                                          : 'text-slate-900'
                                    }`}
                                  >
                                    {isMinusRow
                                      ? `- ${formatCurrency(row.amount, settings.currency)}`
                                      : formatCurrency(row.amount, settings.currency)}
                                  </td>
                                  <td className="py-2 px-2 align-top text-center">
                                    {(billItems.length > 1 || isMinusRow) && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setBillItems(prev => {
                                            const next = prev.filter((_, i) => i !== idx);
                                            return next.length > 0
                                              ? next
                                              : [{ id: `row-${Date.now()}`, rowType: 'plus', article: '', size: '', qty: '', rate: '' }];
                                          })
                                        }
                                        className={`p-1 cursor-pointer ${isMinusRow ? 'text-rose-500 hover:text-rose-700' : 'text-slate-400 hover:text-rose-600'}`}
                                        title="Delete row"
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
                      <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 font-mono">
                        <span className="font-bold text-slate-700">
                          Total Gloves Pairs:{' '}
                          <span className="text-slate-900 font-black tabular-nums">
                            {computedBillTotals.totalPairs.toLocaleString()}
                          </span>
                          {billEntryMode !== 'manual' && orderBillAnalysis && (
                            <span className="ml-2 text-[11px] font-bold text-blue-700">
                              — Remaining Bill
                            </span>
                          )}
                        </span>
                        <span className="font-bold text-slate-700">
                          Total Gloves Amount:{' '}
                          <span className={`font-black tabular-nums text-sm ${computedBillTotals.glovesAmount < 0 ? 'text-rose-700' : 'text-blue-700'}`}>
                            {computedBillTotals.glovesAmount < 0
                              ? `-${formatCurrency(Math.abs(computedBillTotals.glovesAmount), settings.currency)}`
                              : formatCurrency(computedBillTotals.glovesAmount, settings.currency)}
                          </span>
                        </span>
                      </div>
                    </div>

                    {/* BOTTOM [ + ADD ] EXPENSE / FREIGHT / TAX / DISCOUNT ADJUSTMENTS SECTION */}
                    <div className="rounded-xl border border-slate-200 overflow-hidden bg-white">
                      <div className="px-4 py-2.5 bg-slate-100 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                        <span className="font-black uppercase text-[11px] text-slate-800">
                          Additional Expenses / Freight / Discounts (Non-Stock)
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setBillAdjustments(prev => [
                              ...prev,
                              {
                                id: `adj-${Date.now()}-${prev.length}`,
                                category: 'Expense',
                                description: '',
                                qty: '',
                                size: '',
                                amount: '',
                                sign: 'plus'
                              }
                            ])
                          }
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-black text-[11px] shadow-2xs cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>+ ADD</span>
                        </button>
                      </div>

                      {billAdjustments.length > 0 && (
                        <div className="p-3 space-y-2.5">
                          {billAdjustments.map((adj, aIdx) => {
                            const amtNum = Math.max(0, Number(adj.amount) || 0);
                            const isMissingDesc = amtNum > 0 && !adj.description.trim();
                            const isMinusAdj = adj.sign === 'minus';
                            return (
                              <div
                                key={adj.id}
                                className={`rounded-xl border p-2.5 space-y-2 ${
                                  isMinusAdj
                                    ? 'bg-rose-50/70 border-rose-200'
                                    : 'bg-emerald-50/40 border-emerald-200'
                                }`}
                              >
                                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                                  <div className="sm:col-span-2">
                                    <label className="block text-[9.5px] font-black uppercase text-slate-500 mb-0.5">
                                      Type
                                    </label>
                                    <select
                                      value={adj.category}
                                      onChange={e => {
                                        const v = e.target.value as ExportBillAdjustmentCategory;
                                        setBillAdjustments(prev =>
                                          prev.map((x, i) => (i === aIdx ? { ...x, category: v } : x))
                                        );
                                      }}
                                      className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-bold"
                                    >
                                      {BILL_ADJUSTMENT_CATEGORIES.map(cat => (
                                        <option key={cat} value={cat}>
                                          {cat}
                                        </option>
                                      ))}
                                    </select>
                                  </div>

                                  <div className="sm:col-span-4">
                                    <label className="block text-[9.5px] font-black uppercase text-slate-500 mb-0.5">
                                      Description *
                                    </label>
                                    <input
                                      type="text"
                                      value={adj.description}
                                      onChange={e => {
                                        const v = e.target.value;
                                        setBillAdjustments(prev =>
                                          prev.map((x, i) => (i === aIdx ? { ...x, description: v } : x))
                                        );
                                        if (billRateError) setBillRateError('');
                                      }}
                                      placeholder="e.g. Freight 50 rol / Loading / Discount *"
                                      className={`w-full px-2.5 py-1.5 rounded-lg border text-xs font-semibold bg-white ${
                                        isMissingDesc ? 'border-rose-500 bg-rose-50' : 'border-slate-300'
                                      }`}
                                    />
                                    {isMissingDesc && (
                                      <p className="text-[10px] font-bold text-rose-600 mt-0.5">
                                        Description Likhen — kis cheez ke paise hain
                                      </p>
                                    )}
                                  </div>

                                  <div className="sm:col-span-2">
                                    <label className="block text-[9.5px] font-black uppercase text-slate-500 mb-0.5">
                                      Qty / Size (Opt.)
                                    </label>
                                    <div className="flex gap-1">
                                      <input
                                        type="number"
                                        min={0}
                                        step="any"
                                        value={adj.qty}
                                        onChange={e => {
                                          const v = e.target.value;
                                          setBillAdjustments(prev =>
                                            prev.map((x, i) => (i === aIdx ? { ...x, qty: v } : x))
                                          );
                                        }}
                                        placeholder="Qty"
                                        className="w-1/2 px-1.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono text-xs text-right"
                                      />
                                      <input
                                        type="text"
                                        value={adj.size}
                                        onChange={e => {
                                          const v = e.target.value;
                                          setBillAdjustments(prev =>
                                            prev.map((x, i) => (i === aIdx ? { ...x, size: v } : x))
                                          );
                                        }}
                                        placeholder="Unit"
                                        className="w-1/2 px-1.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono text-xs"
                                      />
                                    </div>
                                  </div>

                                  <div className="sm:col-span-2">
                                    <label className="block text-[9.5px] font-black uppercase text-slate-500 mb-0.5">
                                      Amount *
                                    </label>
                                    <input
                                      type="number"
                                      min={0}
                                      step="any"
                                      value={adj.amount}
                                      onChange={e => {
                                        const v = e.target.value;
                                        setBillAdjustments(prev =>
                                          prev.map((x, i) => (i === aIdx ? { ...x, amount: v } : x))
                                        );
                                        if (billRateError) setBillRateError('');
                                      }}
                                      onFocus={e => e.target.select()}
                                      placeholder="0"
                                      className={`w-full px-2.5 py-1.5 rounded-lg border font-mono font-bold text-right text-xs bg-white ${
                                        isMinusAdj ? 'border-rose-300 text-rose-700' : 'border-emerald-300 text-emerald-700'
                                      }`}
                                    />
                                  </div>

                                  <div className="sm:col-span-2 flex items-end justify-between gap-1 pt-3 sm:pt-4">
                                    <div className="inline-flex rounded-lg border border-slate-300 overflow-hidden bg-white">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setBillAdjustments(prev =>
                                            prev.map((x, i) => (i === aIdx ? { ...x, sign: 'plus' } : x))
                                          )
                                        }
                                        className={`px-2 py-1 text-[10px] font-black cursor-pointer transition ${
                                          !isMinusAdj
                                            ? 'bg-emerald-600 text-white'
                                            : 'bg-white text-slate-600 hover:bg-emerald-50'
                                        }`}
                                      >
                                        + PLUS
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setBillAdjustments(prev =>
                                            prev.map((x, i) => (i === aIdx ? { ...x, sign: 'minus' } : x))
                                          )
                                        }
                                        className={`px-2 py-1 text-[10px] font-black cursor-pointer transition ${
                                          isMinusAdj
                                            ? 'bg-rose-600 text-white'
                                            : 'bg-white text-slate-600 hover:bg-rose-50'
                                        }`}
                                      >
                                        - MINUS
                                      </button>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => setBillAdjustments(prev => prev.filter((_, i) => i !== aIdx))}
                                      className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                                      title="Delete Adjustment Row"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {(billAdjustments.length > 0 || billModalScope === 'export') && (
                        <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 font-mono text-xs space-y-1">
                          <div className="flex items-center justify-between font-bold text-slate-700">
                            <span>Total Gloves Amount</span>
                            <span className="tabular-nums font-black text-slate-900">
                              {formatCurrency(computedBillTotals.glovesAmount, settings.currency)}
                            </span>
                          </div>
                          {billAdjustments.length > 0 && (
                            <>
                              <div className="flex items-center justify-between font-bold text-emerald-700">
                                <span>+ Total Expenses</span>
                                <span className="tabular-nums font-black">
                                  + {formatCurrency(computedBillTotals.totalExpensePlus, settings.currency)}
                                </span>
                              </div>
                              <div className="flex items-center justify-between font-bold text-emerald-700">
                                <span>+ Total Freight</span>
                                <span className="tabular-nums font-black">
                                  + {formatCurrency(computedBillTotals.totalFreightPlus, settings.currency)}
                                </span>
                              </div>
                              {computedBillTotals.totalOtherPlus > 0 && (
                                <div className="flex items-center justify-between font-bold text-emerald-700">
                                  <span>+ Total Tax / Other</span>
                                  <span className="tabular-nums font-black">
                                    + {formatCurrency(computedBillTotals.totalOtherPlus, settings.currency)}
                                  </span>
                                </div>
                              )}
                              <div className="flex items-center justify-between font-bold text-rose-700">
                                <span>- Total Minus</span>
                                <span className="tabular-nums font-black">
                                  - {formatCurrency(computedBillTotals.totalAdjustmentsMinus, settings.currency)}
                                </span>
                              </div>
                            </>
                          )}
                          <div className="flex items-center justify-between pt-1.5 border-t border-slate-300 text-sm font-black">
                            <span className="text-slate-900">= TOTAL BALANCE</span>
                            <span className={`tabular-nums ${computedBillTotals.totalAmount < 0 ? 'text-rose-700' : 'text-blue-700'}`}>
                              {computedBillTotals.totalAmount < 0
                                ? `-${formatCurrency(Math.abs(computedBillTotals.totalAmount), settings.currency)}`
                                : formatCurrency(computedBillTotals.totalAmount, settings.currency)}
                            </span>
                          </div>
                        </div>
                      )}
                    </div>

                    {billModalScope === 'local' && (() => {
                      const selectedLocParty = localParties.find(p => p.id === billCompanyId) || null;
                      const autoPreBal = computePartyPreBalanceBeforeBill({
                        party: selectedLocParty,
                        partyTransactions,
                        billId: editingExportBillId || undefined,
                        billDate: billDateInput || undefined
                      });
                      const autoPriorAdv = computePartyPriorAdvanceBeforeBill({
                        partyId: selectedLocParty?.id,
                        partyTransactions,
                        billId: editingExportBillId || undefined,
                        billDate: billDateInput || undefined
                      });
                      const preBalVal = Number(billPreBalanceInput) || 0;
                      const finalTotalVal = computedBillTotals.balanceRemainingAfterAdvance + preBalVal;
                      const preLabel =
                        preBalVal < 0
                          ? `Previous Balance: -${Math.abs(preBalVal).toLocaleString()} (Payable To Party)`
                          : preBalVal > 0
                            ? `Previous Balance: +${preBalVal.toLocaleString()} (Receivable From Party)`
                            : 'Previous Balance: 0 (Settled)';
                      return (
                        <div className="space-y-3">
                          {/* Advance Deduction Rows */}
                          {billAdvanceRows.length > 0 && (
                            <div className="rounded-xl border-2 border-indigo-300 bg-indigo-50/75 overflow-hidden">
                              <div className="px-4 py-2 bg-indigo-700 text-white font-black text-[11px] uppercase flex items-center justify-between">
                                <span>Advance Rows (Deducted From Bill Total)</span>
                                <span className="font-mono">- {formatCurrency(computedBillTotals.totalAdvanceDeducted, settings.currency)}</span>
                              </div>
                              <div className="p-3 space-y-2">
                                {billAdvanceRows.map((ar, aIdx) => (
                                  <div
                                    key={ar.id}
                                    className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-white border border-indigo-200 rounded-lg p-2"
                                  >
                                    <div className="sm:col-span-2">
                                      <span className="inline-block px-2 py-0.5 rounded bg-indigo-100 text-indigo-800 border border-indigo-300 text-[10px] font-black uppercase">
                                        ADVANCE -
                                      </span>
                                    </div>
                                    <div className="sm:col-span-6">
                                      <input
                                        type="text"
                                        required
                                        value={ar.description}
                                        onChange={e => {
                                          const v = e.target.value;
                                          setBillAdvanceRows(prev => prev.map((x, i) => (i === aIdx ? { ...x, description: v } : x)));
                                        }}
                                        placeholder="Advance description (e.g. Cash Advance Taken) *"
                                        className="w-full px-2.5 py-1.5 rounded-lg border border-indigo-300 bg-white font-semibold text-xs"
                                      />
                                    </div>
                                    <div className="sm:col-span-3">
                                      <input
                                        type="number"
                                        min={0}
                                        step="any"
                                        required
                                        value={ar.amount}
                                        onChange={e => {
                                          const v = e.target.value;
                                          setBillAdvanceRows(prev => prev.map((x, i) => (i === aIdx ? { ...x, amount: v } : x)));
                                        }}
                                        placeholder="Amount *"
                                        className="w-full px-2.5 py-1.5 rounded-lg border border-indigo-300 bg-white font-mono font-bold text-right text-indigo-800 text-xs"
                                      />
                                    </div>
                                    <div className="sm:col-span-1 text-right">
                                      <button
                                        type="button"
                                        onClick={() => setBillAdvanceRows(prev => prev.filter((_, i) => i !== aIdx))}
                                        className="p-1.5 text-indigo-600 hover:text-rose-700 cursor-pointer"
                                        title="Delete Advance Row"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          {/* Advance Tracking Card */}
                          <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-3 grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <div>
                              <div className="flex items-center justify-between gap-1 mb-1">
                                <label className="text-[10px] font-black uppercase text-indigo-800">
                                  Total Advance Previously
                                </label>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setBillAdvanceBeforeTouched(false);
                                    setBillAdvanceBeforeInput(String(autoPriorAdv));
                                  }}
                                  className="text-[10px] font-bold text-blue-600 hover:underline cursor-pointer"
                                >
                                  Auto
                                </button>
                              </div>
                              <input
                                type="number"
                                min={0}
                                step="any"
                                value={billAdvanceBeforeInput}
                                onChange={e => {
                                  setBillAdvanceBeforeTouched(true);
                                  setBillAdvanceBeforeInput(e.target.value);
                                }}
                                className="w-full px-2.5 py-1.5 rounded-lg border border-indigo-300 bg-white font-mono font-bold text-xs text-slate-900"
                              />
                            </div>
                            <div>
                              <span className="block text-[10px] font-black uppercase text-indigo-800 mb-1">
                                Advance Deducted In This Bill
                              </span>
                              <div className="px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-white font-mono font-black text-xs text-indigo-700">
                                - {formatCurrency(computedBillTotals.totalAdvanceDeducted, settings.currency)}
                              </div>
                            </div>
                            <div>
                              <span className="block text-[10px] font-black uppercase text-indigo-800 mb-1">
                                Remaining Advance Balance
                              </span>
                              <div className="px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-white font-mono font-black text-xs text-slate-900">
                                {computedBillTotals.remainingAdvanceBalance < 0
                                  ? `-${formatCurrency(Math.abs(computedBillTotals.remainingAdvanceBalance), settings.currency)}`
                                  : formatCurrency(computedBillTotals.remainingAdvanceBalance, settings.currency)}
                              </div>
                            </div>
                          </div>

                          {/* Previous Balance */}
                          <div className="rounded-xl border border-slate-300 bg-slate-50 p-3.5 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-black text-xs uppercase text-slate-800">
                                Previous Balance
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setBillPreBalanceTouched(false);
                                  setBillPreBalanceInput(String(autoPreBal));
                                }}
                                className="text-[11px] font-bold text-blue-600 hover:underline cursor-pointer"
                              >
                                Auto Ledger Balance: {autoPreBal < 0 ? `-${formatCurrency(Math.abs(autoPreBal), settings.currency)}` : formatCurrency(autoPreBal, settings.currency)}
                              </button>
                            </div>
                            <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                              <div className="sm:w-64">
                                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                                  Previous Balance ({settings.currency}) — Editable
                                </label>
                                <input
                                  type="number"
                                  step="any"
                                  value={billPreBalanceInput}
                                  onChange={e => {
                                    setBillPreBalanceTouched(true);
                                    setBillPreBalanceInput(e.target.value);
                                  }}
                                  className={`w-full px-3 py-2 rounded-xl border font-mono font-black text-sm bg-white ${
                                    preBalVal < 0
                                      ? 'border-rose-300 text-rose-700'
                                      : preBalVal > 0
                                        ? 'border-emerald-300 text-emerald-700'
                                        : 'border-slate-300 text-slate-700'
                                  }`}
                                />
                              </div>
                              <div
                                className={`text-xs font-black sm:pt-5 ${
                                  preBalVal < 0
                                    ? 'text-rose-700'
                                    : preBalVal > 0
                                      ? 'text-emerald-700'
                                      : 'text-slate-600'
                                }`}
                              >
                                {preLabel}
                              </div>
                            </div>
                          </div>

                          {/* Bordered Bottom Paper Bill Summary Box */}
                          <div className="rounded-xl border-2 border-slate-800 bg-white p-4 space-y-2 font-mono">
                            <div className="text-xs font-black uppercase tracking-wider text-slate-800 border-b border-slate-200 pb-1.5">
                              Bill Summary
                            </div>
                            <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                              <span>Total Plus Amount:</span>
                              <span className="tabular-nums font-black text-slate-900">
                                {formatCurrency(computedBillTotals.totalPlusAmount, settings.currency)}
                              </span>
                            </div>
                            <div className="flex items-center justify-between text-xs font-bold text-rose-700">
                              <span>Total Minus Amount:</span>
                              <span className="tabular-nums font-black text-rose-700">
                                - {formatCurrency(computedBillTotals.totalMinusAmount, settings.currency)}
                              </span>
                            </div>
                            <div className="flex items-center justify-between text-xs font-black text-slate-900 pt-1 border-t border-slate-200">
                              <span>Total Amount:</span>
                              <span className={`tabular-nums ${computedBillTotals.totalAmount < 0 ? 'text-rose-700' : 'text-blue-700'}`}>
                                {computedBillTotals.totalAmount < 0
                                  ? `-${formatCurrency(Math.abs(computedBillTotals.totalAmount), settings.currency)}`
                                  : formatCurrency(computedBillTotals.totalAmount, settings.currency)}
                              </span>
                            </div>
                            <div className="flex items-center justify-between text-xs font-bold text-blue-700">
                              <span>Advance (Deducted):</span>
                              <span className="tabular-nums font-black text-blue-700">
                                - {formatCurrency(computedBillTotals.totalAdvanceDeducted, settings.currency)}
                              </span>
                            </div>
                            <div className="flex items-center justify-between text-xs font-black text-slate-900 pt-1 border-t border-slate-200">
                              <span>Balance / Remaining:</span>
                              <span className={`tabular-nums ${computedBillTotals.balanceRemainingAfterAdvance < 0 ? 'text-rose-700' : 'text-slate-950'}`}>
                                {computedBillTotals.balanceRemainingAfterAdvance < 0
                                  ? `-${formatCurrency(Math.abs(computedBillTotals.balanceRemainingAfterAdvance), settings.currency)}`
                                  : formatCurrency(computedBillTotals.balanceRemainingAfterAdvance, settings.currency)}
                              </span>
                            </div>
                            <div className="flex items-center justify-between text-xs font-bold text-slate-700 pt-1 border-t border-slate-200">
                              <span>Previous Balance:</span>
                              <span className={`tabular-nums font-black ${preBalVal < 0 ? 'text-rose-700' : preBalVal > 0 ? 'text-emerald-700' : 'text-slate-700'}`}>
                                {preBalVal < 0
                                  ? `-${formatCurrency(Math.abs(preBalVal), settings.currency)}`
                                  : formatCurrency(preBalVal, settings.currency)}
                              </span>
                            </div>
                            <div
                              className={`flex items-center justify-between pt-2 border-t-2 border-slate-800 text-base sm:text-lg font-black ${
                                finalTotalVal < 0
                                  ? 'text-rose-700'
                                  : finalTotalVal > 0
                                    ? 'text-emerald-700'
                                    : 'text-slate-900'
                              }`}
                            >
                              <span>FINAL BALANCE:</span>
                              <span className="tabular-nums">
                                {finalTotalVal < 0
                                  ? `-${formatCurrency(Math.abs(finalTotalVal), settings.currency)}`
                                  : formatCurrency(finalTotalVal, settings.currency)}
                              </span>
                            </div>
                          </div>

                          {!editingExportBillId && (
                            <AdvanceAdjustmentSection
                              selectedPartyName={selectedLocParty?.name}
                              billAmount={Math.max(0, computedBillTotals.totalAmount)}
                              value={billAdvanceLedgerAdj}
                              onChange={setBillAdvanceLedgerAdj}
                              currency={settings.currency}
                              disabled={isSavingExportBill}
                            />
                          )}
                        </div>
                      );
                    })()}

                    {(overBaqayaCheck.hasError || billRateError) && (
                      <div className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-2.5 text-xs font-black text-rose-700 flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <span>{overBaqayaCheck.hasError ? overBaqayaCheck.message : billRateError}</span>
                      </div>
                    )}

                    <BillAttachmentsField
                      attachments={billAttachments}
                      onChange={setBillAttachments}
                      disabled={isSavingExportBill}
                    />

                    <label className="flex items-center gap-2 pt-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={billMarkPaid}
                        onChange={e => setBillMarkPaid(e.target.checked)}
                        className="rounded border-slate-300"
                      />
                      <span className="font-bold text-slate-700">Mark this bill as Paid immediately</span>
                    </label>
                  </>
                )}
              </div>

              <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2 shrink-0">
                <button type="button" disabled={isSavingExportBill} onClick={() => setIsAddExportBillOpen(false)} className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200 cursor-pointer">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={
                    isSavingExportBill ||
                    (billSaveKind !== 'direct_debit' && billEntryMode !== 'manual' && billCategory !== 'material_receipt' && Boolean(billOrderIdInput && orderBillAnalysis?.isUndeliveredOrder))
                  }
                  className={`px-5 py-2 rounded-xl text-xs font-black text-white cursor-pointer flex items-center gap-1.5 disabled:opacity-50 ${
                    billSaveKind === 'direct_debit' && !editingExportBillId
                      ? 'bg-rose-600 hover:bg-rose-700'
                      : 'bg-blue-600 hover:bg-blue-700'
                  }`}
                >
                  {isSavingExportBill ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                  <span>
                    {isSavingExportBill
                      ? 'Saving...'
                      : editingExportBillId
                        ? `Update ${billModalScope === 'local' ? 'Local' : 'Export'} Bill`
                        : billSaveKind === 'direct_debit'
                          ? 'Save You Gave Entry'
                          : billModalScope === 'local'
                            ? 'Save Local Bill'
                            : 'Save Export Bill'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Confirm Save / Transfer Export Bill Modal */}
        {isConfirmSaveExportBillOpen && (() => {
          const existingBill = editingExportBillId ? exportBills.find(b => b.id === editingExportBillId) : undefined;
          const scopeParties = billModalScope === 'local' ? localParties : exportParties;
          const nextParty = billCompanyId ? scopeParties.find(p => p.id === billCompanyId) : undefined;
          const nextPartyName = nextParty ? nextParty.name : 'Unassigned';
          const oldPartyId = (existingBill?.partyId || '').trim();
          const nextPartyId = nextParty ? nextParty.id : '';
          const partyChanged = Boolean(existingBill && oldPartyId !== nextPartyId);
          const returningToStock = Boolean(existingBill?.orderId && !billOrderIdInput);
          return (
            <div
              onClick={e => {
                if (e.target === e.currentTarget && !isSavingExportBill) setIsConfirmSaveExportBillOpen(false);
              }}
              className="fixed inset-0 z-[85] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
            >
              <div
                onClick={e => e.stopPropagation()}
                className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6 border border-blue-200 animate-in fade-in zoom-in-95 duration-150"
              >
                <h3 className="text-base font-black text-slate-900">
                  {partyChanged
                    ? `Move this Bill from ${existingBill?.companyName || 'Unassigned'} to ${nextPartyName}?`
                    : returningToStock
                      ? 'Move Bill to No Order / Return Stock?'
                      : editingExportBillId
                        ? `Confirm Update ${billModalScope === 'local' ? 'Local' : 'Export'} Bill?`
                        : `Confirm Save ${billModalScope === 'local' ? 'Local' : 'Export'} Bill?`}
                </h3>
                <p className="mt-2 text-xs text-slate-600 leading-relaxed">
                  Bill No: <strong className="font-mono text-slate-900">{billNoInput}</strong> &bull; Party:{' '}
                  <strong className="text-slate-900">{nextPartyName}</strong> &bull; Total Pairs:{' '}
                  <strong className="font-mono text-slate-900">{computedBillTotals.totalPairs.toLocaleString()}</strong> &bull; Amount:{' '}
                  <strong className="font-mono text-blue-700">{formatCurrency(computedBillTotals.totalAmount, settings.currency)}</strong>
                </p>
                {returningToStock && (
                  <p className="mt-1.5 text-[11px] text-amber-700 font-semibold">
                    Unlinking from Order #{existingBill?.orderNo} will return billed Pairs back to Stock and adjust Order &amp; Party balance.
                  </p>
                )}
                {!partyChanged && !returningToStock && (
                  <p className="mt-1.5 text-[11px] text-emerald-700 font-semibold">
                    {nextPartyId ? 'Saves automatically to both Party Ledger & All Bills.' : 'Saves as Unassigned in All Bills (you can assign a Party later).'}
                  </p>
                )}
                <div className="mt-5 flex justify-end gap-2 border-t border-slate-100 pt-4">
                  <button
                    type="button"
                    disabled={isSavingExportBill}
                    onClick={() => setIsConfirmSaveExportBillOpen(false)}
                    className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                  >
                    No
                  </button>
                  <button
                    type="button"
                    disabled={isSavingExportBill}
                    onClick={handleConfirmSaveExportBill}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-black bg-blue-600 hover:bg-blue-700 text-white cursor-pointer disabled:opacity-50"
                  >
                    {isSavingExportBill ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                    <span>{isSavingExportBill ? 'Saving...' : 'Yes'}</span>
                  </button>
                </div>
              </div>
            </div>
          );
        })()}

        {/* Searchable Select Party Picker Modal for Bill Transfer */}
        {isBillPartyPickerOpen && (() => {
          const scopeParties = billModalScope === 'local' ? localParties : exportParties;
          const q = billPartyPickerSearch.trim().toLowerCase();
          const filtered = q
            ? scopeParties.filter(
                p => p.name.toLowerCase().includes(q) || (p.phone || '').toLowerCase().includes(q)
              )
            : scopeParties;
          const oldBill = editingExportBillId ? exportBills.find(b => b.id === editingExportBillId) : undefined;
          const oldPartyName = oldBill?.companyName || (billCompanyId ? scopeParties.find(p => p.id === billCompanyId)?.name || 'Current Party' : 'Unassigned');

          return (
            <div
              onClick={e => {
                if (e.target === e.currentTarget) setIsBillPartyPickerOpen(false);
              }}
              className="fixed inset-0 z-[88] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
            >
              <div
                onClick={e => e.stopPropagation()}
                className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden border border-slate-200 flex flex-col max-h-[82vh]"
              >
                <div className="px-5 py-3.5 bg-blue-600 text-white flex items-center justify-between shrink-0">
                  <div>
                    <h3 className="font-bold text-sm">Select Party / Transfer Account</h3>
                    <p className="text-[11px] text-blue-100">Choose New Party or remove Party to keep Unassigned</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsBillPartyPickerOpen(false)}
                    className="p-1 hover:bg-white/20 rounded-lg cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="p-4 border-b border-slate-200">
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      autoFocus
                      placeholder="Search party name or phone..."
                      value={billPartyPickerSearch}
                      onChange={e => setBillPartyPickerSearch(e.target.value)}
                      className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-300 focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="overflow-y-auto flex-1 divide-y divide-slate-100">
                  <button
                    type="button"
                    onClick={() => {
                      setIsBillPartyPickerOpen(false);
                      if (editingExportBillId) {
                        setPendingExportBillTransfer({
                          targetPartyId: '',
                          targetPartyName: 'Unassigned',
                          targetOrderId: '',
                          targetOrderNo: '',
                          reason: oldBill?.orderId ? 'no_order_return_stock' : 'unassign_party',
                          message: oldBill?.orderId
                            ? `Remove Party from this Bill (${oldPartyName}) & move to Unassigned? Billed Pairs will return to Stock and Order/Party balance will adjust.`
                            : `Remove Party from this Bill (${oldPartyName}) and keep it as Unassigned in All Bills?`
                        });
                      } else {
                        setBillCompanyId('');
                      }
                    }}
                    className="w-full px-4 py-3 text-left hover:bg-amber-50 flex items-center justify-between gap-2 text-xs cursor-pointer"
                  >
                    <div>
                      <div className="font-black text-amber-800">Remove Party / Keep Unassigned (No Party)</div>
                      <div className="text-[11px] text-slate-500">Bill stays in All Bills without deleting</div>
                    </div>
                    <X className="w-4 h-4 text-amber-700 shrink-0" />
                  </button>

                  {filtered.map(p => {
                    const isCurrent = p.id === billCompanyId;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          setIsBillPartyPickerOpen(false);
                          if (isCurrent) return;
                          if (editingExportBillId) {
                            setPendingExportBillTransfer({
                              targetPartyId: p.id,
                              targetPartyName: p.name,
                              targetOrderId: billOrderIdInput,
                              targetOrderNo: billOrderNoInput,
                              reason: 'transfer_party',
                              message: `Move this Bill from ${oldPartyName} to ${p.name}?`
                            });
                          } else {
                            setBillCompanyId(p.id);
                          }
                        }}
                        className={`w-full px-4 py-3 text-left flex items-center justify-between gap-2 text-xs cursor-pointer ${
                          isCurrent ? 'bg-blue-50/70 font-bold' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div>
                          <div className="font-bold text-slate-900">{p.name}</div>
                          {p.phone && <div className="text-[11px] text-slate-500 font-mono">{p.phone}</div>}
                        </div>
                        <span className="font-mono text-[11px] font-bold text-slate-600">
                          {isCurrent ? 'Current' : formatCurrency(Math.abs(getLiveBal(p)), settings.currency)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          );
        })()}

        {/* Transfer / Unassign Bill Confirm Modal */}
        {pendingExportBillTransfer && (
          <div
            onClick={e => {
              if (e.target === e.currentTarget && !isSavingExportBill) setPendingExportBillTransfer(null);
            }}
            className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
          >
            <div
              onClick={e => e.stopPropagation()}
              className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6 border border-blue-200 animate-in fade-in zoom-in-95 duration-150"
            >
              <h3 className="text-base font-black text-slate-900">Confirm Party Transfer</h3>
              <p className="mt-2 text-xs text-slate-700 leading-relaxed font-medium">
                {pendingExportBillTransfer.message}
              </p>
              <div className="mt-5 flex justify-end gap-2 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  disabled={isSavingExportBill}
                  onClick={() => setPendingExportBillTransfer(null)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  No
                </button>
                <button
                  type="button"
                  disabled={isSavingExportBill}
                  onClick={async () => {
                    const t = pendingExportBillTransfer;
                    setBillCompanyId(t.targetPartyId);
                    if (t.reason === 'no_order_return_stock') {
                      setBillOrderIdInput('');
                      setBillOrderNoInput('');
                    }
                    if (editingExportBillId) {
                      await executeConfirmTransferOrSave(
                        t.targetPartyId,
                        t.targetPartyName,
                        t.targetOrderId,
                        t.targetOrderNo
                      );
                    } else {
                      setPendingExportBillTransfer(null);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-black bg-blue-600 hover:bg-blue-700 text-white cursor-pointer disabled:opacity-50"
                >
                  {isSavingExportBill ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                  <span>{isSavingExportBill ? 'Moving...' : 'Yes'}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* =====================================================================
            ADD EXPORT PAYMENT MODAL (YOU GOT Rs)
            ===================================================================== */}
        {isAddExportPaymentOpen && (
          <div
            onClick={e => {
              if (e.target === e.currentTarget && !isSavingExportPayment) setIsAddExportPaymentOpen(false);
            }}
            className="fixed inset-0 z-[75] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs overflow-y-auto"
          >
            <form
              onSubmit={handleSubmitExportPayment}
              onClick={e => e.stopPropagation()}
              className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden my-auto border border-slate-200"
            >
              <div className="px-6 py-4 bg-[#16A34A] text-white flex items-center justify-between">
                <h3 className="font-bold text-base">YOU GOT {settings.currency} — Record Payment</h3>
                <button type="button" onClick={() => !isSavingExportPayment && setIsAddExportPaymentOpen(false)} className="p-1 hover:bg-white/20 rounded-lg cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="p-6 space-y-4 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 rounded-xl bg-slate-50 border border-slate-200 p-2.5">
                  <label
                    onClick={() => {
                      setIsAddExportPaymentOpen(false);
                      handleOpenAddReceiveBill(payModalScope, payCompanyId || undefined);
                    }}
                    className="flex items-center gap-2.5 px-3 py-2 rounded-lg border-2 border-slate-200 bg-white text-slate-700 hover:bg-blue-50 hover:border-blue-400 cursor-pointer transition"
                  >
                    <input
                      type="checkbox"
                      checked={false}
                      readOnly
                      className="w-4 h-4 rounded border-slate-300 text-blue-600"
                    />
                    <div>
                      <div className="font-black text-[11px] uppercase tracking-wide">CREATE BILL</div>
                      <div className="text-[10px] font-semibold opacity-75">Open Full Bill Form</div>
                    </div>
                  </label>
                  <label className="flex items-center gap-2.5 px-3 py-2 rounded-lg border-2 border-emerald-600 bg-emerald-50 text-emerald-900 cursor-pointer shadow-2xs">
                    <input
                      type="checkbox"
                      checked={true}
                      readOnly
                      className="w-4 h-4 rounded border-slate-300 text-emerald-600"
                    />
                    <div>
                      <div className="font-black text-[11px] uppercase tracking-wide">RANDOM ENTRY (Sirf Ledger)</div>
                      <div className="text-[10px] font-semibold opacity-75">Only Party Ledger — Never in Bills</div>
                    </div>
                  </label>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {payModalScope === 'local' ? 'Local Party *' : 'Export Party *'}
                  </label>
                  {(() => {
                    const scopeParties = payModalScope === 'local' ? localParties : exportParties;
                    const selectedPayParty = scopeParties.find(p => p.id === payCompanyId) || null;
                    return (
                      <>
                        <SearchablePartyDropdown
                          required
                          value={parties.find(p => p.id === payCompanyId)?.name || selectedPayParty?.name || ''}
                          ledgerFilter={payModalScope}
                          lockCreateScope={true}
                          defaultCreateScope={payModalScope}
                          placeholder={
                            payModalScope === 'local'
                              ? 'Search or select Local party A–Z...'
                              : 'Search or select Export party A–Z...'
                          }
                          onSelectParty={res => {
                            const matched = ensurePartyRecordForSelection(res, payModalScope);
                            if (matched) {
                              setPayCompanyId(matched.id);
                              setPayBillId('');
                            }
                          }}
                        />
                        {selectedPayParty && (
                          <div className="mt-1 text-[10px] text-slate-500 flex flex-wrap items-center gap-2">
                            <span>Bal: {formatCurrency(getLiveBal(selectedPayParty), settings.currency)}</span>
                            {selectedPayParty.phone && <span>• {selectedPayParty.phone}</span>}
                            {selectedPayParty.address && <span>• {selectedPayParty.address}</span>}
                          </div>
                        )}
                      </>
                    );
                  })()}
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Against Bill (Optional)</label>
                  <select
                    value={payBillId}
                    onChange={e => {
                      const bId = e.target.value;
                      setPayBillId(bId);
                      const scopeBills = payModalScope === 'local' ? scopedLocalBills : scopedExportBills;
                      const bill = scopeBills.find(b => b.id === bId);
                      if (bill) {
                        const rem = Math.max(0, bill.billAmount - (bill.paidAmount || 0));
                        setPayAmountInput(String(rem || bill.billAmount));
                        setPayBillNoInput(bill.billNo || '');
                      }
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm"
                  >
                    <option value="">General Account Payment</option>
                    {(payModalScope === 'local' ? scopedLocalBills : scopedExportBills)
                      .filter(b => !b.isCancelled && b.partyId === payCompanyId && b.status !== 'paid')
                      .map(b => (
                        <option key={b.id} value={b.id}>
                          {b.billNo} — Due {formatCurrency(Math.max(0, b.billAmount - (b.paidAmount || 0)), settings.currency)}
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Amount ({settings.currency}) *</label>
                  <input
                    type="number"
                    required
                    min={1}
                    step="any"
                    value={payAmountInput}
                    onChange={e => setPayAmountInput(e.target.value)}
                    onFocus={e => e.target.select()}
                    placeholder="Amount"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-black text-sm"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Details / Notes</label>
                  <input
                    type="text"
                    value={payDescInput}
                    onChange={e => setPayDescInput(e.target.value)}
                    placeholder="e.g. Payment / Bank Transfer"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Payment Date *</label>
                  <input
                    type="date"
                    required
                    value={payDateInput}
                    onChange={e => setPayDateInput(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Ref / Bill No. (Optional)</label>
                  <input
                    type="text"
                    value={payBillNoInput}
                    onChange={e => setPayBillNoInput(e.target.value)}
                    placeholder="Optional slip or bill reference"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-bold text-sm"
                  />
                </div>
              </div>
              <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
                <button type="button" disabled={isSavingExportPayment} onClick={() => setIsAddExportPaymentOpen(false)} className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200 cursor-pointer">
                  Cancel
                </button>
                <button type="submit" disabled={isSavingExportPayment} className={`px-5 py-2 rounded-xl text-xs font-black cursor-pointer flex items-center gap-1.5 disabled:opacity-50 ${YOU_GOT_BTN_CLASS}`}>
                  {isSavingExportPayment ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                  <span>{isSavingExportPayment ? 'Saving...' : 'Save Payment'}</span>
                </button>
              </div>
            </form>
          </div>
        )}

        {/* =====================================================================
            ADD / EDIT RECEIVE BILL MODAL (EXACT 1-TO-1 MATCH WITH EXPORT BILL + ORANGE THEME)
            ===================================================================== */}
        {isAddReceiveBillOpen && (
          <div
            onClick={e => {
              if (e.target === e.currentTarget && !isSavingReceiveBill) setIsAddReceiveBillOpen(false);
            }}
            className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs overflow-y-auto"
          >
            <form
              onSubmit={handleSubmitReceiveBill}
              onClick={e => e.stopPropagation()}
              className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl overflow-hidden my-auto max-h-[92vh] flex flex-col border border-indigo-200"
            >
              <div className="px-6 py-4 bg-blue-700 text-white flex items-center justify-between shrink-0">
                <h3 className="font-bold text-base">
                  {editingReceiveBillId
                    ? `Edit Receive Bill (${rcvBillNo})`
                    : 'Add Receive Bill (Saves to Receive Ledger & All Bills)'}
                </h3>
                <button
                  type="button"
                  disabled={isSavingReceiveBill}
                  onClick={() => {
                    setEditingReceiveBillId(null);
                    setIsAddReceiveBillOpen(false);
                  }}
                  className="p-1 hover:bg-white/20 rounded-lg cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-6 space-y-4 text-xs overflow-y-auto flex-1">
                {!editingReceiveBillId && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 rounded-xl bg-slate-50 border border-slate-200 p-2.5">
                    <label
                      className={`flex items-center gap-2.5 px-3 py-2.5 rounded-lg border-2 cursor-pointer transition ${
                        rcvSaveKind === 'bill'
                          ? 'bg-blue-50 border-blue-600 text-blue-900 shadow-2xs'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={rcvSaveKind === 'bill'}
                        onChange={() => {
                          setRcvSaveKind('bill');
                          if (!rcvBillNo.trim()) setRcvBillNo(getNextReceiveBillNo());
                        }}
                        className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                      />
                      <div>
                        <div className="font-black text-xs uppercase tracking-wide">CREATE BILL</div>
                        <div className="text-[10px] font-semibold opacity-75">Saves to Receive Ledger + All Bills</div>
                      </div>
                    </label>
                    <label
                      className={`flex items-center gap-2.5 px-3 py-2.5 rounded-lg border-2 cursor-pointer transition ${
                        rcvSaveKind === 'random_entry'
                          ? 'bg-emerald-50 border-emerald-600 text-emerald-900 shadow-2xs'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={rcvSaveKind === 'random_entry'}
                        onChange={() => setRcvSaveKind('random_entry')}
                        className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                      />
                      <div>
                        <div className="font-black text-xs uppercase tracking-wide">RANDOM ENTRY (Sirf Ledger)</div>
                        <div className="text-[10px] font-semibold opacity-75">Only Party Ledger — Never in Bills</div>
                      </div>
                    </label>
                  </div>
                )}

                {rcvSaveKind === 'random_entry' && !editingReceiveBillId ? (
                  <div className="space-y-4">
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Party *</label>
                      <SearchablePartyDropdown
                        required
                        value={parties.find(p => p.id === rcvPartyId)?.name || rcvSelectedParty?.name || ''}
                        ledgerFilter={rcvScope}
                        lockCreateScope={true}
                        defaultCreateScope={rcvScope}
                        placeholder={`Search or select ${rcvScope === 'local' ? 'Local' : 'Export'} party A–Z...`}
                        onSelectParty={res => {
                          const matched = ensurePartyRecordForSelection(res, rcvScope);
                          setRcvPartyId(matched?.id || '');
                        }}
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2 bg-slate-100 p-1 rounded-xl">
                      <button
                        type="button"
                        onClick={() => setRcvRandomDirection('credit')}
                        className={`py-2 rounded-lg font-bold text-xs cursor-pointer transition ${
                          rcvRandomDirection === 'credit'
                            ? 'bg-emerald-600 text-white shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        You Got (Credit)
                      </button>
                      <button
                        type="button"
                        onClick={() => setRcvRandomDirection('debit')}
                        className={`py-2 rounded-lg font-bold text-xs cursor-pointer transition ${
                          rcvRandomDirection === 'debit'
                            ? 'bg-rose-600 text-white shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        You Gave (Debit)
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block font-bold text-slate-700 mb-1">Amount ({settings.currency}) *</label>
                        <input
                          type="number"
                          required
                          min={0.01}
                          step="any"
                          value={rcvRandomAmount}
                          onChange={e => setRcvRandomAmount(e.target.value)}
                          onFocus={e => e.target.select()}
                          placeholder="Amount"
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-black text-sm"
                        />
                      </div>
                      <div>
                        <label className="block font-bold text-slate-700 mb-1">Date *</label>
                        <input
                          type="date"
                          required
                          value={rcvBillDate}
                          onChange={e => setRcvBillDate(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block font-bold text-slate-700 mb-1">Details / Description</label>
                        <input
                          type="text"
                          value={rcvDesc}
                          onChange={e => setRcvDesc(e.target.value)}
                          placeholder="e.g. Cash / Freight / Adjustment"
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block font-bold text-slate-700 mb-1">Ref / Slip No. (Optional)</label>
                        <input
                          type="text"
                          value={rcvBillNo}
                          onChange={e => setRcvBillNo(e.target.value)}
                          placeholder="Optional reference"
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-bold text-sm"
                        />
                      </div>
                    </div>
                  </div>
                ) : (
                  <>
                {/* Bill Entry Mode: [ Automatic (From Delivered Qty) ] [ Manual Entry ] */}
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-100 p-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-black uppercase text-slate-600 px-2">Bill Entry Mode:</span>
                    <button
                      type="button"
                      onClick={() => {
                        setRcvEntryMode('automatic');
                        setRcvRateError('');
                        const snap = lastAutoRcvSnapshotRef.current;
                        let targetPartyId =
                          rcvPartyId ||
                          snap.partyId ||
                          (rcvScope === 'export' ? selectedExportPartyId || '' : '') ||
                          rcvScopeParties[0]?.id ||
                          '';
                        let targetOrderId = rcvOrderId || snap.orderId || '';
                        let targetOrderNo = rcvOrderNo || snap.orderNo || '';

                        if (!targetOrderId) {
                          const normName = (s?: string) => (s || '').trim().toLowerCase();
                          const partyObj = rcvScopeParties.find(p => p.id === targetPartyId);
                          const partyDeliveredOrders = partyObj
                            ? orders.filter(
                                o =>
                                  normName(o.customerName) === normName(partyObj.name) &&
                                  (orderDeliveredById.get(o.id) || 0) > 0
                              )
                            : [];
                          const preferredOrder =
                            partyDeliveredOrders.find(o => {
                              const an = getOrderBillRemainingAnalysis(o.id, editingReceiveBillId, false, 'receive');
                              return (an?.totalRemainingQty || 0) > 0;
                            }) || partyDeliveredOrders[0];

                          if (preferredOrder) {
                            targetOrderId = preferredOrder.id;
                            targetOrderNo = preferredOrder.orderNo;
                          } else if (!partyObj) {
                            const anyDelivered = orders.find(o => (orderDeliveredById.get(o.id) || 0) > 0);
                            if (anyDelivered) {
                              targetOrderId = anyDelivered.id;
                              targetOrderNo = anyDelivered.orderNo;
                              const matchedParty = rcvScopeParties.find(
                                p => normName(p.name) === normName(anyDelivered.customerName)
                              );
                              if (matchedParty) targetPartyId = matchedParty.id;
                            }
                          }
                        }

                        if (!rcvPartyId && targetPartyId) setRcvPartyId(targetPartyId);
                        if (!rcvOrderId && targetOrderId) {
                          setRcvOrderId(targetOrderId);
                          setRcvOrderNo(targetOrderNo);
                        }
                        if (!rcvBillNo.trim()) setRcvBillNo(snap.billNo || getNextReceiveBillNo());
                        if (!rcvBillDate) setRcvBillDate(toPlainDateYMD(snap.billDate) || getTodayKarachiDate());
                        if (!rcvDesc && snap.desc) setRcvDesc(snap.desc);

                        if (targetOrderId) {
                          const an = getOrderBillRemainingAnalysis(targetOrderId, editingReceiveBillId, false, 'receive');
                          const populated = buildReceiveBillItemsFromOrder(targetOrderId, false);
                          if (populated.length > 0) {
                            setRcvItems(populated);
                          } else if (an?.isFullyBilled) {
                            setRcvItems([]);
                            showToast('This Order is already fully billed — Remaining: 0 Pairs', 'error');
                          } else {
                            const ord = orders.find(o => o.id === targetOrderId);
                            setRcvItems([
                              {
                                id: `rcv-row-${Date.now()}`,
                                article: ord?.items?.[0]?.title || ord?.items?.[0]?.gloveType || '',
                                size: '',
                                qty: '',
                                rate: ord?.items?.[0]?.rate ? String(ord.items[0].rate) : ''
                              }
                            ]);
                            showToast('No delivery recorded for this order yet — only delivered quantity can be billed', 'error');
                          }
                        } else if (rcvItems.length === 0) {
                          setRcvItems([{ id: `rcv-row-${Date.now()}`, article: '', size: '', qty: '', rate: '' }]);
                        }
                      }}
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                        rcvEntryMode === 'automatic'
                          ? 'bg-blue-600 text-white shadow-2xs'
                          : 'bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      Automatic (From Delivered Qty)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (rcvEntryMode === 'automatic') {
                          lastAutoRcvSnapshotRef.current = {
                            partyId: rcvPartyId,
                            orderId: rcvOrderId,
                            orderNo: rcvOrderNo,
                            billNo: rcvBillNo,
                            billDate: rcvBillDate,
                            desc: rcvDesc
                          };
                        }
                        setRcvEntryMode('manual');
                        setRcvPartyId('');
                        setRcvOrderId('');
                        setRcvOrderNo('');
                        setRcvBillNo('');
                        setRcvBillDate(getTodayKarachiDate());
                        setRcvDesc('');
                        setRcvMarkPaid(false);
                        setRcvRateError('');
                        setRcvItems([
                          { id: `rcv-row-${Date.now()}`, article: '', size: '', qty: '', rate: '' }
                        ]);
                      }}
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                        rcvEntryMode === 'manual'
                          ? 'bg-blue-600 text-white shadow-2xs'
                          : 'bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      Manual Entry
                    </button>
                  </div>
                </div>

                {/* Row 1: Receive Company / Party + Select Order */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      Receive Party
                    </label>
                    <SearchablePartyDropdown
                      value={parties.find(p => p.id === rcvPartyId)?.name || rcvSelectedParty?.name || rcvLegacyCutterFallback?.name || ''}
                      ledgerFilter={rcvScope}
                      lockCreateScope={true}
                      defaultCreateScope={rcvScope}
                      placeholder={`-- Search ${rcvScope === 'local' ? 'Local' : 'Export'} party A–Z or leave empty (Unassigned) --`}
                      onChangeName={nm => {
                        if (!nm.trim()) setRcvPartyId('');
                      }}
                      onSelectParty={res => {
                        const matched = ensurePartyRecordForSelection(res, rcvScope);
                        const nextId = matched?.id || '';
                        setRcvPartyId(nextId);
                        setRcvRateError('');
                        if (rcvEntryMode === 'automatic') {
                          lastAutoRcvSnapshotRef.current.partyId = nextId;
                        }
                        if (nextId && rcvOrderId) {
                          const currentOrd = orders.find(o => o.id === rcvOrderId);
                          if (
                            matched &&
                            currentOrd &&
                            (currentOrd.customerName || '').trim().toLowerCase() !== matched.name.trim().toLowerCase()
                          ) {
                            setRcvOrderId('');
                            setRcvOrderNo('');
                            if (rcvEntryMode === 'automatic' && !editingReceiveBillId) {
                              setRcvItems([{ id: `rcv-row-${Date.now()}`, article: '', size: '', qty: '', rate: '' }]);
                            }
                          }
                        }
                      }}
                    />
                    {rcvSelectedParty && (rcvSelectedParty.phone || rcvSelectedParty.address) && (
                      <div className="mt-1 text-[10px] text-slate-500">
                        {rcvSelectedParty.phone ? `Ph: ${rcvSelectedParty.phone}` : ''}
                        {rcvSelectedParty.phone && rcvSelectedParty.address ? ' • ' : ''}
                        {rcvSelectedParty.address || ''}
                      </div>
                    )}
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      Select Order {rcvEntryMode === 'automatic' ? '(Auto-Fills Delivered Qty & Sizes)' : '(Optional)'}
                    </label>
                    <select
                      value={rcvOrderId}
                      onChange={e => {
                        const oId = e.target.value;
                        setRcvOrderId(oId);
                        setRcvRateError('');
                        const match = orders.find(o => o.id === oId);
                        setRcvOrderNo(match?.orderNo || '');
                        if (rcvEntryMode === 'automatic') {
                          lastAutoRcvSnapshotRef.current.orderId = oId;
                          lastAutoRcvSnapshotRef.current.orderNo = match?.orderNo || '';
                        }
                        if (match) {
                          if (!rcvPartyId && !editingReceiveBillId) {
                            const matchedParty = rcvScopeParties.find(
                              p => p.name.trim().toLowerCase() === (match.customerName || '').trim().toLowerCase()
                            );
                            if (matchedParty) setRcvPartyId(matchedParty.id);
                          }
                          const an = getOrderBillRemainingAnalysis(match.id, editingReceiveBillId, false, 'receive');
                          const populated = buildReceiveBillItemsFromOrder(match.id, false);
                          if (populated.length > 0) {
                            setRcvItems(populated);
                          } else if (an?.isUndeliveredOrder) {
                            setRcvItems([
                              {
                                id: `rcv-row-${Date.now()}`,
                                article: match.items?.[0]?.title || match.items?.[0]?.gloveType || '',
                                size: '',
                                qty: '',
                                rate: match.items?.[0]?.rate ? String(match.items[0].rate) : ''
                              }
                            ]);
                            setRcvRateError('No delivery recorded for this order yet (Delivered: 0) — cannot generate bill');
                            showToast('No delivery recorded for this order yet (Delivered: 0) — cannot generate bill', 'error');
                          } else if (an?.isFullyBilled) {
                            setRcvItems([]);
                            showToast('This Order is already fully billed — Remaining: 0 Pairs', 'error');
                          }
                        } else if (rcvEntryMode === 'automatic' && !editingReceiveBillId) {
                          setRcvItems([{ id: `rcv-row-${Date.now()}`, article: '', size: '', qty: '', rate: '' }]);
                        }
                      }}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold"
                    >
                      <option value="">
                        -- No Order / Direct Receive Bill --
                      </option>
                      {rcvFilteredOrders.map(o => {
                        const delQty = orderDeliveredById.get(o.id) || 0;
                        const ordQty = Number(o.totalPairs) || 0;
                        const ordAn = getOrderBillRemainingAnalysis(o.id, editingReceiveBillId, false, 'receive');
                        const baqayaQty = ordAn ? ordAn.totalRemainingQty : 0;
                        return (
                          <option key={o.id} value={o.id}>
                            #{o.orderNo} — {o.customerName} (Delivered: {delQty.toLocaleString()} | Order: {ordQty.toLocaleString()} | Remaining to Bill: {baqayaQty.toLocaleString()} Pairs)
                          </option>
                        );
                      })}
                    </select>
                  </div>
                </div>

                {/* Row 2: Bill No, Bill Date, Details / Notes (Matches Export Bill) */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Bill No. *</label>
                    <input
                      type="text"
                      required
                      value={rcvBillNo}
                      onChange={e => setRcvBillNo(e.target.value)}
                      placeholder={rcvEntryMode === 'manual' ? 'Enter Bill No...' : ''}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-bold text-sm"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Bill Date *</label>
                    <input
                      type="date"
                      required
                      value={rcvBillDate}
                      onChange={e => setRcvBillDate(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Details / Notes</label>
                    <input
                      type="text"
                      value={rcvDesc}
                      onChange={e => setRcvDesc(e.target.value)}
                      placeholder={rcvEntryMode === 'manual' ? 'Optional notes...' : 'e.g. Container #42'}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                </div>

                {/* Order Bill Summary Strip (Delivered / Billed / Remaining to Bill) */}
                {orderRcvBillAnalysis && (
                  <div
                    className={`rounded-xl border px-4 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2 ${
                      orderRcvBillAnalysis.isUndeliveredOrder
                        ? 'bg-rose-50 border-rose-300 text-rose-900'
                        : orderRcvBillAnalysis.isFullyBilled
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                          : 'bg-blue-50 border-blue-200 text-blue-900'
                    }`}
                  >
                    <div className="font-bold">
                      {orderRcvBillAnalysis.isUndeliveredOrder ? (
                        <span className="text-rose-800 font-black">
                          No delivery recorded for this order yet (Delivered: 0) — cannot generate bill
                        </span>
                      ) : orderRcvBillAnalysis.isFullyBilled ? (
                        <span className="text-emerald-800 font-black">
                          This Order is already fully billed — Remaining to Bill: 0 Pairs
                        </span>
                      ) : (
                        <span>
                          #{orderRcvBillAnalysis.orderNo} — {orderRcvBillAnalysis.customerName}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] font-bold">
                      <span>
                        Delivered:{' '}
                        <strong className="text-slate-900">
                          {orderRcvBillAnalysis.totalDeliveredQty.toLocaleString()} Pairs
                        </strong>
                      </span>
                      <span className="text-slate-400">•</span>
                      <span>
                        Billed:{' '}
                        <strong className="text-amber-700">
                          {orderRcvBillAnalysis.totalPreviouslyBilled.toLocaleString()} Pairs
                        </strong>
                      </span>
                      <span className="text-slate-400">•</span>
                      <span>
                        Remaining to Bill:{' '}
                        <strong className={orderRcvBillAnalysis.totalRemainingQty > 0 ? 'text-blue-700' : 'text-emerald-700'}>
                          {orderRcvBillAnalysis.totalRemainingQty.toLocaleString()} Pairs
                        </strong>
                      </span>
                    </div>
                  </div>
                )}

                {/* Itemized Rows Table — Clean Blue Styling */}
                <div className="rounded-xl border border-slate-200 overflow-hidden">
                  <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                    <span className="font-black uppercase text-[11px] text-slate-700">
                      Bill Items (Article / Size / Qty / Rate / Amount)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setRcvItems(prev => [
                          ...prev,
                          { id: `rcv-row-${Date.now()}-${prev.length}`, article: '', size: '', qty: '', rate: '' }
                        ])
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold text-[11px] cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Add Item Row</span>
                    </button>
                  </div>
                  <DragScrollDiv className="overflow-x-auto">
                    <table className="w-full min-w-[600px] text-left text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold text-[10px] uppercase">
                        <tr>
                          <th className="py-2 px-3">Article *</th>
                          <th className="py-2 px-3">Size</th>
                          <th className="py-2 px-3 w-28">Qty *</th>
                          <th className="py-2 px-3 w-28">Rate ({settings.currency}) *</th>
                          <th className="py-2 px-3 text-right">Amount</th>
                          <th className="py-2 px-2 text-center w-10">Del</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {computedRcvTotals.rows.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="py-6 px-4 text-center">
                              <div className="font-black text-emerald-700 text-xs">No Remaining Qty to Bill</div>
                              <div className="text-[11px] text-slate-500 mt-0.5">
                                This Order is already fully billed — Remaining: 0 Pairs
                              </div>
                            </td>
                          </tr>
                        ) : computedRcvTotals.rows.map((row, idx) => {
                          const matchedRow = orderRcvBillAnalysis
                            ? orderRcvBillAnalysis.rowByKey.get(`${normBillArt(row.article)}___${normBillSz(row.size)}`)
                            : undefined;
                          const isRowComplete = Boolean(matchedRow && matchedRow.baseQty > 0 && matchedRow.remainingQty === 0);
                          const isRowOverBaqaya = overRcvBaqayaCheck.offendingRowIds.has(row.id);

                          return (
                            <tr key={row.id} className={isRowComplete ? 'bg-slate-100/90 text-slate-400' : ''}>
                              <td className="py-2 px-3 align-top">
                                <input
                                  type="text"
                                  required={!isRowComplete}
                                  value={row.article}
                                  onChange={e => {
                                    const v = e.target.value;
                                    setRcvItems(prev => prev.map((it, i) => (i === idx ? { ...it, article: v } : it)));
                                    if (rcvRateError) setRcvRateError('');
                                  }}
                                  placeholder="e.g. AB 1202"
                                  className={`w-full px-2.5 py-1.5 rounded-lg border font-semibold ${
                                    isRowComplete ? 'border-slate-200 bg-slate-100 text-slate-500' : 'border-slate-300'
                                  }`}
                                />
                                {matchedRow && (
                                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px]">
                                    {isRowComplete ? (
                                      <>
                                        <span className="font-semibold text-slate-500">
                                          Billed: {matchedRow.previouslyBilled.toLocaleString()} • Remaining: 0
                                        </span>
                                        <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 font-black">
                                          Fully Billed
                                        </span>
                                      </>
                                    ) : (
                                      <span className="font-semibold text-blue-700">
                                        Billed: {matchedRow.previouslyBilled.toLocaleString()} • Remaining: {matchedRow.remainingQty.toLocaleString()}
                                      </span>
                                    )}
                                  </div>
                                )}
                              </td>
                              <td className="py-2 px-3 align-top">
                                <input
                                  type="text"
                                  value={row.size}
                                  onChange={e => {
                                    const v = e.target.value;
                                    setRcvItems(prev => prev.map((it, i) => (i === idx ? { ...it, size: v } : it)));
                                  }}
                                  placeholder="Standard"
                                  className={`w-full px-2.5 py-1.5 rounded-lg border font-mono ${
                                    isRowComplete ? 'border-slate-200 bg-slate-100 text-slate-500' : 'border-slate-300'
                                  }`}
                                />
                              </td>
                              <td className="py-2 px-3 align-top">
                                <input
                                  type="number"
                                  min={0}
                                  required={!isRowComplete}
                                  value={row.qty}
                                  onChange={e => {
                                    const v = e.target.value;
                                    setRcvItems(prev => prev.map((it, i) => (i === idx ? { ...it, qty: v } : it)));
                                    if (rcvRateError) setRcvRateError('');
                                  }}
                                  onFocus={e => e.target.select()}
                                  placeholder="Qty"
                                  className={`w-full px-2.5 py-1.5 rounded-lg border font-mono font-bold text-right ${
                                    isRowOverBaqaya
                                      ? 'border-rose-500 bg-rose-50 text-rose-700'
                                      : isRowComplete
                                        ? 'border-slate-200 bg-slate-100 text-slate-400'
                                        : 'border-slate-300'
                                  }`}
                                />
                              </td>
                              <td className="py-2 px-3 align-top">
                                <input
                                  type="number"
                                  min={0.01}
                                  step="any"
                                  value={row.rate}
                                  onChange={e => {
                                    const v = e.target.value;
                                    setRcvItems(prev => prev.map((it, i) => (i === idx ? { ...it, rate: v } : it)));
                                    if (rcvRateError) setRcvRateError('');
                                  }}
                                  onFocus={e => e.target.select()}
                                  placeholder="Rate"
                                  className={`w-full px-2.5 py-1.5 rounded-lg border font-mono font-bold text-right ${
                                    rcvRateError && row.qtyNum > 0 && (!row.rate.trim() || row.rateNum <= 0)
                                      ? 'border-rose-500 bg-rose-50 text-rose-700'
                                      : isRowComplete && row.qtyNum === 0
                                        ? 'border-slate-200 bg-slate-100 text-slate-400'
                                        : 'border-slate-300'
                                  }`}
                                />
                              </td>
                              <td className={`py-2 px-3 align-top text-right font-mono tabular-nums font-black whitespace-nowrap ${isRowComplete && row.qtyNum === 0 ? 'text-slate-400' : 'text-slate-900'}`}>
                                {formatCurrency(row.amount, settings.currency)}
                              </td>
                              <td className="py-2 px-2 align-top text-center">
                                {rcvItems.length > 1 && (
                                  <button
                                    type="button"
                                    onClick={() => setRcvItems(prev => prev.filter((_, i) => i !== idx))}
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
                  <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 font-mono">
                    <span className="font-bold text-slate-700">
                      Total Pairs:{' '}
                      <span className="text-slate-900 font-black tabular-nums">
                        {computedRcvTotals.totalPairs.toLocaleString()}
                      </span>
                      {orderRcvBillAnalysis && (
                        <span className="ml-2 text-[11px] font-bold text-blue-700">
                          — Remaining Bill
                        </span>
                      )}
                    </span>
                    <span className="font-bold text-slate-700">
                      {computedRcvTotals.adjustmentsParsed.length > 0 ? 'Sub Total:' : 'Total Bill Amount:'}{' '}
                      <span className="text-blue-700 font-black tabular-nums text-sm">
                        {formatCurrency(computedRcvTotals.subTotal, settings.currency)}
                      </span>
                    </span>
                  </div>

                  {/* V68: + PLUS / - MINUS Adjustments Under Total */}
                  <div className="px-4 py-3 bg-white border-t border-slate-200 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-black uppercase tracking-wide text-slate-600">
                        Bill Adjustments (+ Plus / - Minus)
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setRcvAdjustments(prev => [
                              ...prev,
                              { id: `rcv-adj-p-${Date.now()}-${prev.length}`, description: '', amount: '', sign: 'plus' }
                            ])
                          }
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-black text-[11px] cursor-pointer shadow-2xs"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>PLUS</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setRcvAdjustments(prev => [
                              ...prev,
                              { id: `rcv-adj-m-${Date.now()}-${prev.length}`, description: '', amount: '', sign: 'minus' }
                            ])
                          }
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-black text-[11px] cursor-pointer shadow-2xs"
                        >
                          <Minus className="w-3.5 h-3.5" />
                          <span>MINUS</span>
                        </button>
                      </div>
                    </div>

                    {rcvAdjustments.length > 0 && (
                      <div className="space-y-2">
                        {rcvAdjustments.map((adj, idx) => (
                          <div key={adj.id} className="flex flex-wrap sm:flex-nowrap items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl p-2">
                            <span
                              className={`inline-flex items-center justify-center w-7 h-7 rounded-lg font-black text-sm shrink-0 ${
                                adj.sign === 'plus'
                                  ? 'bg-emerald-100 text-emerald-700 border border-emerald-300'
                                  : 'bg-rose-100 text-rose-700 border border-rose-300'
                              }`}
                            >
                              {adj.sign === 'plus' ? '+' : '-'}
                            </span>
                            <input
                              type="text"
                              value={adj.description}
                              onChange={e => {
                                const v = e.target.value;
                                setRcvAdjustments(prev => prev.map((it, i) => (i === idx ? { ...it, description: v } : it)));
                                if (rcvRateError) setRcvRateError('');
                              }}
                              placeholder={adj.sign === 'plus' ? 'Plus Detail (e.g. Freight, Extra Charges)' : 'Minus Detail (e.g. Less Weight, Discount)'}
                              className="flex-1 min-w-[160px] px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold text-xs"
                            />
                            <input
                              type="number"
                              min={0}
                              step="any"
                              value={adj.amount}
                              onChange={e => {
                                const v = e.target.value;
                                setRcvAdjustments(prev => prev.map((it, i) => (i === idx ? { ...it, amount: v } : it)));
                                if (rcvRateError) setRcvRateError('');
                              }}
                              onFocus={e => e.target.select()}
                              placeholder="Amount"
                              className={`w-32 px-2.5 py-1.5 rounded-lg border bg-white font-mono font-bold text-right text-xs ${
                                adj.sign === 'plus' ? 'border-emerald-300 text-emerald-800' : 'border-rose-300 text-rose-800'
                              }`}
                            />
                            <button
                              type="button"
                              onClick={() => setRcvAdjustments(prev => prev.filter((_, i) => i !== idx))}
                              className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
                              title="Remove line"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        ))}

                        <div className="rounded-xl border-2 border-blue-200 bg-blue-50/60 px-3.5 py-2.5 space-y-1 font-mono text-xs">
                          <div className="flex items-center justify-between text-slate-700">
                            <span className="font-bold">Sub Total:</span>
                            <span className="font-bold">{formatCurrency(computedRcvTotals.subTotal, settings.currency)}</span>
                          </div>
                          {computedRcvTotals.adjustmentsParsed
                            .filter(a => a.amountNum > 0 || a.description.trim())
                            .map(a => (
                              <div
                                key={`sum-${a.id}`}
                                className={`flex items-center justify-between ${a.sign === 'plus' ? 'text-emerald-700' : 'text-rose-700'}`}
                              >
                                <span className="font-bold truncate pr-2">
                                  {a.sign === 'plus' ? '+' : '-'} {a.description.trim() || 'Adjustment'}
                                </span>
                                <span className="font-bold whitespace-nowrap">
                                  {a.sign === 'plus' ? '+ ' : '- '}
                                  {formatCurrency(a.amountNum, settings.currency)}
                                </span>
                              </div>
                            ))}
                          <div className="pt-1.5 border-t border-blue-300 flex items-center justify-between text-sm font-black text-blue-800">
                            <span>GRAND TOTAL:</span>
                            <span className="tabular-nums">{formatCurrency(computedRcvTotals.totalAmount, settings.currency)}</span>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                    {!editingReceiveBillId && rcvScope === 'local' && (
                      <AdvanceAdjustmentSection
                        selectedPartyName={rcvSelectedParty?.name || rcvLegacyCutterFallback?.name}
                        billAmount={computedRcvTotals.totalAmount}
                        value={rcvAdvanceLedgerAdj}
                        onChange={setRcvAdvanceLedgerAdj}
                        currency={settings.currency}
                        disabled={isSavingReceiveBill}
                      />
                    )}

                    {(overRcvBaqayaCheck.hasError || rcvRateError) && (
                      <div className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-2.5 text-xs font-black text-rose-700 flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <span>{overRcvBaqayaCheck.hasError ? overRcvBaqayaCheck.message : rcvRateError}</span>
                      </div>
                    )}

                    <BillAttachmentsField
                      attachments={rcvAttachments}
                      onChange={setRcvAttachments}
                      disabled={isSavingReceiveBill}
                    />

                    <label className="flex items-center gap-2 pt-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={rcvMarkPaid}
                        onChange={e => setRcvMarkPaid(e.target.checked)}
                        className="rounded border-slate-300"
                      />
                      <span className="font-bold text-slate-700">Mark this bill as Paid immediately</span>
                    </label>
                  </>
                )}
              </div>

              <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2 shrink-0">
                <button
                  type="button"
                  disabled={isSavingReceiveBill}
                  onClick={() => {
                    setEditingReceiveBillId(null);
                    setIsAddReceiveBillOpen(false);
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={
                    isSavingReceiveBill ||
                    (rcvSaveKind !== 'random_entry' && Boolean(rcvOrderId && orderRcvBillAnalysis?.isUndeliveredOrder))
                  }
                  className={`px-5 py-2 rounded-xl text-xs font-black text-white cursor-pointer flex items-center gap-1.5 disabled:opacity-50 ${
                    rcvSaveKind === 'random_entry' && !editingReceiveBillId
                      ? rcvRandomDirection === 'debit'
                        ? 'bg-rose-600 hover:bg-rose-700'
                        : 'bg-emerald-600 hover:bg-emerald-700'
                      : 'bg-blue-600 hover:bg-blue-700'
                  }`}
                >
                  {isSavingReceiveBill ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                  <span>
                    {isSavingReceiveBill
                      ? 'Saving...'
                      : editingReceiveBillId
                        ? 'Update Receive Bill'
                        : rcvSaveKind === 'random_entry'
                          ? 'Save Ledger Entry'
                          : 'Save Receive Bill'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        )}

        {/* RECEIVE BILL DETAIL MODAL */}
        {liveSelectedReceiveBillDetail && (() => {
          const rb = liveSelectedReceiveBillDetail;
          const totalPairs = rb.totalPairs ?? rb.qty ?? 0;
          const isPaid = rb.status === 'paid';
          const isLocalRcv =
            rb.ledgerScope === 'local' ||
            (!rb.ledgerScope && localParties.some(p => p.id === rb.partyId));
          const rcvParty = parties.find(p => p.id === rb.partyId) || null;
          const rcvSubTotal =
            rb.subTotal !== undefined
              ? Number(rb.subTotal) || 0
              : rb.items && rb.items.length > 0
                ? rb.items.reduce((s, it) => s + (Number(it.amount) || 0), 0)
                : (Number(rb.amount) || 0);
          const rcvSummarySubTotal =
            rb.adjustments && rb.adjustments.length > 0
              ? (Number(rb.amount) || 0)
              : rcvSubTotal;
          const rcvSummary = isLocalRcv
            ? computeBillSummaryData({
                mode: 'receive',
                billId: rb.id,
                billDate: rb.date || rb.receiveDate,
                billCreatedAt: rb.createdAt,
                subTotal: rcvSummarySubTotal,
                othersAmount: rb.othersAmount,
                specialDiscount: rb.specialDiscount,
                advanceAmount: rb.advanceAmount,
                expenseAmount: rb.expenseAmount,
                cashExpenseAmount: rb.cashExpenseAmount,
                billPaidAmount: rb.paidAmount,
                isPaidStatus: isPaid,
                party: rcvParty,
                partyTransactions
              })
            : null;
          const rcvPlusAdjs = (rb.adjustments || []).filter(a => a.sign !== 'minus');
          const rcvMinusAdjs = (rb.adjustments || []).filter(a => a.sign === 'minus');
          const rcvExpPlus = rcvPlusAdjs.filter(a => a.category === 'Expense').reduce((s, a) => s + (Number(a.amount) || 0), 0);
          const rcvFrtPlus = rcvPlusAdjs.filter(a => a.category === 'Freight').reduce((s, a) => s + (Number(a.amount) || 0), 0);
          const rcvOthPlus = rcvPlusAdjs.filter(a => a.category !== 'Expense' && a.category !== 'Freight').reduce((s, a) => s + (Number(a.amount) || 0), 0);
          const rcvMinusTotal = rcvMinusAdjs.reduce((s, a) => s + Math.abs(Number(a.amount) || 0), 0);
          const sellerName = getExportSellerName(settings.factoryName);
          const sellerAddress = [settings.address, settings.city].filter(Boolean).join(', ');
          const mobileRcvItems =
            rb.items && rb.items.length > 0
              ? rb.items.map((it, i) => ({
                  id: it.id || String(i),
                  article: it.article,
                  subLabel: it.size && it.size.toLowerCase() !== 'standard' ? it.size : undefined,
                  qty: Number(it.qty) || 0,
                  rate: Number(it.rate) || 0,
                  amount: Number(it.amount) || 0
                }))
              : rb.adjustments && rb.adjustments.length > 0
                ? []
                : [
                    {
                      id: 'rcv-fallback-1',
                      article: rb.description || 'Receive Bill',
                      qty: totalPairs,
                      rate: 0,
                      amount: Number(rb.amount) || 0
                    }
                  ];
          const mobileRcvExtraNode = isLocalRcv && rcvSummary ? (
            <LocalBillSummaryBox
              currency={settings.currency}
              summary={rcvSummary}
              advanceNote={rb.advanceNote}
              expenseNote={rb.expenseNote}
              cashExpenseNote={rb.cashExpenseNote}
              onSaveAdjustments={async payload => {
                const updated = await updateReceiveBillSummaryAdjustments(rb.id, payload);
                setSelectedReceiveBillDetail(updated);
              }}
            />
          ) : null;
          const rbDir = getHighAimsDirectionSpec(rb.ledgerScope === 'local');
          return (
            <>
              {/* MOBILE ONLY (<= 768px): Auto-fit Receive Bill Detail View */}
              <div className="erp-mobile-only fixed inset-0 z-[82] bg-white flex flex-col overflow-hidden">
                <MobileBillDetailView
                  billKey={`rcv_${rb.id}`}
                  billNo={rb.billNo}
                  dateTimeLabel={formatKhataDateTime(rb.date || rb.receiveDate, rb.createdAt)}
                  statusLabel={isPaid ? 'PAID' : 'UNPAID'}
                  statusTone={isPaid ? 'paid' : 'unpaid'}
                  orderNo={rb.orderNo}
                  sellerName={sellerName}
                  sellerPhone={settings.phone || undefined}
                  sellerAddress={sellerAddress || undefined}
                  customerName={rb.partyName || 'Unassigned'}
                  customerPhone={rcvParty?.phone || undefined}
                  customerAddress={rcvParty?.address || undefined}
                  onSaveAddress={
                    rcvParty
                      ? nextAddr => {
                          updateParty(rcvParty.id, { address: nextAddr });
                          showToast('Party address updated');
                        }
                      : undefined
                  }
                  items={mobileRcvItems}
                  adjustments={rb.adjustments || []}
                  glovesAmount={rcvSubTotal}
                  totalExpensePlus={rcvExpPlus}
                  totalFreightPlus={rcvFrtPlus}
                  totalOtherPlus={rcvOthPlus}
                  totalAdjustmentsMinus={rcvMinusTotal}
                  totalQty={totalPairs}
                  totalAmount={Number(rb.amount) || 0}
                  currency={settings.currency}
                  directionLabel={rbDir.label}
                  directionTone={rbDir.direction}
                  attachments={rb.attachments}
                  detailsNote={rb.description}
                  paidAmount={rb.paidAmount}
                  remainingAmount={Math.max(0, (Number(rb.amount) || 0) - (Number(rb.paidAmount) || 0))}
                  extraSummaryNode={mobileRcvExtraNode}
                  onBack={() => setSelectedReceiveBillDetail(null)}
                  onPdf={() => triggerPrintReceiveBill(rb)}
                  onShare={() => {
                    const summaryLines = mobileRcvItems
                      .map((it, idx) => `${idx + 1}. ${formatGloveItemName(it.article)} — ${it.qty} x ${it.rate} = ${settings.currency} ${it.amount.toLocaleString()}`)
                      .join('\n');
                    const msg = `*${sellerName}*\nReceive Bill: *${rb.billNo}*\nDate: ${formatDDMMYYYY(rb.date || rb.receiveDate)}\nParty: *${rb.partyName || 'Unassigned'}*\n\n${summaryLines ? summaryLines + '\n\n' : ''}*Total: ${settings.currency} ${Number(rb.amount || 0).toLocaleString()}*`;
                    if (rcvParty?.phone) {
                      openWhatsApp(rcvParty.phone, msg);
                    } else {
                      navigator.clipboard?.writeText(msg);
                      showToast('Party phone not saved — Bill summary copied');
                    }
                  }}
                  onEdit={() => {
                    setSelectedReceiveBillDetail(null);
                    handleOpenEditReceiveBill(rb);
                  }}
                  onDelete={canDeleteRecords ? () => setReceiveBillToDelete(rb) : undefined}
                  moreActions={[
                    {
                      id: 'print',
                      label: 'Print Receive Bill',
                      onClick: () => triggerPrintReceiveBill(rb)
                    }
                  ]}
                />
              </div>

              {/* DESKTOP / LAPTOP UNCHANGED (>= 769px) */}
              <div
                onClick={e => {
                  if (e.target === e.currentTarget) setSelectedReceiveBillDetail(null);
                }}
                className="erp-desktop-only fixed inset-0 z-[82] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs overflow-y-auto"
              >
                <div
                  onClick={e => e.stopPropagation()}
                  className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden my-auto max-h-[92vh] flex flex-col border border-blue-200 mx-auto"
                >
                  <div className="px-6 py-4 bg-blue-700 text-white flex items-center justify-between shrink-0">
                    <div>
                      <h3 className="font-black text-base">Receive Bill — {rb.billNo}</h3>
                      <p className="text-xs text-blue-100">
                        {rb.partyName || 'Unassigned'} &bull; {formatDDMMYYYY(rb.date || rb.receiveDate)}
                        {rb.orderNo ? ` • Order ${rb.orderNo}` : ''}
                      </p>
                    </div>
                    <button type="button" onClick={() => setSelectedReceiveBillDetail(null)} className="p-1 hover:bg-white/20 rounded-lg cursor-pointer">
                      <X className="w-5 h-5" />
                    </button>
                  </div>
                  <div className="p-6 space-y-4 text-xs overflow-y-auto flex-1">
                    <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 space-y-1">
                      <div className="text-[11px] font-black uppercase tracking-tight text-slate-900">{sellerName}</div>
                      {sellerAddress && <div className="text-[10.5px] text-slate-500">{sellerAddress}</div>}
                      <div className="grid grid-cols-3 items-center gap-2 pt-1.5 border-t border-slate-100">
                        <div className="font-bold text-slate-800 truncate">
                          <span className="text-[10px] font-bold uppercase text-slate-400 mr-1">BILL TO:</span>
                          {rb.partyName || 'Unassigned'}
                        </div>
                        <div className="text-center">
                          <span className={`text-xs font-black ${rbDir.textClass}`}>{rbDir.label}</span>
                        </div>
                        <div className="text-right font-mono font-black text-slate-800">
                          BILL NO. {stripHashes(rb.billNo)}
                        </div>
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-3 bg-blue-50/50 p-3.5 rounded-xl border border-blue-200">
                      <div>
                        <span className="text-[10px] font-bold uppercase text-slate-500 block">Total Pairs</span>
                        <span className="text-base font-black font-mono text-slate-900">
                          {totalPairs > 0 ? totalPairs.toLocaleString() : '-'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] font-bold uppercase text-slate-500 block">
                          {rb.adjustments && rb.adjustments.length > 0 ? 'Grand Total' : 'Bill Amount'}
                        </span>
                        <span className="text-base font-black font-mono text-blue-700">
                          {formatCurrency(rb.amount, settings.currency)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] font-bold uppercase text-slate-500 block">Status</span>
                        <span className="text-sm font-black text-slate-800">
                          {isPaid ? 'Paid' : 'Unpaid'}
                        </span>
                      </div>
                    </div>
                    {rb.items && rb.items.length > 0 && (
                      <table className="w-full text-left text-xs border border-slate-200 rounded-xl overflow-hidden">
                        <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-600">
                          <tr>
                            <th className="py-2 px-3">Article</th>
                            <th className="py-2 px-3">Size</th>
                            <th className="py-2 px-3 text-right">Qty</th>
                            <th className="py-2 px-3 text-right">Rate</th>
                            <th className="py-2 px-3 text-right">Amount</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {rb.items.map((it, i) => (
                            <tr key={it.id || i}>
                              <td className="py-2 px-3 font-bold text-slate-900">{formatGloveItemName(it.article)}</td>
                              <td className="py-2 px-3 font-mono text-slate-600">{it.size || 'Standard'}</td>
                              <td className="py-2 px-3 text-right font-mono">{Number(it.qty).toLocaleString()}</td>
                              <td className="py-2 px-3 text-right font-mono">{formatCurrency(Number(it.rate) || 0, settings.currency)}</td>
                              <td className="py-2 px-3 text-right font-mono font-bold">{formatCurrency(Number(it.amount) || 0, settings.currency)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                    {rb.adjustments && rb.adjustments.length > 0 && (
                      <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-3.5 space-y-1.5 font-mono text-xs">
                        <div className="flex items-center justify-between text-slate-700 font-bold">
                          <span>Sub Total:</span>
                          <span>{formatCurrency(rcvSubTotal, settings.currency)}</span>
                        </div>
                        {rb.adjustments.map((adj, idx) => (
                          <div
                            key={adj.id || idx}
                            className={`flex items-center justify-between font-bold ${
                              adj.sign === 'minus' ? 'text-rose-700' : 'text-emerald-700'
                            }`}
                          >
                            <span>{adj.sign === 'minus' ? '-' : '+'} {adj.description}</span>
                            <span>
                              {adj.sign === 'minus' ? '- ' : '+ '}
                              {formatCurrency(Number(adj.amount) || 0, settings.currency)}
                            </span>
                          </div>
                        ))}
                        <div className="pt-1.5 border-t border-blue-200 flex items-center justify-between font-black text-sm text-blue-800">
                          <span>GRAND TOTAL:</span>
                          <span>{formatCurrency(rb.amount, settings.currency)}</span>
                        </div>
                      </div>
                    )}
                    {isLocalRcv && rcvSummary && (
                      <LocalBillSummaryBox
                        currency={settings.currency}
                        summary={rcvSummary}
                        advanceNote={rb.advanceNote}
                        expenseNote={rb.expenseNote}
                        cashExpenseNote={rb.cashExpenseNote}
                        onSaveAdjustments={async payload => {
                          const updated = await updateReceiveBillSummaryAdjustments(rb.id, payload);
                          setSelectedReceiveBillDetail(updated);
                        }}
                      />
                    )}
                    {rb.description && (
                      <div className="space-y-1 text-slate-600">
                        <p><strong>Details:</strong> {formatGloveItemName(rb.description)}</p>
                      </div>
                    )}
                    <BillAttachmentsViewer attachments={rb.attachments} />
                  </div>
                  <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2 shrink-0">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => triggerPrintReceiveBill(rb)}
                        title="Print"
                        aria-label="Print"
                        className="inline-flex items-center justify-center w-8 h-8 rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <Printer className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedReceiveBillDetail(null);
                          handleOpenEditReceiveBill(rb);
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-blue-200 bg-blue-50 text-xs font-bold text-blue-700 hover:bg-blue-100 cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>Edit</span>
                      </button>
                      {canDeleteRecords && (
                        <button
                          type="button"
                          onClick={() => setReceiveBillToDelete(rb)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-rose-200 bg-rose-50 text-xs font-bold text-rose-700 hover:bg-rose-100 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Delete</span>
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedReceiveBillDetail(null)}
                      title="Close"
                      aria-label="Close"
                      className="inline-flex items-center justify-center w-8 h-8 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            </>
          );
        })()}

        {/* LOCAL BILL DETAIL MODAL */}
        {liveSelectedLocalBillDetail && (() => {
          const lb = liveSelectedLocalBillDetail;
          const isCancelled = Boolean(lb.isCancelled);
          const effAmt = isCancelled ? 0 : (Number(lb.billAmount) || 0);
          const paid = isCancelled ? 0 : (Number(lb.paidAmount) || 0);
          const due = Math.max(0, effAmt - paid);
          const lbParty = parties.find(p => p.id === lb.partyId) || null;
          const hasPaperColumns = Boolean(
            lb.isPaperBill || lb.items?.some(it => Boolean(it.unit) || (it.discount || 0) > 0)
          );
          const hasMinusItems = Boolean(lb.items?.some(it => it.rowType === 'minus'));
          const lbSplit = splitBillItemsAndAdjustments(lb);
          const lbSubTotal =
            lb.subTotal !== undefined
              ? Number(lb.subTotal) || 0
              : lbSplit.hasAnyAdjustments
                ? effAmt
                : lb.items && lb.items.length > 0
                  ? lb.items.reduce(
                      (s, it) => s + (it.rowType === 'minus' ? -(Number(it.amount) || 0) : (Number(it.amount) || 0)),
                      0
                    )
                  : (Number(lb.billAmount) || 0);
          const lbSummary = computeBillSummaryData({
            mode: lb.entryType === 'give' ? 'receive' : 'sale',
            billId: lb.id,
            billDate: lb.date,
            billCreatedAt: lb.createdAt,
            subTotal: lbSubTotal,
            othersAmount: lb.othersAmount,
            specialDiscount: lb.specialDiscount,
            advanceAmount: lb.advanceAmount,
            expenseAmount: lb.expenseAmount,
            cashExpenseAmount: lb.cashExpenseAmount,
            billPaidAmount: lb.paidAmount,
            isPaidStatus: lb.status === 'paid',
            isCancelled,
            party: lbParty,
            partyTransactions,
            preBalanceOverride: lb.preBalanceSnapshot
          });
          const sellerName = getExportSellerName(settings.factoryName);
          const sellerAddress = [settings.address, settings.city].filter(Boolean).join(', ');
          const mobileLbItems =
            lbSplit.glovesItems.length > 0
              ? lbSplit.glovesItems.map((it, idx) => ({
                  id: it.id || String(idx),
                  article: it.article,
                  subLabel: it.unit || (it.size && it.size.toLowerCase() !== 'standard' ? it.size : undefined),
                  qty: Number(it.qty) || 0,
                  rate: Number(it.rate) || 0,
                  amount: Number(it.amount) || 0,
                  isMinus: it.rowType === 'minus'
                }))
              : lbSplit.hasAnyAdjustments
                ? []
                : [
                    {
                      id: 'fallback-local-1',
                      article: lb.description || 'Local Bill',
                      qty: Number(lb.totalPairs) || 0,
                      rate: 0,
                      amount: effAmt
                    }
                  ];
          const isSyntheticLocalBill = syntheticTxByBillId.has(lb.id);
          const mobileLbMoreActions = [
            {
              id: 'print',
              label: 'Print Bill',
              onClick: () => triggerPrintBill(lb)
            },
            ...(!isCancelled && !isSyntheticLocalBill
              ? [
                  ...(lb.status !== 'paid'
                    ? [
                        {
                          id: 'payment',
                          label: 'Add Payment',
                          tone: 'primary' as const,
                          onClick: () => handleOpenAddExportPayment(lb.partyId, lb, 'local')
                        }
                      ]
                    : []),
                  {
                    id: 'move',
                    label: 'Move Bill To Another Order',
                    onClick: () => setBillToMove(lb)
                  },
                  {
                    id: 'cancel',
                    label: 'Mark Delivery as Cancelled',
                    tone: 'warning' as const,
                    onClick: () => {
                      setCancelBillReasonInput('Delivery Deleted by User - Delivered by Mistake');
                      setBillToCancel(lb);
                    }
                  }
                ]
              : [])
          ];
          const mobileLbExtraNode = !isSyntheticLocalBill ? (
            <div className="space-y-3">
              <LocalBillSummaryBox
                currency={settings.currency}
                summary={lbSummary}
                totalPlusAmount={lb.totalPlusAmount}
                totalMinusAmount={lb.totalMinusAmount}
                advanceRows={lb.advanceRows}
                advanceBalanceBefore={lb.advanceBalanceBefore}
                advanceBalanceAfter={lb.advanceBalanceAfter}
                advanceNote={lb.advanceNote}
                expenseNote={lb.expenseNote}
                cashExpenseNote={lb.cashExpenseNote}
                isCancelled={isCancelled}
                onSaveAdjustments={async payload => {
                  const updated = await updateLocalBillSummaryAdjustments(lb.id, payload);
                  setSelectedLocalBillDetail(updated);
                }}
              />
              {(lb.advanceLedgerCutAmount || 0) > 0 && (
                <div className="rounded-xl border-2 border-purple-200 bg-purple-50 px-3 py-2 text-xs font-black text-purple-900 space-y-0.5">
                  <div>
                    Advance Ledger Cut ({lb.advanceLedgerPartyName || lb.companyName}):{' '}
                    <span className="text-rose-700">- {formatCurrency(lb.advanceLedgerCutAmount || 0, settings.currency)}</span>
                  </div>
                  <div>
                    Payable:{' '}
                    {formatCurrency(lb.payableNowAmount ?? (lb.billAmount - (lb.advanceLedgerCutAmount || 0)), settings.currency)}
                  </div>
                </div>
              )}
            </div>
          ) : null;
          const lbDir = getExportBillHighAimsSpec(lb);
          return (
            <>
            {/* MOBILE ONLY (<= 768px): Dedicated Mobile App Local Bill Detail View */}
            <div className="erp-mobile-only fixed inset-0 z-[78] bg-white flex flex-col overflow-hidden">
              <MobileBillDetailView
                billKey={`local_${lb.id}`}
                billNo={lb.billNo}
                dateTimeLabel={formatKhataDateTime(lb.date, lb.createdAt)}
                statusLabel={isCancelled ? 'DELIVERY CANCELLED' : lb.status === 'paid' ? 'PAID' : 'UNPAID'}
                statusTone={isCancelled ? 'cancelled' : lb.status === 'paid' ? 'paid' : 'unpaid'}
                orderNo={lb.orderNo}
                sellerName={sellerName}
                sellerPhone={settings.phone || undefined}
                sellerAddress={sellerAddress || undefined}
                customerName={lb.companyName || 'Unassigned'}
                customerPhone={lbParty?.phone || undefined}
                customerAddress={lbParty?.address || undefined}
                onSaveAddress={
                  lbParty
                    ? nextAddr => {
                        updateParty(lbParty.id, { address: nextAddr });
                        showToast('Customer address updated');
                      }
                    : undefined
                }
                items={mobileLbItems}
                adjustments={lbSplit.adjustments}
                glovesAmount={lbSplit.glovesAmount}
                totalExpensePlus={lbSplit.totalExpensePlus}
                totalFreightPlus={lbSplit.totalFreightPlus}
                totalOtherPlus={lbSplit.totalOtherPlus}
                totalAdjustmentsMinus={lbSplit.totalAdjustmentsMinus}
                totalQty={lbSplit.glovesTotalPairs}
                totalAmount={effAmt}
                currency={settings.currency}
                billCategoryLabel={lb.billCategory === 'material_receipt' ? 'Material Receipt' : undefined}
                directionLabel={lbDir.label}
                directionTone={lbDir.direction}
                preserveRawArticle={lb.billCategory === 'material_receipt'}
                attachments={lb.attachments}
                isCancelled={isCancelled}
                cancelDateLabel={lb.cancelledAt ? formatDDMMYYYY(lb.cancelledAt.slice(0, 10)) : undefined}
                cancelReason={lb.cancelReason}
                originalAmount={lb.originalBillAmount}
                originalQty={lb.originalTotalPairs}
                moveHistoryLabels={(lb.moveHistory || []).map(
                  mh =>
                    `Bill Moved From ${mh.fromCustomerName} to ${mh.toCustomerName} on ${formatDDMMYYYY(mh.movedAt.slice(0, 10))}${mh.reason ? ` (${mh.reason})` : ''}`
                )}
                detailsNote={lb.description}
                paidAmount={paid}
                remainingAmount={due}
                extraSummaryNode={mobileLbExtraNode}
                onBack={() => setSelectedLocalBillDetail(null)}
                onPdf={() => {
                  downloadExportBillPdf({ bill: lb, party: lbParty, settings });
                  showToast(`Opened Bill ${lb.billNo} PDF`);
                }}
                onPreview={() => {
                  downloadExportBillPdf({ bill: lb, party: lbParty, settings });
                  showToast(`Opened Bill ${lb.billNo} PDF`);
                }}
                onShare={() => handleSendBillWhatsApp(lb)}
                onEdit={
                  !isCancelled
                    ? () => {
                        setSelectedLocalBillDetail(null);
                        if (lb.isPaperBill) {
                          setEditingLocalPaperBill(lb);
                          setIsLocalPaperBillModalOpen(true);
                        } else {
                          handleOpenEditExportBill(lb);
                        }
                      }
                    : undefined
                }
                onDelete={canDeleteRecords ? () => setBillToDelete(lb) : undefined}
                moreActions={mobileLbMoreActions}
              />
            </div>

            {/* DESKTOP / LAPTOP UNCHANGED (>= 769px) */}
            <div
              onClick={e => {
                if (e.target === e.currentTarget) setSelectedLocalBillDetail(null);
              }}
              className="erp-desktop-only fixed inset-0 z-[78] flex items-center justify-center p-2 sm:p-4 bg-slate-900/50 backdrop-blur-xs overflow-y-auto"
            >
              <div
                onClick={e => e.stopPropagation()}
                className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl overflow-hidden my-auto max-h-[94vh] flex flex-col border border-slate-200"
              >
                <div className={`px-6 py-4 text-white flex items-center justify-between shrink-0 ${isCancelled ? 'bg-rose-700' : 'bg-blue-600'}`}>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-black text-base">
                        Local Bill — <span className={isCancelled ? 'line-through' : ''}>{lb.billNo}</span>
                      </h3>
                      {isCancelled && (
                        <span className="rounded bg-rose-950/60 border border-rose-200 px-2 py-0.5 text-[10px] font-black uppercase text-white">
                          DELIVERY CANCELLED
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-blue-100">
                      {lb.companyName} &bull; {formatDDMMYYYY(lb.date)}
                      {lb.orderNo ? ` • Order #${lb.orderNo}` : ''}
                    </p>
                  </div>
                  <button type="button" onClick={() => setSelectedLocalBillDetail(null)} className="p-1 hover:bg-white/20 rounded-lg cursor-pointer">
                    <X className="w-5 h-5" />
                  </button>
                </div>
                {isCancelled && (
                  <div className="px-6 py-3.5 bg-rose-50 border-b-2 border-rose-300 text-xs text-rose-950 space-y-1.5 shrink-0">
                    <div className="font-black uppercase flex items-center gap-1.5 text-rose-700 text-sm">
                      <Ban className="w-4 h-4 shrink-0" />
                      <span>DELIVERY CANCELLED - GOODS NOT DELIVERED</span>
                    </div>
                    <p className="font-bold text-rose-900">
                      Goods for this bill were not delivered. Delivery was deleted and this amount is excluded from totals.
                    </p>
                    <div className="text-[11px] text-rose-700 flex flex-wrap gap-x-4 gap-y-1">
                      {lb.cancelledAt && <span>Cancel Date: <strong>{formatDDMMYYYY(lb.cancelledAt.slice(0, 10))}</strong></span>}
                      <span>Reason: <strong>{lb.cancelReason || 'Delivery Deleted by User - Delivered by Mistake'}</strong></span>
                    </div>
                  </div>
                )}
                {lb.moveHistory && lb.moveHistory.length > 0 && (
                  <div className="px-6 py-2.5 bg-indigo-50 border-b border-indigo-200 text-[11px] text-indigo-900 space-y-1 shrink-0">
                    {lb.moveHistory.map((mh, idx) => (
                      <div key={idx} className="font-bold flex items-center gap-1.5">
                        <ArrowRightLeft className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                        <span>
                          Bill Moved From <strong>{mh.fromCustomerName}</strong> to <strong>{mh.toCustomerName}</strong> on{' '}
                          {formatDDMMYYYY(mh.movedAt.slice(0, 10))}
                          {mh.reason ? ` (${mh.reason})` : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
                <div className="p-3.5 sm:p-6 space-y-4 text-xs overflow-y-auto flex-1">
                  <div className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 space-y-1">
                    <div className="text-[11px] font-black uppercase tracking-tight text-slate-900">{sellerName}</div>
                    {sellerAddress && <div className="text-[10.5px] text-slate-500">{sellerAddress}</div>}
                    <div className="grid grid-cols-3 items-center gap-2 pt-1.5 border-t border-slate-100">
                      <div className="font-bold text-slate-800 truncate">
                        <span className="text-[10px] font-bold uppercase text-slate-400 mr-1">BILL TO:</span>
                        {lb.companyName || 'Unassigned'}
                      </div>
                      <div className="text-center">
                        <span className={`text-xs sm:text-sm font-black ${lbDir.textClass}`}>{lbDir.label}</span>
                      </div>
                      <div className="text-right font-mono font-black text-slate-800">
                        BILL NO. {stripHashes(lb.billNo)}
                      </div>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2 sm:gap-3 bg-slate-50 p-3 sm:p-3.5 rounded-xl border border-slate-200">
                    <div>
                      <span className="text-[10px] font-bold uppercase text-slate-500 block">Bill Amount</span>
                      <span className={`text-sm sm:text-base font-black font-mono whitespace-nowrap ${isCancelled ? 'text-rose-700' : 'text-slate-900'}`}>
                        {effAmt < 0 ? `-${formatCurrency(Math.abs(effAmt), settings.currency)}` : formatCurrency(effAmt, settings.currency)}
                      </span>
                      {isCancelled && (lb.originalBillAmount || 0) > 0 && (
                        <span className="block text-[10px] line-through text-slate-400">
                          {formatCurrency(lb.originalBillAmount || 0, settings.currency)}
                        </span>
                      )}
                    </div>
                    <div>
                      <span className="text-[10px] font-bold uppercase text-slate-500 block">Paid</span>
                      <span className="text-sm sm:text-base font-black font-mono text-emerald-700 whitespace-nowrap">{formatCurrency(paid, settings.currency)}</span>
                    </div>
                    <div>
                      <span className="text-[10px] font-bold uppercase text-slate-500 block">Balance</span>
                      <span className="text-sm sm:text-base font-black font-mono text-rose-600 whitespace-nowrap">{formatCurrency(due, settings.currency)}</span>
                    </div>
                  </div>
                  {(lbSplit.glovesItems.length > 0 || !lbSplit.hasAnyAdjustments) && lb.items && lb.items.length > 0 && (
                    <DragScrollDiv className="w-full rounded-xl border border-slate-200 overflow-x-auto touch-pan-x">
                      <table className={`w-full ${hasPaperColumns ? 'min-w-[660px]' : 'min-w-[540px]'} sm:min-w-full text-left text-xs border-collapse`}>
                        <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-600">
                          <tr>
                            <th className="py-2 px-3 w-10 text-center whitespace-nowrap">#</th>
                            {hasMinusItems && <th className="py-2 px-3 w-20 whitespace-nowrap">Type</th>}
                            <th className="py-2 px-3 min-w-[150px]">{hasPaperColumns ? 'Product Description' : 'Item / Article'}</th>
                            <th className="py-2 px-3 whitespace-nowrap">{hasPaperColumns ? 'Unit' : 'Size'}</th>
                            <th className="py-2 px-3 text-right whitespace-nowrap">Qty</th>
                            <th className="py-2 px-3 text-right whitespace-nowrap">Rate</th>
                            {hasPaperColumns && <th className="py-2 px-3 text-right whitespace-nowrap">Gross</th>}
                            {hasPaperColumns && <th className="py-2 px-3 text-right whitespace-nowrap">Disc</th>}
                            <th className="py-2 px-3 text-right whitespace-nowrap">{hasPaperColumns ? 'Total' : 'Amount'}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {lbSplit.glovesItems.map((it, i) => {
                            const isMinusIt = it.rowType === 'minus';
                            return (
                              <tr
                                key={it.id || i}
                                className={
                                  isCancelled
                                    ? 'opacity-60 line-through'
                                    : isMinusIt
                                      ? 'bg-rose-50/80'
                                      : hasMinusItems
                                        ? 'bg-emerald-50/40'
                                        : ''
                                }
                              >
                                <td className="py-2 px-3 text-center font-mono text-slate-500 whitespace-nowrap">{i + 1}</td>
                                {hasMinusItems && (
                                  <td className="py-2 px-3 whitespace-nowrap">
                                    <span
                                      className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-black uppercase border ${
                                        isMinusIt
                                          ? 'bg-rose-100 text-rose-800 border-rose-300'
                                          : 'bg-emerald-100 text-emerald-800 border-emerald-300'
                                      }`}
                                    >
                                      {isMinusIt ? 'MINUS -' : 'PLUS +'}
                                    </span>
                                  </td>
                                )}
                                <td className="py-2 px-3 font-bold text-slate-900">
                                  {lb.billCategory === 'material_receipt' ? it.article : formatGloveItemName(it.article)}
                                </td>
                                <td className="py-2 px-3 font-mono text-slate-600 whitespace-nowrap">{it.unit || it.size || 'Standard'}</td>
                                <td className="py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap">{Number(it.qty).toLocaleString()}</td>
                                <td className="py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap">{formatCurrency(Number(it.rate) || 0, settings.currency)}</td>
                                {hasPaperColumns && (
                                  <td className="py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                                    {formatCurrency(Number(it.grossTotal ?? (Number(it.qty) * Number(it.rate))) || 0, settings.currency)}
                                  </td>
                                )}
                                {hasPaperColumns && (
                                  <td className="py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                                    {(Number(it.discount) || 0) > 0 ? formatCurrency(Number(it.discount), settings.currency) : '-'}
                                  </td>
                                )}
                                <td className={`py-2 px-3 text-right font-mono tabular-nums font-bold whitespace-nowrap ${isMinusIt ? 'text-rose-700' : 'text-slate-900'}`}>
                                  {isMinusIt
                                    ? `- ${formatCurrency(Number(it.amount) || 0, settings.currency)}`
                                    : formatCurrency(Number(it.amount) || 0, settings.currency)}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                        <tfoot className={`border-t font-black ${isCancelled ? 'bg-rose-50/70 border-rose-200' : 'bg-blue-50/70 border-blue-200'}`}>
                          <tr>
                            <td className="py-2.5 px-3 whitespace-nowrap" colSpan={hasMinusItems ? 4 : 3}>
                              {lbSplit.hasAnyAdjustments ? 'Total Gloves' : 'Total'}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                              {isCancelled ? 0 : lbSplit.glovesTotalPairs.toLocaleString()}
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap" />
                            {hasPaperColumns && <td className="py-2.5 px-3 whitespace-nowrap" />}
                            {hasPaperColumns && <td className="py-2.5 px-3 whitespace-nowrap" />}
                            <td className={`py-2.5 px-3 text-right font-mono tabular-nums text-sm whitespace-nowrap ${isCancelled ? 'text-rose-700' : 'text-blue-700'}`}>
                              {(() => {
                                const gVal = lbSplit.hasAnyAdjustments ? (isCancelled ? 0 : lbSplit.glovesAmount) : effAmt;
                                return gVal < 0 ? `-${formatCurrency(Math.abs(gVal), settings.currency)}` : formatCurrency(gVal, settings.currency);
                              })()}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </DragScrollDiv>
                  )}
                  {lbSplit.hasAnyAdjustments && (
                    <div className="rounded-xl border border-slate-200 overflow-hidden bg-white">
                      <div className="px-4 py-2 bg-slate-100 border-b border-slate-200 text-[10px] font-black uppercase tracking-wider text-slate-700">
                        Additional Adjustments (Expense / Freight / Tax / Discount)
                      </div>
                      <DragScrollDiv className="overflow-x-auto touch-pan-x">
                        <table className="w-full min-w-[540px] sm:min-w-full text-left text-xs border-collapse">
                          <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-600 text-[10px] uppercase">
                            <tr>
                              <th className="py-2 px-3 w-10 text-center">#</th>
                              <th className="py-2 px-3">Type</th>
                              <th className="py-2 px-3">Description</th>
                              <th className="py-2 px-3">Qty / Size</th>
                              <th className="py-2 px-3 text-center">+ / -</th>
                              <th className="py-2 px-3 text-right">Amount</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {lbSplit.adjustments.map((adj, idx) => {
                              const isMinus = adj.sign === 'minus';
                              return (
                                <tr key={adj.id || idx} className={isMinus ? 'bg-rose-50/70' : 'bg-emerald-50/30'}>
                                  <td className="py-2 px-3 text-center font-mono text-slate-500">{idx + 1}</td>
                                  <td className="py-2 px-3">
                                    <span className="px-2 py-0.5 rounded bg-slate-200 text-slate-800 font-black text-[10px] uppercase">
                                      {adj.category}
                                    </span>
                                  </td>
                                  <td className="py-2 px-3 font-bold text-slate-900">{adj.description}</td>
                                  <td className="py-2 px-3 font-mono text-slate-600">
                                    {[adj.qty ? Number(adj.qty).toLocaleString() : '', adj.size || ''].filter(Boolean).join(' • ') || '-'}
                                  </td>
                                  <td className="py-2 px-3 text-center">
                                    <span className={`px-2 py-0.5 rounded text-[10px] font-black uppercase ${isMinus ? 'bg-rose-600 text-white' : 'bg-emerald-600 text-white'}`}>
                                      {isMinus ? '- MINUS' : '+ PLUS'}
                                    </span>
                                  </td>
                                  <td className={`py-2 px-3 text-right font-mono tabular-nums font-black ${isMinus ? 'text-rose-700' : 'text-emerald-700'}`}>
                                    {isMinus ? '-' : '+'} {formatCurrency(Math.abs(Number(adj.amount) || 0), settings.currency)}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </DragScrollDiv>
                      <div className="p-3.5 bg-slate-50 border-t border-slate-200 font-mono text-xs space-y-1 max-w-sm ml-auto">
                        <div className="flex justify-between font-bold text-slate-700">
                          <span>Total Gloves Amount</span>
                          <span className="tabular-nums text-slate-900">{formatCurrency(lbSplit.glovesAmount, settings.currency)}</span>
                        </div>
                        <div className="flex justify-between font-bold text-emerald-700">
                          <span>+ Total Expenses</span>
                          <span className="tabular-nums">+ {formatCurrency(lbSplit.totalExpensePlus, settings.currency)}</span>
                        </div>
                        <div className="flex justify-between font-bold text-emerald-700">
                          <span>+ Total Freight</span>
                          <span className="tabular-nums">+ {formatCurrency(lbSplit.totalFreightPlus, settings.currency)}</span>
                        </div>
                        {lbSplit.totalOtherPlus > 0 && (
                          <div className="flex justify-between font-bold text-emerald-700">
                            <span>+ Total Tax / Other</span>
                            <span className="tabular-nums">+ {formatCurrency(lbSplit.totalOtherPlus, settings.currency)}</span>
                          </div>
                        )}
                        <div className="flex justify-between font-bold text-rose-700">
                          <span>- Total Minus</span>
                          <span className="tabular-nums">- {formatCurrency(lbSplit.totalAdjustmentsMinus, settings.currency)}</span>
                        </div>
                        <div className="flex justify-between pt-1.5 border-t border-slate-300 text-sm font-black text-blue-700">
                          <span>= TOTAL BALANCE</span>
                          <span className="tabular-nums">{formatCurrency(effAmt, settings.currency)}</span>
                        </div>
                      </div>
                    </div>
                  )}
                  {!isSyntheticLocalBill && (
                    <LocalBillSummaryBox
                      currency={settings.currency}
                      summary={lbSummary}
                      totalPlusAmount={lb.totalPlusAmount}
                      totalMinusAmount={lb.totalMinusAmount}
                      advanceRows={lb.advanceRows}
                      advanceBalanceBefore={lb.advanceBalanceBefore}
                      advanceBalanceAfter={lb.advanceBalanceAfter}
                      advanceNote={lb.advanceNote}
                      expenseNote={lb.expenseNote}
                      cashExpenseNote={lb.cashExpenseNote}
                      isCancelled={isCancelled}
                      onSaveAdjustments={async payload => {
                        const updated = await updateLocalBillSummaryAdjustments(lb.id, payload);
                        setSelectedLocalBillDetail(updated);
                      }}
                    />
                  )}
                  {(lb.advanceLedgerCutAmount || 0) > 0 && (
                    <div className="rounded-xl border-2 border-purple-200 bg-purple-50 px-4 py-2.5 text-xs font-black text-purple-900 flex flex-wrap items-center justify-between gap-2">
                      <span>
                        Advance Ledger Cut ({lb.advanceLedgerPartyName || lb.companyName}):{' '}
                        <span className="text-rose-700">- {formatCurrency(lb.advanceLedgerCutAmount || 0, settings.currency)}</span>
                      </span>
                      <span>
                        Bill {formatCurrency(lb.billAmount, settings.currency)} - Advance Cut{' '}
                        {formatCurrency(lb.advanceLedgerCutAmount || 0, settings.currency)} = Payable{' '}
                        {formatCurrency(lb.payableNowAmount ?? (lb.billAmount - (lb.advanceLedgerCutAmount || 0)), settings.currency)}
                      </span>
                    </div>
                  )}
                  {lb.description && (
                    <p className="text-slate-600">
                      <strong>Details:</strong>{' '}
                      {lb.billCategory === 'material_receipt' ? lb.description : formatGloveItemName(lb.description)}
                    </p>
                  )}
                  <BillAttachmentsViewer attachments={lb.attachments} />
                </div>
                <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => triggerPrintBill(lb)}
                      title="Print"
                      aria-label="Print"
                      className="inline-flex items-center justify-center w-8 h-8 rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <Printer className="w-4 h-4" />
                    </button>
                    {!isCancelled && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedLocalBillDetail(null);
                            if (lb.isPaperBill) {
                              setEditingLocalPaperBill(lb);
                              setIsLocalPaperBillModalOpen(true);
                            } else {
                              handleOpenEditExportBill(lb);
                            }
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-blue-200 bg-blue-50 text-xs font-bold text-blue-700 hover:bg-blue-100 cursor-pointer"
                        >
                          <Edit className="w-3.5 h-3.5" />
                          <span>Edit</span>
                        </button>
                        {!isSyntheticLocalBill && (
                          <>
                            <button
                              type="button"
                              onClick={() => setBillToMove(lb)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-indigo-200 bg-indigo-50 text-xs font-bold text-indigo-700 hover:bg-indigo-100 cursor-pointer"
                            >
                              <ArrowRightLeft className="w-3.5 h-3.5" />
                              <span>Move Bill To Another Order</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setCancelBillReasonInput('Delivery Deleted by User - Delivered by Mistake');
                                setBillToCancel(lb);
                              }}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-amber-300 bg-amber-50 text-xs font-bold text-amber-800 hover:bg-amber-100 cursor-pointer"
                            >
                              <Ban className="w-3.5 h-3.5" />
                              <span>Mark Delivery as Cancelled</span>
                            </button>
                          </>
                        )}
                      </>
                    )}
                    {canDeleteRecords && (
                      <button
                        type="button"
                        onClick={() => setBillToDelete(lb)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-rose-200 bg-rose-50 text-xs font-bold text-rose-700 hover:bg-rose-100 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete</span>
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {!isCancelled && lb.status !== 'paid' && (
                      <button
                        type="button"
                        onClick={() => handleOpenAddExportPayment(lb.partyId, lb, 'local')}
                        className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                      >
                        <ArrowDownLeft className="w-3.5 h-3.5" />
                        <span>Add Payment</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setSelectedLocalBillDetail(null)}
                      className="px-4 py-1.5 rounded-xl text-xs font-bold bg-slate-200 hover:bg-slate-300 text-slate-800 cursor-pointer"
                    >
                      Close
                    </button>
                  </div>
                </div>
              </div>
            </div>
            </>
          );
        })()}

        <CreateLocalPaperBillModal
          isOpen={isLocalPaperBillModalOpen}
          onClose={() => {
            setIsLocalPaperBillModalOpen(false);
            setEditingLocalPaperBill(null);
          }}
          party={selectedLocalParty}
          localParties={localParties}
          partyTransactions={partyTransactions}
          defaultBillNo={getNextLocalBillNo()}
          editingBill={editingLocalPaperBill}
          currency={settings.currency}
          onSave={async payload => {
            if (payload.editingBillId) {
              const updated = await updateExportBill(payload.editingBillId, {
                partyId: payload.partyId,
                companyName: payload.companyName,
                billNo: payload.billNo,
                date: payload.date,
                entryMode: 'manual',
                entryType: payload.entryType,
                billCategory: payload.billCategory,
                attachments: payload.attachments,
                ledgerScope: 'local',
                isPaperBill: true,
                items: payload.items,
                totalPairs: payload.totalPairs,
                totalPlusAmount: payload.totalPlusAmount,
                totalMinusAmount: payload.totalMinusAmount,
                subTotal: payload.subTotal,
                othersAmount: payload.othersAmount,
                specialDiscount: payload.specialDiscount,
                advanceAmount: payload.advanceAmount,
                advanceRows: payload.advanceRows,
                advanceBalanceBefore: payload.advanceBalanceBefore,
                advanceBalanceAfter: payload.advanceBalanceAfter,
                advanceNote: payload.advanceNote,
                expenseAmount: payload.expenseAmount,
                expenseNote: payload.expenseNote,
                cashExpenseAmount: payload.cashExpenseAmount,
                cashExpenseNote: payload.cashExpenseNote,
                preBalanceSnapshot: payload.preBalanceSnapshot,
                finalTotalAmount: payload.finalTotalAmount,
                paidAmount: payload.paidAmount,
                billAmount: payload.billAmount,
                description: payload.description
              });
              if (selectedLocalBillDetail?.id === payload.editingBillId) {
                setSelectedLocalBillDetail(updated);
              }
            } else {
              await addExportBill({
                partyId: payload.partyId,
                companyName: payload.companyName,
                billNo: payload.billNo,
                date: payload.date,
                entryMode: 'manual',
                entryType: payload.entryType,
                entryKind: 'bill',
                billCategory: payload.billCategory,
                attachments: payload.attachments,
                ledgerScope: 'local',
                isPaperBill: true,
                items: payload.items,
                totalPairs: payload.totalPairs,
                totalPlusAmount: payload.totalPlusAmount,
                totalMinusAmount: payload.totalMinusAmount,
                subTotal: payload.subTotal,
                othersAmount: payload.othersAmount,
                specialDiscount: payload.specialDiscount,
                advanceAmount: payload.advanceAmount,
                advanceRows: payload.advanceRows,
                advanceBalanceBefore: payload.advanceBalanceBefore,
                advanceBalanceAfter: payload.advanceBalanceAfter,
                advanceNote: payload.advanceNote,
                expenseAmount: payload.expenseAmount,
                expenseNote: payload.expenseNote,
                cashExpenseAmount: payload.cashExpenseAmount,
                cashExpenseNote: payload.cashExpenseNote,
                preBalanceSnapshot: payload.preBalanceSnapshot,
                finalTotalAmount: payload.finalTotalAmount,
                paidAmount: payload.paidAmount,
                billAmount: payload.billAmount,
                description: payload.description,
                advanceLedgerAdjustment: payload.advanceLedgerAdjustment
              });
            }
          }}
        />

        {/* =====================================================================
            ADD / EDIT LOCAL PARTY MODAL
            ===================================================================== */}
        {isAddOpen && (
          <div
            onClick={e => {
              if (e.target === e.currentTarget) setIsAddOpen(false);
            }}
            className="fixed inset-0 z-[75] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto"
          >
            <div
              onClick={e => e.stopPropagation()}
              className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden animate-in fade-in zoom-in-95 duration-150 my-auto max-h-[92vh] flex flex-col"
            >
              <div className="px-6 py-4 bg-blue-600 text-white flex items-center justify-between shrink-0">
                <h3 className="font-bold text-lg">{editingParty ? 'Edit Local Party' : 'Add New Local Party'}</h3>
                <button
                  onClick={() => setIsAddOpen(false)}
                  className="p-1 text-white hover:bg-white/20 rounded-lg cursor-pointer"
                  title="Close / Back (Esc)"
                  aria-label="Close / Back"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSubmitLocal} className="p-6 space-y-4 overflow-y-auto flex-1">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-bold text-slate-700">Party / Business Name *</label>
                    {!editingParty && localPartyEntryMode === 'create_new' && (
                      <button
                        type="button"
                        onClick={() => {
                          setLocalPartyEntryMode('select');
                          setName('');
                          setPhone('');
                          setAddress('');
                          setOpeningBalance('');
                          setLocalSelectedExistingPartyId(null);
                          setLocalSelectedOption(null);
                          setLocalForceCreateAnyway(false);
                        }}
                        className="text-[11px] font-bold text-blue-600 hover:underline cursor-pointer"
                      >
                        ← Select Existing Company
                      </button>
                    )}
                  </div>

                  {!editingParty && localPartyEntryMode === 'select' ? (
                    <>
                      <SearchablePartyDropdown
                        required
                        strictSelectOnly
                        ledgerFilter="local"
                        lockCreateScope={true}
                        defaultCreateScope="local"
                        defaultCreateCategory={localCategoryKey}
                        value={name}
                        placeholder="Search or select Local party A–Z..."
                        onClearSelection={() => {
                          setName('');
                          setPhone('');
                          setAddress('');
                          setOpeningBalance('');
                          setLocalSelectedExistingPartyId(null);
                          setLocalSelectedOption(null);
                        }}
                        onSelectParty={res => {
                          setName(res.name);
                          setLocalSelectedOption(res);
                          setLocalSelectedExistingPartyId(res.partyId || res.party?.id || null);
                          setPhone(res.phone || res.party?.phone || '');
                          setAddress(res.address || res.party?.address || '');
                          setOpeningBalance(
                            res.party?.openingBalance !== undefined && res.party?.openingBalance !== 0
                              ? String(res.party.openingBalance)
                              : ''
                          );
                          if (res.party?.customCategory && res.party.customCategory !== '__all_only__' && customCatById.has(res.party.customCategory)) {
                            setLocalCategoryKey(res.party.customCategory);
                          } else if (res.party?.type === 'supplier' || res.party?.type === 'cutter_maker' || res.party?.type === 'customer') {
                            setType(res.party.type);
                            setLocalCategoryKey(res.party.type);
                          }
                        }}
                        onRequestCreateNew={() => {
                          setLocalPartyEntryMode('create_new');
                          setLocalSelectedExistingPartyId(null);
                          setLocalSelectedOption(null);
                          setName('');
                          setPhone('');
                          setAddress('');
                          setOpeningBalance('');
                          setLocalForceCreateAnyway(false);
                        }}
                      />
                      {localSelectedOption && (
                        <p className="mt-1.5 text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1">
                          Selected: {localSelectedOption.name} — saves directly to existing Ledger
                        </p>
                      )}
                    </>
                  ) : (
                    <>
                      {!editingParty && (
                        <div className="mb-2 px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold text-[11px]">
                          Creating New Company - This will create a new Ledger
                        </div>
                      )}
                      <input
                        type="text"
                        required
                        autoFocus={!editingParty}
                        placeholder={editingParty ? 'e.g. Sialkot Safety Impex' : 'Enter New Company Name'}
                        value={name}
                        onChange={e => {
                          setName(e.target.value);
                          setLocalForceCreateAnyway(false);
                        }}
                        className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 font-semibold"
                      />
                      {!editingParty && addLocalSimilarMatches.length > 0 && !localForceCreateAnyway && (
                        <div className="mt-2 rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-[11px] text-amber-900 space-y-2">
                          <div className="flex items-start gap-2">
                            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                            <span>
                              Similar party already exists: <strong>{addLocalSimilarMatches[0].item.name}</strong>. Did you mean this?
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                const existing = addLocalSimilarMatches[0].item;
                                void runWithLocalPartyLock(async () => {
                                  selectExistingLocalOption({
                                    party: existing.rawParty,
                                    partyId: existing.rawParty?.id,
                                    name: existing.name,
                                    phone: existing.phone,
                                    address: existing.address
                                  });
                                });
                              }}
                              className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold cursor-pointer"
                            >
                              Select Existing ({addLocalSimilarMatches[0].item.name})
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setLocalForceCreateAnyway(true);
                                void runWithLocalPartyLock(async () => {
                                  finalizeCreateNewLocalParty();
                                });
                              }}
                              className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer"
                            >
                              Yes, Create New Anyway
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Phone Number (WhatsApp) {editingParty || localPartyEntryMode === 'create_new' ? '*' : ''}
                  </label>
                  <input
                    type="text"
                    required={Boolean(editingParty) || localPartyEntryMode === 'create_new'}
                    placeholder="0321-1234567"
                    value={phone}
                    onChange={e => setPhone(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300"
                  />
                </div>

                <div>
                  <UnifiedPartyCategoryDropdown
                    label="Party Type / Category"
                    categories={localCategoryOptions}
                    value={localCategoryKey}
                    onChange={key => {
                      setLocalCategoryKey(key);
                      if (!editingParty && key === 'cutter_maker') {
                        setLocalEntityKind('banda');
                      }
                    }}
                    onAddCategory={() => handleOpenAddCustomCategory('local')}
                    onRenameCategory={key => handleOpenRenameCategory('local', key)}
                    onDeleteCategory={key => handleOpenDeleteCategory('local', key)}
                    required={true}
                    placeholder="-- Select Category --"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Account Type</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setLocalEntityKind('party')}
                      className={`py-2 px-3 rounded-xl border text-xs font-black transition cursor-pointer ${
                        localEntityKind === 'party'
                          ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      Party
                    </button>
                    <button
                      type="button"
                      onClick={() => setLocalEntityKind('banda')}
                      className={`py-2 px-3 rounded-xl border text-xs font-black transition cursor-pointer ${
                        localEntityKind === 'banda'
                          ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      Individual
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Address / Location</label>
                  <input
                    type="text"
                    placeholder="Market or area..."
                    value={address}
                    onChange={e => setAddress(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300"
                  />
                </div>

                {!editingParty && (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Opening Balance ({settings.currency})</label>
                    <input
                      type="number"
                      step="any"
                      value={openingBalance}
                      onChange={e => setOpeningBalance(e.target.value)}
                      onFocus={e => e.target.select()}
                      placeholder="Opening Balance"
                      className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300"
                    />
                    <p className="text-[10px] text-slate-400 mt-0.5">Positive = Receivable from party, Negative = Payable to party</p>
                  </div>
                )}

                <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-3">
                  <button
                    type="button"
                    disabled={isSavingLocalParty}
                    onClick={() => setIsAddOpen(false)}
                    className="flex items-center gap-1 px-4 py-2 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer disabled:opacity-50"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    Cancel / Back
                  </button>
                  <button
                    type="submit"
                    disabled={
                      isSavingLocalParty ||
                      (!editingParty && localPartyEntryMode === 'select' ? !localSelectedOption : !name.trim())
                    }
                    className="px-5 py-2 rounded-xl text-sm font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-sm cursor-pointer disabled:opacity-50"
                  >
                    {isSavingLocalParty
                      ? 'Saving...'
                      : editingParty
                        ? 'Save Changes'
                        : localPartyEntryMode === 'select'
                          ? 'Open / Update Ledger'
                          : 'Save New Party'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* =====================================================================
            LOCAL DIRECT CASH / BANK ENTRY MODAL (YOU GAVE / YOU GOT)
            ===================================================================== */}
        {localEntryModalKind && selectedLocalParty && (
          <div
            onClick={e => {
              if (e.target === e.currentTarget && !isSavingLocalEntry) setLocalEntryModalKind(null);
            }}
            className="fixed inset-0 z-[85] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
          >
            <form
              onSubmit={handleSubmitLocalEntry}
              onClick={e => e.stopPropagation()}
              className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden border border-slate-200"
            >
              <div
                className={`px-6 py-4 text-white flex items-center justify-between ${
                  localEntryModalKind === 'you_gave' ? 'bg-[#DC2626]' : 'bg-[#16A34A]'
                }`}
              >
                <h3 className="font-bold text-base">
                  {localEntryModalKind === 'you_gave' ? 'You Gave — Entry' : 'You Got — Entry'}
                </h3>
                <button
                  type="button"
                  disabled={isSavingLocalEntry}
                  onClick={() => setLocalEntryModalKind(null)}
                  className="p-1 hover:bg-white/20 rounded-lg cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="p-6 space-y-4 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 rounded-xl bg-slate-50 border border-slate-200 p-2.5">
                  <label
                    onClick={() => {
                      const targetKind = localEntryModalKind;
                      const partyId = selectedLocalParty.id;
                      setLocalEntryModalKind(null);
                      if (targetKind === 'you_gave') {
                        handleOpenAddExportBill(partyId, false, 'local');
                      } else {
                        handleOpenAddReceiveBill('local', partyId);
                      }
                    }}
                    className="flex items-center gap-2.5 px-3 py-2 rounded-lg border-2 border-slate-200 bg-white text-slate-700 hover:bg-blue-50 hover:border-blue-400 cursor-pointer transition"
                  >
                    <input
                      type="checkbox"
                      checked={false}
                      readOnly
                      className="w-4 h-4 rounded border-slate-300 text-blue-600"
                    />
                    <div>
                      <div className="font-black text-[11px] uppercase tracking-wide">CREATE BILL</div>
                      <div className="text-[10px] font-semibold opacity-75">Open Full Bill Form</div>
                    </div>
                  </label>
                  <label className="flex items-center gap-2.5 px-3 py-2 rounded-lg border-2 border-emerald-600 bg-emerald-50 text-emerald-900 cursor-pointer shadow-2xs">
                    <input
                      type="checkbox"
                      checked={true}
                      readOnly
                      className="w-4 h-4 rounded border-slate-300 text-emerald-600"
                    />
                    <div>
                      <div className="font-black text-[11px] uppercase tracking-wide">RANDOM ENTRY (Sirf Ledger)</div>
                      <div className="text-[10px] font-semibold opacity-75">Only Party Ledger — Never in Bills</div>
                    </div>
                  </label>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Party / Supplier / Bank *</label>
                  <input
                    type="text"
                    disabled
                    value={selectedLocalParty.name}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-100 text-slate-700 font-bold text-sm"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Amount ({settings.currency}) *</label>
                  <input
                    type="number"
                    required
                    autoFocus
                    min={0.01}
                    step="any"
                    value={localEntryAmount}
                    onChange={e => setLocalEntryAmount(e.target.value)}
                    onFocus={e => e.target.select()}
                    placeholder="Enter amount..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-black text-sm"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Details / Description</label>
                  <input
                    type="text"
                    value={localEntryDesc}
                    onChange={e => setLocalEntryDesc(e.target.value)}
                    placeholder="e.g. Payment / Cash / Freight"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Date *</label>
                  <input
                    type="date"
                    required
                    value={localEntryDate}
                    onChange={e => setLocalEntryDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Ref / Bill No. (Optional)</label>
                  <input
                    type="text"
                    value={localEntryBillNo}
                    onChange={e => setLocalEntryBillNo(e.target.value)}
                    placeholder="Optional slip or reference"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-bold text-sm"
                  />
                </div>
              </div>
              <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
                <button
                  type="button"
                  disabled={isSavingLocalEntry}
                  onClick={() => setLocalEntryModalKind(null)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingLocalEntry}
                  className={`px-5 py-2 rounded-xl text-xs font-black cursor-pointer flex items-center gap-1.5 disabled:opacity-50 ${
                    localEntryModalKind === 'you_gave'
                      ? YOU_GAVE_BTN_CLASS
                      : YOU_GOT_BTN_CLASS
                  }`}
                >
                  {isSavingLocalEntry ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                  <span>
                    {isSavingLocalEntry
                      ? 'Saving...'
                      : localEntryModalKind === 'you_gave'
                        ? 'Save You Gave Entry'
                        : 'Save You Got Entry'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        )}

        {/* MARK AS NOT DELIVERED / CANCEL BILL CONFIRMATION MODAL */}
        {billToCancel && (
          <div
            onClick={e => {
              if (e.target === e.currentTarget && !isCancellingBill) setBillToCancel(null);
            }}
            className="fixed inset-0 z-[92] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
          >
            <div
              onClick={e => e.stopPropagation()}
              className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden border border-rose-200 animate-in fade-in zoom-in-95 duration-150"
            >
              <div className="px-6 py-4 bg-rose-600 text-white flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Ban className="w-5 h-5" />
                  <h3 className="font-black text-base">Mark Delivery as Cancelled</h3>
                </div>
                <button
                  type="button"
                  disabled={isCancellingBill}
                  onClick={() => setBillToCancel(null)}
                  className="p-1 hover:bg-white/20 rounded-lg cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="p-6 space-y-4 text-xs">
                <p className="text-sm font-black text-slate-900">
                  Cancel delivery for this bill (goods not delivered)?
                </p>
                <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-rose-900 space-y-1">
                  <div>
                    Bill No: <strong className="font-mono">{billToCancel.billNo}</strong> &bull; Party:{' '}
                    <strong>{billToCancel.companyName || 'Unassigned'}</strong>
                  </div>
                  <div>
                    Amount: <strong className="font-mono">{formatCurrency(billToCancel.billAmount, settings.currency)}</strong>{' '}
                    ({(Number(billToCancel.totalPairs) || 0).toLocaleString()} Pairs) &rarr; Effective <strong>Rs. 0</strong>
                  </div>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Cancel Reason (Optional)</label>
                  <input
                    type="text"
                    value={cancelBillReasonInput}
                    onChange={e => setCancelBillReasonInput(e.target.value)}
                    placeholder="Delivery Deleted by User - Delivered by Mistake"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                </div>
              </div>
              <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
                <button
                  type="button"
                  disabled={isCancellingBill}
                  onClick={() => setBillToCancel(null)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 cursor-pointer"
                >
                  No
                </button>
                <button
                  type="button"
                  disabled={isCancellingBill}
                  onClick={handleConfirmCancelBill}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl text-xs font-black bg-rose-600 hover:bg-rose-700 text-white cursor-pointer disabled:opacity-50"
                >
                  {isCancellingBill ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Ban className="w-3.5 h-3.5" />}
                  <span>{isCancellingBill ? 'Cancelling...' : 'Yes, Cancel Delivery'}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* MOVE BILL TO ANOTHER ORDER MODAL */}
        <MoveBillToOrderModal
          isOpen={Boolean(billToMove)}
          bill={billToMove}
          onClose={() => setBillToMove(null)}
          onMoved={updated => {
            if (selectedBillDetail?.id === updated.id) setSelectedBillDetail(updated);
            if (selectedLocalBillDetail?.id === updated.id) setSelectedLocalBillDetail(updated);
            if (previewBill?.id === updated.id) setPreviewBill(updated);
          }}
        />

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
                    const target = categoryActionMenu;
                    setCategoryActionMenu(null);
                    handleOpenRenameCategory(target.scope, target.key);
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
                    const target = categoryActionMenu;
                    setCategoryActionMenu(null);
                    handleOpenDeleteCategory(target.scope, target.key);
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
                  onClick={e => {
                    e.stopPropagation();
                    const target = partyActionMenu;
                    setPartyActionMenu(null);
                    setPendingEditParty({ scope: target.scope, party: target.party });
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
                    const target = partyActionMenu;
                    setPartyActionMenu(null);
                    setPartyToDelete(target.party);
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

        <AdminDeleteCodeModal
          isOpen={Boolean(partyToDelete)}
          title="Delete Party?"
          itemLabel={partyToDelete ? `${partyToDelete.name} (${partyToDelete.type.replace('_', ' ')})` : ''}
          description="All linked party ledger transactions will be archived safely in Recycle Bin and can be restored anytime."
          confirmButtonLabel="Delete Party"
          onClose={() => setPartyToDelete(null)}
          onConfirm={handleConfirmDeleteParty}
        />

        <AdminDeleteCodeModal
          isOpen={Boolean(pendingEditParty)}
          mode="edit"
          skipConfirmStep
          title="Admin Code Required to Edit Party"
          itemLabel={
            pendingEditParty
              ? `${pendingEditParty.party.name} (${pendingEditParty.scope === 'local' ? 'Local' : 'Export'})`
              : ''
          }
          description="Enter Admin Code to open and edit this party's details."
          confirmButtonLabel="Verify & Edit"
          wrongKeyMessage="Wrong Admin Code. Edit cancelled."
          onClose={() => setPendingEditParty(null)}
          onConfirm={() => {
            if (!pendingEditParty) return;
            const target = pendingEditParty;
            setPendingEditParty(null);
            if (target.scope === 'local') {
              handleOpenEditLocal(target.party);
            } else {
              handleOpenPartySettings(target.party);
            }
          }}
        />

        <AdminDeleteCodeModal
          isOpen={Boolean(billToDelete)}
          title="Delete Bill?"
          itemLabel={billToDelete ? `${billToDelete.billNo} — ${billToDelete.companyName || 'Unassigned'} (${formatCurrency(billToDelete.billAmount, settings.currency)})` : ''}
          description="Are you sure you want to delete this bill? Party balance and stock records will be recalculated automatically."
          confirmButtonLabel="Delete Bill"
          onClose={() => setBillToDelete(null)}
          onConfirm={handleConfirmDeleteExportBill}
        />

        <AdminDeleteCodeModal
          isOpen={Boolean(receiveBillToDelete)}
          title="Delete Receive Bill?"
          itemLabel={receiveBillToDelete ? `${receiveBillToDelete.billNo} — ${receiveBillToDelete.partyName || 'Unassigned'} (${formatCurrency(receiveBillToDelete.amount, settings.currency)})` : ''}
          description="Are you sure you want to delete this receive bill? Party balance will be recalculated automatically."
          confirmButtonLabel="Delete Receive Bill"
          onClose={() => setReceiveBillToDelete(null)}
          onConfirm={async () => {
            if (!receiveBillToDelete) return;
            await deleteReceiveBill(receiveBillToDelete.id);
            if (selectedReceiveBillDetail?.id === receiveBillToDelete.id) {
              setSelectedReceiveBillDetail(null);
            }
            showToast(`Receive Bill ${receiveBillToDelete.billNo} deleted.`);
            setReceiveBillToDelete(null);
          }}
        />

        <AdminDeleteCodeModal
          isOpen={Boolean(txToDelete)}
          title="Delete Ledger Entry?"
          itemLabel={txToDelete ? `${txToDelete.billNo || 'Entry'} — ${formatCurrency(txToDelete.amount, settings.currency)}` : ''}
          description="This ledger entry will be deleted and the party balance will be recalculated automatically."
          confirmButtonLabel="Delete Entry"
          onClose={() => setTxToDelete(null)}
          onConfirm={async () => {
            if (!txToDelete) return;
            await deleteExportTransaction(txToDelete.id);
            setTxToDelete(null);
            setSelectedKhataTx(null);
          }}
        />

        <AdminDeleteCodeModal
          isOpen={isBulkLocalPartyDeleteOpen}
          title="Delete Selected Items?"
          itemLabel={`${selectedLocalPartyIds.length} Local Party(s)`}
          description="Selected local parties and their ledger transactions will be archived safely in Recycle Bin."
          confirmButtonLabel={`Delete Selected (${selectedLocalPartyIds.length})`}
          onClose={() => setIsBulkLocalPartyDeleteOpen(false)}
          onConfirm={async reason => {
            let count = 0;
            for (const id of [...selectedLocalPartyIds]) {
              await deleteParty(id, { reason });
              if (selectedLocalPartyId === id) setSelectedLocalPartyId(null);
              count++;
            }
            setSelectedLocalPartyIds([]);
            setIsBulkLocalPartyDeleteOpen(false);
            showToast(`${count} Items Deleted Successfully`);
          }}
        />

        <AdminDeleteCodeModal
          isOpen={isBulkExportPartyDeleteOpen}
          title="Delete Selected Items?"
          itemLabel={`${selectedExportPartyIds.length} Export Party(s)`}
          description="Selected export parties and their ledger transactions will be archived safely in Recycle Bin."
          confirmButtonLabel={`Delete Selected (${selectedExportPartyIds.length})`}
          onClose={() => setIsBulkExportPartyDeleteOpen(false)}
          onConfirm={async reason => {
            let count = 0;
            for (const id of [...selectedExportPartyIds]) {
              await deleteParty(id, { reason });
              if (selectedExportPartyId === id) setSelectedExportPartyId(null);
              count++;
            }
            setSelectedExportPartyIds([]);
            setIsBulkExportPartyDeleteOpen(false);
            showToast(`${count} Items Deleted Successfully`);
          }}
        />

        <AdminDeleteCodeModal
          isOpen={isBulkLocalBillDeleteOpen}
          title="Delete Selected Items?"
          itemLabel={`${selectedLocalBillIds.length} Local Bill(s)`}
          description="Selected local bills will be deleted and party balances recalculated."
          confirmButtonLabel={`Delete Selected (${selectedLocalBillIds.length})`}
          onClose={() => setIsBulkLocalBillDeleteOpen(false)}
          onConfirm={async () => {
            let count = 0;
            for (const id of [...selectedLocalBillIds]) {
              if (syntheticTxByBillId.has(id)) {
                await deleteExportTransaction(id);
              } else {
                await deleteExportBill(id);
              }
              if (selectedLocalBillDetail?.id === id) setSelectedLocalBillDetail(null);
              if (previewBill?.id === id) setPreviewBill(null);
              count++;
            }
            setSelectedLocalBillIds([]);
            setIsBulkLocalBillDeleteOpen(false);
            showToast(`${count} Items Deleted Successfully`);
          }}
        />

        <AdminDeleteCodeModal
          isOpen={isBulkLocalReceiveBillDeleteOpen}
          title="Delete Selected Items?"
          itemLabel={`${selectedLocalReceiveBillIds.length} Local Receive Bill(s)`}
          description="Selected receive bills will be deleted and party balances recalculated."
          confirmButtonLabel={`Delete Selected (${selectedLocalReceiveBillIds.length})`}
          onClose={() => setIsBulkLocalReceiveBillDeleteOpen(false)}
          onConfirm={async () => {
            let count = 0;
            for (const id of [...selectedLocalReceiveBillIds]) {
              await deleteReceiveBill(id);
              if (selectedReceiveBillDetail?.id === id) setSelectedReceiveBillDetail(null);
              count++;
            }
            setSelectedLocalReceiveBillIds([]);
            setIsBulkLocalReceiveBillDeleteOpen(false);
            showToast(`${count} Items Deleted Successfully`);
          }}
        />

        <AdminDeleteCodeModal
          isOpen={isBulkExportBillDeleteOpen}
          title="Delete Selected Items?"
          itemLabel={`${selectedExportBillIds.length} Export Bill(s)`}
          description="Selected export bills will be deleted and party balances recalculated."
          confirmButtonLabel={`Delete Selected (${selectedExportBillIds.length})`}
          onClose={() => setIsBulkExportBillDeleteOpen(false)}
          onConfirm={async () => {
            let count = 0;
            for (const id of [...selectedExportBillIds]) {
              if (syntheticTxByBillId.has(id)) {
                await deleteExportTransaction(id);
              } else {
                await deleteExportBill(id);
              }
              if (selectedBillDetail?.id === id) setSelectedBillDetail(null);
              if (previewBill?.id === id) setPreviewBill(null);
              count++;
            }
            setSelectedExportBillIds([]);
            setIsBulkExportBillDeleteOpen(false);
            showToast(`${count} Items Deleted Successfully`);
          }}
        />

        <AdminDeleteCodeModal
          isOpen={isBulkExportReceiveBillDeleteOpen}
          title="Delete Selected Items?"
          itemLabel={`${selectedExportReceiveBillIds.length} Export Receive Bill(s)`}
          description="Selected export receive bills will be deleted and party balances recalculated."
          confirmButtonLabel={`Delete Selected (${selectedExportReceiveBillIds.length})`}
          onClose={() => setIsBulkExportReceiveBillDeleteOpen(false)}
          onConfirm={async () => {
            let count = 0;
            for (const id of [...selectedExportReceiveBillIds]) {
              await deleteReceiveBill(id);
              if (selectedReceiveBillDetail?.id === id) setSelectedReceiveBillDetail(null);
              count++;
            }
            setSelectedExportReceiveBillIds([]);
            setIsBulkExportReceiveBillDeleteOpen(false);
            showToast(`${count} Items Deleted Successfully`);
          }}
        />

        <AdminDeleteCodeModal
          isOpen={isBulkLocalLedgerDeleteOpen}
          title="Delete Selected Items?"
          itemLabel={`${selectedLocalLedgerRowIds.length} Local Ledger Entry(s)`}
          description="Selected ledger entries will be deleted and party balances recalculated."
          confirmButtonLabel={`Delete Selected (${selectedLocalLedgerRowIds.length})`}
          onClose={() => setIsBulkLocalLedgerDeleteOpen(false)}
          onConfirm={async () => {
            const targets = selectedLocalLedgerRows.filter(
              r => !r.isOpening && selectedLocalLedgerRowIds.includes(r.id)
            );
            let count = 0;
            for (const row of targets) {
              if (row.linkedBill) {
                await deleteExportBill(row.linkedBill.id);
                if (selectedLocalBillDetail?.id === row.linkedBill.id) setSelectedLocalBillDetail(null);
              } else if (row.isReceiveBill && row.rawTx?.receiveBillId) {
                await deleteReceiveBill(row.rawTx.receiveBillId);
              } else if (row.rawTx) {
                await deleteExportTransaction(row.rawTx.id);
              }
              count++;
            }
            setSelectedLocalLedgerRowIds([]);
            setIsBulkLocalLedgerDeleteOpen(false);
            showToast(`${count} Items Deleted Successfully`);
          }}
        />

        <AdminDeleteCodeModal
          isOpen={isBulkExportLedgerDeleteOpen}
          title="Delete Selected Items?"
          itemLabel={`${selectedExportLedgerRowIds.length} Export Ledger Entry(s)`}
          description="Selected ledger entries will be deleted and party balances recalculated."
          confirmButtonLabel={`Delete Selected (${selectedExportLedgerRowIds.length})`}
          onClose={() => setIsBulkExportLedgerDeleteOpen(false)}
          onConfirm={async () => {
            const targets = selectedExportLedgerRows.filter(
              r => !r.isOpening && selectedExportLedgerRowIds.includes(r.id)
            );
            let count = 0;
            for (const row of targets) {
              if (row.linkedBill) {
                await deleteExportBill(row.linkedBill.id);
                if (selectedBillDetail?.id === row.linkedBill.id) setSelectedBillDetail(null);
              } else if (row.isReceiveBill && row.rawTx?.receiveBillId) {
                await deleteReceiveBill(row.rawTx.receiveBillId);
              } else if (row.rawTx) {
                await deleteExportTransaction(row.rawTx.id);
              }
              count++;
            }
            setSelectedExportLedgerRowIds([]);
            setIsBulkExportLedgerDeleteOpen(false);
            showToast(`${count} Items Deleted Successfully`);
          }}
        />

        {/* Duplicate Confirmation Modal */}
        <DuplicateConfirmModal
          isOpen={Boolean(duplicateConfirm)}
          title={duplicateConfirm?.title}
          message={duplicateConfirm?.message || ''}
          confirmLabel={duplicateConfirm?.title === 'Duplicate Entry?' ? 'Yes, Add Entry' : 'Yes'}
          cancelLabel={duplicateConfirm?.title === 'Duplicate Entry?' ? 'No, Cancel' : 'No'}
          onConfirmYes={() => {
            if (duplicateConfirm) duplicateConfirm.onConfirm();
          }}
          onCancelNo={() => setDuplicateConfirm(null)}
        />

        {/* ALL PDF - PDF Centre Modal */}
        {isAllPdfCentreOpen && (
          <div
            onClick={e => {
              if (e.target === e.currentTarget) setIsAllPdfCentreOpen(false);
            }}
            className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs overflow-y-auto"
          >
            <div
              onClick={e => e.stopPropagation()}
              className="w-full max-w-2xl rounded-2xl border border-blue-200 bg-white shadow-2xl overflow-hidden my-auto"
            >
              <div className="px-6 py-4 bg-blue-50 border-b border-blue-200 flex items-center justify-between">
                <div className="flex items-center gap-2.5 text-blue-950">
                  <Download className="w-5 h-5 text-blue-700" />
                  <div>
                    <h3 className="text-base font-black tracking-tight">ALL PDF - PDF Centre</h3>
                    <p className="text-[11px] font-semibold text-blue-700">
                      White Background &amp; Black Bold Print-Ready PDFs
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsAllPdfCentreOpen(false)}
                  className="p-1.5 rounded-lg text-slate-600 hover:bg-blue-100 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-5 sm:p-6 bg-blue-50/30 space-y-5 text-xs">
                {/* Party & Bill Selectors */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-white p-3.5 rounded-xl border border-blue-100">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Select Party (for Party Ledger PDF)
                    </label>
                    <select
                      value={pdfCenterPartyId}
                      onChange={e => setPdfCenterPartyId(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-900"
                    >
                      <option value="">Select Export Party...</option>
                      {exportParties.map(p => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Select Bill (for Specific Bill PDF)
                    </label>
                    <select
                      value={pdfCenterBillId}
                      onChange={e => setPdfCenterBillId(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-900"
                    >
                      <option value="">Select Export Bill...</option>
                      {unifiedExportBills.map(b => (
                        <option key={b.id} value={b.id}>
                          {b.billNo} — {b.companyName} ({formatCurrency(b.billAmount, settings.currency)})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* 6 White + Black Bold PDF Buttons */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      const targetParty = exportParties.find(p => p.id === pdfCenterPartyId) || selectedExportParty;
                      if (!targetParty) {
                        showToast('Please select a Party first.', 'error');
                        return;
                      }
                      downloadExportPartyKhataPdf({
                        party: targetParty,
                        rows: buildPartyKhataRows(targetParty),
                        settings
                      });
                      showToast(`Opened ${targetParty.name} Ledger PDF`);
                    }}
                    className="flex items-center justify-between gap-2 px-4 py-3.5 rounded-xl bg-white hover:bg-blue-50 text-black font-bold border-2 border-slate-300 hover:border-blue-500 shadow-2xs transition cursor-pointer text-left"
                  >
                    <span>1. Full Party Ledger PDF</span>
                    <FileText className="w-4 h-4 shrink-0 text-black" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const targetBill =
                        unifiedExportBills.find(b => b.id === pdfCenterBillId) || previewBill || selectedBillDetail;
                      if (!targetBill) {
                        showToast('Please select a Bill first.', 'error');
                        return;
                      }
                      const linked = exportParties.find(p => p.id === targetBill.partyId) || null;
                      downloadExportBillPdf({ bill: targetBill, party: linked, settings });
                      showToast(`Opened Bill ${targetBill.billNo} PDF`);
                    }}
                    className="flex items-center justify-between gap-2 px-4 py-3.5 rounded-xl bg-white hover:bg-blue-50 text-black font-bold border-2 border-slate-300 hover:border-blue-500 shadow-2xs transition cursor-pointer text-left"
                  >
                    <span>2. Single Bill PDF</span>
                    <FileText className="w-4 h-4 shrink-0 text-black" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      downloadAllExportBillsPdf({ bills: unifiedExportBills, settings });
                      showToast('Opened All Bills List PDF');
                    }}
                    className="flex items-center justify-between gap-2 px-4 py-3.5 rounded-xl bg-white hover:bg-blue-50 text-black font-bold border-2 border-slate-300 hover:border-blue-500 shadow-2xs transition cursor-pointer text-left"
                  >
                    <span>3. All Bills List PDF</span>
                    <FileText className="w-4 h-4 shrink-0 text-black" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsAllPdfCentreOpen(false);
                      setPdfPromptScope('export');
                    }}
                    className="flex items-center justify-between gap-2 px-4 py-3.5 rounded-xl bg-white hover:bg-blue-50 text-black font-bold border-2 border-slate-300 hover:border-blue-500 shadow-2xs transition cursor-pointer text-left"
                  >
                    <span>4. Party Summary List PDF</span>
                    <FileText className="w-4 h-4 shrink-0 text-black" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const distinct = typeof getDistinctArticles === 'function' ? getDistinctArticles() : [];
                      const stockRows =
                        distinct.length > 0
                          ? distinct.map(d => ({
                              name: d.articleName,
                              category: 'Factory Stock',
                              size: d.sizes && d.sizes.length > 0 ? d.sizes.join(', ') : 'Standard',
                              qty: Number(d.availableStock) || 0,
                              unit: 'Pairs'
                            }))
                          : articleStock.length > 0
                            ? articleStock.map(a => ({
                                name: a.articleName,
                                category: 'Article Stock',
                                size: 'Standard',
                                qty: Number(a.totalAvailable) || 0,
                                unit: 'Pairs'
                              }))
                            : products.map(p => ({
                                name: p.gloveName,
                                category: p.leatherType || 'Gloves',
                                size: p.size || 'Standard',
                                qty: Number(p.currentStock) || 0,
                                unit: 'Pairs'
                              }));
                      downloadExportStockPdf({ items: stockRows, settings });
                      showToast('Opened Stock Summary PDF');
                    }}
                    className="flex items-center justify-between gap-2 px-4 py-3.5 rounded-xl bg-white hover:bg-blue-50 text-black font-bold border-2 border-slate-300 hover:border-blue-500 shadow-2xs transition cursor-pointer text-left"
                  >
                    <span>5. Stock Summary PDF</span>
                    <FileText className="w-4 h-4 shrink-0 text-black" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const exportPartyIds = new Set(exportParties.map(p => p.id));
                      const paymentTxs = partyTransactions.filter(
                        t =>
                          (t.ledgerScope === 'export' || exportPartyIds.has(t.partyId)) &&
                          (t.type === 'credit' || (t.type === 'debit' && t.referenceType !== 'export_bill'))
                      );
                      downloadExportPaymentsPdf({
                        transactions: paymentTxs.length > 0 ? paymentTxs : partyTransactions.filter(t => t.ledgerScope === 'export' || exportPartyIds.has(t.partyId)),
                        parties: exportParties,
                        settings
                      });
                      showToast('Opened Payments Summary PDF');
                    }}
                    className="flex items-center justify-between gap-2 px-4 py-3.5 rounded-xl bg-white hover:bg-blue-50 text-black font-bold border-2 border-slate-300 hover:border-blue-500 shadow-2xs transition cursor-pointer text-left"
                  >
                    <span>6. Payments Summary PDF</span>
                    <FileText className="w-4 h-4 shrink-0 text-black" />
                  </button>
                </div>
              </div>

              <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end">
                <button
                  type="button"
                  onClick={() => setIsAllPdfCentreOpen(false)}
                  className="px-5 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* =====================================================================
          PRINTABLE EXPORT LEDGER / EXPORT BILL SHEET (ONLY VISIBLE IN PRINT)
          ===================================================================== */}
      {printDoc && (
        <div className="hidden print:block p-6 bg-white text-slate-900 text-xs">
          <div className="border-b-2 border-slate-300 pb-3 mb-4 flex items-start justify-between">
            <div>
              <h1 className="text-xl font-black uppercase">
                {getExportSellerName(settings.factoryName)}
              </h1>
              <p className="text-xs text-slate-600">
                {[settings.address, settings.city].filter(Boolean).join(', ')} {settings.phone ? `• ${settings.phone}` : ''}
              </p>
            </div>
            <div className="text-right">
              <div className="font-black uppercase text-base text-blue-700">
                {printDoc.kind === 'ledger'
                  ? printDoc.party.ledgerScope === 'local'
                    ? 'Local Party Ledger Statement'
                    : 'Export Party Ledger Statement'
                  : printDoc.kind === 'receive_bill'
                    ? 'Receive Bill'
                    : 'Bill'}
              </div>
              <div className="text-slate-600">
                {printDoc.kind === 'ledger'
                  ? `Printed: ${formatDDMMYYYY(new Date().toISOString().slice(0, 10))}`
                  : `Bill No. ${printDoc.bill.billNo} • Date: ${formatDDMMYYYY(printDoc.bill.date)}`}
              </div>
            </div>
          </div>

          {printDoc.kind === 'ledger' ? (
            (() => {
              const p = printDoc.party;
              const isLocalScope = p.ledgerScope === 'local';
              const txs = partyTransactions
                .filter(t => t.partyId === p.id)
                .slice()
                .sort((a, b) => toSortableDateTime(a.date, a.createdAt).localeCompare(toSortableDateTime(b.date, b.createdAt)));
              let bal = Number(p.openingBalance) || 0;
              return (
                <div>
                  <div className="mb-4 flex justify-between font-bold">
                    <span>Party: {p.name} ({p.phone || '-'})</span>
                    <span>
                      Current Balance: {formatCurrency(Math.abs(getLiveBal(p)), settings.currency)}{' '}
                      ({getLiveBal(p) >= 0 ? 'You will get' : 'You will give'})
                    </span>
                  </div>
                  <table className="w-full border-collapse border border-slate-300">
                    <thead>
                      <tr className="bg-slate-100">
                        <th className="border border-slate-300 p-2 text-left">Date</th>
                        <th className="border border-slate-300 p-2 text-left">Bill No.</th>
                        <th className="border border-slate-300 p-2 text-left">Entries</th>
                        <th className="border border-slate-300 p-2 text-right">You Gave</th>
                        <th className="border border-slate-300 p-2 text-right">You Got</th>
                        <th className="border border-slate-300 p-2 text-right">Balance</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(p.openingBalance || 0) !== 0 && (
                        <tr>
                          <td className="border border-slate-300 p-2">-</td>
                          <td className="border border-slate-300 p-2">-</td>
                          <td className="border border-slate-300 p-2">Opening Balance</td>
                          <td className="border border-slate-300 p-2 text-right">
                            {(isLocalScope ? p.openingBalance < 0 : p.openingBalance > 0)
                              ? formatCurrency(Math.abs(p.openingBalance), settings.currency)
                              : '-'}
                          </td>
                          <td className="border border-slate-300 p-2 text-right">
                            {(isLocalScope ? p.openingBalance > 0 : p.openingBalance < 0)
                              ? formatCurrency(Math.abs(p.openingBalance), settings.currency)
                              : '-'}
                          </td>
                          <td className="border border-slate-300 p-2 text-right font-bold">{formatCurrency(bal, settings.currency)}</td>
                        </tr>
                      )}
                      {txs.map(t => {
                        const isDebit = t.type === 'debit';
                        bal += isDebit ? t.amount : -t.amount;
                        const col1Amt = isLocalScope ? (!isDebit ? t.amount : 0) : (isDebit ? t.amount : 0);
                        const col2Amt = isLocalScope ? (isDebit ? t.amount : 0) : (!isDebit ? t.amount : 0);
                        return (
                          <tr key={t.id}>
                            <td className="border border-slate-300 p-2">{formatDDMMYYYY(t.date)}</td>
                            <td className="border border-slate-300 p-2">{t.billNo || '-'}</td>
                            <td className="border border-slate-300 p-2">{sanitizeLedgerText(formatGloveItemName(t.description), 'Entry')}</td>
                            <td className="border border-slate-300 p-2 text-right">{col1Amt > 0 ? formatCurrency(col1Amt, settings.currency) : '-'}</td>
                            <td className="border border-slate-300 p-2 text-right">{col2Amt > 0 ? formatCurrency(col2Amt, settings.currency) : '-'}</td>
                            <td className="border border-slate-300 p-2 text-right font-bold">{formatCurrency(bal, settings.currency)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              );
            })()
          ) : printDoc.kind === 'receive_bill' || (printDoc.kind === 'bill' && printDoc.bill.ledgerScope === 'local') ? (() => {
            const isRcv = printDoc.kind === 'receive_bill';
            const b = printDoc.bill;
            const partyName = isRcv ? (b as ReceiveBill).partyName : (b as ExportBill).companyName;
            const billParty = parties.find(p => p.id === b.partyId) || null;
            const isCancelledBill = !isRcv && Boolean((b as ExportBill).isCancelled);
            const items = b.items || [];
            const hasPaperCols = Boolean((!isRcv && (b as ExportBill).isPaperBill) || items.some(it => Boolean(it.unit) || (it.discount || 0) > 0));
            const subTotalVal =
              b.subTotal !== undefined
                ? Number(b.subTotal) || 0
                : items.length > 0
                  ? items.reduce((s, it) => s + (it.rowType === 'minus' ? -(Number(it.amount) || 0) : (Number(it.amount) || 0)), 0)
                  : (isRcv ? Number((b as ReceiveBill).amount) || 0 : Number((b as ExportBill).billAmount) || 0);
            const rcvAdjustmentsList = isRcv ? ((b as ReceiveBill).adjustments || []) : [];
            const summarySubTotalVal = isRcv && rcvAdjustmentsList.length > 0
              ? (Number((b as ReceiveBill).amount) || 0)
              : subTotalVal;
            const summary = computeBillSummaryData({
              mode: isRcv || (b as ExportBill).entryType === 'give' ? 'receive' : 'sale',
              billId: b.id,
              billDate: b.date,
              billCreatedAt: b.createdAt,
              subTotal: summarySubTotalVal,
              othersAmount: b.othersAmount,
              specialDiscount: b.specialDiscount,
              advanceAmount: b.advanceAmount,
              expenseAmount: b.expenseAmount,
              cashExpenseAmount: b.cashExpenseAmount,
              billPaidAmount: b.paidAmount,
              isPaidStatus: b.status === 'paid',
              isCancelled: isCancelledBill,
              party: billParty,
              partyTransactions,
              preBalanceOverride: !isRcv ? (b as ExportBill).preBalanceSnapshot : undefined
            });
            const fmtSignedPrint = (v: number) =>
              v < 0 ? `-${formatCurrency(Math.abs(v), settings.currency)}` : formatCurrency(v, settings.currency);

            const printDir = isRcv
              ? getHighAimsDirectionSpec((b as ReceiveBill).ledgerScope === 'local')
              : getExportBillHighAimsSpec(b as ExportBill);

            return (
              <div className="space-y-4">
                <div className="grid grid-cols-3 items-center gap-2 border border-slate-300 p-3">
                  <div>
                    <div className="text-[10px] font-bold uppercase text-slate-500">Party</div>
                    <div className="font-bold text-sm">{partyName || 'Unassigned'}</div>
                    {billParty?.phone && <div>{billParty.phone}</div>}
                    {billParty?.address && <div>{billParty.address}</div>}
                  </div>
                  <div className="text-center">
                    <span className={`text-xs font-black ${printDir.textClass}`}>{printDir.label}</span>
                  </div>
                  <div className="text-right">
                    <div><strong>Bill No.:</strong> {b.billNo}</div>
                    <div><strong>Date:</strong> {formatDDMMYYYY(b.date)}</div>
                    {b.orderNo && <div><strong>Order No.:</strong> {b.orderNo}</div>}
                  </div>
                </div>
                <table className="w-full border-collapse border border-slate-300">
                  <thead>
                    <tr className="bg-slate-100">
                      <th className="border border-slate-300 p-2 text-center">#</th>
                      <th className="border border-slate-300 p-2 text-left">{hasPaperCols ? 'Product Description' : 'Article'}</th>
                      <th className="border border-slate-300 p-2 text-right">{hasPaperCols ? 'Qty & Unit' : 'Qty'}</th>
                      <th className="border border-slate-300 p-2 text-right">Rate</th>
                      {hasPaperCols && <th className="border border-slate-300 p-2 text-right">Gross</th>}
                      {hasPaperCols && <th className="border border-slate-300 p-2 text-right">Discount</th>}
                      <th className="border border-slate-300 p-2 text-right">{hasPaperCols ? 'Total' : 'Amount'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.length > 0 ? (
                      items.map((it, idx) => {
                        const isMinus = it.rowType === 'minus';
                        return (
                          <tr key={it.id || idx}>
                            <td className="border border-slate-300 p-2 text-center">{idx + 1}</td>
                            <td className="border border-slate-300 p-2 font-bold">
                              {isMinus ? '[MINUS] ' : ''}
                              {!isRcv && (b as ExportBill).billCategory === 'material_receipt' ? it.article : formatGloveItemName(it.article)}
                              {!hasPaperCols && it.size && it.size.toLowerCase() !== 'standard' ? ` (${it.size})` : ''}
                            </td>
                            <td className="border border-slate-300 p-2 text-right">
                              {Number(it.qty).toLocaleString()} {hasPaperCols ? (it.unit || it.size || '') : ''}
                            </td>
                            <td className="border border-slate-300 p-2 text-right">{formatCurrency(Number(it.rate) || 0, settings.currency)}</td>
                            {hasPaperCols && (
                              <td className="border border-slate-300 p-2 text-right">
                                {formatCurrency(Number(it.grossTotal ?? (Number(it.qty) * Number(it.rate))) || 0, settings.currency)}
                              </td>
                            )}
                            {hasPaperCols && (
                              <td className="border border-slate-300 p-2 text-right">
                                {(Number(it.discount) || 0) > 0 ? formatCurrency(Number(it.discount), settings.currency) : '-'}
                              </td>
                            )}
                            <td className={`border border-slate-300 p-2 text-right font-bold ${isMinus ? 'text-rose-700' : ''}`}>
                              {isMinus ? `- ${formatCurrency(Number(it.amount) || 0, settings.currency)}` : formatCurrency(Number(it.amount) || 0, settings.currency)}
                            </td>
                          </tr>
                        );
                      })
                    ) : (
                      <tr>
                        <td className="border border-slate-300 p-2 text-center">1</td>
                        <td className="border border-slate-300 p-2 font-bold">
                          {!isRcv && (b as ExportBill).billCategory === 'material_receipt' ? (b.description || 'Material Receipt') : formatGloveItemName(b.description || 'Local Bill')}
                        </td>
                        <td className="border border-slate-300 p-2 text-right">{(Number(b.totalPairs) || 0).toLocaleString()}</td>
                        <td className="border border-slate-300 p-2 text-right">-</td>
                        {hasPaperCols && <td className="border border-slate-300 p-2 text-right">-</td>}
                        {hasPaperCols && <td className="border border-slate-300 p-2 text-right">-</td>}
                        <td className="border border-slate-300 p-2 text-right font-bold">{fmtSignedPrint(summary.subTotal)}</td>
                      </tr>
                    )}
                  </tbody>
                </table>

                {isRcv && rcvAdjustmentsList.length > 0 && (
                  <div className="border border-slate-300 p-2.5 bg-slate-50 space-y-1 text-xs">
                    <div className="flex justify-between font-bold">
                      <span>Sub Total:</span>
                      <span className="font-mono">{formatCurrency(subTotalVal, settings.currency)}</span>
                    </div>
                    {rcvAdjustmentsList.map((adj, idx) => (
                      <div
                        key={adj.id || idx}
                        className={`flex justify-between font-semibold ${adj.sign === 'minus' ? 'text-rose-700' : 'text-emerald-700'}`}
                      >
                        <span>{adj.sign === 'minus' ? '-' : '+'} {adj.description}</span>
                        <span className="font-mono">
                          {adj.sign === 'minus' ? '- ' : '+ '}
                          {formatCurrency(Number(adj.amount) || 0, settings.currency)}
                        </span>
                      </div>
                    ))}
                    <div className="pt-1 border-t border-slate-300 flex justify-between font-black text-sm">
                      <span>GRAND TOTAL:</span>
                      <span className="font-mono">{formatCurrency(Number((b as ReceiveBill).amount) || 0, settings.currency)}</span>
                    </div>
                  </div>
                )}

                {(!isRcv && (b as ExportBill).advanceRows && (b as ExportBill).advanceRows!.length > 0) && (
                  <div className="border-2 border-blue-400 p-2.5 bg-blue-50/40">
                    <div className="font-black uppercase text-[11px] text-blue-800 mb-1">Advance Rows (Deducted)</div>
                    <table className="w-full border-collapse border border-blue-300 text-xs">
                      <tbody>
                        {(b as ExportBill).advanceRows!.map((ar, idx) => (
                          <tr key={ar.id || idx}>
                            <td className="border border-blue-200 p-1.5 font-bold text-blue-900">{ar.description}</td>
                            <td className="border border-blue-200 p-1.5 text-right font-mono font-bold text-blue-700">
                              - {formatCurrency(ar.amount, settings.currency)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                <div className="flex justify-between items-start gap-6">
                  <div className="flex-1 border border-slate-300 p-3 min-h-[120px]">
                    <div className="font-bold mb-1">Details / Notes:</div>
                    <div>{!isRcv && (b as ExportBill).billCategory === 'material_receipt' ? (b.description || '-') : formatGloveItemName(b.description || '-')}</div>
                    {(!isRcv && ((b as ExportBill).advanceBalanceBefore !== undefined || (b as ExportBill).advanceBalanceAfter !== undefined)) && (
                      <div className="mt-1.5 text-[11px] font-semibold text-blue-900">
                        Total Advance Previously: {formatCurrency((b as ExportBill).advanceBalanceBefore || 0, settings.currency)} | Remaining Advance: {formatCurrency((b as ExportBill).advanceBalanceAfter || 0, settings.currency)}
                      </div>
                    )}
                    {b.advanceNote && <div className="mt-1">Advance Note: {b.advanceNote}</div>}
                    {b.expenseNote && <div>Expense Note: {b.expenseNote}</div>}
                    {b.cashExpenseNote && <div>Cash Expense Note: {b.cashExpenseNote}</div>}
                  </div>
                  <div className="w-72 border-2 border-slate-800">
                    <div className="bg-slate-200 px-3 py-1.5 font-black uppercase border-b border-slate-800">
                      Bill Summary
                    </div>
                    <div className="divide-y divide-slate-300">
                      {!isRcv && ((b as ExportBill).totalPlusAmount !== undefined || (b as ExportBill).totalMinusAmount !== undefined) && (
                        <>
                          <div className="px-3 py-1 flex justify-between">
                            <span>Total Plus Amount:</span>
                            <span className="font-mono font-bold">{formatCurrency((b as ExportBill).totalPlusAmount || 0, settings.currency)}</span>
                          </div>
                          <div className="px-3 py-1 flex justify-between text-rose-700">
                            <span>Total Minus Amount:</span>
                            <span className="font-mono font-bold">- {formatCurrency((b as ExportBill).totalMinusAmount || 0, settings.currency)}</span>
                          </div>
                        </>
                      )}
                      <div className="px-3 py-1 flex justify-between font-bold">
                        <span>Total Amount:</span>
                        <span className="font-mono font-bold">{fmtSignedPrint(summary.subTotal)}</span>
                      </div>
                      <div className="px-3 py-1 flex justify-between">
                        <span>Others:</span>
                        <span className="font-mono">{summary.others > 0 ? formatCurrency(summary.others, settings.currency) : '0'}</span>
                      </div>
                      <div className="px-3 py-1 flex justify-between">
                        <span>Special Disc:</span>
                        <span className="font-mono">{summary.specialDisc > 0 ? formatCurrency(summary.specialDisc, settings.currency) : '0'}</span>
                      </div>
                      <div className="px-3 py-1 flex justify-between text-blue-800 font-bold">
                        <span>Advance (Deducted):</span>
                        <span className="font-mono">{summary.advance > 0 ? `- ${formatCurrency(summary.advance, settings.currency)}` : '-'}</span>
                      </div>
                      <div className="px-3 py-1 flex justify-between bg-slate-100 font-bold">
                        <span>Balance / Remaining:</span>
                        <span className="font-mono">{fmtSignedPrint(summary.netTotal - summary.advance)}</span>
                      </div>
                      <div className="px-3 py-1 flex justify-between">
                        <span>Previous Balance:</span>
                        <span className="font-mono font-bold">{fmtSignedPrint(summary.preBalance)}</span>
                      </div>
                      {summary.expense > 0 && (
                        <div className="px-3 py-1 flex justify-between">
                          <span>Expense:</span>
                          <span className="font-mono">{formatCurrency(summary.expense, settings.currency)}</span>
                        </div>
                      )}
                      {summary.cashExpense > 0 && (
                        <div className="px-3 py-1 flex justify-between">
                          <span>Cash Expense:</span>
                          <span className="font-mono">{formatCurrency(summary.cashExpense, settings.currency)}</span>
                        </div>
                      )}
                      <div className="px-3 py-1 flex justify-between">
                        <span>Paid Amount:</span>
                        <span className="font-mono">{summary.paidAmount > 0 ? formatCurrency(summary.paidAmount, settings.currency) : '-'}</span>
                      </div>
                      <div className="px-3 py-1.5 bg-slate-100 font-black">
                        <div className="flex justify-between text-sm">
                          <span>Final Balance:</span>
                          <span className={`font-mono ${summary.balance < 0 ? 'text-rose-700' : summary.balance > 0 ? 'text-emerald-700' : ''}`}>
                            {fmtSignedPrint(summary.balance)}
                          </span>
                        </div>
                        <div className={`text-[10px] mt-0.5 ${summary.balance < 0 ? 'text-rose-700' : summary.balance > 0 ? 'text-emerald-700' : 'text-slate-600'}`}>
                          {summary.balanceLabel}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })() : (() => {
            const billParty = parties.find(p => p.id === printDoc.bill.partyId);
            const printSplit = splitBillItemsAndAdjustments(printDoc.bill);
            const printExportDir = getExportBillHighAimsSpec(printDoc.bill);
            return (
              <div className="space-y-4">
                <div className="grid grid-cols-3 items-center gap-2 border border-slate-300 p-3">
                  <div>
                    <div className="text-[10px] font-bold uppercase text-slate-500">Bill To</div>
                    <div className="font-bold text-sm">{printDoc.bill.companyName}</div>
                    {billParty?.phone && <div>{billParty.phone}</div>}
                    {billParty?.address && <div>{billParty.address}</div>}
                  </div>
                  <div className="text-center">
                    <span className={`text-xs font-black ${printExportDir.textClass}`}>{printExportDir.label}</span>
                  </div>
                  <div className="text-right">
                    <div><strong>Bill No.:</strong> {printDoc.bill.billNo}</div>
                    <div><strong>Date:</strong> {formatDDMMYYYY(printDoc.bill.date)}</div>
                    {printDoc.bill.orderNo && <div><strong>Order No.:</strong> {printDoc.bill.orderNo}</div>}
                  </div>
                </div>
                {(printSplit.glovesItems.length > 0 || !printSplit.hasAnyAdjustments) && (
                  <table className="w-full border-collapse border border-slate-300">
                    <thead>
                      <tr className="bg-slate-100">
                        <th className="border border-slate-300 p-2 text-center">#</th>
                        <th className="border border-slate-300 p-2 text-left">Name</th>
                        <th className="border border-slate-300 p-2 text-right">Qty</th>
                        <th className="border border-slate-300 p-2 text-right">Price</th>
                        <th className="border border-slate-300 p-2 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {printSplit.glovesItems.length > 0 ? (
                        printSplit.glovesItems.map((it, idx) => (
                          <tr key={it.id || idx}>
                            <td className="border border-slate-300 p-2 text-center">{idx + 1}</td>
                            <td className="border border-slate-300 p-2 font-bold">
                              {printDoc.bill.billCategory === 'material_receipt' ? it.article : formatGloveItemName(it.article)}{it.size && it.size.toLowerCase() !== 'standard' ? ` (${it.size})` : ''}
                            </td>
                            <td className="border border-slate-300 p-2 text-right">{Number(it.qty).toLocaleString()}</td>
                            <td className="border border-slate-300 p-2 text-right">{formatCurrency(Number(it.rate) || 0, settings.currency)}</td>
                            <td className="border border-slate-300 p-2 text-right font-bold">{formatCurrency(Number(it.amount) || 0, settings.currency)}</td>
                          </tr>
                        ))
                      ) : (
                        <tr>
                          <td className="border border-slate-300 p-2 text-center">1</td>
                          <td className="border border-slate-300 p-2 font-bold">
                            {printDoc.bill.billCategory === 'material_receipt'
                              ? (printDoc.bill.description || 'Material Receipt')
                              : formatGloveItemName(printDoc.bill.description || 'Export Gloves Shipment')}
                          </td>
                          <td className="border border-slate-300 p-2 text-right">{(Number(printDoc.bill.totalPairs) || 0).toLocaleString()}</td>
                          <td className="border border-slate-300 p-2 text-right">-</td>
                          <td className="border border-slate-300 p-2 text-right font-bold">{formatCurrency(printDoc.bill.billAmount, settings.currency)}</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                )}
                {printSplit.hasAnyAdjustments && (
                  <table className="w-full border-collapse border border-slate-300 text-xs">
                    <thead>
                      <tr className="bg-slate-100">
                        <th className="border border-slate-300 p-1.5 text-center">#</th>
                        <th className="border border-slate-300 p-1.5 text-left">Type</th>
                        <th className="border border-slate-300 p-1.5 text-left">Description</th>
                        <th className="border border-slate-300 p-1.5 text-left">Qty / Size</th>
                        <th className="border border-slate-300 p-1.5 text-center">+ / -</th>
                        <th className="border border-slate-300 p-1.5 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {printSplit.adjustments.map((adj, idx) => (
                        <tr key={adj.id || idx}>
                          <td className="border border-slate-300 p-1.5 text-center">{idx + 1}</td>
                          <td className="border border-slate-300 p-1.5 font-bold">{adj.category}</td>
                          <td className="border border-slate-300 p-1.5 font-bold">{adj.description}</td>
                          <td className="border border-slate-300 p-1.5">
                            {[adj.qty ? Number(adj.qty).toLocaleString() : '', adj.size || ''].filter(Boolean).join(' • ') || '-'}
                          </td>
                          <td className="border border-slate-300 p-1.5 text-center font-bold">
                            {adj.sign === 'minus' ? '- MINUS' : '+ PLUS'}
                          </td>
                          <td className="border border-slate-300 p-1.5 text-right font-bold">
                            {adj.sign === 'minus' ? '-' : '+'} {formatCurrency(Math.abs(Number(adj.amount) || 0), settings.currency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                <div className="flex justify-between items-start border border-slate-300 p-3">
                  <div>
                    <strong>Details:</strong>{' '}
                    {printDoc.bill.billCategory === 'material_receipt'
                      ? (printDoc.bill.description || '-')
                      : formatGloveItemName(printDoc.bill.description || '-')}
                  </div>
                  <div className="text-right space-y-1 font-mono text-xs">
                    {printSplit.hasAnyAdjustments ? (
                      <>
                        <div><strong>Total Gloves Amount:</strong> {formatCurrency(printSplit.glovesAmount, settings.currency)}</div>
                        <div><strong>+ Total Expenses:</strong> + {formatCurrency(printSplit.totalExpensePlus, settings.currency)}</div>
                        <div><strong>+ Total Freight:</strong> + {formatCurrency(printSplit.totalFreightPlus, settings.currency)}</div>
                        {printSplit.totalOtherPlus > 0 && (
                          <div><strong>+ Total Tax / Other:</strong> + {formatCurrency(printSplit.totalOtherPlus, settings.currency)}</div>
                        )}
                        <div><strong>- Total Minus:</strong> - {formatCurrency(printSplit.totalAdjustmentsMinus, settings.currency)}</div>
                      </>
                    ) : (
                      <div><strong>Total:</strong> {formatCurrency(printDoc.bill.billAmount, settings.currency)}</div>
                    )}
                    <div className="text-sm font-black border-t border-slate-300 pt-1">
                      <strong>{printSplit.hasAnyAdjustments ? '= Total Balance:' : 'Grand Total:'}</strong> {formatCurrency(printDoc.bill.billAmount, settings.currency)}
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* Export Ledger Key Verification Modal */}
      {isExportLockModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="export-ledger-lock-title"
        >
          <div className="w-full max-w-md bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="bg-gradient-to-r from-blue-700 to-indigo-900 px-6 py-4 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center">
                  <Lock className="w-4.5 h-4.5 text-white" />
                </div>
                <div>
                  <h3 id="export-ledger-lock-title" className="text-sm font-black tracking-tight">
                    Export Ledger Locked
                  </h3>
                  <p className="text-[11px] text-blue-100">
                    Enter Export Ledger Key to continue
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleCancelExportLock}
                className="p-1.5 rounded-lg hover:bg-white/15 text-white cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitExportLock} className="p-6 space-y-4">
              {exportLockError && (
                <div className="rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs font-bold text-rose-800 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{exportLockError}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Export Ledger Key / PIN *
                </label>
                <div className="relative">
                  <input
                    type={showExportLockKey ? 'text' : 'password'}
                    required
                    autoFocus
                    autoComplete="off"
                    value={exportLockKeyInput}
                    onChange={e => {
                      setExportLockKeyInput(e.target.value);
                      if (exportLockError) setExportLockError('');
                    }}
                    placeholder="Enter Export Ledger Key"
                    className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-slate-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 outline-none text-sm font-mono font-bold tracking-wider"
                  />
                  <button
                    type="button"
                    onClick={() => setShowExportLockKey(prev => !prev)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                    aria-label={showExportLockKey ? 'Hide key' : 'Show key'}
                  >
                    {showExportLockKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleCancelExportLock}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-xs font-black text-white shadow-sm cursor-pointer transition active:scale-95"
                >
                  <Unlock className="w-3.5 h-3.5" />
                  <span>Unlock Export Ledger</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Party Category Builder / Rename Modal (NO Admin Delete Code required) */}
      {isAddCategoryModalOpen && (
        <div
          onClick={e => {
            if (e.target === e.currentTarget && !isSavingCustomCategory) setIsAddCategoryModalOpen(false);
          }}
          className="fixed inset-0 z-[140] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
        >
          <form
            onSubmit={handleSaveCustomCategory}
            onClick={e => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden border border-slate-200"
          >
            <div className="px-6 py-4 bg-indigo-600 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Tag className="w-4 h-4" />
                <h3 className="font-bold text-base">
                  {editingCategoryTarget ? `Edit Category Name — ${editingCategoryTarget.name}` : 'Create Party Category'}
                </h3>
              </div>
              <button
                type="button"
                disabled={isSavingCustomCategory}
                onClick={() => setIsAddCategoryModalOpen(false)}
                className="p-1 hover:bg-white/20 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-4 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Category Name *</label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={catNameInput}
                  onChange={e => setCatNameInput(e.target.value)}
                  placeholder="e.g. Stitching Contractors, Agents, Packaging..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-semibold"
                />
              </div>
              {!editingCategoryTarget && (
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Ledger Type *</label>
                  <select
                    value={catLedgerScopeInput}
                    onChange={e => setCatLedgerScopeInput(e.target.value as 'local' | 'export' | 'both')}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold"
                  >
                    <option value="export">Export Ledger</option>
                    <option value="local">Local Ledger</option>
                    <option value="both">Both (Local & Export)</option>
                  </select>
                </div>
              )}
              <div>
                <label className="block font-bold text-slate-700 mb-1.5">Category Color</label>
                <div className="grid grid-cols-4 gap-2">
                  {(Object.keys(CUSTOM_CATEGORY_COLORS) as CustomCategoryColor[]).map(colorKey => {
                    const palette = CUSTOM_CATEGORY_COLORS[colorKey];
                    const selected = catColorInput === colorKey;
                    return (
                      <button
                        key={colorKey}
                        type="button"
                        onClick={() => setCatColorInput(colorKey)}
                        className={`px-2.5 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                          selected ? 'border-slate-900 bg-slate-100 ring-2 ring-indigo-500/30' : 'border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <span className={`w-3 h-3 rounded-full ${palette.dot}`} />
                        <span>{palette.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
            <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                disabled={isSavingCustomCategory}
                onClick={() => setIsAddCategoryModalOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSavingCustomCategory || !catNameInput.trim()}
                className="px-5 py-2 rounded-xl text-xs font-black bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer disabled:opacity-50"
              >
                {isSavingCustomCategory ? 'Saving...' : editingCategoryTarget ? 'Save' : 'Create Category'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Party Category Confirmation Modal */}
      <DeleteCategoryConfirmModal
        isOpen={Boolean(categoryToDelete)}
        categoryKey={categoryToDelete?.key || ''}
        categoryName={categoryToDelete?.name || ''}
        partyCount={categoryToDelete?.count || 0}
        isDeleting={isDeletingCategory}
        onClose={() => {
          if (!isDeletingCategory) setCategoryToDelete(null);
        }}
        onConfirmDelete={async moveToKey => {
          if (!categoryToDelete || isDeletingCategory) return;
          setIsDeletingCategory(true);
          try {
            await deleteLedgerCategory({
              scope: categoryToDelete.scope,
              categoryKey: categoryToDelete.key,
              moveToKey: categoryToDelete.count > 0 ? moveToKey : 'all'
            });
            if (categoryToDelete.scope === 'local') {
              if (activeTab === categoryToDelete.key) {
                setActiveTab('all');
              }
              setLocalCombinedCategoryKeys(prev => {
                if (!prev) return null;
                const next = prev.filter(k => k !== categoryToDelete.key);
                return next.length >= 2 ? next : null;
              });
            } else {
              if (partyCategoryTab === categoryToDelete.key) {
                setPartyCategoryTab('all');
              }
              setExportCombinedCategoryKeys(prev => {
                if (!prev) return null;
                const next = prev.filter(k => k !== categoryToDelete.key);
                return next.length >= 2 ? next : null;
              });
            }
            const remainingOpts = (
              categoryToDelete.scope === 'local' ? localCategoryOptions : exportCategoryOptions
            ).filter(c => c.key !== categoryToDelete.key);
            const nextFallback =
              categoryToDelete.count > 0 && moveToKey !== 'all'
                ? moveToKey
                : remainingOpts[0]?.key || '';
            if (isAddExportCompanyOpen && expCompCategory === categoryToDelete.key) {
              setExpCompCategory(nextFallback);
            }
            if (isAddOpen && localCategoryKey === categoryToDelete.key) {
              setLocalCategoryKey(nextFallback);
            }
            if (isPartySettingsOpen && editPartyCategoryKey === categoryToDelete.key) {
              setEditPartyCategoryKey(
                categoryToDelete.count > 0 ? (moveToKey === 'all' ? '' : moveToKey) : nextFallback
              );
            }
            setCategoryToDelete(null);
          } catch (err: any) {
            showToast(err?.message || 'Could not delete category.', 'error');
          } finally {
            setIsDeletingCategory(false);
          }
        }}
      />

      {/* Combine Data Categories Modal (Local & Export Ledgers — View Only) */}
      <CombineDataModal
        isOpen={Boolean(combineModalScope)}
        ledgerTitle={combineModalScope === 'local' ? 'Local Ledger' : 'Export Ledger'}
        accentTheme="blue"
        categories={(combineModalScope === 'local' ? localCategoryOptions : exportCategoryOptions).map(c => ({
          key: c.key,
          name: c.name,
          count: c.count,
          colorDotClass: c.colorDotClass
        }))}
        initialSelectedKeys={
          combineModalScope === 'local'
            ? localCombinedCategoryKeys || []
            : exportCombinedCategoryKeys || []
        }
        onClose={() => setCombineModalScope(null)}
        onShowCombined={selectedKeys => {
          if (combineModalScope === 'local') {
            setLocalCombinedCategoryKeys(selectedKeys);
          } else if (combineModalScope === 'export') {
            setExportCombinedCategoryKeys(selectedKeys);
          }
          setCombineModalScope(null);
        }}
        onEditCategory={catKey => {
          if (combineModalScope) handleOpenRenameCategory(combineModalScope, catKey);
        }}
        onDeleteCategory={catKey => {
          if (combineModalScope) handleOpenDeleteCategory(combineModalScope, catKey);
        }}
      />

      {/* Admin Duplicate Parties Merge Modal */}
      {isMergeDuplicatesModalOpen && (
        <div
          onClick={e => {
            if (e.target === e.currentTarget && !isMergingDuplicates) setIsMergeDuplicatesModalOpen(false);
          }}
          className="fixed inset-0 z-[140] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden my-auto border border-slate-200 max-h-[90vh] flex flex-col"
          >
            <div className="px-6 py-4 bg-blue-700 text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <GitMerge className="w-5 h-5" />
                <div>
                  <h3 className="font-bold text-base">Merge Duplicate Parties</h3>
                  <p className="text-[11px] text-blue-100">
                    Select which party to keep as Primary. All bills & transactions from duplicates will be safely reassigned.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isMergingDuplicates}
                onClick={() => setIsMergeDuplicatesModalOpen(false)}
                className="p-1 hover:bg-white/20 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-4 overflow-y-auto flex-1 text-xs">
              {duplicatePartyClusters.length === 0 ? (
                <div className="py-10 text-center text-slate-500 font-semibold">
                  No duplicate party clusters detected right now.
                </div>
              ) : (
                duplicatePartyClusters.map(cluster => {
                  const chosenPrimaryId = mergePrimaryByCluster[cluster.key] || cluster.parties[0].id;
                  const duplicateIds = cluster.parties.filter(p => p.id !== chosenPrimaryId).map(p => p.id);
                  return (
                    <div key={cluster.key} className="rounded-xl border border-blue-200 bg-blue-50/40 p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-black text-slate-900 text-sm">
                          Similar Group ({cluster.parties.length} parties)
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 font-bold text-[10px]">
                          {Math.round(cluster.score * 100)}% Name Match
                        </span>
                      </div>
                      <div className="space-y-1.5">
                        {cluster.parties.map(p => (
                          <label
                            key={p.id}
                            className={`flex items-center justify-between gap-3 p-2.5 rounded-xl border cursor-pointer ${
                              chosenPrimaryId === p.id
                                ? 'bg-blue-50 border-blue-400'
                                : 'bg-white border-slate-200 hover:bg-slate-50'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <input
                                type="radio"
                                name={`primary-${cluster.key}`}
                                checked={chosenPrimaryId === p.id}
                                onChange={() =>
                                  setMergePrimaryByCluster(prev => ({ ...prev, [cluster.key]: p.id }))
                                }
                              />
                              <div className="min-w-0">
                                <div className="font-bold text-slate-900 truncate">
                                  {p.name} {chosenPrimaryId === p.id && <span className="text-blue-700">(Primary)</span>}
                                </div>
                                <div className="text-[10px] text-slate-500">
                                  {p.ledgerScope === 'local' ? 'Local' : 'Export'}
                                  {p.phone ? ` • ${p.phone}` : ''}
                                  {p.address ? ` • ${p.address}` : ''}
                                </div>
                              </div>
                            </div>
                            <span className="font-mono font-bold text-slate-700 shrink-0">
                              {formatCurrency(getLiveBal(p), settings.currency)}
                            </span>
                          </label>
                        ))}
                      </div>
                      <div className="flex justify-end">
                        <button
                          type="button"
                          disabled={isMergingDuplicates || duplicateIds.length === 0}
                          onClick={async () => {
                            setIsMergingDuplicates(true);
                            try {
                              await mergeDuplicateParties(chosenPrimaryId, duplicateIds);
                            } finally {
                              setIsMergingDuplicates(false);
                            }
                          }}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-[14px] font-bold cursor-pointer disabled:opacity-50"
                        >
                          <GitMerge className="w-3.5 h-3.5" />
                          <span>{isMergingDuplicates ? 'Merging...' : `Merge ${duplicateIds.length} Into Primary`}</span>
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
            <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end shrink-0">
              <button
                type="button"
                disabled={isMergingDuplicates}
                onClick={() => setIsMergeDuplicatesModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-xs font-bold text-slate-700 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Orange View Report Modal (Local & Export Ledgers) */}
      {orangeReportScope && (
        <OrangeViewReportModal
          isOpen={Boolean(orangeReportScope)}
          initialIncludeZeroBalance={orangeReportIncludeZero}
          title={
            orangeReportScope === 'local'
              ? `Local Ledger — ${
                  isLocalCombineActive
                    ? `Combined: ${localCombinedNames.join(' + ')}`
                    : activeTab === 'all'
                      ? 'All Local Parties'
                      : localCategoryOptions.find(c => c.key === activeTab)?.name || activeTab
                }`
              : `Export Ledger — ${
                  isExportCombineActive
                    ? `Combined: ${exportCombinedNames.join(' + ')}`
                    : partyCategoryTab === 'all'
                      ? 'All Export Parties'
                      : exportCategoryOptions.find(c => c.key === partyCategoryTab)?.name || partyCategoryTab
                }`
          }
          currency={settings.currency}
          companyName={settings.factoryName}
          rows={(() => {
            const dedupedTx = Array.from(new Map(partyTransactions.map(t => [t.id, t])).values());
            const sourceRows = orangeReportScope === 'local' ? localCompanyRows : exportCompanyRows;
            return sourceRows.map(r => {
              const opening = Number(r.party.openingBalance) || 0;
              const pTxs = dedupedTx.filter(t => t.partyId === r.party.id);
              const debits =
                pTxs.filter(t => t.type === 'debit').reduce((s, t) => s + (Number(t.amount) || 0), 0) +
                Math.max(0, opening);
              const credits =
                pTxs.filter(t => t.type !== 'debit').reduce((s, t) => s + (Number(t.amount) || 0), 0) +
                Math.abs(Math.min(0, opening));
              return {
                id: r.party.id,
                partyName: r.party.name,
                category: r.categoryLabel,
                lastActivity: r.lastActivityDate || r.lastActivityTs,
                youGave: debits,
                youGot: credits,
                balance: r.balanceDue
              };
            });
          })()}
          onClose={() => setOrangeReportScope(null)}
        />
      )}

      {/* View Report Options Prompt (WITHOUT ZERO / WITH ZERO / CANCEL) */}
      {reportPromptScope && (() => {
        const isLocal = reportPromptScope === 'local';
        const rows = isLocal ? localCompanyRows : exportCompanyRows;
        const zeroCount = rows.filter(r => Math.abs(Number(r.balanceDue) || 0) < 0.005).length;

        return (
          <AllPartiesPdfOptionsModal
            isOpen={true}
            mode="report"
            title={isLocal ? 'Local Ledger — View Report' : 'Export Ledger — View Report'}
            subtitle="Choose which parties to show in View Report:"
            totalCount={rows.length}
            zeroCount={zeroCount}
            onClose={() => setReportPromptScope(null)}
            onSelect={includeZero => {
              setReportPromptScope(null);
              setOrangeReportIncludeZero(includeZero);
              setOrangeReportScope(isLocal ? 'local' : 'export');
            }}
          />
        );
      })()}

      {/* All-Parties PDF Options Modal (WITHOUT ZERO / WITH ZERO / CANCEL) */}
      {pdfPromptScope && (() => {
        const isLocal = pdfPromptScope === 'local';
        const rows = isLocal ? localCompanyRows : exportCompanyRows;
        const zeroCount = rows.filter(r => Math.abs(Number(r.balanceDue) || 0) < 0.005).length;
        const tabLabel = isLocal
          ? isLocalCombineActive
            ? `Combined: ${localCombinedNames.join(' + ')}`
            : activeTab === 'all'
              ? 'All Local'
              : localCategoryOptions.find(c => c.key === activeTab)?.name || activeTab.replace('_', ' ')
          : isExportCombineActive
            ? `Combined: ${exportCombinedNames.join(' + ')}`
            : partyCategoryTab === 'all'
              ? 'All Export'
              : exportCategoryOptions.find(c => c.key === partyCategoryTab)?.name || partyCategoryTab.replace('_', ' ');

        return (
          <AllPartiesPdfOptionsModal
            isOpen={true}
            mode="pdf"
            title={isLocal ? 'Local Ledger — All Parties PDF' : 'Export Ledger — All Parties PDF'}
            totalCount={rows.length}
            zeroCount={zeroCount}
            onClose={() => setPdfPromptScope(null)}
            onSelect={includeZeroBalance => {
              setPdfPromptScope(null);
              downloadExportPartyListPdf({
                tabLabel,
                rows,
                netTotal: isLocal ? localCategoryStats.netTotal : categoryStats.netTotal,
                settings,
                ledgerLabel: isLocal ? 'Local Ledger' : 'Export Ledger',
                includeZeroBalance
              });
              showToast(`Opened ${isLocal ? 'Local' : 'Export'} Party List PDF`);
            }}
          />
        );
      })()}

      {/* Full Screen Debit / Credit / Balance Party Statement (Local & Export) */}
      {fullScreenPartyScope === 'local' && selectedLocalParty && (
        <PartyFullScreenLedgerModal
          isOpen={true}
          partyName={selectedLocalParty.name}
          categoryLabel={
            allLocalCompanyRows.find(r => r.party.id === selectedLocalParty.id)?.categoryLabel || 'LOCAL LEDGER'
          }
          currentBalance={getLiveBal(selectedLocalParty)}
          chronologicalRows={[...selectedLocalLedgerRows].reverse().map(r => {
            const disp = formatLedgerEntryDisplay({
              isRealBill: Boolean(r.isRealBill),
              billNo: r.billNo,
              detail: r.entryLabel || r.description,
              itemsCount: r.itemsCount,
              fallback: 'Entry'
            });
            return {
              id: r.id,
              date: r.date,
              detail: disp.billNoLabel
                ? [disp.billNoLabel, disp.itemsLabel, disp.detailText].filter(Boolean).join(' · ')
                : disp.detailText,
              isRealBill: Boolean(r.isRealBill && disp.billNoLabel),
              billNoLabel: disp.billNoLabel,
              detailText: disp.detailText,
              itemsLabel: disp.itemsLabel,
              debit: r.youGave,
              credit: r.youGot,
              balance: r.balance,
              hasAttachments: Boolean(
                (r.linkedBill?.attachments && r.linkedBill.attachments.length > 0) ||
                (r.isReceiveBill && r.rawTx?.receiveBillId && (receiveBills.find(x => x.id === r.rawTx!.receiveBillId)?.attachments?.length || 0) > 0)
              ),
              isCancelled: r.isCancelled
            };
          })}
          currency={settings.currency}
          companyName={settings.factoryName}
          onYouGave={() => handleOpenLocalEntryModal('you_gave')}
          onYouGot={() => handleOpenLocalEntryModal('you_got')}
          onClose={() => setFullScreenPartyScope(null)}
        />
      )}

      {fullScreenPartyScope === 'export' && selectedExportParty && (
        <PartyFullScreenLedgerModal
          isOpen={true}
          partyName={selectedExportParty.name}
          categoryLabel={
            allExportCompanyRows.find(r => r.party.id === selectedExportParty.id)?.categoryLabel || 'EXPORT LEDGER'
          }
          currentBalance={getLiveBal(selectedExportParty)}
          chronologicalRows={[...selectedExportLedgerRows].reverse().map(r => {
            const disp = formatLedgerEntryDisplay({
              isRealBill: Boolean(r.isRealBill),
              billNo: r.billNo,
              detail: r.entryLabel || r.description,
              itemsCount: r.itemsCount,
              fallback: 'Entry'
            });
            return {
              id: r.id,
              date: r.date,
              detail: disp.billNoLabel
                ? [disp.billNoLabel, disp.itemsLabel, disp.detailText].filter(Boolean).join(' · ')
                : disp.detailText,
              isRealBill: Boolean(r.isRealBill && disp.billNoLabel),
              billNoLabel: disp.billNoLabel,
              detailText: disp.detailText,
              itemsLabel: disp.itemsLabel,
              debit: r.billAmount,
              credit: r.paymentReceived,
              balance: r.balance,
              hasAttachments: Boolean(
                (r.linkedBill?.attachments && r.linkedBill.attachments.length > 0) ||
                (r.isReceiveBill && r.rawTx?.receiveBillId && (receiveBills.find(x => x.id === r.rawTx!.receiveBillId)?.attachments?.length || 0) > 0)
              ),
              isCancelled: r.isCancelled
            };
          })}
          currency={settings.currency}
          companyName={settings.factoryName}
          onYouGave={() => handleOpenAddExportBill(selectedExportParty.id, true)}
          onYouGot={() => handleOpenAddExportPayment(selectedExportParty.id)}
          onClose={() => setFullScreenPartyScope(null)}
        />
      )}

      {/* Full Screen Combine Entries View (Strictly isolated per Ledger: Local OR Export) */}
      <CombinedLedgerEntriesModal
        isOpen={Boolean(combinedEntriesScope)}
        ledgerTitle={combinedEntriesScope === 'local' ? 'Local Ledger' : 'Export Ledger'}
        ledgerBadge={combinedEntriesScope === 'local' ? 'Local' : 'Export'}
        entries={combinedEntriesScope === 'local' ? localCombinedEntries : exportCombinedEntries}
        totalWillGive={
          combinedEntriesScope === 'local'
            ? localCombinedSummary.totalWillGive
            : exportCombinedSummary.totalWillGive
        }
        totalWillGet={
          combinedEntriesScope === 'local'
            ? localCombinedSummary.totalWillGet
            : exportCombinedSummary.totalWillGet
        }
        netBalance={
          combinedEntriesScope === 'local'
            ? localCombinedSummary.netBalance
            : exportCombinedSummary.netBalance
        }
        currency={settings.currency}
        companyName={settings.factoryName}
        activeCombineLabel={
          combinedEntriesScope === 'local'
            ? isLocalCombineActive
              ? localCombinedNames.join(' + ')
              : null
            : isExportCombineActive
              ? exportCombinedNames.join(' + ')
              : null
        }
        onClearCombineCategories={() => {
          if (combinedEntriesScope === 'local') setLocalCombinedCategoryKeys(null);
          else setExportCombinedCategoryKeys(null);
        }}
        onOpenCombineCategories={() => {
          if (combinedEntriesScope) setCombineModalScope(combinedEntriesScope);
        }}
        onOpenAllBills={() => {
          if (combinedEntriesScope === 'local') {
            setLocalBillFilterPartyId('all');
            setSelectedLocalPartyId(null);
            setIsLocalListFullScreen(false);
            setLocalMainTab('bill');
          } else {
            setBillFilterCompanyId('all');
            setSelectedExportPartyId(null);
            setIsExportListFullScreen(false);
            setExportView('list');
            setExportTab('bill');
          }
          setCombinedEntriesScope(null);
        }}
        onOpenNewParty={() => {
          if (combinedEntriesScope === 'local') {
            handleOpenAddLocal(customCatById.get(activeTab)?.id);
          } else {
            handleOpenAddExportCompany(customCatById.get(partyCategoryTab)?.id);
          }
        }}
        onOpenReport={() => {
          if (combinedEntriesScope) setReportPromptScope(combinedEntriesScope);
        }}
        onOpenParty={partyId => {
          if (combinedEntriesScope === 'local') {
            setSelectedLocalPartyId(partyId);
            setLocalMainTab('party');
          } else {
            setSelectedExportPartyId(partyId);
            setExportTab('party');
            setExportView('party_khata');
          }
          setCombinedEntriesScope(null);
        }}
        onClose={() => setCombinedEntriesScope(null)}
      />
    </>
  );
};

export const KhataPage: React.FC<KhataPageProps> = props => (
  <LedgerErrorBoundary>
    <KhataPageInner {...props} />
  </LedgerErrorBoundary>
);
