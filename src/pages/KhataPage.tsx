import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  BookOpen,
  Search,
  Plus,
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
  Ban
} from 'lucide-react';
import { useFactory } from '../context/FactoryContext';
import { formatCurrency } from '../utils/factoryFormatters';
import { ExportBill, ExportPartyCategory, Party, PartyTransaction, PartyType, ReceiveBill } from '../types/factory';
import { ActionConfirmModal } from '../components/common/ActionConfirmModal';
import { PrivateKeyDeleteModal } from '../components/common/PrivateKeyDeleteModal';
import { DuplicateConfirmModal } from '../components/common/DuplicateConfirmModal';
import { MoveBillToOrderModal } from '../components/bills/MoveBillToOrderModal';
import { DragScrollDiv } from '../hooks/useDragToScroll';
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
  findDuplicateBillNo,
  findRecentDuplicateEntry,
  formatGloveItemName,
  useSubmitLock
} from '../utils/formHelpers';

const EXPORT_INACTIVITY_MS = 10 * 60 * 1000; // 10 minutes

const CATEGORY_LABELS: Record<ExportPartyCategory, string> = {
  customer: 'Customer',
  supplier: 'Supplier',
  bank: 'Bank'
};

const getPartyExportCategory = (p: Party): ExportPartyCategory => {
  if (p.exportCategory === 'supplier' || p.exportCategory === 'bank' || p.exportCategory === 'customer') {
    return p.exportCategory;
  }
  if (p.type === 'supplier') return 'supplier';
  return 'customer';
};

const toSortableDateTime = (dateStr?: string, timestampStr?: string): string => {
  const d = dateStr && dateStr !== '-' ? dateStr.slice(0, 10) : (timestampStr ? timestampStr.slice(0, 10) : '1970-01-01');
  const timePart = timestampStr && timestampStr.length >= 19 ? timestampStr.slice(11, 23) : '00:00:00.000';
  return `${d}T${timePart}`;
};

export const KhataPage: React.FC = () => {
  const {
    parties,
    partyTransactions,
    exportBills = [],
    receiveBills = [],
    orders = [],
    deliveryHistory = [],
    cutters = [],
    articleStock = [],
    products = [],
    getDistinctArticles,
    addParty,
    updateParty,
    deleteParty,
    addExportBill,
    updateExportBill,
    deleteExportBill,
    addReceiveBill,
    updateReceiveBill,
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
    settings,
    showToast
  } = useFactory();

  // Top-level Ledger Mode: Home (2 cards) -> Local Ledger -> Export Ledger (Protected)
  const [ledgerMode, setLedgerMode] = useState<'home' | 'local' | 'export'>('home');

  // Export Privacy Lock State
  const [isExportUnlocked, setIsExportUnlocked] = useState(false);
  const [isKeyModalOpen, setIsKeyModalOpen] = useState(false);
  const [adminKeyInput, setAdminKeyInput] = useState('');
  const [showAdminKey, setShowAdminKey] = useState(false);
  const [keyError, setKeyError] = useState('');
  const lastActivityRef = useRef<number>(Date.now());

  // Local Ledger State
  const [localMainTab, setLocalMainTab] = useState<'party' | 'bill'>('party');
  const [activeTab, setActiveTab] = useState<'all' | 'customer' | 'supplier' | 'cutter_maker'>('all');
  const [search, setSearch] = useState('');
  const [localBillSearch, setLocalBillSearch] = useState('');
  const [localBillFilterPartyId, setLocalBillFilterPartyId] = useState('all');
  const [localBillDateFrom, setLocalBillDateFrom] = useState('');
  const [localBillDateTo, setLocalBillDateTo] = useState('');
  const [localBillFilterStatus, setLocalBillFilterStatus] = useState<'all' | 'active' | 'cancelled' | 'paid' | 'unpaid'>('all');
  const [selectedLocalBillDetail, setSelectedLocalBillDetail] = useState<ExportBill | null>(null);
  const [selectedLocalPartyId, setSelectedLocalPartyId] = useState<string | null>(null);
  const [localPartyKhataSearch, setLocalPartyKhataSearch] = useState('');
  const [localPartyDateFrom, setLocalPartyDateFrom] = useState('');
  const [localPartyDateTo, setLocalPartyDateTo] = useState('');
  const [localEntryModalKind, setLocalEntryModalKind] = useState<'you_gave' | 'you_got' | null>(null);
  const [localEntryBillNo, setLocalEntryBillNo] = useState('');
  const [localEntryAmount, setLocalEntryAmount] = useState('');
  const [localEntryDesc, setLocalEntryDesc] = useState('');
  const [localEntryDate, setLocalEntryDate] = useState(new Date().toISOString().slice(0, 10));
  const { isLocked: isSavingLocalEntry, runWithLock: runWithLocalEntryLock } = useSubmitLock(2000);
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [editingParty, setEditingParty] = useState<Party | null>(null);
  const [partyToDelete, setPartyToDelete] = useState<Party | null>(null);

  // Local Party Form States
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [type, setType] = useState<PartyType>('customer');
  const [openingBalance, setOpeningBalance] = useState('');

  // Export Ledger 4-Page Flow State
  const [exportView, setExportView] = useState<'list' | 'party_khata' | 'bill_detail' | 'bill_preview'>('list');
  const [exportTab, setExportTab] = useState<'party' | 'bill'>('party');
  const [partyCategoryTab, setPartyCategoryTab] = useState<'customer' | 'supplier' | 'bank' | 'all'>('all');
  const [exportSearch, setExportSearch] = useState('');
  const [partyKhataSearch, setPartyKhataSearch] = useState('');
  const [selectedExportPartyId, setSelectedExportPartyId] = useState<string | null>(null);
  const [selectedBillDetail, setSelectedBillDetail] = useState<ExportBill | null>(null);
  const [billBackTarget, setBillBackTarget] = useState<'party_khata' | 'all_bills'>('party_khata');
  const [billToDelete, setBillToDelete] = useState<ExportBill | null>(null);
  const [billToCancel, setBillToCancel] = useState<ExportBill | null>(null);
  const [cancelBillReasonInput, setCancelBillReasonInput] = useState('Delivery Deleted by Mistake');
  const { isLocked: isCancellingBill, runWithLock: runWithCancelBillLock } = useSubmitLock(2000);
  const [billToMove, setBillToMove] = useState<ExportBill | null>(null);
  const [receiveBillToDelete, setReceiveBillToDelete] = useState<ReceiveBill | null>(null);
  const [previewBill, setPreviewBill] = useState<ExportBill | null>(null);
  const [exportLedgerDateFrom, setExportLedgerDateFrom] = useState('');
  const [exportLedgerDateTo, setExportLedgerDateTo] = useState('');
  const [isExportDateFilterOpen, setIsExportDateFilterOpen] = useState(false);

  // Page 2 & Page 3 Supporting Modals
  const [isPartySettingsOpen, setIsPartySettingsOpen] = useState(false);
  const [editPartyName, setEditPartyName] = useState('');
  const [editPartyPhone, setEditPartyPhone] = useState('');
  const [editPartyAddress, setEditPartyAddress] = useState('');
  const [editPartyCategory, setEditPartyCategory] = useState<ExportPartyCategory>('customer');
  const [editPartyDueDate, setEditPartyDueDate] = useState('');
  const [editPartyReminderNote, setEditPartyReminderNote] = useState('');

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
  const [expCompCategory, setExpCompCategory] = useState<ExportPartyCategory>('customer');
  const [expCompOpening, setExpCompOpening] = useState('');
  const { isLocked: isSavingExportCompany, runWithLock: runWithExportCompanyLock } = useSubmitLock(2000);
  const { isLocked: isSavingLocalParty, runWithLock: runWithLocalPartyLock } = useSubmitLock(2000);

  // Add / Edit Bill Modal (supports Export & Local scopes cleanly)
  const [isAddExportBillOpen, setIsAddExportBillOpen] = useState(false);
  const [billModalScope, setBillModalScope] = useState<'export' | 'local'>('export');
  const [editingExportBillId, setEditingExportBillId] = useState<string | null>(null);
  const [billSaveKind, setBillSaveKind] = useState<'bill' | 'direct_debit'>('bill');
  const [billAllowQuickDebitChoice, setBillAllowQuickDebitChoice] = useState(false);
  const [billEntryMode, setBillEntryMode] = useState<'automatic' | 'manual'>('automatic');
  const [billEntryType, setBillEntryType] = useState<'take' | 'give'>('take');
  const [billCompanyId, setBillCompanyId] = useState('');
  const [billNoInput, setBillNoInput] = useState('');
  const [billDateInput, setBillDateInput] = useState(new Date().toISOString().slice(0, 10));
  const [billOrderNoInput, setBillOrderNoInput] = useState('');
  const [billOrderIdInput, setBillOrderIdInput] = useState('');
  const [billItems, setBillItems] = useState<Array<{
    id: string;
    article: string;
    size: string;
    qty: string;
    rate: string;
  }>>([]);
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
  const [payAmountInput, setPayAmountInput] = useState('');
  const [payDateInput, setPayDateInput] = useState(new Date().toISOString().slice(0, 10));
  const [payDescInput, setPayDescInput] = useState('');
  const { isLocked: isSavingExportPayment, runWithLock: runWithExportPaymentLock } = useSubmitLock(2000);

  // Add / Edit Receive Bill Modal State (Exact 1-to-1 Match with Export Bill with Orange Theme)
  const [isAddReceiveBillOpen, setIsAddReceiveBillOpen] = useState(false);
  const [editingReceiveBillId, setEditingReceiveBillId] = useState<string | null>(null);
  const [rcvScope, setRcvScope] = useState<'export' | 'local'>('export');
  const [rcvEntryMode, setRcvEntryMode] = useState<'automatic' | 'manual'>('automatic');
  const [rcvPartyId, setRcvPartyId] = useState('');
  const [rcvBillNo, setRcvBillNo] = useState('');
  const [rcvBillDate, setRcvBillDate] = useState(new Date().toISOString().slice(0, 10));
  const [rcvOrderId, setRcvOrderId] = useState('');
  const [rcvOrderNo, setRcvOrderNo] = useState('');
  const [rcvItems, setRcvItems] = useState<
    Array<{ id: string; article: string; size: string; qty: string; rate: string }>
  >([{ id: 'rcv-row-1', article: '', size: '', qty: '', rate: '' }]);
  const [rcvMarkPaid, setRcvMarkPaid] = useState(false);
  const [rcvRateError, setRcvRateError] = useState('');
  const [rcvDesc, setRcvDesc] = useState('');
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

  // Print Document Payload
  const [printDoc, setPrintDoc] = useState<
    | { kind: 'ledger'; party: Party }
    | { kind: 'bill'; bill: ExportBill }
    | null
  >(null);

  // Separate Local vs Export parties strictly (never mixed)
  const localParties = useMemo(
    () =>
      parties.filter(p =>
        p.ledgerScope ? p.ledgerScope === 'local' : p.type !== 'buyer'
      ),
    [parties]
  );

  const exportParties = useMemo(
    () =>
      parties.filter(p =>
        p.ledgerScope ? p.ledgerScope === 'export' : p.type === 'buyer'
      ),
    [parties]
  );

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

  // Strict scope separation for Bills & Receive Bills (Local vs Export never mix)
  const scopedExportBills = useMemo(
    () => exportBills.filter(b => b.ledgerScope !== 'local'),
    [exportBills]
  );

  const scopedLocalBills = useMemo(
    () => exportBills.filter(b => b.ledgerScope === 'local'),
    [exportBills]
  );

  const scopedExportReceiveBills = useMemo(
    () => receiveBills.filter(r => r.ledgerScope !== 'local'),
    [receiveBills]
  );

  const scopedLocalReceiveBills = useMemo(
    () => receiveBills.filter(r => r.ledgerScope === 'local'),
    [receiveBills]
  );

  // Auto-lock Export Ledger after 10 minutes of inactivity
  useEffect(() => {
    if (!isExportUnlocked) return;

    lastActivityRef.current = Date.now();
    const touch = () => {
      lastActivityRef.current = Date.now();
    };

    const events = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll'];
    events.forEach(ev => window.addEventListener(ev, touch, { passive: true }));

    const timer = window.setInterval(() => {
      if (Date.now() - lastActivityRef.current >= EXPORT_INACTIVITY_MS) {
        setIsExportUnlocked(false);
        setExportView('list');
        setSelectedExportPartyId(null);
        setSelectedBillDetail(null);
        setPreviewBill(null);
        setIsAddExportCompanyOpen(false);
        setIsAddExportBillOpen(false);
        setIsAddExportPaymentOpen(false);
        setIsPartySettingsOpen(false);
        setIsReminderModalOpen(false);
        setIsSmsModalOpen(false);
        setSelectedKhataTx(null);
        setLedgerMode(prev => (prev === 'export' ? 'home' : prev));
        showToast('Export Ledger auto-locked after 10 minutes of inactivity', 'error');
      }
    }, 10000);

    return () => {
      events.forEach(ev => window.removeEventListener(ev, touch));
      window.clearInterval(timer);
    };
  }, [isExportUnlocked, showToast]);

  // Deep link to specific Export Bill (e.g. from Order Detail header badge)
  useEffect(() => {
    if (!selectedExportBillId) return;
    const matched = exportBills.find(b => b.id === selectedExportBillId);
    if (isExportUnlocked) {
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
    } else {
      setAdminKeyInput('');
      setShowAdminKey(false);
      setKeyError('');
      setIsKeyModalOpen(true);
    }
  }, [selectedExportBillId, isExportUnlocked, exportBills, setSelectedExportBillId]);

  // Close open modals on Escape key
  useEffect(() => {
    const hasModal =
      isAddOpen ||
      isKeyModalOpen ||
      isAddExportCompanyOpen ||
      isAddExportBillOpen ||
      isAddExportPaymentOpen ||
      isAddReceiveBillOpen ||
      isConfirmSaveExportBillOpen ||
      isPartySettingsOpen ||
      isReminderModalOpen ||
      isSmsModalOpen ||
      selectedKhataTx ||
      selectedLocalBillDetail ||
      localEntryModalKind ||
      billToCancel ||
      billToMove;
    if (!hasModal) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isConfirmSaveExportBillOpen) setIsConfirmSaveExportBillOpen(false);
        else if (billToCancel) setBillToCancel(null);
        else if (billToMove) setBillToMove(null);
        else if (localEntryModalKind) setLocalEntryModalKind(null);
        else {
          setIsAddOpen(false);
          setIsKeyModalOpen(false);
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
    isAddOpen,
    isKeyModalOpen,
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

  const filteredLocalParties = localParties.filter(p => {
    if (activeTab === 'customer' && p.type !== 'customer') return false;
    if (activeTab === 'supplier' && p.type !== 'supplier') return false;
    if (activeTab === 'cutter_maker' && p.type !== 'cutter_maker') return false;

    if (search.trim()) {
      const q = search.toLowerCase();
      return p.name.toLowerCase().includes(q) || p.phone.toLowerCase().includes(q);
    }
    return true;
  });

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

        let lastActivityDate = (p.createdAt || '').slice(0, 10);
        let lastActivityTs = p.createdAt || '';
        let lastSortKey = toSortableDateTime(lastActivityDate, lastActivityTs);

        activeCompBills.forEach(b => {
          const ts = b.updatedAt || b.createdAt || '';
          const sk = toSortableDateTime(b.date, ts);
          if (sk > lastSortKey) {
            lastSortKey = sk;
            lastActivityDate = b.date || ts.slice(0, 10);
            lastActivityTs = ts;
          }
        });
        compTxs.forEach(t => {
          const ts = t.createdAt || '';
          const sk = toSortableDateTime(t.date, ts);
          if (sk > lastSortKey) {
            lastSortKey = sk;
            lastActivityDate = t.date || ts.slice(0, 10);
            lastActivityTs = ts;
          }
        });

        return {
          party: p,
          category,
          categoryLabel: CATEGORY_LABELS[category],
          billCount: activeCompBills.length,
          billNos: allCompBills.map(b => b.billNo.toLowerCase()),
          totalBill,
          totalReceived,
          balanceDue: liveBalanceByPartyId.get(p.id) ?? (Number(p.openingBalance) || 0),
          lastActivity: lastSortKey,
          lastActivityDate,
          lastActivityTs
        };
      })
      .sort((a, b) => b.lastActivity.localeCompare(a.lastActivity));
  }, [exportParties, scopedExportBills, partyTransactions, liveBalanceByPartyId]);

  // Filtered by Page 1 Category Tabs ([Customers] [Suppliers] [Banks] [All]) + Search (Party Name / Phone / Bill No)
  const exportCompanyRows = useMemo(() => {
    const q = exportSearch.trim().toLowerCase();
    return allExportCompanyRows.filter(row => {
      if (partyCategoryTab !== 'all' && row.category !== partyCategoryTab) return false;
      if (!q) return true;
      return (
        row.party.name.toLowerCase().includes(q) ||
        (row.party.phone || '').toLowerCase().includes(q) ||
        row.billNos.some(bn => bn.includes(q))
      );
    });
  }, [allExportCompanyRows, partyCategoryTab, exportSearch]);

  // Category counts & active tab total summary
  const categoryStats = useMemo(() => {
    const counts = { customer: 0, supplier: 0, bank: 0, all: allExportCompanyRows.length };
    allExportCompanyRows.forEach(r => {
      counts[r.category] += 1;
    });
    const activeRows = partyCategoryTab === 'all'
      ? allExportCompanyRows
      : allExportCompanyRows.filter(r => r.category === partyCategoryTab);
    const netTotal = activeRows.reduce((s, r) => s + r.balanceDue, 0);
    const totalGave = activeRows.reduce((s, r) => s + r.totalBill, 0);
    const totalGot = activeRows.reduce((s, r) => s + r.totalReceived, 0);
    return { counts, netTotal, totalGave, totalGot };
  }, [allExportCompanyRows, partyCategoryTab]);

  const selectedExportParty = useMemo(
    () => exportParties.find(p => p.id === selectedExportPartyId) || null,
    [exportParties, selectedExportPartyId]
  );

  const selectedLocalParty = useMemo(
    () => localParties.find(p => p.id === selectedLocalPartyId) || null,
    [localParties, selectedLocalPartyId]
  );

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
      billAmount: number;
      paymentReceived: number;
      balance: number;
      isOpening?: boolean;
      isReceiveBill?: boolean;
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
        billAmount: opening > 0 ? opening : 0,
        paymentReceived: opening < 0 ? Math.abs(opening) : 0,
        balance: running,
        isOpening: true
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
          description: `Bill Was Deleted - Mal Not Delivered${cb.cancelReason ? ` (${cb.cancelReason})` : ''}`,
          billAmount: 0,
          paymentReceived: 0,
          balance: running,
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
      const isReceiveBill = t.referenceType === 'receive_bill';
      const linkedBill =
        !isReceiveBill && (t.exportBillId || t.referenceId)
          ? scopedExportBills.find(b => b.id === (t.exportBillId || t.referenceId))
          : (!isReceiveBill && t.billNo && t.billNo !== '-'
            ? scopedExportBills.find(b => b.billNo === t.billNo && b.partyId === party.id)
            : undefined);

      let displayTitle = t.description;
      if (isDebit && linkedBill) {
        const itemCount = linkedBill.items?.length || 1;
        displayTitle = `Bill No. ${linkedBill.billNo} - Bill - ${itemCount} Item${itemCount === 1 ? '' : 's'}`;
        if (linkedBill.description && !linkedBill.description.startsWith('Export Bill ')) {
          displayTitle = `${displayTitle} (${linkedBill.description})`;
        }
      } else if (isReceiveBill) {
        displayTitle = [
          `Receive Bill - ${t.billNo || '-'}`,
          t.orderNo ? `Order ${t.orderNo}` : '',
          t.itemCategory || '',
          t.paymentMethod ? `${t.paymentMethod}${t.bankName ? ` (${t.bankName})` : ''}` : ''
        ].filter(Boolean).join(' - ');
      }

      rows.push({
        id: t.id,
        date: t.date,
        createdAt: t.createdAt,
        billNo: t.billNo || linkedBill?.billNo || '-',
        description: formatGloveItemName(displayTitle),
        billAmount: isDebit ? amt : 0,
        paymentReceived: isDebit ? 0 : amt,
        balance: running,
        isReceiveBill,
        rawTx: t,
        linkedBill: isDebit ? linkedBill : undefined
      });
    });

    // Reverse so Newest entry appears at TOP and Oldest at BOTTOM
    return rows.reverse();
  };

  // Dedicated Local Party Statement rows (Credit/Payable = You Gave Red, Debit/Receivable = You Got Green)
  const selectedLocalLedgerRows = useMemo(() => {
    if (!selectedLocalParty) return [];
    const party = selectedLocalParty;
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
      youGave: number; // Credit / Payable (Red)
      youGot: number; // Debit / Receivable (Green)
      balance: number;
      isOpening?: boolean;
      isReceiveBill?: boolean;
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
        youGave: opening < 0 ? Math.abs(opening) : 0,
        youGot: opening > 0 ? opening : 0,
        balance: running,
        isOpening: true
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
          description: `Bill Was Deleted - Mal Not Delivered${cb.cancelReason ? ` (${cb.cancelReason})` : ''}`,
          youGave: 0,
          youGot: 0,
          balance: running,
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
      const isReceiveBill = t.referenceType === 'receive_bill';
      const linkedBill =
        !isReceiveBill && (t.exportBillId || t.referenceId)
          ? scopedLocalBills.find(b => b.id === (t.exportBillId || t.referenceId))
          : (!isReceiveBill && t.billNo && t.billNo !== '-'
            ? scopedLocalBills.find(b => b.billNo === t.billNo && b.partyId === party.id)
            : undefined);

      rows.push({
        id: t.id,
        date: t.date,
        createdAt: t.createdAt,
        billNo: t.billNo || linkedBill?.billNo || '-',
        description: formatGloveItemName(t.description),
        youGave: isDebit ? 0 : amt,
        youGot: isDebit ? amt : 0,
        balance: running,
        isReceiveBill,
        rawTx: t,
        linkedBill
      });
    });

    return rows.reverse();
  }, [selectedLocalParty, partyTransactions, scopedLocalBills]);

  // Chronological running balance oldest->newest, then REVERSED so newest is on TOP
  const selectedExportLedgerRows = useMemo(
    () => buildPartyKhataRows(selectedExportParty),
    [selectedExportParty, partyTransactions, scopedExportBills, exportBills]
  );

  const filteredExportBills = useMemo(() => {
    const q = exportSearch.trim().toLowerCase();
    return scopedExportBills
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
            b.billNo.toLowerCase().includes(q) ||
            (b.companyName || 'Unassigned').toLowerCase().includes(q) ||
            (b.orderNo || '').toLowerCase().includes(q) ||
            (b.description || '').toLowerCase().includes(q)
          );
        }
        return true;
      })
      .slice()
      .sort((a, b) =>
        toSortableDateTime(b.date, b.createdAt).localeCompare(toSortableDateTime(a.date, a.createdAt))
      );
  }, [scopedExportBills, billFilterCompanyId, billFilterStatus, billFilterDateFrom, billFilterDateTo, exportSearch]);

  const filteredExportReceiveBills = useMemo(() => {
    const q = exportSearch.trim().toLowerCase();
    return scopedExportReceiveBills
      .filter(r => {
        if (billFilterStatus === 'cancelled') return false;
        if (billFilterCompanyId === '__unassigned__') {
          if (r.partyId && r.partyId.trim() !== '') return false;
        } else if (billFilterCompanyId !== 'all' && r.partyId !== billFilterCompanyId) {
          return false;
        }
        const status = r.status || 'unpaid';
        if ((billFilterStatus === 'paid' || billFilterStatus === 'unpaid') && status !== billFilterStatus) return false;
        if (billFilterDateFrom && r.date < billFilterDateFrom) return false;
        if (billFilterDateTo && r.date > billFilterDateTo) return false;
        if (q) {
          return (
            r.billNo.toLowerCase().includes(q) ||
            r.partyName.toLowerCase().includes(q) ||
            (r.orderNo || '').toLowerCase().includes(q) ||
            (r.itemCategory || '').toLowerCase().includes(q) ||
            (r.description || '').toLowerCase().includes(q)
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
    return scopedLocalBills
      .filter(b => {
        if (localBillFilterPartyId === '__unassigned__') {
          if (b.partyId && b.partyId.trim() !== '') return false;
        } else if (localBillFilterPartyId !== 'all' && b.partyId !== localBillFilterPartyId) {
          return false;
        }
        if (localBillFilterStatus === 'active' && b.isCancelled) return false;
        if (localBillFilterStatus === 'cancelled' && !b.isCancelled) return false;
        if (localBillFilterStatus === 'paid' && (b.isCancelled || b.status !== 'paid')) return false;
        if (localBillFilterStatus === 'unpaid' && (b.isCancelled || b.status === 'paid')) return false;
        if (localBillDateFrom && b.date < localBillDateFrom) return false;
        if (localBillDateTo && b.date > localBillDateTo) return false;
        if (q) {
          return (
            b.billNo.toLowerCase().includes(q) ||
            (b.companyName || 'Unassigned').toLowerCase().includes(q) ||
            (b.orderNo || '').toLowerCase().includes(q) ||
            (b.description || '').toLowerCase().includes(q)
          );
        }
        return true;
      })
      .slice()
      .sort((a, b) =>
        toSortableDateTime(b.date, b.createdAt).localeCompare(toSortableDateTime(a.date, a.createdAt))
      );
  }, [scopedLocalBills, localBillFilterPartyId, localBillFilterStatus, localBillDateFrom, localBillDateTo, localBillSearch]);

  // Export Card Click Handler (Enforces Admin Key Privacy Lock)
  const handleOpenExportLedger = () => {
    if (isExportUnlocked) {
      lastActivityRef.current = Date.now();
      setLedgerMode('export');
      return;
    }
    setAdminKeyInput('');
    setShowAdminKey(false);
    setKeyError('');
    setIsKeyModalOpen(true);
  };

  const handleVerifyExportKey = (e: React.FormEvent) => {
    e.preventDefault();
    const expectedKey = (settings.exportLedgerKey || '1234').trim();
    if (adminKeyInput.trim() === expectedKey) {
      setKeyError('');
      setAdminKeyInput('');
      setIsKeyModalOpen(false);
      setIsExportUnlocked(true);
      lastActivityRef.current = Date.now();
      setLedgerMode('export');
      if (selectedExportBillId) {
        const matched = exportBills.find(b => b.id === selectedExportBillId);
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
      } else {
        setExportView('list');
      }
      showToast('Export Ledger Unlocked');
    } else {
      setKeyError('Galat Key - Aap Export Ledger me nahi ja sakti');
    }
  };

  const handleLockExportLedger = () => {
    setIsExportUnlocked(false);
    setExportView('list');
    setSelectedExportPartyId(null);
    setSelectedBillDetail(null);
    setPreviewBill(null);
    setLedgerMode('home');
    showToast('Export Ledger Locked');
  };

  // Local Party Handlers
  const handleOpenAddLocal = () => {
    setEditingParty(null);
    setName('');
    setPhone('');
    setAddress('');
    setType('customer');
    setOpeningBalance('');
    setIsAddOpen(true);
  };

  const handleOpenEditLocal = (p: Party) => {
    setEditingParty(p);
    setName(p.name);
    setPhone(p.phone);
    setAddress(p.address || '');
    setType(p.type);
    setOpeningBalance(p.openingBalance ? p.openingBalance.toString() : '');
    setIsAddOpen(true);
  };

  const handleSubmitLocal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    await runWithLocalPartyLock(async () => {
      if (editingParty) {
        updateParty(editingParty.id, {
          name,
          phone,
          address: address || undefined,
          type,
          ledgerScope: 'local'
        });
      } else {
        addParty({
          name,
          phone,
          address: address || undefined,
          type,
          ledgerScope: 'local',
          openingBalance: parseFloat(openingBalance) || 0
        });
      }
      setIsAddOpen(false);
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

  const handleOpenAddExportCompany = () => {
    setExpCompName('');
    setExpCompPhone('');
    setExpCompAddress('');
    setExpCompCategory(
      partyCategoryTab === 'supplier' || partyCategoryTab === 'bank' || partyCategoryTab === 'customer'
        ? partyCategoryTab
        : 'customer'
    );
    setExpCompOpening('');
    setIsAddExportCompanyOpen(true);
  };

  const handleSubmitExportCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!expCompName.trim()) return;
    await runWithExportCompanyLock(async () => {
      addParty({
        name: expCompName.trim(),
        phone: expCompPhone.trim(),
        address: expCompAddress.trim() || undefined,
        type: expCompCategory === 'supplier' ? 'supplier' : 'buyer',
        ledgerScope: 'export',
        exportCategory: expCompCategory,
        openingBalance: parseFloat(expCompOpening) || 0
      });
      setIsAddExportCompanyOpen(false);
    });
  };

  const handleOpenPartySettings = (party: Party) => {
    setEditPartyName(party.name);
    setEditPartyPhone(party.phone || '');
    setEditPartyAddress(party.address || '');
    setEditPartyCategory(getPartyExportCategory(party));
    setEditPartyDueDate(party.dueDate || '');
    setEditPartyReminderNote(party.reminderNote || '');
    setIsPartySettingsOpen(true);
  };

  const handleSavePartySettings = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedExportParty || !editPartyName.trim()) return;
    updateParty(selectedExportParty.id, {
      name: editPartyName.trim(),
      phone: editPartyPhone.trim(),
      address: editPartyAddress.trim() || undefined,
      exportCategory: editPartyCategory,
      type: editPartyCategory === 'supplier' ? 'supplier' : 'buyer',
      dueDate: editPartyDueDate || undefined,
      reminderNote: editPartyReminderNote.trim() || undefined
    });
    setIsPartySettingsOpen(false);
  };

  const handleOpenReminderModal = (party: Party) => {
    const seller = getExportSellerName(settings.factoryName);
    const liveBal = getLiveBal(party);
    const statusText = liveBal >= 0 ? 'You will get' : 'You will give';
    const defaultMsg = `Dear ${party.name}, Reminder from ${seller}: Your current ledger balance is ${settings.currency} ${Math.abs(liveBal).toLocaleString()} (${statusText}).${party.dueDate ? ` Due Date: ${formatDDMMYYYY(party.dueDate)}.` : ''} Thank you!`;
    setReminderDateInput(party.reminderDate || party.dueDate || new Date().toISOString().slice(0, 10));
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
    setTxEditDate(tx.date || new Date().toISOString().slice(0, 10));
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
          description: txEditDesc
        });
        setSelectedKhataTx(null);
      } catch (err: any) {
        showToast(err?.message || 'Could not update entry.', 'error');
      }
    });
  };

  const handleDeleteKhataTx = async () => {
    if (!selectedKhataTx || isSavingTxEdit) return;
    await runWithTxEditLock(async () => {
      try {
        await deleteExportTransaction(selectedKhataTx.id);
        setSelectedKhataTx(null);
      } catch (err: any) {
        showToast(err?.message || 'Could not delete entry.', 'error');
      }
    });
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

  const normBillArt = (s?: string) => (s || '').trim().toLowerCase();
  const normBillSz = (s?: string) => (s || '').trim().replace(/^size\s*/i, '').trim().toLowerCase() || 'standard';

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
    const today = new Date().toISOString().slice(0, 10);

    setBillModalScope(scope);
    setEditingExportBillId(null);
    setBillAllowQuickDebitChoice(allowQuickDebit);
    setBillSaveKind(allowQuickDebit ? 'direct_debit' : 'bill');
    setBillEntryMode('automatic');
    setBillEntryType(isGiveParty ? 'give' : 'take');
    setBillCompanyId(defaultPartyId);
    setBillNoInput(autoNo);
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
      { id: `row-${Date.now()}`, article: '', size: '', qty: '', rate: '' }
    ]);
    setDirectDebitAmount('');
    setBillDescInput('');
    setBillMarkPaid(false);
    setBillRateError('');
    setIsConfirmSaveExportBillOpen(false);
    setIsAddExportBillOpen(true);
  };

  const handleOpenEditExportBill = (bill: ExportBill) => {
    const scope: 'export' | 'local' = bill.ledgerScope === 'local' ? 'local' : 'export';
    setBillModalScope(scope);
    setBillAllowQuickDebitChoice(false);
    setEditingExportBillId(bill.id);
    setBillSaveKind('bill');
    setBillEntryMode(bill.entryMode || (bill.items && bill.items.length > 0 ? 'automatic' : 'manual'));
    setBillEntryType(bill.entryType === 'give' ? 'give' : 'take');
    setBillCompanyId(bill.partyId);
    setBillNoInput(bill.billNo);
    setBillDateInput(bill.date || new Date().toISOString().slice(0, 10));
    setBillOrderIdInput(bill.orderId || '');
    setBillOrderNoInput(bill.orderNo || '');
    lastAutoBillSnapshotRef.current = {
      companyId: bill.partyId,
      orderId: bill.orderId || '',
      orderNo: bill.orderNo || '',
      billNo: bill.billNo,
      date: bill.date || new Date().toISOString().slice(0, 10),
      desc: bill.description || ''
    };
    if (bill.items && bill.items.length > 0) {
      setBillItems(
        bill.items.map((it, idx) => ({
          id: it.id || `edit-${idx}-${Date.now()}`,
          article: it.article || '',
          size: it.size || '',
          qty: String(it.qty || ''),
          rate: String(it.rate || '')
        }))
      );
    } else {
      const pairs = Number(bill.totalPairs) || 0;
      const derivedRate = pairs > 0 ? Number((bill.billAmount / pairs).toFixed(2)) : bill.billAmount;
      setBillItems([
        {
          id: `edit-0-${Date.now()}`,
          article: bill.description || 'Export Gloves',
          size: '',
          qty: pairs > 0 ? String(pairs) : '1',
          rate: derivedRate > 0 ? String(derivedRate) : ''
        }
      ]);
    }
    setDirectDebitAmount('');
    setBillDescInput(bill.description || '');
    setBillMarkPaid(bill.status === 'paid');
    setBillRateError('');
    setIsConfirmSaveExportBillOpen(false);
    setIsAddExportBillOpen(true);
  };

  const computedBillTotals = useMemo(() => {
    let totalPairs = 0;
    let totalAmount = 0;
    const rows = billItems.map(it => {
      const qtyNum = Math.max(0, Number(it.qty) || 0);
      const rateNum = Math.max(0, Number(it.rate) || 0);
      const amount = Number((qtyNum * rateNum).toFixed(2));
      totalPairs += qtyNum;
      totalAmount += amount;
      return { ...it, qtyNum, rateNum, amount };
    });
    return {
      rows,
      totalPairs,
      totalAmount: Number(totalAmount.toFixed(2))
    };
  }, [billItems]);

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
          firstMessage = `Baqaya se zyada Bill NAHI bana sakte - Baqaya sirf ${limitRow.remainingQty.toLocaleString()} Pairs hai`;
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
            ? 'Is Order ka Bill Poora Ho Gaya Hai - Baqaya: 0 Pairs'
            : `Baqaya se zyada Bill NAHI bana sakte - Baqaya sirf ${orderBillAnalysis.totalRemainingQty.toLocaleString()} Pairs hai`;
      }
    }

    return {
      hasError: Boolean(firstMessage),
      message: firstMessage,
      offendingRowIds
    };
  }, [orderBillAnalysis, computedBillTotals]);

  const executeSaveDirectDebit = async (party: Party, amt: number, dateStr: string) => {
    await runWithExportBillLock(async () => {
      try {
        await addExportDirectDebit({
          partyId: party.id,
          companyName: party.name,
          amount: amt,
          date: dateStr,
          ledgerScope: billModalScope,
          description: billDescInput.trim() || 'You Gave (Cash / Transfer)'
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
          message: 'Ye Payment abhi abhi Enter hui hai, kya dobara Enter karni hai?',
          onConfirm: async () => {
            setDuplicateConfirm(null);
            await executeSaveDirectDebit(party, amt, dateStr);
          }
        });
        return;
      }
      await executeSaveDirectDebit(party, amt, dateStr);
      return;
    }

    if (!billNoInput.trim()) {
      showToast('Enter Bill No.', 'error');
      return;
    }
    if (billOrderIdInput && orderBillAnalysis?.isUndeliveredOrder) {
      setBillRateError('Is Order ka abhi koi Delivery nahi hui (Delivered: 0) - Bill nahi ban sakta');
      showToast('Is Order ka abhi koi Delivery nahi hui (Delivered: 0) - Bill nahi ban sakta', 'error');
      return;
    }
    if (orderBillAnalysis && orderBillAnalysis.rows.length > 0) {
      if (orderBillAnalysis.totalRemainingQty <= 0 && computedBillTotals.totalPairs > 0) {
        setBillRateError('Is Order ka Bill Poora Ho Gaya Hai - Baqaya: 0 Pairs');
        return;
      }
      if (overBaqayaCheck.hasError) {
        setBillRateError(overBaqayaCheck.message);
        return;
      }
    }
    if (orderBillAnalysis?.isFullyBilled && computedBillTotals.totalPairs <= 0) {
      setBillRateError('Is Order ka Bill Poora Ho Gaya Hai - Baqaya: 0 Pairs');
      showToast('Is Order ka Bill Poora Ho Gaya Hai - Baqaya: 0 Pairs', 'error');
      return;
    }
    const billableRows = computedBillTotals.rows.filter(r => r.qtyNum > 0);
    if (billableRows.length === 0 || computedBillTotals.totalPairs <= 0) {
      showToast(
        orderBillAnalysis?.isFullyBilled
          ? 'Is Order ka Bill Poora Ho Gaya Hai - Baqaya: 0 Pairs'
          : 'Add at least one item row with quantity greater than 0.',
        'error'
      );
      return;
    }
    if (billableRows.some(r => !r.article.trim())) {
      setBillRateError('Article name likhna zaroori hai');
      return;
    }
    const missingRate = billableRows.some(r => !r.rate.trim() || r.rateNum <= 0);
    if (missingRate) {
      setBillRateError('Rate likhna zaroori hai');
      return;
    }
    setBillRateError('');

    const dupBill = findDuplicateBillNo(billNoInput, scopeBills, editingExportBillId || undefined);
    if (dupBill) {
      setDuplicateConfirm({
        title: 'Duplicate Bill No.',
        message: `Bill No. ${billNoInput.trim()} pehle se maujood hai, kya aap dobara banana chahti hain?`,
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
        article: formatGloveItemName(r.article.trim() || (billModalScope === 'local' ? 'Local Gloves' : 'Export Gloves')),
        size: r.size.trim() || 'Standard',
        qty: r.qtyNum,
        rate: r.rateNum,
        amount: r.amount
      }));

    if (validItems.length === 0 || computedBillTotals.totalAmount <= 0) {
      setBillRateError('Rate likhna zaroori hai');
      setIsConfirmSaveExportBillOpen(false);
      return;
    }

    await runWithExportBillLock(async () => {
      try {
        if (editingExportBillId) {
          const updated = await updateExportBill(editingExportBillId, {
            partyId: targetPartyId,
            companyName: targetPartyName,
            billNo: billNoInput.trim(),
            date: billDateInput || new Date().toISOString().slice(0, 10),
            orderId: targetOrderId,
            orderNo: targetOrderNo.trim(),
            entryMode: billEntryMode,
            entryType: billEntryType,
            ledgerScope: billModalScope,
            items: validItems,
            totalPairs: computedBillTotals.totalPairs,
            billAmount: computedBillTotals.totalAmount,
            description: billDescInput.trim() || undefined,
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
            orderId: targetOrderId || undefined,
            orderNo: targetOrderNo.trim() || undefined,
            entryMode: billEntryMode,
            entryType: billEntryType,
            ledgerScope: billModalScope,
            items: validItems,
            totalPairs: computedBillTotals.totalPairs,
            billAmount: computedBillTotals.totalAmount,
            description: billDescInput.trim() || undefined,
            markPaid: billMarkPaid
          });
        }
        setIsConfirmSaveExportBillOpen(false);
        setPendingExportBillTransfer(null);
        setIsAddExportBillOpen(false);
        setEditingExportBillId(null);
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
    await deleteExportBill(billToDelete.id);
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
    const today = new Date().toISOString().slice(0, 10);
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
      (scope === 'export' ? selectedExportPartyId : '') ||
      scopeParties[0]?.id ||
      '';
    setPayModalScope(scope);
    setPayCompanyId(defaultPartyId);
    setPayBillId(presetBill?.id || '');
    const remainingForBill = presetBill
      ? Math.max(0, presetBill.billAmount - (presetBill.paidAmount || 0))
      : 0;
    setPayAmountInput(remainingForBill > 0 ? String(remainingForBill) : '');
    setPayDateInput(new Date().toISOString().slice(0, 10));
    setPayDescInput(presetBill ? `Payment Received - ${presetBill.billNo}` : 'cash wasool');
    setIsAddExportPaymentOpen(true);
  };

  const executeSaveExportPayment = async (
    party: Party,
    amount: number,
    dateStr: string,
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
          billNo: matchedBill?.billNo,
          ledgerScope: payModalScope,
          description: payDescInput.trim() || 'cash wasool'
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

    const matchedBill = payBillId ? scopeBills.find(b => b.id === payBillId) : undefined;
    const dateStr = payDateInput || new Date().toISOString().slice(0, 10);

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
        message: 'Ye Payment abhi abhi Enter hui hai, kya dobara Enter karni hai?',
        onConfirm: async () => {
          setDuplicateConfirm(null);
          await executeSaveExportPayment(party, amount, dateStr, matchedBill);
        }
      });
      return;
    }

    await executeSaveExportPayment(party, amount, dateStr, matchedBill);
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
    let totalAmount = 0;
    const rows = rcvItems.map(it => {
      const qtyNum = Math.max(0, Number(it.qty) || 0);
      const rateNum = Math.max(0, Number(it.rate) || 0);
      const amount = Number((qtyNum * rateNum).toFixed(2));
      totalPairs += qtyNum;
      totalAmount += amount;
      return { ...it, qtyNum, rateNum, amount };
    });
    return {
      rows,
      totalPairs,
      totalAmount: Number(totalAmount.toFixed(2))
    };
  }, [rcvItems]);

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
          firstMessage = `Baqaya se zyada Bill NAHI bana sakte - Baqaya sirf ${limitRow.remainingQty.toLocaleString()} Pairs hai`;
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
            ? 'Is Order ka Bill Poora Ho Gaya Hai - Baqaya: 0 Pairs'
            : `Baqaya se zyada Bill NAHI bana sakte - Baqaya sirf ${orderRcvBillAnalysis.totalRemainingQty.toLocaleString()} Pairs hai`;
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
    const today = new Date().toISOString().slice(0, 10);
    const autoNo = getNextReceiveBillNo();

    setEditingReceiveBillId(null);
    setRcvScope(scope);
    setRcvEntryMode('automatic');
    setRcvPartyId(defaultPartyId);
    setRcvBillNo(autoNo);
    setRcvBillDate(today);
    setRcvOrderId('');
    setRcvOrderNo('');
    setRcvItems([{ id: `rcv-row-${Date.now()}`, article: '', size: '', qty: '', rate: '' }]);
    setRcvMarkPaid(false);
    setRcvRateError('');
    setRcvDesc('');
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
    const billDate = rb.date || rb.receiveDate || new Date().toISOString().slice(0, 10);

    setEditingReceiveBillId(rb.id);
    setRcvScope(scope);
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
      const derivedRate = pairs > 0 ? Number((rb.amount / pairs).toFixed(2)) : rb.rate || rb.amount;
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
    setRcvMarkPaid(rb.status === 'paid');
    setRcvRateError('');
    setRcvDesc(rb.description || '');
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

    if (validItems.length === 0 || computedRcvTotals.totalAmount <= 0) {
      setRcvRateError('Rate likhna zaroori hai');
      return;
    }

    await runWithReceiveBillLock(async () => {
      try {
        const billDate = rcvBillDate || new Date().toISOString().slice(0, 10);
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
          totalPairs: computedRcvTotals.totalPairs,
          amount: computedRcvTotals.totalAmount,
          markPaid: rcvMarkPaid,
          description: rcvDesc.trim() || undefined
        };

        if (editingReceiveBillId) {
          const updated = await updateReceiveBill(editingReceiveBillId, payload);
          if (selectedReceiveBillDetail?.id === editingReceiveBillId) {
            setSelectedReceiveBillDetail(updated);
          }
        } else {
          await addReceiveBill(payload);
        }
        setEditingReceiveBillId(null);
        setIsAddReceiveBillOpen(false);
      } catch (err: any) {
        showToast(err?.message || 'Receive Bill save nahi ho saka.', 'error');
      }
    });
  };

  const handleSubmitReceiveBill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingReceiveBill) return;
    if (!rcvBillNo.trim()) {
      showToast('Enter Bill No.', 'error');
      return;
    }
    if (rcvOrderId && orderRcvBillAnalysis?.isUndeliveredOrder) {
      setRcvRateError('Is Order ka abhi koi Delivery nahi hui (Delivered: 0) - Bill nahi ban sakta');
      showToast('Is Order ka abhi koi Delivery nahi hui (Delivered: 0) - Bill nahi ban sakta', 'error');
      return;
    }
    if (orderRcvBillAnalysis && orderRcvBillAnalysis.rows.length > 0) {
      if (orderRcvBillAnalysis.totalRemainingQty <= 0 && computedRcvTotals.totalPairs > 0) {
        setRcvRateError('Is Order ka Bill Poora Ho Gaya Hai - Baqaya: 0 Pairs');
        return;
      }
      if (overRcvBaqayaCheck.hasError) {
        setRcvRateError(overRcvBaqayaCheck.message);
        return;
      }
    }
    if (orderRcvBillAnalysis?.isFullyBilled && computedRcvTotals.totalPairs <= 0) {
      setRcvRateError('Is Order ka Bill Poora Ho Gaya Hai - Baqaya: 0 Pairs');
      showToast('Is Order ka Bill Poora Ho Gaya Hai - Baqaya: 0 Pairs', 'error');
      return;
    }

    const activeRows = computedRcvTotals.rows.filter(r => r.qtyNum > 0);
    if (activeRows.length === 0 || computedRcvTotals.totalPairs <= 0) {
      showToast(
        orderRcvBillAnalysis?.isFullyBilled
          ? 'Is Order ka Bill Poora Ho Gaya Hai - Baqaya: 0 Pairs'
          : 'Add at least one item row with quantity greater than 0.',
        'error'
      );
      return;
    }
    if (activeRows.some(r => !r.article.trim())) {
      setRcvRateError('Article name likhna zaroori hai');
      return;
    }
    if (activeRows.some(r => !r.rate.trim() || r.rateNum <= 0)) {
      setRcvRateError('Rate likhna zaroori hai');
      return;
    }
    setRcvRateError('');

    const targetPartyId = rcvSelectedParty?.id || rcvLegacyCutterFallback?.id || '';
    const targetPartyName = rcvSelectedParty?.name || rcvLegacyCutterFallback?.name || 'Unassigned';
    const scopeRcvBills = rcvScope === 'local' ? scopedLocalReceiveBills : scopedExportReceiveBills;
    const dupBill = findDuplicateBillNo(rcvBillNo, scopeRcvBills, editingReceiveBillId || undefined);
    if (dupBill) {
      setDuplicateConfirm({
        title: 'Duplicate Bill No.',
        message: `Bill No. ${rcvBillNo.trim()} pehle se maujood hai, kya aap dobara banana chahti hain?`,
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
          cancelBillReasonInput.trim() || 'Delivery Deleted by Mistake'
        );
        if (selectedBillDetail?.id === updated.id) setSelectedBillDetail(updated);
        if (selectedLocalBillDetail?.id === updated.id) setSelectedLocalBillDetail(updated);
        if (previewBill?.id === updated.id) setPreviewBill(updated);
        setBillToCancel(null);
        setCancelBillReasonInput('Delivery Deleted by Mistake');
      } catch (err: any) {
        showToast(err?.message || 'Could not cancel bill.', 'error');
      }
    });
  };

  const handleOpenLocalEntryModal = (kind: 'you_gave' | 'you_got') => {
    setLocalEntryBillNo('');
    setLocalEntryAmount('');
    setLocalEntryDesc('');
    setLocalEntryDate(new Date().toISOString().slice(0, 10));
    setLocalEntryModalKind(kind);
  };

  const handleSubmitLocalEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLocalParty || !localEntryModalKind || isSavingLocalEntry) return;
    const amt = parseFloat(localEntryAmount) || 0;
    if (!localEntryBillNo.trim()) {
      showToast('Bill No. likhna zaroori hai.', 'error');
      return;
    }
    if (amt <= 0) {
      showToast('Enter a valid amount greater than 0.', 'error');
      return;
    }
    if (!localEntryDesc.trim()) {
      showToast('Details / Comment likhna zaroori hai.', 'error');
      return;
    }
    await runWithLocalEntryLock(async () => {
      try {
        await addLocalLedgerEntry({
          partyId: selectedLocalParty.id,
          partyName: selectedLocalParty.name,
          entryKind: localEntryModalKind,
          billNo: localEntryBillNo.trim(),
          amount: amt,
          date: localEntryDate || new Date().toISOString().slice(0, 10),
          description: localEntryDesc.trim()
        });
        setLocalEntryModalKind(null);
      } catch (err: any) {
        showToast(err?.message || 'Entry save nahi ho saki.', 'error');
      }
    });
  };

  const handleSendBillWhatsApp = (bill: ExportBill) => {
    const buyer = exportParties.find(p => p.id === bill.partyId);
    const seller = getExportSellerName(settings.factoryName);
    const itemsSummary = (bill.items || [])
      .map((it, i) => `${i + 1}. ${formatGloveItemName(it.article)}${it.size && it.size !== 'Standard' ? ` (${it.size})` : ''} — ${it.qty} x ${it.rate} = ${settings.currency} ${it.amount.toLocaleString()}`)
      .join('\n');
    const cleanDesc = formatGloveItemName(bill.description);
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

  const liveSelectedBillDetail = selectedBillDetail
    ? exportBills.find(b => b.id === selectedBillDetail.id) || selectedBillDetail
    : null;
  const liveSelectedLocalBillDetail = selectedLocalBillDetail
    ? exportBills.find(b => b.id === selectedLocalBillDetail.id) || selectedLocalBillDetail
    : null;
  const livePreviewBill = previewBill
    ? exportBills.find(b => b.id === previewBill.id) || previewBill
    : null;

  return (
    <>
      {/* Screen Container (hidden during print) */}
      <div className="no-print space-y-6 max-w-7xl mx-auto">
        {/* =====================================================================
            HOME SCREEN: 2 CENTERED BIG CARDS ONLY (NO PARTY LIST ON FIRST SCREEN)
            ===================================================================== */}
        {ledgerMode === 'home' && (
          <div className="min-h-[70vh] flex flex-col items-center justify-center py-8 px-2">
            <div className="text-center mb-8 space-y-2">
              <div className="inline-flex items-center gap-2 rounded-full bg-slate-100 border border-slate-200 px-3.5 py-1 text-xs font-bold text-slate-700">
                <BookOpen className="w-4 h-4 text-blue-600" />
                <span>Ledger Book (Khata)</span>
              </div>
              <h2 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
                Choose Ledger Workspace
              </h2>
              <p className="text-xs sm:text-sm text-slate-500">
                Select Local or Export to continue
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 w-full max-w-4xl">
              {/* Card 1: LOCAL LEDGER */}
              <button
                type="button"
                onClick={() => setLedgerMode('local')}
                className="group text-left bg-white hover:bg-blue-50/40 rounded-3xl border-2 border-slate-200 hover:border-blue-500 p-7 sm:p-8 shadow-sm hover:shadow-xl transition-all cursor-pointer flex flex-col justify-between gap-6"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="w-14 h-14 rounded-2xl bg-blue-100 text-blue-700 flex items-center justify-center group-hover:bg-blue-600 group-hover:text-white transition-colors">
                    <Building2 className="w-7 h-7" />
                  </div>
                  <span className="rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-[11px] font-black text-emerald-700">
                    Open Access
                  </span>
                </div>

                <div>
                  <h3 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight group-hover:text-blue-700 transition-colors">
                    LOCAL LEDGER
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-500 mt-1.5">
                    For Local Parties / Local Bills &bull; Leather Suppliers &bull; Cutter Makers
                  </p>
                </div>

                {/* Separate Local Summary Strip (Never mixed with Export) */}
                <div className="grid grid-cols-2 gap-3 pt-4 border-t border-slate-100">
                  <div className="rounded-xl bg-slate-50 px-3 py-2 border border-slate-200/70">
                    <span className="text-[10px] font-bold uppercase text-slate-500 block">Local Parties</span>
                    <span className="text-sm font-black font-mono text-slate-900">{localParties.length}</span>
                  </div>
                  <div className="rounded-xl bg-blue-50/70 px-3 py-2 border border-blue-200/70">
                    <span className="text-[10px] font-bold uppercase text-blue-700 block">Local Net Position</span>
                    <span className="text-sm font-black font-mono text-blue-900">
                      {formatCurrency(localNetBalance, settings.currency)}
                    </span>
                  </div>
                </div>
              </button>

              {/* Card 2: EXPORT LEDGER (Light Blue/White Theme • Admin Key Protected) */}
              <button
                type="button"
                onClick={handleOpenExportLedger}
                className="group text-left bg-white hover:bg-blue-50/50 rounded-3xl border-2 border-blue-200 hover:border-blue-600 p-7 sm:p-8 shadow-sm hover:shadow-xl transition-all cursor-pointer flex flex-col justify-between gap-6"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="w-14 h-14 rounded-2xl bg-blue-100 text-blue-700 flex items-center justify-center group-hover:bg-blue-600 group-hover:text-white transition-colors">
                    <Globe2 className="w-7 h-7" />
                  </div>
                  <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-black border ${
                    isExportUnlocked
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-blue-50 text-blue-700 border-blue-200'
                  }`}>
                    {isExportUnlocked ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                    <span>{isExportUnlocked ? 'Unlocked' : 'Private • Admin Key'}</span>
                  </span>
                </div>

                <div>
                  <h3 className="text-xl sm:text-2xl font-black tracking-tight flex items-center gap-2.5 text-slate-900 group-hover:text-blue-700 transition-colors">
                    <span>EXPORT LEDGER</span>
                    <Lock className="w-5 h-5 text-blue-600 shrink-0" />
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-500 mt-1.5">
                    For Export Parties / Export Bills &bull; Confidential Buyer Accounts
                  </p>
                </div>

                {/* Protected Export Footer (Never exposes confidential amounts while locked) */}
                <div className="grid grid-cols-2 gap-3 pt-4 border-t border-slate-100">
                  <div className="rounded-xl bg-slate-50 px-3 py-2 border border-slate-200/70">
                    <span className="text-[10px] font-bold uppercase text-slate-500 block">Export Companies</span>
                    <span className="text-sm font-black font-mono text-slate-900">
                      {isExportUnlocked ? exportParties.length : 'Locked'}
                    </span>
                  </div>
                  <div className="rounded-xl bg-blue-50/70 px-3 py-2 border border-blue-200/70">
                    <span className="text-[10px] font-bold uppercase text-blue-700 block">Export Balance Due</span>
                    <span className="text-sm font-black font-mono text-blue-900">
                      {isExportUnlocked ? formatCurrency(exportMetrics.balanceDue, settings.currency) : '••••••'}
                    </span>
                  </div>
                </div>
              </button>
            </div>

            <p className="mt-6 text-xs font-bold uppercase tracking-widest text-slate-400">
              Select Local or Export to continue
            </p>
          </div>
        )}

        {/* =====================================================================
            LOCAL LEDGER VIEW (Local Parties Only — Completely Separate Totals)
            ===================================================================== */}
        {ledgerMode === 'local' && selectedLocalParty && (() => {
          const filteredLocalRows = selectedLocalLedgerRows.filter(row => {
            if (localPartyDateFrom && (!row.date || row.date === '-' || row.date < localPartyDateFrom)) return false;
            if (localPartyDateTo && (!row.date || row.date === '-' || row.date > localPartyDateTo)) return false;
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
          const isRec = localBal > 0;
          const isPay = localBal < 0;
          const totalYouGave = selectedLocalLedgerRows.reduce((s, r) => s + r.youGave, 0);
          const totalYouGot = selectedLocalLedgerRows.reduce((s, r) => s + r.youGot, 0);

          return (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setSelectedLocalPartyId(null)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 shadow-2xs transition cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Back to Local Parties</span>
                </button>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleOpenEditLocal(selectedLocalParty)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <Edit className="w-3.5 h-3.5" />
                    <span>Edit Party</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => triggerPrintLedger(selectedLocalParty)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Print Statement</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenAddExportBill(selectedLocalParty.id, false, 'local')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>+ Add Local Bill</span>
                  </button>
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden flex flex-col">
                {/* Party Header & Live Balance */}
                <div className="px-4 sm:px-6 py-4 bg-blue-50/70 border-b border-blue-200 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg sm:text-xl font-black text-slate-900">{selectedLocalParty.name}</h2>
                      <span className="px-2.5 py-0.5 rounded-full bg-white border border-blue-200 text-[10px] font-bold uppercase text-blue-700">
                        {selectedLocalParty.type.replace('_', ' ')}
                      </span>
                    </div>
                    <div className="text-xs text-slate-600 mt-1 flex flex-wrap items-center gap-3">
                      {selectedLocalParty.phone && <span className="font-mono">{selectedLocalParty.phone}</span>}
                      {selectedLocalParty.address && <span>&bull; {selectedLocalParty.address}</span>}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-4">
                    <div className="hidden sm:grid grid-cols-2 gap-2.5">
                      <div className="bg-white rounded-xl border border-rose-200 px-3 py-1.5 text-right">
                        <span className="text-[10px] font-bold uppercase text-rose-600 block">You Gave</span>
                        <span className="text-xs font-black font-mono text-rose-700">{formatCurrency(totalYouGave, settings.currency)}</span>
                      </div>
                      <div className="bg-white rounded-xl border border-emerald-200 px-3 py-1.5 text-right">
                        <span className="text-[10px] font-bold uppercase text-emerald-700 block">You Got</span>
                        <span className="text-xs font-black font-mono text-emerald-700">{formatCurrency(totalYouGot, settings.currency)}</span>
                      </div>
                    </div>
                    <div className="text-right">
                      <span className="text-[10px] font-bold uppercase text-slate-500 block">Current Balance</span>
                      <div className={`text-xl sm:text-2xl font-black font-mono tabular-nums ${
                        isRec ? 'text-emerald-700' : isPay ? 'text-rose-600' : 'text-slate-700'
                      }`}>
                        {formatCurrency(Math.abs(localBal), settings.currency)}
                      </div>
                      <div className={`text-xs font-bold ${
                        isRec ? 'text-emerald-600' : isPay ? 'text-rose-600' : 'text-slate-500'
                      }`}>
                        {isRec ? "You'll Receive" : isPay ? "You'll Pay" : 'Settled'}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Search & Date Filter */}
                <div className="px-4 sm:px-6 py-3 bg-slate-50/70 border-b border-slate-200 grid grid-cols-1 sm:grid-cols-4 gap-2.5 text-xs">
                  <div className="sm:col-span-2 relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      placeholder="Search by Bill No., Description, or Date..."
                      value={localPartyKhataSearch}
                      onChange={e => setLocalPartyKhataSearch(e.target.value)}
                      className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 bg-white focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                  <input
                    type="date"
                    value={localPartyDateFrom}
                    onChange={e => setLocalPartyDateFrom(e.target.value)}
                    className="px-3 py-2 rounded-xl border border-slate-300 bg-white"
                  />
                  <div className="flex items-center gap-2">
                    <input
                      type="date"
                      value={localPartyDateTo}
                      onChange={e => setLocalPartyDateTo(e.target.value)}
                      className="flex-1 px-3 py-2 rounded-xl border border-slate-300 bg-white"
                    />
                    {(localPartyKhataSearch || localPartyDateFrom || localPartyDateTo) && (
                      <button
                        type="button"
                        onClick={() => {
                          setLocalPartyKhataSearch('');
                          setLocalPartyDateFrom('');
                          setLocalPartyDateTo('');
                        }}
                        className="px-2.5 py-2 rounded-xl border border-slate-300 bg-white font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                </div>

                {/* Local Statement Table: Date | Bill No. | Description / Comment | You Gave (Credit/Payable) | You Got (Debit/Receivable) | Balance */}
                <DragScrollDiv className="overflow-x-auto">
                  {filteredLocalRows.length === 0 ? (
                    <div className="py-16 text-center text-slate-400 text-xs sm:text-sm">
                      <FileText className="w-9 h-9 text-slate-300 mx-auto mb-2" />
                      <p>No transactions recorded yet for this party.</p>
                    </div>
                  ) : (
                    <table className="w-full text-left text-xs sm:text-sm">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase text-[11px]">
                        <tr>
                          <th className="py-3 px-4">Date</th>
                          <th className="py-3 px-4">Bill No.</th>
                          <th className="py-3 px-4">Description / Comment</th>
                          <th className="py-3 px-4 text-right text-rose-600">You Gave (Credit/Payable)</th>
                          <th className="py-3 px-4 text-right text-emerald-700">You Got (Debit/Receivable)</th>
                          <th className="py-3 px-4 text-right">Balance</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredLocalRows.map(row => {
                          const clickable = Boolean(row.linkedBill || row.rawTx);
                          return (
                            <tr
                              key={row.id}
                              onClick={() => {
                                if (row.linkedBill) {
                                  const lb = row.linkedBill;
                                  requestBillUnlock(() => setSelectedLocalBillDetail(lb));
                                } else if (row.isReceiveBill && row.rawTx?.receiveBillId) {
                                  const rb = receiveBills.find(r => r.id === row.rawTx!.receiveBillId);
                                  if (rb) requestBillUnlock(() => setSelectedReceiveBillDetail(rb));
                                } else if (row.rawTx && !row.isReceiveBill) {
                                  handleOpenEditKhataTx(row.rawTx);
                                }
                              }}
                              className={`${
                                row.isCancelled
                                  ? 'bg-rose-50/50 hover:bg-rose-50/80'
                                  : row.isReceiveBill
                                    ? 'bg-orange-50/75 border-l-4 border-l-orange-500 hover:bg-orange-100/60'
                                    : row.isOpening
                                      ? 'bg-slate-50/70'
                                      : clickable
                                        ? 'hover:bg-blue-50/50'
                                        : ''
                              } ${clickable ? 'cursor-pointer' : ''} transition`}
                            >
                              <td className="py-3 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                                {row.date && row.date !== '-' ? formatDDMMYYYY(row.date) : 'Opening'}
                              </td>
                              <td className="py-3 px-4 font-mono font-bold whitespace-nowrap">
                                <span className={row.isCancelled ? 'line-through text-rose-700' : 'text-blue-700'}>
                                  {row.billNo || '-'}
                                </span>
                              </td>
                              <td className="py-3 px-4 font-semibold text-slate-900">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {row.isCancelled && (
                                    <span className="rounded bg-rose-100 border border-rose-300 px-1.5 py-0.5 text-[10px] font-black text-rose-800 uppercase">
                                      Bill Cancelled
                                    </span>
                                  )}
                                  {row.linkedBill && !row.isCancelled && (
                                    <span className="rounded bg-blue-50 border border-blue-200 px-1.5 py-0.5 text-[10px] font-bold text-blue-700">
                                      Bill
                                    </span>
                                  )}
                                  {row.isReceiveBill && (
                                    <span className="rounded bg-orange-100 border border-orange-300 px-1.5 py-0.5 text-[10px] font-bold text-orange-800">
                                      Receive Bill
                                    </span>
                                  )}
                                  <span className={row.isCancelled ? 'text-rose-700 font-bold' : ''}>
                                    {row.description}
                                  </span>
                                </div>
                              </td>
                              <td className="py-3 px-4 text-right font-mono tabular-nums font-black text-rose-600 whitespace-nowrap">
                                {row.isCancelled ? (
                                  <div>
                                    <span>{formatCurrency(0, settings.currency)}</span>
                                    {(row.originalAmount || 0) > 0 && (
                                      <span className="block text-[10px] font-normal line-through text-slate-400">
                                        {formatCurrency(row.originalAmount || 0, settings.currency)}
                                      </span>
                                    )}
                                  </div>
                                ) : row.youGave > 0 ? (
                                  formatCurrency(row.youGave, settings.currency)
                                ) : (
                                  '-'
                                )}
                              </td>
                              <td className="py-3 px-4 text-right font-mono tabular-nums font-black text-emerald-700 whitespace-nowrap">
                                {row.youGot > 0 ? formatCurrency(row.youGot, settings.currency) : '-'}
                              </td>
                              <td className="py-3 px-4 text-right font-mono tabular-nums font-black whitespace-nowrap">
                                <span
                                  className={
                                    row.balance > 0
                                      ? 'text-emerald-700'
                                      : row.balance < 0
                                        ? 'text-rose-600'
                                        : 'text-slate-600'
                                  }
                                >
                                  {formatCurrency(Math.abs(row.balance), settings.currency)}
                                  {row.balance < 0 ? ' (Pay)' : row.balance > 0 ? ' (Rec)' : ''}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </DragScrollDiv>

                {/* Pinned Bottom 2 Large Buttons: Left RED [ YOU GAVE Rs. ] | Right GREEN [ YOU GOT Rs. ] */}
                <div className="p-4 sm:px-6 bg-slate-50 border-t border-slate-200 grid grid-cols-2 gap-3 sticky bottom-0">
                  <button
                    type="button"
                    onClick={() => handleOpenLocalEntryModal('you_gave')}
                    className="w-full py-3.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-black text-xs sm:text-sm shadow-sm cursor-pointer transition"
                  >
                    YOU GAVE {settings.currency} {totalYouGave.toLocaleString()}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenLocalEntryModal('you_got')}
                    className="w-full py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs sm:text-sm shadow-sm cursor-pointer transition"
                  >
                    YOU GOT {settings.currency} {totalYouGot.toLocaleString()}
                  </button>
                </div>
              </div>
            </div>
          );
        })()}

        {ledgerMode === 'local' && !selectedLocalParty && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setLedgerMode('home')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 shadow-2xs transition cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back to Ledger Home</span>
              </button>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 border border-blue-200 px-3 py-1 text-xs font-black text-blue-800">
                <Building2 className="w-3.5 h-3.5" />
                <span>LOCAL LEDGER WORKSPACE</span>
              </span>
            </div>

            {/* Local Top Metrics Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="bg-white rounded-2xl p-5 border border-emerald-100 shadow-xs">
                <span className="text-xs font-bold uppercase tracking-wider text-emerald-700">Local Customer Receivables</span>
                <div className="text-2xl font-black text-emerald-600 mt-1">{formatCurrency(localReceivable, settings.currency)}</div>
                <p className="text-xs text-slate-500 mt-1">Receivable from local customers</p>
              </div>

              <div className="bg-white rounded-2xl p-5 border border-rose-100 shadow-xs">
                <span className="text-xs font-bold uppercase tracking-wider text-rose-700">Local Payables Due</span>
                <div className="text-2xl font-black text-rose-600 mt-1">{formatCurrency(localPayable, settings.currency)}</div>
                <p className="text-xs text-slate-500 mt-1">Payable to suppliers &amp; contractors</p>
              </div>

              <div className="bg-white rounded-2xl p-5 border border-blue-100 shadow-xs">
                <span className="text-xs font-bold uppercase tracking-wider text-blue-700">Local Net Position</span>
                <div className={`text-2xl font-black mt-1 ${localNetBalance >= 0 ? 'text-blue-700' : 'text-amber-700'}`}>
                  {formatCurrency(localNetBalance, settings.currency)}
                </div>
                <p className="text-xs text-slate-500 mt-1">{localNetBalance >= 0 ? 'Surplus receivables' : 'Deficit payables'}</p>
              </div>
            </div>

            {/* Main Local Ledger Workspace Card */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
              <div className="p-4 sm:p-5 border-b border-slate-200 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="font-bold text-slate-900 text-lg">Local Ledger Book</h3>
                    <p className="text-xs text-slate-500">Auto tracks local customer billings, leather shipments, and cutter maker wages</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleOpenAddLocal}
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 transition cursor-pointer whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Local Party</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenAddExportBill(undefined, false, 'local')}
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-xs transition cursor-pointer whitespace-nowrap"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>Add Local Bill</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenAddExportPayment(undefined, undefined, 'local')}
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition cursor-pointer whitespace-nowrap"
                    >
                      <ArrowDownLeft className="w-3.5 h-3.5" />
                      <span>Add Payment</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenAddReceiveBill('local')}
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-orange-500 hover:bg-orange-600 text-white shadow-xs transition cursor-pointer whitespace-nowrap"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>Add Receive Bill</span>
                    </button>
                  </div>
                </div>

                {/* Top 2 Main Tabs: [ Party ] | [ Bill ] */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl w-fit">
                    <button
                      type="button"
                      onClick={() => setLocalMainTab('party')}
                      className={`px-4 py-1.5 rounded-lg text-xs font-black uppercase tracking-wide transition cursor-pointer whitespace-nowrap ${
                        localMainTab === 'party'
                          ? 'bg-blue-600 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Party ({localParties.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setLocalMainTab('bill')}
                      className={`px-4 py-1.5 rounded-lg text-xs font-black uppercase tracking-wide transition cursor-pointer whitespace-nowrap ${
                        localMainTab === 'bill'
                          ? 'bg-blue-600 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Bill ({scopedLocalBills.length})
                    </button>
                  </div>
                </div>

                {/* PARTY TAB FILTERS */}
                {localMainTab === 'party' && (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl overflow-x-auto w-fit">
                      <button
                        type="button"
                        onClick={() => setActiveTab('all')}
                        className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                          activeTab === 'all' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'
                        }`}
                      >
                        All Local ({localParties.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab('customer')}
                        className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                          activeTab === 'customer' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'
                        }`}
                      >
                        Customers ({localParties.filter(p => p.type === 'customer').length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab('supplier')}
                        className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                          activeTab === 'supplier' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'
                        }`}
                      >
                        Leather Suppliers ({localParties.filter(p => p.type === 'supplier').length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab('cutter_maker')}
                        className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                          activeTab === 'cutter_maker' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'
                        }`}
                      >
                        Outside Cutter Makers ({localParties.filter(p => p.type === 'cutter_maker').length})
                      </button>
                    </div>

                    <div className="relative w-full sm:w-72">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                      <input
                        type="text"
                        placeholder="Search local party..."
                        value={search}
                        onChange={e => setSearch(e.target.value)}
                        className="w-full pl-9 pr-3 py-1.5 text-xs rounded-xl border border-slate-300"
                      />
                    </div>
                  </div>
                )}

                {/* BILL TAB HEADER & FILTERS */}
                {localMainTab === 'bill' && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h4 className="font-black text-slate-900 text-base">Local Bills - Tamam Bill</h4>
                        <p className="text-[11px] text-slate-500">Tamam Local Bills ki mukammal list aur Receive Bills</p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            handleOpenAddExportBill(
                              localBillFilterPartyId !== 'all' ? localBillFilterPartyId : undefined,
                              false,
                              'local'
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-xs transition cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>+ Add Local Bill</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleOpenAddReceiveBill(
                              'local',
                              localBillFilterPartyId !== 'all' ? localBillFilterPartyId : undefined
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-orange-500 hover:bg-orange-600 text-white shadow-xs transition cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>+ Receive Bill</span>
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 pt-2 border-t border-slate-100">
                      <div className="relative">
                        <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Search</label>
                        <div className="relative">
                          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
                          <input
                            type="text"
                            placeholder="Bill No, Party, Order..."
                            value={localBillSearch}
                            onChange={e => setLocalBillSearch(e.target.value)}
                            className="w-full pl-8 pr-3 py-1.5 text-xs rounded-xl border border-slate-300 bg-white"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Party / Company</label>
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
                        <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Status</label>
                        <select
                          value={localBillFilterStatus}
                          onChange={e => setLocalBillFilterStatus(e.target.value as any)}
                          className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-300 bg-white font-semibold"
                        >
                          <option value="all">All Bills</option>
                          <option value="active">Active Bills</option>
                          <option value="cancelled">Cancelled Bills</option>
                          <option value="paid">Paid</option>
                          <option value="unpaid">Unpaid</option>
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
                )}
              </div>

              {/* PARTY TAB TABLE */}
              {localMainTab === 'party' && (
                <DragScrollDiv className="overflow-x-auto">
                  {filteredLocalParties.length === 0 ? (
                    <div className="py-16 text-center text-slate-400 text-sm">
                      <BookOpen className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                      <p>No local parties found.</p>
                      <button
                        onClick={handleOpenAddLocal}
                        className="mt-3 text-xs font-bold text-blue-600 hover:underline cursor-pointer"
                      >
                        + Add your first local party
                      </button>
                    </div>
                  ) : (
                    <table className="w-full text-left text-xs sm:text-sm">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                        <tr>
                          <th className="py-3 px-4">Party Name</th>
                          <th className="py-3 px-4">Contact Phone</th>
                          <th className="py-3 px-4">Type</th>
                          <th className="py-3 px-4">Address</th>
                          <th className="py-3 px-4 text-right">Current Balance</th>
                          <th className="py-3 px-4 text-center">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredLocalParties.map(p => {
                          const liveBal = getLiveBal(p);
                          const isRec = liveBal > 0;
                          const isPay = liveBal < 0;

                          return (
                            <tr
                              key={p.id}
                              onClick={() => {
                                setSelectedLocalPartyId(p.id);
                                setLocalPartyKhataSearch('');
                                setLocalPartyDateFrom('');
                                setLocalPartyDateTo('');
                              }}
                              className="hover:bg-blue-50/50 transition cursor-pointer"
                            >
                              <td className="py-3.5 px-4">
                                <button
                                  type="button"
                                  onClick={e => {
                                    e.stopPropagation();
                                    setSelectedLocalPartyId(p.id);
                                    setLocalPartyKhataSearch('');
                                    setLocalPartyDateFrom('');
                                    setLocalPartyDateTo('');
                                  }}
                                  className="font-bold text-slate-900 hover:text-blue-700 text-left cursor-pointer"
                                >
                                  {p.name}
                                </button>
                              </td>
                              <td className="py-3.5 px-4 font-mono text-slate-600">{p.phone || '-'}</td>
                              <td className="py-3.5 px-4">
                                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-slate-100 text-slate-700">
                                  {p.type.replace('_', ' ')}
                                </span>
                              </td>
                              <td className="py-3.5 px-4 text-slate-500 max-w-xs truncate">{p.address || '-'}</td>
                              <td className="py-3.5 px-4 text-right">
                                <span className={`text-base font-black ${
                                  isRec ? 'text-emerald-600' : isPay ? 'text-rose-600' : 'text-slate-500'
                                }`}>
                                  {formatCurrency(liveBal, settings.currency)}
                                </span>
                                <span className="text-[10px] text-slate-400 block">
                                  {isRec ? "You'll Receive" : isPay ? "You'll Pay" : 'Cleared'}
                                </span>
                              </td>
                              <td className="py-3.5 px-4 text-center" onClick={e => e.stopPropagation()}>
                                <div className="flex items-center justify-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const msg = `Dear ${p.name},\nReminder from ${settings.factoryName}: Your current balance is ${settings.currency} ${Math.abs(liveBal)}. Thank you!`;
                                      openWhatsApp(p.phone, msg);
                                    }}
                                    className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 transition cursor-pointer"
                                    title="WhatsApp Balance Reminder"
                                  >
                                    <MessageCircle className="w-4 h-4" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setLocalBillFilterPartyId(p.id);
                                      setLocalMainTab('bill');
                                    }}
                                    className="px-2.5 py-1 rounded-lg text-xs font-bold bg-indigo-50 text-indigo-700 hover:bg-indigo-100 transition cursor-pointer whitespace-nowrap"
                                  >
                                    View Bills
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedLocalPartyId(p.id);
                                      setLocalPartyKhataSearch('');
                                      setLocalPartyDateFrom('');
                                      setLocalPartyDateTo('');
                                    }}
                                    className="px-2.5 py-1 rounded-lg text-xs font-bold bg-blue-50 text-blue-700 hover:bg-blue-100 transition cursor-pointer"
                                  >
                                    Ledger
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleOpenEditLocal(p)}
                                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
                                  >
                                    <Edit className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setPartyToDelete(p)}
                                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 cursor-pointer"
                                    title="Delete Party Permanently"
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
              )}

              {/* BILL TAB TABLE */}
              {localMainTab === 'bill' && (
                <div className="space-y-4">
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
                            <th className="py-3 px-4">Bill No</th>
                            <th className="py-3 px-4">Date</th>
                            <th className="py-3 px-4">Party / Company</th>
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
                            return (
                              <tr
                                key={bill.id}
                                onClick={() => requestBillUnlock(() => setSelectedLocalBillDetail(bill))}
                                className={`${
                                  isCancelled ? 'bg-rose-50/50 hover:bg-rose-50/80' : 'hover:bg-blue-50/40'
                                } transition cursor-pointer`}
                              >
                                <td className="py-3.5 px-4 font-mono font-black">
                                  <span className={isCancelled ? 'line-through text-rose-700' : 'text-blue-700'}>
                                    {bill.billNo}
                                  </span>
                                </td>
                                <td className="py-3.5 px-4 font-mono tabular-nums text-slate-600">{formatDDMMYYYY(bill.date)}</td>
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
                                      Bill Was Deleted - Mal Not Delivered
                                    </span>
                                  )}
                                </td>
                                <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-700">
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
                                <td className="py-3.5 px-4 text-right font-mono tabular-nums font-black text-slate-900">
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
                                <td className="py-3.5 px-4 text-right font-mono tabular-nums text-emerald-700 font-bold">
                                  {formatCurrency(paid, settings.currency)}
                                </td>
                                <td className="py-3.5 px-4 text-right font-mono tabular-nums font-bold text-rose-600">
                                  {formatCurrency(bal, settings.currency)}
                                </td>
                                <td className="py-3.5 px-4 text-xs text-slate-600">
                                  {isCancelled ? 'Cancelled' : bill.status === 'paid' ? 'Paid / Cash' : 'Credit / Ledger'}
                                </td>
                                <td className="py-3.5 px-4 text-center">
                                  {isCancelled ? (
                                    <span className="inline-flex items-center rounded-full border border-rose-300 bg-rose-100 px-2.5 py-0.5 text-[10px] font-black uppercase text-rose-800">
                                      NOT DELIVERED - CANCELLED
                                    </span>
                                  ) : (
                                    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                                      isGive
                                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                                        : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                    }`}>
                                      {isGive ? 'Diya (Purchase)' : 'Liya (Sale)'}
                                    </span>
                                  )}
                                </td>
                                <td className="py-3.5 px-4 text-center" onClick={e => e.stopPropagation()}>
                                  <div className="flex items-center justify-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => requestBillUnlock(() => setSelectedLocalBillDetail(bill))}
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
                      <div className="border-t border-orange-200 bg-orange-50/40 p-4 space-y-2">
                        <div className="flex items-center justify-between">
                          <h5 className="text-xs font-black uppercase tracking-wide text-orange-800">
                            Receive Bills ({filteredRcv.length}) — Bill Receive Kiye Hain
                          </h5>
                        </div>
                        <DragScrollDiv className="overflow-x-auto">
                          <table className="w-full text-left text-xs bg-white rounded-xl border border-orange-200 overflow-hidden">
                            <thead className="bg-orange-50 border-b border-orange-200 text-orange-900 font-bold">
                              <tr>
                                <th className="py-2.5 px-3">Bill No.</th>
                                <th className="py-2.5 px-3">Date</th>
                                <th className="py-2.5 px-3">Company / Party</th>
                                <th className="py-2.5 px-3">Order No.</th>
                                <th className="py-2.5 px-3 text-right">Total Pairs</th>
                                <th className="py-2.5 px-3 text-right">Bill Amount</th>
                                <th className="py-2.5 px-3 text-center">Status</th>
                                <th className="py-2.5 px-3 text-center">Actions</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-orange-100">
                              {filteredRcv.map(rb => {
                                const pairs = rb.totalPairs ?? rb.qty ?? 0;
                                const isPaid = rb.status === 'paid';
                                return (
                                  <tr
                                    key={rb.id}
                                    onClick={() => requestBillUnlock(() => setSelectedReceiveBillDetail(rb))}
                                    className="hover:bg-orange-50/50 cursor-pointer"
                                  >
                                    <td className="py-2.5 px-3 font-mono font-black text-orange-700">{rb.billNo}</td>
                                    <td className="py-2.5 px-3 font-mono text-slate-600">{formatDDMMYYYY(rb.date || rb.receiveDate)}</td>
                                    <td className="py-2.5 px-3 font-bold text-slate-900">{rb.partyName || 'Unassigned'}</td>
                                    <td className="py-2.5 px-3 font-mono text-slate-600">{rb.orderNo || '-'}</td>
                                    <td className="py-2.5 px-3 text-right font-mono text-slate-700">
                                      {pairs > 0 ? pairs.toLocaleString() : '-'}
                                    </td>
                                    <td className="py-2.5 px-3 text-right font-mono font-black text-orange-700">
                                      {formatCurrency(rb.amount, settings.currency)}
                                    </td>
                                    <td className="py-2.5 px-3 text-center">
                                      <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${
                                        isPaid
                                          ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                                          : 'bg-orange-100 text-orange-800 border-orange-300'
                                      }`}>
                                        {isPaid ? 'Paid' : 'Unpaid'}
                                      </span>
                                    </td>
                                    <td className="py-2.5 px-3 text-center" onClick={e => e.stopPropagation()}>
                                      <div className="flex items-center justify-center gap-1.5">
                                        <button
                                          type="button"
                                          onClick={() => requestBillUnlock(() => setSelectedReceiveBillDetail(rb))}
                                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-bold bg-orange-50 text-orange-700 hover:bg-orange-100 cursor-pointer"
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
                                        <button
                                          type="button"
                                          onClick={() => setReceiveBillToDelete(rb)}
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
                        </DragScrollDiv>
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>
          </>
        )}

        {/* =====================================================================
            EXPORT LEDGER VIEW (LIGHT / BLUE / WHITE THEME • 4-PAGE FLOW)
            ===================================================================== */}
        {ledgerMode === 'export' && isExportUnlocked && (
          <div className="space-y-4">
            {/* Persistent Top Ready Buttons Bar */}
            <div className="bg-white rounded-2xl border border-slate-200 p-3.5 sm:p-4 shadow-2xs flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setLedgerMode('home')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-100 transition cursor-pointer whitespace-nowrap"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Ledger Home</span>
                </button>
                <button
                  type="button"
                  onClick={handleLockExportLedger}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-blue-50 hover:bg-blue-100 text-xs font-bold text-blue-700 border border-blue-200 transition cursor-pointer whitespace-nowrap"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>Lock</span>
                </button>
              </div>

              {/* Ready Buttons + ALL PDF - PDF Centre */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setExportView('list');
                    setExportTab('party');
                  }}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border transition cursor-pointer whitespace-nowrap ${
                    exportView === 'list' && exportTab === 'party'
                      ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                      : 'bg-white text-blue-700 border-blue-200 hover:bg-blue-50'
                  }`}
                >
                  <Globe2 className="w-3.5 h-3.5" />
                  <span>Export Ledger</span>
                </button>
                <button
                  type="button"
                  onClick={handleOpenAddExportCompany}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 transition cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Export Company</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenAddExportBill(selectedExportParty?.id)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-xs transition cursor-pointer whitespace-nowrap"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Add Export Bill</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenAddExportPayment(selectedExportParty?.id)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition cursor-pointer whitespace-nowrap"
                >
                  <ArrowDownLeft className="w-3.5 h-3.5" />
                  <span>Add Payment</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenAddReceiveBill('export', selectedExportParty?.id)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-orange-500 hover:bg-orange-600 text-white shadow-xs transition cursor-pointer whitespace-nowrap"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Add Receive Bill</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPdfCenterPartyId(selectedExportParty?.id || exportParties[0]?.id || '');
                    setPdfCenterBillId(
                      previewBill?.id || selectedBillDetail?.id || scopedExportBills[0]?.id || ''
                    );
                    setIsAllPdfCentreOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black bg-white hover:bg-blue-50 text-blue-800 border-2 border-blue-300 shadow-xs transition cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>ALL PDF - PDF Centre</span>
                </button>
              </div>
            </div>

            {/* ===============================================================
                PAGE 1: PARTY LIST & ALL BILLS (LIGHT / BLUE / WHITE THEME)
                =============================================================== */}
            {exportView === 'list' && (
              <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
                {/* Header + PARTY / BILL Switcher */}
                <div className="p-4 sm:p-5 border-b border-slate-200 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <h2 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900">
                        {exportTab === 'party' ? 'PARTY' : 'EXPORT BILLS'}
                      </h2>
                      <span className="rounded-full bg-blue-50 border border-blue-200 px-2.5 py-0.5 text-[11px] font-bold text-blue-700">
                        {exportTab === 'party' ? `${exportCompanyRows.length} Parties` : `${filteredExportBills.length} Bills`}
                      </span>
                    </div>

                    <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
                      <button
                        type="button"
                        onClick={() => setExportTab('party')}
                        className={`px-4 py-1.5 rounded-lg text-xs font-black uppercase tracking-wide transition cursor-pointer whitespace-nowrap ${
                          exportTab === 'party'
                            ? 'bg-blue-600 text-white shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        PARTY ({exportParties.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setExportTab('bill')}
                        className={`px-4 py-1.5 rounded-lg text-xs font-black uppercase tracking-wide transition cursor-pointer whitespace-nowrap ${
                          exportTab === 'bill'
                            ? 'bg-blue-600 text-white shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        ALL BILLS ({scopedExportBills.length})
                      </button>
                    </div>
                  </div>

                  {exportTab === 'party' && (
                    <>
                      {/* 4 Category Tabs: [ Customers ] [ Suppliers ] [ Banks ] [ All ] */}
                      <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1 rounded-xl w-fit">
                        {([
                          { key: 'customer', label: 'Customers', count: categoryStats.counts.customer },
                          { key: 'supplier', label: 'Suppliers', count: categoryStats.counts.supplier },
                          { key: 'bank', label: 'Banks', count: categoryStats.counts.bank },
                          { key: 'all', label: 'All', count: categoryStats.counts.all }
                        ] as const).map(tab => (
                          <button
                            key={tab.key}
                            type="button"
                            onClick={() => setPartyCategoryTab(tab.key)}
                            className={`px-4 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                              partyCategoryTab === tab.key
                                ? 'bg-white text-blue-700 shadow-xs border border-blue-200/70'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {tab.label} ({tab.count})
                          </button>
                        ))}
                      </div>

                      {/* Top Summary Total Box */}
                      <div className="rounded-2xl bg-blue-50/70 border border-blue-200 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div>
                          <span className="text-[11px] font-bold uppercase tracking-wider text-blue-700 block">
                            {partyCategoryTab === 'all'
                              ? 'All Parties Total'
                              : `${CATEGORY_LABELS[partyCategoryTab]}s Total`}
                          </span>
                          <div className="flex flex-wrap items-baseline gap-2.5 mt-1">
                            <span
                              className={`text-2xl sm:text-3xl font-black font-mono tabular-nums ${
                                categoryStats.netTotal >= 0 ? 'text-emerald-700' : 'text-rose-600'
                              }`}
                            >
                              {formatCurrency(Math.abs(categoryStats.netTotal), settings.currency)}
                            </span>
                            <span
                              className={`text-xs sm:text-sm font-black ${
                                categoryStats.netTotal >= 0 ? 'text-emerald-600' : 'text-rose-600'
                              }`}
                            >
                              {categoryStats.netTotal >= 0 ? 'You will get' : 'You will give'}
                            </span>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-3 sm:min-w-[280px]">
                          <div className="bg-white rounded-xl border border-slate-200 px-3.5 py-2">
                            <span className="text-[10px] font-bold uppercase text-slate-500 block">Total You Gave</span>
                            <span className="text-sm font-black font-mono tabular-nums text-rose-600">
                              {formatCurrency(categoryStats.totalGave, settings.currency)}
                            </span>
                          </div>
                          <div className="bg-white rounded-xl border border-slate-200 px-3.5 py-2">
                            <span className="text-[10px] font-bold uppercase text-slate-500 block">Total You Got</span>
                            <span className="text-sm font-black font-mono tabular-nums text-emerald-700">
                              {formatCurrency(categoryStats.totalGot, settings.currency)}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Search Bar (No outer Download PDF button next to Search) */}
                      <div className="relative w-full">
                        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                        <input
                          type="text"
                          placeholder="Search - Party ka Naam / Bill No. likh kar Search karein"
                          value={exportSearch}
                          onChange={e => setExportSearch(e.target.value)}
                          className="w-full pl-10 pr-4 py-2.5 text-xs sm:text-sm rounded-xl border border-slate-300 bg-white focus:border-blue-500 focus:outline-none"
                        />
                      </div>
                    </>
                  )}

                  {/* Extra Filter Bar for ALL BILLS Tab */}
                  {exportTab === 'bill' && (
                    <div className="space-y-3">
                      <div className="relative">
                        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                        <input
                          type="text"
                          placeholder="Search bill no, company, order..."
                          value={exportSearch}
                          onChange={e => setExportSearch(e.target.value)}
                          className="w-full pl-10 pr-4 py-2 text-xs sm:text-sm rounded-xl border border-slate-300 bg-white focus:border-blue-500 focus:outline-none"
                        />
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 pt-2 border-t border-slate-100">
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">By Company</label>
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
                            <option value="active">Active Bills</option>
                            <option value="cancelled">Cancelled Bills</option>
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
                  )}
                </div>

                {/* PAGE 1 LIST: PARTY ROWS (DATE SORTED: NEWEST AT TOP) */}
                {exportTab === 'party' && (
                  <div>
                    {exportCompanyRows.length === 0 ? (
                      <div className="py-16 text-center text-slate-400 text-sm">
                        <Globe2 className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                        <p>No parties found in this view.</p>
                        <button
                          type="button"
                          onClick={handleOpenAddExportCompany}
                          className="mt-3 text-xs font-bold text-blue-600 hover:underline cursor-pointer"
                        >
                          + Add Export Company / Party
                        </button>
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100">
                        {exportCompanyRows.map(row => {
                          const { party, categoryLabel, balanceDue, lastActivityDate, lastActivityTs } = row;
                          const isGet = balanceDue > 0;
                          const isGive = balanceDue < 0;

                          return (
                            <div
                              key={party.id}
                              onClick={() => {
                                setSelectedExportPartyId(party.id);
                                setPartyKhataSearch('');
                                setExportLedgerDateFrom('');
                                setExportLedgerDateTo('');
                                setIsExportDateFilterOpen(false);
                                setExportView('party_khata');
                              }}
                              className="px-4 sm:px-6 py-4 hover:bg-blue-50/50 transition cursor-pointer flex items-center justify-between gap-4"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-black text-sm sm:text-base text-slate-900 truncate">
                                    {party.name}
                                  </span>
                                  {partyCategoryTab === 'all' && (
                                    <span className="px-2 py-0.5 rounded-md bg-slate-100 text-[10px] font-bold uppercase text-slate-600">
                                      {categoryLabel}
                                    </span>
                                  )}
                                  {party.dueDate && (
                                    <span className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-[10px] font-bold text-amber-800">
                                      Due: {formatDDMMYYYY(party.dueDate)}
                                    </span>
                                  )}
                                </div>
                                <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
                                  {formatKhataDateTime(lastActivityDate, lastActivityTs)}
                                </div>
                              </div>

                              <div className="text-right shrink-0">
                                <div className="text-base sm:text-lg font-black font-mono tabular-nums text-slate-900">
                                  {formatCurrency(Math.abs(balanceDue), settings.currency)}
                                </div>
                                <div
                                  className={`text-xs font-bold mt-0.5 ${
                                    isGet
                                      ? 'text-emerald-600'
                                      : isGive
                                        ? 'text-rose-600'
                                        : 'text-slate-400'
                                  }`}
                                >
                                  {isGet ? "You'll Get" : isGive ? "You'll Give" : 'Settled'}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* ALL BILLS TABLE */}
                {exportTab === 'bill' && (
                  <div className="space-y-4">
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
                              <th className="py-3 px-4">Bill No.</th>
                              <th className="py-3 px-4">Date</th>
                              <th className="py-3 px-4">Company</th>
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
                                  className={`${
                                    isCancelled ? 'bg-rose-50/50 hover:bg-rose-50/80' : 'hover:bg-blue-50/40'
                                  } transition cursor-pointer`}
                                >
                                  <td className="py-3.5 px-4 font-mono font-black">
                                    <span className={isCancelled ? 'line-through text-rose-700' : 'text-blue-700'}>
                                      {bill.billNo}
                                    </span>
                                  </td>
                                  <td className="py-3.5 px-4 font-mono tabular-nums text-slate-600">{formatDDMMYYYY(bill.date)}</td>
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
                                        Bill Was Deleted - Mal Not Delivered
                                      </span>
                                    )}
                                  </td>
                                  <td className="py-3.5 px-4 font-mono text-slate-600">{bill.orderNo || '-'}</td>
                                  <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-700">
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
                                  <td className="py-3.5 px-4 text-right font-mono tabular-nums font-black text-slate-900">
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
                                  <td className="py-3.5 px-4 text-center">
                                    {isCancelled ? (
                                      <span className="inline-flex items-center rounded-full border border-rose-300 bg-rose-100 px-2.5 py-0.5 text-[10px] font-black uppercase text-rose-800">
                                        NOT DELIVERED - CANCELLED
                                      </span>
                                    ) : (
                                      <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold uppercase ${
                                        isPaid
                                          ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                                          : 'bg-rose-100 text-rose-800 border-rose-300'
                                      }`}>
                                        {isPaid ? 'Paid' : 'Unpaid'}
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

                    {/* Export Receive Bills Strip (Saved in Receive Khata / All Bills — separate from Export Bills) */}
                    {filteredExportReceiveBills.length > 0 && (
                      <div className="border-t border-orange-200 bg-orange-50/40 p-4 space-y-2">
                        <div className="flex items-center justify-between">
                          <h5 className="text-xs font-black uppercase tracking-wide text-orange-800">
                            Receive Bills ({filteredExportReceiveBills.length}) — Bill Receive Kiye Hain
                          </h5>
                        </div>
                        <DragScrollDiv className="overflow-x-auto">
                          <table className="w-full text-left text-xs bg-white rounded-xl border border-orange-200 overflow-hidden">
                            <thead className="bg-orange-50 border-b border-orange-200 text-orange-900 font-bold">
                              <tr>
                                <th className="py-2.5 px-3">Bill No.</th>
                                <th className="py-2.5 px-3">Date</th>
                                <th className="py-2.5 px-3">Company</th>
                                <th className="py-2.5 px-3">Order No.</th>
                                <th className="py-2.5 px-3 text-right">Total Pairs</th>
                                <th className="py-2.5 px-3 text-right">Bill Amount</th>
                                <th className="py-2.5 px-3 text-center">Status</th>
                                <th className="py-2.5 px-3 text-center">Actions</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-orange-100">
                              {filteredExportReceiveBills.map(rb => {
                                const pairs = rb.totalPairs ?? rb.qty ?? 0;
                                const isPaid = rb.status === 'paid';
                                return (
                                  <tr
                                    key={rb.id}
                                    onClick={() => requestBillUnlock(() => setSelectedReceiveBillDetail(rb))}
                                    className="hover:bg-orange-50/50 cursor-pointer"
                                  >
                                    <td className="py-2.5 px-3 font-mono font-black text-orange-700">{rb.billNo}</td>
                                    <td className="py-2.5 px-3 font-mono text-slate-600">{formatDDMMYYYY(rb.date || rb.receiveDate)}</td>
                                    <td className="py-2.5 px-3 font-bold text-slate-900">{rb.partyName || 'Unassigned'}</td>
                                    <td className="py-2.5 px-3 font-mono text-slate-600">{rb.orderNo || '-'}</td>
                                    <td className="py-2.5 px-3 text-right font-mono text-slate-700">
                                      {pairs > 0 ? pairs.toLocaleString() : '-'}
                                    </td>
                                    <td className="py-2.5 px-3 text-right font-mono font-black text-orange-700">
                                      {formatCurrency(rb.amount, settings.currency)}
                                    </td>
                                    <td className="py-2.5 px-3 text-center">
                                      <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${
                                        isPaid
                                          ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                                          : 'bg-orange-100 text-orange-800 border-orange-300'
                                      }`}>
                                        {isPaid ? 'Paid' : 'Unpaid'}
                                      </span>
                                    </td>
                                    <td className="py-2.5 px-3 text-center" onClick={e => e.stopPropagation()}>
                                      <div className="flex items-center justify-center gap-1.5">
                                        <button
                                          type="button"
                                          onClick={() => requestBillUnlock(() => setSelectedReceiveBillDetail(rb))}
                                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-bold bg-orange-50 text-orange-700 hover:bg-orange-100 cursor-pointer"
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
                                        <button
                                          type="button"
                                          onClick={() => setReceiveBillToDelete(rb)}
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
                        </DragScrollDiv>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* ===============================================================
                PAGE 2: COMPANY / PARTY KHATA PAGE (LIGHT / BLUE / WHITE)
                =============================================================== */}
            {exportView === 'party_khata' && selectedExportParty && (() => {
              const filteredLedgerRows = selectedExportLedgerRows.filter(row => {
                if (exportLedgerDateFrom && (!row.date || row.date === '-' || row.date < exportLedgerDateFrom)) {
                  return false;
                }
                if (exportLedgerDateTo && (!row.date || row.date === '-' || row.date > exportLedgerDateTo)) {
                  return false;
                }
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
              const isGet = partyBal > 0;
              const isGive = partyBal < 0;

              return (
                <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden flex flex-col">
                  {/* Top Header Bar: Company Name + Click here to view settings + Balance */}
                  <div className="px-4 sm:px-6 py-4 bg-blue-50/70 border-b border-blue-200 flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-start gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          setExportView('list');
                          setExportTab('party');
                        }}
                        className="mt-0.5 p-2 rounded-xl bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer shrink-0"
                        title="Back to PARTY List"
                      >
                        <ArrowLeft className="w-4 h-4" />
                      </button>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-lg sm:text-xl font-black text-slate-900">
                            {selectedExportParty.name}
                          </h2>
                          <span className="px-2 py-0.5 rounded-md bg-white border border-blue-200 text-[10px] font-bold uppercase text-blue-700">
                            {CATEGORY_LABELS[getPartyExportCategory(selectedExportParty)]}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleOpenPartySettings(selectedExportParty)}
                          className="inline-flex items-center gap-1 text-xs font-bold text-blue-600 hover:text-blue-800 hover:underline mt-0.5 cursor-pointer"
                        >
                          <SettingsIcon className="w-3 h-3" />
                          <span>Click here to view settings</span>
                        </button>
                      </div>
                    </div>

                    <div className="text-right">
                      <div
                        className={`text-xl sm:text-2xl font-black font-mono tabular-nums ${
                          isGet ? 'text-emerald-700' : isGive ? 'text-rose-600' : 'text-slate-700'
                        }`}
                      >
                        {formatCurrency(Math.abs(partyBal), settings.currency)}
                      </div>
                      <div
                        className={`text-xs font-bold ${
                          isGet ? 'text-emerald-600' : isGive ? 'text-rose-600' : 'text-slate-500'
                        }`}
                      >
                        {isGet ? 'You will get' : isGive ? 'You will give' : 'Settled'}
                      </div>
                    </div>
                  </div>

                  {/* 4 Action Buttons: [ Report ] [ Set Date ] [ Reminder ] [ SMS ] */}
                  <div className="px-4 sm:px-6 py-3 bg-white border-b border-slate-200 grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        downloadExportPartyKhataPdf({
                          party: selectedExportParty,
                          rows: selectedExportLedgerRows,
                          settings
                        });
                        showToast('Party Khata PDF Report downloaded');
                      }}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-xs font-bold transition cursor-pointer whitespace-nowrap"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>Report</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setIsExportDateFilterOpen(prev => !prev)}
                      className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                        isExportDateFilterOpen || exportLedgerDateFrom || exportLedgerDateTo || selectedExportParty.dueDate
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                      }`}
                    >
                      <Calendar className="w-3.5 h-3.5" />
                      <span>Set Date</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleOpenReminderModal(selectedExportParty)}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-bold transition cursor-pointer whitespace-nowrap"
                    >
                      <Bell className="w-3.5 h-3.5" />
                      <span>Reminder</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleOpenSmsModal(selectedExportParty)}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-bold transition cursor-pointer whitespace-nowrap"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>SMS</span>
                    </button>
                  </div>

                  {/* Set Date Panel (Date Range Filter + Payment Due Date) */}
                  {isExportDateFilterOpen && (
                    <div className="px-4 sm:px-6 py-3 bg-blue-50/40 border-b border-blue-100 flex flex-wrap items-end gap-3 text-xs">
                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">Filter From Date</label>
                        <input
                          type="date"
                          value={exportLedgerDateFrom}
                          onChange={e => setExportLedgerDateFrom(e.target.value)}
                          className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">Filter To Date</label>
                        <input
                          type="date"
                          value={exportLedgerDateTo}
                          onChange={e => setExportLedgerDateTo(e.target.value)}
                          className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold uppercase text-blue-700 mb-1">Collection Due Date</label>
                        <input
                          type="date"
                          value={selectedExportParty.dueDate || ''}
                          onChange={e =>
                            updateParty(selectedExportParty.id, {
                              dueDate: e.target.value || undefined
                            })
                          }
                          className="px-3 py-1.5 rounded-lg border border-blue-300 bg-white"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setExportLedgerDateFrom('');
                          setExportLedgerDateTo('');
                        }}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        Clear Filter
                      </button>
                      <button
                        type="button"
                        onClick={() => triggerPrintLedger(selectedExportParty)}
                        className="ml-auto inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white border border-slate-300 font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>Print Statement</span>
                      </button>
                    </div>
                  )}

                  {/* Search inside Party Khata */}
                  <div className="px-4 sm:px-6 py-3 bg-slate-50/70 border-b border-slate-200">
                    <div className="relative">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                      <input
                        type="text"
                        placeholder="Search entries, Bill No., or date..."
                        value={partyKhataSearch}
                        onChange={e => setPartyKhataSearch(e.target.value)}
                        className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-300 bg-white focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* 3-Column Table: Entries | You Gave | You Got (Newest at Top, Oldest at Bottom) */}
                  <DragScrollDiv className="overflow-x-auto">
                    {filteredLedgerRows.length === 0 ? (
                      <div className="py-16 text-center text-slate-400 text-xs sm:text-sm">
                        <FileText className="w-9 h-9 text-slate-300 mx-auto mb-2" />
                        <p>No entries recorded for this party yet.</p>
                      </div>
                    ) : (
                      <table className="w-full text-left text-xs sm:text-sm">
                        <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase text-[11px]">
                          <tr>
                            <th className="py-3 px-4 sm:px-6">Entries</th>
                            <th className="py-3 px-4 text-right text-rose-600 w-32 sm:w-40">You Gave</th>
                            <th className="py-3 px-4 sm:px-6 text-right text-emerald-700 w-32 sm:w-40">You Got</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {filteredLedgerRows.map(row => {
                            const isClickable = Boolean(row.linkedBill || row.rawTx);
                            return (
                              <tr
                                key={row.id}
                                onClick={() => {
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
                                }}
                                className={`${
                                  row.isCancelled
                                    ? 'bg-rose-50/50 border-l-4 border-l-rose-400 hover:bg-rose-50/80 cursor-pointer'
                                    : row.isReceiveBill
                                      ? 'bg-orange-50/75 border-l-4 border-l-orange-500 hover:bg-orange-100/60 cursor-pointer'
                                      : row.isOpening
                                        ? 'bg-slate-50/70'
                                        : ''
                                } ${
                                  isClickable && !row.isReceiveBill && !row.isCancelled ? 'hover:bg-blue-50/50 cursor-pointer' : ''
                                } transition`}
                              >
                                <td className="py-3.5 px-4 sm:px-6">
                                  <div className="text-[11px] font-mono tabular-nums text-slate-500">
                                    {row.date !== '-' ? formatKhataDateTime(row.date, row.createdAt) : 'Opening Entry'}
                                  </div>
                                  <div className="inline-flex flex-wrap items-center gap-2 mt-1">
                                    <span
                                      className={`rounded-md px-2 py-0.5 text-[11px] font-mono tabular-nums font-bold ${
                                        row.balance > 0
                                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                          : row.balance < 0
                                            ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                            : 'bg-slate-100 text-slate-600'
                                      }`}
                                    >
                                      Bal. {formatCurrency(Math.abs(row.balance), settings.currency)}
                                      {row.balance < 0 ? ' (Give)' : ''}
                                    </span>
                                    {row.isCancelled && (
                                      <span className="rounded bg-rose-100 border border-rose-300 px-1.5 py-0.5 text-[10px] font-black text-rose-800 uppercase">
                                        Bill Cancelled (<span className="line-through">{row.billNo}</span>)
                                      </span>
                                    )}
                                    {row.linkedBill && !row.isCancelled && (
                                      <span className="rounded bg-blue-50 border border-blue-200 px-1.5 py-0.5 text-[10px] font-bold text-blue-700">
                                        Bill
                                      </span>
                                    )}
                                    {row.isReceiveBill && (
                                      <span className="rounded bg-orange-100 border border-orange-300 px-1.5 py-0.5 text-[10px] font-bold text-orange-800">
                                        Receive Bill
                                      </span>
                                    )}
                                  </div>
                                  <div className={`font-bold mt-1 ${row.isCancelled ? 'text-rose-700' : 'text-slate-900'}`}>
                                    {row.description}
                                  </div>
                                </td>
                                <td className="py-3.5 px-4 text-right font-mono tabular-nums font-black text-rose-600 whitespace-nowrap align-middle">
                                  {row.isCancelled ? (
                                    <div>
                                      <span>{formatCurrency(0, settings.currency)}</span>
                                      {(row.originalAmount || 0) > 0 && (
                                        <span className="block text-[10px] font-normal line-through text-slate-400">
                                          {formatCurrency(row.originalAmount || 0, settings.currency)}
                                        </span>
                                      )}
                                    </div>
                                  ) : row.billAmount > 0 ? (
                                    formatCurrency(row.billAmount, settings.currency)
                                  ) : (
                                    '-'
                                  )}
                                </td>
                                <td className="py-3.5 px-4 sm:px-6 text-right font-mono tabular-nums font-black text-emerald-700 whitespace-nowrap align-middle">
                                  {row.paymentReceived > 0 ? formatCurrency(row.paymentReceived, settings.currency) : '-'}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    )}
                  </DragScrollDiv>

                  {/* Pinned Bottom 2 Large Buttons: [ YOU GAVE Rs ] | [ YOU GOT Rs ] */}
                  <div className="p-4 sm:px-6 bg-slate-50 border-t border-slate-200 grid grid-cols-2 gap-3 sticky bottom-0">
                    <button
                      type="button"
                      onClick={() => handleOpenAddExportBill(selectedExportParty.id, true)}
                      className="w-full py-3.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-black text-xs sm:text-sm shadow-sm cursor-pointer transition"
                    >
                      YOU GAVE {settings.currency}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenAddExportPayment(selectedExportParty.id)}
                      className="w-full py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs sm:text-sm shadow-sm cursor-pointer transition"
                    >
                      YOU GOT {settings.currency}
                    </button>
                  </div>
                </div>
              );
            })()}

            {/* ===============================================================
                PAGE 3: BILL DETAIL PAGE (LIGHT / BLUE / WHITE + ORANGE PREVIEW)
                =============================================================== */}
            {exportView === 'bill_detail' && liveSelectedBillDetail && (() => {
              const billDetail = liveSelectedBillDetail;
              const isCancelled = Boolean(billDetail.isCancelled);
              const linkedParty = exportParties.find(p => p.id === billDetail.partyId) || null;
              const sellerName = getExportSellerName(settings.factoryName);
              const sellerAddress = [settings.address, settings.city].filter(Boolean).join(', ');

              return (
                <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden max-w-3xl mx-auto">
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
                      <span className="rounded-full border border-rose-300 bg-rose-100 px-2.5 py-0.5 text-[11px] font-black uppercase text-rose-800">
                        NOT DELIVERED - BILL CANCELLED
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
                    <div className="px-5 sm:px-6 py-3.5 bg-rose-50 border-b border-rose-200 text-xs text-rose-900 space-y-1">
                      <div className="font-black uppercase flex items-center gap-1.5 text-rose-800">
                        <Ban className="w-4 h-4" />
                        <span>Status: CANCELLED - Mal Not Delivered, Bill Galti Se Ban Gaya Tha</span>
                      </div>
                      <div className="text-[11px] text-rose-700 flex flex-wrap gap-x-4 gap-y-1">
                        {billDetail.cancelledAt && (
                          <span>Cancelled Date: <strong>{formatDDMMYYYY(billDetail.cancelledAt.slice(0, 10))}</strong></span>
                        )}
                        {billDetail.cancelReason && (
                          <span>Reason: <strong>{billDetail.cancelReason}</strong></span>
                        )}
                        <span>
                          Effective Amount: <strong>{formatCurrency(0, settings.currency)}</strong>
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
                        Bill # {billDetail.billNo}
                      </div>
                      <div className="text-xs font-mono tabular-nums text-slate-600 mt-0.5">
                        {formatKhataDateTime(billDetail.date, billDetail.createdAt)}
                      </div>
                    </div>
                  </div>

                  {/* Customer Info + Add Address */}
                  <div className="px-5 sm:px-6 py-4 border-b border-slate-200 bg-white space-y-2 text-xs sm:text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-slate-500 font-semibold">Customer: </span>
                        <span className="font-black text-slate-900">{billDetail.companyName || 'Unassigned'}</span>
                        {(!billDetail.partyId || billDetail.companyName === 'Unassigned') && (
                          <span className="ml-1.5 inline-flex items-center rounded-md border border-slate-300 bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                            Unassigned
                          </span>
                        )}
                      </div>
                      {billDetail.orderNo && (
                        <span className="font-mono text-xs font-bold text-blue-700 bg-blue-50 border border-blue-200 px-2.5 py-0.5 rounded-lg">
                          Order #{billDetail.orderNo}
                        </span>
                      )}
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

                  {/* Items Table: ITEM | Qty | RATE | AMOUNT */}
                  <div className="p-5 sm:p-6 space-y-4">
                    <DragScrollDiv className="rounded-xl border border-slate-200 overflow-x-auto">
                      <table className="w-full text-left text-xs sm:text-sm">
                        <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-black uppercase text-[10px]">
                          <tr>
                            <th className="py-2.5 px-3 w-10 text-center">#</th>
                            <th className="py-2.5 px-3">ITEM</th>
                            <th className="py-2.5 px-3 text-right">Qty</th>
                            <th className="py-2.5 px-3 text-right">RATE</th>
                            <th className="py-2.5 px-3 text-right">AMOUNT</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {billDetail.items && billDetail.items.length > 0 ? (
                            billDetail.items.map((it, idx) => (
                              <tr key={it.id || idx} className={isCancelled ? 'opacity-60 line-through' : ''}>
                                <td className="py-2.5 px-3 text-center font-mono text-slate-500">{idx + 1}</td>
                                <td className="py-2.5 px-3 font-bold text-slate-900">
                                  {formatGloveItemName(it.article)}
                                  {it.size && it.size.toLowerCase() !== 'standard' && (
                                    <span className="ml-1.5 text-xs font-mono font-normal text-slate-500">
                                      ({it.size})
                                    </span>
                                  )}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                                  {Number(it.qty).toLocaleString()}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                                  {formatCurrency(Number(it.rate) || 0, settings.currency)}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-slate-900">
                                  {formatCurrency(Number(it.amount) || 0, settings.currency)}
                                </td>
                              </tr>
                            ))
                          ) : (
                            <tr className={isCancelled ? 'opacity-60 line-through' : ''}>
                              <td className="py-2.5 px-3 text-center font-mono text-slate-500">1</td>
                              <td className="py-2.5 px-3 font-bold text-slate-900">
                                {formatGloveItemName(billDetail.description || 'Export Gloves')}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                                {(Number(billDetail.totalPairs) || 0).toLocaleString()}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums">-</td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-slate-900">
                                {formatCurrency(billDetail.billAmount, settings.currency)}
                              </td>
                            </tr>
                          )}
                        </tbody>
                        <tfoot className={`border-t font-black ${isCancelled ? 'bg-rose-50/70 border-rose-200' : 'bg-blue-50/60 border-blue-200'}`}>
                          <tr>
                            <td className="py-3 px-3" colSpan={2}>Total</td>
                            <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-800">
                              {isCancelled ? (
                                <span>
                                  0{' '}
                                  <span className="text-[10px] font-normal line-through text-slate-400">
                                    ({(Number(billDetail.originalTotalPairs ?? billDetail.totalPairs) || 0).toLocaleString()})
                                  </span>
                                </span>
                              ) : (
                                (Number(billDetail.totalPairs) || 0).toLocaleString()
                              )}
                            </td>
                            <td className="py-3 px-3" />
                            <td className={`py-3 px-3 text-right font-mono tabular-nums text-base ${isCancelled ? 'text-rose-700' : 'text-blue-700'}`}>
                              {isCancelled ? formatCurrency(0, settings.currency) : formatCurrency(billDetail.billAmount, settings.currency)}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </DragScrollDiv>

                    {(billDetail.paidAmount > 0 || billDetail.description) && (
                      <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-xs space-y-1.5">
                        {billDetail.description && (
                          <div className="text-slate-600">
                            <span className="font-bold text-slate-800">Details: </span>
                            {formatGloveItemName(billDetail.description)}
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
                              setCancelBillReasonInput('Delivery Deleted by Mistake');
                              setBillToCancel(billDetail);
                            }}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 cursor-pointer transition"
                          >
                            <Ban className="w-3.5 h-3.5" />
                            <span>Mark as Not Delivered / Cancel Bill</span>
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => setBillToDelete(billDetail)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 cursor-pointer transition"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete Entry</span>
                      </button>
                      {!isCancelled && billDetail.status !== 'paid' && (
                        <button
                          type="button"
                          onClick={() => handleOpenAddExportPayment(billDetail.partyId, billDetail)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer transition"
                        >
                          <ArrowDownLeft className="w-3.5 h-3.5" />
                          <span>Record Payment</span>
                        </button>
                      )}
                      {!isCancelled && (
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
                          showToast(`Bill ${billDetail.billNo} PDF downloaded`);
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-black bg-rose-600 hover:bg-rose-700 text-white shadow-sm cursor-pointer transition"
                      >
                        <Download className="w-4 h-4" />
                        <span>Download This Bill PDF</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setPreviewBill(billDetail);
                          setExportView('bill_preview');
                        }}
                        className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-xs font-black bg-orange-500 hover:bg-orange-600 text-white shadow-sm cursor-pointer transition"
                      >
                        <Eye className="w-4 h-4" />
                        <span>PREVIEW</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* ===============================================================
                PAGE 4: WHITE PDF BILL PREVIEW PAGE
                =============================================================== */}
            {exportView === 'bill_preview' && livePreviewBill && (() => {
              const pvBill = livePreviewBill;
              const linkedParty = exportParties.find(p => p.id === pvBill.partyId) || null;
              const sellerName = getExportSellerName(settings.factoryName);
              const sellerAddress = [settings.address, settings.city].filter(Boolean).join(', ');

              return (
                <div className="space-y-4 max-w-3xl mx-auto">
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

                    {/* Bill To | Bill No. & Date (DD-MM-YYYY) */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-xl border border-slate-200 bg-slate-50/60 p-4 text-xs">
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
                    <DragScrollDiv className="overflow-x-auto">
                      <table className="w-full border-collapse border border-slate-300 text-xs sm:text-sm">
                        <thead>
                          <tr className="bg-slate-100 text-slate-800 font-black uppercase text-[11px]">
                            <th className="border border-slate-300 px-3 py-2.5 text-center w-12">#</th>
                            <th className="border border-slate-300 px-3 py-2.5 text-left">Name</th>
                            <th className="border border-slate-300 px-3 py-2.5 text-right">Qty</th>
                            <th className="border border-slate-300 px-3 py-2.5 text-right">Price</th>
                            <th className="border border-slate-300 px-3 py-2.5 text-right">Amount</th>
                          </tr>
                        </thead>
                        <tbody>
                          {pvBill.items && pvBill.items.length > 0 ? (
                            pvBill.items.map((it, idx) => (
                              <tr key={it.id || idx}>
                                <td className="border border-slate-300 px-3 py-2 text-center font-mono">{idx + 1}</td>
                                <td className="border border-slate-300 px-3 py-2 font-bold">
                                  {formatGloveItemName(it.article)}
                                  {it.size && it.size.toLowerCase() !== 'standard' ? ` (${it.size})` : ''}
                                </td>
                                <td className="border border-slate-300 px-3 py-2 text-right font-mono tabular-nums">
                                  {Number(it.qty).toLocaleString()}
                                </td>
                                <td className="border border-slate-300 px-3 py-2 text-right font-mono tabular-nums">
                                  {formatCurrency(Number(it.rate) || 0, settings.currency)}
                                </td>
                                <td className="border border-slate-300 px-3 py-2 text-right font-mono tabular-nums font-bold">
                                  {formatCurrency(Number(it.amount) || 0, settings.currency)}
                                </td>
                              </tr>
                            ))
                          ) : (
                            <tr>
                              <td className="border border-slate-300 px-3 py-2 text-center font-mono">1</td>
                              <td className="border border-slate-300 px-3 py-2 font-bold">
                                {formatGloveItemName(pvBill.description || 'Export Gloves Shipment')}
                              </td>
                              <td className="border border-slate-300 px-3 py-2 text-right font-mono tabular-nums">
                                {(Number(pvBill.totalPairs) || 0).toLocaleString()}
                              </td>
                              <td className="border border-slate-300 px-3 py-2 text-right font-mono tabular-nums">-</td>
                              <td className="border border-slate-300 px-3 py-2 text-right font-mono tabular-nums font-bold">
                                {formatCurrency(pvBill.billAmount, settings.currency)}
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </DragScrollDiv>

                    {/* Total, Grand Total, Details */}
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pt-2">
                      <div className="text-xs text-slate-600 max-w-sm">
                        <span className="font-black uppercase text-[10px] text-slate-500 block mb-1">Details</span>
                        <p className="text-slate-800">
                          {[
                            pvBill.orderNo ? `Order #${pvBill.orderNo}` : '',
                            formatGloveItemName(pvBill.description || 'Thank you for your business.')
                          ].filter(Boolean).join(' • ')}
                        </p>
                      </div>

                      <div className="w-full sm:w-64 space-y-2 text-xs">
                        <div className="flex justify-between">
                          <span className="text-slate-600 font-semibold">Total</span>
                          <span className="font-mono tabular-nums font-bold text-slate-900">
                            {formatCurrency(pvBill.billAmount, settings.currency)}
                          </span>
                        </div>
                        <div className="flex justify-between border-t-2 border-slate-200 pt-2 text-sm font-black">
                          <span className="text-slate-900">Grand Total</span>
                          <span className="font-mono tabular-nums text-blue-700">
                            {formatCurrency(pvBill.billAmount, settings.currency)}
                          </span>
                        </div>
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
                          showToast(`Bill ${pvBill.billNo} PDF downloaded`);
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black shadow-2xs cursor-pointer transition"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => triggerPrintBill(pvBill)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-black shadow-2xs cursor-pointer transition"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>Print</span>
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
            EXPORT LEDGER PRIVACY LOCK MODAL (LIGHT / BLUE / WHITE THEME)
            ===================================================================== */}
        {isKeyModalOpen && (
          <div
            onClick={e => {
              if (e.target === e.currentTarget) setIsKeyModalOpen(false);
            }}
            className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
          >
            <form
              onSubmit={handleVerifyExportKey}
              onClick={e => e.stopPropagation()}
              className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden border border-slate-200 animate-in fade-in zoom-in-95 duration-150"
            >
              <div className="px-6 py-4 bg-blue-600 text-white flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <Lock className="w-5 h-5 text-blue-100" />
                  <h3 className="font-black text-sm sm:text-base">
                    Export Ledger is Private - Enter Admin Key
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setIsKeyModalOpen(false)}
                  className="p-1 rounded-lg hover:bg-white/15 text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-6 space-y-4">
                <div>
                  <label className="block text-xs font-black text-slate-800 mb-1.5">
                    Admin Key / Password *
                  </label>
                  <div className="relative">
                    <input
                      type={showAdminKey ? 'text' : 'password'}
                      autoFocus
                      autoComplete="off"
                      value={adminKeyInput}
                      onChange={e => {
                        setAdminKeyInput(e.target.value);
                        if (keyError) setKeyError('');
                      }}
                      placeholder="Enter Admin Key"
                      className={`w-full px-3.5 py-2.5 pr-10 rounded-xl border text-sm font-mono font-bold tracking-widest focus:outline-none ${
                        keyError
                          ? 'border-rose-500 bg-rose-50 text-rose-700'
                          : 'border-slate-300 bg-white text-slate-900 focus:border-blue-600'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowAdminKey(prev => !prev)}
                      className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                      aria-label={showAdminKey ? 'Hide key' : 'Show key'}
                    >
                      {showAdminKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  {keyError && (
                    <p className="mt-2 rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-black text-rose-700">
                      {keyError}
                    </p>
                  )}
                </div>

                <p className="text-xs text-slate-500 flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>Forgot Key? Contact Admin (Manage key in Settings &gt; Export Ledger Key)</span>
                </p>
              </div>

              <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsKeyModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl text-xs font-black bg-blue-600 hover:bg-blue-700 text-white shadow-sm cursor-pointer flex items-center gap-1.5"
                >
                  <Unlock className="w-3.5 h-3.5" />
                  <span>Unlock</span>
                </button>
              </div>
            </form>
          </div>
        )}

        {/* =====================================================================
            PARTY SETTINGS MODAL ("Click here to view settings")
            ===================================================================== */}
        {isPartySettingsOpen && selectedExportParty && (
          <div
            onClick={e => {
              if (e.target === e.currentTarget) setIsPartySettingsOpen(false);
            }}
            className="fixed inset-0 z-[75] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs overflow-y-auto"
          >
            <form
              onSubmit={handleSavePartySettings}
              onClick={e => e.stopPropagation()}
              className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden my-auto border border-slate-200"
            >
              <div className="px-6 py-4 bg-blue-600 text-white flex items-center justify-between">
                <h3 className="font-bold text-base">Party Settings — {selectedExportParty.name}</h3>
                <button type="button" onClick={() => setIsPartySettingsOpen(false)} className="p-1 hover:bg-white/20 rounded-lg cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="p-6 space-y-4 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Party / Company Name *</label>
                  <input
                    type="text"
                    required
                    value={editPartyName}
                    onChange={e => setEditPartyName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Category *</label>
                  <select
                    value={editPartyCategory}
                    onChange={e => setEditPartyCategory(e.target.value as ExportPartyCategory)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold"
                  >
                    <option value="customer">Customer</option>
                    <option value="supplier">Supplier</option>
                    <option value="bank">Bank</option>
                  </select>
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
                <button
                  type="button"
                  onClick={() => {
                    setIsPartySettingsOpen(false);
                    setPartyToDelete(selectedExportParty);
                  }}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-bold text-rose-600 hover:bg-rose-50 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete Party</span>
                </button>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => setIsPartySettingsOpen(false)} className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200 cursor-pointer">
                    Cancel
                  </button>
                  <button type="submit" className="px-5 py-2 rounded-xl text-xs font-black bg-blue-600 hover:bg-blue-700 text-white cursor-pointer">
                    Save Settings
                  </button>
                </div>
              </div>
            </form>
          </div>
        )}

        {/* =====================================================================
            REMINDER MODAL (Page 2 Reminder Button)
            ===================================================================== */}
        {isReminderModalOpen && selectedExportParty && (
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
                  <span>Payment Reminder — {selectedExportParty.name}</span>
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
                    updateParty(selectedExportParty.id, {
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
                      updateParty(selectedExportParty.id, {
                        reminderDate: reminderDateInput || undefined
                      });
                      if (selectedExportParty.phone) {
                        openWhatsApp(selectedExportParty.phone, reminderMsgInput);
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
        {isSmsModalOpen && selectedExportParty && (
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
                  <span>Send SMS — {selectedExportParty.name}</span>
                </h3>
                <button type="button" onClick={() => setIsSmsModalOpen(false)} className="p-1 hover:bg-white/20 rounded-lg cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="p-6 space-y-3 text-xs">
                <div className="text-slate-600">
                  Phone: <strong className="font-mono text-slate-900">{selectedExportParty.phone || 'Not saved'}</strong>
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
                {selectedExportParty.phone ? (
                  <a
                    href={`sms:${selectedExportParty.phone}?body=${encodeURIComponent(smsMsgInput)}`}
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
                <div className="grid grid-cols-2 gap-3">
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
                    <label className="block font-bold text-slate-700 mb-1">Date *</label>
                    <input
                      type="date"
                      required
                      value={txEditDate}
                      onChange={e => setTxEditDate(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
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
              </div>
              <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={isSavingTxEdit}
                  onClick={handleDeleteKhataTx}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-bold text-rose-600 hover:bg-rose-50 cursor-pointer disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete</span>
                </button>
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
                <h3 className="font-bold text-base">Add Export Company / Party</h3>
                <button type="button" disabled={isSavingExportCompany} onClick={() => setIsAddExportCompanyOpen(false)} className="p-1 hover:bg-white/20 rounded-lg cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="p-6 space-y-4 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Party Category *</label>
                  <select
                    value={expCompCategory}
                    onChange={e => setExpCompCategory(e.target.value as ExportPartyCategory)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold"
                  >
                    <option value="customer">Customer</option>
                    <option value="supplier">Supplier</option>
                    <option value="bank">Bank</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Company / Party Name *</label>
                  <input
                    type="text"
                    required
                    value={expCompName}
                    onChange={e => setExpCompName(e.target.value)}
                    placeholder="e.g. OSHAWA TRADERS"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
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
                <button type="submit" disabled={isSavingExportCompany} className="px-5 py-2 rounded-xl text-xs font-black bg-blue-600 hover:bg-blue-700 text-white cursor-pointer disabled:opacity-50">
                  {isSavingExportCompany ? 'Saving...' : 'Save Export Company'}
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
                      ? 'You Gave — Direct Cash / Bank Entry'
                      : billModalScope === 'local'
                        ? 'Add Local Bill (Saves to Party Khata & Local Bills)'
                        : 'Add Export Bill (Saves to Party Khata & All Bills)'}
                </h3>
                <button type="button" onClick={() => !isSavingExportBill && setIsAddExportBillOpen(false)} className="p-1 hover:bg-white/20 rounded-lg cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-6 space-y-4 text-xs overflow-y-auto flex-1">
                {!editingExportBillId && billAllowQuickDebitChoice && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-blue-50/70 border border-blue-200 p-2">
                    <span className="text-[11px] font-black uppercase text-blue-800 px-2">Entry Type:</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setBillSaveKind('bill')}
                        className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                          billSaveKind === 'bill'
                            ? 'bg-blue-600 text-white shadow-2xs'
                            : 'bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {billModalScope === 'local' ? 'Local Bill' : 'Export Bill (Party Khata + All Bills)'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setBillSaveKind('direct_debit')}
                        className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                          billSaveKind === 'direct_debit'
                            ? 'bg-rose-600 text-white shadow-2xs'
                            : 'bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        Quick Cash / Bank Given
                      </button>
                    </div>
                  </div>
                )}

                {billSaveKind === 'direct_debit' && !editingExportBillId ? (
                  <div className="space-y-4">
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Party / Supplier / Bank *</label>
                      <select
                        required
                        value={billCompanyId}
                        onChange={e => setBillCompanyId(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold"
                      >
                        <option value="">Select Party...</option>
                        {(billModalScope === 'local' ? localParties : exportParties).map(p => (
                          <option key={p.id} value={p.id}>{p.name}</option>
                        ))}
                      </select>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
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
                        <label className="block font-bold text-slate-700 mb-1">Date *</label>
                        <input
                          type="date"
                          required
                          value={billDateInput}
                          onChange={e => setBillDateInput(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                        />
                      </div>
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
                  </div>
                ) : (
                  <>
                    {/* Mode Selector: Automatic (From Delivered Qty) | Manual Entry (NO Give/Take Toggle) */}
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
                            if (!billDateInput) setBillDateInput(snap.date || new Date().toISOString().slice(0, 10));
                            if (!billDescInput && snap.desc) setBillDescInput(snap.desc);

                            if (targetOrderId) {
                              const an = getOrderBillRemainingAnalysis(targetOrderId, editingExportBillId, false);
                              const populated = buildBillItemsFromOrder(targetOrderId, false);
                              if (populated.length > 0) {
                                setBillItems(populated);
                              } else if (an?.isFullyBilled) {
                                setBillItems([]);
                                showToast('Is Order ka Bill Poora Ho Gaya Hai - Baqaya: 0 Pairs', 'error');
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
                                showToast('Is Order ki abhi koi Delivery nahi hui — sirf Delivered Qty bill hoti hai', 'error');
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
                            setBillCompanyId('');
                            setBillOrderIdInput('');
                            setBillOrderNoInput('');
                            setBillNoInput('');
                            setBillDateInput(new Date().toISOString().slice(0, 10));
                            setBillDescInput('');
                            setBillMarkPaid(false);
                            setBillRateError('');
                            setBillItems([
                              { id: `row-${Date.now()}`, article: '', size: '', qty: '', rate: '' }
                            ]);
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

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <label className="block font-bold text-slate-700">
                            {billModalScope === 'local' ? 'Local Party / Company' : 'Export Company / Party'}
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
                        <select
                          value={billCompanyId}
                          onChange={e => {
                            const nextId = e.target.value;
                            setBillCompanyId(nextId);
                            if (billEntryMode === 'automatic') {
                              lastAutoBillSnapshotRef.current.companyId = nextId;
                            }
                            const scopeParties = billModalScope === 'local' ? localParties : exportParties;
                            const nextParty = scopeParties.find(p => p.id === nextId);
                            if (billModalScope === 'local') {
                              setBillEntryType(
                                nextParty?.type === 'supplier' || nextParty?.type === 'cutter_maker' ? 'give' : 'take'
                              );
                            } else {
                              const nextCat = nextParty ? getPartyExportCategory(nextParty) : 'customer';
                              setBillEntryType(nextCat === 'supplier' || nextCat === 'bank' ? 'give' : 'take');
                            }
                          }}
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold"
                        >
                          <option value="">
                            -- No Party / No Customer - Direct Bill (Unassigned) --
                          </option>
                          {(billModalScope === 'local' ? localParties : exportParties).map(p => (
                            <option key={p.id} value={p.id}>{p.name}</option>
                          ))}
                        </select>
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
                                setBillRateError('Is Order ka abhi koi Delivery nahi hui (Delivered: 0) - Bill nahi ban sakta');
                                showToast('Is Order ka abhi koi Delivery nahi hui (Delivered: 0) - Bill nahi ban sakta', 'error');
                              } else if (an?.isFullyBilled) {
                                setBillItems([]);
                                showToast('Is Order ka Bill Poora Ho Gaya Hai - Baqaya: 0 Pairs', 'error');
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
                          {orders.map(o => {
                            const delQty = orderDeliveredById.get(o.id) || 0;
                            const ordQty = Number(o.totalPairs) || 0;
                            const ordAn = getOrderBillRemainingAnalysis(o.id, editingExportBillId, false);
                            const baqayaQty = ordAn ? ordAn.totalRemainingQty : 0;
                            return (
                              <option key={o.id} value={o.id}>
                                #{o.orderNo} — {o.customerName} (Delivered: {delQty.toLocaleString()} | Order: {ordQty.toLocaleString()} | Bill Reh Gaya: {baqayaQty.toLocaleString()} Pairs)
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

                    {/* Order Bill Summary Patti (Delivered / Ban Gaya / Bill Reh Gaya) */}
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
                              Is Order ka abhi koi Delivery nahi hui (Delivered: 0) — Bill nahi ban sakta
                            </span>
                          ) : orderBillAnalysis.isFullyBilled ? (
                            <span className="text-emerald-800 font-black">
                              Is Order ka Bill Poora Ho Gaya Hai — Bill Reh Gaya: 0 Pairs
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
                            Ban Gaya:{' '}
                            <strong className="text-amber-700">
                              {orderBillAnalysis.totalPreviouslyBilled.toLocaleString()} Pairs
                            </strong>
                          </span>
                          <span className="text-slate-400">•</span>
                          <span>
                            Bill Reh Gaya:{' '}
                            <strong className={orderBillAnalysis.totalRemainingQty > 0 ? 'text-blue-700' : 'text-emerald-700'}>
                              {orderBillAnalysis.totalRemainingQty.toLocaleString()} Pairs
                            </strong>
                          </span>
                        </div>
                      </div>
                    )}

                    {/* Itemized Rows Table */}
                    <div className="rounded-xl border border-slate-200 overflow-hidden">
                      <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                        <span className="font-black uppercase text-[11px] text-slate-700">
                          Bill Items (Article / Size / Qty / Rate / Amount)
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setBillItems(prev => [
                              ...prev,
                              { id: `row-${Date.now()}-${prev.length}`, article: '', size: '', qty: '', rate: '' }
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
                            {computedBillTotals.rows.length === 0 ? (
                              <tr>
                                <td colSpan={6} className="py-6 px-4 text-center">
                                  <div className="font-black text-emerald-700 text-xs">No Remaining Qty to Bill</div>
                                  <div className="text-[11px] text-slate-500 mt-0.5">
                                    Is Order ka Bill Poora Ho Gaya Hai — Baqaya: 0 Pairs
                                  </div>
                                </td>
                              </tr>
                            ) : computedBillTotals.rows.map((row, idx) => {
                              const matchedRow = orderBillAnalysis
                                ? orderBillAnalysis.rowByKey.get(`${normBillArt(row.article)}___${normBillSz(row.size)}`)
                                : undefined;
                              const isRowComplete = Boolean(matchedRow && matchedRow.baseQty > 0 && matchedRow.remainingQty === 0);
                              const isRowOverBaqaya = overBaqayaCheck.offendingRowIds.has(row.id);

                              return (
                                <tr key={row.id} className={isRowComplete ? 'bg-slate-100/90 text-slate-400' : ''}>
                                  <td className="py-2 px-3 align-top">
                                    <input
                                      type="text"
                                      required={!isRowComplete}
                                      value={row.article}
                                      onChange={e => {
                                        const v = e.target.value;
                                        setBillItems(prev => prev.map((it, i) => (i === idx ? { ...it, article: v } : it)));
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
                                              Pehle: {matchedRow.previouslyBilled.toLocaleString()} • Baqaya: 0
                                            </span>
                                            <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 font-black">
                                              Bill Complete
                                            </span>
                                          </>
                                        ) : (
                                          <span className="font-semibold text-blue-700">
                                            Pehle: {matchedRow.previouslyBilled.toLocaleString()} • Baqaya: {matchedRow.remainingQty.toLocaleString()}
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
                                            : 'border-slate-300'
                                      }`}
                                    />
                                  </td>
                                  <td className={`py-2 px-3 align-top text-right font-mono tabular-nums font-black whitespace-nowrap ${isRowComplete && row.qtyNum === 0 ? 'text-slate-400' : 'text-slate-900'}`}>
                                    {formatCurrency(row.amount, settings.currency)}
                                  </td>
                                  <td className="py-2 px-2 align-top text-center">
                                    {billItems.length > 1 && (
                                      <button
                                        type="button"
                                        onClick={() => setBillItems(prev => prev.filter((_, i) => i !== idx))}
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
                            {computedBillTotals.totalPairs.toLocaleString()}
                          </span>
                          {orderBillAnalysis && (
                            <span className="ml-2 text-[11px] font-bold text-blue-700">
                              — Baqaya Bill
                            </span>
                          )}
                        </span>
                        <span className="font-bold text-slate-700">
                          Total Bill Amount: <span className="text-blue-700 font-black tabular-nums text-sm">{formatCurrency(computedBillTotals.totalAmount, settings.currency)}</span>
                        </span>
                      </div>
                    </div>

                    {(overBaqayaCheck.hasError || billRateError) && (
                      <div className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-2.5 text-xs font-black text-rose-700 flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <span>{overBaqayaCheck.hasError ? overBaqayaCheck.message : billRateError}</span>
                      </div>
                    )}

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
                    (billSaveKind !== 'direct_debit' && Boolean(billOrderIdInput && orderBillAnalysis?.isUndeliveredOrder))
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
                    {nextPartyId ? 'Saves automatically to both Party Khata & All Bills.' : 'Saves as Unassigned in All Bills (you can assign a Party later).'}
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
            ADD EXPORT PAYMENT MODAL (YOU GOT Rs / CASH WASOOL)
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
              <div className="px-6 py-4 bg-emerald-600 text-white flex items-center justify-between">
                <h3 className="font-bold text-base">YOU GOT {settings.currency} — Record Payment</h3>
                <button type="button" onClick={() => !isSavingExportPayment && setIsAddExportPaymentOpen(false)} className="p-1 hover:bg-white/20 rounded-lg cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="p-6 space-y-4 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {payModalScope === 'local' ? 'Local Party *' : 'Export Party *'}
                  </label>
                  <select
                    required
                    value={payCompanyId}
                    onChange={e => {
                      setPayCompanyId(e.target.value);
                      setPayBillId('');
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold"
                  >
                    <option value="">{payModalScope === 'local' ? 'Select Local Party...' : 'Select Export Party...'}</option>
                    {(payModalScope === 'local' ? localParties : exportParties).map(p => (
                      <option key={p.id} value={p.id}>
                        {p.name} (Bal: {formatCurrency(getLiveBal(p), settings.currency)})
                      </option>
                    ))}
                  </select>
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
                      }
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm"
                  >
                    <option value="">General Account Payment (cash wasool)</option>
                    {(payModalScope === 'local' ? scopedLocalBills : scopedExportBills)
                      .filter(b => !b.isCancelled && b.partyId === payCompanyId && b.status !== 'paid')
                      .map(b => (
                        <option key={b.id} value={b.id}>
                          {b.billNo} — Due {formatCurrency(Math.max(0, b.billAmount - (b.paidAmount || 0)), settings.currency)}
                        </option>
                      ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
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
                    <label className="block font-bold text-slate-700 mb-1">Payment Date *</label>
                    <input
                      type="date"
                      required
                      value={payDateInput}
                      onChange={e => setPayDateInput(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Details / Notes</label>
                  <input
                    type="text"
                    value={payDescInput}
                    onChange={e => setPayDescInput(e.target.value)}
                    placeholder="e.g. cash wasool / TT Wire Transfer"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
              </div>
              <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
                <button type="button" disabled={isSavingExportPayment} onClick={() => setIsAddExportPaymentOpen(false)} className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200 cursor-pointer">
                  Cancel
                </button>
                <button type="submit" disabled={isSavingExportPayment} className="px-5 py-2 rounded-xl text-xs font-black bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer flex items-center gap-1.5 disabled:opacity-50">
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
              className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl overflow-hidden my-auto max-h-[92vh] flex flex-col border border-orange-200"
            >
              <div className="px-6 py-4 bg-orange-500 text-white flex items-center justify-between shrink-0">
                <h3 className="font-bold text-base">
                  {editingReceiveBillId
                    ? `Edit Receive Bill (${rcvBillNo})`
                    : 'Add Receive Bill (Saves to Receive Khata & All Bills)'}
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
                        if (!rcvBillDate) setRcvBillDate(snap.billDate || new Date().toISOString().slice(0, 10));
                        if (!rcvDesc && snap.desc) setRcvDesc(snap.desc);

                        if (targetOrderId) {
                          const an = getOrderBillRemainingAnalysis(targetOrderId, editingReceiveBillId, false, 'receive');
                          const populated = buildReceiveBillItemsFromOrder(targetOrderId, false);
                          if (populated.length > 0) {
                            setRcvItems(populated);
                          } else if (an?.isFullyBilled) {
                            setRcvItems([]);
                            showToast('Is Order ka Bill Poora Ho Gaya Hai - Baqaya: 0 Pairs', 'error');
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
                            showToast('Is Order ki abhi koi Delivery nahi hui — sirf Delivered Qty bill hoti hai', 'error');
                          }
                        } else if (rcvItems.length === 0) {
                          setRcvItems([{ id: `rcv-row-${Date.now()}`, article: '', size: '', qty: '', rate: '' }]);
                        }
                      }}
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                        rcvEntryMode === 'automatic'
                          ? 'bg-orange-500 text-white shadow-2xs'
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
                        setRcvBillDate(new Date().toISOString().slice(0, 10));
                        setRcvDesc('');
                        setRcvMarkPaid(false);
                        setRcvRateError('');
                        setRcvItems([
                          { id: `rcv-row-${Date.now()}`, article: '', size: '', qty: '', rate: '' }
                        ]);
                      }}
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                        rcvEntryMode === 'manual'
                          ? 'bg-orange-500 text-white shadow-2xs'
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
                      Receive Company / Party
                    </label>
                    <select
                      value={rcvPartyId}
                      onChange={e => {
                        const nextId = e.target.value;
                        setRcvPartyId(nextId);
                        setRcvRateError('');
                        if (rcvEntryMode === 'automatic') {
                          lastAutoRcvSnapshotRef.current.partyId = nextId;
                        }
                        if (nextId && rcvOrderId) {
                          const nextParty = rcvScopeParties.find(p => p.id === nextId) || parties.find(p => p.id === nextId);
                          const currentOrd = orders.find(o => o.id === rcvOrderId);
                          if (
                            nextParty &&
                            currentOrd &&
                            (currentOrd.customerName || '').trim().toLowerCase() !== nextParty.name.trim().toLowerCase()
                          ) {
                            setRcvOrderId('');
                            setRcvOrderNo('');
                            if (rcvEntryMode === 'automatic' && !editingReceiveBillId) {
                              setRcvItems([{ id: `rcv-row-${Date.now()}`, article: '', size: '', qty: '', rate: '' }]);
                            }
                          }
                        }
                      }}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold"
                    >
                      <option value="">
                        -- No Party / No Customer - Direct Bill (Unassigned) --
                      </option>
                      {rcvScopeParties.map(p => (
                        <option key={p.id} value={p.id}>{p.name}</option>
                      ))}
                      {rcvLegacyCutterFallback && (
                        <option value={rcvLegacyCutterFallback.id}>{rcvLegacyCutterFallback.name}</option>
                      )}
                      {rcvSelectedParty && !rcvScopeParties.some(p => p.id === rcvSelectedParty.id) && (
                        <option value={rcvSelectedParty.id}>{rcvSelectedParty.name}</option>
                      )}
                    </select>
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
                            setRcvRateError('Is Order ka abhi koi Delivery nahi hui (Delivered: 0) - Bill nahi ban sakta');
                            showToast('Is Order ka abhi koi Delivery nahi hui (Delivered: 0) - Bill nahi ban sakta', 'error');
                          } else if (an?.isFullyBilled) {
                            setRcvItems([]);
                            showToast('Is Order ka Bill Poora Ho Gaya Hai - Baqaya: 0 Pairs', 'error');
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
                            #{o.orderNo} — {o.customerName} (Delivered: {delQty.toLocaleString()} | Order: {ordQty.toLocaleString()} | Bill Reh Gaya: {baqayaQty.toLocaleString()} Pairs)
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

                {/* Order Bill Summary Patti (Delivered / Ban Gaya / Bill Reh Gaya) */}
                {orderRcvBillAnalysis && (
                  <div
                    className={`rounded-xl border px-4 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2 ${
                      orderRcvBillAnalysis.isUndeliveredOrder
                        ? 'bg-rose-50 border-rose-300 text-rose-900'
                        : orderRcvBillAnalysis.isFullyBilled
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                          : 'bg-orange-50 border-orange-200 text-orange-900'
                    }`}
                  >
                    <div className="font-bold">
                      {orderRcvBillAnalysis.isUndeliveredOrder ? (
                        <span className="text-rose-800 font-black">
                          Is Order ka abhi koi Delivery nahi hui (Delivered: 0) — Bill nahi ban sakta
                        </span>
                      ) : orderRcvBillAnalysis.isFullyBilled ? (
                        <span className="text-emerald-800 font-black">
                          Is Order ka Bill Poora Ho Gaya Hai — Bill Reh Gaya: 0 Pairs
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
                        Ban Gaya:{' '}
                        <strong className="text-amber-700">
                          {orderRcvBillAnalysis.totalPreviouslyBilled.toLocaleString()} Pairs
                        </strong>
                      </span>
                      <span className="text-slate-400">•</span>
                      <span>
                        Bill Reh Gaya:{' '}
                        <strong className={orderRcvBillAnalysis.totalRemainingQty > 0 ? 'text-orange-700' : 'text-emerald-700'}>
                          {orderRcvBillAnalysis.totalRemainingQty.toLocaleString()} Pairs
                        </strong>
                      </span>
                    </div>
                  </div>
                )}

                {/* Itemized Rows Table — Exact Copy of Add Export Bill Table with Orange Styling */}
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
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-orange-500 hover:bg-orange-600 text-white font-bold text-[11px] cursor-pointer"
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
                                Is Order ka Bill Poora Ho Gaya Hai — Baqaya: 0 Pairs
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
                                          Pehle: {matchedRow.previouslyBilled.toLocaleString()} • Baqaya: 0
                                        </span>
                                        <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 font-black">
                                          Bill Complete
                                        </span>
                                      </>
                                    ) : (
                                      <span className="font-semibold text-orange-700">
                                        Pehle: {matchedRow.previouslyBilled.toLocaleString()} • Baqaya: {matchedRow.remainingQty.toLocaleString()}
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
                        <span className="ml-2 text-[11px] font-bold text-orange-700">
                          — Baqaya Bill
                        </span>
                      )}
                    </span>
                    <span className="font-bold text-slate-700">
                      Total Bill Amount:{' '}
                      <span className="text-orange-700 font-black tabular-nums text-sm">
                        {formatCurrency(computedRcvTotals.totalAmount, settings.currency)}
                      </span>
                    </span>
                  </div>
                </div>

                {(overRcvBaqayaCheck.hasError || rcvRateError) && (
                  <div className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-2.5 text-xs font-black text-rose-700 flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{overRcvBaqayaCheck.hasError ? overRcvBaqayaCheck.message : rcvRateError}</span>
                  </div>
                )}

                <label className="flex items-center gap-2 pt-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rcvMarkPaid}
                    onChange={e => setRcvMarkPaid(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span className="font-bold text-slate-700">Mark this bill as Paid immediately</span>
                </label>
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
                  disabled={isSavingReceiveBill || Boolean(rcvOrderId && orderRcvBillAnalysis?.isUndeliveredOrder)}
                  className="px-5 py-2 rounded-xl text-xs font-black bg-orange-500 hover:bg-orange-600 text-white cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                >
                  {isSavingReceiveBill ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                  <span>
                    {isSavingReceiveBill
                      ? 'Saving...'
                      : editingReceiveBillId
                        ? 'Update Receive Bill'
                        : 'Save Receive Bill'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        )}

        {/* RECEIVE BILL DETAIL MODAL */}
        {selectedReceiveBillDetail && (() => {
          const rb = selectedReceiveBillDetail;
          const totalPairs = rb.totalPairs ?? rb.qty ?? 0;
          const isPaid = rb.status === 'paid';
          return (
            <div
              onClick={e => {
                if (e.target === e.currentTarget) setSelectedReceiveBillDetail(null);
              }}
              className="fixed inset-0 z-[82] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs overflow-y-auto"
            >
              <div
                onClick={e => e.stopPropagation()}
                className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden my-auto border border-orange-200"
              >
                <div className="px-6 py-4 bg-orange-500 text-white flex items-center justify-between">
                  <div>
                    <h3 className="font-black text-base">Receive Bill — {rb.billNo}</h3>
                    <p className="text-xs text-orange-100">
                      {rb.partyName || 'Unassigned'} &bull; {formatDDMMYYYY(rb.date || rb.receiveDate)}
                      {rb.orderNo ? ` • Order ${rb.orderNo}` : ''}
                    </p>
                  </div>
                  <button type="button" onClick={() => setSelectedReceiveBillDetail(null)} className="p-1 hover:bg-white/20 rounded-lg cursor-pointer">
                    <X className="w-5 h-5" />
                  </button>
                </div>
                <div className="p-6 space-y-4 text-xs">
                  <div className="grid grid-cols-3 gap-3 bg-orange-50/50 p-3.5 rounded-xl border border-orange-200">
                    <div>
                      <span className="text-[10px] font-bold uppercase text-slate-500 block">Total Pairs</span>
                      <span className="text-base font-black font-mono text-slate-900">
                        {totalPairs > 0 ? totalPairs.toLocaleString() : '-'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] font-bold uppercase text-slate-500 block">Bill Amount</span>
                      <span className="text-base font-black font-mono text-orange-700">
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
                  {rb.description && (
                    <div className="space-y-1 text-slate-600">
                      <p><strong>Details:</strong> {formatGloveItemName(rb.description)}</p>
                    </div>
                  )}
                </div>
                <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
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
                    <button
                      type="button"
                      onClick={() => setReceiveBillToDelete(rb)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-rose-200 bg-rose-50 text-xs font-bold text-rose-700 hover:bg-rose-100 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete</span>
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedReceiveBillDetail(null)}
                    className="px-4 py-1.5 rounded-xl text-xs font-bold bg-slate-200 hover:bg-slate-300 text-slate-800 cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          );
        })()}

        {/* LOCAL BILL DETAIL MODAL */}
        {liveSelectedLocalBillDetail && (() => {
          const lb = liveSelectedLocalBillDetail;
          const isCancelled = Boolean(lb.isCancelled);
          const effAmt = isCancelled ? 0 : (Number(lb.billAmount) || 0);
          const paid = isCancelled ? 0 : (Number(lb.paidAmount) || 0);
          const due = Math.max(0, effAmt - paid);
          return (
            <div
              onClick={e => {
                if (e.target === e.currentTarget) setSelectedLocalBillDetail(null);
              }}
              className="fixed inset-0 z-[78] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs overflow-y-auto"
            >
              <div
                onClick={e => e.stopPropagation()}
                className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden my-auto border border-slate-200"
              >
                <div className={`px-6 py-4 text-white flex items-center justify-between ${isCancelled ? 'bg-rose-700' : 'bg-blue-600'}`}>
                  <div>
                    <h3 className="font-black text-base">
                      Local Bill — <span className={isCancelled ? 'line-through' : ''}>{lb.billNo}</span>
                      {isCancelled ? ' (CANCELLED)' : ''}
                    </h3>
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
                  <div className="px-6 py-3 bg-rose-50 border-b border-rose-200 text-xs text-rose-900 space-y-1">
                    <div className="font-black uppercase flex items-center gap-1.5 text-rose-800">
                      <Ban className="w-4 h-4" />
                      <span>Status: CANCELLED - Mal Not Delivered, Bill Galti Se Ban Gaya Tha</span>
                    </div>
                    <div className="text-[11px] text-rose-700 flex flex-wrap gap-x-4 gap-y-1">
                      {lb.cancelledAt && <span>Cancelled: <strong>{formatDDMMYYYY(lb.cancelledAt.slice(0, 10))}</strong></span>}
                      {lb.cancelReason && <span>Reason: <strong>{lb.cancelReason}</strong></span>}
                    </div>
                  </div>
                )}
                {lb.moveHistory && lb.moveHistory.length > 0 && (
                  <div className="px-6 py-2.5 bg-indigo-50 border-b border-indigo-200 text-[11px] text-indigo-900 space-y-1">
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
                <div className="p-6 space-y-4 text-xs">
                  <div className="grid grid-cols-3 gap-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
                    <div>
                      <span className="text-[10px] font-bold uppercase text-slate-500 block">Bill Amount</span>
                      <span className={`text-base font-black font-mono ${isCancelled ? 'text-rose-700' : 'text-slate-900'}`}>
                        {formatCurrency(effAmt, settings.currency)}
                      </span>
                      {isCancelled && (lb.originalBillAmount || 0) > 0 && (
                        <span className="block text-[10px] line-through text-slate-400">
                          {formatCurrency(lb.originalBillAmount || 0, settings.currency)}
                        </span>
                      )}
                    </div>
                    <div>
                      <span className="text-[10px] font-bold uppercase text-slate-500 block">Paid</span>
                      <span className="text-base font-black font-mono text-emerald-700">{formatCurrency(paid, settings.currency)}</span>
                    </div>
                    <div>
                      <span className="text-[10px] font-bold uppercase text-slate-500 block">Balance</span>
                      <span className="text-base font-black font-mono text-rose-600">{formatCurrency(due, settings.currency)}</span>
                    </div>
                  </div>
                  {lb.items && lb.items.length > 0 && (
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
                        {lb.items.map((it, i) => (
                          <tr key={it.id || i} className={isCancelled ? 'opacity-60 line-through' : ''}>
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
                  {lb.description && (
                    <p className="text-slate-600"><strong>Details:</strong> {formatGloveItemName(lb.description)}</p>
                  )}
                </div>
                <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => triggerPrintBill(lb)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>Print</span>
                    </button>
                    {!isCancelled && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedLocalBillDetail(null);
                            handleOpenEditExportBill(lb);
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-blue-200 bg-blue-50 text-xs font-bold text-blue-700 hover:bg-blue-100 cursor-pointer"
                        >
                          <Edit className="w-3.5 h-3.5" />
                          <span>Edit</span>
                        </button>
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
                            setCancelBillReasonInput('Delivery Deleted by Mistake');
                            setBillToCancel(lb);
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-amber-300 bg-amber-50 text-xs font-bold text-amber-800 hover:bg-amber-100 cursor-pointer"
                        >
                          <Ban className="w-3.5 h-3.5" />
                          <span>Cancel Bill</span>
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => setBillToDelete(lb)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-rose-200 bg-rose-50 text-xs font-bold text-rose-700 hover:bg-rose-100 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete</span>
                    </button>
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
          );
        })()}

        {/* =====================================================================
            ADD / EDIT LOCAL PARTY MODAL
            ===================================================================== */}
        {isAddOpen && (
          <div
            onClick={e => {
              if (e.target === e.currentTarget) setIsAddOpen(false);
            }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto"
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
                  <label className="block text-xs font-bold text-slate-700 mb-1">Party / Business Name *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Sialkot Safety Impex, Al-Hassan Tannery"
                    value={name}
                    onChange={e => setName(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Phone Number (WhatsApp) *</label>
                  <input
                    type="text"
                    required
                    placeholder="0321-1234567"
                    value={phone}
                    onChange={e => setPhone(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Party Type *</label>
                  <select
                    value={type}
                    onChange={e => setType(e.target.value as any)}
                    className="w-full px-3 py-2 text-xs font-semibold rounded-xl border border-slate-300 bg-white"
                  >
                    <option value="customer">Customer / Local Buyer</option>
                    <option value="supplier">Leather / Raw Material Supplier</option>
                    <option value="cutter_maker">Cutter Maker / Outside Contractor</option>
                  </select>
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
                    disabled={isSavingLocalParty}
                    className="px-5 py-2 rounded-xl text-sm font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-sm cursor-pointer disabled:opacity-50"
                  >
                    {isSavingLocalParty ? 'Saving...' : editingParty ? 'Save Changes' : 'Save Party'}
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
                  localEntryModalKind === 'you_gave' ? 'bg-rose-600' : 'bg-emerald-600'
                }`}
              >
                <h3 className="font-bold text-base">
                  {localEntryModalKind === 'you_gave'
                    ? 'You Gave - Direct Cash / Bank Entry'
                    : 'You Got - Direct Cash / Bank Entry'}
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
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Party / Supplier / Bank *</label>
                  <input
                    type="text"
                    disabled
                    value={selectedLocalParty.name}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-100 text-slate-700 font-bold text-sm"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Bill No. *</label>
                    <input
                      type="text"
                      required
                      autoFocus
                      value={localEntryBillNo}
                      onChange={e => setLocalEntryBillNo(e.target.value)}
                      placeholder="e.g. Bill 191"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-bold text-sm"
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
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Amount ({settings.currency}) *</label>
                  <input
                    type="number"
                    required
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
                  <label className="block font-bold text-slate-700 mb-1">Details / Description / Comment *</label>
                  <input
                    type="text"
                    required
                    value={localEntryDesc}
                    onChange={e => setLocalEntryDesc(e.target.value)}
                    placeholder="e.g. Cash / Bank payment / Material bill"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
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
                  className={`px-5 py-2 rounded-xl text-xs font-black text-white cursor-pointer flex items-center gap-1.5 disabled:opacity-50 ${
                    localEntryModalKind === 'you_gave'
                      ? 'bg-rose-600 hover:bg-rose-700'
                      : 'bg-emerald-600 hover:bg-emerald-700'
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
                  <h3 className="font-black text-base">Mark as Not Delivered / Cancel Bill</h3>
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
                  Are you sure? Maal Delivered Nahi Hua? Bill Cancel karna hai?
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
                    placeholder="e.g. Delivery Deleted by Mistake"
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
                  <span>{isCancellingBill ? 'Cancelling...' : 'Yes, Cancel'}</span>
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

        <PrivateKeyDeleteModal
          isOpen={Boolean(partyToDelete)}
          title="Delete Party?"
          itemLabel={partyToDelete ? `${partyToDelete.name} (${partyToDelete.type.replace('_', ' ')})` : ''}
          description="All linked party ledger transactions will be archived safely in Recycle Bin and can be restored anytime."
          confirmButtonLabel="Delete Party"
          onClose={() => setPartyToDelete(null)}
          onConfirm={handleConfirmDeleteParty}
        />

        <ActionConfirmModal
          isOpen={Boolean(billToDelete)}
          mode="confirm"
          title="Delete Bill?"
          message="Are you sure you want to delete this bill?"
          itemLabel={billToDelete ? `${billToDelete.billNo} — ${billToDelete.companyName || 'Unassigned'} (${formatCurrency(billToDelete.billAmount, settings.currency)})` : ''}
          confirmText="Yes"
          cancelText="No"
          onClose={() => setBillToDelete(null)}
          onConfirm={handleConfirmDeleteExportBill}
        />

        <ActionConfirmModal
          isOpen={Boolean(receiveBillToDelete)}
          mode="confirm"
          title="Delete Receive Bill?"
          message="Are you sure you want to delete this bill?"
          itemLabel={receiveBillToDelete ? `${receiveBillToDelete.billNo} — ${receiveBillToDelete.partyName || 'Unassigned'} (${formatCurrency(receiveBillToDelete.amount, settings.currency)})` : ''}
          confirmText="Yes"
          cancelText="No"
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

        {/* Duplicate Confirmation Modal */}
        <DuplicateConfirmModal
          isOpen={Boolean(duplicateConfirm)}
          title={duplicateConfirm?.title}
          message={duplicateConfirm?.message || ''}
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
                      {scopedExportBills.map(b => (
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
                      showToast(`${targetParty.name} Ledger PDF downloaded`);
                    }}
                    className="flex items-center justify-between gap-2 px-4 py-3.5 rounded-xl bg-white hover:bg-blue-50 text-black font-bold border-2 border-slate-300 hover:border-blue-500 shadow-2xs transition cursor-pointer text-left"
                  >
                    <span>1. Is Party Ka Poora Ledger PDF</span>
                    <Download className="w-4 h-4 shrink-0 text-black" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const targetBill =
                        scopedExportBills.find(b => b.id === pdfCenterBillId) || previewBill || selectedBillDetail;
                      if (!targetBill) {
                        showToast('Please select a Bill first.', 'error');
                        return;
                      }
                      const linked = exportParties.find(p => p.id === targetBill.partyId) || null;
                      downloadExportBillPdf({ bill: targetBill, party: linked, settings });
                      showToast(`Bill ${targetBill.billNo} PDF downloaded`);
                    }}
                    className="flex items-center justify-between gap-2 px-4 py-3.5 rounded-xl bg-white hover:bg-blue-50 text-black font-bold border-2 border-slate-300 hover:border-blue-500 shadow-2xs transition cursor-pointer text-left"
                  >
                    <span>2. Is Bill Ki PDF</span>
                    <Download className="w-4 h-4 shrink-0 text-black" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      downloadAllExportBillsPdf({ bills: scopedExportBills, settings });
                      showToast('Total Bills Ki List PDF downloaded');
                    }}
                    className="flex items-center justify-between gap-2 px-4 py-3.5 rounded-xl bg-white hover:bg-blue-50 text-black font-bold border-2 border-slate-300 hover:border-blue-500 shadow-2xs transition cursor-pointer text-left"
                  >
                    <span>3. Total Bills Ki List PDF</span>
                    <Download className="w-4 h-4 shrink-0 text-black" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      downloadExportPartyListPdf({
                        tabLabel: 'All',
                        rows: allExportCompanyRows,
                        netTotal: exportMetrics.balanceDue,
                        settings
                      });
                      showToast('Total List PDF downloaded');
                    }}
                    className="flex items-center justify-between gap-2 px-4 py-3.5 rounded-xl bg-white hover:bg-blue-50 text-black font-bold border-2 border-slate-300 hover:border-blue-500 shadow-2xs transition cursor-pointer text-left"
                  >
                    <span>4. Total List PDF</span>
                    <Download className="w-4 h-4 shrink-0 text-black" />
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
                      showToast('Stock Ki PDF downloaded');
                    }}
                    className="flex items-center justify-between gap-2 px-4 py-3.5 rounded-xl bg-white hover:bg-blue-50 text-black font-bold border-2 border-slate-300 hover:border-blue-500 shadow-2xs transition cursor-pointer text-left"
                  >
                    <span>5. Stock Ki PDF</span>
                    <Download className="w-4 h-4 shrink-0 text-black" />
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
                      showToast('Payment Ki PDF downloaded');
                    }}
                    className="flex items-center justify-between gap-2 px-4 py-3.5 rounded-xl bg-white hover:bg-blue-50 text-black font-bold border-2 border-slate-300 hover:border-blue-500 shadow-2xs transition cursor-pointer text-left"
                  >
                    <span>6. Payment Ki PDF</span>
                    <Download className="w-4 h-4 shrink-0 text-black" />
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
                        <th className="border border-slate-300 p-2 text-right">
                          {isLocalScope ? 'You Gave (Credit/Payable)' : 'You Gave'}
                        </th>
                        <th className="border border-slate-300 p-2 text-right">
                          {isLocalScope ? 'You Got (Debit/Receivable)' : 'You Got'}
                        </th>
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
                            <td className="border border-slate-300 p-2">{formatGloveItemName(t.description)}</td>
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
          ) : (() => {
            const billParty = parties.find(p => p.id === printDoc.bill.partyId);
            return (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-2 border border-slate-300 p-3">
                  <div>
                    <div className="text-[10px] font-bold uppercase text-slate-500">Bill To</div>
                    <div className="font-bold text-sm">{printDoc.bill.companyName}</div>
                    {billParty?.phone && <div>{billParty.phone}</div>}
                    {billParty?.address && <div>{billParty.address}</div>}
                  </div>
                  <div className="text-right">
                    <div><strong>Bill No.:</strong> {printDoc.bill.billNo}</div>
                    <div><strong>Date:</strong> {formatDDMMYYYY(printDoc.bill.date)}</div>
                    {printDoc.bill.orderNo && <div><strong>Order No.:</strong> {printDoc.bill.orderNo}</div>}
                  </div>
                </div>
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
                    {printDoc.bill.items && printDoc.bill.items.length > 0 ? (
                      printDoc.bill.items.map((it, idx) => (
                        <tr key={it.id || idx}>
                          <td className="border border-slate-300 p-2 text-center">{idx + 1}</td>
                          <td className="border border-slate-300 p-2 font-bold">
                            {formatGloveItemName(it.article)}{it.size && it.size.toLowerCase() !== 'standard' ? ` (${it.size})` : ''}
                          </td>
                          <td className="border border-slate-300 p-2 text-right">{Number(it.qty).toLocaleString()}</td>
                          <td className="border border-slate-300 p-2 text-right">{formatCurrency(Number(it.rate) || 0, settings.currency)}</td>
                          <td className="border border-slate-300 p-2 text-right font-bold">{formatCurrency(Number(it.amount) || 0, settings.currency)}</td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td className="border border-slate-300 p-2 text-center">1</td>
                        <td className="border border-slate-300 p-2 font-bold">{formatGloveItemName(printDoc.bill.description || 'Export Gloves Shipment')}</td>
                        <td className="border border-slate-300 p-2 text-right">{(Number(printDoc.bill.totalPairs) || 0).toLocaleString()}</td>
                        <td className="border border-slate-300 p-2 text-right">-</td>
                        <td className="border border-slate-300 p-2 text-right font-bold">{formatCurrency(printDoc.bill.billAmount, settings.currency)}</td>
                      </tr>
                    )}
                  </tbody>
                </table>
                <div className="flex justify-between items-start border border-slate-300 p-3">
                  <div><strong>Details:</strong> {formatGloveItemName(printDoc.bill.description || '-')}</div>
                  <div className="text-right space-y-1">
                    <div><strong>Total:</strong> {formatCurrency(printDoc.bill.billAmount, settings.currency)}</div>
                    <div className="text-sm font-black"><strong>Grand Total:</strong> {formatCurrency(printDoc.bill.billAmount, settings.currency)}</div>
                  </div>
                </div>
              </div>
            );
          })()}
        </div>
      )}
    </>
  );
};
