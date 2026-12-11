import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  Coins,
  Download,
  Edit,
  FileSpreadsheet,
  FileText,
  Globe2,
  History,
  Layers,
  Loader2,
  MoreVertical,
  Pencil,
  Phone,
  Plus,
  Printer,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  WifiOff,
  X
} from 'lucide-react';
import { useFactory } from '../../context/FactoryContext';
import {
  AdvanceEntry,
  AdvanceEntryType,
  AdvanceParty,
  CustomCategoryColor
} from '../../types/factory';
import { formatCurrency, getTodayKarachiDate, toPlainDateYMD } from '../../utils/factoryFormatters';
import { formatDDMMYYYY, formatKhataDateTime } from '../../utils/exportLedgerPdf';
import {
  DEFAULT_ADVANCE_CATEGORIES,
  buildAdvancePartyKhataRows,
  downloadAdvancePartyKhataPdf,
  downloadAdvancePartyListPdf,
  findPossibleDuplicateAdvance,
  getAdvanceCategoryLabel,
  getAdvanceStatsForParty,
  normalizeAdvanceCategoryKey
} from '../../utils/advanceLedger';
import {
  getBalanceColor,
  YOU_GAVE_BTN_CLASS,
  YOU_GAVE_TEXT_CLASS,
  YOU_GOT_BTN_CLASS,
  YOU_GOT_TEXT_CLASS
} from '../../utils/ledgerBalanceColor';
import { CombineDataModal } from './CombineDataModal';
import { DeleteCategoryConfirmModal } from './DeleteCategoryConfirmModal';
import { exportStyledExcelTable } from '../../utils/styledExcelExport';
import { DragScrollDiv } from '../../hooks/useDragToScroll';

interface AdvanceLedgerViewProps {
  onBackHome: () => void;
  onSwitchLocal: () => void;
  onSwitchExport: () => void;
}

const COLOR_DOT_MAP: Record<CustomCategoryColor, string> = {
  blue: 'bg-blue-500',
  green: 'bg-emerald-500',
  purple: 'bg-purple-500',
  orange: 'bg-orange-500',
  teal: 'bg-teal-500',
  rose: 'bg-rose-500',
  amber: 'bg-amber-500',
  indigo: 'bg-indigo-500'
};

export const AdvanceLedgerView: React.FC<AdvanceLedgerViewProps> = ({
  onBackHome,
  onSwitchLocal,
  onSwitchExport
}) => {
  const {
    advanceParties = [],
    advanceEntries = [],
    auditLogs = [],
    advanceLedgerSyncedAt,
    customPartyCategories = [],
    settings,
    addAdvanceParty,
    updateAdvanceParty,
    addAdvanceEntry,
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
  const [openCategoryMenuKey, setOpenCategoryMenuKey] = useState<string | null>(null);
  const [categoryToDelete, setCategoryToDelete] = useState<{
    key: string;
    name: string;
    count: number;
  } | null>(null);
  const [isDeletingCategory, setIsDeletingCategory] = useState(false);
  const longPressTimerRef = React.useRef<number | null>(null);
  const longPressTriggeredRef = React.useRef(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPartyId, setSelectedPartyId] = useState<string | null>(null);
  const [khataSearch, setKhataSearch] = useState('');

  // Add / Edit Advance Party Modal
  const [isPartyModalOpen, setIsPartyModalOpen] = useState(false);
  const [editingParty, setEditingParty] = useState<AdvanceParty | null>(null);
  const [partyNameInput, setPartyNameInput] = useState('');
  const [partyPhoneInput, setPartyPhoneInput] = useState('');
  const [partyCategoryInput, setPartyCategoryInput] = useState('cutter');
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

  // Add Advance / Recovery Entry Modal
  const [isEntryModalOpen, setIsEntryModalOpen] = useState(false);
  const [entryMode, setEntryMode] = useState<'advance_given' | 'advance_recovered'>('advance_given');
  const [entryPartyId, setEntryPartyId] = useState('');
  const [entryDate, setEntryDate] = useState(getTodayKarachiDate);
  const [entryRefNo, setEntryRefNo] = useState('');
  const [entryAmount, setEntryAmount] = useState('');
  const [entryDetail, setEntryDetail] = useState('');
  const [entryNote, setEntryNote] = useState('');
  const [isSavingEntry, setIsSavingEntry] = useState(false);

  // Double Entry Prompt Modal
  const [duplicateWarningState, setDuplicateWarningState] = useState<{
    existingEntry: AdvanceEntry;
    pendingPayload: {
      partyId: string;
      type: 'advance_given' | 'advance_recovered';
      amount: number;
      date: string;
      refNo?: string;
      detail: string;
      note?: string;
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

  // Stats per party computed purely from advance_entries (Single Source of Truth)
  const partyRows = useMemo(() => {
    return advanceParties.map(party => {
      const stats = getAdvanceStatsForParty(party.id, advanceEntries, party.createdAt);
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
    const q = searchQuery.trim().toLowerCase();
    const matched = partyRows.filter(r => {
      if (isCombineActive) {
        if (!combinedKeySet.has(r.filterKey)) return false;
      } else if (activeCategory !== 'all' && r.filterKey !== activeCategory) {
        return false;
      }
      if (!q) return true;
      if (r.party.name.toLowerCase().includes(q)) return true;
      if ((r.party.phone || '').toLowerCase().includes(q)) return true;
      if (r.categoryLabel.toLowerCase().includes(q)) return true;
      return advanceEntries.some(
        e =>
          e.partyId === r.party.id &&
          ((e.refNo || '').toLowerCase().includes(q) ||
            (e.billNo || '').toLowerCase().includes(q) ||
            (e.linkedBillNo || '').toLowerCase().includes(q) ||
            (e.detail || '').toLowerCase().includes(q))
      );
    });

    if (isCombineActive) {
      return matched.sort((a, b) =>
        a.party.name.localeCompare(b.party.name, undefined, { sensitivity: 'base' })
      );
    }

    return matched.sort((a, b) => {
      if (b.balance !== a.balance) return b.balance - a.balance;
      return (b.lastActivityTs || '').localeCompare(a.lastActivityTs || '');
    });
  }, [partyRows, activeCategory, isCombineActive, combinedKeySet, searchQuery, advanceEntries]);

  const dashboardTotals = useMemo(() => {
    return filteredPartyRows.reduce(
      (acc, r) => {
        acc.totalGiven += r.totalGiven;
        acc.totalRecovered += r.totalRecovered;
        acc.totalBalance += r.balance;
        if (r.balance > 0) acc.totalWillGet += r.balance;
        else if (r.balance < 0) acc.totalWillGive += Math.abs(r.balance);
        return acc;
      },
      { totalGiven: 0, totalRecovered: 0, totalBalance: 0, totalWillGet: 0, totalWillGive: 0 }
    );
  }, [filteredPartyRows]);

  const selectedParty = useMemo(
    () => (selectedPartyId ? advanceParties.find(p => p.id === selectedPartyId) || null : null),
    [selectedPartyId, advanceParties]
  );

  const selectedPartyStats = useMemo(() => {
    if (!selectedParty) return null;
    return getAdvanceStatsForParty(selectedParty.id, advanceEntries, selectedParty.createdAt);
  }, [selectedParty, advanceEntries]);

  const selectedPartyKhataRows = useMemo(() => {
    if (!selectedParty) return [];
    const allRows = buildAdvancePartyKhataRows(selectedParty.id, advanceEntries);
    const q = khataSearch.trim().toLowerCase();
    if (!q) return allRows;
    return allRows.filter(
      r =>
        r.refNo.toLowerCase().includes(q) ||
        r.detail.toLowerCase().includes(q) ||
        r.date.toLowerCase().includes(q)
    );
  }, [selectedParty, advanceEntries, khataSearch]);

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

  const openAddPartyModal = (partyToEdit?: AdvanceParty) => {
    if (!isOnline) {
      showToast('OFFLINE - Advance Entry Not Allowed', 'error');
      return;
    }
    if (partyToEdit) {
      setEditingParty(partyToEdit);
      setPartyNameInput(partyToEdit.name);
      setPartyPhoneInput(partyToEdit.phone || '');
      setPartyCategoryInput(partyToEdit.category || 'cutter');
      setPartyAddressInput(partyToEdit.address || '');
      setPartyOpeningInput('');
      setPartyNoteInput(partyToEdit.note || '');
    } else {
      setEditingParty(null);
      setPartyNameInput('');
      setPartyPhoneInput('');
      setPartyCategoryInput(activeCategory !== 'all' ? activeCategory : 'cutter');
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
          address: partyAddressInput.trim(),
          note: partyNoteInput.trim()
        });
      } else {
        await addAdvanceParty({
          name: partyNameInput.trim(),
          phone: partyPhoneInput.trim(),
          category: partyCategoryInput,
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

  const openEntryModal = (mode: 'advance_given' | 'advance_recovered', presetPartyId?: string) => {
    if (!isOnline) {
      showToast('OFFLINE - Advance Entry Not Allowed', 'error');
      return;
    }
    if (advanceParties.length === 0) {
      showToast('Please add an Advance Party first', 'error');
      openAddPartyModal();
      return;
    }
    setEntryMode(mode);
    setEntryPartyId(presetPartyId || selectedParty?.id || advanceParties[0]?.id || '');
    setEntryDate(getTodayKarachiDate());
    setEntryRefNo(mode === 'advance_given' ? nextAutoAdvanceRef : nextAutoRecoveryRef);
    setEntryAmount('');
    setEntryDetail(mode === 'advance_given' ? 'Advance Given - Cash' : 'Advance Recovered / Cut');
    setEntryNote('');
    setIsEntryModalOpen(true);
  };

  const executeSaveAdvanceEntry = async (
    payload: {
      partyId: string;
      type: 'advance_given' | 'advance_recovered';
      amount: number;
      date: string;
      refNo?: string;
      detail: string;
      note?: string;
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
    if (amt <= 0) {
      showToast('Enter a valid amount greater than 0', 'error');
      return;
    }
    const normalizedDate = toPlainDateYMD(entryDate) || getTodayKarachiDate();
    const payload = {
      partyId: entryPartyId,
      type: entryMode,
      amount: amt,
      date: normalizedDate,
      refNo: entryRefNo.trim() || undefined,
      detail:
        entryDetail.trim() ||
        (entryMode === 'advance_given' ? 'Advance Given - Cash' : 'Advance Recovered'),
      note: entryNote.trim() || undefined
    };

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
    setOpenCategoryMenuKey(null);
    setEditingCatTarget(null);
    setNewCatName('');
    setNewCatColor('orange');
    setIsAddCatOpen(true);
  };

  const handleOpenEditCategory = (catKey: string) => {
    setOpenCategoryMenuKey(null);
    const tab = categoryTabs.find(c => c.key === catKey);
    if (!tab) return;
    const customMatch = advanceCustomCategories.find(c => c.id === catKey);
    const metaColor = settings.ledgerCategoryMeta?.[`advance_${catKey}`]?.color as CustomCategoryColor | undefined;
    const resolvedColor: CustomCategoryColor = customMatch?.color || metaColor || 'orange';
    setEditingCatTarget({ key: tab.key, name: tab.name, color: resolvedColor });
    setNewCatName(tab.name);
    setNewCatColor(resolvedColor);
    setIsAddCatOpen(true);
  };

  const handleOpenDeleteCategory = (catKey: string) => {
    setOpenCategoryMenuKey(null);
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
      showToast('All tab cannot be edited or deleted.', 'error');
      return;
    }
    try {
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
        setIsAddCatOpen(false);
      } else {
        const created = await createCustomPartyCategory({
          name: trimmed,
          color: newCatColor,
          ledgerScope: 'advance'
        });
        setNewCatName('');
        setIsAddCatOpen(false);
        if (isPartyModalOpen) {
          setPartyCategoryInput(created.id);
        }
      }
    } catch (err: any) {
      showToast(err?.message || 'Could not save category', 'error');
    } finally {
      setIsSavingCat(false);
    }
  };

  const handleExportPartyKhataExcel = async () => {
    if (!selectedParty || !selectedPartyStats) return;
    const catLabel = getAdvanceCategoryLabel(selectedParty.category, advanceCustomCategories);
    await exportStyledExcelTable({
      fileName: `advance-khata-${selectedParty.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.xlsx`,
      sheetName: selectedParty.name.slice(0, 31),
      title: `ADVANCE KHATA — ${selectedParty.name.toUpperCase()}`,
      subtitle: `Category: ${catLabel} | Phone: ${selectedParty.phone || '-'} | Generated: ${new Date().toLocaleString()}`,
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
          4: r.recoveredCredit > 0 ? { bold: true, color: 'FF047857' } : undefined,
          5: { bold: true, color: r.balance > 0 ? 'FFDC2626' : 'FF047857' }
        }
      })),
      totalRow: {
        mergeCols: 3,
        label: 'TOTAL',
        cells: {
          3: { value: selectedPartyStats.totalGiven, color: 'FFDC2626' },
          4: { value: selectedPartyStats.totalRecovered, color: 'FF047857' },
          5: {
            value: selectedPartyStats.balance,
            color: selectedPartyStats.balance > 0 ? 'FFDC2626' : 'FF047857'
          }
        }
      }
    });
    showToast(`Exported ${selectedParty.name} Advance Khata Excel`);
  };

  useEffect(() => {
    if (!openCategoryMenuKey) return;
    const closeMenu = () => setOpenCategoryMenuKey(null);
    window.addEventListener('click', closeMenu);
    return () => window.removeEventListener('click', closeMenu);
  }, [openCategoryMenuKey]);

  const startCatLongPress = (key: string) => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
    }
    longPressTriggeredRef.current = false;
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTriggeredRef.current = true;
      setOpenCategoryMenuKey(key);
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

  return (
    <div className="space-y-4">
      {/* OFFLINE BLOCK BANNER */}
      {!isOnline && (
        <div className="rounded-2xl border-2 border-rose-600 bg-rose-600 text-white px-4 py-3 shadow-md flex flex-wrap items-center justify-between gap-3 print:hidden">
          <div className="flex items-center gap-2.5">
            <WifiOff className="w-5 h-5 shrink-0" />
            <div>
              <div className="text-sm font-black tracking-wide uppercase">
                OFFLINE - Advance Entry Not Allowed
              </div>
              <div className="text-xs text-rose-100 font-semibold">
                Internet connection required for Advance Given, Recovery, and Bill Cuts to prevent double entry across computers.
              </div>
            </div>
          </div>
          <span className="px-3 py-1 rounded-lg bg-white/20 text-xs font-black uppercase">
            Write Locked
          </span>
        </div>
      )}

      {/* TOP TITLE & SYNC BAR (Matches Local Ledger Header Style + Live Sync Status) */}
      <div className="bg-white rounded-2xl border border-orange-200 px-4 py-3 shadow-2xs flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-orange-500 to-purple-600 text-white flex items-center justify-center shadow-xs shrink-0">
            <Coins className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-black text-slate-900 tracking-tight">
              Advance Ledger - Leather Gloves Manufacturing ERP System
            </h2>
            <p className="text-[11px] font-semibold text-slate-500">
              Immutable Advance Khata &bull; Real-Time Multi-Computer Sync &bull; Automatic Bill Recovery
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isOnline ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-bold">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>
                Synced - Server Time
                {advanceLedgerSyncedAt ? ` (${new Date(advanceLedgerSyncedAt).toLocaleTimeString()})` : ''}
              </span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-50 border border-rose-300 text-rose-700 text-xs font-bold">
              <WifiOff className="w-3.5 h-3.5" />
              <span>Offline</span>
            </span>
          )}
          <button
            type="button"
            disabled={!isOnline || isSyncing}
            onClick={handleManualSync}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
            <span>{isSyncing ? 'Syncing...' : 'Sync Server'}</span>
          </button>
          <button
            type="button"
            onClick={() => setIsAuditModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-purple-50 hover:bg-purple-100 border border-purple-200 text-xs font-bold text-purple-800 cursor-pointer"
          >
            <History className="w-3.5 h-3.5" />
            <span>Audit Log ({auditLogs.length})</span>
          </button>
        </div>
      </div>

      {/* PERSISTENT TOP READY BUTTONS BAR (100% Clone of Local Ledger) */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3.5 sm:p-4 shadow-2xs flex flex-wrap items-center justify-between gap-3 print:hidden w-full min-w-0">
        <div className="flex flex-wrap items-center gap-2 min-w-0 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => {
              setSelectedPartyId(null);
              onBackHome();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-100 transition cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span>Back to Choose Ledger Workspace</span>
          </button>
          <div className="flex flex-wrap sm:inline-flex items-center rounded-xl border border-slate-200 bg-slate-100 p-0.5 gap-0.5 max-w-full">
            <button
              type="button"
              onClick={onSwitchLocal}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-white text-xs font-bold transition cursor-pointer whitespace-nowrap"
            >
              <Building2 className="w-3.5 h-3.5" />
              <span>Local Ledger</span>
            </button>
            <button
              type="button"
              onClick={onSwitchExport}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-white text-xs font-bold transition cursor-pointer whitespace-nowrap"
            >
              <Globe2 className="w-3.5 h-3.5" />
              <span>Export Ledger</span>
            </button>
            <button
              type="button"
              onClick={() => setSelectedPartyId(null)}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-gradient-to-r from-orange-500 to-purple-600 text-white text-xs font-bold shadow-xs cursor-pointer whitespace-nowrap"
            >
              <Coins className="w-3.5 h-3.5" />
              <span>Advance Ledger</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSelectedPartyId(null)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border transition cursor-pointer whitespace-nowrap ${
              !selectedParty
                ? 'bg-orange-600 text-white border-orange-600 shadow-xs'
                : 'bg-white text-orange-700 border-orange-200 hover:bg-orange-50'
            }`}
          >
            <Coins className="w-3.5 h-3.5" />
            <span>Advance Ledger</span>
          </button>
          <button
            type="button"
            disabled={!isOnline}
            onClick={() => openAddPartyModal()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-orange-50 hover:bg-orange-100 text-orange-800 border border-orange-200 transition cursor-pointer whitespace-nowrap disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Advance Party</span>
          </button>
          <button
            type="button"
            disabled={!isOnline}
            onClick={() => openEntryModal('advance_given', selectedParty?.id)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold shadow-xs transition cursor-pointer whitespace-nowrap disabled:opacity-50 ${YOU_GAVE_BTN_CLASS}`}
          >
            <ArrowUpRight className="w-3.5 h-3.5" />
            <span>Add Advance Bill</span>
          </button>
          <button
            type="button"
            disabled={!isOnline}
            onClick={() => openEntryModal('advance_recovered', selectedParty?.id)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold shadow-xs transition cursor-pointer whitespace-nowrap disabled:opacity-50 ${YOU_GOT_BTN_CLASS}`}
          >
            <ArrowDownLeft className="w-3.5 h-3.5" />
            <span>Add Advance Payment</span>
          </button>
          <button
            type="button"
            disabled={!isOnline}
            onClick={() => openEntryModal('advance_recovered', selectedParty?.id)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold shadow-xs transition cursor-pointer whitespace-nowrap disabled:opacity-50 ${YOU_GOT_BTN_CLASS}`}
          >
            <Coins className="w-3.5 h-3.5" />
            <span>Add Advance Recovery</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (selectedParty && selectedPartyStats) {
                downloadAdvancePartyKhataPdf({
                  party: selectedParty,
                  categoryLabel: getAdvanceCategoryLabel(selectedParty.category, advanceCustomCategories, settings.ledgerCategoryMeta),
                  stats: selectedPartyStats,
                  rows: selectedPartyKhataRows,
                  settings
                });
              } else {
                downloadAdvancePartyListPdf({
                  tabLabel: activeCategoryName,
                  rows: filteredPartyRows,
                  totalBalance: dashboardTotals.totalBalance,
                  settings
                });
              }
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black bg-white hover:bg-orange-50 text-orange-800 border-2 border-orange-300 shadow-xs transition cursor-pointer whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print / PDF</span>
          </button>
        </div>
      </div>

      {/* =====================================================================
          PARTY KHATA VIEW (100% Same Design as Local Ledger Party Khata)
          ===================================================================== */}
      {selectedParty && selectedPartyStats ? (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden flex flex-col">
          {/* Top Header */}
          <div className="px-4 sm:px-6 py-4 bg-gradient-to-r from-orange-50 via-amber-50/40 to-purple-50 border-b border-orange-200 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <button
                type="button"
                onClick={() => {
                  setSelectedPartyId(null);
                  setKhataSearch('');
                }}
                className="mt-0.5 p-2 rounded-xl bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer shrink-0 print:hidden"
                title="Back to Advance Party List"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg sm:text-xl font-black text-slate-900">
                    {selectedParty.name}
                  </h2>
                  <span className="px-2.5 py-0.5 rounded-md bg-white border border-orange-200 text-[10px] font-bold uppercase text-orange-700">
                    {getAdvanceCategoryLabel(selectedParty.category, advanceCustomCategories, settings.ledgerCategoryMeta)}
                  </span>
                  {(() => {
                    const hdrBalColor = getBalanceColor(selectedPartyStats.balance);
                    return (
                      <span className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase ${hdrBalColor.pillClass}`}>
                        {selectedPartyStats.balance > 0 ? 'Pending' : selectedPartyStats.balance < 0 ? 'Payable' : 'Cleared'}
                      </span>
                    );
                  })()}
                </div>
                <div className="flex flex-wrap items-center gap-3 mt-1 text-xs text-slate-600">
                  {selectedParty.phone && (
                    <span className="inline-flex items-center gap-1 font-mono font-semibold">
                      <Phone className="w-3 h-3 text-slate-400" />
                      {selectedParty.phone}
                    </span>
                  )}
                  <button
                    type="button"
                    disabled={!isOnline}
                    onClick={() => openAddPartyModal(selectedParty)}
                    className="inline-flex items-center gap-1 text-xs font-bold text-purple-700 hover:underline cursor-pointer print:hidden disabled:opacity-50"
                  >
                    <Edit className="w-3 h-3" />
                    <span>Edit Party Info</span>
                  </button>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 sm:gap-6">
              <div className="text-right">
                <span className="text-[10px] font-bold uppercase text-slate-500 block">Total Advance Given</span>
                <span className={`text-sm sm:text-base font-black font-mono ${YOU_GAVE_TEXT_CLASS}`}>
                  {formatCurrency(selectedPartyStats.totalGiven, settings.currency)}
                </span>
              </div>
              <div className="text-right">
                <span className="text-[10px] font-bold uppercase text-slate-500 block">Total Recovered / Cut</span>
                <span className={`text-sm sm:text-base font-black font-mono ${YOU_GOT_TEXT_CLASS}`}>
                  {formatCurrency(selectedPartyStats.totalRecovered, settings.currency)}
                </span>
              </div>
              {(() => {
                const partyColor = getBalanceColor(selectedPartyStats.balance);
                return (
                  <div className={`text-right rounded-xl px-3.5 py-2 ${partyColor.boxClass}`}>
                    <div className={`text-xl sm:text-2xl font-black font-mono tabular-nums ${partyColor.textClass}`}>
                      {formatCurrency(Math.abs(selectedPartyStats.balance), settings.currency)}
                    </div>
                    <div className={`text-xs font-black ${partyColor.textClass}`}>
                      {selectedPartyStats.balance > 0
                        ? 'You Will Get From Party • Lena Hai'
                        : selectedPartyStats.balance < 0
                          ? 'You Will Give To Party • Dena Hai'
                          : 'Cleared (Settled)'}
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>

          {/* Action Buttons: [+ Add Advance] [+ Add Recovery / Cut Advance] [Print] [PDF] [Excel] */}
          <div className="px-4 sm:px-6 py-3 bg-white border-b border-slate-200 flex flex-wrap items-center gap-2.5 print:hidden">
            <button
              type="button"
              disabled={!isOnline}
              onClick={() => openEntryModal('advance_given', selectedParty.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold shadow-xs cursor-pointer disabled:opacity-50 ${YOU_GAVE_BTN_CLASS}`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Advance</span>
            </button>
            <button
              type="button"
              disabled={!isOnline}
              onClick={() => openEntryModal('advance_recovered', selectedParty.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold shadow-xs cursor-pointer disabled:opacity-50 ${YOU_GOT_BTN_CLASS}`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Recovery / Cut Advance</span>
            </button>
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-300 text-xs font-bold text-slate-700 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadAdvancePartyKhataPdf({
                    party: selectedParty,
                    categoryLabel: getAdvanceCategoryLabel(selectedParty.category, advanceCustomCategories),
                    stats: selectedPartyStats,
                    rows: selectedPartyKhataRows,
                    settings
                  })
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-blue-50 hover:bg-blue-100 border border-blue-200 text-xs font-bold text-blue-700 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>PDF</span>
              </button>
              <button
                type="button"
                onClick={handleExportPartyKhataExcel}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-xs font-bold text-emerald-700 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>Excel</span>
              </button>
            </div>
          </div>

          {/* Search inside Khata */}
          <div className="px-4 sm:px-6 py-3 bg-slate-50/70 border-b border-slate-200 print:hidden">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Search by Bill No / Ref No, Detail, or Date"
                value={khataSearch}
                onChange={e => setKhataSearch(e.target.value)}
                className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-300 bg-white focus:border-orange-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Immutable Notice */}
          <div className="px-4 sm:px-6 py-2 bg-purple-50/60 border-b border-purple-100 text-[11px] font-semibold text-purple-900 flex items-center gap-2 print:hidden">
            <ShieldCheck className="w-3.5 h-3.5 text-purple-600 shrink-0" />
            <span>
              Immutable Advance Khata: Entries cannot be edited or deleted. Use <strong>Correction Entry</strong> if an adjustment is needed.
            </span>
          </div>

          {/* Mobile Card View (< 768px) */}
          <div className="erp-mobile-only">
            {selectedPartyKhataRows.length === 0 ? (
              <div className="py-12 px-4 text-center text-slate-400 text-xs">
                <Coins className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                <p>No advance entries recorded for {selectedParty.name} yet.</p>
              </div>
            ) : (
              <div className="divide-y divide-slate-200 bg-slate-50/40 p-3 space-y-2.5">
                {selectedPartyKhataRows.map(row => {
                  const rowColor = getBalanceColor(row.balance);
                  return (
                    <div
                      key={`mob-${row.entry.id}`}
                      className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                        <div>
                          <span className="text-[10px] font-bold uppercase text-slate-400 block">DATE</span>
                          <span className="font-mono text-xs font-bold text-slate-700">
                            {formatKhataDateTime(row.date, row.createdAt)}
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="text-[10px] font-bold uppercase text-slate-400 block">BILL / REF NO.</span>
                          <span className="font-mono text-xs font-black text-orange-700">
                            {row.refNo || '-'}
                          </span>
                        </div>
                      </div>

                      <div>
                        <span className="text-[10px] font-bold uppercase text-slate-400 block">DETAIL</span>
                        <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-xs font-semibold text-slate-900 erp-wrap-text">
                          <span>{row.detail}</span>
                          {row.entry.type === 'correction' && (
                            <span className="px-1.5 py-0.5 rounded bg-purple-100 border border-purple-200 text-[10px] font-black text-purple-800">
                              Correction
                            </span>
                          )}
                          {row.entry.isPossibleDuplicate && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-100 border border-amber-300 text-[10px] font-bold text-amber-800">
                              Confirmed Entry
                            </span>
                          )}
                        </div>
                        {row.entry.createdBy && (
                          <div className="text-[10px] text-slate-400 mt-0.5">
                            By {row.entry.createdBy}{row.entry.computer ? ` • ${row.entry.computer}` : ''}
                          </div>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-2 pt-1">
                        <div className="rounded-lg bg-red-50/70 border border-red-100 px-2.5 py-1.5">
                          <span className="text-[10px] font-bold uppercase text-slate-500 block">YOU GAVE</span>
                          <span className={`font-mono text-xs font-black ${YOU_GAVE_TEXT_CLASS}`}>
                            {row.givenDebit > 0 ? formatCurrency(row.givenDebit, settings.currency) : '-'}
                          </span>
                        </div>
                        <div className="rounded-lg bg-green-50/70 border border-green-100 px-2.5 py-1.5">
                          <span className="text-[10px] font-bold uppercase text-slate-500 block">YOU GOT</span>
                          <span className={`font-mono text-xs font-black ${YOU_GOT_TEXT_CLASS}`}>
                            {row.recoveredCredit > 0 ? formatCurrency(row.recoveredCredit, settings.currency) : '-'}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <div className={`flex-1 rounded-lg border px-3 py-1.5 flex items-center justify-between ${rowColor.boxClass}`}>
                          <span className="text-[10px] font-black uppercase text-slate-600">BALANCE</span>
                          <div className="text-right">
                            <span className={`text-sm font-black font-mono tabular-nums ${rowColor.textClass}`}>
                              {formatCurrency(Math.abs(row.balance), settings.currency)}
                            </span>
                            <span className={`ml-1.5 text-[9px] font-black uppercase ${rowColor.textClass}`}>
                              {rowColor.shortHint}
                            </span>
                          </div>
                        </div>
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
                          className="print:hidden px-3 py-2 rounded-lg bg-purple-50 hover:bg-purple-100 border border-purple-200 text-[11px] font-bold text-purple-800 cursor-pointer disabled:opacity-50"
                        >
                          Correction
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Desktop Table View (>= 768px): Date | Bill No / Ref No | Detail | Advance Given (Debit) | Advance Recovered / Cut (Credit) | Balance */}
          <div className="erp-desktop-only">
            <DragScrollDiv className="overflow-x-auto">
              {selectedPartyKhataRows.length === 0 ? (
                <div className="py-16 text-center text-slate-400 text-xs sm:text-sm">
                  <Coins className="w-9 h-9 text-slate-300 mx-auto mb-2" />
                  <p>No advance entries recorded for {selectedParty.name} yet.</p>
                </div>
              ) : (
                <table className="w-full text-left text-xs sm:text-sm">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase text-[11px]">
                    <tr>
                      <th className="py-3 px-4 sticky left-0 z-20 bg-slate-50 w-[132px] min-w-[132px]">Date</th>
                      <th className="py-3 px-4 sticky left-[132px] z-20 bg-slate-50 min-w-[140px] shadow-[4px_0_8px_-4px_rgba(15,23,42,0.12)]">Bill No / Ref No</th>
                      <th className="py-3 px-4">Detail</th>
                      <th className={`py-3 px-4 text-right ${YOU_GAVE_TEXT_CLASS}`}>Advance Given (Debit)</th>
                      <th className={`py-3 px-4 text-right ${YOU_GOT_TEXT_CLASS}`}>Advance Recovered / Cut (Credit)</th>
                      <th className="py-3 px-4 text-right">Balance</th>
                      <th className="py-3 px-4 text-right print:hidden">Correction</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {selectedPartyKhataRows.map(row => {
                      const rowColor = getBalanceColor(row.balance);
                      return (
                      <tr key={row.entry.id} className="group hover:bg-orange-50/40 transition">
                        <td className="py-3.5 px-4 font-mono tabular-nums text-slate-600 text-xs whitespace-nowrap sticky left-0 z-10 bg-white group-hover:bg-orange-50 w-[132px] min-w-[132px]">
                          {formatKhataDateTime(row.date, row.createdAt)}
                        </td>
                        <td className="py-3.5 px-4 font-mono font-bold text-orange-700 whitespace-nowrap sticky left-[132px] z-10 bg-white group-hover:bg-orange-50 min-w-[140px] shadow-[4px_0_8px_-4px_rgba(15,23,42,0.12)]">
                          {row.refNo}
                        </td>
                        <td className="py-3.5 px-4 font-semibold text-slate-900">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span>{row.detail}</span>
                            {row.entry.type === 'correction' && (
                              <span className="px-1.5 py-0.5 rounded bg-purple-100 border border-purple-200 text-[10px] font-black text-purple-800">
                                Correction
                              </span>
                            )}
                            {row.entry.isPossibleDuplicate && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-100 border border-amber-300 text-[10px] font-bold text-amber-800">
                                Confirmed Entry
                              </span>
                            )}
                          </div>
                          {row.entry.createdBy && (
                            <div className="text-[10px] text-slate-400 mt-0.5">
                              By {row.entry.createdBy}{row.entry.computer ? ` • ${row.entry.computer}` : ''}
                            </div>
                          )}
                        </td>
                        <td className={`py-3.5 px-4 text-right font-mono tabular-nums font-black ${YOU_GAVE_TEXT_CLASS} whitespace-nowrap`}>
                          {row.givenDebit > 0 ? formatCurrency(row.givenDebit, settings.currency) : '-'}
                        </td>
                        <td className={`py-3.5 px-4 text-right font-mono tabular-nums font-black ${YOU_GOT_TEXT_CLASS} whitespace-nowrap`}>
                          {row.recoveredCredit > 0 ? formatCurrency(row.recoveredCredit, settings.currency) : '-'}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums font-black whitespace-nowrap">
                          <div className={`inline-flex flex-col items-end rounded-md px-2 py-0.5 ${rowColor.badgeClass}`}>
                            <span className="text-[11px] font-bold">
                              {formatCurrency(Math.abs(row.balance), settings.currency)}
                            </span>
                            <span className="text-[9px] font-black uppercase leading-tight">
                              {rowColor.shortHint}
                            </span>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-right print:hidden">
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
                            className="px-2.5 py-1 rounded-lg bg-purple-50 hover:bg-purple-100 border border-purple-200 text-[11px] font-bold text-purple-800 cursor-pointer disabled:opacity-50"
                          >
                            Correction Entry
                          </button>
                        </td>
                      </tr>
                    );
                    })}
                  </tbody>
                </table>
              )}
            </DragScrollDiv>
          </div>
        </div>
      ) : (
        /* ===================================================================
           ADVANCE LEDGER DASHBOARD (PARTY LIST — 100% Clone of Local Ledger)
           =================================================================== */
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-visible">
          <div className="p-4 sm:p-5 border-b border-slate-200 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <h2 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900">
                  ADVANCE LEDGER PARTIES
                </h2>
                <span className="rounded-full bg-orange-50 border border-orange-200 px-2.5 py-0.5 text-[11px] font-bold text-orange-700">
                  {filteredPartyRows.length} Parties
                </span>
              </div>
            </div>

            {/* Category Filters: [All] [Cutter] [Maker] [Leather Suppliers] [Packing] [Other] + [+ Add Category] + [Combine Data] */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1 rounded-xl w-fit">
                <button
                  type="button"
                  onClick={() => {
                    setCombinedCategoryKeys(null);
                    setActiveCategory('all');
                  }}
                  className={`px-4 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                    !isCombineActive && activeCategory === 'all'
                      ? 'bg-white text-orange-700 shadow-xs border border-orange-200/70'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  All ({categoryCounts.all || 0})
                </button>
                {categoryTabs.map(cat => {
                  const isActive = !isCombineActive && activeCategory === cat.key;
                  const isMenuOpen = openCategoryMenuKey === cat.key;
                  return (
                    <div
                      key={cat.key}
                      onPointerDown={() => startCatLongPress(cat.key)}
                      onPointerUp={clearCatLongPress}
                      onPointerLeave={clearCatLongPress}
                      onPointerCancel={clearCatLongPress}
                      className={`group relative inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-bold transition ${
                        isActive
                          ? 'bg-white text-orange-700 shadow-xs border-orange-200/80'
                          : 'bg-white/70 text-slate-700 border-slate-200 hover:bg-white'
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
                        className="inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        <span className={`w-2 h-2 rounded-full shrink-0 ${cat.colorDotClass}`} />
                        <span>{cat.name} ({categoryCounts[cat.key] || 0})</span>
                      </button>
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          setOpenCategoryMenuKey(prev => (prev === cat.key ? null : cat.key));
                        }}
                        title={`Options for ${cat.name}`}
                        aria-label={`Options for ${cat.name}`}
                        className="p-0.5 rounded hover:bg-slate-200/80 text-slate-500 hover:text-slate-800 cursor-pointer opacity-90 sm:opacity-60 sm:group-hover:opacity-100 focus:opacity-100 transition-opacity"
                      >
                        <MoreVertical className="w-3.5 h-3.5" />
                      </button>
                      {isMenuOpen && (
                        <div
                          onClick={e => e.stopPropagation()}
                          className="absolute right-0 top-full mt-1 w-40 rounded-xl border border-slate-200 bg-white shadow-xl py-1 z-40"
                        >
                          <button
                            type="button"
                            onClick={() => handleOpenEditCategory(cat.key)}
                            className="w-full px-3 py-1.5 text-left text-xs font-bold text-slate-700 hover:bg-orange-50 hover:text-orange-700 flex items-center gap-2 cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>Edit Name</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenDeleteCategory(cat.key)}
                            className="w-full px-3 py-1.5 text-left text-xs font-bold text-rose-600 hover:bg-rose-50 flex items-center gap-2 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Delete Category</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={handleOpenAddCategory}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-orange-50 hover:bg-orange-100 border border-orange-200 text-xs font-bold text-orange-700 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Category</span>
              </button>
              <button
                type="button"
                onClick={() => setIsCombineModalOpen(true)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer whitespace-nowrap transition ${
                  isCombineActive
                    ? 'bg-purple-600 text-white border-purple-600 shadow-xs'
                    : 'bg-purple-50 hover:bg-purple-100 border-purple-200 text-purple-800'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Combine Data</span>
              </button>
            </div>

            {/* Active Combined View Header Banner */}
            {isCombineActive && (
              <div className="rounded-xl bg-purple-50 border border-purple-200 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-purple-600 text-white font-black uppercase text-[10px]">
                    <Layers className="w-3 h-3" />
                    Combined View
                  </span>
                  <span className="font-black text-slate-900">
                    {activeCategoryName}
                  </span>
                  <span className="text-slate-500 font-semibold">
                    ({filteredPartyRows.length} Parties sorted A–Z &bull; View Only)
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setCombinedCategoryKeys(null)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white hover:bg-rose-50 border border-purple-300 hover:border-rose-300 text-xs font-black text-purple-800 hover:text-rose-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Back / Clear Combine Filter</span>
                </button>
              </div>
            )}

            {/* Top Summary Box */}
            {(() => {
              const totalColor = getBalanceColor(dashboardTotals.totalBalance);
              return (
                <div className={`rounded-2xl border p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${totalColor.bgClass} ${totalColor.borderClass}`}>
                  <div>
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-700 block">
                      {activeCategoryName} — {isCombineActive ? 'Combined Total Balance' : 'Advance Balance Remaining'}
                    </span>
                    <div className="flex flex-wrap items-baseline gap-2.5 mt-1">
                      <span className={`text-2xl sm:text-3xl font-black font-mono tabular-nums ${totalColor.textClass}`}>
                        {formatCurrency(Math.abs(dashboardTotals.totalBalance), settings.currency)}
                      </span>
                      <span className={`text-xs sm:text-sm font-black ${totalColor.textClass}`}>
                        {dashboardTotals.totalBalance > 0
                          ? 'You Will Get • Lena Hai'
                          : dashboardTotals.totalBalance < 0
                            ? 'You Will Give • Dena Hai'
                            : 'Cleared (Settled)'}
                      </span>
                    </div>
                  </div>

                  {isCombineActive ? (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 w-full sm:w-auto sm:min-w-[360px] min-w-0">
                      <div className="bg-red-50 rounded-xl border border-red-200 px-3 py-2">
                        <span className="text-[10px] font-bold uppercase text-slate-600 block">Total You Will Get</span>
                        <span className={`text-sm font-black font-mono tabular-nums ${YOU_GAVE_TEXT_CLASS}`}>
                          {formatCurrency(dashboardTotals.totalWillGet, settings.currency)}
                        </span>
                        <span className="block text-[9px] font-black text-[#DC2626]">Lena Hai</span>
                      </div>
                      <div className="bg-green-50 rounded-xl border border-green-200 px-3 py-2">
                        <span className="text-[10px] font-bold uppercase text-slate-600 block">Total You Will Give</span>
                        <span className={`text-sm font-black font-mono tabular-nums ${YOU_GOT_TEXT_CLASS}`}>
                          {formatCurrency(dashboardTotals.totalWillGive, settings.currency)}
                        </span>
                        <span className="block text-[9px] font-black text-[#16A34A]">Dena Hai</span>
                      </div>
                      <div className={`rounded-xl border px-3 py-2 ${totalColor.boxClass}`}>
                        <span className="text-[10px] font-bold uppercase text-slate-600 block">Net Balance</span>
                        <span className={`text-sm font-black font-mono tabular-nums ${totalColor.textClass}`}>
                          {formatCurrency(Math.abs(dashboardTotals.totalBalance), settings.currency)}
                        </span>
                        <span className={`block text-[9px] font-black ${totalColor.textClass}`}>
                          {totalColor.shortHint}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-3 w-full sm:w-auto sm:min-w-[280px] min-w-0">
                      <div className="bg-white rounded-xl border border-slate-200 px-3.5 py-2">
                        <span className="text-[10px] font-bold uppercase text-slate-500 block">Total Advance Given</span>
                        <span className={`text-sm font-black font-mono tabular-nums ${YOU_GAVE_TEXT_CLASS}`}>
                          {formatCurrency(dashboardTotals.totalGiven, settings.currency)}
                        </span>
                      </div>
                      <div className="bg-white rounded-xl border border-slate-200 px-3.5 py-2">
                        <span className="text-[10px] font-bold uppercase text-slate-500 block">Total Recovered / Cut</span>
                        <span className={`text-sm font-black font-mono tabular-nums ${YOU_GOT_TEXT_CLASS}`}>
                          {formatCurrency(dashboardTotals.totalRecovered, settings.currency)}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Search Bar */}
            <div className="relative w-full">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
              <input
                type="text"
                placeholder="Search by Party Name or Bill No"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="w-full pl-10 pr-4 py-2.5 text-xs sm:text-sm rounded-xl border border-slate-300 bg-white focus:border-orange-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Mobile Card View (< 768px) */}
          <div className="erp-mobile-only">
            {filteredPartyRows.length === 0 ? (
              <div className="py-12 px-4 text-center text-slate-400 text-sm">
                <Coins className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                <p>No advance parties found in this section</p>
                <button
                  type="button"
                  disabled={!isOnline}
                  onClick={() => openAddPartyModal()}
                  className="mt-3 inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-orange-50 hover:bg-orange-100 text-xs font-bold text-orange-700 cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Advance Party</span>
                </button>
              </div>
            ) : (
              <div className="p-3 space-y-2.5 bg-slate-50/40">
                {filteredPartyRows.map(row => {
                  const rowBalColor = getBalanceColor(row.balance);
                  const isPending = row.balance > 0;
                  const isPayable = row.balance < 0;
                  return (
                    <div
                      key={`mob-party-${row.party.id}`}
                      onClick={() => {
                        setSelectedPartyId(row.party.id);
                        setKhataSearch('');
                      }}
                      className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs space-y-2.5 cursor-pointer active:bg-orange-50/40"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-black text-sm text-slate-900 erp-wrap-text">{row.party.name}</div>
                          <div className="flex flex-wrap items-center gap-1.5 mt-1">
                            <span className="px-2 py-0.5 rounded-md bg-orange-50 border border-orange-200 text-[10px] font-bold uppercase text-orange-800">
                              {row.categoryLabel}
                            </span>
                            {row.party.phone && <span className="text-[11px] font-mono text-slate-500">{row.party.phone}</span>}
                          </div>
                        </div>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase shrink-0 ${rowBalColor.pillClass}`}>
                          {isPending ? 'Lena Hai' : isPayable ? 'Dena Hai' : 'Cleared'}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div className="rounded-lg bg-red-50/60 border border-red-100 px-2.5 py-1.5">
                          <span className="text-[10px] font-bold uppercase text-slate-500 block">GIVEN</span>
                          <span className={`font-mono text-xs font-black ${YOU_GAVE_TEXT_CLASS}`}>
                            {formatCurrency(row.totalGiven, settings.currency)}
                          </span>
                        </div>
                        <div className="rounded-lg bg-green-50/60 border border-green-100 px-2.5 py-1.5">
                          <span className="text-[10px] font-bold uppercase text-slate-500 block">RECOVERED</span>
                          <span className={`font-mono text-xs font-black ${YOU_GOT_TEXT_CLASS}`}>
                            {formatCurrency(row.totalRecovered, settings.currency)}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-1">
                        <div className={`flex-1 rounded-lg border px-3 py-1.5 flex items-center justify-between ${rowBalColor.boxClass}`}>
                          <span className="text-[10px] font-black uppercase text-slate-600">BALANCE</span>
                          <span className={`text-sm font-black font-mono tabular-nums ${rowBalColor.textClass}`}>
                            {formatCurrency(Math.abs(row.balance), settings.currency)}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            setSelectedPartyId(row.party.id);
                            setKhataSearch('');
                          }}
                          className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-orange-50 hover:bg-orange-100 border border-orange-200 text-xs font-bold text-orange-800 cursor-pointer shrink-0"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          <span>View</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Desktop Party Table (>= 768px): Party Name | Category | Total Advance Given | Total Advance Recovered / Cut | Advance Balance Remaining | Status | Action */}
          <div className="erp-desktop-only">
            <DragScrollDiv className="overflow-x-auto">
              {filteredPartyRows.length === 0 ? (
                <div className="py-16 text-center text-slate-400 text-sm">
                  <Coins className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                  <p>No advance parties found in this section</p>
                  <button
                    type="button"
                    disabled={!isOnline}
                    onClick={() => openAddPartyModal()}
                    className="mt-3 inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-orange-50 hover:bg-orange-100 text-xs font-bold text-orange-700 cursor-pointer disabled:opacity-50"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Advance Party</span>
                  </button>
                </div>
              ) : (
                <table className="w-full text-left text-xs sm:text-sm">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase text-[11px]">
                    <tr>
                      <th className="py-3 px-4 sticky left-0 z-20 bg-slate-50 w-[195px] min-w-[195px]">Party Name</th>
                      <th className="py-3 px-4 sticky left-[195px] z-20 bg-slate-50 min-w-[125px] shadow-[4px_0_8px_-4px_rgba(15,23,42,0.12)]">Category</th>
                      <th className={`py-3 px-4 text-right ${YOU_GAVE_TEXT_CLASS}`}>Total Advance Given</th>
                      <th className={`py-3 px-4 text-right ${YOU_GOT_TEXT_CLASS}`}>Total Advance Recovered / Cut</th>
                      <th className="py-3 px-4 text-right">Advance Balance Remaining</th>
                      <th className="py-3 px-4 text-center">Status</th>
                      <th className="py-3 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredPartyRows.map(row => {
                      const rowBalColor = getBalanceColor(row.balance);
                      const isPending = row.balance > 0;
                      const isPayable = row.balance < 0;
                      return (
                        <tr
                          key={row.party.id}
                          onClick={() => {
                            setSelectedPartyId(row.party.id);
                            setKhataSearch('');
                          }}
                          className="group hover:bg-orange-50/40 transition cursor-pointer"
                        >
                          <td className="py-4 px-4 sticky left-0 z-10 bg-white group-hover:bg-orange-50 w-[195px] min-w-[195px]">
                            <div className="font-black text-sm text-slate-900">{row.party.name}</div>
                            <div className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-2 font-mono">
                              {row.party.phone && <span>{row.party.phone}</span>}
                              <span>{formatKhataDateTime(row.lastActivityDate, row.lastActivityTs)}</span>
                            </div>
                          </td>
                          <td className="py-4 px-4 sticky left-[195px] z-10 bg-white group-hover:bg-orange-50 min-w-[125px] shadow-[4px_0_8px_-4px_rgba(15,23,42,0.12)]">
                            <span className="px-2 py-0.5 rounded-md bg-orange-50 border border-orange-200 text-[10px] font-bold uppercase text-orange-800">
                              {row.categoryLabel}
                            </span>
                          </td>
                          <td className={`py-4 px-4 text-right font-mono tabular-nums font-bold ${YOU_GAVE_TEXT_CLASS} whitespace-nowrap`}>
                            {formatCurrency(row.totalGiven, settings.currency)}
                          </td>
                          <td className={`py-4 px-4 text-right font-mono tabular-nums font-bold ${YOU_GOT_TEXT_CLASS} whitespace-nowrap`}>
                            {formatCurrency(row.totalRecovered, settings.currency)}
                          </td>
                          <td className="py-4 px-4 text-right whitespace-nowrap">
                            <div className={`inline-flex flex-col items-end rounded-lg px-2.5 py-1 ${rowBalColor.badgeClass}`}>
                              <div className={`text-base font-black font-mono tabular-nums ${rowBalColor.textClass}`}>
                                {formatCurrency(Math.abs(row.balance), settings.currency)}
                              </div>
                              <div className={`text-[10px] font-black ${rowBalColor.textClass}`}>
                                {isPending
                                  ? 'You Will Get • Lena Hai'
                                  : isPayable
                                    ? 'You Will Give • Dena Hai'
                                    : 'Cleared'}
                              </div>
                            </div>
                          </td>
                          <td className="py-4 px-4 text-center">
                            <span className={`inline-block px-2.5 py-1 rounded-full text-[10px] font-black uppercase ${rowBalColor.pillClass}`}>
                              {isPending ? 'Lena Hai' : isPayable ? 'Dena Hai' : 'Cleared'}
                            </span>
                          </td>
                          <td className="py-4 px-4 text-right">
                            <button
                              type="button"
                              onClick={e => {
                                e.stopPropagation();
                                setSelectedPartyId(row.party.id);
                                setKhataSearch('');
                              }}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-orange-50 hover:bg-orange-100 border border-orange-200 text-xs font-bold text-orange-800 cursor-pointer"
                            >
                              <FileText className="w-3.5 h-3.5" />
                              <span>View Khata</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </DragScrollDiv>
          </div>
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
            <div className="px-6 py-4 bg-gradient-to-r from-orange-600 to-purple-600 text-white flex items-center justify-between shrink-0">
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
                <div className="flex items-center justify-between mb-1">
                  <label className="block font-bold text-slate-700">Category *</label>
                  <button
                    type="button"
                    onClick={() => setIsAddCatOpen(true)}
                    className="text-[11px] font-bold text-orange-600 hover:underline cursor-pointer"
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

              <div className="pt-2 flex justify-end gap-2">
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
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl font-black bg-orange-600 hover:bg-orange-700 text-white cursor-pointer disabled:opacity-50"
                >
                  {isSavingParty ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                  <span>{isSavingParty ? 'Saving...' : editingParty ? 'Update Party' : 'Save Advance Party'}</span>
                </button>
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
            if (e.target === e.currentTarget && !isSavingEntry) setIsEntryModalOpen(false);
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
                entryMode === 'advance_given' ? 'bg-rose-600' : 'bg-emerald-600'
              }`}
            >
              <h3 className="font-bold text-base">
                {entryMode === 'advance_given'
                  ? 'Add Advance Given (Debit)'
                  : 'Add Advance Recovery / Payment (Credit)'}
              </h3>
              <button
                type="button"
                onClick={() => !isSavingEntry && setIsEntryModalOpen(false)}
                className="p-1 hover:bg-white/20 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs overflow-y-auto flex-1">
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
                      {p.name} ({getAdvanceCategoryLabel(p.category, advanceCustomCategories)})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2 bg-slate-100 p-1 rounded-xl">
                <button
                  type="button"
                  onClick={() => {
                    setEntryMode('advance_given');
                    setEntryRefNo(nextAutoAdvanceRef);
                    setEntryDetail('Advance Given - Cash');
                  }}
                  className={`py-2 rounded-lg font-bold text-xs cursor-pointer transition ${
                    entryMode === 'advance_given'
                      ? 'bg-rose-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Advance Given (Debit)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEntryMode('advance_recovered');
                    setEntryRefNo(nextAutoRecoveryRef);
                    setEntryDetail('Advance Recovered / Cut');
                  }}
                  className={`py-2 rounded-lg font-bold text-xs cursor-pointer transition ${
                    entryMode === 'advance_recovered'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Recovered / Cut (Credit)
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Date *</label>
                  <input
                    type="date"
                    required
                    value={entryDate}
                    onChange={e => setEntryDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Bill No / Ref No</label>
                  <input
                    type="text"
                    value={entryRefNo}
                    onChange={e => setEntryRefNo(e.target.value)}
                    placeholder="ADV-001"
                    className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 font-mono font-bold"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Amount ({settings.currency}) *</label>
                <input
                  type="number"
                  required
                  min={1}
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
            </div>

            <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2 shrink-0">
              <button
                type="button"
                disabled={isSavingEntry}
                onClick={() => setIsEntryModalOpen(false)}
                className="px-4 py-2 rounded-xl font-bold text-slate-600 hover:bg-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSavingEntry || !isOnline}
                className={`inline-flex items-center gap-1.5 px-5 py-2 rounded-xl font-black text-white cursor-pointer disabled:opacity-50 ${
                  entryMode === 'advance_given'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-emerald-600 hover:bg-emerald-700'
                }`}
              >
                {isSavingEntry ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                <span>{isSavingEntry ? 'Saving...' : 'Save Entry'}</span>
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
                  Double Entry Lag Rahi Hai!
                </h3>
                <p className="text-xs font-bold text-amber-800 mt-1">
                  Ye Advance pehle se hai. Phir bhi save karna hai?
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
                NO - Mat Karo
              </button>
              <button
                type="button"
                disabled={isSavingEntry || !isOnline}
                onClick={() => executeSaveAdvanceEntry(duplicateWarningState.pendingPayload, true)}
                className="py-2.5 px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-black text-xs cursor-pointer disabled:opacity-50"
              >
                {isSavingEntry ? 'Saving...' : 'YES - Phir Bhi Save Karo'}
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
            <div className="px-6 py-4 bg-purple-700 text-white flex items-center justify-between">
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
                  <input
                    type="date"
                    required
                    value={correctionDate}
                    onChange={e => setCorrectionDate(e.target.value)}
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
                className="px-5 py-2 rounded-xl font-black bg-purple-700 hover:bg-purple-800 text-white cursor-pointer disabled:opacity-50"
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
            }
          }}
          className="fixed inset-0 z-[140] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
        >
          <form
            onSubmit={handleSaveNewCategory}
            onClick={e => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-xl w-full max-w-sm overflow-hidden"
          >
            <div className="px-5 py-3.5 bg-orange-600 text-white flex items-center justify-between">
              <h3 className="font-bold text-sm">
                {editingCatTarget ? `Edit Category Name — ${editingCatTarget.name}` : 'Add Advance Category'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setIsAddCatOpen(false);
                  setEditingCatTarget(null);
                }}
                className="p-1 hover:bg-white/20 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Category Name *</label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={newCatName}
                  onChange={e => setNewCatName(e.target.value)}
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
                }}
                className="px-3.5 py-1.5 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSavingCat || !newCatName.trim()}
                className="px-4 py-1.5 rounded-xl text-xs font-black bg-orange-600 hover:bg-orange-700 text-white cursor-pointer disabled:opacity-50"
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
            <div className="px-6 py-4 bg-purple-700 text-white flex items-center justify-between shrink-0">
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

            <div className="overflow-auto flex-1">
              {auditLogs.length === 0 ? (
                <div className="py-12 text-center text-slate-400 text-xs">No audit events recorded yet.</div>
              ) : (
                <table className="w-full text-left text-xs">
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
                          {new Date(String(log.serverTimestamp || log.timestamp || log.createdAt || '')).toLocaleString()}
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
            </div>
          </div>
        </div>
      )}

      {/* Combine Data Categories Modal */}
      <CombineDataModal
        isOpen={isCombineModalOpen}
        ledgerTitle="Advance Ledger"
        accentTheme="orange"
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

      {/* Delete Advance Category Confirmation Modal */}
      <DeleteCategoryConfirmModal
        isOpen={Boolean(categoryToDelete)}
        categoryKey={categoryToDelete?.key || ''}
        categoryName={categoryToDelete?.name || ''}
        partyCount={categoryToDelete?.count || 0}
        isDeleting={isDeletingCategory}
        onClose={() => !isDeletingCategory && setCategoryToDelete(null)}
        onConfirmDelete={async moveToKey => {
          if (!categoryToDelete) return;
          setIsDeletingCategory(true);
          try {
            await deleteLedgerCategory({
              scope: 'advance',
              categoryKey: categoryToDelete.key,
              moveToKey
            });
            if (activeCategory === categoryToDelete.key) {
              setActiveCategory('all');
            }
            if (combinedCategoryKeys) {
              const next = combinedCategoryKeys.filter(k => k !== categoryToDelete.key);
              setCombinedCategoryKeys(next.length >= 2 ? next : null);
            }
            setCategoryToDelete(null);
          } finally {
            setIsDeletingCategory(false);
          }
        }}
      />
    </div>
  );
};
